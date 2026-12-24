import * as cheerio from 'cheerio';

const SOURCE_HOST = new URL(
  process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com'
).hostname;

const USER_AGENT =
  'BestBondageVideosNuvioAddon/0.3 (+catalog metadata integration)';

const VOE_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64; rv:153.0) Gecko/20100101 Firefox/153.0';

export const CATEGORIES = [
  { slug: 'bondage', label: 'Bondage' },
  { slug: 'bondage-sex-2', label: 'Bondage Sex' }
];

export const TAGS = [
  { slug: 'anal-hook', label: 'Anal Hook' },
  { slug: 'asian', label: 'Asian' },
  { slug: 'armbinder', label: 'Armbinder' },
  { slug: 'ball-gag', label: 'Ball Gag' },
  { slug: 'ball-tie', label: 'Ball Tie' },
  { slug: 'belts', label: 'Belts' },
  { slug: 'big-tits', label: 'Big Tits' },
  { slug: 'bit-gag', label: 'Bit Gag' },
  { slug: 'blindfold', label: 'Blindfold' },
  { slug: 'blond', label: 'Blond' },
  { slug: 'blowjob', label: 'Blowjob' },
  { slug: 'bondage', label: 'Bondage' },
  { slug: 'brunette', label: 'Brunette' },
  { slug: 'cage', label: 'Cage' },
  { slug: 'chains', label: 'Chains' },
  { slug: 'chair-tied', label: 'Chair Tied' },
  { slug: 'chicken-wing-tie', label: 'Chicken Wing Tie' },
  { slug: 'cleave-gag', label: 'Cleave Gag' },
  { slug: 'collar', label: 'Collar' },
  { slug: 'cosplay', label: 'Cosplay' },
  { slug: 'dark-hair', label: 'Dark Hair' },
  { slug: 'dental-gag', label: 'Dental Gag' },
  { slug: 'device-bondage', label: 'Device Bondage' },
  { slug: 'dungeon', label: 'Dungeon' },
  { slug: 'ebony', label: 'Ebony' },
  { slug: 'enema', label: 'Enema' },
  { slug: 'extreme', label: 'Extreme' },
  { slug: 'feet', label: 'Feet' },
  { slug: 'foot-gagged', label: 'Foot Gagged' },
  { slug: 'foot-worship', label: 'Foot Worship' },
  { slug: 'forced-orgasm', label: 'Forced Orgasm' },
  { slug: 'frogtie', label: 'Frogtie' },
  { slug: 'fucked', label: 'Fucked' },
  { slug: 'gagged', label: 'Gagged' },
  { slug: 'gangbang', label: 'Gangbang' },
  { slug: 'handcuffs', label: 'Handcuffs' },
  { slug: 'harness-gag', label: 'Harness Gag' },
  { slug: 'hd-porn', label: 'HD Porn' },
  { slug: 'hogtie', label: 'Hogtie' },
  { slug: 'hood', label: 'Hood' },
  { slug: 'humiliation', label: 'Humiliation' },
  { slug: 'kidnapping', label: 'Kidnapping' },
  { slug: 'latex', label: 'Latex' },
  { slug: 'latina', label: 'Latina' },
  { slug: 'leather', label: 'Leather' },
  { slug: 'lezdom', label: 'Lezdom' },
  { slug: 'maid', label: 'Maid' },
  { slug: 'maledom', label: 'Maledom' },
  { slug: 'mask', label: 'Mask' },
  { slug: 'metal', label: 'Metal' },
  { slug: 'milf', label: 'MILF' },
  { slug: 'mummified', label: 'Mummified' },
  { slug: 'muzzle-gag', label: 'Muzzle Gag' },
  { slug: 'muscular', label: 'Muscular' },
  { slug: 'nose-hook', label: 'Nose Hook' },
  { slug: 'nude', label: 'Nude' },
  { slug: 'outdoors', label: 'Outdoors' },
  { slug: 'penis-gag', label: 'Penis Gag' },
  { slug: 'panel-gag', label: 'Panel Gag' },
  { slug: 'petite', label: 'Petite' },
  { slug: 'pump-gag', label: 'Pump Gag' },
  { slug: 'redhead', label: 'Redhead' },
  { slug: 'reverse-prayer', label: 'Revers Prayer' },
  { slug: 'ring-gag', label: 'Ring Gag' },
  { slug: 'russian', label: 'Russian' },
  { slug: 'rope', label: 'Rope' },
  { slug: 'rope-gag', label: 'Rope Gag' },
  { slug: 'self-bondage', label: 'Self-Bondage' },
  { slug: 'slave', label: 'Slave' },
  { slug: 'spider-gag', label: 'Spider Gag' },
  { slug: 'spread-eagle', label: 'Spread Eagle' },
  { slug: 'straitjacket', label: 'Straitjacket' },
  { slug: 'strapon', label: 'Strapon' },
  { slug: 'strappado', label: 'Strappado' },
  { slug: 'strapped-down', label: 'Strapped Down' },
  { slug: 'suspension', label: 'Suspension' },
  { slug: 'tape-gagged', label: 'Tape Gagged' },
  { slug: 'tape-tied', label: 'Tape Tied' },
  { slug: 'tickling', label: 'Tickling' },
  { slug: 'torture', label: 'Torture' },
  { slug: 'transgender', label: 'Transgender' },
  { slug: 'water', label: 'Water' },
  { slug: 'wrap-gag', label: 'Wrap Gag' },
  { slug: 'wrestling', label: 'Wrestling' },
  { slug: 'ziptie', label: 'Ziptie' }
];

