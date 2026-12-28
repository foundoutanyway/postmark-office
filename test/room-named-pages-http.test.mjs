// room-named-pages-http.test.mjs — A FULL ROOM'S NAMED PAGES over the real public adapter (postmark#5395; the producer is pinned in
// room-named-pages.test.mjs).
//
// WHAT IS ASKED. `GET /world/conversations?room=<id>` answers a full room's first page of named circles and `circles.elsewhere_next`;
// `&after=<that page's after>` answers the next page, named; an `after` the office did not issue is a 422 bounce naming the way back. Two
// offices answer the same URLs: one reading the RECORD (acts in a real Postgres -> server.mjs -> world2-serve.mjs -> conversations.mjs ->
// circles.mjs), and one from MEMORY (its voices log -> voices.mjs -> circles.mjs). The memory office needs no store, so its half runs
// anywhere; the record's half skips by name without one, as every store suite here does. Every name, row and commit is invented.
//
//   node --test test/room-named-pages-http.test.mjs
//
// FALSIFIERS (run, see the PR): drop `after` from findOf's room branch and both offices answer the first page again for every `after`
// (the walk never ends, and the bounce tests go red).

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { openOauthDb } from "../src/oauth.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = tempDir("room-pages-http-");
const H = 3600_000;
const iso = (ms) => new Date(ms).toISOString();
// the settlements the invented world publishes, and the room: spoken after circles went live (CIRCLES_LIVE_AT), so every opener is a circle
const S1 = Date.parse("2026-12-03T06:00:00.000Z"), S2 = S1 + 12 * H, S3 = S2 + 12 * H;
// whole seconds (the record rounds a say's instant to the second), and inside a SETTLED period, between S2 and S3: on the record office the
// live list is the office's memory (empty here) and only a closed room is read from the record, so a room after the newest sweep
// would be on neither list (CI, Dec 19: "the room holding 1 never appeared on the list"). pos-1232-room-voices-http places its room so too
const ROOM_AT = S2 + H;
const TOPS = 70;                              // past one page's 8,192 bytes, as Current's room was
const PEOPLE = Array.from({ length: 23 }, (_, i) => `guest-${String(i + 1).padStart(2, "0")}`);
const words = (n) => `Number ${n} here, and the soup by the window is still warm if anyone wants some of it now.`;   // no name in them: nothing links

let s = null, skip = false, api = null;
const offices = {};
const RECORD_IDS = [];
const MEMORY_IDS = Array.from({ length: TOPS }, (_, n) => 85001 + n);

function inventedWorld(dir) {
  mkdirSync(dir, { recursive: true });
  const git = (env, ...args) => execFileSync("git", ["-C", dir, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", ...env } });
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  const commit = (subject, at) => {
    writeFileSync(join(dir, "f.txt"), `${subject} ${at}\n`);
    git({}, "add", "f.txt");
    git({ GIT_AUTHOR_DATE: iso(at), GIT_COMMITTER_DATE: iso(at) }, "commit", "-q", "-m", subject);
  };
  commit("seed", S1 - 5 * H);
  for (const [i, at] of [S1, S2, S3].entries()) { commit(`settlement: sweep S${i + 1}`, at); commit(`ordinary work ${i}`, at + H); }
}

const existingOauthDb = (path) => { openOauthDb(path).close(); return path; };
function spawnOffice(name, extraEnv, voicesLog = join(tmp, `${name}-voices.jsonl`)) {
  const world = join(tmp, `${name}-world`);
  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0",
    "--oauth-db", existingOauthDb(join(tmp, `${name}-oauth.db`)), "--roles-db", join(tmp, `${name}-roles.db`)], {
    env: { ...process.env, WORLD_GRAPH_NONE: "1", WORLD_CLONE: world, TOWN_CLONE: join(tmp, "no-town-clone"), VOICES_LOG: voicesLog,
      TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no-world.db"), OFFICE_READ_WORKERS: "0",
      WORLD2_PG: undefined, WORLD2_PG_URL: undefined, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`${name}: the office never listened`)), 30_000);
    child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) { clearTimeout(t); offices[name] = { child, base: `http://127.0.0.1:${m[1]}` }; ok(); } });
    child.on("exit", (c) => no(new Error(`${name}: the office exited early (${c})`)));
  });
}

