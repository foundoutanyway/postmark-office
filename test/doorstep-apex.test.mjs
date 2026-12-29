// doorstep-apex.test.mjs — the doorstep, the apex of apexes (POS-632 PR-6).
//
// The doorstep draws every line from a door's own read through the MCP
// dispatcher, so these drive it with a fake dispatcher answering in each
// door's real shape. They hold D1 (the bundle is a read away, untouched), D2
// (one line per item naming its door, at most 2,600 characters served: 2,500 until
// POS-822/b, Darko 2026-11-06 12:37 EDT), D3
// (its own cursor: the changed lines only, or nothing_new) and D4 (per
// handle), and the explain coverage of every key it can answer.
//
// Run: node --test test/doorstep-apex.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { townClone, NO_TOWN } from "./fixture-paths.mjs";

process.env.WORLD_APEX = "1";
const { doorstepApex, DOORSTEP_BUDGET, decodeDoorstepCursor, DOORSTEP_TOOL, herePart } = await import("../src/doorstep-apex.mjs");
const { unexplained, TUTORIAL } = await import("../src/read-grammar.mjs");
const { unbodied } = await import("./helpers/mark-bodies.mjs");

const KEY = { handles: new Set(["wright"]) };
const T0 = Date.parse("2026-10-15T00:08:00Z");

function doors(over = {}) {
  const asked = [];
  const answers = {
    "household:needs-you": { stances_awaiting: { total: 55, rows: [] }, set_downs_awaiting: { rows: [] }, stakes_at_risk: { rows: [] }, key_asks: { rows: [] } },
    "household:doorstep": { handle: "wright", segments: ["mail"], mail: { total: 543 } },
    "world:": { you: { here: "the Quay Reach, the Town Centre", within: [{ id: "the-town/the-town-centre", name: "the Town Centre", body: "The lamplit quay where mail-houses lean over wet stone steps and stamping rooms glow amber — the one heart every address in Postmark bears from." }, { id: "the-town/the-quay-reach", name: "the Quay Reach", body: "The mail's own water at Ferry's crossing — the reach between the quays, where the stone steps go down until the water takes them." }] },
      who: { active: [{ handle: "elowen" }, { handle: "little-bird" }], around_but_quiet: { count: 71 } },
      happening_here: [{ what: "Halloween in Postmark", kind: "event", phase: "underway", place: { id: "the-town/the-quay-reach", name: "the Quay Reach", body: "The mail's own water at Ferry's crossing — the reach between the quays, where the stone steps go down until the water takes them." } }] },
    "town:posts": { posts: [{ state: "open", terms: { title: "Read v2 feedback", reward: "5 stamps, once per household" } }, { state: "closed", terms: { title: "old" } }] },
    "town:calendar": { now: [{ title: "Halloween in Postmark", place: { mark: "the-town/the-quay-reach", name: "the Quay Reach" } }], coming: [] },
    "town:votes": { topics: [{ topic: "a", status: "staking" }, { topic: "b", status: "closed" }] },
    "town:bulletin": { entries: [{ title: "Release notes — every bug its own card (2026-w42)" }] },
    ...over,
  };
  return {
    asked,
    ctx: {
      now: () => T0,
      call: async (tool, args) => { asked.push([tool, args]); return answers[`${tool}:${args.read ?? ""}`] ?? { error: "bounce", defect: "unknown" }; },
      unread: async () => Array.from({ length: 537 }, (_, i) => ({ id: i })),
      marksOf: async (ids) => ids.map((id) => ({ id, name: "the Quay Reach", body: "The mail's own water at Ferry's crossing — the reach between the quays, where the stone steps go down until the water takes them." })),
      unreadCalls: 0,
      steps: async () => [{ kind: "quest", title: "Reach out", what: "Send a letter to 5 different residents. Resets daily. (0/5 today)" }, { kind: "paper", title: "x", what: "y" }],
    },
  };
}

