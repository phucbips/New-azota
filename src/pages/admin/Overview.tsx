import React, { useEffect, useState, Suspense } from 'react';
import { AnalyticsStatCard } from '../../components/analytics/AnalyticsStatCard';
import { analyticsService } from '../../services/analytics.service';
import { userService } from '../../services/user.service';
import { useTranslation } from 'react-i18next';
import { Layout, CheckSquare, Square } from 'lucide-react';
import { useDashboardConfig } from '../../contexts/DashboardConfigContext';
import * as Popover from '@radix-ui/react-popover';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { Skeleton } from '../../components/shared/Skeleton';

const AnalyticsChart = lazyWithRetry(() =>
  import('../../components/analytics/AnalyticsChart').then((m) => ({ default: m.AnalyticsChart }))
);
const AnalyticsTabs = lazyWithRetry(() =>
  import('../../components/analytics/AnalyticsTabs').then((m) => ({ default: m.AnalyticsTabs }))
);
const FinanceTab = lazyWithRetry(() =>
  import('../../components/admin/FinanceTab').then((m) => ({ default: m.FinanceTab }))
);
const StatsTab = lazyWithRetry(() =>
  import('../../components/admin/StatsTab').then((m) => ({ default: m.StatsTab }))
);
const AccessReportsTab = lazyWithRetry(() =>
  import('../../components/admin/AccessReportsTab').then((m) => ({ default: m.AccessReportsTab }))
);

