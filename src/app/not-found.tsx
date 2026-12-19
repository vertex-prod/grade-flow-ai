/** Branded 404 page for paths that do not exist. Next.js adds a noindex meta tag to not-found responses. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/layout/PublicPage';
import { Icon } from '@/components/ui/Icon';

export const metadata: Metadata = { title: 'Page not found · GradeFlow AI' };

export default function NotFound() {
  return (
    <PublicPage>
      <div className="card not-found-card">
        <span className="not-found-code" aria-hidden="true">404</span>
        <h1>Page not found</h1>
        <p>The page you are looking for does not exist, or it may have moved. If you opened a workspace link, sign in and continue from your workspace.</p>
        <div className="not-found-actions">
          <Link className="btn btn-primary" href="/welcome"><Icon name="arrow-left" /> Back to welcome</Link>
          <Link className="btn btn-secondary" href="/contact">Contact</Link>
        </div>
      </div>
    </PublicPage>
  );
}
