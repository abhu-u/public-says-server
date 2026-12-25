/**
 * Lightweight in-memory TTL cache for anonymous public GET endpoints.
 * Keeps zero stale data on writes via invalidatePublicCache().
 */
const store = new Map();
const MAX_ENTRIES = 200;

export function getCachedResponse(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.data;
}

export function setCachedResponse(key, data, ttlMs = 60_000) {
  if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, {
    data,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidatePublicCache(prefix = '') {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export function buildCacheKey(prefix, query = {}) {
  const entries = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  return `${prefix}?${entries.map(([k, v]) => `${k}=${String(v)}`).join('&')}`;
}
