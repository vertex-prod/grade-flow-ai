'use client';

/** The welcome slides. Only for someone who is signed in; a new account is sent here once, and the page can also be opened by hand to see them again. */
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Onboarding } from '@/components/onboarding/Onboarding';
import { useAuth } from '@/lib/auth/AuthProvider';

export default function WelcomePage() {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'signedOut') router.replace('/login');
    if (status === 'recovery') router.replace('/reset-password');
  }, [status, router]);
  if (status !== 'signedIn') return <div className="auth-page" role="status" aria-busy="true"><p className="auth-foot">Opening…</p></div>;
  return <Onboarding />;
}
