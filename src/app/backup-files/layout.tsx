/** The page the emailed backup link opens: the signed-in teacher's SF9 and SF10 saved in the cloud, no sidebar and no local data needed. */
import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/RequireAuth';

export const metadata: Metadata = { title: 'Backup files · GradeFlow AI', robots: { index: false, follow: false } };

export default function BackupFilesLayout({ children }: { children: React.ReactNode }) {
  return <RequireAuth><div className="backup-files-page">{children}</div></RequireAuth>;
}
