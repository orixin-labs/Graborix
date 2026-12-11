import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BarChart2,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  Shield,
  TrendingUp,
  Unlock,
  XCircle,
} from 'lucide-react';

interface TelemetryAllTime {
  requests: number;
  successes: number;
  failures: number;
  byPlatform: Record<string, number>;
  byTier: Record<string, number>;
}

interface TelemetryDaily {
  requests: number;
  successes: number;
  failures: number;
  byPlatform: Record<string, number>;
  byTier: Record<string, number>;
}

interface RecentLogEntry {
  timestamp: number;
  requestId: string;
  platform: string;
  tier: string;
  status: 'success' | 'failure';
  latencyMs: number;
}

interface EngineHealth {
  cobalt: { status: 'healthy' | 'unhealthy' | 'not-configured'; latencyMs?: number; error?: string };
  vps: { status: 'healthy' | 'unhealthy' | 'not-configured'; latencyMs?: number; error?: string };
}

interface AdminStatsResponse {
  allTime: TelemetryAllTime;
  today: TelemetryDaily;
  recentLogs: RecentLogEntry[];
  engineHealth: EngineHealth;
  successRate: number;
  avgLatencyMs: number;
}

const PLATFORMS = ['facebook', 'instagram', 'threads', 'x', 'linkedin', 'tiktok', 'youtube'] as const;
const PLATFORM_LABELS: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  youtube: 'YouTube',
};
const PLATFORM_COLORS: Record<string, string> = {
  facebook: '#1877F2',
  instagram: '#E4405F',
  threads: '#000000',
  x: '#000000',
  linkedin: '#0A66C2',
  tiktok: '#000000',
  youtube: '#FF0000',
};

const TIER_LABELS: Record<string, string> = {
  edge: 'Edge',
  hf: 'Hugging Face',
  vps: 'AWS VPS',
  cache: 'Cache',
};
const TIER_COLORS: Record<string, string> = {
  edge: '#06B6D4',
  hf: '#F97316',
  vps: '#8B5CF6',
  cache: '#22C55E',
};

const SHADOW_SM =
  'shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]';

const SHADOW_MD =
  'shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),_0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)]';

const SHADOW_LG =
  'shadow-[0_2.8px_2.2px_rgba(0,_0,_0,_0.034),_0_6.7px_5.3px_rgba(0,_0,_0,_0.048),_0_12.5px_10px_rgba(0,_0,_0,_0.06),_0_22.3px_17.9px_rgba(0,_0,_0,_0.072),_0_41.8px_33.4px_rgba(0,_0,_0,_0.086),_0_100px_80px_rgba(0,_0,_0,_0.12)]';

interface GrabmasterDashboardProps {
  onBack: () => void;
}