export const AdminOverview: React.FC = () => {
  const { t } = useTranslation();
  const { widgets, toggleWidget } = useDashboardConfig();

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [trafficData, setTrafficData] = useState<
    { date: string; visitors: number; page_views: number }[]
  >([]);
  const [aggStats, setAggStats] = useState<any>({
    os: {},
    browsers: {},
    devices: {},
    total_visits: 0,
    total_page_views: 0,
  });
  const [totalUsers, setTotalUsers] = useState(0);
  const [onlineUsers, setOnlineUsers] = useState(0);

  const [activeMetric, setActiveMetric] = useState<'visitors' | 'page_views'>('visitors');
  const [timeRange, setTimeRange] = useState<number>(7);

  useEffect(() => {
    const unsubscribeTraffic = analyticsService.subscribeToDailyTraffic(
      timeRange,
      (data) => {
        setTrafficData(data);
      }
    );

    const unsubscribeAgg = analyticsService.subscribeToAggregates((data) => {
      setAggStats(data);
    });

    const unsubscribeUsers = userService.subscribeToAllUsers((users) =>
      setTotalUsers(users.length)
    );
    const unsubscribeOnline = userService.subscribeToOnlineUsers((count) =>
      setOnlineUsers(count)
    );

    return () => {
      unsubscribeTraffic();
      unsubscribeAgg();
      unsubscribeUsers();
      unsubscribeOnline();
    };
  }, [timeRange]);

  const visitorsCount = trafficData.reduce(
    (acc, curr) => acc + (curr.visitors || 0),
    0
  );
  const pageViewsCount = trafficData.reduce(
    (acc, curr) => acc + (curr.page_views || 0),
    0
  );

  const calculateTrend = (metric: 'visitors' | 'page_views') => {
    if (trafficData.length < 2) return 0;
    const today = trafficData[trafficData.length - 1][metric] || 0;
    const yesterday = trafficData[trafficData.length - 2][metric] || 0;
    if (yesterday === 0) return 100;
    return Math.round(((today - yesterday) / yesterday) * 100);
  };

  const visitorsTrend = calculateTrend('visitors');
  const pageViewsTrend = calculateTrend('page_views');

  const toArray = (map: Record<string, number>) =>
    Object.entries(map || {}).map(([name, value]) => ({ name, value }));

  const chartData = trafficData.map((item) => ({
    date: item.date,
    visitors: activeMetric === 'visitors' ? item.visitors : item.page_views,
  }));

  const isVisible = (id: string) => widgets.find((w) => w.id === id)?.visible;

  return (
    <div className="flex flex-col gap-6 max-w-7xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card px-5 py-4 rounded-xl border border-border">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            {t('analytics.title')}
          </h1>
          <span className="text-muted-foreground/30">•</span>
          <div className="flex items-center gap-1.5 text-xs">
            <span
              aria-hidden="true"
              className="inline-flex rounded-full h-2 w-2 bg-success"
            />
            <span className="text-success font-medium">
              {onlineUsers} {t('analytics.online')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full sm:w-auto"
          >
            <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 sm:w-auto bg-muted/60 p-1 rounded-lg">
              <TabsTrigger value="overview" className="rounded-md text-xs font-semibold">
                Tổng quan
              </TabsTrigger>
              <TabsTrigger value="finance" className="rounded-md text-xs font-semibold">
                Tài chính
              </TabsTrigger>
              <TabsTrigger value="stats" className="rounded-md text-xs font-semibold">
                Thống kê
              </TabsTrigger>
              <TabsTrigger value="ip_reports" className="rounded-md text-xs font-semibold">
                Báo cáo IP
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {activeTab === 'overview' && (
            <>
              <select
                aria-label="Khoảng thời gian thống kê"
                value={timeRange}
                onChange={(e) => setTimeRange(Number(e.target.value))}
                className="h-9 px-3 bg-background border border-border rounded-lg text-xs font-medium focus:ring-2 focus:ring-primary/20"
              >
                <option value={7}>7 Ngày qua</option>
                <option value={30}>30 Ngày qua</option>
                <option value={90}>90 Ngày qua</option>
              </select>

              <Popover.Root>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    aria-label="Tùy chỉnh hiển thị widget"
                    className="h-9 px-3 bg-background border border-border hover:bg-accent hover:text-accent-foreground rounded-lg transition-colors flex items-center gap-1.5 group"
                  >
                    <Layout className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                    <span className="hidden sm:inline text-xs font-semibold">
                      Tùy chỉnh
                    </span>
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="z-50 min-w-[200px] bg-popover rounded-md border border-border p-3 animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none"
                    sideOffset={5}
                  >
                    <h4 className="font-medium text-xs text-foreground mb-2">
                      Hiển thị Widget
                    </h4>
                    <div className="space-y-1">
                      {widgets.map((widget) => (
                        <button
                          key={widget.id}
                          type="button"
                          onClick={() => toggleWidget(widget.id)}
                          className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded-sm hover:bg-muted transition-colors text-left"
                        >
                          {widget.visible ? (
                            <CheckSquare className="w-4 h-4 text-primary" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground" />
                          )}
                          <span
                            className={
                              widget.visible
                                ? 'text-foreground'
                                : 'text-muted-foreground'
                            }
                          >
                            {widget.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            </>
          )}
        </div>
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-6 animate-in fade-in duration-200 motion-reduce:animate-none">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {isVisible('visitors') && (
              <button
                type="button"
                onClick={() => setActiveMetric('visitors')}
                aria-pressed={activeMetric === 'visitors'}
                className="w-full text-left cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <AnalyticsStatCard
                  label={t('analytics.visitors')}
                  value={visitorsCount}
                  trend={visitorsTrend}
                  className={
                    activeMetric === 'visitors' ? 'border-2 border-primary' : ''
                  }
                />
              </button>
            )}
            {isVisible('page_views') && (
              <button
                type="button"
                onClick={() => setActiveMetric('page_views')}
                aria-pressed={activeMetric === 'page_views'}
                className="w-full text-left cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <AnalyticsStatCard
                  label={t('analytics.page_views')}
                  value={pageViewsCount}
                  trend={pageViewsTrend}
                  className={
                    activeMetric === 'page_views' ? 'border-2 border-primary' : ''
                  }
                />
              </button>
            )}
            {isVisible('total_users') && (
              <div>
                <AnalyticsStatCard
                  label={t('admin.total_users')}
                  value={totalUsers}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {isVisible('traffic_chart') && (
              <div className="h-[400px]">
                <Suspense fallback={<Skeleton className="h-full w-full rounded-xl" />}>
                  <AnalyticsChart data={chartData} />
                </Suspense>
              </div>
            )}
            {isVisible('device_stats') && (
              <div className="h-[400px]">
                <Suspense fallback={<Skeleton className="h-full w-full rounded-xl" />}>
                  <AnalyticsTabs
                    osData={toArray(aggStats.os)}
                    deviceData={toArray(aggStats.devices)}
                    browserData={toArray(aggStats.browsers)}
                    totalVisits={aggStats.total_visits}
                  />
                </Suspense>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'finance' && (
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
          <FinanceTab />
        </Suspense>
      )}
      {activeTab === 'stats' && (
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
          <StatsTab />
        </Suspense>
      )}
      {activeTab === 'ip_reports' && (
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
          <AccessReportsTab />
        </Suspense>
      )}
    </div>
  );
};
