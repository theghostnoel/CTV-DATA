import { useCallback, useEffect, useState } from 'react';
import { Search, CheckCircle2, Lock, Unlock, Ban, Edit3, Eye, X } from 'lucide-react';
import { apiFetch, formatDateTimeVN, formatDateVN } from '../../lib/api';
import { AccountStatusText, DataStatusText } from '../StatusBadge';
import { ConfirmModal } from '../ConfirmModal';
import type { LeadItem } from '../../types';

interface CtvSummary {
  id: number;
  email: string;
  fullName: string;
  zaloName: string;
  phone: string | null;
  status: 'pending' | 'active' | 'rejected' | 'locked';
  ctvStt: number | null;
  ctvCode: string | null;
  joinedAt: string | null;
  createdAt: string;
  totalReceived: number;
  totalProcessed: number;
  pendingCount: number;
}

interface AdminCtvManagerProps {
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AdminCtvManager({ notify }: AdminCtvManagerProps) {
  const [ctvs, setCtvs] = useState<CtvSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'primary' | 'danger';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const [editingCtv, setEditingCtv] = useState<CtvSummary | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    zaloName: '',
    phone: '',
    ctvStt: '',
    ctvCode: '',
  });

  const [inspectCtv, setInspectCtv] = useState<CtvSummary | null>(null);
  const [inspectLeads, setInspectLeads] = useState<LeadItem[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);

  const loadCtvs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<{ ctvs: CtvSummary[] }>(`/api/admin/ctvs?${params.toString()}`);
      setCtvs(res.ctvs);
    } catch (err) {
      notify(
        'error',
        'Lỗi tải danh sách CTV',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, notify]);

  useEffect(() => {
    void loadCtvs();
  }, [loadCtvs]);

  const openConfirm = (
    title: string,
    description: string,
    variant: 'primary' | 'danger',
    action: () => Promise<void>,
  ) => {
    setConfirmState({ open: true, title, description, variant, action });
  };

  const executeConfirm = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.action();
      setConfirmState(null);
      await loadCtvs();
    } catch (err) {
      notify(
        'error',
        'Thao tác thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setConfirmLoading(false);
    }
  };

  const handleOpenEdit = (ctv: CtvSummary) => {
    setEditingCtv(ctv);
    setEditForm({
      fullName: ctv.fullName,
      zaloName: ctv.zaloName,
      phone: ctv.phone || '',
      ctvStt: ctv.ctvStt !== null ? String(ctv.ctvStt) : '',
      ctvCode: ctv.ctvCode || '',
    });
  };

  const handleSaveEdit = async () => {
    if (!editingCtv) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/ctvs/${editingCtv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editForm.fullName,
          zaloName: editForm.zaloName,
          phone: editForm.phone,
          ctvStt: editForm.ctvStt ? Number(editForm.ctvStt) : null,
          ctvCode: editForm.ctvCode,
        }),
      });
      notify('success', 'Đã cập nhật CTV', res.message);
      setEditingCtv(null);
      await loadCtvs();
    } catch (err) {
      notify(
        'error',
        'Cập nhật thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  const handleInspectLeads = async (ctv: CtvSummary) => {
    setInspectCtv(ctv);
    setInspectLoading(true);
    try {
      const res = await apiFetch<{ leads: LeadItem[] }>(`/api/admin/ctvs/${ctv.id}/leads`);
      setInspectLeads(res.leads);
    } catch (err) {
      notify(
        'error',
        'Không thể tải lịch sử CTV',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setInspectLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Quản lý Cộng tác viên</h2>
        <p className="text-sm text-slate-500 mt-1">
          Duyệt tài khoản mới, cấp mã CTV / STT, theo dõi hiệu suất và kiểm soát quyền truy cập.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo họ tên, Gmail, tên Zalo, mã CTV..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'pending', label: 'Chờ duyệt' },
            { id: 'active', label: 'Hoạt động' },
            { id: 'locked', label: 'Đã khóa' },
            { id: 'rejected', label: 'Từ chối' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách CTV...</div>
        ) : ctvs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Không tìm thấy CTV nào phù hợp.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">STT</th>
                  <th className="py-3 px-4">Mã CTV</th>
                  <th className="py-3 px-4">Họ tên & Gmail</th>
                  <th className="py-3 px-4">Tên Zalo</th>
                  <th className="py-3 px-4">Ngày tham gia</th>
                  <th className="py-3 px-4 text-right">Đã nhận</th>
                  <th className="py-3 px-4 text-right">Đã xử lý</th>
                  <th className="py-3 px-4 text-right">Chưa LH</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {ctvs.map((ctv) => (
                  <tr key={ctv.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                      {ctv.ctvStt ?? '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-blue-700">
                      {ctv.ctvCode || 'Chưa cấp'}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{ctv.fullName}</p>
                      <p className="text-xs text-slate-500">{ctv.email}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{ctv.zaloName}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                      {formatDateVN(ctv.joinedAt || ctv.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {ctv.totalReceived}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {ctv.totalProcessed}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-600">
                      {ctv.pendingCount}
                    </td>
                    <td className="py-3 px-4">
                      <AccountStatusText status={ctv.status} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {ctv.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                openConfirm(
                                  'Duyệt tài khoản CTV',
                                  `Xác nhận duyệt ${ctv.fullName} (${ctv.email})? Hệ thống sẽ tự động cấp STT và Mã CTV duy nhất.`,
                                  'primary',
                                  async () => {
                                    const res = await apiFetch<{ message: string }>(
                                      `/api/admin/ctvs/${ctv.id}/approve`,
                                      { method: 'POST', body: '{}' },
                                    );
                                    notify('success', 'Duyệt thành công', res.message);
                                  },
                                )
                              }
                              title="Duyệt tài khoản"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Duyệt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openConfirm(
                                  'Từ chối đăng ký CTV',
                                  `Bạn chắc chắn muốn từ chối tài khoản ${ctv.fullName}?`,
                                  'danger',
                                  async () => {
                                    const res = await apiFetch<{ message: string }>(
                                      `/api/admin/ctvs/${ctv.id}/status`,
                                      {
                                        method: 'POST',
                                        body: JSON.stringify({ status: 'rejected' }),
                                      },
                                    );
                                    notify('info', 'Đã từ chối', res.message);
                                  },
                                )
                              }
                              title="Từ chối"
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </>
                        )}

                        {ctv.status === 'active' && (
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm(
                                'Khóa tài khoản CTV',
                                `Khóa tài khoản ${ctv.fullName}? CTV sẽ không thể đăng nhập hoặc nhận thêm data.`,
                                'danger',
                                async () => {
                                  const res = await apiFetch<{ message: string }>(
                                    `/api/admin/ctvs/${ctv.id}/status`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({ status: 'locked' }),
                                    },
                                  );
                                  notify('warning', 'Đã khóa tài khoản', res.message);
                                },
                              )
                            }
                            title="Khóa tài khoản"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                          >
                            <Lock className="w-4 h-4" />
                          </button>
                        )}

                        {(ctv.status === 'locked' || ctv.status === 'rejected') && (
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm(
                                'Mở khóa / Kích hoạt CTV',
                                `Kích hoạt lại tài khoản ${ctv.fullName}?`,
                                'primary',
                                async () => {
                                  if (!ctv.ctvCode) {
                                    await apiFetch(`/api/admin/ctvs/${ctv.id}/approve`, {
                                      method: 'POST',
                                      body: '{}',
                                    });
                                  } else {
                                    await apiFetch(`/api/admin/ctvs/${ctv.id}/status`, {
                                      method: 'POST',
                                      body: JSON.stringify({ status: 'active' }),
                                    });
                                  }
                                  notify('success', 'Đã mở khóa tài khoản');
                                },
                              )
                            }
                            title="Mở khóa"
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-md"
                          >
                            <Unlock className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleOpenEdit(ctv)}
                          title="Chỉnh sửa thông tin"
                          className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleInspectLeads(ctv)}
                          title="Xem lịch sử nhận data"
                          className="p-1.5 text-blue-700 hover:bg-blue-50 rounded-md"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirm Modal */}
      {confirmState && (
        <ConfirmModal
          open={confirmState.open}
          title={confirmState.title}
          description={confirmState.description}
          variant={confirmState.variant}
          loading={confirmLoading}
          onConfirm={() => void executeConfirm()}
          onCancel={() => setConfirmState(null)}
        />
      )}

      {/* Edit CTV Modal */}
      {editingCtv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Chỉnh sửa thông tin CTV
              </h3>
              <button
                type="button"
                onClick={() => setEditingCtv(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Họ và tên</label>
                <input
                  type="text"
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Tên Zalo</label>
                <input
                  type="text"
                  value={editForm.zaloName}
                  onChange={(e) => setEditForm({ ...editForm, zaloName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Số điện thoại</label>
                <input
                  type="tel"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">STT (Cột E)</label>
                  <input
                    type="number"
                    value={editForm.ctvStt}
                    onChange={(e) => setEditForm({ ...editForm, ctvStt: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Mã CTV</label>
                  <input
                    type="text"
                    value={editForm.ctvCode}
                    onChange={(e) => setEditForm({ ...editForm, ctvCode: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingCtv(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEdit()}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Lưu thông tin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect CTV Leads Drawer/Modal */}
      {inspectCtv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-3xl max-h-[85vh] bg-white rounded-xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Lịch sử nhận data: {inspectCtv.fullName} ({inspectCtv.ctvCode || 'Chưa cấp mã'})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Zalo: {inspectCtv.zaloName} · {inspectCtv.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectCtv(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {inspectLoading ? (
                <p className="text-sm text-slate-500 text-center py-8">Đang tải...</p>
              ) : inspectLeads.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  CTV này chưa nhận data nào.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2 pr-3">Mã data</th>
                      <th className="py-2 pr-3">Khách hàng</th>
                      <th className="py-2 pr-3">SĐT</th>
                      <th className="py-2 pr-3">Thời gian nhận</th>
                      <th className="py-2">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inspectLeads.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold">
                          {l.dataCode}
                        </td>
                        <td className="py-2.5 pr-3">{l.customerName}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-blue-700">
                          {l.phone}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-xs text-slate-500">
                          {formatDateTimeVN(l.assignedAt)}
                        </td>
                        <td className="py-2.5">
                          <DataStatusText status={l.statusName} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
