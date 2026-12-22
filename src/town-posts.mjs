// town-posts.mjs — THE TOWN'S POSTS, ONE READ THAT TAKES A CLASS (POS-294).
//
// The Posts project, § Ruled for phase 1: "one `posts` read that takes a class
// (the per-class reads become aliases, then retire). Every class declares its
// finished states." So:
//
//   town { read: "posts", args: { class, post? } }     GET /posts?class=…
//                                                       GET /posts/<author>/<slug>
//
// answers every post of the class as the general row (posts-fields.md § 4:
// class, id, title, author, household, state, latest, responses), plus what
// the class joins to it, and the class's `finished` states beside the list.
// `town { read: "quest" }` is the quest class's alias (unlisted on the menu).
//
// ── ONE QUESTION, ONE OWNER ─────────────────────────────────────────────────
//
// The posts table has one reader: household-posts.mjs § postRowsOf, which the
// household's own posts read already asks. This file asks it too, keeping every
// post instead of the house's, and adds nothing to what it reads from the
// table. A second SELECT on `posts` here would be two answers to one question.
//
// ── A QUEST'S TERMS ARE THE REGISTRY'S ──────────────────────────────────────
//
// A quest row carries its registry id (`fields.quest`). Its `terms` (title,
// source, reward, cadence, target) are joined from the town's
// quest-registry.json at read time, so the registry stays the source and an
// edit to it is on the next read. A row whose registry entry is gone says so
// (`terms: null`) rather than borrowing the stored title as if it were terms.
// Progress is not here: it is derived from the letters (read: "quests").
// Quests answer in the registry's own order, the order the board draws them.
//
// ── THE CLASSES ─────────────────────────────────────────────────────────────
//
// event, quest, bug, idea and ballot (POS-983: the town's vote, put up and
// carried by its hands; each row carries its body, terms and choices). An idea is a post since POS-290 (behind
// IDEA_POSTS for the acts; the read reports what the store holds, which is
// nothing until the switch has been on). The Think Tank's marks stay marks and
// are read at town { read: "ideas" }, beside these posts.
//
// ── THE THINK TANK'S POINTER (POS-715, Wright 2026-10-20: A) ────────────────
//
// The idea list answered `total: 0` while every doorstep listed ideas: the
// doorstep's are the Think Tank's MARKS (household-posts.mjs § ideaRows), and
// this read holds the idea POSTS only. So the idea list (never the one post)
// carries `think_tank` after its rows: how many standing idea marks the tank
// holds, the read that answers them, and one sentence. Additive: nothing a
// reader had moves. `ideas` is null when the tank cannot be read.
//
// ── THE BUG READ PAGES (POS-558, Darko 2026-10-10) ──────────────────────────
//
// "We already need a page-based load instead of just dropping all of them,
// because this is going to get really big really fast." The bug list answers
// in the office's paged-read grammar (queries.mjs: the roll, the mail,
// correspondents, regions): `limit` (default BUG_PAGE, max 200) and `offset`
// in; `total` (every bug), `shown`, `limit`, `offset`, `complete`, and
// `next_offset` with `more_note` while there is more, out. The order is the
// jar's (bugs.mjs § THE JAR'S ORDER: open by the furthest stage, the named,
// the legacy shelf, the set aside), so the pages read like the jar; the shared
// postOrder, which events and quests read, is not touched. A page cannot add
// up the town, so every
// page also carries `catchers`, the Hall of Fame's totals over the whole
// record (bugs.mjs § THE CATCHERS): the history is still read for every bug,
// as it was before the read paged. The other classes page the same way since
// POS-732 (page-rows.mjs: default 20, held under the connector's cap).
//
// ── A BUG CARRIES ITS OWN FIELDS ────────────────────────────────────────────
//
// A bug row (bugs.mjs) adds its class `fields` to the general row: the
// reporter's issue, steps and record, and whatever its advances set (size,
// critter and named_by at fixed, grade at briefed, `of` at duplicate). Its state is its stage.
//
// ── EVERY POST CARRIES ITS HISTORY (POS-547, generalized for POS-290) ───────
//
// Who did each stage is on the acts, and what each stage paid is on the signed
// ledger, so the read joins both: `history`, one row per act that moved the
// post, shaped by its class (post-history.mjs, the one reader; a bug's rows are
// bugs.mjs § THE HISTORY, an idea's ideas.mjs's, an event's and a quest's the
// post and its close). It rides on every row of the list as well as on
// the one post, because the Bug Catcher's page draws every bug's ladder from
// one read (measured on the 48 bugs of 2026-10-09 in POS-547's report). The ledger is the store's
// `stamp_lines` (066), never the town's file, read as a delta past what this
// process already read (post-history.mjs § the chain is read as a delta). An office whose store has no
// chain yet (before 066, or before its first sync) says so in `unavailable`
// and answers stamps_paid null, rather than calling every stage unpaid.

