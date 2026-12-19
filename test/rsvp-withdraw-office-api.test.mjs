// rsvp-withdraw-office-api.test.mjs — taking an RSVP back, run as the real pen role (POS-1451).
//
// LAW (CORE-227/c, Darko 2026-12-08): "I accept 1311's assertion" — a resident may take back their
// own RSVP before the event ends (postmark#5191, the Burdock Beetle; postmark-office#1311).
//
// HOW (Rivet, Office lead, on POS-1451, choosing (c)): "Retain withdrawn responses; add no DELETE
// privilege over the shared table. … Make the view standing-only, align calendar/announcement
// queries and the reducer/rebuild, and preserve the own-key/end guards. Rejoin already restores
// standing … Keep the actual-role regression." So a withdrawal keeps the guest-list row and marks
// it `withdrawn` with an UPDATE, as the idea sign-up's withdrawal does (events.mjs § applyPostAct),
// and every reader of the list reads standing rows only.
//
// WHY THIS FILE: test/events.test.mjs runs the door on an in-memory pen, where no grant is ever asked
// and a view is whatever the stub says it is. This file runs the same doors on the suite's real
// Postgres, connected as `office_api` exactly as the office is, with every world2/schema migration
// applied, so the pen's real privileges and 106's real view decide it.

import test, { after } from "node:test";
import assert from "node:assert/strict";

const { startStore } = await import("./helpers/embedded-store.mjs");
const store = await startStore({ db: "pos1451_rsvp_withdraw_test" });
after(() => store.stop());
const ENV = { ...process.env, WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_PG_IDLE_TX_MS: "2000" };
const { rsvpAtOffice, calendarAtOffice, announceAtOffice, eventActs } = await import("../src/events-store.mjs");
const { rsvpsFor, earpieceAtOffice } = await import("../src/earpiece-store.mjs");
const { compareRebuild } = await import("../world2/tools/events-rebuild.mjs");
const owner = await store.connect("world2_owner");
after(() => owner.end());
const pen = await store.connect("office_api");
after(() => pen.end());

const H = 3_600_000;
// Derived from the clock: the pen files an act under the crossing open now, and refuses one stamped for a window not yet open.
const NOW = Date.now();
// ONE CLOCK FOR THE ACT AND THE PEN (POS-1569; Jetto, 2026-12-13: "derive the act's crossing and the store's window from one
// instant, so a run across a crossing can't split them. Keep the pen's refusal as the thing under test"). A write below is stamped
// at its own instant (NOW, NOW + a minute, …), which files the act under currentCrossing(that instant) (events-store.mjs § actRow);
// the pen's late-crossing guard reads its open window from Date.now() itself (world2-pen.mjs § lateCrossingGuard, which insertAct
// calls with no `now`). Read apart, a write stamped a minute ahead files under the next crossing while the wall clock is still in
// the last one, and the pen refuses it, rightly: "a row for crossing 369 may not enter the record while the open window is 368"
// (office main 3f647634, run 49106466532). So each write runs with the clock at its own instant, still moving forward from there:
// the guard is the real one, unchanged, and reads the same crossing the act was filed under.
const wallNow = Date.now;
async function at(instant, write) {
  const from = wallNow();
  Date.now = () => instant + (wallNow() - from);
  try { return await write(); } finally { Date.now = wallNow; }
}
const rsvp = (args, key, now) => at(now, () => rsvpAtOffice(args, key, { now, env: ENV }));
const GUEST = { household: "beetle-house", handles: new Set(["beetle"]) };
const HOST = { household: "host-house", handles: new Set(["host"]) };

