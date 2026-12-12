import React, { useState } from 'react';
import { Globe, LogOut, RefreshCw } from 'lucide-react';

const SHADOW_SM =
  'shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]';

interface AdminHeaderProps {
  /** Route badge shown next to the title, e.g. `/grabmaster` or `/grabmaster/logs`. */
  routeLabel: string;
  onRefresh: () => void;
  loading?: boolean;
  onLock: () => void;
  /** Auto-refresh pill state (overview only). */
  autoRefresh?: boolean;
  onToggleAuto?: () => void;
  showAutoToggle?: boolean;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  routeLabel,
  onRefresh,
  loading = false,
  onLock,
  autoRefresh = false,
  onToggleAuto,
  showAutoToggle = false,
}) => {
  const [theme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'light';
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md"
      style={{
        borderColor: 'var(--border-subtle)',
        backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(21, 26, 36, 0.86)',
      }}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
        {/* Left: Logo + title + route badge */}
        <div className="flex items-center gap-1.5 whitespace-nowrap overflow-hidden flex-1 min-w-0">
          <img src="/logo.svg" alt="Graborix" className="h-7 w-7 shrink-0" />
          <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">Graborix Ops</h1>
          <span
            className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0"
            style={{ backgroundColor: 'var(--bg-well)', color: 'var(--text-muted)' }}
          >
            {routeLabel}
          </span>
        </div>

        {/* Right: Public Site, Refresh, Auto toggle, Exit */}
        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity hover:opacity-75 ${SHADOW_SM}`}
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Public Site</span>
          </a>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-opacity disabled:opacity-50 ${SHADOW_SM}`}
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {showAutoToggle && (
            <span className="inline-flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onToggleAuto}
                role="switch"
                aria-checked={autoRefresh}
                aria-label="Auto refresh every 30 seconds"
                className={`inline-flex items-center h-6 w-11 rounded-full p-0.5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sky-500/35 cursor-pointer ${SHADOW_SM}`}
                style={{
                  backgroundColor: autoRefresh ? 'var(--accent-primary)' : 'var(--bg-surface)',
                  border: autoRefresh ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                }}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-white transition-transform duration-200 ${
                    autoRefresh ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className="hidden sm:inline text-xs" style={{ color: 'var(--text-muted)' }}>
                Auto (30s)
              </span>
            </span>
          )}

          <button
            type="button"
            onClick={onLock}
            title="Exit / End Ops Session"
            className="inline-flex items-center justify-center p-1.5 rounded-lg cursor-pointer text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Exit / End Ops Session"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
