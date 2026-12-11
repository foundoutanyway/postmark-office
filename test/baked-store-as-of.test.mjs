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
//   · the read is the box door's: the public port answers the 404 every unknown path gets.
//
//   node --test test/baked-store-as-of.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { bootOnFreePort, freePort } from "./spawn-office.mjs";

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
}));
const stop = async (child) => {
  // a child stopped by a signal has no exit code, only the signal: asking it to exit again would wait for an exit that already happened
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((ok) => child.on("exit", ok));
  child.kill();
  await gone;
};
const children = [];
after(async () => { for (const c of children) await stop(c); });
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
});

test("an office with no box door answers the read nowhere", async () => {
  const { child, port } = await boot(null);
  children.push(child);
  const pub = await ask(port);
  assert.equal(pub.status, 404);
  assert.equal(pub.header, null);
});
