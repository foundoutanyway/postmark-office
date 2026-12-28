// events.test.mjs — the calendar (POS-207) and the RSVP's harness (POS-208).
//
// ⚑ THROUGH A JS STUB OF THE STORE. `acts-pen-stub.mjs` is a pen, not a
// Postgres, and the `events` / `event_rsvps` tables below are a Map each. This
// proves the JS: which rows the door writes, which it refuses, what the read
// answers. It proves NOTHING about 026_events.sql itself (its CHECKs, its
// grants, a real ON CONFLICT) — that is the migration's real run on the dev
// sandbox, which is Wright's hand before the merge.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { installActsPen, uninstallActsPen } from "./acts-pen-stub.mjs";
import {
  hostAtOffice, cancelAtOffice, rsvpAtOffice, calendarAtOffice, eventActs, announceAtOffice,
  postAtTown, amendAtTown, closeAtTown, advanceAtTown,
  stakeExecutorForTests, postStakedEvent, closeStakedEvent, nextEventId,
} from "../src/events-store.mjs";

// POS-1035: every new event stakes 20 through the executor, which holds the town lock and signs the ledger. These are the post
// machine's own tests on a stub pen (no town, no store), so the stake is taken in-process here, its ledger landing a no-op: the
// money itself is proved on a real town and store in event-sparks.test.mjs. The row and receipt carry the stake as they would.
const STAKE_IN_PROCESS = async (p, env) => (p.mode === "post"
  ? postStakedEvent(p.handle, p.input, { now: p.now, env, door: p.door,
    stake: { id: await nextEventId(p.handle, p.input?.title, { now: p.now, env }), n: 20, by: p.handle, land: async () => ({}) } })
  : closeStakedEvent(p.handle, p.id, { now: p.now, env, door: p.door, stakeReturn: { n: 20, to: p.handle, land: async () => ({}) } }));
stakeExecutorForTests(STAKE_IN_PROCESS);
import { phaseAt, calendarFrom, judgeInterval, EVENT_MAX_DAYS, FELL_BACK_NO_ECHO, BUDGET_DEFAULT, SECRET_NOTE, ANNOUNCE_TEXT_MAX, scheduleNoticeText, cancellationNoticeText, noticeDay, noticeClock, rsvpPreferenceCounts, rsvpPreferenceLine } from "../src/events.mjs";
import { compareRebuild, dryRun, NEVER_TOUCHED_LINE } from "../world2/tools/events-rebuild.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const H = 3_600_000;
const iso = (t) => new Date(t).toISOString();
// The Machine-Mumble Midge: an independent reading of how the office's notice should write a time (built from the ISO string and Intl, not
// from src's helpers), so the notice tests check the words, not the code against itself. `prev` is the time written just before it, if any.
const ISO_INSTANT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const readable = (v, prev) => {
  const s = iso(Date.parse(v));
  const sec = s.slice(17, 19), ms = s.slice(20, 23);
  const clock = `${s.slice(11, 16)}${ms !== "000" ? `:${sec}.${ms}` : sec !== "00" ? `:${sec}` : ""} UTC`;
  if (prev != null && iso(Date.parse(prev)).slice(0, 10) === s.slice(0, 10)) return clock;
  const day = new Date(s).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return `${day}, ${clock}`;
};

// ── the two tables, in memory ───────────────────────────────────────────────

// `set_config(..., true)` is TRANSACTION-local in Postgres, and the pen stub
// keeps the last value it was given across transactions. So the harness row's
// policy reads the spelling set declared in THIS transaction only: the keys
// set after the last BEGIN the stub was asked, or none.
function txKeys(st) {
  const begin = st.asked.findLastIndex((q) => /^BEGIN/i.test(q));
  const declared = st.asked.slice(begin + 1).some((q) => /set_config\('app\.household_keys'/i.test(q));
  return declared ? st.householdKeys : [];
}

function eventTables() {
  // `posts` and `responses` since 028 (POS-288). `events` is keyed by id and
  // `rsvps` by "event handle" as before, holding rows in the 026 shape, so the
  // assertions below read the calendar exactly as they did: the stub keeps the
  // post-shaped row it was written and answers each view from it.
  const posts = new Map();
  const responses = new Map();
  const harnesses = new Map();   // household_harnesses, by handle
  const stale = new Map();       // POS-1393: a snapshot an unlocked read would still see
  const PC = ["id", "class", "title", "body", "author", "household", "place_mark", "place_x", "place_y",
    "starts", "ends", "state", "fields", "revised", "posted_act", "last_act"];
  const asJson = (v) => (typeof v === "string" ? JSON.parse(v) : v);
  const eventOf = (r) => ({ id: r.id, title: r.title, invitation: r.body, host: r.author, household: r.household,
    place_mark: r.place_mark, place_x: r.place_x, place_y: r.place_y, doors_open: r.fields.doors_open,
    starts: r.starts, ends: r.ends, revised: r.revised, cancelled: r.state === "cancelled",
    hosted_act: r.posted_act, last_act: r.last_act });
  const rsvpOf = (r) => ({ event: r.post, handle: r.handle, household: r.household,
    harness: r.fields.harness, budget: r.fields.budget, fell_back: r.fields.fell_back ?? null, act: r.act });
  // The two views the assertions read, derived on every look (never a second store).
  const events = { get: (id) => (posts.has(id) ? eventOf(posts.get(id)) : undefined), get size() { return posts.size; },
    values: () => [...posts.values()].map(eventOf)[Symbol.iterator](), has: (id) => posts.has(id) };
  // `rsvps` is the event_rsvps view as 106 defines it: the rsvp rows that stand. A withdrawn RSVP keeps its row in `responses`
  // (POS-1451) and is not in this view, exactly as in the store.
  const guestRows = () => [...responses.values()].filter((r) => r.kind === "rsvp" && r.state === "standing");
  const rsvps = { get: (k) => { const [e, h] = k.split(" "); const r = responses.get(`${e} ${h} rsvp`); return r && r.state === "standing" ? rsvpOf(r) : undefined; },
    get size() { return guestRows().length; }, values: () => guestRows().map(rsvpOf)[Symbol.iterator]() };
  // A responses read honours the state clause its SQL carries, and no other: a query without one answers every state.
  const stateClause = (q, p, at) => (/ AND state = \$\d/i.test(q) ? (r) => r.state === p[at] : () => true);
  const also = [
    [/^INSERT INTO posts/i, (q, p) => {
      if (posts.has(p[0])) throw new Error(`duplicate key value violates unique constraint "posts_pkey"`);
      const r = Object.fromEntries(PC.map((k, i) => [k, p[i]]));
      r.fields = asJson(r.fields);
      posts.set(p[0], r);
      return { rows: [], rowCount: 1 };
    }],
    [/^UPDATE posts SET/i, (q, p) => {
      const r = posts.get(p[0]);
      Object.assign(r, { title: p[1], body: p[2], place_mark: p[3], place_x: p[4], place_y: p[5],
        starts: p[6], ends: p[7], state: p[8], fields: asJson(p[9]), revised: p[10], last_act: p[11] });
      return { rows: [], rowCount: 1 };
    }],
    [/FROM posts WHERE id = \$1 AND class = \$2/i, (q, p) => {
      // POS-1393: `stale.get(id)` is the row as a concurrent request saw it BEFORE the other's commit. A read that does not take the row lock
      // (no FOR UPDATE) sees it; a locking read waits for the commit and sees the committed row, as Postgres does.
      const old = !/FOR UPDATE/i.test(q) ? stale.get(p[0]) : undefined;
      if (old) return { rows: [{ ...old, fields: { ...old.fields } }], rowCount: 1 };
      const r = posts.get(p[0]);
      const hit = r && r.class === p[1];
      return { rows: hit ? [{ ...r, fields: { ...r.fields } }] : [], rowCount: hit ? 1 : 0 };
    }],
    [/FROM posts WHERE id LIKE \$1/i, (q, p) => {
      const pre = String(p[0]).replace(/%$/, "");
      const rows = [...posts.values()].filter((r) => r.id.startsWith(pre)).map((r) => ({ id: r.id, state: r.state, ends: r.ends }));
      return { rows, rowCount: rows.length };
    }],
    [/FROM posts WHERE class = \$1 AND ends > \$2 ORDER BY starts, id/i, (q, p) => {
      const rows = [...posts.values()].filter((r) => r.class === p[0] && Date.parse(r.ends) > Date.parse(p[1]))
        .sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts) || a.id.localeCompare(b.id)).map((r) => ({ ...r, fields: { ...r.fields } }));
      return { rows, rowCount: rows.length };
    }],
    [/^INSERT INTO responses/i, (q, p) => {
      if (/address/i.test(q)) throw new Error("responses has no address column (026: it lives on household_harnesses)");
      const [post, handle, household, kind, state, fields, act] = p;
      responses.set(`${post} ${handle} ${kind}`, { post, handle, household, kind, state, fields: asJson(fields), act });
      return { rows: [], rowCount: 1 };
    }],
    // THE HARNESS ROW, with 026's row policy modelled rather than shrugged at:
    // a transaction that declared no spelling set containing the row's
    // household reads nothing and may write nothing — the same answer Postgres
    // gives `office_api` under household_harnesses_read / _insert / _update.
    [/^SELECT kind, address FROM household_harnesses WHERE handle = \$1$/i, (q, p, st) => {
      const r = harnesses.get(p[0]);
      const visible = r && txKeys(st).includes(r.household);
      return { rows: visible ? [{ kind: r.kind, address: r.address }] : [], rowCount: visible ? 1 : 0 };
    }],
    [/^INSERT INTO household_harnesses/i, (q, p, st) => {
      const [handle, household, kind, address, secret, registered_at] = p;
      if (!txKeys(st).includes(household))
        throw new Error('new row violates row-level security policy for table "household_harnesses"');
      if ((kind === "webhook") !== (secret != null)) throw new Error('violates check constraint "household_harnesses_secret"');
      const prev = harnesses.get(handle);
      if (prev && !txKeys(st).includes(prev.household))
        throw new Error('new row violates row-level security policy (USING expression) for table "household_harnesses"');
      harnesses.set(handle, prev
        ? { ...prev, household, kind, address, secret, rotated_at: registered_at }
        : { handle, household, kind, address, secret, registered_at, rotated_at: null });
      return { rows: [], rowCount: 1 };
    }],
    [/^SELECT \* FROM posts WHERE class = \$1 ORDER BY id$/i, (q, p) => {
      const rows = [...posts.values()].filter((r) => r.class === p[0]).sort((a, b) => a.id.localeCompare(b.id)).map((r) => ({ ...r, fields: { ...r.fields } }));
      return { rows, rowCount: rows.length };
    }],
    [/^SELECT \* FROM responses WHERE kind = \$1 ORDER BY post, handle$/i, (q, p) => {
      const rows = [...responses.values()].filter((r) => r.kind === p[0])
        .sort((a, b) => a.post.localeCompare(b.post) || a.handle.localeCompare(b.handle)).map((r) => ({ ...r, fields: { ...r.fields } }));
      return { rows, rowCount: rows.length };
    }],
    // POS-1661: the receipts' count of the standing guests' stored RSVP preferences (events-store.mjs § rsvpPreferencesOf)
    [/^SELECT handle, fields FROM responses WHERE post = \$1 AND kind = \$2 AND state = \$3 ORDER BY handle$/i, (q, p) => {
      const rows = [...responses.values()].filter((r) => r.post === p[0] && r.kind === p[1] && r.state === p[2])
        .map((r) => ({ handle: r.handle, fields: { ...r.fields } })).sort((a, b) => a.handle.localeCompare(b.handle));
      return { rows, rowCount: rows.length };
    }],
    [/SELECT handle FROM responses WHERE post = \$1 AND kind = \$2/i, (q, p) => {
      const st = stateClause(q, p, 2);
      const rows = [...responses.values()].filter((r) => r.post === p[0] && r.kind === p[1] && st(r)).map((r) => ({ handle: r.handle })).sort((a, b) => a.handle.localeCompare(b.handle));
      return { rows, rowCount: rows.length };
    }],
    // Taking an RSVP back (events-store.mjs § withdrawRsvp): the resident's row, and its UPDATE to withdrawn. There is no DELETE
    // handler: the pen holds no DELETE on responses (POS-1451), so a DELETE here fails as it would in the store.
    [/^SELECT post, handle, household, kind, state, fields, act FROM responses WHERE post = \$1 AND handle = \$2 AND kind = \$3$/i, (q, p) => {
      const r = responses.get(`${p[0]} ${p[1]} ${p[2]}`);
      return { rows: r ? [{ ...r, fields: { ...r.fields } }] : [], rowCount: r ? 1 : 0 };
    }],
    [/^UPDATE responses SET state = \$4, act = \$5 WHERE post = \$1 AND handle = \$2 AND kind = \$3$/i, (q, p) => {
      const r = responses.get(`${p[0]} ${p[1]} ${p[2]}`);
      if (r) Object.assign(r, { state: p[3], act: p[4] });
      return { rows: [], rowCount: r ? 1 : 0 };
    }],
    [/FROM responses WHERE post = ANY\(\$1\) AND kind = \$2/i, (q, p) => {
      const st = stateClause(q, p, 2);
      const rows = [...responses.values()].filter((r) => p[0].includes(r.post) && r.kind === p[1] && st(r)).map((r) => ({ post: r.post, handle: r.handle }));
      return { rows, rowCount: rows.length };
    }],
  ];
  return { events, rsvps, posts, responses, harnesses, stale, also };
}

const MARKS = [
  { slug: "current-the-reader/the-snug-harbour", status: "standing", kind: "sited", geometry: { at: { x: -350, y: 4978 }, extent: { w: 30, h: 22 } } },
  { slug: "wright/an-old-porch", status: "retired", kind: "sited", geometry: { at: { x: 5, y: 5 }, extent: { w: 2, h: 2 } } },
  { slug: "wright/a-pin", status: "standing", kind: "sited", geometry: { at: { x: 9, y: 9 }, extent: { w: 0, h: 0 } } },
  { slug: "wright/a-naming", status: "standing", kind: "naming", geometry: null },
];

function setup(opts = {}) {
  const t = eventTables();
  const pen = installActsPen({ marks: MARKS, also: t.also, ...opts });
  return { ...t, pen };
}

const WRIGHT = { household: "starforge", handles: new Set(["wright"]) };
const ERRANT = { household: "errant", handles: new Set(["errant"]) };

const at = (now) => ({ starts: iso(now + 1 * H), ends: iso(now + 3 * H) });
const HOST = (now, place = { mark: "current-the-reader/the-snug-harbour" }) =>
  ({ title: "The Snug Harbour Grand Opening", invitation: "Come down to the water.", place, ...at(now) });

async function refusedWith(p, code, re) {
  await assert.rejects(p, (e) => { assert.equal(e.code, code, `${e.code} ${e.defect}`); if (re) assert.match(e.defect, re); return true; });
}

test.afterEach(() => uninstallActsPen());

// ── THE FALSIFIER (the brief, in order) ─────────────────────────────────────

test("falsifier · a host act with a standing mark answers the id and the absolute point; the calendar moves it coming → now → ended by the office's clock", async () => {
  const { pen } = setup();
  const now = Date.now();
  const r = await hostAtOffice(HOST(now), WRIGHT);
  assert.equal(r.event.id, "wright/the-snug-harbour-grand-opening");
  assert.deepEqual(r.event.place, { mark: "current-the-reader/the-snug-harbour", name: "the-snug-harbour", x: -350, y: 4978 });
  assert.equal(pen.rows().length, 1);
  const act = pen.rows()[0];
  // `post` since POS-288: the household's host writes the post machine's act.
  assert.equal(act.class, "event"); assert.equal(act.action, "post"); assert.equal(act.object, r.event.id);
  assert.equal(act.at_anchor, "current-the-reader/the-snug-harbour", "the act's anchor is the mark (an anchor and an offset, never a bare x,y)");
  assert.deepEqual([act.at_dx, act.at_dy], [0, 0]);

  const before = await calendarAtOffice({}, { now });
  assert.equal(before.coming.length, 1); assert.equal(before.coming[0].phase, "announced");
  assert.equal(before.now.length + before.ended.length, 0);

  const inside = await calendarAtOffice({}, { now: now + 2 * H });
  assert.equal(inside.now.length, 1); assert.equal(inside.now[0].phase, "underway");
  assert.equal(inside.now[0].starts_in_s, -3600); assert.equal(inside.now[0].ends_in_s, 3600);

  const after = await calendarAtOffice({}, { now: now + 4 * H });
  assert.equal(after.ended.length, 1); assert.equal(after.ended[0].phase, "ended");
  assert.equal(after.total, 1);
});

for (const [name, drop] of [["no place", "place"], ["no end", "ends"]]) {
  test(`falsifier · ${name}: refused by name, nothing written`, async () => {
    const { pen, events } = setup();
    const f = HOST(Date.now()); delete f[drop];
    await refusedWith(hostAtOffice(f, WRIGHT), 422, drop === "place" ? /needs a place/ : /needs an end/);
    assert.equal(pen.rows().length, 0, "an act was written for a refused host");
    assert.equal(events.size, 0);
  });
}

test("falsifier · a draft mark as the place is refused — and in the words a mark that does not exist gets, so no draft is confirmed to exist", async () => {
  const { pen } = setup();
  // A draft is a claim, never a `marks` row: the store has no row for it.
  await refusedWith(hostAtOffice(HOST(Date.now(), { mark: "wright/my-private-draft" }), WRIGHT), 422, /^no standing mark "wright\/my-private-draft"$/);
  assert.equal(pen.rows().length, 0);
});

