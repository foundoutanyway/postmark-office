// stamp-acts-confirmed-push.test.mjs — EVERY RESIDENT'S STAMP ACT IS ANSWERED AS LANDED WHEN ITS PUSH WAS CONFIRMED (POS-2046).
//
//   node --test --test-timeout=240000 test/stamp-acts-confirmed-push.test.mjs
//
// LAW (POS-2046, what's left 3): "The words after a timed-out push are true." The rule is the pen's (src/write.mjs § landCommit, held case
// by case in test/pen-confirmed-push.test.mjs). This file holds that it reaches each act that moves stamps: one test an act, through
// that act's own exec, with STAMP_LINES=store on a real Postgres. The remote takes the push, says so, and no fetch works after it.
//
// The town is the monthly close's fixture: the town's own tools, pinned; a signed ledger under a throwaway key; invented residents.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_STORE, startStore } from "./helpers/embedded-store.mjs";
import { git, makeTown } from "./helpers/month-close-town.mjs";
import { syncStampLinesVia } from "../src/stamp-lines.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "town-clone");
const skip = existsSync(join(SOURCE, "tools", "stamp-mint.mjs")) ? false : "no town-clone beside the office: the town's engine signs the fixtures";
const LEDGER = "WHITE_PAGES/stamp-ledger.md", DAY = "2026-11-10";
const ident = ["-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid"];
const fwd = (p) => p.replace(/\\/g, "/");

const tmp = tempDir("stamp-acts-confirmed-");
const pinsWas = process.env.TOWN_PINS_DIR;
let store, office, owner;
before(async () => {
  if (skip) return;
  store = await startStore({ db: "stamp_acts_confirmed" }).catch((e) => ({ failed: e }));
  if (store.failed) return;
  office = await store.connect("office_api"); owner = await store.connect("world2_owner");
});
after(async () => {
  for (const c of [office, owner]) if (c) await c.end().catch(() => {});
  if (store?.stop) await store.stop();
  if (pinsWas === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pinsWas;
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ }
});

/** One act in a town of its own: `arrange` runs while the remote still answers, then `act` runs its exec against the one that stops. */
async function landedWithNoFetch(t, { exec, payload, line, arrange = null }) {
  if (skip) return t.skip(skip);
  if (store?.failed) assert.fail(`${NO_STORE}: ${store.failed.message}`);
  const town = await makeTown({ tmp, townSource: SOURCE }); // names the fixture's own pins in TOWN_PINS_DIR
  const env = { ...process.env, TOWN_CLONE: town.dir, STAMP_KEY: town.keyFile, TOWN_PUSH: "1", STAMP_LINES: "store", TOWN_LOCK: join(tmp, "town.lock"),
    WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid" };
  const run = (e, p) => {
    const r = spawnSync(process.execPath, [join(ROOT, "src", e), JSON.stringify(p)], { encoding: "utf8", env, timeout: 120_000 });
    let answer = null; try { answer = JSON.parse(r.stdout.trim().split("\n").at(-1)); } catch { /* a trip prints no answer */ }
    return { status: r.status, answer, stderr: r.stderr };
  };
  await owner.query("DELETE FROM stamp_lines"); // the store holds this town's chain and no other's
  if (arrange) await arrange(town, run);
  await owner.query("DELETE FROM stamp_lines");
  await office.query("BEGIN"); await syncStampLinesVia(office, town.dir, { engine: town.M }); await office.query("COMMIT");
  // from this push on, nothing can be fetched
  const gone = `${town.dir}-gone`, upload = `${town.dir}-upload-pack.sh`;
  writeFileSync(upload, `#!/bin/sh\n[ -e "${fwd(gone)}" ] && exit 1\nexec git upload-pack "$@"\n`, { mode: 0o755 });
  git(town.dir, "config", "remote.origin.uploadpack", `sh '${fwd(upload)}'`);
  writeFileSync(join(town.origin, "hooks", "post-receive"), `#!/bin/sh\ncat >/dev/null\n: > "${fwd(gone)}"\n`, { mode: 0o755 });
  const lines = () => git(town.origin, "show", `main:${LEDGER}`).split("\n").filter((l) => l.includes(line)).length;
  const before = lines();

  const r = run(exec, payload);
  assert.ok(existsSync(gone), `control: the push reached the remote, and no fetch works after it: ${r.stderr.slice(-600)}`);
  assert.equal(lines(), before + 1, "control: the act's line is on the town's main");
  assert.equal(r.status, 0, `LAW (POS-2046): the act landed and the remote said so, so its exec answers rather than trips: ${r.stderr.slice(-600)}`);
  assert.equal(r.answer?.error, undefined, JSON.stringify(r.answer));
  assert.equal(r.answer.commit, git(town.origin, "rev-parse", "main").trim(), "and names the commit the town holds");
  const kept = (await office.query("SELECT canonical FROM stamp_lines")).rows.filter((x) => x.canonical.includes(line)).length;
  assert.equal(kept, before + 1, "and the store recorded the line with it");
  return { town, answer: r.answer };
}

test("A VOTE", async (t) => {
  const topic = "the-lantern-vote";
  await landedWithNoFetch(t, { exec: "stake-exec.mjs", line: `bo → stake:${topic}/lumen`,
    payload: { handle: "bo", topic, candidate: "lumen", n: 2, stamps: 2, via: "api", date: DAY, household: "bo", residents: ["bo"] },
    arrange: async (town) => {
      writeFileSync(join(town.dir, "WHITE_PAGES", `ballot-${topic}.json`), JSON.stringify({ topic, title: "A vote", status: "staking",
        cap_per_household_per_candidate: 20, candidates: ["lumen", "vela"], notes: [] }, null, 2));
      git(town.dir, "add", "-A"); git(town.dir, ...ident, "commit", "-q", "-m", "the ballot"); git(town.dir, "push", "-q");
      const was = { ...process.env }; Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });
      try { await (await import("../src/ballots-store.mjs")).ingestBallotFiles(town.dir, { hand: "keemin" }); }
      finally { for (const k of ["WORLD2_PG", "WORLD2_PG_URL"]) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; }
    } });
});

