import { DownloadHistoryItem, LocalUsageStats, SupportedPlatform } from '../types/media';

const HISTORY_KEY = 'graborix_history_v1';
const STATS_KEY = 'graborix_stats_v1';
const THEME_KEY = 'graborix_theme_v2';

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  platform: SupportedPlatform;
  downloadedAt: string;
}

export function getDownloadHistory(): DownloadHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DownloadHistoryItem[];
    return parsed.map((entry) => ({
      ...entry,
      downloadedAt: entry.downloadedAt || new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

export function saveDownloadRecord(item: {
  url: string;
  platform: SupportedPlatform;
  title: string;
  format: 'mp4' | 'm4a' | 'mp3' | 'wav';
}): void {
  try {
    const history = getDownloadHistory();
    const newItem: DownloadHistoryItem = {
      ...item,
      id: crypto.randomUUID(),
      downloadedAt: new Date().toISOString(),
    };

    // Keep the full log until the user deletes individual rows or clears all logs.
    const filtered = history.filter(
      (entry) => entry.url !== item.url || entry.format !== item.format
    );
    const updated = [newItem, ...filtered];
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));

    const currentStats = getLocalUsageStats();
    const updatedStats: LocalUsageStats = {
      totalDownloads: currentStats.totalDownloads + 1,
      byPlatform: {
        ...currentStats.byPlatform,
        [item.platform]: (currentStats.byPlatform[item.platform] || 0) + 1,
      },
      lastActiveAt: new Date().toISOString(),
    };
    localStorage.setItem(STATS_KEY, JSON.stringify(updatedStats));
  } catch {
    // Ignore storage quota restrictions in private mode
  }
}

export function removeDownloadHistoryItem(id: string): DownloadHistoryItem[] {
  try {
    const updated = getDownloadHistory().filter((item) => item.id !== id);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

export function clearDownloadHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getLocalUsageStats(): LocalUsageStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) {
      return { totalDownloads: 0, byPlatform: {}, lastActiveAt: null };
    }
    return JSON.parse(raw) as LocalUsageStats;
  } catch {
    return { totalDownloads: 0, byPlatform: {}, lastActiveAt: null };
  }
}

export function getSavedTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

export function saveThemePreference(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

// ----- Download log view helpers (unlimited history) -----

export function getHistory(): HistoryEntry[] {
  return getDownloadHistory().map((entry) => ({
    id: entry.id,
    url: entry.url,
    title: entry.title,
    platform: entry.platform,
    downloadedAt: entry.downloadedAt || new Date().toISOString(),
  }));
}

export function addHistoryEntry(entry: {
  url: string;
  title: string;
  platform: SupportedPlatform;
}): void {
  saveDownloadRecord({
    url: entry.url,
    title: entry.title,
    platform: entry.platform,
    format: 'mp4',
  });
}

export function removeHistoryEntry(id: string): void {
  removeDownloadHistoryItem(id);
}

export function clearHistory(): void {
  clearDownloadHistory();
}