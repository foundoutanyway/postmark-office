// household-posts.mjs — a household's posts, one read, two readers (POS-293).
//
// Keemin, 2026-09-28: "Posts are what we want. Marks are what Postmark is.
// Mail is whom we trust." The household page opens on the first of the three,
// and this is its read: `household { read: "posts", handle }` (GET /household
// ?read=posts&handle=…), and the same answer as the doorstep's `posts` segment.
//
// ── TWO LISTS, FOR THE HANDLE'S WHOLE HOUSE ─────────────────────────────────
//
//   put_up       posts the house's residents authored
//   taking_part  posts by others where a resident of the house holds a
//                response (an RSVP, a stake on an idea)
//
// Each row carries ONLY the general fields (design-notes/posts-fields.md § 4):
// class, id, title, author, household, state, latest {act, at}, responses,
// role, stake, ours. (`latest` carries a `by` only for an act that is not a
// resident's: the town's return of a removed mark's stamps, `act: "town-return"`.)
// Nothing reads a class's own `fields`, so a reader draws every class with one row and branches on `class` for nothing but a colour.
//
// ── THE CLASSES TODAY ───────────────────────────────────────────────────────
//
// EVENTS are the `posts` table (028). The window is the calendar's: not ended,
// or ended within ENDED_LIST_DAYS. The state is the clock's, read at read time
// through `phaseAt` — the calendar's one phase decision — and named in the
// post's words: announced, live (doors open or underway), ended; cancelled is
// the one state an act stores. Nothing new is stored.
//
// IDEAS come two ways since POS-290. The Think Tank's MARKS are read where
// `town { read: "ideas" }` reads them (`ideasTank`) and backed where `town {
// read: "stake" }` reads the backing (the town engine's `worldStakeState`, the
// stamp ledger's world-stake rows). Every standing idea mark is in the window,
// and every one is `posted`. An idea mark's title is its body, resident text,
// never folded into a sentence of the office's. The idea POSTS (IDEA_POSTS) are
// the posts table's: their state is their stage, and a resident who signed up
// to build a part takes part.
//
// BUGS and QUESTS are the posts table's too (POS-633 round 4: Wright's call A,
// 2026-10-20, and Darko 15:54, "handle all posts the same"). Every class in
// POST_CLASSES is read by the one generic pass (§ EVERY POST CLASS, ONE PASS
// below): a bug the house reported is put up and its state is its stage; a
// quest the town posted that a resident answered is taken part in. The house's
// quest BOARD (progress, rewards) still lives beside these lists.
//
// ── PUBLIC, AND IT NEVER LOOKS AT WHAT IS NOT ───────────────────────────────
//
// Posts, RSVPs and stakes are the town's public record. The responses query
// names its columns (post, handle, state); an RSVP's harness and budget live
// in `responses.fields` and `household_harnesses`, and this file reads neither.
//
// ── A HALF THAT CANNOT BE READ IS SAID ──────────────────────────────────────
//
// Each class is read on its own. One that does not answer leaves its rows out
// and puts a line in `unavailable` naming it, so a reader never takes "the
// record did not answer" for "the house has none".

import { resolve, dirname, join } from "node:path";
import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { penFor } from "./world2-pen.mjs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs";
const { officeRead } = penFor(PEN_CALLERS.householdPosts); // POS-1697: this module's pen borrows say whose they are
import { ideasTank } from "./world-classes.mjs";
import { resolveHouse } from "./household-deriver.mjs";
import { registryFor } from "./house-bundle.mjs";
import { EVENT_CLASS, ENDED_LIST_DAYS, STATE_CANCELLED, phaseAt } from "./events.mjs";
import { ideaPostsOn } from "./ideas.mjs";
import { BUG_CLASS } from "./bugs.mjs";
import { pageRows, holdByLimit } from "./page-rows.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOWN_CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");

/** Each list is cut here, and carries its true total beside the cut. */
export const POSTS_CAP = 20;

const DAY_MS = 86_400_000;
const IDEA_CLASS = "idea";   // the marks' class, and the posts' (ideas.mjs) since POS-290
const IDEA_STATE = "posted";
/** A response counts while it stands (posts-fields.md § 4). */
const COUNTED = new Set(["standing", "accepted"]);