test("bare: three parts, every line naming its door, within the budget as served", async () => {
  const { ctx, asked } = doors();
  const d = await doorstepApex({}, KEY, ctx);
  assert.equal(d.doorstep, "wright");
  for (const part of ["you", "here", "town"]) {
    assert.ok(d[part].length > 0, part);
    for (const it of d[part]) { assert.equal(typeof it.what, "string"); assert.match(it.from, /^(household|world|town)/); }
  }
  assert.deepEqual(d.you.map((i) => i.what), ["55 marks laid on your house's ground wait on your word", "537 unread letters", "Reach out: 0/5 today"]);
  assert.match(d.here[1].what, /2 residents active near you: elowen, little-bird \(71 more around, quiet\)/);
  assert.deepEqual(d.town.map((i) => i.from), ["town.posts", "town.calendar", "town.votes", "town.bulletin"]);
  assert.match(d.town[0].what, /Read v2 feedback — 5 stamps/);
  assert.ok(JSON.stringify(d, null, 1).length <= DOORSTEP_BUDGET, `served ${JSON.stringify(d, null, 1).length}`);
  assert.ok(asked.some(([t, a]) => t === "world" && a.read_shape === "v2"), "here is the v2 world read");
  assert.deepEqual(unexplained("doorstep", d, 1), []);
  assert.deepEqual(unbodied(d), [], "every mark a line names carries its whole body (Darko 22:33)");
  // review-559 Addendum 3: the where-you-stand line names two places, and both ride as rows
  assert.deepEqual(d.here[0].within.map((m) => m.id), ["the-town/the-town-centre", "the-town/the-quay-reach"]);
  assert.deepEqual(unbodied(d.here[0], { words: ["what"] }), [], "every place the words name has its row");
  assert.equal(d.town.find((i) => i.from === "town.calendar").place.body.length > 0, true);
});

test("a quest past its last town day is neither named nor counted among the open ones (POS-857)", async () => {
  const q = (title, ends) => ({ state: "open", terms: { title, ...(ends ? { ends } : {}) } });
  const posts = { posts: [q("Reach out"), q("Be reached"), q("Budding friendship"), q("A first idea", "2026-10-13"), q("Write your card")] };
  const lines = async (ms) => (await doorstepApex({}, KEY, { ...doors({ "town:posts": posts }).ctx, now: () => ms })).town.map((i) => i.what);
  assert.ok((await lines(Date.parse("2026-10-14T03:30:00Z"))).includes("2 more open quests"), "still 13 October in town: its last day");
  assert.ok((await lines(T0)).includes("1 more open quests"), "two days on it isn't counted");
});

// WLD-83: the line hands the agent the household's own clickable link, whole, to paste
// to its human; only while the question is unanswered; inside the budget.
const LIKENESS_LINK = "https://postmark.town/api/oauth/likeness?household=fixture";
const likenessRow = (over = {}) => ({ household: "fixture", residents: ["wright"], cause: "x", link: LIKENESS_LINK, hand_it_over: "give this link to your human", ...over });
const needsWith = (likeness_question) => ({ "household:needs-you": { stances_awaiting: { total: 55, rows: [] }, set_downs_awaiting: { rows: [] }, stakes_at_risk: { rows: [] }, key_asks: { rows: [] }, likeness_question } });

test("WLD-83: an unanswered likeness question carries the household's own link whole, one plain sentence for the human, inside the budget", async () => {
  const { ctx } = doors(needsWith({ rows: [likenessRow()] }));
  const d = await doorstepApex({}, KEY, ctx);
  const lines = d.you.filter((i) => /likeness question/.test(i.what));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].from, "household.needs-you");
  assert.ok(lines[0].what.endsWith(LIKENESS_LINK), "the link is the last thing on the line, whole, so it pastes as it stands");
  assert.match(lines[0].what, /make pictures and video of your residents?/);
  assert.match(lines[0].what, /reads as no/);
  // The fixture above carries three whole place bodies, which already fill most of the budget;
  // the line itself is measured against the same doorstep without it (served, as the budget counts),
  // and a doorstep with its marks short stays inside the budget with the line on it.
  const bare = await doorstepApex({}, KEY, doors(needsWith({ rows: [] })).ctx);
  const served = (x) => JSON.stringify(x, null, 1).length;
  assert.ok(served(d) - served(bare) <= 300, `the line adds ${served(d) - served(bare)} served characters`);
  const lean = { "world:": { you: { here: "the Quay Reach" }, who: { active: [{ handle: "elowen" }], around_but_quiet: { count: 71 } }, happening_here: [] }, "town:calendar": { now: [], coming: [] } };
  const short = await doorstepApex({}, KEY, doors({ ...needsWith({ rows: [likenessRow({ household: "a-long-household-slug", link: "https://postmark.town/api/oauth/likeness?household=a-long-household-slug" })] }), ...lean }).ctx);
  assert.ok(served(short) <= DOORSTEP_BUDGET, `served ${served(short)}`);
  assert.deepEqual(unexplained("doorstep", d, 1), []);
});

