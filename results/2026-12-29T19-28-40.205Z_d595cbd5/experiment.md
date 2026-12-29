# Experiment 002 — Smaller model comparison

**Date:** December 29, 2026 (UTC)  
**Mode:** Live, local inference  
**Data:** [Raw measured trials (CSV)](runs.csv) · [Machine-readable summary (JSON)](summary.json) · [Comparison to baseline](../../comparisons/experiment-001-vs-002/comparison.md)

## Configuration

| Setting | Value |
|---|---|
| Model | `qwen2.5:1.5b` |
| Model revision | `65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b` |
| Quantization | Q4_K_M |
| Engine | Ollama 0.40.26; llamacpp runner |
| GPU | NVIDIA GeForce RTX 3080 Ti, 12 GB VRAM |
| CPU / system RAM | AMD Ryzen 9 5900X, 32 GB RAM |
| Platform / driver | Windows WDDM / NVIDIA 610.88 |
| Context / output cap | 4,096 / 128 tokens |
| Temperature / seed | 0 / 42 |
| Concurrency / warm-up | 1 / 1 (excluded warm-up, successful) |
| Workload | 3 synthetic prompts, five measurement trials each |

The 7B model was stopped before starting the 1.5B benchmark. `ollama ps` reported `100% GPU`, 4,096 context, 1.2 GB loaded model size, and the llamacpp runner immediately after the run; this is a post-run observation, not continuous telemetry. Normal desktop workload remained active. The prompt file hash matches that of Experiment 001.

## Results

15 of 15 measured requests returned a terminal record, with no failures. Median first visible response was 19.556 ms, and median wall time was 89.569 ms. The 790 output tokens with generation telemetry yielded a weighted generation rate of **389.60 tokens/s**, about **2.69×** the baseline rate.

| Workload | Trials | Median output tokens | Median wall time | Weighted generation tokens/s |
|---|---:|---:|---:|---:|
| Classification | 5 | 2 | 24.194 ms | 611.47 |
| Summarization | 5 | 28 | 89.569 ms | 390.34 |
| Planning | 5 | 128 | 349.533 ms | 387.25 |

## Limitations

- The smaller model generated 28 summary tokens versus 58 for the 7B model. Wall-time differences partly reflect shorter outputs, not just faster generation.
- Both models hit the 128-token generation cap in every planning trial. Request success does not prove response completeness or quality. No output evaluation was performed.
- Two-token classification trials are not representative of sustained throughput. The weighted aggregate pools eligible output tokens and generation durations.
- Both datasets are small, warm-oriented, serial measurements on a single machine. Caches and normal desktop GPU workload may affect the observed performance; we did not continuously measure power or GPU utilization.
