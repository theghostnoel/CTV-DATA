import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LayoutDashboard,
  Users,
  Database,
  Settings,
  ClipboardList,
  History,
  UserCircle,
  LogOut,
  PhoneForwarded,
  Menu,
  X,
} from 'lucide-react';
import { auth, logOutFirebase } from './lib/firebase';
import { apiFetch } from './lib/api';
import { ToastContainer, type ToastItem } from './components/Toast';
import { AuthView } from './components/AuthView';
import { ProfilePage } from './components/ProfilePage';
import { CtvDashboard } from './components/ctv/CtvDashboard';
import { CtvHistory } from './components/ctv/CtvHistory';
import { CtvRequests } from './components/ctv/CtvRequests';
import { AdminOverview } from './components/admin/AdminOverview';
import { AdminCtvManager } from './components/admin/AdminCtvManager';
import { AdminDataManager } from './components/admin/AdminDataManager';
import { AdminSettings } from './components/admin/AdminSettings';
import { AdminRequestsLogs } from './components/admin/AdminRequestsLogs';
import type { DataStatusConfig, UserProfile } from './types';

type ActiveTab =
  | 'ctv_dashboard'
  | 'ctv_history'
  | 'ctv_requests'
  | 'admin_overview'
  | 'admin_ctvs'
  | 'admin_data'
  | 'admin_requests_logs'
  | 'admin_settings'
  | 'profile';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [statuses, setStatuses] = useState<DataStatusConfig[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('ctv_dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toastSeq = useRef(1);

  const notify = useCallback(
    (type: ToastItem['type'], title: string, message?: string) => {
      const id = toastSeq.current++;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const syncDefaultTabForUser = useCallback((u: UserProfile) => {
    setActiveTab((prev) => {
      if (u.role === 'admin') {
        if (prev.startsWith('admin_') || prev === 'profile') return prev;
        return 'admin_overview';
      }
      if (prev.startsWith('ctv_') || prev === 'profile') return prev;
      return 'ctv_dashboard';
    });
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const bootstrapRes = await fetch('/api/auth/bootstrap-status', {
        credentials: 'include',
      });
      if (bootstrapRes.ok) {
        const bJson = (await bootstrapRes.json()) as { needsAdminSetup: boolean };
        setNeedsAdminSetup(Boolean(bJson.needsAdminSetup));
      }

      const me = await apiFetch<{ user: UserProfile; unreadNotifications?: number }>(
        '/api/auth/me',
      );
      setUser(me.user);
      setUnreadNotifications(me.unreadNotifications ?? 0);
      syncDefaultTabForUser(me.user);

      if (me.user.status === 'active') {
        if (me.user.role === 'ctv') {
          const dash = await apiFetch<{ statuses: DataStatusConfig[] }>('/api/ctv/dashboard');
          setStatuses(dash.statuses);
        } else {
          const st = await apiFetch<{ statuses: DataStatusConfig[] }>('/api/admin/statuses');
          setStatuses(st.statuses);
        }
      }
    } catch {
      setUser(null);
    } finally {
      setAuthReady(true);
    }
  }, [syncDefaultTabForUser]);

  useEffect(() => {
    let mounted = true;
    const unsub = onAuthStateChanged(auth, () => {
      if (mounted) {
        void loadSession();
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [loadSession]);

  const handleAuthenticated = useCallback(
    (u: UserProfile) => {
      setUser(u);
      syncDefaultTabForUser(u);
      void loadSession();
    },
    [loadSession, syncDefaultTabForUser],
  );

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
    } catch {
      // Ignore if already logged out
    }
    try {
      await logOutFirebase();
    } catch {
      // Ignore
    }
    setUser(null);
    notify('info', 'Đã đăng xuất khỏi hệ thống');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Đang khôi phục phiên đăng nhập...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated OR Account pending/locked/rejected
  if (!user || user.status !== 'active') {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <AuthView
          needsAdminSetup={needsAdminSetup}
          pendingUser={user}
          onAuthenticated={handleAuthenticated}
          onRefreshMe={loadSession}
          onLogout={handleLogout}
          notify={notify}
        />
      </>
    );
  }

  const isAdmin = user.role === 'admin';

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = isAdmin
    ? [
        { id: 'admin_overview', label: 'Dashboard thống kê', shortLabel: 'Thống kê', icon: LayoutDashboard },
        { id: 'admin_ctvs', label: 'Quản lý CTV', shortLabel: 'CTV', icon: Users },
        { id: 'admin_data', label: 'Quản lý Data', shortLabel: 'Data', icon: Database },
        {
          id: 'admin_requests_logs',
          label: 'Yêu cầu & Nhật ký',
          shortLabel: 'Nhật ký',
          icon: ClipboardList,
        },
        { id: 'admin_settings', label: 'Cài đặt & Sheets', shortLabel: 'Cài đặt', icon: Settings },
        { id: 'profile', label: 'Thông tin cá nhân', shortLabel: 'Hồ sơ', icon: UserCircle },
      ]
    : [
        { id: 'ctv_dashboard', label: 'Nhận Data 1-1', shortLabel: 'Nhận Data', icon: PhoneForwarded },
        { id: 'ctv_history', label: 'Lịch sử Data', shortLabel: 'Lịch sử', icon: History },
        {
          id: 'ctv_requests',
          label: 'Yêu cầu & Nghỉ phép',
          shortLabel: 'Yêu cầu',
          icon: ClipboardList,
          badge: unreadNotifications,
        },
        { id: 'profile', label: 'Thông tin cá nhân', shortLabel: 'Cá nhân', icon: UserCircle },
      ];

  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  const switchTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 border-r border-slate-800">
        <div className="px-6 py-5 border-b border-slate-800">
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
            CTV DATA NGUYÊN
          </span>
          <p className="text-xs text-slate-400 mt-1">
            {isAdmin ? 'Quản trị hệ thống' : `${user.ctvCode || 'CTV'} · STT ${user.ctvStt ?? '—'}`}
          </p>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="px-1.5 py-0.5 text-[11px] font-mono font-bold bg-amber-500 text-slate-950 rounded">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{user.fullName}</p>
            <p className="text-xs text-slate-400 truncate">
              Zalo: {user.zaloName} · {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="text-base font-bold text-slate-900 whitespace-nowrap">
            CTV DATA NGUYÊN
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label="Mở menu"
          className="p-2 text-slate-700 hover:bg-slate-100 rounded-lg"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile Slide-Down Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-slate-900 text-white px-4 py-3 space-y-1 border-b border-slate-800">
          <div className="pb-2 mb-2 border-b border-slate-800 text-xs text-slate-400">
            {user.fullName} · {isAdmin ? 'Admin' : `${user.ctvCode || 'CTV'}`}
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg ${
                  activeTab === item.id ? 'bg-blue-700 text-white' : 'text-slate-300'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-red-300"
          >
            <LogOut className="w-4 h-4" />
            <span>Đăng xuất</span>
          </button>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-8">
        {/* Desktop Breadcrumb Header */}
        <header className="hidden lg:flex items-center justify-between gap-8 bg-white border-b border-slate-200 px-8 py-4 sticky top-0 z-20">
          <div className="text-sm text-slate-500">
            <span>{isAdmin ? 'Quản trị' : 'Cộng tác viên'}</span>
            <span className="mx-2" aria-hidden="true">
              /
            </span>
            <span className="font-semibold text-slate-900">{currentNav.label}</span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right text-xs">
              <span className="font-semibold text-slate-900">{user.fullName}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="text-slate-500 font-mono">
                {isAdmin ? 'ADMIN' : user.ctvCode || 'CTV'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Đăng xuất
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {!isAdmin && activeTab === 'ctv_dashboard' && <CtvDashboard notify={notify} />}
          {!isAdmin && activeTab === 'ctv_history' && (
            <CtvHistory statuses={statuses} notify={notify} />
          )}
          {!isAdmin && activeTab === 'ctv_requests' && (
            <CtvRequests
              onSeenNotifications={() => setUnreadNotifications(0)}
              notify={notify}
            />
          )}

          {isAdmin && activeTab === 'admin_overview' && <AdminOverview notify={notify} />}
          {isAdmin && activeTab === 'admin_ctvs' && <AdminCtvManager notify={notify} />}
          {isAdmin && activeTab === 'admin_data' && <AdminDataManager notify={notify} />}
          {isAdmin && activeTab === 'admin_requests_logs' && (
            <AdminRequestsLogs notify={notify} />
          )}
          {isAdmin && activeTab === 'admin_settings' && <AdminSettings notify={notify} />}

          {activeTab === 'profile' && (
            <ProfilePage
              user={user}
              onUpdated={(updated) => setUser(updated)}
              notify={notify}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb Navigation (<= 15% height, clean single-line labels) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 flex items-center justify-around px-1 py-1.5">
        {navItems.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[64px] py-1.5 px-2 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                active ? 'text-blue-700 bg-blue-50' : 'text-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
