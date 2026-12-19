'use client';

/** Read-only view of the class and school details, and the light/dark switch. */

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useUi } from '@/components/layout/Providers';
import { useTheme } from '@/components/layout/useTheme';
import { prettyYear } from '@/lib/domain/format';
import { pathFor } from '@/lib/domain/routes';
import { deleteAllData, useAppState } from '@/lib/state/store';

function Details({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="workspace-details">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export default function SettingsPage() {
  const state = useAppState();
  const { theme, toggle } = useTheme();
  const { toast, openModal } = useUi();
  const [deleting, setDeleting] = useState(false);

  async function removeData() {
    setDeleting(true);
    const ok = await deleteAllData();
    setDeleting(false);
    toast(ok ? 'All data saved in this browser was deleted.' : "Could not delete browser data. Clear this site's data in your browser settings.", ok ? 'success' : 'error');
  }

  function confirmDelete() {
    openModal({
      title: 'Delete all data from this browser?',
      body: <p>This removes the uploaded class sheets, learners, grades, and saved class details for <strong>{state.profile.email || 'this account'}</strong> from this browser. It cannot be undone. Download any reports you still need first.</p>,
      confirmLabel: 'Delete all data', cancelLabel: 'Keep my data', tone: 'danger',
      onConfirm: () => { void removeData(); }
    });
  }

  return (
    <section className="page active" aria-labelledby="settings-title">
      <div className="page-heading">
        <div>
          <h1 id="settings-title">Workspace settings</h1>
          <p>Review your class details, report preferences, and appearance.</p>
        </div>
        <span className="pill pill-blue">Your workspace</span>
      </div>
      <div className="workspace-settings-grid">
        <article className="card workspace-card">
          <div className="card-heading"><h2>School and teacher</h2><p>Details shown on your report cards.</p></div>
          <Details rows={[['School', state.school.name], ['Address', state.school.address], ['Principal', state.school.principal], ['Teacher', state.teacher]]} />
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Class and term</h2><p>Used to identify this report set.</p></div>
          <Details rows={[['Class', state.className], ['Term', state.term], ['Academic year', prettyYear(state.year)],
            ['Grading scale', state.gradingScale === 'deped' ? 'DepEd · 60–100' : 'Percentage · 0–100']]} />
          <Link className="btn btn-secondary btn-sm workspace-card-action" href={pathFor('upload')}>Edit class details</Link>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Print preferences</h2><p>Choose paper and layout options before printing.</p></div>
          <Details rows={[['SF9 report card', 'Letter 8.5 x 11 in · Landscape · Fit to width · Margins 0.5 top and bottom, 0.2 left and right'],
            ['SF10 permanent record', 'Folio 8.5 x 13 in · Portrait · Fit to page · Margins 0.4 top and bottom, 0.2 left and right']]} />
          <Link className="btn btn-secondary btn-sm workspace-card-action" href={pathFor('generated-reports')}>Manage print settings</Link>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Appearance</h2><p>Choose a comfortable look for your workspace.</p></div>
          <div className="workspace-appearance">
            <span className="history-icon"><Icon name="sun" /></span>
            <div className="history-copy"><strong>Color theme</strong><span>{theme === 'dark' ? 'Dark mode' : 'Light mode'}</span></div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={toggle}>Switch theme</button>
          </div>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Data and privacy</h2><p>Your uploaded files and learner data stay in this browser only.</p></div>
          <p className="workspace-data-note">Signing out keeps them here. Delete them when you finish on a shared computer, and review how data is handled in the <Link className="text-link" href="/privacy">Privacy Policy</Link>.</p>
          <div className="workspace-data-actions">
            <button type="button" className="btn btn-danger btn-sm" onClick={confirmDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete all data from this browser'}</button>
            <Link className="text-link" href="/terms">Terms of Use</Link>
            <Link className="text-link" href="/contact">Contact</Link>
          </div>
        </article>
      </div>
    </section>
  );
}