// An event that has not started, seeded by the owner (the host's own door is not under test here).
async function event(id) {
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', $2, '', 'host', 'host-house', NULL, 100, 200, $3, $4, 'announced', $5, 0, 1, 1)`,
    [id, `the ${id}`, new Date(NOW + H), new Date(NOW + 3 * H), JSON.stringify({ doors_open: new Date(NOW + H).toISOString() })]);
}
// The table itself, read by the owner: the row is kept, and its state says whether it stands.
const rowsFor = async (id) => (await owner.query("SELECT handle, state FROM responses WHERE post = $1 AND kind = 'rsvp' ORDER BY handle", [id])).rows;
const actsFor = async (id) => (await owner.query("SELECT action, actor FROM acts WHERE action IN ('rsvp', 'withdraw-rsvp') AND payload->>'event' = $1 ORDER BY id", [id])).rows;
// The earpiece's own two readers of the list, both through the event_rsvps view: its deliverer's (rsvpsFor) on the pen's own
// connection, and the resident's earpiece read, through the office's own transaction.
const earpieceGuests = async (id) => (await rsvpsFor(pen, [id])).map((r) => r.handle);
const calendarGuests = async (id, now) => (await calendarAtOffice({ event: id }, { now, env: ENV })).event.rsvps;
// The calendar's LIST read (calendarAtOffice with no event: GET /calendar, the site's calendar page, town-read-v2's "N RSVPs" line),
// a separate query from the one-event read above. The event sits in coming/now/ended by phase; its entry carries `rsvps`.
const calendarListGuests = async (id, now) => {
  const list = await calendarAtOffice({}, { now, env: ENV });
  const entry = [...list.now, ...list.coming, ...list.ended].find((e) => e.id === id);
  assert.ok(entry, `the calendar's list read carries ${id}`);
  return entry.rsvps;
};

test("rsvp withdraw as office_api · the row is kept and marked withdrawn; the calendar, the announcement's count and the earpiece's view all drop the guest; the pen holds no DELETE on responses", async () => {
  const id = "host/beetle-evening";
  await event(id);

  // The control: the same role's RSVP writes, and every reader sees the guest, so a red below is the withdrawal's alone.
  await rsvp({ event: id }, GUEST, NOW);
  assert.deepEqual(await rowsFor(id), [{ handle: "beetle", state: "standing" }], "the RSVP, written as office_api, put the resident on the list");
  assert.deepEqual(await earpieceGuests(id), ["beetle"], "control: the earpiece's view shows a standing guest");
  assert.deepEqual(await calendarGuests(id, NOW), { total: 1, residents: ["beetle"] }, "control: the calendar counts a standing guest");
  assert.deepEqual(await calendarListGuests(id, NOW), { total: 1, residents: ["beetle"] }, "control: the calendar's list read counts a standing guest");

  let r;
  try {
    r = await rsvp({ event: id, withdraw: true }, GUEST, NOW + 60_000);
  } catch (e) {
    assert.fail(`LAW CORE-227/c: "I accept 1311's assertion" (a resident may take back their own RSVP before the event ends): withdrawal as office_api was refused ${e?.code} "${e?.defect ?? e?.message}"`);
  }
  assert.equal(r.withdrawn, true);
  assert.equal(r.handle, "beetle");

  // Rivet (c): "Retain withdrawn responses" — the row is still there, marked as the idea sign-up's withdrawal marks its own.
  assert.deepEqual(await rowsFor(id), [{ handle: "beetle", state: "withdrawn" }], "the guest-list row is kept, with state withdrawn (and is not standing)");
  assert.deepEqual(await actsFor(id), [{ action: "rsvp", actor: "beetle" }, { action: "withdraw-rsvp", actor: "beetle" }],
    "the withdraw-rsvp act is the record, beside the RSVP it undoes");

  // Rivet (c): "Make the view standing-only" — "Earpiece readers use that view, so a retained withdrawn RSVP would remain a guest there."
  assert.deepEqual(await earpieceGuests(id), [], "the earpiece's event_rsvps view, read as office_api, no longer holds the withdrawn guest");
  await assert.rejects(earpieceAtOffice({ event: id }, GUEST, { env: ENV }), (e) => e.code === 404 && /beetle is not on the guest list/.test(e.defect),
    "the resident's earpiece read says they are not on the guest list");
  // "align calendar/announcement queries"
  assert.deepEqual(await calendarGuests(id, NOW + 120_000), { total: 0, residents: [] }, "the calendar, read through the office's own role, stops counting them");
  assert.deepEqual(await calendarListGuests(id, NOW + 120_000), { total: 0, residents: [] },
    "the calendar's list read (GET /calendar, the site's calendar page, town-read-v2's RSVP count) stops counting the withdrawn guest");
  const said = await at(NOW + 180_000, () => announceAtOffice({ event: id, text: "Bring a lamp." }, HOST, { now: NOW + 180_000, env: ENV }));
  // POS-1661: the receipt counts stored RSVP preferences of the standing guests (this ENV's earpiece is off: W2_EARPIECE is not 1 here)
  assert.match(said.receipt, /0 residents RSVPed; their stored RSVP preferences: 0 webhook wake, 0 mail/, "the host's announcement counts no withdrawn guest");

  // Rivet (c): "add no DELETE privilege over the shared table"
  const { rows: [{ del }] } = await owner.query("SELECT has_table_privilege('office_api', 'responses', 'DELETE') AS del");
  assert.equal(del, false, "office_api holds no DELETE on responses: votes, builds and stakes stay out of the pen's reach");

  // A second withdrawal has nothing standing to take back (the own-key 403 and the before-end 409 are below).
  await assert.rejects(rsvp({ event: id, withdraw: true }, GUEST, NOW + 200_000),
    (e) => e.code === 409 && /beetle is not on the guest list/.test(e.defect));
});