export default function GrabmasterDashboard({ onBack }: GrabmasterDashboardProps) {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'light';
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });
  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string>('');
  const [tokenValid, setTokenValid] = useState(false);
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const savedToken = sessionStorage.getItem('grabmaster_admin_token');
    if (savedToken) {
      setAdminToken(savedToken);
      setTokenValid(true);
    }
  }, []);

  const fetchStats = async (isUnlockAttempt = false) => {
    if (!tokenValid && !showTokenInput && !isUnlockAttempt) return;
    setLoading(true);
    if (isUnlockAttempt) setVerifying(true);
    setError(null);
    setAuthError(null);
    try {
      const headers: Record<string, string> = {};
      if (adminToken) {
        headers['Authorization'] = `Bearer ${adminToken}`;
        headers['X-Admin-Token'] = adminToken;
      }
      const res = await fetch('/api/admin/stats', { headers });
      if (res.status === 401) {
        setTokenValid(false);
        setShowTokenInput(true);
        const msg = 'Invalid ADMIN_SECRET or unauthorized response (HTTP 401)';
        if (isUnlockAttempt) {
          setAuthError(msg);
        } else {
          setError(msg);
        }
        return;
      }
      if (!res.ok) {
        const msg = `Invalid ADMIN_SECRET or unauthorized response (HTTP ${res.status})`;
        if (isUnlockAttempt) {
          setAuthError(msg);
        } else {
          setError(msg);
        }
        return;
      }
      const data = await res.json();
      setStats(data);
      if (adminToken && !tokenValid) {
        sessionStorage.setItem('grabmaster_admin_token', adminToken);
        setTokenValid(true);
        setShowTokenInput(false);
        setAuthError(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch stats';
      if (isUnlockAttempt) {
        setAuthError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
      setVerifying(false);
    }
  };

  useEffect(() => {
    fetchStats();
    if (autoRefresh) {
      const interval = setInterval(fetchStats, 30000);
      return () => clearInterval(interval);
    }
  }, [tokenValid, adminToken, autoRefresh]);

  const handleTokenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = adminToken.trim();
    if (trimmed) {
      setAdminToken(trimmed);
      fetchStats(true);
    }
  };

  if (!tokenValid && !showTokenInput) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className={`w-full max-w-md rounded-2xl p-8 ${SHADOW_LG}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="text-center mb-8">
            <Shield className="w-12 h-12 mx-auto mb-4" style={{ color: 'var(--accent-primary)' }} />
            <h1 className="text-2xl font-bold">Graborix Ops Control</h1>
            <p className="text-sm text-muted-foreground mt-1">Enter admin token to access dashboard</p>
          </div>
          <form onSubmit={handleTokenSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-token" className="block text-sm font-medium mb-1">
                ADMIN_SECRET
              </label>
              <input
                id="admin-token"
                type="password"
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                placeholder="Enter admin token"
                className="w-full px-4 py-2.5 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            {authError && (
              <div
                role="alert"
                className="rounded-xl border px-3 py-2 text-sm text-center"
                style={{
                  borderColor: 'rgba(220, 38, 38, 0.25)',
                  backgroundColor: 'rgba(220, 38, 38, 0.08)',
                  color: 'rgb(220, 38, 38)',
                }}
              >
                {authError}
              </div>
            )}
            <button
              type="submit"
              disabled={verifying}
              className="w-full py-2.5 rounded-lg font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {verifying ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Verifying...
                </span>
              ) : (
                'Unlock Dashboard'
              )}
            </button>
          </form>
          <p className="text-xs text-center text-muted-foreground mt-4">
            Token is stored in sessionStorage for this session only
          </p>
        </div>
      </div>
    );
  }

  if (!tokenValid && showTokenInput) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className={`w-full max-w-md rounded-2xl p-8 ${SHADOW_LG}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="text-center mb-8">
            <Lock className="w-12 h-12 mx-auto mb-4" style={{ color: 'var(--accent-primary)' }} />
            <h1 className="text-2xl font-bold">Authentication Required</h1>
            <p className="text-sm text-muted-foreground mt-1">Invalid token. Please try again.</p>
          </div>
          <form onSubmit={handleTokenSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-token" className="block text-sm font-medium mb-1">
                ADMIN_SECRET
              </label>
              <input
                id="admin-token"
                type="password"
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                placeholder="Enter admin token"
                className="w-full px-4 py-2.5 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            {authError && (
              <div
                role="alert"
                className="rounded-xl border px-3 py-2 text-sm text-center"
                style={{
                  borderColor: 'rgba(220, 38, 38, 0.25)',
                  backgroundColor: 'rgba(220, 38, 38, 0.08)',
                  color: 'rgb(220, 38, 38)',
                }}
              >
                {authError}
              </div>
            )}
            <button
              type="submit"
              disabled={verifying}
              className="w-full py-2.5 rounded-lg font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {verifying ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Verifying...
                </span>
              ) : (
                'Unlock Dashboard'
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const formatTimestamp = (ts: number) => {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const getStatusBadge = (status: 'success' | 'failure') => (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
        status === 'success'
          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400'
          : 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400'
      }`}
    >
      {status === 'success' ? <CheckCircle className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
      {status === 'success' ? 'Success' : 'Failed'}
    </span>
  );

  const getTierBadge = (tier: string) => (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
      style={{
        backgroundColor: `${TIER_COLORS[tier] || '#6B7280'}15`,
        color: TIER_COLORS[tier] || '#6B7280',
      }}
    >
      {TIER_LABELS[tier] || tier}
    </span>
  );

  const getEngineHealthBadge = (health: EngineHealth['cobalt'], label: string) => (
    <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: 'var(--bg-well)' }}>
      <span
        className={`w-2.5 h-2.5 rounded-full ${
          health.status === 'healthy'
            ? 'bg-emerald-500'
            : health.status === 'unhealthy'
            ? 'bg-rose-500'
            : 'bg-slate-400'
        }`}
      />
      <span className="text-sm font-medium">{label}</span>
      <span className="text-xs font-mono text-muted-foreground ml-auto">
        {health.status === 'not-configured'
          ? 'Not Configured'
          : health.status === 'healthy'
          ? `${health.latencyMs}ms`
          : health.error || 'Unhealthy'}
      </span>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(21, 26, 36, 0.86)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <ArrowUpRight className="w-5 h-5" />
            <span className="font-bold text-base">Back to Tool</span>
          </button>

          <div className="flex-1 flex items-center justify-center">
            <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
              <Shield className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />
              Graborix Ops Control (<code className="text-xs px-1.5 py-0.5 rounded font-mono" style={{ backgroundColor: 'var(--bg-well)' }}>/grabmaster</code>)
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => fetchStats(false)}
              disabled={loading}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer transition-opacity disabled:opacity-50 ${SHADOW_SM}`}
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <label className="inline-flex items-center gap-2 cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="w-4 h-4 rounded border accent-sky-500 focus:ring-2 focus:ring-sky-500/20"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
              <span className="text-muted-foreground">Auto (30s)</span>
            </label>

            {showTokenInput && (
              <button
                type="button"
                onClick={() => {
                  sessionStorage.removeItem('grabmaster_admin_token');
                  setAdminToken('');
                  setTokenValid(false);
                  setShowTokenInput(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <Unlock className="w-4 h-4" />
                <span>Logout</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl border px-4 py-3 flex items-center gap-3 text-sm"
            style={{
              borderColor: 'rgba(220, 38, 38, 0.25)',
              backgroundColor: 'rgba(220, 38, 38, 0.08)',
              color: 'var(--text-primary)',
            }}
          >
            <AlertCircle className="w-5 h-5 shrink-0" style={{ color: 'rgb(220, 38, 38)' }} />
            <span>{error}</span>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KPICard
            label="Total Extractions"
            value={stats?.allTime.requests.toLocaleString() || '0'}
            icon={<Download className="w-5 h-5" />}
            trend={stats ? `+${stats.today.requests} today` : undefined}
            trendUp
          />
          <KPICard
            label="Success Rate"
            value={`${stats?.successRate.toFixed(2) || '0'}%`}
            icon={<CheckCircle className="w-5 h-5" />}
            trend={stats ? `${stats.allTime.successes}/${stats.allTime.requests} successful` : undefined}
            trendUp
          />
          <KPICard
            label="Today's Requests"
            value={stats?.today.requests.toLocaleString() || '0'}
            icon={<Activity className="w-5 h-5" />}
            trend={stats ? `${stats.today.successes} success, ${stats.today.failures} failed` : undefined}
            trendUp={stats ? stats.today.failures === 0 : true}
          />
          <KPICard
            label="Avg Latency"
            value={`${stats?.avgLatencyMs || '0'}ms`}
            icon={<TrendingUp className="w-5 h-5" />}
            trend="Based on recent 20 requests"
            trendUp={stats ? stats.avgLatencyMs < 5000 : true}
          />
        </div>

        {/* Platform Breakdown & Tier Distribution */}
        <div className="grid gap-4 lg:grid-cols-2">
          <PlatformBreakdownCard allTime={stats?.allTime.byPlatform || {}} today={stats?.today.byPlatform || {}} />
          <TierDistributionCard allTime={stats?.allTime.byTier || {}} today={stats?.today.byTier || {}} />
        </div>

        {/* Engine Health */}
        <div className={`rounded-2xl p-5 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <h3 className="text-sm font-semibold mb-4 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <Server className="w-4 h-4" />
            Engine Health Status
          </h3>
          <div className="flex flex-col sm:flex-row gap-4">
            {stats && [
              getEngineHealthBadge(stats.engineHealth.cobalt, 'Hugging Face (Cobalt)'),
              getEngineHealthBadge(stats.engineHealth.vps, 'AWS VPS Engine'),
            ]}
          </div>
        </div>

        {/* Recent Logs Table */}
        <div className={`rounded-2xl ${SHADOW_MD} overflow-hidden`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="p-5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
              <BarChart2 className="w-4 h-4" />
              Recent Extraction Logs (Last 20)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  <th className="p-3 px-4">Timestamp</th>
                  <th className="p-3 px-4">Request ID</th>
                  <th className="p-3 px-4">Platform</th>
                  <th className="p-3 px-4">Tier</th>
                  <th className="p-3 px-4">Status</th>
                  <th className="p-3 px-4">Latency</th>
                </tr>
              </thead>
              <tbody>
                {stats?.recentLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      No recent extraction logs
                    </td>
                  </tr>
                ) : (
                  stats?.recentLogs.map((log, idx) => (
                    <tr
                      key={idx}
                      className="border-t"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="p-3 px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="p-3 px-4 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {log.requestId}
                      </td>
                      <td className="p-3 px-4">
                        <span
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold"
                          style={{
                            backgroundColor: `${PLATFORM_COLORS[log.platform] || '#6B7280'}15`,
                            color: PLATFORM_COLORS[log.platform] || '#6B7280',
                          }}
                        >
                          {PLATFORM_LABELS[log.platform] || log.platform}
                        </span>
                      </td>
                      <td className="p-3 px-4">{getTierBadge(log.tier)}</td>
                      <td className="p-3 px-4">{getStatusBadge(log.status)}</td>
                      <td className="p-3 px-4 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {log.latencyMs}ms
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}

function KPICard({
  label,
  value,
  icon,
  trend,
  trendUp = true,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  trend?: string;
  trendUp?: boolean | null;
}) {
  return (
    <div className={`rounded-2xl p-5 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="text-2xl sm:text-3xl font-bold mt-1" style={{ color: 'var(--text-primary)' }}>{value}</p>
          {trend && (
            <p className={`text-xs mt-1.5 flex items-center gap-1 ${trendUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {trendUp ? <TrendingUp className="w-3 h-3" /> : <TrendingUp className="w-3 h-3 rotate-180" />}
              {trend}
            </p>
          )}
        </div>
        <div
          className="p-3 rounded-xl shrink-0"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
        >
          {icon}
        </div>
      </div>
    </div>
  );
}

function PlatformBreakdownCard({
  allTime,
  today,
}: {
  allTime: Record<string, number>;
  today: Record<string, number>;
}) {
  const totalAllTime = Object.values(allTime).reduce((a, b) => a + b, 0);
  const totalToday = Object.values(today).reduce((a, b) => a + b, 0);

  return (
    <div className={`rounded-2xl p-5 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <h3 className="text-sm font-semibold mb-4 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
        <Globe className="w-4 h-4" />
        Platform Breakdown
      </h3>
      <div className="space-y-3">
        {PLATFORMS.map((platform) => {
          const allTimeCount = allTime[platform] || 0;
          const todayCount = today[platform] || 0;
          const percentage = totalAllTime > 0 ? ((allTimeCount / totalAllTime) * 100).toFixed(1) : '0';
          return (
            <div key={platform} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: PLATFORM_COLORS[platform] }}
                  />
                  {PLATFORM_LABELS[platform]}
                </span>
                <span className="font-mono text-muted-foreground">
                  {allTimeCount.toLocaleString()} ({percentage}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-well)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${percentage}%`,
                    backgroundColor: PLATFORM_COLORS[platform],
                  }}
                />
              </div>
              {todayCount > 0 && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  +{todayCount} today
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TierDistributionCard({
  allTime,
  today,
}: {
  allTime: Record<string, number>;
  today: Record<string, number>;
}) {
  const tiers = ['edge', 'hf', 'vps', 'cache'] as const;
  const totalAllTime = Object.values(allTime).reduce((a, b) => a + b, 0);

  return (
    <div className={`rounded-2xl p-5 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <h3 className="text-sm font-semibold mb-4 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
        <Activity className="w-4 h-4" />
        Tier Distribution
      </h3>
      <div className="space-y-3">
        {tiers.map((tier) => {
          const allTimeCount = allTime[tier] || 0;
          const todayCount = today[tier] || 0;
          const percentage = totalAllTime > 0 ? ((allTimeCount / totalAllTime) * 100).toFixed(1) : '0';
          return (
            <div key={tier} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: TIER_COLORS[tier] }}
                  />
                  {TIER_LABELS[tier]}
                </span>
                <span className="font-mono text-muted-foreground">
                  {allTimeCount.toLocaleString()} ({percentage}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-well)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${percentage}%`,
                    backgroundColor: TIER_COLORS[tier],
                  }}
                />
              </div>
              {todayCount > 0 && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  +{todayCount} today
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}