import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardPaste,
  Download,
  FileText,
  Film,
  Globe,
  Hash,
  Layers,
  Link2,
  Loader2,
  Moon,
  Music,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  BatchQueueItem,
  ExtractionResponse,
  LocalUsageStats,
  MediaItem,
  MediaOption,
  SupportedPlatform,
} from './types/media';
import {
  detectPlatform,
  extractSharedUrlFromParams,
  parseBatchInput,
  ParsedUrlResult,
} from './lib/urlDetector';
import {
  clearHistory,
  getHistory,
  getLocalUsageStats,
  getSavedTheme,
  HistoryEntry,
  removeHistoryEntry,
  saveDownloadRecord,
  saveThemePreference,
} from './lib/storage';
import {
  copyTextToClipboard,
  downloadBlob,
  extractAudioFromVideo,
  extractAudioFromVideoM4A,
  readClipboardText,
  triggerStreamDownload,
  type AudioExtractionProgress,
} from './lib/downloader';
import { trackEvent, AnalyticsEvents } from './lib/analytics';
import { BrandLogo, PlatformLogo } from './components/PlatformLogos';
import DownloadLogPage from './components/DownloadLogPage';
import GrabmasterDashboard from './components/GrabmasterDashboard';
import GrabmasterLogsPage from './components/GrabmasterLogsPage';
import LegalPages from './components/LegalPages';

const SHADOW_SM =
  'shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]';

const SHADOW_MD =
  'shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),_0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)]';

const SHADOW_LG =
  'shadow-[0_2.8px_2.2px_rgba(0,_0,_0,_0.034),_0_6.7px_5.3px_rgba(0,_0,_0,_0.048),_0_12.5px_10px_rgba(0,_0,_0,_0.06),_0_22.3px_17.9px_rgba(0,_0,_0,_0.072),_0_41.8px_33.4px_rgba(0,_0,_0,_0.086),_0_100px_80px_rgba(0,_0,_0,_0.12)]';

const PLATFORM_LABELS: Record<SupportedPlatform, string> = {
  facebook: 'Facebook',
  x: 'X (Twitter)',
  instagram: 'Instagram',
  threads: 'Threads',
  linkedin: 'LinkedIn',
  vimeo: 'Vimeo',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  unknown: 'Link',
};

type ActivePlatform = Exclude<SupportedPlatform, 'unknown' | 'vimeo'>;

const PLATFORM_CARDS: Array<{
  id: ActivePlatform;
  shortLabel: string;
}> = [
  { id: 'facebook', shortLabel: 'Facebook' },
  { id: 'instagram', shortLabel: 'Instagram' },
  { id: 'threads', shortLabel: 'Threads' },
  { id: 'x', shortLabel: 'X' },
  { id: 'linkedin', shortLabel: 'LinkedIn' },
  { id: 'tiktok', shortLabel: 'TikTok' },
  { id: 'youtube', shortLabel: 'YouTube' },
];

const PLATFORM_PLACEHOLDERS: Record<ActivePlatform, string> = {
  facebook: 'https://www.facebook.com/reel/...',
  instagram: 'https://www.instagram.com/reel/...',
  threads: 'https://www.threads.com/@user/post/...',
  x: 'https://x.com/user/status/...',
  linkedin: 'https://www.linkedin.com/posts/...',
  tiktok: 'https://www.tiktok.com/@user/video/...',
  youtube: 'https://www.youtube.com/watch?v=...',
};

const DEFAULT_PLACEHOLDER =
  'Paste your link here';

