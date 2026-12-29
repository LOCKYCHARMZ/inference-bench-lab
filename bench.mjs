import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_PROMPTS = fileURLToPath(new URL('./prompts.json', import.meta.url));
const NS_PER_MS = 1e6;
const NS_PER_SEC = 1e9;
const COLUMNS = [
  'run_id', 'mode', 'engine', 'model', 'prompt_id', 'task', 'trial', 'status',
  'wall_ms', 'first_output_ms', 'first_response_ms', 'prompt_tokens',
  'output_tokens', 'prompt_eval_ms', 'eval_ms', 'load_ms', 'server_total_ms',
  'generation_tokens_per_sec', 'done_reason', 'error'
];

export function parseArgs(args) {
  const options = {
    demo: false, endpoint: 'http://127.0.0.1:11434', runs: 5,
    warmup: 1, maxTokens: 128, context: 4096, temperature: 0,
    timeoutMs: 300000, seed: 42, keepAlive: '10m',
    prompts: DEFAULT_PROMPTS, hardware: 'unspecified', quantization: 'unspecified',
    engineVersion: 'unspecified', modelRevision: 'unspecified', notes: '',
  };
  const flags = {
    '--model': 'model', '--endpoint': 'endpoint', '--runs': 'runs',
    '--warmup': 'warmup', '--max-tokens': 'maxTokens', '--context': 'context',
    '--temperature': 'temperature', '--timeout-ms': 'timeoutMs', '--seed': 'seed',
    '--keep-alive': 'keepAlive', '--prompts': 'prompts', '--out': 'out',
    '--hardware': 'hardware', '--quantization': 'quantization',
    '--engine-version': 'engineVersion', '--model-revision': 'modelRevision', '--notes': 'notes'
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--demo') { options.demo = true; continue; }
    if (!Object.hasOwn(flags, arg)) throw new Error(`Unknown flag: ${arg}`);
    if (i + 1 >= args.length || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${arg}`);
    options[flags[arg]] = args[++i];
  }
  for (const [key, min] of Object.entries({ runs: 1, warmup: 0, maxTokens: 1, context: 1, timeoutMs: 1, seed: 0 })) {
    options[key] = Number(options[key]);
    if (!Number.isSafeInteger(options[key]) || options[key] < min) throw new Error(`${key} must be an integer >= ${min}`);
  }
  options.temperature = Number(options.temperature);
  if (!Number.isFinite(options.temperature) || options.temperature < 0 || options.temperature > 2) throw new Error('temperature must be between 0 and 2');
  if (!options.demo && !options.model) throw new Error('Specify --model <installed Ollama model> or --demo.');
  if (options.demo) options.model = 'mock-fixture-not-an-llm';
  const url = new URL(options.endpoint);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Use a plain HTTP(S) endpoint without credentials, query, or fragment.');
  options.endpoint = url.href.replace(/\/$/, '');
  options.out ??= options.demo ? 'demo-results' : 'results';
  return options;
}

export async function* parseNdjson(body) {
  if (!body) throw new Error('Missing response stream');
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
  buffer += decoder.decode();
  if (buffer.trim()) yield JSON.parse(buffer);
}

const finite = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const ms = ns => finite(ns) === null ? null : ns / NS_PER_MS;
const round = value => value === null ? null : Number(value.toFixed(3));

export async function measure(options, prompt, request = fetch) {
  const started = performance.now();
  const response = await request(`${options.endpoint}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(options.timeoutMs),
    body: JSON.stringify({
      model: options.model, prompt: prompt.text, stream: true, keep_alive: options.keepAlive,
      options: { temperature: options.temperature, seed: options.seed, num_predict: options.maxTokens, num_ctx: options.context }
    })
  });
  // Do not store response text: it may contain sensitive content in custom runs.
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  let firstOutput = null, firstResponse = null, final = null;
  for await (const chunk of parseNdjson(response.body)) {
    if (chunk.error) throw new Error('Inference engine returned a stream error');
    const now = performance.now() - started;
    const hasResponse = typeof chunk.response === 'string' && chunk.response.length > 0;
    const hasThinking = typeof chunk.thinking === 'string' && chunk.thinking.length > 0;
    if (firstOutput === null && (hasResponse || hasThinking)) firstOutput = now;
    if (firstResponse === null && hasResponse) firstResponse = now;
    if (chunk.done === true) { final = chunk; break; }
  }
  if (!final) throw new Error('Stream ended without a done record');
  const outputTokens = finite(final.eval_count);
  const evalDuration = finite(final.eval_duration);
  return {
    wall_ms: round(performance.now() - started),
    first_output_ms: round(firstOutput), first_response_ms: round(firstResponse),
    prompt_tokens: finite(final.prompt_eval_count), output_tokens: outputTokens,
    prompt_eval_ms: round(ms(final.prompt_eval_duration)), eval_ms: round(ms(evalDuration)),
    load_ms: round(ms(final.load_duration)), server_total_ms: round(ms(final.total_duration)),
    generation_tokens_per_sec: outputTokens !== null && evalDuration > 0 ? round(outputTokens * NS_PER_SEC / evalDuration) : null,
    done_reason: typeof final.done_reason === 'string' ? final.done_reason : null
  };
}

export function toCsv(rows) {
  const escape = value => value === null || value === undefined ? '' : `"${String(value).replaceAll('"', '""')}"`;
  return `${COLUMNS.join(',')}\n${rows.map(row => COLUMNS.map(key => escape(row[key])).join(',')).join('\n')}\n`;
}

