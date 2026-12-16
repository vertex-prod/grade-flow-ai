'use client';

/** Step 2. SF9 report card: pick a learner, edit values on the page, fill in missing details, download (PDF/ZIP) or print. */

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useUi } from '@/components/layout/Providers';
import { downloadSf9Workbook } from '@/lib/sheet/export';
import { SheetEditor } from '@/components/sheet/SheetEditor';
import { sf9Cells, sf9TemplateFor } from '@/lib/sheet/sf9Cells';
import { printArea } from '@/lib/sheet/template';
import { downloadReportCards, printReportCards } from '@/lib/pdf/sf9';
import { approvedCount, reportContext } from '@/lib/domain/grading';
import { applySf9Details, emptySf9Details, sf9Issues, TRANSFER_DETAILS, type Sf9Details } from '@/lib/sf9/quality';
import { applyAttendance, applyObservedValues, askObservedValues } from '@/lib/sf9/observed';
import { learnerMeta } from '@/lib/sf10/record';
import { formatFileSize } from '@/lib/domain/format';
import { pathFor } from '@/lib/domain/routes';
import { getState, setState, useAppState } from '@/lib/state/store';
import type { Student } from '@/lib/domain/types';

export default function ReportCardPage() {
  const { toast } = useUi();
  const state = useAppState();
  const students = state.students;
  const total = students.length;
  const index = total ? Math.min(Math.max(0, state.previewIndex), total - 1) : 0;
  const student = students[index] ?? null;
  const context = useMemo(() => reportContext(state, { generatedAt: state.generatedAt || new Date() }), [state]);

  // When on, every change typed in the form is made for all the learners of this strand, not just the one on screen.
  const [applyAll, setApplyAll] = useState(false);
  const sheet = useMemo(() => (student ? sf9Cells(student, state, (message) => toast(message, 'error'), applyAll) : null), [student, state, toast, applyAll]);
  const sf9Area = useMemo(() => (sheet ? printArea(sheet.template) : { rows: 0, cols: 0 }), [sheet]);
  const sf9Pages = useMemo<[number, number][]>(() => [[0, sf9Area.rows]], [sf9Area]);
  const [query, setQuery] = useState('');
  const [strand, setStrand] = useState('');
  const [section, setSection] = useState('');
  const [level, setLevel] = useState('');
  const [quality, setQuality] = useState<'all' | 'check' | 'complete'>('all');
  const listRef = useRef<HTMLDivElement>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const metas = useMemo(() => new Map(students.map((s) => [s.id, learnerMeta(s, state)])), [students, state]);
  const issuesBy = useMemo(() => new Map(students.map((s) => [s.id, sf9Issues(s, state)])), [students, state]);
  const [details, setDetails] = useState<Sf9Details>(emptySf9Details);
  const [scope, setScope] = useState<'one' | 'shown' | 'all'>('shown');
  const [overwrite, setOverwrite] = useState(false);
  const [deciding, setDeciding] = useState<{ done: number; total: number; what: 'values' | 'attendance' } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const options = useMemo(() => {
    const uniq = (values: string[]) => [...new Set(values.filter(Boolean))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
    const all = [...metas.values()];
    return { strands: uniq(all.map((m) => m.strand)), sections: uniq(all.filter((m) => !strand || m.strand === strand).map((m) => m.section)), levels: uniq(all.flatMap((m) => m.levels)) };
  }, [metas, strand]);
  const needCheck = students.filter((s) => (issuesBy.get(s.id) ?? []).length > 0).length;
  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => students.filter((s) => {
    const m = metas.get(s.id)!;
    if (strand && m.strand !== strand) return false;
    if (section && m.section !== section) return false;
    if (level && !m.levels.includes(level)) return false;
    const count = (issuesBy.get(s.id) ?? []).length;
    if (quality === 'check' && !count) return false;
    if (quality === 'complete' && count) return false;
    return !q || s.name.toLowerCase().includes(q) || String(s.lrn || '').toLowerCase().includes(q) || String(s.roll).toLowerCase().includes(q);
  }), [students, metas, strand, section, level, q, quality, issuesBy]);
  const filtersOn = Boolean(q || strand || section || level || quality !== 'all');
  const visibleIndex = student ? filtered.findIndex((s) => s.id === student.id) : -1;
  const show = (st: Student | undefined) => { if (st) setState({ previewIndex: students.findIndex((x) => x.id === st.id) }); };
  // Tapping a learner in the list shows that report card and scrolls down to it.
  const open = (st: Student) => {
    show(st);
    window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 60);
  };
  const move = (offset: number) => show(filtered[Math.min(Math.max(0, visibleIndex + offset), filtered.length - 1)]);

  // When the filters hide the learner on screen, show the first match instead.
  useEffect(() => {
    if (filtered.length && visibleIndex === -1) show(filtered[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, visibleIndex]);
  useEffect(() => { listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }); }, [student?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const approved = approvedCount(students);

  const [busy, setBusy] = useState(false);
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null);
  const picked = new Set(state.selectedReportIds);
  const selectedStudents = students.filter((s) => picked.has(s.id));
  // One learner by default; when learners are checked in the list (or Select all is ticked), the buttons apply to all of them.
  const target = selectedStudents.length ? selectedStudents : student ? [student] : [];
  const pickedShown = filtered.filter((s) => picked.has(s.id)).length;
  useEffect(() => { if (selectAll.current) selectAll.current.indeterminate = pickedShown > 0 && pickedShown < filtered.length; });
  const toggle = (id: number, on: boolean) => setState((s) => ({ selectedReportIds: on ? [...new Set([...s.selectedReportIds, id])] : s.selectedReportIds.filter((x) => x !== id) }));

  // The real count only moves after each group of 50, so the bar creeps forward in between to keep it moving.
  const [creep, setCreep] = useState(0);
  useEffect(() => {
    setCreep(0);
    if (!deciding) return;
    const timer = window.setInterval(() => setCreep((c) => Math.min(c + 2, 45)), 500);
    return () => window.clearInterval(timer);
  }, [deciding?.done, deciding === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const percent = deciding ? Math.min(99, Math.round((Math.min(deciding.total, deciding.done + creep) / deciding.total) * 100)) : 0;
  const decideCount = (scope === 'one' ? (student ? 1 : 0) : scope === 'shown' ? filtered.length : total);
  async function decideValues(what: 'values' | 'attendance') {
    const ids = new Set((scope === 'one' ? (student ? [student] : []) : scope === 'shown' ? filtered : students).map((x) => x.id));
    const list = state.students.filter((s) => ids.has(s.id));
    if (!list.length) return;
    setDeciding({ done: 0, total: list.length, what });
    try {
      const { values, absences, error } = await askObservedValues(list, (done, all) => setDeciding({ done, total: all, what }));
      // Read the state again: the teacher may have kept editing while the AI worked.
      const first = what === 'values' ? applyObservedValues(getState().students, values, overwrite) : { students: getState().students, changed: 0 };
      const second = what === 'attendance' ? applyAttendance(first.students, absences, overwrite) : { students: first.students, changed: 0 };
      const result = { students: second.students, changed: first.changed + second.changed };
      const label = what === 'values' ? 'observed values' : 'attendance';
      setState({ students: result.students });
      const asked = list.length;
      if (error) toast(`The AI filled the ${label} of ${result.changed} of ${asked} learners, then stopped. ${error.message} Press the button again to finish the rest.`, result.changed ? 'info' : 'error');
      else toast(result.changed ? `The AI filled the ${label} of ${result.changed} learner${result.changed === 1 ? '' : 's'}. Please review them in Edit back.` : 'Nothing to change. The ${label} are already filled in (turn on "Replace values already filled in").', result.changed ? 'success' : 'info');
    } catch (error) {
      toast(`The AI could not decide the ${what === 'values' ? 'observed values' : 'attendance'}. ${(error as Error).message}`, 'error');
    } finally { setDeciding(null); }
  }

  async function download(list: Student[], single = false) {
    if (!list.length) { toast('Choose at least one learner first.', 'error'); return; }
    setBusy(true);
    try {
      const out = await downloadReportCards(list, context, state, { single, onProgress: (done, total) => setZip({ done, total }) });
      toast(single ? `Downloaded ${out.filename} (${formatFileSize(out.size)}).` : `Downloaded ${out.filename} (${formatFileSize(out.size)}): ${list.length} report cards, one folder per strand and one PDF per section.`);
    } catch (error) {
      toast(`The PDF could not be prepared. ${(error as Error).message}`, 'error');
    } finally { setBusy(false); setZip(null); }
  }

  async function print(list: Student[]) {
    if (!list.length) return;
    setBusy(true);
    try {
      await printReportCards(list, context, state);
      toast(`Opening the print dialog for ${list.length} report card${list.length === 1 ? '' : 's'} (Letter, landscape).`, 'info');
    } catch (error) {
      toast(`Printing could not start. ${(error as Error).message}`, 'error');
    } finally { setBusy(false); }
  }

  return (
    <section className="page active" aria-labelledby="report-preview-title">
      <div className="page-heading">
        <div><h1 id="report-preview-title">SF9 report card</h1></div>
        <span className={`pill ${approved === total ? 'pill-green' : 'pill-blue'}`}><Icon name="check-circle" /> <span>{approved} of {total} approved</span></span>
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
            <select aria-label="Filter by grade check" value={quality} onChange={(e) => setQuality(e.target.value as 'all' | 'check' | 'complete')}>
              <option value="all">All records</option>
              <option value="check">Needs checking ({needCheck})</option>
              <option value="complete">Complete ({total - needCheck})</option>
            </select>
            <Icon name="chevron-down" className="select-chevron" />
          </div>
          {filtersOn && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setQuery(''); setStrand(''); setSection(''); setLevel(''); setQuality('all'); }}>Clear</button>}
        </div>

        <div className="sf10-list-head">
          <label className="sf10-check">
            <input ref={selectAll} type="checkbox" disabled={!filtered.length} checked={filtered.length > 0 && pickedShown === filtered.length}
              aria-label={`Select all ${filtered.length} shown learners`} onChange={(e) => filtered.forEach((s) => toggle(s.id, e.target.checked))} />
            <span>{filtered.length} shown · {selectedStudents.length} selected</span>
          </label>
          <div className="student-pager">
            <button type="button" className="icon-btn" aria-label="Previous learner" disabled={visibleIndex <= 0} onClick={() => move(-1)}><Icon name="chevron-left" /></button>
            <span>{filtered.length ? `${visibleIndex + 1} of ${filtered.length}` : '0 of 0'}</span>
            <button type="button" className="icon-btn" aria-label="Next learner" disabled={visibleIndex < 0 || visibleIndex >= filtered.length - 1} onClick={() => move(1)}><Icon name="chevron-right" /></button>
          </div>
        </div>

        <div className="sf10-list" ref={listRef} role="listbox" aria-label="Learners">
          {filtered.length === 0
            ? <div className="sf10-list-empty">{total ? 'No learners match. Try another LRN, name or filter.' : 'Upload an SF9 file first.'}</div>
            : filtered.map((s) => {
              const m = metas.get(s.id)!;
              const active = student?.id === s.id;
              const list = issuesBy.get(s.id) ?? [];
              const count = list.length;
              return (
                <div key={s.id} className={`sf10-row${active ? ' active' : ''}${picked.has(s.id) ? ' picked' : ''}`} role="option" aria-selected={active} aria-current={active ? 'true' : undefined}>
                  <input type="checkbox" checked={picked.has(s.id)} aria-label={`Select ${s.name}`} onChange={(e) => toggle(s.id, e.target.checked)} />
                  <button type="button" className="sf10-row-main" onClick={() => open(s)}>
                    <strong>{s.lrn || s.roll || '—'}</strong>
                    <span>{s.name}</span>
                    <em>{[m.strand, m.section].filter(Boolean).join(' · ')}</em>
                  </button>
                  <span className={`sf10-quality ${count ? 'check' : 'ok'}`} title={count ? list.map((i) => i.text).join('\n') : 'Complete'}>
                    <i aria-hidden="true" />{count ? `${count} to check` : 'Complete'}
                  </span>
                </div>
              );
            })}
        </div>

        <div className="sf10-actions">
          <span className="sf10-target">{target.length > 1 ? `${target.length} learners checked` : target.length === 1 ? (selectedStudents.length ? '1 learner checked' : student?.name) : ''}</span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!target.length || busy} onClick={() => void download(target, target.length === 1)}>
            <Icon name="download" /> {zip && zip.total > 0 ? `Preparing section ${Math.min(zip.done + 1, zip.total)} of ${zip.total}…` : target.length > 1 ? `Download ZIP by strand (${target.length})` : 'PDF'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!filtered.length || busy} title="Downloads one Excel workbook like the school's own: a sheet per strand with a green learner-number cell that changes the learner inside Excel" onClick={async () => {
            setBusy(true);
            try {
              const list = target.length > 1 ? target : filtered;
              const out = await downloadSf9Workbook(list, state, `SF9_Excel_${list.length}-Learners.xlsx`);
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

      <details className="card sf10-edit" open={editOpen} onToggle={(e) => setEditOpen((e.target as HTMLDetailsElement).open)}>
        <summary><strong>Fill in missing details</strong> <span>School year, principal, adviser and certificate of transfer, for one learner or many at once</span></summary>
        {!total ? <p className="muted">This is available after you upload an SF9 file.</p> : (
          <div className="sf10-edit-body">
            <div className="sf10-edit-grid">
              {([
                ['year', 'School year, e.g. 2025-2026 (everyone)'], ['principal', 'Principal (everyone)'], ['adviser', 'Adviser']
              ] as [Exclude<keyof Sf9Details, 'transfer'>, string][]).map(([key, label]) => (
                <label key={key} className="sf10-field">
                  <span>{label}</span>
                  <input type="text" value={details[key]} placeholder={key === 'year' ? state.year : key === 'principal' ? state.school.principal : ''}
                    onChange={(e) => setDetails({ ...details, [key]: e.target.value })} />
                </label>
              ))}
              {TRANSFER_DETAILS.map(([key, label]) => (
                <label key={key} className="sf10-field">
                  <span>{label}</span>
                  <input type="text" value={details.transfer[key] ?? ''} onChange={(e) => setDetails({ ...details, transfer: { ...details.transfer, [key]: e.target.value } })} />
                </label>
              ))}
            </div>
            <div className="sf10-edit-actions">
              <div className="select-wrap select-wrap-sm">
                <select aria-label="Apply to" value={scope} onChange={(e) => setScope(e.target.value as 'one' | 'shown' | 'all')}>
                  <option value="one">This learner</option>
                  <option value="shown">All shown ({filtered.length})</option>
                  <option value="all">Everyone ({total})</option>
                </select>
                <Icon name="chevron-down" className="select-chevron" />
              </div>
              <label className="sf10-check"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /><span>Replace values already filled in</span></label>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => {
                const ids = new Set((scope === 'one' ? (student ? [student] : []) : scope === 'shown' ? filtered : students).map((x) => x.id));
                const result = applySf9Details(state.students, ids, details, overwrite);
                const school = { ...state.school, principal: details.principal.trim() || state.school.principal };
                const globalChange = Boolean(details.year.trim() || details.principal.trim());
                setState({ students: result.students, school, year: details.year.trim() || state.year });
                toast(result.changed || globalChange ? `Updated ${result.changed} learner${result.changed === 1 ? '' : 's'}${globalChange ? ' and the school details' : ''}.` : 'Nothing to change. The fields were empty, or already filled in (turn on "Replace values already filled in").', result.changed || globalChange ? 'success' : 'info');
              }}>Apply</button>
            </div>
            <div className="sf9-ai-block">
              <div className="sf9-ai-head"><Icon name="sparkles" /><div><strong>Let the AI draft the rest</strong><span>Uses the learners and the &quot;Replace values already filled in&quot; choice above. Draft only: review it before printing.</span></div></div>
              <div className="sf9-ai-grid">
              <div className="sf9-ai-item"><button type="button" className={`btn btn-secondary btn-sm btn-ai${deciding?.what === 'values' ? ' working' : ''}`} disabled={Boolean(deciding) || !decideCount} aria-busy={deciding?.what === 'values'} style={deciding?.what === 'values' ? ({ '--ai-progress': `${percent}%` } as React.CSSProperties) : undefined} onClick={() => void decideValues('values')}
                title="The AI drafts the observed values (AO, SO, RO, NO) from each learner's grades. Attendance is not changed.">
                <Icon name="sparkles" className="ai-sparkle" />
                {deciding?.what === 'values' ? <span>The AI is deciding · <strong className="ai-percent">{percent}%</strong>{deciding.total > 1 ? ` (${deciding.done} of ${deciding.total})` : ''}</span> : `Decide observed values with AI (${decideCount})`}
              </button><small>Observed values (AO, SO, RO, NO) for every quarter, based on grades.</small></div>
              <div className="sf9-ai-item"><button type="button" className={`btn btn-secondary btn-sm btn-ai${deciding?.what === 'attendance' ? ' working' : ''}`} disabled={Boolean(deciding) || !decideCount} aria-busy={deciding?.what === 'attendance'} style={deciding?.what === 'attendance' ? ({ '--ai-progress': `${percent}%` } as React.CSSProperties) : undefined} onClick={() => void decideValues('attendance')}
                title="The AI drafts the monthly attendance (school days, days present and absent) from each learner's grades. Observed values are not changed.">
                <Icon name="sparkles" className="ai-sparkle" />
                {deciding?.what === 'attendance' ? <span>The AI is deciding · <strong className="ai-percent">{percent}%</strong>{deciding.total > 1 ? ` (${deciding.done} of ${deciding.total})` : ''}</span> : `Decide attendance with AI (${decideCount})`}
              </button><small>School days, days present and days absent for every month, based on grades.</small></div>
              </div>
            </div>
          </div>
        )}
      </details>

      {student && (issuesBy.get(student.id) ?? []).length > 0 && (
        <div className="sf10-issues" role="status">
          <Icon name="alert-triangle" />
          <div><strong>Needs checking</strong><ul>{(issuesBy.get(student.id) ?? []).map((i) => <li key={i.text}>{i.text}</li>)}</ul></div>
          {(issuesBy.get(student.id) ?? []).some((i) => i.kind !== 'grade') && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditOpen(true)}>Fill in details</button>}
          {(issuesBy.get(student.id) ?? []).some((i) => i.kind === 'grade') && <Link className="btn btn-secondary btn-sm" href={pathFor('verification')}>Fix grades</Link>}
        </div>
      )}

      <div className="preview-canvas" ref={previewRef} style={{ scrollMarginTop: 'calc(var(--header-height, 60px) + 12px)' }}>
        <div className="preview-column">
          <div className="preview-bar">
            <div className="preview-who" title={student?.name}>{student ? <><strong>{student.name}</strong><span>{student.lrn}</span></> : null}</div>
            <button type="button" className={`btn btn-sm ${applyAll ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={applyAll} disabled={!student}
              title="When on, anything you change in the form is applied to all the learners of this strand. The learner's own name, age, sex, LRN and section stay as they are."
              onClick={() => {
                const next = !applyAll;
                setApplyAll(next);
                const same = students.filter((x) => sheet && sf9TemplateFor(x, state) === sheet.template).length;
                toast(next ? `Every change now applies to all ${same} learners of this strand. Name, age, sex, LRN and section stay per learner.` : 'Changes apply to this learner only.', 'info');
              }}>
              <Icon name="users" /> Apply to all: {applyAll ? 'On' : 'Off'}
            </button>
            <div className="student-pager">
              <button type="button" className="icon-btn" aria-label="Previous learner" disabled={visibleIndex <= 0} onClick={() => move(-1)}><Icon name="chevron-left" /></button>
              <span>{filtered.length ? `${visibleIndex + 1} of ${filtered.length}` : '0 of 0'}</span>
              <button type="button" className="icon-btn" aria-label="Next learner" disabled={visibleIndex < 0 || visibleIndex >= filtered.length - 1} onClick={() => move(1)}><Icon name="chevron-right" /></button>
            </div>
          </div>
          <div className="preview-label"><strong>SF9 · Excel form</strong><span>Click a cell and type. Arrow keys, Tab and Enter move around like Excel; you can paste from Excel too.</span><span>Letter landscape, fit to width</span></div>
          {student && sheet
            ? <SheetEditor key={student.id} label="SF9" template={sheet.template} bindings={sheet.bindings} pages={sf9Pages} cols={sf9Area.cols} imageUrls={[state.school.logo || '/assets/sf9-seal.png']} />
            : <p className="sf10-incomplete" role="status">No learners yet. Upload an SF9 file first.</p>}
        </div>
      </div>
    </section>
  );
}
