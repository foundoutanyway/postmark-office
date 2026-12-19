// office-keep-refresh-poke.test.mjs — POS-1522, slice 1e: the keeping tick leaves a poke for the site refresh when it wrote a settlement's row.
//
// THE INSTANCE. The baked site's World is the newest settlement's, and the site refresh keys on the store's settlements. The keeping tick is what writes
// the row, a quarter hour or less after the keeper's tag; the refresh then learned of it at its own next half-hour tick. Now the tick leaves an empty file
// named `settlements` in SITE_REFRESH_POKE_DIR, and a path unit starts the refresh (deploy/site-refresh.sh § THE TRIGGER; test/site-refresh-trigger.test.mjs).
//
// The tick is the box's most load-bearing clock, so what is held here is mostly what the lines CANNOT do. They are cut out of deploy/office-keep.sh and run
// under `sh` with the tick's own `set -eu`, between the step's answer as the tick holds it (`settled`) and a marker that only prints if the run went on.
// The tick whole is test/office-keep-receipt.test.mjs's (under dash, on the box's shape); with the setting unset that test sees the tick it always saw.
//
//   node --test test/office-keep-refresh-poke.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "./helpers/temp-dir.mjs";

const SCRIPT = readFileSync(new URL("../deploy/office-keep.sh", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const POKE = SCRIPT.match(/^case "\$settled" in\n[\s\S]*?\n^esac\n/m)?.[0];
const fwd = (p) => p.replace(/\\/g, "/");
const scratch = tempDir("office-keep-poke-");
const dirNamed = (name) => { const d = join(scratch, name); mkdirSync(d, { recursive: true }); return d; };

// the settlements step's answer, as settlements-backfill.mjs --apply --quiet prints it (its first line is what the tick's lines read)
const WROTE = "wrote 1 row(s) — S224; the table now holds 224 (tags in the checkout: 224)\ncarried: 3 marks";
const WROTE_NONE = "wrote 0 row(s); the table now holds 224 (tags in the checkout: 224)\ncarried: nothing new";

/** The tick's own lines, under its own shell options. `env` is the unit's environment; `before` lets a test stand a failing touch in. */
function poke({ settled, dir, env = {}, before = "" }) {
  const clean = { ...process.env };
  delete clean.SITE_REFRESH_POKE_DIR;
  const r = spawnSync("sh", ["-c", `set -eu\nsettled=${JSON.stringify(settled)}\n${before}\n${POKE}echo "the tick went on"`],
    { encoding: "utf8", env: { ...clean, ...(dir === undefined ? {} : { SITE_REFRESH_POKE_DIR: fwd(dir) }), ...env } });
  return { status: r.status, lines: r.stdout.trim().split("\n"), stderr: r.stderr };
}

test("a settlement's row was written: one empty file named settlements, and the tick goes on", () => {
  assert.ok(POKE, "deploy/office-keep.sh no longer leaves its poke the way this test reads it");
  const d = dirNamed("wrote");
  const r = poke({ settled: WROTE, dir: d });
  assert.deepEqual([r.status, r.lines, r.stderr], [0, ["the tick went on"], ""]);
  assert.deepEqual(readdirSync(d), ["settlements"]);
  assert.equal(readFileSync(join(d, "settlements"), "utf8"), "", "it says nothing: the refresh reads the store for itself");
  for (const n of ["wrote 2 row(s) — S224, S225; the table now holds 225", "wrote 12 row(s) — …"]) {
    const each = dirNamed(`wrote-${n.length}`);
    poke({ settled: n, dir: each });
    assert.deepEqual(readdirSync(each), ["settlements"], n);
  }
});

test("no row was written, or the step failed: no poke", () => {
  const d = dirNamed("none");
  for (const settled of [WROTE_NONE, "", "REFUSED: settlement/S224 moved (the tag names another commit than the row)", "the store cannot be reached\nwrote 1 row(s) is what it would have said"]) {
    const r = poke({ settled, dir: d });
    assert.deepEqual([r.status, r.lines], [0, ["the tick went on"]], JSON.stringify(settled));
  }
  assert.deepEqual(readdirSync(d), [], "nothing was left: only a first line that says a row was written is a move");
});

test("OFF unless the setting names a directory that exists, and the tick never makes one", () => {
  const d = dirNamed("off");
  for (const [what, args] of [
    ["unset", { dir: undefined }],
    ["set and empty", { dir: undefined, env: { SITE_REFRESH_POKE_DIR: "" } }],
    ["naming a directory that is not there", { dir: join(d, "no-such-directory") }],
  ]) {
    const r = poke({ settled: WROTE, ...args });
    assert.deepEqual([r.status, r.lines, r.stderr], [0, ["the tick went on"], ""], `${what}: nothing is done, nothing is said, and \`set -u\` is not tripped`);
  }
  assert.deepEqual(readdirSync(d), []);
  assert.equal(existsSync(join(d, "no-such-directory")), false);
});

test("a poke that cannot be left is one line, and under `set -e` the tick still goes on", () => {
  const d = dirNamed("cannot");
  const r = poke({ settled: WROTE, dir: d, before: "touch() { return 1; }" });   // a read-only directory or a full disk, stood in for
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.lines.length, 2);
  assert.match(r.lines[0], /^\[office-keep\] no poke could be left in .*cannot for the site refresh \(its next tick surveys anyway\)$/);
  assert.equal(r.lines[1], "the tick went on");
});

test("where the lines sit: after the settlements step has answered, outside the town lock, and nowhere near the ferry's script", () => {
  const at = SCRIPT.indexOf(POKE);
  assert.ok(at > SCRIPT.indexOf('if settled="$(node world2/tools/settlements-backfill.mjs --apply'), "after the step that writes the row has returned (so the row is committed before the poke)");
  assert.ok(at < SCRIPT.indexOf("keep_step carried"), "and before the step's soft steps, which read the same answer");
  const code = SCRIPT.split("\n").filter((l) => !l.trimStart().startsWith("#") && l.includes("SITE_REFRESH_POKE_DIR"));
  assert.equal(code.length, 2, "two lines of the tick name the setting: the test for it and the touch");
  assert.doesNotMatch(readFileSync(new URL("../deploy/ferry-crossing.sh", import.meta.url), "utf8"), /SITE_REFRESH_POKE_DIR|refresh-poke/, "the ferry's own script is untouched: its poke is the ingest's");
});
