import { beforeEach, describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BACKUP_VERSION, buildBackup, parseBackup } from '@/lib/state/backup';
import { EDIT_COALESCE_MS, MAX_ACTIVITY, logActivity } from '@/lib/state/activity';
import { removeSf10Undoable, removeSf9Undoable } from '@/lib/state/actions';
import { getState, initialState, setState } from '@/lib/state/store';
import type { ActivityEntry, AppState, Student } from '@/lib/domain/types';

const learner = { id: 1, name: 'CULLO, PRINCESS FIONA MARCIAL' } as unknown as Student;

beforeEach(() => {
  setState({ activity: [], students: [], sf10Students: [], sf10File: null, upload: null, className: 'Grade 12 · ABM' });
});

describe('activity log', () => {
  it('adds newest entries first with ISO timestamps and clean, bounded text', () => {
    const t1 = new Date('2026-12-22T01:00:00.000Z');
    const t2 = new Date('2026-12-22T01:01:00.000Z');
    logActivity('upload', 'Uploaded SF9 class grades', 'class.xlsx · 2 learners', t1);
    logActivity('generate', 'Downloaded SF9 report card', 'CULLO', t2);
    expect(getState().activity).toEqual([
      { at: t2.toISOString(), kind: 'generate', text: 'Downloaded SF9 report card', detail: 'CULLO' },
      { at: t1.toISOString(), kind: 'upload', text: 'Uploaded SF9 class grades', detail: 'class.xlsx · 2 learners' }
    ]);
    logActivity('delete', 'Deleted the SF9 report set', '  spaced\n detail  ', t2);
    expect(getState().activity[0].detail).toBe('spaced detail');
    logActivity('edit', '   ', undefined, t2);
    expect(getState().activity).toHaveLength(3);
  });

  it('merges consecutive edits to the same field within five minutes, but never other actions', () => {
    const t = new Date('2026-12-22T01:00:00.000Z');
    logActivity('edit', 'Edited a grade', 'CULLO · Math · Quarter 1', t);
    logActivity('edit', 'Edited a grade', 'CULLO · Math · Quarter 1', new Date(t.getTime() + 60_000));
    expect(getState().activity).toHaveLength(1);
    expect(getState().activity[0].at).toBe(new Date(t.getTime() + 60_000).toISOString());

    logActivity('edit', 'Edited a grade', 'CULLO · Math · Quarter 2', new Date(t.getTime() + 90_000));
    expect(getState().activity).toHaveLength(2);
    logActivity('edit', 'Edited a grade', 'CULLO · Math · Quarter 2', new Date(t.getTime() + 90_000 + EDIT_COALESCE_MS + 1));
    expect(getState().activity).toHaveLength(3);

    const t2 = new Date(t.getTime() + 10 * 60_000);
    logActivity('backup', 'Backed up to cloud', undefined, t2);
    logActivity('backup', 'Backed up to cloud', undefined, new Date(t2.getTime() + 1000));
    expect(getState().activity).toHaveLength(5);
  });

  it('keeps at most 100 entries, newest first', () => {
    const start = new Date('2026-12-22T00:00:00.000Z').getTime();
    for (let i = 0; i < MAX_ACTIVITY + 5; i++) logActivity('generate', `Downloaded report ${i}`, undefined, new Date(start + i * 1000));
    const list = getState().activity;
    expect(list).toHaveLength(MAX_ACTIVITY);
    expect(list[0].text).toBe(`Downloaded report ${MAX_ACTIVITY + 4}`);
    expect(list.at(-1)?.text).toBe('Downloaded report 5');
  });
});

describe('delete and undo activity', () => {
  it('logs deleting and undoing the SF9 report set', () => {
    setState({ students: [learner], className: 'Grade 12 · ABM' });
    const undo = removeSf9Undoable();
    expect(getState().students).toHaveLength(0);
    expect(getState().activity[0]).toMatchObject({ kind: 'delete', text: 'Deleted the SF9 report set', detail: '1 learner · Grade 12 · ABM' });
    undo();
    expect(getState().students).toEqual([learner]);
    expect(getState().activity[0]).toMatchObject({ kind: 'restore', text: 'Restored the deleted SF9 report set' });
    expect(getState().activity).toHaveLength(2);
  });

  it('logs deleting and undoing the SF10 records', () => {
    setState({ sf10Students: [learner], sf10File: { name: 'sf10.xlsx', size: 10, warnings: [] } });
    const undo = removeSf10Undoable();
    expect(getState().sf10Students).toHaveLength(0);
    expect(getState().activity[0]).toMatchObject({ kind: 'delete', text: 'Deleted the SF10 records', detail: '1 record · sf10.xlsx' });
    undo();
    expect(getState().sf10Students).toEqual([learner]);
    expect(getState().activity[0]).toMatchObject({ kind: 'restore', text: 'Restored the deleted SF10 records' });
    expect(getState().activity).toHaveLength(2);
  });
});

