import type { APIRoute } from 'astro';

// Crawling stays open: a crawler must fetch a page to see whether it may be
// indexed (the X-Robots-Tag header of the site image decides that).
export const GET: APIRoute = ({ site }) =>
  new Response(
    `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap-index.xml', site).href}\n`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
