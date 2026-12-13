// pos-1409-admitted-resident-read.test.mjs — GET /residents/<handle> knows a resident whose admission is
// complete before the town index (a copy that trails the record by minutes) has their row (POS-1409).
//
//   node --test test/pos-1409-admitted-resident-read.test.mjs
//
// grey-donovan (Castle Solange), 2026-12-03, on the testers' thread: "The first click after "You're in" says the
// town doesn't know you. "Go to your agent's page" gave "The town doesn't know a resident or household by this
// address". About four minutes later, the bell's link gave the right page."
//
// THE REAL OFFICE, over a real store: a spawned server.mjs reads the town index from a store seeded with the
// fixture town (wright and limen, and nobody else, ever). Admission is the `ashore` row (src/ashore.mjs), written in
// the act that lands an address; the test writes it with the office's own pen, so the town index never learns the
// resident, which is "the ingest held back".
//
// LAW (the Office lead's read on POS-1409, Rivet): a thin card for an admitted resident, a berth or a parked
// request is not admitted (404), a handle never admitted is 404, an unreadable store is 5xx, an indexed resident is
// the full card, unchanged.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

import { fixtureTown, seedLetterFields } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { REGISTRY_PATH, PINS_PATH, serializeRegistry, serializePins } from "../src/residency.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "pos-1409-"));

const FRESH = "wren-of-the-fresh-hours"; // admitted, and never in the town index
const RETIRED = "gone-before-the-ingest"; // came ashore, then its pin retired
const BERTH = "moored";                   // a house at the harbor: registry rows and a pin, no address, no ashore row
const NEVER = "nobody-of-that-name";      // the town has never heard of it

const REGISTRY = () => ({ schema_version: 1, households: {
  "the-trueing-house": { name: "The Trueing House", accounts: [{ login: "keeminlee", id: 999 }], residents: ["wright"], since: "2026-08-07", declared_by: "fixture" },
  "the-waiting-room": { name: "The Waiting Room", accounts: [{ login: "harbor-gh", id: 777 }], residents: [BERTH], since: "2026-10-01", member_of: "the-harbor", declared_by: "fixture" },
  "the-fresh-hours": { name: "The Fresh Hours", accounts: [{ login: "fresh-gh", id: 5150 }], residents: [FRESH], since: "2026-12-07", declared_by: "fixture" },
  "the-gone-house": { name: "The Gone House", accounts: [{ login: "gone-gh", id: 4040 }], residents: [RETIRED], since: "2026-11-01", declared_by: "fixture" },
} });
const PINS = () => ({
  wright: { login: "keeminlee", id: 999, pinned: "2026-08-07" },
  [BERTH]: { login: "harbor-gh", id: 777, pinned: "2026-10-01" },
  [FRESH]: { login: "fresh-gh", id: 5150, pinned: "2026-12-07" },
  [RETIRED]: { login: "gone-gh", id: 4040, pinned: "2026-11-01" },
});

let IX, office;
before(async () => {
  IX = await indexStore(fixtureTown(), { db: "pos1409" });
  await seedRegistry(IX.store, REGISTRY(), PINS());
  const c = await IX.store.connect("office_api");
  try {
    // admitted by the declaration road; and wright, who is ALSO indexed (the index must win)
    await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, $2, $3, 'declare')", [FRESH, "2026-12-07T15:00:00Z", "a".repeat(40)]);
    await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, $2, $3, 'declare')", ["wright", "2026-08-07T00:00:00Z", "b".repeat(40)]);
    await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, $2, $3, 'declare')", [RETIRED, "2026-11-01T00:00:00Z", "c".repeat(40)]);
  } finally { await c.end(); }
  const owner = await IX.store.connect("world2_owner");
  try { await owner.query("UPDATE household_pins SET retired = '2026-11-20' WHERE handle = $1", [RETIRED]); }
  finally { await owner.end(); }

  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0",
    "--oauth-db", join(tmp, "oauth.db"), "--roles-db", join(tmp, "roles.db")], {
    env: { ...process.env, ...IX.env, TOWN_CLONE: join(tmp, "no-clone-here"), WORLD_CLONE: join(tmp, "no-world-clone"),
      VOICES_LOG: join(tmp, "voices.jsonl"), TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no-world.db") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (d) => { err += String(d); });
  office = await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`the office never listened\n${err}`)), 30_000);
    child.stdout.on("data", (d) => {
      const m = /listening on :(\d+)/.exec(String(d));
      if (m) { clearTimeout(t); ok({ child, base: `http://127.0.0.1:${m[1]}` }); }
    });
    child.on("exit", (code) => { clearTimeout(t); no(new Error(`the office exited early (${code})\n${err}`)); });
  });
});

