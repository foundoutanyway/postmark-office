// baked-store-as-of.test.mjs — POS-1522: one token for the store rows the site bakes, on the suite's real Postgres and over a real office's box door.
//
// THE INSTANCE. The box's site refresh keyed on git and the town index alone, so a change that lives only in the office's record (an event amended, an RSVP,
// a new idea, a word on a mark) reached its baked page only when some unrelated commit next moved the key. src/baked-store-as-of.mjs states one token for those
// rows; the refresh carries it in its key (test/site-refresh-store-as-of.test.mjs holds that half, under bash).
//
// WHAT THIS HOLDS, every write through the office's own pen role (office_api) or, for the pens that are not the office's, as the store's owner:
//   · a new event, an amended one, an RSVP, an announcement and a cancelled one each move the token, with no git anywhere;
//   · a new idea post moves it;
//   · a say and a walk do NOT move it, nor a take, a bug or a self-description: the token would never rest, and none is baked;
//   · a standing mark, the registry and a settlement move it, and a pen that writes back the bytes already there does not;
//   · it is a function of the rows alone: another process states the same token, and an office that restarts states the same one;
//   · the read is the box door's: the public port answers the 404 every unknown path gets;
//   · the two halves joined: the SHIPPED store_as_of() and survey() (deploy/site-refresh.sh, under bash) read this office's box door,
//     and a store-only change moves the script's key, so the header's name is one name on both sides;
//   · a store that does not answer in time is a 503 inside the read's bound, never a hang or a 500; an edit to a retired mark moves nothing.
//
//   node --test test/baked-store-as-of.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fn, keyWithStore, runSurvey, surveyDir } from "./helpers/site-refresh-survey.mjs";
import { bootOnFreePort, freePort, portOtherThan } from "./spawn-office.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ONE STORE: the office spawned below and the doors called in this process read and write the same database.
const ix = await indexStore(fixtureTown(), { db: "pos1522_baked_store_test" });
after(() => ix.stop());
const store = ix.store;
const ENV = { ...process.env, ...ix.env, WORLD2_PG_IDLE_TX_MS: "2000", IDEA_POSTS: "1" };

const { bakedStoreAsOf, tokenOf, BAKED_ACT_CLASSES, BAKED_STORE_HEADER } = await import("../src/baked-store-as-of.mjs");
const { postStakedEvent, amendAtTown, closeAtTown, rsvpAtOffice, announceAtOffice } = await import("../src/events-store.mjs");
const { postIdea } = await import("../src/idea-store.mjs");
const { officeWrite, insertAct } = await import("../src/world2-pen.mjs");
const { currentCrossing } = await import("../src/crossings.mjs");
const { CLASS_VOICE, CLASS_MOVE } = await import("../src/world-journal.mjs");

const owner = await store.connect("world2_owner");
after(() => owner.end());

const H = 3_600_000;
const NOW = Date.now();   // the pen files an act under the crossing open now
const iso = (ms) => new Date(ms).toISOString();
const HOST = { household: "host-house", handles: new Set(["host"]) };
const GUEST = { household: "beetle-house", handles: new Set(["beetle"]) };

const read = () => bakedStoreAsOf({ env: ENV });
const token = async () => (await read()).as_of;
/** Run one write and say whether the token moved across it. */
async function across(write) {
  const before = await read();
  await write();
  const after_ = await read();
  return { moved: before.as_of !== after_.as_of, before, after: after_ };
}
/** One act of a class the pen writes, as the office's own role, through the pen's own insert. */
const act = (cls, action, payload = {}) => officeWrite((client) => insertAct(client, {
  written_at: iso(Date.now()), crossing: currentCrossing(Date.now()), actor: "host", action, object: null,
  at_anchor: null, at_dx: null, at_dy: null, witnesses: null, class: cls, payload: JSON.stringify(payload), effect: null, household: "host",
}), { env: ENV });

