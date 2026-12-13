import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck,
  Clock,
  Lock,
  Ban,
  LogOut,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { apiFetch } from '../lib/api';
import type { UserProfile } from '../types';

interface AuthViewProps {
  needsAdminSetup?: boolean;
  pendingUser: UserProfile | null;
  onAuthenticated: (user: UserProfile) => void;
  onRefreshMe: () => Promise<void>;
  onLogout: () => Promise<void>;
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

const GoogleLogo = () => (
  <svg viewBox="0 0 48 48" className="w-[18px] h-[18px] shrink-0" style={{ display: 'block' }}>
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export function AuthView({
  pendingUser,
  onAuthenticated,
  onRefreshMe,
  onLogout,
  notify,
}: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [adminLoginMode, setAdminLoginMode] = useState(false);
  const [needsPasswordClaim, setNeedsPasswordClaim] = useState(false);

  const [googlePendingInfo, setGooglePendingInfo] = useState<{
    email: string;
    suggestedName: string;
  } | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [zaloName, setZaloName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loading, setLoading] = useState(false);

  // Secret 3-click counter on the word "gốc" within 2 seconds
  const secretClickCountRef = useRef(0);
  const secretLastClickRef = useRef(0);
  const secretResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (secretResetTimerRef.current) {
        clearTimeout(secretResetTimerRef.current);
      }
    };
  }, []);

  const handleSecretWordClick = async () => {
    const now = Date.now();
    if (now - secretLastClickRef.current > 2000) {
      secretClickCountRef.current = 1;
    } else {
      secretClickCountRef.current += 1;
    }
    secretLastClickRef.current = now;

    if (secretResetTimerRef.current) {
      clearTimeout(secretResetTimerRef.current);
    }

    if (secretClickCountRef.current >= 3) {
      secretClickCountRef.current = 0;
      secretLastClickRef.current = 0;
      try {
        const res = await fetch('/api/auth/admin-status', { credentials: 'include' });
        if (res.ok) {
          const data = (await res.json()) as { needsPasswordClaim?: boolean };
          setNeedsPasswordClaim(Boolean(data.needsPasswordClaim));
        }
      } catch {
        setNeedsPasswordClaim(false);
      }
      setGooglePendingInfo(null);
      setAdminLoginMode(true);
      return;
    }

    secretResetTimerRef.current = setTimeout(() => {
      secretClickCountRef.current = 0;
    }, 2000);
  };

  // Pending / Locked / Rejected screen
  if (pendingUser) {
    const isPending = pendingUser.status === 'pending';
    const isLocked = pendingUser.status === 'locked';

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 p-8">
          <div className="flex items-center gap-3 mb-6">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                isPending
                  ? 'bg-amber-50 text-amber-600 border border-amber-200'
                  : isLocked
                    ? 'bg-red-50 text-red-600 border border-red-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              {isPending ? (
                <Clock className="w-6 h-6" />
              ) : isLocked ? (
                <Lock className="w-6 h-6" />
              ) : (
                <Ban className="w-6 h-6" />
              )}
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {isPending
                  ? 'Tài khoản đang chờ Admin duyệt'
                  : isLocked
                    ? 'Tài khoản đã bị khóa'
                    : 'Yêu cầu đăng ký bị từ chối'}
              </h1>
              <p className="text-sm text-slate-500 mt-0.5">
                {pendingUser.fullName} · {pendingUser.email}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700 leading-relaxed mb-6">
            {isPending && (
              <>
                Hồ sơ đăng ký CTV của bạn (Zalo: <strong>{pendingUser.zaloName}</strong>) đã được
                ghi nhận ở trạng thái <strong>Chờ Admin duyệt</strong>. Bạn sẽ nhận được mã CTV và
                quyền truy cập Dashboard ngay sau khi Admin phê duyệt.
              </>
            )}
            {isLocked && (
              <>
                Tài khoản CTV của bạn hiện đang tạm khóa quyền truy cập hệ thống. Vui lòng liên hệ
                Admin để được kiểm tra và mở khóa lại.
              </>
            )}
            {!isPending && !isLocked && (
              <>
                Yêu cầu đăng ký cộng tác viên của bạn chưa được phê duyệt. Vui lòng liên hệ quản
                trị viên nếu có nhầm lẫn.
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void onRefreshMe()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Kiểm tra lại trạng thái</span>
            </button>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleGoogleAuth = async (intent: 'login' | 'register') => {
    setLoading(true);
    try {
      await signInWithGoogle();
      const res = await apiFetch<{
        user?: UserProfile;
        linked?: boolean;
        needsRegistration?: boolean;
        email?: string;
        suggestedName?: string;
      }>('/api/auth/google-sync', {
        method: 'POST',
        body: JSON.stringify({}),
      });

      if (res.needsRegistration && res.email) {
        setGooglePendingInfo({
          email: res.email,
          suggestedName: res.suggestedName || '',
        });
        setFullName(res.suggestedName || '');
        setEmail(res.email);
        notify(
          'info',
          'Bổ sung thông tin CTV',
          'Vui lòng nhập Họ tên, Tên Zalo và Số điện thoại để hoàn tất đăng ký.',
        );
      } else if (res.user) {
        onAuthenticated(res.user);
        if (res.user.status === 'pending') {
          notify(
            'info',
            'Tài khoản đang chờ duyệt',
            'Gmail này đã được ghi nhận và đang ở trạng thái Chờ Admin duyệt.',
          );
        } else if (intent === 'register' && res.linked) {
          notify('info', 'Đã liên kết tài khoản Google hiện có');
        } else {
          notify('success', 'Đăng nhập thành công');
        }
      }
    } catch (err) {
      notify(
        'error',
        'Xác thực Google thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleCompleteRegistration = async (e: FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !zaloName.trim() || !phone.trim()) {
      notify('warning', 'Thiếu thông tin', 'Vui lòng nhập đầy đủ Họ tên, Tên Zalo và Số điện thoại.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ user: UserProfile; message?: string }>('/api/auth/google-sync', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          zaloName: zaloName.trim(),
          phone: phone.trim(),
        }),
      });
      onAuthenticated(res.user);
      notify(
        'success',
        'Đăng ký thành công! Vui lòng chờ Admin phê duyệt tài khoản.',
      );
    } catch (err) {
      notify(
        'error',
        'Không thể hoàn tất đăng ký',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStandardSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await apiFetch<{ user: UserProfile; message?: string }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, zaloName, phone, password }),
        });
        onAuthenticated(res.user);
        notify(
          'success',
          'Đăng ký thành công! Vui lòng chờ Admin phê duyệt tài khoản.',
          res.message,
        );
      } else {
        const res = await apiFetch<{ user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        onAuthenticated(res.user);
        notify('success', 'Đăng nhập thành công');
      }
    } catch (err) {
      notify(
        'error',
        mode === 'login' ? 'Đăng nhập thất bại' : 'Đăng ký thất bại',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const endpoint = needsPasswordClaim ? '/api/auth/admin-claim' : '/api/auth/admin-login';
      const res = await apiFetch<{ user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      onAuthenticated(res.user);
      notify('success', 'Đăng nhập quản trị viên thành công');
    } catch (err) {
      notify(
        'error',
        'Đăng nhập quản trị thất bại',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand / System Overview Column */}
      <div className="lg:w-[44%] bg-slate-900 text-white p-8 lg:p-12 flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-blue-300 mb-8">
            <ShieldCheck className="w-5 h-5" />
            <span>Hệ thống nội bộ</span>
          </div>
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight max-w-md">
            CTV DATA NGUYỄN
          </h1>
          <p className="text-slate-300 text-base mt-4 max-w-md leading-relaxed">
            Nền tảng quản lý cộng tác viên, phân phối dữ liệu khách hàng theo quy trình 1-1 kiểm
            soát chặt chẽ và đồng bộ trực tiếp với Google Sheets.
          </p>
        </div>

        <div className="mt-10 pt-8 border-t border-slate-800 space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">Cơ chế cấp data 1-1 nguyên tử</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Mỗi CTV chỉ nhận 1 khách hàng tại một thời điểm, đảm bảo không trùng lặp dữ liệu.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">Đồng bộ hai chiều Google Sheets</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Tự động ghi nhận STT CTV, tên CTV và trạng thái xử lý ngay về trang tính{' '}
                <span onClick={() => void handleSecretWordClick()}>gốc</span>.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-7 sm:p-8 overflow-hidden">
          <AnimatePresence mode="wait">
            {adminLoginMode ? (
              <motion.div
                key="admin-login"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
              >
                <form onSubmit={handleAdminSubmit} className="space-y-4">
                  <div className="mb-2">
                    <h2 className="text-xl font-bold text-slate-900">Đăng nhập quản trị viên</h2>
                    <p className="text-sm text-slate-500 mt-1">
                      {needsPasswordClaim
                        ? 'Thiết lập mật khẩu khởi tạo cho tài khoản Super Admin.'
                        : 'Khu vực xác thực dành riêng cho Super Admin hệ thống.'}
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="Nhập email quản trị"
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-60"
                  >
                    <span>{loading ? 'Đang xác thực...' : 'Đăng nhập'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAdminLoginMode(false);
                      setAdminPassword('');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Quay lại giao diện đăng nhập thông thường</span>
                  </button>
                </form>
              </motion.div>
            ) : googlePendingInfo ? (
              <motion.div
                key="google-complete"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                <form onSubmit={handleGoogleCompleteRegistration} className="space-y-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Hoàn tất đăng ký CTV</h2>
                    <p className="text-sm text-slate-500 mt-1">
                      Gmail đã xác thực:{' '}
                      <strong className="text-slate-800">{googlePendingInfo.email}</strong>
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Họ và tên
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nguyễn Văn A"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Tên Zalo
                    </label>
                    <input
                      type="text"
                      required
                      value={zaloName}
                      onChange={(e) => setZaloName(e.target.value)}
                      placeholder="VD: Đức Nguyên"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Số điện thoại
                    </label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="09xx xxx xxx"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setGooglePendingInfo(null)}
                      className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Quay lại
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
                    >
                      <span>{loading ? 'Đang gửi...' : 'Hoàn tất đăng ký CTV'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </motion.div>
            ) : (
              <motion.div
                key="ctv-auth"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {/* Public 2-Tab Switcher ONLY */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className={`flex-1 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                      mode === 'login'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Đăng nhập
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('register')}
                    className={`flex-1 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                      mode === 'register'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Đăng ký CTV
                  </button>
                </div>

                {/* 1. Heading */}
                <div className="mb-5">
                  <h2 className="text-xl font-bold text-slate-900">
                    {mode === 'login' ? 'Đăng nhập hệ thống' : 'Đăng ký Cộng tác viên'}
                  </h2>
                  <p className="text-sm text-slate-500 mt-1">
                    {mode === 'login'
                      ? 'Sử dụng tài khoản Google hoặc Gmail đã đăng ký.'
                      : 'Tài khoản sau khi đăng ký sẽ ở trạng thái Chờ Admin duyệt.'}
                  </p>
                </div>

                {/* 2. Official Google Button */}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGoogleAuth(mode)}
                  className="w-full h-[44px] px-4 bg-white border border-slate-300 rounded-lg text-slate-900 text-sm font-medium inline-flex items-center justify-center gap-2.5 hover:bg-slate-50 hover:border-slate-400 transition-colors disabled:opacity-60"
                >
                  <GoogleLogo />
                  <span>
                    {mode === 'login' ? 'Tiếp tục với Google' : 'Đăng ký nhanh bằng Google'}
                  </span>
                </button>

                {/* 3. Divider */}
                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white px-3 text-slate-400">
                      {mode === 'login'
                        ? 'hoặc đăng nhập bằng Gmail và mật khẩu'
                        : 'Hoặc đăng ký bằng Gmail và mật khẩu'}
                    </span>
                  </div>
                </div>

                {/* 4. Personal fields + 5. Action button */}
                <form onSubmit={handleStandardSubmit} className="space-y-4">
                  {mode === 'register' && (
                    <>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">
                          Họ và tên
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Nguyễn Văn A"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1.5">
                            Tên Zalo
                          </label>
                          <input
                            type="text"
                            required
                            value={zaloName}
                            onChange={(e) => setZaloName(e.target.value)}
                            placeholder="VD: Đức Nguyên"
                            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1.5">
                            Số điện thoại
                          </label>
                          <input
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="09xx xxx xxx"
                            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Địa chỉ Gmail
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="example@gmail.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Mật khẩu
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60"
                  >
                    <span>
                      {loading
                        ? 'Đang xử lý...'
                        : mode === 'login'
                          ? 'Đăng nhập'
                          : 'Đăng ký tài khoản CTV'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
