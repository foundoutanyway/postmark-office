// witness-roll-carriage.test.mjs — the town roll reaches a say's witness stamp (POS-1549).
//
// The ordinary roster is a union of three (src/positions.mjs § positionRoster):
// residents with a walk on record, households holding ground, and the town
// roll, whose residents have neither and stand at the Origin (§ everyonePlaced,
// #2900). Jetto's ruling on POS-1549 (12 December 2026): "Future witness stamps
// use the same placed-presence inputs as ordinary presence, and
// already-published stamps stay as they are." The parcel half is
// test/presence-union.test.mjs; this file is the roll's, through the real
// carriage: the door's trusted roll (the MCP door's `ctx.roll`) into
// `world_say`, through `voices.say` and the flipped pen to the stamp, and the
// act read back from the record. Nothing on the roster is mocked; only the
// record is the in-memory pen.
//
//   node --test test/witness-roll-carriage.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { fixtureWorldCloneWithEngine, fixtureWorldDb, mainShaOf, scratchDir } from "./dynamic-fixture.mjs";
import { NO_WORLD_DB, publishWorld } from "./helpers/world-rows.mjs";
import { DatabaseSync } from "node:sqlite";
import { installActsPen, uninstallActsPen, RECORD_ON } from "./acts-pen-stub.mjs";
import { ORIGIN } from "../src/groundless.mjs";

// THE ENGINE'S OWN PLACEMENT. The fixture's miniature engine (dynamic-fixture.mjs § WHERE_IS_MJS) places a
// resident by walk or ground and nowhere else: it has no default for the groundless, so a roll-only resident is
// never placed there. The real engine places them (where-is.mjs § porchOf, the Origin since 2026-10-21), and a test
// must not fake the other repo's verb. So the real `where-is.mjs` and its import closure are laid over the fixture
// world from the declared world clone (test/clone-pins.json), and the test skips by name where there is none.
const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const DECLARED = process.env.WORLD_CLONE_SOURCE ?? join(OFFICE, "world-clone");
const ENGINE = ["where-is.mjs", "mark-kind.mjs", "class-properties.mjs", "claim-instant.mjs", "walk.mjs", "geometry.mjs", "walker-roster.mjs"];
const SKIP = ENGINE.every((f) => existsSync(join(DECLARED, "tools", f))) ? false : `no declared world clone with the engine's where-is at ${DECLARED}`;

const scratch = scratchDir("witness-roll");
// One world, no walks and no ground: the speakers and mira are all on the roll only, so all stand at the Origin.
const FRAME = "the-town/let-there-be-light";
const MARKS = [{ id: FRAME, by: "the-town", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 100000, h: 100000 }, body: "let there be light" }];
const repo = fixtureWorldCloneWithEngine({ label: "witness-roll", marks: MARKS, parcels: [], departures: [] });
if (!SKIP) {
  for (const f of ENGINE) copyFileSync(join(DECLARED, "tools", f), join(repo, "tools", f));
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("add", "-A");
  git("-c", "user.name=f", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "the engine's where-is, from the declared clone");
}
const sweep = (d) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* litter */ } };

// a say is one voice every 15 seconds, so each say here has its own speaker
const ROLL = ["mira", "rook", "wren", "tamsin", "ivo"];
const keyOf = (handle) => ({ household: `hh:${handle}`, handles: new Set([handle]) });
const ENV = { WORLD_CLONE: repo, WORLD_STORE_DB: NO_WORLD_DB, WORLD_DYNAMIC_DB: join(scratch, "dynamic.db"), VOICES_LOG: join(scratch, "voices.jsonl"),
  WORLD_POSITIONS: "1", WORLD_PRESENCE: "1", W2_PEN: "say", ...RECORD_ON };
const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));

let world, pen;
before(async () => {
  Object.assign(process.env, ENV);
  const dbPath = join(scratch, "world.db");
  fixtureWorldDb(dbPath, { sha: mainShaOf(repo), departures: [] });
  // THE APEX'S SAY IS AFFORDED WORLD-WIDE, as on main: the store's sound class made ambient (world-apex.test.mjs's
  // own sound mark), so a say at the Origin reaches the apex's dispatch rather than bouncing as afforded nowhere.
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
  world = await import("../src/world.mjs");
});
after(() => {
  uninstallActsPen();
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  sweep(scratch); sweep(repo);
});

