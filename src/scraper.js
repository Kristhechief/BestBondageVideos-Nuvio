import 'dotenv/config';
import * as cheerio from 'cheerio';

export const sourceBaseUrl = (
  process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com'
).replace(/\/$/, '');

const sourceHost = new URL(sourceBaseUrl).hostname;

const USER_AGENT = 'BestBondageVideosNuvioAddon/1.0 (+catalog scraper)';

const VOE_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64; rv:153.0) Gecko/20100101 Firefox/153.0';

const RESERVED_SLUGS = new Set([
  'tag', 'category', 'author', 'page', 'wp-admin', 'wp-content',
  'wp-includes', 'feed', 'comments', 'contact', 'about', 'tags',
  'privacy-policy', 'terms', 'login', 'register'
]);

export function safeSourceUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (url.hostname !== sourceHost && !url.hostname.endsWith(`.${sourceHost}`)) {
      return null;
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function safeImageUrl(value, base) {
  try {
    const url = new URL(value, base);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export async function fetchPage(url) {
  const parsed = new URL(url);
  if (
    parsed.hostname !== sourceHost &&
    !parsed.hostname.endsWith(`.${sourceHost}`)
  ) {
    throw new Error('Refusing to fetch a URL outside SOURCE_BASE_URL');
  }

  const response = await fetch(parsed, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(`Source returned HTTP ${response.status}`);
  }

  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html')) {
    throw new Error(`Expected HTML, received ${type}`);
  }
  return response.text();
}

export function tagId(slug) {
  return `bbv-tag-${slug}`;
}

export function prettifySlug(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Reads the public /tags/ page and returns every tag link on it.
 * New tags on the site are found without a code change.
 */
export async function discoverTags() {
  const html = await fetchPage(`${sourceBaseUrl}/tags/`);
  const $ = cheerio.load(html);
  const tags = new Map();

  $('a[href]').each((_, node) => {
    const anchor = $(node);
    const href = anchor.attr('href');
    if (!href) return;

    let url;
    try {
      url = new URL(href, sourceBaseUrl);
    } catch {
      return;
    }
    if (url.hostname !== sourceHost) return;

    const match = url.pathname.match(/^\/tag\/([^/]+)\/?$/);
    if (!match) return;

    const slug = decodeURIComponent(match[1]).toLowerCase();
    if (tags.has(slug)) return;

    const rawLabel = anchor.text().replace(/\s+/g, ' ').trim();
    const label =
      rawLabel.length >= 2 && rawLabel.length <= 60
        ? rawLabel
        : prettifySlug(slug);

    tags.set(slug, {
      slug,
      label,
      id: tagId(slug),
      path: `/tag/${slug}/`
    });
  });

  return [...tags.values()].sort((a, b) => a.label.localeCompare(b.label));
}

function isPostUrl(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  if (parts.length !== 1) return false;

  const slug = parts[0].toLowerCase();
  if (RESERVED_SLUGS.has(slug)) return false;
  if (/\.(xml|jpg|jpeg|png|gif|webp|css|js|pdf)$/i.test(slug)) return false;
  return true;
}

export function parseListing(html, pageUrl, tag) {
  const $ = cheerio.load(html);
  const entries = new Map();

  $('a[href]').each((_, node) => {
    const anchor = $(node);
    const href = safeSourceUrl(anchor.attr('href'), pageUrl);
    if (!href || href === pageUrl || !isPostUrl(href)) return;

    const card = anchor.closest(
      '.video-block, article, .post, .item, .video, .entry, .post-item, .video-item'
    );
    let imageNode = anchor.find('img').first();
    if (!imageNode.length && card.length) imageNode = card.find('img').first();
    if (!imageNode.length) return;

    const image = safeImageUrl(
      imageNode.attr('data-src') ||
        imageNode.attr('data-lazy-src') ||
        imageNode.attr('data-original') ||
        imageNode.attr('src') ||
        '',
      pageUrl
    );
    if (!image) return;

    const title = (
      anchor.attr('title') ||
      imageNode.attr('alt') ||
      (card.length ? card.find('h2, h3, .title').first().text() : '') ||
      anchor.text()
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!title || title.length < 3 || /^(home|next|previous|read more)$/i.test(title)) {
      return;
    }

    if (!entries.has(href)) {
      entries.set(href, {
        sourceUrl: href,
        title: title.slice(0, 250),
        poster: image,
        catalogs: [tag.id]
      });
    }
  });

  return [...entries.values()];
}

export function findNextPageUrl(html, pageUrl) {
  const $ = cheerio.load(html);
  const candidates = [
    $('link[rel="next"]').attr('href'),
    $('a[rel="next"]').attr('href'),
    $('a.next, .nav-links a.next, .pagination a.next, a.page-numbers.next')
      .first()
      .attr('href')
  ];

  for (const candidate of candidates) {
    const next = safeSourceUrl(candidate, pageUrl);
    if (next && next !== pageUrl) return next;
  }
  return null;
}

export function extractVoeEmbedUrl(html, pageUrl) {
  const $ = cheerio.load(html);
  const candidates = [];

  $('iframe[src], embed[src], a[href]').each((_, node) => {
    const el = $(node);
    candidates.push(el.attr('src'), el.attr('href'));
  });

  const decoded = String(html)
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&#038;/g, '&')
    .replace(/\\u0026/g, '&');

  candidates.push(...(decoded.match(/https?:[^"'\s<>]+/g) || []));

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate, pageUrl);
      const host = url.hostname.toLowerCase();
      if (
        url.protocol === 'https:' &&
        (host === 'voe.sx' || host === 'www.voe.sx') &&
        /^\/e\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)
      ) {
        url.hash = '';
        return url.href;
      }
    } catch {
      // Ignore malformed or unrelated URLs.
    }
  }
  return null;
}

export function parseDetail(html, pageUrl) {
  const $ = cheerio.load(html);
  const title = (
    $('meta[property="og:title"]').attr('content') ||
    $('h1').first().text() ||
    $('title').text()
  )
    .replace(/\s+/g, ' ')
    .trim();

  const description =
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    '';

  const posterValue =
    $('meta[property="og:image"]').attr('content') ||
    $('img').first().attr('src') ||
    '';

  const canonical = $('link[rel="canonical"]').attr('href') || pageUrl;

  return {
    title: title.slice(0, 250),
    description: description.slice(0, 3000),
    poster: safeImageUrl(posterValue, pageUrl),
    sourceUrl: safeSourceUrl(canonical, pageUrl) || pageUrl,
    voeEmbedUrl: extractVoeEmbedUrl(html, pageUrl)
  };
}

function rot13(value) {
  return String(value).replace(/[a-zA-Z]/g, (char) => {
    const code = char.charCodeAt(0);
    const base = code <= 90 ? 65 : 97;
    return String.fromCharCode(base + ((code - base + 13) % 26));
  });
}

function base64Decode(value) {
  const clean = String(value).replace(/[^A-Za-z0-9+/=]/g, '');
  return Buffer.from(clean, 'base64').toString('utf8');
}

// VOE payload: ROT13, base64, shift each char by -3, reverse, base64, JSON.
function decodeVoePayload(encoded) {
  const step1 = base64Decode(rot13(encoded));
  const step2 = [...step1]
    .map((char) => String.fromCharCode(char.charCodeAt(0) - 3))
    .reverse()
    .join('');
  return JSON.parse(base64Decode(step2));
}

function extractVoeData(html) {
  const pattern =
    /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const raw = match[1].trim();
    if (!raw) continue;
    try {
      let data = JSON.parse(raw);
      if (Array.isArray(data) && data.length === 1 && typeof data[0] === 'string') {
        data = decodeVoePayload(data[0]);
      }
      if (data && typeof data === 'object' && (data.source || data.fallback)) {
        return data;
      }
    } catch {
      // Try the next script block.
    }
  }
  return null;
}

/**
 * Google Translate fetches the page from its own IPs. VOE's DDoS-Guard
 * firewall blocks many server IPs (Render, AWS, ...), so this is used as a
 * fallback when the direct request fails.
 */
function toTranslateUrl(value) {
  const url = new URL(value);
  const host = url.hostname.replace(/-/g, '--').replace(/\./g, '-');
  url.searchParams.set('_x_tr_sl', 'auto');
  url.searchParams.set('_x_tr_tl', 'en');
  url.searchParams.set('_x_tr_hl', 'en');
  return `https://${host}.translate.goog${url.pathname}${url.search}`;
}

async function fetchVoePage(url) {
  const headers = {
    'user-agent': VOE_USER_AGENT,
    accept: 'text/html,application/xhtml+xml'
  };
  const direct = await fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(20000)
  });
  if (direct.ok) {
    return { html: await direct.text(), finalUrl: direct.url || url };
  }

  const server = direct.headers.get('server') || 'unknown';
  let viaTranslate = null;
  try {
    viaTranslate = await fetch(toTranslateUrl(url), {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(25000)
    });
  } catch {
    viaTranslate = null;
  }
  if (viaTranslate && viaTranslate.ok) {
    const html = await viaTranslate.text();
    const base = html.match(/<base\s+href=["']([^"']+)["']/i);
    return { html, finalUrl: base ? base[1] : url };
  }

  throw new Error(
    `VOE returned HTTP ${direct.status} at ${url} (server: ${server})`
  );
}

