import * as cheerio from 'cheerio';

const SOURCE_HOST = new URL(
  process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com'
).hostname;

const USER_AGENT =
  'BestBondageVideosNuvioAddon/0.2 (+catalog metadata integration)';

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
]

// "Amatuer" in the supplied list points to the same /tag/anal-hook/ URL as "Anal Hook"; it is intentionally not duplicated.
];

const RESERVED_PATHS = new Set([
  'tag', 'category', 'author', 'page', 'wp-admin', 'wp-content',
  'wp-includes', 'feed', 'comments', 'contact', 'about',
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
 * This saves only the embed webpage URL; it does not extract media files,
 * bypass advertising, or circumvent provider access controls.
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

export function parseListing(html, pageUrl, categoryLabel) {
  const $ = cheerio.load(html);
  const entries = new Map();

  $('a[href]').each((_, node) => {
    const anchor = $(node);
    const href = safeSourceUrl(anchor.attr('href'), pageUrl);
    if (!href || href === pageUrl || !isLikelyPostUrl(href)) return;

    const card = anchor.closest(
      'article, .post, .item, .video, .entry, .post-item, .video-item'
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

    entries.set(href, {
      sourceUrl: href,
      title: title.slice(0, 250),
      poster: image,
      category: categoryLabel || 'Uncategorized'
    });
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
