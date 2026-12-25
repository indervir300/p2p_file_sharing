'use client';
import { Moon, Sun } from 'lucide-react';
import { useDarkMode } from '@/hooks/useDarkMode';
import { Logo } from './icons';

const LINKS = [['#how', 'How it works'], ['#security', 'Security'], ['#questions', 'Questions']];

export default function Header({ online, home }) {
  const { isDark, toggle } = useDarkMode();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-band">
      <div className="wrap flex h-16 items-center gap-8">
        <p className="flex items-center gap-2 text-base font-semibold"><Logo className="h-7 w-auto text-link" />Vault Drop</p>
        {home && (
          <nav className="hidden gap-1 md:flex" aria-label="Page sections">
            {LINKS.map(([href, label]) => (
              <a key={href} href={href} className="rounded-md px-3 py-1.5 font-medium text-muted hover:bg-hover hover:text-ink">{label}</a>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-2">
          {online === false && <span role="status" className="font-medium text-warn">Offline, retrying</span>}
          <button className="icon-btn" onClick={toggle} aria-label={isDark ? 'Use light theme' : 'Use dark theme'}>
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}
