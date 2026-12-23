'use client';

/** Step 2. SF9 report card: pick a learner, edit values on the page, fill in missing details, download (PDF/ZIP) or print. */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useUi } from '@/components/layout/Providers';
import { downloadSf9Workbook } from '@/lib/sheet/export';
import { goToSheet, SheetEditor } from '@/components/sheet/SheetEditor';
import { sf9Cells, sf9TemplateFor } from '@/lib/sheet/sf9Cells';
import { showActiveRow } from '@/lib/ui/scrollWithin';
import { printArea } from '@/lib/sheet/template';
import { downloadReportCards, printReportCards } from '@/lib/pdf/sf9';
import { reportContext } from '@/lib/domain/grading';
import { failedSubjects, sf9Issues, type Issue } from '@/lib/sf9/quality';
import { applyAttendance, applyObservedValues, askObservedValues } from '@/lib/sf9/observed';
import { learnerMeta } from '@/lib/sf10/record';
import { formatFileSize } from '@/lib/domain/format';
import { reportStateForWork } from '@/lib/domain/reportDate';
import { ReportDateField } from '@/components/ui/ReportDateField';
import { pathFor } from '@/lib/domain/routes';
import { currentAccount, getState, setState, useAppState } from '@/lib/state/store';
import { logActivity } from '@/lib/state/activity';
import { AI_JOB_SHOW_MS, aiJobCancelled, getAiJob, setAiJob, useAiJob } from '@/lib/state/aiJob';
import { Deciding } from '@/components/ui/Deciding';
import type { Student } from '@/lib/domain/types';

/** Where a "needs checking" line leads: the cell of the form to fill in, or the page where that is done. */
function issueTarget(issue: Issue): { ref?: string; page?: 'verification' | 'settings' } {
  const t = issue.text;
  if (issue.kind === 'grade') return { page: 'verification' };
  if (issue.kind === 'lrn') return { ref: 'K12' };
  if (issue.kind === 'learner') return { ref: /age/.test(t) ? 'D10' : 'K10' };
  if (issue.kind === 'attendance') return { ref: 'D36' };
  if (issue.kind === 'values') return { ref: 'M51' };
  if (/adviser/.test(t)) return { ref: 'C18' };
  if (/principal/.test(t)) return { ref: 'J18' };
  if (/school year/.test(t)) return { ref: 'E12' };
  return { page: 'settings' };
}