/** The two vocabularies of the event acts (POS-288 D2), read in the post's. */
const ACT_WORD = Object.freeze({ host: "post", "amend-event": "amend", "cancel-event": "close" });

const POST_COLUMNS = "id, class, title, author, household, starts, ends, fields, state, last_act";
/** The classes whose rows carry their body to a class reader (§ BODY): the ballot's is its resources (POS-983); the bug's is the reporter's own
 *  public words, which a checker reads before a yes (POS-942). */
const BODY_CLASSES = new Set(["ballot", "bug"]);

/** An event's state from the clock: announced | live | ended, or cancelled. */
export function eventState(row, now) {
  if (row.state === STATE_CANCELLED) return STATE_CANCELLED;
  const starts = new Date(row.starts).toISOString();
  const ends = new Date(row.ends).toISOString();
  const fields = typeof row.fields === "string" ? JSON.parse(row.fields) : (row.fields ?? {});
  const phase = phaseAt({ doors_open: fields.doors_open ?? starts, starts, ends }, now);
  return phase === "doors-open" || phase === "underway" ? "live" : phase;
}

/**
 * The house the handle lives in: `{ key, members }`. A handle no house names
 * is its own house (`solo:<handle>`). `unread` is set when the registry could
 * not be read, and the answer then covers the handle alone.
 */
async function houseOf(handle, { clone, readers }) {
  const reg = await registryFor(clone, readers);
  if (!reg) return { resolve: null, unread: "the household registry could not be read, so this answers for the resident alone" };
  const houses = reg.registry?.households ?? {};
  const resolveOne = (h) => {
    const { slug } = resolveHouse(h, reg.registry, reg.pins);
    return slug
      ? { key: `hh:${slug}`, members: [...new Set((houses[slug]?.residents ?? []).map(String))] }
      : { key: `solo:${h}`, members: [h] };
  };
  return { resolve: resolveOne };
}

// ── THE ONE READER OF THE POSTS PROJECTION (POS-294) ───────────────────────
//
// Wright, reviewing POS-294's shape: "one question, one owner". This house's
// read and the town's `posts` read (town-posts.mjs) ask the posts table the
// same question, a class's posts with their counted responses and their
// newest act, so they share this function and nothing else reads the table
// for them. What differs is only who is asking: the house keeps the posts
// its residents wrote or answered (`keep`), the town keeps them all.
//
// THE WINDOW is the class's. An event is in it while it has not ended or
// ended within ENDED_LIST_DAYS, the calendar's own window. A class with no
// span (a quest) has no window: every post of it is answered, open or not.
//
// Each row is the general row (posts-fields.md § 4) without the reader's own
// keys (role, stake, ours): class, id, title, author, household, state,
// latest, responses. `RESPONDENTS` (a symbol, never on an answer) carries who
// answered, for a reader that needs it; `STARTS` carries the span's start for
// the order.

const WINDOWED = new Set([EVENT_CLASS]);
export const RESPONDENTS = Symbol("respondents");

/** A post's state as the reader sees it: an event's from the clock, any other class's as its acts stored it. */
const stateOf = (p, now) => (p.class === EVENT_CLASS ? eventState(p, now) : p.state);

/**
 * `cls`'s posts, on a client inside the caller's read. `keep(post, who)` is
 * asked before the acts are read, `who` being the handles whose responses
 * stand on it, so a reader that keeps a few reads the acts of those few only.
 */
export async function postRowsOf(client, cls, now, { keep = null } = {}) {
  return postRowsFrom(await postRowsLoad(client, cls, now, { keep }), now);
}

/**
 * THE SQL HALF OF `postRowsOf` (POS-1129): the class's posts, the handles whose responses stand on each, and the acts on the posts kept, as the
 * store answers them, with nothing parsed or shaped, so a caller holding a pen transaction shapes them after it gives the connection back
 * (`postRowsFrom`). `keep` decides which posts' acts are read, so it runs here, between the statements: a filter over the rows, no parse.
 */
