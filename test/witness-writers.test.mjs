// witness-writers.test.mjs — every witness writer reads the town roll, not only the door's say (POS-1561).
//
// POS-1549 carried the door's trusted roll down the ordinary say to its stamp. Every other writer reaches the
// same stamp (world.mjs § witnessStampAt) handed no roll at all: a creature's call (sayForCall) and a creature's
// act, the marks and the spark plan, stance, holding, units and kinds (their injected `stamp`), the walk, every
// landing, the encounters, the arrival tick and the flee sweep. Their roster was walks and ground with an empty
// roll. Jetto, 12 December 2026: "creature-call speech and the other witness writers, roll-only residents at the
// Origin included. Forward-only, on the fix road."
//
// The fix is one read at that seam: a writer handed no roll reads the store's roll as this process last loaded it
// (town-index-store.mjs § storeRollHandles), the producer the doors' townRoll already reads. A separate process
// loads it before its write (deploy/event-sparks-pass.mjs, tools/town-signpost-amend.mjs).
//
// THE WORLD. Invented, with the engine's own where-is laid over it (as witness-roll-carriage.test.mjs does): mira
// and rook are on the store's roll only, so the engine stands them at the Origin (#2900); finn holds ground 20 m
// from it and has never walked. Both must be witnesses of an act at the Origin. THE ROLL is loaded from a real
// store (test/helpers/embedded-store.mjs) through refreshStoreRoll, never handed in; the record is the in-memory pen.
//
//   node --test test/witness-writers.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { fixtureWorldCloneWithEngine, fixtureWorldDb, mainShaOf, scratchDir } from "./dynamic-fixture.mjs";
import { NO_WORLD_DB, publishWorld } from "./helpers/world-rows.mjs";
import { installActsPen, uninstallActsPen, RECORD_ON } from "./acts-pen-stub.mjs";
import { fixtureTown, putValues } from "./fixture.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
// the child's preload prints this line (helpers/witness-writers-fixture.mjs § HELD); imported only by the child, never here
const HELD = "witness-writers: roll held";
import { ORIGIN } from "../src/groundless.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const DECLARED = process.env.WORLD_CLONE_SOURCE ?? join(OFFICE, "world-clone");
const ENGINE = ["where-is.mjs", "mark-kind.mjs", "class-properties.mjs", "claim-instant.mjs", "walk.mjs", "geometry.mjs", "walker-roster.mjs"];
const SKIP = ENGINE.every((f) => existsSync(join(DECLARED, "tools", f))) ? false : `no declared world clone with the engine's where-is at ${DECLARED}`;

const scratch = scratchDir("witness-writers");
const FRAME = "the-town/let-there-be-light";
const FINN_GROUND = { x: 20, y: 0 };
const MARKS = [
  { id: FRAME, by: "the-town", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 100000, h: 100000 }, body: "let there be light" },
  { id: "finn/the-near-parcel", by: "finn", household: "finn", kind: "parcel", tier: "market", at: FINN_GROUND, extent: { w: 25, h: 25 }, body: "the ground beside the Origin" },
];
const PARCELS = [{ id: "finn/the-near-parcel", household: "finn", at: FINN_GROUND, extent: { w: 25, h: 25 } }];
const repo = fixtureWorldCloneWithEngine({ label: "witness-writers", marks: MARKS, parcels: PARCELS, departures: [] });
if (!SKIP) {
  for (const f of ENGINE) copyFileSync(join(DECLARED, "tools", f), join(repo, "tools", f));
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("add", "-A");
  git("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "the engine's where-is, from the declared clone");
}
const sweep = (d) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* litter */ } };

