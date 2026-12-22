'use client';

/** What the buttons do: upload and read files (SF9/SF10), plain-language errors, remove with Undo, checks before preparing. */

import { ALL_SUBJECTS, SUBJECTS, subjectsFor, ATTENDANCE_MONTHS, CORE_VALUE_KEYS, TRANSFER_FIELDS } from '@/lib/domain/curriculum';
import { getAccessToken } from '@/lib/auth/supabase';
import { ageFromBirthdate } from '@/lib/domain/format';
import { buildComment, isValidGrade, makeNextSteps, makeTraits, missingGradeCells, scaleMinimum } from '@/lib/domain/grading';
import { setCanceller, setReadProgress } from '@/lib/state/progress';
import { logActivity } from '@/lib/state/activity';
import { getState, setState } from '@/lib/state/store';
import type { AppState, Student, UploadInfo } from '@/lib/domain/types';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_LEARNERS = 2000; // sanity cap only; a whole-school workbook can list several hundred learners

export const aiSchema = () => ({
  subjects: SUBJECTS.map((s) => ({ key: s.key, name: s.name, semester: s.semester })),
  months: ATTENDANCE_MONTHS.map((m) => m.key),
  coreValues: [...CORE_VALUE_KEYS],
  transferFields: [...TRANSFER_FIELDS]
});

const UPLOAD_SHARE = 25; // the upload is the first 25% of the bar; the server's own stages fill the rest

/** Sends the form with XMLHttpRequest so the upload reports real bytes; the server then streams its own progress. */
function send(url: string, body: FormData, timeoutMs: number, token: string | null): Promise<{ status: number; text: string; aborted: boolean; cancelled?: boolean }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.timeout = timeoutMs;
    const code = window.sessionStorage.getItem('gf-access-code');
    if (code) xhr.setRequestHeader('X-Access-Code', code);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setReadProgress({ percent: Math.round((e.loaded / e.total) * UPLOAD_SHARE), label: 'Uploading your file' });
    };
    let seen = 0;
    xhr.onprogress = () => {
      if (xhr.status !== 200) return;
      const lines = xhr.responseText.slice(seen).split('\n');
      lines.slice(0, -1).forEach((line) => {
        seen += line.length + 1;
        try {
          const ev = JSON.parse(line) as { p?: number; l?: string };
          if (typeof ev.p === 'number') setReadProgress({ percent: Math.min(99, UPLOAD_SHARE + Math.round((ev.p / 100) * (100 - UPLOAD_SHARE))), label: ev.l ?? '' });
        } catch { /* partial line */ }
      });
    };
    const done = () => setCanceller(null);
    xhr.onload = () => { done(); resolve({ status: xhr.status, text: xhr.responseText, aborted: false }); };
    xhr.onerror = () => { done(); resolve({ status: 0, text: '', aborted: false }); };
    xhr.ontimeout = () => { done(); resolve({ status: 0, text: '', aborted: true }); };
    xhr.onabort = () => { done(); resolve({ status: 0, text: '', aborted: false, cancelled: true }); };
    setCanceller(() => xhr.abort());
    xhr.send(body);
  });
}

/** POST to a protected endpoint. If the server asks for an access code (401), ask once and retry. */
async function post(url: string, make: () => FormData, timeoutMs: number) {
  const token = await getAccessToken();
  let res = await send(url, make(), timeoutMs, token);
  if (res.status === 401 && /access code/i.test(res.text)) {
    const entered = window.prompt('Enter the access code to continue:');
    if (entered) {
      window.sessionStorage.setItem('gf-access-code', entered);
      res = await send(url, make(), timeoutMs, token);
      if (res.status === 401) window.sessionStorage.removeItem('gf-access-code');
    }
  }
  return res;
}

/**
 * Turns a technical server message into what the teacher can do about it.
 * The original text stays underneath as "Details" so whoever sets up the server can still read it.
 */
export function explainError(raw: string): string {
  const text = raw.trim();
  const say = (advice: string) => `${advice}\nDetails: ${text}`;
  if (/took too long|timed out|timeout/i.test(text)) return say('Reading the file took too long. Press Try again, or upload a smaller file (one class at a time).');
  if (/not reachable|could not reach/i.test(text)) return say('GradeFlow could not reach the server. Check your internet connection, then press Try again.');
  if (/access code/i.test(text)) return say('The access code was missing or wrong. Press Try again and enter the code you were given.');
  return text;
}

