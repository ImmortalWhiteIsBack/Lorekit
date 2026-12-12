# lorekit

Small, tested building blocks for apps on Cloudflare Workers, D1, KV and Durable Objects, plus two developer CLIs. Each package is one file with no runtime dependencies, except `design-drift`.

| Package | What it does |
| --- | --- |
| [`d1-outbox`](packages/d1-outbox) | Transactional outbox for D1. Commit a message with your write, deliver it with retries and backoff. |
| [`d1-ledger`](packages/d1-ledger) | Credits and debits keyed by source, so retries never double-pay and balances never go negative. |
| [`d1-privacy`](packages/d1-privacy) | Account data export and deletion in one transaction, with a tombstone. |
| [`threads`](packages/threads) | Nested comments with votes and best, top, hot and new sorting on D1. |
| [`polls`](packages/polls) | Single- and multi-choice polls with one vote per user. |
| [`edge-cache`](packages/edge-cache) | In-memory and KV caching with request coalescing, stale-while-revalidate and tag invalidation. |
| [`llm-budget`](packages/llm-budget) | Per-user spend limits with reserve-then-settle, for a Durable Object. |
| [`search-suggest`](packages/search-suggest) | Typo- and accent-tolerant suggestions with ranking, grouping and highlight ranges. |
| [`design-drift`](packages/design-drift) | CLI that compares design screenshots with live screenshots and writes diff images. |
| [`pr-pilot`](packages/pr-pilot) | CLI for contributors: reads a repo's AI and CLA rules before you submit, and lists PRs waiting on your reply. |

## Develop

Node 22.5 or later.

```sh
npm install
npm test        # unit tests on Node's test runner, with an in-memory D1 stand-in over node:sqlite
npm run verify  # runs the Worker packages inside workerd with real D1, KV and Durable Object bindings
```

## License

MIT