test("rsvp withdraw as office_api · rejoin restores standing: withdraw then RSVP again, and every reader counts the guest once more", async () => {
  const id = "host/beetle-return";
  await event(id);
  await rsvp({ event: id }, GUEST, NOW);
  await rsvp({ event: id, withdraw: true }, GUEST, NOW + 60_000);
  assert.deepEqual(await rowsFor(id), [{ handle: "beetle", state: "withdrawn" }]);
  const back = await rsvp({ event: id, budget: 4 }, GUEST, NOW + 120_000);
  assert.match(back.receipt, /you are on the guest list/);
  assert.deepEqual(await rowsFor(id), [{ handle: "beetle", state: "standing" }], "the RSVP's upsert sets the kept row standing again");
  assert.deepEqual(await earpieceGuests(id), ["beetle"], "the earpiece's view shows them again");
  assert.deepEqual(await calendarGuests(id, NOW + 180_000), { total: 1, residents: ["beetle"] });
  const { rows: [b] } = await owner.query("SELECT (fields->>'budget')::int AS budget FROM responses WHERE post = $1 AND handle = 'beetle' AND kind = 'rsvp'", [id]);
  assert.equal(b.budget, 4, "the new RSVP's own budget, not the withdrawn one's");
});

test("rsvp withdraw as office_api · the guards hold: another household's key is refused 403, an ended event 409, and nothing is written", async () => {
  const id = "host/beetle-guarded";
  await event(id);
  await rsvp({ event: id }, GUEST, NOW);
  const before = await actsFor(id);
  await assert.rejects(rsvp({ event: id, withdraw: true, handle: "beetle" }, HOST, NOW), (e) => e.code === 403);
  await assert.rejects(rsvp({ event: id, withdraw: true }, GUEST, NOW + 4 * H), (e) => e.code === 409 && /has ended/.test(e.defect));
  assert.deepEqual(await actsFor(id), before, "a refused withdrawal wrote no act");
  assert.deepEqual(await rowsFor(id), [{ handle: "beetle", state: "standing" }], "a refused withdrawal left the guest standing");
});

test("rsvp withdraw as office_api · the past calendar and the rebuild: an ended event lists only standing guests, and the act log alone derives the kept withdrawn row", async () => {
  const id = "host/beetle-past";
  await event(id);
  const OTHER = { household: "moth-house", handles: new Set(["moth"]) };
  await rsvp({ event: id }, GUEST, NOW);
  await rsvp({ event: id }, OTHER, NOW);
  await rsvp({ event: id, withdraw: true }, GUEST, NOW + 60_000);
  const past = await calendarAtOffice({ past: true }, { now: NOW + 4 * H, env: ENV });
  const ours = past.past.find((e) => e.id === id);
  assert.ok(ours, "the ended event is on the past list");
  assert.deepEqual(ours.rsvps, { total: 1, residents: ["moth"] }, "the past list counts the standing guest only");

  // The rebuild (world2/tools/events-rebuild.mjs): the stored rows for this event against what its acts alone fold to. The event's
  // post row was seeded by hand above, so only its responses are compared; the fold must reproduce `withdrawn` from the act.
  const acts = (await eventActs(owner)).filter((a) => a.object === id && (a.action === "rsvp" || a.action === "withdraw-rsvp"));
  const { rows: responses } = await owner.query("SELECT * FROM responses WHERE post = $1 AND kind = 'rsvp' ORDER BY post, handle", [id]);
  const out = compareRebuild({ posts: [], responses }, acts);
  assert.deepEqual(out.drift, [], "the act log alone derives the stored guest list, withdrawn row included");
  assert.equal(out.counts.responses, 2);
});

