# @lorekit/llm-budget

Per-user spend limits for LLM calls. Reserve an estimate before the call and settle the real cost after it.

```js
import { DurableObject } from 'cloudflare:workers';
import { createBudget } from '@lorekit/llm-budget';

export class Budget extends DurableObject {
  budget = createBudget(this.ctx.storage, { limit: 200, windowMs: 86_400_000 }); // cents per day
  reserve(id, estimate) { return this.budget.reserve(id, estimate); }
  settle(id, actual) { return this.budget.settle(id, actual); }
}

const stub = env.BUDGET.get(env.BUDGET.idFromName(userId));
if (!(await stub.reserve(requestId, 5)).ok) return new Response('Daily limit reached', { status: 429 });
const cost = await callModel();
await stub.settle(requestId, cost);
```

Use one Durable Object per user. Its single-threaded execution is what stops two requests from passing the check at once. An overrun is still charged, and the next reservation is refused until the window resets. If you route calls through Cloudflare AI Gateway, its built-in spend limits may already cover you.