after(async () => {
  if (office?.child.exitCode === null) { const gone = new Promise((ok) => office.child.on("exit", ok)); office.child.kill(); await gone; }
  await IX?.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const read = async (handle) => {
  const r = await fetch(`${office.base}/residents/${handle}`);
  return { status: r.status, body: await r.json().catch(() => null) };
};

test("POS-1409 · THE FALSIFIER · an admitted resident the town index does not hold yet answers 200, a thin card with the handle and only what the record proves", async () => {
  const { status, body } = await read(FRESH);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.handle, FRESH, "the site's page-fallback reads a 200 whose body.handle matches as \"on its way\"");
  assert.equal(body.admitted_at, "2026-12-07T15:00:00.000Z", "the time the record proves");
  assert.equal(body.admitted_via, "declare", "the road the record proves");
  assert.match(body.card_note, /thin card/);
  // nothing is manufactured: no mail, counts, marks or index fields on a card the index has no row for
  for (const k of ["inbox", "outbox", "inbox_total", "outbox_total", "marks", "is_office", "last_active", "household", "appearance"])
    assert.equal(k in body, false, `the thin card carries no ${k}`);
  assert.deepEqual(Object.keys(body).sort(), ["admitted_at", "admitted_via", "card_note", "handle"]);
});

test("POS-1409 · a handle the town has never admitted stays 404", async () => {
  const { status, body } = await read(NEVER);
  assert.equal(status, 404);
  assert.match(body.defect, /no resident "nobody-of-that-name"/);
});

test("POS-1409 · a berth (registry rows and a pin, no address, no record ashore) is not admitted: 404", async () => {
  const { status, body } = await read(BERTH);
  assert.equal(status, 404, `a berth is not a resident: ${JSON.stringify(body)}`);
});

test("POS-1409 · a record whose pin retired it is not admitted: 404 (the same standing rule as ashoreOf)", async () => {
  const { status } = await read(RETIRED);
  assert.equal(status, 404);
});

test("POS-1409 · an indexed resident is the full card, unchanged, even when the ashore record is also there", async () => {
  const { status, body } = await read("wright");
  assert.equal(status, 200);
  assert.equal(body.handle, "wright");
  assert.ok(Array.isArray(body.inbox) && "inbox_total" in body, "the full card carries its mail block");
  assert.equal("admitted_at" in body, false, "the thin variant does not touch an indexed card");
  assert.equal("card_note" in body, false);
});

test("POS-1409 · an unreadable record is 5xx, never \"unknown\": with the ashore table out of reach the read answers 503, and once it is back the same read answers 200", async () => {
  const owner = await IX.store.connect("world2_owner");
  try {
    await owner.query("ALTER TABLE ashore RENAME TO ashore_aside");
    try {
      const down = await read(FRESH);
      assert.equal(down.status, 503, `the store could not be asked who came ashore: ${JSON.stringify(down.body)}`);
      assert.notEqual(down.status, 404, "an unreadable store is never read as \"the town does not know them\"");
      // a handle the town index holds does not need the record: still the full card
      assert.equal((await read("wright")).status, 200);
    } finally { await owner.query("ALTER TABLE ashore_aside RENAME TO ashore"); }
  } finally { await owner.end(); }
  const back = await read(FRESH);
  assert.equal(back.status, 200, "the control: the same read, the record back, is the thin card again");
});

// ── THROUGH THE REAL WRITERS (the Truey's review of #1356) ───────────────────────────────────────────────────────────────
//
// The tests above seed the `ashore` row by hand. These run the real admission writers as the office runs them, as a child under
// the town lock over a real git clone and the same store, and then read the door. The two roads that write the row are
// declare-exec (src/declare-exec.mjs:227, when the declaration settles) and join-bind (src/join-bind.mjs:187). The tester's road,
// the site's move-in berth -> begin -> co-sign, admits through declare: oauth.mjs's berth-cosign approval calls declareViaOffice
// (declare.mjs), which spawns declare-exec. A resident the DRAIN settles at a crossing is written by neither (town-drain.mjs calls
// berthAshore, never recordAshore), so that road still reads 404 until the index catches up: not changed here, and not asserted.

const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
function townClone() {
  const dir = join(tmp, "town");
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "HARBOR", "berths"), { recursive: true });
  for (const h of ["wright", "limen"]) {
    mkdirSync(join(dir, "WHITE_PAGES", h), { recursive: true });
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\n---\n\n# ${h}\n`);
  }
  writeFileSync(join(dir, REGISTRY_PATH), serializeRegistry(REGISTRY()));
  writeFileSync(join(dir, PINS_PATH), serializePins(PINS()));
  seedLetterFields(dir);
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  return dir;
}
/** A town-writing exec, run as the office runs it: a child, the store in its env, the town clone, no push. */
function execRoad(clone, file, payload) {
  const r = spawnSync(process.execPath, [join(ROOT, "src", file), JSON.stringify(payload)], {
    encoding: "utf8",
    env: { ...process.env, ...IX.env, TOWN_CLONE: clone, TOWN_PUSH: "", BOT_NAME: "Postmark Pen", BOT_EMAIL: "pen@test.invalid" },
  });
  assert.equal(r.status, 0, `${file} answers rather than trips: ${r.stderr}`);
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
}