export async function postRowsLoad(client, cls, now, { keep = null } = {}) {
  const { rows: posts } = WINDOWED.has(cls)
    ? await client.query(`SELECT ${POST_COLUMNS} FROM posts WHERE class = $1 AND ends > $2 ORDER BY starts, id`,
      [cls, new Date(now - ENDED_LIST_DAYS * DAY_MS).toISOString()])
    : await client.query(`SELECT ${POST_COLUMNS}${BODY_CLASSES.has(cls) ? ", body" : ""} FROM posts WHERE class = $1 ORDER BY id`, [cls]);
  if (!posts.length) return { kept: [], who: new Map(), acts: [] };
  const { rows: responses } = await client.query(
    "SELECT post, handle, state FROM responses WHERE post = ANY($1) ORDER BY post, handle", [posts.map((p) => p.id)]);
  const who = new Map();
  for (const r of responses) {
    if (!COUNTED.has(r.state)) continue;
    who.set(r.post, [...(who.get(r.post) ?? []), r.handle]);
  }
  const kept = keep ? posts.filter((p) => keep(p, who.get(p.id) ?? [])) : posts;
  if (!kept.length) return { kept: [], who, acts: [] };
  // every act on these posts, oldest first, so the last one kept is the newest:
  // a post, its amends, its RSVPs and its announcements — a handful each
  const { rows: acts } = await client.query(
    "SELECT id, object, action, at FROM acts WHERE class = $1 AND object = ANY($2) ORDER BY id",
    [cls, kept.map((p) => p.id)]);
  return { kept, who, acts };
}

/** `postRowsLoad`'s rows, shaped: the general rows `postRowsOf` answers, with no store and no connection (POS-1129). */
export function postRowsFrom({ kept, who, acts }, now) {
  if (!kept.length) return [];
  const latest = new Map(acts.map((a) => [a.object, { act: ACT_WORD[a.action] ?? a.action, at: new Date(a.at).toISOString() }]));
  // A POST CONVERTED FROM A MARK (POS-854) carries when its author first put the idea up as `fields.origin.date`;
  // while its only act is the conversion's own `post`, that is when it was last active, so a hundred converted
  // ideas do not all read as written the night the tool ran. Its first later act (an amend, a stage) is newer, and wins.
  const fieldsOf = (p) => (typeof p.fields === "string" ? JSON.parse(p.fields) : (p.fields ?? {}));
  const latestOf = (p) => {
    const l = latest.get(p.id) ?? null;
    const origin = fieldsOf(p).origin?.date;
    return l && l.act === "post" && origin && !Number.isNaN(Date.parse(origin)) ? { act: "post", at: new Date(origin).toISOString() } : l;
  };
  return kept.map((p) => ({
    class: p.class,
    id: p.id,
    title: p.title,
    author: p.author,
    household: p.household ?? null,
    state: stateOf(p, now),
    latest: latestOf(p),
    responses: (who.get(p.id) ?? []).length,
    // the span's start, for the order only; never on the answer (§ ORDER)
    [STARTS]: p.starts == null ? null : new Date(p.starts).toISOString(),
    [RESPONDENTS]: who.get(p.id) ?? [],
    [FIELDS]: typeof p.fields === "string" ? JSON.parse(p.fields) : (p.fields ?? {}),
    [BODY]: p.body ?? "",
  }));
}

// ── EVERY POST CLASS, ONE PASS (Darko 2026-10-20 15:54, POS-633 round 4) ──
//
// "handle all posts the same whatever's intersecting, and then decide case by
// case what's unique to bugs or ideas or events or votes". Every class the post
// machine declares (town-posts.mjs § POST_CLASSES) is read by the one generic
// table read below, which gives the shared fields (class, id, state, put up or
// taking part, responses, the newest act). What is unique to a class is layered
// on top, here and nowhere else:
//   event   its window (postRowsOf § WINDOWED) and its state from the clock (§ stateOf)
//   bug     its stage, which is its stored state
//   idea    takes a stake (POS-854): `stake` is what the stamp ledger holds behind the post and
//           `ours` the house's part of it, from post-stake.mjs § postBackingOf; a house that
//           staked an idea it did not write takes part. The half is quiet when it cannot be
//           read while the class is closed (ideas.mjs § ideaPostsOn)
// A class added to POST_CLASSES is read with no change here. The Think Tank's
// idea MARKS are world marks, not posts, and keep their own read (§ ideaRows), until the
// conversion has made each its author's post (tools/convert-idea-marks.mjs): a mark that has
// become a post is read once, as the post (§ CONVERTED MARKS below).

