import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Read the quoted CSV format produced by bench.mjs, including escaped quotes,
// embedded line breaks, CRLF and optional UTF-8 BOM.
export function parseCsv(source) {
  const rows = [];
  let row = [], field = '', quoted = false, afterQuote = false;
  const input = source.replace(/^\uFEFF/, '');
  const finishField = () => { row.push(field); field = ''; afterQuote = false; };
  const finishRow = () => { finishField(); rows.push(row); row = []; };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { quoted = false; afterQuote = true; }
      else field += ch;
    } else if (ch === ',') finishField();
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && input[i + 1] === '\n') i++; finishRow(); }
    else if (ch === '"' && !field && !afterQuote) quoted = true;
    else if (afterQuote || ch === '"') throw new Error('Malformed CSV field');
    else field += ch;
  }
  if (quoted) throw new Error('Unterminated CSV field');
  if (row.length || field || afterQuote) finishRow();
  const header = rows.shift();
  if (!header || new Set(header).size !== header.length) throw new Error('Missing or duplicate CSV columns');
  const required = ['run_id','mode','engine','model','prompt_id','trial','status','wall_ms','first_response_ms','output_tokens','eval_ms','done_reason'];
  if (required.some(key => !header.includes(key))) throw new Error('Benchmark CSV columns missing');
  return rows.map((fields, i) => {
    if (fields.length !== header.length) throw new Error(`CSV row ${i + 2} has incorrect field count`);
    return Object.fromEntries(header.map((key, j) => [key, fields[j]]));
  });
}

const numeric = text => text !== '' && text != null && Number.isFinite(Number(text)) && Number(text) >= 0 ? Number(text) : null;
const round = n => n === null ? null : Number(n.toFixed(3));
const median = values => {
  const nums = values.filter(n => n !== null).sort((a, b) => a - b);
  const i = Math.floor(nums.length / 2);
  return !nums.length ? null : round(nums.length % 2 ? nums[i] : (nums[i - 1] + nums[i]) / 2);
};

export function metrics(rows) {
  const ok = rows.filter(row => row.status === 'ok');
  const eligible = ok.map(row => ({ tokens: numeric(row.output_tokens), ms: numeric(row.eval_ms) }))
    .filter(row => Number.isInteger(row.tokens) && row.tokens >= 0 && row.ms > 0);
  const tokens = eligible.reduce((sum, row) => sum + row.tokens, 0);
  const ms = eligible.reduce((sum, row) => sum + row.ms, 0);
  return { attempted: rows.length, successful: ok.length, failed: rows.length - ok.length,
    telemetry_trials: eligible.length, generation_tokens: tokens,
    generation_ms: round(ms), weighted_tokens_per_sec: ms ? round(tokens / ms * 1000) : null,
    median_wall_ms: median(ok.map(r => numeric(r.wall_ms))),
    median_first_response_ms: median(ok.map(r => numeric(r.first_response_ms))),
    median_output_tokens: median(ok.map(r => numeric(r.output_tokens))),
    length_capped: ok.filter(r => r.done_reason === 'length').length };
}

export async function loadRun(directory) {
  const summary = JSON.parse(await readFile(join(directory, 'summary.json'), 'utf8'));
  const rows = parseCsv(await readFile(join(directory, 'runs.csv'), 'utf8'));
  if (summary.schema_version !== '1.0' || summary.mode !== 'LIVE' || typeof summary.run_id !== 'string') throw new Error('Expected live schema 1.0 benchmark data; simulated runs are not comparable');
  if (!Array.isArray(summary.prompt_ids) || !summary.prompt_ids.length || new Set(summary.prompt_ids).size !== summary.prompt_ids.length || !/^[a-f0-9]{64}$/i.test(summary.prompt_set_sha256 ?? '')) throw new Error('Invalid prompt metadata');
  if (!Number.isInteger(summary.settings?.runs) || summary.settings.runs < 1 || rows.length !== summary.prompt_ids.length * summary.settings.runs) throw new Error('Unexpected measured trial count');
  const keys = new Set();
  for (const row of rows) {
    if (row.run_id !== summary.run_id || row.mode !== 'LIVE' || row.engine !== summary.engine || row.model !== summary.model || !summary.prompt_ids.includes(row.prompt_id) || !['ok','error'].includes(row.status)) throw new Error('CSV identifiers or status do not match the run summary');
    const trial = Number(row.trial), key = `${row.prompt_id}\u0000${trial}`;
    if (!Number.isInteger(trial) || trial < 1 || trial > summary.settings.runs || keys.has(key)) throw new Error('Invalid or duplicate trial');
    keys.add(key);
  }
  const total = metrics(rows);
  if (summary.aggregate?.attempted !== total.attempted || summary.aggregate?.successful !== total.successful || summary.aggregate?.failed !== total.failed) throw new Error('Summary trial counts do not match the CSV');
  return {
    summary, total, prompts: Object.fromEntries(summary.prompt_ids.map(id => [id, metrics(rows.filter(r => r.prompt_id === id))]))
  };
}

