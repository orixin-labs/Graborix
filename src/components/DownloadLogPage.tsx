import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink, Search, Trash2, X } from 'lucide-react';
import { SupportedPlatform } from '../types/media';
import {
  clearHistory,
  getHistory,
  HistoryEntry,
  removeHistoryEntry,
} from '../lib/storage';
import { copyTextToClipboard } from '../lib/downloader';
import { PlatformLogo } from './PlatformLogos';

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

const FILTERS: Array<{ id: SupportedPlatform | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'threads', label: 'Threads' },
  { id: 'x', label: 'X (Twitter)' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'vimeo', label: 'Vimeo' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube', label: 'YouTube' },
];

interface Props {
  onBack: () => void;
  onOpen: (url: string, platform: SupportedPlatform) => void;
}

function formatDownloadedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const time = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${day} · ${time}`;
}

export default function DownloadLogPage({ onBack, onOpen }: Props) {
  const [entries, setEntries] = useState<HistoryEntry[]>(() => getHistory());
  const [activeFilter, setActiveFilter] = useState<SupportedPlatform | 'all'>('all');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: entries.length };
    for (const entry of entries) {
      map[entry.platform] = (map[entry.platform] || 0) + 1;
    }
    return map;
  }, [entries]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (activeFilter !== 'all' && entry.platform !== activeFilter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q)
      );
    });
  }, [entries, activeFilter, query]);

  const handleCopy = async (entry: HistoryEntry) => {
    const ok = await copyTextToClipboard(entry.url);
    if (ok) {
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const handleDelete = (id: string) => {
    removeHistoryEntry(id);
    setEntries(getHistory());
  };

  const handleClearAll = () => {
    clearHistory();
    setEntries([]);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer hover:opacity-75"
          >
            <ArrowLeft className="w-4 h-4"/>
            <span>Back to Home</span>
          </button>
          <span className="text-xs font-mono-tech" style={{ color: 'var(--text-muted)' }}>
            {entries.length} saved
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Download Log</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {entries.length} saved {entries.length === 1 ? 'item' : 'items'} stored privately in
            this browser.
          </p>
        </div>

        {/* Source filter pills */}
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((filter) => {
            const isActive = activeFilter === filter.id;
            const count = counts[filter.id] || 0;
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => setActiveFilter(filter.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer"
                style={{
                  borderColor: isActive ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  backgroundColor: isActive ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  color: isActive ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                <span>{filter.label}</span>
                <span className="font-mono-tech opacity-70">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Search + clear all */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div
            className="relative flex-1 flex items-center rounded-xl border"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-well)',
            }}
          >
            <Search
              className="w-4 h-4 ml-3.5 shrink-0"
              color="var(--text-muted)"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by title or URL..."
              aria-label="Search download log"
              className="w-full bg-transparent px-3 py-2.5 text-sm font-mono-tech focus:outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="p-2 mr-1 rounded-lg hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-4 h-4"/>
              </button>
            )}
          </div>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border text-sm font-medium cursor-pointer hover:opacity-80"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
              }}
            >
              <Trash2 className="w-4 h-4"/>
              <span>Clear all</span>
            </button>
          )}
        </div>

        {/* Log list */}
        {visible.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed p-10 text-center text-sm"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            {entries.length === 0
              ? 'No saved downloads yet. Extract a link from the home page to start your log.'
              : 'No entries match this filter or search.'}
          </div>
        ) : (
          <div
            className="rounded-2xl border divide-y"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            {visible.map((entry) => (
              <div
                key={entry.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--bg-well)' }}
                  >
                    {entry.platform !== 'unknown' ? (
                      <PlatformLogo platform={entry.platform} className="w-5 h-5"/>
                    ) : (
                      <ExternalLink className="w-4 h-4" color="var(--text-muted)"/>
                    )}
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold" style={{ color: 'var(--accent-ink)' }}>
                        {PLATFORM_LABELS[entry.platform]}
                      </span>
                      <span className="font-mono-tech" style={{ color: 'var(--text-muted)' }}>
                        {formatDownloadedAt(entry.downloadedAt)}
                      </span>
                    </div>
                    <p className="text-sm font-medium truncate">{entry.title}</p>
                    <p
                      className="text-xs font-mono-tech truncate"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {entry.url}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => handleCopy(entry)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer hover:opacity-80"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-well)',
                    }}
                  >
                    {copiedId === entry.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600"/>
                    ) : (
                      <Copy className="w-3.5 h-3.5"/>
                    )}
                    <span>{copiedId === entry.id ? 'Copied' : 'Copy link'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpen(entry.url, entry.platform)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: '#ffffff',
                    }}
                  >
                    <ExternalLink className="w-3.5 h-3.5"/>
                    <span>Open</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(entry.id)}
                    aria-label="Delete entry"
                    className="p-1.5 rounded-lg hover:opacity-75 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-4 h-4"/>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}