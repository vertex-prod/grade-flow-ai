'use client';

/** Class ranking by general average, with filters and an Excel download of the learners shown. */

import { useMemo, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useUi } from '@/components/layout/Providers';
import { PASSING_GRADE, subjectsFor } from '@/lib/domain/curriculum';
import { formatFileSize, safeFilename } from '@/lib/domain/format';
import { failedSubjects } from '@/lib/sf9/quality';
import { computeRanks, semesterAverage } from '@/lib/domain/grading';
import { buildRankingXlsx } from '@/lib/sheet/ranking';
import { logActivity } from '@/lib/state/activity';
import { useAppState } from '@/lib/state/store';
import { saveBlob } from '@/lib/ui/download';
import type { Student } from '@/lib/domain/types';

interface Row { student: Student; rank: number | null; first: number | null; second: number | null; general: number | null; status: string }

const grade = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const total = (map: Record<string, number | null | undefined> | undefined) => Object.values(map ?? {}).reduce<number>((sum, v) => sum + (Number.isInteger(v) ? (v as number) : 0), 0);

/** What the learner's name opens: who they are, how they rank, and every grade of the year. */
function Profile({ row, of }: { row: Row; of: number }) {
  const { student: s } = row;
  const subjects = subjectsFor(s.strand);
  const a = s.attendance;
  const days = total(a?.schoolDays), present = total(a?.months), absent = total(a?.absent);
  const fact = (label: string, value: string | number | null | undefined) => <div key={label}><dt>{label}</dt><dd>{value === null || value === undefined || value === '' ? '—' : value}</dd></div>;
  return (
    <div className="rank-profile">
      <dl className="rank-facts">
        {fact('LRN', s.lrn)}{fact('Strand', s.strand)}{fact('Section', s.section)}{fact('Age', s.age)}{fact('Sex', s.sex)}{fact('Adviser', s.adviser)}
      </dl>
      <div className="rank-summary">
        <div><span>Rank</span><strong>{row.rank === null ? '—' : `${row.rank} of ${of}`}</strong></div>
        <div><span>Sem 1</span><strong>{row.first ?? '—'}</strong></div>
        <div><span>Sem 2</span><strong>{row.second ?? '—'}</strong></div>
        <div><span>General average</span><strong>{row.general ?? '—'}</strong></div>
        <div><span>Remarks</span><strong><span className={`pill ${row.status === 'Passed' ? 'pill-green' : row.status === 'Failed' ? 'pill-red' : 'pill-amber'}`}>{row.status}</span></strong></div>
      </div>
      <div className="rank-grades-wrap">
      {(['first', 'second'] as const).map((sem) => {
        const list = subjects.filter((x) => x.semester === sem);
        if (!list.length) return null;
        const [q1, q2] = list[0].quarters;
        const labels = sem === 'first' ? ['Q1', 'Q2'] : ['Q3', 'Q4'];
        return (
          <section key={sem}>
            <h3><span>{sem === 'first' ? 'First semester' : 'Second semester'}</span><em>General average {(sem === 'first' ? row.first : row.second) ?? '—'}</em></h3>
            <table className="rank-grades">
              <colgroup><col /><col className="gq" /><col className="gq" /><col className="gq" /></colgroup>
              <thead><tr><th scope="col">Subject</th><th scope="col">{labels[0]}</th><th scope="col">{labels[1]}</th><th scope="col">Final</th></tr></thead>
              <tbody>
                {list.map((sub) => {
                  const g = s.grades[sub.key] ?? {};
                  const final = grade((g as Record<string, unknown>).final);
                  const low = final !== null && final < PASSING_GRADE;
                  return (
                    <tr key={sub.key} className={low ? 'fail' : ''}>
                      <th scope="row">{sub.name}</th>
                      <td>{grade((g as Record<string, unknown>)[q1]) ?? '—'}</td><td>{grade((g as Record<string, unknown>)[q2]) ?? '—'}</td>
                      <td className={low ? 'low' : ''}><strong>{final ?? '—'}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
      </div>
      {days > 0 && <p className="rank-attendance">Attendance: {days} school days · {present} present · {absent} absent</p>}
    </div>
  );
}

export default function SummaryPage() {
  const state = useAppState();
  const { toast, openModal } = useUi();
  const [exporting, setExporting] = useState(false);
  const [strand, setStrand] = useState('');
  const [section, setSection] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'' | 'Passed' | 'Failed' | 'Incomplete'>(''); // set by clicking a summary card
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
  const shown = rows.filter((r) => (!status || r.status === status) && (!q || r.student.name.toLowerCase().includes(q) || String(r.student.lrn || '').toLowerCase().includes(q)));
  const ranked = rows.filter((r) => r.general !== null);
  const mean = ranked.length ? (ranked.reduce((sum, r) => sum + (r.general as number), 0) / ranked.length).toFixed(1) : '—';
  const fmt = (v: number | null) => (v === null ? '—' : String(v));
  const count = (status: string) => rows.filter((r) => r.status === status).length;

  const scope = [strand, section, status].filter(Boolean).join(' · ') || 'All learners';
  const medal = (rank: number | null) => (rank !== null && rank <= 3 ? ` rank-${rank}` : '');

  /** Downloads the learners shown in the table (after the filters and search) as an Excel sheet. */
  async function exportExcel() {
    if (!shown.length) return;
    setExporting(true);
    try {
      const rows = shown.map((r) => ({ rank: r.rank, name: r.student.name, lrn: r.student.lrn || '', strand: r.student.strand || '', section: r.student.section || '', first: r.first, second: r.second, general: r.general, status: r.status }));
      const bytes = await buildRankingXlsx(rows);
      const filename = `Ranking_${safeFilename([strand, section].filter(Boolean).join(' ') || state.className || 'Class')}.xlsx`;
      const out = saveBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
      logActivity('generate', 'Downloaded ranking Excel', `${shown.length} learner${shown.length === 1 ? '' : 's'}`);
      toast(`Downloaded ${out.filename} (${formatFileSize(out.size)}): ${shown.length} learner${shown.length === 1 ? '' : 's'}.`);
    } catch (error) {
      toast(`The Excel file could not be prepared. ${(error as Error).message}`, 'error');
    } finally { setExporting(false); }
  }

  return (
    <section className="page active" aria-labelledby="summary-title">
      <div className="page-heading">
        <div><h1 id="summary-title">Ranking</h1><p>Ranked by general average within the strand and section you choose. Learners with a missing grade are listed but not ranked.</p></div>
      </div>

      <div className="rank-stats">
        <button type="button" className={`card rank-stat clickable${status === '' ? ' on' : ''}`} aria-pressed={status === ''} title="Show every learner" onClick={() => setStatus('')}><span>Learners</span><strong>{rows.length}</strong></button>
        <article className="card rank-stat"><span>Class average</span><strong>{mean}</strong></article>
        <button type="button" className={`card rank-stat good clickable${status === 'Passed' ? ' on' : ''}`} aria-pressed={status === 'Passed'} title="Show only the learners who passed" onClick={() => setStatus(status === 'Passed' ? '' : 'Passed')}><span>Passed</span><strong>{count('Passed')}</strong></button>
        <button type="button" className={`card rank-stat bad clickable${status === 'Failed' ? ' on' : ''}`} aria-pressed={status === 'Failed'} title="Show only the learners who failed" onClick={() => setStatus(status === 'Failed' ? '' : 'Failed')}><span>Failed</span><strong>{count('Failed')}</strong></button>
        <button type="button" className={`card rank-stat warn clickable${status === 'Incomplete' ? ' on' : ''}`} aria-pressed={status === 'Incomplete'} title="Show only the learners with a missing grade" onClick={() => setStatus(status === 'Incomplete' ? '' : 'Incomplete')}><span>Incomplete</span><strong>{count('Incomplete')}</strong></button>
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
          {(strand || section || query || status) && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setStrand(''); setSection(''); setQuery(''); setStatus(''); }}>Clear</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={!shown.length || exporting} title="Download the learners shown in the table as an Excel file: rank, learner, LRN, strand, section, Sem 1, Sem 2, general average and remarks" onClick={() => void exportExcel()}><Icon name="download" /> {exporting ? 'Preparing…' : 'Download Excel'}</button>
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
                    <button type="button" className="rank-name rank-link" title="See this learner's information" onClick={() => openModal({ title: r.student.name, body: <Profile row={r} of={ranked.length} />, hideCancel: true, confirmLabel: 'Close', tone: 'primary' })}>{r.student.name}</button>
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