/**
 * The Think Tank's mark rows that have NOT become a post (POS-854): a mark that is a post's `origin.mark` is that post,
 * and is read once, as the post. `postRows` are the table's rows (they carry `FIELDS`, which never reaches an answer).
 */
export function unconvertedMarks(markRows, postRows) {
  const converted = new Set(postRows.filter((r) => r.class === IDEA_CLASS).map((r) => r[FIELDS]?.origin?.mark).filter(Boolean));
  return markRows.filter((r) => !converted.has(r.id));
}

/** The classes whose posts take a stake: the post's `stake` and `ours` are the ledger's. (A bug takes none; a ballot has its own.) */
const STAKE_CLASSES = new Set([IDEA_CLASS]);

/** What each class's half is called when it cannot be read; a class not named here says "the <class> posts". */
const CLASS_WORDS = Object.freeze({ [EVENT_CLASS]: "the events", [IDEA_CLASS]: "the idea posts", [BUG_CLASS]: "the bugs", quest: "the quests" });

/** A class whose unreadable half says nothing while the class is closed. */
const QUIET_WHEN_CLOSED = Object.freeze({ [IDEA_CLASS]: (env) => !ideaPostsOn(env) });

/**
 * EVERY CLASS OF THE POSTS TABLE, ONE LEASE (POS-1129): the house's own posts and the ones it answered, one `{ rows }` or `{ unavailable }` per
 * class, in `classes`' order. The classes were one pen connection each, one after another (POS-1098); they are one READ ONLY transaction now,
 * each class under a SAVEPOINT so a class that cannot be read is still said alone and the classes after it are still read. The rows are shaped
 * after the connection is back. `what(cls)` names a class's half when it cannot be read.
 *
 * A DEAD CONNECTION (the rollback to the savepoint cannot run either) ends the shared transaction: the class that died is unread, the classes
 * already read keep their rows, and each class after it is read on a lease of its own, one after another, as before POS-1129. The transaction
 * cannot commit then, so its refusal is not the classes' answer.
 */
async function tableRowsAll(classes, members, now, { env, what, townClone = TOWN_CLONE, backingOf = null }) {
  const house = new Set(members);
  // A class that takes a stake (POS-854: the idea) carries what stands behind each post, from the ledger's
  // own fold (post-stake.mjs § postBackingOf), the one owner of a post's escrow. A ledger that cannot be
  // read leaves the stake at 0 and says so in `unavailable`: never a quiet zero for "could not tell".
  // It is read BEFORE the lease, as it was before the one-lease page: the ledger is a file fold, and no pen connection waits on it.
  const backing = new Map();
  const backingGap = new Map();
  for (const cls of classes) {
    if (!(STAKE_CLASSES.has(cls) && (cls !== IDEA_CLASS || ideaPostsOn(env)))) continue;   // while the class is closed there is no idea post to back
    try { backing.set(cls, backingOf ? await backingOf(townClone) : await (await import("./post-stake.mjs")).postBackingOf(townClone)); }   // `backingOf` is a suite's seam
    catch { backingGap.set(cls, `the stakes behind ${what(cls)} could not be read from the stamp ledger`); }
  }
  const heldByOf = (cls) => (id) => backing.get(cls)?.holders.get(id) ?? [];
  const keepOf = (cls) => {
    const heldBy = heldByOf(cls);
    return (p, who) => house.has(p.author) || who.some((h) => house.has(h)) || heldBy(p.id).some((h) => house.has(h.handle));
  };
  let loaded = null, dead = false;
  try {
    await officeRead(async (client) => {
      loaded = [];
      for (const cls of classes) {
        if (dead) { loaded.push({ lone: true }); continue; }
        let begun = false;
        try {
          await client.query("SAVEPOINT posts_class");
          begun = true;
          const raw = await postRowsLoad(client, cls, now, { keep: keepOf(cls) });
          await client.query("RELEASE SAVEPOINT posts_class");
          loaded.push({ raw });   // only once its RELEASE stands
        } catch {
          try { await client.query("ROLLBACK TO SAVEPOINT posts_class"); } catch { dead = true; }
          // its SAVEPOINT failed and the transaction cannot go on (the connection died between two classes): read alone; else unread
          loaded.push(begun || !dead ? { failed: true } : { lone: true });
        }
      }
    }, { env });
  } catch {
    // the lease could not be had, or the transaction failed outside any class: every class unread, as before. A dead one keeps what it read.
    if (!dead) loaded = classes.map(() => ({ failed: true }));
  }
  for (let i = 0; i < classes.length; i++) {
    if (!loaded[i]?.lone) continue;
    try { loaded[i] = { raw: await officeRead((client) => postRowsLoad(client, classes[i], now, { keep: keepOf(classes[i]) }), { env }) }; }
    catch { loaded[i] = { failed: true }; }
  }
  return classes.map((cls, i) => {
    const unavailable = { unavailable: `${what(cls)} could not be read from the office's record` };
    if (loaded[i].failed) return unavailable;
    try {
      const heldBy = heldByOf(cls);
      const out = {
        rows: postRowsFrom(loaded[i].raw, now).map((r) => {
          const ours = heldBy(r.id).filter((h) => house.has(h.handle)).reduce((a, h) => a + h.n, 0);
          return {
            ...r,
            role: house.has(r.author) ? "author" : "participant",
            stake: backing.get(cls)?.escrow.get(r.id) ?? 0,
            ours,
          };
        }),
      };
      return backingGap.has(cls) ? { ...out, unavailable: backingGap.get(cls) } : out;
    } catch {
      return unavailable;
    }
  });
}

