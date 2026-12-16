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
    { id: 'length', label: 'At least 10 characters', ok: password.length >= 10 },
    { id: 'case', label: 'An uppercase and a lowercase letter', ok: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { id: 'number', label: 'A number', ok: /\d/.test(password) },
    { id: 'symbol', label: 'A symbol, such as ! ? # $ % &', ok: /[^A-Za-z0-9]/.test(password) },
    { id: 'plain', label: 'Not a common password, and not your name or email', ok: password.length > 0 && !COMMON.some((c) => lower.includes(c)) && !words.some((w) => lower.includes(w)) }
  ];
  const required = rules.every((r) => r.ok);
  // Every rule met is "Good"; a long password (14+) or one with few repeated characters is "Strong".
  const varied = new Set(password).size >= Math.ceil(password.length * 0.6);
  const score = (!password ? 0 : !required ? (rules.filter((r) => r.ok).length >= 3 ? 2 : 1) : password.length >= 14 && varied ? 4 : 3) as PasswordCheck['score'];
  return { rules, score, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][score], acceptable: required };
}