before(async () => {
  // THE MEMORY OFFICE: its voices log holds one room of TOPS openers, each line carrying its act number (as the say door writes it)
  inventedWorld(join(tmp, "memory-world"));
  const log = join(tmp, "memory-voices.jsonl");
  writeFileSync(log, MEMORY_IDS.map((id, n) => JSON.stringify({ id, at: iso(ROOM_AT + n * 20_000), handle: PEOPLE[n % PEOPLE.length], text: words(n), x: 100, y: 0, place: "the green", aboard: false })).join("\n") + "\n");
  await spawnOffice("memory", {}, log);
  // THE RECORD OFFICE: the same shape of room as acts in a real store (skips by name without one)
  try { s = await startStore({ db: "room_pages_http" }); } catch (e) { skip = String(e.message ?? e).slice(0, 120); return; }
  if (s.skip) { skip = s.skip; s = null; return; }
  api = await s.connect("office_api");
  for (let n = 0; n < TOPS; n++) {
    const payload = { text: words(n), place: "the green", aboard: false };
    const { rows } = await api.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy)
      VALUES ($1::timestamptz, 0, $2, 'say', 'voice', $3::jsonb, 'world', $4, 0) RETURNING id`, [iso(ROOM_AT + n * 20_000), PEOPLE[n % PEOPLE.length], JSON.stringify(payload), 40000]);
    RECORD_IDS.push(Number(rows[0].id));
  }
  inventedWorld(join(tmp, "record-world"));
  await spawnOffice("record", { WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") });
});

after(async () => {
  for (const { child } of Object.values(offices)) if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  await api?.end().catch(() => {});
  await s?.stop?.();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const getJson = async (office, path) => { const r = await fetch(offices[office].base + path); return { status: r.status, body: await r.json() }; };
/** The office reads git in the background at boot: ask until it has the newest sweep, within a bound, and find the room holding `first`. */
async function roomOf(office, first) {
  for (let i = 0; i < 60; i++) {
    const r = await getJson(office, `/world/conversations?before=${encodeURIComponent("9999-12-31T23:59:59.999Z")}&closed=100&voices=400`);
    const live = await getJson(office, `/world/conversations?voices=400`);
    const all = [...(r.body.closed ?? []), ...(live.body.live ?? []), ...(live.body.closed ?? [])];
    const hit = all.find((c) => (c.voices ?? []).some((v) => v.id === first));
    if (r.status === 200 && hit) return hit.id;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  throw new Error(`${office}: the room holding ${first} never appeared on the list`);
}

/** Walk the named pages by the `after` each one served, as a reader does. */
async function walk(office, room) {
  const pages = [];
  let path = `/world/conversations?room=${encodeURIComponent(room)}`;
  for (let i = 0; i < 40 && path; i++) {
    const r = await getJson(office, path);
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    pages.push(r.body.find);
    const next = r.body.find.circles?.elsewhere_next;
    path = next ? `/world/conversations?room=${encodeURIComponent(next.room)}&after=${next.after}` : null;
  }
  return pages;
}

for (const office of ["memory", "record"]) {
  test(`#5395 over HTTP (${office}): every one of a full room's circles is NAMED across its pages, in start order, none twice`, async (t) => {
    if (office === "record" && skip) return t.skip(skip);
    const ids = office === "memory" ? MEMORY_IDS : RECORD_IDS;
    const room = await roomOf(office, ids[0]);
    const pages = await walk(office, room);
    assert.ok(pages.length > 1, `more than one page (${pages.length})`);
    assert.equal(pages[0].circles.more_circles.length, TOPS - pages[0].circles.elsewhere.length, "the first page still lists the rest by id, as before");
    const named = pages.flatMap((p) => p.circles.elsewhere);
    assert.deepEqual(named.map((st) => st.circle), ids, "all of them, in the order they started");
    assert.ok(named.every((st) => PEOPLE.includes(st.handle) && st.opener.startsWith("Number ")), "each with who opened it and its first words");
    for (const p of pages.slice(1)) {
      assert.ok(p.after != null, "a later page says which page it is");
      assert.equal(p.circles.timeline, undefined);
    }
    // weighed as SERVED (Rivet and Truey, office#1556): the page this door hands out, not only the number it reports about itself
    for (const p of pages) {
      const served = Buffer.byteLength(JSON.stringify(p, null, 1), "utf8"), { used, bytes, over } = p.circles.budget;
      assert.ok(served <= used, `a page serves ${served} bytes but reports ${used}`);
      assert.ok(served <= bytes || over, `a page serves ${served} of ${bytes} without saying it is over`);
    }
    assert.equal(pages.at(-1).history, "complete");
  });

  test(`#5395 over HTTP (${office}): an \`after\` the office did not issue is a 422 bounce that names the way back`, async (t) => {
    if (office === "record" && skip) return t.skip(skip);
    const ids = office === "memory" ? MEMORY_IDS : RECORD_IDS;
    const room = await roomOf(office, ids[0]);
    // not a number; one past every circle this room holds; one before its first. (Not a fixed small number: the record numbers its acts from 1,
    // so "7" IS this room's seventh circle there, and the office rightly served the page after it; CI, Dec 19)
    for (const bad of ["abc", String(ids.at(-1) + 1000), String(ids[0] - 1)]) {
      const r = await getJson(office, `/world/conversations?room=${encodeURIComponent(room)}&after=${bad}`);
      assert.equal(r.status, 422, `after=${bad}: ${JSON.stringify(r.body).slice(0, 200)}`);
      assert.match(r.body.defect, /does not start a conversation in room/);
      assert.ok(String(r.body.hint).includes("?room="), "the hint names the room's start");
    }
    // the plain room read is untouched by the new key: no `after` on its answer
    const plain = await getJson(office, `/world/conversations?room=${encodeURIComponent(room)}`);
    assert.equal(plain.status, 200);
    assert.equal("after" in plain.body.find, false);
  });
}
