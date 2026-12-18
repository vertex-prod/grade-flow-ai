import type { NextConfig } from 'next';
import { ROUTE_SLUGS } from './src/lib/domain/routes';

const PAGES = Object.entries(ROUTE_SLUGS) as [keyof typeof ROUTE_SLUGS, string][];

// The Supabase project the app signs in to and reads from (its address is public); the browser may talk to it and to nothing else outside this site.
const supabase = (() => { try { const u = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''); return [u.origin, `wss://${u.host}`]; } catch { return []; } })();

/**
 * What the pages are allowed to load. Next writes small inline scripts and the theme is set by one, so inline scripts and styles stay allowed;
 * everything else is limited to this site, the Google font the pages use, and the saved PDF shown in a hidden frame (a blob: address) for printing.
 */
const dev = process.env.NODE_ENV !== 'production'; // `next dev` needs eval and its live-reload socket
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src ${["'self'", ...supabase, ...(dev ? ['ws:', 'wss:'] : [])].join(' ')}`,
  "frame-src 'self' blob:",
  "object-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

// (Vercel itself already sends Strict-Transport-Security with a two-year, preload value: it is not set here, so it cannot be made weaker.)
const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' }
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Old, readable paths redirect to the opaque ones so bookmarks keep working.
  async redirects() {
    return PAGES.map(([page, slug]) => ({ source: `/${page}`, destination: `/${slug}`, permanent: false }));
  },
  // The opaque path serves the real page while the address bar keeps the slug.
  // The service worker file must always be fetched fresh, or an old copy could keep running.
  async headers() {
    return [
      // Protection headers on every page and file (a security scan asked for these).
      { source: '/:path*', headers: SECURITY_HEADERS },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Content-Type', value: 'application/javascript; charset=utf-8' }] }
    ];
  },
  async rewrites() {
    return PAGES.map(([page, slug]) => ({ source: `/${slug}`, destination: `/${page}` }));
  }
};

export default nextConfig;
