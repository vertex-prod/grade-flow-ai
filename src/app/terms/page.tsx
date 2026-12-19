/** Public terms of use for GradeFlow AI. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/layout/PublicPage';
import { CONTACT_EMAIL } from '@/lib/domain/site';

export const metadata: Metadata = {
  title: 'Terms of Use · GradeFlow AI',
  description: 'Plain-language terms for using GradeFlow AI to prepare SF9 report cards and SF10 permanent records.',
  alternates: { canonical: '/terms' }
};

export default function TermsPage() {
  return (
    <PublicPage
      title="Terms of Use"
      intro="Plain-language terms for teachers and schools using GradeFlow AI."
      updated="December 19, 2026"
    >
      <article className="card legal-card">
        <section>
          <h2>1. Using GradeFlow AI</h2>
          <p>GradeFlow AI helps teachers build SF9 report cards and SF10 permanent records from their own grade sheets. By using the app, you agree to these terms. If you use it for a school, you confirm that you are allowed to upload and process the school&apos;s records.</p>
        </section>

        <section>
          <h2>2. Your responsibilities</h2>
          <ul>
            <li>Check every generated report, grade, and detail against your official school records before signing, printing, or submitting it.</li>
            <li>Follow current DepEd policies, school rules, and the Data Privacy Act of 2012 (RA 10173) when handling learner information.</li>
            <li>Use a secure account, keep your password private, and do not share your sign-in or access code with people who should not see the data.</li>
            <li>Keep downloaded PDFs and files secure, and delete browser data when you finish using a shared computer.</li>
          </ul>
        </section>

        <section>
          <h2>3. Acceptable use</h2>
          <p>Do not upload data you have no authority to process, try to access another person&apos;s account or workspace, disrupt the service, or use the app for anything unlawful. The app owner may limit access or remove accounts that break these rules.</p>
        </section>

        <section>
          <h2>4. Accounts and availability</h2>
          <p>Sign-in is handled through Supabase Auth, and the app owner may close new sign-ups, restrict allowed accounts, or require an access code. The app is offered as-is and may be changed, paused, or unavailable at times, including when hosting, sign-in, or email services have problems.</p>
        </section>

        <section>
          <h2>5. Third-party services</h2>
          <p>The app relies on services such as Vercel for hosting, Supabase for sign-in, Resend for contact-form email, Google Fonts for the font, and optionally an AI provider for observed-value and attendance drafts. Your use of those services may also be subject to their own terms.</p>
        </section>

        <section>
          <h2>6. No warranty and limitation</h2>
          <p>The app is provided without warranties of any kind, express or implied. The app owner is not liable for indirect or consequential losses, or for losses caused by relying on a report that was not checked against official school records. Nothing in these terms limits rights that cannot be limited by law.</p>
        </section>

        <section>
          <h2>7. Privacy</h2>
          <p>Our <Link href="/privacy">Privacy Policy</Link> explains what data the app handles, where it is stored, and how to delete it. Please read it together with these terms.</p>
        </section>

        <section>
          <h2>8. Changes and contact</h2>
          <p>These terms may be updated as the app changes; the latest version will be posted on this page with its update date. Questions about these terms can be sent through the <Link href="/contact">contact page</Link> or to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </section>
      </article>
    </PublicPage>
  );
}
