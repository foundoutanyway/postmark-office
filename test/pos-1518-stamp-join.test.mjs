// pos-1518-stamp-join.test.mjs — THE JOIN OF POS-1214 AND POS-1309 IN src/stamp-lines.mjs (POS-1518).
//
// Week 50's POS-1214 and week 52's POS-1309 each changed the same two stamp writers, and POS-1518's
// restoration joins them:
//   · stampedCommit: POS-1309 wraps the transaction so a landed commit the store did not record is B
//     (landedNotRecorded); POS-1214 loads UAT's key plan "UAT only, loaded before the transaction; null in
//     production" and hands it, with the caller's env, to both of its syncs;
//   · landPlannedVia: POS-1309 makes its post-push sync's failure B; POS-1214 hands that sync the plan's key plan.
//
// LAW (Wright, 2026-11-24 on POS-1213, as test/stamp-trust.test.mjs quotes it): "the copied prefix verifies with
// prod's public key up to its trusted seal, then UAT's key only after it", and "Explicitly requested but unusable
// UAT trust fails closed". POS-1309's half (B) is held by test/stamp-path-writers.test.mjs § THE ONE WINDOW, on
// these same two writers; this file holds POS-1214's half THROUGH the writers, which nothing else does.
//
// What each case falsifies (each red on the side held to week 52, where the writer's syncs read process.env and
// no key plan):
//   · stampedCommit with the trust in the CALLER's env lands a UAT-signed suffix, and the store holds every line;
//     its control: the same call with no trust refuses at the first UAT line, nothing recorded, nothing pushed;
//   · landPlannedVia, whose push loses a race to a UAT-signed line, records that line under the plan's key plan
//     and answers the commit (never B); its control: a plan made with no trust answers B for the same race.
//
// Every key is invented here. Nothing reads a deployment's keys.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_STORE, startStore } from "./helpers/embedded-store.mjs";
import { PIN_ROOT } from "../src/town-tool.mjs";
import { UAT_TRUST_ENV } from "../src/stamp-trust.mjs";
import { LANDED_UNRECORDED, landPlannedVia, planStampedCommit, stampedCommit, syncStampLinesVia } from "../src/stamp-lines.mjs";
import { pinRootNow, pinTown, stageTownTools } from "./helpers/pinned-town.mjs";

const tmp = tempDir("pos-1518-stamp-join-");
const ENGINE = await import(pathToFileURL(join(pinRootNow(), "tools", "stamp-mint.mjs")).href);
const SHIPPED = await import(pathToFileURL(join(PIN_ROOT, "tools", "stamp-verify.mjs")).href);
const noHandoff = typeof SHIPPED.stampKeyPlan === "function" ? false
  : "the office's own pins (src/town-pins) carry no stampKeyPlan: they predate POS-1213's handoff";
const LEDGER = join("WHITE_PAGES", "stamp-ledger.md");

const keyPair = () => {
  const k = generateKeyPairSync("ed25519");
  return { pub: k.publicKey.export({ type: "spki", format: "pem" }), priv: k.privateKey.export({ type: "pkcs8", format: "pem" }) };
};
const BASE = keyPair(), UAT = keyPair();
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const CANON = (i) => (i === 0 ? "- 2026-06-12 · rules: stamps-v1" : `- 2026-06-${String(12 + (i % 15)).padStart(2, "0")} · MINT → ada · 1 · for: letter-${i} (sent)`);

let n = 0;
/** A pushed town whose ledger has `count` lines, the first `k` signed by BASE and the rest by UAT; tools/stamp-pubkey.pem is BASE's. */
function mixedTown(count, k) {
  const town = join(tmp, `town-${++n}`);
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  mkdirSync(join(town, "tools"), { recursive: true });
  const canonicals = Array.from({ length: count }, (_, i) => CANON(i));
  const seals = ENGINE.sealChain(canonicals);
  const sigs = seals.map((s, i) => ENGINE.signSeal(s, (i < k ? BASE : UAT).priv));
  writeFileSync(join(town, LEDGER), `# the stamp ledger\n\n${canonicals.map((c, i) => `${c} · sig: ${sigs[i]}`).join("\n")}\n`);
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), BASE.pub);
  git(town, "init", "-q", "-b", "main"); git(town, "config", "core.autocrlf", "false");
  git(town, "add", "-A"); git(town, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "seed");
  const origin = `${town}.git`;
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  git(town, "remote", "add", "origin", origin); git(town, "push", "-q", "-u", "origin", "main");
  stageTownTools(town, PIN_ROOT, ["stamp-verify.mjs"]); // the town's handoff rule, excluded from the pen's view
  return { town, origin, afterSeal: seals[k - 1], count };
}
/** A trust file outside every town. */
const trustEnv = (afterSeal) => {
  const dir = join(tmp, `trust-${++n}`); mkdirSync(dir, { recursive: true });
  const p = join(dir, "stamp-trust.json");
  writeFileSync(p, JSON.stringify({ pubkeyPem: UAT.pub, afterSeal }));
  return { [UAT_TRUST_ENV]: p };
};

