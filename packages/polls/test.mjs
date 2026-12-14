import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from '../../test/d1.mjs';
import { SCHEMA, createPoll, vote, closePoll, results } from './index.mjs';

test('single-choice vote replaces the previous choice', async () => {
  const db = createD1(SCHEMA);
  const id = await createPoll(db, { question: 'Best season?', options: ['Spring', 'Fall'] });
  const [spring, fall] = (await results(db, id)).options.map((o) => o.id);
  await vote(db, { pollId: id, voter: 'u1', optionIds: [spring] });
  await vote(db, { pollId: id, voter: 'u1', optionIds: [fall] });
  await vote(db, { pollId: id, voter: 'u2', optionIds: [fall] });
  const r = await results(db, id, { viewer: 'u1' });
  assert.deepEqual(r.options.map((o) => [o.votes, o.mine]), [[0, false], [2, true]]);
  assert.equal(r.voters, 2);
  await assert.rejects(vote(db, { pollId: id, voter: 'u1', optionIds: [spring, fall] }), RangeError);
});

test('multi-choice counts each voter once', async () => {
  const db = createD1(SCHEMA);
  const id = await createPoll(db, { question: 'Genres?', options: ['A', 'B', 'C'], multi: true });
  const [a, b] = (await results(db, id)).options.map((o) => o.id);
  await vote(db, { pollId: id, voter: 'u1', optionIds: [a, b, a] });
  const r = await results(db, id);
  assert.deepEqual(r.options.map((o) => o.votes), [1, 1, 0]);
  assert.equal(r.voters, 1);
});

test('rejects foreign options, closed polls and bad setups', async () => {
  const db = createD1(SCHEMA);
  const one = await createPoll(db, { question: 'q', options: ['x', 'y'], closesAt: 100 });
  const two = await createPoll(db, { question: 'q', options: ['x', 'y'] });
  const foreign = (await results(db, two)).options[0].id;
  await assert.rejects(vote(db, { pollId: one, voter: 'u', optionIds: [foreign], now: 0 }), RangeError);
  await assert.rejects(vote(db, { pollId: one, voter: 'u', optionIds: [], now: 100 }), /closed/);
  await assert.rejects(createPoll(db, { question: 'q', options: ['only'] }), RangeError);
  await assert.rejects(createPoll(db, { question: 'q', options: ['Same', 'same'] }), RangeError);
});

test('closePoll rejects further ballots and keeps an original closes_at', async () => {
  const db = createD1(SCHEMA);
  const id = await createPoll(db, { question: 'Arc?', options: ['A', 'B'] });
  const [a] = (await results(db, id)).options.map((o) => o.id);

  await vote(db, { pollId: id, voter: 'u1', optionIds: [a], now: 0 }); // open poll accepts ballots
  assert.equal(await closePoll(db, id, 100), 100);
  await assert.rejects(vote(db, { pollId: id, voter: 'u1', optionIds: [a], now: 100 }), /closed/);

  // closing again leaves the original closes_at unchanged
  assert.equal(await closePoll(db, id, 999), 100);
  await vote(db, { pollId: id, voter: 'u2', optionIds: [a], now: 50 }); // before the original closes_at
  await assert.rejects(vote(db, { pollId: id, voter: 'u1', optionIds: [a], now: 100 }), /closed/);

  const r = await results(db, id);
  assert.equal(r.closesAt, 100);
  await assert.rejects(closePoll(db, 9999, 100), /not found/);
});

test('closePoll closes a poll scheduled to close later early', async () => {
  const db = createD1(SCHEMA);
  const id = await createPoll(db, { question: 'q', options: ['a', 'b'], closesAt: 10_000 });
  const [a] = (await results(db, id)).options.map((o) => o.id);

  assert.equal(await closePoll(db, id, 100), 100);
  assert.equal((await results(db, id)).closesAt, 100);
  await assert.rejects(vote(db, { pollId: id, voter: 'u', optionIds: [a], now: 200 }), /closed/);
  // closing again (already closed at `now`) returns the original time unchanged
  assert.equal(await closePoll(db, id, 200), 100);
});

test('closing a poll keeps existing ballots and rejects replacements or withdrawals', async () => {
  const db = createD1(SCHEMA);
  const id = await createPoll(db, { question: 'Pick one', options: ['A', 'B'] });
  const [a, b] = (await results(db, id)).options.map((o) => o.id);
  await vote(db, { pollId: id, voter: 'u', optionIds: [a], now: 1 });
  await closePoll(db, id, 2);
  for (const optionIds of [[b], []]) {
    await assert.rejects(vote(db, { pollId: id, voter: 'u', optionIds, now: 3 }), /closed/);
  }
  assert.deepEqual((await results(db, id)).options.map((o) => o.votes), [1, 0]);
});
