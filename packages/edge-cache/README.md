# @lorekit/edge-cache

Read-through cache for Workers. Concurrent misses share one load, stale entries can be served while refreshing, and tags invalidate groups of keys.

```js
import { createCache, kvStore } from '@lorekit/edge-cache';

const cache = createCache({ store: kvStore(env.CACHE_KV), waitUntil: (p) => ctx.waitUntil(p) });
const profile = await cache.get(`profile:${id}`, () => loadProfile(id), { ttl: 60, swr: 300, tags: [`user:${id}`] });
await cache.invalidateTag(`user:${id}`);
```

Without `store`, the cache lives in the isolate's memory only. With KV, entries and tag versions are shared across isolates, but KV is eventually consistent: another location can serve the old value for up to about 60 seconds after an invalidation. Do not cache anything that must be read-your-writes.
