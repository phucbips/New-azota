import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Eye,
  Search,
  Globe,
  Smartphone,
  Monitor,
  Tablet,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Cpu,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  accessReportService,
  evaluateAccountRisk,
  mergeSamePhysicalDevices,
  resolveDeviceDisplayModel,
  RiskLevel,
  UserAccessReport,
} from '../../services/accessReport.service';
import { StatusBadge } from '../ui/StatusBadge';
import { Input } from '../ui/input';
import { Skeleton } from '../shared/Skeleton';

type TimeWindow = '24h' | '7d' | '30d';

const WINDOW_MS: Record<TimeWindow, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

const RISK_META: Record<
  RiskLevel,
  { label: string; badgeType: 'neutral' | 'warning' | 'error'; sortWeight: number }
> = {
  high: { label: 'Nghi dùng chung cao', badgeType: 'error', sortWeight: 3 },
  watch: { label: 'Cần theo dõi', badgeType: 'warning', sortWeight: 2 },
  normal: { label: 'Bình thường', badgeType: 'neutral', sortWeight: 1 },
};

function formatTimeAgo(ts: number): string {
  if (!ts) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} ngày trước`;
}

function formatDateTime(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

function DeviceIcon({ type }: { type?: string }) {
  if (type === 'Mobile') return <Smartphone className="h-3.5 w-3.5 text-muted-foreground" />;
  if (type === 'Tablet') return <Tablet className="h-3.5 w-3.5 text-muted-foreground" />;
  return <Monitor className="h-3.5 w-3.5 text-muted-foreground" />;
}

export const AccessReportsTab: React.FC = () => {
  const [reports, setReports] = useState<UserAccessReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('7d');
  const [riskFilter, setRiskFilter] = useState<'all' | RiskLevel>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const handleRemoveDevice = async (uid: string, deviceId: string, label: string) => {
    if (!window.confirm(`Xóa thiết bị "${label}" khỏi báo cáo IP của tài khoản này?`)) return;
    const key = `${uid}:${deviceId}`;
    setDeletingKey(key);
    try {
      await accessReportService.removeDeviceFromReport(uid, deviceId);
      toast.success('Đã xóa thiết bị khỏi báo cáo');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa thiết bị');
    } finally {
      setDeletingKey(null);
    }
  };

  useEffect(() => {
    const unsub = accessReportService.subscribeToAccessReports(
      (data) => {
        setReports(data);
        setLoading(false);
        setErrorMsg(null);
      },
      (err) => {
        setLoading(false);
        setErrorMsg(err.message || 'Không thể tải báo cáo truy cập IP.');
      }
    );
    return () => unsub();
  }, []);

  const analyzedRows = useMemo(() => {
    const cutoff = Date.now() - WINDOW_MS[timeWindow];
    return reports
      .map((r) => {
        const ipsInWindow = (r.recentIps || []).filter((entry) => (entry.lastSeenAt || 0) >= cutoff);
        const rawDevicesInWindow = (r.recentDevices || []).filter(
          (entry) => (entry.lastSeenAt || 0) >= cutoff
        );
        const devicesInWindow = mergeSamePhysicalDevices(rawDevicesInWindow);

        // Identify the earliest known merged device as the user's primary/familiar device
        const allMergedDevices = mergeSamePhysicalDevices(r.recentDevices || []);
        let primaryDeviceId: string | null = null;
        let earliestTs = Infinity;
        allMergedDevices.forEach((d) => {
          const ts = d.firstSeenAt || d.lastSeenAt || Infinity;
          if (ts < earliestTs) {
            earliestTs = ts;
            primaryDeviceId = d.deviceId;
          }
        });

        const ipCount = ipsInWindow.length;
        const deviceCount = devicesInWindow.length;
        const evaluation = evaluateAccountRisk(ipsInWindow, rawDevicesInWindow);

        return {
          report: r,
          ipsInWindow,
          devicesInWindow,
          primaryDeviceId,
          ipCount,
          deviceCount,
          risk: evaluation.risk,
          reason: evaluation.reason,
        };
      })
      .filter((row) => row.report.lastSeenAt >= cutoff || row.ipCount > 0 || row.deviceCount > 0)
      .sort((a, b) => {
        const riskDiff = RISK_META[b.risk].sortWeight - RISK_META[a.risk].sortWeight;
        if (riskDiff !== 0) return riskDiff;
        if (b.deviceCount !== a.deviceCount) return b.deviceCount - a.deviceCount;
        if (b.ipCount !== a.ipCount) return b.ipCount - a.ipCount;
        return (b.report.lastSeenAt || 0) - (a.report.lastSeenAt || 0);
      });
  }, [reports, timeWindow]);

  const summary = useMemo(() => {
    let high = 0;
    let watch = 0;
    let normal = 0;
    analyzedRows.forEach((row) => {
      if (row.risk === 'high') high++;
      else if (row.risk === 'watch') watch++;
      else normal++;
    });
    return { total: analyzedRows.length, high, watch, normal };
  }, [analyzedRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return analyzedRows.filter((row) => {
      if (riskFilter !== 'all' && row.risk !== riskFilter) return false;
      if (q) {
        const matchUser =
          (row.report.email || '').toLowerCase().includes(q) ||
          (row.report.displayName || '').toLowerCase().includes(q);
        const matchIp = row.ipsInWindow.some(
          (i) => i.ip.toLowerCase().includes(q) || (i.city || '').toLowerCase().includes(q)
        );
        const matchDevice = row.devicesInWindow.some(
          (d) =>
            (d.hardwareCode || '').toLowerCase().includes(q) ||
            (d.deviceId || '').toLowerCase().includes(q) ||
            (resolveDeviceDisplayModel(d) || '').toLowerCase().includes(q) ||
            (d.hardwareSummary || '').toLowerCase().includes(q)
        );
        if (!matchUser && !matchIp && !matchDevice) return false;
      }
      return true;
    });
  }, [analyzedRows, riskFilter, searchQuery]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200 motion-reduce:animate-none">
      {/* View-only notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p className="leading-relaxed">
          Chế độ <strong className="text-foreground">chỉ xem báo cáo</strong> — hệ thống nhận diện
          theo <strong className="text-foreground">Mã máy phần cứng</strong> (giữ nguyên kể cả khi
          mở tab ẩn danh hoặc đổi WiFi/4G). Cùng 1 máy đổi nhiều IP hoặc 1 máy tính + 1 điện thoại
          cùng khu vực đều được tính là <strong className="text-foreground">Bình thường</strong>;
          chỉ cảnh báo khi xuất hiện thiết bị lạ cùng loại hoặc 2 máy ở 2 IP/khu vực khác nhau.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Nghi dùng chung cao</span>
            <ShieldAlert className="h-4 w-4 text-destructive" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {summary.high}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            ≥3 mã máy khác nhau hoặc 2 máy ở 2 IP/khu vực trong 2 giờ
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Cần theo dõi</span>
            <Eye className="h-4 w-4 text-warning" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {summary.watch}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            2 thiết bị cùng loại hoặc 2 thiết bị ở 2 IP khác nhau
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Bình thường</span>
            <ShieldCheck className="h-4 w-4 text-success" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {summary.normal}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Tổng {summary.total} tài khoản hoạt động</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Tìm theo tên, email, IP hoặc mã máy"
            placeholder="Tìm tên, email, IP hoặc #mã máy..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Risk Level Filter */}
          <div className="inline-flex rounded-lg bg-muted/60 p-1">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'high', label: 'Nghi cao' },
                { id: 'watch', label: 'Theo dõi' },
                { id: 'normal', label: 'Bình thường' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRiskFilter(item.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  riskFilter === item.id
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Time Window */}
          <select
            aria-label="Khoảng thời gian báo cáo IP"
            value={timeWindow}
            onChange={(e) => setTimeWindow(e.target.value as TimeWindow)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-base md:text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/15"
          >
            <option value="24h">24 giờ qua</option>
            <option value="7d">7 ngày qua</option>
            <option value="30d">30 ngày qua</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      {/* Report List */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Globe className="mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm font-semibold text-foreground">
              Chưa có dữ liệu truy cập IP trong khoảng thời gian này
            </p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              Dữ liệu sẽ tự động được ghi nhận sau khi triển khai lên Vercel và người dùng đăng nhập
              hoặc mở lại ứng dụng.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filteredRows.map(
              ({
                report,
                ipsInWindow,
                devicesInWindow,
                primaryDeviceId,
                ipCount,
                deviceCount,
                risk,
                reason,
              }) => {
                const isExpanded = expandedUid === report.uid;
                const riskInfo = RISK_META[risk];

                return (
                  <div key={report.uid} className="content-auto-row">
                    <button
                      type="button"
                      onClick={() => setExpandedUid(isExpanded ? null : report.uid)}
                      className="flex w-full flex-col gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {report.displayName || report.email || report.uid}
                          </span>
                          <StatusBadge type={riskInfo.badgeType}>{riskInfo.label}</StatusBadge>
                        </div>
                        <p className="mt-1 text-xs font-medium text-foreground/80">{reason}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {report.email} · Gần nhất: {report.lastIp || '—'}
                          {report.lastCity ? ` (${report.lastCity})` : ''}
                          {report.lastHardwareCode ? ` · Máy ${report.lastHardwareCode}` : ''} ·{' '}
                          {formatTimeAgo(report.lastSeenAt)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-4 text-xs">
                        <div className="text-center">
                          <p className="font-semibold text-foreground tabular-nums">{ipCount}</p>
                          <p className="text-muted-foreground">IP</p>
                        </div>
                        <div className="text-center">
                          <p className="font-semibold text-foreground tabular-nums">{deviceCount}</p>
                          <p className="text-muted-foreground">Mã máy</p>
                        </div>
                        <div className="text-center">
                          <p className="font-semibold text-foreground tabular-nums">
                            {report.sessionSwitchCount || 0}
                          </p>
                          <p className="text-muted-foreground">Đổi máy</p>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="grid grid-cols-1 gap-4 border-t border-border bg-muted/20 p-4 sm:p-5 lg:grid-cols-2">
                        {/* Device History */}
                        <div>
                          <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Cpu className="h-3.5 w-3.5 text-primary" />
                            Thiết bị đã đăng nhập ({devicesInWindow.length})
                          </h4>
                          <div className="space-y-2">
                            {devicesInWindow.map((dev) => {
                              const isPrimary = primaryDeviceId === dev.deviceId;
                              const resolvedModel = resolveDeviceDisplayModel(dev);
                              const codeLabel =
                                dev.hardwareCode ||
                                (dev.deviceId.includes('-')
                                  ? `#${dev.deviceId.split('-')[1]?.slice(0, 6)}`
                                  : `#${dev.deviceId.slice(0, 6)}`);
                              const ipCountOnDevice = dev.ipsSeen?.length || 1;

                              return (
                                <div
                                  key={dev.deviceId}
                                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <DeviceIcon type={dev.deviceType} />
                                      <span className="font-mono font-semibold text-primary">
                                        {codeLabel}
                                      </span>
                                      <span className="font-semibold text-foreground">
                                        {resolvedModel || dev.deviceLabel}
                                      </span>
                                      {isPrimary ? (
                                        <span className="rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-semibold text-success">
                                          Thiết bị quen
                                        </span>
                                      ) : (
                                        <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                          Thiết bị lạ
                                        </span>
                                      )}
                                    </div>
                                    {resolvedModel && (
                                      <p className="mt-0.5 text-muted-foreground">
                                        {dev.deviceLabel}
                                      </p>
                                    )}
                                    {dev.hardwareSummary && (
                                      <div className="mt-1.5 flex flex-wrap gap-1">
                                        {dev.hardwareSummary
                                          .replace(/\s*\(0x[0-9a-f]+.*$/i, '')
                                          .split(' · ')
                                          .filter(Boolean)
                                          .map((chip, idx) => (
                                            <span
                                              key={idx}
                                              className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-foreground/85"
                                            >
                                              {chip}
                                            </span>
                                          ))}
                                      </div>
                                    )}
                                    <p className="mt-0.5 font-mono text-muted-foreground">
                                      IP cuối: {dev.lastIp}
                                      {dev.lastCity ? ` (${dev.lastCity})` : ''}
                                      {ipCountOnDevice > 1
                                        ? ` · Đổi ${ipCountOnDevice} IP trên máy này`
                                        : ''}
                                    </p>
                                  </div>
                                  <div className="shrink-0 flex flex-col items-end gap-1.5 text-right text-muted-foreground tabular-nums">
                                    <div>
                                      <p className="font-medium text-foreground">{dev.hitCount} lượt</p>
                                      <p>{formatDateTime(dev.lastSeenAt)}</p>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={deletingKey === `${report.uid}:${dev.deviceId}`}
                                      onClick={() =>
                                        handleRemoveDevice(
                                          report.uid,
                                          dev.deviceId,
                                          `${codeLabel} ${resolvedModel || dev.deviceLabel}`
                                        )
                                      }
                                      title="Xóa thiết bị này khỏi báo cáo (VD: máy Admin đăng nhập hỗ trợ)"
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors disabled:opacity-50"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      <span>Xóa</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* IP History */}
                        <div>
                          <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Globe className="h-3.5 w-3.5 text-primary" />
                            Danh sách IP trong kỳ ({ipsInWindow.length})
                          </h4>
                          <div className="space-y-2">
                            {ipsInWindow.map((entry) => (
                              <div
                                key={entry.ip}
                                className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p className="font-mono font-semibold text-foreground break-all">
                                      {entry.ip}
                                    </p>
                                    {entry.hardwareCode && (
                                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                                        {entry.hardwareCode}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-muted-foreground">
                                    {entry.city
                                      ? `${entry.city}${entry.country ? `, ${entry.country}` : ''} · `
                                      : entry.country
                                        ? `${entry.country} · `
                                        : ''}
                                    {entry.deviceLabel}
                                  </p>
                                </div>
                                <div className="shrink-0 text-right text-muted-foreground tabular-nums">
                                  <p className="font-medium text-foreground">{entry.hitCount} lượt</p>
                                  <p className="flex items-center justify-end gap-1">
                                    <Clock className="h-3 w-3" />
                                    {formatDateTime(entry.lastSeenAt)}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AccessReportsTab;
