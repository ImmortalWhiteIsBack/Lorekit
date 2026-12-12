import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

/* Compares two PNGs. `threshold` is pixelmatch's per-pixel colour tolerance; `maxRatio` is the share of differing pixels still called a match. */
export function compare(designPng, livePng, { threshold = 0.1, maxRatio = 0.001 } = {}) {
  const design = PNG.sync.read(designPng);
  const live = PNG.sync.read(livePng);
  if (design.width !== live.width || design.height !== live.height) {
    return { status: 'size-mismatch', design: [design.width, design.height], live: [live.width, live.height] };
  }
  const diff = new PNG({ width: design.width, height: design.height });
  const diffPixels = pixelmatch(design.data, live.data, diff.data, design.width, design.height, { threshold });
  const ratio = diffPixels / (design.width * design.height);
  return { status: ratio <= maxRatio ? 'match' : 'drift', diffPixels, ratio, diffPng: PNG.sync.write(diff) };
}

/* One-line tally of a report, e.g. "3 pages: 1 match, 1 drift, 1 missing". Pages present on only one side count as missing; size mismatches are listed separately when any occur. */
export function summarize(report) {
  const count = (status) => report.filter((r) => r.status === status).length;
  const parts = [`${count('match')} match`, `${count('drift')} drift`, `${count('missing-live') + count('missing-design')} missing`];
  const sizeMismatch = count('size-mismatch');
  if (sizeMismatch) parts.push(`${sizeMismatch} size-mismatch`);
  return `${report.length} pages: ${parts.join(', ')}`;
}

/* Pairs files by name across the two folders. Writes a diff image per drifted page when outDir is given. */
export async function compareDirs(designDir, liveDir, { outDir = null, ...options } = {}) {
  const pngs = async (dir) => new Set((await readdir(dir)).filter((f) => f.endsWith('.png')));
  const [designs, lives] = await Promise.all([pngs(designDir), pngs(liveDir)]);
  if (outDir) await mkdir(outDir, { recursive: true });
  const report = [];
  for (const name of [...new Set([...designs, ...lives])].sort()) {
    if (!designs.has(name) || !lives.has(name)) {
      report.push({ name, status: designs.has(name) ? 'missing-live' : 'missing-design' });
      continue;
    }
    const { diffPng, ...result } = compare(await readFile(join(designDir, name)), await readFile(join(liveDir, name)), options);
    if (outDir && result.status === 'drift') await writeFile(join(outDir, name), diffPng);
    report.push({ name, ...result });
  }
  return report;
}