import { wholeNumber } from "./whole-number.mjs";
import { pageRows, keepOrder } from "./page-rows.mjs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { penFor } from "./world2-pen.mjs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs";
const { officeRead } = penFor(PEN_CALLERS.townPosts); // POS-1697: this module's pen borrows say whose they are
import { postRowsOf, postOrder, TERMINAL_STATES, FIELDS, BODY } from "./household-posts.mjs";
import { BALLOT_CLASS, BALLOT_STATES, STATE_CLOSED as BALLOT_CLOSED, choicesOf } from "./ballots.mjs";
import { EVENT_CLASS, refuse } from "./events.mjs";
import { QUEST_CLASS, QUEST_FINISHED, readQuestRegistry, questTerms } from "./quests.mjs";
import { BUG_CLASS, BUG_FINISHED, bugCatchersOf, bugJarOrder } from "./bugs.mjs";
import { IDEA_CLASS, IDEA_FINISHED, ideaResponsesOf } from "./ideas.mjs";
import { postHistoryVia, NO_CHAIN } from "./post-history.mjs";
import { ideaExtrasVia } from "./idea-store.mjs";
import { ideasTank } from "./world-classes.mjs";
import { BUG_STATES } from "./bugs.mjs";
import { QUEST_STATES } from "./quests.mjs";
import { IDEA_STAGES } from "./ideas.mjs";
import { ALIAS_NOTE } from "./post-words.mjs";

import { REPORT_CLASS, REPORT_IS_PRIVATE } from "./reports.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOWN_CLONE = () => process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");

/** Each class and the states it is finished in. An event's are the clock's `ended` and the stored `cancelled`. */
export const POST_CLASSES = Object.freeze({
  [EVENT_CLASS]: Object.freeze({ finished: TERMINAL_STATES }),
  [QUEST_CLASS]: Object.freeze({ finished: QUEST_FINISHED }),
  [BUG_CLASS]: Object.freeze({ finished: BUG_FINISHED }),
  [IDEA_CLASS]: Object.freeze({ finished: IDEA_FINISHED }),
});

/**
 * Every class this public read answers: POST_CLASSES, and the ballot
 * (POS-983), the town's vote, put up and carried by its hands. A ballot is not
 * in POST_CLASSES, which is also the household's own posts read's list
 * (household-posts.mjs § householdPosts): a household's part in a vote is read
 * at votes (and on its doorstep's votes), so that read and the morning page
 * are as they were.
 */
export const READ_CLASSES = Object.freeze({
  ...POST_CLASSES,
  [BALLOT_CLASS]: Object.freeze({ finished: Object.freeze([BALLOT_CLOSED]) }),
});

/** Every state a class of post stands in (an event's come from its clock: household-posts.mjs). */
export const CLASS_STATES = Object.freeze({
  [EVENT_CLASS]: Object.freeze(["announced", "live", "ended", "cancelled"]),
  [QUEST_CLASS]: Object.freeze([...QUEST_STATES]),
  [BUG_CLASS]: Object.freeze([...BUG_STATES]),
  [IDEA_CLASS]: Object.freeze([...IDEA_STAGES]),
  [BALLOT_CLASS]: Object.freeze([...BALLOT_STATES]),
});

/** The query parameters the posts list takes over HTTP; stage is state's permanent alias (POS-778). */
export const POSTS_PARAMS = Object.freeze(["class", "state", "stage", "limit", "offset", "sort"]);

