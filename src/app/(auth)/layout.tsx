/** Standalone layout for the sign-in, sign-up and password screens (no sidebar or top bar). */
import type { Metadata } from 'next';

// Utility screens are not public content: keep them out of search results.
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="auth-page">{children}</div>;
}
