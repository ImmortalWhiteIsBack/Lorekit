import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { compare, compareDirs, summarize } from './index.mjs';

const png = (width, height, paint = () => [255, 255, 255]) => {
  const image = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      [image.data[i], image.data[i + 1], image.data[i + 2]] = paint(x, y);
      image.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(image);
};

const withBox = png(20, 20, (x, y) => (x < 10 && y < 10 ? [255, 0, 0] : [255, 255, 255]));

test('identical images match, changed ones drift, resized ones are flagged', () => {
  assert.equal(compare(png(20, 20), png(20, 20)).status, 'match');
  const drift = compare(png(20, 20), withBox);
  assert.equal(drift.status, 'drift');
  assert.equal(drift.diffPixels, 100);
  assert.equal(compare(png(20, 20), png(20, 10)).status, 'size-mismatch');
});

test('maxRatio tolerates small differences', () => {
  assert.equal(compare(png(20, 20), withBox, { maxRatio: 0.3 }).status, 'match');
});

test('compares folders, reports missing pages and writes diffs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'drift-'));
  const [design, live, out] = ['design', 'live', 'out'].map((d) => join(root, d));
  await Promise.all([mkdir(design), mkdir(live)]);
  await writeFile(join(design, 'home.png'), png(20, 20));
  await writeFile(join(live, 'home.png'), withBox);
  await writeFile(join(design, 'about.png'), png(20, 20));
  await writeFile(join(live, 'extra.png'), png(20, 20));
  const report = await compareDirs(design, live, { outDir: out });
  assert.deepEqual(report.map((r) => [r.name, r.status]), [['about.png', 'missing-live'], ['extra.png', 'missing-design'], ['home.png', 'drift']]);
  assert.deepEqual(await readdir(out), ['home.png']);
  const cli = promisify(execFile)(process.execPath, [new URL('./cli.mjs', import.meta.url).pathname, design, live]);
  await assert.rejects(cli, (e) => e.code === 1 && /drift\s+home\.png 25\.00%/.test(e.stdout));
});

test('summarize tallies match, drift and missing pages', () => {
  assert.equal(summarize([{ status: 'match' }, { status: 'drift' }, { status: 'missing-live' }]), '3 pages: 1 match, 1 drift, 1 missing');
  assert.equal(summarize([{ status: 'missing-design' }, { status: 'missing-live' }, { status: 'size-mismatch' }]), '3 pages: 0 match, 0 drift, 2 missing, 1 size-mismatch');
  assert.equal(summarize([]), '0 pages: 0 match, 0 drift, 0 missing');
});

test('cli prints a summary line after the per-page lines, unless --json is set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'drift-'));
  const [design, live] = ['design', 'live'].map((d) => join(root, d));
  await Promise.all([mkdir(design), mkdir(live)]);
  await writeFile(join(design, 'home.png'), png(20, 20));
  await writeFile(join(live, 'home.png'), png(20, 20));
  await writeFile(join(design, 'about.png'), png(20, 20));
  await writeFile(join(live, 'about.png'), withBox);
  await writeFile(join(design, 'login.png'), png(20, 20));
  const cli = (...args) => promisify(execFile)(process.execPath, [new URL('./cli.mjs', import.meta.url).pathname, design, live, ...args]);
  await assert.rejects(cli(), (e) => e.code === 1 && /drift\s+about\.png/.test(e.stdout) && e.stdout.trimEnd().endsWith('3 pages: 1 match, 1 drift, 1 missing'));
  await assert.rejects(cli('--json'), (e) => {
    const parsed = JSON.parse(e.stdout);
    return e.code === 1 && Array.isArray(parsed) && parsed.length === 3 && !e.stdout.includes('pages:');
  });
});
