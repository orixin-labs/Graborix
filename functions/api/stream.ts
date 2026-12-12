const ALLOWED_CDN_HOSTS = [
  'fbcdn.net',
  'fbsbx.com',
  'cdninstagram.com',
  'twimg.com',
  'vimeocdn.com',
  'akamaized.net',
  'cloudfront.net',
  'googlevideo.com',
  'ytimg.com',
  'licdn.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokv.com',
  'tiktok.com',
  'byteoversea.com',
  'ibytedtos.com',
  'ibyteimg.com',
  'muscdn.com',
  'musical.ly',
  'orixinlabs.com',
];

export const onRequestGet: PagesFunction = async (context) => {
  const reqUrl = new URL(context.request.url);
  const targetUrl = reqUrl.searchParams.get('url');
  const mode = reqUrl.searchParams.get('mode') || (reqUrl.searchParams.get('inline') ? 'thumb' : 'download');
  const rawFilename = reqUrl.searchParams.get('filename') || 'graborix_media';
  const ext = reqUrl.searchParams.get('ext') === 'm4a' ? 'm4a' : 'mp4';

  if (!targetUrl) {
    return new Response('Missing url parameter', { status: 400 });
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return new Response('Invalid target URL', { status: 400 });
  }

  const isAllowedHost = ALLOWED_CDN_HOSTS.some(
    (domain) =>
      parsedTarget.hostname === domain || parsedTarget.hostname.endsWith(`.${domain}`)
  );

  if (!isAllowedHost) {
    return new Response('Forbidden upstream host', { status: 403 });
  }

  try {
    const rangeHeader = context.request.headers.get('Range');

    const isTikTok =
      parsedTarget.hostname.includes('tiktok') ||
      parsedTarget.hostname.includes('byteoversea') ||
      parsedTarget.hostname.includes('ibytedtos') ||
      parsedTarget.hostname.includes('ibyteimg') ||
      parsedTarget.hostname.includes('muscdn') ||
      parsedTarget.hostname.includes('musical.ly');

    // Attempt 1: For TikTok, start with TikTok Referer/Origin; for others, start without Referer
    const baseHeaders: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: '*/*',
      ...(isTikTok
        ? {
            Referer: 'https://www.tiktok.com/',
            Origin: 'https://www.tiktok.com',
          }
        : {}),
    };
    if (rangeHeader && mode !== 'thumb') {
      baseHeaders['Range'] = rangeHeader;
    }

    let upstreamRes = await fetch(parsedTarget.toString(), {
      headers: baseHeaders,
      redirect: 'follow',
    });

    // Attempt 2: Retry with platform Referer if upstream requires it
    if (!upstreamRes.ok || !upstreamRes.body) {
      upstreamRes = await fetch(parsedTarget.toString(), {
        headers: {
          ...baseHeaders,
          Referer: resolvePlatformReferer(parsedTarget.hostname),
          ...(isTikTok ? { Origin: 'https://www.tiktok.com' } : {}),
        },
        redirect: 'follow',
      });
    }

    if (!upstreamRes.ok || !upstreamRes.body) {
      return new Response('Upstream media stream unavailable', { status: 502 });
    }

    const responseHeaders = new Headers();
    responseHeaders.set('Access-Control-Allow-Origin', '*');
    responseHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');

    if (mode === 'thumb') {
      responseHeaders.set(
        'Content-Type',
        upstreamRes.headers.get('Content-Type') || 'image/jpeg'
      );
      responseHeaders.set('Cache-Control', 'public, max-age=86400');
      return new Response(upstreamRes.body, {
        status: 200,
        headers: responseHeaders,
      });
    }

    const utf8BaseName = sanitizeUtf8Filename(rawFilename);
    const asciiBaseName = sanitizeAsciiFilename(rawFilename);
    const fullUtf8Name = `${utf8BaseName}.${ext}`;
    const fullAsciiName = `${asciiBaseName}.${ext}`;

    // RFC 6266 compliant Content-Disposition: strict ASCII in filename="", full UTF-8 in filename*=
    responseHeaders.set('Content-Type', 'application/octet-stream');
    responseHeaders.set(
      'Content-Disposition',
      `attachment; filename="${fullAsciiName}"; filename*=UTF-8''${encodeURIComponent(fullUtf8Name)}`
    );
    responseHeaders.set('X-Content-Type-Options', 'nosniff');

    const contentLength = upstreamRes.headers.get('Content-Length');
    if (contentLength) {
      responseHeaders.set('Content-Length', contentLength);
    }

    const contentRange = upstreamRes.headers.get('Content-Range');
    if (contentRange) {
      responseHeaders.set('Content-Range', contentRange);
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  } catch {
    return new Response('Stream proxy error', { status: 500 });
  }
};

function resolvePlatformReferer(hostname: string): string {
  if (hostname.includes('instagram')) {
    return 'https://www.instagram.com/';
  }
  if (hostname.includes('twimg')) {
    return 'https://x.com/';
  }
  if (hostname.includes('vimeo')) {
    return 'https://vimeo.com/';
  }
  if (hostname.includes('licdn')) {
    return 'https://www.linkedin.com/';
  }
  return 'https://www.facebook.com/';
}

function sanitizeUtf8Filename(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 64);

  return cleaned || `graborix_${Date.now()}`;
}

function sanitizeAsciiFilename(raw: string): string {
  const ascii = raw
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_/g, '')
    .slice(0, 48);

  return ascii || `graborix_video_${Date.now()}`;
}