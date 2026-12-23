'use client';

/**
 * Backup files: every SF9 and SF10 saved in the teacher's cloud backup, ready to download on any device.
 * It reads the signed-in account's own backup (the service only returns that row) and makes the PDFs in the browser.
 */

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Brand } from '@/components/layout/Brand';
import { useUi } from '@/components/layout/Providers';
import { Icon } from '@/components/ui/Icon';
import { useAuth } from '@/lib/auth/AuthProvider';
import { signOutEverywhere } from '@/lib/auth/supabase';
import { formatDate, formatDateTime, formatFileSize, prettyYear } from '@/lib/domain/format';
import { reportContext } from '@/lib/domain/grading';
import { pathFor } from '@/lib/domain/routes';
import type { AppState, Student } from '@/lib/domain/types';
import { downloadReportCards } from '@/lib/pdf/sf9';
import { downloadSf10 } from '@/lib/pdf/sf10';
import { parseBackup } from '@/lib/state/backup';
import { fetchCloudBackup } from '@/lib/state/cloudBackup';
import { initialState } from '@/lib/state/store';
import { failedSubjects as sf10Failed } from '@/lib/sf10/quality';
import { learnerMeta } from '@/lib/sf10/record';
import { failedSubjects as sf9Failed } from '@/lib/sf9/quality';

type Loaded = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; state: AppState; updatedAt: string | null };
type Kind = 'sf9' | 'sf10';
type Status = 'all' | 'passed' | 'failed';

const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