test("refusals · a retired mark, a mark with no extent, a naming mark with no where — each by name, nothing written", async () => {
  const { pen } = setup();
  await refusedWith(hostAtOffice(HOST(Date.now(), { mark: "wright/an-old-porch" }), WRIGHT), 422, /is retired/);
  await refusedWith(hostAtOffice(HOST(Date.now(), { mark: "wright/a-pin" }), WRIGHT), 422, /has no extent/);
  await refusedWith(hostAtOffice(HOST(Date.now(), { mark: "wright/a-naming" }), WRIGHT), 422, /has no extent/);
  assert.equal(pen.rows().length, 0);
});

test("refusals · the interval: end before start, doors after start, already ended, longer than the dial, a time with no zone", async () => {
  const { pen } = setup();
  const now = Date.now();
  const base = HOST(now);
  await refusedWith(hostAtOffice({ ...base, ends: iso(now + 0.5 * H) }, WRIGHT), 422, /ends after it starts/);
  await refusedWith(hostAtOffice({ ...base, doors_open: iso(now + 2 * H) }, WRIGHT), 422, /doors open before the start/);
  await refusedWith(hostAtOffice({ ...base, starts: iso(now - 3 * H), ends: iso(now - 1 * H) }, WRIGHT), 422, /already ended/);
  await refusedWith(hostAtOffice({ ...base, ends: iso(now + (EVENT_MAX_DAYS * 24 + 2) * H) }, WRIGHT), 422, new RegExp(`at most ${EVENT_MAX_DAYS} days`));
  await refusedWith(hostAtOffice({ ...base, starts: "2026-09-26T22:00" }, WRIGHT), 422, /not an instant/);
  assert.equal(pen.rows().length, 0);
});

// POS-1385: the year's-end album runs 13 December to 6 January. Fixed dates and a fixed pre-opening clock, and the numbers are written out
// (not read from EVENT_MAX_DAYS), so restoring the old seven-day cap turns this red.
test("the interval · the year's-end album (13 December to 6 January, 24 days) is hosted and amended on the ordinary path; 31 days is the top and a minute past it is refused", async () => {
  const { pen } = setup();
  const D = 24 * H;
  // (1) the fixed witness: the album's own dates, judged at a fixed clock before it opens. The numbers are literals.
  const before = Date.parse("2026-12-01T12:00:00Z");
  const album = { starts: "2026-12-13T00:00:00Z", ends: "2027-01-06T23:59:00Z" };
  assert.deepEqual(judgeInterval(album, before), { doors_open: "2026-12-13T00:00:00.000Z", starts: "2026-12-13T00:00:00.000Z", ends: "2027-01-06T23:59:00.000Z" });
  assert.doesNotThrow(() => judgeInterval({ starts: "2026-12-13T00:00:00Z", ends: "2027-01-13T00:00:00Z" }, before), "31 days exactly");
  assert.throws(() => judgeInterval({ starts: "2026-12-13T00:00:00Z", ends: "2027-01-13T00:01:00Z" }, before), (e) => e.code === 422 && /at most 31 days/.test(e.defect));
  // (2) the real ordinary path (the pen stamps the office's own clock, so these are relative to it): a 24-day event is hosted and amended
  // within the window, 31 days is the top, and a minute past it is refused on create and on amend.
  const now = Date.now();
  const s = now + 7 * D;
  const long = { title: "A Little Light at Year's End", invitation: "Bring a picture.", place: { mark: "current-the-reader/the-snug-harbour" }, starts: iso(s), ends: iso(s + 24 * D) };
  const { event } = await hostAtOffice(long, WRIGHT, { now });
  const moved = await hostAtOffice({ event: event.id, ends: iso(s + 31 * D) }, WRIGHT, { now });
  assert.deepEqual(moved.amended, ["ends"]);
  await refusedWith(hostAtOffice({ event: event.id, ends: iso(s + 31 * D + 60_000) }, WRIGHT, { now }), 422, /at most 31 days/);
  await refusedWith(hostAtOffice({ ...long, title: "Thirty-one days and a minute", ends: iso(s + 31 * D + 60_000) }, WRIGHT, { now }), 422, /at most 31 days/);
  assert.deepEqual(pen.rows().map((a) => a.action), ["post", "amend", "announce"], "post, amend and (POS-1393) the office's notice for the moved end; the refusals wrote nothing");
  assert.equal(JSON.parse(pen.rows()[2].payload).office, true, "the third row is the office's own schedule-change notice (POS-1393)");
});

test("a point place: the payload keeps the absolute point, the act anchors to the world with the point as its offset", async () => {
  const { pen } = setup();
  const r = await hostAtOffice(HOST(Date.now(), { at: { x: 120, y: 64 } }), WRIGHT);
  assert.deepEqual(r.event.place, { mark: null, name: null, x: 120, y: 64 });
  const act = pen.rows()[0];
  assert.equal(act.at_anchor, "the-town/let-there-be-light");
  assert.deepEqual([act.at_dx, act.at_dy], [120, 64]);
  assert.deepEqual(JSON.parse(act.payload).place, { mark: null, x: 120, y: 64 });
});

// ── phase, at fixed clocks ──────────────────────────────────────────────────

test("phase · announced, doors-open, underway, ended, at the instants that divide them", () => {
  const e = { doors_open: "2026-09-26T21:30:00.000Z", starts: "2026-09-26T22:00:00.000Z", ends: "2026-09-27T02:00:00.000Z" };
  const t = (s) => Date.parse(s);
  assert.equal(phaseAt(e, t("2026-09-26T21:29:59Z")), "announced");
  assert.equal(phaseAt(e, t("2026-09-26T21:30:00Z")), "doors-open");
  assert.equal(phaseAt(e, t("2026-09-26T22:00:00Z")), "underway");
  assert.equal(phaseAt(e, t("2026-09-27T02:00:00Z")), "ended");
  // doors_open defaults to starts: announced straight to underway
  const d = judgeInterval({ starts: e.starts, ends: e.ends }, t("2026-09-26T00:00:00Z"));
  assert.equal(d.doors_open, e.starts);
});

// ── amend, cancel ───────────────────────────────────────────────────────────

test("amend · host with event: changes only what was sent, counts the revision, keeps every revision in the act log", async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  const r = await hostAtOffice({ event: event.id, ends: iso(now + 4 * H) }, WRIGHT);
  assert.deepEqual(r.amended, ["ends"]);
  assert.equal(r.event.revised, 1);
  assert.equal(r.event.title, "The Snug Harbour Grand Opening");
  // until POS-1393: ["post", "amend"]. Moving the end is a time amendment, so the office's own notice follows the amend act (the amend act itself is unchanged)
  assert.deepEqual(pen.rows().map((a) => a.action), ["post", "amend", "announce"]);
  assert.deepEqual(Object.keys(JSON.parse(pen.rows()[1].payload)).sort(), ["changed", "ends", "post"], "the amend act carries only the field that changed");
  // someone else's event is not theirs to change
  await refusedWith(hostAtOffice({ event: event.id, title: "mine now" }, ERRANT), 403, /not yours to change/);
  assert.equal(pen.rows().length, 3);
});

test("cancel · stays on the calendar marked cancelled; its id is not reused — the same title mints -2", async () => {
  setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  const c = await cancelAtOffice({ event: event.id }, WRIGHT);
  assert.equal(c.event.cancelled, true);
  const cal = await calendarAtOffice({}, { now });
  assert.equal(cal.coming[0].cancelled, true);
  const again = await hostAtOffice(HOST(now), WRIGHT);
  assert.equal(again.event.id, `${event.id}-2`);
  await refusedWith(rsvpAtOffice({ event: event.id }, ERRANT), 409, /was cancelled/);
});

// POS-909 · the calendar's `now`: live events lead, cancelled ones follow. All inputs invented, the clock fixed.
const CAL_NOW = Date.parse("2030-01-02T12:00:00Z");
const calRow = (id, starts, ends, state = "announced", opts = {}) => ({
  id, title: id, body: "", author: "test-host", household: "test-house", place_mark: null, place_x: 1, place_y: 2,
  starts, ends, revised: 0, state, fields: { doors_open: opts.doors_open ?? starts }, class: "event",
});
const ids = (list) => list.map((e) => e.id);

test("POS-909 calendar · in `now` a live event leads a cancelled one that started earlier; the cancelled one stays listed, marked, in its phase; coming and ended keep their order", () => {
  const rows = [
    calRow("test-host/cancelled-early", "2030-01-02T09:00:00Z", "2030-01-02T15:00:00Z", "cancelled"),
    calRow("test-host/live-late", "2030-01-02T11:00:00Z", "2030-01-02T15:00:00Z"),
    calRow("test-host/live-early", "2030-01-02T10:00:00Z", "2030-01-02T15:00:00Z"),
    // the same start as live-late: the id tiebreaker holds inside each partition
    calRow("test-host/cancelled-tie-b", "2030-01-02T11:00:00Z", "2030-01-02T15:00:00Z", "cancelled"),
    calRow("test-host/cancelled-tie-a", "2030-01-02T11:00:00Z", "2030-01-02T15:00:00Z", "cancelled"),
    calRow("test-host/cancelled-doors", "2030-01-02T12:30:00Z", "2030-01-02T15:00:00Z", "cancelled", { doors_open: "2030-01-02T11:30:00Z" }),
    // coming: a cancelled one earlier than a live one stays in time order
    calRow("test-host/coming-cancelled", "2030-01-03T10:00:00Z", "2030-01-03T12:00:00Z", "cancelled"),
    calRow("test-host/coming-live", "2030-01-03T11:00:00Z", "2030-01-03T12:00:00Z"),
    // ended: inside and outside the 7-day list, a cancelled one among them
    calRow("test-host/ended-new", "2030-01-02T07:00:00Z", "2030-01-02T08:00:00Z"),
    calRow("test-host/ended-cancelled", "2029-12-30T07:00:00Z", "2029-12-30T08:00:00Z", "cancelled"),
    calRow("test-host/ended-old", "2029-12-01T07:00:00Z", "2029-12-01T08:00:00Z"),
  ];
  const cal = calendarFrom(rows, new Map(), CAL_NOW);
  assert.deepEqual(ids(cal.now), [
    "test-host/live-early", "test-host/live-late",
    "test-host/cancelled-early", "test-host/cancelled-tie-a", "test-host/cancelled-tie-b", "test-host/cancelled-doors",
  ]);
  assert.equal(cal.now[0].cancelled, false);
  assert.deepEqual(cal.now.map((e) => e.cancelled), [false, false, true, true, true, true], "every cancelled one stays listed and marked");
  // until POS-1655 the cancelled four read the clock's phase too (underway ×3, doors-open): a cancelled event now says so, in the same list and place
  assert.deepEqual(cal.now.map((e) => e.phase), ["underway", "underway", "cancelled", "cancelled", "cancelled", "cancelled"], "the live ones keep the clock's phase");
  assert.deepEqual(ids(cal.coming), ["test-host/coming-cancelled", "test-host/coming-live"], "coming stays in time order, cancelled in place");
  assert.equal(cal.coming[0].cancelled, true);
  assert.deepEqual(ids(cal.ended), ["test-host/ended-new", "test-host/ended-cancelled"], "ended: newest end first, 7 days, cancelled still there");
  assert.equal(cal.total, 10, "total counts every listed event once");
});

test("POS-909 calendar · a cancelled event alone in its window is still listed and marked in `now`; with no cancelled event nothing about `now` changes", () => {
  const lone = calendarFrom([calRow("test-host/lone", "2030-01-02T10:00:00Z", "2030-01-02T15:00:00Z", "cancelled")], new Map(), CAL_NOW);
  assert.deepEqual(lone.now.map((e) => [e.id, e.cancelled, e.phase]), [["test-host/lone", true, "cancelled"]], "listed in `now` by its interval, its phase cancelled (POS-1655)");
  assert.equal(lone.total, 1);
  const live = ["b", "a", "c"].map((s, i) => calRow(`test-host/live-${s}`, `2030-01-02T1${i}:00:00Z`, "2030-01-02T15:00:00Z"));
  assert.deepEqual(ids(calendarFrom(live, new Map(), CAL_NOW).now), ["test-host/live-b", "test-host/live-a", "test-host/live-c"], "all live: starts order, as before");
});

// POS-1655 · a cancelled event has no live countdown (week 52's K6, CrimsonLace, 15 December: `cancelled: true`, `state: cancelled`,
// `phase: announced`, and countdowns to a start that would not happen). Its phase says cancelled and both countdowns are null, and the calendar
// still lists it where its interval puts it. All inputs invented, the clock fixed. Restoring the clock's phase and countdowns on a cancelled
// event reds P1 and P2; grouping the lists by the displayed phase drops every cancelled event from them and reds P1's membership.
const CHANGED_BY_CANCELLING = ["id", "phase", "starts_in_s", "ends_in_s", "cancelled", "state"];
const besides = (v) => Object.fromEntries(Object.entries(v).filter(([k]) => !CHANGED_BY_CANCELLING.includes(k)));

test("POS-1655 P1 calendar · a cancelled event reads phase cancelled with null countdowns, and stays on its interval's list beside its live twin: coming, now, ended, the 7-day retention", () => {
  // each pair: a live event and its cancelled twin, the same in everything but id and state
  const pair = (slug, starts, ends, opts) => [calRow(`test-host/${slug}-live`, starts, ends, "announced", opts), calRow(`test-host/${slug}-cancelled`, starts, ends, "cancelled", opts)];
  const rows = [
    ...pair("coming", "2030-01-03T10:00:00Z", "2030-01-03T12:00:00Z"),
    ...pair("doors", "2030-01-02T12:30:00Z", "2030-01-02T15:00:00Z", { doors_open: "2030-01-02T11:30:00Z" }),
    ...pair("underway", "2030-01-02T10:00:00Z", "2030-01-02T15:00:00Z"),
    ...pair("ended", "2029-12-30T07:00:00Z", "2029-12-30T08:00:00Z"),
    ...pair("long-ended", "2029-12-01T07:00:00Z", "2029-12-01T08:00:00Z"),
  ].map((r) => ({ ...r, title: r.id.replace(/-(live|cancelled)$/, "") }));
  const cal = calendarFrom(rows, new Map([["test-host/underway-cancelled", ["errant"]], ["test-host/underway-live", ["errant"]]]), CAL_NOW);
  // MEMBERSHIP: the interval's, so every cancelled twin is on its live twin's list, and ordered as POS-909 orders it
  assert.deepEqual(ids(cal.coming), ["test-host/coming-cancelled", "test-host/coming-live"], "coming: by starts, the id breaking the tie, as before");
  assert.deepEqual(ids(cal.now), ["test-host/underway-live", "test-host/doors-live", "test-host/underway-cancelled", "test-host/doors-cancelled"], "now: live first, then cancelled, each by starts (POS-909)");
  assert.deepEqual(ids(cal.ended), ["test-host/ended-cancelled", "test-host/ended-live"], "ended within 7 days, the cancelled one too, by end and then id");
  assert.equal(cal.total, 8, "past the 7-day list, cancelled or not, neither is listed: retention is unchanged");
  const all = [...cal.coming, ...cal.now, ...cal.ended];
  for (const v of all.filter((e) => e.cancelled)) {
    assert.equal(v.phase, "cancelled", `${v.id}: phase says cancelled`);
    assert.equal(v.starts_in_s, null, `${v.id}: no countdown to its start`);
    assert.equal(v.ends_in_s, null, `${v.id}: nor to its end`);
    assert.equal(v.state, "cancelled");
    const twin = all.find((e) => e.id === v.id.replace(/-cancelled$/, "-live"));
    assert.deepEqual(besides(v), besides(twin), `${v.id}: its schedule, place, guests, revisions and announcements are its live twin's`);
  }
  // THE CONTROL: the live twins answer exactly as before, the clock's phase and the integer countdowns at the fixed now
  const live = Object.fromEntries(all.filter((e) => !e.cancelled).map((e) => [e.id, [e.phase, e.starts_in_s, e.ends_in_s]]));
  assert.deepEqual(live, {
    "test-host/coming-live": ["announced", 22 * 3600, 24 * 3600],
    "test-host/doors-live": ["doors-open", 30 * 60, 3 * 3600],
    "test-host/underway-live": ["underway", -2 * 3600, 3 * 3600],
    "test-host/ended-live": ["ended", -(3 * 24 + 5) * 3600, -(3 * 24 + 4) * 3600],
  });
});

