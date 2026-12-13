import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  PhoneCall,
  ArrowRight,
  AlertTriangle,
  Lock,
  CheckCircle2,
  Inbox,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, formatDateTimeVN } from '../../lib/api';
import { DataStatusText } from '../StatusBadge';
import type { CtvDashboardData, LeadItem } from '../../types';

interface CtvDashboardProps {
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function CtvDashboard({ notify }: CtvDashboardProps) {
  const [data, setData] = useState<CtvDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);

  const actionLockRef = useRef(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiFetch<CtvDashboardData>('/api/ctv/dashboard');
      setData(res);
      if (res.currentLead) {
        const nonPending = res.statuses.find(
          (s) => s.name !== res.pendingStatusName && !s.isHidden,
        );
        setSelectedStatus(
          res.currentLead.statusName !== res.pendingStatusName
            ? res.currentLead.statusName
            : nonPending?.name || 'Đã liên hệ',
        );
      }
    } catch (err) {
      notify(
        'error',
        'Không thể tải dữ liệu',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleClaimLead = async () => {
    if (actionLockRef.current || claiming) return;
    actionLockRef.current = true;
    setClaiming(true);
    try {
      const res = await apiFetch<{
        lead: LeadItem;
        message: string;
        sheetWarning?: string | null;
      }>('/api/ctv/claim-lead', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('success', 'Nhận data thành công', `Mã data: ${res.lead.dataCode} · ${res.lead.customerName}`);
      if (res.sheetWarning) {
        notify('warning', 'Cảnh báo đồng bộ Google Sheets', res.sheetWarning);
      }
      setNote('');
      await loadDashboard();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể nhận data.';
      const isEmpty = msg.includes('không còn data');
      notify(isEmpty ? 'warning' : 'error', isEmpty ? 'Hết data khả dụng' : 'Không thể nhận data', msg);
      await loadDashboard();
    } finally {
      setClaiming(false);
      actionLockRef.current = false;
    }
  };

  const handleUpdateStatus = async () => {
    if (!data?.currentLead || actionLockRef.current || updating) return;
    if (!selectedStatus || selectedStatus === data.pendingStatusName) {
      notify(
        'warning',
        'Chưa chọn trạng thái xử lý',
        `Vui lòng chọn kết quả liên hệ khác "${data.pendingStatusName}".`,
      );
      return;
    }

    actionLockRef.current = true;
    setUpdating(true);
    try {
      const res = await apiFetch<{
        lead: LeadItem;
        message: string;
        sheetWarning?: string | null;
      }>(`/api/ctv/leads/${data.currentLead.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ statusName: selectedStatus, note: note.trim() }),
      });
      notify('success', 'Cập nhật trạng thái thành công', res.message);
      if (res.sheetWarning) {
        notify('warning', 'Cảnh báo đồng bộ Google Sheets', res.sheetWarning);
      }
      setNote('');
      await loadDashboard();
    } catch (err) {
      notify(
        'error',
        'Cập nhật thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setUpdating(false);
      actionLockRef.current = false;
    }
  };

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopied(true);
      notify('info', 'Đã sao chép số điện thoại', phone);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('error', 'Không thể sao chép', 'Vui lòng copy thủ công số điện thoại.');
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 bg-white rounded-xl border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-80 bg-white rounded-xl border border-slate-200 animate-pulse" />
      </div>
    );
  }

  const { stats, currentLead, claimState, statuses, pendingStatusName } = data;
  const selectableStatuses = statuses.filter((s) => s.name !== pendingStatusName && !s.isHidden);

  return (
    <div className="space-y-6">
      {/* 1. Personal 6-metric KPI bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Tổng data đã nhận</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {stats.totalReceived}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Đã cập nhật trạng thái</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1.5">
            {stats.totalUpdated}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Đang Chưa liên hệ</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 mt-1.5">
            {stats.pendingCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Quan tâm</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-1.5">
            {stats.interestedCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Không nghe máy</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-700 mt-1.5">
            {stats.noAnswerCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Không có nhu cầu</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-700 mt-1.5">
            {stats.noNeedCount}
          </p>
        </div>
      </div>

      {/* 2. Central Focal Anchor: DATA KHÁCH HÀNG HIỆN TẠI */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-slate-900 text-white">
          <div>
            <h2 className="text-base font-bold tracking-tight">DATA KHÁCH HÀNG HIỆN TẠI</h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Nguyên tắc 1-1: Cập nhật trạng thái data hiện tại trước khi nhận data kế tiếp
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-300 font-mono tabular-nums">
              Kho khả dụng: {data.availableLeadsCount}
            </span>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              aria-label="Làm mới"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          {/* Case A: Never claimed any data yet */}
          {claimState === 'first' && !currentLead && (
            <div className="text-center py-8 max-w-md mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center mx-auto mb-4">
                <Inbox className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Sẵn sàng nhận data khách hàng</h3>
              <p className="text-sm text-slate-500 mt-2 leading-relaxed">
                Hệ thống sẽ cấp đúng 1 data khách hàng tiếp theo cho bạn. Sau khi liên hệ và cập
                nhật trạng thái, bạn có thể nhận liên tục data mới.
              </p>
              <button
                type="button"
                disabled={claiming || data.availableLeadsCount === 0}
                onClick={() => void handleClaimLead()}
                className="mt-6 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 text-sm font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <span>
                  {claiming
                    ? 'Đang cấp data...'
                    : data.availableLeadsCount === 0
                      ? 'Hiện tại đã hết data mới'
                      : 'NHẬN DATA ĐẦU TIÊN'}
                </span>
                {!claiming && data.availableLeadsCount > 0 && <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          )}

          {/* Case B or C: Showing current or last updated lead */}
          {currentLead && (
            <div className="space-y-6">
              {claimState === 'locked' ? (
                <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-semibold">
                      Bạn cần cập nhật trạng thái data hiện tại trước khi nhận data tiếp theo.
                    </p>
                    <p className="text-amber-800 mt-0.5 text-xs">
                      Vui lòng liên hệ khách hàng bên dưới và xác nhận kết quả xử lý để mở khóa lượt
                      nhận tiếp theo.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-semibold">
                        Đã hoàn thành xử lý data {currentLead.dataCode}. Nút nhận data tiếp theo đã
                        mở khóa.
                      </p>
                      <p className="text-emerald-800 text-xs mt-0.5">
                        Nhấn nút bên phải khi bạn sẵn sàng nhận khách hàng mới.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={claiming || data.availableLeadsCount === 0}
                    onClick={() => void handleClaimLead()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>
                      {claiming
                        ? 'Đang lấy data...'
                        : data.availableLeadsCount === 0
                          ? 'Hết data trong kho'
                          : 'NHẬN DATA TIẾP THEO'}
                    </span>
                    {!claiming && data.availableLeadsCount > 0 && <ArrowRight className="w-4 h-4" />}
                  </button>
                </div>
              )}

              {/* Lead Detail Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
                <div className="lg:col-span-7 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Mã data · Dòng Sheet #{currentLead.sheetRowNumber ?? '—'}
                      </p>
                      <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {currentLead.dataCode}
                      </p>
                    </div>
                    <DataStatusText status={currentLead.statusName} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Tên khách hàng</p>
                      <p className="text-lg font-bold text-slate-900 mt-1">
                        {currentLead.customerName}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-500">Thời gian nhận data</p>
                      <p className="text-sm font-semibold font-mono tabular-nums text-slate-700 mt-1.5">
                        {formatDateTimeVN(currentLead.assignedAt)}
                      </p>
                    </div>
                  </div>

                  {/* Phone + Actions */}
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Số điện thoại liên hệ</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-blue-800 tracking-tight mt-0.5">
                        {currentLead.phone || 'Chưa có SĐT'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => void handleCopyPhone(currentLead.phone)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                      >
                        {copied ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                        <span>{copied ? 'Đã chép' : 'Sao chép SĐT'}</span>
                      </button>
                      {currentLead.phone && (
                        <a
                          href={`tel:${currentLead.phone.replace(/\s+/g, '')}`}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <PhoneCall className="w-4 h-4" />
                          <span>Gọi ngay</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-500">Thông tin bổ sung</p>
                    <div className="mt-1.5 p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 leading-relaxed min-h-[56px]">
                      {currentLead.extraInfo || 'Không có ghi chú bổ sung từ nguồn data.'}
                    </div>
                  </div>
                </div>

                {/* Status Update Panel */}
                <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">Cập nhật trạng thái xử lý</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Chọn kết quả sau khi liên hệ với khách hàng {currentLead.customerName}.
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Trạng thái liên hệ
                      </label>
                      <select
                        value={selectedStatus}
                        onChange={(e) => setSelectedStatus(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 font-medium text-slate-900"
                      >
                        {selectableStatuses.map((s) => (
                          <option key={s.id} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Ghi chú cuộc gọi (tùy chọn)
                      </label>
                      <textarea
                        rows={3}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Ví dụ: Khách hẹn gọi lại vào 14h chiều mai..."
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
                      />
                    </div>
                  </div>

                  <div className="pt-4 mt-4 border-t border-slate-200 space-y-2.5">
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => void handleUpdateStatus()}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-60"
                    >
                      <span>{updating ? 'Đang lưu trạng thái...' : 'XÁC NHẬN CẬP NHẬT'}</span>
                    </button>

                    {claimState === 'locked' && (
                      <button
                        type="button"
                        disabled
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-400 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>NHẬN DATA TIẾP THEO (Đang khóa)</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
