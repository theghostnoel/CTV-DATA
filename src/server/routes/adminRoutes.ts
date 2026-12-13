import { Router } from 'express';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db, pool } from '../../db/index.ts';
import {
  activityLogs,
  dataStatuses,
  leadHistory,
  leads,
  requests,
  sheetSettings,
  users,
} from '../../db/schema.ts';
import { requireAdmin, type AuthRequest } from '../../middleware/auth.ts';
import {
  APPS_SCRIPT_TEMPLATE,
  isSheetsConfigured,
  runPullSyncIntoDb,
  syncLeadWriteBackToSheets,
  testSheetsConnection,
} from '../sheets.ts';
import { validateAppsScriptUrl } from '../security.ts';

const router = Router();

router.use(requireAdmin);

router.get('/overview', async (_req, res) => {
  try {
    const [allUsers, allLeads, statuses, pendingRequestsRes, syncErrorsRes] = await Promise.all([
      db.select().from(users).where(eq(users.role, 'ctv')),
      db.select().from(leads),
      db.select().from(dataStatuses).orderBy(asc(dataStatuses.sortOrder)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(requests)
        .where(eq(requests.status, 'pending')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(leads)
        .where(eq(leads.sheetSyncStatus, 'error')),
    ]);

    const pendingStatus = statuses.find((s) => s.isDefaultPending)?.name || 'Chưa liên hệ';

    const totalCtv = allUsers.length;
    const activeCtv = allUsers.filter((u) => u.status === 'active').length;
    const pendingCtv = allUsers.filter((u) => u.status === 'pending').length;
    const lockedCtv = allUsers.filter((u) => u.status === 'locked').length;

    const totalLeads = allLeads.length;
    const assignedLeads = allLeads.filter((l) => l.assignedCtvId !== null || l.assignedCtvStt !== null).length;
    const unassignedLeads = totalLeads - assignedLeads;
    const pendingContactLeads = allLeads.filter(
      (l) => (l.assignedCtvId !== null || l.assignedCtvStt !== null) && l.statusName === pendingStatus,
    ).length;
    const updatedLeads = allLeads.filter(
      (l) => (l.assignedCtvId !== null || l.assignedCtvStt !== null) && l.statusName !== pendingStatus,
    ).length;

    // Breakdown by status
    const statusMap = new Map<string, number>();
    for (const s of statuses) {
      statusMap.set(s.name, 0);
    }
    for (const l of allLeads) {
      if (l.assignedCtvId !== null || l.assignedCtvStt !== null) {
        statusMap.set(l.statusName, (statusMap.get(l.statusName) || 0) + 1);
      }
    }
    const statusBreakdown = Array.from(statusMap.entries()).map(([name, count]) => ({
      name,
      count,
      color: statuses.find((s) => s.name === name)?.color || 'slate',
    }));

    // CTV leaderboard & distribution
    const ctvStats = allUsers
      .filter((u) => u.status === 'active' || u.status === 'locked')
      .map((ctv) => {
        const owned = allLeads.filter((l) => l.assignedCtvId === ctv.id);
        const pending = owned.filter((l) => l.statusName === pendingStatus).length;
        const processed = owned.length - pending;
        return {
          id: ctv.id,
          ctvCode: ctv.ctvCode || `#${ctv.id}`,
          ctvStt: ctv.ctvStt,
          fullName: ctv.fullName,
          zaloName: ctv.zaloName,
          status: ctv.status,
          totalReceived: owned.length,
          totalProcessed: processed,
          pendingCount: pending,
        };
      })
      .sort((a, b) => b.totalProcessed - a.totalProcessed || b.totalReceived - a.totalReceived);

    // Daily activity over last 14 days
    const dailyMap = new Map<string, { date: string; assigned: number; updated: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, assigned: 0, updated: 0 });
    }
    for (const l of allLeads) {
      if (l.assignedAt) {
        const k = new Date(l.assignedAt).toISOString().slice(0, 10);
        const entry = dailyMap.get(k);
        if (entry) entry.assigned++;
      }
      if (l.updatedAt && l.statusName !== pendingStatus) {
        const k = new Date(l.updatedAt).toISOString().slice(0, 10);
        const entry = dailyMap.get(k);
        if (entry) entry.updated++;
      }
    }

    res.json({
      kpis: {
        totalCtv,
        activeCtv,
        pendingCtv,
        lockedCtv,
        totalLeads,
        assignedLeads,
        unassignedLeads,
        pendingContactLeads,
        updatedLeads,
        pendingRequests: pendingRequestsRes[0]?.count ?? 0,
        syncErrorCount: syncErrorsRes[0]?.count ?? 0,
      },
      statusBreakdown,
      ctvLeaderboard: ctvStats,
      dailyActivity: Array.from(dailyMap.values()),
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ error: 'Không thể tải thống kê tổng quan.' });
  }
});

