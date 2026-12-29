// house-doorstep.test.mjs — POS-1311: the house's doorstep, once (the office piece of UI-55).
//
// The Hearth's quests, votes, nearby, here and doorstep parts read ONE projection, asked for on the house read (`doorstep: true`). The claims held here:
//
//   1. SHAPE      the documented carrier: `doorstep` beside the unchanged house answer, town facts with their source identities, owner rows with theirs.
//   2. ONCE       one resident or fourteen: the town's four readers, the house's needs and the unread are each asked ONCE; only each resident's own steps and World view repeat.
//   3. VIEWPOINT  each held resident's row is from THEIR own World view, never another's; a say is never quoted, no note-to-self, no `heard`.
//   4. SCOPE      keyless, an unrelated key and a non-resident key get the town alone (no private headings); a partial key gets its own residents only; an owner → anonymous →
//                 narrowed re-read answers each scope afresh. Declared membership is not authority.
//   5. HONESTY    not-ashore, unavailable and known empty are three different words.
//   6. COMPATIBLE without the flag the house answer is byte-for-byte as it was, and the public Hearth bundle never asks for the projection.
//
//   node --test test/house-doorstep.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { houseDoorstep, townFacts, TOWN_ROWS } from "../src/house-doorstep.mjs";
import { HEARTH_PARTS } from "../src/hearth-bundle.mjs";
import { HOUSEHOLD_READ_FIELDS } from "../src/household-apex.mjs";

const SLUG = "the-fixture";
const names = (n, p = "r") => Array.from({ length: n }, (_, i) => `${p}${String(i).padStart(2, "0")}`);

/** A house of `members` (all ashore but `harbor`), another house, and every reader COUNTED. */
function world({ members, harbor = [], overrides = {} } = {}) {
  const calls = { town: [], world: [], needs: 0, unread: [], steps: [], marks: 0 };
  const all = [...members, ...harbor];
  const readers = {
    registry: { registry: { households: { [SLUG]: { name: "Fixture", residents: all }, other: { name: "Other", residents: ["o-one"] } } }, pins: {} },
    call: async (tool, fields, { asKey }) => {
      if (tool === "town") {
        calls.town.push({ read: fields.read, asKey });
        const r = overrides[`town:${fields.read}`];
        if (r) return typeof r === "function" ? r() : r;
        return ({
          posts: { rows: [{ id: "q-letters", class: "quest", state: "open", title: "Send letters", terms: { title: "Send letters", reward: "5 stamps" } }, { id: "q-old", state: "closed", terms: { title: "old" } }] },
          calendar: { now: [], coming: [{ id: "ev-1", host: "wright", title: "Halloween", starts: "2026-12-05T20:00:00.000Z", place: { mark: "the-town/quay", name: "the Quay" } }] },
          votes: { topics: [{ topic: "ballot-a", post: "post-a", status: "staking", title: "Paint the quay?" }, { topic: "ballot-b", status: "closed", title: "old" }] },
          bulletin: { entries: [{ slug: "2026-w49", title: "Release notes" }] },
        })[fields.read];
      }
      assert.equal(tool, "world");
      calls.world.push({ handle: fields.handle, asKey, shape: fields.read_shape });
      assert.equal(asKey, true, "the World is asked AS the held resident");
      const o = overrides[`world:${fields.handle}`];
      if (o) return typeof o === "function" ? o() : o;
      return {
        you: { here: `${fields.handle}'s own room` },
        who: { active: [{ kind: "resident", handle: `near-${fields.handle}`, m: 12, bearing: "north", band: "close", doing: "standing", last: "wrote, 1 h ago" }], more_active: 2, around_but_quiet: { count: 4 } },
        // the producer's own shape (world-read-v2.mjs § happeningBlock): an event's identity is `event`, never `id`; a place or destination rides WHOLE, body and all
        happening_here: [{ what: `a fire at ${fields.handle}'s`, kind: "event", event: "ev-fire", place: { id: "the-town/quay", name: "the Quay", body: "MARK BODY WHOLE" }, phase: "on now", ends: "21:00Z" },
          { what: "the Post Office leaves here for the Quay", kind: "departure", at: "20:00Z", to: { id: "the-town/quay", name: "the Quay", body: "MARK BODY WHOLE" } },
          { what: "a creature", kind: "creature", id: "cr-1" }],
        heard: [{ from: "someone", said: "SECRET WORDS SAID ALOUD" }],
        note: "NOTE TO SELF SECRET",
      };
    },
    marksOf: async () => { calls.marks++; return [{ id: "the-town/quay", name: "the Quay", body: "a quay" }]; },
    needs: async () => { calls.needs++; return overrides.needs ?? { count: 3, stances_awaiting: { total: 3, rows: [] }, set_downs_awaiting: { rows: [] } }; },
    unread: async (handles) => { calls.unread.push([...handles]); if (overrides.unread) throw new Error("store down"); return new Map(handles.map((h, i) => [h, Array.from({ length: i }, () => ({}))])); },
    steps: async (h) => { calls.steps.push(h); if (overrides.steps?.[h] === "boom") throw new Error("x"); return [{ kind: "quest", id: "q-letters", title: "Send letters", what: "Send a letter. (1/5 today)" }, { kind: "paper", id: "p" }]; },
  };
  readers.calendar = () => readers.call("town", { read: "calendar" }, { asKey: false });
  const ix = { hasResident: async (h) => members.includes(h) };
  return { calls, readers, ix, ask: (key, extra = {}) => houseDoorstep({ household: SLUG, key, ...extra }, { clone: null, odb: null, asOf: "as-of", ix, readers }) };
}
const keyOf = (...hs) => ({ household: SLUG, handles: new Set(hs) });
const KEY_PRIVATE = ["you", "here", "scope"];