// ── THE BACKING, READ ONCE PER LEDGER ───────────────────────────────────────
//
// The stamp ledger is the town's whole money history (3.3 MB, 15,447 entries
// on 2026-09-28) and the engine folds it from the top on every call: ~70 ms,
// measured on this machine. `town { read: "stake" }` pays that once per mark
// asked about; this read rides every doorstep, so it pays it once per LEDGER.
// The key is the file's own stamp (mtime and size), the idiom the office's
// other file-backed caches keep (docs/read-workers.md), so a crossing that
// appends to the ledger is read on the next call and never before.
let backingCache = null;
/** Who a town return's `latest.by` names: the town, not the staker it went back to (POS-1142). */
const TOWN_ACTOR = "the-town";

async function backingOf(townClone) {
  const ledger = join(townClone, "WHITE_PAGES", "stamp-ledger.md");
  let stamp = "absent";
  try { const st = statSync(ledger); stamp = `${st.mtimeMs}:${st.size}`; } catch { /* the engine reads an absent ledger as empty */ }
  const key = `${townClone}|${stamp}`;
  if (backingCache?.key === key) return backingCache.value;
  // POS-994: the office's pinned copies, checked against the clone.
  const { importTownTool } = await import("./town-tool.mjs");
  const stake = await importTownTool(townClone, "world-stake.mjs");
  const { classifyEntry } = await importTownTool(townClone, "stamp-mint.mjs");
  const state = stake.worldStakeState(townClone);
  // who holds what on each mark, and the newest stake or unstake on it
  const holders = new Map();
  for (const [k, n] of state.positions) {
    if (!(n > 0)) continue;
    const cut = k.lastIndexOf("|");
    const mark = k.slice(0, cut);
    holders.set(mark, [...(holders.get(mark) ?? []), { handle: k.slice(cut + 1), n }]);
  }
  const moved = new Map();
  // POS-1142: the town hands a removed mark's stamps back as ITS act (`for: town-return:S<n>`, town #4796), never an unstake in
  // the staker's name. It is its own movement here, with the town as its actor (`by`), and the stakers it went back to are kept
  // so a position the town closed to zero is still told to the house that held it. The classifier is the town's own; no grammar here.
  const returned = new Map();
  for (const e of state.entries) {
    const c = classifyEntry(e.canonical);
    if (c.kind === "world-stake" || c.kind === "world-unstake")
      moved.set(c.mark, { act: c.kind === "world-stake" ? "stake" : "unstake", at: c.date });
    else if (c.kind === "world-town-return") {
      moved.set(c.mark, { act: "town-return", by: TOWN_ACTOR, at: c.date });
      returned.set(c.mark, new Set([...(returned.get(c.mark) ?? []), c.handle]));
    }
  }
  const value = { escrow: state.escrow, holders, moved, returned };
  backingCache = { key, value };
  return value;
}