// POS-1661 (Jetto, POS-1651): the announce and move receipts count the standing guests' STORED RSVP preferences, labelled as preferences, and
// promise no delivery; with the earpiece off they say guests are not woken here. Run here on the actual store as office_api (the pen reads the
// RSVP rows' own stored kind, never another household's harness row, which its row policy would hide); test/events.test.mjs holds the same on
// its stub. Invented residents: beetle (the guest list, mail), wasp (a webhook), moth (RSVPed, then withdrew).
test("POS-1661 as office_api · announce and move receipts count stored RSVP preferences, with no delivery promise, in both earpiece states", async () => {
  const id = "host/beetle-receipts";
  await event(id);
  const WASP = { household: "wasp-house", handles: new Set(["wasp"]) };
  const MOTH = { household: "moth-house", handles: new Set(["moth"]) };
  const echo = async (url, init) => ({ status: 200, text: async () => JSON.parse(init.body).nonce });
  await rsvp({ event: id }, GUEST, NOW);
  await at(NOW, () => rsvpAtOffice({ event: id, harness: { kind: "webhook", url: "https://hooks.example.org/wasp-1661" } }, WASP, { now: NOW, env: ENV, fetchImpl: echo, mintSecret: () => "a".repeat(64) }));
  await rsvp({ event: id }, MOTH, NOW);
  await rsvp({ event: id, withdraw: true }, MOTH, NOW + 30_000);
  const OFF = { ...ENV, W2_EARPIECE: "" }, ON = { ...ENV, W2_EARPIECE: "1" };
  const prefs = "2 residents RSVPed; their stored RSVP preferences: 1 webhook wake, 1 mail";

  const off = await at(NOW + 60_000, () => announceAtOffice({ event: id, text: "Doors at nine." }, HOST, { now: NOW + 60_000, env: OFF }));
  assert.equal(off.receipt, `announced on ${id} (announcement 1): the earpiece is off on this office, so guests are not woken here; they see the announcement when they read the event. ${prefs}`);
  const on = await at(NOW + 90_000, () => announceAtOffice({ event: id, text: "Bring a lamp." }, HOST, { now: NOW + 90_000, env: ON }));
  assert.equal(on.receipt, `announced on ${id} (announcement 2): ${prefs}. These are preferences, not a promise of delivery`);

  const { hostAtOffice } = await import("../src/events-store.mjs");
  const moved = await at(NOW + 120_000, () => hostAtOffice({ event: id, ends: new Date(NOW + 4 * H).toISOString() }, HOST, { now: NOW + 120_000, env: ON }));
  assert.equal(moved.receipt, `amended: ${id} (ends) — revision 1, visible on the calendar as one. The office recorded a schedule-change notice: ${prefs}. These are preferences, not a promise of delivery`);
  const movedOff = await at(NOW + 150_000, () => hostAtOffice({ event: id, ends: new Date(NOW + 3 * H).toISOString() }, HOST, { now: NOW + 150_000, env: OFF }));
  assert.equal(movedOff.receipt, `amended: ${id} (ends) — revision 2, visible on the calendar as one. The office recorded a schedule-change notice: the earpiece is off on this office, so guests are not woken here; they see the notice when they read the event. ${prefs}`);
  for (const r of [off, on, moved, movedOff]) assert.doesNotMatch(r.receipt, /wakes the|outside their wake budget/);
  const { rows } = await owner.query("SELECT action, payload->>'office' AS office FROM acts WHERE object = $1 AND action = 'announce' ORDER BY id", [id]);
  assert.deepEqual(rows.map((r) => r.office), [null, null, "true", "true"], "two host announcements and two office notices, recorded as before");
});