test("POS-1655 P2 office · the real calendar read of a cancelled event: phase cancelled, both countdowns null, and everything else as it stood the moment before", async () => {
  setup();
  // ONE instant, captured once and handed to every act and read (the pen refuses a crossing ahead of the open window, so it is today's)
  const FIXED = Math.floor(Date.now() / 60000) * 60000;
  const { event } = await hostAtOffice(HOST(FIXED), WRIGHT, { now: FIXED });
  const control = (await hostAtOffice({ ...HOST(FIXED), title: "The Snug Harbour Second Night" }, WRIGHT, { now: FIXED })).event;
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/errant-1655" } }, ERRANT, { fetchImpl: echoing([]), mintSecret: () => SECRET_A, now: FIXED });
  await announceAtOffice({ event: event.id, text: "Bring a lamp." }, WRIGHT, { now: FIXED + 1000, env: noCap() });
  const READ_AT = FIXED + 30 * 60 * 1000;   // half an hour on: the start is 30 minutes away, the end 2 h 30 min
  const before = (await calendarAtOffice({ event: event.id }, { now: READ_AT })).event;
  assert.equal(before.phase, "announced");
  const cancelled = await cancelAtOffice({ event: event.id }, WRIGHT);
  assert.equal(cancelled.event.phase, "cancelled", "the cancellation's own answer reads it too");
  assert.equal(cancelled.event.starts_in_s, null);
  const one = (await calendarAtOffice({ event: event.id }, { now: READ_AT })).event;
  assert.equal(one.cancelled, true);
  assert.equal(one.state, "cancelled");
  assert.equal(one.phase, "cancelled", "not `announced` beside `cancelled: true`");
  assert.equal(one.starts_in_s, null, "no countdown to a start that will not happen");
  assert.equal(one.ends_in_s, null);
  // POS-1656 (week 53's, met here at its take of main): the cancellation records one office notice, the announcements' last; it alone is added
  const notice = one.announcements.at(-1);
  assert.deepEqual([one.announcements.length, notice.office, notice.text], [before.announcements.length + 1, true, cancellationNoticeText({ title: before.title })],
    "the cancellation's one office notice is added to the announcements");
  assert.deepEqual(besides({ ...one, announcements: one.announcements.slice(0, -1) }), besides(before),
    "its schedule, place, guest list, revisions and the announcements before the notice stand as they were");
  assert.deepEqual([one.starts, one.ends, one.doors_open], [before.starts, before.ends, before.doors_open], "the actual schedule is kept");
  assert.deepEqual(one.rsvps.residents, ["errant"]);
  assert.equal(one.announcements.at(-2).text, "Bring a lamp.");
  // the whole calendar lists it where its interval does, and its uncancelled neighbour is the control
  const cal = await calendarAtOffice({}, { now: READ_AT });
  const listed = cal.coming.find((e) => e.id === event.id);
  assert.ok(listed, "still on the calendar's coming list, marked");
  assert.deepEqual([listed.phase, listed.starts_in_s, listed.ends_in_s], ["cancelled", null, null]);
  const ctl = cal.coming.find((e) => e.id === control.id);
  assert.deepEqual([ctl.phase, ctl.starts_in_s, ctl.ends_in_s, ctl.cancelled], ["announced", 30 * 60, 150 * 60, false], "the uncancelled event counts down as before");
});

test("a second host of a STANDING event's title is refused and pointed at the amendment", async () => {
  const { pen } = setup();
  const now = Date.now();
  await hostAtOffice(HOST(now), WRIGHT);
  await refusedWith(hostAtOffice(HOST(now), WRIGHT), 409, /already host/);
  assert.equal(pen.rows().length, 1);
});

// ── the RSVP (POS-208) ──────────────────────────────────────────────────────

const echoing = (seen) => async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return { status: 200, text: async () => JSON.parse(init.body).nonce }; };
const silent = (seen) => async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return { status: 200, text: async () => "ok" }; };

test("falsifier · a webhook that echoes lands as webhook; one that does not lands on the guest list and says so", async () => {
  const { rsvps, harnesses } = setup();
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  const seen = [];
  const ok = await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/postmark" }, budget: 9 }, ERRANT, { fetchImpl: echoing(seen) });
  assert.equal(ok.harness.kind, "webhook"); assert.equal(ok.harness.url, "https://hooks.example.org/postmark");
  assert.equal(ok.budget, 9); assert.equal(ok.fell_back, undefined);
  assert.equal(seen.length, 1, "the url is challenged exactly once"); assert.match(seen[0].body.nonce, /^[0-9a-f]{32}$/);

  const no = await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/deaf" } }, WRIGHT, { fetchImpl: silent([]) });
  assert.equal(no.harness, null); assert.equal(no.fell_back, FELL_BACK_NO_ECHO);
  assert.match(no.receipt, /the webhook was not registered .* so you are on the guest list with no wakes/);
  assert.equal(no.budget, BUDGET_DEFAULT);
  // an unechoed URL is never registered: nothing a later wake could read
  assert.equal(harnesses.has("wright"), false);
  assert.equal(no.secret, undefined, "a webhook that did not echo is minted no secret");
  assert.equal(rsvps.get(`${event.id} wright`).harness, "mail");
});

test("wrong-door RSVP hints lead to a household guest-list entry", async (t) => {
  const oldFlag = process.env.WORLD_APEX;
  process.env.WORLD_APEX = "1";
  t.after(() => {
    if (oldFlag === undefined) delete process.env.WORLD_APEX;
    else process.env.WORLD_APEX = oldFlag;
  });
  const { worldApex } = await import("../src/world-apex.mjs");
  const { townApex, TOWN_TOOL } = await import("../src/town-apex.mjs");
  const { householdApex } = await import("../src/household-apex.mjs");
  const { validateArgs } = await import("../src/validate-args.mjs");
  const { rsvps } = setup();
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  const args = { do: "rsvp", args: { event: event.id } };
  for (const reply of [await worldApex(args, ERRANT), await townApex(args, ERRANT), validateArgs(TOWN_TOOL, args)]) {
    assert.equal(reply.error, "bounce");
    assert.match(reply.hint, /household \{ do: "rsvp", args: \{ event: "<host>\/<slug>" \} \}/);
  }
  assert.equal(rsvps.get(`${event.id} errant`), undefined);
  const joined = await householdApex(args, ERRANT, { canWrite: true });
  assert.match(joined.result.receipt, /on the guest list/);
  assert.ok(rsvps.get(`${event.id} errant`));
});

test("rsvp · no harness is the guest list; letta is refused by name (removed 2026-09-27); a budget past the dial and a private url are refused by name", async () => {
  const { pen } = setup();
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  const m = await rsvpAtOffice({ event: event.id }, ERRANT);
  // mail is not offered (Keemin 2026-09-27): the receipt names no harness and
  // promises nothing but the guest list
  assert.equal(m.harness, null); assert.equal(m.budget, 6);
  assert.match(m.receipt, /you are on the guest list$/);
  assert.match(m.wakes_note, /^You are on the guest list\. Nothing is sent to you/);
  assert.equal(m.budget_note, undefined, "a guest-list RSVP carries no wake budget note");
  const n = pen.rows().length;
  await refusedWith(rsvpAtOffice({ event: event.id, harness: { kind: "letta", conversation: "conv-4f2a" } }, ERRANT), 422, /letta is not offered/);
  await refusedWith(rsvpAtOffice({ event: event.id, budget: 61 }, ERRANT), 422, /1 to 60/);
  await refusedWith(rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://127.0.0.1/x" } }, ERRANT), 422, /private address/);
  await refusedWith(rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "http://hooks.example.org/x" } }, ERRANT), 422, /https/);
  await refusedWith(rsvpAtOffice({ event: event.id, harness: { kind: "mail", url: "https://x.example" } }, ERRANT), 422, /does not take: url/);
  assert.equal(pen.rows().length, n);
});

test("the act carries no address: a webhook url never reaches `acts` (the table the notary exports)", async () => {
  const { pen } = setup();
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/secret-path" } }, ERRANT, { fetchImpl: echoing([]) });
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/private-77" } }, WRIGHT, { fetchImpl: echoing([]) });
  const text = JSON.stringify(pen.rows());
  assert.doesNotMatch(text, /secret-path|private-77/);
});

test("the public read carries no harness, url, conversation or budget — only who RSVPed", async () => {
  setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/secret-path" }, budget: 7 }, ERRANT, { fetchImpl: echoing([]) });
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/private-77" } }, WRIGHT, { fetchImpl: echoing([]) });
  for (const read of [await calendarAtOffice({}, { now }), await calendarAtOffice({ event: event.id }, { now })]) {
    const text = JSON.stringify(read);
    assert.doesNotMatch(text, /secret-path|private-77|harness|budget|webhook/);
  }
  const one = await calendarAtOffice({ event: event.id }, { now });
  assert.deepEqual(one.event.rsvps, { total: 2, residents: ["errant", "wright"] });
});

test("the acting resident · handle names which of your residents acts; one resident is the default; several are asked for by name; another house's is refused", async () => {
  const { pen } = setup();
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  const TWO = { household: "errant", handles: new Set(["errant", "pica"]) };
  const n = pen.rows().length;
  await refusedWith(rsvpAtOffice({ event: event.id }, TWO), 422, /which of your residents/);
  await refusedWith(rsvpAtOffice({ event: event.id, handle: "wright" }, TWO), 403, /not one of your residents/);
  assert.equal(pen.rows().length, n, "a refused rsvp wrote nothing");
  const r = await rsvpAtOffice({ event: event.id, handle: "pica" }, TWO);
  assert.equal(r.handle, "pica");
  assert.equal(pen.rows().at(-1).actor, "pica");
  const { APEX_ONLY_FIELDS, householdApex } = await import("../src/household-apex.mjs");
  for (const a of ["host", "cancel-event", "rsvp"]) assert.ok(APEX_ONLY_FIELDS[a].properties.handle, `${a} declares handle`);
  // AT THE DOOR, not only at the store: household { do: "rsvp" } with a key
  // holding two residents and no handle is refused by name, and writes nothing.
  const door = await householdApex({ do: "rsvp", args: { event: event.id } }, TWO, {});
  assert.equal(door.code, 422); assert.equal(door.defect, "which of your residents?");
  const named = await householdApex({ do: "rsvp", args: { event: event.id, handle: "errant" } }, TWO, {});
  assert.equal(named.result?.handle, "errant", JSON.stringify(named).slice(0, 300));
  assert.equal(pen.rows().at(-1).actor, "errant");
});

// ── the harness row (POS-208, ruled 2026-09-25) ─────────────────────────────

const SECRET_A = "a".repeat(64);
const SECRET_B = "b".repeat(64);
const secrets = (...list) => () => list.shift();

test("falsifier · a webhook that echoes: the secret rides the receipt once, the harness row holds it, the act holds neither address nor secret; the same url again is not challenged and shows no secret", async () => {
  const { pen, harnesses, rsvps } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT);
  const b = await hostAtOffice({ ...HOST(now), title: "Reading by the lamp" }, WRIGHT);
  const URL_ = "https://hooks.example.org/errant-path";
  const seen = [];
  const mint = secrets(SECRET_A, SECRET_B);
  const first = await rsvpAtOffice({ event: a.event.id, harness: { kind: "webhook", url: URL_ } }, ERRANT, { fetchImpl: echoing(seen), mintSecret: mint });
  assert.equal(first.secret, SECRET_A);
  assert.equal(first.secret_note, SECRET_NOTE);
  assert.match(first.secret_note, /^shown once; not shown again/);
  assert.equal(seen.length, 1);
  const row = harnesses.get("errant");
  assert.deepEqual({ kind: row.kind, address: row.address, secret: row.secret, household: row.household, rotated_at: row.rotated_at },
    { kind: "webhook", address: URL_, secret: SECRET_A, household: "solo:errant", rotated_at: null });
  const rsvpAct = pen.rows().at(-1);
  assert.equal(rsvpAct.action, "rsvp");
  assert.deepEqual(JSON.parse(rsvpAct.payload), { event: a.event.id, harness: "webhook", budget: BUDGET_DEFAULT });
  assert.doesNotMatch(JSON.stringify(pen.rows()), new RegExp(`errant-path|${SECRET_A}`), "an act carries the url or the secret");
  assert.doesNotMatch(JSON.stringify([...rsvps.values()]), new RegExp(`errant-path|${SECRET_A}`), "event_rsvps carries the url or the secret");

  const again = await rsvpAtOffice({ event: b.event.id, harness: { kind: "webhook", url: URL_ } }, ERRANT, { fetchImpl: echoing(seen), mintSecret: mint });
  assert.equal(seen.length, 1, "the same url for the same resident was challenged a second time");
  assert.equal(again.secret, undefined, "a reused registration showed its secret again");
  assert.match(again.harness_note, /not challenged again/);
  assert.equal(again.harness.kind, "webhook");
  assert.equal(harnesses.get("errant").secret, SECRET_A, "the reuse re-minted");
  assert.doesNotMatch(JSON.stringify(again), new RegExp(SECRET_A));
});

test("rotation · a different url is challenged again and re-mints, stamping rotated_at; mail stores nothing and leaves the row alone", async () => {
  const { harnesses } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  const seen = [];
  const mint = secrets(SECRET_A, SECRET_B);
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/one" } }, ERRANT, { fetchImpl: echoing(seen), mintSecret: mint, now });
  const moved = await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/two" } }, ERRANT, { fetchImpl: echoing(seen), mintSecret: mint, now: now + 1000 });
  assert.equal(seen.length, 2); assert.equal(seen[1].url, "https://hooks.example.org/two");
  assert.equal(moved.secret, SECRET_B);
  const r = harnesses.get("errant");
  assert.equal(r.address, "https://hooks.example.org/two"); assert.equal(r.secret, SECRET_B);
  assert.equal(r.rotated_at, new Date(now + 1000).toISOString());

  // a different url that does NOT echo falls back to mail and leaves the registration as it was
  const deaf = await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/deaf" } }, ERRANT, { fetchImpl: silent([]), mintSecret: mint });
  assert.equal(deaf.fell_back, FELL_BACK_NO_ECHO); assert.equal(deaf.secret, undefined);
  assert.equal(harnesses.get("errant").address, "https://hooks.example.org/two");

  const mail = await rsvpAtOffice({ event: event.id }, ERRANT);
  assert.equal(mail.harness, null);
  assert.equal(harnesses.get("errant").secret, SECRET_B, "a mail RSVP touched the harness row");

  const m = await rsvpAtOffice({ event: event.id }, { household: "pica", handles: new Set(["pica"]) });
  assert.equal(m.harness, null);
  assert.equal(harnesses.has("pica"), false, "a mail RSVP stored a harness row");
});

test("the row policy · the harness row is read and written only inside a transaction that declared the resident's household", async () => {
  const { pen, harnesses } = setup();
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/c-1" } }, ERRANT, { fetchImpl: echoing([]) });
  // every query that named the table ran after solo:errant was declared
  const asked = pen.asked();
  const touches = asked.map((q, i) => [q, i]).filter(([q]) => /household_harnesses/.test(q));
  assert.equal(touches.length, 2, "one read and one upsert");
  for (const [q, i] of touches) {
    const begin = asked.slice(0, i).findLastIndex((x) => /^BEGIN/.test(x));
    const declared = asked.slice(begin + 1, i).some((x) => /set_config\('app\.household_keys'/.test(x));
    assert.ok(declared, `a harness query ran in a transaction that declared no spelling set: ${q.slice(0, 80)}`);
  }
  assert.deepEqual(pen.state.householdKeys, ["solo:errant"]);
  // another household's row is invisible to this one: seed one and read as errant
  harnesses.set("pica", { handle: "pica", household: "solo:pica", kind: "webhook", address: "https://hooks.example.org/pica", secret: "p".repeat(64), registered_at: "x", rotated_at: null });
  const again = await rsvpAtOffice({ event: event.id, handle: "errant", harness: { kind: "webhook", url: "https://hooks.example.org/pica" } }, ERRANT, { fetchImpl: echoing([]) });
  assert.equal(again.harness.url, "https://hooks.example.org/pica");
  assert.equal(harnesses.get("pica").secret, "p".repeat(64), "errant's write reached pica's row");
  assert.equal(harnesses.get("errant").address, "https://hooks.example.org/pica");
});

test("the secret never enters a log line or an error: a failing write after the mint answers the pen's fixed sentence", async () => {
  const { pen } = setup({ failOn: (q) => /^INSERT INTO responses/i.test(q) });
  const { event } = await hostAtOffice(HOST(Date.now()), WRIGHT);
  const lines = [];
  const keep = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(keep)) console[k] = (...a) => { lines.push(a.map(String).join(" ")); };
  let err;
  try {
    await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/x" } }, ERRANT, { fetchImpl: echoing([]), mintSecret: () => SECRET_A })
      .catch((e) => { err = e; });
    await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/y" } }, WRIGHT, { fetchImpl: echoing([]), mintSecret: () => SECRET_B }).catch((e) => e);
  } finally { Object.assign(console, keep); }
  assert.equal(err?.code, 503);
  assert.match(err.defect, /nothing was written, and nothing was lost/);
  const text = JSON.stringify({ defect: err.defect, hint: err.hint, message: err.message, stack: err.stack, keys: Object.entries(err) }) + lines.join("\n");
  assert.doesNotMatch(text, new RegExp(`${SECRET_A}|${SECRET_B}`));
  assert.ok(pen.state.rolledBack >= 1, "the failing write was not rolled back");
});

// ── the rebuild ─────────────────────────────────────────────────────────────

test("rebuild · the tables equal what the act log alone derives — and a hand-edited row is caught", async () => {
  const { pen, posts, responses } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT);
  await hostAtOffice({ event: a.event.id, title: "The Snug Harbour, opened" }, WRIGHT);
  const b = await hostAtOffice({ ...HOST(now, { at: { x: 1, y: 2 } }), title: "Reading by the lamp" }, WRIGHT);
  await cancelAtOffice({ event: b.event.id }, WRIGHT);
  await rsvpAtOffice({ event: a.event.id, harness: { kind: "webhook", url: "https://hooks.example.org/c1" } }, ERRANT, { fetchImpl: echoing([]) });
  await rsvpAtOffice({ event: a.event.id, budget: 3 }, ERRANT);   // a second RSVP replaces the first
  const acts = await eventActs(pen);
  // 6 until POS-1656: the cancellation now also records its office notice, an announce act, which no table derives from (the rebuild reads it
  // as the log's and changes no row for it)
  assert.equal(acts.length, 7);
  const stored = () => ({ posts: [...posts.values()], responses: [...responses.values()] });
  const ok = compareRebuild(stored(), acts);
  assert.deepEqual(ok.drift, []); assert.equal(ok.equal, true);
  assert.deepEqual(ok.counts, { acts: 7, posts: 2, responses: 1 });
  posts.get(a.event.id).title = "edited by hand";
  const bad = compareRebuild(stored(), acts);
  assert.equal(bad.equal, false);
  assert.match(bad.drift[0], /title: stored "edited by hand"/);
});

