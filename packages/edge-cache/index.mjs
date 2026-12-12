/* Wraps a Workers KV namespace as the shared layer. Any object with the same get/put shape works. */
export function kvStore(kv) {
  return {
    get: (key) => kv.get(key, 'json'),
    put: (key, value, ttlSeconds) => kv.put(key, JSON.stringify(value), ttlSeconds ? { expirationTtl: Math.max(60, ttlSeconds) } : undefined),
  };
}

export function createCache({ store = null, now = () => Date.now(), waitUntil = (p) => p } = {}) {
  const memory = new Map();
  const inflight = new Map();
  const tagVersions = new Map();

  async function versionOf(tag) {
    if (store) {
      const shared = (await store.get(`tag:${tag}`)) ?? 0;
      tagVersions.set(tag, shared);
    }
    return tagVersions.get(tag) ?? 0;
  }

  async function valid(entry) {
    if (!entry) return false;
    for (const [tag, version] of Object.entries(entry.tags)) if ((await versionOf(tag)) !== version) return false;
    return true;
  }

  function load(key, loader, { ttl, swr, tags }) {
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      try {
        const versions = Object.fromEntries(await Promise.all(tags.map(async (t) => [t, await versionOf(t)])));
        const value = await loader();
        const at = now();
        const entry = { value, freshUntil: at + ttl * 1000, staleUntil: at + (ttl + swr) * 1000, tags: versions };
        memory.set(key, entry);
        if (store) await store.put(`entry:${key}`, entry, ttl + swr);
        return value;
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, run);
    return run;
  }

  /* Fresh: served. Stale but inside swr: served now, refreshed in the background. Otherwise: loaded, with concurrent callers sharing one load. */
  async function get(key, loader, { ttl = 60, swr = 0, tags = [] } = {}) {
    let entry = memory.get(key);
    if (!entry && store) {
      entry = await store.get(`entry:${key}`);
      if (entry) memory.set(key, entry);
    }
    const t = now();
    if (entry && t < entry.staleUntil && (await valid(entry))) {
      if (t >= entry.freshUntil) waitUntil(load(key, loader, { ttl, swr, tags }).catch(() => {}));
      return entry.value;
    }
    return load(key, loader, { ttl, swr, tags });
  }

  async function invalidateTag(tag) {
    const next = (await versionOf(tag)) + 1;
    tagVersions.set(tag, next);
    if (store) await store.put(`tag:${tag}`, next);
  }

  return { get, invalidateTag };
}
