import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES, buildBackup, parseBackup } from '@/lib/state/backup';
import { initialState } from '@/lib/state/store';
import type { AppState, Student, UploadInfo } from '@/lib/domain/types';

const learner = { id: 1, name: 'CULLO, PRINCESS FIONA MARCIAL', lrn: '117624130043' } as unknown as Student;

const state: AppState = {
  ...initialState,
  teacher: 'Sarah Collins',
  students: [learner],
  sf10Students: [],
  generated: true,
  generatedAt: new Date('2026-12-20T10:00:00.000Z'),
  upload: {
    name: 'class.xlsx', size: 1234, rows: 1, type: 'class', parsedAt: new Date('2026-12-19T08:30:00.000Z'),
    mode: 'class', files: ['class.xlsx'], classDetails: {}, ai: null
  } satisfies UploadInfo
};

const file = (data: Record<string, unknown>, over: Record<string, unknown> = {}) =>
  JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data: { students: [], sf10Students: [], ...data }, ...over });

describe('workspace backup', () => {
  it('writes the saved fields and reads them back with the dates as Date again', () => {
    expect(MAX_BACKUP_BYTES).toBe(20 * 1024 * 1024);
    const parsed = parseBackup(buildBackup(state, new Date('2026-12-21T01:02:03.000Z')));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.students).toEqual([learner]);
    expect(parsed.data.teacher).toBe('Sarah Collins');
    expect(parsed.data.generated).toBe(true);
    expect(parsed.data.generatedAt).toBeInstanceOf(Date);
    expect((parsed.data.generatedAt as Date).toISOString()).toBe('2026-12-20T10:00:00.000Z');
    expect((parsed.data.upload as UploadInfo).parsedAt).toBeInstanceOf(Date);
    expect((parsed.data.upload as UploadInfo).parsedAt.toISOString()).toBe('2026-12-19T08:30:00.000Z');
    expect(parsed.exportedAt?.toISOString()).toBe('2026-12-21T01:02:03.000Z');
  });

  it('never puts the signed-in profile in the backup', () => {
    const text = buildBackup(state);
    expect(JSON.parse(text).data).not.toHaveProperty('profile');
    const parsed = parseBackup(file({ teacher: 'A', profile: { name: 'Other', email: 'other@example.com' } }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data).not.toHaveProperty('profile');
  });

  it('saves the chosen report date and uses it for the backup date', () => {
    const parsed = parseBackup(buildBackup({ ...state, reportDate: '2026-06-10' }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.reportDate).toBe('2026-06-10');
    expect(parsed.exportedAt).toBeInstanceOf(Date);
    expect(parsed.exportedAt?.getFullYear()).toBe(2026);
    expect(parsed.exportedAt?.getMonth()).toBe(5);
    expect(parsed.exportedAt?.getDate()).toBe(10);
    expect(parseBackup(file({ reportDate: '' })).ok).toBe(true);
  });

  it('ignores fields it does not know', () => {
    const parsed = parseBackup(file({ teacher: 'A', evil: 'x' }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) { expect(parsed.data).not.toHaveProperty('evil'); expect(parsed.data.teacher).toBe('A'); }
  });

  it('refuses files that are not backups, or come from a newer version', () => {
    for (const text of ['not json', '[]', '{}', JSON.stringify({ format: 'other', version: 1, data: {} })]) {
      const parsed = parseBackup(text);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.error).toContain('not a GradeFlow backup');
    }
    const newer = parseBackup(file({}, { version: BACKUP_VERSION + 1 }));
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.error).toContain('newer version');
  });

  it('refuses damaged files instead of loading half of them', () => {
    expect(parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data: { teacher: 'A' } })).ok).toBe(false);
    expect(parseBackup(file({ students: 'oops' })).ok).toBe(false);
    expect(parseBackup(file({ students: [1] })).ok).toBe(false);
    expect(parseBackup(file({ school: 'oops' })).ok).toBe(false);
    expect(parseBackup(file({ generatedAt: 'yesterday' })).ok).toBe(false);
    expect(parseBackup(file({ reportDate: 'yesterday' })).ok).toBe(false);
    expect(parseBackup(file({ reportDate: '2026-02-30' })).ok).toBe(false);
    expect(parseBackup(file({ reportDate: 20260610 })).ok).toBe(false);
    expect(parseBackup(file({ upload: { name: 'x', parsedAt: 'not a date' } })).ok).toBe(false);
    expect(parseBackup(file({ gradingScale: 'k-12' })).ok).toBe(false);
    expect(parseBackup(file({ processed: 'yes' })).ok).toBe(false);
    expect(parseBackup(file({ selectedReportIds: ['1'] })).ok).toBe(false);
  });
});
