import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface OverviewResponse {
  kpis: {
    totalCtv: number;
    activeCtv: number;
    pendingCtv: number;
    lockedCtv: number;
    totalLeads: number;
    assignedLeads: number;
    unassignedLeads: number;
    pendingContactLeads: number;
    updatedLeads: number;
    pendingRequests: number;
    syncErrorCount: number;
  };
  statusBreakdown: Array<{ name: string; count: number; color: string }>;
  ctvLeaderboard: Array<{
    id: number;
    ctvCode: string;
    ctvStt: number | null;
    fullName: string;
    zaloName: string;
    status: string;
    totalReceived: number;
    totalProcessed: number;
    pendingCount: number;
  }>;
  dailyActivity: Array<{ date: string; assigned: number; updated: number }>;
}

interface AdminOverviewProps {
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AdminOverview({ notify }: AdminOverviewProps) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<OverviewResponse>('/api/admin/overview');
      setData(res);
    } catch (err) {
      notify(
        'error',
        'Không thể tải thống kê',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-24 bg-white rounded-xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const { kpis, statusBreakdown, ctvLeaderboard, dailyActivity } = data;
  const maxDaily = Math.max(1, ...dailyActivity.map((d) => Math.max(d.assigned, d.updated)));
  const maxStatusCount = Math.max(1, ...statusBreakdown.map((s) => s.count));
  const maxCtvCount = Math.max(1, ...ctvLeaderboard.map((c) => c.totalReceived));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Tổng quan hệ thống</h2>
          <p className="text-sm text-slate-500 mt-1">
            Số liệu phân phối data 1-1, hiệu suất CTV và tiến độ xử lý theo thời gian thực.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Làm mới số liệu</span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Tổng số CTV</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.totalCtv}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">CTV đang hoạt động</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {kpis.activeCtv}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">CTV chờ duyệt</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 mt-1">
            {kpis.pendingCtv}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Tổng data hệ thống</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.totalLeads}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Data chưa cấp</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-1">
            {kpis.unassignedLeads}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Data đã cấp</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.assignedLeads}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Đang Chưa liên hệ</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 mt-1">
            {kpis.pendingContactLeads}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Đã cập nhật trạng thái</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {kpis.updatedLeads}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Yêu cầu chờ xử lý</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.pendingRequests}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Lỗi đồng bộ Sheet</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              kpis.syncErrorCount > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {kpis.syncErrorCount}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Daily Activity SVG Chart */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">Hoạt động 14 ngày gần nhất</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                So sánh số data được cấp và số data hoàn thành cập nhật trạng thái mỗi ngày
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-blue-600 inline-block" />
                Đã cấp
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-emerald-600 inline-block" />
                Đã xử lý
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <div className="min-w-[520px]">
              <svg viewBox="0 0 640 200" className="w-full h-48">
                {/* Horizontal gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                  const y = 165 - ratio * 140;
                  return (
                    <line
                      key={idx}
                      x1="28"
                      y1={y}
                      x2="630"
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    />
                  );
                })}

                {dailyActivity.map((d, i) => {
                  const groupX = 36 + i * 42;
                  const hAssigned = (d.assigned / maxDaily) * 135;
                  const hUpdated = (d.updated / maxDaily) * 135;
                  return (
                    <g key={d.date}>
                      <rect
                        x={groupX}
                        y={165 - hAssigned}
                        width="12"
                        height={Math.max(2, hAssigned)}
                        rx="2"
                        fill="#2563eb"
                      >
                        <title>{`${d.date}: Đã cấp ${d.assigned}`}</title>
                      </rect>
                      <rect
                        x={groupX + 14}
                        y={165 - hUpdated}
                        width="12"
                        height={Math.max(2, hUpdated)}
                        rx="2"
                        fill="#16a34a"
                      >
                        <title>{`${d.date}: Đã xử lý ${d.updated}`}</title>
                      </rect>
                      <text
                        x={groupX + 13}
                        y="185"
                        textAnchor="middle"
                        fontSize="10"
                        fill="#64748b"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {d.date.slice(5)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* Status Distribution Chart */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6">
          <h3 className="text-base font-bold text-slate-900">Phân bổ trạng thái data</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Tổng hợp trên các data đã phân công cho CTV
          </p>

          <div className="space-y-3">
            {statusBreakdown.map((item) => {
              const pct = Math.round((item.count / maxStatusCount) * 100);
              const barColor =
                item.name === 'Chưa liên hệ'
                  ? 'bg-amber-500'
                  : item.color === 'green'
                    ? 'bg-emerald-600'
                    : item.color === 'blue' || item.color === 'indigo'
                      ? 'bg-blue-600'
                      : item.color === 'red'
                        ? 'bg-red-500'
                        : 'bg-slate-500';
              return (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 truncate">{item.name}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {item.count}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${item.count === 0 ? 0 : Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* CTV Distribution & Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6">
          <h3 className="text-base font-bold text-slate-900">Phân phối data theo CTV</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Tỉ lệ đã xử lý so với tổng data nhận của từng CTV
          </p>

          {ctvLeaderboard.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">Chưa có CTV hoạt động.</p>
          ) : (
            <div className="space-y-3.5">
              {ctvLeaderboard.slice(0, 10).map((c) => {
                const totalW = Math.round((c.totalReceived / maxCtvCount) * 100);
                const procW =
                  c.totalReceived > 0 ? Math.round((c.totalProcessed / c.totalReceived) * 100) : 0;
                return (
                  <div key={c.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 truncate">
                        {c.ctvCode} · {c.zaloName || c.fullName}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {c.totalProcessed}/{c.totalReceived}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400 rounded-full overflow-hidden"
                        style={{ width: `${c.totalReceived === 0 ? 0 : Math.max(4, totalW)}%` }}
                      >
                        <div className="h-full bg-blue-600" style={{ width: `${procW}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">Bảng xếp hạng CTV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sắp xếp theo tổng số data đã hoàn thành cập nhật trạng thái
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Hạng</th>
                  <th className="py-2.5 px-4">Mã CTV</th>
                  <th className="py-2.5 px-4">Họ tên / Zalo</th>
                  <th className="py-2.5 px-4 text-right">Đã nhận</th>
                  <th className="py-2.5 px-4 text-right">Đã xử lý</th>
                  <th className="py-2.5 px-4 text-right">Chưa liên hệ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {ctvLeaderboard.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Chưa có dữ liệu xếp hạng.
                    </td>
                  </tr>
                ) : (
                  ctvLeaderboard.map((ctv, i) => (
                    <tr key={ctv.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-700">
                        #{i + 1}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-blue-700">
                        {ctv.ctvCode}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="font-medium text-slate-900">{ctv.fullName}</span>
                        <span className="text-xs text-slate-500 ml-1.5">({ctv.zaloName})</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {ctv.totalReceived}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {ctv.totalProcessed}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-600">
                        {ctv.pendingCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
