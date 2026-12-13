import { Router } from 'express';
import { and, asc, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { db, pool } from '../../db/index.ts';
import {
  activityLogs,
  dataStatuses,
  leadHistory,
  leads,
  requests,
  sheetSettings,
} from '../../db/schema.ts';
import { requireActiveUser, type AuthRequest } from '../../middleware/auth.ts';
import { isSheetsConfigured, syncLeadWriteBackToSheets } from '../sheets.ts';

const router = Router();

async function getPendingStatusName(): Promise<string> {
  const rows = await db
    .select()
    .from(dataStatuses)
    .where(eq(dataStatuses.isDefaultPending, true))
    .limit(1);
  return rows[0]?.name || 'Chưa liên hệ';
}

router.get('/dashboard', requireActiveUser, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const pendingName = await getPendingStatusName();

    const [statuses, ctvLeads, availableCountRes, unreadRes] = await Promise.all([
      db
        .select()
        .from(dataStatuses)
        .where(eq(dataStatuses.isHidden, false))
        .orderBy(asc(dataStatuses.sortOrder), asc(dataStatuses.id)),
      db
        .select()
        .from(leads)
        .where(eq(leads.assignedCtvId, user.id))
        .orderBy(desc(leads.assignedAt), desc(leads.id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(leads)
        .where(
          and(
            sql`${leads.assignedCtvId} IS NULL`,
            sql`${leads.assignedCtvStt} IS NULL`,
            eq(leads.statusName, pendingName),
          ),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(requests)
        .where(and(eq(requests.ctvId, user.id), eq(requests.ctvSeenResponse, false))),
    ]);

    const pendingLead = ctvLeads.find((l) => l.statusName === pendingName) || null;
    const latestLead = pendingLead || ctvLeads[0] || null;

    const totalReceived = ctvLeads.length;
    const pendingCount = ctvLeads.filter((l) => l.statusName === pendingName).length;
    const totalUpdated = totalReceived - pendingCount;
    const interestedCount = ctvLeads.filter((l) => l.statusName === 'Quan tâm').length;
    const noAnswerCount = ctvLeads.filter((l) => l.statusName === 'Không nghe máy').length;
    const noNeedCount = ctvLeads.filter((l) => l.statusName === 'Không có nhu cầu').length;

    // State A: totalReceived === 0 -> canClaimFirst
    // State B: pendingLead !== null -> mustUpdateCurrent
    // State C: totalReceived > 0 && pendingLead === null -> canClaimNext
    const claimState: 'first' | 'locked' | 'next' =
      pendingLead !== null ? 'locked' : totalReceived === 0 ? 'first' : 'next';

    res.json({
      pendingStatusName: pendingName,
      claimState,
      currentLead: latestLead,
      availableLeadsCount: availableCountRes[0]?.count ?? 0,
      unreadNotifications: unreadRes[0]?.count ?? 0,
      statuses,
      stats: {
        totalReceived,
        totalUpdated,
        pendingCount,
        interestedCount,
        noAnswerCount,
        noNeedCount,
      },
    });
  } catch (err) {
    console.error('CTV dashboard error:', err);
    res.status(500).json({ error: 'Không thể tải bảng điều khiển CTV.' });
  }
});

// ATOMIC 1-1 DATA CLAIM ENDPOINT
router.post('/claim-lead', requireActiveUser, async (req: AuthRequest, res) => {
  const user = req.currentUser!;
  const pendingName = await getPendingStatusName();
  const client = await pool.connect();
  let claimedLead: typeof leads.$inferSelect | null = null;

  try {
    await client.query('BEGIN');

    // 1. Lock the CTV user row so concurrent requests from 2 devices/tabs serialize cleanly
    const userRes = await client.query(
      'SELECT * FROM users WHERE id = $1 FOR UPDATE',
      [user.id],
    );
    const lockedUser = userRes.rows[0];
    if (!lockedUser || lockedUser.status !== 'active') {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Tài khoản của bạn không ở trạng thái hoạt động.' });
      return;
    }

    // 2. Verify CTV does NOT have any pending ("Chưa liên hệ") lead
    const existingPending = await client.query(
      'SELECT id, data_code FROM leads WHERE assigned_ctv_id = $1 AND status_name = $2 LIMIT 1',
      [user.id, pendingName],
    );
    if (existingPending.rows.length > 0) {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: 'Bạn cần cập nhật trạng thái data hiện tại trước khi nhận data tiếp theo.',
        pendingDataCode: existingPending.rows[0].data_code,
      });
      return;
    }

    // 3. Atomically pick & lock the next available unassigned lead using SKIP LOCKED
    const nextLeadRes = await client.query(
      `SELECT * FROM leads
       WHERE assigned_ctv_id IS NULL
         AND assigned_ctv_stt IS NULL
         AND status_name = $1
       ORDER BY COALESCE(sheet_row_number, id) ASC, id ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [pendingName],
    );

    if (nextLeadRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({
        empty: true,
        error: 'Hiện tại không còn data chưa phân công trong hệ thống.',
      });
      return;
    }

    const targetLead = nextLeadRes.rows[0];
    const ctvDisplayName = lockedUser.zalo_name || lockedUser.full_name;

    // 4. Assign lead to this CTV
    const updateRes = await client.query(
      `UPDATE leads
       SET assigned_ctv_id = $1,
           assigned_ctv_stt = $2,
           assigned_ctv_name = $3,
           status_name = $4,
           assigned_at = NOW(),
           updated_at = NOW(),
           updated_by_user_id = $1,
           sheet_sync_status = 'synced',
           sheet_sync_error = NULL
       WHERE id = $5
       RETURNING *`,
      [user.id, lockedUser.ctv_stt, ctvDisplayName, pendingName, targetLead.id],
    );
    const row = updateRes.rows[0];
    claimedLead = {
      id: row.id,
      dataCode: row.data_code,
      sheetRowNumber: row.sheet_row_number,
      stt: row.stt,
      customerName: row.customer_name,
      phone: row.phone,
      extraInfo: row.extra_info,
      assignedCtvId: row.assigned_ctv_id,
      assignedCtvStt: row.assigned_ctv_stt,
      assignedCtvName: row.assigned_ctv_name,
      statusName: row.status_name,
      assignedAt: row.assigned_at,
      updatedAt: row.updated_at,
      updatedByUserId: row.updated_by_user_id,
      sheetSyncStatus: row.sheet_sync_status,
      sheetSyncError: row.sheet_sync_error,
      createdAt: row.created_at,
    };

    // 5. Record immutable history and activity log
    await client.query(
      `INSERT INTO lead_history (lead_id, actor_user_id, actor_name, action, to_status, note)
       VALUES ($1, $2, $3, 'assigned', $4, $5)`,
      [
        claimedLead.id,
        user.id,
        ctvDisplayName,
        pendingName,
        `Cấp data 1-1 cho CTV ${lockedUser.ctv_code || ctvDisplayName} (STT: ${lockedUser.ctv_stt ?? '-'})`,
      ],
    );

    await client.query(
      `INSERT INTO activity_logs (actor_user_id, actor_name, actor_role, action, detail)
       VALUES ($1, $2, 'ctv', 'claim_lead', $3)`,
      [
        user.id,
        lockedUser.full_name,
        `CTV ${lockedUser.ctv_code || lockedUser.full_name} nhận data ${claimedLead.dataCode} (${claimedLead.customerName}).`,
      ],
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Claim lead transaction error:', err);
    res.status(500).json({ error: 'Không thể cấp data do lỗi hệ thống. Vui lòng thử lại.' });
    return;
  } finally {
    client.release();
  }

  // 6. Sync assignment back to Google Sheets if configured
  let sheetWarning: string | null = null;
  if (claimedLead && claimedLead.sheetRowNumber) {
    const settingsRows = await db
      .select()
      .from(sheetSettings)
      .where(eq(sheetSettings.id, 1));
    const settings = settingsRows[0];
    if (settings && isSheetsConfigured(settings)) {
      try {
        await syncLeadWriteBackToSheets(settings, claimedLead, 'assign');
      } catch (syncErr) {
        const msg =
          syncErr instanceof Error ? syncErr.message : 'Lỗi đồng bộ Google Sheets';
        if (msg.includes('đã có CTV STT')) {
          // Sheet already had an owner outside DB -> rollback DB assignment cleanly!
          await db
            .update(leads)
            .set({
              assignedCtvId: null,
              assignedCtvStt: null,
              assignedCtvName: null,
              assignedAt: null,
              sheetSyncStatus: 'error',
              sheetSyncError: msg,
            })
            .where(eq(leads.id, claimedLead.id));
          res.status(409).json({
            error: `Data dòng ${claimedLead.sheetRowNumber} đã được phân công trên Google Sheets. Vui lòng nhấn Nhận data lại để lấy dòng tiếp theo.`,
          });
          return;
        }
        sheetWarning = `Đã cấp data thành công, nhưng đồng bộ lên Google Sheets gặp lỗi: ${msg}`;
        await db
          .update(leads)
          .set({
            sheetSyncStatus: 'error',
            sheetSyncError: msg,
          })
          .where(eq(leads.id, claimedLead.id));
        claimedLead.sheetSyncStatus = 'error';
        claimedLead.sheetSyncError = msg;
      }
    }
  }

  res.json({
    lead: claimedLead,
    message: 'Nhận data thành công!',
    sheetWarning,
  });
});

// UPDATE LEAD STATUS ENDPOINT
router.post('/leads/:id/status', requireActiveUser, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const leadId = Number(req.params.id);
    const { statusName, note } = req.body as { statusName?: string; note?: string };

    if (!leadId || Number.isNaN(leadId)) {
      res.status(400).json({ error: 'Mã data không hợp lệ.' });
      return;
    }
    if (!statusName?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn trạng thái xử lý.' });
      return;
    }

    const pendingName = await getPendingStatusName();
    const targetStatus = statusName.trim();
    if (targetStatus === pendingName) {
      res.status(400).json({
        error: `Vui lòng chọn một trạng thái xử lý khác "${pendingName}" để hoàn tất bước cập nhật.`,
      });
      return;
    }

    const validStatuses = await db
      .select()
      .from(dataStatuses)
      .where(and(eq(dataStatuses.name, targetStatus), eq(dataStatuses.isHidden, false)));
    if (!validStatuses[0]) {
      res.status(400).json({ error: 'Trạng thái được chọn không tồn tại hoặc đã bị ẩn.' });
      return;
    }

    const existingLead = await db.select().from(leads).where(eq(leads.id, leadId));
    const lead = existingLead[0];
    if (!lead) {
      res.status(404).json({ error: 'Không tìm thấy data.' });
      return;
    }
    if (lead.assignedCtvId !== user.id) {
      res.status(403).json({ error: 'Bạn không có quyền cập nhật data của CTV khác.' });
      return;
    }

    const [updated] = await db
      .update(leads)
      .set({
        statusName: targetStatus,
        updatedAt: new Date(),
        updatedByUserId: user.id,
      })
      .where(eq(leads.id, leadId))
      .returning();

    await db.insert(leadHistory).values({
      leadId: updated.id,
      actorUserId: user.id,
      actorName: user.zaloName || user.fullName,
      action: 'status_updated',
      fromStatus: lead.statusName,
      toStatus: targetStatus,
      note: note?.trim() || null,
    });

    await db.insert(activityLogs).values({
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: 'ctv',
      action: 'update_lead_status',
      detail: `CTV ${user.ctvCode || user.fullName} cập nhật ${updated.dataCode} (${updated.customerName}): "${lead.statusName}" -> "${targetStatus}".`,
    });

    let sheetWarning: string | null = null;
    if (updated.sheetRowNumber) {
      const settingsRows = await db
        .select()
        .from(sheetSettings)
        .where(eq(sheetSettings.id, 1));
      const settings = settingsRows[0];
      if (settings && isSheetsConfigured(settings)) {
        try {
          await syncLeadWriteBackToSheets(settings, updated, 'updateStatus');
          await db
            .update(leads)
            .set({ sheetSyncStatus: 'synced', sheetSyncError: null })
            .where(eq(leads.id, updated.id));
        } catch (syncErr) {
          const msg =
            syncErr instanceof Error ? syncErr.message : 'Lỗi đồng bộ Google Sheets';
          sheetWarning = `Đã lưu trạng thái trên hệ thống, nhưng đồng bộ Google Sheets thất bại: ${msg}`;
          await db
            .update(leads)
            .set({ sheetSyncStatus: 'error', sheetSyncError: msg })
            .where(eq(leads.id, updated.id));
        }
      }
    }

    res.json({
      lead: updated,
      message: 'Cập nhật trạng thái thành công! Bạn có thể nhấn Nhận data tiếp theo.',
      sheetWarning,
    });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái data.' });
  }
});

// CTV PERSONAL DATA HISTORY (Strictly isolated to req.currentUser.id)
router.get('/history', requireActiveUser, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const { status, search, fromDate, toDate } = req.query as Record<string, string>;

    const conditions = [eq(leads.assignedCtvId, user.id)];
    if (status && status !== 'all') {
      conditions.push(eq(leads.statusName, status));
    }
    if (search?.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push(
        or(
          ilike(leads.customerName, term),
          ilike(leads.phone, term),
          ilike(leads.dataCode, term),
        )!,
      );
    }
    if (fromDate) {
      const d = new Date(fromDate);
      if (!Number.isNaN(d.getTime())) {
        conditions.push(gte(leads.assignedAt, d));
      }
    }
    if (toDate) {
      const d = new Date(toDate);
      if (!Number.isNaN(d.getTime())) {
        d.setHours(23, 59, 59, 999);
        conditions.push(lte(leads.assignedAt, d));
      }
    }

    const rows = await db
      .select()
      .from(leads)
      .where(and(...conditions))
      .orderBy(desc(leads.assignedAt), desc(leads.id));

    res.json({ leads: rows });
  } catch (err) {
    console.error('CTV history error:', err);
    res.status(500).json({ error: 'Không thể tải lịch sử data.' });
  }
});

// CTV REQUESTS & LEAVE
router.get('/requests', requireActiveUser, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const rows = await db
      .select()
      .from(requests)
      .where(eq(requests.ctvId, user.id))
      .orderBy(desc(requests.createdAt));
    res.json({ requests: rows });
  } catch (err) {
    console.error('Get CTV requests error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách yêu cầu.' });
  }
});

router.post('/requests', requireActiveUser, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const { type, title, content, leadId, leaveStartDate, leaveEndDate } = req.body as {
      type?: string;
      title?: string;
      content?: string;
      leadId?: number;
      leaveStartDate?: string;
      leaveEndDate?: string;
    };

    const allowedTypes = ['leave', 'data_issue', 'wrong_info', 'feedback'];
    if (!type || !allowedTypes.includes(type)) {
      res.status(400).json({ error: 'Loại yêu cầu không hợp lệ.' });
      return;
    }
    if (!title?.trim() || !content?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập tiêu đề và nội dung chi tiết.' });
      return;
    }

    let verifiedLeadId: number | null = null;
    if (leadId) {
      const leadCheck = await db
        .select()
        .from(leads)
        .where(and(eq(leads.id, Number(leadId)), eq(leads.assignedCtvId, user.id)));
      if (leadCheck[0]) {
        verifiedLeadId = leadCheck[0].id;
      }
    }

    const [created] = await db
      .insert(requests)
      .values({
        ctvId: user.id,
        type,
        title: title.trim(),
        content: content.trim(),
        leadId: verifiedLeadId,
        leaveStartDate: leaveStartDate || null,
        leaveEndDate: leaveEndDate || null,
        status: 'pending',
        ctvSeenResponse: true,
      })
      .returning();

    await db.insert(activityLogs).values({
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: 'ctv',
      action: 'submit_request',
      detail: `CTV ${user.ctvCode || user.fullName} gửi yêu cầu (${type}): "${title.trim()}".`,
    });

    res.status(201).json({ request: created, message: 'Đã gửi yêu cầu tới Admin.' });
  } catch (err) {
    console.error('Create request error:', err);
    res.status(500).json({ error: 'Không thể gửi yêu cầu.' });
  }
});

router.post('/requests/mark-seen', requireActiveUser, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    await db
      .update(requests)
      .set({ ctvSeenResponse: true })
      .where(eq(requests.ctvId, user.id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark seen error:', err);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái thông báo.' });
  }
});

export default router;
