import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/domain/site';

/** Only the public pages belong in the sitemap; workspace pages are private and marked noindex. */
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date('2026-12-19T00:00:00.000Z');
  return [
    { url: `${SITE_URL}/welcome`, lastModified, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/contact`, lastModified, changeFrequency: 'yearly', priority: 0.6 },
    { url: `${SITE_URL}/privacy`, lastModified, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${SITE_URL}/terms`, lastModified, changeFrequency: 'yearly', priority: 0.5 }
  ];
}