const ratio = (a, b) => a > 0 && b !== null ? round(b / a) : null;
const reduction = (a, b) => a > 0 && b !== null ? round((1 - b / a) * 100) : null;
const config = s => ({ run_id:s.run_id, model:s.model, model_revision:s.model_revision, engine:s.engine, engine_version:s.engine_version, quantization:s.quantization, hardware:s.hardware, notes:s.notes, settings:s.settings, prompt_set_sha256:s.prompt_set_sha256 });

export function compareRuns(a, b) {
  if (a.summary.run_id === b.summary.run_id) throw new Error('Choose two different runs');
  if (a.summary.prompt_set_sha256 !== b.summary.prompt_set_sha256 || JSON.stringify([...a.summary.prompt_ids].sort()) !== JSON.stringify([...b.summary.prompt_ids].sort())) throw new Error('Prompt sets differ; compare matched workload data');
  const warnings = [];
  for (const key of ['engine','engine_version','quantization','hardware','notes']) if ((a.summary[key] ?? '').trim?.() !== (b.summary[key] ?? '').trim?.()) warnings.push(`Configuration differs: ${key}.`);
  for (const key of ['runs','warmup','warmup_status','max_tokens','context','temperature','seed','keep_alive','timeout_ms','concurrency']) if (JSON.stringify(a.summary.settings[key]) !== JSON.stringify(b.summary.settings[key])) warnings.push(`Benchmark setting differs: ${key}.`);
  if (a.total.failed || b.total.failed) warnings.push('Failed requests excluded from latency and throughput; review failure counts.');
  if (a.total.telemetry_trials !== a.total.successful || b.total.telemetry_trials !== b.total.successful) warnings.push('Some successful trials lack valid generation telemetry.');
  if (a.total.length_capped || b.total.length_capped) warnings.push('One or both runs hit the output cap. Successful requests do not guarantee complete or correct answers.');
  for (const id of a.summary.prompt_ids) if (a.prompts[id].median_output_tokens !== b.prompts[id].median_output_tokens) warnings.push(`Output lengths differ for ${id}; completion latency is not a like-for-like output-length comparison.`);
  return { schema_version:'1.0', baseline:{ configuration:config(a.summary), metrics:a.total }, challenger:{ configuration:config(b.summary), metrics:b.total },
    deltas:{ weighted_generation_speedup:ratio(a.total.weighted_tokens_per_sec,b.total.weighted_tokens_per_sec), median_wall_reduction_pct:reduction(a.total.median_wall_ms,b.total.median_wall_ms), median_response_reduction_pct:reduction(a.total.median_first_response_ms,b.total.median_first_response_ms) },
    workloads:a.summary.prompt_ids.map(id => ({ prompt_id:id, baseline:a.prompts[id], challenger:b.prompts[id], weighted_generation_speedup:ratio(a.prompts[id].weighted_tokens_per_sec,b.prompts[id].weighted_tokens_per_sec) })), warnings,
    limitations:['Short generation intervals can inflate or destabilize per-request rates. The weighted rate pools tokens and elapsed generation duration from eligible trials.', 'Client response time is a streaming chunk timing proxy, not a token timestamp. Repeated prompts may use caches.', 'This comparison measures performance only, not correctness, quality, power, or concurrent throughput.'] };
}

const fmt = (n, digits = 2) => n === null ? 'n/a' : Number(n).toFixed(digits);
const md = text => String(text).replaceAll('|','\\|').replace(/[\r\n]+/g,' ');
const esc = text => String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

