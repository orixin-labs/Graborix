interface Env {
  GRABORIX_KV?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string) => Promise<void>;
  };
}

const STATS_KEY = 'global_lifetime_downloads';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    let count = 0;
    if (context.env.GRABORIX_KV) {
      const stored = await context.env.GRABORIX_KV.get(STATS_KEY);
      if (stored !== null && !Number.isNaN(Number(stored))) {
        count = Math.max(0, Math.floor(Number(stored)));
      }
    }

    return new Response(JSON.stringify({ totalDownloads: count }), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(JSON.stringify({ totalDownloads: 0 }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    let nextCount = 1;
    if (context.env.GRABORIX_KV) {
      const stored = await context.env.GRABORIX_KV.get(STATS_KEY);
      const current =
        stored !== null && !Number.isNaN(Number(stored))
          ? Math.max(0, Math.floor(Number(stored)))
          : 0;
      nextCount = current + 1;
      await context.env.GRABORIX_KV.put(STATS_KEY, String(nextCount));
    }

    return new Response(JSON.stringify({ totalDownloads: nextCount }), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(JSON.stringify({ totalDownloads: 0 }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }
};