/** The sorts the posts list takes (POS-854, Darko 2026-11-16 22:51 EST: "by recency or by like most stamps staked … keep it simple"). */
export const POST_SORTS = Object.freeze(["recent", "staked"]);
/** The classes that take a stake, so that `sort: "staked"` has something to sort by. A bug takes none (bugs.mjs § NO STAKE). */
export const STAKED_CLASSES = Object.freeze([IDEA_CLASS]);

/** `sort`: absent keeps the class's own order; otherwise recent or staked, and anything else is a 422 naming both. */
function judgeSort(fields) {
  const v = fields?.sort;
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !POST_SORTS.includes(v))
    throw refuse(422, `sort is one of ${POST_SORTS.join(" or ")}`, 'sort: "recent" (newest activity first) or "staked" (most stamps standing behind it first)', { field: "sort" });
  return v;
}

const activeAt = (p) => String(p.latest?.at ?? "");
const byRecent = (a, b) => activeAt(b).localeCompare(activeAt(a)) || a.id.localeCompare(b.id);

const editDistance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
/** The known name nearest `name` (containing or contained counts as close), or null when nothing is near. */
export function nearestName(name, known) {
  const n = String(name).toLowerCase();
  let best = null;
  for (const k of known) {
    const dist = k.includes(n) || n.includes(k) ? 1 : editDistance(n, k);
    if (dist <= Math.max(2, Math.floor(k.length / 3)) && (!best || dist < best.dist)) best = { k, dist };
  }
  return best?.k ?? null;
}

/**
 * The paging words other APIs use, mapped to the ones this read takes (#4758).
 * Plain edit distance put `page` two edits from `stage` and `start` one from
 * `state`, so a caller asking to page was pointed at a filter. A word named here
 * is answered from this table first; everything else still goes by distance.
 */
export const PAGING_NEAR_MISSES = Object.freeze({
  page: "offset", start: "offset", skip: "offset", from: "offset", cursor: "offset",
  per_page: "limit", perpage: "limit", page_size: "limit", pagesize: "limit", size: "limit", count: "limit", max: "limit", take: "limit",
});

/**
 * Unknown query parameters answer 400, naming the parameter and the nearest
 * known one (POS-778): the same courtesy the MCP doors give an unknown arg.
 * A paging word is pointed at offset or limit (PAGING_NEAR_MISSES), never at a filter.
 * `stage` is known (state's alias), so it is never refused here.
 * @param {Iterable<string>} names the query's parameter names
 */
export function unknownPostsParam(names, known = POSTS_PARAMS) {
  for (const name of names) {
    if (known.includes(name)) continue;
    const curated = PAGING_NEAR_MISSES[String(name).toLowerCase()];
    const near = curated && known.includes(curated) ? curated : nearestName(name, known);
    return refuse(400, `no parameter \`${name}\`${near ? `; did you mean \`${near}\`?` : ""}`,
      `this read takes: ${known.join(", ")} (stage is an alias of state)`, { field: name });
  }
  return null;
}

/**
 * `state=a,b` (comma is OR); `stage=` is the alias and filters the same way.
 * @returns {{ states: string[]|null, alias: boolean }}
 */
function judgeStateFilter(fields, cls) {
  const has = (k) => fields?.[k] !== undefined && fields[k] !== null && fields[k] !== "";
  if (!has("state") && !has("stage")) return { states: null, alias: false };
  for (const k of ["state", "stage"]) if (has(k) && typeof fields[k] !== "string")
    throw refuse(422, `${k} is a state name, or several joined by commas`, 'state: "reproduced" or "confirmed,reproduced"', { field: k });
  if (has("state") && has("stage") && fields.state !== fields.stage)
    throw refuse(422, "state and stage are the same filter, and these two disagree", "pass state only (stage is its alias)", { field: "stage" });
  const alias = !has("state");
  const states = [...new Set(String(alias ? fields.stage : fields.state).split(",").map((x) => x.trim()).filter(Boolean))];
  if (!states.length) throw refuse(422, `${alias ? "stage" : "state"} names no state`, `state: one of ${CLASS_STATES[cls].join(", ")}`, { field: alias ? "stage" : "state" });
  return { states, alias };
}

/** The quest registry the office reads, from its own town clone. */
export const questRegistryAtOffice = (townClone = TOWN_CLONE()) => readQuestRegistry(townClone);

function judgePostsClass(fields) {
  const c = String(fields?.class ?? "").trim();
  // A REPORT IS PRIVATE (POS-757): never in POST_CLASSES, so never on this
  // public, keyless read; the filer's household reads its own with its key.
  if (c === REPORT_CLASS) throw REPORT_IS_PRIVATE();
  if (!c) throw refuse(422, "which class?", `class: one of ${Object.keys(READ_CLASSES).join(", ")}`, { field: "class" });
  if (!Object.hasOwn(READ_CLASSES, c)) throw refuse(422, `"${c}" is not a post class`, `class: one of ${Object.keys(READ_CLASSES).join(", ")}`, { field: "class" });
  return c;
}

/** Where the Think Tank's ideas are read, beside the idea posts (POS-715). */
export const THINK_TANK_READ = 'town { read: "ideas" }';
export function thinkTankPointer(tank) {
  return {
    ideas: !Array.isArray(tank?.ideas) || tank.source === "floor" ? null : tank.ideas.length,
    read: THINK_TANK_READ,
    note: `the Think Tank's ideas are world marks, not posts, so they are not in this list: ${THINK_TANK_READ} answers them`,
  };
}