const FAQ_ITEMS = [
  {
    question: 'Which platforms and formats does Graborix support?',
    answer:
      'Graborix downloads HD MP4 videos from public posts on Facebook, Instagram, Threads, X (Twitter), LinkedIn, TikTok, and YouTube (including Shorts). You can also extract audio tracks (M4A/WAV) and copy post captions and hashtags when available.',
  },
  {
    question: 'Where are my downloaded files and history stored?',
    answer:
      "Videos and audio files save straight to your device's Downloads folder, while your link history is kept privately inside your browser storage.",
  },
  {
    question: 'Why can I not download from a private group or friends-only post?',
    answer:
      'Graborix never asks for your social media login or cookies, so it only accesses publicly shared posts and reels.',
  },
  {
    question: 'Can I send links directly from social apps without copying and pasting?',
    answer:
      'Yes. Once you install Graborix from your browser, it appears in your system Share sheet so you can send links straight from social apps in one tap.',
  },
  {
    question: 'How do I copy a video link from each platform?',
    answer:
      'Open any public post on Facebook, Instagram, Threads, X (Twitter), LinkedIn, TikTok, or YouTube, tap the Share or three-dot menu icon, and choose Copy link. Then paste it into Graborix or tap Paste & Grab.',
  },
];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type LegalRoute = 'how-to' | 'terms' | 'privacy' | 'dmca' | 'about' | 'contact';
type GrabmasterRoute = 'grabmaster' | 'grabmaster-logs';
type Route = 'home' | 'log' | GrabmasterRoute | LegalRoute;

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => getSavedTheme());
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [route, setRoute] = useState<Route>(() => {
    const path = window.location.pathname;
    if (path === '/grabmaster') return 'grabmaster';
    if (path === '/grabmaster/logs') return 'grabmaster-logs';
    if (path.startsWith('/log')) return 'log';
    if (path.startsWith('/how-to')) return 'how-to';
    if (path.startsWith('/terms')) return 'terms';
    if (path.startsWith('/privacy')) return 'privacy';
    if (path.startsWith('/dmca')) return 'dmca';
    if (path.startsWith('/about')) return 'about';
    if (path.startsWith('/contact')) return 'contact';
    return 'home';
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const [activePlatformHint, setActivePlatformHint] = useState<ActivePlatform | 'unknown'>(
    'unknown'
  );

  const [inputUrl, setInputUrl] = useState('');
  const [parsed, setParsed] = useState<ParsedUrlResult>({
    isValid: false,
    platform: 'unknown',
    normalizedUrl: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractionResponse | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  const [batchText, setBatchText] = useState('');
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);

  const [copiedField, setCopiedField] = useState<'caption' | 'hashtags' | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [stats, setStats] = useState<LocalUsageStats>({
    totalDownloads: 0,
    byPlatform: {},
    lastActiveAt: null,
  });

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [globalDownloads, setGlobalDownloads] = useState(0);
  const [lastRequestId, setLastRequestId] = useState<string | null>(null);

  const [pasteHint, setPasteHint] = useState(false);
  const [audioExtracting, setAudioExtracting] = useState<{ optionId: string; progress: AudioExtractionProgress } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      if (path === '/grabmaster') {
        setRoute('grabmaster');
      } else if (path.startsWith('/log')) {
        setRoute('log');
      } else {
        setRoute('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    setHistory(getHistory());
    setStats(getLocalUsageStats());

    fetch('/api/stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.totalDownloads === 'number') {
          setGlobalDownloads(data.totalDownloads);
        }
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const sharedUrl = extractSharedUrlFromParams(params);
    if (sharedUrl) {
      const parsedShared = detectPlatform(sharedUrl);
      setInputUrl(sharedUrl);
      setParsed(parsedShared);
      window.history.replaceState({}, '', window.location.pathname);
      if (parsedShared.isValid) {
        void runSingleExtraction(parsedShared.normalizedUrl, parsedShared.platform);
      }
    }
  }, []);

  const navigate = (next: Route) => {
    const pathMap: Record<Route, string> = {
      home: '/',
      log: '/log',
      grabmaster: '/grabmaster',
      'grabmaster-logs': '/grabmaster/logs',
      'how-to': '/how-to',
      terms: '/terms',
      privacy: '/privacy',
      dmca: '/dmca',
      about: '/about',
      contact: '/contact',
    };
    window.history.pushState({}, '', pathMap[next]);
    setRoute(next);
    window.scrollTo(0, 0);
  };

  const refreshLocalTracking = () => {
    setHistory(getHistory());
    setStats(getLocalUsageStats());
  };

  const handleSingleInputChange = (value: string) => {
    setInputUrl(value);
    setError(null);
    setParsed(detectPlatform(value));
  };

  const runSingleExtraction = async (targetUrl: string, platform: SupportedPlatform) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setThumbFailed(false);
    setLastRequestId(null);

    const extractionStart = Date.now();
    AnalyticsEvents.platformSelect(platform);

    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, platform }),
      });

      const data = await response.json();
      if (!response.ok) {
        if (data.requestId) setLastRequestId(data.requestId);
        const errorMsg = data.error || 'Unable to extract media from this link.';
        AnalyticsEvents.extractError(platform, data.requestId || 'unknown', errorMsg);
        throw new Error(errorMsg);
      }

      if (data.requestId) setLastRequestId(data.requestId);
      const latencyMs = Date.now() - extractionStart;
      AnalyticsEvents.extractSuccess(platform, data.resolvedTier || 'edge', latencyMs);
      setResult(data as ExtractionResponse);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Extraction failed. Confirm the post is public.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed.isValid) {
      setError('Paste a valid public link from Facebook, Instagram, Threads, X, or LinkedIn.');
      return;
    }
    await runSingleExtraction(parsed.normalizedUrl, parsed.platform);
  };

  const handleQuickPaste = async () => {
    setPasteHint(false);
    setError(null);

    try {
      const clipText = await readClipboardText();
      if (!clipText.trim()) {
        setError('Clipboard is empty. Copy a video link first.');
        return;
      }

      if (mode === 'single') {
        const nextParsed = detectPlatform(clipText);
        setInputUrl(clipText.trim());
        setParsed(nextParsed);

        if (nextParsed.isValid) {
          AnalyticsEvents.pasteAndGrab('clipboard');
          await runSingleExtraction(nextParsed.normalizedUrl, nextParsed.platform);
        } else {
          setPasteHint(true);
          inputRef.current?.focus();
        }
      } else {
        setBatchText((prev) =>
          prev.trim() ? `${prev.trim()}\n${clipText.trim()}` : clipText.trim()
        );
      }
    } catch {
      setPasteHint(true);
      inputRef.current?.focus();
    }
  };

  const handleInputPaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedText = e.clipboardData.getData('text').trim();
    if (!pastedText) return;

    const nextParsed = detectPlatform(pastedText);
    setInputUrl(pastedText);
    setParsed(nextParsed);
    setError(null);
    setPasteHint(false);

    if (nextParsed.isValid) {
      e.preventDefault();
      AnalyticsEvents.pasteAndGrab('clipboard');
      await runSingleExtraction(nextParsed.normalizedUrl, nextParsed.platform);
    } else {
      setPasteHint(true);
    }
  };

  const handleAudioExtract = async (
    option: MediaOption,
    meta: { url: string; platform: SupportedPlatform; title: string }
  ) => {
    const optionId = option.id;
    setAudioExtracting({ optionId, progress: { stage: 'fetching', progress: 0.1 } });

    try {
      const format = option.format === 'm4a' ? 'm4a' : 'wav';
      let result;

      if (format === 'm4a') {
        result = await extractAudioFromVideoM4A(option.url, meta.title, (progress) => {
          setAudioExtracting((prev) => (prev ? { ...prev, progress } : null));
        });
      } else {
        result = await extractAudioFromVideo(option.url, meta.title, (progress) => {
          setAudioExtracting((prev) => (prev ? { ...prev, progress } : null));
        });
      }

      downloadBlob(result.blob, result.filename);
      saveDownloadRecord({
        url: meta.url,
        platform: meta.platform,
        title: meta.title,
        format: result.format,
      });
      refreshLocalTracking();
      void bumpGlobalCounter();
      AnalyticsEvents.audioExtract(meta.platform);
    } catch (err) {
      console.error('Audio extraction failed:', err);
    } finally {
      setAudioExtracting(null);
    }
  };

  const bumpGlobalCounter = async () => {
    try {
      const res = await fetch('/api/stats', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.totalDownloads === 'number') {
          setGlobalDownloads(data.totalDownloads);
        }
      }
    } catch {
      // Ignore counter errors
    }
  };

  const handleOptionDownload = (
    option: MediaOption,
    meta: { url: string; platform: SupportedPlatform; title: string }
  ) => {
    triggerStreamDownload(option.url, meta.title, option.format);
    saveDownloadRecord({
      url: meta.url,
      platform: meta.platform,
      title: meta.title,
      format: option.format,
    });
    refreshLocalTracking();
    void bumpGlobalCounter();
    AnalyticsEvents.mediaDownload(meta.platform, option.kind, option.resolution);
  };

  const handleCopyMeta = async (type: 'caption' | 'hashtags', text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedField(type);
      setTimeout(() => setCopiedField(null), 1800);
    }
  };

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  const handleOpenFromLog = (url: string, platform: SupportedPlatform) => {
    navigate('home');
    setMode('single');
    handleSingleInputChange(url);
    void runSingleExtraction(url, platform);
  };

  const handleStartBatch = async () => {
    const { items } = parseBatchInput(batchText);
    if (items.length === 0) {
      setError('Add at least one valid public video link to start the queue.');
      return;
    }

    AnalyticsEvents.batchQueueSubmit(items.length);

    setError(null);
    setBatchQueue(items);
    setBatchRunning(true);

    for (let i = 0; i < items.length; i += 1) {
      const current = items[i];
      setBatchQueue((prev) =>
        prev.map((entry) =>
          entry.id === current.id ? { ...entry, status: 'extracting' } : entry
        )
      );

      try {
        const res = await fetch('/api/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: current.normalizedUrl,
            platform: current.platform,
          }),
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Extraction failed');
        }

        setBatchQueue((prev) =>
          prev.map((entry) =>
            entry.id === current.id
              ? { ...entry, status: 'ready', result: data as ExtractionResponse }
              : entry
          )
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Stream unavailable';
        setBatchQueue((prev) =>
          prev.map((entry) =>
            entry.id === current.id ? { ...entry, status: 'error', error: msg } : entry
          )
        );
      }
    }

    setBatchRunning(false);
  };

  const videoOptions = result?.options.filter((o) => o.kind === 'video') || [];
  const audioOptions = result?.options.filter((o) => o.kind === 'audio') || [];

  const legalRoutes: LegalRoute[] = ['how-to', 'terms', 'privacy', 'dmca', 'about', 'contact'];

  if (route === 'log') {
    return <DownloadLogPage onBack={() => navigate('home')} onOpen={handleOpenFromLog} />;
  }

  if (route === 'grabmaster') {
    return <GrabmasterDashboard onBack={() => navigate('home')} onNavigate={navigate as (path: string) => void} />;
  }

  if (route === 'grabmaster-logs') {
    return <GrabmasterLogsPage onBack={() => navigate('grabmaster')} />;
  }

  if (legalRoutes.includes(route as LegalRoute)) {
    return (
      <LegalPages
        currentPage={route as LegalRoute}
        onBack={() => navigate('home')}
        onNavigate={(page) => navigate(page)}
      />
    );
  }

  const recentItems = recentExpanded ? history.slice(0, 5) : history.slice(0, 1);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Shared Top Navigation Bar */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(21, 26, 36, 0.86)',
        }}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <BrandLogo className="h-8 w-8"/>
            <div className="flex items-baseline gap-1.5">
              <span className="font-bold text-base tracking-tight">Graborix</span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                by Orixin Labs
              </span>
            </div>
          </button>

          <div className="ml-auto flex items-center gap-4 md:gap-6">
            <nav className="hidden sm:flex items-center gap-4 md:gap-6 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => navigate('home')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                Tool
              </button>
              <button
                type="button"
                onClick={() => navigate('log')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                Download Log
              </button>
              <button
                type="button"
                onClick={() => navigate('grabmaster')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                Ops Dashboard
              </button>
              <button
                type="button"
                onClick={() => navigate('how-to')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                How to Use
              </button>
              <button
                type="button"
                onClick={() => navigate('terms')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                Terms of Use
              </button>
              <button
                type="button"
                onClick={() => navigate('privacy')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => navigate('dmca')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                DMCA Policy
              </button>
              <button
                type="button"
                onClick={() => navigate('about')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                About
              </button>
              <button
                type="button"
                onClick={() => navigate('contact')}
                className="hover:opacity-75 transition-opacity cursor-pointer"
              >
                Contact
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle color theme"
              className={`h-9 w-9 rounded-lg flex items-center justify-center cursor-pointer border-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/35 transition-colors ${SHADOW_SM}`}
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
              }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4"/> : <Moon className="w-4 h-4"/>}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero & Elevated Extractor Workspace */}
        <section
          id="tool"
          className="max-w-4xl mx-auto px-4 sm:px-6 pt-3 sm:pt-5 md:pt-8 pb-8 space-y-4"
        >
          <div className="text-center space-y-3 max-w-2xl mx-auto">
            <h1 className="text-[22px] sm:text-2xl md:text-3xl font-bold tracking-tight leading-tight sm:whitespace-nowrap">
              <span className="text-primary" style={{ color: 'var(--accent-primary)' }}>Download Videos</span>
              <br className="sm:hidden" />{" "}
              <span>Across Social Media</span>
            </h1>

            <p
              className="text-xs sm:text-sm md:text-base text-muted-foreground max-w-xl mx-auto"
              style={{ color: 'var(--text-secondary)' }}
            >
              Paste any public link from Facebook, Instagram, Threads, X, or LinkedIn to save HD videos fast.
            </p>

            <div className="pt-1">
              <span
                className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-medium ${SHADOW_SM}`}
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-ink)',
                }}
              >
                <ShieldCheck className="w-3.5 h-3.5"/>
                <span>100% Free Forever · No Ads · No Sign-Up</span>
              </span>
            </div>
          </div>

          {/* Primary Elevated Extraction Console Card */}
          <div className="max-w-2xl mx-auto space-y-3">
            <div
              className={`rounded-2xl p-5 sm:p-6 space-y-4 ${SHADOW_LG}`}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              {/* Mode Tabs & Quick Paste */}
              <div className="flex items-center justify-between gap-1.5 sm:gap-2 flex-nowrap w-full">
                <div
                  className="inline-flex items-center rounded-xl p-0.5 sm:p-1 border shrink-0"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-well)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMode('single');
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs md:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      mode === 'single' ? SHADOW_SM : ''
                    }`}
                    style={{
                      backgroundColor: mode === 'single' ? 'var(--bg-surface)' : 'transparent',
                      color: mode === 'single' ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    <Link2 className="w-3.5 h-3.5 sm:w-4 sm:h-4"/>
                    <span>Single Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('batch');
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs md:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      mode === 'batch' ? SHADOW_SM : ''
                    }`}
                    style={{
                      backgroundColor: mode === 'batch' ? 'var(--bg-surface)' : 'transparent',
                      color: mode === 'batch' ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4"/>
                    <span>Batch Queue</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleQuickPaste}
                  disabled={loading || batchRunning}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs md:text-sm font-semibold whitespace-nowrap transition-opacity cursor-pointer disabled:opacity-50 ${SHADOW_SM}`}
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--accent-ink)',
                  }}
                >
                  <ClipboardPaste className="w-3.5 h-3.5 sm:w-4 sm:h-4"/>
                  <span>{mode === 'single' ? 'Paste & Grab' : 'Paste Link'}</span>
                </button>
              </div>

              {/* Recessed Input Well */}
              {mode === 'single' ? (
                <form onSubmit={handleSingleSubmit} className="space-y-3">
                  <div
                    className="rounded-xl border border-dashed p-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 transition-colors"
                    style={{
                      borderColor:
                        parsed.platform !== 'unknown'
                          ? 'var(--accent-primary)'
                          : 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-well)',
                    }}
                  >
                    <div className="relative flex-1 flex flex-col items-stretch">
                      <input
                        ref={inputRef}
                        type="text"
                        value={inputUrl}
                        onChange={(e) => handleSingleInputChange(e.target.value)}
                        onPaste={handleInputPaste}
                        placeholder={
                          activePlatformHint !== 'unknown'
                            ? PLATFORM_PLACEHOLDERS[activePlatformHint]
                            : DEFAULT_PLACEHOLDER
                        }
                        aria-label="Media post URL"
                        className={`w-full bg-transparent px-3 py-2.5 ${
                          inputUrl.trim().length > 0 ? 'pr-24 sm:pr-28' : 'pr-3'
                        } text-sm font-mono-tech focus:outline-none`}
                        style={{
                          color: 'var(--text-primary)',
                          WebkitMaskImage:
                            inputUrl.trim().length > 0
                              ? 'linear-gradient(to right, #000 calc(100% - 26px), transparent 100%)'
                              : undefined,
                          maskImage:
                            inputUrl.trim().length > 0
                              ? 'linear-gradient(to right, #000 calc(100% - 26px), transparent 100%)'
                              : undefined,
                        }}
                      />

                      {inputUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setInputUrl('');
                            setParsed({ isValid: false, platform: 'unknown', normalizedUrl: '' });
                            setResult(null);
                            setError(null);
                          }}
                          aria-label="Clear link"
                          className="absolute right-20 top-2.5 p-1 rounded-md hover:opacity-75 cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <X className="w-4 h-4"/>
                        </button>
                      )}

                      {parsed.platform !== 'unknown' && (
                        <span
                          className="absolute right-2 top-2.5 px-2 py-0.5 rounded-md text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-ink)',
                          }}
                        >
                          {PLATFORM_LABELS[parsed.platform]}
                        </span>
                      )}
                    </div>

                    {pasteHint && (
                      <p className="text-[11px] text-center text-muted-foreground mt-1.5 w-full" style={{ color: 'var(--text-muted)' }}>
                        Tap &lsquo;Paste&rsquo; from your keyboard above to auto-grab
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={loading || !inputUrl.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition-opacity cursor-pointer disabled:opacity-40"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin"/>
                          <span>Fetching</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4"/>
                          <span>Grab Media</span>
                        </>
                      )}
                    </button>

                    <p className="text-center text-[11px] text-muted-foreground mt-2 w-full" style={{ color: 'var(--text-muted)' }}>
                      Download only content you own or have permission to use for personal, non-commercial purposes.
                    </p>
                  </div>
                </form>
              ) : (
                <div
                  className="rounded-xl border border-dashed p-3 space-y-3"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-well)',
                  }}
                >
                  <textarea
                    rows={4}
                    value={batchText}
                    onChange={(e) => setBatchText(e.target.value)}
                    placeholder="Paste up to 15 links (one per line)..."
                    aria-label="Batch video links"
                    className="w-full bg-transparent text-xs sm:text-sm font-mono-tech leading-relaxed focus:outline-none resize-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  <div
                    className="pt-2.5 border-t flex flex-wrap items-center justify-between gap-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <span className="text-xs font-mono-tech" style={{ color: 'var(--text-muted)' }}>
                      {parseBatchInput(batchText).items.length} / 15 valid links detected
                    </span>
                    <button
                      type="button"
                      disabled={batchRunning || parseBatchInput(batchText).items.length === 0}
                      onClick={handleStartBatch}
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      {batchRunning ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin"/>
                          <span>Processing</span>
                        </>
                      ) : (
                        <span>Process Queue</span>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm"
                  style={{
                    borderColor: 'rgba(220, 38, 38, 0.25)',
                    backgroundColor: 'rgba(220, 38, 38, 0.08)',
                    color: theme === 'light' ? '#b91c1c' : '#fca5a5',
                  }}
                >
                  <AlertCircle className="w-4 h-4 shrink-0"/>
                  <span>{error}</span>
                  {lastRequestId && (
                    <span className="font-mono-tech text-[10px] ml-auto px-2 py-0.5 rounded"
                      style={{ backgroundColor: 'rgba(255,255,255,0.2)', color: 'inherit' }}
                    >
                      {lastRequestId}
                    </span>
                  )}
                </div>
              )}
            </div>

            <p className="mt-2.5 text-center text-xs sm:text-sm text-slate-500 leading-relaxed">
              <span className="block">Media streams directly from source CDNs to your device.</span>
              <span className="block">Your download log stays only in your browser.</span>
            </p>
          </div>

          {/* Single Extraction Result Panel */}
          {mode === 'single' && result && (
            <div
              className={`max-w-2xl mx-auto rounded-2xl p-5 sm:p-6 space-y-5 ${SHADOW_MD}`}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              {/* Media Items Carousel Grid (for multi-item posts) */}
              {(result.mediaItems && result.mediaItems.length > 0) && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {result.mediaItems.length} item{result.mediaItems.length > 1 ? 's' : ''} in this post
                  </h3>
                  <div
                    className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {result.mediaItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border overflow-hidden flex flex-col"
                        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-well)' }}
                      >
                        <div className="relative aspect-video overflow-hidden">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              {item.type === 'video' ? (
                                <Film className="w-7 h-7" color="var(--text-muted)" />
                              ) : (
                                <FileText className="w-7 h-7" color="var(--text-muted)" />
                              )}
                            </div>
                          )}
                          <span
                            className="absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-semibold"
                            style={{
                              backgroundColor: item.type === 'video' ? 'rgba(14, 165, 233, 0.9)' : 'rgba(34, 197, 94, 0.9)',
                              color: 'white',
                            }}
                          >
                            {item.type === 'video' ? 'Video' : 'Image'}
                          </span>
                        </div>
                        <div className="p-3 space-y-2">
                          {item.width && item.height && (
                            <span className="font-mono-tech text-xs px-2 py-0.5 rounded inline-block"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
                            >
                              {item.width}x{item.height}
                            </span>
                          )}
                          {item.formats && item.formats.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {item.formats.map((fmt, fmtIdx) => (
                                <button
                                  key={fmtIdx}
                                  type="button"
                                  onClick={() =>
                                    handleOptionDownload(
                                      {
                                        id: `${idx}-${fmtIdx}`,
                                        quality: fmt.quality,
                                        format: (fmt.ext === 'm4a' ? 'm4a' : 'mp4') as 'mp4' | 'm4a' | 'mp3',
                                        kind: fmt.ext === 'm4a' ? 'audio' : 'video',
                                        url: fmt.url,
                                        resolution: fmt.resolution,
                                        width: item.width,
                                        height: item.height,
                                      },
                                      {
                                        url: parsed.normalizedUrl,
                                        platform: result.platform,
                                        title: result.title,
                                      }
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity hover:opacity-85"
                                  style={{
                                    backgroundColor: fmt.ext === 'm4a' ? 'var(--bg-well)' : 'var(--accent-primary)',
                                    color: fmt.ext === 'm4a' ? 'var(--text-primary)' : 'white',
                                  }}
                                >
                                  {fmt.ext === 'm4a' ? (
                                    <Music className="w-3.5 h-3.5" color="var(--accent-primary)" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                  <span>{fmt.quality}</span>
                                  {fmt.resolution && (
                                    <span className="font-mono-tech text-[10px] px-1.5 py-0.5 rounded"
                                      style={{
                                        backgroundColor: fmt.ext === 'm4a' ? 'var(--accent-soft)' : 'rgba(255,255,255,0.2)',
                                        color: fmt.ext === 'm4a' ? 'var(--accent-ink)' : 'white',
                                      }}
                                    >
                                      {fmt.resolution}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                          {item.type === 'video' && item.url && !item.formats?.length && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOptionDownload(
                                  {
                                    id: `item-${idx}`,
                                    quality: 'Original',
                                    format: 'mp4',
                                    kind: 'video',
                                    url: item.url,
                                    width: item.width,
                                    height: item.height,
                                  },
                                  {
                                    url: parsed.normalizedUrl,
                                    platform: result.platform,
                                    title: result.title,
                                  }
                                )
                              }
                              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--accent-primary)' }}
                            >
                              <Download className="w-4 h-4" />
                              <span>Download Video</span>
                              {item.width && item.height && (
                                <span className="font-mono-tech text-xs bg-white/20 px-2 py-0.5 rounded">
                                  {item.width}x{item.height}
                                </span>
                              )}
                            </button>
                          )}
                          {item.type === 'image' && item.url && (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer"
                              style={{ backgroundColor: 'var(--bg-well)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                            >
                              <ArrowDownToLine className="w-4 h-4" />
                              <span>Save Image</span>
                              {item.width && item.height && (
                                <span className="font-mono-tech text-xs px-2 py-0.5 rounded"
                                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
                                >
                                  {item.width}x{item.height}
                                </span>
                              )}
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-5">
                <div
                  className="relative sm:w-56 aspect-video rounded-xl border overflow-hidden shrink-0"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-well)',
                  }}
                >
                  {result.thumbnail && !thumbFailed ? (
                    <>
                      <img
                        src={result.thumbnail}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-60"
                      />
                      <img
                        src={result.thumbnail}
                        alt={result.title}
                        referrerPolicy="no-referrer"
                        onError={() => setThumbFailed(true)}
                        className="relative w-full h-full object-contain"
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Film className="w-7 h-7" color="var(--text-muted)" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className="px-2.5 py-0.5 rounded-full font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      {PLATFORM_LABELS[result.platform]}
                    </span>
                    {result.author && (
                      <span className="font-mono-tech" style={{ color: 'var(--text-muted)' }}>
                        {result.author}
                      </span>
                    )}
                  </div>

                  <h2 className="text-base sm:text-lg font-bold leading-snug">{result.title}</h2>

                  {result.caption && result.caption !== result.title && (
                    <p
                      className="text-xs sm:text-sm line-clamp-3 leading-relaxed whitespace-pre-line"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {result.caption}
                    </p>
                  )}

                  {(result.caption || result.hashtags.length > 0) && (
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-1">
                      {result.caption && (
                        <button
                          type="button"
                          onClick={() => handleCopyMeta('caption', result.caption || '')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity hover:opacity-80 ${SHADOW_SM}`}
                          style={{ backgroundColor: 'var(--bg-well)' }}
                        >
                          {copiedField === 'caption' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <FileText className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedField === 'caption' ? 'Copied' : 'Copy caption'}</span>
                        </button>
                      )}

                      {result.hashtags.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleCopyMeta('hashtags', result.hashtags.join(' '))}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity hover:opacity-80 ${SHADOW_SM}`}
                          style={{ backgroundColor: 'var(--bg-well)' }}
                        >
                          {copiedField === 'hashtags' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Hash className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedField === 'hashtags'
                              ? 'Copied'
                              : `Copy ${result.hashtags.length} hashtags`}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div
                className={`pt-4 border-t space-y-3 ${SHADOW_SM}`}
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-well)', borderRadius: '0 0 1rem 1rem' }}
              >
                {/* Video Options with Resolution Badges & Audio Extraction */}
                {videoOptions.map((opt) => (
                  <div key={opt.id} className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleOptionDownload(opt, {
                            url: parsed.normalizedUrl,
                            platform: result.platform,
                            title: result.title,
                          })
                        }
                        className="flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold text-white transition-opacity cursor-pointer hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent-primary)' }}
                      >
                        <span className="flex items-center gap-2">
                          <Download className="w-4 h-4" />
                          <span>{opt.quality}</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono-tech text-xs bg-white/20 px-2 py-0.5 rounded">
                            MP4
                          </span>
                          {(opt.width && opt.height) && (
                            <span className="font-mono-tech text-xs bg-white/20 px-2 py-0.5 rounded">
                              {opt.width}x{opt.height}
                            </span>
                          )}
                          {opt.resolution && !opt.width && (
                            <span className="font-mono-tech text-xs bg-white/20 px-2 py-0.5 rounded">
                              {opt.resolution}
                            </span>
                          )}
                        </span>
                      </button>

                      {/* Client-side Audio Extraction Button */}
                      <button
                        type="button"
                        onClick={() => handleAudioExtract(opt, {
                          url: parsed.normalizedUrl,
                          platform: result.platform,
                          title: result.title,
                        })}
                        disabled={audioExtracting?.optionId === opt.id}
                        className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-opacity disabled:opacity-50 ${SHADOW_SM}`}
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        {audioExtracting?.optionId === opt.id ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" color="var(--accent-primary)" />
                            <span className="font-mono-tech text-xs">
                              {audioExtracting.progress.message || 'Extracting...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Music className="w-4 h-4" color="var(--accent-primary)" />
                            <span>Extract Audio</span>
                            <span className="font-mono-tech text-xs px-2 py-0.5 rounded"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}>
                              WAV
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ))}

                {/* Audio Options (server-provided) */}
                {audioOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      handleOptionDownload(opt, {
                        url: parsed.normalizedUrl,
                        platform: result.platform,
                        title: result.title,
                      })
                    }
                    className={`flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold transition-opacity cursor-pointer hover:opacity-85 ${SHADOW_SM}`}
                    style={{ backgroundColor: 'var(--bg-well)' }}
                  >
                    <span className="flex items-center gap-2">
                      <Music className="w-4 h-4" color="var(--accent-primary)" />
                      <span>{opt.quality}</span>
                    </span>
                    <span
                      className="font-mono-tech text-xs px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      M4A
                    </span>
                  </button>
                ))}
              </div>

              {/* Micro-Consent Notice */}
              <p className="text-center text-[11px] text-muted-foreground" style={{ color: 'var(--text-muted)' }}>
                Download only content you own or have permission to use for personal, non-commercial purposes.
              </p>
            </div>
          )}

          {/* Batch Queue Panel */}
          {mode === 'batch' && batchQueue.length > 0 && (
            <div
              className={`max-w-2xl mx-auto rounded-2xl divide-y ${SHADOW_MD}`}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              {batchQueue.map((item) => (
                <div
                  key={item.id}
                  className="p-4 flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold" style={{ color: 'var(--accent-ink)' }}>
                        {PLATFORM_LABELS[item.platform]}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {item.status === 'pending' && 'Queued'}
                        {item.status === 'extracting' && 'Fetching...'}
                        {item.status === 'ready' && 'Ready'}
                        {item.status === 'error' && (item.error || 'Unavailable')}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-medium truncate">
                      {item.result?.title || item.normalizedUrl}
                    </p>
                  </div>

                  {item.status === 'extracting' && (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" color="var(--accent-primary)"/>
                  )}
                  {item.status === 'ready' && item.result?.options[0] && (
                    <button
                      type="button"
                      onClick={() =>
                        handleOptionDownload(item.result!.options[0], {
                          url: item.normalizedUrl,
                          platform: item.platform,
                          title: item.result!.title,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white shrink-0 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      <Download className="w-3.5 h-3.5"/>
                      <span>Save MP4</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* 5-Item Platform Showcase Grid (Official Logos, Exact Order) */}
          <div className="max-w-2xl mx-auto mb-2">
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
              {PLATFORM_CARDS.map((item) => {
                const isSelected = parsed.platform === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMode('single');
                      setActivePlatformHint(item.id);
                      document.getElementById('tool')?.scrollIntoView({ behavior: 'smooth' });
                      inputRef.current?.focus();
                    }}
                    className={`min-w-0 cursor-pointer flex flex-col items-center justify-center py-2 px-1 sm:py-2.5 sm:px-2 gap-1.5 rounded-xl border-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/35 shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)] hover:-translate-y-0.5 hover:shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)] active:scale-[0.98] transition-all ${
                      isSelected ? 'bg-sky-50/70 ring-1 ring-sky-500/40' : 'bg-white'
                    }`}
                  >
                    <span className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center shrink-0">
                      <PlatformLogo
                        platform={item.id}
                        className="w-5 h-5 sm:w-6 sm:h-6 shrink-0"
                      />
                    </span>
                    <span className="text-[10.5px] sm:text-xs font-medium text-slate-700 leading-none tracking-tight truncate max-w-full">
                      {item.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Recent Downloads (After Showcase Grid) */}
          {history.length > 0 && (
            <div className="max-w-2xl mx-auto space-y-2.5 pt-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Recent downloads ({history.length})
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('log')}
                    className="text-xs font-medium hover:opacity-75 cursor-pointer"
                    style={{ color: 'var(--accent-ink)' }}
                  >
                    Download Log
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearHistory();
                      refreshLocalTracking();
                    }}
                    className="inline-flex items-center gap-1 text-xs hover:opacity-75 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3 h-3"/>
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              <div
                className={`rounded-2xl divide-y ${SHADOW_SM}`}
                style={{ backgroundColor: 'var(--bg-surface)' }}
              >
                {recentItems.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenFromLog(entry.url, entry.platform)}
                      className="min-w-0 flex-1 text-left flex items-center gap-2.5 hover:opacity-75 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" color="var(--text-muted)"/>
                      <span className="text-xs sm:text-sm truncate font-medium">{entry.title}</span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="text-xs px-2 py-0.5 rounded-md font-medium"
                        style={{
                          backgroundColor: 'var(--bg-well)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {PLATFORM_LABELS[entry.platform]}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          removeHistoryEntry(entry.id);
                          refreshLocalTracking();
                        }}
                        aria-label="Remove item"
                        className="p-1 hover:opacity-75 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="w-3.5 h-3.5"/>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {history.length > 1 && (
                <button
                  type="button"
                  onClick={() => setRecentExpanded((prev) => !prev)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium hover:opacity-75 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${recentExpanded ? 'rotate-180' : ''}`}
                  />
                  <span>{recentExpanded ? 'Show less' : 'Show latest 5'}</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* How It Works Section */}
        <section id="how-it-works" className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              How Graborix Works
            </h2>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Download public videos, M4A audio tracks, and post captions in three quick steps.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div
              className={`rounded-2xl p-6 space-y-3 ${SHADOW_MD}`}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              <div className="flex items-center justify-between">
                <div
                  className="h-9 w-9 rounded-lg flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)' }}
                >
                  <ClipboardPaste className="w-4 h-4" color="var(--accent-ink)"/>
                </div>
                <span className="text-xs font-mono-tech" style={{ color: 'var(--text-muted)' }}>
                  Step 01
                </span>
              </div>
              <h3 className="text-base font-bold">Paste or Share a Link</h3>
              <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Copy any public post URL from Facebook, Instagram, Threads, X, or LinkedIn, or share directly from your phone.
              </p>
            </div>

            <div
              className={`rounded-2xl p-6 space-y-3 ${SHADOW_MD}`}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              <div className="flex items-center justify-between">
                <div
                  className="h-9 w-9 rounded-lg flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)' }}
                >
                  <Sparkles className="w-4 h-4" color="var(--accent-ink)"/>
                </div>
                <span className="text-xs font-mono-tech" style={{ color: 'var(--text-muted)' }}>
                  Step 02
                </span>
              </div>
              <h3 className="text-base font-bold">Pick Your Quality and Format</h3>
              <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Select HD or SD MP4 video, extract the audio track, or copy the post caption and hashtags in one tap.
              </p>
            </div>

            <div
              className={`rounded-2xl p-6 space-y-3 ${SHADOW_MD}`}
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              <div className="flex items-center justify-between">
                <div
                  className="h-9 w-9 rounded-lg flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)' }}
                >
                  <Download className="w-4 h-4" color="var(--accent-ink)"/>
                </div>
                <span className="text-xs font-mono-tech" style={{ color: 'var(--text-muted)' }}>
                  Step 03
                </span>
              </div>
              <h3 className="text-base font-bold">Save Straight to Your Device</h3>
              <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Files download directly through your browser, while your download log stays saved locally on your device.
              </p>
            </div>
          </div>

          {/* Technical & Privacy Callout Card */}
          <div
            className={`rounded-2xl p-6 flex items-start gap-4 ${SHADOW_MD}`}
            style={{ backgroundColor: 'var(--bg-surface)' }}
          >
            <div
              className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
              style={{ backgroundColor: 'var(--accent-soft)' }}
            >
              <ShieldCheck className="w-4 h-4" color="var(--accent-ink)"/>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm sm:text-base font-bold">No Accounts, No Ads, No Clutter</h3>
              <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                You never need to sign up or install browser extensions. Videos and audio save directly to your device, and your saved links stay strictly on your phone or computer.
              </p>
            </div>
          </div>

          {/* PWA Install Banner */}
          <div
            className={`rounded-2xl p-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 ${SHADOW_SM}`}
            style={{ backgroundColor: 'var(--bg-surface)' }}
          >
            <div className="flex items-center gap-3">
              <BrandLogo className="w-11 h-11 shrink-0"/>
              <span className="text-xs sm:text-sm font-medium">
                Install Graborix as an app for one-tap mobile sharing and quick home screen access.
              </span>
            </div>

            {deferredPrompt ? (
              <button
                type="button"
                onClick={handleInstallApp}
                className="ml-auto self-end sm:self-center px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Install App
              </button>
            ) : (
              <span
                className="ml-auto self-end sm:self-center text-xs font-medium px-3 py-1.5 rounded-lg"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-ink)',
                }}
              >
                PWA Ready
              </span>
            )}
          </div>
        </section>

        {/* FAQ Accordion Section */}
        <section id="faq" className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Frequently Asked Questions
            </h2>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Everything you need to know about downloading videos, audio, and captions with Graborix.
            </p>
          </div>

          <div className="space-y-3">
            {FAQ_ITEMS.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={faq.question}
                  className={`rounded-xl overflow-hidden ${SHADOW_SM}`}
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 text-sm font-semibold cursor-pointer"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      color="var(--text-muted)"
                    />
                  </button>
                  {isOpen && (
                    <div
                      className="px-5 pb-4 text-xs sm:text-sm leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Footer with Global Lifetime Downloads Counter */}
      <footer
        className="border-t mt-12"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-2 max-w-md">
            <div className="flex items-center gap-2">
              <BrandLogo className="h-7 w-7"/>
              <span className="font-bold text-sm">Graborix</span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                by Orixin Labs
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Graborix is a free downloader by Orixin Labs for public videos, audio, and captions from social platforms.
            </p>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc., ByteDance Ltd., X Corp., LinkedIn Corporation, or Google LLC.
            </p>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Zero media hosting: files stream directly from source CDNs to your device.
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              <button type="button" onClick={() => navigate('how-to')} className="hover:opacity-75 cursor-pointer">
                How to Use
              </button>
              <button type="button" onClick={() => navigate('terms')} className="hover:opacity-75 cursor-pointer">
                Terms of Use
              </button>
              <button type="button" onClick={() => navigate('privacy')} className="hover:opacity-75 cursor-pointer">
                Privacy Policy
              </button>
              <button type="button" onClick={() => navigate('dmca')} className="hover:opacity-75 cursor-pointer">
                DMCA Policy
              </button>
              <button type="button" onClick={() => navigate('about')} className="hover:opacity-75 cursor-pointer">
                About
              </button>
              <button type="button" onClick={() => navigate('contact')} className="hover:opacity-75 cursor-pointer">
                Contact
              </button>
              <a
                href="https://framorix.orixinlabs.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:opacity-75"
              >
                Framorix
              </a>
              <a
                href="https://orixinlabs.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:opacity-75"
              >
                Orixin Labs
              </a>
            </div>
          </div>

          <div className="flex sm:justify-end w-full sm:w-auto flex-col sm:flex-row gap-2 items-end sm:items-center">
            <span
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-mono-tech ${SHADOW_SM}`}
              style={{
                backgroundColor: 'var(--bg-well)',
                color: 'var(--text-secondary)',
              }}
            >
              <Globe className="w-3.5 h-3.5" color="var(--accent-primary)"/>
              <span>
                {globalDownloads.toLocaleString('en-US')} videos downloaded globally
              </span>
            </span>
            {lastRequestId && (
              <span className="text-[10px] font-mono-tech px-2 py-1 rounded" style={{ color: 'var(--text-muted)' }}>
                Request: {lastRequestId}
              </span>
            )}
          </div>
        </div>
        <div className="border-t px-4 py-4" style={{ borderColor: 'var(--border-subtle)' }}>
          <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            © 2026 Orixin Labs. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}