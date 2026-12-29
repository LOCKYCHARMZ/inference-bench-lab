# Benchmark results

## Live experiments

| Experiment | Model | Hardware | Measured trials | Median response onset | Output-token-weighted generation rate |
|---|---|---|---:|---:|---:|
| [001 – Baseline](2026-12-29T19-21-21.828Z_59544621/experiment.md) | Qwen 2.5 7B, Q4_K_M | RTX 3080 Ti, 12 GB VRAM | 15 | 28.195 ms | 144.89 tokens/s |
| [002 – Smaller model](2026-12-29T19-28-40.205Z_d595cbd5/experiment.md) | Qwen 2.5 1.5B, Q4_K_M | RTX 3080 Ti, 12 GB VRAM | 15 | 19.556 ms | 389.60 tokens/s |

[Compare experiments 001 and 002](../comparisons/experiment-001-vs-002/comparison.md).

The data is from a warm, short, serial inference workload. Read the experiment notes for the methodological limitations; do not interpret this as a general benchmark of accuracy or multi-user throughput.

The benchmark writes a distinct directory per run containing `runs.csv` and `summary.json`. New result directories are ignored by Git until you deliberately add an inspected, real run using `git add -f results/<run-directory>/runs.csv results/<run-directory>/summary.json`.

Do not commit simulated demo results. Review all custom metadata, identifiers and notes for private information before submitting. Use the default synthetic prompts or disclose the exact public prompt set matching its recorded hash.
