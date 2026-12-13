import { CheckCircle2, Clock, AlertCircle, Lock, Ban, CircleDot } from 'lucide-react';

export function DataStatusText({
  status,
  color,
}: {
  status: string;
  color?: string;
}) {
  const isPending = status === 'Chưa liên hệ';
  const inferredColor =
    color ||
    (isPending
      ? 'amber'
      : status === 'Đã liên hệ' || status === 'Quan tâm'
        ? 'green'
        : status === 'Sai số điện thoại' || status === 'Không đủ điều kiện'
          ? 'red'
          : status === 'Hẹn liên hệ lại'
            ? 'blue'
            : 'slate');

  const colorMap: Record<string, string> = {
    amber: 'text-amber-700 bg-amber-50 border-amber-200',
    green: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    blue: 'text-blue-700 bg-blue-50 border-blue-200',
    indigo: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    red: 'text-red-700 bg-red-50 border-red-200',
    slate: 'text-slate-700 bg-slate-100 border-slate-200',
  };

  const cls = colorMap[inferredColor] || colorMap.slate;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${cls}`}
    >
      {isPending ? (
        <Clock className="w-3.5 h-3.5 shrink-0" />
      ) : inferredColor === 'green' ? (
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      ) : inferredColor === 'red' ? (
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <CircleDot className="w-3.5 h-3.5 shrink-0" />
      )}
      <span>{status}</span>
    </span>
  );
}

export function AccountStatusText({ status }: { status: string }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Đang hoạt động</span>
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-amber-50 text-amber-700 border-amber-200 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Chờ duyệt</span>
      </span>
    );
  }
  if (status === 'locked') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-red-50 text-red-700 border-red-200 whitespace-nowrap">
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span>Đã khóa</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md border bg-slate-100 text-slate-600 border-slate-200 whitespace-nowrap">
      <Ban className="w-3.5 h-3.5 shrink-0" />
      <span>Từ chối</span>
    </span>
  );
}