// CTV MANAGEMENT
router.get('/ctvs', async (req, res) => {
  try {
    const { search, status } = req.query as Record<string, string>;
    const pendingStatusRow = await db
      .select()
      .from(dataStatuses)
      .where(eq(dataStatuses.isDefaultPending, true))
      .limit(1);
    const pendingName = pendingStatusRow[0]?.name || 'Chưa liên hệ';

    const conditions = [eq(users.role, 'ctv')];
    if (status && status !== 'all') {
      conditions.push(eq(users.status, status));
    }
    if (search?.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push(
        or(
          ilike(users.fullName, term),
          ilike(users.email, term),
          ilike(users.zaloName, term),
          ilike(users.ctvCode, term),
        )!,
      );
    }

    const [ctvRows, allLeads] = await Promise.all([
      db
        .select()
        .from(users)
        .where(and(...conditions))
        .orderBy(asc(users.ctvStt), desc(users.createdAt)),
      db.select().from(leads),
    ]);

    const result = ctvRows.map((u) => {
      const owned = allLeads.filter((l) => l.assignedCtvId === u.id);
      const pendingCount = owned.filter((l) => l.statusName === pendingName).length;
      return {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        zaloName: u.zaloName,
        phone: u.phone,
        status: u.status,
        ctvStt: u.ctvStt,
        ctvCode: u.ctvCode,
        joinedAt: u.joinedAt,
        createdAt: u.createdAt,
        totalReceived: owned.length,
        totalProcessed: owned.length - pendingCount,
        pendingCount,
      };
    });

    res.json({ ctvs: result });
  } catch (err) {
    console.error('List CTVs error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách CTV.' });
  }
});

router.post('/ctvs/:id/approve', async (req: AuthRequest, res) => {
  const admin = req.currentUser!;
  const ctvId = Number(req.params.id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ctvRes = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [ctvId]);
    const ctv = ctvRes.rows[0];
    if (!ctv || ctv.role !== 'ctv') {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Không tìm thấy CTV.' });
      return;
    }

    let nextStt = ctv.ctv_stt as number | null;
    let nextCode = ctv.ctv_code as string | null;
    if (!nextStt) {
      const maxRes = await client.query(
        'SELECT COALESCE(MAX(ctv_stt), 0)::int AS max_stt FROM users',
      );
      nextStt = (maxRes.rows[0]?.max_stt ?? 0) + 1;
      nextCode = `CTV-${String(nextStt).padStart(3, '0')}`;
    }

    const updatedRes = await client.query(
      `UPDATE users
       SET status = 'active',
           ctv_stt = $1,
           ctv_code = $2,
           joined_at = COALESCE(joined_at, NOW()),
           updated_at = NOW()
       WHERE id = $3
       RETURNING id, email, full_name, zalo_name, phone, status, ctv_stt, ctv_code, joined_at`,
      [nextStt, nextCode, ctvId],
    );

    await client.query(
      `INSERT INTO activity_logs (actor_user_id, actor_name, actor_role, target_user_id, action, detail)
       VALUES ($1, $2, 'admin', $3, 'approve_ctv', $4)`,
      [
        admin.id,
        admin.fullName,
        ctvId,
        `Admin duyệt tài khoản CTV ${ctv.full_name} (${ctv.email}) -> Mã ${nextCode} (STT ${nextStt}).`,
      ],
    );

    await client.query('COMMIT');
    const u = updatedRes.rows[0];
    res.json({
      ctv: {
        id: u.id,
        email: u.email,
        fullName: u.full_name,
        zaloName: u.zalo_name,
        phone: u.phone,
        status: u.status,
        ctvStt: u.ctv_stt,
        ctvCode: u.ctv_code,
        joinedAt: u.joined_at,
      },
      message: `Đã duyệt CTV ${u.full_name} (${u.ctv_code}).`,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Approve CTV error:', err);
    res.status(500).json({ error: 'Không thể duyệt CTV.' });
  } finally {
    client.release();
  }
});

router.post('/ctvs/:id/status', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const ctvId = Number(req.params.id);
    const { status } = req.body as { status?: string };
    const allowed = ['active', 'locked', 'rejected'];
    if (!status || !allowed.includes(status)) {
      res.status(400).json({ error: 'Trạng thái tài khoản không hợp lệ.' });
      return;
    }

    const existing = await db.select().from(users).where(eq(users.id, ctvId));
    const ctv = existing[0];
    if (!ctv || ctv.role !== 'ctv') {
      res.status(404).json({ error: 'Không tìm thấy CTV.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ status, updatedAt: new Date() })
      .where(eq(users.id, ctvId))
      .returning();

    const actionLabel =
      status === 'locked' ? 'lock_ctv' : status === 'rejected' ? 'reject_ctv' : 'unlock_ctv';
    const actionText =
      status === 'locked' ? 'khóa' : status === 'rejected' ? 'từ chối' : 'mở khóa';

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      targetUserId: ctvId,
      action: actionLabel,
      detail: `Admin ${actionText} tài khoản CTV ${ctv.fullName} (${ctv.email}).`,
    });

    res.json({
      ctv: updated,
      message: `Đã ${actionText} tài khoản ${ctv.fullName}.`,
    });
  } catch (err) {
    console.error('Update CTV status error:', err);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái CTV.' });
  }
});

