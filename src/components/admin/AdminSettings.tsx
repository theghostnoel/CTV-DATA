import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Save,
  PlugZap,
  RefreshCw,
  Copy,
  Check,
  Plus,
  Eye,
  EyeOff,
  Trash2,
  RotateCcw,
  Code2,
} from 'lucide-react';
import { apiFetch, formatDateTimeVN } from '../../lib/api';
import { DataStatusText } from '../StatusBadge';
import type { DataStatusConfig, SheetSettingsData } from '../../types';

interface AdminSettingsProps {
  notify: (type: 'success' | 'warning' | 'error' | 'info', title: string, message?: string) => void;
}

export function AdminSettings({ notify }: AdminSettingsProps) {
  const [settings, setSettings] = useState<SheetSettingsData | null>(null);
  const [appsScriptTemplate, setAppsScriptTemplate] = useState('');
  const [privateKeyInput, setPrivateKeyInput] = useState('');
  const [statuses, setStatuses] = useState<DataStatusConfig[]>([]);

  const [loading, setLoading] = useState(true);
  const [savingSheets, setSavingSheets] = useState(false);
  const [testingSheets, setTestingSheets] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [retryingErrors, setRetryingErrors] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusColor, setNewStatusColor] = useState('blue');
  const [newStatusOrder, setNewStatusOrder] = useState(10);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sheetRes, statusRes] = await Promise.all([
        apiFetch<{ settings: SheetSettingsData; appsScriptTemplate: string }>(
          '/api/admin/sheets-settings',
        ),
        apiFetch<{ statuses: DataStatusConfig[] }>('/api/admin/statuses'),
      ]);
      setSettings(sheetRes.settings);
      setAppsScriptTemplate(sheetRes.appsScriptTemplate);
      setStatuses(statusRes.statuses);
    } catch (err) {
      notify(
        'error',
        'Không thể tải cài đặt',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSheets = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSheets(true);
    try {
      const res = await apiFetch<{ message: string; hasServiceAccountKey: boolean }>(
        '/api/admin/sheets-settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            ...settings,
            serviceAccountPrivateKey: privateKeyInput || undefined,
          }),
        },
      );
      setPrivateKeyInput('');
      setSettings({ ...settings, hasServiceAccountKey: res.hasServiceAccountKey });
      notify('success', 'Đã lưu cấu hình Google Sheets', res.message);
    } catch (err) {
      notify(
        'error',
        'Lưu cấu hình thất bại',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra lại dữ liệu.',
      );
    } finally {
      setSavingSheets(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingSheets(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/admin/sheets/test', {
        method: 'POST',
        body: '{}',
      });
      notify('success', 'Kết nối Google Sheets thành công', res.message);
    } catch (err) {
      notify(
        'error',
        'Lỗi kết nối Google Sheets',
        err instanceof Error ? err.message : 'Không thể kết nối tới bảng tính.',
      );
    } finally {
      setTestingSheets(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncingSheets(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/sheets/sync', {
        method: 'POST',
        body: '{}',
      });
      notify('success', 'Đồng bộ dữ liệu hoàn tất', res.message);
      await loadAll();
    } catch (err) {
      notify(
        'error',
        'Đồng bộ Google Sheets thất bại',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra kết nối.',
      );
      await loadAll();
    } finally {
      setSyncingSheets(false);
    }
  };

  const handleRetryErrors = async () => {
    setRetryingErrors(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/sheets/retry-errors', {
        method: 'POST',
        body: '{}',
      });
      notify('info', 'Kết quả phục hồi đồng bộ', res.message);
    } catch (err) {
      notify(
        'error',
        'Phục hồi đồng bộ thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    } finally {
      setRetryingErrors(false);
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(appsScriptTemplate);
      setCopiedScript(true);
      notify('info', 'Đã sao chép mã Google Apps Script');
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      notify('error', 'Không thể sao chép');
    }
  };

  const handleAddStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!newStatusName.trim()) return;
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/statuses', {
        method: 'POST',
        body: JSON.stringify({
          name: newStatusName.trim(),
          color: newStatusColor,
          sortOrder: Number(newStatusOrder),
        }),
      });
      setNewStatusName('');
      notify('success', 'Đã thêm trạng thái', res.message);
      await loadAll();
    } catch (err) {
      notify(
        'error',
        'Không thể thêm trạng thái',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  const handleToggleStatusHidden = async (s: DataStatusConfig) => {
    try {
      await apiFetch(`/api/admin/statuses/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isHidden: !s.isHidden }),
      });
      notify('success', s.isHidden ? 'Đã hiện trạng thái' : 'Đã ẩn trạng thái');
      await loadAll();
    } catch (err) {
      notify(
        'error',
        'Không thể cập nhật',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  const handleRenameStatus = async (s: DataStatusConfig, nextName: string) => {
    if (!nextName.trim() || nextName.trim() === s.name) return;
    try {
      await apiFetch(`/api/admin/statuses/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: nextName.trim() }),
      });
      notify('success', 'Đã đổi tên trạng thái');
      await loadAll();
    } catch (err) {
      notify(
        'error',
        'Đổi tên thất bại',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      );
    }
  };

  const handleDeleteStatus = async (s: DataStatusConfig) => {
    try {
      await apiFetch(`/api/admin/statuses/${s.id}`, { method: 'DELETE' });
      notify('success', `Đã xóa trạng thái "${s.name}"`);
      await loadAll();
    } catch (err) {
      notify(
        'warning',
        'Không thể xóa trạng thái',
        err instanceof Error ? err.message : 'Trạng thái đang được sử dụng.',
      );
    }
  };

  if (loading || !settings) {
    return <div className="p-8 text-sm text-slate-500">Đang tải cài đặt hệ thống...</div>;
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Cài đặt hệ thống & Google Sheets</h2>
        <p className="text-sm text-slate-500 mt-1">
          Kết nối nguồn dữ liệu Google Sheets hai chiều và tùy chỉnh danh sách trạng thái xử lý.
        </p>
      </div>

      {/* SECTION 1: GOOGLE SHEETS CONFIGURATION */}
      <form
        onSubmit={handleSaveSheets}
        className="bg-white rounded-xl border border-slate-200 overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Kết nối nguồn Google Sheets</h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              Đồng bộ gần nhất: {formatDateTimeVN(settings.lastSyncAt)} ·{' '}
              <span
                className={
                  settings.lastSyncStatus === 'error'
                    ? 'text-red-600 font-semibold'
                    : settings.lastSyncStatus === 'success'
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500'
                }
              >
                {settings.lastSyncMessage || 'Chưa đồng bộ'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowScriptCode((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showScriptCode ? 'Ẩn mã Apps Script' : 'Xem mã Apps Script chuẩn'}</span>
          </button>
        </div>

        {showScriptCode && (
          <div className="p-5 bg-slate-900 text-slate-100 border-b border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-300">
                Dán đoạn mã này vào <strong>Tiện ích mở rộng → Apps Script</strong> trên Google
                Sheet, sau đó triển khai dưới dạng <strong>Ứng dụng web (Web App)</strong> có quyền
                truy cập bất kỳ ai.
              </p>
              <button
                type="button"
                onClick={() => void handleCopyScript()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md"
              >
                {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedScript ? 'Đã chép' : 'Sao chép mã'}</span>
              </button>
            </div>
            <pre className="text-xs overflow-x-auto max-h-64 p-3 bg-slate-950 rounded-lg border border-slate-800">
              {appsScriptTemplate}
            </pre>
          </div>
        )}

        <div className="p-6 space-y-5">
          {/* Connection Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSettings({ ...settings, connectionMode: 'apps_script' })}
              className={`px-4 py-2 text-sm font-semibold rounded-lg border transition-colors ${
                settings.connectionMode === 'apps_script'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Google Apps Script (LockService)
            </button>
            <button
              type="button"
              onClick={() => setSettings({ ...settings, connectionMode: 'sheets_api' })}
              className={`px-4 py-2 text-sm font-semibold rounded-lg border transition-colors ${
                settings.connectionMode === 'sheets_api'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Google Sheets API v4 (Service Account)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Google Spreadsheet ID
              </label>
              <input
                type="text"
                value={settings.spreadsheetId}
                onChange={(e) => setSettings({ ...settings, spreadsheetId: e.target.value })}
                placeholder="VD: 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Tên Sheet</label>
              <input
                type="text"
                value={settings.sheetName}
                onChange={(e) => setSettings({ ...settings, sheetName: e.target.value })}
                placeholder="Trang tính1"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {settings.connectionMode === 'apps_script' ? (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                URL Web App của Google Apps Script
              </label>
              <input
                type="url"
                value={settings.appsScriptUrl}
                onChange={(e) => setSettings({ ...settings, appsScriptUrl: e.target.value })}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Service Account Email
                </label>
                <input
                  type="email"
                  value={settings.serviceAccountEmail}
                  onChange={(e) =>
                    setSettings({ ...settings, serviceAccountEmail: e.target.value })
                  }
                  placeholder="sheets-bot@project.iam.gserviceaccount.com"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Service Account Private Key{' '}
                  {settings.hasServiceAccountKey && (
                    <span className="text-emerald-700 font-normal">(Đã lưu trên server)</span>
                  )}
                </label>
                <input
                  type="password"
                  value={privateKeyInput}
                  onChange={(e) => setPrivateKeyInput(e.target.value)}
                  placeholder={
                    settings.hasServiceAccountKey
                      ? 'Để trống nếu giữ nguyên Private Key cũ'
                      : '-----BEGIN PRIVATE KEY-----...'
                  }
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Column Mapping */}
          <div className="pt-4 border-t border-slate-100">
            <h4 className="text-sm font-bold text-slate-900 mb-3">
              Ánh xạ cột Google Sheets & dòng bắt đầu
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Dòng bắt đầu đọc
                </label>
                <input
                  type="number"
                  min={1}
                  value={settings.startRow}
                  onChange={(e) =>
                    setSettings({ ...settings, startRow: Number(e.target.value) || 1 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              {[
                { key: 'colStt', label: 'Cột STT' },
                { key: 'colCustomerName', label: 'Cột Tên KH' },
                { key: 'colPhone', label: 'Cột Số ĐT' },
                { key: 'colExtraInfo', label: 'Cột Thông tin thêm' },
                { key: 'colCtvStt', label: 'Cột STT CTV (E)' },
                { key: 'colCtvName', label: 'Cột Tên CTV' },
                { key: 'colStatus', label: 'Cột Trạng thái' },
                { key: 'colAssignedAt', label: 'Cột Thời gian nhận' },
              ].map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {field.label}
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    value={settings[field.key as keyof SheetSettingsData] as string}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        [field.key]: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
            <button
              type="submit"
              disabled={savingSheets}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{savingSheets ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
            </button>

            <button
              type="button"
              disabled={testingSheets}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-60"
            >
              <PlugZap className="w-4 h-4" />
              <span>{testingSheets ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}</span>
            </button>

            <button
              type="button"
              disabled={syncingSheets}
              onClick={() => void handleSyncNow()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${syncingSheets ? 'animate-spin' : ''}`} />
              <span>{syncingSheets ? 'Đang đồng bộ...' : 'Đồng bộ dữ liệu'}</span>
            </button>

            <button
              type="button"
              disabled={retryingErrors}
              onClick={() => void handleRetryErrors()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg disabled:opacity-60"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{retryingErrors ? 'Đang phục hồi...' : 'Phục hồi dòng lỗi'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* SECTION 2: DATA STATUS MANAGEMENT */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Quản lý Trạng thái xử lý Data</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Thêm, sửa tên hoặc ẩn trạng thái. Không thể xóa trạng thái đang tồn tại trong lịch sử.
          </p>
        </div>

        <form
          onSubmit={handleAddStatus}
          className="p-5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Tên trạng thái mới
            </label>
            <input
              type="text"
              required
              value={newStatusName}
              onChange={(e) => setNewStatusName(e.target.value)}
              placeholder="VD: Đã chốt đơn"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Màu hiển thị</label>
            <select
              value={newStatusColor}
              onChange={(e) => setNewStatusColor(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="green">Xanh lá (Thành công)</option>
              <option value="blue">Xanh dương (Quan tâm)</option>
              <option value="amber">Cam (Chờ xử lý)</option>
              <option value="red">Đỏ (Lỗi / Không đạt)</option>
              <option value="slate">Xám (Trung tính)</option>
            </select>
          </div>
          <div className="w-24">
            <label className="block text-xs font-medium text-slate-600 mb-1">Thứ tự</label>
            <input
              type="number"
              value={newStatusOrder}
              onChange={(e) => setNewStatusOrder(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm trạng thái</span>
          </button>
        </form>

        <div className="divide-y divide-slate-100">
          {statuses.map((s) => (
            <div
              key={s.id}
              className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 flex-1 min-w-[220px]">
                <span className="text-xs font-mono tabular-nums text-slate-400 w-6">
                  #{s.sortOrder}
                </span>
                <DataStatusText status={s.name} color={s.color} />
                {s.isDefaultPending && (
                  <span className="text-xs text-amber-700 font-medium">
                    (Mặc định khi mới cấp)
                  </span>
                )}
                {s.isHidden && <span className="text-xs text-slate-400">(Đang ẩn)</span>}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  defaultValue={s.name}
                  onBlur={(e) => void handleRenameStatus(s, e.target.value)}
                  aria-label={`Đổi tên trạng thái ${s.name}`}
                  className="px-2.5 py-1 text-xs border border-slate-200 rounded-md w-40 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
                {!s.isDefaultPending && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleToggleStatusHidden(s)}
                      title={s.isHidden ? 'Hiện trạng thái' : 'Ẩn trạng thái'}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
                    >
                      {s.isHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStatus(s)}
                      title="Xóa nếu chưa sử dụng"
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-md"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
