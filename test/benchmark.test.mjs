import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measure, mockFetch, parseArgs, parseNdjson, runBenchmark, summarize, toCsv } from '../bench.mjs';

test('argument validation and safe demo labeling', () => {
  assert.equal(parseArgs(['--demo', '--runs', '2']).model, 'mock-fixture-not-an-llm');
  assert.throws(() => parseArgs([]), /Specify --model/);
  assert.throws(() => parseArgs(['--demo', '--runs', '0']), /integer/);
  assert.throws(() => parseArgs(['--demo', '--unknown']), /Unknown flag/);
  assert.throws(() => parseArgs(['--demo', '--endpoint', 'http://a:b@localhost']), /without credentials/);
});

test('NDJSON handles arbitrary UTF-8 chunk boundaries and final newline omission', async () => {
  const bytes = new TextEncoder().encode('{"response":"é"}\n{"done":true}');
  const body = new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); controller.close(); } });
  const records = [];
  for await (const item of parseNdjson(body)) records.push(item);
  assert.deepEqual(records, [{ response: 'é' }, { done: true }]);
});

test('generation speed uses server token count and duration, not wall time', async () => {
  const result = await measure(parseArgs(['--demo']), { text: 'test' }, mockFetch);
  assert.equal(result.generation_tokens_per_sec, 20);
  assert.equal(result.server_total_ms, 720);
  assert.ok(result.first_response_ms >= 0);
  assert.ok(result.wall_ms >= result.first_response_ms);
});

test('thinking and response boundaries, missing telemetry, and incomplete stream', async () => {
  const options = parseArgs(['--demo']);
  const result = await measure(options, { text: 'x' }, async () => new Response('{"thinking":"one"}\n{"response":"two"}\n{"done":true}\n'));
  assert.ok(result.first_output_ms <= result.first_response_ms);
  assert.equal(result.generation_tokens_per_sec, null);
  await assert.rejects(measure(options, { text: 'x' }, async () => new Response('{"response":"partial"}\n')), /without a done record/);
  await assert.rejects(measure(options, { text: 'x' }, async () => new Response('', { status: 503 })), /HTTP 503/);
});

test('summary excludes failed trials and preserves missing metrics', () => {
  const report = summarize([{ status: 'ok', wall_ms: 10 }, { status: 'ok', wall_ms: 20 }, { status: 'error', wall_ms: 999 }]);
  assert.equal(report.failed, 1);
  assert.equal(report.wall_ms.median, 15);
  assert.equal(report.wall_ms.p95, 20);
  assert.equal(report.generation_tokens_per_sec.median, null);
  assert.match(toCsv([{ model: 'a"b,c' }]), /"a""b,c"/);
});

test('end-to-end demo writes CSV and JSON with provenance and no model text', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'inference-bench-test-'));
  try {
    const options = parseArgs(['--demo', '--runs', '2', '--out', dir]);
    const result = await runBenchmark(options, { log: () => {} });
    const json = JSON.parse(await readFile(join(result.directory, 'summary.json'), 'utf8'));
    const csv = await readFile(join(result.directory, 'runs.csv'), 'utf8');
    assert.equal(json.mode, 'SIMULATED_DEMO');
    assert.equal(json.aggregate.successful, 6);
    assert.equal(json.prompt_set_sha256.length, 64);
    assert.equal(csv.trim().split('\n').length, 7);
    assert.ok(csv.includes('SIMULATED_DEMO'));
    assert.ok(!csv.includes('Demo fixture.'));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