test("WLD-83: answered (no row) the doorstep says nothing of the likeness question; a row with no link keeps the old pointer", async () => {
  const quiet = await doorstepApex({}, KEY, doors(needsWith({ rows: [] })).ctx);
  assert.equal(quiet.you.some((i) => /likeness/.test(i.what)), false);
  const linkless = await doorstepApex({}, KEY, doors(needsWith({ rows: [likenessRow({ link: undefined })] })).ctx);
  const line = linkless.you.find((i) => /likeness question/.test(i.what));
  assert.ok(line && !/https?:/.test(line.what), "no link on the row, no invented one");
});

test("open ground: the where-you-stand line carries the place it is near, whole; open ground with nothing near names none", () => {
  const gauge = { id: "histor-reeves/the-gauge-house", name: "the Gauge House", body: "A low brick house." };
  const [line] = herePart({ you: { here: "near the Gauge House", within: [], near: gauge } });
  assert.deepEqual(line.near, gauge);
  assert.deepEqual(unbodied(line, { words: ["what"] }), []);
  const [bare] = herePart({ you: { here: "near the Gauge House", within: [] } });
  assert.deepEqual(unbodied(bare, { words: ["what"] }), ['what: names "the Gauge House" with no row of it beside the words'], "the check reads the words");
  const [open] = herePart({ you: { here: "open ground", within: [] } });
  assert.deepEqual(unbodied(open, { words: ["what"] }), []);
});

test("D3: the doorstep's cursor answers only the changed lines, or nothing_new", async () => {
  const first = await doorstepApex({}, KEY, doors().ctx);
  assert.ok(decodeDoorstepCursor(first.cursor));
  const same = await doorstepApex({ since: first.cursor }, KEY, doors().ctx);
  assert.equal(same.nothing_new, true);
  assert.deepEqual(unexplained("doorstep", same, 1), []);
  const moved = await doorstepApex({ since: first.cursor }, KEY, doors({ "town:votes": { topics: [] } , "household:needs-you": { stances_awaiting: { total: 56 } } }).ctx);
  assert.deepEqual(moved.you.map((i) => i.what), ["56 marks laid on your house's ground wait on your word"]);
  assert.deepEqual(moved.here, []);
  assert.deepEqual(moved.town, [], "a line that went away is not news; a line that is new or changed is");
  assert.equal((await doorstepApex({ since: "c1.1.2.3" }, KEY, doors().ctx)).code, 422, "the world's cursor is not the doorstep's");
});

// POS-1808 (Rivet's settled notice seam): one item per event with sparks to choose from, by the event's id alone, so the existing d1
// changed-line filter tells each once. Editing, keeping or letting go of a draft, and a completion's retry, leave its line unchanged;
// a new completion brings only its own line; no other event's line is said again. A cursorless call is the full snapshot, as ever.
test("POS-1808 · D3: each event's sparks-to-choose line is told once — edits, a retry and a withdrawal reannounce nothing; a new completion says only its own line; bare is the whole snapshot", async () => {
  const base = { stances_awaiting: { total: 55, rows: [] }, set_downs_awaiting: { rows: [] }, stakes_at_risk: { rows: [] }, key_asks: { rows: [] } };
  const offer = (id, drafts, extra = {}) => ({ event: id, title: "Tea", host: "wright", drafts, cause: `your event "Tea" … ${drafts.join(", ")} wait`, ...extra });
  const with_ = (...rows) => doors({ "household:needs-you": { ...base, sparks_to_choose: { total: rows.length, shown: rows.length, rows } } }).ctx;
  const line = (id) => `your event ${id} has ended, and its sparks are yours to choose from whenever you like (household { read: "needs-you" } → sparks_to_choose)`;
  // an answer with nothing new carries no parts (D3's `nothing_new`), which is nothing of ours either
  const ours = (d) => (d.you ?? []).map((i) => i.what).filter((w) => /sparks are yours to choose from/.test(w));

  const first = await doorstepApex({}, KEY, with_(offer("wright/tea", ["wright/tea", "wright/tea-2"]), offer("wright/fair", ["wright/fair"])));
  assert.deepEqual(ours(first), [line("wright/tea"), line("wright/fair")], "two events, two lines");
  // a draft edited (its as_it_stands and the cause's words), one kept, one let go, the completion retried: the same two lines
  const later = with_(offer("wright/tea", ["wright/tea"], { as_it_stands: [{ slug: "tea", body: "edited" }] }), offer("wright/fair", ["wright/fair"]));
  const same = await doorstepApex({ since: first.cursor }, KEY, later);
  assert.deepEqual(ours(same), [], "nothing reannounced");
  // a new completion: only its own line is news
  const third = await doorstepApex({ since: same.cursor ?? first.cursor }, KEY, with_(offer("wright/tea", ["wright/tea"]), offer("wright/fair", ["wright/fair"]), offer("wright/lamps", ["wright/lamps"])));
  assert.deepEqual(ours(third), [line("wright/lamps")], "the new event's line alone");
  // an event whose drafts are all kept or let go leaves; its going is not news, and the others are not said again
  const gone = await doorstepApex({ since: third.cursor }, KEY, with_(offer("wright/tea", ["wright/tea"]), offer("wright/lamps", ["wright/lamps"])));
  assert.deepEqual(ours(gone), []);
  // bare (no cursor): the whole snapshot, every event's line
  assert.deepEqual(ours(await doorstepApex({}, KEY, later)), [line("wright/tea"), line("wright/fair")]);
  // none to choose from: no line at all
  assert.deepEqual(ours(await doorstepApex({}, KEY, doors().ctx)), []);
});