// THE STORE'S ROLL: the fixture town's residents and the two roll-only ones. finn is on no roll: his ground places him.
const ON_ROLL = ["mira", "rook", "wren", "tamsin"];
const s = await startStore({ db: "pos1561_witness_writers" });
const town = fixtureTown();
for (const h of ON_ROLL) putValues(town, "residents", [h, JSON.stringify({ handle: h, address: { data: { joined: "2026-12-01" } } })]);
{ const w = await s.connect("law_ingester"); try { await seedTownIndex(w, town); } finally { await w.end(); } }
const STORE_ENV = { WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") };

const keyOf = (handle) => ({ household: `hh:${handle}`, handles: new Set([handle]) });
const ENV = { WORLD_CLONE: repo, WORLD_STORE_DB: NO_WORLD_DB, WORLD_DYNAMIC_DB: join(scratch, "dynamic.db"), VOICES_LOG: join(scratch, "voices.jsonl"),
  WORLD_POSITIONS: "1", WORLD_PRESENCE: "1", W2_PEN: "say" };
const saved = Object.fromEntries([...Object.keys(ENV), ...Object.keys(RECORD_ON)].map((k) => [k, process.env[k]]));

let world, store;
before(async () => {
  Object.assign(process.env, ENV);
  const dbPath = join(scratch, "world.db");
  fixtureWorldDb(dbPath, { sha: mainShaOf(repo), departures: [] });
  // the store's sound class made ambient, as witness-roll-carriage.test.mjs does, so a say at the Origin is afforded
  const db = new DatabaseSync(dbPath);
  try {
    db.prepare("INSERT OR REPLACE INTO nodes VALUES (?,?,?,?,?,?,?,?,?,?)").run(
      "the-town/sound", "mark", "sited", "constitution", "the-town", -930, -780, 50, 40,
      JSON.stringify({ slug: "sound", body: "A voice carries sixty metres and is heard for five minutes.",
        path: "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/sound/mark.md",
        class: "sound", class_version: 1, extends: "emission", ambient: true, dials: { radius_m: 60, hearing_ttl_min: 5, flood_cap: 20 },
        implements: [], actions: [{ action: "say", residue: "the-town/sound" }] }));
  } finally { db.close(); }
  publishWorld(dbPath);
  store = await import("../src/town-index-store.mjs");
  world = await import("../src/world.mjs");
  // THE OFFICE'S OWN LOAD, as its boot tick and poll make it (server.mjs § storeTick): from the store, into the producer
  Object.assign(process.env, STORE_ENV);
  await store.refreshStoreRoll();
  // then the record is the in-memory pen; the roll stays what the producer loaded
  Object.assign(process.env, RECORD_ON);
});
after(async () => {
  uninstallActsPen();
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await s.stop();
  sweep(scratch); sweep(repo);
});

const handlesOf = (witnesses) => {
  assert.equal(witnesses.source, "presence", `an unread stamp cannot answer who was there: ${JSON.stringify(witnesses)}`);
  return witnesses.list.map((w) => w.handle);
};
const bothWitness = (witnesses, writer) => {
  const named = handlesOf(witnesses);
  assert.ok(named.includes("mira"), `${writer}: mira, on the store's roll only and at the Origin, is no witness (POS-1561): ${JSON.stringify(witnesses)}`);
  assert.ok(named.includes("finn"), `${writer}: finn, on his own ground 20 m off and never walked, is no witness: ${JSON.stringify(witnesses)}`);
  return named;
};

test("the producer holds the store's roll, loaded the office's way: the roll-only residents, and not finn, whose ground places him", { skip: SKIP }, () => {
  const roll = store.storeRollHandles();
  assert.ok(Array.isArray(roll), "the producer was never loaded");
  for (const h of ON_ROLL) assert.ok(roll.includes(h), `${h} is on the store's roll`);
  assert.ok(!roll.includes("finn"));
});

test("THE SEAM: a stamp handed no roll reads the producer's — the roll-only resident at the Origin and the never-walked one on his ground are both witnesses", { skip: SKIP }, async () => {
  const { witnesses } = await world.witnessStampAt("rook", { ...ORIGIN });
  const named = bothWitness(witnesses, "witnessStampAt");
  assert.ok(!named.includes("rook"), "the actor is not their own witness");
});

test("a carried roll still wins over the producer: a door's trusted roll is the one the stamp reads (the control that the producer is the cause)", { skip: SKIP }, async () => {
  const { witnesses } = await world.witnessStampAt("rook", { ...ORIGIN }, null, { roll: ["rook"] });
  const named = handlesOf(witnesses);
  assert.ok(!named.includes("mira"), `a carried roll without mira still named her: ${JSON.stringify(witnesses)}`);
  assert.ok(named.includes("finn"), "the ground half needs no roll");
});

test("a carried roll that is genuinely empty is a roll: a presence stamp, the ground half in it and no roll-only resident", { skip: SKIP }, async () => {
  const { witnesses } = await world.witnessStampAt("rook", { ...ORIGIN }, null, { roll: [] });
  const named = handlesOf(witnesses);
  assert.ok(!named.includes("mira"), JSON.stringify(witnesses));
  assert.ok(named.includes("finn"), "the ground half needs no roll");
});

// A SUCCESSFUL REFRESH ONLY. That a refused refresh keeps the last good load is the producer's own source
// (town-index-store.mjs § refreshStoreRoll: `_rollHandles` is assigned only when the answer is not refused), not this test:
// in-process, the store's pool is already open, so pointing the env at a dead store does not make a refresh refuse (the
// accepted review of f21ab669). A first load the store refuses is the fresh-process test below.
test("a later refresh keeps the roll loaded, and the stamp still reads it", { skip: SKIP }, async () => {
  const after = await store.refreshStoreRoll();
  assert.ok(Array.isArray(after) && after.includes("mira"), `the refresh dropped the roll: ${JSON.stringify(after)}`);
  bothWitness((await world.witnessStampAt("rook", { ...ORIGIN })).witnesses, "witnessStampAt after a later refresh");
});

test("witnessStamp, the standpoint form (marks, spark plans, stance, holding, units, kinds, creature acts, encounters): the same two witnesses", { skip: SKIP }, async () => {
  const { at, witnesses } = await world.witnessStamp("rook");
  assert.notEqual(at.unplaced, true, `rook on the roll stands at the Origin: ${JSON.stringify(at)}`);
  bothWitness(witnesses, "witnessStamp");
});

test("a creature's call (sayForCall): its words are stamped with the roll-only and the never-walked witnesses, read back from the record", { skip: SKIP }, async () => {
  const pen = installActsPen();
  const r = await world.sayForCall({ text: "fixture call", handle: "wren" }, keyOf("wren"));
  assert.ok(!r?.error, `the call's words were refused: ${JSON.stringify(r)}`);
  const says = pen.rows().filter((a) => a.action === "say");
  assert.equal(says.length, 1, "the call wrote one say to the record");
  const witnesses = typeof says[0].witnesses === "string" ? JSON.parse(says[0].witnesses) : says[0].witnesses;
  const named = bothWitness(witnesses, "sayForCall");
  assert.ok(!named.includes("wren"));
});

// ── the separate processes: each loads the producer itself, before its write ──────────────────────────────────

const PRELOAD = join(OFFICE, "test", "helpers", "witness-writers-fixture.mjs");
const rollHeldBy = (args, env) => {
  const r = spawnSync(process.execPath, ["--import", PRELOAD, ...args], { cwd: OFFICE, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, ...ENV, ...env } });
  const line = String(r.stderr).split("\n").find((l) => l.startsWith(HELD));
  assert.ok(line, `the process printed no roll (status ${r.status}): ${r.stderr}\n${r.stdout}`);
  return { roll: JSON.parse(line.slice(HELD.length + 1)), status: r.status, out: `${r.stdout}\n${r.stderr}` };
};