function reportRows(report) {
  const a=report.baseline.metrics,b=report.challenger.metrics;
  return [ ['Successful trials',`${a.successful}/${a.attempted}`,`${b.successful}/${b.attempted}`],
    ['Output tokens with generation telemetry',a.generation_tokens,b.generation_tokens],
    ['Weighted generation rate (tokens/s)',fmt(a.weighted_tokens_per_sec),fmt(b.weighted_tokens_per_sec)],
    ['Median first response (ms)',fmt(a.median_first_response_ms),fmt(b.median_first_response_ms)],
    ['Median wall time (ms)',fmt(a.median_wall_ms),fmt(b.median_wall_ms)],
    ['Output-cap terminations',a.length_capped,b.length_capped] ];
}

export function markdownReport(report) {
  const a=report.baseline.configuration,b=report.challenger.configuration;
  const lines=['# Inference benchmark comparison','',`Baseline: **${md(a.model)}** (${md(a.run_id)})  `,`Challenger: **${md(b.model)}** (${md(b.run_id)})`,'',
    `Weighted generation speedup: **${fmt(report.deltas.weighted_generation_speedup)}×**. Median wall-time reduction: **${fmt(report.deltas.median_wall_reduction_pct)}%**. Median first-response reduction: **${fmt(report.deltas.median_response_reduction_pct)}%**.`,'',
    '| Metric | Baseline | Challenger |','|---|---:|---:|',...reportRows(report).map(r=>`| ${r.map(md).join(' | ')} |`),'',
    '## Per-prompt results','', '| Prompt | Baseline tok/s | Challenger tok/s | Speedup | Baseline median wall (ms) | Challenger median wall (ms) | Baseline median tokens | Challenger median tokens |','|---|---:|---:|---:|---:|---:|---:|---:|',
    ...report.workloads.map(w=>`| ${md(w.prompt_id)} | ${fmt(w.baseline.weighted_tokens_per_sec)} | ${fmt(w.challenger.weighted_tokens_per_sec)} | ${fmt(w.weighted_generation_speedup)}× | ${fmt(w.baseline.median_wall_ms)} | ${fmt(w.challenger.median_wall_ms)} | ${fmt(w.baseline.median_output_tokens,0)} | ${fmt(w.challenger.median_output_tokens,0)} |`),'',
    '## Notes and limitations','',...([...report.warnings,...report.limitations].map(s=>`- ${md(s)}`)),'',`Prompt set SHA-256: \`${md(a.prompt_set_sha256)}\``,''];
  return lines.join('\n');
}