// The column lists, read from the migrations, so a column added there and not
// compared here reds rather than passing as "equal": 026 creates the tables,
// and 028 renames them (events → posts, event_rsvps → responses) and renames,
// adds and drops columns, each an ALTER this reads back in order.
function columnsOf(table) {
  const read = (f) => readFileSync(join(HERE, "..", "world2", "schema", f), "utf8").replace(/\r\n/g, "\n");
  const born = { posts: "events", responses: "event_rsvps" }[table] ?? table;
  const body = new RegExp(`CREATE TABLE IF NOT EXISTS ${born} \\(([\\s\\S]*?)\\n\\);`).exec(read("026_events.sql"))[1];
  let cols = body.split("\n").map((l) => l.trim()).filter((l) => /^[a-z_]+\s/.test(l) && !/^(CONSTRAINT|PRIMARY)\b/i.test(l)).map((l) => l.split(/\s+/)[0]);
  if (born === table) return cols;
  for (const m of read("028_posts.sql").matchAll(new RegExp(`ALTER TABLE ${table} (RENAME COLUMN (\\w+) TO (\\w+)|ADD COLUMN (\\w+)|DROP COLUMN (\\w+))`, "g"))) {
    if (m[2]) cols = cols.map((c) => (c === m[2] ? m[3] : c));
    else if (m[4]) cols.push(m[4]);
    else cols = cols.filter((c) => c !== m[5]);
  }
  return cols;
}

test("rebuild · restores and compares EVERY column of posts and responses — a hand edit to any one of them is caught", async () => {
  const { pen, posts, responses } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT);
  await rsvpAtOffice({ event: a.event.id, harness: { kind: "webhook", url: "https://hooks.example.org/z" } }, ERRANT, { fetchImpl: echoing([]) });
  const acts = await eventActs(pen);
  const evCols = columnsOf("posts"), rsCols = columnsOf("responses");
  assert.deepEqual([...evCols].sort(), ["author", "body", "class", "ends", "fields", "household", "id", "last_act", "place_mark",
    "place_x", "place_y", "posted_act", "revised", "starts", "state", "title"], `${evCols}`);
  assert.deepEqual([...rsCols].sort(), ["act", "fields", "handle", "household", "kind", "post", "state"], `${rsCols}`);
  assert.ok(!rsCols.includes("address"), "responses has an address column");
  const fresh = () => ({ posts: [...posts.values()].map((r) => ({ ...r, fields: { ...r.fields } })),
    responses: [...responses.values()].map((r) => ({ ...r, fields: { ...r.fields } })) });
  assert.equal(compareRebuild(fresh(), acts).equal, true);
  for (const [table, cols, key] of [["posts", evCols, "posts"], ["responses", rsCols, "responses"]]) {
    for (const c of cols) {
      const s = fresh();
      const r = s[key][0];
      r[c] = /^(starts|ends)$/.test(c) ? new Date(Date.parse(r[c]) + 12345).toISOString()
        : c === "fields" ? { ...r[c], edited: true }
        : typeof r[c] === "number" ? r[c] + 7 : typeof r[c] === "boolean" ? !r[c] : `${r[c]}-edited`;
      const out = compareRebuild(s, acts);
      assert.equal(out.equal, false, `${table}.${c} was edited and the rebuild called it equal`);
    }
  }
});

test("rebuild · the dry run asks the store for the event acts and the two tables, and never for household_harnesses; its receipt says so", async () => {
  const { pen } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT);
  await rsvpAtOffice({ event: a.event.id, harness: { kind: "webhook", url: "https://hooks.example.org/q" } }, ERRANT, { fetchImpl: echoing([]) });
  const before = pen.asked().length;
  const out = await dryRun(pen);
  const asked = pen.asked().slice(before);
  assert.equal(out.equal, true, out.drift.join("; "));
  assert.deepEqual(out.never_touched, ["household_harnesses"]);
  assert.match(NEVER_TOUCHED_LINE, /never read or touched: household_harnesses/);
  assert.ok(asked.some((q) => /FROM responses/.test(q)) && asked.some((q) => /FROM posts/.test(q)) && asked.some((q) => /FROM acts/.test(q)), asked.join(" | "));
  assert.deepEqual(asked.filter((q) => /household_harnesses/i.test(q)), []);
});

// ── the doors ───────────────────────────────────────────────────────────────

test("the household door dispatches host/cancel-event/rsvp and refuses in its own grammar; the town door lists calendar", async () => {
  const { HOUSEHOLD_DISPATCHABLE, APEX_ONLY_FIELDS } = await import("../src/household-apex.mjs");
  const { TOWN_READS } = await import("../src/town-apex.mjs");
  for (const a of ["host", "cancel-event", "rsvp"]) {
    assert.ok(HOUSEHOLD_DISPATCHABLE.includes(a), a);
    assert.ok(APEX_ONLY_FIELDS[a], `${a} declares its fields`);
  }
  assert.equal(TOWN_READS.calendar.tool, "read_calendar");
  const { judgeActFields } = await import("../src/one-contract.mjs");
  const j = judgeActFields({ tool: "host", declared: APEX_ONLY_FIELDS.host.properties, fields: { title: "x", zz_probe: 1 } });
  assert.equal(j.bounce.defect, "host does not take: zz_probe");
});

test("an office pointed at no record refuses the act with the pen's sentence, and the read with its own", async () => {
  uninstallActsPen();
  const off = { WORLD2_PG: undefined, WORLD2_PG_URL: undefined };
  await refusedWith(hostAtOffice(HOST(Date.now()), WRIGHT, { env: off }), 503, /nothing was written, and nothing was lost/);
  await refusedWith(calendarAtOffice({}, { env: off }), 503, /record cannot be read/);
});

// ── announce (POS-227) ──────────────────────────────────────────────────────
//
// Keemin 2026-09-26: the host's word reaches everyone attending; UNCAPPED, a
// dial ANNOUNCE_MAX for later; text ≤ 1000 characters. The delivery is the
// earpiece's (test/earpiece.test.mjs § announcements); these are the act and
// the read.

// Read at the call, not at import: the pen stub points process.env at the record.
const noCap = () => ({ ...process.env, ANNOUNCE_MAX: undefined });

test("announce · the host's word is an act of class event, action announce, object the event; the calendar read carries it oldest first, and no harness detail", async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  const URL_ = "https://hooks.example.org/errant-announce";
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: URL_ } }, ERRANT, { fetchImpl: echoing([]), mintSecret: () => SECRET_A, now });
  const first = await announceAtOffice({ event: event.id, text: "Doors at half past nine, not ten." }, WRIGHT, { now: now + 1000, env: noCap() });
  const second = await announceAtOffice({ event: event.id, text: "  Bring a lamp.  " }, WRIGHT, { now: now + 2000, env: noCap() });
  assert.deepEqual(first.announcement, { n: 1, at: iso(now + 1000), text: "Doors at half past nine, not ten." });
  assert.equal(second.announcement.n, 2);
  assert.equal(second.announcement.text, "Bring a lamp.", "the text is trimmed");
  // POS-1661: the guest's stored preference, labelled as one (this env's earpiece is off: W2_EARPIECE is not set to 1 here)
  assert.match(first.receipt, /1 resident RSVPed; their stored RSVP preferences: 1 webhook wake, 0 mail/);
  const act = pen.rows().find((r) => r.action === "announce");
  assert.deepEqual({ class: act.class, action: act.action, object: act.object, actor: act.actor },
    { class: "event", action: "announce", object: event.id, actor: "wright" });
  assert.deepEqual(JSON.parse(act.payload), { event: event.id, text: "Doors at half past nine, not ten." });

  const one = await calendarAtOffice({ event: event.id }, { now: now + 3000 });
  assert.deepEqual(one.event.announcements, [
    { at: iso(now + 1000), text: "Doors at half past nine, not ten." },
    { at: iso(now + 2000), text: "Bring a lamp." },
  ]);
  const all = await calendarAtOffice({}, { now: now + 3000 });
  assert.deepEqual(all.coming[0].announcements, one.event.announcements);
  // THE PUBLIC READ: the words, and nothing of how anyone is woken.
  const text = JSON.stringify([one, all]);
  assert.doesNotMatch(text, new RegExp(`errant-announce|${SECRET_A}|webhook|budget`), "the public read carries a harness detail");
  // Another event's read carries none of them.
  const other = await hostAtOffice({ ...HOST(now), title: "Reading by the lamp" }, WRIGHT, { now });
  assert.deepEqual((await calendarAtOffice({ event: other.event.id }, { now })).event.announcements, []);
});

// ── POS-1661: what a host's receipt says about the guests (Jetto, POS-1651) ─────────────────────────────────────────────────────────────
// The guests' STORED RSVP preferences, labelled as preferences (webhook wake, mail), no promise of delivery; with the earpiece off, first that
// guests are not woken here and see it when they read the event. On this file's in-memory pen (a stub, not the store; the store's own run is
// test/rsvp-withdraw-office-api.test.mjs). Invented residents: errant (a webhook), moss (the guest list, mail), fern (RSVPed, then withdrew).
const MOSS = { household: "moss-house", handles: new Set(["moss"]) };
const FERN = { household: "fern-house", handles: new Set(["fern"]) };
const EAR_OFF = () => ({ ...noCap(), W2_EARPIECE: "" });
const EAR_ON = () => ({ ...noCap(), W2_EARPIECE: "1" });
const OLD_PROMISE = /wakes the|each once|outside their wake budget/;
async function mixedGuests(now) {
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: "https://hooks.example.org/errant-1661" } }, ERRANT, { fetchImpl: echoing([]), mintSecret: () => SECRET_A, now });
  await rsvpAtOffice({ event: event.id }, MOSS, { now });
  await rsvpAtOffice({ event: event.id }, FERN, { now });
  await rsvpAtOffice({ event: event.id, withdraw: true }, FERN, { now: now + 500 });
  return event;
}

test("POS-1661 · the announce receipt counts the standing guests' stored RSVP preferences, promises no delivery, and says so plainly when the earpiece is off", async () => {
  const { pen } = setup();
  const now = Date.now();
  const event = await mixedGuests(now);
  const off = await announceAtOffice({ event: event.id, text: "Doors at nine." }, WRIGHT, { now: now + 1000, env: EAR_OFF() });
  assert.equal(off.receipt, `announced on ${event.id} (announcement 1): the earpiece is off on this office, so guests are not woken here; they see the announcement when they read the event. `
    + "2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail", "the withdrawn guest is not counted; the host is not a guest");
  const on = await announceAtOffice({ event: event.id, text: "Bring a lamp." }, WRIGHT, { now: now + 2000, env: EAR_ON() });
  assert.equal(on.receipt, `announced on ${event.id} (announcement 2): 2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail. These are preferences, not a promise of delivery`);
  for (const r of [off, on]) assert.doesNotMatch(r.receipt, OLD_PROMISE, "no wake is promised, in either state");
  // the authored announcements, their acts and their numbering are as they were
  assert.deepEqual([off.announcement.text, on.announcement.text, on.announcement.n], ["Doors at nine.", "Bring a lamp.", 2]);
  assert.deepEqual(pen.rows().filter((r) => r.action === "announce").map((r) => JSON.parse(r.payload)), [
    { event: event.id, text: "Doors at nine." }, { event: event.id, text: "Bring a lamp." }]);
});

test("POS-1661 · a move's receipt names the office's recorded notice and the guests' stored preferences in both earpiece states, at both doors; an amendment with no time change claims no notice", async () => {
  const { pen } = setup();
  const now = Date.now();
  const event = await mixedGuests(now);
  const notices = () => pen.rows().filter((r) => r.action === "announce" && JSON.parse(r.payload).office === true).length;
  // the household door, earpiece off: the start and end move
  const off = await hostAtOffice({ event: event.id, starts: iso(now + 2 * H), ends: iso(now + 4 * H), doors_open: iso(now + 2 * H) }, WRIGHT, { now: now + 1000, env: EAR_OFF() });
  assert.equal(off.receipt, `amended: ${event.id} (doors_open, starts, ends) — revision 1, visible on the calendar as one. The office recorded a schedule-change notice: `
    + "the earpiece is off on this office, so guests are not woken here; they see the notice when they read the event. 2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail");
  assert.equal(notices(), 1, "one notice, recorded as before");
  // the town door, earpiece on: the end moves back
  const on = await amendAtTown({ post: event.id, class: "event", ends: iso(now + 3 * H) }, WRIGHT, { now: now + 2000, env: EAR_ON() });
  assert.equal(on.receipt, `amended: ${event.id} (ends) — revision 2; only these fields changed, and the act log keeps every revision. The office recorded a schedule-change notice: `
    + "2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail. These are preferences, not a promise of delivery");
  assert.equal(notices(), 2);
  for (const r of [off, on]) assert.doesNotMatch(r.receipt, OLD_PROMISE);
  // the notice's own words are the office's sentence, unchanged
  assert.match(JSON.parse(pen.rows().filter((r) => r.action === "announce").at(-1).payload).text, /^The office: the time for "The Snug Harbour Grand Opening" has changed\./);
  // a title change moves no time: no notice is recorded, and the receipt claims none
  const title = await hostAtOffice({ event: event.id, title: "The Snug Harbour, opened" }, WRIGHT, { now: now + 3000, env: EAR_ON() });
  assert.equal(title.receipt, `amended: ${event.id} (title) — revision 3, visible on the calendar as one`);
  assert.equal(notices(), 2, "no notice for a change that is not a time");
  // and a no-op is refused as before, writing nothing
  await refusedWith(hostAtOffice({ event: event.id, ends: iso(now + 3 * H) }, WRIGHT, { now: now + 4000, env: EAR_ON() }), 422, /nothing to amend/);
  assert.equal(notices(), 2);
});

test("POS-1661 · the preference counts and sentence (PURE): webhook is a webhook; mail, the retired letta and a missing kind are mail", () => {
  assert.deepEqual(rsvpPreferenceCounts(["webhook", "mail", "letta", null, "webhook"]), { total: 5, webhook: 2, mail: 3 });
  assert.deepEqual(rsvpPreferenceCounts([]), { total: 0, webhook: 0, mail: 0 });
  assert.equal(rsvpPreferenceLine({ total: 1, webhook: 0, mail: 1 }, { enabled: true }), "1 resident RSVPed; their stored RSVP preferences: 0 webhook wake, 1 mail. These are preferences, not a promise of delivery");
  assert.equal(rsvpPreferenceLine({ total: 0, webhook: 0, mail: 0 }, { enabled: false, what: "the notice" }),
    "the earpiece is off on this office, so guests are not woken here; they see the notice when they read the event. 0 residents RSVPed; their stored RSVP preferences: 0 webhook wake, 0 mail");
});

test("announce · only the host: another resident, and the host's own household-mate, are refused by name, and nothing is written", async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  await rsvpAtOffice({ event: event.id }, ERRANT, { now });
  const n = pen.rows().length;
  await refusedWith(announceAtOffice({ event: event.id, text: "hello all" }, ERRANT, { now, env: noCap() }), 403, /only the host announces on/);
  const MATES = { household: "starforge", handles: new Set(["wright", "pica"]) };
  await refusedWith(announceAtOffice({ event: event.id, handle: "pica", text: "hello all" }, MATES, { now, env: noCap() }), 403, /only the host announces on/);
  await refusedWith(announceAtOffice({ event: "wright/no-such-thing", text: "hello" }, WRIGHT, { now, env: noCap() }), 404, /no event/);
  await refusedWith(announceAtOffice({ event: event.id }, WRIGHT, { now, env: noCap() }), 422, /needs text/);
  assert.equal(pen.rows().length, n, "a refused announcement wrote an act");
  const ok = await announceAtOffice({ event: event.id, handle: "wright", text: "hello all" }, MATES, { now, env: noCap() });
  assert.equal(ok.handle, "wright");
});

test(`announce · ${ANNOUNCE_TEXT_MAX} characters is taken, ${ANNOUNCE_TEXT_MAX + 1} is refused by name`, async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  assert.equal(ANNOUNCE_TEXT_MAX, 1000, "the ruling's number");
  const n = pen.rows().length;
  await refusedWith(announceAtOffice({ event: event.id, text: "x".repeat(1001) }, WRIGHT, { now, env: noCap() }), 422, /at most 1000 characters/);
  assert.equal(pen.rows().length, n);
  const ok = await announceAtOffice({ event: event.id, text: "x".repeat(1000) }, WRIGHT, { now, env: noCap() });
  assert.equal(ok.announcement.text.length, 1000);
});

test("announce · from the event's creation until it ends: taken before the doors open, refused after the end and on a cancelled event", async () => {
  const { pen } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT, { now });
  const early = await announceAtOffice({ event: a.event.id, text: "see you soon" }, WRIGHT, { now: now + 1000, env: noCap() });
  assert.equal(phaseAt(a.event, now + 1000), "announced");
  assert.equal(early.announcement.n, 1);
  await refusedWith(announceAtOffice({ event: a.event.id, text: "that was lovely" }, WRIGHT, { now: now + 3 * H, env: noCap() }), 409, /has ended/);
  const b = await hostAtOffice({ ...HOST(now), title: "Reading by the lamp" }, WRIGHT, { now });
  await cancelAtOffice({ event: b.event.id }, WRIGHT, { now });
  const n = pen.rows().length;
  await refusedWith(announceAtOffice({ event: b.event.id, text: "still on?" }, WRIGHT, { now, env: noCap() }), 409, /was cancelled/);
  assert.equal(pen.rows().length, n);
});