describe('activity in backups', () => {
  const file = (data: Record<string, unknown>) =>
    JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data: { students: [], sf10Students: [], ...data } });
  const good = { at: '2026-12-22T01:00:00.000Z', kind: 'edit', text: 'Edited a grade', detail: 'CULLO · Math · Quarter 1' };

  it('saves the activity log and reads it back', () => {
    const activity: ActivityEntry[] = [
      { at: '2026-12-22T01:05:00.000Z', kind: 'generate', text: 'Downloaded SF9 report card', detail: 'CULLO' },
      { at: '2026-12-22T01:00:00.000Z', kind: 'edit', text: 'Edited a grade', detail: 'CULLO · Math · Quarter 1' }
    ];
    const state: AppState = { ...initialState, activity };
    const parsed = parseBackup(buildBackup(state, new Date('2026-12-22T02:00:00.000Z')));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.activity).toEqual(activity);
  });

  it('still accepts an older backup with no activity field', () => {
    const parsed = parseBackup(file({ teacher: 'A' }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data).not.toHaveProperty('activity');
  });

  it('refuses a damaged activity log', () => {
    expect(parseBackup(file({ activity: 'oops' })).ok).toBe(false);
    expect(parseBackup(file({ activity: [null] })).ok).toBe(false);
    expect(parseBackup(file({ activity: [{ ...good, at: 'not a date' }] })).ok).toBe(false);
    expect(parseBackup(file({ activity: [{ ...good, kind: 'unknown' }] })).ok).toBe(false);
    expect(parseBackup(file({ activity: [{ ...good, text: '' }] })).ok).toBe(false);
    expect(parseBackup(file({ activity: [{ ...good, text: 'x'.repeat(201) }] })).ok).toBe(false);
    expect(parseBackup(file({ activity: [{ ...good, detail: 5 }] })).ok).toBe(false);
    expect(parseBackup(file({ activity: [{ ...good, detail: 'x'.repeat(401) }] })).ok).toBe(false);
    expect(parseBackup(file({ activity: Array.from({ length: MAX_ACTIVITY + 1 }, () => good) })).ok).toBe(false);
    expect(parseBackup(file({ activity: [good] })).ok).toBe(true);
  });
});

describe('editing logs activity', () => {
  it('logs SF9 form edits and merges repeated edits to the same cell', async () => {
    const { ALL_SUBJECTS } = await import('@/lib/domain/curriculum');
    const { sf9Cells } = await import('@/lib/sheet/sf9Cells');
    const student = {
      id: 1, roll: '1', name: 'CULLO, PRINCESS FIONA MARCIAL', age: '18', sex: 'FEMALE', lrn: '117624130043', strand: 'ABM',
      section: 'UI-FA1-ABM12-1', adviser: 'THERESE ANNE D. GALLO',
      grades: Object.fromEntries(ALL_SUBJECTS.map((s) => [s.key, { q1: 88, q2: 90, q3: 87, q4: 91, final: 89 }])),
      attendance: { present: 0, total: 0, months: {}, schoolDays: {}, absent: {} },
      transfer: {}, observedValues: {}, comment: '', commentReviewed: false, traits: null, nextSteps: null
    } as unknown as Student;
    setState({ students: [student], strand: 'ABM', gradeLevel: '12', year: '2025-2026', activity: [] });
    const cells = sf9Cells(getState().students[0], getState());
    const row = [...cells.bindings.keys()].find((k) => /^AA\d+$/.test(k))!;
    cells.bindings.get(row)!.edit!('90');
    expect(getState().activity).toHaveLength(1);
    expect(getState().activity[0]).toMatchObject({ kind: 'edit', text: 'Edited a grade' });
    sf9Cells(getState().students[0], getState()).bindings.get(row)!.edit!('91');
    expect(getState().activity).toHaveLength(1);
  });

  it('logs SF10 record edits', async () => {
    const { ALL_SUBJECTS } = await import('@/lib/domain/curriculum');
    const { sf10Edits } = await import('@/lib/sf10/edit');
    const student = {
      id: 1, roll: '1', name: 'CULLO, PRINCESS FIONA MARCIAL', age: '18', sex: 'FEMALE', lrn: '117624130043', strand: 'ABM',
      section: 'UI-FA1-ABM12-1', adviser: 'THERESE ANNE D. GALLO',
      grades: Object.fromEntries(ALL_SUBJECTS.map((s) => [s.key, { q1: 88, q2: 90, q3: 87, q4: 91, final: 89 }])),
      attendance: { present: 0, total: 0, months: {}, schoolDays: {}, absent: {} },
      transfer: {}, observedValues: {}, comment: '', commentReviewed: false, traits: null, nextSteps: null
    } as unknown as Student;
    setState({ students: [student], sf10Students: [], strand: 'ABM', gradeLevel: '12', year: '2025-2026', activity: [] });
    sf10Edits(getState().students[0], getState()).setName('first', 'Maria');
    expect(getState().activity[0]).toMatchObject({ kind: 'edit', text: 'Edited SF10 record', detail: 'CULLO, PRINCESS FIONA MARCIAL' });
  });
});
