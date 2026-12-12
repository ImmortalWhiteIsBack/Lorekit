const AI_POLICY = /\b(AI|A\.I\.|LLMs?|ChatGPT|Copilot|Claude|Codex|machine[- ]generated|AI[- ]generated|generative)\b/;
const CLA = /\b(CLA|Contributor License Agreement|DCO|Developer Certificate of Origin|Signed-off-by)\b/i;
const CONTRIBUTING_PATHS = ['CONTRIBUTING.md', '.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md'];

/* Pulls the lines a contributor must read before opening a PR. Keyword matching only: it points you at the rules, it does not interpret them. */
export function analyzeContributing(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return {
    aiPolicy: lines.filter((l) => AI_POLICY.test(l)),
    cla: lines.filter((l) => CLA.test(l)),
  };
}

export function github({ token, fetch: f = fetch } = {}) {
  return async (path) => {
    const res = await f(`https://api.github.com${path}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'pr-pilot', ...(token && { authorization: `Bearer ${token}` }) },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
    return res.json();
  };
}

export async function checkRepo(gh, repo, me, { now = Date.now(), burstLimit = 3 } = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some((part) => /^\.+$/.test(part))) {
    throw new TypeError('repo must look like owner/name');
  }
  let contributing = null;
  for (const path of CONTRIBUTING_PATHS) {
    const file = await gh(`/repos/${repo}/contents/${path}`);
    if (file?.content) {
      contributing = { path, ...analyzeContributing(Buffer.from(file.content, 'base64').toString('utf8')) };
      break;
    }
  }
  const hourAgo = new Date(now - 3_600_000).toISOString();
  const [open, recent] = await Promise.all([
    gh(`/search/issues?q=${encodeURIComponent(`is:pr is:open repo:${repo} author:${me}`)}&per_page=1`),
    gh(`/search/issues?q=${encodeURIComponent(`is:pr author:${me} created:>${hourAgo}`)}&per_page=1`),
  ]);
  const warnings = [];
  if (!contributing) warnings.push('No CONTRIBUTING file found. Check the README and recent merged PRs for expectations.');
  if (contributing?.aiPolicy.length) warnings.push('This repo mentions AI in its contributing guide. Read those lines before submitting.');
  if (contributing?.cla.length) warnings.push('A CLA or DCO is required. Sign it, or add Signed-off-by to your commits.');
  if (open.total_count > 0) warnings.push(`You already have ${open.total_count} open PR(s) here. Wait for a merge before opening another.`);
  if (recent.total_count >= burstLimit) warnings.push(`You opened ${recent.total_count} PRs in the last hour. Space submissions out so you are not flagged as automation.`);
  return { repo, contributing, openHere: open.total_count, openedLastHour: recent.total_count, ok: warnings.length === 0, warnings };
}

const isBot = (user) => user.type === 'Bot' || user.login.endsWith('[bot]');

/*
 * A PR is waiting on you when the newest human comment is from someone else.
 * shortcut: reads the first 100 issue comments and ignores review comments; page and add /pulls/{n}/reviews when that misses real requests.
 */
export async function waitingOnMe(gh, me, { limit = 50 } = {}) {
  const search = await gh(`/search/issues?q=${encodeURIComponent(`is:pr is:open author:${me}`)}&per_page=${limit}`);
  const waiting = [];
  for (const pr of search.items) {
    const repo = pr.repository_url.split('/repos/')[1];
    const comments = (await gh(`/repos/${repo}/issues/${pr.number}/comments?per_page=100`)) ?? [];
    const lastHuman = comments.filter((c) => !isBot(c.user)).at(-1);
    if (lastHuman && lastHuman.user.login.toLowerCase() !== me.toLowerCase()) {
      waiting.push({ repo, number: pr.number, title: pr.title, url: pr.html_url, from: lastHuman.user.login, at: lastHuman.created_at });
    }
  }
  return waiting;
}