export function htmlReport(report) {
  const a=report.baseline.configuration,b=report.challenger.configuration;
  const max=Math.max(1,...report.workloads.flatMap(w=>[w.baseline.weighted_tokens_per_sec??0,w.challenger.weighted_tokens_per_sec??0]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Inference benchmark comparison</title><style>
  :root{color-scheme:light;--ink:#162b33;--muted:#50616d;--line:#d8e2e7;--a:#567283;--b:#087b70}*{box-sizing:border-box}body{margin:0;background:#eef3f5;color:var(--ink);font:15px/1.5 system-ui,sans-serif}main{max-width:1040px;margin:auto;padding:36px 20px 64px}h1{font-size:clamp(29px,5vw,44px);letter-spacing:-.035em;margin:0}h2{font-size:22px;letter-spacing:-.02em;margin:0 0 16px}.muted{color:var(--muted)}header{margin-bottom:24px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px}.metric,section{background:white;border:1px solid var(--line);border-radius:14px;padding:20px}section{margin-top:16px}.value{font-size:32px;font-weight:750;letter-spacing:-.04em}.legend{display:flex;flex-wrap:wrap;gap:18px;margin-bottom:16px;font-size:13px}.swatch{display:inline-block;width:12px;height:12px;margin-right:6px;border-radius:3px}.barrow{display:grid;grid-template-columns:minmax(68px,110px) 1fr 78px;align-items:center;gap:9px;margin:5px 0;font-variant-numeric:tabular-nums}.track{background:#edf1f3;height:15px;border-radius:3px;overflow:hidden}.bar{display:block;height:100%}.task{margin:17px 0}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:right}th:first-child,td:first-child{text-align:left}th{font-size:13px;color:var(--muted)}.table-scroll{overflow-x:auto}li{margin:7px 0}code{overflow-wrap:anywhere;font-size:12px}@media(max-width:500px){main{padding:20px 10px}section,.metric{padding:14px}.barrow{grid-template-columns:65px 1fr 62px;font-size:12px}}
  </style></head><body><main><header><h1>Inference benchmark comparison</h1><p class="muted">${esc(a.model)} vs. ${esc(b.model)} · Live runs · ${esc(a.engine)} / ${esc(b.engine)}</p></header><div class="grid"><div class="metric"><div class="muted">Weighted generation speedup</div><div class="value">${fmt(report.deltas.weighted_generation_speedup)}×</div></div><div class="metric"><div class="muted">Median wall-time reduction</div><div class="value">${fmt(report.deltas.median_wall_reduction_pct)}%</div></div><div class="metric"><div class="muted">Median first-response reduction</div><div class="value">${fmt(report.deltas.median_response_reduction_pct)}%</div></div></div><section><h2>Generation performance by workload</h2><div class="legend"><span><i class="swatch" style="background:var(--a)"></i>${esc(a.model)}</span><span><i class="swatch" style="background:var(--b)"></i>${esc(b.model)}</span><span>Weighted tokens/s</span></div>${report.workloads.map(w=>`<div class="task"><strong>${esc(w.prompt_id)}</strong>${['baseline','challenger'].map((key,i)=>`<div class="barrow"><span class="muted">${i?'Challenger':'Baseline'}</span><div class="track"><span class="bar" style="background:var(--${i?'b':'a'});width:${Math.max(0,(w[key].weighted_tokens_per_sec??0)/max*100)}%"></span></div><span>${fmt(w[key].weighted_tokens_per_sec)}</span></div>`).join('')}</div>`).join('')}</section><section><h2>Aggregate metrics</h2><div class="table-scroll"><table><thead><tr><th>Metric</th><th>${esc(a.model)}</th><th>${esc(b.model)}</th></tr></thead><tbody>${reportRows(report).map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section><section><h2>Per-prompt detail</h2><div class="table-scroll"><table><thead><tr><th>Prompt</th><th>Baseline wall (ms)</th><th>Challenger wall (ms)</th><th>Baseline output tokens</th><th>Challenger output tokens</th></tr></thead><tbody>${report.workloads.map(w=>`<tr><td>${esc(w.prompt_id)}</td><td>${fmt(w.baseline.median_wall_ms)}</td><td>${fmt(w.challenger.median_wall_ms)}</td><td>${fmt(w.baseline.median_output_tokens,0)}</td><td>${fmt(w.challenger.median_output_tokens,0)}</td></tr>`).join('')}</tbody></table></div></section><section><h2>Interpretation and limitations</h2><ul>${[...report.warnings,...report.limitations].map(w=>`<li>${esc(w)}</li>`).join('')}</ul><p class="muted">Baseline run ID: <code>${esc(a.run_id)}</code><br>Challenger run ID: <code>${esc(b.run_id)}</code><br>Prompt SHA-256: <code>${esc(a.prompt_set_sha256)}</code></p></section></main></body></html>`;
}

export async function saveComparison(aPath,bPath,out) {
  const report=compareRuns(await loadRun(aPath),await loadRun(bPath));
  await mkdir(out,{recursive:true});
  await Promise.all([
    writeFile(join(out,'comparison.json'),JSON.stringify(report,null,2)+'\n'),
    writeFile(join(out,'comparison.md'),markdownReport(report)),
    writeFile(join(out,'comparison.html'),htmlReport(report))
  ]);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args=process.argv.slice(2);
    if (args.includes('--help') || args.length===0) console.log('Usage: node compare.mjs <baseline-run-dir> <challenger-run-dir> [--out <report-dir>]');
    else {
      if (args.length!==2 && !(args.length===4 && args[2]==='--out')) throw new Error('Provide two run directories and optionally --out <report-dir>');
      const out=args[3]??'comparisons/latest';
      const report=await saveComparison(args[0],args[1],out);
      console.log(`${report.baseline.configuration.model} -> ${report.challenger.configuration.model}: ${fmt(report.deltas.weighted_generation_speedup)}x weighted generation speedup\nWrote comparison.json, comparison.md and comparison.html under ${out}`);
      for (const warning of report.warnings) console.log(`Note: ${warning}`);
    }
  } catch (error) { console.error(error.message); process.exitCode=1; }
}
