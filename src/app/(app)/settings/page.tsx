'use client';

/** Read-only view of the class and school details, and the light/dark switch. */

import Link from 'next/link';
import { useState } from 'react';
import { getAccessToken } from '@/lib/auth/supabase';
import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/components/layout/useTheme';
import { prettyYear } from '@/lib/domain/format';
import { pathFor } from '@/lib/domain/routes';
import { useAppState } from '@/lib/state/store';

function Details({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="workspace-details">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

interface Check { provider: string; model: string; key: string; ok: boolean; ms: number; message: string }

/** Asks the server which AI providers answer right now (Gemini, Groq, OpenRouter...), so a missing or wrong key is easy to see. */
function AiCheck() {
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true); setError(''); setChecks(null);
    try {
      const token = await getAccessToken();
      const code = window.sessionStorage.getItem('gf-access-code');
      const res = await fetch('/api/ai-check', { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(code ? { 'X-Access-Code': code } : {}) } });
      const data = (await res.json().catch(() => ({}))) as { checks?: Check[]; detail?: string };
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setChecks(data.checks ?? []);
      if (!data.checks?.length) setError(data.detail || 'No AI key is set on the server.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <article className="card workspace-card">
      <div className="card-heading"><h2>AI check</h2><p>See which AI services (Gemini, Groq, OpenRouter) answer right now.</p></div>
      <button type="button" className="btn btn-secondary btn-sm workspace-card-action" disabled={busy} onClick={() => void run()}>{busy ? 'Checking…' : 'Test the AI'}</button>
      {error && <p className="sf10-incomplete" role="alert">{error}</p>}
      {checks && checks.length > 0 && (
        <dl className="workspace-details">
          {checks.map((c) => (
            <div key={`${c.provider}${c.key}`}>
              <dt>{c.provider} · {c.key}</dt>
              <dd>{c.ok ? `✓ Working (${(c.ms / 1000).toFixed(1)} s) · ${c.model}` : `✗ ${c.message}`}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

export default function SettingsPage() {
  const state = useAppState();
  const { theme, toggle } = useTheme();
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
        <AiCheck />
        <article className="card workspace-card">
          <div className="card-heading"><h2>Appearance</h2><p>Choose a comfortable look for your workspace.</p></div>
          <div className="workspace-appearance">
            <span className="history-icon"><Icon name="sun" /></span>
            <div className="history-copy"><strong>Color theme</strong><span>{theme === 'dark' ? 'Dark mode' : 'Light mode'}</span></div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={toggle}>Switch theme</button>
          </div>
        </article>
      </div>
    </section>
  );
}