/** Bugs on one page of the bug read, unless the caller asks for another number (max 200). */
export const BUG_PAGE = 50;

/** One page of the bug list, in the paged-read grammar (queries.mjs § regionPage's shape). */
function bugPageOf(all, { limit, offset } = {}) {
  const n = Math.min(Math.max(wholeNumber(limit) || BUG_PAGE, 1), 200);
  const start = Math.max(wholeNumber(offset) || 0, 0);
  const page = all.slice(start, start + n);
  const next = start + page.length;
  const complete = next >= all.length;
  return {
    total: all.length, shown: page.length, limit: n, offset: start, complete,
    ...(complete ? {} : { next_offset: next,
      more_note: `${all.length - next} further bug${all.length - next === 1 ? "" : "s"} — call again with offset: ${next}` }),
    posts: page,
  };
}

const plain = ({ ...r }) => Object.fromEntries(Object.entries(r));   // own string keys only: the reader's symbols stay behind

// The history's one reader is post-history.mjs (POS-547's, generalized for
// every class); its "no chain" sentence is re-exported where the bug read's
// falsifiers have always found it.
export { NO_CHAIN };

/**
 * `town { read: "posts", args: { class, post?, limit?, offset? } }`: limit and offset page every class (POS-732; the bug class
 * kept its own default of 50 until 2026-12-10; it is 20 at the agent's doors now, and 50 on the plain REST list). `whole` answers the plain REST list in one piece when it names no page; `hold: false` lifts the
 * connector's cap from a page (an internal reader that wants every post).
 * @param {{ now?: number, env?: object, townClone?: string, whole?: boolean, hold?: boolean }} ctx
 */
