# Starter issues

Items marked [#n] are already open. Open the rest as GitHub issues labeled `good first issue` and the package name. Release a few per week rather than all at once.

## d1-outbox
1. [#1] Add `retry(db, id)` that moves a `dead` message back to `pending` with attempts reset.
2. Add a `topics` option to `deliver()` so a worker can handle only some topics.
3. Add jitter to the backoff so many failed messages do not retry in the same second.

## d1-ledger
4. [#2] Add `transfer(db, { from, to, amount, source })` as one batch that debits and credits.
5. Add `void(db, source)` that cancels a pending credit.
6. Add an `account` filter and `state` filter to `history()`.

## d1-privacy
7. Add an `onExport` hook so callers can redact fields, such as password hashes, before export.
8. Support composite ownership, such as `{ table, where: 'sender = ? OR receiver = ?' }`, with tests.
9. Add `purgeTombstones(db, olderThanMs)`.

## threads
10. Add `edit(db, { postId, author, body })` that only the author can call, with an `edited_at` column.
11. Add a `maxDepth` option to `listThread()` that cuts deeper replies and reports a "continue thread" count.
12. [#3] Add a `controversial` sort.

## polls
13. [#4] Add `closePoll(db, pollId)` to close a poll early.
14. Add a `hideResultsUntilVoted` option to `results()`.
15. Add an option limit for multi-choice polls, such as "pick up to 3".

## edge-cache
16. Add a `cacheApiStore()` adapter for the Workers Cache API.
17. Add `delete(key)` for single-key invalidation.
18. Add a `stats()` method that counts hits, misses and stale serves.

## llm-budget
19. Add a `reset()` method for admin overrides.
20. Return `resetsAt` from `reserve()` so callers can tell users when the limit lifts.
21. Write a README example that estimates cost from token counts for one provider.

## search-suggest
22. [#5] Add a `minQueryLength` option.
23. Support matching any of several fields, such as title and aliases.
24. Add a benchmark script for 10,000 candidates.

## design-drift
25. Add `--ignore` regions as rectangles in a JSON file, for timestamps and avatars.
26. Write an HTML report that shows design, live and diff side by side.
27. Add a `--resize` flag that scales the live capture to the design size.

## pr-pilot
28. Page through comments and include pull request reviews in `waiting`.
29. Add `pr-pilot status`, which lists your open PRs by repo with their CI state.
30. Read `.github/PULL_REQUEST_TEMPLATE.md` in `check` and print its required sections.
31. [#6] Print a summary line in the `design-drift` CLI output.