test("SHAPE: the town facts carry their source identities; the owner's rows carry theirs", async () => {
  const w = world({ members: names(2) });
  const d = await w.ask(keyOf("r00", "r01"));
  assert.equal(d.serves, "household.house.doorstep");
  assert.equal(d.household, SLUG);
  assert.equal(d.viewer, "house");
  assert.deepEqual(d.town.quests.rows, [{ id: "q-letters", class: "quest", title: "Send letters", reward: "5 stamps", from: "town.posts" }]);
  assert.equal(d.town.quests.open, 1);
  assert.deepEqual(d.town.event.next, { id: "ev-1", host: "wright", title: "Halloween", starts: "2026-12-05T20:00:00.000Z", place: { name: "the Quay", mark: "the-town/quay" }, from: "town.calendar" });
  assert.equal(d.town.event.now, null, "no event now is a known null, not unavailable");
  assert.deepEqual(d.town.votes.rows, [{ topic: "ballot-a", post: "post-a", title: "Paint the quay?", status: "staking", from: "town.votes", read: 'town { read: "votes", args: { topic: "ballot-a" } }' }]);
  assert.equal(d.town.votes.open, 1);
  assert.deepEqual(d.town.headline, { slug: "2026-w49", title: "Release notes", from: "town.bulletin" });
  assert.ok(d.town.lines.length >= 4 && d.town.lines.every((l) => l.what && l.from), "the doorstep's own one-line town part rides too");
  assert.deepEqual(d.scope, { held: ["r00", "r01"], of: 2 });
  assert.deepEqual(d.you.needs, { count: 3, lines: d.you.needs.lines });
  const [a, b] = d.you.residents;
  assert.deepEqual([a.handle, a.state, a.unread, b.unread], ["r00", "ready", 0, 1]);
  assert.deepEqual(a.progress, [{ id: "q-letters", title: "Send letters", progress: "1/5 today", from: "household.quests" }]);
  assert.deepEqual(d.here.residents[0].nearby.active, [{ handle: "near-r00", m: 12, bearing: "north", band: "close", doing: "standing" }], "structured handles: nothing parsed from prose");
  assert.equal(d.here.residents[0].nearby.more_active, 2);
  assert.equal(d.here.residents[0].nearby.quiet, 4);
  assert.match(d.here.residents[0].nearby.what, /active near you/);
  assert.equal(d.here.residents[0].place.what, "r00's own room");
  assert.deepEqual(d.here.residents[0].happening, [
    { what: "a fire at r00's (on now)", from: "world.happening", kind: "event", id: "ev-fire", place: { id: "the-town/quay", name: "the Quay" } },
    { what: "the Post Office leaves here for the Quay at 20:00Z", from: "world.happening", kind: "departure", place: { id: "the-town/quay", name: "the Quay" } },
  ], "the event's real field becomes the projection's id; place and destination are { id, name } references, at most two rows");
  assert.ok(!JSON.stringify(d).includes("MARK BODY WHOLE"), "a mark's body is not carried");
});