router.patch('/ctvs/:id', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const ctvId = Number(req.params.id);
    const { fullName, zaloName, phone, ctvStt, ctvCode } = req.body as {
      fullName?: string;
      zaloName?: string;
      phone?: string;
      ctvStt?: number | null;
      ctvCode?: string;
    };

    const existing = await db.select().from(users).where(eq(users.id, ctvId));
    const ctv = existing[0];
    if (!ctv || ctv.role !== 'ctv') {
      res.status(404).json({ error: 'Không tìm thấy CTV.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        fullName: fullName?.trim() || ctv.fullName,
        zaloName: zaloName?.trim() || ctv.zaloName,
        phone: phone !== undefined ? phone.trim() || null : ctv.phone,
        ctvStt: ctvStt !== undefined ? ctvStt : ctv.ctvStt,
        ctvCode: ctvCode?.trim() || ctv.ctvCode,
        updatedAt: new Date(),
      })
      .where(eq(users.id, ctvId))
      .returning();

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      targetUserId: ctvId,
      action: 'edit_ctv',
      detail: `Admin chỉnh sửa thông tin CTV ${updated.fullName} (Mã: ${updated.ctvCode || '-'}, STT: ${updated.ctvStt ?? '-'}).`,
    });

    res.json({ ctv: updated, message: 'Đã cập nhật thông tin CTV.' });
  } catch (err) {
    console.error('Edit CTV error:', err);
    res.status(500).json({ error: 'Không thể cập nhật thông tin CTV (có thể trùng STT hoặc Mã CTV).' });
  }
});

router.get('/ctvs/:id/leads', async (req, res) => {
  try {
    const ctvId = Number(req.params.id);
    const rows = await db
      .select()
      .from(leads)
      .where(eq(leads.assignedCtvId, ctvId))
      .orderBy(desc(leads.assignedAt), desc(leads.id));
    res.json({ leads: rows });
  } catch (err) {
    console.error('Get CTV leads error:', err);
    res.status(500).json({ error: 'Không thể tải lịch sử data của CTV.' });
  }
});

// DATA / LEADS MANAGEMENT
router.get('/leads', async (req, res) => {
  try {
    const { search, status, ctvId, assignment } = req.query as Record<string, string>;
    const conditions = [];

    if (status && status !== 'all') {
      conditions.push(eq(leads.statusName, status));
    }
    if (ctvId && ctvId !== 'all') {
      conditions.push(eq(leads.assignedCtvId, Number(ctvId)));
    }
    if (assignment === 'assigned') {
      conditions.push(or(sql`${leads.assignedCtvId} IS NOT NULL`, sql`${leads.assignedCtvStt} IS NOT NULL`)!);
    } else if (assignment === 'unassigned') {
      conditions.push(and(sql`${leads.assignedCtvId} IS NULL`, sql`${leads.assignedCtvStt} IS NULL`)!);
    }
    if (search?.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push(
        or(
          ilike(leads.customerName, term),
          ilike(leads.phone, term),
          ilike(leads.dataCode, term),
          ilike(leads.assignedCtvName, term),
        )!,
      );
    }

    const rows = await db
      .select()
      .from(leads)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(leads.sheetRowNumber), asc(leads.id))
      .limit(500);

    res.json({ leads: rows });
  } catch (err) {
    console.error('Admin list leads error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách data.' });
  }
});