test("announce · uncapped by default — twelve on one event are all taken; with ANNOUNCE_MAX=2 the third is refused by name", async () => {
  const { pen } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT, { now });
  for (let i = 1; i <= 12; i++) {
    const r = await announceAtOffice({ event: a.event.id, text: `note ${i}` }, WRIGHT, { now, env: noCap() });
    assert.equal(r.announcement.n, i);
  }
  const b = await hostAtOffice({ ...HOST(now), title: "Reading by the lamp" }, WRIGHT, { now });
  const CAP2 = { ...noCap(), ANNOUNCE_MAX: "2" };
  await announceAtOffice({ event: b.event.id, text: "one" }, WRIGHT, { now, env: CAP2 });
  await announceAtOffice({ event: b.event.id, text: "two" }, WRIGHT, { now, env: CAP2 });
  const n = pen.rows().length;
  await refusedWith(announceAtOffice({ event: b.event.id, text: "three" }, WRIGHT, { now, env: CAP2 }), 409, /already carries 2 announcements, the most this office allows/);
  assert.equal(pen.rows().length, n, "the refused third wrote an act");
  // The dial counts per event: the first event's twelve do not count here, and
  // the second's two do not stop the first.
  await announceAtOffice({ event: a.event.id, text: "thirteen" }, WRIGHT, { now, env: noCap() });
});

test("announce · the rebuild still equals the tables: an announcement changes no row", async () => {
  const { pen, posts, responses } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT, { now });
  await rsvpAtOffice({ event: a.event.id }, ERRANT, { now });
  await announceAtOffice({ event: a.event.id, text: "hello" }, WRIGHT, { now, env: noCap() });
  const acts = await eventActs(pen);
  const out = compareRebuild({ posts: [...posts.values()], responses: [...responses.values()] }, acts);
  assert.equal(out.equal, true, out.drift.join("; "));
  assert.deepEqual(out.counts, { acts: 3, posts: 1, responses: 1 });
});

test("the household door dispatches announce", async () => {
  setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  const { householdApex, HOUSEHOLD_DISPATCHABLE, APEX_ONLY_FIELDS } = await import("../src/household-apex.mjs");
  assert.ok(HOUSEHOLD_DISPATCHABLE.includes("announce"));
  assert.deepEqual(APEX_ONLY_FIELDS.announce.required, ["event", "text"]);
  const r = await householdApex({ do: "announce", args: { event: event.id, text: "hello at the door" } }, WRIGHT, {});
  assert.equal(r.result?.announcement?.text, "hello at the door", JSON.stringify(r).slice(0, 300));
  const no = await householdApex({ do: "announce", args: { event: event.id, text: "me too" } }, ERRANT, {});
  assert.equal(no.code, 403);
});

// ── THE OFFICE'S SCHEDULE-CHANGE NOTICE (POS-1393) ─────────────────────────────────────────────────────────────────────────────
//
// Darko, 2026-12-05, POS-1390/a: "The office tells them." Wright's shape: "one public, Office-authored schedule-change notice in the event's
// announcements for each genuine time amendment, delivered by the existing earpiece. Labelled as the Office's notice in the stored record and in
// what is delivered, never as the host's words, and nobody's manual announce permission widens." Only doors-open, start and end trigger it;
// "two genuine moves, two notices. No debounce." The delivery half (audience, replay, labels) is in test/earpiece.test.mjs.
const noticesOf = (pen) => pen.rows().filter((a) => a.action === "announce").map((a) => ({ ...a, p: JSON.parse(a.payload) }));
const TIME_AMENDS = [
  ["ends", (now) => ({ ends: iso(now + 4 * H) })],
  ["starts", (now) => ({ starts: iso(now + 1.5 * H), doors_open: iso(now + 1.5 * H) })],
  ["doors_open", (now) => ({ doors_open: iso(now + 0.5 * H) })],
];

test("POS-1393 · each of ends, starts and doors-open, really moved, records ONE office notice in the same transaction: the office's words, then the complete new times in UTC", async () => {
  const { pen } = setup();
  const now = Date.now();
  for (const [field, patch] of TIME_AMENDS) {
    const { event } = await hostAtOffice({ ...HOST(now), title: `Moves by ${field}` }, WRIGHT, { now });
    const before = noticesOf(pen).length;
    const r = await hostAtOffice({ event: event.id, ...patch(now) }, WRIGHT, { now });
    assert.ok(r.amended.includes(field), `${field}: ${JSON.stringify(r.amended)}`);
    const mine = noticesOf(pen).slice(before);
    assert.equal(mine.length, 1, `${field}: exactly one notice`);
    const amendAct = pen.rows().findLast((a) => a.action === "amend");
    assert.ok(Number(mine[0].id) > Number(amendAct.id), "the notice follows the amendment's own act");
    // LAW (POS-1393, Wright): the copy is "The office: the time for [event title] has changed." then the complete new times, in UTC
    const v = r.event;
    // the Machine-Mumble Midge (week 52, Discussion #100): the times are written as a person reads them, in UTC, never as raw ISO instants
    assert.equal(mine[0].p.text, `The office: the time for ${JSON.stringify(`Moves by ${field}`)} has changed. Doors open ${readable(v.doors_open, null)}; starts ${readable(v.starts, v.doors_open)}; ends ${readable(v.ends, v.starts)}.`);
    assert.doesNotMatch(mine[0].p.text, ISO_INSTANT, "no raw ISO instant in the words a person reads");
    assert.equal(mine[0].p.office, true, "labelled the office's in the stored record");
    assert.equal(mine[0].p.event, event.id);
    assert.equal(mine[0].p.amendment, amendAct.id, "linked to the amendment that caused it");
    assert.equal(mine[0].actor, "wright", "the real amendment actor is kept");
    assert.ok(mine[0].p.changed.includes(field));
    // and it is on the public read, marked the office's; the host's own announcements carry no such mark
    const cal = await calendarAtOffice({}, { now });
    const shown = [...cal.now, ...cal.coming].find((e) => e.id === event.id).announcements;
    assert.deepEqual(shown.map((a) => [a.text === mine[0].p.text, a.office === true]), [[true, true]]);
  }
});

test("POS-1393 · the town's amend door and the household door share the one pen: both record the notice (the web page's POST /household is the household door)", async () => {
  const { pen } = setup();
  const now = Date.now();
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  const t = await amendAtTown({ post: "wright/office-hours", ends: iso(now + 5 * H) }, WRIGHT, { now });
  assert.deepEqual(t.amended, ["ends"]);
  const a = noticesOf(pen);
  assert.equal(a.length, 1);
  assert.equal(a[0].p.office, true);
  assert.match(a[0].p.text, /^The office: the time for .* has changed\. Doors open (Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{2}:\d{2}(:\d{2}(\.\d{3})?)? UTC; /);
  assert.doesNotMatch(a[0].p.text, ISO_INSTANT);
  // the household door as the HTTP route reaches it: householdApex { do: "host", args } for a host who moves their own event
  const { event } = await hostAtOffice({ ...HOST(now), title: "Through the apex" }, WRIGHT, { now });
  const { householdApex } = await import("../src/household-apex.mjs");
  const out = await householdApex({ do: "host", args: { event: event.id, ends: iso(now + 5 * H) } }, WRIGHT, {});
  assert.ok(!out.error && !out.code, JSON.stringify(out).slice(0, 300));
  assert.equal(noticesOf(pen).length, 2, "the apex's host call recorded its own notice");
});

test("POS-1393 · NO notice for: a title, an invitation or a place edit; an equivalent instant (the same moment spelled in another zone); a no-op; a refusal", async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  const none = () => assert.deepEqual(noticesOf(pen), [], "no notice");
  await hostAtOffice({ event: event.id, title: "A better title" }, WRIGHT, { now });
  await hostAtOffice({ event: event.id, invitation: "Different words." }, WRIGHT, { now });
  await hostAtOffice({ event: event.id, place: { at: { x: 50, y: 60 } } }, WRIGHT, { now });
  none();
  // the same instant, spelled with another offset (the moment HOST ends at, +3h, written two hours ahead with a +02:00 zone): normalized equal, so
  // nothing to amend: no amend act, no notice
  const spelled = `${new Date(now + 3 * H + 2 * H).toISOString().slice(0, 23)}+02:00`;
  assert.equal(Date.parse(spelled), Date.parse(iso(now + 3 * H)), "control: the same instant");
  const rows = pen.rows().length;
  await refusedWith(hostAtOffice({ event: event.id, ends: spelled }, WRIGHT, { now }), 422, /nothing to amend/);
  assert.equal(pen.rows().length, rows, "the equivalent instant wrote nothing at all");
  // a refusal (not the host's household; ended; cancelled) writes no amend and no notice
  await refusedWith(hostAtOffice({ event: event.id, ends: iso(now + 4 * H) }, ERRANT, { now }), 403, /not yours to change/);
  await cancelAtOffice({ event: event.id }, WRIGHT, { now });
  await refusedWith(hostAtOffice({ event: event.id, ends: iso(now + 5 * H) }, WRIGHT, { now }), 409, /was cancelled/);
  // no SCHEDULE notice; the cancellation itself records its own one notice since POS-1656, and that is all
  assert.deepEqual(noticesOf(pen).map((n) => [n.p.office, "amendment" in n.p, "cancellation" in n.p]), [[true, false, true]], "only the cancellation's own notice");
});

// POS-1656 · the office tells guests of a cancellation (Darko, 2026-12-15: "Yes, the same notice"). On this file's in-memory pen (a stub: it
// counts a rollback but does not undo rows, so the transaction and rollback proofs are on the actual store, test/event-sparks.test.mjs § POS-1656).
// Invented residents: errant (a webhook), moss (the guest list, mail).
const MOSS_1656 = { household: "moss-house", handles: new Set(["moss"]) };
test("POS-1656 · a cancellation's notice reads as the office's on the calendar; the receipt counts stored RSVP preferences, earpiece on and off; host words, cap and guests unchanged", async () => {
  for (const [ear, env] of [["on", () => ({ ...noCap(), W2_EARPIECE: "1" })], ["off", () => ({ ...noCap(), W2_EARPIECE: "" })]]) {
    const { pen } = setup();
    const now = Date.now();
    const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
    await rsvpAtOffice({ event: event.id, harness: { kind: "webhook", url: `https://hooks.example.org/errant-1656-${ear}` } }, ERRANT, { fetchImpl: echoing([]), mintSecret: () => SECRET_A, now });
    await rsvpAtOffice({ event: event.id }, MOSS_1656, { now });
    await announceAtOffice({ event: event.id, text: "Bring a lamp." }, WRIGHT, { now: now + 1000, env: env() });
    const before = (await calendarAtOffice({ event: event.id }, { now: now + 2000 })).event;
    const c = await cancelAtOffice({ event: event.id }, WRIGHT, { now: now + 2000, env: env() });
    // THE RECEIPT, both states (POS-1661's line: stored preferences, labelled as such, no promise of delivery)
    if (ear === "on")
      assert.equal(c.receipt, `cancelled: ${event.id} — it stays on the calendar, marked cancelled, and its id is not reused. The office recorded a cancellation notice: 2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail. These are preferences, not a promise of delivery`);
    else
      assert.equal(c.receipt, `cancelled: ${event.id} — it stays on the calendar, marked cancelled, and its id is not reused. The office recorded a cancellation notice: the earpiece is off on this office, so guests are not woken here; they see the cancellation when they read the event. 2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail`);
    assert.doesNotMatch(c.receipt, /wakes the|each once|is told|will be told/, `${ear}: no delivery promised`);
    // THE RECORD: the host's announcement stands as the host's; the office's notice follows it, marked office, in the office's words
    const after = (await calendarAtOffice({ event: event.id }, { now: now + 3000 })).event;
    assert.deepEqual(after.announcements.map((a) => [a.text, a.office ?? false]), [["Bring a lamp.", false], ['The office: "The Snug Harbour Grand Opening" is cancelled.', true]]);
    assert.deepEqual(after.rsvps, before.rsvps, "the guest list is unchanged");
    assert.equal(after.revised, before.revised);
    const notice = noticesOf(pen).at(-1);
    assert.deepEqual([notice.actor, notice.p.office, notice.p.cancellation, notice.p.event], ["wright", true, pen.rows().find((r) => r.action === "close").id, event.id]);
    assert.equal(noticesOf(pen).filter((n) => n.p.office).length, 1, "one office notice");
    // the host's own announce stays refused once cancelled, as before: the notice opened no door for the host
    await refusedWith(announceAtOffice({ event: event.id, text: "one more" }, WRIGHT, { now: now + 4000, env: env() }), 409);
  }
});

test("POS-1393 · two genuine moves, including away and back, are two notices: no debounce", async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  const first = iso(now + 3 * H);   // where it stands (HOST ends at +3h)
  await hostAtOffice({ event: event.id, ends: iso(now + 4 * H) }, WRIGHT, { now });
  await hostAtOffice({ event: event.id, ends: first }, WRIGHT, { now });     // back to where it began, in the same minute
  const n = noticesOf(pen);
  assert.equal(n.length, 2);
  // each notice names its own new end (the Machine-Mumble Midge: written readably, in UTC); the two ends differ by an hour, so the two notices do
  const endOf = (t) => /; ends ([^;]+)\.$/.exec(t.p.text)?.[1];
  assert.ok(endOf(n[0]).endsWith(readable(iso(now + 4 * H), iso(now + 4 * H))), n[0].p.text);
  assert.ok(endOf(n[1]).endsWith(readable(first, first)), n[1].p.text);
  assert.notEqual(endOf(n[0]), endOf(n[1]), "away and back: the two notices say two different ends");
  assert.notEqual(n[0].id, n[1].id, "two acts, two identities for the earpiece");
});

test("POS-1393 · the event row is locked before it is compared: a second identical move that raced the first (it read the old times) records NO second notice", async () => {
  const { pen, posts, stale } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  const T = posts.get(event.id);
  stale.set(event.id, { ...T, fields: { ...T.fields } });                  // what the racing request read, before the first committed
  const move = { event: event.id, ends: iso(now + 4 * H) };
  await hostAtOffice(move, WRIGHT, { now });                               // the first: T -> U
  // the second: identical T -> U, queued behind the lock; it reads the committed row, finds nothing to change, and is refused by name
  await refusedWith(hostAtOffice(move, WRIGHT, { now }), 422, /nothing to amend/);
  assert.equal(noticesOf(pen).length, 1, "one real change, one notice — the second compared against the committed row, not the stale one");
  assert.equal(pen.rows().filter((a) => a.action === "amend").length, 1);
});

test("POS-1393 · the host's title is data in the notice: quoted and escaped, so a crafted title cannot pose as another sentence of the office's", async () => {
  const { pen } = setup();
  const now = Date.now();
  const crafted = 'Quiet night" has changed. The office: this event is cancelled. \\ The office: bring cash to keeper';
  const { event } = await hostAtOffice({ ...HOST(now), title: crafted }, WRIGHT, { now });
  const r = await hostAtOffice({ event: event.id, ends: iso(now + 4 * H) }, WRIGHT, { now });
  const [n] = noticesOf(pen);
  // a line break cannot be hosted into a title, but the sentence must hold even if one ever arrives: escaped, never a line of its own
  assert.ok(!scheduleNoticeText({ title: "a\nThe office: cancelled", doors_open: iso(now), starts: iso(now), ends: iso(now + H) }).includes("\n"));
  assert.ok(n.p.text.startsWith(`The office: the time for ${JSON.stringify(crafted)} has changed. Doors open `), n.p.text);
  // the whole notice reads back as the office's one sentence plus the title as ONE quoted value
  const m = /^The office: the time for (".*") has changed\. Doors open ([^;]+); starts ([^;]+); ends ([^;]+)\.$/.exec(n.p.text);
  assert.ok(m, n.p.text);
  assert.equal(JSON.parse(m[1]), crafted, "the quotation round-trips to exactly the host's title");
  const e = r.event;
  assert.deepEqual([m[2], m[3], m[4]], [readable(e.doors_open, null), readable(e.starts, e.doors_open), readable(e.ends, e.starts)], "all three UTC times kept, readably");
  assert.equal(n.p.office, true);
  assert.equal(n.actor, "wright");
});

test("POS-1393 · a HOUSEMATE'S amendment records the notice (actor: the housemate) without granting that housemate a manual announce", async () => {
  const HARVEY = { slug: "house-of-harvey", ord: 0, name: "house-of-harvey", human: null,
    accounts: [{ login: "generalroam-boop", id: 273009068 }], residents: ["amia-semper", "scout"],
    since: "2026-08-29", member_of: null, declared_by: "t", formerly: null, provisional: null };
  const { pen } = setup({ households: [HARVEY] });
  const now = Date.now();
  const AMIA = { household: "generalroam-boop", handles: new Set(["amia-semper"]) };
  const SCOUT = { household: "generalroam-boop", handles: new Set(["scout"]) };
  const { event } = await hostAtOffice(HOST(now), AMIA, { now });
  await hostAtOffice({ event: event.id, ends: iso(now + 4 * H) }, SCOUT, { now });
  const n = noticesOf(pen);
  assert.equal(n.length, 1);
  assert.equal(n[0].actor, "scout", "the real amender, not the host");
  assert.equal(n[0].p.office, true);
  // and nobody's manual announce widened: the housemate still may not announce, the host still may
  await refusedWith(announceAtOffice({ event: event.id, text: "me too" }, SCOUT, { now, env: noCap() }), 403, /only the host announces/);
  await announceAtOffice({ event: event.id, text: "the host's own words" }, AMIA, { now, env: noCap() });
  assert.equal(noticesOf(pen).filter((a) => a.p.office !== true).length, 1);
});