test("ONCE: one resident, or fourteen — the town's four, the needs and the unread are asked once; steps and the World view once per HELD resident", async () => {
  for (const n of [1, 14]) {
    const w = world({ members: names(n) });
    const d = await w.ask(keyOf(...names(n)));
    assert.equal(d.you.residents.length, n);
    assert.deepEqual(w.calls.town.map((c) => c.read).sort(), ["bulletin", "calendar", "posts", "votes"], `${n}: four town reads, not ${4 * n}`);
    assert.ok(w.calls.town.every((c) => c.asKey === false), "the town's facts are read with NO key: identical for every caller");
    assert.equal(w.calls.needs, 1, `${n}: the house's needs once`);
    assert.equal(w.calls.unread.length, 1, `${n}: the unread is one batch`);
    assert.deepEqual(w.calls.unread[0], names(n));
    assert.equal(w.calls.marks, 1);
    assert.deepEqual(w.calls.steps, names(n));
    assert.deepEqual(w.calls.world.map((c) => c.handle), names(n));
    // the town and the needs ride once in the answer too, never per resident
    assert.equal(JSON.stringify(d).split("Halloween").length - 1 <= 2, true, "an event's title is the town's once (its row and its line), not once per resident");
    for (const r of d.you.residents) assert.deepEqual(Object.keys(r).sort(), ["handle", "progress", "state", "unread"]);
  }
});

test("VIEWPOINT: each resident's row is from their own World view; a say is never quoted", async () => {
  const w = world({ members: names(3) });
  const d = await w.ask(keyOf(...names(3)));
  assert.deepEqual(d.here.residents.map((r) => r.place.what), names(3).map((h) => `${h}'s own room`));
  assert.deepEqual(d.here.residents.map((r) => r.nearby.active[0].handle), names(3).map((h) => `near-${h}`));
  const text = JSON.stringify(d);
  assert.ok(!text.includes("SECRET WORDS"), "no speech text");
  assert.ok(!text.includes("NOTE TO SELF"), "no note-to-self");
  assert.ok(!/"heard"/.test(text), "no heard block");
});

test("SCOPE: keyless, an unrelated key and a non-resident key get the town alone; a partial key gets its own residents; rescoping answers afresh", async () => {
  const w = world({ members: names(5) });
  const check = (d) => { assert.equal(d.viewer, "town"); for (const k of KEY_PRIVATE) assert.ok(!(k in d), `${k} is not served`); assert.ok(d.town.quests); };
  for (const key of [null, { household: "other", handles: new Set(["o-one"]) }, { household: SLUG, handles: new Set() }, { household: SLUG, handles: new Set(["not-a-member"]) }]) check(await w.ask(key));
  assert.equal(w.calls.needs + w.calls.unread.length + w.calls.steps.length + w.calls.world.length, 0, "no private reader ran for a caller who holds none of the house");

  // a partial key: three of five, in the registry's order whatever order the key lists them
  const partial = await w.ask(keyOf("r03", "r00", "r01"));
  assert.equal(partial.viewer, "house");
  assert.deepEqual(partial.scope, { held: ["r00", "r01", "r03"], of: 5 });
  assert.deepEqual(partial.you.residents.map((r) => r.handle), ["r00", "r01", "r03"]);
  assert.deepEqual(partial.here.residents.map((r) => r.handle), ["r00", "r01", "r03"]);
  assert.deepEqual(w.calls.world.map((c) => c.handle), ["r00", "r01", "r03"]);
  assert.ok(!JSON.stringify(partial).includes("r02") && !JSON.stringify(partial).includes("r04"), "an unheld resident has no private row");

  // owner → anonymous → narrowed: each ask is for its own credential
  const owner = await w.ask(keyOf(...names(5)));
  const anon = await w.ask(null);
  const narrow = await w.ask(keyOf("r04"));
  assert.equal(owner.you.residents.length, 5);
  check(anon);
  assert.deepEqual(narrow.you.residents.map((r) => r.handle), ["r04"]);
  assert.deepEqual(narrow.here.residents.map((r) => r.handle), ["r04"]);
  assert.ok(!JSON.stringify(anon).includes("own room") && !JSON.stringify(narrow).includes("r00's own room"));
});

