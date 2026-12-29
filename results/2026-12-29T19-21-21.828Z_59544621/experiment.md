# Experiment 001 — Local inference baseline

**Date:** December 29, 2026 (UTC)  
**Mode:** Live, local inference  
**Data:** [Raw measured trials (CSV)](runs.csv) · [Machine-readable summary (JSON)](summary.json)

## Configuration

| Setting | Value |
|---|---|
| Model | `qwen2.5:7b` |
| Model revision | `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e` |
| Quantization | Q4_K_M |
| Engine | Ollama 0.40.26; llamacpp runner |
| GPU | NVIDIA GeForce RTX 3080 Ti, 12 GB VRAM |
| CPU | AMD Ryzen 9 5900X, 12 cores |
| System memory | 32 GB RAM |
| Platform / driver | Windows WDDM / NVIDIA 610.88 |
| Context / output cap | 4,096 / 128 tokens |
| Temperature / seed | 0 / 42 |
| Concurrency / warm-up | 1 / 1 (excluded warm-up, successful) |
| Workload | 3 synthetic prompts, five measurement trials each |

The model was stopped before warm-up. Immediately after the run, `ollama ps` reported `100% GPU`, context `4096`, and runner `llamacpp`. This is a post-run observation, not continuous GPU telemetry. Normal desktop workload remained active. The prompt set hash is recorded in the JSON and matches the published repository's original prompt file.

## Results

15 of 15 measured requests returned a terminal record, with no request failures. The median time to first nonempty visible response chunk was 28.195 ms (a streaming TTFT proxy). The median client wall time was 434.292 ms.

| Workload | Trials | Output tokens per trial | Median wall time | Median generation tokens/s |
|---|---:|---:|---:|---:|
| Classification | 5 | 2 | 36.288 ms | 284.293 |
| Summarization | 5 | 58 | 434.292 ms | 144.879 |
| Planning | 5 | 128 | 924.575 ms | 143.951 |

Across all requests, 940 output tokens were reported across approximately 6.488 seconds of server-reported generation duration, yielding **144.89 tokens/s** (total generated tokens divided by summed generation duration). The JSON also reports the arithmetic mean and median of per-request generation rates, which weight short and long requests equally.

## Limitations

- The two-token classification task creates a very short measurement interval and is not representative of sustained generation throughput. Prefer the longer workloads or output-token-weighted aggregate for that interpretation.
- All five planning trials hit the 128-token limit (`done_reason=length`). Request success does not establish complete or correct answers. Output quality was not measured.
- Repeated prompts may benefit from engine caches. Latency includes client and server overhead, but not the excluded warm-up. The initial engine-load cost is not represented in these measured trials.
- These are preliminary, single-machine observations with a small sample, no concurrent requests, no continuous power or GPU telemetry, and no comparison baseline. They do not establish performance on other systems or models.
