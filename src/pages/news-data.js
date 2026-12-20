// News feeds: fetched directly (host permissions) and cached in storage.local. The background refreshes the cache
// every 30 minutes while there is internet, so after the power (and the router) goes off the laptop still has the
// news of the last half hour. Items older than KEEP_DAYS before their fetch are dropped from the cache.
import { parseRss, mergeNews, pruneFeed } from '../lib/feeds.js';

const FRESH = 10 * 60000;
const PER_FEED = 30;

async function fetchFeed(src) {
  const res = await fetch(src.url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(String(res.status));
  const items = parseRss(await res.text(), src.id).slice(0, PER_FEED);
  if (!items.length) throw new Error('empty');
  return items;
}

/**
 * -> { items (newest first, all sources), failed: [source names], offline (no source answered),
 *      savedAt (when the newest copy in use was fetched) }
 */
export async function loadNews(sources) {
  const { newsCache = {} } = await chrome.storage.local.get('newsCache');
  const now = Date.now();
  const failed = [];
  const cache = {};
  const lists = await Promise.all(sources.map(async (src) => {
    const c = newsCache[src.url];
    if (c && now - c.at < FRESH) { cache[src.url] = c; return c.items; }
    try {
      const items = pruneFeed(await fetchFeed(src), now);
      cache[src.url] = { at: now, items };
      return items;
    } catch {
      failed.push(src.name);
      if (c) cache[src.url] = c; // offline: an older copy is better than nothing
      return c ? c.items : [];
    }
  }));
  await chrome.storage.local.set({ newsCache: cache }).catch(() => {});
  const savedAt = Math.max(0, ...Object.values(cache).map((c) => c.at || 0));
  return { items: mergeNews(lists, 200), failed, offline: sources.length > 0 && failed.length === sources.length, savedAt };
}
