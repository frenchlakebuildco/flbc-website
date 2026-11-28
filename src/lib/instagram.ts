/**
 * Instagram posts for the homepage "On site this week" section.
 *
 * Posts come from a Behold JSON feed (behold.so), fetched once at build time.
 * The feed URL lives in the BEHOLD_FEED_URL environment variable (Cloudflare
 * build variable in production, .env locally). A daily deploy hook rebuilds
 * the site so new posts appear (.github/workflows/daily-rebuild.yml).
 *
 * The build never fails because of Instagram: if the feed is missing, slow,
 * broken or has fewer than 4 usable posts, this returns [] and the homepage
 * leaves the section out.
 */

export interface InstagramTile {
  permalink: string;
  src: string;      // Behold-hosted medium image
  srcset: string;   // small + medium + large (large keeps tiles sharp on high-density screens)
  alt: string;
  bg?: string;      // muted palette colour shown while the image loads
}

const COUNT = 4;
const TIMEOUT_MS = 8000;
const FALLBACK_ALT = 'Recent project photo from French Lake Build Co.';

// Only images hosted by Behold. Instagram CDN links (mediaUrl / thumbnailUrl) expire.
const isBeholdImage = (url: unknown): url is string =>
  typeof url === 'string' && /^https:\/\/([a-z0-9-]+\.)*behold\.pictures\//i.test(url);

const isInstagramLink = (url: unknown): url is string =>
  typeof url === 'string' && /^https:\/\/(www\.)?instagram\.com\//i.test(url);

// Emoji read aloud badly in screen readers ("waving hand sign"), so captions lose them in alt text.
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]/gu;

function trimAtWord(text: string, max = 120): string {
  const clean = text.replace(EMOJI, '').replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : clean.slice(0, max)).replace(/[\s,.;:–—-]+$/, '')}…`;
}

function altFor(post: any): string {
  if (typeof post.altText === 'string' && post.altText.trim()) return post.altText.trim();
  if (typeof post.prunedCaption === 'string' && post.prunedCaption.trim()) return trimAtWord(post.prunedCaption);
  return FALLBACK_ALT;
}

function colorFor(post: any): string | undefined {
  const c = post.colorPalette?.muted;
  if (typeof c !== 'string') return undefined;
  const v = c.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(v) || /^rgba?\([\d\s.,%]+\)$/i.test(v)) return v;
  if (/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(v)) return `rgb(${v})`;
  return undefined;
}

function toTile(post: any): InstagramTile | null {
  if (!post || !isInstagramLink(post.permalink)) return null;
  // IMAGE, CAROUSEL_ALBUM (cover) and VIDEO/reel (still frame) all use the post's own sizes.
  const { small, medium, large } = post.sizes ?? {};
  if (!isBeholdImage(medium?.mediaUrl)) return null;
  const set: string[] = [];
  if (isBeholdImage(small?.mediaUrl)) set.push(`${small.mediaUrl} ${Number(small.width) || 400}w`);
  set.push(`${medium.mediaUrl} ${Number(medium.width) || 700}w`);
  if (isBeholdImage(large?.mediaUrl)) set.push(`${large.mediaUrl} ${Number(large.width) || 1000}w`);
  return {
    permalink: post.permalink,
    src: medium.mediaUrl,
    srcset: set.join(', '),
    alt: altFor(post),
    bg: colorFor(post),
  };
}

function warn(reason: string) {
  console.warn(`\n[instagram] ⚠ ${reason} — the homepage Instagram section will be left out of this build.\n`);
}

let cached: Promise<InstagramTile[]> | undefined;

export function getInstagramTiles(): Promise<InstagramTile[]> {
  cached ??= load();
  return cached;
}

async function load(): Promise<InstagramTile[]> {
  const url = (import.meta.env.BEHOLD_FEED_URL || process.env.BEHOLD_FEED_URL || '').trim();
  if (!url) {
    warn('BEHOLD_FEED_URL is not set');
    return [];
  }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
    if (!res.ok) {
      warn(`feed request failed (HTTP ${res.status})`);
      return [];
    }
    const data: any = await res.json();
    const posts: any[] = Array.isArray(data?.posts) ? data.posts : Array.isArray(data) ? data : [];
    const tiles = posts.map(toTile).filter((t): t is InstagramTile => t !== null).slice(0, COUNT);
    if (tiles.length < COUNT) {
      warn(`feed returned ${tiles.length} usable post(s), need ${COUNT}`);
      return [];
    }
    console.log(`[instagram] ✓ ${tiles.length} posts loaded from Behold`);
    return tiles;
  } catch (err: any) {
    warn(err?.name === 'TimeoutError' ? `feed timed out after ${TIMEOUT_MS / 1000}s` : `feed error: ${err?.message ?? err}`);
    return [];
  }
}
