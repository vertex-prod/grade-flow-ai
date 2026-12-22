import type { MetadataRoute } from 'next';
import { ROUTE_SLUGS } from '@/lib/domain/routes';
import { SITE_URL } from '@/lib/domain/site';

// Workspace pages are private (the app layout also marks them noindex); only the public pages are open to crawlers.
const APP_PATHS = ['/upload', '/verification', '/report-card', '/generated-reports', '/sf10', '/summary', '/history', '/settings', '/help', '/backup-files'];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', ...APP_PATHS, ...Object.values(ROUTE_SLUGS).map((slug) => `/${slug}`)]
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL
  };
}