test("the token is a plain token the refresh's key can carry, and it names what it was made from", async () => {
  const r = await read();
  assert.match(r.as_of, /^[0-9a-f]{40}$/, "forty hex characters");
  assert.match(r.as_of, /^[A-Za-z0-9._:+-]{1,80}$/, "within the refresh's own rule for a token (site-refresh.sh § store_as_of)");
  assert.equal(r.as_of, tokenOf(r.sources), "the token is made of the sources it states, and nothing else");
  assert.deepEqual(Object.keys(r.sources).sort(), [...BAKED_ACT_CLASSES.map((c) => `acts.${c}`), "household_pins", "households", "marks", "registry_meta", "settlements"].sort());
  assert.equal(await token(), r.as_of, "asked twice with nothing written between: the same token");
  assert.notEqual(tokenOf({ ...r.sources, marks: "0:x" }), r.as_of, "any one source moving is a moved token");
});

let eventId;

test("AN EVENT, WITH NO GIT ANYWHERE: a new one moves the token; so does an amendment, an RSVP, an announcement, and a cancellation", async () => {
  const posted = await across(async () => {
    const r = await postStakedEvent("host", { title: "Lantern walk", body: "Bring a lamp.", place: { at: { x: 120, y: 64 } }, starts: iso(NOW + H), ends: iso(NOW + 3 * H) },
      { now: NOW, env: ENV, door: "town" });
    eventId = r.post.id;
  });
  assert.equal(posted.moved, true, "a new event moves the token");
  assert.notEqual(posted.before.sources["acts.event"], posted.after.sources["acts.event"], "and it is the event class's acts that moved");
  assert.equal(posted.before.sources["acts.idea"], posted.after.sources["acts.idea"], "no other source did");

  const amended = await across(() => amendAtTown({ post: eventId, class: "event", title: "Lantern walk, by the quay" }, HOST, { now: NOW + 1000, env: ENV }));
  assert.equal(amended.moved, true, "an edited event moves the token");

  const rsvped = await across(() => rsvpAtOffice({ event: eventId }, GUEST, { now: NOW + 2000, env: ENV }));
  assert.equal(rsvped.moved, true, "an RSVP moves it: the guest list is baked");

  const announced = await across(() => announceAtOffice({ event: eventId, text: "The quay steps are wet." }, HOST, { now: NOW + 3000, env: ENV }));
  assert.equal(announced.moved, true, "an announcement moves it, though it has no row of its own");

  const cancelled = await across(() => closeAtTown({ post: eventId, class: "event" }, HOST, { now: NOW + 4000, env: ENV }));
  assert.equal(cancelled.moved, true, "a cancelled event moves the token");
});

test("A NEW IDEA POST moves the token", async () => {
  const r = await across(() => postIdea({ title: "A bench by the quay", body: "Somewhere to sit and watch the ferry." }, HOST, { now: NOW + 5000, env: ENV }));
  assert.equal(r.moved, true);
  assert.notEqual(r.before.sources["acts.idea"], r.after.sources["acts.idea"]);
});

test("A SAY AND A WALK DO NOT MOVE IT, nor a take, a bug or a self-description: none of them is baked, and a key that moved on each would never rest", async () => {
  for (const [what, cls, action, payload] of [
    ["a say", CLASS_VOICE, "say", { text: "good evening" }],
    ["a walk", CLASS_MOVE, "walk", { from: { x: 0, y: 1 }, toward: { x: 5, y: 5 } }],
    ["a take (class holding: ruled out with the walk)", "holding", "take", {}],
    ["a bug post's act (the site's fetch does not read bugs)", "bug", "post", {}],
    ["a self-description (class appearance: its page reads it live from the office, and no baked page shows it)", "appearance", "describe", {}],
  ]) {
    const r = await across(() => act(cls, action, payload));
    assert.equal(r.moved, false, `${what} left the token where it was`);
  }
  // the control: the same insert, a class that is baked
  const stance = await across(() => act("stance", "oppose", {}));
  assert.equal(stance.moved, true, "control: an act of a baked class, written the same way, moves it");
  const { rows: [{ n }] } = await owner.query("SELECT count(*)::int AS n FROM acts WHERE class = ANY($1)", [[CLASS_VOICE, CLASS_MOVE, "holding", "bug", "appearance"]]);
  assert.equal(n, 5, "and the five acts really were written");
});

