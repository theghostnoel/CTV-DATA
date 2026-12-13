import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import { activityLogs, leadHistory, leads, sheetSettings } from '../db/schema.ts';
import { validateAppsScriptUrl } from './security.ts';

export type SheetSettingsRow = typeof sheetSettings.$inferSelect;
export type LeadRow = typeof leads.$inferSelect;

export interface SheetRowPayload {
  sheetRowNumber: number;
  stt: string;
  customerName: string;
  phone: string;
  extraInfo: string;
  ctvStt: number | null;
  ctvName: string;
  statusName: string;
  assignedAtRaw: string;
}

export function colLetterToIndex(col: string): number {
  const clean = col.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(clean)) {
    throw new Error(`Tên cột không hợp lệ: "${col}". Vui lòng dùng chữ cái A-Z.`);
  }
  let result = 0;
  for (let i = 0; i < clean.length; i++) {
    result = result * 26 + (clean.charCodeAt(i) - 64);
  }
  return result - 1; // 0-based
}

async function getGoogleAccessToken(
  clientEmail: string,
  privateKeyPem: string,
): Promise<string> {
  if (!clientEmail || !privateKeyPem) {
    throw new Error(
      'Thiếu Service Account Email hoặc Private Key để kết nối Google Sheets API.',
    );
  }
  const normalizedKey = privateKeyPem.replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
  ).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: clientEmail.trim(),
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    }),
  ).toString('base64url');

  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(normalizedKey, 'base64url');
  const jwt = `${unsigned}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(
      `Xác thực Google Service Account thất bại (${tokenRes.status}): ${errText.slice(0, 180)}`,
    );
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Không nhận được access token từ Google OAuth.');
  }
  return tokenJson.access_token;
}

function buildMappingPayload(settings: SheetSettingsRow) {
  return {
    spreadsheetId: settings.spreadsheetId.trim(),
    sheetName: settings.sheetName.trim(),
    startRow: settings.startRow,
    columns: {
      stt: settings.colStt.trim().toUpperCase(),
      customerName: settings.colCustomerName.trim().toUpperCase(),
      phone: settings.colPhone.trim().toUpperCase(),
      extraInfo: settings.colExtraInfo.trim().toUpperCase(),
      ctvStt: settings.colCtvStt.trim().toUpperCase(),
      ctvName: settings.colCtvName.trim().toUpperCase(),
      status: settings.colStatus.trim().toUpperCase(),
      assignedAt: settings.colAssignedAt.trim().toUpperCase(),
    },
  };
}

export function isSheetsConfigured(settings: SheetSettingsRow | undefined): boolean {
  if (!settings) return false;
  if (settings.connectionMode === 'apps_script') {
    return Boolean(settings.appsScriptUrl?.trim());
  }
  return Boolean(
    settings.spreadsheetId?.trim() &&
      settings.serviceAccountEmail?.trim() &&
      settings.serviceAccountPrivateKey?.trim(),
  );
}

export async function testSheetsConnection(
  settings: SheetSettingsRow,
): Promise<{ ok: boolean; message: string; sheetTitle?: string; rowCount?: number }> {
  if (!settings.spreadsheetId.trim()) {
    throw new Error('Vui lòng nhập Google Spreadsheet ID.');
  }
  if (!settings.sheetName.trim()) {
    throw new Error('Vui lòng nhập tên Sheet cần kết nối.');
  }

  if (settings.connectionMode === 'apps_script') {
    const safeUrl = validateAppsScriptUrl(settings.appsScriptUrl);
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'test',
        ...buildMappingPayload(settings),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Google Apps Script phản hồi lỗi HTTP ${res.status}.`);
    }
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      sheetTitle?: string;
      rowCount?: number;
    };
    if (!data.ok) {
      throw new Error(data.error || 'Apps Script trả về kết quả kiểm tra thất bại.');
    }
    return {
      ok: true,
      message: `Kết nối thành công tới sheet "${data.sheetTitle || settings.sheetName}" (${data.rowCount ?? 0} dòng).`,
      sheetTitle: data.sheetTitle || settings.sheetName,
      rowCount: data.rowCount ?? 0,
    };
  }

  const accessToken = await getGoogleAccessToken(
    settings.serviceAccountEmail,
    settings.serviceAccountPrivateKey,
  );
  const spreadsheetId = encodeURIComponent(settings.spreadsheetId.trim());
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=properties.title,sheets.properties`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!metaRes.ok) {
    const errText = await metaRes.text();
    throw new Error(
      `Không thể truy cập Google Spreadsheet (${metaRes.status}). Kiểm tra ID và quyền chia sẻ Service Account. Chi tiết: ${errText.slice(0, 160)}`,
    );
  }
  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: Array<{
      properties?: { title?: string; gridProperties?: { rowCount?: number } };
    }>;
  };
  const targetSheet = meta.sheets?.find(
    (s) => s.properties?.title === settings.sheetName.trim(),
  );
  if (!targetSheet) {
    const available =
      meta.sheets?.map((s) => s.properties?.title).filter(Boolean).join(', ') ||
      'Không rõ';
    throw new Error(
      `Không tìm thấy sheet tên "${settings.sheetName}". Các sheet hiện có: ${available}`,
    );
  }
  return {
    ok: true,
    message: `Kết nối Google Sheets API thành công tới "${meta.properties?.title}" -> "${settings.sheetName}".`,
    sheetTitle: targetSheet.properties?.title,
    rowCount: targetSheet.properties?.gridProperties?.rowCount ?? 0,
  };
}

export async function pullRowsFromSheets(
  settings: SheetSettingsRow,
): Promise<SheetRowPayload[]> {
  if (!settings.spreadsheetId.trim()) {
    throw new Error('Chưa cấu hình Google Spreadsheet ID.');
  }

  if (settings.connectionMode === 'apps_script') {
    const safeUrl = validateAppsScriptUrl(settings.appsScriptUrl);
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'fetch',
        ...buildMappingPayload(settings),
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      throw new Error(`Lỗi kết nối Google Apps Script (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      rows?: SheetRowPayload[];
    };
    if (!data.ok || !Array.isArray(data.rows)) {
      throw new Error(data.error || 'Không thể đọc dữ liệu từ Google Apps Script.');
    }
    return data.rows;
  }

  const accessToken = await getGoogleAccessToken(
    settings.serviceAccountEmail,
    settings.serviceAccountPrivateKey,
  );
  const spreadsheetId = encodeURIComponent(settings.spreadsheetId.trim());
  const startRow = Math.max(1, settings.startRow || 1);
  const range = encodeURIComponent(`'${settings.sheetName.trim()}'!A${startRow}:Z`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(25000),
    },
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Lỗi đọc Google Sheets API (${res.status}): ${errText.slice(0, 180)}`,
    );
  }
  const json = (await res.json()) as { values?: string[][] };
  const rawRows = json.values || [];

  const idxStt = colLetterToIndex(settings.colStt);
  const idxName = colLetterToIndex(settings.colCustomerName);
  const idxPhone = colLetterToIndex(settings.colPhone);
  const idxExtra = colLetterToIndex(settings.colExtraInfo);
  const idxCtvStt = colLetterToIndex(settings.colCtvStt);
  const idxCtvName = colLetterToIndex(settings.colCtvName);
  const idxStatus = colLetterToIndex(settings.colStatus);
  const idxAssignedAt = colLetterToIndex(settings.colAssignedAt);

  const parsed: SheetRowPayload[] = [];
  rawRows.forEach((row, i) => {
    const rowNumber = startRow + i;
    const customerName = (row[idxName] ?? '').toString().trim();
    const phone = (row[idxPhone] ?? '').toString().trim();
    if (!customerName && !phone) return;
    const ctvSttRaw = (row[idxCtvStt] ?? '').toString().trim();
    const ctvSttNum = ctvSttRaw && !Number.isNaN(Number(ctvSttRaw)) ? Number(ctvSttRaw) : null;
    parsed.push({
      sheetRowNumber: rowNumber,
      stt: (row[idxStt] ?? String(rowNumber)).toString().trim(),
      customerName: customerName || 'Khách hàng chưa rõ tên',
      phone: phone || '',
      extraInfo: (row[idxExtra] ?? '').toString().trim(),
      ctvStt: ctvSttNum,
      ctvName: (row[idxCtvName] ?? '').toString().trim(),
      statusName: (row[idxStatus] ?? '').toString().trim() || 'Chưa liên hệ',
      assignedAtRaw: (row[idxAssignedAt] ?? '').toString().trim(),
    });
  });

  return parsed;
}

export async function syncLeadWriteBackToSheets(
  settings: SheetSettingsRow,
  lead: LeadRow,
  mode: 'assign' | 'updateStatus',
): Promise<void> {
  if (!isSheetsConfigured(settings) || !lead.sheetRowNumber) {
    return;
  }

  const formattedTime = lead.assignedAt
    ? new Date(lead.assignedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
    : '';
  const updatedTime = lead.updatedAt
    ? new Date(lead.updatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
    : '';

  if (settings.connectionMode === 'apps_script') {
    const safeUrl = validateAppsScriptUrl(settings.appsScriptUrl);
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: mode,
        ...buildMappingPayload(settings),
        rowNumber: lead.sheetRowNumber,
        ctvStt: lead.assignedCtvStt ?? '',
        ctvName: lead.assignedCtvName ?? '',
        statusName: lead.statusName,
        assignedAt: formattedTime,
        updatedAt: updatedTime,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Apps Script phản hồi lỗi HTTP ${res.status}`);
    }
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!data.ok) {
      throw new Error(data.error || 'Apps Script từ chối ghi dữ liệu.');
    }
    return;
  }

  const accessToken = await getGoogleAccessToken(
    settings.serviceAccountEmail,
    settings.serviceAccountPrivateKey,
  );
  const spreadsheetId = encodeURIComponent(settings.spreadsheetId.trim());
  const row = lead.sheetRowNumber;
  const sheetPrefix = `'${settings.sheetName.trim()}'`;

  const dataUpdates: Array<{ range: string; values: string[][] }> = [
    {
      range: `${sheetPrefix}!${settings.colCtvStt.toUpperCase()}${row}`,
      values: [[lead.assignedCtvStt != null ? String(lead.assignedCtvStt) : '']],
    },
    {
      range: `${sheetPrefix}!${settings.colCtvName.toUpperCase()}${row}`,
      values: [[lead.assignedCtvName || '']],
    },
    {
      range: `${sheetPrefix}!${settings.colStatus.toUpperCase()}${row}`,
      values: [[lead.statusName]],
    },
    {
      range: `${sheetPrefix}!${settings.colAssignedAt.toUpperCase()}${row}`,
      values: [[mode === 'assign' ? formattedTime : updatedTime || formattedTime]],
    },
  ];

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataUpdates,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!batchRes.ok) {
    const errText = await batchRes.text();
    throw new Error(
      `Ghi Google Sheets API thất bại (${batchRes.status}): ${errText.slice(0, 160)}`,
    );
  }
}

