'use client';

/**
 * The "I am not a robot" check (hCaptcha) shown under the sign-in, sign-up and reset forms. It appears only when the site key is set
 * (NEXT_PUBLIC_HCAPTCHA_SITE_KEY); the matching secret key is entered in Supabase (Authentication → Attack Protection), never in this app.
 * A token can be used once, so the check is renewed with `resetKey` after every try.
 */

import { useEffect, useRef } from 'react';

export const CAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY ?? '';

interface HCaptcha {
  render: (el: HTMLElement, options: { sitekey: string; theme?: string; callback: (token: string) => void; 'expired-callback': () => void; 'error-callback': () => void }) => string;
  remove: (id: string) => void;
}
declare global { interface Window { hcaptcha?: HCaptcha } }

const SCRIPT = 'https://js.hcaptcha.com/1/api.js?render=explicit';
let loading: Promise<void> | null = null;
const loadScript = () => (loading ??= new Promise<void>((resolve, reject) => {
  if (window.hcaptcha) { resolve(); return; }
  const tag = document.createElement('script');
  tag.src = SCRIPT; tag.async = true; tag.onload = () => resolve(); tag.onerror = () => { loading = null; reject(new Error('captcha script')); };
  document.head.appendChild(tag);
}));

export function Captcha({ onToken, resetKey }: { onToken: (token: string) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!CAPTCHA_SITE_KEY || !box.current) return;
    let widget: string | null = null, gone = false;
    onToken('');
    loadScript().then(() => {
      if (gone || !box.current || !window.hcaptcha) return;
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      widget = window.hcaptcha.render(box.current, {
        sitekey: CAPTCHA_SITE_KEY, theme: dark ? 'dark' : 'light',
        callback: (token) => onToken(token), 'expired-callback': () => onToken(''), 'error-callback': () => onToken('')
      });
    }).catch(() => onToken(''));
    return () => { gone = true; if (widget && window.hcaptcha) window.hcaptcha.remove(widget); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
  if (!CAPTCHA_SITE_KEY) return null;
  return <div className="auth-captcha" ref={box} />;
}