async function callApi<T>(url: string, file: File, extra: Record<string, string> = {}, timeoutMs = 120_000): Promise<{ data?: T; error?: string; cancelled?: boolean }> {
  setReadProgress({ percent: 0, label: 'Uploading your file' });
  const make = () => {
    const body = new FormData();
    body.append('file', file);
    Object.entries(extra).forEach(([k, v]) => body.append(k, v));
    return body;
  };
  const res = await post(url, make, timeoutMs);
  if (res.cancelled) return { cancelled: true };
  if (res.aborted) return { error: explainError('Reading the file took too long.') };
  if (!res.status) return { error: explainError('The server is not reachable.') };
  if (res.status !== 200) {
    let detail = `HTTP ${res.status}`;
    try { detail = (JSON.parse(res.text) as { detail?: string }).detail || detail; } catch { /* not JSON */ }
    return { error: explainError(detail) };
  }
  const last = res.text.trim().split('\n').pop() ?? '';
  try {
    const ev = JSON.parse(last) as { done?: T; error?: string };
    if (ev.error) return { error: explainError(ev.error) };
    if (ev.done !== undefined) {
      setReadProgress({ percent: 100, label: 'Done' });
      await new Promise((r) => setTimeout(r, 700)); // let the bar glide to 100% before the indicator closes
      return { data: ev.done };
    }
  } catch { /* fall through */ }
  return { error: 'The server stopped before the file was read. Try again.' };
}

interface RowCounts { found: number; imported: number; skipped: number; blank: number }

/** Plain-language row accounting shown after an upload, so the numbers can be matched against the Excel file. */
function countNote(c?: RowCounts): string {
  if (!c) return '';
  return ` ${c.found} row${c.found === 1 ? '' : 's'} with content: ${c.imported} imported${c.skipped ? `, ${c.skipped} skipped (see the notes)` : ''}.`;
}

interface Sf9Response {
  counts?: RowCounts;
  students: Student[];
  classDetails: Record<string, string>;
  mapping: { col: number; header: string; field: string }[];
  warnings: string[];
  sheet: string;
  schoolLogo?: string;
  template?: boolean;
  roster?: boolean;
}


function applySchoolDetails(details: Record<string, string>, school: AppState['school']): AppState['school'] {
  const next = { ...school };
  if (details.schoolName) next.name = details.schoolName;
  (['department', 'region', 'division'] as const).forEach((k) => { if (details[k]) next[k] = details[k]; });
  if (details.schoolLogo) next.logo = details.schoolLogo;
  if (details.department || details.region || details.division || details.schoolAddress) {
    next.address = ['Republic of the Philippines', next.department, next.region, next.division, details.schoolAddress].filter(Boolean).join(' · ');
  }
  return next;
}

export interface ImportOutcome { ok: boolean; error?: string; message?: string; type?: 'success' | 'info' | 'error'; cancelled?: boolean }

const CANCELLED: ImportOutcome = { ok: false, cancelled: true, message: 'Import cancelled. Nothing was changed.', type: 'info' };

function checkFile(file: File, allowed: string[]): string | null {
  const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '';
  if (!allowed.includes(ext)) return `${file.name}: unsupported file type. Use CSV or Excel.`;
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MAX_FILE_BYTES) return `${file.name}: file is larger than 10 MB.`;
  return null;
}

/** Names of subjects that have grades in the file but are not on this strand's report card, so they would not be printed. */
export function subjectsOutsideStrand(students: Student[], strand: string): string[] {
  const printed = new Set(subjectsFor(strand).map((s) => s.key));
  const found = new Set<string>();
  students.forEach((student) => Object.entries(student.grades ?? {}).forEach(([key, g]) => {
    if (printed.has(key)) return;
    if (Object.values((g ?? {}) as Record<string, unknown>).some((v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)))) found.add(key);
  }));
  return [...found].map((key) => ALL_SUBJECTS.find((s) => s.key === key)?.name ?? key);
}