export async function syncCtvRegistrationToSheets(ctv: {
  id: number;
  fullName: string;
  email: string;
  zaloName: string;
  phone: string | null;
  status: string;
  createdAt: Date;
}): Promise<void> {
  try {
    const settingsRows = await db
      .select()
      .from(sheetSettings)
      .where(eq(sheetSettings.id, 1));
    const settings = settingsRows[0];
    if (!settings || settings.connectionMode !== 'apps_script' || !settings.appsScriptUrl?.trim()) {
      return;
    }
    const safeUrl = validateAppsScriptUrl(settings.appsScriptUrl);
    await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'registerCtv',
        ...buildMappingPayload(settings),
        ctv: {
          id: ctv.id,
          fullName: ctv.fullName,
          email: ctv.email,
          zaloName: ctv.zaloName,
          phone: ctv.phone || '',
          status: ctv.status,
          createdAt: ctv.createdAt.toISOString(),
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    console.warn('Optional CTV registration sync to Sheets skipped:', err);
  }
}

export async function runPullSyncIntoDb(
  actorUserId: number,
  actorName: string,
): Promise<{ imported: number; skippedExisting: number; totalRead: number }> {
  const settingsRows = await db
    .select()
    .from(sheetSettings)
    .where(eq(sheetSettings.id, 1));
  const settings = settingsRows[0];
  if (!settings || !isSheetsConfigured(settings)) {
    throw new Error('Google Sheets chưa được cấu hình đầy đủ.');
  }

  let rows: SheetRowPayload[];
  try {
    rows = await pullRowsFromSheets(settings);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi kết nối Google Sheets';
    await db
      .update(sheetSettings)
      .set({
        lastSyncAt: new Date(),
        lastSyncStatus: 'error',
        lastSyncMessage: message,
        updatedAt: new Date(),
      })
      .where(eq(sheetSettings.id, 1));
    throw err;
  }

  const client = await pool.connect();
  let imported = 0;
  let skippedExisting = 0;

  try {
    await client.query('BEGIN');

    for (const r of rows) {
      if (!r.phone && !r.customerName) continue;
      // Skip rows already owned in the Google Sheet if we don't know them
      const dataCode = `DT-${String(r.sheetRowNumber).padStart(4, '0')}`;
      const existing = await client.query(
        'SELECT id FROM leads WHERE data_code = $1 OR sheet_row_number = $2 LIMIT 1',
        [dataCode, r.sheetRowNumber],
      );
      if (existing.rows.length > 0) {
        skippedExisting++;
        continue;
      }

      // If the sheet row already has a CTV STT or CTV name, import it as already assigned/skipped from pool so we never overwrite or re-assign old data
      const hasSheetOwner = Boolean(r.ctvStt !== null || r.ctvName);
      let matchedCtvId: number | null = null;
      if (r.ctvStt !== null) {
        const ctvRes = await client.query(
          'SELECT id FROM users WHERE ctv_stt = $1 LIMIT 1',
          [r.ctvStt],
        );
        matchedCtvId = ctvRes.rows[0]?.id ?? null;
      }

      const insertRes = await client.query(
        `INSERT INTO leads (
          data_code, sheet_row_number, stt, customer_name, phone, extra_info,
          assigned_ctv_id, assigned_ctv_stt, assigned_ctv_name, status_name,
          assigned_at, sheet_sync_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'synced')
        RETURNING id`,
        [
          dataCode,
          r.sheetRowNumber,
          r.stt || String(r.sheetRowNumber),
          r.customerName,
          r.phone,
          r.extraInfo,
          matchedCtvId,
          r.ctvStt,
          r.ctvName || null,
          hasSheetOwner ? r.statusName || 'Đã liên hệ' : 'Chưa liên hệ',
          hasSheetOwner ? new Date() : null,
        ],
      );

      await client.query(
        `INSERT INTO lead_history (lead_id, actor_user_id, actor_name, action, to_status, note)
         VALUES ($1, $2, $3, 'imported', $4, $5)`,
        [
          insertRes.rows[0].id,
          actorUserId,
          actorName,
          hasSheetOwner ? r.statusName || 'Đã liên hệ' : 'Chưa liên hệ',
          hasSheetOwner
            ? `Đồng bộ từ Sheet dòng ${r.sheetRowNumber} (đã có CTV sở hữu trước đó)`
            : `Đồng bộ data mới từ Sheet dòng ${r.sheetRowNumber}`,
        ],
      );
      imported++;
    }

    const syncMsg = `Đồng bộ thành công: thêm mới ${imported} data, giữ nguyên ${skippedExisting} data đã có.`;
    await client.query(
      `UPDATE sheet_settings
       SET last_sync_at = NOW(), last_sync_status = 'success', last_sync_message = $1, updated_at = NOW()
       WHERE id = 1`,
      [syncMsg],
    );

    await client.query(
      `INSERT INTO activity_logs (actor_user_id, actor_name, actor_role, action, detail)
       VALUES ($1, $2, 'admin', 'sheets_sync', $3)`,
      [actorUserId, actorName, syncMsg],
    );

    await client.query('COMMIT');
    return { imported, skippedExisting, totalRead: rows.length };
  } catch (err) {
    await client.query('ROLLBACK');
    const message = err instanceof Error ? err.message : 'Lỗi đồng bộ dữ liệu';
    await db
      .update(sheetSettings)
      .set({
        lastSyncAt: new Date(),
        lastSyncStatus: 'error',
        lastSyncMessage: message,
        updatedAt: new Date(),
      })
      .where(eq(sheetSettings.id, 1));
    throw err;
  } finally {
    client.release();
  }
}

export const APPS_SCRIPT_TEMPLATE = `// Google Apps Script cho hệ thống CTV DATA NGUYÊN
// Hỗ trợ LockService chống cấp trùng và giữ nguyên Dropdown trên Sheet

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var payload = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.openById(payload.spreadsheetId);
    var sheet = ss.getSheetByName(payload.sheetName);
    if (!sheet) {
      return jsonOut({ ok: false, error: 'Không tìm thấy sheet: ' + payload.sheetName });
    }

    var action = payload.action;
    if (action === 'test') {
      return jsonOut({
        ok: true,
        sheetTitle: sheet.getName(),
        rowCount: sheet.getLastRow()
      });
    }

    var cols = payload.columns;
    if (action === 'fetch') {
      var startRow = Math.max(1, Number(payload.startRow) || 680);
      var lastRow = sheet.getLastRow();
      if (lastRow < startRow) {
        return jsonOut({ ok: true, rows: [] });
      }
      var numRows = lastRow - startRow + 1;
      var lastCol = sheet.getLastColumn();
      var values = sheet.getRange(startRow, 1, numRows, Math.max(lastCol, 10)).getValues();
      var rows = [];
      for (var i = 0; i < values.length; i++) {
        var r = values[i];
        var rowNum = startRow + i;
        var name = String(r[colToIdx(cols.customerName)] || '').trim();
        var phone = String(r[colToIdx(cols.phone)] || '').trim();
        if (!name && !phone) continue;
        var ctvSttVal = String(r[colToIdx(cols.ctvStt)] || '').trim();
        rows.push({
          sheetRowNumber: rowNum,
          stt: String(r[colToIdx(cols.stt)] || rowNum).trim(),
          customerName: name || 'Khách hàng chưa rõ tên',
          phone: phone,
          extraInfo: String(r[colToIdx(cols.extraInfo)] || '').trim(),
          ctvStt: ctvSttVal !== '' && !isNaN(Number(ctvSttVal)) ? Number(ctvSttVal) : null,
          ctvName: String(r[colToIdx(cols.ctvName)] || '').trim(),
          statusName: String(r[colToIdx(cols.status)] || 'Chưa liên hệ').trim(),
          assignedAtRaw: String(r[colToIdx(cols.assignedAt)] || '').trim()
        });
      }
      return jsonOut({ ok: true, rows: rows });
    }

    if (action === 'assign' || action === 'updateStatus') {
      var rowNumber = Number(payload.rowNumber);
      if (!rowNumber || rowNumber < 1) {
        return jsonOut({ ok: false, error: 'Số dòng không hợp lệ' });
      }
      if (action === 'assign') {
        var existingOwner = String(sheet.getRange(rowNumber, colToIdx(cols.ctvStt) + 1).getValue() || '').trim();
        if (existingOwner !== '' && Number(existingOwner) !== Number(payload.ctvStt)) {
          return jsonOut({ ok: false, error: 'Dòng ' + rowNumber + ' đã có CTV STT ' + existingOwner + ' sở hữu trên Sheet.' });
        }
      }
      // Chỉ cập nhật giá trị ô, giữ nguyên Data Validation (dropdown) có sẵn
      sheet.getRange(rowNumber, colToIdx(cols.ctvStt) + 1).setValue(payload.ctvStt === '' ? '' : payload.ctvStt);
      sheet.getRange(rowNumber, colToIdx(cols.ctvName) + 1).setValue(payload.ctvName || '');
      sheet.getRange(rowNumber, colToIdx(cols.status) + 1).setValue(payload.statusName || '');
      sheet.getRange(rowNumber, colToIdx(cols.assignedAt) + 1).setValue(
        action === 'assign' ? (payload.assignedAt || '') : (payload.updatedAt || payload.assignedAt || '')
      );
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: 'Hành động không hỗ trợ: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}

function colToIdx(letter) {
  var s = String(letter || 'A').trim().toUpperCase();
  var res = 0;
  for (var i = 0; i < s.length; i++) {
    res = res * 26 + (s.charCodeAt(i) - 64);
  }
  return res - 1;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;
