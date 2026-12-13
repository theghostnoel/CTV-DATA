import { and, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { dataStatuses, sheetSettings, users } from '../db/schema.ts';
import { hashPassword } from './security.ts';

const DEFAULT_STATUSES = [
  { name: 'Chưa liên hệ', color: 'amber', sortOrder: 1, isDefaultPending: true },
  { name: 'Đã liên hệ', color: 'green', sortOrder: 2, isDefaultPending: false },
  { name: 'Quan tâm', color: 'blue', sortOrder: 3, isDefaultPending: false },
  { name: 'Hẹn liên hệ lại', color: 'indigo', sortOrder: 4, isDefaultPending: false },
  { name: 'Không nghe máy', color: 'slate', sortOrder: 5, isDefaultPending: false },
  { name: 'Không có nhu cầu', color: 'slate', sortOrder: 6, isDefaultPending: false },
  { name: 'Sai số điện thoại', color: 'red', sortOrder: 7, isDefaultPending: false },
  { name: 'Không đủ điều kiện', color: 'red', sortOrder: 8, isDefaultPending: false },
  { name: 'Trạng thái khác', color: 'slate', sortOrder: 9, isDefaultPending: false },
];

export const SUPER_ADMIN_EMAIL = (
  process.env['ADMIN_EMAIL'] || 'clone1phobo@gmail.com'
)
  .trim()
  .toLowerCase();

let initialized = false;

export async function ensureSuperAdminIntegrity(): Promise<void> {
  // Ensure no other user accidentally holds admin role
  await db
    .update(users)
    .set({ role: 'ctv', updatedAt: new Date() })
    .where(and(eq(users.role, 'admin'), ne(sql`LOWER(${users.email})`, SUPER_ADMIN_EMAIL)));

  const existing = await db
    .select()
    .from(users)
    .where(eq(sql`LOWER(${users.email})`, SUPER_ADMIN_EMAIL))
    .limit(1);

  const envInitialPassword = process.env['ADMIN_INITIAL_PASSWORD']?.trim();

  if (existing[0]) {
    const updates: Partial<typeof users.$inferInsert> = {
      role: 'admin',
      status: 'active',
      joinedAt: existing[0].joinedAt || new Date(),
      updatedAt: new Date(),
    };
    if (envInitialPassword && !existing[0].passwordHash) {
      updates.passwordHash = hashPassword(envInitialPassword);
    }
    if (
      existing[0].role !== 'admin' ||
      existing[0].status !== 'active' ||
      updates.passwordHash
    ) {
      await db.update(users).set(updates).where(eq(users.id, existing[0].id));
    }
  } else {
    await db
      .insert(users)
      .values({
        email: SUPER_ADMIN_EMAIL,
        passwordHash: envInitialPassword ? hashPassword(envInitialPassword) : null,
        fullName: 'Super Admin',
        zaloName: 'Super Admin',
        role: 'admin',
        status: 'active',
        joinedAt: new Date(),
      })
      .onConflictDoNothing({ target: users.email });
  }
}

export async function ensureSystemDefaults(): Promise<void> {
  if (initialized) return;

  for (const s of DEFAULT_STATUSES) {
    await db
      .insert(dataStatuses)
      .values({
        name: s.name,
        color: s.color,
        sortOrder: s.sortOrder,
        isDefaultPending: s.isDefaultPending,
        isHidden: false,
      })
      .onConflictDoNothing({ target: dataStatuses.name });
  }

  await db
    .insert(sheetSettings)
    .values({
      id: 1,
      connectionMode: 'apps_script',
      spreadsheetId: '',
      sheetName: 'Trang tính1',
      appsScriptUrl: '',
      serviceAccountEmail: '',
      serviceAccountPrivateKey: '',
      startRow: 680,
      colStt: 'A',
      colCustomerName: 'B',
      colPhone: 'C',
      colExtraInfo: 'D',
      colCtvStt: 'E',
      colCtvName: 'F',
      colStatus: 'G',
      colAssignedAt: 'H',
      lastSyncStatus: 'never',
    })
    .onConflictDoNothing({ target: sheetSettings.id });

  await ensureSuperAdminIntegrity();

  initialized = true;
}

export async function isSuperAdminPasswordClaimed(): Promise<boolean> {
  if (process.env['ADMIN_INITIAL_PASSWORD']?.trim()) {
    return true;
  }
  const rows = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(sql`LOWER(${users.email})`, SUPER_ADMIN_EMAIL))
    .limit(1);
  return Boolean(rows[0]?.passwordHash);
}

export function isSuperAdminEmail(email: string): boolean {
  return email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}
