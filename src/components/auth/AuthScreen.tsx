'use client';

/**
 * Sign in, create an account, and reset a forgotten password through a link sent by email.
 * The accounts live in the sign-in service (Supabase Auth); passwords are never stored or logged by this app.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Brand } from '@/components/layout/Brand';
import { useUi } from '@/components/layout/Providers';
import { RECOVERY, useAuth } from '@/lib/auth/AuthProvider';
import { getSupabase } from '@/lib/auth/supabase';
import { introSeen } from '@/lib/auth/intro';
import { checkPassword } from '@/lib/auth/password';
import { clearDeviceTries, clearServerTries, deviceLockLeft, noteDeviceFailure, recordServerFailure, serverLockLeft } from '@/lib/auth/lockout';
import { pathFor } from '@/lib/domain/routes';

/** reset: the page the link in the "forgot password" email opens, where the new password is typed. */
type Mode = 'signin' | 'signup' | 'forgot' | 'reset';
/** sent: "check your email" (a link was sent to confirm a new account, or to reset a password). */
type Step = 'form' | 'sent';

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to continue to your GradeFlow AI workspace.', submit: 'Sign in' },
  signup: { title: 'Create your account', subtitle: 'Start building SF9 report cards and SF10 records.', submit: 'Create account' },
  forgot: { title: 'Reset your password', subtitle: "Enter the email you use for GradeFlow AI and we'll send you a link to choose a new password.", submit: 'Send reset link' },
  reset: { title: 'Choose a new password', subtitle: 'Type the new password for your account.', submit: 'Change password' }
};