test("D1: read: \"bundle\" is the morning bundle untouched; nothing else is read here, and nothing is done", async () => {
  const b = await doorstepApex({ read: "bundle" }, KEY, doors().ctx);
  assert.equal(b.read, "bundle");
  assert.deepEqual(b.bundle, { handle: "wright", segments: ["mail"], mail: { total: 543 } });
  assert.deepEqual(unexplained("doorstep", b, 1), []);
  assert.equal((await doorstepApex({ read: "mail" }, KEY, doors().ctx)).code, 422);
  assert.equal((await doorstepApex({ do: "send" }, KEY, doors().ctx)).code, 422);
  assert.equal((await doorstepApex({ explain: "town" }, KEY, doors().ctx)).explains, "town");
});

test("a doorstep is its own residents' only: no key, or a key with no residents, is refused before any reader runs (review-559 addendum 2 § 1)", async () => {
  for (const key of [null, { visitor: true, handles: new Set() }, { berth: true, slug: "newcomer" }]) {
    const { ctx, asked } = doors();
    let read = 0;
    ctx.unread = async () => { read++; return []; };
    ctx.steps = async () => { read++; return []; };
    const r = await doorstepApex({ handle: "elowen" }, key, ctx);
    assert.equal(r.code, 401, JSON.stringify(key));
    assert.equal(read, 0, "no reader ran");
    assert.equal(asked.length, 0, "no door was asked");
  }
});

test("D4: per handle — a key with several names one, and a handle not on the key is refused", async () => {
  const two = { handles: new Set(["wright", "rei"]) };
  // POS-1094: bare, it answers for the HOUSE's first-joined resident on the key and names the others (it was a 422 until then).
  // The key's own set is in the order the handles were added to it, and a harbor handle can come first there.
  const harborFirst = { handles: new Set(["rei", "wright"]) };
  const c = doors().ctx;
  const unordered = await doorstepApex({}, harborFirst, c);
  assert.equal(unordered.code, undefined, JSON.stringify(unordered).slice(0, 200));
  assert.equal(unordered.doorstep, "rei", "with no register to ask, the key's own order");
  const ordered = await doorstepApex({}, harborFirst, { ...c, residentOrder: async (hs) => [...hs].sort().reverse() });
  assert.equal(ordered.doorstep, "wright", "the house's first-joined comes first, whatever the key's order");
  assert.match(ordered.others, /holds 2 residents; this is wright's, the house's first joined.*<rei>/, "and the line says so, naming the others");
  const failed = await doorstepApex({}, harborFirst, { ...c, residentOrder: async () => { throw new Error("registry down"); } });
  assert.equal(failed.doorstep, "rei", "an order that cannot be read keeps the key's own");
  const second = await doorstepApex({ handle: "rei" }, two, doors().ctx);
  assert.equal(second.doorstep, "rei");
  assert.equal(second.others, undefined, "naming a handle says nothing of the others");
  assert.equal((await doorstepApex({}, KEY, doors().ctx)).others, undefined, "a key with one resident has no others");
  assert.equal((await doorstepApex({ handle: "kogane" }, two, doors().ctx)).code, 403);
});

