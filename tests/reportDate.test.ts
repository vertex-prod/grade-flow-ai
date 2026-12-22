import { describe, expect, it } from 'vitest';
import { formatNumericDate, inputDate, parseInputDate, reportDateFor } from '@/lib/domain/format';
import { reportContext } from '@/lib/domain/grading';
import { initialState } from '@/lib/state/store';

describe('report date helpers', () => {
  it('reads and writes local YYYY-MM-DD dates without shifting the day', () => {
    const parsed = parseInputDate('2026-06-10');
    expect(parsed).not.toBeNull();
    expect(inputDate(parsed)).toBe('2026-06-10');
    expect(formatNumericDate(parsed)).toBe('06/10/2026');
    expect(parsed?.getHours()).toBe(12);
  });

  it('rejects empty or impossible dates', () => {
    for (const value of ['', '2026-02-30', '2026-13-01', 'yesterday', '06/10/2026']) expect(parseInputDate(value)).toBeNull();
  });

  it('falls back to today when no report date was chosen', () => {
    const fallback = new Date(2026, 11, 22, 9, 30);
    expect(reportDateFor('', fallback)).toBe(fallback);
    expect(reportDateFor('2026-06-10', fallback)).toEqual(parseInputDate('2026-06-10'));
  });

  it('uses the chosen date for the report issued date', () => {
    const context = reportContext({ ...initialState, reportDate: '2026-06-10' });
    expect(context.issuedDate).toBe('10 June 2026');
    expect(context.issuedDateShort).toBe('10 Jun 2026');
  });
});