router.get('/leads/:id/history', async (req, res) => {
  try {
    const leadId = Number(req.params.id);
    const rows = await db
      .select()
      .from(leadHistory)
      .where(eq(leadHistory.leadId, leadId))
      .orderBy(desc(leadHistory.createdAt));
    res.json({ history: rows });
  } catch (err) {
    console.error('Lead history error:', err);
    res.status(500).json({ error: 'Không thể tải lịch sử xử lý data.' });
  }
});

router.post('/leads/:id/revoke', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const leadId = Number(req.params.id);
    const { reason } = req.body as { reason?: string };

    const existing = await db.select().from(leads).where(eq(leads.id, leadId));
    const lead = existing[0];
    if (!lead) {
      res.status(404).json({ error: 'Không tìm thấy data.' });
      return;
    }

    const pendingRow = await db
      .select()
      .from(dataStatuses)
      .where(eq(dataStatuses.isDefaultPending, true))
      .limit(1);
    const pendingName = pendingRow[0]?.name || 'Chưa liên hệ';

    const previousOwner = lead.assignedCtvName || 'Không rõ';

    const [updated] = await db
      .update(leads)
      .set({
        assignedCtvId: null,
        assignedCtvStt: null,
        assignedCtvName: null,
        statusName: pendingName,
        assignedAt: null,
        updatedAt: new Date(),
        updatedByUserId: admin.id,
      })
      .where(eq(leads.id, leadId))
      .returning();

    await db.insert(leadHistory).values({
      leadId: updated.id,
      actorUserId: admin.id,
      actorName: admin.fullName,
      action: 'revoked',
      fromStatus: lead.statusName,
      toStatus: pendingName,
      note: reason?.trim() || `Thu hồi từ CTV ${previousOwner}`,
    });

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      targetUserId: lead.assignedCtvId,
      action: 'revoke_lead',
      detail: `Admin thu hồi data ${lead.dataCode} (${lead.customerName}) từ CTV ${previousOwner}. Lý do: ${reason?.trim() || 'Điều phối lại'}.`,
    });

    const settingsRows = await db.select().from(sheetSettings).where(eq(sheetSettings.id, 1));
    if (settingsRows[0] && isSheetsConfigured(settingsRows[0]) && updated.sheetRowNumber) {
      try {
        await syncLeadWriteBackToSheets(settingsRows[0], updated, 'updateStatus');
      } catch (err) {
        console.warn('Sheet sync on revoke failed:', err);
      }
    }

    res.json({ lead: updated, message: `Đã thu hồi data ${updated.dataCode} về kho chưa cấp.` });
  } catch (err) {
    console.error('Revoke lead error:', err);
    res.status(500).json({ error: 'Không thể thu hồi data.' });
  }
});

router.post('/leads/:id/reassign', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const leadId = Number(req.params.id);
    const { targetCtvId, note } = req.body as { targetCtvId?: number; note?: string };

    if (!targetCtvId) {
      res.status(400).json({ error: 'Vui lòng chọn CTV đích.' });
      return;
    }

    const [leadRows, ctvRows] = await Promise.all([
      db.select().from(leads).where(eq(leads.id, leadId)),
      db.select().from(users).where(eq(users.id, Number(targetCtvId))),
    ]);
    const lead = leadRows[0];
    const targetCtv = ctvRows[0];
    if (!lead || !targetCtv) {
      res.status(404).json({ error: 'Không tìm thấy data hoặc CTV.' });
      return;
    }

    const ctvDisplay = targetCtv.zaloName || targetCtv.fullName;
    const [updated] = await db
      .update(leads)
      .set({
        assignedCtvId: targetCtv.id,
        assignedCtvStt: targetCtv.ctvStt,
        assignedCtvName: ctvDisplay,
        assignedAt: new Date(),
        updatedAt: new Date(),
        updatedByUserId: admin.id,
      })
      .where(eq(leads.id, leadId))
      .returning();

    await db.insert(leadHistory).values({
      leadId: updated.id,
      actorUserId: admin.id,
      actorName: admin.fullName,
      action: 'reassigned',
      fromStatus: lead.statusName,
      toStatus: updated.statusName,
      note: note?.trim() || `Chuyển giao cho CTV ${targetCtv.ctvCode || ctvDisplay}`,
    });

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      targetUserId: targetCtv.id,
      action: 'reassign_lead',
      detail: `Admin điều chuyển data ${lead.dataCode} (${lead.customerName}) sang CTV ${targetCtv.ctvCode || ctvDisplay}.`,
    });

    const settingsRows = await db.select().from(sheetSettings).where(eq(sheetSettings.id, 1));
    if (settingsRows[0] && isSheetsConfigured(settingsRows[0]) && updated.sheetRowNumber) {
      try {
        await syncLeadWriteBackToSheets(settingsRows[0], updated, 'updateStatus');
      } catch (err) {
        console.warn('Sheet sync on reassign failed:', err);
      }
    }

    res.json({ lead: updated, message: `Đã chuyển data ${updated.dataCode} sang ${ctvDisplay}.` });
  } catch (err) {
    console.error('Reassign lead error:', err);
    res.status(500).json({ error: 'Không thể điều chuyển data.' });
  }
});

