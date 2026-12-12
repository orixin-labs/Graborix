import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart2,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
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
  allTime: {
    requests: number;
    successes: number;
    failures: number;
    byPlatform: Record<string, number>;
    byTier: Record<string, number>;
  };
  today: {
    requests: number;
    successes: number;
    failures: number;
    byPlatform: Record<string, number>;
    byTier: Record<string, number>;
  };
  recentLogs: RecentLogEntry[];
  historyLogs?: RecentLogEntry[];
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

type LogFilter = 'all' | 'success' | 'failure';
type PlatformFilter = 'all' | typeof PLATFORMS[number];

interface GrabmasterLogsPageProps {
  onBack: () => void;
}

export default function GrabmasterLogsPage({ onBack }: GrabmasterLogsPageProps) {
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
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 25;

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
      const res = await fetch('/api/admin/stats?view=history', { headers });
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
  }, [tokenValid, adminToken]);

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

  const allLogs = stats?.historyLogs || [];
  const filteredLogs = allLogs.filter((log) => {
    if (logFilter !== 'all' && log.status !== logFilter) return false;
    if (platformFilter !== 'all' && log.platform !== platformFilter) return false;
    if (searchQuery && !log.requestId.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  const totalPages = Math.ceil(filteredLogs.length / PAGE_SIZE);
  const paginatedLogs = filteredLogs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  const handleFilterChange = () => {
    setCurrentPage(1);
  };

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
              aria-label="Back to overview"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline font-semibold text-sm">Back to Overview</span>
            </button>
            <div className="flex items-center gap-1.5 whitespace-nowrap overflow-hidden">
              <img src="/logo.svg" alt="Graborix Media Downloader" className="h-7 w-auto shrink-0" />
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">Graborix Ops</h1>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0" style={{ backgroundColor: 'var(--bg-well)', color: 'var(--text-muted)' }}>/grabmaster/logs</span>
            </div>
          </div>

          {/* Right: Refresh, Lock */}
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

        {/* Filter Bar */}
        <div className={`rounded-2xl ${SHADOW_MD} p-4`} style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
              <BarChart2 className="w-4 h-4" />
              Full Extraction History ({filteredLogs.length} entries)
            </h3>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              {/* Status Filter Pills */}
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--bg-well)' }}>
                {(['all', 'success', 'failure'] as LogFilter[]).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => { setLogFilter(filter); handleFilterChange(); }}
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

              {/* Platform Filter */}
              <select
                value={platformFilter}
                onChange={(e) => { setPlatformFilter(e.target.value as PlatformFilter); handleFilterChange(); }}
                className="px-2.5 py-1.5 text-xs rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                  minWidth: '140px',
                }}
              >
                <option value="all">All Platforms</option>
                {PLATFORMS.map((platform) => (
                  <option key={platform} value={platform}>{PLATFORM_LABELS[platform]}</option>
                ))}
              </select>

              {/* Search Input */}
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder="Search Request ID..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); handleFilterChange(); }}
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

        {/* Logs Table */}
        <div className={`rounded-2xl ${SHADOW_MD} overflow-hidden`} style={{ backgroundColor: 'var(--bg-surface)' }}>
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
                {paginatedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                      No logs match the current filters
                    </td>
                  </tr>
                ) : (
                  paginatedLogs.map((log, idx) => (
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
            {paginatedLogs.length === 0 ? (
              <div className="text-center text-muted-foreground py-6 text-sm">
                No logs match the current filters
              </div>
            ) : (
              paginatedLogs.map((log, idx) => (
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

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-4 py-3 border-t flex flex-col sm:flex-row items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-xs text-muted-foreground">
                Page {currentPage} of {totalPages} · {filteredLogs.length} entries
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage === 1}
                  className={`p-1.5 rounded-lg text-xs cursor-pointer transition-opacity disabled:opacity-30 ${SHADOW_SM}`}
                  style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage === totalPages}
                  className={`p-1.5 rounded-lg text-xs cursor-pointer transition-opacity disabled:opacity-30 ${SHADOW_SM}`}
                  style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}