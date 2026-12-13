import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Clock, Filter } from 'lucide-react';
import { apiFetch, formatDateTimeVN } from '../../lib/api';
import type { ActivityLogItem, CtvRequestItem } from '../../types';

interface CtvOption {
  id: number;
  fullName: string;
  ctvCode: string | null;
}

interface AdminRequestsLogsProps {
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

const TYPE_LABELS: Record<string, string> = {
  leave: 'Xin nghỉ phép',
  data_issue: 'Sự cố data',
  wrong_info: 'Data sai thông tin',
  feedback: 'Phản hồi / Ghi chú',
};

export function AdminRequestsLogs({ notify }: AdminRequestsLogsProps) {
  const [tab, setTab] = useState<'requests' | 'logs'>('requests');
  const [requests, setRequests] = useState<CtvRequestItem[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [ctvs, setCtvs] = useState<CtvOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [noteById, setNoteById] = useState<Record<number, string>>({});
  const [filterCtvId, setFilterCtvId] = useState('all');
  const [filterDate, setFilterDate] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const logParams = new URLSearchParams();
      if (filterCtvId !== 'all') logParams.set('ctvId', filterCtvId);
      if (filterDate) logParams.set('date', filterDate);

      const [reqRes, logRes, ctvRes] = await Promise.all([
        apiFetch<{ requests: CtvRequestItem[] }>('/api/admin/requests'),
        apiFetch<{ logs: ActivityLogItem[] }>(`/api/admin/logs?${logParams.toString()}`),
        apiFetch<{ ctvs: CtvOption[] }>('/api/admin/ctvs'),
      ]);
      setRequests(reqRes.requests);
      setLogs(logRes.logs);
      setCtvs(ctvRes.ctvs);
    } catch (err) {
      notify(
        'error',
        'Không thể tải dữ liệu',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [filterCtvId, filterDate, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleReview = async (id: number, status: 'approved' | 'rejected') => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/requests/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          adminNote: noteById[id] || '',
        }),
      });
      notify('success', 'Đã xử lý yêu cầu', res.message);
      await loadData();
    } catch (err) {
      notify(
        'error',
        'Thao tác thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Yêu cầu CTV & Nhật ký hoạt động</h2>
          <p className="text-sm text-slate-500 mt-1">
            Phê duyệt nghỉ phép, xử lý báo cáo data và kiểm tra nhật ký bất biến toàn hệ thống.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'requests' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Yêu cầu & Nghỉ phép ({requests.filter((r) => r.status === 'pending').length})
          </button>
          <button
            type="button"
            onClick={() => setTab('logs')}
            className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'logs' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Nhật ký hoạt động
          </button>
        </div>
      </div>

      {tab === 'requests' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Đang tải yêu cầu...</div>
          ) : requests.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Chưa có yêu cầu hay báo cáo nào từ CTV.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {requests.map((r) => (
                <div key={r.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">
                        {r.ctvCode || ''} {r.ctvName}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{TYPE_LABELS[r.type] || r.type}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">
                        {formatDateTimeVN(r.createdAt)}
                      </span>
                    </div>

                    {r.status === 'approved' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Đã duyệt</span>
                      </span>
                    ) : r.status === 'rejected' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-red-50 text-red-700 border-red-200">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Từ chối</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-amber-50 text-amber-700 border-amber-200">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Chờ duyệt</span>
                      </span>
                    )}
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{r.title}</h4>
                    <p className="text-sm text-slate-600 mt-1">{r.content}</p>
                    {r.type === 'leave' && (r.leaveStartDate || r.leaveEndDate) && (
                      <p className="text-xs font-mono tabular-nums text-slate-500 mt-1">
                        Thời gian nghỉ: {r.leaveStartDate || '—'} → {r.leaveEndDate || '—'}
                      </p>
                    )}
                  </div>

                  {r.status === 'pending' ? (
                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      <input
                        type="text"
                        value={noteById[r.id] || ''}
                        onChange={(e) => setNoteById({ ...noteById, [r.id]: e.target.value })}
                        placeholder="Nhập ghi chú phản hồi cho CTV..."
                        className="flex-1 min-w-[200px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => void handleReview(r.id, 'approved')}
                        className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                      >
                        Duyệt yêu cầu
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReview(r.id, 'rejected')}
                        className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
                      >
                        Từ chối
                      </button>
                    </div>
                  ) : (
                    r.adminNote && (
                      <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                        <strong>Ghi chú Admin:</strong> {r.adminNote}
                      </p>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Filter className="w-4 h-4" />
              <span>Lọc nhật ký:</span>
            </div>
            <select
              value={filterCtvId}
              onChange={(e) => setFilterCtvId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Tất cả người dùng</option>
              {ctvs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.ctvCode || 'Chưa cấp'} · {c.fullName}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            />
            {filterDate && (
              <button
                type="button"
                onClick={() => setFilterDate('')}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Xóa lọc ngày
              </button>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-500">Đang tải nhật ký...</div>
            ) : logs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Không có bản ghi nhật ký nào.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Thời gian</th>
                      <th className="py-3 px-4">Người thực hiện</th>
                      <th className="py-3 px-4">Vai trò</th>
                      <th className="py-3 px-4">Nội dung thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTimeVN(log.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {log.actorName}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 uppercase font-mono">
                          {log.actorRole}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{log.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
