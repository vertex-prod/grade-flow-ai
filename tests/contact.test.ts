import { afterEach, describe, expect, it } from 'vitest';
import { CONTACT_LIMIT, buildContactEmail, contactIp, contactRateLimited, resetContactRateLimit, validateContact } from '@/server/contact';

afterEach(() => resetContactRateLimit());

describe('contact form validation', () => {
  it('trims a valid message and keeps the text', () => {
    const result = validateContact({ name: '  Juan Dela Cruz ', email: ' juan@example.com ', message: ' Hello there! ' });
    expect(result).toEqual({ ok: true, value: { name: 'Juan Dela Cruz', email: 'juan@example.com', message: 'Hello there!' } });
  });

  it('rejects missing fields, bad emails and over-long text', () => {
    expect(validateContact(null)).toMatchObject({ ok: false });
    expect(validateContact({ name: 'Juan', email: 'juan@example.com' })).toMatchObject({ ok: false });
    expect(validateContact({ name: 'Juan', email: 'not-an-email', message: 'Hello' })).toMatchObject({ ok: false });
    expect(validateContact({ name: 'Juan', email: 'juan@example.com\r\nBcc: x@y.com', message: 'Hello' })).toMatchObject({ ok: false });
    expect(validateContact({ name: 'x'.repeat(101), email: 'juan@example.com', message: 'Hello' })).toMatchObject({ ok: false });
    expect(validateContact({ name: 'Juan', email: 'juan@example.com', message: 'x'.repeat(5001) })).toMatchObject({ ok: false });
  });
});

describe('contact email payload', () => {
  it('uses the default sender and inbox, and puts the visitor in reply_to', () => {
    const payload = buildContactEmail({ name: 'Juan\r\nDela Cruz', email: 'juan@example.com', message: 'Hello\nThere' });
    expect(payload.from).toBe('GradeFlow AI <onboarding@resend.dev>');
    expect(payload.to).toEqual(['mjrvertex@gmail.com']);
    expect(payload.reply_to).toBe('juan@example.com');
    expect(payload.subject).toBe('[GradeFlow AI contact] Juan Dela Cruz');
    expect(payload.subject).not.toMatch(/[\r\n]/);
    expect(payload.text).toContain('Name: Juan Dela Cruz');
    expect(payload.text).toContain('juan@example.com');
    expect(payload.text).toContain('Hello\nThere');
  });

  it('allows sender and recipient overrides', () => {
    const payload = buildContactEmail({ name: 'Juan', email: 'juan@example.com', message: 'Hello' }, { from: 'GradeFlow <hello@school.edu>', to: 'admin@school.edu' });
    expect(payload.from).toBe('GradeFlow <hello@school.edu>');
    expect(payload.to).toEqual(['admin@school.edu']);
  });
});

describe('contact rate limit and visitor address', () => {
  it('allows the limit then blocks, and opens again after the window', () => {
    const now = 1_000_000;
    for (let i = 0; i < CONTACT_LIMIT; i++) expect(contactRateLimited('1.2.3.4', now)).toBe(false);
    expect(contactRateLimited('1.2.3.4', now)).toBe(true);
    expect(contactRateLimited('5.6.7.8', now)).toBe(false);
    expect(contactRateLimited('1.2.3.4', now + 10 * 60_000 + 1)).toBe(false);
  });

  it('reads the first forwarded address', () => {
    const request = new Request('https://example.com/api/contact', { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } });
    expect(contactIp(request)).toBe('203.0.113.9');
    expect(contactIp(new Request('https://example.com/api/contact'))).toBe('unknown');
  });
});