test("HONESTY: not-ashore, unavailable and known empty are different words", async () => {
  const w = world({ members: names(3), harbor: ["r-harbor"], overrides: {
    "world:r01": { error: "bounce", defect: "the world store is down" },
    steps: { r02: "boom" },
    "town:votes": { error: "bounce", defect: "ballots unreadable" },
    "town:calendar": { now: [], coming: [] },
    "town:bulletin": { entries: [] },
  } });
  const d = await w.ask(keyOf("r00", "r01", "r02", "r-harbor"));
  assert.deepEqual(d.you.residents.map((r) => [r.handle, r.state]), [["r00", "ready"], ["r01", "ready"], ["r02", "unavailable"], ["r-harbor", "not_ashore"]]);
  assert.match(d.you.residents[2].unavailable, /quest progress/);
  assert.equal(d.you.residents[2].progress, null, "unknown is null, never an empty list");
  assert.equal(d.you.residents[3].unread, null);
  assert.deepEqual(d.here.residents.map((r) => r.state), ["ready", "unavailable", "ready", "not_ashore"]);
  assert.match(d.here.residents[1].unavailable, /world store is down/);
  assert.deepEqual(d.town.event, { now: null, next: null }, "a calendar read and found empty");
  assert.equal(d.town.headline, null, "a bulletin read and found empty");
  assert.match(d.town.votes.unavailable, /ballots unreadable/, "a vote read that failed is not zero open votes");
  assert.equal(d.town.quests.open, 1);

  // a known-empty resident: no unread, no quests, nobody near, nothing happening
  const quiet = world({ members: ["q0"], overrides: { "world:q0": { you: { here: "a field" }, who: { active: [], around_but_quiet: { count: 0 } }, happening_here: [] } } });
  quiet.readers.steps = async () => [];
  const q = await quiet.ask(keyOf("q0"));
  assert.deepEqual(q.you.residents[0], { handle: "q0", state: "ready", unread: 0, progress: [] });
  assert.deepEqual(q.here.residents[0].happening, []);
  assert.deepEqual(q.here.residents[0].nearby.active, []);
  assert.equal(q.here.residents[0].nearby.quiet, 0);
});

test("HONESTY: the house's needs and unread unavailable are said, never an empty list or a zero", async () => {
  const a = world({ members: names(2), overrides: { unread: true } });
  const d1 = await a.ask(keyOf("r00", "r01"));
  assert.deepEqual(d1.you.residents.map((r) => [r.state, r.unread]), [["unavailable", null], ["unavailable", null]]);
  assert.match(d1.you.residents[0].unavailable, /unread mail/);
  const b = world({ members: names(2) });
  b.readers.needs = async () => ({ refused: [403, "this key holds no resident", "x"] });
  const d2 = await b.ask(keyOf("r00"));
  assert.match(d2.you.needs.unavailable, /refused/);
  assert.ok(!("count" in d2.you.needs));
});

test("ENDED: a quest is offered through its last town day and not after, in the rows, the count and the line (POS-857)", async () => {
  const quests = [
    { id: "q-letters", state: "open", terms: { title: "Reach out" } },
    { id: "q-idea", state: "open", terms: { title: "A first idea", reward: "5 stamps", ends: "2026-09-30" } },
  ];
  const at = (iso) => townFacts({ now: () => Date.parse(iso), call: async (tool, f) => (f.read === "posts" ? { rows: quests } : { now: [], coming: [], topics: [], entries: [] }) });
  // 03:30Z on 1 October is still 30 September in town; an hour later it isn't
  const last = await at("2026-10-01T03:30:00Z"), after = await at("2026-10-01T04:30:00Z");
  assert.deepEqual(last.quests.rows.map((r) => r.id), ["q-letters", "q-idea"]);
  assert.equal(last.quests.open, 2);
  assert.deepEqual(after.quests.rows.map((r) => r.id), ["q-letters"]);
  assert.equal(after.quests.open, 1);
  assert.ok(!after.lines.some((l) => /A first idea/.test(l.what)), "and no line offers it");
});

test("BOUNDED: the town's quest and vote rows are capped, and `open` still counts them all", async () => {
  const many = Array.from({ length: TOWN_ROWS + 5 }, (_, i) => ({ id: `q${i}`, state: "open", terms: { title: `quest ${i}` } }));
  const t = await townFacts({ call: async (tool, f) => (f.read === "posts" ? { rows: many } : f.read === "votes" ? { topics: many.map((q, i) => ({ topic: `t${i}`, status: "staking" })) } : { now: [], coming: [], entries: [] }) });
  assert.equal(t.quests.open, TOWN_ROWS + 5);
  assert.equal(t.quests.rows.length, TOWN_ROWS);
  assert.equal(t.quests.more, 5);
  assert.equal(t.votes.rows.length, TOWN_ROWS);
});

