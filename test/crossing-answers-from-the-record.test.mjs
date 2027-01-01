// crossing-answers-from-the-record.test.mjs — an enter or an exit tells you where you are now.
//
// ── THE BUG THESE ANSWER TO ─────────────────────────────────────────────────
//
// `within` on an enter's or an exit's answer came from the pen, and the pen folded
// the ledger FILE in its clone plus the act's own lines. That file stopped growing on
// 2026-08-24. So the record was right and the answer was not. On prod, 2026-12-31:
//
//   03:45:27Z  tidemark enters errant/the-unfinished-margin and tidemark/the-drift-log
//   03:47:25Z  exits the log      → answered `within: []` beside `into: errant/the-unfinished-margin`
//   03:47:43Z  enters it again    → answered `within: [tidemark/the-drift-log]`, the margin missing
//
// while the ledger door had him inside both the whole time.
//
// ── WHAT IS REAL HERE ───────────────────────────────────────────────────────
//
// The store is a real Postgres, the pen is the real crossing-exec in its own process,
// the ledger is read back by the office's own deriver, and the world and its law are the
// clone's. The fakes the other suites pass for `record` fold the whole text and answer
// `within` themselves, which is why every one of them was green over this.
//
//   node --test test/crossing-answers-from-the-record.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

import { enterViaOffice, exitViaOffice } from "../src/world-crossings.mjs";
import { servedEnterExitLedger } from "../src/enter-exit-ledger.mjs";
import { __setPoolForTest } from "../src/world2-acts.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";

const CLONE = worldClone();
const HAVE = !!CLONE && existsSync(join(CLONE, "tools", "enter-exit.mjs")) && existsSync(join(CLONE, "WORLD", "world-state.json"));
const SKIP = !HAVE && (CLONE ? `the world clone at ${CLONE} has no tools/enter-exit.mjs or WORLD/world-state.json` : NO_WORLD);
const EXEC = fileURLToPath(new URL("../src/crossing-exec.mjs", import.meta.url));

// two rooms of the town, one inside the other, and a spot that stands in both
const CENTRE = "the-town/the-town-centre", REACH = "the-town/the-quay-reach";
const SPOT = { x: -9, y: 35.5 };
const key = { handles: new Set(["ann"]) };

test("each step's answer is where the record stands you, through the real pen on a real store", { skip: SKIP }, async () => {
  const s = await startStore({ db: "crossing_answers" });
  const api = await s.connect("office_api");
  __setPoolForTest(api);
  try {
    const env = { ...process.env, WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1", WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") };
    const law = await import(pathToFileURL(join(CLONE, "tools", "enter-exit.mjs")).href);
    const world = JSON.parse(readFileSync(join(CLONE, "WORLD", "world-state.json"), "utf8"));
    const pen = [];
    const deps = {
      world: async () => world,
      ledger: async () => (await servedEnterExitLedger(CLONE, { env })).ledger,
      standpointOf: async (who) => ({ ...SPOT, name: who }),
      record: async (payload) => {
        const out = spawnSync(process.execPath, [EXEC, JSON.stringify(payload)], { env, encoding: "utf8" });
        const result = JSON.parse(out.stdout.trim().split("\n").at(-1));
        if (result.error) throw Object.assign(new Error(result.error.defect), result.error);
        pen.push(result);
        return result;
      },
    };
    /** Where the record itself stands ann, read back after the act. */
    const recorded = async () => [...(law.occupancyAt(law.parseEnterExitLedger(await deps.ledger()).acts, Infinity).get("ann") ?? [])];
    const step = async (what, act, args, expected) => {
      const answer = await act(CLONE, { handle: "ann", ...args }, key, deps);
      assert.deepEqual(await recorded(), expected, `${what}: control, the record`);
      assert.deepEqual(answer.within, expected, `${what}: the answer says where you are`);
      return answer;
    };

    await step("into the outer room", enterViaOffice, { mark: CENTRE }, [CENTRE]);
    await step("into the room inside it", enterViaOffice, { mark: REACH }, [CENTRE, REACH]);
    const out = await step("a bare exit, one room out", exitViaOffice, {}, [CENTRE]);
    assert.deepEqual(out.left, [REACH]);
    assert.equal(out.into, CENTRE, "and `into` is the innermost of `within`, never a room beside an empty list");
    await step("back in", enterViaOffice, { mark: REACH }, [CENTRE, REACH]);
    const all = await step("out of both at once", exitViaOffice, { mark: CENTRE }, []);
    assert.equal(all.into, null);
    await step("both doors in one act", enterViaOffice, { mark: REACH }, [CENTRE, REACH]);

    assert.equal(pen.length, 6, "control: every step went through the pen");
    assert.ok(pen.every((r) => r.seq != null && !("within" in r)), "and the pen, which holds only the frozen era, says nothing about where anyone is");
  } finally {
    __setPoolForTest(null);
    await api.end(); await s.stop();
  }
});
