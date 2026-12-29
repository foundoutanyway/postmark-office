// house-doorstep.mjs — THE HOUSE'S DOORSTEP, ONCE (POS-1311, the office piece of UI-55; Darko 2026-12-01: "I need us for that doorstep hypothesis to become true").
//
// The Hearth draws five parts from the doorstep: quests, votes, nearby, here and the doorstep itself. The doorstep tool answers ONE resident, and a house of fourteen
// looped over it would repeat the four town readers 56 times beside fourteen finished glances. This is the house's projection, asked for on the existing house read
// (`household { read: "house", args: { household, doorstep: true } }`, and GET /household?read=house&doorstep=true), the one answer all five parts read:
//
//   town    PUBLIC, composed ONCE and identical for every caller, the owner's included: it is read with no key. Open quests, the event now and next, the open votes, the headline.
//   you     OWNER-ONLY. The house's needs-you ONCE (it is the house's, not a resident's), then one row per HELD resident: their unread count and their quests' progress.
//   here    OWNER-ONLY. One row per HELD resident, from THAT resident's own entitled World v2 view: where they stand, who is active near them, what is happening there.
//
// IT DRAWS, IT NEVER DERIVES, and it forks no engine: every line is the doorstep's own (doorstep-apex.mjs § townPart, youPart, herePart) over the same readers the doorstep
// asks (the town's posts, calendar, votes and bulletin; household needs-you; the town index's unread and next steps; the World's v2 read), so the two cannot disagree.
//
// WHO SEES WHAT. A declared member is not a held one: `key.handles` decides, as the owner gate decides on the morning page (doorstep-bundle.mjs § ownerGate). A keyless, unrelated or
// non-resident caller is a `viewer: "town"` and gets `town` ALONE (no empty private headings); a key that holds some of the house's residents gets rows for those and none for the
// rest. Nothing private is cached or carried between asks: each ask is read for the credential that makes it, so a narrower or anonymous re-read answers for that scope only.
//
// A SAY IS NAMED, NEVER QUOTED. `here` takes the v2 view's place line, who is active near the resident and at most two happenings (herePart), never its `heard` block, a speech
// transcript or a note-to-self, and a resident's view is never another's.
//
// UNAVAILABLE IS NOT EMPTY. A reader that did not answer says `unavailable` with its reason; a known empty is a zero or an empty list. A held resident not yet ashore is
// `state: "not_ashore"`, never a silent omission.

import { openTopics } from "./town-read-v2.mjs"; // the ballots not yet closed
import { youPart, herePart, townPart, firstLive, liveOnes, offeredQuests } from "./doorstep-apex.mjs";
import { houseMembers, ashoreVia, needsYou } from "./house-bundle.mjs";
import { readAllPages, readAllInStep } from "./page-rows.mjs"; // POS-732: the open ballots counted over every page of the votes read
import { townDay } from "./invite-pay.mjs";

/** The most open quests (and open votes) the town part lists whole; `open` always counts them all. */
export const TOWN_ROWS = 20;

const why = (r, what) => (r && typeof r === "object" && r.defect ? `${what}: ${r.defect}` : `the ${what} read did not answer`);
const failed = (r) => !r || typeof r !== "object" || r.error != null;
const eventRow = (e) => ({ id: e.id ?? null, host: e.host ?? e.author ?? null, title: e.title, starts: e.starts ?? null, ...(place(e) ? { place: place(e) } : {}), from: "town.calendar" });
const place = (e) => (e?.place?.name || e?.place?.mark ? { name: e.place.name ?? null, mark: e.place.mark ?? null } : null);