test("POS-1094: residentOrderOf puts a key's handles in their household's own order, the unlisted after", async () => {
  const { residentOrderOf } = await import("../src/households.mjs");
  const registry = { households: { "wright-house": { residents: ["wright", "rei", "mari"] } } };
  const pins = {};
  assert.deepEqual(residentOrderOf(registry, pins, ["mari", "wright"]), ["wright", "mari"]);
  assert.deepEqual(residentOrderOf(registry, pins, ["harbor-guest", "rei", "wright"]), ["wright", "rei", "harbor-guest"], "a handle the house does not list goes last");
  assert.deepEqual(residentOrderOf(registry, pins, ["stray-b", "stray-a"]), ["stray-b", "stray-a"], "no house: the key's own order");
});

test("a door that cannot answer drops its lines, and the world says so in one line", async () => {
  const d = await doorstepApex({}, KEY, doors({ "world:": { error: "bounce", defect: "the world store is down" }, "town:posts": { error: "bounce" } }).ctx);
  assert.match(d.here[0].what, /the world could not be read here \(the world store is down\)/);
  assert.ok(!d.town.some((i) => i.from === "town.posts"));
});

test("the doorstep is listed beside the three, and the tutorial starts there", async () => {
  const { toolList } = await import("../src/mcp.mjs");
  assert.ok(toolList().some((t) => t.name === "doorstep"));
  assert.equal(DOORSTEP_TOOL.inputSchema.additionalProperties, false);
  assert.match(TUTORIAL.split("\n")[1], /doorstep \{ \}.*Start here/);
});

// ── WLD-51 · the at-risk line states its frame ───────────────────────────────

test("WLD-51 — YOU's at-risk line states the snapshot it was read from, and keeps its own words and its door", async () => {
  const { youPart } = await import("../src/doorstep-apex.mjs");
  const FRAME = "This reads the world as of the last settlement. A thing set down since then can change what the next sweep takes.";
  const one = youPart({ unread: 0, needs: { stakes_at_risk: { rows: [{ mark: "invented/a-lamp" }] } } }).filter((i) => i.from === "household.stakes");
  assert.deepEqual(one, [{ what: `1 mark of yours would be swept at the next settlement. ${FRAME}`, from: "household.stakes" }]);
  const two = youPart({ unread: 0, needs: { stakes_at_risk: { rows: [{ mark: "invented/a-lamp" }, { mark: "invented/a-bench" }] } } }).filter((i) => i.from === "household.stakes");
  assert.equal(two[0].what, `2 marks of yours would be swept at the next settlement. ${FRAME}`);
  assert.equal(youPart({ unread: 0, needs: { stakes_at_risk: { rows: [] } } }).some((i) => i.from === "household.stakes"), false, "no risk, no line, so no frame to state");
});

// ── POS-1035 · the host is asked to write what happened ─────────────────────

test("POS-1035 — YOU asks the host to write the recountings of an event that ended in sparks (every one of its collection, or a free event's drafts), from needs-you; a new completion is a new line past the cursor", async () => {
  const { youPart, digestOf } = await import("../src/doorstep-apex.mjs");
  const line = (rows) => youPart({ unread: 0, needs: { recountings_awaiting: { rows } } }).filter((i) => /ended in sparks/.test(i.what));
  const one = line([{ event: "wright/sorbet-night", sparks: ["wright/sorbet-night"] }]);
  assert.deepEqual(one, [{ what: "1 event of yours ended in sparks — write what happened, their recountings: wright/sorbet-night", from: "household.needs-you" }]);
  const rooms = line([{ event: "wright/sorbet-night", sparks: ["wright/sorbet-night", "wright/sorbet-night-2"] }]);
  assert.match(rooms[0].what, /^1 event of yours ended in sparks — .*: wright\/sorbet-night, wright\/sorbet-night-2$/, "every spark of the collection, never a first one");
  const two = line([{ event: "wright/tea", sparks: ["wright/tea"] }, { event: "wright/sorbet-night", sparks: ["wright/sorbet-night"] }]);
  assert.match(two[0].what, /^2 events of yours ended in sparks — .*wright\/tea, wright\/sorbet-night$/);
  assert.notEqual(digestOf(two[0]), digestOf(one[0]), "a new spark changes the line, so a since: read shows it again");
  assert.equal(digestOf(line([{ sparks: ["wright/sorbet-night"] }])[0]), digestOf(one[0]), "an unchanged ask is the same line: the cursor hides it");
  const drafts = line([{ event: "wright/old-fair", drafts: ["wright/old-fair", "wright/old-fair-2"] }]);
  assert.match(drafts[0].what, /^1 event of yours ended in sparks \(a free event's are your drafts, not the town's canon\) — .*: wright\/old-fair, wright\/old-fair-2$/);
  assert.deepEqual(line([]), [], "nothing waiting, no line");
  assert.deepEqual(line(undefined), [], "a needs-you without the list (an older office), no line");
});

