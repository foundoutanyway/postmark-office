// train-week-check — the release clock both release workflows run (SHIPPING.md § 2.9).
// Its cases live in its own --self-test, which proves each rule can fail; until POS-1786
// nothing in the suite ran it. This runs it, and drives the CLI the way the workflow does
// on the ship day that crosses the year (Sunday 2027-01-03, train/2026-w54).

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "..", "tools", "train-week-check.mjs");
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8", timeout: 60_000 });

test("--self-test: every case answers as its law says, the year's end included (POS-1786)", () => {
  const r = run("--self-test");
  const lines = r.stdout.split(/\r?\n/);
  assert.deepEqual(lines.filter((l) => l.startsWith("RED")), [], "no case is RED");
  assert.ok(lines.includes("ok  train/2026-w54 on 2027-01-03 → lawful"), "the year's-end cases ran: train/2026-w54 ships on 2027-01-03");
  // The rule is general, not 2026's: a year of 52 ISO weeks and one of 53 each carry their own last train.
  // Without these, deleting those cases (or hard-coding 54 and deleting them) stays green.
  for (const line of [
    "ok  year's end 2028: 2028 has 52 ISO weeks",
    "ok  year's end 2028: --tag-for train/2028-w53 on 2028-12-31 → release/2028-w53",
    "ok  year's end 2032: 2032 has 53 ISO weeks",
    "ok  year's end 2032: --tag-for train/2032-w54 on 2033-01-02 → release/2032-w54",
  ]) assert.ok(lines.includes(line), `the general year-end case ran and passed: ${line}`);
  assert.equal(r.status, 0, r.stderr);
});

test("the workflow's two calls on 2027-01-03: --tag-for train/2026-w54 gives release/2026-w54, and judge passes it (POS-1786)", () => {
  const base = run("--tag-for", "train/2026-w54", "--on", "2027-01-03");
  assert.equal(base.status, 0, base.stderr);
  assert.equal(base.stdout.trim(), "release/2026-w54");
  const judged = run("release/2026-w54", "--on", "2027-01-03");
  assert.equal(judged.status, 0, judged.stderr);
  const patch = run("release/2026-w54.1", "--on", "2027-01-09");
  assert.equal(patch.status, 0, `a patch tag on the Saturday after: ${patch.stderr}`);
});

test("the train after w54 is not invented: train/2026-w55 is refused on 2027-01-03 (POS-1574 names it)", () => {
  const r = run("--tag-for", "train/2026-w55", "--on", "2027-01-03");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /REFUSED · train\/2026-w55: names year 2026/);
});