/** Upload the SF9 class grade sheet: the server reads it by code only. */
export async function importSf9(file: File): Promise<ImportOutcome> {
  const problem = checkFile(file, ['.csv', '.xlsx', '.xls']);
  if (problem) return { ok: false, error: problem, message: 'No class grade files were added.', type: 'error' };
  const { data, error, cancelled } = await callApi<Sf9Response>('/api/import', file, { spec: JSON.stringify(aiSchema()) });
  if (cancelled) return CANCELLED;
  if (error || !data) return { ok: false, error: error, message: "No class grade files were added.", type: "error" };
  if (!data.students?.length) return { ok: false, error: `${file.name}: no learners were found.`, message: 'No class grade files were added.', type: 'error' };
  if (data.students.length > MAX_LEARNERS) {
    return { ok: false, error: `${file.name}: the class limit of ${MAX_LEARNERS} learners would be exceeded.`, message: 'No class grade files were added.', type: 'error' };
  }

  const details: Record<string, string> = { ...data.classDetails, ...(data.schoolLogo ? { schoolLogo: data.schoolLogo } : {}) };
  const classStrand = details.strand || getState().strand;
  const students = data.students.map((student, index) => {
    const s = { ...student };
    s.strand = s.strand || classStrand; // the grades are checked against the same subjects the report card prints
    s.id = index + 1;
    s.roll = s.roll || String(index + 1).padStart(2, '0');
    if (s.birthdate && !s.age) s.age = ageFromBirthdate(s.birthdate);
    if (!s.comment) { s.comment = buildComment(s); s.traits = makeTraits(s); s.nextSteps = makeNextSteps(s); }
    return s;
  });
  const missing = missingGradeCells(students).length;
  const outside = subjectsOutsideStrand(students, classStrand);
  const warnings = [...(data.warnings ?? []), ...(outside.length ? [`${outside.length} subject${outside.length === 1 ? '' : 's'} in your file ${outside.length === 1 ? 'is' : 'are'} not on the ${classStrand} report card, so ${outside.length === 1 ? 'it' : 'they'} will not be printed: ${outside.join(', ')}. Check that the strand is right.`] : [])];
  const ai = data.mapping?.length || warnings.length ? { mapping: data.mapping ?? [], warnings, sheet: data.sheet } : null;
  const upload: UploadInfo = {
    name: file.name, size: file.size, rows: students.length, type: 'class', parsedAt: new Date(),
    mode: 'class-workbook', files: [file.name], classDetails: details, ai
  };

  setState((s) => {
    const gradeLevel = details.gradeLevel ? details.gradeLevel.replace(/^grade\s*/i, '') : s.gradeLevel;
    const section = details.section || s.section;
    return {
      students,
      selectedStudentId: (students.find((x) => missingGradeCells([x]).length) ?? students[0]).id,
      previewIndex: 0, verificationPage: 1, verificationSearch: '', verificationFilter: 'all', reportsPage: 1, reportsSearch: '',
      selectedReportIds: [],
      processed: false, processing: false, progress: 0, generated: false, generatedAt: null,
      upload,
      strand: details.strand || s.strand,
      gradeLevel,
      year: details.year || s.year,
      term: details.term || s.term,
      section,
      studentStatus: details.studentStatus || s.studentStatus,
      graduationStatus: details.graduationStatus || s.graduationStatus,
      teacher: details.teacher || s.teacher,
      className: details.className || (details.section ? `Grade ${gradeLevel} · ${section}` : s.className),
      school: { ...applySchoolDetails(details, s.school), principal: details.principal || s.school.principal }
    };
  });
  logActivity('upload', 'Uploaded SF9 class grades', `${file.name} · ${students.length} learner${students.length === 1 ? '' : 's'}`);

  const readNote = data.roster
    ? ` From ${new Set(students.map((x) => x.section)).size} sections.`
    : data.mapping?.length
    ? ` Mapped ${data.mapping.length} columns${warnings.length ? ` (${warnings.length} note${warnings.length === 1 ? '' : 's'} to check).` : '.'}`
    : '';
  return {
    ok: true, type: missing || data.counts?.skipped ? 'info' : 'success',
    message: `SF9 ready: ${students.length} learner${students.length === 1 ? '' : 's'} read.${readNote} ` +
      (missing ? `${missing} grade${missing === 1 ? '' : 's'} need review.` : 'All grades are complete.')
  };
}

interface Sf10Response { counts?: RowCounts; students?: Student[]; warnings?: string[]; schoolLogo?: string }


/**
 * Upload an SF10 file. The server picks what to read by itself: the SF10 forms (one learner per sheet),
 * or the learner list of a school grading workbook (learners in rows).
 */