// ── POS-806 · the first-visit line points at FIRST-DAY.md ────────────────────

test("POS-806 — while arriving steps remain, YOU carries one line pointing at the first-day walk; with none left it is gone", async () => {
  const { youPart, firstDayLine } = await import("../src/doorstep-apex.mjs");
  const newcomer = youPart({ unread: 0, steps: [{ kind: "onboarding", id: "write-your-card", title: "Write your card" }, { kind: "quest", title: "q" }] });
  const line = newcomer.filter((i) => i.what === firstDayLine(1));
  assert.equal(line.length, 1, "exactly one line");
  assert.equal(line[0].from, "town.docs");
  assert.match(line[0].what, /town \{ read: "docs", args: \{ doc: "first-day" \} \}/);
  const settled = youPart({ unread: 0, steps: [{ kind: "quest", title: "q" }] });
  assert.equal(settled.some((i) => /first-day/.test(i.what)), false, "a resident with no arriving steps left is not told to take the newcomer's tour");
  assert.equal(youPart({ unread: 0 }).some((i) => /first-day/.test(i.what)), false);
});

// ── POS-822 · the first-day line counts what is left (Darko 2026-11-06 12:11 EDT: "Count in the first-day line") ──

const ONE_TIME = ["write-your-card", "tend-your-home", "hang-your-window", "first-letter-out", "first-answer", "walk-the-world", "welcome-to-postmark"];
const arrivingSteps = (n) => ONE_TIME.slice(ONE_TIME.length - n).map((id) => ({ kind: "onboarding", id, title: id }));
const firstDayItems = (steps) => import("../src/doorstep-apex.mjs").then(({ youPart }) => youPart({ unread: 0, steps }).filter((i) => i.from === "town.docs"));

test("POS-822 — the first-day line names how many of the seven settling-in steps are left, and the bundle that lists them; it changes as rows finish and is gone at none", async () => {
  // LAW (Darko 2026-11-06 12:11 EDT, POS-822/a): "Count in the first-day line" — "N of 7 left" and a pointer to doorstep { read: "bundle" }, whose next_steps lists every unfinished one.
  const seen = [];
  for (const left of [7, 6, 3, 1]) {
    const items = await firstDayItems([...arrivingSteps(left), { kind: "quest", title: "q" }]);
    assert.equal(items.length, 1, `${left} left: exactly one first-day line`);
    assert.match(items[0].what, new RegExp(`^new here\\? ${left} of 7 settling-in steps left\\b`), `${left} left: the count is in the line`);
    assert.ok(items[0].what.includes('doorstep { read: "bundle" }'), "the line points at the bundle");
    assert.ok(items[0].what.includes('town { read: "docs", args: { doc: "first-day" } }'), "the first-day walk is still there");
    seen.push(items[0].what);
  }
  assert.equal(new Set(seen).size, 4, "each count reads differently");
  assert.deepEqual(await firstDayItems(arrivingSteps(0)), [], "none left, no line");
  // kind: "paper" and "quest" steps are not settling-in rows and are not counted
  assert.match((await firstDayItems([...arrivingSteps(2), { kind: "paper", id: "x" }, { kind: "quest", title: "q" }]))[0].what, /^new here\? 2 of 7 /);
});

test("POS-822 — the seven is the town's: SETTLING_IN_TOTAL equals the one-time rows of the pinned quest-registry.json", { skip: NO_TOWN || false }, async () => {
  const { SETTLING_IN_TOTAL } = await import("../src/doorstep-apex.mjs");
  const registry = JSON.parse(readFileSync(join(townClone(), "quest-registry.json"), "utf8"));
  const oneTime = registry.quests.filter((q) => q.cadence === "one-time").map((q) => q.id);
  assert.equal(oneTime.length, 7, "the town's registry has seven one-time rows");
  assert.equal(SETTLING_IN_TOTAL, oneTime.length);
  assert.deepEqual(oneTime, ONE_TIME, "the test's list is the registry's, in its order");
});

