'use client';

/** Class ranking by general average, with filters. */

import { useMemo, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { failedSubjects } from '@/lib/sf9/quality';
import { computeRanks, semesterAverage } from '@/lib/domain/grading';
import { useAppState } from '@/lib/state/store';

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

  const scope = [strand, section].filter(Boolean).join(' · ') || 'All learners';
  const medal = (rank: number | null) => (rank !== null && rank <= 3 ? ` rank-${rank}` : '');

  return (
    <section className="page active" aria-labelledby="summary-title">
      <div className="page-heading">
        <div><h1 id="summary-title">Ranking</h1><p>Ranked by general average within the strand and section you choose. Learners with a missing grade are listed but not ranked.</p></div>
      </div>

      <div className="rank-stats">
        <article className="card rank-stat"><span>Learners</span><strong>{rows.length}</strong></article>
        <article className="card rank-stat"><span>Class average</span><strong>{mean}</strong></article>
        <article className="card rank-stat good"><span>Passed</span><strong>{count('Passed')}</strong></article>
        <article className="card rank-stat bad"><span>Failed</span><strong>{count('Failed')}</strong></article>
        <article className="card rank-stat warn"><span>Incomplete</span><strong>{count('Incomplete')}</strong></article>
      </div>

      <article className="card rank-card">
        <div className="rank-toolbar">
          <div className="search-field rank-search">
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

        <div className="rank-scroll">
          <table className="rank-table">
            <thead>
              <tr>
                <th scope="col" className="c-rank">Rank</th>
                <th scope="col">Learner</th>
                <th scope="col" className="c-num c-sem">Sem 1</th>
                <th scope="col" className="c-num c-sem">Sem 2</th>
                <th scope="col" className="c-num">General average</th>
                <th scope="col" className="c-status">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr><td colSpan={6} className="rank-empty">{state.students.length ? 'No learners match. Try another search or filter.' : 'Upload a class first.'}</td></tr>
              ) : shown.map((r) => (
                <tr key={r.student.id}>
                  <td className="c-rank"><span className={`rank-badge${medal(r.rank)}`}>{r.rank === null ? '—' : r.rank}</span></td>
                  <th scope="row" className="c-learner">
                    <span className="rank-name">{r.student.name}</span>
                    <span className="rank-sub">{[r.student.lrn, r.student.strand, r.student.section].filter(Boolean).join(' · ')}</span>
                  </th>
                  <td className="c-num c-sem">{fmt(r.first)}</td>
                  <td className="c-num c-sem">{fmt(r.second)}</td>
                  <td className="c-num"><strong className="rank-avg">{fmt(r.general)}</strong></td>
                  <td className="c-status"><span className={`pill ${r.status === 'Passed' ? 'pill-green' : r.status === 'Failed' ? 'pill-red' : 'pill-amber'}`}>{r.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="rank-foot">Showing {shown.length} of {rows.length} learner{rows.length === 1 ? '' : 's'} · {scope}</div>
      </article>
    </section>
  );
}