router.post('/leads/import', async (req: AuthRequest, res) => {
  const admin = req.currentUser!;
  const { items } = req.body as {
    items?: Array<{ customerName: string; phone: string; extraInfo?: string; stt?: string }>;
  };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Danh sách data nhập vào không hợp lệ.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const maxIdRes = await client.query('SELECT COALESCE(MAX(id), 0)::int AS max_id FROM leads');
    let seq = (maxIdRes.rows[0]?.max_id ?? 0) + 1;
    let imported = 0;

    for (const item of items) {
      const name = (item.customerName || '').trim();
      const phone = (item.phone || '').trim();
      if (!name || !phone) continue;

      const dataCode = `DT-${String(seq).padStart(4, '0')}`;
      seq++;

      const insertRes = await client.query(
        `INSERT INTO leads (data_code, stt, customer_name, phone, extra_info, status_name, sheet_sync_status)
         VALUES ($1, $2, $3, $4, $5, 'Chưa liên hệ', 'synced')
         ON CONFLICT (data_code) DO NOTHING
         RETURNING id`,
        [dataCode, item.stt?.trim() || String(seq - 1), name, phone, item.extraInfo?.trim() || null],
      );

      if (insertRes.rows[0]) {
        await client.query(
          `INSERT INTO lead_history (lead_id, actor_user_id, actor_name, action, to_status, note)
           VALUES ($1, $2, $3, 'imported', 'Chưa liên hệ', 'Admin nhập trực tiếp vào hệ thống')`,
          [insertRes.rows[0].id, admin.id, admin.fullName],
        );
        imported++;
      }
    }

    await client.query(
      `INSERT INTO activity_logs (actor_user_id, actor_name, actor_role, action, detail)
       VALUES ($1, $2, 'admin', 'import_leads', $3)`,
      [admin.id, admin.fullName, `Admin nhập thủ công ${imported} data khách hàng mới.`],
    );

    await client.query('COMMIT');
    res.status(201).json({ imported, message: `Đã thêm ${imported} data mới vào hệ thống.` });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Import leads error:', err);
    res.status(500).json({ error: 'Không thể nhập danh sách data.' });
  } finally {
    client.release();
  }
});

// BACKUP EXPORT
router.get('/backup', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const [ctvRows, leadRows, historyRows, statusRows, requestRows] = await Promise.all([
      db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          zaloName: users.zaloName,
          phone: users.phone,
          role: users.role,
          status: users.status,
          ctvStt: users.ctvStt,
          ctvCode: users.ctvCode,
          joinedAt: users.joinedAt,
        })
        .from(users),
      db.select().from(leads),
      db.select().from(leadHistory),
      db.select().from(dataStatuses),
      db.select().from(requests),
    ]);

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'export_backup',
      detail: `Admin xuất bản sao lưu dữ liệu hệ thống (${leadRows.length} data, ${ctvRows.length} tài khoản).`,
    });

    res.json({
      exportedAt: new Date().toISOString(),
      system: 'CTV DATA NGUYÊN',
      users: ctvRows,
      leads: leadRows,
      leadHistory: historyRows,
      dataStatuses: statusRows,
      requests: requestRows,
    });
  } catch (err) {
    console.error('Backup error:', err);
    res.status(500).json({ error: 'Không thể tạo bản sao lưu.' });
  }
});

// CONFIGURABLE DATA STATUSES
router.get('/statuses', async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(dataStatuses)
      .orderBy(asc(dataStatuses.sortOrder), asc(dataStatuses.id));
    res.json({ statuses: rows });
  } catch (err) {
    console.error('Get statuses error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách trạng thái.' });
  }
});

