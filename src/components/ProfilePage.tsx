import { useState, type FormEvent } from 'react';
import { Save, KeyRound } from 'lucide-react';
import { apiFetch, formatDateVN } from '../lib/api';
import { AccountStatusText } from './StatusBadge';
import type { UserProfile } from '../types';

interface ProfilePageProps {
  user: UserProfile;
  onUpdated: (user: UserProfile) => void;
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function ProfilePage({ user, onUpdated, notify }: ProfilePageProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [zaloName, setZaloName] = useState(user.zaloName);
  const [phone, setPhone] = useState(user.phone || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile; message: string }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          zaloName,
          phone,
          currentPassword: currentPassword || undefined,
          newPassword: newPassword || undefined,
        }),
      });
      onUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      notify('success', 'Đã lưu thay đổi', res.message);
    } catch (err) {
      notify(
        'error',
        'Cập nhật thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Thông tin tài khoản</h2>
        <p className="text-sm text-slate-500 mt-1">
          Thông tin định danh dùng để phân phối data và đồng bộ lên Google Sheets.
        </p>
      </div>

      {/* Read-only System Identity Summary */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <p className="text-lg font-bold text-slate-900">{user.fullName}</p>
            <p className="text-sm text-slate-500 mt-0.5">{user.email}</p>
          </div>
          <AccountStatusText status={user.status} />
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5">
          <div>
            <dt className="text-xs font-medium text-slate-500">Mã CTV / Vai trò</dt>
            <dd className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
              {user.role === 'admin' ? 'ADMIN' : user.ctvCode || 'Chưa cấp'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">STT trên Google Sheets</dt>
            <dd className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
              {user.ctvStt !== null ? user.ctvStt : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Ngày tham gia</dt>
            <dd className="text-base font-semibold tabular-nums text-slate-900 mt-1">
              {formatDateVN(user.joinedAt || user.createdAt)}
            </dd>
          </div>
        </dl>
      </div>

      {/* Editable Form */}
      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
        <h3 className="text-base font-bold text-slate-900">Chỉnh sửa hồ sơ cá nhân</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Họ và tên</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tên Zalo</label>
            <input
              type="text"
              required
              value={zaloName}
              onChange={(e) => setZaloName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Số điện thoại</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="09xx xxx xxx"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Gmail (cố định)</label>
            <input
              type="email"
              disabled
              value={user.email}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-100 text-slate-500 border border-slate-200 rounded-lg cursor-not-allowed"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <div className="flex items-center gap-2 mb-3">
            <KeyRound className="w-4 h-4 text-slate-500" />
            <h4 className="text-sm font-semibold text-slate-800">Đổi hoặc thiết lập mật khẩu</h4>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Mật khẩu hiện tại (bỏ trống nếu chưa đặt)
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Mật khẩu mới (tối thiểu 6 ký tự)
              </label>
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Để trống nếu không đổi"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