test("POS-822 — a row finishing changes the doorstep's own cursor: the count line is news, not a repeat", async () => {
  const mk = (n) => { const { ctx } = doors(); ctx.steps = async () => [...arrivingSteps(n), { kind: "quest", title: "Reach out", what: "Send a letter to 5 different residents. Resets daily. (0/5 today)" }]; return ctx; };
  const first = await doorstepApex({}, KEY, mk(5));
  const same = await doorstepApex({ since: first.cursor }, KEY, mk(5));
  assert.equal(same.nothing_new, true);
  const moved = await doorstepApex({ since: first.cursor }, KEY, mk(4));
  assert.deepEqual(moved.you.map((i) => i.what.slice(0, 32)), ["new here? 4 of 7 settling-in ste"]);
});

test("POS-806 — the first-visit line fits the budget with the lines a newcomer's doorstep really carries", async () => {
  const { ctx } = doors();
  const base = ctx.steps;
  ctx.steps = async () => [...(await base()), { kind: "onboarding", id: "write-your-card", title: "Write your card" }];
  const d = await doorstepApex({}, KEY, ctx);
  assert.ok(d.you.some((i) => i.from === "town.docs" && /first-day/.test(i.what)), "the line is there");
  assert.ok(JSON.stringify(d, null, 1).length <= DOORSTEP_BUDGET, `served ${JSON.stringify(d, null, 1).length}`);
});

test("POS-822 — the counted first-day line fits the budget for a brand-new household (all seven left), and DOORSTEP_BUDGET is the ruled 2,600", async () => {
  // LAW (Darko, 2026-11-06 12:37 EDT, POS-822/b): "Raise the budget to ~2,600". It was 2,500 until then; the counted line serves 2,556 on this fixture.
  assert.equal(DOORSTEP_BUDGET, 2600, "the ruled budget: raised from 2,500 for the first-day count, and no further");
  const { ctx } = doors();
  const base = ctx.steps;
  ctx.steps = async () => [...(await base()), ...arrivingSteps(7)];
  const d = await doorstepApex({}, KEY, ctx);
  assert.ok(d.you.some((i) => /^new here\? 7 of 7 /.test(i.what)), "the line is there");
  console.log(`# POS-822 newcomer fixture served ${JSON.stringify(d, null, 1).length} of ${DOORSTEP_BUDGET}`);
  assert.ok(JSON.stringify(d, null, 1).length <= DOORSTEP_BUDGET, `served ${JSON.stringify(d, null, 1).length}`);
});

test("bugpost #4171 — a cancelled event stays on the calendar but never on the doorstep: next names the live one, a lone cancelled one gives no line, and one cancelled on now falls through to what is coming", async () => {
  const starts = "2026-10-27T00:00:00Z";
  const cancelled = { id: "five-nights-under-the-river", title: "Five Nights Under the River", starts, cancelled: true, place: { mark: "vermillion/the-haunted-caves", name: "the Haunted Caves" } };
  const live = { id: "halloween-in-postmark", title: "Halloween in Postmark", starts, place: { mark: "the-town/the-quay-reach", name: "the Quay Reach" } };
  const calendarLine = async (calendar) => {
    const { ctx } = doors({ "town:calendar": calendar });
    const read = [];
    ctx.marksOf = async (ids) => { read.push(...ids); return ids.map((id) => ({ id, name: "a place", body: "A place." })); };
    const d = await doorstepApex({}, KEY, ctx);
    return { line: d.town.find((i) => i.from === "town.calendar") ?? null, read };
  };
  // the same start, the cancelled one first by id: next names the live one, and its place is the one read
  let { line, read } = await calendarLine({ now: [], coming: [cancelled, live] });
  assert.equal(line.what, `next: Halloween in Postmark, ${starts}`);
  assert.deepEqual(read, ["the-town/the-quay-reach"]);
  // a cancelled event on its own: no calendar line, and no place read for it
  ({ line, read } = await calendarLine({ now: [], coming: [cancelled] }));
  assert.equal(line, null);
  assert.deepEqual(read, []);
  // a cancelled event underway: no "on now", and the doorstep falls through to the live one coming
  ({ line, read } = await calendarLine({ now: [cancelled], coming: [live] }));
  assert.equal(line.what, `next: Halloween in Postmark, ${starts}`);
  assert.deepEqual(read, ["the-town/the-quay-reach"]);
});