router.post('/statuses', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const { name, color, sortOrder } = req.body as {
      name?: string;
      color?: string;
      sortOrder?: number;
    };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Tên trạng thái không được để trống.' });
      return;
    }

    const [created] = await db
      .insert(dataStatuses)
      .values({
        name: name.trim(),
        color: color || 'slate',
        sortOrder: sortOrder ?? 99,
        isDefaultPending: false,
        isHidden: false,
      })
      .returning();

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'create_status',
      detail: `Admin thêm trạng thái data mới: "${created.name}".`,
    });

    res.status(201).json({ status: created, message: `Đã thêm trạng thái "${created.name}".` });
  } catch (err) {
    console.error('Create status error:', err);
    res.status(500).json({ error: 'Không thể thêm trạng thái (có thể tên đã tồn tại).' });
  }
});

router.patch('/statuses/:id', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const id = Number(req.params.id);
    const { name, color, sortOrder, isHidden } = req.body as {
      name?: string;
      color?: string;
      sortOrder?: number;
      isHidden?: boolean;
    };

    const existing = await db.select().from(dataStatuses).where(eq(dataStatuses.id, id));
    const current = existing[0];
    if (!current) {
      res.status(404).json({ error: 'Không tìm thấy trạng thái.' });
      return;
    }
    if (current.isDefaultPending && isHidden) {
      res.status(400).json({ error: 'Không thể ẩn trạng thái mặc định "Chưa liên hệ".' });
      return;
    }

    const newName = name?.trim() || current.name;
    const [updated] = await db
      .update(dataStatuses)
      .set({
        name: newName,
        color: color || current.color,
        sortOrder: sortOrder !== undefined ? sortOrder : current.sortOrder,
        isHidden: isHidden !== undefined ? isHidden : current.isHidden,
      })
      .where(eq(dataStatuses.id, id))
      .returning();

    // Keep leads in sync if renamed
    if (newName !== current.name) {
      await db
        .update(leads)
        .set({ statusName: newName })
        .where(eq(leads.statusName, current.name));
    }

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'update_status_config',
      detail: `Admin cập nhật trạng thái "${current.name}" -> "${updated.name}" (Ẩn: ${updated.isHidden ? 'Có' : 'Không'}).`,
    });

    res.json({ status: updated, message: 'Đã cập nhật trạng thái.' });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái.' });
  }
});

router.delete('/statuses/:id', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const id = Number(req.params.id);
    const existing = await db.select().from(dataStatuses).where(eq(dataStatuses.id, id));
    const current = existing[0];
    if (!current) {
      res.status(404).json({ error: 'Không tìm thấy trạng thái.' });
      return;
    }
    if (current.isDefaultPending) {
      res.status(400).json({ error: 'Không thể xóa trạng thái mặc định.' });
      return;
    }

    const usedInLeads = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(eq(leads.statusName, current.name));
    const usedInHistory = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leadHistory)
      .where(or(eq(leadHistory.toStatus, current.name), eq(leadHistory.fromStatus, current.name)));

    if ((usedInLeads[0]?.count ?? 0) > 0 || (usedInHistory[0]?.count ?? 0) > 0) {
      res.status(409).json({
        error: `Trạng thái "${current.name}" đang được sử dụng trong lịch sử. Vui lòng chọn Ẩn trạng thái thay vì xóa.`,
      });
      return;
    }

    await db.delete(dataStatuses).where(eq(dataStatuses.id, id));
    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'delete_status_config',
      detail: `Admin xóa trạng thái chưa sử dụng: "${current.name}".`,
    });
    res.json({ ok: true, message: `Đã xóa trạng thái "${current.name}".` });
  } catch (err) {
    console.error('Delete status error:', err);
    res.status(500).json({ error: 'Không thể xóa trạng thái.' });
  }
});

// ADMIN REQUESTS / LEAVE MANAGEMENT
router.get('/requests', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: requests.id,
        ctvId: requests.ctvId,
        ctvName: users.fullName,
        ctvCode: users.ctvCode,
        ctvZalo: users.zaloName,
        type: requests.type,
        title: requests.title,
        content: requests.content,
        leadId: requests.leadId,
        leaveStartDate: requests.leaveStartDate,
        leaveEndDate: requests.leaveEndDate,
        status: requests.status,
        adminNote: requests.adminNote,
        reviewedAt: requests.reviewedAt,
        createdAt: requests.createdAt,
      })
      .from(requests)
      .innerJoin(users, eq(requests.ctvId, users.id))
      .orderBy(desc(requests.createdAt));

    res.json({ requests: rows });
  } catch (err) {
    console.error('Admin requests error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách yêu cầu.' });
  }
});

