import { ExtractionResponse, MediaOption, MediaItem } from './types';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CRAWLER_UA =
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

export async function extractMetaMedia(
  rawUrl: string,
  platform: 'instagram' | 'threads' | 'facebook' | 'linkedin'
): Promise<ExtractionResponse | null> {
  if (platform === 'linkedin') {
    return extractLinkedInPost(rawUrl);
  }

  if (platform === 'instagram') {
    return (
      (await tryInstagramEmbed(rawUrl)) ||
      (await tryOpenGraphAndInlineJson(rawUrl, 'instagram'))
    );
  }

  if (platform === 'threads') {
    return (
      (await tryThreadsEmbed(rawUrl)) ||
      (await tryOpenGraphAndInlineJson(rawUrl, 'threads'))
    );
  }

  return (
    (await tryFacebookDesktopAndJson(rawUrl)) ||
    (await tryOpenGraphAndInlineJson(rawUrl, 'facebook'))
  );
}

export async function resolveRedirectUrl(url: string): Promise<string> {
  const userAgents = [CRAWLER_UA, DESKTOP_UA];

  for (const ua of userAgents) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'follow',
      });

      const finalUrl = res.url || url;
      if (!/\/share\/|lnkd\.in/i.test(finalUrl)) {
        return finalUrl.split('?')[0];
      }

      const html = await res.text();

      // Check canonical / og:url first
      const canonicalMatch =
        html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i);

      if (canonicalMatch?.[1]) {
        const resolved = decodeHtmlAndUnicode(canonicalMatch[1]).split('?')[0];
        if (!/\/share\/|lnkd\.in/i.test(resolved)) {
          return resolved;
        }
      }

      // Check lnkd.in interstitial anchor target
      if (/lnkd\.in/i.test(url)) {
        const linkedinHref = html.match(
          /href=["'](https:\/\/(?:www\.)?linkedin\.com\/[^"']+)["']/i
        );
        if (linkedinHref?.[1]) {
          return decodeHtmlAndUnicode(linkedinHref[1]).split('?')[0];
        }
      }
    } catch {
      continue;
    }
  }

  return url.split('?')[0];
}

