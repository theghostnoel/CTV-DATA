import { and, eq, ne, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, pool } from '../db/index.ts';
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

async function ensureTablesExist(): Promise<void> {
  const check = await pool.query<{ exists: boolean }>(
    `SELECT to_regclass('public.users') IS NOT NULL AS exists`,
  );
  if (check.rows[0]?.exists) {
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS "users" (
      "id" serial PRIMARY KEY NOT NULL,
      "uid" text UNIQUE,
      "email" text NOT NULL UNIQUE,
      "password_hash" text,
      "full_name" text NOT NULL,
      "zalo_name" text NOT NULL,
      "phone" text,
      "role" text DEFAULT 'ctv' NOT NULL,
      "status" text DEFAULT 'pending' NOT NULL,
      "ctv_stt" integer UNIQUE,
      "ctv_code" text UNIQUE,
      "joined_at" timestamp,
      "created_at" timestamp DEFAULT now() NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "data_statuses" (
      "id" serial PRIMARY KEY NOT NULL,
      "name" text NOT NULL UNIQUE,
      "color" text DEFAULT 'slate' NOT NULL,
      "sort_order" integer DEFAULT 0 NOT NULL,
      "is_default_pending" boolean DEFAULT false NOT NULL,
      "is_hidden" boolean DEFAULT false NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "leads" (
      "id" serial PRIMARY KEY NOT NULL,
      "data_code" text NOT NULL UNIQUE,
      "sheet_row_number" integer,
      "stt" text,
      "customer_name" text NOT NULL,
      "phone" text NOT NULL,
      "extra_info" text,
      "assigned_ctv_id" integer REFERENCES "users"("id"),
      "assigned_ctv_stt" integer,
      "assigned_ctv_name" text,
      "status_name" text DEFAULT 'Chưa liên hệ' NOT NULL,
      "assigned_at" timestamp,
      "updated_at" timestamp,
      "updated_by_user_id" integer REFERENCES "users"("id"),
      "sheet_sync_status" text DEFAULT 'synced' NOT NULL,
      "sheet_sync_error" text,
      "created_at" timestamp DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "lead_history" (
      "id" serial PRIMARY KEY NOT NULL,
      "lead_id" integer NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
      "actor_user_id" integer REFERENCES "users"("id"),
      "actor_name" text NOT NULL,
      "action" text NOT NULL,
      "from_status" text,
      "to_status" text,
      "note" text,
      "created_at" timestamp DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "requests" (
      "id" serial PRIMARY KEY NOT NULL,
      "ctv_id" integer NOT NULL REFERENCES "users"("id"),
      "type" text NOT NULL,
      "title" text NOT NULL,
      "content" text NOT NULL,
      "lead_id" integer REFERENCES "leads"("id"),
      "leave_start_date" text,
      "leave_end_date" text,
      "status" text DEFAULT 'pending' NOT NULL,
      "admin_note" text,
      "reviewed_by" integer REFERENCES "users"("id"),
      "reviewed_at" timestamp,
      "ctv_seen_response" boolean DEFAULT true NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "activity_logs" (
      "id" serial PRIMARY KEY NOT NULL,
      "actor_user_id" integer REFERENCES "users"("id"),
      "actor_name" text NOT NULL,
      "actor_role" text NOT NULL,
      "target_user_id" integer REFERENCES "users"("id"),
      "action" text NOT NULL,
      "detail" text NOT NULL,
      "metadata_json" text,
      "created_at" timestamp DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "sheet_settings" (
      "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
      "connection_mode" text DEFAULT 'apps_script' NOT NULL,
      "spreadsheet_id" text DEFAULT '' NOT NULL,
      "sheet_name" text DEFAULT 'Trang tính1' NOT NULL,
      "apps_script_url" text DEFAULT '' NOT NULL,
      "service_account_email" text DEFAULT '' NOT NULL,
      "service_account_private_key" text DEFAULT '' NOT NULL,
      "start_row" integer DEFAULT 680 NOT NULL,
      "col_stt" text DEFAULT 'A' NOT NULL,
      "col_customer_name" text DEFAULT 'B' NOT NULL,
      "col_phone" text DEFAULT 'C' NOT NULL,
      "col_extra_info" text DEFAULT 'D' NOT NULL,
      "col_ctv_stt" text DEFAULT 'E' NOT NULL,
      "col_ctv_name" text DEFAULT 'F' NOT NULL,
      "col_status" text DEFAULT 'G' NOT NULL,
      "col_assigned_at" text DEFAULT 'H' NOT NULL,
      "last_sync_at" timestamp,
      "last_sync_status" text DEFAULT 'never' NOT NULL,
      "last_sync_message" text,
      "updated_at" timestamp DEFAULT now() NOT NULL
    );
  `);
}

export async function ensureSuperAdminIntegrity(): Promise<void> {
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

  if (!isDatabaseConfigured()) {
    throw new Error(
      'Chưa cấu hình biến môi trường kết nối PostgreSQL (POSTGRES_URL hoặc SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME).',
    );
  }

  await ensureTablesExist();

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