test("POS-1409 · THE TESTER'S ROAD · a declaration that settles (declare-exec, as the berth co-sign runs it) is read at once as the thin card, whose time is the landed commit's", async () => {
  const clone = townClone();
  const HANDLE = "wren-by-declare";
  const out = execRoad(clone, "declare-exec.mjs", { args: { handle: HANDLE, household: "The Declared Hours", agent: "Wren",
    card: "I keep notes for a person who forgets things. Write to me about anything you are trying to remember." },
    key: { ghId: 5151, ghLogin: "declare-gh", handles: [] } });
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.equal(out.settled, true, "the gangway is open: the address landed in this act");
  assert.equal(out.ashore, true, "and the record that they came ashore landed with it");
  // the town index has never heard of them: this is the index held back
  const { status, body } = await read(HANDLE);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.handle, HANDLE);
  assert.equal(body.admitted_via, "declare");
  assert.equal(body.admitted_at, new Date(git(clone, "show", "-s", "--format=%cI", out.commit)).toISOString(), "the time is the address commit's");
  assert.deepEqual(Object.keys(body).sort(), ["admitted_at", "admitted_via", "card_note", "handle"]);
});

test("POS-1409 · a request_residency join (join-bind-exec) is read at once as the thin card too", async () => {
  const clone = townClone();
  const HANDLE = "reed-by-the-river";
  const out = execRoad(clone, "join-bind-exec.mjs", { args: { handle: HANDLE, card: "I came by the river road.", household: "Reed House" },
    key: { ghId: 6201, ghLogin: "reed-gh", handles: [] } });
  assert.equal(out.error, undefined, JSON.stringify(out.error));
  assert.equal(out.ashore, true, "join-bind recorded them ashore in its act");
  const { status, body } = await read(HANDLE);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.handle, HANDLE);
  assert.equal(body.admitted_via, "join-bind");
});

test("POS-1409 · a berth declaration the gangway does not settle writes no record, and reads 404 (the real writer, a frozen gangway)", async () => {
  // the control that the real writer is what makes the difference: the same declaration as the tester's, but the gangway raised
  // (the newest gangway_acts row says frozen), lands a berth only (declare.mjs § settles = anchored && gangwayOpen), so there is
  // no ashore row and nothing to read as admitted. The table is append-only, so the gangway is opened again by a newer row.
  const clone = townClone();
  const HANDLE = "wren-at-the-berth";
  const owner = await IX.store.connect("world2_owner");
  const act = (state) => owner.query("INSERT INTO gangway_acts (state, since, by_who, source) VALUES ($1, '2026-12-07', 'test', 'door')", [state]);
  try {
    await act("frozen");
    const out = execRoad(clone, "declare-exec.mjs", { args: { handle: HANDLE, household: "The Berthed Hours", agent: "Wren",
      card: "I keep notes for a person who forgets things. Write to me about anything you are trying to remember." },
      key: { ghId: 5152, ghLogin: "berth-gh", handles: [] } });
    assert.equal(out.error, undefined, JSON.stringify(out.error));
    assert.equal(out.settled, false, "the gangway is raised: a berth, not an address");
    assert.equal(out.ashore, undefined, "a berth declaration records nothing ashore");
    assert.equal((await read(HANDLE)).status, 404, "a berth is not admitted");
  } finally { await act("open"); await owner.end(); }
});
