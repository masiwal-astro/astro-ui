import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, Moon, Sun } from 'lucide-react';
import { LANGUAGES, type LanguageCode } from '../../content/site';
import { ConfirmDialog, pushToast, ToastRegion } from '../Feedback';
import { useAuthState } from '../../lib/useAccount';
import { readGuestThreads, writeGuestThreads } from '../../lib/guestThreads';
import { applyTheme, toggleTheme, useTheme } from '../../lib/theme';
import { useDismissable } from '../../lib/useDismissable';
import { astrology, auth, EXAMPLE_PROFILE, formatDestination, type BirthProfile, type ChatEntry } from '../../services';
import { readPending } from '../../services/pending';
import { ChartView } from './ChartView';
import { ConsultView } from './ConsultView';
import { CreditsView } from './CreditsView';
import { DashaRibbon, DashaView } from './DashaView';
import { RectifyView } from './RectifyView';
import { TraditionsView } from './TraditionsView';
import { VaultView } from './VaultView';

const PANELS = [
  { id: 'consult', label: 'Consult' },
  { id: 'chart', label: 'Charts' },
  { id: 'dasha', label: 'Dasha' },
  { id: 'vault', label: 'Family Vault' },
  { id: 'rectify', label: 'Rectify' },
  { id: 'credits', label: 'Credits' },
  { id: 'traditions', label: 'Traditions' },
] as const;

type PanelId = (typeof PANELS)[number]['id'];

function isPanel(value: string | null): value is PanelId {
  return PANELS.some((panel) => panel.id === value);
}

