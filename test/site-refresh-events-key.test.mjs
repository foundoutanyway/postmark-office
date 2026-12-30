// site-refresh-events-key.test.mjs — POS-1654: an event's change wakes the next site refresh (new file).
//
// THE INSTANCE (testers, week 52 K5, 15 December): an event was rescheduled at 14:51 and the Testing site's calendar, the event's card
// and its RSVP instructions still showed the old time at 17:40. Every half-hourly refresh said "quiet": an amendment, an RSVP and a
// cancellation live in the office's store and moved none of the refresh's five quiet-key inputs.
//
// THE FIX, BOTH HALVES RUN HERE TOGETHER: the office's GET /calendar says its events' change marker (`x-postmark-events-as-of`,
// events-store.mjs § eventsAsOfVia, read in the calendar's own lease), and deploy/site-refresh.sh asks it (§ events_as_of) and keys on
// it (§ survey), by the office index's own rules (POS-1034). What runs: the real office (src/server.mjs) on a free loopback port over the
// suite's real Postgres, the real event acts as the pen role (`office_api`), and the shipped shell functions VERBATIM under the script's
// own options, with git stubbed to fixed answers so the five original inputs cannot move. The event, households and handles are invented.
// deploy/site-refresh-selftest.sh drives the whole control flow (flock, rsync) on a POSIX box; this holds the input itself.
//
//   node --test test/site-refresh-events-key.test.mjs

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { TIMEOUT_FOR_FAKE_GIT } from "./helpers/site-refresh-survey.mjs";
import { fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { awaitListening } from "./spawn-office.mjs";
import { currentCrossing, nextCrossingAt } from "../src/crossings.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = readFileSync(join(ROOT, "deploy", "site-refresh.sh"), "utf8").replace(/\r\n/g, "\n");

const fn = (script, name) => {
  const m = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m"));
  assert.ok(m, `deploy/site-refresh.sh no longer defines ${name}()`);
  return m[0];
};
/** The script's top-level lines that seed the keyed versions from the last state (INDEX_KEYED, and EVENTS_AS_OF / EVENTS_KEYED), verbatim. */
const seeds = (script) => script.split("\n").filter((l) => /^(INDEX_KEYED|EVENTS_AS_OF|EVENTS_KEYED)=/.test(l)).join("\n");

const H = 3_600_000;
const NOW = Date.now();
const EVENT = "host/the-lantern-supper";
const HOST = { household: "host-house", handles: new Set(["host"]) };
const GUEST = { household: "guest-house", handles: new Set(["guest"]) };

let ix, owner, child, base, tmp, events;
before(async () => {
  tmp = tempDir("postmark-pos1654-");
  ix = await indexStore(fixtureTown(), { db: "pos1654_events_key" });
  owner = await ix.store.connect("world2_owner");
  // the event, seeded by the owner as the store holds one scheduled before the hosting stake (the host's own door is not under test)
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', 'The lantern supper', '', 'host', 'host-house', NULL, 100, 200, $2, $3, 'announced', $4, 0, 1, 1)`,
    [EVENT, new Date(NOW + 2 * H), new Date(NOW + 3 * H), JSON.stringify({ doors_open: new Date(NOW + 2 * H).toISOString() })]);
  events = await import("../src/events-store.mjs");
  child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0", "--oauth-db", join(tmp, "oauth.db"), "--roles-db", join(tmp, "roles.db")], {
    env: { ...process.env, ...ix.env, WORLD_GRAPH_NONE: "1", TOWN_CLONE: join(tmp, "no-town-clone"), WORLD_CLONE: join(tmp, "no-world-clone"),
      WORLD_STORE_DB: join(tmp, "no-world.db"), VOICES_LOG: join(tmp, "voices.jsonl"), TOWN_PUSH: "", TOWN_SINGLE_LOG: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) base = `http://127.0.0.1:${m[1]}`; });
  await awaitListening(child);
});
after(async () => {
  if (child && child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  await owner?.end();
  await ix?.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// Run from a file, never as `bash -c <program>` (POS-1717, met when survey() grew): on Windows, node quotes the argument by the MSVC rules and Git Bash's
// runtime re-parses it by its own, and a program whose quotes fall the wrong way (measured: survey() beside net_read() and take_pokes(), 8,102 characters,
// far under the 32,767 limit) reaches bash cut short, "unexpected end of file". test/helpers/site-refresh-survey.mjs runs its programs from a file for the same reason.
let programs = 0;
function bash(src) {
  const file = join(tmp, `program-${++programs}.sh`);
  writeFileSync(file, src);
  return new Promise((ok) => {
    const p = spawn("bash", [file.replace(/\\/g, "/")]);
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
    p.on("close", (status) => ok({ out, err, status }));
  });
}
/** `events_as_of`, verbatim, under `set -Eeuo pipefail`, against `api`. */
const marker = async (api = base) => (await bash(`set -Eeuo pipefail\nAPI=${JSON.stringify(api)}\n${fn(SCRIPT, "events_as_of")}\nout="$(events_as_of)"\nprintf '%s' "$out"`)).out;

// git held still: every answer survey() asks of it is fixed, so the town, site main, the tag and the settlement tags cannot move
const GIT = `git() { case " $* " in *" fetch "*) return 0;; *" tag -l "*) echo release/2026-12-15;; *" ls-remote "*) echo "abc refs/tags/settlement/S1";; *" rev-parse "*) echo 1111111111111111111111111111111111111111;; esac; }`;
const STATE = () => join(tmp, "state.json");
/**
 * One survey() as a tick runs it: the keyed versions seeded from the last state, then the key. `script` is the refresh (a falsifier passes a copy).
 * Week 53's survey() (POS-1522, met here at its take of main) also takes the pokes, may level the index and asks the office's baked-store token: the trigger
 * and the levelling are off as on a box that never set them, and the store key is held off (SITE_REFRESH_STORE_KEY=0), because an event's change can move that
 * token too and this file holds the events marker alone (the script's header: it stands on its own, with the store key on or off).
 * Week 54's survey() (POS-1717) makes its git reads through net_read, under coreutils `timeout`, which cannot run the stub: the helper's stand-in runs it.
 */
async function survey({ api = base, script = SCRIPT } = {}) {
  const r = await bash(["set -Eeuo pipefail", `API=${JSON.stringify(api)}`, `STATE=${JSON.stringify(STATE())}`,
    "TOWN=/nowhere/town SITE=/nowhere/site DATA_BRANCH=main CODE_BRANCH= WORLD_REMOTE=/nowhere/world", GIT, seeds(script),
    "LEVEL_INDEX=0 STORE_KEY=0 STORE_KEYED= POKE_DIR= POKED= PRE_POKED=", 'say() { echo "[site-refresh] $*"; }',
    `NET_SECS=60 NET_WAIT=0 NET_ERR=${JSON.stringify(join(tmp, "net.err").replace(/\\/g, "/"))}`, TIMEOUT_FOR_FAKE_GIT, fn(script, "net_blip"), fn(script, "net_read"),
    fn(script, "take_pokes"), fn(script, "index_as_of"), fn(script, "events_as_of"), fn(script, "survey"), "survey", 'printf \'%s\' "$KEY"'].join("\n"));
  assert.equal(r.status, 0, r.err);
  return r.out;
}
/** What a published build leaves for the next tick: the key, in the state file, as build_once writes it. */
const built = (key) => writeFileSync(STATE(), `{\n "key": "${key}",\n "built_at": "2026-12-15T00:00:00Z"\n}\n`);
const quiet = async (opts) => (await survey(opts)) === JSON.parse(readFileSync(STATE(), "utf8")).key;
const eventsToken = (key) => / events:(\S+)$/.exec(key)?.[1] ?? null;
const minusEvents = (key) => key.replace(/ events:\S+$/, "");

test("THE PRODUCER: the whole calendar says its events' change marker, one plain token, read beside the events; one event's read does not; the body is unchanged", async () => {
  const res = await fetch(`${base}/calendar`);
  assert.equal(res.status, 200);
  const m = res.headers.get("x-postmark-events-as-of");
  assert.match(m, /^\d+:\d+$/, "`<event acts>:<newest event act id>`");
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ["as_of", "coming", "ended", "now", "total"], "the calendar's own keys and nothing more");
  assert.equal((await fetch(`${base}/calendar/${EVENT}`)).headers.get("x-postmark-events-as-of"), null, "the one-event read carries no marker");
  assert.equal(await marker(), m, "the refresh's own events_as_of() reads exactly that header");
  assert.equal(await marker(), m, "and an unchanged record reads the same marker again");
});

// ONE CLOCK (POS-1684). Each act below is stamped with the crossing of the `now` it is handed (events-store.mjs § actRow) and checked by
// the pen against the open window by the process clock (world2-pen.mjs § lateCrossingGuard). Handed `NOW + 60_000` while the wall clock
// still stood before 00:00Z, an act was "a row for crossing 376 … while the open window is 375" and was refused (CI, 17 December). So
// the process clock (node:test's Date mock) is held at the very `now` each act is handed: the pen's open window is the act's crossing.
const clock = (t, start) => {
  t.mock.timers.enable({ apis: ["Date"], now: start });
  return (ms) => { t.mock.timers.setTime(ms); return ms; };
};

/**
 * A reschedule, an RSVP, its withdrawal and a cancellation of `event`, at `base`, `base + 1 min`, `+ 2 min` and `+ 3 min` (the clock
 * held at each): each moves the key's events token and nothing else in it, and once built, the unchanged record is quiet again.
 */
async function eachChangeWakes(t, event, base) {
  const at = clock(t, base);
  built(await survey());                                   // the last build: its key carries the record as it stands
  assert.ok(eventsToken(JSON.parse(readFileSync(STATE(), "utf8")).key), "the key carries the events' marker once the office has said one");
  assert.equal(await quiet(), true, "control: nothing moved, so the tick is quiet");

  const changes = [
    ["a reschedule (the K5 instance)", () => events.hostAtOffice({ event, starts: new Date(base + 4 * H).toISOString(), ends: new Date(base + 5 * H).toISOString(),
      doors_open: new Date(base + 4 * H).toISOString() }, HOST, { now: at(base), env: ix.env })],
    ["an RSVP", () => events.rsvpAtOffice({ event }, GUEST, { now: at(base + 60_000), env: ix.env })],
    ["its withdrawal", () => events.rsvpAtOffice({ event, withdraw: true }, GUEST, { now: at(base + 120_000), env: ix.env })],
    ["a cancellation", () => events.cancelAtOffice({ event }, HOST, { now: at(base + 180_000), env: ix.env })],
  ];
  for (const [what, act] of changes) {
    const before = JSON.parse(readFileSync(STATE(), "utf8")).key;
    await act();
    const key = await survey();
    assert.notEqual(key, before, `${what}: the key moved, so the next tick builds`);
    assert.equal(minusEvents(key), minusEvents(before), `${what}: and only the events token moved (town, site main, the tag, the settlement tags and the index held still)`);
    built(key);
    assert.equal(await quiet(), true, `${what}: once built, the unchanged record is quiet again`);
  }
  const cal = await (await fetch(`${base_()}/calendar`)).json();
  const e = [...cal.now, ...cal.coming, ...cal.ended].find((x) => x.id === event);
  assert.deepEqual([e.starts, e.cancelled, e.rsvps.total], [new Date(base + 4 * H).toISOString(), true, 0], "the calendar the build reads holds every change");
}
const base_ = () => base;   // the office's address (`base` above), named apart from the clock's base

test("EACH CHANGE WAKES THE REFRESH ALONE: a reschedule, an RSVP, its withdrawal and a cancellation each move the key's events token, and nothing else in the key; an unchanged record stays quiet", async (t) => {
  await eachChangeWakes(t, EVENT, NOW);
});

// THE BOUNDARY, ON PURPOSE (POS-1684): the same four changes with the wall clock's next crossing boundary `B` between the RSVP and its
// withdrawal (the reschedule at B − 90 s, the RSVP at B − 30 s, the withdrawal at B + 30 s, the cancellation at B + 90 s), as a CI run
// straddling 00:00Z had them. Each still wakes the refresh alone, and the acts file under the crossings on either side of the line.
test("EACH CHANGE WAKES THE REFRESH ALONE, ACROSS A CROSSING BOUNDARY: the RSVP before the line, its withdrawal and the cancellation after", async (t) => {
  const B = Date.parse(nextCrossingAt(Date.now()));
  const at = B - 90_000;
  const atLine = "host/the-supper-at-the-line";
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', 'The supper at the line', '', 'host', 'host-house', NULL, 30, 40, $2, $3, 'announced', $4, 0, 1, 1)`,
    [atLine, new Date(at + 2 * H), new Date(at + 3 * H), JSON.stringify({ doors_open: new Date(at + 2 * H).toISOString() })]);
  await eachChangeWakes(t, atLine, at);
  const c = currentCrossing(B - 1);
  const { rows } = await owner.query("SELECT action, crossing FROM acts WHERE object = $1 ORDER BY id", [atLine]);
  // the reschedule files the office's own schedule-change notice beside its amendment (POS-1393), in the same crossing; the cancellation
  // files the office's cancellation notice beside its close (POS-1656, week 53's, met here at its take of main), in the same crossing
  assert.deepEqual(rows.map((r) => [r.action, Number(r.crossing)]), [["amend", c], ["announce", c], ["rsvp", c], ["withdraw-rsvp", c + 1], ["close", c + 1], ["announce", c + 1]],
    "the reschedule and the RSVP filed before the line, the withdrawal and the cancellation after it");
});

test("THE FALSIFIER: the same refresh with the events token cut from its key stays quiet through a reschedule (the K5 defect, reproduced)", async () => {
  const cut = SCRIPT.replace("${EVENTS_KEYED:+ events:$EVENTS_KEYED}", "");
  assert.notEqual(cut, SCRIPT, "the cut landed");
  const other = "host/the-second-supper";
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', 'The second supper', '', 'host', 'host-house', NULL, 10, 20, $2, $3, 'announced', $4, 0, 1, 1)`,
    [other, new Date(NOW + 6 * H), new Date(NOW + 7 * H), JSON.stringify({ doors_open: new Date(NOW + 6 * H).toISOString() })]);
  const wasCut = await survey({ script: cut }), wasReal = await survey();
  await events.hostAtOffice({ event: other, starts: new Date(NOW + 8 * H).toISOString(), ends: new Date(NOW + 9 * H).toISOString(),
    doors_open: new Date(NOW + 8 * H).toISOString() }, HOST, { now: NOW, env: ix.env });
  assert.equal(await survey({ script: cut }), wasCut, "without the token, the rescheduled record leaves the key where it was: the tick says quiet (the defect)");
  assert.notEqual(await survey(), wasReal, "and the real refresh's key moves");
});

