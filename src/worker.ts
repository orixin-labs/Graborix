import { onRequestPost as onExtractPost } from '../functions/api/extract';
import { onRequestGet as onStatsGet, onRequestPost as onStatsPost } from '../functions/api/stats';
import { onRequestGet as streamGet } from '../functions/api/stream';

interface Env {
  COBALT_FALLBACK_URL?: string;
  GRABORIX_KV?: KVNamespace;
  ASSETS: Fetcher;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function buildContext(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  functionPath: string
): any {
  return {
    request,
    env,
    params: {},
    data: {},
    waitUntil: ctx.waitUntil.bind(ctx),
    passThroughOnException: () => {},
    next: () => env.ASSETS.fetch(request),
    functionPath,
  };
}

function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function methodNotAllowed(): Response {
  return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/extract') {
      if (request.method === 'OPTIONS') return preflight();
      if (request.method === 'POST') {
        return onExtractPost(buildContext(request, env, ctx, '/api/extract'));
      }
      return methodNotAllowed();
    }

    if (pathname === '/api/stats') {
      if (request.method === 'OPTIONS') return preflight();
      if (request.method === 'GET') {
        return onStatsGet(buildContext(request, env, ctx, '/api/stats'));
      }
      if (request.method === 'POST') {
        return onStatsPost(buildContext(request, env, ctx, '/api/stats'));
      }
      return methodNotAllowed();
    }

    if (pathname === '/api/stream') {
      if (request.method === 'OPTIONS') return preflight();
      if (request.method === 'GET' || request.method === 'HEAD') {
        return streamGet(buildContext(request, env, ctx, '/api/stream'));
      }
      return methodNotAllowed();
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    if (env.COBALT_FALLBACK_URL) {
      ctx.waitUntil(
        fetch(env.COBALT_FALLBACK_URL, {
          method: 'GET',
          headers: { 'User-Agent': 'Graborix-KeepAlive/1.0' },
        }).catch(() => {})
      );
    }
  },
};