test("A STAKE ON A POT", (t) => landedWithNoFetch(t, { exec: "pot-stake-exec.mjs", line: "bo → stake:pot/keeping-ec2 · 3",
  payload: { handle: "bo", pot: "keeping-ec2", n: 3, via: "api", date: DAY } }));

test("A GIFT", (t) => landedWithNoFetch(t, { exec: "gift-exec.mjs", line: "gift:a-lantern",
  payload: { handle: "ana", amount: 3, slug: "a-lantern", by: "wright", date: DAY } }));

test("A ROOM BOUGHT AHEAD", (t) => landedWithNoFetch(t, { exec: "parcel-room-exec.mjs", line: "wright → BURN · 50 · for: parcel:2/hh:the-elm",
  payload: { handle: "wright", date: DAY, via: "api" },
  arrange: (town) => {
    writeFileSync(join(town.dir, "tools", "households.json"), JSON.stringify({ households: { "the-elm": { accounts: [{ login: "elm-gh", id: 103 }], residents: ["wright"], since: "2026-11-02" } } }));
    writeFileSync(join(town.dir, "tools", "github-ids.json"), JSON.stringify({ wright: { login: "elm-gh", id: 103 } }));
    git(town.dir, "add", "-A"); git(town.dir, ...ident, "commit", "-q", "-m", "a household declared late"); git(town.dir, "push", "-q");
  } }));

test("A STAKE ON A MARK, and the same stake taken back", async (t) => {
  await landedWithNoFetch(t, { exec: "world-stake-exec.mjs", line: "bo → stake:world-mark/bo/lamp",
    payload: { verb: "stake", handle: "bo", mark: "bo/lamp", n: 1, via: "api", date: DAY } });
  await landedWithNoFetch(t, { exec: "world-stake-exec.mjs", line: "stake:world-mark/bo/lamp → bo",
    payload: { verb: "unstake", handle: "bo", mark: "bo/lamp", n: 1, date: DAY },
    arrange: (town, run) => { const r = run("world-stake-exec.mjs", { verb: "stake", handle: "bo", mark: "bo/lamp", n: 1, via: "api", date: DAY }); assert.equal(r.answer?.applied, 1, r.stderr); } });
});

test("A STAKE ON A POST", (t) => landedWithNoFetch(t, { exec: "post-stake-exec.mjs", line: "bo → stake:post/ana/an-idea",
  payload: { verb: "stake", handle: "bo", post: "ana/an-idea", n: 1, date: DAY } }));