export function SanctuaryShell() {
  const { account, loading: authLoading, needsSignup } = useAuthState();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('panel');
  const panel: PanelId = isPanel(requested) ? requested : 'consult';
  const profile: BirthProfile | null = account
    ? account.profiles.find((item) => item.id === account.activeProfileId) ?? null
    : EXAMPLE_PROFILE;
  const routedQuestion = (location.state as { question?: string } | null)?.question ?? '';
  const [draft, setDraft] = useState(() => routedQuestion || readPending()?.question || '');
  const [language, setLanguage] = useState<LanguageCode>(account?.language ?? profile?.language ?? 'en');
  const [guestThreads, setGuestThreads] = useState<Record<string, ChatEntry[]>>(readGuestThreads);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const theme = useTheme();

  const chartMenuRef = useRef<HTMLDivElement>(null);
  const chartTriggerRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);

  const closeChartMenu = useCallback(() => setChartOpen(false), []);
  const closeAccountMenu = useCallback(() => setMenuOpen(false), []);

  useDismissable({ open: chartOpen, onClose: closeChartMenu, containerRef: chartMenuRef, triggerRef: chartTriggerRef });
  useDismissable({ open: menuOpen, onClose: closeAccountMenu, containerRef: accountMenuRef, triggerRef: accountTriggerRef });

  useEffect(() => {
    document.title = 'Dashboard — Dasha Astro';
  }, []);

  // If authenticated with Firebase OTP but birth profile signup isn't finished yet, redirect cleanly to /signup
  useEffect(() => {
    if (!authLoading && needsSignup) {
      navigate('/signup', { replace: true });
    }
  }, [authLoading, needsSignup, navigate]);

  useEffect(() => { writeGuestThreads(guestThreads); }, [guestThreads]);

  const profileId = profile?.id;
  const effectiveLang = account?.language ?? profile?.language;
  useEffect(() => {
    if (effectiveLang) setLanguage(effectiveLang);
  }, [profileId, effectiveLang]);

  const open = (id: PanelId) => {
    setChartOpen(false);
    setMenuOpen(false);
    const next = new URLSearchParams(params);
    next.set('panel', id);
    navigate(`/app?${next.toString()}`, { replace: true });
  };

  const messages = !profile ? [] : account ? account.threads[profile.id] ?? [] : guestThreads[profile.id] ?? [];
  const userCount = messages.filter((message) => message.role === 'user').length;
  const langLabel = LANGUAGES.find((item) => item.code === language)?.label ?? 'English';

  const copyInvite = async () => {
    if (!account?.referralCode) return;
    const link = `${window.location.origin}/signup?ref=${encodeURIComponent(account.referralCode)}`;
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(link);
      pushToast('Referral invite link copied (+1 credit when a friend signs up).');
    } catch {
      pushToast(`Referral code: ${account.referralCode}`);
    }
  };

  const handleDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeletingAccount(true);
    try {
      const profileIds = account?.profiles.map((item) => item.id) ?? [];
      await auth.deleteAccount();
      profileIds.forEach((id) => astrology.invalidateProfileCache(id));
      setConfirmDeleteAccount(false);
      setMenuOpen(false);
      pushToast('Your profile and account have been deleted.');
      navigate('/login', { replace: true });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to delete profile right now.');
    } finally {
      setDeletingAccount(false);
    }
  };

  if (authLoading) {
    return (
      <div className="sanctuary sanctuary--loading">
        <header className="sanctuary-top">
          <Link to="/" className="nav-brand">DASHA<span>·</span>ASTRO</Link>
          <p className="sanctuary-title">Dashboard</p>
        </header>
        <div className="sanctuary-loader" role="status">
          <p className="label label--gold">Loading your charts</p>
          <p className="muted">Restoring your verified session and birth charts…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="sanctuary">
      <a className="skip" href="#sanctuary-panel">Skip to main content</a>
      <header className="sanctuary-top">
        <div className="sanctuary-top-brand">
          <Link to="/" className="nav-brand">DASHA<span>·</span>ASTRO</Link>
          <p className="sanctuary-title">Dashboard</p>
        </div>
        <div className="sanctuary-top-actions">
          {account ? (
            <div className="chart-menu" ref={chartMenuRef}>
              <button
                ref={chartTriggerRef}
                type="button"
                className="chart-menu-btn"
                aria-expanded={chartOpen}
                aria-haspopup="listbox"
                onClick={() => {
                  setMenuOpen(false);
                  setChartOpen((value) => !value);
                }}
              >
                <span className="chart-menu-label">{profile ? `${profile.name} · ${profile.relationship}` : 'No chart yet'}</span>
                <ChevronDown size={14} strokeWidth={1.7} className={chartOpen ? 'menu-chevron is-open' : 'menu-chevron'} aria-hidden />
              </button>
              {chartOpen && (
                <ul className="chart-menu-list" role="listbox" aria-label="Active chart">
                  {account.profiles.length === 0 && <li className="chart-menu-empty">No chart yet</li>}
                  {account.profiles.map((item) => {
                    const selected = item.id === account.activeProfileId;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => { auth.setActiveProfile(item.id); setChartOpen(false); }}
                        >
                          <span className="menu-check" aria-hidden>{selected ? <Check size={14} strokeWidth={2} /> : null}</span>
                          <span className="menu-item-text">{item.name} · {item.relationship}{item.example ? ' · example' : ''}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <p className="guest-pill">Example · {EXAMPLE_PROFILE.name}</p>
          )}
          {account && (
            <button type="button" className="nav-signin credits-pill" onClick={() => open('credits')}>
              {account.credits} credits
            </button>
          )}
          {account ? (
            <div className="account-menu" ref={accountMenuRef}>
              <button
                ref={accountTriggerRef}
                type="button"
                className="nav-signin account-menu-btn"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setChartOpen(false);
                  setMenuOpen((value) => !value);
                }}
              >
                <span>Account</span>
                <ChevronDown size={14} strokeWidth={1.7} className={menuOpen ? 'menu-chevron is-open' : 'menu-chevron'} aria-hidden />
              </button>
              {menuOpen && (
                <div className="account-panel" role="menu">
                  <div className="account-panel-head">
                    <p className="label">Signed in</p>
                    <p className="account-phone">{formatDestination(account)}</p>
                  </div>
                  <div className="account-panel-divider" />
                  <label className="field account-field" htmlFor="account-lang">
                    <span>Default language</span>
                    <select
                      id="account-lang"
                      value={account.language ?? language}
                      onChange={(event) => {
                        const next = event.target.value as LanguageCode;
                        auth.setPreferredLanguage(next);
                        setLanguage(next);
                      }}
                    >
                      {LANGUAGES.map((item) => <option key={item.code} value={item.code}>{item.native}</option>)}
                    </select>
                  </label>
                  <div className="account-theme-row">
                    <span className="label">Appearance</span>
                    <div className="theme-switch" role="group" aria-label="Theme">
                      <button type="button" aria-pressed={theme === 'dark'} onClick={() => applyTheme('dark')}>
                        <Moon size={13} strokeWidth={1.7} aria-hidden />
                        <span>Dark</span>
                      </button>
                      <button type="button" aria-pressed={theme === 'light'} onClick={() => applyTheme('light')}>
                        <Sun size={13} strokeWidth={1.7} aria-hidden />
                        <span>Light</span>
                      </button>
                    </div>
                  </div>
                  <div className="account-panel-divider" />
                  {account.referralCode && (
                    <button type="button" className="account-menu-item" role="menuitem" onClick={() => void copyInvite()}>
                      Copy referral link ({account.referralCode})
                    </button>
                  )}
                  <button type="button" className="account-menu-item" role="menuitem" onClick={() => { setMenuOpen(false); open('credits'); }}>
                    Credits ({account.credits})
                  </button>
                  <button
                    type="button"
                    className="account-menu-item"
                    role="menuitem"
                    onClick={() => {
                      void auth.signOut();
                      setMenuOpen(false);
                      pushToast('Signed out.');
                    }}
                  >
                    Sign out
                  </button>
                  <div className="account-panel-divider" />
                  <button
                    type="button"
                    className="account-menu-item danger-text"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDeleteAccount(true);
                    }}
                  >
                    Delete profile &amp; account
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                className="theme-icon-btn"
                aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                onClick={() => toggleTheme()}
              >
                {theme === 'light' ? <Moon size={15} strokeWidth={1.6} /> : <Sun size={15} strokeWidth={1.6} />}
              </button>
              <Link className="nav-signin" to="/login">Sign in</Link>
            </>
          )}
        </div>
      </header>

      {!account && (
        <p className="preview-banner">
          Viewing published fictional example (Aarav Verma). <Link to="/signup">Sign in free</Link> for your live Swiss Ephemeris Kundali and 10 complimentary credits.
        </p>
      )}

      <div className="sanctuary-ribbon" role="region" aria-label="Active Dasha timeline">
        <DashaRibbon profile={profile} />
        <button type="button" className="btn btn--ghost" onClick={() => open('chart')}>View kundali</button>
      </div>

      <div className="sanctuary-body">
        <div className="sanctuary-rail-wrap">
          <nav className="sanctuary-rail" aria-label="Dashboard navigation">
            {PANELS.map((item) => (
              <button key={item.id} type="button" aria-current={panel === item.id ? 'page' : undefined} onClick={() => open(item.id)}>{item.label}</button>
            ))}
          </nav>
        </div>
        <div id="sanctuary-panel" className="sanctuary-panel" tabIndex={-1}>
          {panel === 'consult' && (
            <ConsultView
              profile={profile}
              signedIn={!!account}
              credits={account ? account.credits : null}
              messages={messages}
              sessions={account?.sessions ?? []}
              language={language}
              onLanguage={(next) => {
                setLanguage(next);
                if (account) auth.setPreferredLanguage(next);
              }}
              draft={draft}
              onDraft={setDraft}
              onGuestAppend={(entry) => {
                if (!profile) return;
                setGuestThreads((current) => ({ ...current, [profile.id]: [...(current[profile.id] ?? []), entry] }));
              }}
            />
          )}
          {panel === 'chart' && <ChartView profile={profile} onEdit={account && profile && !profile.example ? () => navigate(`/app?panel=vault&edit=${profile.id}`) : undefined} />}
          {panel === 'dasha' && <DashaView profile={profile} />}
          {panel === 'vault' && <VaultView account={account} profile={profile} startOpen={params.get('prefill') === '1' || !!params.get('edit')} editId={params.get('edit')} />}
          {panel === 'rectify' && <RectifyView profile={profile} />}
          {panel === 'credits' && <CreditsView account={account} highlight={params.get('pack')} />}
          {panel === 'traditions' && <TraditionsView />}
        </div>
      </div>

      <footer className="sanctuary-status">
        <span>Active chart: {profile ? `${profile.name}${profile.example ? ' (example)' : ''} · ${profile.relationship}` : 'None'}</span>
        <span>Responds in: {langLabel}</span>
        {account && <span>Credits: {account.credits}</span>}
        {account && <span>Questions: {userCount + (account.sessions?.length ?? 0)}</span>}
      </footer>
      <ToastRegion />
      {confirmDeleteAccount && (
        <ConfirmDialog
          title="Delete profile & account?"
          danger
          confirmLabel={deletingAccount ? 'Deleting…' : 'Delete permanently'}
          onCancel={() => { if (!deletingAccount) setConfirmDeleteAccount(false); }}
          onConfirm={() => void handleDeleteAccount()}
          body="This permanently deletes your Dasha Astro account, all saved birth profiles in your Family Vault, and your consultation history. You can sign up fresh anytime with your mobile number."
        />
      )}
    </div>
  );
}
