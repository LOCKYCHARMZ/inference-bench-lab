# Inference benchmark comparison

Baseline: **qwen2.5:7b** (59544621-973c-4d6d-8e8a-7ff84a36085f)  
Challenger: **qwen2.5:1.5b** (d595cbd5-2e44-47fa-b972-2703c0cf7dff)

Weighted generation speedup: **2.69×**. Median wall-time reduction: **79.38%**. Median first-response reduction: **30.64%**.

| Metric | Baseline | Challenger |
|---|---:|---:|
| Successful trials | 15/15 | 15/15 |
| Output tokens with generation telemetry | 940 | 790 |
| Weighted generation rate (tokens/s) | 144.89 | 389.60 |
| Median first response (ms) | 28.20 | 19.56 |
| Median wall time (ms) | 434.29 | 89.57 |
| Output-cap terminations | 5 | 5 |

## Per-prompt results

| Prompt | Baseline tok/s | Challenger tok/s | Speedup | Baseline median wall (ms) | Challenger median wall (ms) | Baseline median tokens | Challenger median tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| classification-v1 | 264.84 | 611.47 | 2.31× | 36.29 | 24.19 | 2 | 2 |
| summary-v1 | 144.30 | 390.34 | 2.71× | 434.29 | 89.57 | 58 | 28 |
| planning-v1 | 144.13 | 387.25 | 2.69× | 924.58 | 349.53 | 128 | 128 |

## Notes and limitations

- One or both runs hit the output cap. Successful requests do not guarantee complete or correct answers.
- Output lengths differ for summary-v1; completion latency is not a like-for-like output-length comparison.
- Short generation intervals can inflate or destabilize per-request rates. The weighted rate pools tokens and elapsed generation duration from eligible trials.
- Client response time is a streaming chunk timing proxy, not a token timestamp. Repeated prompts may use caches.
- This comparison measures performance only, not correctness, quality, power, or concurrent throughput.

Prompt set SHA-256: `3b203abdeb62bc2948e33958d92d81ecd352cf7b5bce6fa6df73feee8c13d8ec`
