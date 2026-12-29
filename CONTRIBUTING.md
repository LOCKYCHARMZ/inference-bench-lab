# Contributing benchmark data

Welcome. The goal is to build a small, trustworthy, reproducible dataset for inference performance—not a leaderboard of incomparable numbers.

1. Fork the repository and run `node --test`.
2. Run a **live** benchmark with the original prompts and documented settings. Run at least five trials per prompt; more are better for tail metrics.
3. Record the actual model tag/digest, quantization, engine version, CPU/GPU/VRAM, relevant driver version and tuning configuration. Report CPU/GPU offload, warm-up/caching conditions, and power or concurrency settings when known. Do not guess missing values.
4. Open and inspect both output files. Confirm `mode` is `LIVE`. Retain failed trials and document anomalies. Do not submit private identifiers, proprietary prompts, or secrets; no demo runs.
5. Deliberately add only the inspected run directory (see `results/README.md`) and submit a pull request explaining the experimental question and conditions.

Please contribute only data you have permission to share, under the repository license. Custom public prompt sets must accompany their results and have a recorded matching hash. Label configuration changes and limitations instead of generalizing results beyond the tested workload.
