import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildDashboard } from '../build-dashboard.mjs';
import { loadRun } from '../compare.mjs';
import { fileURLToPath } from 'node:url';

test('curated dashboard contains verified runs and links without demo data',async()=>{
  const html=await buildDashboard();
  assert.ok(html.includes('144.89'));
  assert.ok(html.includes('389.60'));
  const manifest=JSON.parse(await readFile(new URL('../dashboard-runs.json',import.meta.url),'utf8'));
  const runs=await Promise.all(manifest.runs.map(r=>loadRun(fileURLToPath(new URL(`../${r.directory}/`,import.meta.url)))));
  const attempted=runs.reduce((n,r)=>n+r.total.attempted,0), successful=runs.reduce((n,r)=>n+r.total.successful,0);
  assert.ok(html.includes(`${successful}/${attempted}`));
  assert.ok(html.includes('2.69×'));
  assert.ok(html.includes('results/2026-12-29T19-21-21.828Z_59544621/runs.csv'));
  assert.ok(html.includes('results/2026-12-29T19-28-40.205Z_d595cbd5/summary.json'));
  assert.ok(!html.includes('demo-results/'));
  assert.ok(html.includes('Output lengths differ'));
});

test('committed dashboard exactly matches regenerated output (ignoring CRLF)',async()=>{
  const current=await readFile(new URL('../docs/index.html',import.meta.url),'utf8');
  const expected=await buildDashboard();
  assert.equal(current.replaceAll('\r\n','\n'),expected.replaceAll('\r\n','\n'));
});