async function tryInstagramEmbed(url: string): Promise<ExtractionResponse | null> {
  try {
    let targetUrl = url;
    if (/instagram\.com\/share\//i.test(targetUrl)) {
      targetUrl = await resolveRedirectUrl(targetUrl);
    }

    const normalized = targetUrl
      .replace(/\/reels\//i, '/reel/')
      .split('?')[0]
      .replace(/\/$/, '');

    const candidateEndpoints = [
      `${normalized}/embed/captioned/`,
      `${normalized}/embed/`,
    ];

    for (const endpoint of candidateEndpoints) {
      const res = await fetch(endpoint, {
        headers: {
          'User-Agent': DESKTOP_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: 'https://www.instagram.com/',
        },
      });

      if (!res.ok) continue;
      const html = await res.text();

      // Extract dimensions from video_versions
      const dimMatch = html.match(/"video_versions":\[\{"type":\d+,"width":(\d+),"height":(\d+),/);
      const width = dimMatch?.[1] ? parseInt(dimMatch[1]) : undefined;
      const height = dimMatch?.[2] ? parseInt(dimMatch[2]) : undefined;

      const hdMatch =
        html.match(/"playable_url_quality_hd":"([^"]+)"/) ||
        html.match(/"video_url":"([^"]+)"/) ||
        html.match(/"video_versions":\[\{"type":\d+,"width":\d+,"height":\d+,"url":"([^"]+)"/) ||
        html.match(/"playable_url":"([^"]+)"/) ||
        html.match(/<video[^>]+src="([^"]+)"/i);

      if (!hdMatch?.[1]) continue;

      const decodedVideoUrl = decodeHtmlAndUnicode(hdMatch[1]);
      const thumbMatch =
        html.match(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/i) ||
        html.match(/"display_url":"([^"]+)"/);
      const captionMatch = html.match(/class="Caption"[^>]*>([\s\S]*?)<\/div>/i);
      const authorMatch = html.match(/class="UsernameText"[^>]*>([^<]+)</i);

      const caption = captionMatch?.[1]
        ? stripHtmlTags(decodeHtmlAndUnicode(captionMatch[1]))
        : '';
      const hashtags = extractHashtags(caption);
      const title = buildCleanTitle(caption, 'Instagram Reel');

      const options: MediaOption[] = [
        {
          id: 'ig-hd',
          quality: 'HD Original',
          format: 'mp4',
          kind: 'video',
          url: decodedVideoUrl,
          width,
          height,
          resolution: width && height ? `${width}x${height}` : undefined,
        },
      ];

      const mediaItems: MediaItem[] = [{
        type: 'video',
        url: decodedVideoUrl,
        thumbnail: thumbMatch?.[1] ? decodeHtmlAndUnicode(thumbMatch[1]) : undefined,
        width,
        height,
        formats: [{
          quality: 'HD Original',
          resolution: width && height ? `${width}x${height}` : undefined,
          url: decodedVideoUrl,
          ext: 'mp4',
        }],
      }];

      const sdMatch = html.match(/"playable_url":"([^"]+)"/);
      if (sdMatch?.[1]) {
        const decodedSd = decodeHtmlAndUnicode(sdMatch[1]);
        if (decodedSd !== decodedVideoUrl) {
          options.push({
            id: 'ig-sd',
            quality: 'SD Standard',
            format: 'mp4',
            kind: 'video',
            url: decodedSd,
            width,
            height,
            resolution: width && height ? `${width}x${height}` : undefined,
          });
          mediaItems.push({
            type: 'video',
            url: decodedSd,
            thumbnail: thumbMatch?.[1] ? decodeHtmlAndUnicode(thumbMatch[1]) : undefined,
            width,
            height,
            formats: [{
              quality: 'SD Standard',
              resolution: width && height ? `${width}x${height}` : undefined,
              url: decodedSd,
              ext: 'mp4',
            }],
          });
        }
      }

      const audioMatch = html.match(/"audio_url":"([^"]+)"/);
      if (audioMatch?.[1]) {
        options.push({
          id: 'ig-audio',
          quality: 'Original Audio',
          format: 'm4a',
          kind: 'audio',
          url: decodeHtmlAndUnicode(audioMatch[1]),
        });
      }

      return {
        platform: 'instagram',
        title,
        author: authorMatch?.[1]?.trim(),
        caption,
        hashtags,
        thumbnail: thumbMatch?.[1] ? decodeHtmlAndUnicode(thumbMatch[1]) : undefined,
        options,
        mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
      };
    }

    return null;
  } catch {
    return null;
  }
}