/** The ideas half: `{ rows }` or `{ unavailable }`. */
async function ideaRows(members, whose, { townClone }) {
  const house = new Set(members);
  const tank = ideasTank();
  if (tank.source !== "store") return { unavailable: "the Think Tank could not be read from the world record" };
  if (!tank.ideas.length) return { rows: [] };
  if (!existsSync(join(townClone, "tools", "world-stake.mjs")))
    return { unavailable: "the ideas' backing could not be read: the office has no town clone carrying the stamp ledger" };
  let backing;
  try { backing = await backingOf(townClone); }
  catch { return { unavailable: "the ideas' backing could not be read from the stamp ledger" }; }
  const rows = [];
  for (const idea of tank.ideas) {
    const held = backing.holders.get(idea.id) ?? [];
    const ours = held.filter((x) => house.has(x.handle)).reduce((a, x) => a + x.n, 0);
    const author = String(idea.by ?? idea.id.split("/")[0]);
    // a position the town handed back is zero now, and the house that held it is still told what became of it (POS-1142): it is
    // listed while the idea stands in the Think Tank, not from any history; an ordinary unstake to zero is not.
    const wasReturned = [...(backing.returned.get(idea.id) ?? [])].some((h) => house.has(h));
    const role = house.has(author) ? "author" : ours > 0 || wasReturned ? "participant" : null;
    if (!role) continue;
    const posted = idea.date ? { act: "post", at: String(idea.date) } : null;
    const last = backing.moved.get(idea.id);
    rows.push({
      class: IDEA_CLASS,
      id: idea.id,
      title: idea.body ?? "",
      author,
      household: whose(author),
      state: IDEA_STATE,
      latest: last && (!posted || last.at >= posted.at) ? last : posted,
      responses: held.length,
      role,
      stake: backing.escrow.get(idea.id) ?? 0,
      ours,
    });
  }
  return { rows };
}

// ── ORDER (Wright's review, 2026-09-28) ─────────────────────────────────────
//
// What is still open comes first, what is over comes last. Among the open, a
// post with a span (a start the town is counting down to) sorts by the soonest
// start, and a post with none by its newest act; spans lead, because a start
// is a date on the reader's calendar. The terminal ones (ended, cancelled)
// follow, newest act first. It is decided HERE, before the cut at POSTS_CAP,
// so the cut keeps what is live rather than whatever acted last. The keys are
// general: a state, a span, an act. No class is asked.
const STARTS = Symbol("starts");
/** A post's class `fields`, for a class reader that joins them (a quest's registry id); never on this read's answer. */
export const FIELDS = Symbol("fields");
/** A post's body, for a class reader that answers it (a ballot's, POS-983; a bug's, POS-942); never on this read's answer. */
export const BODY = Symbol("body");
export const TERMINAL_STATES = Object.freeze(["ended", STATE_CANCELLED]);
const terminal = (r) => TERMINAL_STATES.includes(r.state);
const newest = (a, b) => String(b.latest?.at ?? "").localeCompare(String(a.latest?.at ?? ""));
export function postOrder(a, b) {
  return (terminal(a) - terminal(b))
    || (terminal(a) ? newest(a, b)
      : (!a[STARTS] - !b[STARTS]) || (a[STARTS] ? a[STARTS].localeCompare(b[STARTS]) : newest(a, b)))
    || a.id.localeCompare(b.id);
}

/**
 * `household { read: "posts", handle }`.
 *
 * @param {string} handle  any resident of the house; the answer is the house's
 * @param {{ now?: number, env?: object, clone?: string|null, townClone?: string, readers?: object }} ctx
 */