test("the event-sparks pass, its own process, loads the store's roll before any completion's write", { skip: SKIP }, async () => {
  const dir = join(scratch, "town");
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "# stamps\n");
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q"); git("add", "-A"); git("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "a clean ledger");
  const key = join(scratch, "stamp-key.pem");
  writeFileSync(key, "not read past the ledger's verdict\n");
  // one staked event, due: the completion meets the red verdict and signs nothing (exit 4), after the pass has loaded the roll
  const owner = await s.connect("world2_owner");
  try {
    await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
      VALUES ('mira/a-supper', 'event', 'A supper', '', 'mira', 'hh:mira', NULL, 0, 0, $1, $2, 'announced', $3, 0, 1, 1)`,
      [new Date(Date.now() - 7_200_000), new Date(Date.now() - 3_600_000), JSON.stringify({ doors_open: new Date(Date.now() - 7_200_000).toISOString(), stake: { n: 20, by: "mira" } })]);
  } finally { await owner.end(); }
  const pass = (env) => rollHeldBy([join(OFFICE, "deploy", "event-sparks-pass.mjs"), "--town", dir, "--key", key, "--world", repo, "--verified-head", "red"], env);
  const held = pass(STORE_ENV);
  assert.equal(held.status, 4, `the due event met the red verdict: ${held.out}`);
  assert.ok(Array.isArray(held.roll) && held.roll.includes("mira"), `the pass's process held no roll with mira: ${JSON.stringify(held.roll)}`);
});

test("the signpost tool, its own process, loads the store's roll first; a store that refuses leaves it unloaded, never an invented town", { skip: SKIP }, () => {
  const tool = [join(OFFICE, "tools", "town-signpost-amend.mjs"), "--dry-run"];
  const loaded = rollHeldBy(tool, STORE_ENV);
  assert.ok(Array.isArray(loaded.roll) && loaded.roll.includes("mira"), `the tool's process held no roll with mira: ${JSON.stringify(loaded.roll)}\n${loaded.out}`);
  const refused = rollHeldBy(tool, { WORLD2_PG: "1", WORLD2_PG_URL: "postgres://office_api:x@127.0.0.1:9/none" });
  assert.equal(refused.roll, null, "a refused first load is no roll at all, never an empty one");
});

test("A FIRST LOAD THE STORE REFUSES, in a fresh process: the stamp is unread with the reason and keeps the actor's place, never a presence stamp that reads as complete", { skip: SKIP }, () => {
  const probe = `
    const store = await import(${JSON.stringify(join(OFFICE, "src", "town-index-store.mjs"))});
    const world = await import(${JSON.stringify(join(OFFICE, "src", "world.mjs"))});
    const loaded = await store.refreshStoreRoll();
    const stamp = await world.witnessStampAt("rook", { x: 0, y: 0 });
    process.stdout.write(JSON.stringify({ loaded, stamp }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", probe], { cwd: OFFICE, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, ...ENV, WORLD2_PG: "1", WORLD2_PG_URL: "postgres://office_api:x@127.0.0.1:9/none" } });
  assert.equal(r.status, 0, r.stderr);
  const { loaded, stamp } = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  assert.equal(loaded, null, "the first load was refused");
  assert.deepEqual(stamp.witnesses, { source: "unread", reason: "town-roll-not-loaded", list: [] },
    `an unloaded roll published a presence stamp that leaves the roll's residents out: ${JSON.stringify(stamp)}`);
  assert.ok(stamp.at && stamp.at.unplaced !== true && stamp.at.anchor != null, `the act lost its own place: ${JSON.stringify(stamp.at)}`);
});
