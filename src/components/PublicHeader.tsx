import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { Link2 } from 'lucide-react';

const SHADOW_SM =
  'shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]';

export const PublicHeader: React.FC = () => {
  const theme = React.useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'light';
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  })[0];
  const toggleTheme = () => {
    React.useEffect(() => {
      if (theme === 'dark') {
        document.documentElement.classList.remove('dark');
      } else {
        document.documentElement.classList.add('dark');
      }
    }, [theme]);
  };
  const handleNav = (href: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      window.location.href = href;
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b backdrop-blur-md" style={{ 
      borderColor: 'var(--border-subtle)',
      backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(21, 26, 36, 0.86)',
    }}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Left: Brand link */}
        <a href="/" className="flex items-center gap-2.5 cursor-pointer" onClick={handleNav('/')}>
          <img src="/logo.svg" alt="Graborix" className="h-8 w-8 shrink-0" />
          <span className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="font-bold text-base">Graborix</span>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>by Orixin Labs</span>
          </span>
        </a>

        {/* Right: Navigation */}
        <div className="flex items-center gap-4 sm:gap-6">
          <a href="/how-to" onClick={handleNav('/how-to')} className="hover:opacity-75 transition-opacity cursor-pointer">
            How to Use
          </a>
          <a href="/about" onClick={handleNav('/about')} className="hover:opacity-75 transition-opacity cursor-pointer">
            About
          </a>
          <a href="/contact" onClick={handleNav('/contact')} className="hover:opacity-75 transition-opacity cursor-pointer">
            Contact
          </a>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className={`h-9 w-9 rounded-lg flex items-center justify-center cursor-pointer border-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/35 transition-colors ${theme === 'dark' ? SHADOW_SM : ''}`}
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </header>
  );
};