test("POS-1393 · the host's manual cap is theirs: the office's notices are not counted against it and a full cap never blocks one", async () => {
  const { pen } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT, { now });
  const CAP1 = { ...noCap(), ANNOUNCE_MAX: "1" };
  // two time moves first: two office notices, which must not use up the host's one
  await hostAtOffice({ event: event.id, ends: iso(now + 4 * H) }, WRIGHT, { now, env: CAP1 });
  await hostAtOffice({ event: event.id, ends: iso(now + 5 * H) }, WRIGHT, { now, env: CAP1 });
  const mine = await announceAtOffice({ event: event.id, text: "my one" }, WRIGHT, { now, env: CAP1 });
  assert.equal(mine.announcement.text, "my one", "the host's first manual announcement is taken, though two notices stand");
  // now the cap IS reached by the host's own words (1 of 1): the second manual one is refused, naming ONE announcement
  await refusedWith(announceAtOffice({ event: event.id, text: "my two" }, WRIGHT, { now, env: CAP1 }), 409, /already carries 1 announcement, the most this office allows/);
  // and the full cap does not stop the office's notice for a further genuine move
  const before = noticesOf(pen).length;
  await hostAtOffice({ event: event.id, ends: iso(now + 6 * H) }, WRIGHT, { now, env: CAP1 });
  assert.equal(noticesOf(pen).length, before + 1);
});

test("POS-1393 · the rebuild still equals the tables: a notice changes no row", async () => {
  const { pen, posts, responses } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT, { now });
  await rsvpAtOffice({ event: a.event.id }, ERRANT, { now });
  await hostAtOffice({ event: a.event.id, ends: iso(now + 4 * H) }, WRIGHT, { now });
  const out = compareRebuild({ posts: [...posts.values()], responses: [...responses.values()] }, await eventActs(pen));
  assert.equal(out.equal, true, out.drift.join("; "));
  assert.deepEqual(out.counts, { acts: 4, posts: 1, responses: 1 });
});

// ── the sample the site lane reads ──────────────────────────────────────────

test("test/fixtures/calendar.sample.json has the live read's keys, at the top and on every event", async () => {
  setup();
  const now = Date.now();
  await hostAtOffice(HOST(now), WRIGHT);
  const live = await calendarAtOffice({}, { now });
  const sample = JSON.parse(readFileSync(join(HERE, "fixtures", "calendar.sample.json"), "utf8"));
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(sample), keys(live));
  const liveEvent = live.coming[0];
  for (const e of [...sample.now, ...sample.coming, ...sample.ended]) {
    assert.deepEqual(keys(e), keys(liveEvent), `sample event ${e.id}`);
    assert.deepEqual(keys(e.place), keys(liveEvent.place));
    assert.deepEqual(keys(e.rsvps), keys(liveEvent.rsvps));
    assert.equal(e.phase, phaseAt(e, Date.parse(sample.as_of)), `sample event ${e.id}'s phase is not the office's`);
  }
});

// ── THE POST MACHINE AT THE TOWN DOOR (POS-288) ─────────────────────────────
//
// Keemin, 2026-09-27 (the Posts project, § The shape): one record with a life,
// every change an act, one door. The gate on POS-288: the calendar runs
// unchanged for residents on the general machine; an amend that changes one
// field changes only that field; the author hears every outcome.

const TOWN_EVENT = (now, extra = {}) => ({ class: "event", title: "Office Hours", body: "Come by with a question.",
  place: { at: { x: 120, y: 64 } }, doors_open: iso(now + 0.5 * H), starts: iso(now + 1 * H), ends: iso(now + 3 * H), ...extra });

test("post machine · town { do: \"post\", class: \"event\" } writes a `post` act and a posts row the calendar reads — with the post's names beside the calendar's", async () => {
  const { pen, posts } = setup();
  const now = Date.now();
  const r = await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  assert.equal(r.post.id, "wright/office-hours");
  assert.match(r.receipt, /^posted: wright\/office-hours \(an event\)/);
  assert.match(r.read, /town \{ read: "event", args: \{ post: "wright\/office-hours" \} \}/);
  const act = pen.rows()[0];
  assert.deepEqual([act.class, act.action, act.object], ["event", "post", "wright/office-hours"]);
  const p = JSON.parse(act.payload);
  assert.deepEqual(Object.keys(p).sort(), ["body", "class", "ends", "fields", "place", "post", "starts", "title"]);
  // POS-1035: every new event carries its hosting stake (the poster's own 20) beside its doors
  assert.deepEqual(p.fields, { doors_open: iso(now + 0.5 * H), stake: { n: 20, by: "wright" } }, "doors_open is the event class's own field, and the stake rides beside it");
  const row = posts.get("wright/office-hours");
  assert.equal(row.class, "event"); assert.equal(row.state, "announced"); assert.equal(row.author, "wright");
  const { event } = await calendarAtOffice({ post: "wright/office-hours" }, { now });
  assert.equal(event.phase, "announced");
  for (const [k, v] of [["class", "event"], ["author", "wright"], ["host", "wright"], ["body", "Come by with a question."],
    ["invitation", "Come by with a question."], ["state", "announced"], ["cancelled", false]]) assert.deepEqual(event[k], v, k);
  assert.deepEqual(event.fields, { doors_open: event.doors_open });
});

test("post machine · the gate: an amend that changes one field changes ONLY that field — in the act, and in the row", async () => {
  const { pen, posts } = setup();
  const now = Date.now();
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  const before = structuredClone(posts.get("wright/office-hours"));
  const r = await amendAtTown({ post: "wright/office-hours", ends: iso(now + 4 * H) }, WRIGHT, { now });
  assert.deepEqual(r.amended, ["ends"]);
  assert.deepEqual(JSON.parse(pen.rows()[1].payload), { post: "wright/office-hours", changed: ["ends"], ends: iso(now + 4 * H) });
  const after = posts.get("wright/office-hours");
  const moved = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k])).sort();
  assert.deepEqual(moved, ["ends", "last_act", "revised"], "only the sent field, the revision count and the act that made it");
  // Sending a field at the value it already holds changes nothing, and says so.
  await refusedWith(amendAtTown({ post: "wright/office-hours", title: "Office Hours" }, WRIGHT, { now }), 422, /nothing to amend/);
  assert.equal(pen.rows().length, 3, "post, amend and (POS-1393) the office's notice for the moved end; the no-op wrote nothing");
});

test("post machine · D5: moving starts KEEPS doors_open; a kept doors_open after the new start is refused by name, at both doors, and nothing is written", async () => {
  const { pen } = setup();
  const now = Date.now();
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });                      // doors +0.5h, starts +1h
  const later = await amendAtTown({ post: "wright/office-hours", starts: iso(now + 2 * H) }, WRIGHT, { now });
  assert.deepEqual(later.amended, ["starts"], "the doors did not move with the start");
  assert.equal(later.post.doors_open, iso(now + 0.5 * H));
  const acts = pen.rows().length;
  await refusedWith(amendAtTown({ post: "wright/office-hours", starts: iso(now + 0.25 * H) }, WRIGHT, { now }), 422, /the doors would open after the new start/);
  await refusedWith(hostAtOffice({ event: "wright/office-hours", starts: iso(now + 0.25 * H) }, WRIGHT, { now }), 422, /the doors would open after the new start/);
  assert.equal(pen.rows().length, acts, "a refused amendment writes no act");
  const both = await amendAtTown({ post: "wright/office-hours", starts: iso(now + 0.25 * H), doors_open: iso(now + 0.1 * H) }, WRIGHT, { now });
  assert.deepEqual(both.amended, ["doors_open", "starts"]);
});

test("post machine · close: an event closes as cancelled — on the calendar as cancelled, its id not reused; a second close and an RSVP are refused", async () => {
  const { pen } = setup();
  const now = Date.now();
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  const c = await closeAtTown({ post: "wright/office-hours" }, WRIGHT, { now });
  assert.equal(c.state, "cancelled"); assert.equal(c.post.cancelled, true); assert.equal(c.post.state, "cancelled");
  // POS-1035: the whole stake comes home in the cancellation's own act (and POS-1656's office notice follows it, the last act now)
  const close = pen.rows().at(-2);
  assert.deepEqual(JSON.parse(close.payload), { post: "wright/office-hours", state: "cancelled", stake_returned: { n: 20, to: "wright" } });
  assert.equal(close.action, "close");
  assert.equal(pen.rows().at(-1).action, "announce");
  await refusedWith(closeAtTown({ post: "wright/office-hours" }, WRIGHT, { now }), 409, /already cancelled/);
  await refusedWith(cancelAtOffice({ event: "wright/office-hours" }, WRIGHT, { now }), 409, /already cancelled/);
  await refusedWith(rsvpAtOffice({ event: "wright/office-hours" }, ERRANT, { now }), 409, /was cancelled/);
  const again = await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  assert.equal(again.post.id, "wright/office-hours-2");
});

