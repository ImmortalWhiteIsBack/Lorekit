#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { compareDirs, summarize } from './index.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, threshold: { type: 'string' }, 'max-ratio': { type: 'string' }, json: { type: 'boolean' } },
});

if (positionals.length !== 2) {
  console.error('usage: design-drift <design-dir> <live-dir> [--out diffs/] [--threshold 0.1] [--max-ratio 0.001] [--json]');
  process.exit(2);
}

const report = await compareDirs(positionals[0], positionals[1], {
  outDir: values.out ?? null,
  ...(values.threshold && { threshold: Number(values.threshold) }),
  ...(values['max-ratio'] && { maxRatio: Number(values['max-ratio']) }),
});

if (values.json) console.log(JSON.stringify(report, null, 2));
else {
  for (const r of report) console.log(`${r.status.padEnd(14)} ${r.name}${r.ratio !== undefined ? ` ${(r.ratio * 100).toFixed(2)}%` : ''}`);
  console.log(summarize(report));
}

process.exit(report.every((r) => r.status === 'match') ? 0 : 1);
