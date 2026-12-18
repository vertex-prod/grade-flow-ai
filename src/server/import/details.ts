/**
 * Normalizers for school year, grade level, and semester strings read from uploaded sheets.
 */

export const norm = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** "SY 2024 - 2025", "2024-25", "2024/2025" -> "2024-2025". Empty when it is not a school year. */
export function normSy(value: unknown): string {
  const m = /(?<!\d)(20\d{2})\s*(?:[-–—/]|to)\s*(20)?(\d{2})(?!\d)/i.exec(String(value ?? ''));
  if (!m) return '';
  const start = Number(m[1]);
  const end = Number(`${m[2] ?? String(start).slice(0, 2)}${m[3]}`);
  return end === start + 1 ? `${start}-${end}` : '';
}

const ROMAN: Record<string, string> = { xi: '11', xii: '12', x: '10' };
/** "Grade 12", "G-12", "XII" -> "12". Empty when no grade number can be found. */
export function normGrade(value: unknown): string {
  const t = String(value ?? '').trim().toLowerCase();
  const d = /(?<!\d)(\d{1,2})(?!\d)/.exec(t);
  if (d) return String(Number(d[1]));
  const r = /\b(xii|xi|x)\b/.exec(t);
  return r ? ROMAN[r[1]] : '';
}

/** "1st", "First semester", "2" -> "1" or "2". */
export function normSem(value: unknown): string {
  const t = String(value ?? '').trim().toLowerCase();
  if (/\b(1|1st|first|i)\b/.test(t)) return '1';
  if (/\b(2|2nd|second|ii)\b/.test(t)) return '2';
  return '';
}
