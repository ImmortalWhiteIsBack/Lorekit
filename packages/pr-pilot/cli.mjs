#!/usr/bin/env node
import { github, checkRepo, waitingOnMe } from './index.mjs';

const [command, repo] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!token || !['check', 'waiting'].includes(command) || (command === 'check' && !repo)) {
  console.error('usage: GITHUB_TOKEN=... pr-pilot check <owner/repo> | pr-pilot waiting');
  process.exit(2);
}

const gh = github({ token });
const { login } = await gh('/user');

if (command === 'check') {
  const r = await checkRepo(gh, repo, login);
  console.log(`${repo}: ${r.ok ? 'clear to submit' : 'read before submitting'}`);
  for (const w of r.warnings) console.log(`- ${w}`);
  for (const line of [...(r.contributing?.aiPolicy ?? []), ...(r.contributing?.cla ?? [])]) console.log(`  > ${line}`);
  process.exit(r.ok ? 0 : 1);
}

const waiting = await waitingOnMe(gh, login);
if (!waiting.length) console.log('Nothing is waiting on you.');
for (const w of waiting) console.log(`${w.repo}#${w.number} ${w.title}\n  ${w.from} replied ${w.at}: ${w.url}`);
