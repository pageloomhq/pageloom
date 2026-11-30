---
description: Run engine benchmarks and compare with the baseline
---

Use the performance skill. Run the benchmark corpus (`bun run bench`), then report in a short table: per-case
total time, slowest stage, peak memory, and change versus `bench/baseline.json`, flagging anything over budget.
If something regressed, name the likely cause from the stage timings and propose how to profile it. Do not
change code or the baseline without my approval. Focus: $ARGUMENTS
