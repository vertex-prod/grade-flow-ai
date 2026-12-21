import { describe, expect, it } from 'vitest';
import { applyAttendance, applyObservedValues, askObservedValues, decideValuesFor, gradeSummary, ratingFor } from '@/lib/sf9/observed';
import type { Student } from '@/lib/domain/types';

const all = (r: string) => Object.fromEntries(['makaDiyos', 'makatao', 'makakalikasan', 'makabansa'].map((k) => [k, { q1: r, q2: r, q3: r, q4: r }]));

describe('observed values by code', () => {
  it('rates each quarter from its average, the same for every core value', () => {
    expect(ratingFor(92, 0)).toBe('AO');
    expect(ratingFor(85, 0)).toBe('AO');
    expect(ratingFor(80, 0)).toBe('SO');
    expect(ratingFor(75, 0)).toBe('SO');
    expect(ratingFor(70, 0)).toBe('RO');
    expect(ratingFor(null, 0)).toBe('NO');
  });
  it('lowers the rating one step for three failing subjects, never to NO', () => {
    expect(ratingFor(90, 3)).toBe('SO');
    expect(ratingFor(80, 3)).toBe('RO');
    expect(ratingFor(60, 5)).toBe('RO');
  });
  it('gives the same answer every time', () => {
    const sum = { id: 1, quarterAverage: { q1: 90, q2: 78, q3: null, q4: null }, failing: 0, schoolDays: {} };
    const v = decideValuesFor(sum);
    expect(v).toEqual(decideValuesFor(sum));
    expect(v.makaDiyos.q1).toBe('AO'); expect(v.makabansa.q2).toBe('SO'); expect(v.makatao.q3).toBe('NO');
  });

  it('fills only blanks unless told to replace', () => {
    const s = { id: 1, grades: {}, observedValues: { makaDiyos: { q1: 'RO' } } } as unknown as Student;
    const decided = { '1': all('AO') };
    const keep = applyObservedValues([s], decided, false);
    expect(keep.changed).toBe(1);
    expect(keep.students[0].observedValues.makaDiyos.q1).toBe('RO');
    expect(keep.students[0].observedValues.makaDiyos.q2).toBe('AO');
    expect(applyObservedValues([s], decided, true).students[0].observedValues.makaDiyos.q1).toBe('AO');
  });

  it('works only from grades', () => {
    const s = { id: 7, name: 'Secret Name', lrn: '123', strand: 'ABM', grades: { business_finance: { q1: 90, q2: 80, final: 70 } } } as unknown as Student;
    const sum = gradeSummary(s);
    expect(JSON.stringify(sum)).not.toContain('Secret');
    expect(sum.failing).toBe(1);
    expect(sum.quarterAverage.q1).toBe(90);
    expect(sum.quarterAverage.q3).toBeNull();
  });
});

describe('deciding observed values and attendance in batches', () => {
  const learners = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, strand: 'ABM', grades: { business_finance: { q1: 90, final: 90 } } } as unknown as Student));

  it('hands each batch over as soon as it is ready, before the whole run finishes', async () => {
    const chunks: number[] = [];
    const progress: number[] = [];
    const out = await askObservedValues(learners(120),
      (done) => { progress.push(done); },
      (values, absences) => { chunks.push(Object.keys(values).length); expect(Object.keys(absences).length).toBeGreaterThan(0); });
    expect(chunks).toEqual([50, 50, 20]);
    expect(progress).toEqual([0, 50, 100, 120]);
    expect(Object.keys(out.values)).toHaveLength(120);
    expect(out.values['1'].makaDiyos.q1).toBe('AO');
    expect(out.absences['1'].jun).toBe(0);
    expect(out.error).toBeNull();
  });

  it('stops after the batch it is on when cancelled, keeping what is done', async () => {
    let batches = 0;
    const out = await askObservedValues(learners(120), () => {}, () => { batches += 1; }, () => batches >= 1);
    expect(out.cancelled).toBe(true);
    expect(Object.keys(out.values)).toHaveLength(50);
  });
});

describe('attendance by code', () => {
  const base = (attendance: Record<string, unknown>) => ({ id: 1, attendance } as unknown as Student);
  it('fills school days and days present when the list gave only days absent (all 0)', () => {
    const s = base({ schoolDays: {}, months: {}, absent: { jun: 0, jul: 0 } });
    const out = applyAttendance([s], { '1': { jun: 3, jul: 2 } }, false);
    expect(out.changed).toBe(1);
    const a = out.students[0].attendance!;
    expect(a.absent.jun).toBe(0); // the absence that came with the list is kept
    expect(a.schoolDays.jun).toBe(15);
    expect(a.months.jun).toBe(15);
  });
  it('fills an empty month with the decided absences, and leaves a complete month alone', () => {
    const s = base({ schoolDays: { jul: 20 }, months: { jul: 19 }, absent: { jul: 1 } });
    const out = applyAttendance([s], { '1': { jun: 2, jul: 5 } }, false);
    const a = out.students[0].attendance!;
    expect(a.absent.jun).toBe(2); expect(a.months.jun).toBe(13);
    expect(a.absent.jul).toBe(1); expect(a.months.jul).toBe(19);
  });
});
