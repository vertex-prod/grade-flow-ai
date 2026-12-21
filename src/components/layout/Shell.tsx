'use client';

/** The frame around every page: sidebar, top bar, notifications, step bar and the Ctrl+S shortcut. */

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Brand } from '@/components/layout/Brand';
import { useUi } from '@/components/layout/Providers';
import { SaveStatus } from '@/components/layout/SaveStatus';
import { useTheme } from '@/components/layout/useTheme';
import { PAGE_META, STEP_ORDER } from '@/lib/domain/curriculum';
import { pathFor, pageForPath } from '@/lib/domain/routes';
import { formatDate } from '@/lib/domain/format';
import { allCommentsReviewed, missingGradeCells } from '@/lib/domain/grading';
import { saveNow, useAppState } from '@/lib/state/store';
import { startCloudBackupSync } from '@/lib/state/cloudBackup';
import { signOutEverywhere } from '@/lib/auth/supabase';
import { useInstallPrompt } from '@/components/layout/PwaSetup';
import type { PageId } from '@/lib/domain/types';

const NAV: { page: PageId; icon: IconName; label: string }[] = [
  { page: 'upload', icon: 'upload', label: 'Uploads' },
  { page: 'summary', icon: 'graduation-cap', label: 'Ranking' },
  { page: 'history', icon: 'history', label: 'History' }
];

const STEPS: { page: PageId; label: string }[] = [
  { page: 'upload', label: 'Upload' }, { page: 'report-card', label: 'SF9' },
  { page: 'sf10', label: 'SF10' }
];

/** The first letters of the first and last name, for the round picture. */
const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).filter((c, i, all) => i === 0 || i === all.length - 1).join('').toUpperCase() || '?';

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const state = useAppState();
  const { theme, toggle } = useTheme();
  const { toast, openModal } = useUi();
  const router = useRouter();
  const { canInstall, install } = useInstallPrompt();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const page = pageForPath(pathname) ?? 'upload';
  const meta = PAGE_META[page] ?? PAGE_META.upload;
  const stepPage = page === 'verification' ? 'report-card' : page === 'generated-reports' ? 'sf10' : page;
  const stepIndex = STEP_ORDER.indexOf(stepPage);

  useEffect(() => {
    setMenuOpen(false);
    setNotificationsOpen(false);
    document.title = `${meta.label} · GradeFlow AI`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname, meta.label]);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenuOpen(false); setNotificationsOpen(false); } };
    const onResize = () => { if (window.innerWidth > 1024) setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); };
  }, [menuOpen]);

  // Cloud backup watches for workspace changes while someone is signed in and uploads the encrypted copy after a pause.
  useEffect(() => startCloudBackupSync(), []);

  // Ctrl+S (or Cmd+S) saves right now instead of opening the browser's own "save page" dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      void saveNow().then((ok) => toast(ok ? 'Saved in this browser.' : 'Could not save in this browser. Download your files before closing the page.', ok ? 'success' : 'error'));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [toast]);

  const missing = missingGradeCells(state.students);
  const items: { icon: IconName; title: string; text: string; link?: PageId; linkLabel?: string }[] = [];
  if (missing.length) {
    items.push({ icon: 'alert-triangle', title: `${missing.length} grade${missing.length === 1 ? '' : 's'} need review`, text: `${missing[0].student.name} · ${missing[0].subject.name}`, link: 'verification', linkLabel: 'Review grades' });
  }
  if (!items.length) items.push({ icon: 'check-circle', title: 'You are all caught up', text: 'There are no grade checks waiting for you right now.' });
  const showDot = missing.length > 0 || (state.students.length > 0 && !allCommentsReviewed(state.students));

  return (
    <div className={`app${collapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className={`sidebar${menuOpen ? ' open' : ''}`} id="sidebar" aria-label="Main navigation">
        <Brand href={pathFor('upload')} />
        <nav className="nav-links">
          {NAV.map((item) => (
            <Link key={item.page} href={pathFor(item.page)} className={`nav-link nav-action${meta.nav === item.page ? ' active' : ''}`} aria-current={meta.nav === item.page ? 'page' : undefined}>
              <Icon name={item.icon} /><span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link className="profile-card" href={pathFor('settings')} aria-label="Your account and settings">
            <span className="profile-avatar" aria-hidden="true">{initials(state.profile.name || state.teacher)}</span>
            <span className="profile-text">
              <strong>{state.profile.name || state.teacher}</strong>
              <small>{state.profile.email || 'Not signed in'}</small>
            </span>
          </Link>
          <Link className="nav-link" href="/login" onClick={(event) => {
            event.preventDefault();
            openModal({
              title: 'Sign out?',
              body: <p>You are signed in as <strong>{state.profile.email || state.profile.name || state.teacher}</strong>. Your uploaded files stay in this browser. You can sign in again any time. To remove them from a shared computer, sign in and use Settings → Delete all data from this browser.</p>,
              confirmLabel: 'Sign out', cancelLabel: 'Stay signed in', tone: 'danger',
              onConfirm: () => { void signOutEverywhere().then(() => router.push('/login')); }
            });
          }}><Icon name="log-out" /><span>Sign out</span></Link>
          {canInstall && <button type="button" className="nav-link" onClick={install}><Icon name="download" /><span>Install app</span></button>}
        </div>
      </aside>
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}

      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button" className="icon-btn menu-toggle" aria-label={collapsed ? 'Open menu' : 'Close menu'} aria-controls="sidebar" aria-expanded={menuOpen || !collapsed}
              onClick={() => { if (window.innerWidth > 1024) setCollapsed((c) => !c); else setMenuOpen((o) => !o); }}
            ><Icon name="menu" /></button>
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <span>Workspace</span><Icon name="chevron-right" className="crumb-chevron" /><span>{meta.breadcrumb}</span>
            </nav>
          </div>
          <div className="topbar-right">
            <SaveStatus />
            <button type="button" className="icon-btn theme-toggle" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={theme === 'dark'} onClick={toggle}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
              <span className="sr-only">{theme === 'dark' ? 'Dark mode' : 'Light mode'}</span>
            </button>
            <button type="button" className="icon-btn notification-btn" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((o) => !o)}>
              <Icon name="bell" />
              {showDot && <span className="notification-dot" />}
            </button>
          </div>
        </header>

        {notificationsOpen && (
          <div className="notifications-popover">
            <div className="popover-head">
              <strong>Notifications</strong>
              <span className="pill pill-blue">{items.length} {items.length === 1 ? 'update' : 'updates'}</span>
            </div>
            <div>
              {items.map((item) => (
                <div className="notification-item" key={item.title}>
                  <Icon name={item.icon} />
                  <div><strong>{item.title}</strong>{item.text}{item.link && <> <Link href={pathFor(item.link)}>{item.linkLabel}</Link></>}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <main className="main-content" id="main-content">
          {stepIndex >= 0 && (
            <nav className="stepper" aria-label="Report card workflow">
              {STEPS.map((step, index) => {
                const done = index < stepIndex, active = index === stepIndex;
                return (
                  <Link key={step.page} className={`step-link${active ? ' active' : ''}${done ? ' completed' : ''}`} href={pathFor(step.page)} aria-current={active ? 'step' : undefined}>
                    <span className="step-marker"><span className="step-number">{index + 1}</span><Icon name="check" className="step-check" /></span>
                    <span className="step-label">{step.label}</span>
                  </Link>
                );
              })}
            </nav>
          )}
          {children}
          <footer className="app-footer">
            <span>GradeFlow</span>
          </footer>
        </main>
      </div>
    </div>
  );
}

export { formatDate };
