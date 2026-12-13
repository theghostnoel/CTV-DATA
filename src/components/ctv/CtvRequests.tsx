import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Send, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { apiFetch, formatDateTimeVN } from '../../lib/api';
import type { CtvRequestItem } from '../../types';

interface CtvRequestsProps {
  onSeenNotifications: () => void;
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

const TYPE_LABELS: Record<string, string> = {
  leave: 'Xin nghỉ phép',
  data_issue: 'Báo cáo sự cố data',
  wrong_info: 'Data sai thông tin',
  feedback: 'Ghi chú / Phản hồi khác',
};

export function CtvRequests({ onSeenNotifications, notify }: CtvRequestsProps) {
  const [items, setItems] = useState<CtvRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [type, setType] = useState<'leave' | 'data_issue' | 'wrong_info' | 'feedback'>('leave');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [leaveStartDate, setLeaveStartDate] = useState('');
  const [leaveEndDate, setLeaveEndDate] = useState('');

  const loadRequests = useCallback(async () => {
    try {
      const res = await apiFetch<{ requests: CtvRequestItem[] }>('/api/ctv/requests');
      setItems(res.requests);
      if (res.requests.some((r) => !r.ctvSeenResponse)) {
        await apiFetch('/api/ctv/requests/mark-seen', { method: 'POST', body: '{}' });
        onSeenNotifications();
      }
    } catch (err) {
      notify(
        'error',
        'Không thể tải yêu cầu',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [notify, onSeenNotifications]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      notify('warning', 'Thiếu thông tin', 'Vui lòng nhập tiêu đề và nội dung.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/ctv/requests', {
        method: 'POST',
        body: JSON.stringify({
          type,
          title,
          content,
          leaveStartDate: type === 'leave' ? leaveStartDate : undefined,
          leaveEndDate: type === 'leave' ? leaveEndDate : undefined,
        }),
      });
      notify('success', 'Đã gửi yêu cầu', 'Admin sẽ xem xét và phản hồi cho bạn.');
      setTitle('');
      setContent('');
      setLeaveStartDate('');
      setLeaveEndDate('');
      await loadRequests();
    } catch (err) {
      notify(
        'error',
        'Không thể gửi yêu cầu',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Submit Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 space-y-4 h-fit"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-900">Gửi yêu cầu cho Admin</h2>
          <p className="text-xs text-slate-500 mt-1">
            Đăng ký nghỉ phép, báo cáo sự cố data hoặc góp ý vận hành.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Loại yêu cầu</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="leave">Xin nghỉ phép</option>
            <option value="data_issue">Báo cáo sự cố data</option>
            <option value="wrong_info">Báo cáo data sai thông tin</option>
            <option value="feedback">Ghi chú / Phản hồi</option>
          </select>
        </div>

        {type === 'leave' && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Từ ngày</label>
              <input
                type="date"
                value={leaveStartDate}
                onChange={(e) => setLeaveStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Đến ngày</label>
              <input
                type="date"
                value={leaveEndDate}
                onChange={(e) => setLeaveEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Tiêu đề</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Xin nghỉ phép buổi chiều ngày mai"
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Nội dung chi tiết</label>
          <textarea
            rows={4}
            required
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Mô tả chi tiết lý do hoặc mã data gặp sự cố..."
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
        >
          <Send className="w-4 h-4" />
          <span>{submitting ? 'Đang gửi...' : 'Gửi yêu cầu'}</span>
        </button>
      </form>

      {/* Request History */}
      <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Lịch sử yêu cầu đã gửi</h3>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Bạn chưa gửi yêu cầu hoặc báo cáo nào.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div key={item.id} className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      {TYPE_LABELS[item.type] || item.type}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">
                      {formatDateTimeVN(item.createdAt)}
                    </span>
                  </div>

                  {item.status === 'approved' ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Đã duyệt</span>
                    </span>
                  ) : item.status === 'rejected' ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-red-50 text-red-700 border-red-200">
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Từ chối</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-amber-50 text-amber-700 border-amber-200">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Chờ phản hồi</span>
                    </span>
                  )}
                </div>

                <h4 className="text-sm font-bold text-slate-900">{item.title}</h4>
                <p className="text-sm text-slate-600 leading-relaxed">{item.content}</p>
                {item.type === 'leave' && (item.leaveStartDate || item.leaveEndDate) && (
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    Thời gian nghỉ: {item.leaveStartDate || '—'} → {item.leaveEndDate || '—'}
                  </p>
                )}

                {item.adminNote && (
                  <div className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Phản hồi từ Admin: </span>
                    {item.adminNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
