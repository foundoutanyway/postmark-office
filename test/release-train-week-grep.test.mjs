// The release workflow's merge-subject grep (release-train.yml, "Derive and cut the tag"): which train
// a ship's merge subject names, handed to the release clock's --tag-for. POS-1574 (Darko, 2026-12-22):
// "Switch now, as ruled: `train/y1-w31`, with every tool reading both forms." POS-1786: not only 2026.
//
// What this reads: the workflow's own line, lifted and run (not matched as text), and the clock it feeds.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = resolve(ROOT, "tools", "train-week-check.mjs");

test("the release workflow's merge-subject grep finds a train in either form, any ISO year (POS-1574, POS-1786)", () => {
  const wf = readFileSync(resolve(ROOT, ".github", "workflows", "release-train.yml"), "utf8");
  const lines = wf.split(/\r?\n/).filter((l) => /^\s*WEEK=\$\(printf .*grep -oE '/.test(l));
  assert.equal(lines.length, 1, "exactly one merge-subject grep");
  const pattern = /grep -oE '([^']+)'/.exec(lines[0])[1];
  const weekOf = (subject) => { const m = new RegExp(pattern).exec(subject); return m ? m[0].replace(/^train\//, "") : ""; };
  assert.equal(weekOf("Merge pull request #1600 from postmark-town/train/y1-w31"), "y1-w31");
  assert.equal(weekOf("Merge pull request #1601 from postmark-town/train/y2-w1"), "y2-w1");
  assert.equal(weekOf("Merge pull request #1590 from postmark-town/train/2026-w54"), "2026-w54");
  assert.equal(weekOf("Merge pull request #1700 from postmark-town/train/2027-w3"), "2027-w3", "not only 2026");
  assert.equal(weekOf("Merge pull request #1578 from postmark-town/hotfix/carry-1573-held-thing-door"), "", "no train named: nothing cut");
  // and what it hands on is a train the clock names a tag for, on its launch Sunday
  const week = weekOf("Merge pull request #1600 from postmark-town/train/y1-w31");
  const base = spawnSync(process.execPath, [TOOL, "--tag-for", `train/${week}`, "--on", "2027-01-10"], { encoding: "utf8", timeout: 60_000 });
  assert.equal(base.status, 0, base.stderr);
  assert.equal(base.stdout.trim(), "release/y1-w31");
});