export async function householdPosts(handle, { now = Date.now(), env = process.env, clone = null, townClone = TOWN_CLONE, readers = {}, backingOf = null, page = null } = {}) {
  const h = String(handle ?? "").trim();
  const house = await houseOf(h, { clone, readers });
  const mine = house.resolve ? house.resolve(h) : { key: `solo:${h}`, members: [h] };
  const whose = (author) => (house.resolve ? house.resolve(author).key : author === h ? mine.key : null);
  // the class list is read at call time: town-posts.mjs imports this module, so a static import would be a cycle
  const classes = Object.keys((await import("./town-posts.mjs")).POST_CLASSES);
  // ONE PEN CONNECTION ASKED FOR AT A TIME, PER CALL (POS-1098). The classes were read with `Promise.all`, so one doorstep asked the pen for one connection per
  // class at once: four asks of a pool of three, from every doorstep in flight on the thread (the site refresh's bulk read runs six). The extra asks wait in the
  // pool's line for connections that other doorsteps hold, which is the 10 s StoreAcquireTimeout of 2026-11-17 03:35Z. Then they were read one after another, one
  // lease each; since POS-1129 they are ONE lease, each class under its own savepoint (a class that cannot be read is still said alone, § tableRowsAll), and the
  // answer is the same. `ideaRows` takes no pen connection, so it still runs beside them.
  const [ideas, halves] = await Promise.all([
    ideaRows(mine.members, whose, { townClone }),
    tableRowsAll(classes, mine.members, now, { env, townClone, backingOf, what: (cls) => CLASS_WORDS[cls] ?? `the ${cls} posts` }),
  ]);
  // CONVERTED MARKS (POS-854): an idea mark that has become its author's post is the post's `origin.mark`; while
  // the mark still stands (the world half withdraws it at a crossing) it is read once, as the post.
  // (named apart from the module's `tableRowsAll` reader above: a local of that name would shadow it, and the call would hit its temporal dead zone)
  const tableRowList = halves.flatMap((x) => x.rows ?? []);
  const rows = [...tableRowList, ...unconvertedMarks(ideas.rows ?? [], tableRowList)].sort(postOrder);
  const list = (role, n) => {
    const all = rows.filter((r) => r.role === role);
    const plain = ({ [STARTS]: _starts, [RESPONDENTS]: _who, [FIELDS]: _fields, [BODY]: _body, ...r }) => r;
    // POS-732: a call that names `limit` or `offset` walks each list in the one paging pattern (default POSTS_CAP). A call that
    // names neither keeps the bounded preview the doorstep's segment is (the segment IS this read's answer at the same args),
    // and a cut preview now says how to go on: the same `next_offset` and `more_note`.
    // POS-732, the older reads (Rivet's Settled, 2026-12-10: each list held and walked): a paged list is held under the cap on its
    // own. The preview keeps its shape where it is whole (the doorstep's segment is this answer, and a quiet morning stays as it
    // was: POS-1102's rule, an answer that fits one page carries no pager fields); a cut preview carries all five beside its rows,
    // held the same way, and walks on by offset as before.
    if (paged) return pageRows(all.map(plain), { ...page, limit: n }, { noun: "post", dflt: POSTS_CAP });
    if (all.length <= n) return { total: all.length, shown: all.length, rows: all.map(plain) };
    const { total, shown, limit, offset, complete, next_offset, more_note, rows: cut } = pageRows(all.map(plain), { limit: n }, { noun: "post", dflt: POSTS_CAP });
    return { total, shown, rows: cut, next_offset, more_note, limit, offset, complete };
  };
  // a half that cannot be read is said, in class order, unless its class is closed (QUIET_WHEN_CLOSED)
  const gaps = halves.map((x, i) => (QUIET_WHEN_CLOSED[classes[i]]?.(env) ? null : x.unavailable));
  const unavailable = [house.unread, ...gaps, ideas.unavailable].filter(Boolean);
  // POS-732: the two lists are held as one answer, in step (POS-1102's rule for the stakes read's two parts, Darko 2026-11-17: when
  // they run past the cap together, the page takes fewer rows of each, both saying the smaller `limit`), so the whole answer fits
  const paged = Boolean(page && (page.limit != null || page.offset != null));
  const asked = paged ? Math.min(Math.max(Math.floor(Number(page.limit)) || POSTS_CAP, 1), 200) : POSTS_CAP;
  return holdByLimit((n) => ({
    household: mine.key,
    residents: mine.members,
    put_up: list("author", n),
    taking_part: list("participant", n),
    ...(unavailable.length ? { unavailable } : {}),
  }), asked);
}
