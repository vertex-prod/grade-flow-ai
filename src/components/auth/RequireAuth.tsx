'use client';

/** Shows its pages only to a signed-in person; anyone else is sent to the sign-in page (the app's data is never shown to them). */

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { needsIntro } from '@/lib/auth/intro';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const intro = status === 'signedIn' && needsIntro(user);
  const router = useRouter();
  useEffect(() => {
    if (status === 'signedOut') router.replace('/login');
    if (status === 'recovery') router.replace('/reset-password'); // a reset link does not open the app: the new password comes first
    if (intro) router.replace('/welcome'); // a new account sees the welcome slides once, before the dashboard
  }, [status, intro, router]);
  if (status !== 'signedIn' || intro) return <div className="auth-page" role="status" aria-busy="true"><p className="auth-foot">Checking your sign-in…</p></div>;
  return <>{children}</>;
}
