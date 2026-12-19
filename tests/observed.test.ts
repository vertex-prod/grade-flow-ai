import { afterEach, describe, expect, it, vi } from 'vitest';
import { decideObservedValues } from '@/server/observed/values';
import { applyAttendance, applyObservedValues, askObservedValues, gradeSummary } from '@/lib/sf9/observed';
import type { Student } from '@/lib/domain/types';

vi.mock('@/lib/auth/supabase', () => ({ getAccessToken: vi.fn(async () => 'token') }));

const stubBrowser = () => vi.stubGlobal('window', { sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });

const all = (r: string) => Object.fromEntries(['makaDiyos', 'makatao', 'makakalikasan', 'makabansa'].map((k) => [k, { q1: r, q2: r, q3: r, q4: r }]));
const learner = (id: number) => ({ id, quarterAverage: { q1: 90, q2: 88, q3: null, q4: null }, failing: 0 });

describe('observed values by AI', () => {
  it('keeps valid answers and drops unknown ids and bad ratings', async () => {
    const caller = async () => ({ learners: [
      { id: 1, values: all('ao') },
      { id: 99, values: all('AO') },
      { id: 2, values: { ...all('SO'), makatao: { q1: 'XX', q2: 'SO', q3: 'SO', q4: 'SO' } } }
    ] });
    const out = await decideObservedValues([learner(1), learner(2)], caller);
    expect([...out.keys()]).toEqual([1]);
    expect(out.get(1)!.makaDiyos.q1).toBe('AO');
  });

  it('asks in batches of 25', async () => {
    let calls = 0;
    await decideObservedValues(Array.from({ length: 60 }, (_, i) => learner(i + 1)), async (promptText) => {
      calls += 1;
      const ids = JSON.parse(promptText.split('\n').pop()!).map((l: { id: number }) => l.id) as number[];
      return { learners: ids.map((id) => ({ id, values: all('SO') })) };
    });
    expect(calls).toBe(3);
  });

  it('asks again for learners the AI skipped', async () => {
    let calls = 0;
    const caller = async (promptText: string) => {
      calls += 1;
      const ids = JSON.parse(promptText.split('\n').pop()!).map((l: { id: number }) => l.id) as number[];
      return { learners: (calls === 1 ? ids.slice(0, 1) : ids).map((id) => ({ id, values: all('AO') })) };
    };
    const out = await decideObservedValues([learner(1), learner(2), learner(3)], caller);
    expect(calls).toBe(2);
    expect([...out.keys()].sort()).toEqual([1, 2, 3]);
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

  it('sends only grades, never the name', () => {
    const s = { id: 7, name: 'Secret Name', lrn: '123', strand: 'ABM', grades: { business_finance: { q1: 90, q2: 80, final: 70 } } } as unknown as Student;
    const sum = gradeSummary(s);
    expect(JSON.stringify(sum)).not.toContain('Secret');
    expect(sum.failing).toBe(1);
    expect(sum.quarterAverage.q1).toBe(90);
    expect(sum.quarterAverage.q3).toBeNull();
  });
});

describe('asking the AI for observed values in batches', () => {
  const learners = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, strand: 'ABM', grades: {} } as unknown as Student));
  const answer = (init?: RequestInit) => {
    const ids = (JSON.parse(String(init?.body)).learners as { id: number }[]).map((l) => l.id);
    return { ok: true, status: 200, json: async () => ({
      values: Object.fromEntries(ids.map((id) => [String(id), { makaDiyos: { q1: 'AO' } }])),
      absences: Object.fromEntries(ids.map((id) => [String(id), { jun: 1 }]))
    }) };
  };

  afterEach(() => { vi.unstubAllGlobals(); });

  it('hands each batch over as soon as it arrives, before the whole run finishes', async () => {
    stubBrowser();
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => answer(init)));
    const chunks: number[] = [];
    const progress: number[] = [];
    const out = await askObservedValues(learners(120),
      (done) => { progress.push(done); },
      (values, absences) => { chunks.push(Object.keys(values).length); expect(Object.keys(absences).length).toBeGreaterThan(0); });
    expect(chunks).toEqual([50, 50, 20]);
    expect(progress).toEqual([0, 50, 100, 120]);
    expect(Object.keys(out.values)).toHaveLength(120);
    expect(out.error).toBeNull();
  });

  it('keeps the batches already received when a later one fails', async () => {
    stubBrowser();
    let call = 0;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      call += 1;
      if (call === 2) return { ok: false, status: 502, json: async () => ({ detail: 'The AI provider failed.' }) };
      return answer(init);
    }));
    const chunks: number[] = [];
    const out = await askObservedValues(learners(120), () => {}, (values) => { chunks.push(Object.keys(values).length); });
    expect(chunks).toEqual([50]);
    expect(Object.keys(out.values)).toHaveLength(50);
    expect(out.error?.message).toBe('The AI provider failed.');
  });
});

describe('attendance by AI', () => {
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
  it('fills an empty month with the AI absences, and leaves a complete month alone', () => {
    const s = base({ schoolDays: { jul: 20 }, months: { jul: 19 }, absent: { jul: 1 } });
    const out = applyAttendance([s], { '1': { jun: 2, jul: 5 } }, false);
    const a = out.students[0].attendance!;
    expect(a.absent.jun).toBe(2); expect(a.months.jun).toBe(13);
    expect(a.absent.jul).toBe(1); expect(a.months.jul).toBe(19);
  });
});
