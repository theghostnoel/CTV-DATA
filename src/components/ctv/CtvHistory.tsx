import { useCallback, useEffect, useState } from 'react';
import { Search, Copy, Filter } from 'lucide-react';
import { apiFetch, formatDateTimeVN } from '../../lib/api';
import { DataStatusText } from '../StatusBadge';
import type { DataStatusConfig, LeadItem } from '../../types';

interface CtvHistoryProps {
  statuses: DataStatusConfig[];
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function CtvHistory({ statuses, notify }: CtvHistoryProps) {
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);

      const res = await apiFetch<{ leads: LeadItem[] }>(`/api/ctv/history?${params.toString()}`);
      setLeads(res.leads);
    } catch (err) {
      notify(
        'error',
        'Lỗi tải lịch sử',
        err instanceof Error ? err.message : 'Không thể tải lịch sử data.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, fromDate, toDate, notify]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      notify('info', 'Đã sao chép SĐT', phone);
    } catch {
      notify('error', 'Không thể sao chép');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Lịch sử data đã nhận</h2>
        <p className="text-sm text-slate-500 mt-1">
          Danh sách toàn bộ khách hàng bạn đã nhận và cập nhật trạng thái.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên, SĐT, mã data..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="relative">
          <Filter className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">Tất cả trạng thái</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="Từ ngày"
          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />

        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="Đến ngày"
          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      {/* Table (Desktop) & Cards (Mobile) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải lịch sử...</div>
        ) : leads.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Chưa có data nào phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">STT</th>
                    <th className="py-3 px-4">Mã data</th>
                    <th className="py-3 px-4">Tên khách hàng</th>
                    <th className="py-3 px-4">Số điện thoại</th>
                    <th className="py-3 px-4">Thời gian nhận</th>
                    <th className="py-3 px-4">Trạng thái hiện tại</th>
                    <th className="py-3 px-4">Cập nhật gần nhất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {leads.map((lead, idx) => (
                    <tr key={lead.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-900">
                        {lead.dataCode}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{lead.customerName}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-blue-700 font-medium">
                            {lead.phone}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyPhone(lead.phone)}
                            title="Sao chép SĐT"
                            className="text-slate-400 hover:text-slate-700 p-1 rounded"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                        {formatDateTimeVN(lead.assignedAt)}
                      </td>
                      <td className="py-3 px-4">
                        <DataStatusText status={lead.statusName} />
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600">
                        {formatDateTimeVN(lead.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {leads.map((lead, idx) => (
                <div key={lead.id} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono tabular-nums font-semibold text-slate-600">
                      #{idx + 1} · {lead.dataCode}
                    </span>
                    <DataStatusText status={lead.statusName} />
                  </div>
                  <p className="text-base font-bold text-slate-900">{lead.customerName}</p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-sm font-semibold text-blue-700">
                      {lead.phone}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyPhone(lead.phone)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-md"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Sao chép</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    Nhận: {formatDateTimeVN(lead.assignedAt)} · Cập nhật:{' '}
                    {formatDateTimeVN(lead.updatedAt)}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
