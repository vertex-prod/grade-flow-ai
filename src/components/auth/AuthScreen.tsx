'use client';

/**
 * Sign in, create an account, and reset a forgotten password with a 6-digit code sent by email.
 * The accounts live in the sign-in service (Supabase Auth); passwords are never stored or logged by this app.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Brand } from '@/components/layout/Brand';
import { useUi } from '@/components/layout/Providers';
import { useAuth } from '@/lib/auth/AuthProvider';
import { getSupabase, setRemember as rememberChoice } from '@/lib/auth/supabase';
import { pathFor } from '@/lib/domain/routes';

type Mode = 'signin' | 'signup' | 'forgot';
/** form: the first screen; code: the 6-digit code from the email (to confirm a new account, or to reset a password). */
type Step = 'form' | 'code';

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to continue to your GradeFlow AI workspace.', submit: 'Sign in' },
  signup: { title: 'Create your account', subtitle: 'Start building SF9 report cards and SF10 records.', submit: 'Create account' },
  forgot: { title: 'Reset your password', subtitle: "Enter the email you use for GradeFlow AI and we'll send you a 6-digit code.", submit: 'Send code' }
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COOLDOWN = 60; // seconds before another code can be asked for

/** At least 8 characters with a letter and a number. */
const strongEnough = (password: string) => password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);