export async function importSf10(file: File, sheet?: string): Promise<ImportOutcome> {
  const problem = checkFile(file, ['.csv', '.xlsx', '.xls']);
  if (problem) return { ok: false, error: problem, type: 'error', message: problem };
  const { data, error, cancelled } = await callApi<Sf10Response>('/api/import-sf10', file, sheet ? { sheet } : {}, 240_000);
  if (cancelled) return CANCELLED;
  if (error || !data) return { ok: false, error, type: 'error', message: `SF10 could not be read: ${(error ?? '').split('\n')[0]}` };
  const students = data.students ?? [];
  if (!students.length) return { ok: false, error: 'No SF10 record was found in this file.', type: 'error', message: 'SF10 could not be read: no SF10 record was found.' };
  setState((s) => ({
    sf10Students: students,
    sf10Index: 0,
    sf10File: { name: sheet && sheet !== '__forms__' ? `${file.name} · ${sheet}` : file.name, size: file.size, warnings: data.warnings ?? [] }
  })); // the SF10 workbook's picture (the DepEd seal) must not replace the SF9 report card logo
  const n = students.length;
  logActivity('upload', 'Uploaded SF10 records', `${file.name} · ${n} record${n === 1 ? '' : 's'}`);
  return { ok: true, type: data.counts?.skipped ? 'info' : 'success', message: `SF10 ready: ${n} record${n === 1 ? '' : 's'} read.${data.counts?.skipped ? ` ${data.counts.skipped} row${data.counts.skipped === 1 ? '' : 's'} skipped (see the notes).` : ''}` };
}

export function removeSf10() {
  const before = getState();
  setState({ sf10Students: [], sf10File: null, sf10Index: 0 });
  logActivity('delete', 'Deleted the SF10 records', `${before.sf10Students.length} record${before.sf10Students.length === 1 ? '' : 's'} · ${before.sf10File?.name ?? 'no file'}`);
}

export function removeSf9() {
  const before = getState();
  setState({
    upload: null, students: [], selectedStudentId: null, previewIndex: 0, verificationPage: 1, verificationSearch: '', verificationFilter: 'all',
    reportsPage: 1, reportsSearch: '', selectedReportIds: [], processed: false, processing: false, progress: 0, generated: false, generatedAt: null
  });
  logActivity('delete', 'Deleted the SF9 report set', `${before.students.length} learner${before.students.length === 1 ? '' : 's'} · ${before.className}`);
}

const SF9_KEYS = [
  'upload', 'students', 'selectedStudentId', 'previewIndex', 'verificationPage', 'verificationSearch', 'verificationFilter', 'reportsPage', 'reportsSearch',
  'selectedReportIds', 'processed', 'processing', 'progress', 'generated', 'generatedAt'
] as const satisfies readonly (keyof AppState)[];
const SF10_KEYS = ['sf10Students', 'sf10File', 'sf10Index'] as const satisfies readonly (keyof AppState)[];

/** Runs a removal and returns a function that puts back exactly what the removal took away (only those fields, nothing else). */
function withUndo(apply: () => void, keys: readonly (keyof AppState)[], restored: string): () => void {
  const before = getState();
  const kept: Record<string, unknown> = {};
  keys.forEach((k) => { kept[k] = before[k]; });
  apply();
  return () => {
    setState(kept as Partial<AppState>);
    logActivity('restore', restored);
  };
}
export const removeSf9Undoable = () => withUndo(removeSf9, SF9_KEYS, 'Restored the deleted SF9 report set');
export const removeSf10Undoable = () => withUndo(removeSf10, SF10_KEYS, 'Restored the deleted SF10 records');

/** Checks done when the teacher clicks "Prepare reports". Returns an error message, or null when OK. */
export function validateBeforeProcessing(): string | null {
  const state = getState();
  if (!state.upload && state.sf10Students.length) return null;
  if (!state.upload) return 'Upload an SF9 or SF10 file before continuing.';
  const errors: string[] = [];
  state.students.forEach((student) => {
    subjectsFor(student.strand).forEach((subject) => {
      const grades = student.grades[subject.key] || {};
      [...subject.quarters, subject.finalKey].forEach((p) => {
        const value = grades[p as 'q1'];
        if (value !== null && value !== undefined && !isValidGrade(state, value)) {
          errors.push(`${student.name} · ${subject.name} ${p === 'final' ? 'semester final' : `quarter ${p.slice(1)}`} must be between ${scaleMinimum(state)} and 100.`);
        }
      });
    });
  });
  if (errors.length) return errors.slice(0, 4).join('\n');
  if (!state.className || !state.term || !state.year || !state.section) return 'Choose a section, term, and school year.';
  return null;
}
