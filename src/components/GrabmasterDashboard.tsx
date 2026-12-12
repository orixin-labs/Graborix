import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart2,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Download,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Server,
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
  errorReason?: string;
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
  onNavigate?: (path: string) => void;
}

type LogFilter = 'all' | 'success' | 'failure';

export default function GrabmasterDashboard({ onBack, onNavigate }: GrabmasterDashboardProps) {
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
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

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

  const handleLock = () => {
    sessionStorage.removeItem('grabmaster_admin_token');
    setAdminToken('');
    setTokenValid(false);
    setShowTokenInput(true);
  };

  if (!tokenValid && !showTokenInput) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className={`w-full max-w-md rounded-2xl p-8 ${SHADOW_LG}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="text-center mb-8">
            <img src="/logo.svg" alt="Graborix" className="h-9 w-auto mx-auto mb-4" />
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
            <img src="/logo.svg" alt="Graborix" className="h-9 w-auto mx-auto mb-4" />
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
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold text-white ${
        status === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
      }`}
    >
      {status === 'success' ? <CheckCircle className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
      {status === 'success' ? 'Success' : 'Failed'}
    </span>
  );

  const getTierBadge = (tier: string) => (
    <span
      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold text-white"
      style={{ backgroundColor: TIER_COLORS[tier] || '#6B7280' }}
    >
      {TIER_LABELS[tier] || tier}
    </span>
  );

  const getPlatformBadge = (platform: string) => (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold"
      style={{
        backgroundColor: `${PLATFORM_COLORS[platform] || '#6B7280'}15`,
        color: PLATFORM_COLORS[platform] || '#6B7280',
      }}
    >
      {PLATFORM_LABELS[platform] || platform}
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

  const filteredLogs = (stats?.recentLogs.filter((log) => {
    if (logFilter !== 'all' && log.status !== logFilter) return false;
    if (searchQuery && !log.requestId.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  }) || []).slice(0, 10);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Compact Single-Row Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(21, 26, 36, 0.86)',
        }}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          {/* Left: Back button + Title + Badge */}
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1.5 shrink-0 cursor-pointer p-1.5 rounded-lg hover:bg-[var(--bg-well)] transition-colors"
              aria-label="Back to tool"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline font-semibold text-sm">Back to Tool</span>
            </button>
            <div className="flex items-center gap-1.5 whitespace-nowrap overflow-hidden">
              <img src="/logo.svg" alt="Graborix Media Downloader" className="h-7 w-auto shrink-0" />
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">Graborix Ops</h1>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0" style={{ backgroundColor: 'var(--bg-well)', color: 'var(--text-muted)' }}>/grabmaster</span>
            </div>
          </div>

          {/* Right: Refresh, Auto-toggle, Lock */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchStats(false)}
              disabled={loading}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity disabled:opacity-50 ${SHADOW_SM}`}
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* Custom pill toggle for Auto (30s) */}
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${SHADOW_SM}`}
              style={{
                backgroundColor: autoRefresh ? 'var(--accent-primary)' : 'var(--bg-surface)',
                borderColor: autoRefresh ? 'var(--accent-primary)' : 'var(--border-subtle)',
              }}
              role="switch"
              aria-checked={autoRefresh}
              aria-label="Auto refresh every 30 seconds"
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${SHADOW_SM} ${autoRefresh ? 'translate-x-6' : 'translate-x-1'}`}
              />
            </button>
            <span className="hidden sm:inline text-xs text-muted-foreground">Auto (30s)</span>

            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center justify-center p-1.5 rounded-lg cursor-pointer text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Lock dashboard"
            >
              <Lock className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-4 py-4 space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border px-3 py-2.5 flex items-center gap-2.5 text-sm"
            style={{
              borderColor: 'rgba(220, 38, 38, 0.25)',
              backgroundColor: 'rgba(220, 38, 38, 0.08)',
              color: 'var(--text-primary)',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0" style={{ color: 'rgb(220, 38, 38)' }} />
            <span>{error}</span>
          </div>
        )}

        {/* KPI Cards - 2x2 on mobile, 4 on lg */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <KPICard
            label="Total Extractions"
            value={stats?.allTime.requests.toLocaleString() || '0'}
            icon={<Download className="w-4 h-4" />}
            trend={stats ? `+${stats.today.requests} today` : undefined}
            trendUp
          />
          <KPICard
            label="Success Rate"
            value={`${stats?.successRate.toFixed(2) || '0'}%`}
            icon={<CheckCircle className="w-4 h-4" />}
            trend={stats ? `${stats.allTime.successes}/${stats.allTime.requests} successful` : undefined}
            trendUp
          />
          <KPICard
            label="Today's Requests"
            value={stats?.today.requests.toLocaleString() || '0'}
            icon={<Activity className="w-4 h-4" />}
            trend={stats ? `${stats.today.successes} ok, ${stats.today.failures} fail` : undefined}
            trendUp={stats ? stats.today.failures === 0 : true}
          />
          <KPICard
            label="Avg Latency"
            value={`${stats?.avgLatencyMs || '0'}ms`}
            icon={<TrendingUp className="w-4 h-4" />}
            trend="Last 20 requests"
            trendUp={stats ? stats.avgLatencyMs < 5000 : true}
          />
        </div>

        {/* Platform Breakdown & Tier Distribution */}
        <div className="grid gap-3 lg:grid-cols-2">
          <PlatformBreakdownCard allTime={stats?.allTime.byPlatform || {}} today={stats?.today.byPlatform || {}} />
          <TierDistributionCard allTime={stats?.allTime.byTier || {}} today={stats?.today.byTier || {}} />
        </div>

        {/* Engine Health */}
        <div className={`rounded-2xl p-4 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <Server className="w-4 h-4" />
            Engine Health Status
          </h3>
          <div className="flex flex-col sm:flex-row gap-3">
            {stats && [
              getEngineHealthBadge(stats.engineHealth.cobalt, 'Hugging Face (Cobalt)'),
              getEngineHealthBadge(stats.engineHealth.vps, 'AWS VPS Engine'),
            ]}
          </div>
        </div>

        {/* Recent Logs with Filter Bar */}
        <div className={`rounded-2xl ${SHADOW_MD} overflow-hidden`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <BarChart2 className="w-4 h-4" />
                Latest Extraction Logs (Last 10)
              </h3>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                {/* View All History Button */}
                <button
                  type="button"
                  onClick={() => onNavigate?.('grabmaster-logs')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity ${SHADOW_SM}`}
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'white',
                  }}
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>View All History</span>
                </button>
                {/* Filter Pills */}
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--bg-well)' }}>
                  {(['all', 'success', 'failure'] as LogFilter[]).map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setLogFilter(filter)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                        logFilter === filter
                          ? 'bg-white text-slate-900 dark:bg-slate-800 dark:text-white shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {filter === 'all' ? 'All' : filter === 'success' ? 'Success' : 'Failed'}
                    </button>
                  ))}
                </div>
                {/* Search Input */}
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    placeholder="Search Request ID..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  <th className="p-2.5 px-3">Timestamp</th>
                  <th className="p-2.5 px-3">Request ID</th>
                  <th className="p-2.5 px-3">Platform</th>
                  <th className="p-2.5 px-3">Tier</th>
                  <th className="p-2.5 px-3">Status</th>
                  <th className="p-2.5 px-3">Latency</th>
                  <th className="p-2.5 px-3">Error</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                      No logs match the current filter
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log, idx) => (
                    <tr
                      key={idx}
                      className="border-t"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="p-2.5 px-3 font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="p-2.5 px-3 font-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        {log.requestId}
                      </td>
                      <td className="p-2.5 px-3">{getPlatformBadge(log.platform)}</td>
                      <td className="p-2.5 px-3">{getTierBadge(log.tier)}</td>
                      <td className="p-2.5 px-3">{getStatusBadge(log.status)}</td>
                      <td className="p-2.5 px-3 font-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        {log.latencyMs}ms
                      </td>
                      <td className="p-2.5 px-3 font-mono text-[10px] text-rose-600 dark:text-rose-400 max-w-xs truncate">
                        {log.errorReason || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden p-3 space-y-3">
            {filteredLogs.length === 0 ? (
              <div className="text-center text-muted-foreground py-6 text-sm">
                No logs match the current filter
              </div>
            ) : (
              filteredLogs.map((log, idx) => (
                <div
                  key={idx}
                  className="rounded-xl p-3 border"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-well)' }}
                >
                  {/* Line 1: Platform + Status + Latency */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {getPlatformBadge(log.platform)}
                      {getStatusBadge(log.status)}
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                      {log.latencyMs}ms
                    </span>
                  </div>
                  {/* Line 2: Request ID + Tier + Timestamp + Error */}
                  <div className="flex flex-col gap-1.5 mt-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[10px] text-secondary flex-1 min-w-0 truncate">
                        {log.requestId}
                      </span>
                      {getTierBadge(log.tier)}
                      <span className="font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </span>
                    </div>
                    {log.errorReason && (
                      <div className="text-[10px] text-rose-600 dark:text-rose-400 font-mono leading-relaxed">
                        {log.errorReason}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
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
    <div className={`rounded-2xl p-4 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-medium text-muted-foreground truncate">{label}</p>
          <p className="text-xl font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>{value}</p>
          {trend && (
            <p className={`text-[10px] mt-1 flex items-center gap-1 ${trendUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {trendUp ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingUp className="w-2.5 h-2.5 rotate-180" />}
              {trend}
            </p>
          )}
        </div>
        <div
          className="p-2 rounded-xl shrink-0"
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

  return (
    <div className={`rounded-2xl p-4 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
        <Globe className="w-4 h-4" />
        Platform Breakdown
      </h3>
      <div className="space-y-2.5">
        {PLATFORMS.map((platform) => {
          const allTimeCount = allTime[platform] || 0;
          const todayCount = today[platform] || 0;
          const percentage = totalAllTime > 0 ? ((allTimeCount / totalAllTime) * 100).toFixed(1) : '0';
          return (
            <div key={platform} className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PLATFORM_COLORS[platform] }} />
                  {PLATFORM_LABELS[platform]}
                </span>
                <span className="font-mono text-muted-foreground whitespace-nowrap">
                  {allTimeCount.toLocaleString()} ({percentage}%){todayCount > 0 ? ` (+${todayCount})` : ''}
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
    <div className={`rounded-2xl p-4 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
        <Activity className="w-4 h-4" />
        Tier Distribution
      </h3>
      <div className="space-y-2.5">
        {tiers.map((tier) => {
          const allTimeCount = allTime[tier] || 0;
          const todayCount = today[tier] || 0;
          const percentage = totalAllTime > 0 ? ((allTimeCount / totalAllTime) * 100).toFixed(1) : '0';
          return (
            <div key={tier} className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TIER_COLORS[tier] }} />
                  {TIER_LABELS[tier]}
                </span>
                <span className="font-mono text-muted-foreground whitespace-nowrap">
                  {allTimeCount.toLocaleString()} ({percentage}%){todayCount > 0 ? ` (+${todayCount})` : ''}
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
            </div>
          );
        })}
      </div>
    </div>
  );
}