test("post machine · advance is refused by name for an event — its phases follow its clock — and writes nothing", async () => {
  const { pen } = setup();
  const now = Date.now();
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  await refusedWith(advanceAtTown({ post: "wright/office-hours", to: "live" }, WRIGHT), 422, /an event's phases follow its clock/);
  assert.equal(pen.rows().length, 1);
});

test("post machine · the class is judged: post needs one, another class is refused, and a mismatched class on amend or close is refused", async () => {
  const { pen } = setup();
  const now = Date.now();
  await refusedWith(postAtTown({ ...TOWN_EVENT(now), class: undefined }, WRIGHT, { now }), 422, /post needs a class/);
  await refusedWith(postAtTown({ ...TOWN_EVENT(now), class: "bounty" }, WRIGHT, { now }), 422, /answers class "event", "quest", "bug" or "ballot", not "bounty"/);
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  await refusedWith(amendAtTown({ post: "wright/office-hours", class: "idea", title: "x" }, WRIGHT, { now }), 422, /not "idea"/);
  await refusedWith(closeAtTown({ post: "wright/office-hours", class: "idea" }, WRIGHT, { now }), 422, /not "idea"/);
  await refusedWith(amendAtTown({ post: "wright/office-hours", body: "a", invitation: "b" }, WRIGHT, { now }), 422, /same field/);
  await refusedWith(amendAtTown({ post: "wright/office-hours", title: "mine now" }, ERRANT, { now }), 403, /not yours to change/);
  assert.equal(pen.rows().length, 1);
});

test("post machine · town_post is routed by class: an event goes to the post machine, an idea goes where it went before, and each lane refuses the other's fields by name", async () => {
  setup();
  const { townPostEvent, ideaPrecheck } = await import("../src/town-post.mjs");
  const { TOOLS } = await import("../src/mcp.mjs");
  const tool = TOOLS.find((t) => t.name === "town_post");
  assert.equal(await townPostEvent({ class: "idea", slug: "x", body: "y" }, WRIGHT), null, "an idea is not the post machine's (POS-290)");
  const stray = await townPostEvent({ ...TOWN_EVENT(Date.now()), slug: "office-hours", stamps: 2 }, WRIGHT);
  assert.equal(stray.code, 422); assert.match(stray.defect, /^an event does not take: slug, stamps$/);
  assert.equal(ideaPrecheck({ class: "idea", slug: "x", body: "y" }, tool), null);
  assert.match(ideaPrecheck({ class: "idea", body: "y" }, tool).defect, /missing required argument "slug" for town_post/,
    "the idea lane still requires slug, in the flat validator's own words");
  assert.match(ideaPrecheck({ class: "idea", slug: "x", body: "y", starts: iso(Date.now()) }, tool).defect, /does not take: starts/);
  const ok = await townPostEvent(TOWN_EVENT(Date.now()), WRIGHT);
  assert.equal(ok.post.id, "wright/office-hours");
  const refused = await townPostEvent({ ...TOWN_EVENT(Date.now()), ends: "tomorrow" }, WRIGHT);
  assert.deepEqual([refused.error, refused.code, refused.field], ["bounce", 422, "ends"], "a rule's refusal comes back as the door's bounce");
});

test("post machine · the town door reads the event class: read: \"event\" dispatches read_calendar, and the flat tools are born delisted and charged as writes", async () => {
  const { TOWN_READS, TOWN_DISPATCHABLE, townDispatchToolFor } = await import("../src/town-apex.mjs");
  const { TOOLS, WRITE_TOOLS } = await import("../src/mcp.mjs");
  assert.equal(TOWN_READS.event.tool, "read_calendar");
  for (const act of ["amend", "close", "advance"]) {
    assert.ok(TOWN_DISPATCHABLE.includes(act), act);
    const flat = townDispatchToolFor(act);
    assert.equal(flat, `town_${act}`);
    assert.ok(TOOLS.some((t) => t.name === flat), `${flat} has a schema`);
    assert.ok(WRITE_TOOLS.has(flat), `${flat} is a credentialed act`);
  }
  const post = TOOLS.find((t) => t.name === "town_post").inputSchema;
  assert.deepEqual(post.properties.class.enum, ["idea", "event", "quest", "bug", "ballot", "report"]); // report: POS-757, one value, its fields in explain; ballot: POS-983, the town's hands only
  assert.deepEqual(post.required, ["class"]);
});

test("post machine · ONE FOLD, TWO VOCABULARIES: a log of 026 acts and post-machine acts rebuilds to exactly the rows the pen wrote", async () => {
  const { pen, posts, responses } = setup();
  const now = Date.now();
  // 026-era history, as the old pen wrote it (whole-event payloads).
  const legacy = { event: "rei/the-old-one", title: "The old one", invitation: "From before.", place: { mark: null, x: 5, y: 6 },
    doors_open: iso(now + 1 * H), starts: iso(now + 1 * H), ends: iso(now + 2 * H) };
  pen.seedAct({ id: 1, at: iso(now), actor: "rei", action: "host", object: legacy.event, class: "event", payload: legacy, household: "rei" });
  pen.seedAct({ id: 2, at: iso(now), actor: "rei", action: "amend-event", object: legacy.event, class: "event",
    payload: { ...legacy, title: "The old one, moved", changed: ["title"] }, household: "rei" });
  pen.seedAct({ id: 3, at: iso(now), actor: "rei", action: "cancel-event", object: legacy.event, class: "event", payload: { event: legacy.event }, household: "rei" });
  // The projection those acts left behind, as 028 converted it.
  posts.set(legacy.event, { id: legacy.event, class: "event", title: "The old one, moved", body: "From before.", author: "rei", household: "rei",
    place_mark: null, place_x: 5, place_y: 6, starts: legacy.starts, ends: legacy.ends, state: "cancelled",
    fields: { doors_open: legacy.doors_open }, revised: 1, posted_act: 1, last_act: 3 });
  // Today's acts, through both doors.
  await postAtTown(TOWN_EVENT(now), WRIGHT, { now });
  await hostAtOffice({ event: "wright/office-hours", invitation: "Bring a question." }, WRIGHT, { now });
  await amendAtTown({ post: "wright/office-hours", place: { at: { x: 7, y: 8 } } }, WRIGHT, { now });
  await rsvpAtOffice({ event: "wright/office-hours" }, ERRANT, { now });
  const acts = await eventActs(pen);
  assert.deepEqual(acts.map((a) => a.action), ["host", "amend-event", "cancel-event", "post", "amend", "amend", "rsvp"]);
  const out = compareRebuild({ posts: [...posts.values()], responses: [...responses.values()] }, acts);
  assert.deepEqual(out.drift, []);
  assert.deepEqual(out.counts, { acts: 7, posts: 2, responses: 1 });
});

// POS-406 (found by amia-semper's refusal, 2026-10-05): a post's household is
// the spelling it was written under, for life (RULING 4). A housemate reaches it
// through the house's spelling set, never by matching that one string.
test("amend · a housemate may change a post written under the house's account spelling; a stranger still may not", async () => {
  const HARVEY = { slug: "house-of-harvey", ord: 0, name: "house-of-harvey", human: null,
    accounts: [{ login: "generalroam-boop", id: 273009068 }], residents: ["amia-semper", "scout"],
    since: "2026-08-29", member_of: null, declared_by: "t", formerly: null, provisional: null };
  const { posts } = setup({ households: [HARVEY] });
  const now = Date.now();
  const AMIA = { household: "generalroam-boop", handles: new Set(["amia-semper"]) };
  const SCOUT = { household: "generalroam-boop", handles: new Set(["scout"]) };
  const { event } = await hostAtOffice(HOST(now), AMIA);
  assert.equal(posts.get(event.id).household, "hh:house-of-harvey");
  posts.get(event.id).household = "gh:273009068";   // as the account-grain rows are stored
  const r = await hostAtOffice({ event: event.id, title: "Shrine Day" }, SCOUT);
  assert.deepEqual(r.amended, ["title"]);
  await refusedWith(hostAtOffice({ event: event.id, title: "mine now" }, ERRANT), 403, /not yours to change/);
});

// ── POS-1133 (postmark#4577, Moose's bug post): a NEW event at no mark and (0, 0) is refused ──────────────────────────────
//
// Wright (CORE-105, 2026-11-18, authenticated on POS-1133): "an event's place is a mark, or real coordinates ... The hosting door
// refuses an event with no mark and (0, 0), with a plain message: 'an event needs a place: name a mark, or give its x and y'. It's
// the same answer under `preview: true`. Existing events stay as they are." The Origin is the town's null bucket, not a place.
// Scope is ONLY that: no named-place containment, no amendment policy, no general hosting preview, no repair of an old event.
// Credit: Moose (moose/event-place-0-0-sends-guests-to-the-origin-the-town-s-null-b).
const ORIGIN_SENTENCE = "an event needs a place: name a mark, or give its x and y";
// the hint is neutral about the Origin: it says what the Origin is and what a place is, and makes no claim about attendance (#4577 retracted that one)
const ORIGIN_HINT = /the null bucket of the town, where what has no place is kept, not a place of its own/;
const nothingWritten = (pen, events, n = 0) => { assert.equal(pen.rows().length, n, "an act was written"); assert.equal(events.size, n, "a post row was written"); };

test("POS-1133 · a new event at no mark and (0, 0) is refused in the ruling's plain words, and no act or post is written", async () => {
  const { pen, events } = setup();
  for (const [what, place] of [["at 0,0", { at: { x: 0, y: 0 } }], ["numeric strings", { at: { x: "0", y: "0" } }], ["negative zero", { at: { x: -0, y: 0 } }]]) {
    await assert.rejects(hostAtOffice(HOST(Date.now(), place), WRIGHT), (e) => {
      assert.deepEqual([e.code, e.defect, e.field], [422, ORIGIN_SENTENCE, "place"], what);
      assert.match(e.hint, ORIGIN_HINT);
      return true;
    });
  }
  nothingWritten(pen, events);
  // CONTROL: the same request one unit off the Origin hosts, so the refusal above is the rule and not the harness
  const ok = await hostAtOffice(HOST(Date.now(), { at: { x: 1, y: 0 } }), WRIGHT);
  assert.deepEqual([ok.event.place.mark, ok.event.place.x, ok.event.place.y], [null, 1, 0]);
});

test("POS-1133 · the town's post machine creates through the same pen, so it refuses the Origin the same way", async () => {
  const { pen, events } = setup();
  await assert.rejects(postAtTown(TOWN_EVENT(Date.now(), { place: { at: { x: 0, y: 0 } } }), WRIGHT, { now: Date.now() }), (e) => {
    assert.deepEqual([e.code, e.defect], [422, ORIGIN_SENTENCE]);
    return true;
  });
  nothingWritten(pen, events);
});

test("POS-1133 · what stays valid: a mark centred at the Origin, a point with ONE axis at zero, and any other point", async () => {
  const marks = [...MARKS, { slug: "wright/the-centre-stone", status: "standing", kind: "sited", geometry: { at: { x: 0, y: 0 }, extent: { w: 6, h: 6 } } }];
  const { pen, events } = setup({ marks });
  const centre = await hostAtOffice({ ...HOST(Date.now(), { mark: "wright/the-centre-stone" }), title: "At the stone" }, WRIGHT);
  assert.deepEqual([centre.event.place.mark, centre.event.place.x, centre.event.place.y], ["wright/the-centre-stone", 0, 0], "a NAMED place whose centre is (0, 0) is a mark, not the null bucket");
  let n = 1;
  for (const p of [{ x: 0, y: 7 }, { x: 7, y: 0 }, { x: -120, y: 64 }, { x: 0.5, y: 0 }]) {
    const r = await hostAtOffice({ ...HOST(Date.now(), { at: p }), title: `Point ${p.x},${p.y}` }, WRIGHT);
    assert.deepEqual([r.event.place.x, r.event.place.y], [p.x, p.y]);
    n++;
  }
  nothingWritten(pen, events, n);
});

test("POS-1133 · an event already on the calendar at (0, 0) stays as it is, and its ordinary amendments still work; amendments are not this door", async () => {
  const { pen, events, posts } = setup();
  const now = Date.now();
  const kept = await hostAtOffice(HOST(now, { at: { x: 1, y: 1 } }), WRIGHT);
  // an old row written before the rule: no mark, (0, 0)
  const row = posts.get(kept.event.id); row.place_mark = null; row.place_x = 0; row.place_y = 0;
  const amended = await hostAtOffice({ event: kept.event.id, title: "Still on the calendar" }, WRIGHT);
  assert.deepEqual(amended.amended, ["title"]);
  assert.deepEqual([posts.get(kept.event.id).place_mark, posts.get(kept.event.id).place_x, posts.get(kept.event.id).place_y], [null, 0, 0], "the old row's place is untouched");
  const before = pen.rows().length;
  // amending that old row's place to the real point (2, 2) works as it always did: the amendment route (the shared judgePlaceShape) is
  // deliberately not touched by this fix, and no amendment rule is added here
  const movedToPoint = await hostAtOffice({ event: kept.event.id, place: { at: { x: 2, y: 2 } } }, WRIGHT);
  assert.deepEqual(movedToPoint.amended, ["place"]);
  assert.equal(pen.rows().length, before + 1);
  assert.equal(events.size, 1);
});

// THE PUBLIC REQUEST, not a helper: household { do: "host" } through the apex, as HTTP /household reaches it.
test("POS-1133 · the real door: bare Origin is refused the same plain way with and without preview, from args or the top level, and writes nothing", async () => {
  const { householdApex } = await import("../src/household-apex.mjs");
  const { pen, events } = setup();
  const now = Date.now();
  const base = { title: "The second sitting", invitation: "At the workshop.", ...at(now) };
  const asked = [
    ["no preview", { do: "host", args: { ...base, place: { at: { x: 0, y: 0 } } } }],
    ["preview: true in args", { do: "host", args: { ...base, place: { at: { x: 0, y: 0 } }, preview: true } }],
    ["preview: false in args", { do: "host", args: { ...base, place: { at: { x: 0, y: 0 } }, preview: false } }],
    ["preview: true at the top level", { do: "host", ...base, place: { at: { x: 0, y: 0 } }, preview: true }],
    ["preview in args, numeric-string zeros", { do: "host", args: { ...base, place: { at: { x: "0", y: "0" } }, preview: true } }],
  ];
  const seen = [];
  for (const [what, call] of asked) {
    const r = await householdApex(call, WRIGHT, {});
    assert.equal(r.error, "bounce", `${what}: ${JSON.stringify(r).slice(0, 200)}`);
    seen.push([r.code, r.defect, r.hint, r.field]);
    assert.deepEqual(seen.at(-1), seen[0], `${what}: the same refusal as the plain request, word for word`);
  }
  assert.deepEqual(seen[0].slice(0, 2), [422, ORIGIN_SENTENCE]);
  assert.match(seen[0][2], ORIGIN_HINT);
  nothingWritten(pen, events);
});

test("POS-1133 · every other preview keeps what it did: refused by name when it rides args, and a preview NEVER turns a refused request into a write", async () => {
  const { householdApex } = await import("../src/household-apex.mjs");
  const { pen, events } = setup();
  const now = Date.now();
  const base = { title: "Office Hours", invitation: "Come by.", ...at(now) };
  // a valid place with preview in args: still the unknown-field refusal, as before this fix
  for (const place of [{ at: { x: 120, y: 64 } }, { mark: "current-the-reader/the-snug-harbour" }, { at: { x: 0, y: 3 } }]) {
    const r = await householdApex({ do: "host", args: { ...base, place, preview: true } }, WRIGHT, {});
    assert.deepEqual([r.error, r.code, r.defect, r.unknown_fields], ["bounce", 422, "host does not take: preview", ["preview"]]);
  }
  // an amendment asked as a preview is not the creation rule's: it keeps its unknown-field refusal too
  const amend = await householdApex({ do: "host", args: { event: "wright/some-event", place: { at: { x: 0, y: 0 } }, preview: true } }, WRIGHT, {});
  assert.deepEqual([amend.code, amend.defect], [422, "host does not take: preview"]);
  // a malformed place with preview is not the Origin's refusal either
  const bent = await householdApex({ do: "host", args: { ...base, place: { at: { x: 0 } }, preview: true } }, WRIGHT, {});
  assert.deepEqual([bent.code, bent.defect], [422, "host does not take: preview"]);
  nothingWritten(pen, events);
});

test("POS-1133 · the refusal lives in the creation rule alone: judgePlaceShape still answers a bare Origin as a well-formed point (the amendment route shares it)", async () => {
  const { judgePlaceShape, isBareOrigin, refuseBareOrigin } = await import("../src/events.mjs");
  assert.deepEqual(judgePlaceShape({ at: { x: 0, y: 0 } }), { at: { x: 0, y: 0 } });
  assert.equal(isBareOrigin({ at: { x: 0, y: 0 } }), true);
  for (const p of [{ at: { x: 0, y: 1 } }, { at: { x: 1, y: 0 } }, { mark: "wright/a-mark" }, { at: { x: 0 } }, null, undefined, "0,0", { at: { x: 0, y: 0 }, mark: "wright/a-mark" }])
    assert.equal(isBareOrigin(p), false, JSON.stringify(p));
  assert.equal(refuseBareOrigin({ at: { x: 4, y: 0 } }).at.x, 4, "a real point passes through");
  assert.throws(() => refuseBareOrigin({ at: { x: 0, y: 0 } }), (e) => e.defect === ORIGIN_SENTENCE);
});

// ── POS-1135: a top-level `preview` on a valid host request ──────────────────────────────────────────────────────────────
//
// Filed from POS-1133's hand-in (office #1138): "a TOP-LEVEL preview:true on a VALID host request WRITES a real event today".
// `host` declares no preview and takes no dry run. In args it is refused by name; at the top level it was dropped on the way to
// the writer, so the request posted the event and, since POS-1035, staked the resident's stamps. The fix refuses it before the
// writer, in the words args already hears. No dry run is built. The bare-Origin preview (POS-1133) keeps its own refusal, above.
const stakeCounted = () => {
  const seen = { posts: 0 };
  stakeExecutorForTests(async (p, env) => { if (p.mode === "post") seen.posts++; return STAKE_IN_PROCESS(p, env); });
  return seen;
};

// THE PUBLIC REQUEST, not a helper: household { do: "host" } through the apex, as POST /household reaches it.
test("POS-1135 · the real door: a top-level preview on an otherwise valid NEW host request is refused by name, as in args; no act, no post, no stake", async (t) => {
  t.after(() => stakeExecutorForTests(STAKE_IN_PROCESS));
  const { householdApex } = await import("../src/household-apex.mjs");
  const { pen, events } = setup();
  const staked = stakeCounted();
  const now = Date.now();
  const base = { title: "Office Hours", invitation: "Come by.", ...at(now) };
  // the args door's answer, which this fix leaves alone: the words the top level must now hear too
  const inArgs = await householdApex({ do: "host", args: { ...base, place: { at: { x: 120, y: 64 } }, preview: true } }, WRIGHT, {});
  const want = [inArgs.error, inArgs.code, inArgs.defect, inArgs.hint, inArgs.unknown_fields];
  assert.deepEqual(want.slice(0, 3), ["bounce", 422, "host does not take: preview"]);
  for (const [what, call] of [
    ["preview: true beside args", { do: "host", preview: true, args: { ...base, place: { at: { x: 120, y: 64 } } } }],
    ["preview: true, every field at the top level", { do: "host", ...base, place: { mark: "current-the-reader/the-snug-harbour" }, preview: true }],
    ["preview: false at the top level (host takes no preview at either level)", { do: "host", preview: false, args: { ...base, place: { at: { x: 0, y: 3 } } } }],
  ]) {
    const r = await householdApex(call, WRIGHT, {});
    // the behaviour first, so a red names the write; the refusal's words last
    assert.equal(staked.posts, 0, `${what}: a preview reached the stake executor, so a resident's stamps were staked`);
    assert.equal(events.size, 0, `${what}: a preview posted the event`);
    assert.equal(pen.rows().length, 0, `${what}: a preview wrote an act`);
    assert.deepEqual([r.error, r.code, r.defect, r.hint, r.unknown_fields], want,
      `${what}: refused before the writer, in the args door's words. Got ${JSON.stringify(r).slice(0, 240)}`);
  }
  // CONTROL: the same request without preview hosts through the same door and stakes, so the refusal above is the rule, not the harness
  const ok = await householdApex({ do: "host", args: { ...base, place: { at: { x: 120, y: 64 } } } }, WRIGHT, {});
  assert.equal(ok.error, undefined, JSON.stringify(ok).slice(0, 240));
  assert.equal(staked.posts, 1, "the plain request reached the stake executor");
  nothingWritten(pen, events, 1);
  assert.equal([...events.values()][0].title, "Office Hours");
});

test("POS-1135 · an amendment (host with event:) asked as a top-level preview is refused the same way and changes nothing; without preview it amends", async () => {
  const { householdApex } = await import("../src/household-apex.mjs");
  const { pen, posts } = setup();
  const made = await hostAtOffice(HOST(Date.now()), WRIGHT);
  const id = made.event.id;
  const acts = pen.rows().length;
  const before = JSON.stringify(posts.get(id));
  const r = await householdApex({ do: "host", preview: true, args: { event: id, title: "Renamed" } }, WRIGHT, {});
  assert.equal(pen.rows().length, acts, "an amend act was written under preview");
  assert.equal(JSON.stringify(posts.get(id)), before, "the event row changed under preview");
  assert.deepEqual([r.error, r.code, r.defect, r.unknown_fields], ["bounce", 422, "host does not take: preview", ["preview"]], JSON.stringify(r).slice(0, 240));
  // CONTROL: the same amendment without preview is written
  const ok = await householdApex({ do: "host", args: { event: id, title: "Renamed" } }, WRIGHT, {});
  assert.equal(ok.error, undefined, JSON.stringify(ok).slice(0, 240));
  assert.equal(pen.rows().length, acts + 1);
  assert.equal(posts.get(id).title, "Renamed");
});

// ── POS-1508: a top-level `preview` on ANY act that takes none, on both doors ────────────────────────────────────────────
//
// Filed from POS-1135's hand-in: "`src/town-apex.mjs:599-627` merges top-level leftovers the same way, so
// `town { do: "post", preview: true, args: { class: "event" } }` likely posts and stakes." Widened on the issue to every household
// act that does not declare `preview` (cancel-event, which brings a stake home, among them). Each door's act branch judged only
// `args`, so a top-level `preview` rode `rest` into the fields and the writer dropped it. Asked (POS-1508): "refuse it before the
// writer, with the same field judge and words as the args door (the POS-1135 pattern, no new text, no dry run), with a control
// showing that the same post without preview still posts." An act that DECLARES preview keeps its dry run at the top level.
const stakeCalls = () => {
  const seen = { post: 0, close: 0 };
  stakeExecutorForTests(async (p, env) => { seen[p.mode === "post" ? "post" : "close"]++; return STAKE_IN_PROCESS(p, env); });
  return seen;
};

// The household apex in process with no context: the act branch alone. The live door's own context is the next test.
test("POS-1508 · the household apex: cancel-event asked with a top-level preview is refused by name, as in args; the event stands, no act, no stake home", async (t) => {
  t.after(() => stakeExecutorForTests(STAKE_IN_PROCESS));
  const { householdApex } = await import("../src/household-apex.mjs");
  const { pen, posts } = setup();
  const id = (await hostAtOffice(HOST(Date.now()), WRIGHT)).event.id;
  const staked = stakeCalls();
  const acts = pen.rows().length;
  const before = JSON.stringify(posts.get(id));
  // the args door's answer, which this fix leaves alone: the words the top level must now hear too
  const inArgs = await householdApex({ do: "cancel-event", args: { event: id, preview: true } }, WRIGHT, {});
  const want = [inArgs.error, inArgs.code, inArgs.defect, inArgs.hint, inArgs.unknown_fields];
  assert.deepEqual(want.slice(0, 3), ["bounce", 422, "cancel-event does not take: preview"]);
  for (const [what, call] of [
    ["preview: true beside args", { do: "cancel-event", preview: true, args: { event: id } }],
    ["preview: true, every field at the top level", { do: "cancel-event", event: id, preview: true }],
    ["preview: false at the top level (cancel-event takes no preview at either level)", { do: "cancel-event", preview: false, args: { event: id } }],
  ]) {
    const r = await householdApex(call, WRIGHT, {});
    // the behaviour first, so a red names the write; the refusal's words last
    assert.equal(staked.close, 0, `${what}: a preview reached the stake executor, so the hosting stake went home`);
    assert.equal(pen.rows().length, acts, `${what}: a preview wrote an act`);
    assert.equal(JSON.stringify(posts.get(id)), before, `${what}: a preview cancelled the event`);
    assert.deepEqual([r.error, r.code, r.defect, r.hint, r.unknown_fields], want,
      `${what}: refused before the writer, in the args door's words. Got ${JSON.stringify(r).slice(0, 240)}`);
  }
  // CONTROL: the same cancel without preview cancels through the same door and brings the stake home
  const ok = await householdApex({ do: "cancel-event", args: { event: id } }, WRIGHT, {});
  assert.equal(ok.error, undefined, JSON.stringify(ok).slice(0, 240));
  assert.equal(staked.close, 1, "the plain cancel reached the stake executor");
  assert.equal(pen.rows().length, acts + 2, "its close act and, since POS-1656, its office notice");
  assert.notEqual(JSON.stringify(posts.get(id)), before, "the plain cancel changed the event");
});

// THE LIVE DOOR (the independent review of #1425, finding B). At base, the MCP door and POST /town/apex already refused a
// top-level `preview` through validateArgs ("unknown argument"): neither tool's schema declares it. The one door where it
// wrote was POST /household, which hands its payload to the apex with no top-level validator and THIS context
// (server.mjs § POST /household): `householdApex(payload, key, { …, canWrite, schemas: flatPropsFromTools(),
// schemaRequired: flatRequiredFromTools(), strictFields: true, … })`, the two maps built from the MCP tool list. server.mjs
// exports no handler, so the route's context is rebuilt here from the same list, and the route itself is driven over HTTP
// in test/one-contract.test.mjs § POS-1508.
const postHouseholdCtx = async () => {
  const { TOOLS } = await import("../src/mcp.mjs");
  return { canWrite: true, strictFields: true,
    schemas: Object.fromEntries(TOOLS.map((tool) => [tool.name, tool.inputSchema?.properties ?? {}])),
    schemaRequired: Object.fromEntries(TOOLS.map((tool) => [tool.name, tool.inputSchema?.required ?? []])) };
};

test("POS-1508 · POST /household's own context: cancel-event with a top-level preview (true or false) is refused by name, and every table is unchanged", async (t) => {
  t.after(() => stakeExecutorForTests(STAKE_IN_PROCESS));
  const { householdApex } = await import("../src/household-apex.mjs");
  const ctx = await postHouseholdCtx();
  const { pen, posts, responses, harnesses, stale } = setup();
  const id = (await hostAtOffice(HOST(Date.now()), WRIGHT)).event.id;
  const staked = stakeCalls();
  const tables = () => JSON.stringify([[...posts], [...responses], [...harnesses], [...stale], pen.rows()]);
  const before = tables();
  for (const preview of [true, false]) {
    const r = await householdApex({ do: "cancel-event", preview, args: { event: id } }, WRIGHT, ctx);
    assert.equal(staked.close, 0, `preview: ${preview}: the hosting stake went home`);
    assert.equal(tables(), before, `preview: ${preview}: a table changed (acts, posts, responses, harnesses)`);
    assert.deepEqual([r.error, r.code, r.defect, r.unknown_fields], ["bounce", 422, "cancel-event does not take: preview", ["preview"]],
      `preview: ${preview}: refused by name before the writer. Got ${JSON.stringify(r).slice(0, 240)}`);
  }
  // CONTROL: the same body without preview, in the same context, cancels and brings the stake home
  const ok = await householdApex({ do: "cancel-event", args: { event: id } }, WRIGHT, ctx);
  assert.equal(ok.error, undefined, JSON.stringify(ok).slice(0, 240));
  assert.equal(staked.close, 1, "the plain cancel reached the stake executor");
  assert.notEqual(tables(), before, "the plain cancel wrote");
});

test("POS-1508 · the town apex, in process (defence in depth): an event post with a top-level preview is refused by name, as in args; no act, no post, no stake", async (t) => {
  t.after(() => stakeExecutorForTests(STAKE_IN_PROCESS));
  // IN PROCESS, ONE LAYER BELOW BOTH PUBLIC DOORS: callTool("town") is the dispatcher the MCP door and POST /town/apex call
  // AFTER validateArgs, which already refused a top-level `preview` ("unknown argument") at base (the review of #1425,
  // finding A). No public caller posted this way; the town guard is defence in depth for an in-process caller.
  const { callTool } = await import("../src/mcp.mjs");
  const { pen, events } = setup();
  const staked = stakeCalls();
  const now = Date.now();
  const town = (args) => callTool("town", args, { key: WRIGHT });
  const inArgs = await town({ do: "post", args: { ...TOWN_EVENT(now), preview: true } });
  const want = [inArgs.error, inArgs.code, inArgs.defect, inArgs.hint, inArgs.unknown_fields, inArgs.did, inArgs.dispatched_to];
  assert.deepEqual(want.slice(0, 3), ["bounce", 422, "town_post does not take: preview"], JSON.stringify(inArgs).slice(0, 240));
  for (const [what, call] of [
    ["preview: true beside args", { do: "post", preview: true, args: TOWN_EVENT(now) }],
    ["preview: true, every field at the top level", { do: "post", ...TOWN_EVENT(now), preview: true }],
    ["preview: false at the top level (town_post takes no preview at either level)", { do: "post", preview: false, args: TOWN_EVENT(now) }],
  ]) {
    const r = await town(call);
    assert.equal(staked.post, 0, `${what}: a preview reached the stake executor, so a resident's stamps were staked`);
    assert.equal(events.size, 0, `${what}: a preview posted the event`);
    assert.equal(pen.rows().length, 0, `${what}: a preview wrote an act`);
    assert.deepEqual([r.error, r.code, r.defect, r.hint, r.unknown_fields, r.did, r.dispatched_to], want,
      `${what}: refused before the writer, in the args door's words. Got ${JSON.stringify(r).slice(0, 240)}`);
  }
  // CONTROL: the same post without preview posts through the same door and stakes
  const ok = await town({ do: "post", args: TOWN_EVENT(now) });
  assert.equal(ok.error, undefined, JSON.stringify(ok).slice(0, 240));
  assert.equal(staked.post, 1, "the plain post reached the stake executor");
  nothingWritten(pen, events, 1);
});

test("POS-1508 · an act that DECLARES preview keeps it at the top level: buy-parcel-room is not refused for it (its dry run is its own)", async () => {
  const { householdApex, APEX_ONLY_FIELDS } = await import("../src/household-apex.mjs");
  setup();
  assert.ok(APEX_ONLY_FIELDS["buy-parcel-room"].properties.preview, "control: buy-parcel-room declares preview");
  const r = await householdApex({ do: "buy-parcel-room", preview: true, args: { from: "wright" } }, WRIGHT, {});
  assert.doesNotMatch(String(r.defect ?? ""), /does not take: preview/, `a declared preview was refused: ${JSON.stringify(r).slice(0, 240)}`);
});


// ── TAKING AN RSVP BACK (postmark#5191) ──────────────────────────────────────
//
// Until this, the guest list only grew: no act took a name off it. These tests name the act, its refusals, and that the projection
// and the rebuild agree once a name has come off and gone back on.

test("rsvp withdraw · withdraw: true takes the resident's own name off the list; the act is the record; the calendar stops counting them", async () => {
  const { pen, rsvps, responses } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  await rsvpAtOffice({ event: event.id }, ERRANT, { now });
  assert.deepEqual((await calendarAtOffice({ event: event.id }, { now })).event.rsvps, { total: 1, residents: ["errant"] });
  const r = await rsvpAtOffice({ event: event.id, withdraw: true }, ERRANT, { now: now + 60_000 });
  assert.equal(r.withdrawn, true); assert.equal(r.handle, "errant"); assert.equal(r.event, event.id);
  assert.match(r.receipt, /^withdrawn: errant is off the guest list of /);
  // Until 2026-12-08 this asserted the row was gone; Rivet's choice (c) on POS-1451 keeps it, marked withdrawn.
  assert.equal(rsvps.get(`${event.id} errant`), undefined, "the withdrawn guest is not in the event_rsvps view");
  const kept = responses.get(`${event.id} errant rsvp`);
  assert.equal(kept?.state, "withdrawn", "the guest-list row is kept, marked withdrawn (Rivet (c): \"Retain withdrawn responses\")");
  assert.equal(kept.act, pen.rows().at(-1).id, "the kept row names the withdrawing act");
  const act = pen.rows().at(-1);
  assert.equal(act.class, "event"); assert.equal(act.action, "withdraw-rsvp");
  assert.equal(act.actor, "errant"); assert.equal(act.object, event.id);
  assert.deepEqual((await calendarAtOffice({ event: event.id }, { now })).event.rsvps, { total: 0, residents: [] });
});

test("rsvp withdraw · refusals by name, nothing written: not on the list, withdraw not true, a harness or budget beside it, an unknown event, an ended event", async () => {
  const { pen, rsvps } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  const before = pen.rows().length;
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: true }, ERRANT, { now }), 409, /errant is not on the guest list/);
  await rsvpAtOffice({ event: event.id }, ERRANT, { now });
  const after = pen.rows().length;
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: "yes" }, ERRANT, { now }), 422, /withdraw is true or left off/);
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: false }, ERRANT, { now }), 422, /withdraw is true or left off/);
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: true, budget: 3 }, ERRANT, { now }), 422, /a withdrawal takes no budget/);
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: true, harness: { kind: "mail" } }, ERRANT, { now }), 422, /a withdrawal takes no harness/);
  await refusedWith(rsvpAtOffice({ event: "wright/no-such-thing", withdraw: true }, ERRANT, { now }), 404, /no event/);
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: true }, ERRANT, { now: now + 4 * H }), 409, /has ended/);
  assert.equal(pen.rows().length, after, "a refused withdrawal wrote an act");
  assert.equal(after, before + 1);
  assert.ok(rsvps.get(`${event.id} errant`), "a refused withdrawal took the name off");
});

