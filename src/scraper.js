import * as cheerio from 'cheerio';

const ALLOWED_HOST = new URL(process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com').hostname;
const USER_AGENT = 'BestBondageVideosNuvioAddon/0.1 (+owner-authorized catalog integration)';

function safeHttpUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    // Keep scraping within the configured source host. External media hosts are not scraped here.
    if (url.hostname !== ALLOWED_HOST && !url.hostname.endsWith(`.${ALLOWED_HOST}`)) return null;
    return url.href;
  } catch { return null; }
}

export async function fetchPage(url) {
  const parsed = new URL(url);
  if (parsed.hostname !== ALLOWED_HOST && !parsed.hostname.endsWith(`.${ALLOWED_HOST}`)) {
    throw new Error('Refusing to fetch a URL outside SOURCE_BASE_URL');
  }
  const response = await fetch(parsed, {
    headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html')) throw new Error(`Expected HTML, received ${type}`);
  return await response.text();
}

export function parseListing(html, pageUrl) {
  const $ = cheerio.load(html);
  const entries = new Map();
  $('a[href]').each((_, node) => {
    const anchor = $(node);
    const href = safeHttpUrl(anchor.attr('href'), pageUrl);
    if (!href || href === pageUrl) return;
    const title = (anchor.attr('title') || anchor.find('img').attr('alt') || anchor.text()).replace(/\s+/g, ' ').trim();
    const image = safeHttpUrl(anchor.find('img').first().attr('data-src') || anchor.find('img').first().attr('src') || '', pageUrl);
    if (!title || title.length < 3 || !image) return;
    entries.set(href, { sourceUrl: href, title: title.slice(0, 250), poster: image, category: 'Uncategorized' });
  });
  return [...entries.values()];
}

export function parseDetail(html, pageUrl) {
  const $ = cheerio.load(html);
  const title = ($('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text()).replace(/\s+/g, ' ').trim();
  const description = $('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '';
  const poster = $('meta[property="og:image"]').attr('content') || $('img').first().attr('src') || '';
  const canonical = $('link[rel="canonical"]').attr('href') || pageUrl;
  return {
    title: title.slice(0, 250),
    description: description.slice(0, 3000),
    poster: safeHttpUrl(poster, pageUrl),
    sourceUrl: safeHttpUrl(canonical, pageUrl) || pageUrl
  };
}

// Stream extraction is deliberately not implemented in the starter. Add a site-specific
// adapter only after the content owner authorizes the precise media hosts and delivery method.
