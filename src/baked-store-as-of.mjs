// baked-store-as-of.mjs — ONE VERSION FOR THE STORE ROWS THE SITE BAKES (POS-1522, the Clocks campaign's slice 1a).
//
// WHY. The box's site refresh (deploy/site-refresh.sh) rebuilds the baked site when its key moves, and the key was made of git
// alone plus the town index's version: the town's sha, the site's, the release tag, the world's settlement tags, the index. Nothing
// from this store was in it. So a change that lives only here (an event amended, an RSVP, a host's announcement, an idea or a
// quest post, a sign-up, a word on a mark, a mark that clears, a house renamed) reached its baked page only when some unrelated
// commit next moved the key. That worked because the town commits many times an hour; it stops working the day a pass is
// started by an event rather than by a clock, and it was never a promise.
//
// WHAT THIS IS. One read, `bakedStoreAsOf()`, answering one opaque token that MOVES when a row the site bakes from changes and
// DOES NOT MOVE otherwise. The refresh asks it over the box door (GET /box/baked-store-as-of, server.mjs) and carries it in its key
// as it carries the index version. It is computed on the read: no timer, no table, no trigger, no LISTEN. The token is a
// function of the rows alone, so an office that restarts states the same one.
//
// ── WHAT IS IN IT, AND THE READ EACH COMES FROM ─────────────────────────────
//
// The site's fetch (postmark-site tools/extract-town.mjs, tools/fetch-town.mjs, tools/lib/fetch-town-data.mjs) reads these from
// the store, and each is versioned here by the cheapest thing that moves when it does:
//
//   the calendar and each event      GET /calendar, /calendar/<host>/<slug>, town read:calendar {past}   acts of class "event"
//   the quest and idea posts         GET /posts?class=quest, /posts?class=idea                          acts of class "quest", "idea"
//   the World, less opposed marks    GET /world/state?settlement=                                       acts of class "stance"; settlements
//   the Spark register, galleries    GET /world2/marks?all=true&full=true; an event's sparks;           marks, standing
//     and a resident's marks count     each card's `marks.published` (GET /residents?cards=1)
//   the households and renames       GET /households                                                    households, household_pins, registry_meta
//   which settlement is the newest   GET /world/state, /world/settlements                               settlements
//
// A POST'S WHOLE LIFE IS ITS CLASS'S ACTS. "Every change an act in the existing acts log" (028_posts.sql): the post, each
// amendment, the close, the completion, each advance, each RSVP and its withdrawal, each announcement (which has no row of
// its own at all), each sign-up, each award. So the acts of a class are the version of everything the site bakes about that
// class, the `posts` row, the `responses` rows and the announcements together, and no reader of those tables can be forgotten.
//
// ── THE ACTS ARE COUNTED, NOT ONLY TOPPED ───────────────────────────────────
//
// `acts.id` is taken at INSERT, not at COMMIT. Two acts written at once can commit in the other order, so the newest id alone
// can stand still while an older-numbered act arrives beneath it. An act is never updated or deleted (001_tables.sql), so the
// COUNT of a class's acts moves on every commit whatever order they land in, and the token carries both. It is read whole on
// every ask and compared for equality by its one reader; nothing here is a cursor, and nothing must ever make it one.
//
// ── THE ROWS WITH NO ACT ARE HASHED ─────────────────────────────────────────
//
// `marks`, the three registry tables and `settlements` are written by pens that leave no act (the clearing, the ingests, the
// registry's writers) and carry no updated-at. They are the store's small tables (the registry and the settlements a few
// hundred rows each, the standing marks the largest), so each one's version is a hash of its rows. That is exact, and it
// does not move when a pen rewrites a row with the bytes it already had. It does move when a column the public never sees
// changes (a house's private fields): one pass that changes no page, and the price of not keeping a second list of which
// columns are public.
//
// ONLY WHAT READS THE SAME IN EVERY SESSION IS HASHED. A token that differed between two connections would be a key that
// never rests. So a mark is hashed as jsonb without its `bbox` (a box prints its floats by a session setting, and it is
// derived from the geometry, which is hashed), and a settlement by its number, its commit and its snapshot, never its two
// timestamps (a timestamptz prints in the session's zone). The registry's columns are text, integers and jsonb.
//
// ── WHAT IS OUT, ON PURPOSE ─────────────────────────────────────────────────
//
//   a say, a walk, a presence beat, `last_active`    hundreds a day, and not baked: a key that moved on each would never rest.
//                                                    An event's rooms and who came are made of them, so a live event's page
//                                                    is baked as of the pass; its end is an act (the completion) and moves this.
//   a take, a set-down (class "holding")             where a carried thing is drawn in the baked copy of the World. Play acts,
//                                                    as a walk is; the World page reads the office live. One word here if ruled in.
//   each doorstep's `rev`                            it is a hash of the composed doorstep (doorstep-rev.mjs), so "did any move"
//                                                    costs composing every one, which is the pass's own cost (POS-1128). What moves
//                                                    a doorstep from the store is above: a word on its ground, a quest, a house.
//   a resident's pending-claim count                 printed on their page ("N claims are on the public docket"). It moves with
//                                                    every claim filed and settles at the next clearing, which moves `marks`.
//   a resident's appearance (class "appearance")     the card carries it, but the site's fetch keeps none of it and the appearance
//                                                    page reads the words live from the office: it is on no baked page.
//   bugs, ballots, reports, invitations              the site's fetch does not read them.
//   the stamp ledger, letters, the town index        already in the key: they are the town's git and the index version.

