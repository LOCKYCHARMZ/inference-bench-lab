# Inference Bench Lab

A small, open-source starter kit for measuring local large language model inference, recording repeatable experiments and building a community dataset. The first adapter targets Ollama's streaming generation API. No API keys, packages or external services are required for the offline demo.

## What it measures

| Metric | Meaning |
|---|---|
| `wall_ms` | Client-side elapsed time from request start to the terminal stream record |
| `first_output_ms` | Time to first nonempty response or thinking chunk; a streaming TTFT proxy |
| `first_response_ms` | Time to first visible response chunk, excluding thinking-only chunks |
| `prompt_tokens`, `output_tokens` | Engine-reported token counts |
| `prompt_eval_ms`, `eval_ms` | Engine-reported prompt and generation durations |
| `load_ms`, `server_total_ms` | Engine-reported model loading and overall durations |
| `generation_tokens_per_sec` | Engine-reported generated token count divided by generation duration |

The tool runs three original, synthetic prompts inspired by support, product operations and launch planning. It records one CSV row per measured trial and a JSON summary with experiment metadata and per-prompt statistics.

## Quick start (offline)

Requires Node.js 20 or newer. No install command is needed for dependencies.

```sh
node --test
node bench.mjs --demo
```

The demo uses a simulated engine response, produces files under `demo-results/`, and is explicitly labeled `SIMULATED_DEMO`. Its token counts and engine timings are illustrative fixtures, **not real inference measurements**. Demo mode never contacts a network endpoint.

## Run a live benchmark

1. Install and start [Ollama](https://ollama.com/).
2. Install a model compatible with your hardware, or list the ones you already have with `ollama list`. Keep the exact tag.
3. Run the harness (replace each placeholder with your observed configuration):

```sh
node bench.mjs --model "YOUR_MODEL:TAG" --runs 5 --warmup 1 --hardware "GPU, VRAM or CPU" --quantization "YOUR_QUANTIZATION" --engine-version "YOUR_OLLAMA_VERSION" --model-revision "YOUR_MODEL_DIGEST"
```

By default the client contacts `http://127.0.0.1:11434`. The warm-up is excluded from measurements. The benchmark executes requests serially (one at a time). The default workload is 15 measured requests, capped at 128 generated tokens each.

```sh
node bench.mjs --help
```

Each run creates a new directory under `results/`:

```text
results/<UTC timestamp>_<run id>/
  runs.csv
  summary.json
```

`runs.csv` contains successful and failed trials; blank metrics indicate missing telemetry. `summary.json` includes the prompt-set SHA-256, configuration, warm-up status, counts, mean, median and nearest-rank p95 for selected metrics. Missing observations remain `null`; failed trials are excluded from latency summaries, but their counts are retained. The CLI exits nonzero if any measured trial fails.

## Make experiments comparable

Hold the engine version, model revision, quantization, context size, prompt hash, seed, output cap, concurrency, warm-up and sampling settings constant when comparing hardware or tuning parameters. Record driver and runtime details, CPU/GPU and memory, offload settings, and any other relevant conditions in `--hardware` and `--notes`. Don't use serial results to claim batch or concurrent throughput. Avoid other heavy workloads while testing.

Results are warm-oriented: repeated prompts may benefit from caches, and the short warm-up may not load every execution path. First chunks may contain multiple tokens; chunk timing is not a direct individual-token timestamp. Server metrics and client metrics capture different scopes. Model outputs can vary in length, and the test does not evaluate accuracy or answer quality. Small-sample p95 values are descriptive, not robust tail-latency estimates. Run more trials for meaningful comparisons and report configuration changes and limitations.

For a live endpoint on a different machine, the request's prompt is sent to that server. Use only trusted endpoints and synthetic or public data; never submit secrets, personal data or employer-confidential content. The tool does not store generated text, endpoint URLs, credentials or machine hostnames. Custom metadata is stored as supplied: review before publishing.

## Data contribution

The first live benchmark is available in [Experiment 001](results/2026-12-29T19-21-21.828Z_59544621/experiment.md): Qwen 2.5 7B (Q4_K_M) on an RTX 3080 Ti using Ollama 0.40.26. It includes 15 measured trials and their reproducibility metadata. See [CONTRIBUTING.md](CONTRIBUTING.md) for the reproducibility checklist. Contributions can establish a shared cross-hardware dataset. Demo output is not accepted as evidence.

## Roadmap

- **v0.1:** Ollama stream timing, CSV/JSON, offline fixture and automated tests.
- **v0.2:** Compare two model or quantization configurations with a summary chart.
- **v0.3:** Add an OpenAI-compatible inference-server adapter and concurrent-load experiments.
- **v0.4:** Add quality evaluations for synthetic tasks; track performance/quality trade-offs.

## References

- [Ollama generate API](https://docs.ollama.com/api/generate)
- [Ollama streaming](https://docs.ollama.com/capabilities/streaming)

## License

MIT. See [LICENSE](LICENSE).
