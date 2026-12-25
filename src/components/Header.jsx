'use client';
import { Moon, Sun } from 'lucide-react';
import { useDarkMode } from '@/hooks/useDarkMode';

export default function Header({ online }) {
  const { isDark, toggle } = useDarkMode();
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <p className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="#0f6b4a" />
            <path d="M16 7v11m-5-4.5 5 5 5-5M8 20v4.5h16V20" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="square" />
          </svg>
          Vault Drop
        </p>
        <div className="flex items-center gap-3">
          {online === false && <span role="status" className="text-sm font-medium text-warn">Offline, retrying</span>}
          <button className="btn-icon" onClick={toggle} aria-label={isDark ? 'Use light theme' : 'Use dark theme'}>
            {isDark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </div>
      </div>
    </header>
  );
}