/** The say's act as the record holds it, and its witnesses' handles: through the flat world_say, or the apex verb. */
const sayThroughTheDoor = async (speaker, ctx, { apex = false, nonce = null } = {}) => {
  pen = installActsPen();
  const r = apex
    ? await (await import("../src/world-apex.mjs")).worldApex({ do: "say", args: { text: "fixture hello" }, handle: speaker }, keyOf(speaker), ctx)
    : await world.callWorldTool("world_say", { text: "fixture hello", handle: speaker, ...(nonce ? { nonce } : {}) }, keyOf(speaker), ctx);
  assert.ok(!r?.error, `the say was refused: ${JSON.stringify(r)}`);
  const says = pen.rows().filter((a) => a.action === "say");
  assert.equal(says.length, 1, "the door wrote one say to the record");
  const { witnesses } = says[0]; // the act's own column, as insertAct writes it
  lastSay = says[0];
  return typeof witnesses === "string" ? JSON.parse(witnesses) : witnesses;
};
let lastSay = null; // the say's whole row, for its own `at` columns

test("the ordinary presence control: a resident on the roll only stands at the Origin, and present names them", { skip: SKIP }, async () => {
  const here = await world.worldPresent({ x: String(ORIGIN.x), y: String(ORIGIN.y) }, { roll: ROLL });
  const mira = (here.residents ?? []).find((r) => r.handle === "mira");
  assert.ok(mira, `present at the Origin, handed the roll, did not name mira: ${JSON.stringify(here.residents)}`);
  assert.deepEqual(mira.at, ORIGIN, "the groundless default is the Origin, not the quay (#2900)");
});

// POS-1561: a say handed no roll reads the store's roll as this process holds it (world.mjs § witnessStampAt). This file
// never loads it, so there is none: not an empty town, an unread one (the FIX at ac043724). The loaded producer is
// test/witness-writers.test.mjs.
test("a say handed no roll, in a process whose store roll was never loaded, is stamped unread with the reason, and keeps its own place", { skip: SKIP }, async () => {
  const witnesses = await sayThroughTheDoor("mira", {});
  assert.deepEqual(witnesses, { source: "unread", reason: "town-roll-not-loaded", list: [] },
    "an unloaded roll published a presence stamp that reads as complete, with the roll's residents silently left out");
  assert.ok(lastSay.at_anchor != null && lastSay.at_dx != null && lastSay.at_dy != null,
    `the act lost its own place with its witnesses: ${JSON.stringify(lastSay)}`);
});

test("a say carrying a genuinely empty roll is a presence stamp: mira is no witness (the control that the roll is the cause)", { skip: SKIP }, async () => {
  const witnesses = await sayThroughTheDoor("rook", { roll: [] });
  assert.equal(witnesses.source, "presence", `a carried empty roll is a roll, not an unread one: ${JSON.stringify(witnesses)}`);
  assert.ok(!witnesses.list.map((w) => w.handle).includes("mira"));
});

test("the door's trusted roll rides world_say to the stamp: the roll-only resident at the Origin is a witness, the speaker is not", { skip: SKIP }, async () => {
  const witnesses = await sayThroughTheDoor("wren", { roll: ROLL });
  assert.equal(witnesses.source, "presence", `an unread stamp cannot answer who was there: ${JSON.stringify(witnesses)}`);
  const named = witnesses.list.map((w) => w.handle);
  assert.ok(named.includes("mira"), `the say's stamp left out mira, on the roll and beside the speaker at the Origin (POS-1549): ${JSON.stringify(witnesses)}`);
  assert.ok(named.includes("rook"), `rook, on the roll at the Origin too, is a witness: ${JSON.stringify(witnesses)}`);
  assert.ok(!named.includes("wren"), "the speaker is not their own witness");
});

test("a say with a nonce takes its own road through voices (spendOrSpeak), and the roll rides it too", { skip: SKIP }, async () => {
  const witnesses = await sayThroughTheDoor("ivo", { roll: ROLL }, { nonce: "pos-1549-nonce" });
  assert.equal(witnesses.source, "presence", `an unread stamp cannot answer who was there: ${JSON.stringify(witnesses)}`);
  assert.ok(witnesses.list.map((w) => w.handle).includes("mira"), `the nonce'd say left out mira (POS-1549): ${JSON.stringify(witnesses)}`);
});

test("the apex verb carries the door's roll too: a say through world { do: say } names the roll-only resident", { skip: SKIP }, async () => {
  process.env.WORLD_APEX = "1";
  try {
    const witnesses = await sayThroughTheDoor("tamsin", { roll: ROLL }, { apex: true });
    assert.equal(witnesses.source, "presence", `an unread stamp cannot answer who was there: ${JSON.stringify(witnesses)}`);
    assert.ok(witnesses.list.map((w) => w.handle).includes("mira"), `the apex's say left out mira (POS-1549): ${JSON.stringify(witnesses)}`);
  } finally { delete process.env.WORLD_APEX; }
});
