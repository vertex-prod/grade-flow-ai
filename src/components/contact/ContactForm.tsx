'use client';

/** Public contact form: posts to /api/contact and shows the direct email address when email delivery is unavailable. */

import { useId, useState, type FormEvent } from 'react';
import { Icon } from '@/components/ui/Icon';
import { CONTACT_EMAIL } from '@/lib/domain/site';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX = { name: 100, email: 254, message: 5000 };

type Status = 'idle' | 'sending' | 'sent' | 'error';

export function ContactForm() {
  const id = useId().replace(/:/g, '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // hidden honeypot: people never see or fill it
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [fallback, setFallback] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (status === 'sending') return;
    setError('');
    setFallback(false);
    if (!name.trim() || !email.trim() || !message.trim()) { setError('Please fill in your name, email and message.'); setStatus('error'); return; }
    if (!EMAIL.test(email.trim())) { setError('Enter a valid email address.'); setStatus('error'); return; }
    if (name.trim().length > MAX.name) { setError(`Your name is too long (${MAX.name} characters max).`); setStatus('error'); return; }
    if (message.trim().length > MAX.message) { setError(`Your message is too long (${MAX.message.toLocaleString('en-US')} characters max).`); setStatus('error'); return; }
    setStatus('sending');
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), message: message.trim(), website })
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; detail?: string } | null;
      if (response.ok && data?.ok) {
        setName(''); setEmail(''); setMessage('');
        setStatus('sent');
        return;
      }
      setError(data?.detail || `Could not send your message. Please email ${CONTACT_EMAIL} directly.`);
      setFallback(response.status === 503 || response.status === 502);
      setStatus('error');
    } catch {
      setError(`Could not reach the server. Check your connection, or email ${CONTACT_EMAIL} directly.`);
      setFallback(true);
      setStatus('error');
    }
  }

  if (status === 'sent') {
    return (
      <div className="contact-success" role="status">
        <span className="contact-success-icon"><Icon name="check-circle" /></span>
        <h2>Message sent</h2>
        <p>Thanks — your message is on its way to the app owner. They will reply to the email address you gave.</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setStatus('idle'); setError(''); setFallback(false); }}>Send another message</button>
      </div>
    );
  }

  return (
    <form className="contact-form" onSubmit={submit} noValidate>
      <h2>Send a message</h2>
      {status === 'error' && error && (
        <div className="contact-error" role="alert">
          <Icon name="alert-circle" />
          <div>
            <p>{error}</p>
            {fallback && <a className="text-link" href={`mailto:${CONTACT_EMAIL}`}>Email {CONTACT_EMAIL}</a>}
          </div>
        </div>
      )}
      <div className="contact-field">
        <label htmlFor={`${id}-name`}>Your name</label>
        <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={MAX.name} placeholder="Juan Dela Cruz" aria-invalid={status === 'error' && !name.trim()} />
      </div>
      <div className="contact-field">
        <label htmlFor={`${id}-email`}>Email address</label>
        <input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={MAX.email} placeholder="you@example.com" aria-invalid={status === 'error' && (!email.trim() || !EMAIL.test(email.trim()))} />
      </div>
      <div className="contact-field">
        <label htmlFor={`${id}-message`}>Message</label>
        <textarea id={`${id}-message`} value={message} onChange={(e) => setMessage(e.target.value)} rows={6} maxLength={MAX.message} placeholder="Tell me what you need help with." aria-invalid={status === 'error' && !message.trim()} />
      </div>
      <div className="contact-honeypot" aria-hidden="true">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" />
      </div>
      <div className="contact-actions">
        <button type="submit" className="btn btn-primary" disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Send message'}</button>
        <span className="contact-privacy">Goes to {CONTACT_EMAIL} through our email service.</span>
      </div>
    </form>
  );
}