router.post('/requests/:id/review', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const reqId = Number(req.params.id);
    const { status, adminNote } = req.body as { status?: string; adminNote?: string };
    if (status !== 'approved' && status !== 'rejected') {
      res.status(400).json({ error: 'Trạng thái duyệt phải là approved hoặc rejected.' });
      return;
    }

    const [updated] = await db
      .update(requests)
      .set({
        status,
        adminNote: adminNote?.trim() || null,
        reviewedBy: admin.id,
        reviewedAt: new Date(),
        ctvSeenResponse: false,
      })
      .where(eq(requests.id, reqId))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Không tìm thấy yêu cầu.' });
      return;
    }

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      targetUserId: updated.ctvId,
      action: 'review_request',
      detail: `Admin ${status === 'approved' ? 'duyệt' : 'từ chối'} yêu cầu "${updated.title}". Phản hồi: ${adminNote?.trim() || 'Không có ghi chú'}.`,
    });

    res.json({ request: updated, message: 'Đã cập nhật phản hồi yêu cầu.' });
  } catch (err) {
    console.error('Review request error:', err);
    res.status(500).json({ error: 'Không thể xử lý yêu cầu.' });
  }
});

// ACTIVITY LOGS (Immutable audit logs)
router.get('/logs', async (req, res) => {
  try {
    const { ctvId, date } = req.query as Record<string, string>;
    const conditions = [];
    if (ctvId && ctvId !== 'all') {
      const uid = Number(ctvId);
      conditions.push(or(eq(activityLogs.actorUserId, uid), eq(activityLogs.targetUserId, uid))!);
    }
    if (date) {
      conditions.push(sql`DATE(${activityLogs.createdAt}) = ${date}`);
    }

    const rows = await db
      .select()
      .from(activityLogs)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(activityLogs.createdAt))
      .limit(300);

    res.json({ logs: rows });
  } catch (err) {
    console.error('Activity logs error:', err);
    res.status(500).json({ error: 'Không thể tải nhật ký hoạt động.' });
  }
});

// GOOGLE SHEETS SETTINGS & SYNC
router.get('/sheets-settings', async (_req, res) => {
  try {
    const rows = await db.select().from(sheetSettings).where(eq(sheetSettings.id, 1));
    const s = rows[0];
    res.json({
      settings: s
        ? {
            connectionMode: s.connectionMode,
            spreadsheetId: s.spreadsheetId,
            sheetName: s.sheetName,
            appsScriptUrl: s.appsScriptUrl,
            serviceAccountEmail: s.serviceAccountEmail,
            hasServiceAccountKey: Boolean(s.serviceAccountPrivateKey?.trim()),
            startRow: s.startRow,
            colStt: s.colStt,
            colCustomerName: s.colCustomerName,
            colPhone: s.colPhone,
            colExtraInfo: s.colExtraInfo,
            colCtvStt: s.colCtvStt,
            colCtvName: s.colCtvName,
            colStatus: s.colStatus,
            colAssignedAt: s.colAssignedAt,
            lastSyncAt: s.lastSyncAt,
            lastSyncStatus: s.lastSyncStatus,
            lastSyncMessage: s.lastSyncMessage,
          }
        : null,
      appsScriptTemplate: APPS_SCRIPT_TEMPLATE,
    });
  } catch (err) {
    console.error('Get sheets settings error:', err);
    res.status(500).json({ error: 'Không thể tải cấu hình Google Sheets.' });
  }
});