import { createHash } from "node:crypto";
import { penFor } from "./world2-pen.mjs";
import { PEN_CALLERS } from "./pen-caller-labels.mjs";
const { officeRead } = penFor(PEN_CALLERS.bakedStoreAsOf); // POS-1697: this module's pen borrows say whose they are

/** The act classes whose acts are everything the site bakes about them. Sorted, because the token is made in this order. */
export const BAKED_ACT_CLASSES = Object.freeze(["event", "idea", "quest", "stance"]);

/** The header the box door states the token in, beside its body. */
export const BAKED_STORE_HEADER = "x-postmark-baked-store-as-of";

// The read's bound, per statement: there are four, so once the read has a pen connection it holds it for eight seconds at
// most, and a statement that runs past two is ended by Postgres and answered as this read's 503. That is under the ten
// seconds the refresh gives the door (site-refresh.sh § store_as_of), but the wait FOR a connection comes first and is the
// pool's own (WORLD2_PG_ACQUIRE_MS), so under a busy pool the answer can arrive after the caller has stopped listening.
// The caller then reads "unknown" and keeps its token; the connection is still home within the eight.
const READ_BOUND_MS = 2_000;

const ACTS_SQL = `SELECT class, count(*)::text AS n, max(id)::text AS top
                    FROM acts WHERE class = ANY($1::text[]) GROUP BY class`;
const MARKS_SQL = `SELECT count(*)::text AS n,
                          md5(coalesce(string_agg(md5((to_jsonb(m) - 'bbox')::text), '' ORDER BY m.slug COLLATE "C"), '')) AS h
                     FROM marks m WHERE m.status = 'standing'`;
const REGISTRY_SQL = `SELECT
    (SELECT md5(coalesce(string_agg(md5(h::text), '' ORDER BY h.slug COLLATE "C"), '')) FROM households h) AS households,
    (SELECT md5(coalesce(string_agg(md5(p::text), '' ORDER BY p.handle COLLATE "C"), '')) FROM household_pins p) AS pins,
    (SELECT md5(coalesce(string_agg(md5(r::text), '' ORDER BY r.key COLLATE "C"), '')) FROM registry_meta r) AS meta`;
const SETTLEMENTS_SQL = `SELECT count(*)::text AS n,
                                md5(coalesce(string_agg(s.number::text || ':' || s.tag_sha || ':' || coalesce(s.snapshot_id::text, ''), ',' ORDER BY s.number), '')) AS h
                           FROM settlements s`;

/** Pure: the token of a set of source versions. Forty hex characters, a plain token as the refresh's key takes one. */
export function tokenOf(sources) {
  const h = createHash("sha256");
  for (const k of Object.keys(sources).sort()) h.update(`${k}=${sources[k]}\n`);
  return h.digest("hex").slice(0, 40);
}

/**
 * The source versions, read on `client` inside one read-only transaction. NOT ONE SNAPSHOT: the pen's read transaction is
 * READ COMMITTED (world2-pen.mjs § officeRead), so each of the four statements sees the store as of its own start, and a
 * write that commits between two of them is in the later sources and not the earlier. Nothing is missed by that: the next
 * read sees it everywhere, the token moves again, and the cost is at most one pass that bakes nothing new. A single
 * snapshot would need another isolation level on the pen's shared read, which is not this read's to change.
 */
export async function bakedSourcesVia(client) {
  const sources = {};
  const { rows: acts } = await client.query(ACTS_SQL, [[...BAKED_ACT_CLASSES]]);
  const byClass = new Map(acts.map((r) => [r.class, r]));
  // a class nobody has acted in yet is "0:0", so the first act of a class is a move like any other
  for (const c of BAKED_ACT_CLASSES) sources[`acts.${c}`] = `${byClass.get(c)?.n ?? "0"}:${byClass.get(c)?.top ?? "0"}`;
  const { rows: [marks] } = await client.query(MARKS_SQL);
  sources.marks = `${marks.n}:${marks.h}`;
  const { rows: [reg] } = await client.query(REGISTRY_SQL);
  sources.households = reg.households;
  sources.household_pins = reg.pins;
  sources.registry_meta = reg.meta;
  const { rows: [settled] } = await client.query(SETTLEMENTS_SQL);
  sources.settlements = `${settled.n}:${settled.h}`;
  return sources;
}

/**
 * The read: `{ what, as_of, sources }`. `as_of` is the token; `sources` is what it was made from, each a count, an act id or
 * a digest and never a row, so a person asking why the refresh's key moved can see which source did. A store that cannot be
 * read is a 503 in the pen's own shape (`{ code, defect, hint }`), which the refresh takes as "unknown": it keeps the token its
 * key last carried, so an office that is down or restarting is never a moved input.
 */
export async function bakedStoreAsOf({ env = process.env } = {}) {
  let sources;
  try {
    sources = await officeRead((client) => bakedSourcesVia(client), { env, by: "bakedStoreAsOf", statementTimeoutMs: READ_BOUND_MS });
  } catch (e) {
    throw Object.assign(new Error("the baked store's version cannot be read"), {
      code: 503, defect: "the baked store's version lives in the office's record, and the record cannot be read",
      hint: "nothing is wrong with your call — ask again shortly; a caller that keys on this keeps the version it last read", cause: e });
  }
  return {
    what: "the version of the store rows the baked site is made from: it moves when one of them changes, and only then (src/baked-store-as-of.mjs)",
    as_of: tokenOf(sources),
    sources,
  };
}
