import { onRequestPost as onExtractPost } from '../functions/api/extract';
import { onRequestGet as onStatsGet, onRequestPost as onStatsPost } from '../functions/api/stats';
import { onRequestGet as onStreamGet } from '../functions/api/stream';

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
  waitUntil: (promise: Promise<unknown>) => void,
  functionPath: string
): any {
  return {
    request,
    env,
    params: {},
    data: {},
    waitUntil,
    next: async () => new Response('Not found', { status: 404 }),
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
        return onExtractPost(buildContext(request, env, ctx.waitUntil, '/api/extract'));
      }
      return methodNotAllowed();
    }

    if (pathname === '/api/stats') {
      if (request.method === 'OPTIONS') return preflight();
      if (request.method === 'GET') {
        return onStatsGet(buildContext(request, env, ctx.waitUntil, '/api/stats'));
      }
      if (request.method === 'POST') {
        return onStatsPost(buildContext(request, env, ctx.waitUntil, '/api/stats'));
      }
      return methodNotAllowed();
    }

    if (pathname === '/api/stream') {
      if (request.method === 'OPTIONS') return preflight();
      if (request.method === 'GET') {
        return onStreamGet(buildContext(request, env, ctx.waitUntil, '/api/stream'));
      }
      return methodNotAllowed();
    }

    return env.ASSETS.fetch(request);
  },
};