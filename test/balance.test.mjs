import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { balance } from "../balance.mjs";
const example = () => JSON.parse(readFileSync(new URL("../examples/ci.json", import.meta.url)));
const cli = fileURLToPath(new URL("../balance.mjs", import.meta.url));
test("demo proves reduced makespan and retains affinity", () => {
  const r = balance(example());
  assert.deepEqual(r.loadsMs, [13000, 11000, 11000]);
  assert.equal(r.baseline.makespanSavingsMs, 7000);
  assert.equal(r.lowerBoundMs, 11667);
  assert.deepEqual(r.fallbackTests, ["strings:placeholders"]);
  assert.deepEqual(r.plan[0].units[0].ids, ["import:commit", "import:extract"]);
});
test("independent of input order and history order", () => {
  const e = example(), first = balance(e);
  e.tests.reverse(); e.tests.forEach(t => t.historyMs.reverse());
  assert.deepEqual(balance(e), first);
});
test("ties, even medians, omitted samples and empty shards", () => {
  const r = balance({shards:3,fallbackMs:5,tests:[{id:"b"},{id:"a",historyMs:[4,5]}]});
  assert.deepEqual(r.plan.map(s => s.units.flatMap(u => u.ids)), [["a"], ["b"], []]);
  assert.deepEqual(r.loadsMs, [5, 5, 0]);
});
test("a larger affinity group sets the lower bound", () => {
  const r = balance({shards:4,fallbackMs:5,tests:[{id:"b",group:"g"},{id:"a",group:"g"}]});
  assert.equal(r.lowerBoundMs, 10);
  assert.equal(r.gapToLowerBoundMs, 0);
});
test("baseline groups split and negative savings are represented", () => {
  const e = example();
  e.baseline = [[ "billing:wasm-smoke", "import:commit" ],
    ["import:extract","strings:placeholders","uploads:timeouts"],
    ["checkout:mobile","reports:chart"]];
  const r = balance(e);
  assert.deepEqual(r.baseline.splitGroups, ["import-db"]);
  assert.equal(r.baseline.makespanSavingsMs, -1000);
});
test("reject duplicate IDs, omitted baseline entries and foreign IDs", () => {
  let e = example(); e.tests.push(e.tests[0]);
  assert.throws(() => balance(e), /duplicate test id/);
  e = example(); e.baseline[1] = [];
  assert.throws(() => balance(e), /assign every test/);
  e.baseline[1] = ["unknown"];
  assert.throws(() => balance(e), /unknown baseline test/);
});
test("reject invalid durations, shard limits and missing fallback", () => {
  let e = example(); e.tests[0].historyMs = [99, -4];
  assert.throws(() => balance(e), /invalid historical duration/);
  assert.throws(() => balance({ ...example(), shards:129 }), /shards/);
  assert.throws(() => balance({ ...example(), fallbackMs:undefined }), /fallbackMs/);
});
test("CLI emits parsable JSON, bad path fails with stderr and no partial output", () => {
  const good = spawnSync(process.execPath, [cli, fileURLToPath(new URL("../examples/ci.json", import.meta.url))], {encoding:"utf8"});
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).makespanMs, 13000);
  const bad = spawnSync(process.execPath, [cli, "/dev/null/not-a-file"], {encoding:"utf8"});
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, "");
  assert.match(bad.stderr, /test-shard-balance/);
});
