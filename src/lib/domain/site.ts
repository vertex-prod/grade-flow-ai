/** Public address shown in shared links, plus the inbox the contact form delivers to. */

export const CONTACT_EMAIL = 'mjrvertex@gmail.com';

const DEFAULT_SITE_URL = 'https://grade-flow-ai-silk.vercel.app';

/** Set NEXT_PUBLIC_SITE_URL only when the public address changes; an invalid value falls back to the production URL. */
export const SITE_URL = (() => {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+/i.test(raw) ? raw : DEFAULT_SITE_URL;
})();

export const SITE_NAME = 'GradeFlow AI';
export const SITE_DESCRIPTION = 'Build SF9 report cards and SF10 permanent records from your grade sheets.';
export const OG_IMAGE = '/assets/og-image.png';
