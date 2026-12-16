import type { MetadataRoute } from 'next';

/** What makes the site installable on a phone or computer ("Add to Home screen"). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GradeFlow AI',
    short_name: 'GradeFlow',
    description: 'Build SF9 report cards and SF10 permanent records from your grade sheets.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#ffffff',
    theme_color: '#14213d',
    categories: ['education', 'productivity'],
    icons: [
      { src: '/assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/assets/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };
}
