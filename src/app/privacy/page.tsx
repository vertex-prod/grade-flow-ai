/** Public privacy notice: what GradeFlow AI does with account, class-sheet, learner and contact data. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/layout/PublicPage';
import { CONTACT_EMAIL, SITE_URL } from '@/lib/domain/site';

export const metadata: Metadata = {
  title: 'Privacy Policy · GradeFlow AI',
  description: 'How GradeFlow AI handles your account, uploaded class sheets, learner information, and optional AI drafts.',
  alternates: { canonical: '/privacy' }
};

const EMAIL_LINK = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function PrivacyPage() {
  return (
    <PublicPage
      title="Privacy Policy"
      intro="How GradeFlow AI handles your account, your uploaded class sheets, learner information, and messages you send."
      updated="December 22, 2026"
    >
      <article className="card legal-card">
        <section>
          <h2>1. Who this applies to</h2>
          <p>GradeFlow AI is a browser-based workspace that helps teachers prepare SF9 report cards and SF10 permanent records from their own grade sheets. This notice describes how the app at <a href={SITE_URL}>{SITE_URL.replace(/^https?:\/\//, '')}</a> handles personal data. It is a plain-language summary for teachers and school staff.</p>
          <p>For privacy questions or requests, contact the app owner at {EMAIL_LINK}. If you are a learner or parent asking about school records, please contact your school directly.</p>
        </section>

        <section>
          <h2>2. What data the app handles</h2>
          <ul>
            <li><strong>Account data.</strong> Your name (if you enter it), email address, and sign-in session. Accounts and passwords are managed by Supabase Auth; the app never sees or stores your password. The session is kept in this browser so you stay signed in.</li>
            <li><strong>Uploaded files and class data.</strong> The SF9 or SF10 files you choose are sent to the app&apos;s server to be read, then the learners, grades, attendance, school details, and class details needed for the reports are kept in this browser&apos;s IndexedDB storage. The app keeps learner records in this browser by default; the only server copy is the optional encrypted cloud backup described next.</li>
            <li><strong>Optional cloud backup.</strong> If you turn on cloud backup in Settings, your workspace (learners, grades, attendance, class details) is encrypted in this browser with a backup passphrase you choose before it is uploaded to Supabase. Supabase stores only the encrypted (unreadable) copy. GradeFlow does not receive or store the passphrase or the encryption key and cannot read the backup or recover it if the passphrase is forgotten.</li>
            <li><strong>Reading uploaded files.</strong> Uploaded SF9 and SF10 files are read by code only. Learner names, LRNs, grades, and birthdates are not sent to an AI service for reading or mapping.</li>
            <li><strong>Observed-value and attendance drafts.</strong> These are worked out by fixed rules in your browser from the learner&apos;s grades. Nothing is sent to an AI service or anywhere else for them.</li>
            <li><strong>Contact form.</strong> When you use the <Link href="/contact">contact page</Link>, your name, email address, and message are sent to Resend, which delivers the message to the owner&apos;s inbox. The app does not store contact messages in a database and does not log message bodies. Please do not send learner names, LRNs, grades, or other sensitive learner information through the form.</li>
            <li><strong>Basic technical data.</strong> The hosting platform (Vercel) processes standard request logs such as IP address, browser type, and timestamps to keep the site running and secure. The browser also keeps small settings such as your light/dark theme.</li>
          </ul>
        </section>

        <section>
          <h2>3. How the data is used</h2>
          <ul>
            <li>To sign you in and keep your workspace available on the device you use.</li>
            <li>To store an encrypted backup in your account when you turn on cloud backup, so you can restore it on another device.</li>
            <li>To build, preview, print, and download the SF9 reports and SF10 records you request.</li>
            <li>To draft observed values and attendance only when you explicitly ask for that optional draft.</li>
            <li>To reply to messages you send through the contact form.</li>
            <li>To protect the app from abuse, such as sign-in lockouts, access codes, rate limits, and spam protection.</li>
          </ul>
          <p>GradeFlow AI does not sell personal data, does not use it for advertising, and does not run advertising trackers.</p>
        </section>

        <section>
          <h2>4. Where data lives and who processes it</h2>
          <ul>
            <li><strong>Vercel</strong> hosts the website and runs the app&apos;s server routes and request logs.</li>
            <li><strong>Supabase</strong> provides account sign-in, stores your account email and authentication data, and — if you turn on cloud backup — stores your encrypted backup ciphertext in a table tied to your account.</li>
            <li><strong>Resend</strong> delivers contact-form messages to the owner&apos;s email inbox.</li>
            <li><strong>Google Fonts</strong> delivers the Inter web font used by the page.</li>
            <li><strong>Your browser</strong> stores the class and learner data in IndexedDB, and your session and theme in browser storage. Anyone using the same browser profile could see that saved data.</li>
          </ul>
        </section>

        <section>
          <h2>5. How long data is kept and how to delete it</h2>
          <ul>
            <li><strong>Learner and class data in the browser</strong> stays on this device until you delete it. Signing out does not delete it. To remove it, open <strong>Settings</strong>, go to <strong>Data and privacy</strong>, and choose <strong>Delete all data from this browser</strong>; this also locks cloud backup in that browser. Clearing this site&apos;s data in your browser also removes it.</li>
            <li><strong>Cloud backup</strong> (if you turn it on) stays in your account as an encrypted copy until you replace it with a new backup or your account is deleted. Signing out or deleting browser data does not delete it. Email {EMAIL_LINK} to have the cloud backup or your account deleted.</li>
            <li><strong>Downloaded PDFs and files</strong> stay wherever you saved or printed them. Delete those files yourself when you no longer need them.</li>
            <li><strong>Account data</strong> stays with Supabase while your account exists. Email {EMAIL_LINK} if you want your account deleted.</li>
            <li><strong>Contact messages</strong> stay in the owner&apos;s email inbox for as long as needed to handle your message. You can ask for a message to be deleted by emailing {EMAIL_LINK}.</li>
          </ul>
        </section>

        <section>
          <h2>6. Security</h2>
          <p>The app uses HTTPS with strict transport security, restricts API routes to signed-in accounts and optional access codes, and limits repeated requests. Cloud backups are encrypted in your browser with AES-256-GCM using a key derived from your backup passphrase (PBKDF2); the passphrase and key are never sent to the server and are not stored, so a forgotten passphrase cannot be recovered. No method of storage or transmission is completely secure, so use a trusted device and sign out or delete browser data when using a shared computer.</p>
        </section>

        <section>
          <h2>7. Learner information and the Data Privacy Act</h2>
          <p>Learner information is entered by teachers and schools. Under the Philippine Data Privacy Act of 2012 (RA 10173), the teacher or school decides why learner data is processed and must have a lawful basis, give the proper notices, and follow DepEd and school privacy rules. Learner data may include sensitive information about minors, so only enter what is needed for the report, keep access limited, and store downloaded files securely.</p>
          <p>GradeFlow AI provides the reporting tool only. It does not replace your school&apos;s privacy policies or the consent and notice processes required by your school.</p>
        </section>

        <section>
          <h2>8. Your rights</h2>
          <p>Subject to applicable law, including RA 10173, you may ask for access to your personal data, correction of inaccurate data, erasure or blocking, objection to processing, and a copy of data in a portable format. You may also complain to the National Privacy Commission (privacy.gov.ph). Send requests about this app to {EMAIL_LINK}. Learners and parents should raise school-record requests with their school.</p>
        </section>

        <section>
          <h2>9. Changes to this notice</h2>
          <p>This notice may be updated when the app changes. The latest version will be posted on this page with its update date. If you have questions, please <Link href="/contact">contact the app owner</Link>.</p>
        </section>
      </article>
    </PublicPage>
  );
}
