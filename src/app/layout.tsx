/** Root layout: page title, fonts, the saved light/dark theme, the icon sprite and the toast/dialog providers. */
import type { Metadata, Viewport } from 'next';
import { IconSprite } from '@/components/ui/Icon';
import { Providers } from '@/components/layout/Providers';
import { PwaSetup } from '@/components/layout/PwaSetup';
import { Splash } from '@/components/layout/Splash';
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/domain/site';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  icons: { icon: '/assets/favicon.svg', apple: '/assets/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'GradeFlow', statusBarStyle: 'default' },
  openGraph: {
    type: 'website',
    locale: 'en_PH',
    url: '/',
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'GradeFlow AI — SF9 report cards and SF10 permanent records ready to print' }]
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE]
  }
};

export const viewport: Viewport = { themeColor: '#14213d', width: 'device-width', initialScale: 1 };

// Apply the saved theme before first paint so dark mode does not flash light.
const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('theme');var t=s==='dark'||s==='light'?s:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','light')}})();`;

// A reset-password link signs the person in only to choose a new password. This notes it before anything else runs, so the app never treats that sign-in as a normal one.
const RECOVERY_SCRIPT = `(function(){try{if(/[#&]type=recovery/.test(location.hash))localStorage.setItem('gf-recovery','1')}catch(e){}})();`;

// The opening animation plays once per visit (each tab or app launch), not again on a reload.
const SPLASH_SCRIPT = `(function(){try{if(sessionStorage.getItem('gf-splash'))document.documentElement.setAttribute('data-splash','off');else sessionStorage.setItem('gf-splash','1')}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: RECOVERY_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SPLASH_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body suppressHydrationWarning>
        <Splash />
        <IconSprite />
        <PwaSetup />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