test("THE ACTS ARE COUNTED, NOT ONLY TOPPED: an act that commits beneath a newer id still moves the token", async () => {
  // ids are taken at INSERT, not at COMMIT. Two pens insert; the SECOND commits first, then the first.
  const a = await store.connect("office_api");
  const b = await store.connect("office_api");
  try {
    const ins = "INSERT INTO acts (at, actor, action, class) VALUES (now(), 'host', 'oppose', 'stance') RETURNING id";
    await a.query("BEGIN"); const { rows: [first] } = await a.query(ins);
    await b.query("BEGIN"); const { rows: [second] } = await b.query(ins);
    assert.ok(BigInt(second.id) > BigInt(first.id), "the second insert took the higher id");
    await b.query("COMMIT");
    const withNewer = await read();
    await a.query("COMMIT");                                  // the older-numbered act lands beneath the newer one
    const withBoth = await read();
    assert.equal(withBoth.sources["acts.stance"].split(":")[1], withNewer.sources["acts.stance"].split(":")[1], "the newest id did not move");
    assert.notEqual(withBoth.as_of, withNewer.as_of, "and the token moved all the same: the count did");
  } finally { await a.end(); await b.end(); }
});

test("THE ROWS WITH NO ACT: a standing mark, the registry and a settlement move the token; the same bytes written back do not", async () => {
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1, now(), now() + interval '12 hours', 'open') ON CONFLICT (id) DO NOTHING");
  const mark = await across(() => owner.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES (gen_random_uuid(), 'host/a-spark', 'spark', 'host', 'solo:host', 'a lamp on the quay', '{"at":{"x":120,"y":64},"extent":{"w":1,"h":1}}', '((119,63),(121,65))', 'standing', 1, '{}')`));
  assert.equal(mark.moved, true, "a new standing mark (the Spark register) moves it");
  const same = await across(() => owner.query("UPDATE marks SET body = body, data = data WHERE slug = 'host/a-spark'"));
  assert.equal(same.moved, false, "a pen that rewrites a mark with the bytes it already had does not");
  const edited = await across(() => owner.query("UPDATE marks SET body = 'a lamp on the quay steps' WHERE slug = 'host/a-spark'"));
  assert.equal(edited.moved, true, "a mark's words changing does");
  const retired = await across(() => owner.query("UPDATE marks SET status = 'retired', retired_window = 1 WHERE slug = 'host/a-spark'"));
  assert.equal(retired.moved, true, "a mark leaving the standing register does");
  // a retired mark is on no baked page (the register read is standing marks only), so what happens to it afterwards is not a move
  const afterRetiring = await across(() => owner.query("UPDATE marks SET body = 'edited after it left the register', data = '{\"k\":1}' WHERE slug = 'host/a-spark'"));
  assert.equal(afterRetiring.moved, false, "an edit to a RETIRED mark does not move the token");
  assert.equal((await owner.query("SELECT body FROM marks WHERE slug = 'host/a-spark'")).rows[0].body, "edited after it left the register", "and the edit really landed");

  const houses = { schema_version: 1, households: { "host-house": { name: "Host House", residents: ["host"], since: "2026-01-01", declared_by: "host" } } };
  const pins = { host: { login: "host-login", id: 101 } };
  const registry = await across(() => seedRegistry(store, houses, pins));
  assert.equal(registry.moved, true, "the household registry moves it");
  const reprinted = await across(() => seedRegistry(store, houses, pins));
  assert.equal(reprinted.moved, false, "the same registry written again (every row deleted and inserted) does not");
  const renamed = await across(() => seedRegistry(store, { ...houses, households: { "host-house": { ...houses.households["host-house"], name: "The Host's House" } } }, pins));
  assert.equal(renamed.moved, true, "a house's public name changing does");

  const settled = await across(() => owner.query("INSERT INTO settlements (number, tag_sha, published_at) VALUES (9001, $1, now())", ["c".repeat(40)]));
  assert.equal(settled.moved, true, "a new settlement row moves it (the World the site bakes is the newest settlement's)");
});

// ── over the wire: the box door, and a restart ────────────────────────────────

const tmp = tempDir("postmark-office-baked-store-");
const boot = (box) => bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(port)], {
  env: { ...process.env, WORLD_GRAPH_NONE: "1", ...ix.env, TOWN_CLONE: join(tmp, "no-clone-here"), OFFICE_BOX_PORT: box == null ? "" : String(box) },
  stdio: ["ignore", "pipe", "pipe"],
}), { probe: portOtherThan(box) }); // POS-1872: the OS may hand the box door's port back as the office's own
const stop = async (child) => {
  // a child stopped by a signal has no exit code, only the signal: asking it to exit again would wait for an exit that already happened
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((ok) => child.on("exit", ok));
  child.kill();
  await gone;
};
const children = [];
after(async () => { for (const c of children) await stop(c); });
let liveBox = null;   // the box door of the office the first test below leaves running, for the tests after it
const ask = async (port, path = "/box/baked-store-as-of", init = {}) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, init);
  return { status: res.status, header: res.headers.get(BAKED_STORE_HEADER), body: await res.json().catch(() => null) };
};

test("THE BOX DOOR STATES IT, AND ONLY THE BOX DOOR: the header and the body agree with this process's read; the public port answers the 404 of any unknown path", async () => {
  const BOX = await freePort();
  const { child, port } = await boot(BOX);
  children.push(child);
  const mine = await token();
  const door = await ask(BOX);
  assert.equal(door.status, 200);
  assert.equal(door.header, mine, "another process, the same rows, the same token: it is a function of the store alone");
  assert.equal(door.body.as_of, door.header, "the body's token is the header's");
  assert.deepEqual(Object.keys(door.body).sort(), ["as_of", "sources", "what"]);

  const pub = await ask(port);
  const unknown = await ask(port, "/box/no-such-read");
  assert.equal(pub.status, 404, "the public port does not answer it");
  assert.equal(pub.header, null, "and states no token");
  assert.deepEqual([pub.body?.error, pub.body?.defect], [unknown.body?.error, unknown.body?.defect], "in the words of any unknown path: the public port cannot tell the read exists");
  const spoofed = await ask(port, "/box/baked-store-as-of", { headers: { "x-forwarded-for": "127.0.0.1", host: `127.0.0.1:${BOX}` } });
  assert.equal(spoofed.status, 404, "the door decides, not a header");
  const posted = await ask(BOX, "/box/baked-store-as-of", { method: "POST" });
  assert.notEqual(posted.status, 200, "and it is a read: a POST on the box door is not answered by it");
  assert.equal(posted.header, null);

  // AN OFFICE RESTART DOES NOT MOVE IT
  await stop(child);
  const BOX2 = await freePort();
  const again = await boot(BOX2);
  children.push(again.child);
  const afterRestart = await ask(BOX2);
  assert.equal(afterRestart.status, 200);
  assert.equal(afterRestart.header, mine, "a restarted office states the token it stated before: a restart is never a moved input");

  // and a write still moves it there
  await act("stance", "oppose", {});
  const moved = await ask(BOX2);
  assert.notEqual(moved.header, mine, "a baked row written after the restart moves what the door states");
  assert.equal(moved.header, await token());
  liveBox = BOX2;
});

// ── the two halves joined: the SHIPPED script against the REAL office ─────────
//
// Everything above reads the header through the module's own constant, and test/site-refresh-store-as-of.test.mjs runs the
// script against a stand-in office with the header's name typed in. Each half is green alone if the two names ever part,
// and then the script reads "unknown" at every survey, keeps its key and builds nothing for a store change, which looks
// exactly like a quiet town. So here the script's own store_as_of() and survey() ask this office's own box door.

test("THE SHIPPED SCRIPT READS WHAT THE OFFICE STATES: store_as_of() prints the office's token, and a store-only change moves the shipped survey()'s key", async () => {
  assert.ok(liveBox, "the box-door test above left an office running");
  const api = `http://127.0.0.1:${liveBox}`;
  const shipped = spawnSync("bash", ["-c", `set -Eeuo pipefail\nAPI=${JSON.stringify(api)}\n${fn("store_as_of")}\nout="$(store_as_of)"\nprintf '%s' "$out"`], { encoding: "utf8" });
  assert.equal(shipped.status, 0, shipped.stderr);
  const stated = await token();
  assert.equal(shipped.stdout, stated, "the script's own read of the box door prints the token the office states (the header's name is one name)");

  // the survey: the town, the site, the tag and the world are a fake git's and never move; the index and the store are this office's
  const TOWN = "a".repeat(40);
  const dir = surveyDir(TOWN);
  const before = await runSurvey({ api, dir });
  assert.equal(before.status, 0, before.err);
  assert.equal(before.store, stated);
  assert.ok(before.index, "the same office states its index version too, as on the box");
  // since POS-1654 (met here at week 53's take of main) the same office's GET /calendar states its events' marker too, the key's last term
  assert.ok(before.events, "the same office states its events' marker too, as on the box");
  const events = ` events:${before.events}`;
  assert.equal(before.key, keyWithStore(TOWN, stated, before.index) + events, "the key carries the office's token");

  // ONE STORE-ONLY CHANGE: an idea post, written through the office's own pen. No git anywhere.
  await postIdea({ title: "A lamp at the ferry steps", body: "So the late crossing can be met." }, HOST, { now: Date.now(), env: ENV });
  const after_ = await runSurvey({ api, dir, vars: { STORE_KEYED: stated, INDEX_KEYED: before.index } });
  assert.equal(after_.status, 0, after_.err);
  const now_ = await token();
  assert.notEqual(now_, stated, "the idea moved the office's token");
  assert.equal(after_.key, keyWithStore(TOWN, now_, before.index) + events, "and the shipped survey's key carries the new one");
  assert.notEqual(after_.key, before.key, "THE POINT: a change that lives only in the store moves the refresh's key, end to end");
  assert.equal(after_.key.replace(now_, stated), before.key, "and nothing else in the key moved");
});