/** The town's facts, once: `ctx.call(tool, fields)` is the public (keyless) dispatcher. */
export async function townFacts(ctx) {
  const safe = async (fn) => { try { return await fn(); } catch { return null; } };
  const posts = await safe(() => ctx.call("town", { read: "posts", args: { class: "quest" } }));
  const calendar = await safe(async () => {
    try { return await (ctx.calendar ? ctx.calendar() : readAllInStep((page) => ctx.call("town", { read: "calendar", args: page }), ["now", "coming", "ended"])); } // whole: the events on now are counted
    catch (e) { if (!e?.defect) throw e; return { error: e.code, defect: e.defect }; } // the record's own reason, for `event` below (POS-1997)
  });
  // POS-732: the votes read pages (20 a page), and `open` below is every open ballot, so it is read over every page, as the
  // doorstep's own town part reads it (doorstep-apex.mjs § readAllPages); a page that does not answer is the read's refusal, never a zero
  const votes = await safe(() => readAllPages((page) => ctx.call("town", { read: "votes", args: page }), "topics"));
  const bulletin = await safe(() => ctx.call("town", { read: "bulletin", args: { limit: 1 } }));

  const ev = failed(calendar) ? null : (firstLive(calendar.now) ?? firstLive(calendar.coming));
  const placeRows = ev?.place?.mark ? await safe(() => ctx.marksOf?.([ev.place.mark])) : null;
  const markOf = (id) => (placeRows ?? []).find((r) => r.id === id) ?? null;
  const ok = (r) => (failed(r) ? null : r);
  const today = townDay(ctx.now?.() ?? Date.now());
  const lines = townPart({ quests: ok(posts), calendar: ok(calendar), votes: ok(votes), bulletin: ok(bulletin), markOf, today });

  const open = failed(posts) ? null : offeredQuests(posts, today);
  const topics = failed(votes) ? null : openTopics(votes);
  const [now = null, ...others] = failed(calendar) ? [] : liveOnes(calendar.now), next = failed(calendar) ? null : firstLive(calendar.coming);
  const head = failed(bulletin) ? null : bulletin.entries?.[0];
  return {
    quests: open
      ? { open: open.length, rows: open.slice(0, TOWN_ROWS).map((q) => ({ id: q.id ?? null, class: "quest", title: q.terms?.title ?? q.title ?? null, reward: q.terms?.reward ?? null, from: "town.posts" })),
          ...(open.length > TOWN_ROWS ? { more: open.length - TOWN_ROWS } : {}) }
      : { unavailable: why(posts, "quests") },
    event: failed(calendar) ? { unavailable: why(calendar, "calendar") }
      : { now: now ? eventRow(now) : null, ...(others.length ? { more_on_now: others.length } : {}), next: next ? eventRow(next) : null },
    votes: topics
      ? { open: topics.length, rows: topics.slice(0, TOWN_ROWS).map((t) => ({ topic: t.topic, post: t.post ?? null, title: t.title ?? null, status: t.status, from: "town.votes", read: `town { read: "votes", args: { topic: "${t.topic}" } }` })),
          ...(topics.length > TOWN_ROWS ? { more: topics.length - TOWN_ROWS } : {}) }
      : { unavailable: why(votes, "votes") },
    headline: failed(bulletin) ? { unavailable: why(bulletin, "bulletin") } : head ? { slug: head.slug ?? head.id ?? null, title: head.title, from: "town.bulletin" } : null,
    lines,
  };
}

/** One held resident's `you` row: their unread count and their quests' progress. */
function youRow(handle, { unread, steps }) {
  const bad = [];
  const unreadN = unread?.error ? (bad.push("unread mail"), null) : (unread?.rows?.get(handle) ?? []).length;
  const stepRows = steps?.error || steps === undefined ? (bad.push("quest progress"), null) : steps;
  const progress = stepRows === null ? null : (stepRows ?? []).filter((s) => s?.kind === "quest").slice(0, 3).map((s) => {
    const p = /\(([^)]*)\)\s*$/.exec(s.what ?? "")?.[1];
    return { id: s.id ?? null, title: s.title, progress: p ?? null, from: "household.quests" };
  });
  return { handle, state: bad.length ? "unavailable" : "ready", unread: unreadN, progress, ...(bad.length ? { unavailable: `${bad.join(" and ")} could not be read` } : {}) };
}

/**
 * NEARBY, structured: the residents the World's own v2 view names as active near THIS resident (handle and the view's distance, bearing, band and what they are doing, never
 * their words), the count past the cap, and how many more are around but quiet: so a page draws the shared resident mention from handles, never from prose.
 */
function nearbyOf(world, line) {
  const who = world?.who;
  if (!line || !who) return null;
  if (who.unavailable) return { ...line, unavailable: String(who.unavailable) };
  const active = (Array.isArray(who.active) ? who.active : []).filter((r) => r?.kind === "resident" && r.handle)
    .map((r) => ({ handle: r.handle, ...(r.m != null ? { m: r.m } : {}), ...(r.km != null ? { km: r.km } : {}), ...(r.bearing ? { bearing: r.bearing } : {}), ...(r.band ? { band: r.band } : {}), ...(r.doing ? { doing: r.doing } : {}) }));
  return { ...line, active, more_active: Number(who.more_active) || 0, quiet: Number(who.around_but_quiet?.count) || 0 };
}

/** A happening's own identity: the World view names an event's as `event` (world-read-v2.mjs § happeningBlock) and a creature's as `id`; the output's `id` is whichever the producer gave. */
const happeningId = (h) => h.event ?? h.id ?? null;
/** A place or destination as a REFERENCE: its id and name, never the mark's body (the view shows a mark whole; this carries a link, not the mark). */
const markRef = (m) => (m?.id ? { id: m.id, name: m.name ?? null } : null);

/** One held resident's `here` row, from their own World v2 view. */
function hereRow(handle, world) {
  if (failed(world)) return { handle, state: "unavailable", place: null, nearby: null, happening: [], unavailable: why(world, "world") };
  const items = herePart(world);
  const at = items.find((i) => i.from === "world.you");
  return {
    handle, state: "ready",
    place: at ?? null,
    nearby: nearbyOf(world, items.find((i) => i.from === "world.who")),
    happening: (world.happening_here ?? []).slice(0, 2).map((h) => ({ what: `${h.what}${h.phase ? ` (${h.phase})` : h.at ? ` at ${h.at}` : ""}`, from: "world.happening", ...(h.kind ? { kind: h.kind } : {}), ...(happeningId(h) ? { id: happeningId(h) } : {}), ...(markRef(h.place) ?? markRef(h.to) ? { place: markRef(h.place) ?? markRef(h.to) } : {}) })),
  };
}