export function summarize(rows) {
  const ok = rows.filter(row => row.status === 'ok');
  const metric = name => {
    const values = ok.map(row => row[name]).filter(v => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
    if (!values.length) return { count: 0, mean: null, median: null, p95: null };
    // Median averages the two middle values; p95 uses nearest-rank.
    const middle = Math.floor(values.length / 2);
    const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
    return { count: values.length, mean: round(values.reduce((a, b) => a + b, 0) / values.length), median: round(median), p95: round(values[Math.ceil(.95 * values.length) - 1]) };
  };
  return { attempted: rows.length, successful: ok.length, failed: rows.length - ok.length,
    wall_ms: metric('wall_ms'), first_output_ms: metric('first_output_ms'),
    first_response_ms: metric('first_response_ms'), generation_tokens_per_sec: metric('generation_tokens_per_sec') };
}

// Fixed simulated engine records exercise the parser and reporting path. These
// figures are NOT model measurements and must never be published as such.
export async function mockFetch() {
  const records = [
    { response: 'Demo ', done: false }, { response: 'fixture.', done: false },
    { response: '', done: true, done_reason: 'stop', eval_count: 12, eval_duration: 600000000,
      prompt_eval_count: 30, prompt_eval_duration: 100000000, load_duration: 20000000, total_duration: 720000000 }
  ];
  return new Response(records.map(r => JSON.stringify(r)).join('\n') + '\n');
}

export async function runBenchmark(options, { request = options.demo ? mockFetch : fetch, log = console.log } = {}) {
  const raw = await readFile(options.prompts, 'utf8');
  const prompts = JSON.parse(raw);
  if (!Array.isArray(prompts) || !prompts.length || prompts.some(p => !p || typeof p.id !== 'string' || !p.id.trim() || typeof p.task !== 'string' || typeof p.text !== 'string' || !p.text.trim()) || new Set(prompts.map(p => p.id)).size !== prompts.length) throw new Error('Prompt file must be a nonempty array of unique {id, task, text} records.');
  const runId = randomUUID();
  const mode = options.demo ? 'SIMULATED_DEMO' : 'LIVE';
  const engine = options.demo ? 'mock' : 'ollama';
  const startedAt = new Date().toISOString();
  const rows = [];
  const warmups = [];
  log(`${mode}: ${options.model} | ${options.runs} trial(s) x ${prompts.length} prompt(s)`);
  for (let i = 0; i < options.warmup; i++) {
    try { await measure(options, { text: 'Respond with the word ready.' }, request); warmups.push('ok'); }
    catch { warmups.push('failed'); log('Warm-up failed; continuing with recorded trials.'); }
  }
  for (let trial = 1; trial <= options.runs; trial++) {
    for (const prompt of prompts) {
      const base = { run_id: runId, mode, engine, model: options.model, prompt_id: prompt.id, task: prompt.task, trial };
      try {
        const result = await measure(options, prompt, request);
        rows.push({ ...base, status: 'ok', ...result });
        log(`${prompt.id} #${trial}: ${result.wall_ms} ms; ${result.generation_tokens_per_sec ?? 'n/a'} tokens/s`);
      } catch (error) {
        // Avoid persisting raw engine errors (they may include private input).
        const name = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : /^HTTP \d{3}$/.test(error?.message ?? '') ? error.message : 'request_or_stream_error';
        rows.push({ ...base, status: 'error', error: name });
        log(`${prompt.id} #${trial}: ${name}`);
      }
    }
  }
  const report = {
    schema_version: '1.0', run_id: runId, mode, engine, model: options.model,
    model_revision: options.modelRevision, engine_version: options.engineVersion,
    quantization: options.quantization, hardware: options.hardware, notes: options.notes,
    started_at_utc: startedAt, finished_at_utc: new Date().toISOString(),
    settings: { runs: options.runs, warmup: options.warmup, warmup_status: warmups, max_tokens: options.maxTokens,
      context: options.context, temperature: options.temperature, seed: options.seed, keep_alive: options.keepAlive, timeout_ms: options.timeoutMs, concurrency: 1 },
    prompt_set_sha256: createHash('sha256').update(raw).digest('hex'), prompt_ids: prompts.map(p => p.id),
    aggregate: summarize(rows), by_prompt: Object.fromEntries(prompts.map(p => [p.id, summarize(rows.filter(r => r.prompt_id === p.id))]))
  };
  const directory = join(options.out, `${startedAt.replaceAll(':', '-')}_${runId.slice(0, 8)}`);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'runs.csv'), toCsv(rows), 'utf8');
  await writeFile(join(directory, 'summary.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  log(`Wrote ${directory}\n${report.aggregate.successful}/${rows.length} successful trials`);
  return { directory, report, rows };
}

const HELP = `Inference Bench Lab | Ollama streaming benchmark\n\nUsage:\n  node bench.mjs --demo\n  node bench.mjs --model <installed-model:tag> [options]\n\nOptions:\n  --runs N             measured runs per prompt (default 5)\n  --warmup N           excluded warm-up calls (default 1)\n  --max-tokens N       output cap (default 128)\n  --context N          requested context size (default 4096)\n  --temperature N      sampling temperature (default 0)\n  --seed N             seed (default 42)\n  --timeout-ms N       per-request timeout (default 300000)\n  --endpoint URL       Ollama server base URL (default http://127.0.0.1:11434)\n  --keep-alive VALUE   model keep-alive (default 10m)\n  --hardware TEXT      manually supplied hardware description\n  --quantization TEXT  manually supplied quantization\n  --engine-version TEXT\n  --model-revision TEXT\n  --notes TEXT         non-sensitive experimental conditions\n  --prompts PATH       alternate prompt JSON (default prompts.json)\n  --out PATH           report directory (default results or demo-results)\n  --help\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) console.log(HELP);
    else {
      const { report } = await runBenchmark(options);
      if (report.aggregate.failed > 0) process.exitCode = 1;
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
