import { useCallback, useEffect, useState } from 'react';
import {
  Search,
  RotateCcw,
  ArrowLeftRight,
  History,
  Upload,
  Download,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTimeVN } from '../../lib/api';
import { DataStatusText } from '../StatusBadge';
import { ConfirmModal } from '../ConfirmModal';
import type { DataStatusConfig, LeadHistoryItem, LeadItem } from '../../types';

interface CtvOption {
  id: number;
  fullName: string;
  zaloName: string;
  ctvCode: string | null;
  status: string;
}

interface AdminDataManagerProps {
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AdminDataManager({ notify }: AdminDataManagerProps) {
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [statuses, setStatuses] = useState<DataStatusConfig[]>([]);
  const [ctvs, setCtvs] = useState<CtvOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ctvFilter, setCtvFilter] = useState('all');
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');

  const [historyLead, setHistoryLead] = useState<LeadItem | null>(null);
  const [historyRows, setHistoryRows] = useState<LeadHistoryItem[]>([]);

  const [reassignLead, setReassignLead] = useState<LeadItem | null>(null);
  const [targetCtvId, setTargetCtvId] = useState('');

  const [revokeLead, setRevokeLead] = useState<LeadItem | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (ctvFilter !== 'all') params.set('ctvId', ctvFilter);
      if (assignmentFilter !== 'all') params.set('assignment', assignmentFilter);