test("A STORE THAT DOES NOT ANSWER IN TIME is a 503 within the read's bound, never a hang and never a 500, and the next read answers", async () => {
  assert.ok(liveBox, "the box-door test above left an office running");
  const stated = await token();
  // one of the four statements cannot run: the marks table is held by another session
  const holder = await store.connect("world2_owner");
  try {
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE marks IN ACCESS EXCLUSIVE MODE");
    const t0 = Date.now();
    // (raced against a clock, so a read with no bound is a red here in nine seconds and not a file that never ends)
    let clock;
    const hung = new Promise((ok) => { clock = setTimeout(() => ok("STILL WAITING"), 9_000); });
    const outcome = await Promise.race([read().then(() => "ANSWERED", (e) => e), hung]);
    clearTimeout(clock);
    assert.notEqual(outcome, "STILL WAITING", "the read is bounded: it does not wait for the lock to go");
    assert.notEqual(outcome, "ANSWERED", "and it does not answer from a table it could not read");
    assert.ok(outcome.code === 503 && /cannot be read/.test(outcome.defect) && typeof outcome.hint === "string",
      `the read refuses in the pen's own shape, a 503 (got ${outcome.code}: ${outcome.defect ?? outcome.message})`);
    const took = Date.now() - t0;
    assert.ok(took >= 1_500 && took < 8_000, `the statement was ended at its two-second bound (took ${took} ms): bounded, and not refused before it tried`);
    // and over the door: the refresh reads any non-2xx as unknown, but a 500 would be the office reporting its own fault
    const t1 = Date.now();
    const door = await ask(liveBox);
    assert.equal(door.status, 503, "the box door answers 503");
    assert.equal(door.header, null, "and states no token it did not read");
    assert.equal(door.body?.error, "bounce");
    assert.ok(Date.now() - t1 < 8_000, "inside the ten seconds the refresh gives it");
  } finally {
    await holder.query("ROLLBACK").catch(() => {});
    await holder.end();
  }
  assert.equal(await token(), stated, "the store answers again, and states what it stated before: nothing was left held");
  const door = await ask(liveBox);
  assert.deepEqual([door.status, door.header], [200, stated]);
});

test("an office with no box door answers the read nowhere", async () => {
  const { child, port } = await boot(null);
  children.push(child);
  const pub = await ask(port);
  assert.equal(pub.status, 404);
  assert.equal(pub.header, null);
});
