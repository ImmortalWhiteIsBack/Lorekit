import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, editDistance, suggest, groupBy, highlight } from './index.mjs';

const items = [
  { label: 'Dragon Rider', kind: 'story' },
  { label: 'The Last Dragon', kind: 'story' },
  { label: 'Café Noir', kind: 'character' },
  { label: 'Seadragons', kind: 'character' },
  { label: 'Moonlight', kind: 'story' },
];

test('normalize strips accents, case and extra space', () => {
  assert.equal(normalize('  Café   NOIR '), 'cafe noir');
});

test('editDistance is exact within the bound and capped beyond it', () => {
  assert.equal(editDistance('dragon', 'dargon'), 2);
  assert.equal(editDistance('dragon', 'dragon'), 0);
  assert.equal(editDistance('abc', 'xyzxyz', 2), 3);
});

test('ranks prefix over word-prefix over substring', () => {
  const labels = suggest('drag', items).map((r) => r.item.label);
  assert.deepEqual(labels, ['Dragon Rider', 'The Last Dragon', 'Seadragons']);
});

test('tolerates typos and accents', () => {
  assert.equal(suggest('dargon', items)[0].item.label, 'Dragon Rider');
  assert.equal(suggest('cafe', items)[0].item.label, 'Café Noir');
  assert.deepEqual(suggest('zzz', items), []);
});

test('short queries do not fuzzy-match everything', () => {
  assert.deepEqual(suggest('xq', items), []);
});

test('minQueryLength suppresses short queries without scoring', () => {
  assert.deepEqual(suggest('', items), []);
  assert.deepEqual(suggest('d', items, { minQueryLength: 2 }), []);
  assert.deepEqual(suggest('dr', items, { minQueryLength: 3 }), []);
  assert.deepEqual(suggest('drag', items, { minQueryLength: 3 }).map((r) => r.item.label), ['Dragon Rider', 'The Last Dragon', 'Seadragons']);
  assert.equal(suggest('drag', items)[0].item.label, 'Dragon Rider');
});

test('highlight ranges point at the original text when folding changes length', () => {
  const [lig] = suggest('file', [{ label: 'ﬁle Manager' }]);
  assert.deepEqual(highlight(lig.item.label, lig.range), [{ text: 'ﬁle', match: true }, { text: ' Manager', match: false }]);
  const [spaced] = suggest('noir', [{ label: '  Café    Noir' }]);
  assert.deepEqual(highlight(spaced.item.label, spaced.range)[1], { text: 'Noir', match: true });
});

test('groups and highlights', () => {
  const results = suggest('drag', items);
  assert.deepEqual([...groupBy(results).keys()], ['story', 'character']);
  const last = results.find((r) => r.item.label === 'The Last Dragon');
  assert.deepEqual(highlight(last.item.label, last.range), [
    { text: 'The Last ', match: false },
    { text: 'Drag', match: true },
    { text: 'on', match: false },
  ]);
});
