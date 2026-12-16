'use client';

/**
 * Home: sends the visitor to the upload page. A link from an email (reset password, confirm email) can land here with its sign-in details after
 * the # in the address; that part is kept and handed to the right page, never dropped by the redirect.
 */
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { pathFor } from '@/lib/domain/routes';

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    const hash = window.location.hash;
    if (/[#&]type=recovery/.test(hash)) window.location.replace(`/reset-password${hash}`);
    else if (/[#&]access_token=/.test(hash)) window.location.replace(`/login${hash}`);
    else router.replace(pathFor('upload'));
  }, [router]);
  return null;
}
