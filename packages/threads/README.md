# @lorekit/threads

Reddit-style nested comments on D1: replies, one vote per user, soft removal and four sorts.

```js
import { SCHEMA, reply, vote, remove, listThread } from '@lorekit/threads';

const id = await reply(env.DB, { thread: 'story:9', author: userId, body: 'Great chapter' });
await reply(env.DB, { thread: 'story:9', parentId: id, author: otherId, body: 'Agreed' });
await vote(env.DB, { postId: id, voter: otherId, value: 1 }); // 1, -1, or 0 to clear
const tree = await listThread(env.DB, 'story:9', { sort: 'best' }); // best | top | hot | new
```

`best` ranks by the lower bound of the Wilson score interval, so 10 up and 1 down beats 1 up and 0 down. `top` ranks by raw difference (ups - downs). `hot` ranks by hot score with creation time. `new` ranks by creation time. `controversial` ranks by `(ups + downs) ** (min(ups, downs) / max(ups, downs))`, 0 when either count is 0. Removed posts disappear unless they have replies, in which case they stay as empty placeholders. `listThread` loads up to 500 posts per call.