async function tryThreadsEmbed(url: string): Promise<ExtractionResponse | null> {
  try {
    let targetUrl = url;
    if (/threads\.(?:net|com)\/share\//i.test(targetUrl)) {
      targetUrl = await resolveRedirectUrl(targetUrl);
    }

    const normalized = targetUrl
      .replace('threads.com', 'threads.net')
      .split('?')[0]
      .replace(/\/$/, '');

    const endpoints = [`${normalized}/embed`, normalized];
    const userAgents = [CRAWLER_UA, DESKTOP_UA];

    for (const endpoint of endpoints) {
      for (const ua of userAgents) {
        const res = await fetch(endpoint, {
          headers: {
            'User-Agent': ua,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });

        if (!res.ok) continue;
        const html = await res.text();

        const videoCandidates = [
          ...html.matchAll(/"video_versions":\[\{"type":\d+,"url":"([^"]+)"/g),
          ...html.matchAll(/"playable_url_quality_hd":"([^"]+)"/g),
          ...html.matchAll(/"playable_url":"([^"]+)"/g),
          ...html.matchAll(/"url":"(https:\\\/\\\/[^"]+\.mp4[^"]*)"/g),
        ];

        let primaryUrl = videoCandidates.length > 0 ? videoCandidates[0][1] : '';

        if (!primaryUrl) {
          const ogVideo =
            html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i);
          if (ogVideo?.[1]) {
            primaryUrl = ogVideo[1];
          }
        }

        if (!primaryUrl) continue;

        const decodedPrimaryUrl = decodeHtmlAndUnicode(primaryUrl);
        const thumbMatch =
          html.match(/"image_versions2":\{"candidates":\[\{"url":"([^"]+)"/) ||
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
        const captionMatch =
          html.match(/"caption":\{"text":"([^"]+)"/) ||
          html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
        const authorMatch = normalized.match(/threads\.net\/@([\w.]+)/i);

        const caption = captionMatch?.[1] ? decodeHtmlAndUnicode(captionMatch[1]) : '';
        const hashtags = extractHashtags(caption);

        return {
          platform: 'threads',
          title: buildCleanTitle(caption, 'Threads Video'),
          author: authorMatch?.[1] ? `@${authorMatch[1]}` : undefined,
          caption,
          hashtags,
          thumbnail: thumbMatch?.[1] ? decodeHtmlAndUnicode(thumbMatch[1]) : undefined,
          options: [
            {
              id: 'threads-hd',
              quality: 'HD Original',
              format: 'mp4',
              kind: 'video',
              url: decodedPrimaryUrl,
            },
          ],
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function tryFacebookDesktopAndJson(url: string): Promise<ExtractionResponse | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': DESKTOP_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-Mode': 'navigate',
      },
    });

    if (!res.ok) return null;
    const html = await res.text();

    // Extract dimensions from video JSON if available
    const dimMatch = html.match(/"video_versions":\[\{"type":\d+,"width":(\d+),"height":(\d+),/);
    const width = dimMatch?.[1] ? parseInt(dimMatch[1]) : undefined;
    const height = dimMatch?.[2] ? parseInt(dimMatch[2]) : undefined;

    const hdMatch = html.match(/"browser_native_hd_url":"([^"]+)"/);
    const sdMatch = html.match(/"browser_native_sd_url":"([^"]+)"/);

    const options: MediaOption[] = [];
    const mediaItems: MediaItem[] = [];

    if (hdMatch?.[1]) {
      const decodedHd = decodeHtmlAndUnicode(hdMatch[1]);
      options.push({
        id: 'fb-hd',
        quality: 'HD (1080p / 720p)',
        format: 'mp4',
        kind: 'video',
        url: decodedHd,
        width,
        height,
        resolution: width && height ? `${width}x${height}` : undefined,
      });
      mediaItems.push({
        type: 'video',
        url: decodedHd,
        thumbnail: undefined,
        width,
        height,
        formats: [{
          quality: 'HD (1080p / 720p)',
          resolution: width && height ? `${width}x${height}` : undefined,
          url: decodedHd,
          ext: 'mp4',
        }],
      });
    }

    if (sdMatch?.[1]) {
      const decodedSd = decodeHtmlAndUnicode(sdMatch[1]);
      options.push({
        id: 'fb-sd',
        quality: 'SD (Standard)',
        format: 'mp4',
        kind: 'video',
        url: decodedSd,
        width,
        height,
        resolution: width && height ? `${width}x${height}` : undefined,
      });
      if (decodedSd !== (hdMatch?.[1] ? decodeHtmlAndUnicode(hdMatch[1]) : '')) {
        mediaItems.push({
          type: 'video',
          url: decodedSd,
          thumbnail: undefined,
          width,
          height,
          formats: [{
            quality: 'SD (Standard)',
            resolution: width && height ? `${width}x${height}` : undefined,
            url: decodedSd,
            ext: 'mp4',
          }],
        });
      }
    }

    if (options.length === 0) return null;

    const titleMatch = html.match(/<title>(.*?)<\/title>/i);
    const ogDescMatch = html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
    );
    const ogImageMatch = html.match(
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
    );

    const decodedPageTitle = titleMatch?.[1]
      ? decodeHtmlAndUnicode(titleMatch[1]).replace(/\s*\|\s*Facebook.*$/i, '').trim()
      : '';
    const caption = ogDescMatch?.[1]
      ? decodeHtmlAndUnicode(ogDescMatch[1])
      : decodedPageTitle;

    const hashtags = extractHashtags(caption);
    const fallbackTitle =
      decodedPageTitle && decodedPageTitle.toLowerCase() !== 'facebook'
        ? decodedPageTitle
        : 'Facebook Video';
    const title = buildCleanTitle(caption, fallbackTitle);

    return {
      platform: 'facebook',
      title,
      caption,
      hashtags,
      thumbnail: ogImageMatch?.[1] ? decodeHtmlAndUnicode(ogImageMatch[1]) : undefined,
      options,
      mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    };
  } catch {
    return null;
  }
}

