import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { NAV_LINKS } from '../content/site';
import { toggleTheme, useTheme } from '../lib/theme';
import { useAccount } from '../lib/useAccount';

export function Navbar() {
  const [open, setOpen] = useState(false);
  const account = useAccount();
  const theme = useTheme();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        toggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  return (
    <header className="nav" data-open={open}>
      <a href="#top" className="nav-brand" aria-label="Dasha Astro — home">DASHA<span>·</span>ASTRO</a>
      <nav
        aria-label="Primary"
        className="nav-links"
        id="nav-links"
        onClick={(event) => {
          if (open && event.target === event.currentTarget) close();
        }}
      >
        {NAV_LINKS.map((link) => (
          <a key={link.label} href={link.href} onClick={close}><span>{link.label}</span></a>
        ))}
        <Link className="nav-signin nav-signin--mobile" to="/app" onClick={close}>Dashboard</Link>
        {!account && (
          <>
            <Link className="nav-signin nav-signin--mobile" to="/signup" onClick={close}>Begin Free</Link>
            <Link className="nav-signin nav-signin--mobile" to="/login" onClick={close}>Sign In</Link>
          </>
        )}
        <button
          type="button"
          className="nav-signin nav-signin--mobile theme-pill-mobile"
          onClick={() => { toggleTheme(); close(); }}
        >
          {theme === 'light' ? <Moon size={14} strokeWidth={1.6} /> : <Sun size={14} strokeWidth={1.6} />}
          <span>{theme === 'light' ? 'Dark theme' : 'Light theme'}</span>
        </button>
      </nav>
      <div className="nav-end">
        <button
          type="button"
          className="theme-icon-btn"
          aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          onClick={() => toggleTheme()}
        >
          {theme === 'light' ? <Moon size={16} strokeWidth={1.6} /> : <Sun size={16} strokeWidth={1.6} />}
        </button>
        {account ? (
          <Link className="nav-signin" to="/app">Open Dashboard ({account.credits})</Link>
        ) : (
          <>
            <Link className="nav-textlink" to="/app">Dashboard</Link>
            <Link className="nav-signin" to="/signup">Begin Free</Link>
            <Link className="nav-signin" to="/login">Sign In</Link>
          </>
        )}
      </div>
      <div className="nav-mobile-actions">
        <button
          type="button"
          className="theme-icon-btn"
          aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          onClick={() => toggleTheme()}
        >
          {theme === 'light' ? <Moon size={16} strokeWidth={1.6} /> : <Sun size={16} strokeWidth={1.6} />}
        </button>
        <button ref={toggleRef} className="nav-toggle" aria-expanded={open} aria-controls="nav-links" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((value) => !value)}>
          {open ? <X size={18} strokeWidth={1.4} /> : <Menu size={18} strokeWidth={1.4} />}
        </button>
      </div>
    </header>
  );
}
