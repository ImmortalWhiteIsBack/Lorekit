# @lorekit/polls

Polls on D1 with single or multiple choice, one ballot per voter and an optional closing time.

```js
import { SCHEMA, createPoll, vote, closePoll, results } from '@lorekit/polls';

const pollId = await createPoll(env.DB, { question: 'Next arc?', options: ['Heist', 'Romance', 'War'], closesAt: Date.now() + 86_400_000 });
await vote(env.DB, { pollId, voter: userId, optionIds: [optionId] }); // replaces the voter's previous ballot
await closePoll(env.DB, pollId); // no further ballots after closing
await results(env.DB, pollId, { viewer: userId }); // { question, voters, options: [{ id, label, votes, mine }] }
```

A poll needs 2 to 10 unique options. Voting with an empty `optionIds` withdraws the ballot. `closePoll(db, pollId, now)` sets `closes_at` to `now` so `vote()` rejects further ballots, and returns that time. A poll scheduled to close later can be closed early this way; closing an already closed poll (`closes_at <= now`) leaves the original time unchanged and returns it.
