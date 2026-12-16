/** How good a new password is, for the meter and the checklist shown while someone types it. */

const COMMON = ['password', 'passw0rd', 'qwerty', 'letmein', 'welcome', 'admin', 'iloveyou', 'abc123', '12345678', '123456789', 'gradeflow', 'teacher', 'deped', 'school'];

export interface PasswordCheck {
  /** Each rule with whether the password already meets it. */
  rules: { id: string; label: string; ok: boolean }[];
  /** 0 (nothing typed) to 4 (strong). */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  /** True when the password may be used: all the required rules are met. */
  acceptable: boolean;
}

/** `personal` are words from the person's own name and email, which must not appear in the password. */
export function checkPassword(password: string, personal: string[] = []): PasswordCheck {
  const lower = password.toLowerCase();
  const words = personal.flatMap((p) => p.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length >= 4);
  const rules = [
    { id: 'length', label: 'At least 8 characters', ok: password.length >= 8 },
    { id: 'letter', label: 'A letter', ok: /[A-Za-z]/.test(password) },
    { id: 'number', label: 'A number', ok: /\d/.test(password) },
    { id: 'plain', label: 'Not a common password, and not your name or email', ok: password.length > 0 && !COMMON.some((c) => lower.includes(c)) && !words.some((w) => lower.includes(w)) }
  ];
  const required = rules.every((r) => r.ok);
  let points = 0;
  if (password.length >= 8) points += 1;
  if (password.length >= 12) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password) && /[A-Za-z]/.test(password)) points += 1;
  if (/[^A-Za-z0-9]/.test(password)) points += 1;
  const score = (!password ? 0 : !required ? 1 : Math.max(2, Math.min(4, points))) as PasswordCheck['score'];
  return { rules, score, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][score], acceptable: required };
}
