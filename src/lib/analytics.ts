declare global {
  interface Window {
    gtag: (...args: unknown[]) => void;
    dataLayer: unknown[];
  }
}

export function trackEvent(eventName: string, params?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;

  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, params);
    }
    if (Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: eventName, ...params });
    }
  } catch {
    // Silently ignore analytics errors
  }
}

export const AnalyticsEvents = {
  platformSelect: (platform: string) => trackEvent('platform_select', { platform }),
  pasteAndGrab: (method: 'clipboard' | 'manual_paste') => trackEvent('paste_and_grab', { method }),
  batchQueueSubmit: (count: number) => trackEvent('batch_queue_submit', { count }),
  extractSuccess: (platform: string, resolvedTier: string, latencyMs: number) =>
    trackEvent('extract_success', { platform, resolved_tier: resolvedTier, latency_ms: latencyMs }),
  extractError: (platform: string, requestId: string, error: string) =>
    trackEvent('extract_error', { platform, request_id: requestId, error }),
  mediaDownload: (platform: string, mediaType: string, resolution?: string) =>
    trackEvent('media_download', { platform, media_type: mediaType, resolution }),
  audioExtract: (platform: string) => trackEvent('audio_extract', { platform }),
} as const;