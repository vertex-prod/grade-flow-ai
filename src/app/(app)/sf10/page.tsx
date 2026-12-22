'use client';

/** Step 3. SF10 permanent record: pick a learner, edit values on the page, download or print. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useUi } from '@/components/layout/Providers';
import { downloadSf10Workbook } from '@/lib/sheet/export';
import { showActiveRow } from '@/lib/ui/scrollWithin';
import { goToSheet, SheetEditor } from '@/components/sheet/SheetEditor';
import { missingDetailCell, sf10Cells } from '@/lib/sheet/sf10Cells';
import { printArea, SF10_PAGES } from '@/lib/sheet/template';
import { downloadSf10, printSf10 } from '@/lib/pdf/sf10';
import { formatFileSize } from '@/lib/domain/format';
import { reportStateForWork } from '@/lib/domain/reportDate';
import { ReportDateField } from '@/components/ui/ReportDateField';
import { learnerMeta, sf10Source } from '@/lib/sf10/record';
import { expectedSemesters, failedSubjects, learnerIssues } from '@/lib/sf10/quality';
import { setState, useAppState } from '@/lib/state/store';
import { logActivity } from '@/lib/state/activity';
import type { Student } from '@/lib/domain/types';

const slug = (value: string) => value.replace(/[^\x20-\x7E]/g, '?').replace(/\W+/g, '-').replace(/^-+|-+$/g, '') || 'SF10';

export default function Sf10Page() {
  const { toast } = useUi();
  const state = useAppState();
  const source = sf10Source(state);
  const [query, setQuery] = useState('');
  const [strand, setStrand] = useState('');
  const [section, setSection] = useState('');
  const [level, setLevel] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null);
  const [quality, setQuality] = useState<'all' | 'check' | 'complete'>('all');
  const [passing, setPassing] = useState<'all' | 'failed' | 'clean'>('all');
  const selectAll = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const metas = useMemo(() => new Map(source.map((s) => [s.id, learnerMeta(s, state)])), [source, state]);
  const options = useMemo(() => {
    const uniq = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const all = [...metas.values()];
    return { strands: uniq(all.map((m) => m.strand)), sections: uniq(all.filter((m) => !strand || m.strand === strand).map((m) => m.section)), levels: uniq(all.flatMap((m) => m.levels)) };
  }, [metas, strand]);

  const expected = useMemo(() => expectedSemesters(source), [source]);
  const issues = useMemo(() => new Map(source.map((s) => [s.id, learnerIssues(s, state, expected)])), [source, state, expected]);
  const failsBy = useMemo(() => new Map(source.map((s) => [s.id, failedSubjects(s, state)])), [source, state]);
  const failedCount = source.filter((s) => (failsBy.get(s.id)?.failed ?? 0) > 0).length;
  const cleanCount = source.filter((s) => { const f = failsBy.get(s.id); return !!f && f.graded && f.failed === 0; }).length;
  const needCheck = source.filter((s) => (issues.get(s.id) ?? []).length > 0).length;
  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => source.filter((s) => {
    const m = metas.get(s.id)!;
    if (strand && m.strand !== strand) return false;
    if (section && m.section !== section) return false;
    if (level && !m.levels.includes(level)) return false;
    const count = (issues.get(s.id) ?? []).length;
    if (quality === 'check' && !count) return false;
    if (quality === 'complete' && count) return false;
    const f = failsBy.get(s.id);
    if (passing === 'failed' && !(f && f.failed > 0)) return false;
    if (passing === 'clean' && !(f && f.graded && f.failed === 0)) return false;
    return !q || s.name.toLowerCase().includes(q) || s.lrn.toLowerCase().includes(q);
  }), [source, metas, strand, section, level, q, quality, issues, passing, failsBy]);

  const current = source[Math.min(Math.max(0, state.sf10Index), Math.max(0, source.length - 1))] ?? null;
  // When on, every change typed in the form is made for all the learners of the list, not just the one on screen.
  const [applyAll, setApplyAll] = useState(false);
  const sheet = useMemo(() => (current ? sf10Cells(current, state, (message) => toast(message, 'error'), applyAll) : null), [current, state, toast, applyAll]);
  const visibleIndex = current ? filtered.findIndex((s) => s.id === current.id) : -1;
  const show = (student: Student | undefined) => { if (student) setState({ sf10Index: source.findIndex((s) => s.id === student.id) }); };
  // Tapping a learner in the list shows that record and scrolls down to it.
  const open = (student: Student) => {
    show(student);
    window.setTimeout(() => sheetRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 60);
  };

  // When the filters hide the learner on screen, show the first match instead.
  useEffect(() => {
    if (filtered.length && visibleIndex === -1) show(filtered[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, visibleIndex]);

  // Left / Right arrow keys move between learners (not while typing in a box).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      show(filtered[visibleIndex + (event.key === 'ArrowRight' ? 1 : -1)]);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const pickedSet = new Set(picked);
  const pickedShown = filtered.filter((s) => pickedSet.has(s.id)).length;
  const selectedStudents = source.filter((s) => pickedSet.has(s.id));
  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = pickedShown > 0 && pickedShown < filtered.length;
  });
  useEffect(() => { // keep the active row in view when using prev/next
    showActiveRow(listRef.current);
  }, [current?.id]);

  const filtersOn = Boolean(q || strand || section || level || quality !== 'all' || passing !== 'all');
  const currentIssues = current ? issues.get(current.id) ?? [] : [];
  const toggle = (id: number, on: boolean) => setPicked((p) => (on ? [...new Set([...p, id])] : p.filter((x) => x !== id)));

  async function download(students: Student[]) {
    if (!students.length) { toast('Choose at least one learner first.', 'error'); return; }
    setBusy(true);
    // e.g. SF10_UI-FA-ABM12-1_Princess-Cullo.pdf for one learner, or a ZIP by strand & section for several
    const one = students.length === 1;
    const filename = one
      ? `SF10_${slug(metas.get(students[0].id)?.section || state.section)}_${slug(students[0].name)}.pdf`
      : `SF10_${selectedStudents.length ? 'Selected' : 'Class'}_${students.length}-Records.zip`;
    try {
      const at = new Date();
      const dated = reportStateForWork(state, at);
      const out = await downloadSf10(students, dated, { filename, single: one, onProgress: (done, total) => setZip({ done, total }) });
      logActivity('generate', one ? 'Downloaded SF10 record' : 'Downloaded SF10 records', one ? students[0].name : `${students.length} learners`, at);
      toast(one ? `Downloaded ${out.filename} (${formatFileSize(out.size)}).` : `Downloaded ${out.filename} (${formatFileSize(out.size)}): ${students.length} SF10 records, one folder per strand and one PDF per section.`);
    }
    catch { toast('PDF support did not load. Reload the page and try again.', 'error'); }
    finally { setBusy(false); setZip(null); }
  }

  // One learner by default; when learners are checked in the list (or Select all is ticked), the buttons apply to all of them.
  const target = selectedStudents.length ? selectedStudents : current ? [current] : [];

  async function print(students: Student[]) {
    if (!students.length) return;
    setBusy(true);
    try {
      const at = new Date();
      await printSf10(students, reportStateForWork(state, at));
      logActivity('generate', students.length === 1 ? 'Printed SF10 record' : 'Printed SF10 records', students.length === 1 ? students[0].name : `${students.length} learners`, at);
      toast(`Opening the print dialog for ${students.length} SF10 record${students.length === 1 ? '' : 's'} (Folio 8.5 x 13).`, 'info');
    } catch { toast('Printing could not start. Reload the page and try again.', 'error'); }
    finally { setBusy(false); }
  }

  return (
    <section className="page active" aria-labelledby="sf10-page-title">
      <div className="page-heading">
        <div><h1 id="sf10-page-title">SF10 permanent record</h1></div>
        <span className="pill pill-blue">{source.length} learner{source.length === 1 ? '' : 's'}{needCheck ? ` · ${needCheck} to check` : ' · all complete'}</span>
      </div>

      <div className="card sf10-browser">
        <div className="sf10-filters">
          <div className="search-field sf10-search">
            <Icon name="search" />
            <input type="search" placeholder="Search LRN or name..." aria-label="Search learners by LRN or name" value={query} autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && filtered.length) { e.preventDefault(); show(filtered[0]); } }} />
          </div>
          {[
            { label: 'Strand', value: strand, set: (v: string) => { setStrand(v); setSection(''); }, items: options.strands },
            { label: 'Section', value: section, set: setSection, items: options.sections },
            { label: 'Grade level', value: level, set: setLevel, items: options.levels }
          ].map((f) => (
            <div className="select-wrap select-wrap-sm" key={f.label}>
              <select aria-label={`Filter by ${f.label.toLowerCase()}`} value={f.value} disabled={!f.items.length} onChange={(e) => f.set(e.target.value)}>
                <option value="">{f.label === 'Grade level' ? 'All grade levels' : `All ${f.label.toLowerCase()}s`}</option>
                {f.items.map((it) => <option key={it} value={it}>{f.label === 'Grade level' ? `Grade ${it}` : it}</option>)}
              </select>
              <Icon name="chevron-down" className="select-chevron" />
            </div>
          ))}
          <div className="select-wrap select-wrap-sm">
            <select aria-label="Filter by record check" value={quality} onChange={(e) => setQuality(e.target.value as 'all' | 'check' | 'complete')}>
              <option value="all">All records</option>
              <option value="check">Needs checking ({needCheck})</option>
              <option value="complete">Complete ({source.length - needCheck})</option>
            </select>
            <Icon name="chevron-down" className="select-chevron" />
          </div>
          <div className="select-wrap select-wrap-sm">
            <select aria-label="Filter by failed grades" value={passing} onChange={(e) => setPassing(e.target.value as 'all' | 'failed' | 'clean')}>
              <option value="all">All learners</option>
              <option value="failed">Failed ({failedCount})</option>
              <option value="clean">Passed ({cleanCount})</option>
            </select>
            <Icon name="chevron-down" className="select-chevron" />
          </div>
          {filtersOn && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setQuery(''); setStrand(''); setSection(''); setLevel(''); setQuality('all'); setPassing('all'); }}>Clear</button>}
        </div>

        <div className="sf10-list-head">
          <label className="sf10-check">
            <input ref={selectAll} type="checkbox" disabled={!filtered.length} checked={filtered.length > 0 && pickedShown === filtered.length}
              aria-label={`Select all ${filtered.length} shown learners`} onChange={(e) => filtered.forEach((s) => toggle(s.id, e.target.checked))} />
            <span>{filtered.length} shown · {picked.length} selected</span>
          </label>
          <div className="student-pager">
            <button type="button" className="icon-btn" aria-label="Previous learner" disabled={visibleIndex <= 0} onClick={() => show(filtered[visibleIndex - 1])}><Icon name="chevron-left" /></button>
            <span>{filtered.length ? `${visibleIndex + 1} of ${filtered.length}` : '0 of 0'}</span>
            <button type="button" className="icon-btn" aria-label="Next learner" disabled={visibleIndex < 0 || visibleIndex >= filtered.length - 1} onClick={() => show(filtered[visibleIndex + 1])}><Icon name="chevron-right" /></button>
          </div>
        </div>

        <div className="sf10-list" ref={listRef} role="listbox" aria-label="Learners">
          {filtered.length === 0
            ? <div className="sf10-list-empty">{source.length ? 'No learners match. Try another LRN, name or filter.' : 'Upload an SF10 file first.'}</div>
            : filtered.map((s) => {
              const m = metas.get(s.id)!;
              const active = current?.id === s.id;
              const list = issues.get(s.id) ?? [];
              return (
                <div key={s.id} className={`sf10-row${active ? ' active' : ''}${pickedSet.has(s.id) ? ' picked' : ''}`} role="option" aria-selected={active} aria-current={active ? 'true' : undefined}>
                  <input type="checkbox" checked={pickedSet.has(s.id)} aria-label={`Select ${s.name}`} onChange={(e) => toggle(s.id, e.target.checked)} />
                  <button type="button" className="sf10-row-main" onClick={() => open(s)}>
                    <strong>{s.lrn || '—'}</strong>
                    <span>{s.name}</span>
                    <em>{[m.strand, m.section].filter(Boolean).join(' · ')}</em>
                  </button>
                  <div className="sf10-badges">
                    {(failsBy.get(s.id)?.failed ?? 0) > 0 && <span className="sf10-quality failed" title={`General average below 75 in ${failsBy.get(s.id)!.failed} semester${failsBy.get(s.id)!.failed === 1 ? '' : 's'}`}><i aria-hidden="true" />Failed</span>}
                    <span className={`sf10-quality ${list.length ? 'check' : 'ok'}`} title={list.length ? list.map((i) => i.text).join('\n') : 'Complete'}>
                      <i aria-hidden="true" />{list.length ? `${list.length} to check` : 'Complete'}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>

        <div className="sf10-actions">
          <span className="sf10-target">{target.length > 1 ? `${target.length} learners checked` : target.length === 1 ? (selectedStudents.length ? '1 learner checked' : current?.name) : ''}</span>
          <ReportDateField label="Date created" title="Pick the day you worked on SF9 or SF10 (Automatic follows your latest work). Blank Date Issued cells print this date; dates already on a record stay as they are." />
          <button type="button" className="btn btn-secondary btn-sm" disabled={!target.length || busy}
            onClick={() => void download(target)}>
            <Icon name="download" /> {zip && zip.total > 0 ? `Preparing section ${Math.min(zip.done + 1, zip.total)} of ${zip.total}…` : target.length > 1 ? `Download ZIP by strand (${target.length})` : 'PDF'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!filtered.length || busy} title="Downloads one Excel workbook like the school's own: a sheet per strand with a green learner-number cell that changes the learner inside Excel" onClick={async () => {
            setBusy(true);
            try {
              const list = target.length > 1 ? target : filtered;
              const at = new Date();
              const out = await downloadSf10Workbook(list, reportStateForWork(state, at), `SF10_Excel_${list.length}-Learners.xlsx`);
              logActivity('generate', 'Downloaded SF10 Excel workbook', `${list.length} learner${list.length === 1 ? '' : 's'}`, at);
              toast(`Downloaded ${out.filename} (${formatFileSize(out.size)}). Open it in Excel and type a learner number in the green cell to change learner.`);
            } catch { toast('The Excel file could not be made. Reload the page and try again.', 'error'); } finally { setBusy(false); }
          }}>
            <Icon name="file-sheet" /> Excel{target.length > 1 ? ` (${target.length})` : ''}
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!target.length || busy} onClick={() => void print(target)}>
            <Icon name="printer" /> Print{target.length > 1 ? ` (${target.length})` : ''}
          </button>
        </div>
      </div>

      {current && currentIssues.length > 0 && (
        <div className="sf10-issues" role="status">
          <Icon name="alert-triangle" />
          <div><strong>Needs checking</strong><ul>{currentIssues.map((i) => {
            // The LRN, the school name or year, or else the first grade still missing.
            const ref = i.kind === 'lrn' ? 'C9' : i.kind === 'details' && sheet ? missingDetailCell(sheet.bindings) : undefined;
            return <li key={i.text}><button type="button" className="sf10-issue-link" title="Go to this part of the form" onClick={() => goToSheet(ref)}>{i.text}</button></li>;
          })}</ul></div>
        </div>
      )}

      <div className="preview-canvas" ref={sheetRef} style={{ scrollMarginTop: 'calc(var(--header-height, 60px) + 12px)' }}>
        <div className="preview-column">
          <div className="preview-bar">
            <div className="preview-who" title={current?.name}>{current && visibleIndex !== -1 ? <><strong>{current.name}</strong><span>{current.lrn}</span></> : null}</div>
            <button type="button" className={`btn btn-sm ${applyAll ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={applyAll} disabled={!current || visibleIndex === -1}
              title="When on, anything you change in the form is applied to all the learners. The learner's own name, birth date, LRN and sex stay as they are."
              onClick={() => {
                const next = !applyAll;
                setApplyAll(next);
                toast(next ? `Every change now applies to all ${source.length} learners. Name, birth date, LRN and sex stay per learner.` : 'Changes apply to this learner only.', 'info');
              }}>
              <Icon name="users" /> Apply to all: {applyAll ? 'On' : 'Off'}
            </button>
            <div className="student-pager">
              <button type="button" className="icon-btn" aria-label="Previous learner" disabled={visibleIndex <= 0} onClick={() => show(filtered[visibleIndex - 1])}><Icon name="chevron-left" /></button>
              <span>{`${visibleIndex + 1} of ${filtered.length}`}</span>
              <button type="button" className="icon-btn" aria-label="Next learner" disabled={visibleIndex >= filtered.length - 1} onClick={() => show(filtered[visibleIndex + 1])}><Icon name="chevron-right" /></button>
            </div>
          </div>
          {current && visibleIndex !== -1 && <div className="preview-label"><strong>SF10 · Excel form</strong><span>Click a cell and type. Arrow keys, Tab and Enter move around like Excel; you can paste from Excel too.</span><span>Folio portrait, fit to page</span></div>}
          {current && visibleIndex !== -1
            ? (sheet && <SheetEditor label="SF10" template={sheet.template} bindings={sheet.bindings} pages={SF10_PAGES} cols={printArea(sheet.template).cols} imageUrls={['/assets/deped-logo.png', '/assets/deped-seal.png']} imageAlts={['Department of Education logo', 'Department of Education seal']} />)
            : <p className="sf10-incomplete" role="status">{source.length ? 'No learner to show. Change the search or filters.' : 'No learners yet. Upload an SF10 file first.'}</p>}
        </div>
      </div>
    </section>
  );
}