/**
 * Turns a VOE embed page into direct HLS / MP4 media URLs so Nuvio can play
 * the video in its own player.
 */
export async function resolveVoeSources(embedUrl, maxRedirects = 3) {
  let currentUrl = embedUrl;
  let finalUrl = embedUrl;
  let html = '';

  for (let attempt = 0; attempt <= maxRedirects; attempt++) {
    ({ html, finalUrl } = await fetchVoePage(currentUrl));

    const redirect = html.match(
      /window\.location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/
    );
    if (redirect && redirect[1] && !redirect[1].includes('toString()')) {
      let nextUrl;
      try {
        nextUrl = new URL(redirect[1].replace(/&amp;/g, '&'), finalUrl).href;
      } catch {
        nextUrl = null;
      }
      if (nextUrl && nextUrl !== currentUrl) {
        currentUrl = nextUrl;
        continue;
      }
    }
    break;
  }

  const data = extractVoeData(html);
  if (!data) throw new Error('VOE source payload not found');

  const headers = {
    'User-Agent': VOE_USER_AGENT,
    Referer: `${new URL(finalUrl).origin}/`
  };

  const sources = [];
  if (data.source) {
    sources.push({
      url: data.source,
      quality: 'auto',
      type: String(data.source).includes('.m3u8') ? 'hls' : 'mp4',
      label: 'HLS (auto)'
    });
  }
  for (const fallback of Array.isArray(data.fallback) ? data.fallback : []) {
    if (!fallback || fallback.type !== 'mp4' || !fallback.file) continue;
    sources.push({
      url: fallback.file,
      quality: fallback.label || 'auto',
      type: 'mp4',
      label: `${fallback.label || 'MP4'} MP4`.trim()
    });
  }

  return { title: data.title || '', headers, sources };
}
