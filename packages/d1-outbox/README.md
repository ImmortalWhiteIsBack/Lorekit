# @lorekit/d1-outbox

Commit a message in the same D1 transaction as your write, then deliver it with retries. If the write rolls back, the message never existed.

```js
import { SCHEMA, enqueue, deliver, prune, retry } from '@lorekit/d1-outbox';

await env.DB.exec(SCHEMA);
await env.DB.batch([
  env.DB.prepare('INSERT INTO posts (body) VALUES (?)').bind(body),
  enqueue(env.DB, 'post.created', { body }),
]);

// in a cron trigger or queue consumer
await deliver(env.DB, async (msg) => notify(msg.topic, msg.payload), { limit: 50 });
await prune(env.DB);
```

Delivery is at least once: make the handler idempotent. Failed messages back off exponentially, capped at one hour, and go `dead` after `maxAttempts` (default 8). A 30-second lease stops two workers from delivering the same row at once.

To revive a dead message, call `retry(db, id)`. It moves the message back to `pending` with `attempts` reset to 0 and `last_error` cleared, so the next `deliver()` picks it up again, and returns whether a row changed. Messages that are not `dead` are left alone.