/**
 * The readers the office itself uses, over `ctx`: the same dispatcher the doorstep draws from (the town's four with NO key, the World as the held resident), the town index's unread
 * for every held resident in one read, and each resident's own next steps. A suite replaces any of them through `ctx.readers`.
 */
function officeReaders(key, ctx) {
  const { db, clone, odb, pen, rdb, asOf } = ctx;
  let asked = null;
  const calendar = async () => (asked ??= (await import("./events-store.mjs")).calendarForDoorstep())(); // whole, in one read, given up on after about two seconds; every resident's World part reads the same one (POS-1997)
  return {
    call: async (tool, fields, { asKey = false } = {}) => (await import("./mcp.mjs")).callTool(tool, fields, { db, key: asKey ? key : null, asOf, canWrite: false, clone, pen, odb, rdb, nested: true, calendar }),
    marksOf: async (ids) => (await import("./world.mjs")).markRows(ids),
    calendar,
    unread: async (handles) => (await import("./unread-store.mjs")).unreadFor(handles, { ix: ctx.ix }),
    steps: async (h) => (await (await import("./queries.mjs")).nextStepsFor(h, clone, { own: true, key, ix: ctx.ix, odb, asOf }))?.steps ?? null,
  };
}

/**
 * The projection for `slug`'s house. `ask`: { household, key, nowMs }; `ctx`: { clone, odb, asOf, ix, readers } — the house read's own, plus `readers` for the suite:
 * `call(tool, fields, { asKey })` (the dispatcher; the town's four are asked asKey: false), `marksOf(ids)`, `calendar()`, `needs(args)`, `unread(handles)`, `steps(handle)`, `registry`.
 */
export async function houseDoorstep({ household = null, key = null } = {}, ctx = {}) {
  const { clone, odb, asOf = null } = ctx;
  const ix = ctx.ix ?? (await import("./town-index-store.mjs")).storeIndexPooled(clone);
  const readers = { ...officeReaders(key, { ...ctx, ix }), ...(ctx.readers ?? {}) };
  const house = await houseMembers({ household, key, clone, readers });
  if (house.refused) return house;
  const ashore = await ashoreVia(ix, house.members);
  const holds = (h) => key?.handles?.has?.(h) === true;
  const held = house.members.filter(holds); // registry order; only the credential's own, never a declared member's
  const heldAshore = held.filter((h) => ashore.includes(h));
  const viewer = heldAshore.length ? "house" : "town";

  const call = (tool, fields, { asKey = false } = {}) => readers.call(tool, fields, { asKey });
  const out = { serves: "household.house.doorstep", household: house.slug, as_of: asOf, viewer, town: await townFacts({ call, marksOf: readers.marksOf, calendar: readers.calendar }) };
  if (viewer === "town") return { ...out };

  // THE HOUSE'S NEEDS, ONCE: the same read the house's overlay shows, checked against the held scope (needs-you's own 401/403 is an unavailable here, never an empty list)
  let needs;
  try {
    const n = readers.needs ? await readers.needs({ household: house.slug }) : await needsYou({ household: house.slug }, { key, clone, odb, asOf, ix, readers });
    needs = n?.refused ? { unavailable: `needs-you refused: ${n.refused[1]}` } : n?.error ? { unavailable: why(n, "needs-you") }
      : { count: n.count ?? 0, lines: youPart({ needs: n, unread: NaN, steps: [] }) };
  } catch { needs = { unavailable: "the house's needs-you could not be read" }; }

  // UNREAD, ONCE for every held resident ashore; quest progress and the World view are each resident's own
  const unread = await (async () => { try { return { rows: await readers.unread(heldAshore) }; } catch (error) { return { error }; } })();
  const you = [], here = [];
  for (const h of held) {
    if (!ashore.includes(h)) {
      you.push({ handle: h, state: "not_ashore", unread: null, progress: null });
      here.push({ handle: h, state: "not_ashore", place: null, nearby: null, happening: [] });
      continue;
    }
    const steps = await (async () => { try { return (await readers.steps(h)) ?? { error: true }; } catch { return { error: true }; } })();
    you.push(youRow(h, { unread, steps }));
    // each resident's OWN viewpoint: a key that holds them, asked as them, never substituted by another's view
    here.push(hereRow(h, await (async () => { try { return await call("world", { handle: h, read_shape: "v2" }, { asKey: true }); } catch { return null; } })()));
  }
  return { ...out, scope: { held, of: ashore.length }, you: { needs, residents: you }, here: { residents: here } };
}
