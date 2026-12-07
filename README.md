# Test Shard Balance

Estimate which CI test shard will finish last, and generate a more balanced assignment without splitting tests that share an environment or setup. It reads a local JSON file and outputs a deterministic plan. No network, packages, or provider-specific integration required.

## Demo

```sh
node balance.mjs examples/ci.json
node --test
```

The sample moves the estimated slowest shard from **20 to 13 seconds** and reduces fastest-to-slowest spread from 14 to 2 seconds. The two import tests stay on the same shard. A new test without history is listed explicitly and estimated at 2 seconds. These are modeled totals, not measured CI speedups.

## Inputs

Requires Node.js 20+. Export tests from your runner, collect duration samples in milliseconds from recent comparable runs, and create a JSON object:

- `shards`: number of equally capable agents, 1–128.
- `fallbackMs`: explicit estimate for tests whose `historyMs` is empty or absent.
- `tests`: objects with a unique string `id`, optional `historyMs` array, and optional string `group`. All durations are positive whole milliseconds, capped at one day. Tests sharing the exact same group are assigned together. IDs and group names are case-sensitive. The tool neither infers dependencies nor reorders tests for correctness; use groups for colocation and keep execution ordering in your runner.
- `baseline` (optional): one array of test IDs per existing shard; each test must appear exactly once. A split affinity group in the baseline is reported so a shorter baseline is not mistaken for a valid plan under the new constraints.

The tool estimates each test with the median of its samples (even-length medians round up to a whole millisecond). It sums grouped durations, orders units by decreasing weight, and places each in the currently lightest shard. Ties use test ID code-unit order and lowest shard index. The estimate assumes sequential work within each shard and parallel execution across shards; it omits runner startup, retries, and contention. This greedy heuristic is not exact: the report includes a lower bound (at least the largest group or total divided by shard count) and the gap to it.

Use each `plan` entry's one-based shard number and flatten its `units[].ids` into the test list for that agent. `makespanMs` is the maximum estimated load; `makespanSavingsMs` is optional baseline minus proposed makespan (negative means worse). The CLI returns 0 for a valid report and 2 for invalid input, usage errors, or an unreadable file; it does not silently replace your existing assignment.

MIT license.
