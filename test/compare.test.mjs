import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCsv, metrics, loadRun, compareRuns, saveComparison, htmlReport } from '../compare.mjs';

const HEADER='run_id,mode,engine,model,prompt_id,trial,status,wall_ms,first_response_ms,output_tokens,eval_ms,done_reason';
const row=(id,model,trial,tokens,ms,reason='stop')=>({ run_id:id, mode:'LIVE', engine:'ollama', model, prompt_id:'p1', trial:String(trial), status:'ok', wall_ms:String(ms+5), first_response_ms:'5', output_tokens:String(tokens), eval_ms:String(ms), done_reason:reason });
const initial = (id,model,rows,hash='a'.repeat(64))=>({ schema_version:'1.0', mode:'LIVE', run_id:id, engine:'ollama', model, hardware:'test', quantization:'Q4', engine_version:'1', notes:'fixture', prompt_set_sha256:hash, prompt_ids:['p1'], settings:{runs:rows.length,warmup:1,context:4096,temperature:0}, aggregate:metrics(rows) });
const run=(id,model,rows,hash)=>({ summary:initial(id,model,rows,hash), total:metrics(rows), prompts:{p1:metrics(rows)} });

test('comparison CSV parser handles quote escaping, CRLF and multiline data',()=>{
  const csv=HEADER+'\r\n"id","LIVE","ollama","a""b,\nc","p1","1","ok","10","2","2","5","stop"\r\n';
  assert.equal(parseCsv(csv)[0].model,'a"b,\nc');
  assert.throws(()=>parseCsv(HEADER+'\n"unterminated'),/Unterminated/);
  assert.throws(()=>parseCsv(HEADER+'\nshort,row'),/field count/);
});

test('weighted generation pools tokens and duration, excluding failures and missing telemetry',()=>{
  const rows=[row('a','m',1,2,1),row('a','m',2,98,999),{...row('a','m',3,999,1),status:'error'},{...row('a','m',4,100,0),eval_ms:''}];
  const m=metrics(rows);
  assert.equal(m.weighted_tokens_per_sec,100);
  assert.equal(m.telemetry_trials,2);
  assert.equal(m.successful,3);
  assert.equal(m.failed,1);
});

test('comparison validates matched prompts and identifies output-length and configuration changes',()=>{
  const a=run('a','baseline',[row('a','baseline',1,100,1000)]);
  const b=run('b','challenger',[row('b','challenger',1,50,250,'length')]);
  b.summary.hardware='different';
  const report=compareRuns(a,b);
  assert.equal(report.deltas.weighted_generation_speedup,2);
  assert.ok(report.warnings.some(w=>w.includes('Output lengths differ')));
  assert.ok(report.warnings.some(w=>w.includes('hardware')));
  assert.ok(report.warnings.some(w=>w.includes('output cap')));
  assert.throws(()=>compareRuns(a,run('c','m',[row('c','m',1,1,1)],'b'.repeat(64))),/Prompt sets differ/);
  assert.throws(()=>compareRuns(a,a),/different runs/);
});

test('end-to-end report generation and refusal of demo data',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'inference-comparison-'));
  try {
    const {mkdir}=await import('node:fs/promises');
    const fixture=async(id,model,tokens,ms)=>{
      const path=join(dir,id); await mkdir(path);
      const rows=[row(id,model,1,tokens,ms)];
      await writeFile(join(path,'summary.json'),JSON.stringify(initial(id,model,rows)));
      await writeFile(join(path,'runs.csv'),HEADER+'\n'+Object.values(rows[0]).join(',')+'\n');
      return path;
    };
    const a=await fixture('a','baseline',100,1000),b=await fixture('b','<script>alert(1)</script>',100,500),out=join(dir,'report');
    const report=await saveComparison(a,b,out);
    assert.equal(report.deltas.weighted_generation_speedup,2);
    assert.equal(JSON.parse(await readFile(join(out,'comparison.json'),'utf8')).deltas.weighted_generation_speedup,2);
    assert.match(await readFile(join(out,'comparison.md'),'utf8'),/Weighted generation speedup/);
    const html=htmlReport(report);
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    const summary=JSON.parse(await readFile(join(b,'summary.json'),'utf8')); summary.mode='SIMULATED_DEMO';
    await writeFile(join(b,'summary.json'),JSON.stringify(summary));
    await assert.rejects(loadRun(b),/simulated runs/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