      const [leadsRes, statusRes, ctvsRes] = await Promise.all([
        apiFetch<{ leads: LeadItem[] }>(`/api/admin/leads?${params.toString()}`),
        apiFetch<{ statuses: DataStatusConfig[] }>('/api/admin/statuses'),
        apiFetch<{ ctvs: CtvOption[] }>('/api/admin/ctvs'),
      ]);
      setLeads(leadsRes.leads);
      setStatuses(statusRes.statuses);
      setCtvs(ctvsRes.ctvs.filter((c) => c.status === 'active'));
    } catch (err) {
      notify(
        'error',
        'Lỗi tải danh sách data',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, ctvFilter, assignmentFilter, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openHistory = async (lead: LeadItem) => {
    setHistoryLead(lead);
    try {
      const res = await apiFetch<{ history: LeadHistoryItem[] }>(
        `/api/admin/leads/${lead.id}/history`,
      );
      setHistoryRows(res.history);
    } catch {
      notify('error', 'Không thể tải lịch sử xử lý');
    }
  };

  const confirmRevoke = async () => {
    if (!revokeLead) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/leads/${revokeLead.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin thu hồi về kho chưa phân công' }),
      });
      notify('success', 'Đã thu hồi data', res.message);
      setRevokeLead(null);
      await loadData();
    } catch (err) {
      notify(
        'error',
        'Thu hồi thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  const handleReassign = async () => {
    if (!reassignLead || !targetCtvId) return;
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/admin/leads/${reassignLead.id}/reassign`,
        {
          method: 'POST',
          body: JSON.stringify({ targetCtvId: Number(targetCtvId) }),
        },
      );
      notify('success', 'Điều chuyển thành công', res.message);
      setReassignLead(null);
      setTargetCtvId('');
      await loadData();
    } catch (err) {
      notify(
        'error',
        'Điều chuyển thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  const handleImportSubmit = async () => {
    const lines = importText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      notify('warning', 'Chưa có dữ liệu', 'Vui lòng nhập ít nhất 1 dòng.');
      return;
    }

    const items = lines.map((line) => {
      // Support Tab (copied from Google Sheets / Excel) or Comma
      const parts = line.includes('\t') ? line.split('\t') : line.split(',');
      return {
        customerName: (parts[0] || '').trim(),
        phone: (parts[1] || '').trim(),
        extraInfo: parts.slice(2).join(' ').trim(),
      };
    });

    setImporting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/leads/import', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      notify('success', 'Nhập data thành công', res.message);
      setShowImportModal(false);
      setImportText('');
      await loadData();
    } catch (err) {
      notify(
        'error',
        'Nhập data thất bại',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra định dạng.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const backup = await apiFetch<Record<string, unknown>>('/api/admin/backup');
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ctv-data-nguyen-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('success', 'Đã tải bản sao lưu dữ liệu');
    } catch {
      notify('error', 'Không thể xuất sao lưu');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Quản lý Data khách hàng</h2>
          <p className="text-sm text-slate-500 mt-1">
            Theo dõi toàn bộ kho data, kiểm tra CTV sở hữu, thu hồi hoặc điều phối lại.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Sao lưu JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>Nhập nhanh Data</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên khách, SĐT, mã data..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          />
        </div>

        <select
          value={assignmentFilter}
          onChange={(e) => setAssignmentFilter(e.target.value as typeof assignmentFilter)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="all">Tất cả phân công</option>
          <option value="unassigned">Chưa phân công</option>
          <option value="assigned">Đã phân công</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="all">Tất cả trạng thái</option>
          {statuses.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={ctvFilter}
          onChange={(e) => setCtvFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="all">Tất cả CTV</option>
          {ctvs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.ctvCode} · {c.zaloName || c.fullName}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách data...</div>
        ) : leads.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Chưa có data nào. Hãy đồng bộ từ Google Sheets hoặc nhấn "Nhập nhanh Data".
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Mã / Dòng</th>
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-4">Số điện thoại</th>
                  <th className="py-3 px-4">CTV sở hữu</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Nhận / Cập nhật</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <p className="font-semibold text-slate-900">{lead.dataCode}</p>
                      {lead.sheetRowNumber && (
                        <p className="text-xs text-slate-400">Dòng {lead.sheetRowNumber}</p>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{lead.customerName}</p>
                      {lead.extraInfo && (
                        <p className="text-xs text-slate-500 truncate max-w-xs">{lead.extraInfo}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-blue-700 font-medium">
                      {lead.phone}
                    </td>
                    <td className="py-3 px-4">
                      {lead.assignedCtvName ? (
                        <div>
                          <p className="font-medium text-slate-900">{lead.assignedCtvName}</p>
                          <p className="text-xs font-mono text-slate-500">
                            STT CTV: {lead.assignedCtvStt ?? '—'}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Chưa cấp</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="space-y-1">
                        <DataStatusText status={lead.statusName} />
                        {lead.sheetSyncStatus === 'error' && (
                          <p className="text-[11px] text-red-600">Lỗi đồng bộ Sheet</p>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                      <p>Nhận: {formatDateTimeVN(lead.assignedAt)}</p>
                      <p className="text-slate-400">Sửa: {formatDateTimeVN(lead.updatedAt)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openHistory(lead)}
                          title="Lịch sử xử lý"
                          className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReassignLead(lead);
                            setTargetCtvId(lead.assignedCtvId ? String(lead.assignedCtvId) : '');
                          }}
                          title="Điều chuyển CTV"
                          className="p-1.5 text-blue-700 hover:bg-blue-50 rounded-md"
                        >
                          <ArrowLeftRight className="w-4 h-4" />
                        </button>
                        {(lead.assignedCtvId || lead.assignedCtvStt) && (
                          <button
                            type="button"
                            onClick={() => setRevokeLead(lead)}
                            title="Thu hồi về kho"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirm Revoke Modal */}
      <ConfirmModal
        open={Boolean(revokeLead)}
        title="Thu hồi data về kho"
        description={
          revokeLead
            ? `Thu hồi data ${revokeLead.dataCode} (${revokeLead.customerName}) từ ${revokeLead.assignedCtvName || 'CTV hiện tại'}? Data sẽ trở về trạng thái Chưa phân công và ghi vào nhật ký.`
            : ''
        }
        variant="danger"
        confirmLabel="Thu hồi data"
        onConfirm={() => void confirmRevoke()}
        onCancel={() => setRevokeLead(null)}
      />

      {/* Reassign Modal */}
      {reassignLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Điều chuyển data {reassignLead.dataCode}
              </h3>
              <button
                type="button"
                onClick={() => setReassignLead(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-600">
                Khách hàng: <strong>{reassignLead.customerName}</strong> ({reassignLead.phone})
              </p>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Chọn CTV nhận data
                </label>
                <select
                  value={targetCtvId}
                  onChange={(e) => setTargetCtvId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">-- Chọn CTV --</option>
                  {ctvs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.ctvCode} · {c.fullName} ({c.zaloName})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReassignLead(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!targetCtvId}
                onClick={() => void handleReassign()}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
              >
                Xác nhận điều chuyển
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Lịch sử xử lý {historyLead.dataCode}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryLead(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto divide-y divide-slate-100">
              {historyRows.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-4">Chưa có lịch sử.</p>
              ) : (
                historyRows.map((h) => (
                  <div key={h.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">{h.actorName}</span>
                      <span className="font-mono tabular-nums">
                        {formatDateTimeVN(h.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 mt-1">
                      {h.fromStatus && h.toStatus
                        ? `${h.fromStatus} → ${h.toStatus}`
                        : h.toStatus || h.action}
                    </p>
                    {h.note && <p className="text-xs text-slate-500 mt-0.5">{h.note}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Import Data Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Nhập nhanh danh sách Data khách hàng
              </h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Dán trực tiếp các dòng từ Excel/Google Sheets hoặc nhập theo định dạng{' '}
                <code className="bg-slate-100 px-1.5 py-0.5 rounded">
                  Tên khách hàng, Số điện thoại, Thông tin bổ sung
                </code>{' '}
                (mỗi khách hàng 1 dòng).
              </p>
              <textarea
                rows={8}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'Nguyễn Minh Tuấn, 0901234567, Quan tâm căn hộ Q7\nTrần Thị Lan, 0918765432, Cần tư vấn buổi tối'}
                className="w-full p-3 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleImportSubmit()}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
              >
                {importing ? 'Đang nhập...' : 'Thêm vào kho data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
