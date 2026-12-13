import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  fullName: text('full_name').notNull(),
  zaloName: text('zalo_name').notNull(),
  phone: text('phone'),
  role: text('role').notNull().default('ctv'), // 'admin' | 'ctv'
  status: text('status').notNull().default('pending'), // 'pending' | 'active' | 'rejected' | 'locked'
  ctvStt: integer('ctv_stt').unique(),
  ctvCode: text('ctv_code').unique(),
  joinedAt: timestamp('joined_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const dataStatuses = pgTable('data_statuses', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  color: text('color').notNull().default('slate'),
  sortOrder: integer('sort_order').notNull().default(0),
  isDefaultPending: boolean('is_default_pending').notNull().default(false),
  isHidden: boolean('is_hidden').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const leads = pgTable('leads', {
  id: serial('id').primaryKey(),
  dataCode: text('data_code').notNull().unique(),
  sheetRowNumber: integer('sheet_row_number'),
  stt: text('stt'),
  customerName: text('customer_name').notNull(),
  phone: text('phone').notNull(),
  extraInfo: text('extra_info'),
  assignedCtvId: integer('assigned_ctv_id').references(() => users.id),
  assignedCtvStt: integer('assigned_ctv_stt'),
  assignedCtvName: text('assigned_ctv_name'),
  statusName: text('status_name').notNull().default('Chưa liên hệ'),
  assignedAt: timestamp('assigned_at'),
  updatedAt: timestamp('updated_at'),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id),
  sheetSyncStatus: text('sheet_sync_status').notNull().default('synced'),
  sheetSyncError: text('sheet_sync_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const leadHistory = pgTable('lead_history', {
  id: serial('id').primaryKey(),
  leadId: integer('lead_id')
    .references(() => leads.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id),
  actorName: text('actor_name').notNull(),
  action: text('action').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  note: text('note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const requests = pgTable('requests', {
  id: serial('id').primaryKey(),
  ctvId: integer('ctv_id')
    .references(() => users.id)
    .notNull(),
  type: text('type').notNull(), // 'leave' | 'data_issue' | 'wrong_info' | 'feedback'
  title: text('title').notNull(),
  content: text('content').notNull(),
  leadId: integer('lead_id').references(() => leads.id),
  leaveStartDate: text('leave_start_date'),
  leaveEndDate: text('leave_end_date'),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  adminNote: text('admin_note'),
  reviewedBy: integer('reviewed_by').references(() => users.id),
  reviewedAt: timestamp('reviewed_at'),
  ctvSeenResponse: boolean('ctv_seen_response').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  targetUserId: integer('target_user_id').references(() => users.id),
  action: text('action').notNull(),
  detail: text('detail').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sheetSettings = pgTable('sheet_settings', {
  id: integer('id').primaryKey().default(1),
  connectionMode: text('connection_mode').notNull().default('apps_script'),
  spreadsheetId: text('spreadsheet_id').notNull().default(''),
  sheetName: text('sheet_name').notNull().default('Trang tính1'),
  appsScriptUrl: text('apps_script_url').notNull().default(''),
  serviceAccountEmail: text('service_account_email').notNull().default(''),
  serviceAccountPrivateKey: text('service_account_private_key').notNull().default(''),
  startRow: integer('start_row').notNull().default(680),
  colStt: text('col_stt').notNull().default('A'),
  colCustomerName: text('col_customer_name').notNull().default('B'),
  colPhone: text('col_phone').notNull().default('C'),
  colExtraInfo: text('col_extra_info').notNull().default('D'),
  colCtvStt: text('col_ctv_stt').notNull().default('E'),
  colCtvName: text('col_ctv_name').notNull().default('F'),
  colStatus: text('col_status').notNull().default('G'),
  colAssignedAt: text('col_assigned_at').notNull().default('H'),
  lastSyncAt: timestamp('last_sync_at'),
  lastSyncStatus: text('last_sync_status').notNull().default('never'),
  lastSyncMessage: text('last_sync_message'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