router.put('/sheets-settings', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const body = req.body as Record<string, unknown>;
    const existingRows = await db.select().from(sheetSettings).where(eq(sheetSettings.id, 1));
    const existing = existingRows[0];

    const connectionMode =
      body.connectionMode === 'sheets_api' ? 'sheets_api' : 'apps_script';
    const appsScriptUrl = String(body.appsScriptUrl ?? existing?.appsScriptUrl ?? '').trim();
    if (connectionMode === 'apps_script' && appsScriptUrl) {
      validateAppsScriptUrl(appsScriptUrl);
    }

    const newPrivateKey = String(body.serviceAccountPrivateKey ?? '').trim();

    const [updated] = await db
      .update(sheetSettings)
      .set({
        connectionMode,
        spreadsheetId: String(body.spreadsheetId ?? existing?.spreadsheetId ?? '').trim(),
        sheetName: String(body.sheetName ?? existing?.sheetName ?? 'Trang tính1').trim(),
        appsScriptUrl,
        serviceAccountEmail: String(
          body.serviceAccountEmail ?? existing?.serviceAccountEmail ?? '',
        ).trim(),
        serviceAccountPrivateKey: newPrivateKey || existing?.serviceAccountPrivateKey || '',
        startRow: Math.max(1, Number(body.startRow ?? existing?.startRow ?? 680)),
        colStt: String(body.colStt ?? existing?.colStt ?? 'A').trim().toUpperCase(),
        colCustomerName: String(body.colCustomerName ?? existing?.colCustomerName ?? 'B')
          .trim()
          .toUpperCase(),
        colPhone: String(body.colPhone ?? existing?.colPhone ?? 'C').trim().toUpperCase(),
        colExtraInfo: String(body.colExtraInfo ?? existing?.colExtraInfo ?? 'D')
          .trim()
          .toUpperCase(),
        colCtvStt: String(body.colCtvStt ?? existing?.colCtvStt ?? 'E').trim().toUpperCase(),
        colCtvName: String(body.colCtvName ?? existing?.colCtvName ?? 'F').trim().toUpperCase(),
        colStatus: String(body.colStatus ?? existing?.colStatus ?? 'G').trim().toUpperCase(),
        colAssignedAt: String(body.colAssignedAt ?? existing?.colAssignedAt ?? 'H')
          .trim()
          .toUpperCase(),
        updatedAt: new Date(),
      })
      .where(eq(sheetSettings.id, 1))
      .returning();

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'update_sheets_settings',
      detail: `Admin cập nhật cấu hình kết nối Google Sheets (Chế độ: ${connectionMode}, Dòng bắt đầu: ${updated.startRow}).`,
    });

    res.json({
      message: 'Đã lưu cấu hình Google Sheets.',
      hasServiceAccountKey: Boolean(updated.serviceAccountPrivateKey?.trim()),
    });
  } catch (err) {
    console.error('Save sheets settings error:', err);
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể lưu cấu hình Google Sheets.',
    });
  }
});

router.post('/sheets/test', async (_req, res) => {
  try {
    const rows = await db.select().from(sheetSettings).where(eq(sheetSettings.id, 1));
    if (!rows[0]) {
      res.status(404).json({ error: 'Chưa có cấu hình Google Sheets.' });
      return;
    }
    const result = await testSheetsConnection(rows[0]);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Kiểm tra kết nối thất bại.';
    res.status(400).json({ ok: false, error: msg });
  }
});

router.post('/sheets/sync', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const result = await runPullSyncIntoDb(admin.id, admin.fullName);
    res.json({
      ok: true,
      ...result,
      message: `Đồng bộ hoàn tất: thêm mới ${result.imported} data, giữ nguyên ${result.skippedExisting} data cũ.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Đồng bộ Google Sheets thất bại.';
    res.status(400).json({ ok: false, error: msg });
  }
});

router.post('/sheets/retry-errors', async (req: AuthRequest, res) => {
  try {
    const admin = req.currentUser!;
    const settingsRows = await db.select().from(sheetSettings).where(eq(sheetSettings.id, 1));
    const settings = settingsRows[0];
    if (!settings || !isSheetsConfigured(settings)) {
      res.status(400).json({ error: 'Chưa cấu hình Google Sheets.' });
      return;
    }

    const failedLeads = await db
      .select()
      .from(leads)
      .where(eq(leads.sheetSyncStatus, 'error'));

    let fixed = 0;
    let stillFailed = 0;
    for (const lead of failedLeads) {
      if (!lead.sheetRowNumber) continue;
      try {
        await syncLeadWriteBackToSheets(settings, lead, 'updateStatus');
        await db
          .update(leads)
          .set({ sheetSyncStatus: 'synced', sheetSyncError: null })
          .where(eq(leads.id, lead.id));
        fixed++;
      } catch (e) {
        stillFailed++;
        const msg = e instanceof Error ? e.message : 'Lỗi đồng bộ';
        await db
          .update(leads)
          .set({ sheetSyncError: msg })
          .where(eq(leads.id, lead.id));
      }
    }

    await db.insert(activityLogs).values({
      actorUserId: admin.id,
      actorName: admin.fullName,
      actorRole: 'admin',
      action: 'retry_sheet_sync',
      detail: `Admin phục hồi đồng bộ Google Sheets: thành công ${fixed} dòng, còn lỗi ${stillFailed} dòng.`,
    });

    res.json({
      fixed,
      stillFailed,
      message: `Phục hồi đồng bộ: ${fixed} thành công, ${stillFailed} vẫn lỗi.`,
    });
  } catch (err) {
    console.error('Retry sheet sync error:', err);
    res.status(500).json({ error: 'Không thể chạy phục hồi đồng bộ.' });
  }
});

export default router;
