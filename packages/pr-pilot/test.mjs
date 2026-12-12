import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeContributing, checkRepo, waitingOnMe, github } from './index.mjs';

const fakeGh = (routes) => async (path) => {
  for (const [pattern, body] of routes) if (path.match(pattern)) return typeof body === 'function' ? body(path) : body;
  return null;
};
const b64 = (s) => Buffer.from(s).toString('base64');

test('finds AI policy and CLA lines', () => {
  const r = analyzeContributing('# Contributing\n\nNo AI-generated PRs without human review.\nPlease sign our CLA.\nRun npm test.');
  assert.deepEqual(r.aiPolicy, ['No AI-generated PRs without human review.']);
  assert.deepEqual(r.cla, ['Please sign our CLA.']);
  assert.deepEqual(analyzeContributing('Install deps, then add tests.'), { aiPolicy: [], cla: [] });
});

test('check warns about policy, open PRs and bursts', async () => {
  const gh = fakeGh([
    [/contents\/\.github\/CONTRIBUTING/, { content: b64('We require a signed CLA.\nAI tools are fine if you review the output.') }],
    [/repo%3Ao%2Fr/, { total_count: 1 }],
    [/created%3A/, { total_count: 5 }],
  ]);
  const r = await checkRepo(gh, 'o/r', 'me');
  assert.equal(r.contributing.path, '.github/CONTRIBUTING.md');
  assert.equal(r.ok, false);
  assert.equal(r.warnings.length, 4);
});

test('check is clear for a quiet repo with plain rules', async () => {
  const gh = fakeGh([[/contents\/CONTRIBUTING/, { content: b64('Add tests.') }], [/search/, { total_count: 0 }]]);
  assert.equal((await checkRepo(gh, 'o/r', 'me')).ok, true);
  await assert.rejects(checkRepo(gh, 'o/r?x', 'me'), TypeError);
  await assert.rejects(checkRepo(gh, '../..', 'me'), TypeError);
});

test('waiting lists PRs whose newest human comment is someone else', async () => {
  const pr = (n) => ({ number: n, title: `PR ${n}`, html_url: `u${n}`, repository_url: 'https://api.github.com/repos/o/r' });
  const human = (login, at) => ({ user: { login, type: 'User' }, created_at: at });
  const gh = fakeGh([
    [/search/, { items: [pr(1), pr(2), pr(3)] }],
    [/issues\/1\/comments/, [human('maintainer', 't1'), { user: { login: 'coderabbitai[bot]', type: 'Bot' }, created_at: 't2' }]],
    [/issues\/2\/comments/, [human('maintainer', 't1'), human('Me', 't2')]],
    [/issues\/3\/comments/, []],
  ]);
  assert.deepEqual(await waitingOnMe(gh, 'me'), [{ repo: 'o/r', number: 1, title: 'PR 1', url: 'u1', from: 'maintainer', at: 't1' }]);
});

test('github client sends auth, maps 404 to null and throws on errors', async () => {
  const calls = [];
  const f = async (url, init) => {
    calls.push(init.headers.authorization);
    return url.endsWith('/missing') ? { status: 404, ok: false } : url.endsWith('/boom') ? { status: 500, ok: false } : { status: 200, ok: true, json: async () => ({ a: 1 }) };
  };
  const gh = github({ token: 't', fetch: f });
  assert.deepEqual(await gh('/x'), { a: 1 });
  assert.equal(await gh('/missing'), null);
  await assert.rejects(gh('/boom'), /500/);
  assert.equal(calls[0], 'Bearer t');
});