export function AuthScreen({ mode }: { mode: Mode }) {
  const router = useRouter();
  const { toast } = useUi();
  const { status, configured } = useAuth();
  const id = useId().replace(/:/g, '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>('form');
  const [wait, setWait] = useState(0);
  const [fields, setFields] = useState<Record<string, string>>({});
  const copy = COPY[mode];

  // Someone who is already signed in does not need these pages (except while resetting a password, where the code signs them in for a moment).
  useEffect(() => { if (status === 'signedIn' && !(mode === 'forgot' && step === 'code')) router.replace(pathFor('upload')); }, [status, mode, step, router]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const problem = (next: Record<string, string>) => { setFields(next); return Object.keys(next).length > 0; };

  function checkForm(): boolean {
    const next: Record<string, string> = {};
    if (mode === 'signup' && !name.trim()) next.name = 'Enter your full name.';
    if (!EMAIL.test(email.trim())) next.email = 'Enter a valid email address.';
    if (mode !== 'forgot') {
      if (mode === 'signup' ? !strongEnough(password) : !password) next.password = mode === 'signup' ? 'Use at least 8 characters with a letter and a number.' : 'Enter your password.';
      if (mode === 'signup' && confirm !== password) next.confirm = 'The passwords do not match.';
    }
    return !problem(next);
  }

  function checkCode(): boolean {
    const next: Record<string, string> = {};
    if (!/^\d{6}$/.test(code.trim())) next.code = 'Enter the 6-digit code from the email.';
    if (mode === 'forgot') {
      if (!strongEnough(password)) next.password = 'Use at least 8 characters with a letter and a number.';
      if (confirm !== password) next.confirm = 'The passwords do not match.';
    }
    return !problem(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase) { toast('Sign-in is not set up on this copy of GradeFlow.', 'error'); return; }
    if (step === 'form' ? !checkForm() : !checkCode()) return;
    setBusy(true);
    const address = email.trim().toLowerCase();
    try {
      if (step === 'form' && mode === 'signin') {
        rememberChoice(remember);
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) {
          // Never say which part was wrong, and do not reveal whether the email has an account.
          if (/not confirmed/i.test(error.message)) { await supabase.auth.resend({ type: 'signup', email: address }); setStep('code'); setWait(COOLDOWN); toast('Please confirm your email first. We sent you a 6-digit code.', 'info'); }
          else setFields({ password: 'Incorrect email or password.' });
          return;
        }
        toast('Signed in.', 'success');
        router.push(pathFor('upload'));
      } else if (step === 'form' && mode === 'signup') {
        rememberChoice(true);
        const { data, error } = await supabase.auth.signUp({ email: address, password, options: { data: { full_name: name.trim() } } });
        if (error) { setFields({ email: /rate|limit/i.test(error.message) ? 'Too many tries. Please wait a few minutes.' : 'We could not create this account. Check the details, or sign in if you already have one.' }); return; }
        if (data.session) { toast('Account created.', 'success'); router.push(pathFor('upload')); return; }
        setStep('code'); setWait(COOLDOWN); setFields({});
        toast('We sent a 6-digit code to your email.', 'info');
      } else if (step === 'form' && mode === 'forgot') {
        await supabase.auth.resetPasswordForEmail(address); // the same answer whether or not the email has an account
        setStep('code'); setWait(COOLDOWN); setFields({}); setPassword(''); setConfirm('');
        toast('If this email has an account, a 6-digit code is on its way.', 'info');
      } else if (mode === 'signup' || mode === 'signin') {
        const { error } = await supabase.auth.verifyOtp({ email: address, token: code.trim(), type: 'signup' });
        if (error) { setFields({ code: 'That code is wrong or has expired. Ask for a new one.' }); return; }
        toast('Email confirmed. Welcome!', 'success');
        router.push(pathFor('upload'));
      } else {
        const { error } = await supabase.auth.verifyOtp({ email: address, token: code.trim(), type: 'recovery' });
        if (error) { setFields({ code: 'That code is wrong or has expired. Ask for a new one.' }); return; }
        const update = await supabase.auth.updateUser({ password });
        await supabase.auth.signOut(); // after a reset the person signs in again with the new password
        if (update.error) { setFields({ password: 'We could not save the new password. Try a different one.' }); setStep('form'); return; }
        toast('Your password was changed. Please sign in.', 'success');
        router.push('/login');
      }
    } catch {
      toast('Could not reach the sign-in service. Check your internet connection and try again.', 'error');
    } finally { setBusy(false); }
  }

  async function resend() {
    const supabase = getSupabase();
    if (!supabase || wait > 0) return;
    const address = email.trim().toLowerCase();
    setWait(COOLDOWN);
    try {
      if (mode === 'forgot') await supabase.auth.resetPasswordForEmail(address);
      else await supabase.auth.resend({ type: 'signup', email: address });
      toast('If this email can receive a code, a new one is on its way.', 'info');
    } catch { toast('Could not send the code. Try again in a minute.', 'error'); }
  }

  const field = (key: string, label: string, icon: 'user' | 'mail' | 'lock', input: React.ReactNode, hint?: string) => (
    <div className="auth-field">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <div className={`auth-control${fields[key] ? ' invalid' : ''}`}>{<Icon name={icon} />}{input}</div>
      {hint && !fields[key] && <span className="field-hint">{hint}</span>}
      {fields[key] && <span className="field-error" id={`${id}-${key}-error`}>{fields[key]}</span>}
    </div>
  );
  const eye = (shown: boolean, flip: () => void) => (
    <button type="button" className="auth-eye" onClick={flip} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}><Icon name={shown ? 'eye-off' : 'eye'} /></button>
  );

  const heading = step === 'code'
    ? { title: mode === 'forgot' ? 'Enter the code' : 'Confirm your email', subtitle: <>We sent a 6-digit code to <strong>{email.trim()}</strong>. It works for a short time only.</>, submit: mode === 'forgot' ? 'Change password' : 'Confirm email' }
    : { title: copy.title, subtitle: copy.subtitle, submit: copy.submit };

  return (
    <div className="auth-card" role="main">
      <Brand className="auth-brand" />
      <div className="auth-head">
        <h1>{heading.title}</h1>
        <p>{heading.subtitle}</p>
      </div>
      {!configured && <p className="field-error" role="alert">Sign-in is not set up on this copy of GradeFlow yet.</p>}

      <form className="auth-form" onSubmit={submit} noValidate>
        {step === 'form' && (
          <>
            {mode === 'signup' && field('name', 'Full name', 'user', <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Juan Dela Cruz" aria-invalid={Boolean(fields.name)} />)}
            {field('email', 'Email address', 'mail', <input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="teacher@school.edu" aria-invalid={Boolean(fields.email)} />)}
            {mode !== 'forgot' && field('password', 'Password', 'lock', <>
              <input id={`${id}-password`} type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'} aria-invalid={Boolean(fields.password)} />
              {eye(showPassword, () => setShowPassword((v) => !v))}
            </>)}
            {mode === 'signup' && field('confirm', 'Confirm password', 'lock', <>
              <input id={`${id}-confirm`} type={showConfirm ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="Repeat your password" aria-invalid={Boolean(fields.confirm)} />
              {eye(showConfirm, () => setShowConfirm((v) => !v))}
            </>)}
            {mode === 'signin' && (
              <div className="auth-row">
                <label className="auth-check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span>Remember me</span></label>
                <Link className="text-link" href="/forgot-password">Forgot password?</Link>
              </div>
            )}
          </>
        )}

        {step === 'code' && (
          <>
            {field('code', '6-digit code', 'lock', <input id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" aria-invalid={Boolean(fields.code)} />)}
            {mode === 'forgot' && field('password', 'New password', 'lock', <>
              <input id={`${id}-password`} type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" aria-invalid={Boolean(fields.password)} />
              {eye(showPassword, () => setShowPassword((v) => !v))}
            </>)}
            {mode === 'forgot' && field('confirm', 'Confirm new password', 'lock', <>
              <input id={`${id}-confirm`} type={showConfirm ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="Repeat the new password" aria-invalid={Boolean(fields.confirm)} />
              {eye(showConfirm, () => setShowConfirm((v) => !v))}
            </>)}
          </>
        )}

        <button type="submit" className="btn btn-primary btn-full auth-submit" disabled={busy || !configured}>{busy ? 'Please wait…' : heading.submit}</button>
        {step === 'code' && (
          <button type="button" className="btn btn-secondary btn-full" disabled={wait > 0} onClick={() => void resend()}>{wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}</button>
        )}
      </form>

      {mode === 'signin' && step === 'form' && (
        <>
          <div className="auth-divider">New to GradeFlow?</div>
          <Link className="btn btn-secondary btn-full" href="/signup">Create account</Link>
        </>
      )}
      {mode === 'signup' && <p className="auth-switch">Already have an account? <Link className="text-link" href="/login">Sign in</Link></p>}
      {mode === 'forgot' && <p className="auth-switch"><Link className="text-link" href="/login"><Icon name="arrow-left" /> Back to sign in</Link></p>}
    </div>
  );
}
