'use client';

/** Shows its pages only to a signed-in person; anyone else is sent to the sign-in page (the app's data is never shown to them). */

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { introSeen } from '@/lib/auth/intro';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'signedOut') router.replace(introSeen() ? '/login' : '/welcome'); // first time on this device: the welcome slides come first
    if (status === 'recovery') router.replace('/reset-password'); // a reset link does not open the app: the new password comes first
  }, [status, router]);
  // While it is checked who is signed in, only the empty background shows (no text): the app's data is still never shown to anyone who is not signed in.
  if (status !== 'signedIn') return <div className="auth-page" role="status" aria-busy="true" aria-label="Checking your sign-in" />;
  return <>{children}</>;
}
