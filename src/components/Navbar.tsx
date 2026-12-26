import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { NAV_LINKS } from '../content/site';
import { useAuthState } from '../lib/useAccount';
import { ThemeMenu, ThemeSegmented } from './ThemeMenu';

export function Navbar() {
  const [open, setOpen] = useState(false);
  const { account, loading: authLoading, sessionHint } = useAuthState();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  const showSignedIn = Boolean(account || (authLoading && sessionHint));
  const dashboardCredits = account ? account.credits : sessionHint?.credits ?? null;
  const dashboardLabel = dashboardCredits !== null ? `Open Dashboard (${dashboardCredits})` : 'Open Dashboard';
  const authPendingUnknown = authLoading && !showSignedIn;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        toggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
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
        {showSignedIn ? (
          <Link className="nav-signin nav-signin--mobile nav-signin--primary" to="/app" onClick={close}>{dashboardLabel}</Link>
        ) : !authPendingUnknown ? (
          <>
            <Link className="nav-signin nav-signin--mobile nav-signin--primary" to="/signup" onClick={close}>Begin Free</Link>
            <Link className="nav-signin nav-signin--mobile" to="/login" onClick={close}>Sign In</Link>
            <Link className="nav-signin nav-signin--mobile" to="/app" onClick={close}>Dashboard</Link>
          </>
        ) : null}
        <div className="nav-signin--mobile theme-mobile-switch">
          <ThemeSegmented onSelect={close} />
        </div>
      </nav>
      <div className="nav-end">
        <ThemeMenu size={16} />
        {showSignedIn ? (
          <Link className="nav-signin" to="/app">{dashboardLabel}</Link>
        ) : authPendingUnknown ? (
          <span className="nav-auth-placeholder" aria-hidden="true" />
        ) : (
          <>
            <Link className="nav-textlink" to="/app">Dashboard</Link>
            <Link className="nav-signin" to="/signup">Begin Free</Link>
            <Link className="nav-signin" to="/login">Sign In</Link>
          </>
        )}
      </div>
      <div className="nav-mobile-actions">
        <ThemeMenu size={16} />
        <button ref={toggleRef} className="nav-toggle" aria-expanded={open} aria-controls="nav-links" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((value) => !value)}>
          {open ? <X size={18} strokeWidth={1.4} /> : <Menu size={18} strokeWidth={1.4} />}
        </button>
      </div>
    </header>
  );
}
