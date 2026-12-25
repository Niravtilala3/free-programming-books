import type { APIRoute } from 'astro';
import meta from '../data/meta.json';

const staticPaths = ['/', '/books/', '/courses/', '/casts/', '/more/', '/languages/'];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = ({ site }) => {
  const origin = site ?? new URL('https://devfreebooks.vercel.app');
  const today = new Date().toISOString().slice(0, 10);
  const slugs = Object.values(((meta as any).categorySlugs || {}) as Record<string, string>).sort();
  const languageSlugs = (((meta as any).languages || []) as Array<{ slug: string }>)
    .map((language) => language.slug)
    .sort();

  const urls = [
    ...staticPaths.map(
      (path) =>
        `  <url>\n    <loc>${escapeXml(new URL(path, origin).href)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${path === '/' ? '1.0' : '0.8'}</priority>\n  </url>`
    ),
    ...slugs.map(
      (slug) =>
        `  <url>\n    <loc>${escapeXml(new URL(`/category/${encodeURIComponent(slug)}/`, origin).href)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>`
    ),
    ...languageSlugs.map(
      (slug) =>
        `  <url>\n    <loc>${escapeXml(new URL(`/language/${encodeURIComponent(slug)}/`, origin).href)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>`
    ),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