/** Public legal and contact links shown below the sign-in form. */
function AuthLegal() {
  return (
    <p className="auth-legal">
      <Link href="/privacy">Privacy Policy</Link>
      <span aria-hidden="true">·</span>
      <Link href="/terms">Terms of Use</Link>
      <span aria-hidden="true">·</span>
      <Link href="/contact">Contact</Link>
    </p>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COOLDOWN = 60; // seconds before another email can be asked for


export function AuthScreen({ mode }: { mode: Mode }) {
  const router = useRouter();
  const { toast } = useUi();
  const { status, configured } = useAuth();
  const id = useId().replace(/:/g, '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState(''); // the sign-up code the owner of the app gave out
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>('form');
  const [wait, setWait] = useState(0);
  const [fields, setFields] = useState<Record<string, string>>({});
  // While the sign-in is paused (after 3 unsuccessful tries) the form is closed. The person is only told to come back later, never for how long.
  const [pausedUntil, setPausedUntil] = useState(0);
  const paused = pausedUntil > Date.now();
  const copy = COPY[mode];
  const strength = checkPassword(password, [name, email.split('@')[0]]);

  // Someone who is already signed in does not need the sign-in pages (the link in a confirmation email signs them in and lands here too).
  useEffect(() => {
    if (status === 'signedIn' && mode !== 'reset') router.replace(pathFor('upload'));
    if (status === 'recovery' && mode !== 'reset') router.replace('/reset-password'); // a reset link that landed on another page
    if (status === 'signedOut' && (mode === 'signin' || mode === 'signup') && !introSeen()) router.replace('/welcome'); // first time on this device
  }, [status, mode, router]);
  // The device may already be paused when the page opens; the form opens again by itself when the pause ends.
  useEffect(() => { if (mode === 'signin') { const left = deviceLockLeft(); if (left > 0) setPausedUntil(Date.now() + left); } }, [mode]);
  useEffect(() => {
    if (!pausedUntil) return;
    const timer = window.setTimeout(() => setPausedUntil(0), Math.max(0, pausedUntil - Date.now()) + 250);
    return () => window.clearTimeout(timer);
  }, [pausedUntil]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const problem = (next: Record<string, string>) => { setFields(next); return Object.keys(next).length > 0; };

  function check(): boolean {
    const next: Record<string, string> = {};
    if (mode === 'signup' && !name.trim()) next.name = 'Enter your full name.';
    if (mode !== 'reset' && !EMAIL.test(email.trim())) next.email = 'Enter a valid email address.';
    if (mode === 'signin' && !password) next.password = 'Enter your password.';
    if ((mode === 'signup' || mode === 'reset') && !strength.acceptable) next.password = 'Choose a stronger password: please follow the checklist below the box.';
    if ((mode === 'signup' || mode === 'reset') && confirm !== password) next.confirm = 'The passwords do not match.';
    if (mode === 'signup' && !code.trim()) next.code = 'Enter the sign-up code you were given.';
    return !problem(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase) { toast('Sign-in is not set up on this copy of GradeFlow.', 'error'); return; }
    if (!check()) return;
    setBusy(true);
    const address = email.trim().toLowerCase();
    const back = (path: string) => `${window.location.origin}${path}`; // where the link in the email brings the person back to
    try {
      if (mode === 'signin') {
        // Paused already (on this device, or for this email in the database): no try is made.
        const left = Math.max(deviceLockLeft(), await serverLockLeft(address));
        if (left > 0) { setPausedUntil(Date.now() + left); return; }
        window.localStorage.removeItem(RECOVERY); // signing in with the password is a normal sign-in, even after an unfinished reset
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) {
          if (/not confirmed/i.test(error.message)) { await supabase.auth.resend({ type: 'signup', email: address, options: { emailRedirectTo: back('/login') } }); setStep('sent'); setWait(COOLDOWN); return; }
          // Never say which part was wrong. Every unsuccessful try counts; the 3rd pauses the sign-in.
          const pause = Math.max(noteDeviceFailure(), await recordServerFailure(address));
          if (pause > 0) { setPausedUntil(Date.now() + pause); setPassword(''); setFields({}); }
          else setFields({ password: 'Incorrect email or password.' });
          return;
        }
        clearDeviceTries();
        void clearServerTries();
        toast('Signed in.', 'success');
        router.push(pathFor('upload'));
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: address, password, options: { data: { full_name: name.trim(), signup_code: code.trim() }, emailRedirectTo: back('/login') } });
        const taken = (error as { code?: string } | null)?.code === 'user_already_exists' || /already (been )?registered|already exists/i.test(error?.message ?? '') || (!error && data.user && (data.user.identities?.length ?? 1) === 0);
        if (taken) { setFields({ email: 'This email is already taken. Please use another email.' }); return; }
        // The database refuses a new account whose code is wrong (it answers "Database error saving new user").
        if (error && /database error saving new user/i.test(error.message)) { setFields({ code: 'That sign-up code is not right. Ask the owner of this app for it.' }); return; }
        if ((error as { code?: string } | null)?.code === 'signup_disabled') { setFields({ email: 'New accounts are closed. Ask the owner of this app to add you.' }); return; } // says nothing about any one email, so nothing leaks
        if (error) { setFields({ email: /rate|limit/i.test(error.message) ? 'Too many tries. Please try again a little later.' : 'We could not create this account. Please check the details and try again.' }); return; }
        if (data.session) { toast('Account created.', 'success'); router.push(pathFor('upload')); return; }
        setStep('sent'); setWait(COOLDOWN); setFields({});
      } else if (mode === 'forgot') {
        await supabase.auth.resetPasswordForEmail(address, { redirectTo: back('/reset-password') }); // the same answer whether or not the email has an account
        setStep('sent'); setWait(COOLDOWN); setFields({});
      } else {
        const update = await supabase.auth.updateUser({ password });
        if (update.error) {
          const same = /different from the old|same_password/i.test(`${update.error.message} ${(update.error as { code?: string }).code ?? ''}`);
          setFields({ password: same ? 'Choose a password that is different from your old one.' : 'We could not save this password. The link may have expired: ask for a new one, or try a different password.' });
          return;
        }
        await supabase.auth.signOut(); // after a reset the person signs in again with the new password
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
      if (mode === 'forgot') await supabase.auth.resetPasswordForEmail(address, { redirectTo: `${window.location.origin}/reset-password` });
      else await supabase.auth.resend({ type: 'signup', email: address, options: { emailRedirectTo: `${window.location.origin}/login` } });
      toast('If this email can receive it, a new link is on its way.', 'info');
    } catch { toast('Could not send the email. Try again in a minute.', 'error'); }
  }

  const field = (key: string, label: string, icon: 'user' | 'mail' | 'lock', input: React.ReactNode) => (
    <div className="auth-field">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <div className={`auth-control${fields[key] ? ' invalid' : ''}`}><Icon name={icon} />{input}</div>
      {fields[key] && <span className="field-error" id={`${id}-${key}-error`}>{fields[key]}</span>}
    </div>
  );
  const eye = (shown: boolean, flip: () => void) => (
    <button type="button" className="auth-eye" onClick={flip} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}><Icon name={shown ? 'eye-off' : 'eye'} /></button>
  );

  // Someone who is already signed in goes straight to the app: the sign-in form is never shown to them, not even for a moment.
  if (mode !== 'reset' && (status === 'loading' || status === 'signedIn')) {
    return <div className="auth-card" role="status" aria-busy="true"><Brand className="auth-brand" /><p className="auth-foot">Opening your workspace…</p></div>;
  }

  // The reset page needs the person the email link signed in. Without it the link was not used, or it has expired.
  if (mode === 'reset' && status === 'loading') return <div className="auth-card" role="status" aria-busy="true"><Brand className="auth-brand" /><p className="auth-foot">Checking your link…</p></div>;
  // A signed-in person without a valid reset link (the link failed, was already used, or was opened by an email scanner) must never be sent into
  // the dashboard of whichever account was left signed in on this browser, so they get the same "not valid" answer as anyone else.
  if (mode === 'reset' && status !== 'recovery') {
    return (
      <div className="auth-card" role="main">
        <Brand className="auth-brand" />
        <div className="auth-head"><h1>This link is not valid</h1><p>The link has expired or was already used. Ask for a new one.</p></div>
        <Link className="btn btn-primary btn-full auth-submit" href="/forgot-password">Send a new link</Link>
        <p className="auth-switch"><Link className="text-link" href="/login"><Icon name="arrow-left" /> Back to sign in</Link></p>
        <AuthLegal />
      </div>
    );
  }

  if (step === 'sent') {
    return (
      <div className="auth-card" role="main">
        <Brand className="auth-brand" />
        <div className="auth-success">
          <span className="auth-success-icon"><Icon name="check-circle" /></span>
          <h1>Check your email</h1>
          <p>{mode === 'forgot'
            ? <>If an account exists for <strong>{email.trim()}</strong>, a link to choose a new password is on its way. Open it on this device.</>
            : <>We sent a confirmation link to <strong>{email.trim()}</strong>. Open it to finish creating your account.</>}</p>
          <button type="button" className="btn btn-secondary btn-full" disabled={wait > 0} onClick={() => void resend()}>{wait > 0 ? `Send again in ${wait}s` : 'Send the email again'}</button>
          <Link className="btn btn-primary btn-full auth-submit" href="/login">Back to sign in</Link>
        </div>
        <AuthLegal />
      </div>
    );
  }

  return (
    <div className="auth-card" role="main">
      <Brand className="auth-brand" />
      <div className="auth-head">
        <h1>{copy.title}</h1>
        <p>{copy.subtitle}</p>
      </div>
      {!configured && <p className="field-error" role="alert">Sign-in is not set up on this copy of GradeFlow yet.</p>}

      {paused && (
        <div className="auth-paused" role="alert">
          <span className="auth-paused-icon"><Icon name="lock" /></span>
          <div>
            <strong>Sign-in is paused for now</strong>
            <p>For your security, we paused sign-in after several unsuccessful attempts. Please come back a little later and try again. If you forgot your password, you can <Link className="text-link" href="/forgot-password">reset it</Link>.</p>
          </div>
        </div>
      )}

      <form className={`auth-form${paused ? ' is-paused' : ''}`} onSubmit={submit} noValidate>
      <fieldset className="auth-fields" disabled={paused}>
        {mode === 'signup' && field('name', 'Full name', 'user', <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Juan Dela Cruz" aria-invalid={Boolean(fields.name)} />)}
        {mode !== 'reset' && field('email', 'Email address', 'mail', <input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="teacher@school.edu" aria-invalid={Boolean(fields.email)} />)}
        {mode !== 'forgot' && field('password', mode === 'reset' ? 'New password' : 'Password', 'lock', <>
          <input id={`${id}-password`} type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} placeholder={mode === 'signin' ? 'Your password' : 'At least 8 characters'} aria-invalid={Boolean(fields.password)} />
          {eye(showPassword, () => setShowPassword((v) => !v))}
        </>)}
        {(mode === 'signup' || mode === 'reset') && (
          <div className="pw-meter" data-score={strength.score} aria-live="polite">
            <div className="pw-bars" role="img" aria-label={strength.score ? `Password strength: ${strength.label}` : 'Password strength'}>
              {[1, 2, 3, 4].map((n) => <span key={n} className={strength.score >= n ? 'on' : ''} />)}
            </div>
            <span className="pw-label">{strength.label}</span>
            <ul className="pw-rules">
              {strength.rules.map((r) => (
                <li key={r.id} className={r.ok ? 'ok' : ''}><span className="pw-tick" aria-hidden="true"><Icon name="check" /></span>{r.label}</li>
              ))}
            </ul>
          </div>
        )}
        {(mode === 'signup' || mode === 'reset') && field('confirm', 'Confirm password', 'lock', <>
          <input id={`${id}-confirm`} type={showConfirm ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="Repeat your password" aria-invalid={Boolean(fields.confirm)} />
          {eye(showConfirm, () => setShowConfirm((v) => !v))}
        </>)}
        {mode === 'signup' && field('code', 'Sign-up code', 'lock', <input id={`${id}-code`} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder="The code from the owner of this app" aria-invalid={Boolean(fields.code)} />)}
        {mode === 'signin' && (
          <div className="auth-row" style={{ justifyContent: 'flex-end' }}>
            <Link className="text-link" href="/forgot-password">Forgot password?</Link>
          </div>
        )}
        <button type="submit" className="btn btn-primary btn-full auth-submit" disabled={busy || !configured}>{busy ? 'Please wait…' : copy.submit}</button>
      </fieldset>
      </form>

      {mode === 'signin' && (
        <>
          <div className="auth-divider">New to GradeFlow?</div>
          <Link className="btn btn-secondary btn-full" href="/signup">Create account</Link>
        </>
      )}
      {mode === 'signup' && <p className="auth-switch">Already have an account? <Link className="text-link" href="/login">Sign in</Link></p>}
      {(mode === 'forgot' || mode === 'reset') && (
        <p className="auth-switch">
          {/* Leaving the reset page without a new password ends the sign-in the link started. */}
          <Link className="text-link" href="/login" onClick={() => { if (mode === 'reset') void getSupabase()?.auth.signOut(); }}><Icon name="arrow-left" /> Back to sign in</Link>
        </p>
      )}
      <AuthLegal />
    </div>
  );
}
