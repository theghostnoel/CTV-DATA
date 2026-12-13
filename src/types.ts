export type UserRole = 'admin' | 'ctv';
export type AccountStatus = 'pending' | 'active' | 'rejected' | 'locked';

export interface UserProfile {
  id: number;
  email: string;
  fullName: string;
  zaloName: string;
  phone: string | null;
  role: UserRole;
  status: AccountStatus;
  ctvStt: number | null;
  ctvCode: string | null;
  joinedAt: string | null;
  createdAt: string;
}

export interface DataStatusConfig {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
  isDefaultPending: boolean;
  isHidden: boolean;
}

export interface LeadItem {
  id: number;
  dataCode: string;
  sheetRowNumber: number | null;
  stt: string | null;
  customerName: string;
  phone: string;
  extraInfo: string | null;
  assignedCtvId: number | null;
  assignedCtvStt: number | null;
  assignedCtvName: string | null;
  statusName: string;
  assignedAt: string | null;
  updatedAt: string | null;
  sheetSyncStatus: 'synced' | 'pending_sync' | 'error';
  sheetSyncError: string | null;
  createdAt: string;
}

export interface LeadHistoryItem {
  id: number;
  leadId: number;
  actorUserId: number | null;
  actorName: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  createdAt: string;
}

export interface CtvDashboardData {
  pendingStatusName: string;
  claimState: 'first' | 'locked' | 'next';
  currentLead: LeadItem | null;
  availableLeadsCount: number;
  unreadNotifications: number;
  statuses: DataStatusConfig[];
  stats: {
    totalReceived: number;
    totalUpdated: number;
    pendingCount: number;
    interestedCount: number;
    noAnswerCount: number;
    noNeedCount: number;
  };
}

export interface CtvRequestItem {
  id: number;
  ctvId: number;
  ctvName?: string;
  ctvCode?: string | null;
  ctvZalo?: string;
  type: 'leave' | 'data_issue' | 'wrong_info' | 'feedback';
  title: string;
  content: string;
  leadId: number | null;
  leaveStartDate: string | null;
  leaveEndDate: string | null;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string | null;
  reviewedAt: string | null;
  ctvSeenResponse: boolean;
  createdAt: string;
}

export interface ActivityLogItem {
  id: number;
  actorUserId: number | null;
  actorName: string;
  actorRole: string;
  targetUserId: number | null;
  action: string;
  detail: string;
  createdAt: string;
}

export interface SheetSettingsData {
  connectionMode: 'apps_script' | 'sheets_api';
  spreadsheetId: string;
  sheetName: string;
  appsScriptUrl: string;
  serviceAccountEmail: string;
  hasServiceAccountKey: boolean;
  startRow: number;
  colStt: string;
  colCustomerName: string;
  colPhone: string;
  colExtraInfo: string;
  colCtvStt: string;
  colCtvName: string;
  colStatus: string;
  colAssignedAt: string;
  lastSyncAt: string | null;
  lastSyncStatus: 'never' | 'success' | 'error';
  lastSyncMessage: string | null;
}