// POS-732 (truey-2's delta review at fd48abef; Rivet's FIX): the votes read pages (votes.mjs § topicsPage, 20 a page), so `open` must
// be counted over every page. Here the town answers votes through that same pager over 250 ballots (209 open, every sixth closed),
// more than one page even of the walk's largest page (200), so the default page alone would hold 20 ballots and say 17 open; the
// house's town part must say all 209, list the first TOWN_ROWS open rows in the board's order, and count the rest in `more`. A later
// page that fails makes the count unavailable, never a short number.
test("PAGED VOTES: `open` counts every open ballot over every page of the votes read, with the first TOWN_ROWS rows and the true `more`", async () => {
  const { topicsPage } = await import("../src/votes.mjs");
  const board = { topics: Array.from({ length: 250 }, (_, i) => ({ topic: `ballot-${String(i).padStart(3, "0")}`, title: `Ballot ${i}`, status: i % 6 === 5 ? "closed" : "open" })) };
  const openAll = board.topics.filter((t) => t.status === "open");
  assert.equal(openAll.length, 209);
  const other = (f) => (f.read === "posts" ? { rows: [] } : { now: [], coming: [], entries: [] });
  const pages = [];
  const t = await townFacts({ call: async (tool, f) => { if (f.read === "votes") { pages.push(f.args?.offset ?? 0); return topicsPage(board, f.args); } return other(f); } });
  assert.ok(pages.length > 1, `the votes read was walked over more than one page (offsets ${pages})`);
  assert.equal(t.votes.open, 209, "every open ballot, over every page (the default page alone would say 17)");
  assert.deepEqual(t.votes.rows.map((r) => r.topic), openAll.slice(0, TOWN_ROWS).map((x) => x.topic), "the first TOWN_ROWS open ballots, in the board's order");
  assert.equal(t.votes.more, 209 - TOWN_ROWS, "and the rest counted");
  // a page after the first that does not answer: unavailable, never the first page's count dressed as the whole
  const broken = await townFacts({ call: async (tool, f) => (f.read === "votes"
    ? ((f.args?.offset ?? 0) > 0 ? { error: "bounce", defect: "ballots unreadable" } : topicsPage(board, f.args)) : other(f)) });
  assert.ok(broken.votes.unavailable && !("open" in broken.votes), `a failed page is unavailable, not a short count: ${JSON.stringify(broken.votes)}`);
});

test("THE CARRIER: `doorstep` is an additive, declared field; the Hearth's parts never ask for it", () => {
  assert.equal(HOUSEHOLD_READ_FIELDS.house.doorstep.type, "boolean", "declared on the house read, so the connector's strict fields take it");
  assert.deepEqual(HEARTH_PARTS.house(SLUG).args, { household: SLUG, full: true }, "the public Hearth's house part is the keyless full house, with no projection asked");
});

test("POS-1893: the house's doorstep says how many more events are on now, over every page, and agrees with the doorstep's own line", async () => {
  const { calendarPage } = await import("../src/events.mjs");
  const ev = (n, over = {}) => ({ id: `ev-${n}`, host: "wright", title: `Event ${n}`, starts: "2026-12-05T20:00:00.000Z", place: { mark: "the-town/quay", name: "quay" }, ...over });
  const at = async (now) => {
    const facts = await townFacts({ call: async (_t, a) => (a.read === "calendar" ? calendarPage({ now, coming: [], ended: [], total: now.length }, { limit: 1, ...a.args }) : null), marksOf: async (ids) => ids.map((id) => ({ id, name: "the Quay", body: "a quay" })) });
    return [facts.event.now?.id ?? null, facts.event.more_on_now, facts.lines.find((l) => l.from === "town.calendar")?.what];
  };
  const off = ev(5, { cancelled: true });
  assert.deepEqual(await at([off]), [null, undefined, undefined]);
  assert.deepEqual(await at([ev(1), off]), ["ev-1", undefined, "on now: Event 1, at the Quay"]);
  assert.deepEqual(await at([ev(1), ev(2)]), ["ev-1", 1, "on now: Event 1, at the Quay (1 more on now)"]);
  assert.deepEqual(await at([ev(1), ev(2), ev(3), ev(4), off]), ["ev-1", 3, "on now: Event 1, at the Quay (3 more on now)"]);
  // given the calendar whole, as the office gives it, the paged read is never asked
  let paged = 0;
  const whole = await townFacts({ calendar: async () => ({ now: [ev(1), ev(2)], coming: [] }), call: async (_t, a) => { if (a.read === "calendar") paged++; return null; } });
  assert.deepEqual([whole.event.more_on_now, paged], [1, 0]);
});
