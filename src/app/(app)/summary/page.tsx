'use client';

/** Class summary and ranking, with a CSV export. */

import { useMemo, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { failedSubjects } from '@/lib/sf9/quality';
import { computeRanks, semesterAverage } from '@/lib/domain/grading';
import { useAppState } from '@/lib/state/store';

function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // stop spreadsheet formula injection
  return `"${text.replace(/"/g, '""')}"`;
}

export default function SummaryPage() {
  const state = useAppState();
  const [strand, setStrand] = useState('');
  const [section, setSection] = useState('');
  const [query, setQuery] = useState('');
  const uniq = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const strands = useMemo(() => uniq(state.students.map((s) => s.strand)), [state.students]);
  const sections = useMemo(() => uniq(state.students.filter((s) => !strand || s.strand === strand).map((s) => s.section)), [state.students, strand]);
  // The rank is worked out inside the chosen strand and section, so a learner is compared with the classmates they really study with.
  const group = useMemo(() => state.students.filter((s) => (!strand || s.strand === strand) && (!section || s.section === section)), [state.students, strand, section]);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const ranks = computeRanks(group);
    return group.map((student) => {
      const info = ranks.get(student.id)!;
      const failed = failedSubjects(student).failed; // semesters whose general average is below 75
      return { student, rank: info.rank, first: semesterAverage(student, 'first'), second: semesterAverage(student, 'second'), general: info.average, failed,
        status: info.average === null ? 'Incomplete' : failed ? 'Failed' : 'Passed' };
    }).sort((a, b) => {
      if (a.rank === null && b.rank === null) return a.student.name.localeCompare(b.student.name);
      if (a.rank === null) return 1;
      if (b.rank === null) return -1;
      return a.rank - b.rank || a.student.name.localeCompare(b.student.name);
    });
  }, [group]);
  const shown = q ? rows.filter((r) => r.student.name.toLowerCase().includes(q) || String(r.student.lrn || '').toLowerCase().includes(q)) : rows;
  const ranked = rows.filter((r) => r.general !== null);
  const mean = ranked.length ? (ranked.reduce((sum, r) => sum + (r.general as number), 0) / ranked.length).toFixed(1) : '—';
  const fmt = (v: number | null) => (v === null ? '—' : String(v));
  const count = (status: string) => rows.filter((r) => r.status === status).length;

  function exportCsv() {
    const header = ['Rank', 'LRN', 'Learner', 'Semester 1 average', 'Semester 2 average', 'General average', 'Semesters below 75', 'Remarks'];
    const lines = [header, ...shown.map((r) => [r.rank ?? '', r.student.lrn || '', r.student.name, r.first ?? '', r.second ?? '', r.general ?? '', r.failed, r.status])];
    const blob = new Blob([`﻿${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `ranking-${[strand, section].filter(Boolean).join('-').replace(/\W+/g, '_') || 'all'}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <section className="page active" aria-labelledby="summary-title">
      <div className="page-heading">
        <div><h1 id="summary-title">Ranking</h1><p>Ranked by general average, within the strand and section you choose. Learners with a missing grade are listed but not ranked.</p></div>
        <button type="button" className="btn btn-secondary" onClick={exportCsv}>Export CSV</button>
      </div>
      <div className="sf10-filters" style={{ marginBottom: 14 }}>
        <div className="search-field sf10-search">
          <Icon name="search" />
          <input type="search" placeholder="Search LRN or name..." aria-label="Search learners by LRN or name" value={query} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="select-wrap select-wrap-sm">
          <select aria-label="Filter by strand" value={strand} disabled={!strands.length} onChange={(e) => { setStrand(e.target.value); setSection(''); }}>
            <option value="">All strands</option>
            {strands.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <Icon name="chevron-down" className="select-chevron" />
        </div>
        <div className="select-wrap select-wrap-sm">
          <select aria-label="Filter by section" value={section} disabled={!sections.length} onChange={(e) => setSection(e.target.value)}>
            <option value="">All sections</option>
            {sections.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <Icon name="chevron-down" className="select-chevron" />
        </div>
        {(strand || section || query) && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setStrand(''); setSection(''); setQuery(''); }}>Clear</button>}
      </div>
      <div className="stat-grid verify-stats">
        <article className="card stat-card compact"><div className="stat-label"><span>Learners</span></div><strong>{rows.length}</strong></article>
        <article className="card stat-card compact"><div className="stat-label"><span>Class average</span></div><strong>{mean}</strong></article>
        <article className="card stat-card compact"><div className="stat-label"><span>Passed</span></div><strong>{count('Passed')}</strong></article>
        <article className="card stat-card compact"><div className="stat-label"><span>Failed</span></div><strong>{count('Failed')}</strong></article>
        <article className="card stat-card compact"><div className="stat-label"><span>Incomplete</span></div><strong>{count('Incomplete')}</strong></article>
      </div>
      <article className="card">
        <div className="table-scroll"><table className="summary-table">
          <thead><tr><th scope="col">Rank</th><th scope="col">Learner</th><th scope="col">General average</th><th scope="col">Remarks</th><th scope="col">LRN</th><th scope="col">Sem 1</th><th scope="col">Sem 2</th><th scope="col">Semesters below 75</th></tr></thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={8}>{state.students.length ? 'No learners match. Try another search or filter.' : 'Upload a class first.'}</td></tr> : shown.map((r) => (
              <tr key={r.student.id}>
                <td>{r.rank === null ? '—' : r.rank}</td><th scope="row">{r.student.name}</th><td><strong>{fmt(r.general)}</strong></td>
                <td><span className={`pill ${r.status === 'Passed' ? 'pill-green' : r.status === 'Failed' ? 'pill-red' : 'pill-amber'}`}>{r.status}</span></td>
                <td>{r.student.lrn || ''}</td><td>{fmt(r.first)}</td><td>{fmt(r.second)}</td><td>{r.failed || ''}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </article>
    </section>
  );
}