let store, office;
const held = async () => Number((await office.query("SELECT count(*) n FROM stamp_lines")).rows[0].n);
let owner;
const ownerDelete = () => owner.query("DELETE FROM stamp_lines");
before(async () => {
  if (noHandoff) return;
  store = await startStore({ db: "pos_1518_stamp_join" }).catch((e) => ({ failed: e }));
  if (store.failed) return;
  office = await store.connect("office_api");
  owner = await store.connect("world2_owner");
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), TOWN_PUSH: "1",
    BOT_NAME: "postmark-office[bot]", BOT_EMAIL: "office@postmark.invalid" });
  delete process.env.STAMP_LINES;
  delete process.env[UAT_TRUST_ENV];
});
after(async () => {
  for (const c of [office, owner]) if (c) await c.end().catch(() => {});
  if (store?.stop) await store.stop();
  rmSync(tmp, { recursive: true, force: true });
});
const ready = (t) => {
  if (noHandoff) { t.skip(noHandoff); return false; }
  if (store?.failed) assert.fail(`${NO_STORE}: ${store.failed.message}`);
  assert.equal(process.env[UAT_TRUST_ENV], undefined, "the trust is never in this process's own env: only the caller's");
  return true;
};
/** Runs `fn` with this process's loader reading `town`'s own pins (its fixture key and the handoff rule). */
async function withPins(town, fn) {
  const before = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinTown(town);
  try { return await fn(); } finally { if (before === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = before; }
}
const STORE_ON = (extra = {}) => ({ ...process.env, STAMP_LINES: "store", ...extra });

test("POS-1518 · stampedCommit takes UAT's trust from its CALLER's env: a UAT-signed suffix lands and the store holds every line", async (t) => {
  if (!ready(t)) return;
  await ownerDelete();
  const m = mixedTown(4, 3);
  ENGINE.appendSigned(m.town, [CANON(4)], UAT.priv); // a new line, past the trusted seal, signed by UAT
  await withPins(m.town, async () => {
    const commit = await stampedCommit(m.town, [join(m.town, LEDGER)], "test: a UAT-signed line", { env: STORE_ON(trustEnv(m.afterSeal)), engine: ENGINE });
    assert.match(String(commit), /^[0-9a-f]{40}$/, "the writer answers its commit");
    assert.equal(git(m.origin, "rev-parse", "main").trim(), commit, "and that commit is the town's main");
  });
  assert.equal(await held(), 5, "LAW: \"then UAT's key only after it\": the store holds the BASE prefix and both UAT lines");
});

test("POS-1518 · control: stampedCommit with NO trust refuses the same UAT suffix at its first UAT line: nothing recorded, nothing pushed", async (t) => {
  if (!ready(t)) return;
  await ownerDelete();
  const m = mixedTown(4, 3);
  ENGINE.appendSigned(m.town, [CANON(4)], UAT.priv);
  const before = git(m.origin, "rev-parse", "main").trim();
  await withPins(m.town, async () => {
    await assert.rejects(stampedCommit(m.town, [join(m.town, LEDGER)], "test: refused", { env: STORE_ON(), engine: ENGINE }),
      /line 4: its signature does not verify over its seal/);
  });
  assert.equal(await held(), 0, "nothing recorded");
  assert.equal(git(m.origin, "rev-parse", "main").trim(), before, "nothing pushed");
});

/** Catches the store up to the town under `env`, plans a commit of a non-ledger file, lets another writer push a UAT-signed line first, then lands the plan. */
async function raceTheLanding(m, env) {
  await office.query("BEGIN");
  try { await syncStampLinesVia(office, m.town, { engine: ENGINE, env: STORE_ON(trustEnv(m.afterSeal)) }); await office.query("COMMIT"); }
  catch (e) { await office.query("ROLLBACK"); throw e; }
  const plan = await planStampedCommit(m.town, { env, engine: ENGINE });
  assert.deepEqual(plan.rows, [], "the store is caught up: the planned commit carries no ledger line of its own");
  // another writer wins the push with one UAT-signed line
  const other = join(tmp, `other-${++n}`);
  execFileSync("git", ["clone", "-q", m.origin, other]);
  git(other, "config", "core.autocrlf", "false");
  ENGINE.appendSigned(other, [CANON(m.count)], UAT.priv);
  git(other, "add", LEDGER.split("\\").join("/")); git(other, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a UAT line, first");
  git(other, "push", "-q", "origin", "main");
  const raced = git(other, "rev-parse", "HEAD").trim();
  writeFileSync(join(m.town, "notes.md"), "a non-ledger change\n");
  await office.query("BEGIN");
  try {
    const r = await landPlannedVia(office, m.town, plan, [join(m.town, "notes.md")], "test: a planned note", { env });
    await office.query("COMMIT");
    return { r, raced };
  } catch (e) { await office.query("ROLLBACK"); throw e; }
}

test("POS-1518 · landPlannedVia's push loses a race to a UAT-signed line: the post-push sync records it under the PLAN's key plan, and the answer is the commit, never B", async (t) => {
  if (!ready(t)) return;
  await ownerDelete();
  const m = mixedTown(4, 3);
  await withPins(m.town, async () => {
    const env = STORE_ON(trustEnv(m.afterSeal));
    const { r, raced } = await raceTheLanding(m, env);
    assert.equal(r.unrecorded, undefined, "never B on a race the plan's own key plan can read");
    assert.match(String(r.commit), /^[0-9a-f]{40}$/, "the landing answers its commit");
    assert.equal(git(m.town, "rev-parse", `${r.commit}^`).trim(), raced, "the commit was rebased onto the race's winner");
  });
  assert.equal(await held(), 5, "LAW: \"then UAT's key only after it\": the race's UAT line is recorded with the four before it");
});

test("POS-1518 · control: a plan made with NO trust, in the same race, cannot read the UAT line, and says B (landed, not recorded)", async (t) => {
  if (!ready(t)) return;
  await ownerDelete();
  const m = mixedTown(4, 3);
  await withPins(m.town, async () => {
    await assert.rejects(raceTheLanding(m, STORE_ON()), (e) => e?.pen === LANDED_UNRECORDED);
  });
  assert.equal(await held(), 4, "the race's line is not recorded");
});
