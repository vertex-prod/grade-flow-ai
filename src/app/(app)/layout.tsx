/** Layout for every app page: wraps them in the sidebar, top bar and step bar (components/layout/Shell). */
import type { Metadata } from 'next';
import { Shell } from '@/components/layout/Shell';
import { RequireAuth } from '@/components/auth/RequireAuth';

// Workspace pages contain learner data and only make sense when signed in: keep them out of search engines.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <RequireAuth><Shell>{children}</Shell></RequireAuth>;
}
