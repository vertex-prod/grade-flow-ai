/** Shared frame for the public pages (privacy, terms, contact, 404): brand header, readable column and legal links. */
import Link from 'next/link';
import { Brand } from '@/components/layout/Brand';
import { CONTACT_EMAIL } from '@/lib/domain/site';

export function PublicPage({ title, intro, updated, children }: { title?: string; intro?: string; updated?: string; children: React.ReactNode }) {
  return (
    <div className="public-page">
      <header className="public-top">
        <Brand href="/welcome" />
        <nav className="public-nav" aria-label="Site">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/contact">Contact</Link>
          <Link className="btn btn-secondary btn-sm" href="/login">Sign in</Link>
        </nav>
      </header>
      <main className="public-main">
        {(title || intro) && (
          <header className="public-head">
            {title && <h1>{title}</h1>}
            {intro && <p>{intro}</p>}
            {updated && <p className="public-updated">Last updated: {updated}</p>}
          </header>
        )}
        {children}
      </main>
      <footer className="public-footer">
        <span>GradeFlow AI · A private workspace for teachers.</span>
        <nav aria-label="Legal and contact">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Use</Link>
          <Link href="/contact">Contact</Link>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </nav>
      </footer>
    </div>
  );
}
