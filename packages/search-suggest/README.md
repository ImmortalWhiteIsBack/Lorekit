# @lorekit/search-suggest

Ranked search suggestions that tolerate typos, case and accents. No index and no dependencies: pass it the candidates you already fetched.

```js
import { suggest, groupBy, highlight } from '@lorekit/search-suggest';

const results = suggest('dargon', items, { limit: 8, label: (i) => i.title });
for (const [kind, group] of groupBy(results, (r) => r.item.kind)) { /* render a section */ }
highlight(results[0].item.title, results[0].range); // [{ text, match }]
```

Ranking: prefix, then word prefix, then substring, then fuzzy matches within 2 edits. Fuzzy matching only applies when the query is longer than twice the edit distance, so two-letter queries do not match everything.