// Every catalogue the sync visits: categories use /category/<slug>/ and tags
// use /tag/<slug>/. Each entry gets its own catalogue id.
export const CATALOGUES = [
  ...CATEGORIES.map((category) => ({
    id: `bbv-cat-${category.slug}`,
    label: category.label,
    path: `/category/${category.slug}/`
  })),
  ...TAGS.map((tag) => ({
    id: `bbv-${tag.slug}`,
    label: tag.label,
    path: `/tag/${tag.slug}/`
  }))
];

const RESERVED_PATHS = new Set([
  'tag', 'category', 'author', 'page', 'wp-admin', 'wp-content',
  'wp-includes', 'feed', 'comments', 'contact', 'about', 'tags',
  'privacy-policy', 'terms'
]);

export function safeSourceUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (
      url.hostname !== SOURCE_HOST &&
      !url.hostname.endsWith(`.${SOURCE_HOST}`)
    ) return null;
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

/**
 * Finds a public VOE embed page URL in the source page's ordinary HTML.
 */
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

  const rawUrls = decoded.match(/https?:[^"'\\s<>]+/g) || [];
  candidates.push(...rawUrls);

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

export async function fetchPage(url) {
  const parsed = new URL(url);
  if (
    parsed.hostname !== SOURCE_HOST &&
    !parsed.hostname.endsWith(`.${SOURCE_HOST}`)
  ) {
    throw new Error('Refusing to fetch a URL outside SOURCE_BASE_URL');
  }

  const response = await fetch(parsed, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml'
    },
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

function isLikelyPostUrl(url) {
  const parsed = new URL(url);
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length !== 1) return false;

  const slug = parts[0].toLowerCase();
  if (RESERVED_PATHS.has(slug)) return false;
  if (/\.(xml|jpg|jpeg|png|gif|webp|css|js|pdf)$/i.test(slug)) return false;
  return true;
}

export function parseListing(html, pageUrl, catalogue) {
  const $ = cheerio.load(html);
  const entries = new Map();
  const catalogueId = typeof catalogue === 'string' ? catalogue : catalogue.id;
  const catalogueLabel =
    typeof catalogue === 'string' ? 'Uncategorized' : catalogue.label;

  $('a[href]').each((_, node) => {
    const anchor = $(node);
    const href = safeSourceUrl(anchor.attr('href'), pageUrl);
    if (!href || href === pageUrl || !isLikelyPostUrl(href)) return;

    const card = anchor.closest(
      'article, .post, .item, .video, .video-block, .entry, .post-item, .video-item'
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
    ).replace(/\s+/g, ' ').trim();

    if (
      !title ||
      title.length < 3 ||
      /^(home|next|previous|read more)$/i.test(title)
    ) return;

    const entry = entries.get(href) || {
      sourceUrl: href,
      title: title.slice(0, 250),
      poster: image,
      category: catalogueLabel,
      catalogs: []
    };
    if (catalogueId && !entry.catalogs.includes(catalogueId)) {
      entry.catalogs.push(catalogueId);
    }
    entries.set(href, entry);
  });

  return [...entries.values()];
}

export function findNextPageUrl(html, pageUrl) {
  const $ = cheerio.load(html);
  const candidates = [
    $('link[rel="next"]').attr('href'),
    $('a[rel="next"]').attr('href'),
    $('a.next, .nav-links a.next, .pagination a.next, a.page-numbers.next')
      .first().attr('href')
  ];

  for (const candidate of candidates) {
    const next = safeSourceUrl(candidate, pageUrl);
    if (next && next !== pageUrl) return next;
  }
  return null;
}

export function parseDetail(html, pageUrl) {
  const $ = cheerio.load(html);
  const title = (
    $('meta[property="og:title"]').attr('content') ||
    $('h1').first().text() ||
    $('title').text()
  ).replace(/\s+/g, ' ').trim();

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

/**
 * Decodes VOE's player payload: ROT13, base64, shift each char by -3,
 * reverse, base64 again, then JSON.
 */
function decodeVoePayload(encoded) {
  const rot = rot13(encoded);
  const step1 = base64Decode(rot);
  const step2 = [...step1]
    .map((char) => String.fromCharCode(char.charCodeAt(0) - 3))
    .join('')
    .split('')
    .reverse()
    .join('');
  const step3 = base64Decode(step2);
  return JSON.parse(step3);
}

function extractVoeData(html) {
  const pattern = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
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
 * Resolves a VOE embed page to direct playable media URLs (HLS / MP4) so
 * Nuvio can play the video in its own player.
 */
export async function resolveVoeSources(embedUrl, maxRedirects = 3) {
  let currentUrl = embedUrl;
  let finalUrl = embedUrl;
  let html = '';

  for (let attempt = 0; attempt <= maxRedirects; attempt++) {
    const response = await fetch(currentUrl, {
      headers: {
        'user-agent': VOE_USER_AGENT,
        accept: 'text/html,application/xhtml+xml'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) {
      throw new Error(`VOE returned HTTP ${response.status}`);
    }
    html = await response.text();
    finalUrl = response.url || currentUrl;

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
  if (!data) {
    throw new Error('VOE source payload not found');
  }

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

  return {
    title: data.title || '',
    headers,
    sources
  };
}
