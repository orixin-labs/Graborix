interface Env {
  ADMIN_SECRET?: string;
  COBALT_FALLBACK_URL?: string;
  VPS_ENGINE_URL?: string;
  GRABORIX_TELEMETRY?: KVNamespace;
  GRABORIX_KV?: KVNamespace;
}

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
  historyLogs?: RecentLogEntry[];
  engineHealth: EngineHealth;
  successRate: number;
  avgLatencyMs: number;
}

function isAuthorized(request: Request, env: Env): boolean {
  const url = new URL(request.url);
  const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';

  const cfAccessEmail = request.headers.get('Cf-Access-Authenticated-User-Email');
  if (cfAccessEmail) return true;

  const adminSecret = (env.ADMIN_SECRET || '').trim();
  if (adminSecret) {
    const authHeader = request.headers.get('Authorization');
    if (authHeader) {
      const token = authHeader.replace('Bearer ', '').trim();
      if (token === adminSecret) return true;
    }
    const xAdminToken = request.headers.get('X-Admin-Token');
    if (xAdminToken) {
      const token = xAdminToken.trim();
      if (token === adminSecret) return true;
    }
  }

  if (isLocalhost && !adminSecret) return true;

  return false;
}

async function checkEngineHealth(url?: string, timeoutMs = 4000): Promise<EngineHealth['cobalt']> {
  if (!url) return { status: 'not-configured' };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const start = Date.now();
    const res = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      headers: { 'User-Agent': 'Graborix-HealthCheck/1.0' },
    });
    clearTimeout(timeoutId);

    if (res.ok || res.status === 405 || res.status === 404) {
      return { status: 'healthy', latencyMs: Date.now() - start };
    }
    return { status: 'unhealthy', latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
  } catch (err) {
    clearTimeout(timeoutId);
    return { status: 'unhealthy', error: err instanceof Error ? err.message : 'Timeout' };
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  if (!isAuthorized(context.request, context.env)) {
    return new Response(JSON.stringify({ error: 'Invalid admin token' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const url = new URL(context.request.url);
  const view = url.searchParams.get('view');
  const isHistoryView = view === 'history';

  const telemetry = context.env.GRABORIX_TELEMETRY || context.env.GRABORIX_KV;
  const todayKey = `telemetry:daily:${new Date().toISOString().split('T')[0]}`;

  try {
    const fetchPromises = [
      telemetry?.get('telemetry:alltime', 'json'),
      telemetry?.get(todayKey, 'json'),
      telemetry?.get('telemetry:recent', 'json'),
    ];

    if (isHistoryView) {
      fetchPromises.push(telemetry?.get('telemetry:history', 'json'));
    }

    const results = await Promise.all(fetchPromises);

    const allTimeRaw = results[0];
    const todayRaw = results[1];
    const recentRaw = results[2];
    const historyRaw = isHistoryView ? results[3] : undefined;

    const allTime: TelemetryAllTime = (allTimeRaw as TelemetryAllTime) || {
      requests: 0,
      successes: 0,
      failures: 0,
      byPlatform: {},
      byTier: {},
    };

    const today: TelemetryDaily = (todayRaw as TelemetryDaily) || {
      requests: 0,
      successes: 0,
      failures: 0,
      byPlatform: {},
      byTier: {},
    };

    const recentLogs: RecentLogEntry[] = (recentRaw as RecentLogEntry[]) || [];
    const historyLogs: RecentLogEntry[] = isHistoryView ? (historyRaw as RecentLogEntry[]) || [] : [];

    const successRate = allTime.requests > 0
      ? Math.round((allTime.successes / allTime.requests) * 10000) / 100
      : 0;

    const totalLatency = recentLogs.reduce((sum, log) => sum + log.latencyMs, 0);
    const avgLatencyMs = recentLogs.length > 0 ? Math.round(totalLatency / recentLogs.length) : 0;

    const [cobaltHealth, vpsHealth] = await Promise.all([
      checkEngineHealth(context.env.COBALT_FALLBACK_URL),
      checkEngineHealth(context.env.VPS_ENGINE_URL),
    ]);

    const engineHealth: EngineHealth = { cobalt: cobaltHealth, vps: vpsHealth };

    const response: AdminStatsResponse = {
      allTime,
      today,
      recentLogs: recentLogs.slice(0, 20),
      engineHealth,
      successRate,
      avgLatencyMs,
    };

    if (isHistoryView) {
      response.historyLogs = historyLogs;
    }

    return new Response(JSON.stringify(response), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Failed to fetch stats' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};