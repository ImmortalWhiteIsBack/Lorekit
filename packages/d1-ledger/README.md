# @lorekit/d1-ledger

A balance ledger for credits, points or in-app currency on D1. Every entry has a unique `source`, so recording the same award or purchase twice is a no-op.

```js
import { SCHEMA, credit, debit, post, transfer, balance, history } from '@lorekit/d1-ledger';

await env.DB.batch([credit(env.DB, { account: 'u1', amount: 50, source: 'quest:42' })]);
await env.DB.batch([credit(env.DB, { account: 'u1', amount: 30, source: 'sale:7', pending: true })]);
await post(env.DB, 'sale:7');
const r = await debit(env.DB, { account: 'u1', amount: 60, source: 'order:9' });
// { ok: true } | { ok: true, duplicate: true } | { ok: false, reason: 'insufficient_funds' | 'source_conflict' }
await transfer(env.DB, { from: 'u1', to: 'u2', amount: 10, source: 'tx:1' });
// { ok: true } | { ok: true, duplicate: true } | { ok: false, reason: 'insufficient_funds' | 'source_conflict' }
await balance(env.DB, 'u1'); // { posted: 10, pending: 0 }
```

Amounts are integers in your smallest unit. `debit` checks the posted balance inside the insert statement, so two concurrent debits cannot both overdraw. `transfer` debits `from` and credits `to` as one idempotent operation keyed by `source`, refusing when `from` cannot cover the amount. Pending credits do not count until posted.

A transfer uses both `source` and `source + ':credit'`. Reserve both keys for that transfer. A retry with the same accounts and amount is a duplicate. A key held by a different entry returns `source_conflict`.