async function tryOpenGraphAndInlineJson(
  url: string,
  platform: 'instagram' | 'threads' | 'facebook'
): Promise<ExtractionResponse | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': CRAWLER_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!res.ok) return null;
    const html = await res.text();

    const ogVideo =
      html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/"contentUrl":"(https:[^"]+\.mp4[^"]*)"/i);

    if (!ogVideo?.[1]) return null;

    const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    const descMatch = html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
    );
    const imageMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);

    const caption = descMatch?.[1] ? decodeHtmlAndUnicode(descMatch[1]) : '';
    const rawOgTitle = titleMatch?.[1] ? decodeHtmlAndUnicode(titleMatch[1]) : '';
    const hashtags = extractHashtags(caption);

    return {
      platform,
      title: buildCleanTitle(caption || rawOgTitle, `${platform} Video`),
      caption,
      hashtags,
      thumbnail: imageMatch?.[1] ? decodeHtmlAndUnicode(imageMatch[1]) : undefined,
      options: [
        {
          id: `${platform}-og-hd`,
          quality: 'HD Original',
          format: 'mp4',
          kind: 'video',
          url: decodeHtmlAndUnicode(ogVideo[1]),
        },
      ],
    };
  } catch {
    return null;
  }
}

export async function extractLinkedInPost(url: string): Promise<ExtractionResponse | null> {
  try {
    let targetUrl = url;
    if (/lnkd\.in/i.test(targetUrl)) {
      targetUrl = await resolveRedirectUrl(targetUrl);
    }
    const cleanUrl = targetUrl.split('?')[0];
    const res = await fetch(cleanUrl, {
      headers: {
        'User-Agent': DESKTOP_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
    });

    if (!res.ok) return null;
    const html = await res.text();

    // Extract dimensions from video sources if available
    const dimMatch = html.match(/"width":(\d+),"height":(\d+)/);
    const width = dimMatch?.[1] ? parseInt(dimMatch[1]) : undefined;
    const height = dimMatch?.[2] ? parseInt(dimMatch[2]) : undefined;

    const sourcesMatch = html.match(/data-sources=["'](\[[^\]]+\])["']/i);
    const options: MediaOption[] = [];
    const mediaItems: MediaItem[] = [];

    if (sourcesMatch?.[1]) {
      const decodedJson = decodeHtmlAndUnicode(sourcesMatch[1]);
      const sources = JSON.parse(decodedJson) as Array<{
        src?: string;
        type?: string;
        'data-bitrate'?: number;
        width?: number;
        height?: number;
      }>;

      const mp4Sources = sources
        .filter((s) => s.src && (!s.type || s.type.includes('mp4')))
        .sort((a, b) => (b['data-bitrate'] || 0) - (a['data-bitrate'] || 0));

      mp4Sources.forEach((srcItem, idx) => {
        if (srcItem.src) {
          const itemWidth = srcItem.width || width;
          const itemHeight = srcItem.height || height;
          options.push({
            id: `li-mp4-${idx}`,
            quality: idx === 0 ? 'HD Original' : 'SD Standard',
            format: 'mp4',
            kind: 'video',
            url: decodeHtmlAndUnicode(srcItem.src),
            width: itemWidth,
            height: itemHeight,
            resolution: itemWidth && itemHeight ? `${itemWidth}x${itemHeight}` : undefined,
          });
          mediaItems.push({
            type: 'video',
            url: decodeHtmlAndUnicode(srcItem.src),
            thumbnail: undefined,
            width: itemWidth,
            height: itemHeight,
            formats: [{
              quality: idx === 0 ? 'HD Original' : 'SD Standard',
              resolution: itemWidth && itemHeight ? `${itemWidth}x${itemHeight}` : undefined,
              url: decodeHtmlAndUnicode(srcItem.src),
              ext: 'mp4',
            }],
          });
        }
      });
      // Single-video post: collapse quality variants into one preview item
      if (options.length > 0) {
        const first = options[0];
        mediaItems.length = 0;
        mediaItems.push({
          type: 'video',
          url: first.url,
          width: first.width,
          height: first.height,
          formats: options.map((o) => ({
            quality: o.quality,
            resolution: o.resolution,
            url: o.url,
            ext: 'mp4',
          })),
        });
      }
    }

    if (options.length === 0) {
      const ogVideo =
        html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url)?["']/i);
      if (ogVideo?.[1]) {
        const videoUrl = decodeHtmlAndUnicode(ogVideo[1]);
        options.push({
          id: 'li-mp4-0',
          quality: 'HD Original',
          format: 'mp4',
          kind: 'video',
          url: videoUrl,
          width,
          height,
          resolution: width && height ? `${width}x${height}` : undefined,
        });
        mediaItems.push({
          type: 'video',
          url: videoUrl,
          width,
          height,
          formats: [{
            quality: 'HD Original',
            resolution: width && height ? `${width}x${height}` : undefined,
            url: videoUrl,
            ext: 'mp4',
          }],
        });
      }
    }

    if (options.length === 0) {
      const directLicdn = html.match(/https:\/\/dms\.licdn\.com\/playlist\/[^"'\s<>]+\.mp4[^"'\s<>]*/i);
      if (directLicdn?.[0]) {
        options.push({
          id: 'li-mp4-0',
          quality: 'HD Original',
          format: 'mp4',
          kind: 'video',
          url: decodeHtmlAndUnicode(directLicdn[0]),
          width,
          height,
          resolution: width && height ? `${width}x${height}` : undefined,
        });
        mediaItems.push({
          type: 'video',
          url: decodeHtmlAndUnicode(directLicdn[0]),
          thumbnail: undefined,
          width,
          height,
          formats: [{
            quality: 'HD Original',
            resolution: width && height ? `${width}x${height}` : undefined,
            url: decodeHtmlAndUnicode(directLicdn[0]),
            ext: 'mp4',
          }],
        });
      }
    }

    if (options.length === 0) return null;

    const titleMeta =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<title>([^<]+)<\/title>/i);
    const descMeta = html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
    );
    const thumbMeta = html.match(
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
    );

    const caption = descMeta?.[1]
      ? decodeHtmlAndUnicode(descMeta[1])
      : titleMeta?.[1]
        ? decodeHtmlAndUnicode(titleMeta[1])
        : '';
    const title = buildCleanTitle(caption, 'LinkedIn Video');

    return {
      platform: 'linkedin',
      title,
      caption,
      hashtags: extractHashtags(caption),
      thumbnail: thumbMeta?.[1] ? decodeHtmlAndUnicode(thumbMeta[1]) : undefined,
      options,
      mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    };
  } catch {
    return null;
  }
}

function buildCleanTitle(caption: string, fallback: string): string {
  const cleaned = caption.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.toLowerCase() === 'facebook') {
    return fallback;
  }
  return cleaned.length > 85 ? `${cleaned.slice(0, 82)}...` : cleaned;
}

export function extractHashtags(text: string): string[] {
  if (!text) return [];
  const decoded = decodeHtmlAndUnicode(text);
  const matches = decoded.match(/(?:^|\s)(#[\p{L}\p{N}_]+)/gu) || [];
  const cleaned = matches.map((tag) => tag.trim());
  return Array.from(new Set(cleaned));
}

function stripHtmlTags(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
}

/**
 * Fully decodes JSON unicode escapes (\uXXXX) and HTML hex/decimal/named entities
 * so Bengali, Arabic, emojis, and punctuation render natively.
 */
export function decodeHtmlAndUnicode(raw: string): string {
  if (!raw) return '';

  return raw
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\\//g, '/')
    .replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isNaN(code) ? _ : String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isNaN(code) ? _ : String.fromCodePoint(code);
    })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}