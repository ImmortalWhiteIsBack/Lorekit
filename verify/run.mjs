import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const { outputFiles } = await build({ entryPoints: [new URL('./worker.mjs', import.meta.url).pathname], bundle: true, format: 'esm', write: false, external: ['cloudflare:workers'] });
const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  script: outputFiles[0].text,
  compatibilityDate: '2026-08-01',
  d1Databases: ['DB'],
  kvNamespaces: ['KV'],
  durableObjects: { BUDGET: 'Budget' },
}));
const res = await mf.dispatchFetch('http://verify/');
const results = await res.json();
console.log(JSON.stringify(results, null, 2));
await mf.dispose();
process.exit(Object.values(results).every((r) => r === "pass") ? 0 : 1);