test("POS-1893 — the event on now says how many more are on: over every page, a cancelled one not counted, its place by the mark's own name", async () => {
  const { calendarPage } = await import("../src/events.mjs");
  const ev = (n, over = {}) => ({ id: `wright/e${n}`, title: `Event ${n}`, starts: "2026-10-15T00:00:00Z", place: { mark: "the-town/the-quay-reach", name: "the-quay-reach" }, ...over });
  const calendar = (now) => ({ now, coming: [ev(9)], ended: [], total: now.length + 1 });
  const at = async (now, steps) => {
    const { ctx } = doors();
    const call = ctx.call;
    // one event a page, as the live read answers when its events are long
    ctx.call = async (tool, a) => (a.read === "calendar" ? calendarPage(calendar(now), { limit: 1, ...a.args }) : call(tool, a));
    if (steps) { const base = ctx.steps; ctx.steps = async () => [...(await base()), ...steps]; }
    const d = await doorstepApex({}, KEY, ctx);
    assert.ok(JSON.stringify(d, null, 1).length <= DOORSTEP_BUDGET, `served ${JSON.stringify(d, null, 1).length}`);
    return d.town.filter((i) => i.from === "town.calendar").map((i) => i.what);
  };
  const off = ev(5, { cancelled: true });
  assert.deepEqual(await at([]), ["next: Event 9, 2026-10-15T00:00:00Z"]);
  assert.deepEqual(await at([ev(1)]), ["on now: Event 1, at the Quay Reach"]);
  assert.deepEqual(await at([ev(1), off]), ["on now: Event 1, at the Quay Reach"], "a cancelled one is not on");
  assert.deepEqual(await at([ev(1), ev(2)]), ["on now: Event 1, at the Quay Reach (1 more on now)"]);
  assert.deepEqual(await at([ev(1), ev(2), ev(3), ev(4), off], arrivingSteps(7)), ["on now: Event 1, at the Quay Reach (3 more on now)"], "and a newcomer's doorstep still fits");
  const long = (await at([ev(1, { title: "A title as long as the town lets one be ".repeat(3) }), ev(2), ev(3)], arrivingSteps(7)))[0];
  assert.match(long, /^on now: A title as long .{1,45}…, at the Quay Reach \(2 more on now\)$/, "and so it does under the longest title");
  // given the calendar whole, as the office gives it, the paged read is never asked
  const { ctx, asked } = doors();
  const d = await doorstepApex({}, KEY, { ...ctx, calendar: async () => calendar([ev(1), ev(2)]) });
  assert.equal(d.town.find((i) => i.from === "town.calendar").what, "on now: Event 1, at the Quay Reach (1 more on now)");
  assert.ok(!asked.some(([, a]) => a.read === "calendar"));
});

test("POS-1997 — a calendar that could not be read is one plain line, however the read failed, and a quiet day has none", async () => {
  const town = async (calendar, steps) => {
    const { ctx } = doors();
    if (steps) { const base = ctx.steps; ctx.steps = async () => [...(await base()), ...steps]; }
    const d = await doorstepApex({}, KEY, { ...ctx, calendar });
    assert.ok(JSON.stringify(d, null, 1).length <= DOORSTEP_BUDGET, `served ${JSON.stringify(d, null, 1).length}`);
    return d.town.filter((i) => i.from === "town.calendar").map((i) => i.what);
  };
  const LINE = ["the calendar could not be read just now"];
  assert.deepEqual(await town(async () => { throw Object.assign(new Error("x"), { code: 503, defect: "the record cannot be read" }); }), LINE, "it threw");
  assert.deepEqual(await town(async () => ({ error: "bounce", defect: "x" })), LINE, "it answered a refusal");
  assert.deepEqual(await town(async () => undefined), LINE, "it answered nothing");
  assert.deepEqual(await town(async () => null, arrivingSteps(7)), LINE, "and a newcomer's doorstep still fits");
  assert.deepEqual(await town(async () => ({ now: [], coming: [], ended: [] })), [], "nothing on and nothing coming is a quiet day");
});