export default function ReportCardPage() {
  const { toast } = useUi();
  const router = useRouter();
  const state = useAppState();
  const students = state.students;
  const total = students.length;
  const index = total ? Math.min(Math.max(0, state.previewIndex), total - 1) : 0;
  const student = students[index] ?? null;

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
  const [passing, setPassing] = useState<'all' | 'failed' | 'clean'>('all');
  const listRef = useRef<HTMLDivElement>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const metas = useMemo(() => new Map(students.map((s) => [s.id, learnerMeta(s, state)])), [students, state]);
  const issuesBy = useMemo(() => new Map(students.map((s) => [s.id, sf9Issues(s, state)])), [students, state]);
  const deciding = useAiJob();
  const [editOpen, setEditOpen] = useState(false);
  const options = useMemo(() => {
    const uniq = (values: string[]) => [...new Set(values.filter(Boolean))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
    const all = [...metas.values()];
    return { strands: uniq(all.map((m) => m.strand)), sections: uniq(all.filter((m) => !strand || m.strand === strand).map((m) => m.section)), levels: uniq(all.flatMap((m) => m.levels)) };
  }, [metas, strand]);
  const failsBy = useMemo(() => new Map(students.map((s) => [s.id, failedSubjects(s)])), [students]);
  const failedCount = students.filter((s) => (failsBy.get(s.id)?.failed ?? 0) > 0).length;
  const cleanCount = students.filter((s) => { const f = failsBy.get(s.id); return !!f && f.graded && f.failed === 0; }).length;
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
    const f = failsBy.get(s.id);
    if (passing === 'failed' && !(f && f.failed > 0)) return false;
    if (passing === 'clean' && !(f && f.graded && f.failed === 0)) return false;
    return !q || s.name.toLowerCase().includes(q) || String(s.lrn || '').toLowerCase().includes(q) || String(s.roll).toLowerCase().includes(q);
  }), [students, metas, strand, section, level, q, quality, issuesBy, passing, failsBy]);
  const filtersOn = Boolean(q || strand || section || level || quality !== 'all' || passing !== 'all');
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
  useEffect(() => { showActiveRow(listRef.current); }, [student?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });


  const [busy, setBusy] = useState(false);
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null);
  // The learners ticked in this list. Kept on this page only, so ticks left over from another page (or an earlier visit) cannot add learners you did not choose.
  const [pickedIds, setPickedIds] = useState<number[]>([]);
  const picked = new Set(pickedIds);
  const selectedStudents = students.filter((s) => picked.has(s.id));
  // One learner by default; when learners are checked in the list (or Select all is ticked), the buttons apply to all of them.
  const target = selectedStudents.length ? selectedStudents : student ? [student] : [];
  const pickedShown = filtered.filter((s) => picked.has(s.id)).length;
  useEffect(() => { if (selectAll.current) selectAll.current.indeterminate = pickedShown > 0 && pickedShown < filtered.length; });
  const toggle = (id: number, on: boolean) => setPickedIds((ids) => (on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id)));

  const decideCount = filtered.length; // the rules work on the learners shown in the list
  /** One run returns the observed values and the attendance together, so both are decided at the same time. */
  async function decideValues() {
    if (getAiJob()) return; // one run at a time, even if the teacher comes back to this page while it works
    const ids = new Set(filtered.map((x) => x.id));
    const list = state.students.filter((s) => ids.has(s.id));
    if (!list.length) return;
    const account = currentAccount();
    let changed = 0;
    const startedAt = Date.now();
    setAiJob({ done: 0, total: list.length, startedAt });
    try {
      // Each batch is applied as soon as it arrives, so leaving this page (or reloading) keeps the work already done.
      const { error, cancelled } = await askObservedValues(list,
        (done, all) => setAiJob({ done, total: all, startedAt }),
        (values, absences) => {
          if (currentAccount() !== account) return; // signed out or another person signed in while it worked
          // Read the state again: the teacher may have kept editing while it worked.
          const first = applyObservedValues(getState().students, values, false);
          const second = applyAttendance(first.students, absences, false);
          changed += Math.max(first.changed, second.changed);
          if (first.changed || second.changed) setState({ students: second.students });
        },
        aiJobCancelled);
      // Let the progress card reach 100% and show its finished state before the result message.
      if (!cancelled && !error) await new Promise((resolve) => setTimeout(resolve, Math.max(0, AI_JOB_SHOW_MS + 800 - (Date.now() - startedAt))));
      if (currentAccount() !== account) return;
      if (changed > 0) logActivity('edit', 'Auto-filled observed values and attendance', `${changed} learner${changed === 1 ? '' : 's'}`);
      const label = 'observed values and attendance';
      const asked = list.length;
      if (cancelled) toast(changed ? `Stopped. Filled the ${label} of ${changed} of ${asked} learners before you cancelled. Press the button again to finish the rest.` : 'Stopped. Nothing was changed.', 'info');
      else if (error) toast(`Filled the ${label} of ${changed} of ${asked} learners, then stopped. ${error.message} Press the button again to finish the rest.`, changed ? 'info' : 'error');
      else toast(changed ? `Filled the ${label} of ${changed} learner${changed === 1 ? '' : 's'}. Please review them in the preview below.` : `Nothing to change. The ${label} are already filled in.`, changed ? 'success' : 'info');
    } catch (error) {
      if (currentAccount() === account) toast(`Could not decide the observed values and attendance. ${(error as Error).message}`, 'error');
    } finally {
      setAiJob(null);
    }
  }

  /** A report that was downloaded or printed counts as generated, so Generated reports and History show it. */
  const markGenerated = (at: Date = new Date()) => { if (!getState().generated) setState({ generated: true, generatedAt: at }); };

  async function download(list: Student[], single = false) {
    if (!list.length) { toast('Choose at least one learner first.', 'error'); return; }
    setBusy(true);
    try {
      const at = new Date();
      const dated = reportStateForWork(state, at);
      const out = await downloadReportCards(list, reportContext(dated), dated, { single, onProgress: (done, total) => setZip({ done, total }) });
      markGenerated(at);
      logActivity('generate', single ? 'Downloaded SF9 report card' : 'Downloaded SF9 report cards', single ? list[0].name : `${list.length} learners`, at);
      toast(single ? `Downloaded ${out.filename} (${formatFileSize(out.size)}).` : `Downloaded ${out.filename} (${formatFileSize(out.size)}): ${list.length} report cards, one folder per strand and one PDF per section.`);
    } catch (error) {
      toast(`The PDF could not be prepared. ${(error as Error).message}`, 'error');
    } finally { setBusy(false); setZip(null); }
  }

  async function print(list: Student[]) {
    if (!list.length) return;
    setBusy(true);
    try {
      const at = new Date();
      const dated = reportStateForWork(state, at);
      await printReportCards(list, reportContext(dated), dated);
      markGenerated(at);
      logActivity('generate', list.length === 1 ? 'Printed SF9 report card' : 'Printed SF9 report cards', list.length === 1 ? list[0].name : `${list.length} learners`, at);
      toast(`Opening the print dialog for ${list.length} report card${list.length === 1 ? '' : 's'} (Letter, landscape).`, 'info');
    } catch (error) {
      toast(`Printing could not start. ${(error as Error).message}`, 'error');
    } finally { setBusy(false); }
  }

  return (
    <section className="page active" aria-labelledby="report-preview-title">
      <div className="page-heading">
        <div><h1 id="report-preview-title">SF9 report card</h1></div>
        <span className="pill pill-blue">{total} learner{total === 1 ? '' : 's'}{needCheck ? ` · ${needCheck} to check` : ' · all complete'}</span>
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
                  <div className="sf10-badges">
                    {(failsBy.get(s.id)?.failed ?? 0) > 0 && <span className="sf10-quality failed" title={`General average below 75 in ${failsBy.get(s.id)!.failed} semester${failsBy.get(s.id)!.failed === 1 ? '' : 's'}`}><i aria-hidden="true" />Failed</span>}
                    <span className={`sf10-quality ${count ? 'check' : 'ok'}`} title={count ? list.map((i) => i.text).join('\n') : 'Complete'}>
                      <i aria-hidden="true" />{count ? `${count} to check` : 'Complete'}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>

        <div className="sf10-actions">
          <span className="sf10-target">{target.length > 1 ? `${target.length} learners checked` : target.length === 1 ? (selectedStudents.length ? '1 learner checked' : student?.name) : ''}</span>
          <ReportDateField label="Date created" title="Pick the day you worked on SF9 or SF10 (Automatic follows your latest work). Cloud backups use the same date." />
          <button type="button" className="btn btn-secondary btn-sm" disabled={!target.length || busy} onClick={() => void download(target, target.length === 1)}>
            <Icon name="download" /> {zip && zip.total > 0 ? `Preparing section ${Math.min(zip.done + 1, zip.total)} of ${zip.total}…` : target.length > 1 ? `Download ZIP by strand (${target.length})` : 'PDF'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!filtered.length || busy} title="Downloads one Excel workbook like the school's own: a sheet per strand with a green learner-number cell that changes the learner inside Excel" onClick={async () => {
            setBusy(true);
            try {
              const list = target.length > 1 ? target : filtered;
              const at = new Date();
              const out = await downloadSf9Workbook(list, reportStateForWork(state, at), `SF9_Excel_${list.length}-Learners.xlsx`);
              markGenerated(at);
              logActivity('generate', 'Downloaded SF9 Excel workbook', `${list.length} learner${list.length === 1 ? '' : 's'}`, at);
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
        <summary><strong>Auto-fill helper</strong> <span>Draft the observed values and attendance, for one learner or many at once</span></summary>
        {!total ? <p className="muted">This is available after you upload an SF9 file.</p> : (
          <div className="sf10-edit-body">
            <div className="sf9-ai-block">
              <div className="sf9-ai-head"><div><strong>Let the app draft the rest</strong><span>Uses the learners shown in the list and only fills what is still empty. Draft only: review it before printing.</span></div></div>
              {deciding && <Deciding done={deciding.done} total={deciding.total} startedAt={deciding.startedAt} what="observed values and attendance" />}
              <div className="sf9-ai-grid">
              <div className="sf9-ai-item"><button type="button" className={"btn btn-secondary btn-sm"} disabled={Boolean(deciding) || !decideCount} aria-busy={Boolean(deciding)} onClick={() => void decideValues()}
                title="The app drafts the observed values (AO, SO, RO, NO) from each learner's grades by fixed rules. Attendance is not changed.">
                {`Decide observed values (${decideCount})`}
              </button><small>Observed values (AO, SO, RO, NO) for every quarter, based on grades.</small></div>
              <div className="sf9-ai-item"><button type="button" className={"btn btn-secondary btn-sm"} disabled={Boolean(deciding) || !decideCount} aria-busy={Boolean(deciding)} onClick={() => void decideValues()}
                title="The app fills the monthly attendance (school days, days present and absent): no absences unless your list has them. Observed values are not changed.">
                {`Decide attendance (${decideCount})`}
              </button><small>School days, days present and days absent for every month, based on grades.</small></div>
              </div>
            </div>
          </div>
        )}
      </details>

      {student && (issuesBy.get(student.id) ?? []).length > 0 && (
        <div className="sf10-issues" role="status">
          <Icon name="alert-triangle" />
          <div><strong>Needs checking</strong><ul>{(issuesBy.get(student.id) ?? []).map((i) => {
            const target = issueTarget(i);
            return <li key={i.text}><button type="button" className="sf10-issue-link" title={target.ref ? 'Go to this part of the form' : 'Open the page where this is fixed'} onClick={() => (target.page ? router.push(pathFor(target.page)) : goToSheet(target.ref))}>{i.text}</button></li>;
          })}</ul></div>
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
          {student && sheet
            ? <SheetEditor label="SF9" template={sheet.template} bindings={sheet.bindings} pages={sf9Pages} cols={sf9Area.cols} imageUrls={[state.school.logo || '/assets/sf9-seal.png']} imageAlts={['School logo or seal']} />
            : <p className="sf10-incomplete" role="status">No learners yet. Upload an SF9 file first.</p>}
        </div>
      </div>
    </section>
  );
}
