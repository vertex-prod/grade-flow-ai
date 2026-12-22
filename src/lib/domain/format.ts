/** Small formatting helpers: dates, file sizes, initials, school year, age from birthdate. */
export function prettyYear(year: string): string {
  return String(year || '').replace('-', '–');
}

export function initials(name: string): string {
  return String(name || '').trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0)).join('').toUpperCase();
}

export function formatFileSize(bytes: number): string {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A value made safe for a download file name: no accents, no punctuation, at most 90 characters. */
export function safeFilename(value: unknown): string {
  return String(value || 'report').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'report';
}

const toDate = (value: Date | string | number | null | undefined) => (value instanceof Date ? value : new Date(value as string));

export function formatDate(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export function formatDateTime(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  const d = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  const t = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  return `${d} at ${t}`;
}

export function formatLongDate(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/** A local calendar date as YYYY-MM-DD, for date inputs, backup file names and saved settings. */
export function inputDate(value: Date | null | undefined): string {
  if (!value || Number.isNaN(value.getTime())) return '';
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

/** Reads YYYY-MM-DD as a local date at noon, so the calendar day never shifts across time zones; null when not a real date. */
export function parseInputDate(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

/** The chosen report/backup date, or `fallback` (today by default) when none is chosen. */
export function reportDateFor(value: string | null | undefined, fallback: Date = new Date()): Date {
  return parseInputDate(value) ?? fallback;
}

/** A date the way the SF10 form writes it: MM/DD/YYYY. */
export function formatNumericDate(value: Date | null | undefined): string {
  if (!value || Number.isNaN(value.getTime())) return '';
  return `${String(value.getMonth() + 1).padStart(2, '0')}/${String(value.getDate()).padStart(2, '0')}/${value.getFullYear()}`;
}

export function ageFromBirthdate(birthdate: string | undefined, onDate?: Date): string {
  const born = new Date(birthdate || '');
  if (!birthdate || Number.isNaN(born.getTime())) return '';
  const ref = onDate || new Date();
  let age = ref.getFullYear() - born.getFullYear();
  if (ref.getMonth() < born.getMonth() || (ref.getMonth() === born.getMonth() && ref.getDate() < born.getDate())) age -= 1;
  return age >= 0 && age < 100 ? String(age) : '';
}
