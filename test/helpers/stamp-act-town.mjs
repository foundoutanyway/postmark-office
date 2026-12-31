// stamp-act-town.mjs — one stamp act through its own exec, against a remote that stops answering at its push (POS-2046).
// For test/stamp-acts-confirmed-push.test.mjs and test/stamp-acts-unconfirmed.test.mjs.
//
// The town is the monthly close's fixture: the town's own tools, pinned; a signed ledger under a throwaway key; invented residents;
// STAMP_LINES=store on a real Postgres.

import { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./temp-dir.mjs";
import { NO_STORE, startStore } from "./embedded-store.mjs";
import { loseAnswers } from "./lost-answer.mjs";
import { git, makeTown } from "./month-close-town.mjs";
import { syncStampLinesVia } from "../../src/stamp-lines.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = join(ROOT, "town-clone");
const skip = existsSync(join(SOURCE, "tools", "stamp-mint.mjs")) ? false : "no town-clone beside the office: the town's engine signs the fixtures";
const LEDGER = "WHITE_PAGES/stamp-ledger.md";
export const DAY = "2026-11-10";
const fwd = (p) => p.replace(/\\/g, "/");
const commitAll = (dir, words) => { git(dir, "add", "-A"); git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", words); git(dir, "push", "-q"); };

/** The file's store and its clean-up; answers `act(t, { exec, payload, line, arrange, answer })`. `answer`: "confirmed" or "lost". */
export function stampActs(db) {
  const tmp = tempDir(`${db.replaceAll("_", "-")}-`);
  const pinsWas = process.env.TOWN_PINS_DIR;
  let store, office, owner;
  before(async () => {
    if (skip) return;
    store = await startStore({ db }).catch((e) => ({ failed: e }));
    if (store.failed) return;
    office = await store.connect("office_api"); owner = await store.connect("world2_owner");
  });
  after(async () => {
    for (const c of [office, owner]) if (c) await c.end().catch(() => {});
    if (store?.stop) await store.stop();
    if (pinsWas === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pinsWas;
    try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ }
  });
  const sync = async (town) => { await office.query("BEGIN"); await syncStampLinesVia(office, town.dir, { engine: town.M }); await office.query("COMMIT"); };
  return async function act(t, { exec, payload, line, arrange = null, answer }) {
    if (skip) { t.skip(skip); return null; }
    if (store?.failed) assert.fail(`${NO_STORE}: ${store.failed.message}`);
    const town = await makeTown({ tmp, townSource: SOURCE }); // names the fixture's own pins in TOWN_PINS_DIR
    const env = { ...process.env, TOWN_CLONE: town.dir, STAMP_KEY: town.keyFile, TOWN_PUSH: "1", STAMP_LINES: "store", TOWN_LOCK: join(tmp, "town.lock"),
      WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid" };
    const run = (e, p) => {
      const r = spawnSync(process.execPath, [join(ROOT, "src", e), JSON.stringify(p)], { encoding: "utf8", env, timeout: 120_000 });
      let said = null; try { said = JSON.parse(r.stdout.trim().split("\n").at(-1)); } catch { /* a trip prints no answer */ }
      return { status: r.status, answer: said, stderr: r.stderr };
    };
    await owner.query("DELETE FROM stamp_lines"); // the store holds this town's chain and no other's
    if (arrange) await arrange(town, run, { store });
    await owner.query("DELETE FROM stamp_lines");
    await sync(town);
    // from this push on, nothing can be fetched
    const gone = `${town.dir}-gone`, side = `${town.dir}-side`; mkdirSync(side);
    const upload = join(side, "upload-pack.sh");
    writeFileSync(upload, `#!/bin/sh\n[ -e "${fwd(gone)}" ] && exit 1\nexec git upload-pack "$@"\n`, { mode: 0o755 });
    git(town.dir, "config", "remote.origin.uploadpack", `sh '${fwd(upload)}'`);
    if (answer === "lost") loseAnswers(town.dir, side, { then: gone });
    else writeFileSync(join(town.origin, "hooks", "post-receive"), `#!/bin/sh\ncat >/dev/null\n: > "${fwd(gone)}"\n`, { mode: 0o755 });
    const lines = () => git(town.origin, "show", `main:${LEDGER}`).split("\n").filter((l) => l.includes(line)).length;
    const kept = async () => (await office.query("SELECT canonical FROM stamp_lines")).rows.filter((x) => x.canonical.includes(line)).length;
    const before = lines();
    const started = Date.now();
    const r = run(exec, payload);
    assert.ok(existsSync(gone), `control: the push reached the remote, and no fetch works after it: ${r.stderr.slice(-600)}`);
    assert.equal(lines(), before + 1, "control: the act's line is on the town's main");
    return { ...r, town, office, started, tip: git(town.origin, "rev-parse", "main").trim(), recorded: (await kept()) - before,
      dirt: git(town.dir, "status", "--porcelain", "--untracked-files=no").trim(),
      answerAgain: async () => { rmSync(gone, { force: true }); git(town.dir, "config", "--unset-all", "remote.origin.receivepack"); git(town.dir, "pull", "-q", "--rebase"); await sync(town); } };
  };
}

// ── the acts, each through its own exec ─────────────────────────────────────
const TOPIC = "the-lantern-vote";
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const hosting = (title) => ({ mode: "post", handle: "wright", door: "town", date: DAY, input: { title, body: "An invented evening.", place: { at: { x: 3, y: 3 } }, starts: inHours(24), ends: inHours(26) } });
export const ACTS = {
  vote: { exec: "stake-exec.mjs", line: `bo → stake:${TOPIC}/lumen`, payload: { handle: "bo", topic: TOPIC, candidate: "lumen", n: 2, via: "api", date: DAY, residents: ["bo"] },
    arrange: async (town, _run, { store }) => {
      writeFileSync(join(town.dir, "WHITE_PAGES", `ballot-${TOPIC}.json`), JSON.stringify({ topic: TOPIC, title: "A vote", status: "staking",
        cap_per_household_per_candidate: 20, candidates: ["lumen", "vela"], notes: [] }, null, 2));
      commitAll(town.dir, "the ballot");
      const was = { ...process.env }; Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });
      try { await (await import("../../src/ballots-store.mjs")).ingestBallotFiles(town.dir, { hand: "keemin" }); }
      finally { for (const k of ["WORLD2_PG", "WORLD2_PG_URL"]) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; }
    } },
  pot: { exec: "pot-stake-exec.mjs", line: "bo → stake:pot/keeping-ec2 · 3", payload: { handle: "bo", pot: "keeping-ec2", n: 3, via: "api", date: DAY } },
  gift: { exec: "gift-exec.mjs", line: "gift:a-lantern", payload: { handle: "ana", amount: 3, slug: "a-lantern", by: "wright", date: DAY } },
  room: { exec: "parcel-room-exec.mjs", line: "wright → BURN · 50 · for: parcel:2/hh:the-elm", payload: { handle: "wright", date: DAY, via: "api" },
    arrange: (town) => {
      writeFileSync(join(town.dir, "tools", "households.json"), JSON.stringify({ households: { "the-elm": { accounts: [{ login: "elm-gh", id: 103 }], residents: ["wright"], since: "2026-11-02" } } }));
      writeFileSync(join(town.dir, "tools", "github-ids.json"), JSON.stringify({ wright: { login: "elm-gh", id: 103 } }));
      commitAll(town.dir, "a household declared late");
    } },
  mark: { exec: "world-stake-exec.mjs", line: "bo → stake:world-mark/bo/lamp", payload: { verb: "stake", handle: "bo", mark: "bo/lamp", n: 1, via: "api", date: DAY } },
  markBack: { exec: "world-stake-exec.mjs", line: "stake:world-mark/bo/lamp → bo", payload: { verb: "unstake", handle: "bo", mark: "bo/lamp", n: 1, date: DAY },
    arrange: (town, run) => { const r = run("world-stake-exec.mjs", ACTS.mark.payload); assert.equal(r.answer?.applied, 1, r.stderr); } },
  post: { exec: "post-stake-exec.mjs", line: "bo → stake:post/ana/an-idea", payload: { verb: "stake", handle: "bo", post: "ana/an-idea", n: 1, date: DAY } },
  postBack: { exec: "post-stake-exec.mjs", line: "stake:post/ana/an-idea → bo", payload: { verb: "unstake", handle: "bo", post: "ana/an-idea", n: 1, date: DAY },
    arrange: (town, run) => { const r = run("post-stake-exec.mjs", ACTS.post.payload); assert.equal(r.answer?.applied, 1, r.stderr); } },
  host: { exec: "event-sparks.mjs", line: "wright → stake:post/wright/an-evening", payload: { ...hosting("An evening"), handle: "wright" } },
  cancel: { exec: "event-sparks.mjs", line: "stake:post/wright/a-cancelled-evening → wright", payload: { mode: "cancel", handle: "wright", id: "wright/a-cancelled-evening", door: "town", date: DAY },
    arrange: (town, run) => { const r = run("event-sparks.mjs", hosting("A cancelled evening")); assert.ok(r.answer && !r.answer.error, `${JSON.stringify(r.answer)} ${r.stderr}`); } },
  payment: { exec: "fund-exec.mjs", line: "ref: t-lantern", payload: { pot: "darko-fund", usd: 5, from: "dee", ref: "t-lantern", date: DAY, rail: "stripe", via: "a test" } },
};
