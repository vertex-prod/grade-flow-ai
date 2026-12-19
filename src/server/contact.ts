/**
 * BACKEND logic for the public contact form: validation, a small in-memory rate limit and the
 * Resend email payload. Nothing is stored and message bodies are never logged.
 */
import { CONTACT_EMAIL, SITE_NAME } from '@/lib/domain/site';

export const CONTACT_LIMIT = 5;
export const CONTACT_WINDOW_MS = 10 * 60_000;
export const MAX_BODY_BYTES = 64 * 1024;
export const CONTACT_FIELDS = { name: 100, email: 254, message: 5000 } as const;

const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** The visitor's address for rate limiting; Vercel sets x-forwarded-for at its proxy. */
export function contactIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const real = request.headers.get('x-real-ip')?.trim();
  return forwarded || real || 'unknown';
}

/** True once this visitor has sent CONTACT_LIMIT messages inside the window; allowed messages are counted. */
const hits = new Map<string, number[]>();
export function contactRateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < CONTACT_WINDOW_MS);
  if (recent.length >= CONTACT_LIMIT) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [key, list] of hits) {
      if (!list.some((t) => now - t < CONTACT_WINDOW_MS)) hits.delete(key);
    }
  }
  return false;
}
/** Only for tests. */
export function resetContactRateLimit(): void {
  hits.clear();
}

export interface ContactMessage { name: string; email: string; message: string }
export type ContactCheck = { ok: true; value: ContactMessage } | { ok: false; detail: string };

/** Checks the JSON body from the browser; trims fields and rejects header-breaking characters in the email. */
export function validateContact(input: unknown): ContactCheck {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, detail: 'Please fill in your name, email and message.' };
  const body = input as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!name || !email || !message) return { ok: false, detail: 'Please fill in your name, email and message.' };
  if (name.length > CONTACT_FIELDS.name) return { ok: false, detail: `Your name is too long (${CONTACT_FIELDS.name} characters max).` };
  if (email.length > CONTACT_FIELDS.email || /[\r\n]/.test(email) || !EMAIL.test(email)) return { ok: false, detail: 'Enter a valid email address.' };
  if (message.length > CONTACT_FIELDS.message) return { ok: false, detail: `Your message is too long (${CONTACT_FIELDS.message.toLocaleString('en-US')} characters max).` };
  return { ok: true, value: { name: name.replace(CONTROL, ''), email, message: message.replace(CONTROL, '') } };
}

export interface ResendPayload {
  from: string;
  to: string[];
  subject: string;
  text: string;
  reply_to: string;
}

/** One-line text, so a name can never add an email header or split the subject. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Builds the Resend REST payload; the default sender works for the Resend account owner's inbox. */
export function buildContactEmail(value: ContactMessage, env: { from?: string; to?: string } = {}): ResendPayload {
  const from = env.from?.trim() || `${SITE_NAME} <onboarding@resend.dev>`;
  const to = env.to?.trim() || CONTACT_EMAIL;
  const safeName = oneLine(value.name);
  return {
    from,
    to: [to],
    subject: `[${SITE_NAME} contact] ${safeName}`.slice(0, 180),
    text: `Name: ${safeName}\nEmail: ${oneLine(value.email)}\n\n${value.message}`,
    reply_to: value.email
  };
}
