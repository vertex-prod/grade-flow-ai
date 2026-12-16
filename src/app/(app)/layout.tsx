/** Layout for every app page: wraps them in the sidebar, top bar and step bar (components/layout/Shell). */
import { Shell } from '@/components/layout/Shell';
import { RequireAuth } from '@/components/auth/RequireAuth';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <RequireAuth><Shell>{children}</Shell></RequireAuth>;
}