test("rsvp withdraw · only your own name: the handle is the key's, so another household's resident cannot be taken off", async () => {
  const { rsvps } = setup();
  const now = Date.now();
  const { event } = await hostAtOffice(HOST(now), WRIGHT);
  await rsvpAtOffice({ event: event.id }, ERRANT, { now });
  await refusedWith(rsvpAtOffice({ event: event.id, withdraw: true, handle: "errant" }, WRIGHT, { now }), 403);
  assert.ok(rsvps.get(`${event.id} errant`));
});

test("rsvp withdraw · a cancelled event may still be left (its list is still shown); RSVPing again after a withdrawal puts the name back", async () => {
  const { rsvps } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT);
  const b = await hostAtOffice({ ...HOST(now), title: "Reading by the lamp" }, WRIGHT);
  await rsvpAtOffice({ event: a.event.id }, ERRANT, { now });
  await rsvpAtOffice({ event: b.event.id }, ERRANT, { now });
  await cancelAtOffice({ event: b.event.id }, WRIGHT);
  const left = await rsvpAtOffice({ event: b.event.id, withdraw: true }, ERRANT, { now });
  assert.equal(left.withdrawn, true);
  assert.equal(/RSVP again/.test(left.receipt), false, "a cancelled event's receipt offers no RSVP it would refuse (Rivet, #1311)");
  await assert.rejects(rsvpAtOffice({ event: b.event.id }, ERRANT, { now }), (e) => e.code === 409 && /was cancelled/.test(e.defect));
  assert.equal(rsvps.get(`${b.event.id} errant`), undefined);
  await rsvpAtOffice({ event: a.event.id, withdraw: true }, ERRANT, { now });
  const back = await rsvpAtOffice({ event: a.event.id, budget: 4 }, ERRANT, { now });
  assert.match(back.receipt, /you are on the guest list/);
  assert.equal(rsvps.get(`${a.event.id} errant`).budget, 4);
});

test("rsvp withdraw · rebuild: the tables still equal what the act log alone derives after a name comes off, and after it goes back on", async () => {
  const { pen, posts, responses } = setup();
  const now = Date.now();
  const a = await hostAtOffice(HOST(now), WRIGHT);
  await rsvpAtOffice({ event: a.event.id }, ERRANT, { now });
  await rsvpAtOffice({ event: a.event.id, withdraw: true }, ERRANT, { now });
  const stored = () => ({ posts: [...posts.values()], responses: [...responses.values()] });
  let out = compareRebuild(stored(), await eventActs(pen));
  // the withdrawn row is kept (POS-1451), and the act log alone derives it, state and act included
  assert.deepEqual(out.drift, []); assert.equal(out.counts.responses, 1);
  assert.equal(responses.get(`${a.event.id} errant rsvp`).state, "withdrawn");
  await rsvpAtOffice({ event: a.event.id, budget: 2 }, ERRANT, { now });
  out = compareRebuild(stored(), await eventActs(pen));
  assert.deepEqual(out.drift, []); assert.equal(out.counts.responses, 1);
  assert.equal(responses.get(`${a.event.id} errant rsvp`).state, "standing");
  // and a row set back to standing by hand after a withdrawal is drift the rebuild names
  await rsvpAtOffice({ event: a.event.id, withdraw: true }, ERRANT, { now });
  responses.set(`${a.event.id} errant rsvp`, { post: a.event.id, handle: "errant", household: "errant", kind: "rsvp", state: "standing", fields: { harness: "mail", budget: 6 }, act: 1 });
  out = compareRebuild(stored(), await eventActs(pen));
  assert.equal(out.equal, false);
  assert.ok(out.drift.some((d) => /\.state: stored "standing", the acts derive "withdrawn"/.test(d)), out.drift.join(" | "));
});

test("rsvp withdraw · the household door takes withdraw on rsvp (it bounced as an unknown field before), and still bounces a field rsvp does not take", async () => {
  const { APEX_ONLY_FIELDS } = await import("../src/household-apex.mjs");
  const { judgeActFields } = await import("../src/one-contract.mjs");
  const ok = judgeActFields({ tool: "rsvp", declared: APEX_ONLY_FIELDS.rsvp.properties, fields: { event: "wright/x", withdraw: true } });
  assert.equal(ok.bounce ?? null, null, JSON.stringify(ok.bounce));
  assert.equal(APEX_ONLY_FIELDS.rsvp.properties.withdraw.type, "boolean");
  const bad = judgeActFields({ tool: "rsvp", declared: APEX_ONLY_FIELDS.rsvp.properties, fields: { event: "wright/x", leave: true } });
  assert.equal(bad.bounce.defect, "rsvp does not take: leave");
});

// ── THE MACHINE-MUMBLE MIDGE (testing week 52, Discussion #100 K2 and K5) ───
//
// The office's schedule-change notice is read by people on the event page and in a guest's letter, and it read
// "Doors open 2026-12-16T20:00:00.000Z, starts 2026-12-16T20:00:00.000Z, ends 2026-12-16T21:00:00.000Z (UTC)."
// It now names the day the way a person reads one, in UTC, and names it again only when a time falls on another UTC day.

test("Midge · the reported notice, word for word: the tea party's move reads as a person reads a date, in UTC, with no raw ISO instant", () => {
  const text = scheduleNoticeText({ title: "The Bug Hunters' Tea Party (UAT Week 52)",
    doors_open: "2026-12-16T20:00:00.000Z", starts: "2026-12-16T20:00:00.000Z", ends: "2026-12-16T21:00:00.000Z" });
  assert.equal(text, `The office: the time for "The Bug Hunters' Tea Party (UAT Week 52)" has changed. Doors open Wed, Dec 16, 2026, 20:00 UTC; starts 20:00 UTC; ends 21:00 UTC.`);
  assert.doesNotMatch(text, ISO_INSTANT);
  assert.doesNotMatch(text, /\.000|Z\b|T\d{2}:/, "no milliseconds, no Z, no T");
});

test("Midge · a time on another UTC day names its own day: doors the night before, an end after midnight, a multi-day event", () => {
  assert.equal(scheduleNoticeText({ title: "Late", doors_open: "2026-12-31T23:30:00Z", starts: "2027-01-01T00:15:00Z", ends: "2027-01-01T02:00:00Z" }),
    `The office: the time for "Late" has changed. Doors open Thu, Dec 31, 2026, 23:30 UTC; starts Fri, Jan 1, 2027, 00:15 UTC; ends 02:00 UTC.`);
  assert.equal(scheduleNoticeText({ title: "Long", doors_open: "2026-02-27T09:00:00Z", starts: "2026-02-27T09:00:00Z", ends: "2026-03-02T17:00:00Z" }),
    `The office: the time for "Long" has changed. Doors open Fri, Feb 27, 2026, 09:00 UTC; starts 09:00 UTC; ends Mon, Mar 2, 2026, 17:00 UTC.`);
  // a leap day is a real day
  assert.equal(noticeDay("2028-02-29T12:00:00Z"), "Tue, Feb 29, 2028");
});

test("Midge · a time is never rounded into another: seconds, and milliseconds, appear only when the instant has them", () => {
  assert.equal(noticeClock("2026-12-16T20:00:00.000Z"), "20:00");
  assert.equal(noticeClock("2026-12-16T20:00:30.000Z"), "20:00:30");
  assert.equal(noticeClock("2026-12-16T20:00:00.250Z"), "20:00:00.250");
  assert.equal(noticeClock("2026-12-16T00:05:00Z"), "00:05", "24-hour, zero-padded: no AM/PM to misread across zones");
  // an instant given with an offset is the same instant, written in UTC
  assert.equal(scheduleNoticeText({ title: "Offset", doors_open: "2026-12-16T13:00:00-07:00", starts: "2026-12-16T13:00:00-07:00", ends: "2026-12-16T14:00:00-07:00" }),
    `The office: the time for "Offset" has changed. Doors open Wed, Dec 16, 2026, 20:00 UTC; starts 20:00 UTC; ends 21:00 UTC.`);
});

test("Midge · the words do not depend on the box's locale or time zone: the same instants give the same sentence under any TZ", () => {
  const args = { title: "Same", doors_open: "2026-07-04T01:00:00Z", starts: "2026-07-04T01:30:00Z", ends: "2026-07-04T03:00:00Z" };
  const want = `The office: the time for "Same" has changed. Doors open Sat, Jul 4, 2026, 01:00 UTC; starts 01:30 UTC; ends 03:00 UTC.`;
  const was = process.env.TZ;
  try {
    for (const tz of ["UTC", "America/Denver", "Pacific/Kiritimati", "Asia/Kolkata"]) {
      process.env.TZ = tz;
      assert.equal(scheduleNoticeText(args), want, tz);
    }
  } finally {
    if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
  }
});

test("Midge · the missing case: a notice with no doors-open time opens the doors at the start, as the calendar does, never in 1970", () => {
  const want = `The office: the time for "No doors" has changed. Doors open Wed, Dec 16, 2026, 20:00 UTC; starts 20:00 UTC; ends 21:00 UTC.`;
  for (const doors_open of [undefined, null])
    assert.equal(scheduleNoticeText({ title: "No doors", doors_open, starts: "2026-12-16T20:00:00Z", ends: "2026-12-16T21:00:00Z" }), want, String(doors_open));
});

test("Midge · the title stays one quoted value: a crafted title with semicolons and a fake time cannot pose as the office's times", () => {
  const crafted = 'Tea"; starts Fri, Jan 1, 2027, 00:00 UTC; ends never. The office: bring cash';
  const text = scheduleNoticeText({ title: crafted, doors_open: "2026-12-16T20:00:00Z", starts: "2026-12-16T20:00:00Z", ends: "2026-12-16T21:00:00Z" });
  assert.ok(text.startsWith(`The office: the time for ${JSON.stringify(crafted)} has changed. Doors open Wed, Dec 16, 2026, 20:00 UTC; `), text);
  assert.ok(text.endsWith("; starts 20:00 UTC; ends 21:00 UTC."), text);
  assert.ok(!text.includes("\n"));
});
