import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const key = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const id = v => typeof v === "string" && v.length > 0 && v.length <= 240
  && !/[\x00-\x1f\x7f]/u.test(v) && v.trim() === v;
function expect(condition, message) {
  if (!condition) throw new Error(message);
}
function medianCeil(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : Math.ceil((s[i - 1] + s[i]) / 2);
}
function stats(loads) {
  const totalMs = loads.reduce((s, n) => s + n, 0);
  return { loadsMs: loads, totalMs, makespanMs: Math.max(...loads),
    spreadMs: Math.max(...loads) - Math.min(...loads) };
}

export function balance(input) {
  expect(input && typeof input === "object" && !Array.isArray(input), "expected a JSON object");
  const { shards, tests, baseline, fallbackMs } = input;
  expect(int(shards, 1, 128), "shards must be an integer from 1 to 128");
  expect(int(fallbackMs, 1, 86_400_000), "fallbackMs must be an integer from 1 to 86400000");
  expect(Array.isArray(tests) && int(tests.length, 1, 100_000), "expected 1 to 100000 tests");
  const seen = new Map(), affinity = new Map(), singles = [], fallbackTests = [];
  for (const t of tests) {
    expect(t && id(t.id), "test id must be nonempty text, at most 240 characters");
    expect(!seen.has(t.id), `duplicate test id: ${t.id}`);
    expect(t.group === undefined || id(t.group), `invalid group for ${t.id}`);
    const samples = t.historyMs === undefined ? [] : t.historyMs;
    expect(Array.isArray(samples) && samples.length <= 1000 && samples.every(v => int(v, 1, 86_400_000)),
      `invalid historical duration for ${t.id}`);
    const ms = samples.length ? medianCeil(samples) : fallbackMs;
    if (!samples.length) fallbackTests.push(t.id);
    seen.set(t.id, ms);
    if (t.group === undefined) singles.push({ ms, ids: [t.id], group: null });
    else {
      if (!affinity.has(t.group)) affinity.set(t.group, { ms: 0, ids: [], group: t.group });
      const unit = affinity.get(t.group);
      unit.ms += ms;
      unit.ids.push(t.id);
    }
  }
  const units = [...singles, ...affinity.values()];
  for (const unit of units) unit.ids.sort(key);
  units.sort((a, b) => b.ms - a.ms || key(a.ids[0], b.ids[0]));
  const plan = Array.from({ length: shards }, (_, i) => ({ shard: i + 1, ms: 0, units: [] }));
  for (const unit of units) {
    const least = plan.reduce((a, b) => b.ms < a.ms ? b : a);
    least.ms += unit.ms;
    least.units.push(unit);
  }
  const proposed = stats(plan.map(s => s.ms));
  const lowerBoundMs = Math.max(Math.ceil(proposed.totalMs / shards), units[0].ms);
  const report = { plan, ...proposed, lowerBoundMs, gapToLowerBoundMs: proposed.makespanMs - lowerBoundMs,
    fallbackTests: fallbackTests.sort(key) };
  if (baseline !== undefined) {
    expect(Array.isArray(baseline) && baseline.length === shards
      && baseline.every(Array.isArray), "baseline must contain one test ID array per shard");
    const assigned = new Map(), loads = new Array(shards).fill(0);
    baseline.forEach((ids, i) => {
      for (const item of ids) {
        expect(seen.has(item), `unknown baseline test: ${String(item)}`);
        expect(!assigned.has(item), `duplicate baseline test: ${item}`);
        assigned.set(item, i);
        loads[i] += seen.get(item);
      }
    });
    expect(assigned.size === seen.size, "baseline must assign every test");
    const splitGroups = [...affinity.values()].filter(u => u.ids.some(t =>
      assigned.get(t) !== assigned.get(u.ids[0]))).map(u => u.group).sort(key);
    report.baseline = { ...stats(loads), splitGroups,
      makespanSavingsMs: Math.max(...loads) - report.makespanMs };
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    expect(process.argv.length === 3, "usage: node balance.mjs schedule.json");
    const report = balance(JSON.parse(readFileSync(process.argv[2], "utf8")));
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } catch (error) {
    console.error(`test-shard-balance: ${error.message}`);
    process.exitCode = 2;
  }
}