export async function postsAtOffice(fields = {}, { now = Date.now(), env = process.env, townClone = TOWN_CLONE(), tank = ideasTank, pointer = true, backing = null, whole = false, hold = true } = {}) {
  const cls = judgePostsClass(fields);
  const wanted = judgeStateFilter(fields, cls);
  const sortAsked = judgeSort(fields);
  const one = String(fields?.post ?? "").trim();
  let rows;
  let history = null;
  let extras = null;
  try {
    ({ rows, history, extras } = await officeRead(async (client) => {
      const rows = await postRowsOf(client, cls, now);
      const ids = rows.map((r) => r.id).filter((id) => !one || id === one);
      return { rows, history: await postHistoryVia(client, cls, ids),
        extras: cls === IDEA_CLASS ? await ideaExtrasVia(client, ids) : null };
    }, { env }));
  } catch (e) {
    if (e && typeof e.code === "number" && typeof e.defect === "string") throw e;
    throw refuse(503, "the posts live in the office's record, and the record cannot be read",
      "nothing is wrong with your call — ask again shortly", { cause: String(e?.message ?? e).slice(0, 160) });
  }
  let posts;
  let unavailable = history?.unavailable ?? null;
  // Every class carries its history (POS-547 for the bug, generalized): the
  // rows its class's mapper shapes, oldest first.
  // POS-778 follow-up: each history row carries `state` (the canonical word) beside `stage` (its permanent alias), same value.
  const historyOf = (id) => (history.byPost.get(id) ?? []).map(({ stage, ...rest }) => ({ stage, state: stage, ...rest }));
  if (cls === QUEST_CLASS) {
    const registry = questRegistryAtOffice(townClone);
    if (!registry) unavailable = "the quest registry could not be read, so each quest's terms are null";
    const order = new Map((registry?.quests ?? []).map((q, i) => [q.id, i]));
    posts = rows.map((r) => {
      const f = r[FIELDS] ?? {};
      const entry = (registry?.quests ?? []).find((q) => q.id === f.quest) ?? null;
      return { ...plain(r), fields: { quest: f.quest ?? null }, terms: questTerms(entry), history: historyOf(r.id) };
    }).sort((a, b) => (order.get(a.fields.quest) ?? Infinity) - (order.get(b.fields.quest) ?? Infinity) || a.id.localeCompare(b.id));
  } else if (cls === BUG_CLASS) {
    // the jar's order, the bug read's own (bugs.mjs § THE JAR'S ORDER), never the shared postOrder.
    // POS-942: the body is the reporter's own words, served beside the fields, so a checker reads them from the public read and not only from the store.
    posts = rows.map((r) => ({ ...plain(r), body: r[BODY] ?? "", fields: { ...(r[FIELDS] ?? {}) },
      history: historyOf(r.id) })).sort(bugJarOrder);
  } else if (cls === IDEA_CLASS) {
    // An idea (POS-290) carries its body, its own fields (links, of), its
    // history, the awards recorded on it (and what the chain shows each paid),
    // its backing and its sign-ups.
    // What stands behind an idea is the stamp ledger's (post-stake.mjs § postBackingOf), the one owner of a
    // post's escrow: `stake` is the total and `backing` the same in the grammar's own words (a post's stake
    // is for it; the door offers no against). A ledger that cannot be read leaves `stake` null and says so.
    let ledger = null;
    if (rows.length) {   // no idea post, nothing to back: the ledger is not asked
      try { ledger = backing ? await backing(townClone) : await (await import("./post-stake.mjs")).postBackingOf(townClone); }   // `backing` is a suite's seam
      catch { unavailable = [unavailable, "the stakes behind the ideas could not be read from the stamp ledger, so each idea's stake is null"].filter(Boolean).join("; "); }
    }
    posts = [...rows].sort(postOrder).map((r) => {
      const held = ledger?.holders.get(r.id) ?? [];
      const sum = (side) => held.filter((h) => (h.side === "against") === (side === "against")).reduce((a, h) => a + h.n, 0);
      const { sign_ups } = ideaResponsesOf(extras.responses.get(r.id) ?? []);
      return { ...plain(r), body: extras.bodies.get(r.id) ?? "", fields: { ...(r[FIELDS] ?? {}) },
        history: historyOf(r.id), awards: history.awardsByPost.get(r.id) ?? [],
        stake: ledger ? (ledger.escrow.get(r.id) ?? 0) : null,
        backing: { for: sum("for"), against: sum("against"), net: sum("for") - sum("against"), stakers: held.length },
        ...(one && r.id === one ? { stakes: held.map((h) => ({ handle: h.handle, stamps: h.n })).sort((a, b) => b.stamps - a.stamps || a.handle.localeCompare(b.handle)) } : {}),
        sign_ups };
    });
  } else if (cls === BALLOT_CLASS) {
    // A ballot (POS-983) carries its body (what is being decided, how and when),
    // its terms and each choice in its own words, in the file's order. The
    // count is the vote read's (town { read: "votes" }), from the same record.
    posts = [...rows].sort(postOrder).map((r) => {
      const f = r[FIELDS] ?? {};
      return { ...plain(r), body: r[BODY] ?? "", fields: { ...f }, choices: choicesOf(f), history: historyOf(r.id),
        votes: `town { read: "votes", args: { topic: "${f.topic}" } }` };
    });
  } else {
    posts = [...rows].sort(postOrder).map((r) => ({ ...plain(r), history: historyOf(r.id) }));
  }
  // counts_by_state (POS-778): the whole class by state, before any state filter, so a reader sees
  // the ladder at a glance and never has to hand-filter the list.
  const counts = new Map(CLASS_STATES[cls].map((st) => [st, 0]));
  for (const p of posts) counts.set(p.state, (counts.get(p.state) ?? 0) + 1);
  const counts_by_state = Object.fromEntries(counts);
  const wholeClass = posts;
  let filterNote = null;
  if (wanted.states && !one) {
    const unknown = wanted.states.filter((st) => !counts.has(st));
    if (unknown.length) {
      const near = nearestName(unknown[0], [...counts.keys()]);
      throw refuse(422, `${unknown.map((u) => `"${u}"`).join(", ")} ${unknown.length === 1 ? "is" : "are"} not a ${cls} state`,
        `a ${cls} stands in: ${[...counts.keys()].join(", ")}${near ? ` — did you mean \`${near}\`?` : ""}`, { field: wanted.alias ? "stage" : "state" });
    }
    posts = posts.filter((p) => wanted.states.includes(p.state));
    if (wanted.alias) filterNote = ALIAS_NOTE;
  }
  // THE SORT (POS-854). `staked` has something to sort by only where a class takes a stake; elsewhere it says so
  // and answers newest first, never a refusal (Wright's settlement of Darko's 22:51 word, POS-844).
  let sortUsed = null;
  let sortNote = null;
  if (sortAsked && !one) {
    sortUsed = sortAsked;
    if (sortAsked === "staked" && !STAKED_CLASSES.includes(cls)) {
      sortUsed = "recent";
      sortNote = `a ${cls} takes no stake, so there is nothing to sort by: this list is newest first (sort: "staked" applies to ${STAKED_CLASSES.join(", ")})`;
    }
    posts = [...posts].sort(sortUsed === "staked" ? (a, b) => (Number(b.stake) || 0) - (Number(a.stake) || 0) || byRecent(a, b) : byRecent);
  }
  const head = { as_of: new Date(now).toISOString(), class: cls, finished: [...READ_CLASSES[cls].finished],
    ...(unavailable ? { unavailable } : {}) };
  const listHead = { ...head, ...(wanted.states && !one ? { state: wanted.states } : {}), counts_by_state,
    ...(sortUsed ? { sort: sortUsed } : {}), ...(sortNote ? { sort_note: sortNote } : {}),
    ...(filterNote ? { note: filterNote } : {}) };
  if (one) {
    const hit = posts.find((p) => p.id === one);
    if (!hit) throw refuse(404, `no ${cls} "${one}"`, `town { read: "posts", args: { class: "${cls}" } } lists them`);
    return { ...head, post: hit };
  }
  if (cls === BUG_CLASS) {
    const catchers = bugCatchersOf(wholeClass, { unavailable: Boolean(history?.unavailable) });
    // the plain REST list keeps the bug class's own page (default 50, unheld), as the snapshot readers have always read it
    if (whole) {
      const { posts: page, ...paging } = bugPageOf(posts, fields);
      return { ...listHead, ...paging, catchers, posts: page };
    }
    // POS-732 (Rivet's Settled, 2026-12-10): at the agent's doors the bug class pages as every class does, default 20, held under the cap
    const page = pageRows(posts, fields, { noun: "bug", key: "posts", around: { ...listHead, catchers }, hold });
    return keepOrder({ ...listHead, total: 0, shown: 0, limit: 0, offset: 0, complete: 0, next_offset: 0, more_note: 0, catchers: 0, posts: 0 }, page);
  }
  const tail = cls === IDEA_CLASS && pointer ? { think_tank: thinkTankPointer(await Promise.resolve().then(tank).catch(() => null)) } : {};
  // POS-732: every other class pages as the bug class does (limit default 20, offset), held under the connector's cap.
  // The plain REST list (GET /posts) keeps its whole answer when it names neither, for the snapshot readers that make
  // one request and no continuation (site tools/lib/fetch-town-data.mjs); `limit` or `offset` on it pages.
  if (whole && fields.limit == null && fields.offset == null) return { ...listHead, total: posts.length, posts, ...tail };
  return { ...pageRows(posts, fields, { noun: cls, key: "posts", around: listHead, hold }), ...tail };
}
