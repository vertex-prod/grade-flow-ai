/** BACKEND: POST /api/contact. Emails a contact-form message through Resend. Nothing is stored or logged. */
import { NextResponse } from 'next/server';
import { CONTACT_EMAIL } from '@/lib/domain/site';
import { MAX_BODY_BYTES, buildContactEmail, contactIp, contactRateLimited, validateContact } from '@/server/contact';

export const runtime = 'nodejs';

const failure = (detail: string, status = 502, headers?: Record<string, string>) => NextResponse.json({ detail }, { status, headers });

export async function POST(request: Request) {
  const length = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return failure('Your message is too long.', 413);

  const ip = contactIp(request);
  if (contactRateLimited(ip)) return failure('Too many messages. Please try again a little later.', 429, { 'Retry-After': '600' });

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return failure('Your message is too long.', 413);
    body = JSON.parse(raw);
  } catch {
    return failure('Invalid request.', 400);
  }

  // A filled hidden field means a bot: say it worked, send nothing.
  if (body && typeof body === 'object' && !Array.isArray(body) && typeof (body as Record<string, unknown>).website === 'string' && ((body as Record<string, unknown>).website as string).trim()) {
    return NextResponse.json({ ok: true });
  }

  const checked = validateContact(body);
  if (!checked.ok) return failure(checked.detail, 400);

  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return failure(`Contact email is not set up yet. Please email ${CONTACT_EMAIL} directly.`, 503);

  const payload = buildContactEmail(checked.value, { from: process.env.CONTACT_FROM_EMAIL, to: process.env.CONTACT_TO_EMAIL });
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) {
      console.error(`Contact email provider returned HTTP ${response.status}.`);
      return failure(`Could not send your message right now. Please email ${CONTACT_EMAIL} directly.`, 502);
    }
  } catch {
    console.error('Contact email request failed (network or timeout).');
    return failure(`Could not send your message right now. Please email ${CONTACT_EMAIL} directly.`, 502);
  }
  return NextResponse.json({ ok: true });
}
