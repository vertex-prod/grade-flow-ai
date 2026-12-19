/** Public contact page: sends a message through /api/contact and always shows the direct email address. */
import type { Metadata } from 'next';
import { ContactForm } from '@/components/contact/ContactForm';
import { PublicPage } from '@/components/layout/PublicPage';
import { Icon } from '@/components/ui/Icon';
import { CONTACT_EMAIL } from '@/lib/domain/site';

export const metadata: Metadata = {
  title: 'Contact · GradeFlow AI',
  description: 'Send a question, bug report, or privacy request to the GradeFlow AI app owner.',
  alternates: { canonical: '/contact' }
};

export default function ContactPage() {
  return (
    <PublicPage
      title="Contact"
      intro="Questions, feedback, bug reports, or privacy requests? Send a message and it goes to the app owner's inbox."
    >
      <div className="contact-layout">
        <article className="card legal-card contact-card">
          <ContactForm />
        </article>
        <aside className="card legal-card contact-aside">
          <h2>Prefer email?</h2>
          <p>Write directly to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. You can also use this address for privacy requests, such as asking what data is stored or asking for your account to be deleted.</p>
          <p className="contact-note"><Icon name="shield-check" /> Please do not include learner names, LRNs, grades, or other sensitive learner information in your message. Describe the issue instead.</p>
          <p className="contact-note"><Icon name="message" /> Replies usually go to the email address you provide. The contact form is delivered through Resend.</p>
        </aside>
      </div>
    </PublicPage>
  );
}