test("UNAVAILABLE IS NOT A MOVE AND NOT AN EMPTY MARKER: an office that cannot be asked keeps the marker the key last carried, so the tick stays quiet and claims nothing", async () => {
  built(await survey());
  const keyed = eventsToken(JSON.parse(readFileSync(STATE(), "utf8")).key);
  assert.ok(keyed);
  const closed = "http://127.0.0.1:9";                     // nothing listens: refused, as a restarting office is
  assert.equal(await marker(closed), "", "events_as_of prints nothing for an office it cannot ask (and does not fail the run)");
  const key = await survey({ api: closed });
  assert.equal(eventsToken(key), keyed, "the key keeps the last marker, never an empty one");
  assert.match(JSON.parse(readFileSync(STATE(), "utf8")).key, / index:\S+ events:/, "the index token stands before the events token");
  assert.equal(minusEvents(key), minusEvents(JSON.parse(readFileSync(STATE(), "utf8")).key), "and the index version, no longer the key's last token, is kept too");
  assert.equal(await quiet({ api: closed }), true, "so a blip is no rebuild");
  // and a script that has never read one keeps the old key, byte for byte: no state, an office with no header
  rmSync(STATE(), { force: true });
  assert.equal(eventsToken(await survey({ api: closed })), null, "no marker ever read: no events token at all");
});