export default function BackupFilesPage() {
  const { user } = useAuth();
  const { toast } = useUi();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [kind, setKind] = useState<Kind>('sf9');
  const [search, setSearch] = useState('');
  const [strand, setStrand] = useState('');
  const [section, setSection] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const email = user?.email ?? '';

  useEffect(() => {
    let live = true;
    void fetchCloudBackup().then((result) => {
      if (!live) return;
      if (!result.ok) { setLoaded({ status: 'error', error: result.error }); return; }
      const parsed = parseBackup(result.text);
      if (!parsed.ok) { setLoaded({ status: 'error', error: parsed.error }); return; }
      setLoaded({ status: 'ready', state: { ...initialState, ...parsed.data, profile: { name: '', email } }, updatedAt: result.updatedAt });
    });
    return () => { live = false; };
  }, [email]);

  const state = loaded.status === 'ready' ? loaded.state : null;
  const list: Student[] = state ? (kind === 'sf9' ? state.students : state.sf10Students) : [];
  // Strand, section and pass or fail of every learner, worked out the same way as on the SF9 and SF10 pages.
  const info = useMemo(() => new Map(list.map((s) => {
    const fails = kind === 'sf9' ? sf9Failed(s) : sf10Failed(s, state!);
    const result: Status | null = fails.failed > 0 ? 'failed' : fails.graded ? 'passed' : null;
    return [s.id, { ...learnerMeta(s, state!), result }];
  })), [list, kind, state]);
  const strands = unique(list.map((s) => info.get(s.id)!.strand));
  const sections = unique(list.map((s) => info.get(s.id)!).filter((m) => !strand || m.strand === strand).map((m) => m.section));
  const inGroup = list.filter((s) => {
    const m = info.get(s.id)!;
    return (!strand || m.strand === strand) && (!section || m.section === section);
  });
  const counts: Record<Status, number> = {
    all: inGroup.length,
    passed: inGroup.filter((s) => info.get(s.id)!.result === 'passed').length,
    failed: inGroup.filter((s) => info.get(s.id)!.result === 'failed').length
  };
  const q = search.trim().toLowerCase();
  const shown = inGroup.filter((s) => (status === 'all' || info.get(s.id)!.result === status)
    && (!q || s.name.toLowerCase().includes(q) || String(s.lrn ?? '').includes(q)));
  const filtered = Boolean(q || strand || section || status !== 'all');
  const clearFilters = () => { setSearch(''); setStrand(''); setSection(''); setStatus('all'); };

  async function download(students: Student[], id: string) {
    if (!state || !students.length || busy) return;
    setBusy(id);
    try {
      const one = students.length === 1;
      const out = kind === 'sf9'
        ? await downloadReportCards(students, reportContext(state), state, { single: one })
        : await downloadSf10(students, state, { single: one });
      toast(`Downloaded ${out.filename} (${formatFileSize(out.size)}).`);
    } catch (error) {
      toast(`The PDF could not be prepared. ${(error as Error).message}`, 'error');
    } finally { setBusy(null); }
  }

  const label = kind === 'sf9' ? 'SF9 report cards' : 'SF10 records';

  return (
    <main className="backup-files">
      <header className="backup-files-top">
        <Brand href={pathFor('upload')} />
        <div className="backup-files-who">
          <span title="The account these files belong to">{email}</span>
          <Link className="btn btn-secondary btn-sm" href={pathFor('upload')}>Open workspace</Link>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void signOutEverywhere()}><Icon name="log-out" /> Sign out</button>
        </div>
      </header>

      <div className="page-heading">
        <div>
          <h1>Backup files</h1>
          <p>All the SF9 and SF10 saved in your account{loaded.status === 'ready' && loaded.updatedAt ? ` · last saved ${formatDateTime(loaded.updatedAt)}` : ''}.</p>
        </div>
        <span className="pill pill-blue">{state ? `${state.students.length} SF9 · ${state.sf10Students.length} SF10` : 'Cloud backup'}</span>
      </div>

      {loaded.status === 'loading' && <div className="info-strip" role="status"><Icon name="info" /><div><strong>Opening your backup…</strong></div></div>}
      {loaded.status === 'error' && (
        <div className="info-strip" role="alert"><Icon name="alert-circle" /><div><strong>No files to show</strong><p>{loaded.error}</p></div></div>
      )}

      {state && (
        <article className="card backup-files-card">
          <div className="backup-files-head">
            <div className="backup-files-tabs" role="tablist" aria-label="File type">
              {(['sf9', 'sf10'] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={kind === k} className="backup-files-tab" onClick={() => { setKind(k); clearFilters(); }}>
                  {k === 'sf9' ? 'SF9 report cards' : 'SF10 records'}
                  <span className="backup-files-count">{(k === 'sf9' ? state.students : state.sf10Students).length}</span>
                </button>
              ))}
            </div>
            <p className="backup-files-note">{state.className ? `${state.className} · ` : ''}{state.term} · {prettyYear(state.year)} · dated {formatDate(state.reportDate ? new Date(`${state.reportDate}T12:00:00`) : new Date())}</p>
          </div>
          <div className="backup-files-stats" role="group" aria-label="Show by result">
            {([['all', 'Total students'], ['passed', 'Passed'], ['failed', 'Failed']] as const).map(([value, text]) => (
              <button key={value} type="button" className={`backup-files-stat is-${value}`} aria-pressed={status === value} onClick={() => setStatus(value)}>
                <strong>{counts[value]}</strong>
                <span>{text}</span>
              </button>
            ))}
          </div>
          <div className="backup-files-bar">
            <div className="search-field">
              <Icon name="search" />
              <input type="search" placeholder="Find a learner or LRN…" aria-label="Find a learner" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {[
              { name: 'strand', all: 'All strands', value: strand, items: strands, set: (v: string) => { setStrand(v); setSection(''); } },
              { name: 'section', all: 'All sections', value: section, items: sections, set: setSection }
            ].map((f) => (
              <div className="select-wrap" key={f.name}>
                <select aria-label={`Filter by ${f.name}`} value={f.value} disabled={!f.items.length} onChange={(e) => f.set(e.target.value)}>
                  <option value="">{f.all}</option>
                  {f.items.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
                <Icon name="chevron-down" className="select-chevron" />
              </div>
            ))}
            {filtered && <button type="button" className="btn btn-secondary" onClick={clearFilters}>Clear</button>}
            <button type="button" className="btn btn-primary backup-files-all" disabled={!shown.length || busy !== null} onClick={() => void download(shown, 'all')}>
              <Icon name="download" /> {busy === 'all' ? 'Preparing…' : filtered ? `Download shown (${shown.length})` : 'Download all (ZIP by strand)'}
            </button>
          </div>
          <div className="table-scroll">
            <table className="reports-table backup-files-table">
              <caption className="sr-only">{label} saved in your cloud backup</caption>
              <thead><tr><th scope="col">Learner</th><th scope="col">LRN</th><th scope="col">Section</th><th scope="col" className="align-right">Download</th></tr></thead>
              <tbody>
                {shown.length === 0
                  ? <tr><td colSpan={4} className="table-empty">{list.length ? 'No learner matches these filters.' : `No ${label} are saved in your account yet.`}</td></tr>
                  : shown.map((s) => (
                    <tr key={s.id}>
                      <td><div className="report-student"><strong>{s.name}</strong></div></td>
                      <td>{s.lrn || '—'}</td>
                      <td>{info.get(s.id)!.section || '—'}</td>
                      <td className="align-right">
                        <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void download([s], String(s.id))}>
                          <Icon name="download" /> {busy === String(s.id) ? 'Preparing…' : 'PDF'}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="backup-files-foot" role="status">Showing {shown.length} of {list.length} learners</p>
        </article>
      )}
    </main>
  );
}
