// world2-claims.mjs — THE DOCKET PEN (office_api's claims writer, dev era).
//
// Phase 3b of the World 2.0 gold plan: the CANDLE lane made honest. When a
// journal row is a MARK-CLASS declaration (leave-mark / amend), this pen also
// inserts a PENDING claim into the public docket — "here is everything that
// locks at 17:45" (gold §1). clearing_job alone transitions it at the close;
// retraction stays free until then (claims_update_guard, 002_grants.sql).
//
// IT WAS A SHADOW-ERA SHIM, AND IS THE DOCKET'S WRITER NOW. It began as a
// fire-and-forget queue beside the sqlite journal, per lane (DEC-2, 2026-08-29)
// while the sketchbook drain was still 1.0's truth. Since the mark lane's flip
// and G1 (POS-156) the claim is written by `claimTxFromJournal` on the client
// and in the transaction of `world2-pen.mjs § penWrite`, called from
// `world-journal.mjs § appendJournal` and `appendActFlipped`, so the act and its
// claim commit or vanish together. This module's own `state.queue` is empty
// (`docketSettled` still awaits it beside the pen's).
//
// Geometry identity: bbox comes from seed-import's own boxOf (centre + extent),
// imported so the door and the seed CANNOT disagree about where a claim is.
// Slug identity is the 1.0 path identity: <by>/<slug>.
//
// Env: WORLD2_CANDLE=1 (+ the same WORLD2_PG_URL as world2-acts.mjs).
//
// Scope: leave-mark + amend submit, and withdraw retracts a pending claim or
// deletes a draft (both inside `claimTxFromJournal`); an amend names the
// standing mark it continues in `supersedes`, and a second pending claim on a
// mark in the same window replaces the first (`retractReplaced`).

import { boxOf } from "../world2/tools/seed-import.mjs";
import { ringOf, ringBox, ringAgrees } from "./ring-box.mjs"; // POS-322: the bbox of a ringed mark is its ring's
import { houseOfVia, houseRowsVia, sessionKeysVia, sessionKeyString, VIA } from "./household-deriver.mjs";
import { humanHandHouse } from "./households.mjs";
import { DOOR_SHARES_THE_CANDLE } from "../world2/tools/candle-lock.mjs"; // POS-404: see § openWindowFor
// Phase 5.6's deferred act is released through world2-pen's insertAct, INSIDE
// the promotion's own transaction (imported lazily there — R1, 2026-08-29).

const state = { queue: Promise.resolve(), written: 0, failed: 0, submitted: 0, lastError: null, pool: null, walkPool: null };

const MARK_CLASSES = new Set(["mark"]); // journal CLASS_MARK; stance/frame rows are LIVE, not candle

export function candleEnabled(env = process.env) {
  return env.WORLD2_CANDLE === "1" && env.WORLD2_PG === "1" && !!env.WORLD2_PG_URL;
}

async function pool(env = process.env) {
  if (state.pool) return state.pool;
  const { default: pg } = await import("pg");
  const { storePoolOptions, watchPoolErrors } = await import("./store-pool.mjs"); // POS-370
  state.pool = watchPoolErrors(new pg.Pool(storePoolOptions(env, { name: "claims", max: 2 })), "claims");
  return state.pool;
}

/**
 * Test seam: hand the module a pool. Never used by the office.
 *
 * The same seam `world2-acts.mjs` has carried since the pen lane, and here for
 * the same reason: there is no lab store — the box's `world2_dev` IS prod — so
 * a falsifier that must prove the DOOR's wiring (which arguments reach the
 * query, not what Postgres does with them) has no other way in. A stub that
 * records its SQL and its parameters is exactly the right instrument for
 * "`claimRowsSince` was called with `slugs: []`", which is a fact about this
 * office and not about any database.
 *
 * Pass `null` to restore the real pool.
 */
export function __setPoolForTest(p) { state.pool = p; }

/**
 * Test seam (POS-625): the store the leave door's ground walk reads (`candidateGroundClass`), apart from the docket's, so a suite
 * whose pen is in memory can still have its ground walked on a real Postgres holding the same ground (test/helpers/walk-store.mjs).
 * With one set, the walk is asked whether or not the suite lights the candle. Never used by the office. `null` restores the pool.
 */
export function __setWalkPoolForTest(p) { state.walkPool = p; }

// ── the household KEY, not the handle (A/B finding AB-R.household) ───────────
//
// 001_tables.sql says what this column holds: "denormalized at submit from
// identities". This pen was writing the journal's own `household` field, which is
// a bare resident handle (`darko`) — so one column carried three spellings of one
// fact: `gh:<id>` from the seed, NULL where the seed found no roster line, and a
// bare handle from here.
//
// Wright's ruling, 2026-08-28: adopt 1.0's spelling. A roster owner keeps the
// household KEY; a non-roster owner is `solo:<handle>`, never NULL. That is the
// fold's `declared_household` rule verbatim — `households[handle] ?? solo:<handle>`
// (marks-fold.mjs § the household grain) — and `identities` is the projection of
// the very file the fold reads, so asking it here gives the register and the
// docket one answer.
//
// ONLY POSITIVE ANSWERS ARE CACHED, deliberately. A handle that has a household
// key does not lose it within one registry copy: a resident who moves, or a house
// that is renamed, is a change in the registry, and it is seen when the copy is
// replaced, which takes every yes remembered from the old one with it (below).
// So caching a yes is safe. A MISS is the registry-lag case
// the fold's own comment describes — "registry lag never blocks a new resident, it
// only leaves them ungrouped until the town knows them" — and it resolves the
// moment law_ingester projects the new roster line. Caching the miss in a map that
// outlived the copy would keep writing `solo:` for a resident the town had already
// learned, for as long as the office stayed up.
//
// AND THE MEMO LIVES AND DIES WITH THE REGISTRY COPY IT WAS DRAWN FROM (POS-860).
// It was one module-level Map that nothing ever emptied, so a resident who moved
// house, or a house renamed, kept the answer it had on the first day for the
// life of the process. It is kept per copy of the deriver's registry
// (`household-deriver.mjs § houseRowsVia`): when that copy ages out
// (HOUSE_CACHE_TTL_MS) or is cleared, the copy it was drawn from is gone and so
// is every yes remembered from it.
const householdKeys = new WeakMap(); // the deriver's registry copy -> Map<handle, "hh:<slug>">, a yes only

/**
 * THE ONE RESOLVER, called by BOTH halves of the private-draft lane.
 *
 * The write path resolves the household from the journal row's `household`
 * (the acting handle's house); `/world2/my-drafts` resolves it
 * from the same key. If those two ever spelled the household differently, a
 * resident would save a draft and then be told they have none — the row policy
 * would be working perfectly and the answer would still be wrong. Routing both
 * through this function is what makes that unrepresentable, so do not inline
 * either half.
 *
 * ── "THE TWO NETS ARE ONE NET" — ASKED AND ANSWERED (2026-09-07) ───────────
 *
 * Lane A observed that the WHERE clause in `pgLiveMarks` and 007's row policy
 * both key off this function's output, so a wrong row in `identities` defeats
 * both at once and there is no independent check. That observation is true and
 * it is ACCEPTED DESIGN, not a defect to file — written down here rather than
 * opened as an issue, on the reviewer's reading, which is the better one:
 *
 *   the IDENTITY is one fact, and the two mechanisms enforce two different
 *   things over it. The WHERE clause bounds the result set; the row policy
 *   bounds what the credential may return AT ALL — and only the second survives
 *   a new reading surface written by somebody who did not know it was needed.
 *   That is exactly 007's own argument for the policy ("enforced structurally,
 *   not by vigilance"), and it is why the two are not redundant.
 *
 * A wrong row in `identities` does defeat both. It also defeats every other
 * notion of who you are in this town, which is what makes this function's
 * single-resolver discipline the right shape rather than a shared weakness:
 * one fact, one place to be wrong, one place to fix.
 *
 * ── THROUGH THE KEY'S HANDLES, AS 1.0 DOES (POS-142, agreed 2026-10-01) ────
 *
 * This read `key.household` first, and that is a LABEL: the GitHub login an
 * OAuth key resolved to, or a keys-file slug ("darko"). Neither is a handle
 * the registry pins, so an OAuth resident whose login is not one of their
 * residents' handles resolved to `solo:<login>` and read an empty portfolio
 * and none of their own drafts, while the write path, which resolves from the
 * acting HANDLE (`actHouseholdFor`, below), had filed those drafts
 * under their house. 1.0 answers it the same way (`world-stake.mjs §
 * worldPortfolioStakeSlice`, which since POS-573 asks the store's registry
 * for every handle on the key, never the town ledger's pins): the household is
 * where the key's HANDLES live. So: the first of the key's handles the
 * registry places in a house names it. Only when none does is the label
 * asked, and `keyHouseholdOf` says so on `disclosure`.
 */
export async function keyHouseholdOf(p, key) {
  const named = String(key?.household ?? "").trim();
  const handles = [...(key?.handles ?? [])].map(String);
  // EVERY house the key's handles stand in, not only the first: a key whose
  // handles live in two houses reads (and puts forward) the drafts of both.
  const households = [];
  let via = null;
  for (const handle of handles) {
    const { slug } = await houseOfVia(p, handle, { via: HANDLE_ROADS });
    if (slug && !households.includes(`hh:${slug}`)) { households.push(`hh:${slug}`); via ??= handle; }
  }
  if (households.length) return { household: households[0], households, via };
  // The key's VERIFIED account (`oauth.mjs` puts the GitHub id it signed in
  // with on the key), on the ACCOUNT road alone: an id matches only by id, and
  // the login only an account row that carries no id (`accountMatches`).
  if (key?.ghId != null) {
    const { slug } = await houseOfVia(p, { ghId: key.ghId, ghLogin: named || null }, { via: [VIA.ACCOUNT] });
    if (slug) return { household: `hh:${slug}`, households: [`hh:${slug}`], via: `gh:${key.ghId}` };
  }
  // A label that IS a house key (a keys-file key that names its house) names
  // itself, on the slug roads only.
  if (named.startsWith("hh:")) {
    const { slug } = await houseOfVia(p, named, { via: [VIA.SLUG, VIA.FORMERLY] });
    if (slug) return { household: `hh:${slug}`, households: [`hh:${slug}`], via: named };
  }
  // NEVER THE BARE LABEL (POS-457, review of #438). The deriver reads a bare
  // string as a handle, a pin, a slug or a former slug, so a stranger whose
  // GitHub login is `starforge` (a visitor key: the login, no handles, its id)
  // would have been answered `hh:starforge` and read that house's drafts. A key
  // nothing above placed is its own first handle's `solo:`, or its account's
  // `gh:<id>`, or NO house at all (null: every read then sees only what is
  // public, and no write is scoped to anybody).
  const household = handles[0] ? `solo:${handles[0]}` : key?.ghId != null ? `gh:${key.ghId}` : null;
  return {
    household, households: household ? [household] : [], via: null,
    disclosure: handles.length
      ? `none of this key's handles (${handles.join(", ")}) is placed in a house, so it reads only what was filed under "${household}"`
      : household
        ? `this key carries no handles and its account (${household}) is in no house, so it reads only what was filed under that account`
        : `this key carries no handles and no verified account, so it is in no house: it reads only what is public`,
  };
}

/** The roads a HANDLE reaches its house by: listed as a resident, or pinned by id. Never as a slug. */
const HANDLE_ROADS = [VIA.RESIDENT, VIA.PIN];

export async function householdKeyForKey(p, key) {
  return (await keyHouseholdOf(p, key)).household;
}

/** `withHousehold` for a KEY: its first house declared, every house's spellings in the set. */
export async function withKeyHousehold(p, key, fn) {
  const { household, households = [] } = await keyHouseholdOf(p, key);
  return withHousehold(p, household, fn, { also: households.slice(1) });
}

/**
 * Run `fn` inside a transaction that has declared whose household is acting.
 *
 * `SET LOCAL` (here in its parameterized spelling, `set_config(..., true)`)
 * is scoped to the transaction and unset when it ends. THAT IS THE WHOLE POINT
 * AND IT IS ALSO THE TRAP: this runs on a POOL, so a setting that outlived its
 * transaction would still be set for whatever unrelated request borrowed the
 * connection next — one resident reading another household's drafts, with every
 * policy in 007 working exactly as written. Hence: a dedicated client, an
 * explicit BEGIN/COMMIT, rollback on the way out, and the connection released
 * in `finally`. Nothing in this file may reach `app.household` any other way.
 *
 * ── TWO SETTINGS NOW, AND THE SECOND IS THE HOUSE'S WHOLE HISTORY ───────────
 *
 * `app.household` is the ONE CURRENT spelling, unchanged: it is what the pen
 * writes on every new row and what `guard-reads.mjs § assertHouseholdDeclared`
 * names in its refusal.
 *
 * `app.household_keys` is the SPELLING SET — every name this house has ever
 * carried, comma-joined, the current one first — and it is what
 * `024_household_spellings.sql`'s four policies compare against. The store
 * never re-spells a row (three guards refuse it; see 022's retirement header),
 * so a house whose rows were written under `gh:<id>` reaches them by declaring
 * that spelling rather than by moving the rows to this one.
 *
 * RESOLVED ON THE POOL, BEFORE `connect()`. `sessionKeysVia` reads the registry
 * through the queryable it is handed, and running it on the dedicated client
 * after BEGIN would put the registry fold inside every household transaction in
 * the office. On the pool it is folded once per time-to-live
 * (`household-deriver.mjs § HOUSE_CACHE_TTL_MS`) and the transaction opens
 * holding an array.
 */
export async function withHousehold(p, household, fn, { also = [] } = {}) {
  // `also`: the other houses a key's handles stand in (keyHouseholdOf's
  // `households`). Their spelling sets join this one, after it.
  const keys = await sessionKeysVia(p, household);
  for (const h of also) for (const k of await sessionKeysVia(p, h)) if (!keys.includes(k)) keys.push(k);
  const client = await p.connect();
  // ── A STORE RESTART NEVER CRASHES THE OFFICE (POS-484) ──────────────────
  // `store-pool.mjs § onPenClient`'s rule, kept here for this client. pg emits a
  // session the server ended (a restart's fast shutdown, a crash, the idle
  // transaction timeout) as an 'error' event on the client, and while the client
  // is checked out nobody else listens, so an unheard 'error' is a crashed
  // office. And a client whose ROLLBACK failed may still be inside this
  // transaction, `app.household` set, so it is destroyed (`release(true)`),
  // never handed to the next caller (POS-370's rule).
  let discard = false;
  const heard = (e) => {
    discard = true;
    console.error(`[world2-claims] a household connection failed (${household}): ${String(e?.message ?? e).slice(0, 200)}`);
  };
  client.on?.("error", heard); // a test's stub client may be a plain object with query and release
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.household', $1, true)", [household]);
    await client.query("SELECT set_config('app.household_keys', $1, true)",
      [sessionKeyString(keys) ?? ""]);
    // `fn(client, keys)` — the second argument is the SAME array the policy is
    // comparing against, handed over so a door's own WHERE clause is belt to
    // the policy's braces rather than a second, narrower notion of this house.
    const out = await fn(client, keys);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch { discard = true; /* gone, or still inside the transaction */ }
    throw err;
  } finally {
    client.removeListener?.("error", heard);
    client.release(discard ? true : undefined);
  }
}

/**
 * ── THE DERIVER ANSWERS IT NOW (POS-160, the w40 ship) ──────────────────────
 *
 * This used to read `identities.household` — a projection of the WORLD repo's
 * copy of the town's pins, four hops from the fact, answering in whichever
 * spelling that copy happened to carry. So the store's rows recorded the same
 * house two ways depending on when the row was written: measured on the live
 * registry 2026-09-22, 173 of 190 handles wore `gh:<id>` and 17 wore
 * `hh:<slug>`, and two handles of ONE house could wear one of each.
 *
 * It now asks `household-deriver.mjs`, the office's one walk over the registry
 * that IS the record (`households` + `household_pins`, 019/020/021), and
 * answers `hh:<slug>` — the key the ship writes from its law date on.
 *
 * ── WHICH ROWS MOVE, AND WHICH DO NOT ───────────────────────────────────────
 *
 * Every NEW row this pen writes from the law date carries `hh:<slug>`. Rows
 * already in the store keep the spelling they were written with, and that is a
 * problem THIS FUNCTION CANNOT SOLVE, because 007's draft row policy was a
 * string equality (`household = current_setting('app.household', true)`): a
 * resident whose key re-spells stops seeing their own drafts.
 *
 * ── AND THE ROWS DO NOT MOVE. THE READ WIDENS. (RULING 4, PROVISIONAL) ──────
 *
 * `022_household_respell.sql` was going to re-spell them and is now RETIRED to
 * a header and `SELECT 1;`. The store refuses the rewrite by three separate
 * laws, each measured on the dev sandbox 2026-09-22: `acts_append_only`,
 * `claims_update_guard` (`NEW.household IS NOT DISTINCT FROM OLD.household` on
 * every lawful transition) and `marks_id_is_fixed`. A row's household spelling
 * is fixed for its life, which is what this module's own header has always said
 * about history.
 *
 * So a house declares EVERY SPELLING IT HAS EVER CARRIED and the policy
 * compares against the set: `household-deriver.mjs § houseKeysOf` builds it,
 * `§ sessionKeysFor` is what a session declares, `withHousehold` above puts it
 * on the connection as `app.household_keys`, and
 * `024_household_spellings.sql`'s four policies read it. There is no backfill
 * and no window to run one in — the INSTALL block is a policy migration that
 * changes no row.
 *
 * ── THE MEMO STILL ONLY REMEMBERS A YES ─────────────────────────────────────
 *
 * A `solo:` answer is NOT cached, exactly as before. It means "the registry has
 * never heard of this handle", which is a fact that changes the moment a join
 * lands — and a cached absence would keep a brand-new resident outside their
 * own house for the life of the process. A named house does not change under a
 * running request, so that one is remembered, for as long as the registry copy
 * it was drawn from (see the memo's note above).
 */
export async function householdKeyFor(p, handle) {
  if (!handle) return null;
  const copy = await houseRowsVia(p);
  let yes = householdKeys.get(copy);
  if (!yes) householdKeys.set(copy, (yes = new Map()));
  const hit = yes.get(handle);
  if (hit) return hit;
  const { slug } = await houseOfVia(p, handle);
  if (!slug) return `solo:${handle}`;
  const key = `hh:${slug}`;
  yes.set(handle, key);
  return key;
}

/**
 * THE HOUSE AN ACT IS FILED UNDER — the one answer for `acts.household` and
 * `claims.household` (POS-457), asked of the deriver in this order:
 *
 *   1. the ACTING HANDLE (`row.actor`): a resident's handle names its house;
 *   2. a human's hand (`human-of-<x>`, `households.mjs § humanHandHouse`): the
 *      house it was named after;
 *   3. the row's `household`, which is whatever the door put there.
 *
 * THE ORDER IS THE FIX. A door puts the KEY'S LABEL on `row.household` (the
 * GitHub login an OAuth key resolved to: the draft branch's name since 1.0,
 * and `pinnedLoginOf`'s answer for a placer), and a login is not a spelling
 * the deriver may read for an account pinned by id (`accountMatches`: a
 * recycled login must not reach the house). So asking it first filed every act
 * of a signed-in resident under `solo:<login>`: measured on the 10-08 dump,
 * 2,938 acts and 260 claims since the law date, against 859 and 16 under the
 * slug. Asked of the handle, the same rows name their house.
 *
 * THE ROADS ARE NARROW ON PURPOSE (review of #438). A handle reaches its house
 * as a resident or through its pin's id, never as a slug: `mari` is a resident
 * of starforge AND the slug of another house. A human's hand `human-of-<x>` was
 * minted from a slug when the house had one, so `hh:<x>` is asked first (the
 * slug roads), then `<x>` as a handle.
 *
 * A HOUSELESS ACTOR IS ITS OWN `solo:<handle>`. The row's `household` (the
 * key's login label) is never handed to the deriver as a bare string: it would
 * be read as a handle, a slug or a former slug, and a stranger whose login is
 * some house's name would file into that house. Only a row with no actor falls
 * back to its `household`, as before; one already carrying `solo:` is not
 * wrapped twice (the census found `solo:solo:martes` on a ride act).
 */
export async function actHouseholdFor(p, row) {
  const actor = row?.actor ? String(row.actor) : null;
  const hand = humanHandHouse(actor);
  const asks = hand
    ? [[`hh:${hand}`, [VIA.SLUG, VIA.FORMERLY]], [hand, HANDLE_ROADS]]
    : actor ? [[actor, HANDLE_ROADS]] : [];
  for (const [x, via] of asks) {
    const { slug } = await houseOfVia(p, x, { via });
    if (slug) return `hh:${slug}`;
  }
  if (actor) return `solo:${hand ?? actor}`;
  const named = /^solo:/.test(row?.household ?? "") ? row.household.slice("solo:".length) : row?.household;
  return householdKeyFor(p, named);
}

/** Whether this journal row is the candle's business at all. */
export function claimEligible(row, env = process.env) {
  return candleEnabled(env)
    && MARK_CLASSES.has(row.class)
    && ["leave-mark", "amend", "withdraw"].includes(row.action);
}

/** The household a claim row will be scoped to — resolved on the POOL, before
 *  any transaction opens, so `officeWrite` can declare it at BEGIN. */
export async function claimHouseholdFor(row, env = process.env) {
  const p = await pool(env);
  return actHouseholdFor(p, row);
}

/**
 * THE SPELLING SET THIS CONNECTION DECLARED — read back, never re-derived.
 *
 * `024_household_spellings.sql`'s four policies compare against
 * `app.household_keys`. A door's own WHERE clause must compare against THE SAME
 * ARRAY, so this asks the connection for the value the policy is reading rather
 * than resolving the house a second time: two resolvers is how the spellings
 * came apart in the first place (`world2-guards.mjs § scoped` says it in those
 * words), and here the two would be a draft the policy shows and the door hides.
 *
 * ── THE FALLBACK NARROWS, AND CANNOT WIDEN ──────────────────────────────────
 *
 * A client that does not answer `current_setting` — a scripted test client, or
 * a connection where nothing declared — falls back to `[household]`, which is
 * EXACTLY the single string these WHERE clauses compared before this ruling. So
 * the worst case of an unreadable session is yesterday's behaviour: a house
 * reaches only its current spelling. It can never reach a spelling that is not
 * its own, which is the only direction that would be a leak.
 */
export async function declaredKeys(client, household) {
  try {
    const { rows: [r] } = await client.query(
      "SELECT string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ',') AS keys");
    if (Array.isArray(r?.keys) && r.keys.length) return r.keys;
  } catch { /* a client with no session settings — see § THE FALLBACK NARROWS */ }
  return household == null ? [] : [household];
}

/**
 * THE WINDOW A CLAIM FILES INTO, read on the claim's own transaction after the
 * candle's lock (POS-404, postmark-office#349; world2/tools/candle-lock.mjs).
 *
 * Read with no lock, a door filing during a clearing saw the closing window as
 * open, waited on the clearing's row lock at its INSERT, and wrote into the
 * window after it closed: pending for good, on no docket, judged by no clearing.
 * The shared lock puts the door behind a running clearing and the clearing
 * behind a filing door, so the read below always answers with a window that
 * stays open until this transaction commits. Held to COMMIT, and taken BEFORE
 * any write on the claim, so the clearing never waits on a door that waits on it.
 *
 * A dark candle is MARKED on the error (`candleDark`), so a door can tell it
 * from a store it could not reach without reading the error's text (#756
 * review; error-text-census.test.mjs).
 */
export async function openWindowFor(client, dark) {
  await client.query(DOOR_SHARES_THE_CANDLE);
  const { rows: [win] } = await client.query(
    "SELECT id FROM windows WHERE status = 'open' ORDER BY id DESC LIMIT 1");
  if (!win) throw Object.assign(new Error(dark), { candleDark: true });
  return win;
}

/**
 * ONE ORDER FOR A MARK'S CLAIMS (POS-1798): every write that files, replaces, puts forward or takes back a claim on `id` holds this to its
 * COMMIT, so a change that asks "is this still what I read?" under it (world.mjs § journalLeaveMark) hears the truth until it has written.
 * Taken LAST: after the candle, a drop's lock and the stake's lock on the mark (mark-stake-lock.mjs § LOCK ORDER), whose key it is not,
 * because that one is held across a stake's landing in git.
 */
export const orderOnMark = (client, id) => client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mark-claims:${String(id)}`]);

/**
 * THE CANDLE HALF OF ONE ACT, ON ONE CLIENT — R1 of the pen-flip design
 * (2026-08-29): this used to be the body of a second queue on a second pool,
 * which is the two-pens disease reproduced inside Postgres (DESIGN §2 R1).
 * The caller (world2-pen's `penWrite` via world-journal; it was also the
 * since-deleted `shadowWrite`) holds the transaction and has already declared
 * `app.household`; every query here rides that client, so the act and its claim
 * commit or vanish TOGETHER.
 *
 * All the shadow-era semantics below are unchanged — only the plumbing moved.
 *
 * Called from `world-journal.mjs § appendJournal` and `appendActFlipped`, as
 * `penWrite`'s `claimFn`, with the same normalized row the act is filed from.
 *
 * -- THE STAKE IS THE BOUNDARY (Keemin's ruling, 2026-08-28) -----------------
 *
 * Submit is not a word. The town's own economy law already decided where the
 * private/public line falls -- "a commons mark PUBLISHES ONLY WITH ESCROW
 * BEHIND IT" (town#1990) -- so STAKING a mark IS submitting it, and this pen
 * reads the status straight off that law instead of off a flag:
 *
 *   leave-mark, unstaked            -> status 'draft'   (private compose space)
 *   leave-mark with stamps: n>0     -> status 'pending' (draft + stake, one act)
 *   a later world_stake on a draft  -> promoted to 'pending' (promoteDraftOnStake)
 *
 * `put_forward` is the DOOR's verdict, not the caller's word: the door owns the
 * ground check (commons needs >0; your own sovereign ground allows an explicit
 * 0) because the ground's lawful minimum is law, and law is readable
 * office-side and not from in here.
 *
 * THIS CHANGES WHAT THE DOCKET CONTAINS, deliberately and for every lane: an
 * unstaked commons mark never published in 1.0 either -- it sat invisible in a
 * household branch -- so a docket carrying it was 2.0 promising a hearing that
 * 1.0's economy would never have given it. Sibling lanes asserting on docket
 * counts (A/B parity, replay) will see the difference, and it is the fix rather
 * than drift.
 */
export async function claimTxFromJournal(client, row, seq, { household, actId = null, env = process.env } = {}) {
      const payload = row.payload == null ? {} : JSON.parse(row.payload);
      const win = await openWindowFor(client,
        "no open candle — the candle is dark; the next candle must be lit (its windows row bootstrapped) before the docket can take claims");
      await orderOnMark(client, row.object ?? `${payload.by ?? row.actor}/${payload.slug}`);

      // -- withdraw ---------------------------------------------------------
      //
      // TWO OUTCOMES, and which one happens is read off what the claim IS
      // rather than off a second verb. Withdrawing a PENDING claim is a
      // retraction: it has stood on the public docket, so the row stays and
      // says it ended. Withdrawing a DRAFT is a deletion, because nothing
      // outside the household ever saw it and nothing outside is owed an
      // account of its ending -- the one deletion this town performs, argued in
      // 007's header and enforced by claims_delete_own_draft + the delete guard.
      //
      // This is why the ruling needs no discard verb: withdraw already means
      // "let this go", and 1.0's own withdraw answer already branches the same
      // way ("the draft is gone — it never crossed, so there is nothing to
      // unpublish").
      if (row.action === "withdraw") {
        const slug = row.object; // the journal's object IS the <by>/<slug> id
        // `= ANY(keys)` — a draft composed under this house's OLD key is still
        // this house's draft, and a withdraw that missed it would fall through
        // to `retractPendingClaim`, find no pending row, and return rowCount 0
        // — which is a LAWFUL answer on this path, so the resident's draft
        // would simply not go away and nothing would say why.
        const dropped = await client.query(
          "DELETE FROM claims WHERE status = 'draft' AND slug = $1 AND claimant = $2 AND household = ANY($3)",
          [slug, row.actor, await declaredKeys(client, household)]);
        if (dropped.rowCount) { state.written += 1; return; }
        const rowCount = await retractPendingClaim(client,
          { windowId: win.id, slug, claimant: row.actor });
        // rowCount 0 is lawful: withdrawing a PUBLISHED mark has no pending
        // claim to retract. This act row IS its carrier: the crossing reads it
        // as an owed withdrawal (fold-delta.mjs § THE THIRD TERM, WLD-88), the
        // sweep takes the file out of canon, and the retire step retires the row.
        if (rowCount) state.written += 1;
        return;
      }

      // THE CLAIM'S FRAME is `claimFrameOf`'s (POS-625: the leave door's ground forecast lays the same claim on the walk before
      // it is filed). Its two reads are of `marks`, so asking them before the retraction below changes no answer.
      const { kind, slug, geometry, bbox, supersedes, parent, body, stamps, put_forward, rest } = await claimFrameOf(client, { action: row.action, actor: row.actor, payload });
      const status = put_forward === true ? "pending" : "draft";

      // ONE PENDING CLAIM PER MARK PER WINDOW (POS-241 phase 1, ruling 1,
      // 2026-09-26: "a second amend in one window replaces the first"). A claim
      // going pending retracts the author's earlier pending claim on the same
      // mark in this window, reason `replaced`, so no in-window chain ever forms.
      // The chain was the 212 failure: the head superseded the prior PENDING
      // claim, step 1 compared that to the standing mark's id, and neither
      // applied. A private draft replaces nothing: it is not on the docket yet.
      if (status === "pending") await retractReplaced(client, { windowId: win.id, slug, claimant: row.actor });

      // THE DEFERRED ACT rides on the draft it belongs to (world-journal.mjs
      // § appendJournal, THE DEFERRAL). A draft is not a public deed, so nothing was mirrored;
      // the row is carried here, in the claim's own `data`, and mirrored the
      // moment a stake makes it public. Carried in the DATABASE rather than in
      // process memory on purpose: a draft composed before a restart and staked
      // after it must still be able to become an act.
      // ── `_act_id` · THE IDENTITY `_journal_seq` NEVER WAS (2026-09-04) ────
      //
      // The closure falsifier pairs an act to its claim, and it paired on
      // `_journal_seq` — a column 001_tables.sql already warns about in its own
      // comment ("the journal truncates at each drain, so (journal_seq, at)
      // pairs a row only within its window") and which this store has now had
      // to un-learn three times. The mark lane's flip retires it outright: a
      // FLIPPED act carries `journal_seq` NULL by design, so a check pairing on
      // it would have gone red on every act the moment W2_PEN named this lane —
      // the lane's own GO criterion failing for a reason that has nothing to do
      // with the lane.
      //
      // `acts.id` is the identity that was always missing. It is the act's
      // primary key, it exists in both eras, and it is handed to this function
      // by whichever pen holds the transaction. `_journal_seq` stays beside it,
      // unused for pairing, because the shadow era's own tools still read it
      // and dropping a written field is a separate change from ceasing to
      // depend on it.
      //
      // NULL for a private draft, and lawfully so: a draft has no deed yet. The
      // act it is holding arrives at the stake, and `promoteDraftOnStake`
      // stamps this field in the same statement that releases it.
      const data = JSON.stringify({
        ...rest, _journal_seq: seq, ...(actId == null ? {} : { _act_id: String(actId) }),
        ...(status === "draft" ? { _deferred_act: { ...row, _seq: seq } } : {}),
      });

      // -- the stake crossing the boundary, in ONE act ------------------------
      //
      // If this act's author already holds a private draft of this slug, the act
      // does not create a second claim -- it rewrites the one they composed.
      // Composing again while unstaked keeps it a draft; composing WITH a stake
      // is the same motion as submitting, and the row goes pending.
      //
      // The row keeps its uuid either way, so a resident watching their draft's
      // id is looking at the same claim afterwards. window_id and submitted_at
      // move only when it goes pending: a draft rides no candle, and takes the
      // one burning at the moment it is put forward.
      // The rewritten `data` above simply does not carry `_deferred_act` when
      // the row goes pending, so the promotion DROPS it in the same statement.
      // Dropped rather than mirrored, and the difference matters: this act is
      // itself public (world-journal already mirrored it, because put_forward
      // made it so), and mirroring the earlier private compose as well would
      // put TWO acts behind one claim — which is exactly what the closure
      // falsifier exists to catch. The compose was superseded by this
      // declaration; only the declaration is a deed.
      const promoted = await client.query(
        `UPDATE claims SET status = $12, class = $2, body = $3, geometry = $4, bbox = $5,
                stake = $6, supersedes = $7, data = $8, slug = $9, parent = $13,
                window_id = CASE WHEN $12 = 'pending' THEN $1 ELSE window_id END,
                submitted_at = CASE WHEN $12 = 'pending' THEN now() ELSE submitted_at END
          WHERE status = 'draft' AND claimant = $10 AND slug = $9 AND household = ANY($11)
          RETURNING id`,
        // $11 is the SPELLING SET, not the one key — a draft composed under this
        // house's old key is the same draft, and this UPDATE is the SUBMIT. A
        // narrow filter here would show the author a draft through 024's policy
        // and then refuse to put it forward, with the fall-through below writing
        // a SECOND claim for the same slug instead.
        //
        // The row's own `household` is UNTOUCHED by this statement, which is not
        // an oversight: 007's `claims_update_guard` requires `NEW.household IS
        // NOT DISTINCT FROM OLD.household` on the draft -> pending transition,
        // so the submitted claim keeps the spelling it was composed under. That
        // is the whole of RULING 4 in one statement — the read widens, the row
        // never moves.
        [win.id, kind, body ?? null, JSON.stringify(geometry), bbox, stamps ?? 0,
         supersedes, data, slug, row.actor, await declaredKeys(client, household), status, parent]);
      if (promoted.rowCount) {
        state.written += 1;
        if (status === "pending") state.submitted += 1;
        return;
      }

      // INSIDE the household transaction even for a plain pending insert, and
      // the policy is what taught this: `claims_insert`'s WITH CHECK refuses a
      // draft row whose household is not the one this transaction declared, so
      // an insert outside the declared transaction cannot plant a draft AT ALL.
      // It failed exactly that way on the first live run — which is 007
      // working, not 007 in the way: you may not create a private thing
      // without saying whose it is. Pending rows would pass either way; one
      // path is fewer.
      await client.query(
        `INSERT INTO claims (window_id, class, claimant, household, body, geometry, bbox, stake, supersedes, data, slug, status, parent)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [win.id, kind, row.actor, household, body ?? null,
         JSON.stringify(geometry), bbox, stamps ?? 0, supersedes, data, slug, status, parent]);
      state.written += 1;
}

/**
 * THE CLAIM A MARK-CLASS DECLARATION FILES, framed as the docket will hold it: its kind, `<by>/<slug>` identity, stored geometry
 * and box, the standing mark an amend continues (`supersedes`) and the continuation edge (`parent`). ONE FRAME, two readers
 * (POS-625): `claimTxFromJournal` files it, and `candidateGroundClass` lays it on the settlement's walk before it is filed, so the
 * leave door's ground forecast judges the claim the pen will write and not a second spelling of it. `q` is a client (`.query`);
 * it reads `marks` only. `rest` is the payload less the fields the row holds in columns, the claim's `data` before the pen's own keys.
 */
export async function claimFrameOf(q, { action, actor, payload }) {
      const kind = payload.kind ?? "sited";
      const placed = payload.at && payload.extent;
      const slug = `${payload.by ?? actor}/${payload.slug}`;
      const { slug: _s, at: sentAt, extent: sentExtent, points, body, stamps, put_forward, ...rest } = payload;
      // POS-322: a sited ring's box IS its at/extent (ring-box.mjs § ringBox), so
      // the stored geometry and the `bbox` column below cannot disagree with the
      // ring. The door has already derived it; this holds the store to the same
      // arithmetic for any row that reaches the pen another way. A claim that
      // already agrees within the lint's 0.5 m keeps its numbers byte for byte.
      // Every placed mark but a parcel (whose box is the town's dial) is sited, in either form: `kind: thing` included.
      const derive = placed && points && payload.kind !== "parcel" && ringOf(points) && !ringAgrees({ at: sentAt, extent: sentExtent }, points);
      const { at, extent } = derive ? ringBox(points) : { at: sentAt, extent: sentExtent };
      const geometry = placed ? { slug, at, extent, ...(points ? { points } : {}) } : { slug };
      const bbox = placed ? boxOf(at, extent) : null;

      // amend → the standing mark it continues, directly. No pending prior is
      // left to name: the pen retracts it before it files (§ claimTxFromJournal).
      let supersedes = null;
      if (action === "amend") {
        // THE STANDING MARK IS WHAT IT AMENDS
        // (2026-09-14, #2806). This used to leave `supersedes` null with the note
        // "amending a published mark: no in-window chain, fresh claim", and the
        // clearing's step 1 read that null as a duplicate — "a standing mark
        // already carries this slug" — refusing every live amendment of a
        // published mark while 1.0 canon published it (keith/the-garage, journal
        // seq 1509, refused at the candle, published at the 09-11 05:45Z sweep).
        // 001_tables.sql says what was meant: "a slug amended at a later window
        // gets a new locked claim whose `supersedes` points back at this id" —
        // the same row the clearing reads (`FROM marks WHERE slug … standing`).
        // The replay path always set it; the live drain now does too.
        const { rows: [standing] } = await q.query(
          "SELECT id::text FROM marks WHERE slug = $1 AND status = 'standing' LIMIT 1", [slug]);
        supersedes = standing?.id ?? null; // a fresh slug amends nothing: null, as before
      }

      // THE CONTINUATION EDGE, ON THE ROW (POS-446, 2026-10-08). A predicate or
      // a naming mark IS its parent continued (004_marks_data.sql: "claims.parent
      // ... resolved to marks.parent at materialization"), and the clearing copies
      // `claims.parent` and nothing else. This pen wrote the parent only into
      // `data.parent_id`, so every door-made naming claim since window 162 locked
      // with `parent` NULL and materialized a mark with no continuation edge:
      // quill-stem/the-fitting-room stands in the store with no parent while its
      // file is filed under neth/little-free-library. The edge is set HERE, from
      // the payload's own word, so the claim row is right when it is written —
      // not repaired by a second resolver downstream. Only a STANDING parent is
      // named: a parent that is itself still a claim may yet be refused, and a
      // claim pointing at it would break the clearing's foreign key. That case
      // stays NULL, as it always was.
      let parent = null;
      if ((kind === "predicated" || kind === "naming") && typeof payload.parent_id === "string" && payload.parent_id) {
        const { rows: [ground] } = await q.query(
          "SELECT id::text FROM marks WHERE slug = $1 AND status = 'standing' LIMIT 1", [payload.parent_id]);
        parent = ground?.id ?? null;
      }
      return { kind, slug, geometry, bbox, supersedes, parent, body, stamps, put_forward, rest };
}

// ── `submitClaimFromJournal` IS GONE (2026-09-04, the mark lane's flip) ──────
//
// It was the standalone shadow entry for a private draft: a claim with no acts
// row, on THIS module's own `state.queue` and its own pool. R1's header said
// the two-queue disease "ends here: both eras' Postgres writes route through
// `officeWrite`" — and it did not end for this one arm, because routing through
// the same FUNCTION is not the same as riding the same QUEUE. Two serialized
// queues with nothing between them are still two orderings.
//
// The cost was measured, not theorised: an unstaked compose and its own
// withdrawal rode different queues, so the withdrawal's DELETE ran 113 ms ahead
// of the INSERT it was meant to remove — five fresh stores, five times — and the
// resident's withdrawn draft kept its docket row with the slug still taken
// (jetto-b1-guards-report 2026-09-03 § Finding 1).
//
// The private arm then rode `shadowWrite(row, seq, { act: false, … })` in both
// eras. That function is since deleted (G1 / POS-156); the arm is now
// `penWrite(row, { act: false, … })`, called from src/world-journal.mjs §
// appendJournal (its "THE PRIVATE ARM RIDES THIS PEN" note) and
// appendActFlipped. It keeps the privacy law's shape — nothing about a private
// compose touches `acts` — while putting a compose and its withdrawal in one
// order.
//
// DELETED RATHER THAN LEFT UNCALLED, deliberately. A second queue standing
// beside a unified one, exported and callerless, is the next author's readiest
// mistake; this file's own history is the argument (one column, three
// spellings). `state.queue` survives it because `claimTxFromJournal` still
// counts through this module's `state`, so `docketStatus()`/`docketSettled()`
// keep answering about the docket exactly as before.

/**
 * A PENDING CLAIM, TAKEN BACK OFF THE DOCKET. One retraction, two callers.
 *
 * `pending -> retracted` is one of the four transitions `claims_update_guard`
 * permits an office pen (007_private_drafts.sql § the transition guard), and
 * gold §1's reason is in the guard's own comment: "retraction is free until
 * close". A retracted row STAYS — 007's delete guard forbids removing a row the
 * public docket has carried — so the crossing's own account keeps it, under
 * `sixCount.retracted_before_close` (clearing-job.mjs § 6).
 *
 * ── WHY THIS IS A FUNCTION AND NOT TWO STATEMENTS ──────────────────────────
 *
 * Its callers ask for the same thing from opposite ends. `claimTxFromJournal`
 * retracts because a resident withdrew a claim that had stood publicly; the
 * stake door (world-stake.mjs § A STAKE THAT HOLDS NOTHING IS NEVER FILED)
 * retracts a promotion it made moments earlier and is about to refuse. Two
 * statements would be two notions of what retraction writes, and the second one
 * written would be the one that forgot `decided_at` — which is the column the
 * candle's own tally reads nothing of but every receipt beside it does.
 *
 * KEYED ON (window, slug, claimant) rather than on the claim's id, because that
 * is the key the withdraw arm has in hand: it is holding a journal row, not a
 * row id. The stake door has both and passes these three.
 *
 * `q` is a CLIENT when the caller holds a transaction (the withdraw arm rides
 * the pen's own), and null when it does not (the stake door, which has already
 * committed its promotion). The row policy takes no household declaration for
 * this write — `claims_update_office` is `USING (status <> 'draft' OR …)` and a
 * pending row satisfies the first arm — so the pool is a lawful place to run it.
 */
export async function retractPendingClaim(q, { windowId, slug, claimant, env = process.env } = {}) {
  const client = q ?? await pool(env);
  const { rowCount } = await client.query(
    `UPDATE claims SET status = 'retracted', decided_at = now()
     WHERE window_id = $1 AND status = 'pending' AND geometry->>'slug' = $2 AND claimant = $3`,
    [windowId, slug, claimant]);
  return rowCount;
}

/**
 * THE NEWER PENDING CLAIM REPLACES THE OLDER (POS-241 phase 1, ruling 1).
 *
 * Retracts the author's pending claims on `slug` in `windowId`, except `except`,
 * with the reason on the row. A retraction is the one transition an office pen
 * may make on a pending claim (007 § the transition guard: "pending ->
 * retracted, fields untouched"), and `refusal_check` is not one of the fields it
 * guards, so the reason is lawful without a migration. The row stays, as every
 * retraction's does: the public docket carried it.
 *
 * Two callers, one rule: a claim filed pending (`claimTxFromJournal`), and a
 * draft put forward by a stake (`promoteDraftOnStake`). Either way the newest
 * declaration on the docket is the one the clearing rules on.
 */
export const REPLACED_CHECK = "replaced: a later claim on this mark in the same candle replaces this one";

export async function retractReplaced(client, { windowId, slug, claimant, except = null }) {
  const { rows } = await client.query(
    `UPDATE claims SET status = 'retracted', decided_at = now(), refusal_check = $4
      WHERE window_id = $1 AND status = 'pending' AND geometry->>'slug' = $2 AND claimant = $3
        AND ($5::uuid IS NULL OR id <> $5::uuid)
      RETURNING id::text`,
    [windowId, slug, claimant, REPLACED_CHECK, except]);
  return rows.map((r) => r.id);
}

/**
 * A later `world_stake` on a draft: the boundary act, arriving on its own.
 *
 * The ruling's plainest case -- you composed something, slept on it, and now
 * you back it. Staking is submitting, so this is the whole of what the stake
 * door has to do about the docket.
 *
 * ONE STATEMENT DOES THE PROMOTION AND THE STRIP, and that shape was taught by
 * the transition guard rather than chosen: a second `UPDATE ... SET data = data
 * - '_deferred_act'` on the now-PENDING row is not one of the four transitions
 * 007 permits, so it raised — after the promotion had already committed and the
 * act had already been mirrored. The guard was right and the code was wrong.
 * Reading the held act BEFORE the update and stripping it IN the update leaves
 * nothing for a second write to do.
 *
 * THE MIRROR RUNS INSIDE THE TRANSACTION NOW (R1, ruled and rebuilt
 * 2026-08-29). The old shape — `mirrorAct` after the COMMIT, on its own pool
 * and queue — was correct for two independent pens and became the design's
 * named atomicity hole F3: a promotion that commits and then fails to mirror
 * leaves a PENDING CLAIM WITH NO DEED on the public docket. The old deadlock
 * argument dissolved with the plumbing: `insertAct` takes THIS transaction's
 * own client, so there is no second pool to wait on. The act and the
 * promotion now commit together or not at all.
 *
 * THE ACT IS DATED AT THE PUTTING-FORWARD, not at the composing. The world
 * witnessed a resident put this mark forward; it did not witness them thinking
 * about it. Back-dating would also aim the row at a window the notary may have
 * frozen already — an append-only archive refusing a late arrival, which is the
 * repo catching the office rewriting history, correctly, over something that
 * would have been our own doing.
 *
 * ── WHY THE ROW DOES NOT SAY WHAT IT HOLDS (ruled 2026-09-12) ─────────────
 *
 * `stake` is the number ASKED. It has to be: this statement runs BEFORE the
 * stamp ledger, by the order the stake door's own comment argues for. So a
 * claim whose escrow move applied less than it asked carries a `stake` figure
 * that reads exactly like a backed claim — which is #2686, nine hours of
 * `stake: 1` behind a mark holding zero.
 *
 * The obvious repair was a second number on this row. It is NOT taken, and the
 * reason is worth the paragraph. Writing what the ledger moved would need a
 * write AFTER the ledger, onto a row that has already gone pending, and
 * `claims_update_guard` permits an office pen four transitions of which
 * `pending -> pending` is not one. The guard stays as it is (Keemin, 09-12): no
 * fifth transition, no migration.
 *
 * So the docket DERIVES it instead. `escrow_projection` (014) already holds the
 * open position per (mark, holder) as-of a town sha, and the candle's own gate
 * already reads it — `escrowPresenceAt` in world2/tools/escrow-presence.mjs.
 * world2-serve.mjs § THE DOCKET ROW asks that same reader, so the docket and
 * the gate it forecasts cannot disagree, no claim is ever rewritten, and a later
 * unstake shows up on the next read rather than leaving a stale snapshot behind.
 *
 * Returns { promoted, claim, window }. `promoted: false` is the ordinary answer
 * for a stake on an already-public mark, and never an error. `window` is the
 * candle the claim joined, which is the key its retraction is written against.
 */
export async function promoteDraftOnStake({ actor, householdName, key = null, slug, stamps = 0, guard = null }, env = process.env) {
  if (!candleEnabled(env)) return { promoted: false, claim: null, window: null };
  const p = await pool(env);
  // THE STAKER'S HOUSE, from the staker's KEY (POS-457): its handles, then its
  // verified account, never a login label another house holds. The label alone
  // answered `solo:<login>`, whose session cannot see a draft the pen filed
  // under the slug, so the stake answered `promoted: false` on its own house's
  // draft. It is the staker's house and not the author's on purpose: the row
  // policy is what keeps a stranger's stake off a house's private draft.
  const staker = key ? await keyHouseholdOf(p, key) : null;
  const household = staker ? staker.household : await householdKeyFor(p, householdName ?? actor);
  const also = staker?.households?.slice(1) ?? [];

  let windowId = null;
  const out = await withHousehold(p, household, async (c, keys) => {
    // The window, read INSIDE the transaction after the candle's lock (POS-404,
    // § openWindowFor). It was read on the pool before the transaction opened,
    // and a draft composed in the window it is put forward in moves no
    // window_id, so nothing waited: a stake during a clearing promoted the draft
    // into the window the clearing was closing, after its pending list was read.
    const win = await openWindowFor(c, "no open candle — the candle is dark; the stake cannot put this mark forward");
    windowId = win.id;
    // `guard` (WLD-27 A): the stake door's question that must hold in THIS
    // transaction — a dropped unit that has left is never put forward
    // (mark-stake-lock.mjs § stakeGuard). Its refusal rolls the promotion back.
    if (guard) await guard(c);
    await orderOnMark(c, slug);
    // The spelling set, for `readDraftClaims`' reason: a stake on a draft the
    // house composed under its old key must find that draft, or the stake is
    // read as a stake on an already-public mark and the draft never goes
    // forward — `promoted: false`, which is a lawful answer on this path.
    const { rows: [draft] } = await c.query(
      `SELECT id, data->'_deferred_act' AS held FROM claims
        WHERE status = 'draft' AND claimant = $1 AND slug = $2 AND household = ANY($3)`,
      [actor, slug, keys]);
    if (!draft) return null;
    // Put forward, it replaces the author's earlier pending claim on this mark
    // (ruling 1): the same rule the filing arm keeps.
    await retractReplaced(c, { windowId: win.id, slug, claimant: actor, except: draft.id });
    // The released deferred act, in the SAME transaction (F3 closed): dated at
    // the putting-forward exactly as before — the world witnessed the resident
    // put it forward, not think about it — and journal_seq carried from the
    // compose so the parity falsifier's released-late arm keeps its key.
    //
    // IT RUNS BEFORE THE PROMOTION NOW, and the reordering is the whole reason
    // it can be one statement. The claim must come out of this transaction
    // carrying `_act_id` (§ the identity `_journal_seq` never was), and the act
    // has no id until it is inserted — so a promotion that updated first would
    // need a SECOND write to stamp it. This file already paid for that once:
    // "a second `UPDATE ... SET data = data - '_deferred_act'` on the
    // now-PENDING row is not one of the four transitions 007 permits, so it
    // raised — after the promotion had already committed." Insert, then promote
    // and stamp in one statement, and there is nothing left for a second write
    // to do.
    // ── A DRAFT THAT OUTLIVED ITS WINDOW IS A LATE ARRIVAL, NOT A REFUSAL ──
    //
    // (postmark#2722, hotfix w38.) The act being released here carries the
    // crossing the draft was COMPOSED in, and a resident may sleep on a draft
    // for as long as they like. Once that window closes and is certified, the
    // pen's late-crossing guard refused the insert — correctly, on its own
    // terms — this whole transaction rolled back, and the stake door's catch
    // logged and let the LEDGER run anyway. The books said ✦1 staked and every
    // mark surface said a zero-backed draft. Sophia hit it twice at 18:24:29Z
    // and 18:25:24Z on 2026-09-12 (a draft from crossing 183 against open
    // window 185); Deva's 03:35Z 09-13 stake hit the same line at 184/186.
    //
    // The remedy is the one the guard's own message names: a late arrival files
    // into the window it ARRIVES in, keeping its original crossing on the
    // payload as `late_from_crossing`. Nothing is rewritten in certified
    // history, and the deed lands in the window the resident actually put the
    // mark forward in — which is the truthful place for it, because putting
    // forward is what this act IS.
    //
    // THE CLAIM ROW NEEDS NO SUCH REMEDY, and that is worth saying so nobody
    // adds one: 007's own `claims_update_guard` spells the SUBMIT transition
    // "draft -> pending ... window_id and submitted_at move with it: a draft
    // rides no candle, and it takes the one burning at the moment it is put
    // forward." The UPDATE below already moves the row into the open window in
    // place, keeping its uuid, which is exactly what that rule asks for. Only
    // the deed was ever stuck.
    let releasedActId = null;
    let lateFrom = null;
    if (draft.held) {
      const { insertAct, crossingIsLate, LATE_ARRIVAL_PUT_FORWARD } = await import("./world2-pen.mjs");
      const { _seq, ...actRow } = draft.held;
      // Asked BEFORE the insert and through the pen's own predicate, so what
      // the resident is told and what the pen did are one fact, not two.
      if (crossingIsLate(actRow.crossing)) lateFrom = Number(actRow.crossing);
      releasedActId = await insertAct(c, { ...actRow, written_at: new Date().toISOString() }, _seq ?? null,
        { lateArrival: LATE_ARRIVAL_PUT_FORWARD });
    }
    // A draft composed while its mark was out of the World names no standing mark. If the author's own mark of this name stands
    // now (a late stamp brought it back, POS-1776), the draft put forward is a change to it, not a second mark under one name.
    await c.query(
      `UPDATE claims SET status = 'pending', window_id = $1, submitted_at = now(),
              stake = GREATEST(stake, $2),
              supersedes = COALESCE(supersedes, (SELECT m.id FROM marks m WHERE m.slug = claims.slug AND m.owner = claims.claimant AND m.status = 'standing')),
              data = (jsonb_build_object('_place_from', jsonb_build_object('draft', data->'date')) || (data - '_deferred_act'))
                     || CASE WHEN $4::text IS NULL THEN '{}'::jsonb
                             ELSE jsonb_build_object('_act_id', $4::text) END
        WHERE id = $3`,
      [win.id, Number(stamps) || 0, draft.id, releasedActId == null ? null : String(releasedActId)]);
    return { ...draft, lateFrom, actId: releasedActId };
  }, { also });
  if (!out) return { promoted: false, claim: null, window: windowId, late_from: null };
  state.submitted += 1;
  // `late_from` — the crossing the draft was composed in, present ONLY when the
  // pen restamped the released deed into this window. The door says it in
  // words; a null here means the ordinary same-window promotion.
  // `released` — the draft's own act as it was let go (its id, its action and the declaration it carries), for the one caller that may have
  // to file that declaration again as the draft it was (world-stake.mjs § AN EVENT OFFER'S DRAFT); null for a draft that held none.
  const released = out.held ? { act: out.actId, action: out.held.action ?? null, declaration: typeof out.held.payload === "string" ? JSON.parse(out.held.payload) : out.held.payload ?? null } : null;
  return { promoted: true, claim: out.id, window: windowId, late_from: out.lateFrom ?? null, released };
}

/**
 * HOW THIS CLAIM WILL STAND, BY THE CANDLE'S OWN WALK (POS-674).
 *
 * The stake door told a ✦0 staker "it stands on your own household's ground"
 * whenever the promotion above went through, and the promotion asks nothing
 * about ground: the candle was the only judge, a crossing later (a plain sited
 * mark on open ground, claim 56688387, refused `escrow-absent` in window 260). This is the question the candle asks at 5.5, asked here first: the
 * author's claim on `slug` (their draft, or the row this act's promotion just
 * filed in the open window) laid on the world with the open window's other
 * pending claims, and walked prospectively (prospective-standing.mjs, the same
 * composition, over `standing.mjs § markStanding`). No ground clause of its own.
 *
 * Returns `{ known: true, tier, ground }`, where `ground` is the sweep's row
 * class (`rowClassOf`: `commons` needs escrow, anything else does not), or
 * `{ known: false, why }`. It is a FORECAST, and says less than the candle can:
 * it does not see what the clearing refuses before 5.5 or what the carry moves,
 * so a parcel pending in this window counts as ground here and is judged there.
 * Read-only; it takes no lock.
 */
export async function claimGroundClass({ actor, householdName, key = null, slug }, env = process.env) {
  if (!candleEnabled(env)) return { known: false, why: "the candle is dark, so the store cannot walk its ground" };
  const p = await pool(env);
  // The staker's house, read exactly as `promoteDraftOnStake` reads it, so the
  // judge sees the draft the promotion will put forward.
  const staker = key ? await keyHouseholdOf(p, key) : null;
  const household = staker ? staker.household : await householdKeyFor(p, householdName ?? actor);
  const also = staker?.households?.slice(1) ?? [];
  return withHousehold(p, household, async (c, keys) => {
    const { rows: [win] } = await c.query("SELECT id FROM windows WHERE status = 'open' ORDER BY id DESC LIMIT 1");
    const { rows: [own] } = await c.query(
      `SELECT * FROM claims
        WHERE claimant = $1 AND slug = $2 AND household = ANY($3)
          AND (status = 'draft' OR (status = 'pending' AND window_id = $4))
        ORDER BY (status = 'draft') DESC, submitted_at DESC NULLS LAST LIMIT 1`,
      [actor, slug, keys, win?.id ?? null]);
    if (!own) return { known: false, why: `no draft or open claim of ${actor}'s on "${slug}" to judge` };
    return walkClaimGround(c, { actor, slug, own, win });
  }, { also });
}

/**
 * HOW A LEAVE-MARK WILL STAND, ASKED BEFORE IT IS FILED (POS-625; Darko 2026-11-13, "Yes, go with rec", and 2026-12-22, "Yes one
 * rule for all please"). `claimGroundClass` above judges a claim that is already a row, which a first leave is not. This judges the
 * declaration the leave door is about to file: `claimFrameOf` frames it exactly as the pen will write it (its `<by>/<slug>`, class,
 * stored geometry, continuation edge, and the standing mark an amend continues), and it is laid on the world with the open window's
 * other pending claims and walked by the same composition (§ walkClaimGround), so the door, the stake door and the candle's 5.5 ask
 * one walk. `actor` is the claimant the pen will file it under (the journal row's actor, the act's `by`).
 *
 * The same answer shape, and the same limits: a FORECAST of 5.5, never a promise of the clearing. It reads the inputs 5.5 reads (the
 * standing rows, the window's claims, the class layer and each ground's authored consent map), so a welcome spoken or left by a
 * transfer (POS-1316), which the step-7 recompute and the sealed settlement read and an amendment reopens, is not one of them.
 * `{ known: false, why }` when the store cannot be asked (the candle dark, no house); a read that fails THROWS, and the caller says
 * "could not tell". Read-only; it takes no lock.
 */
export async function candidateGroundClass({ actor, action, payload }, env = process.env) {
  if (!state.walkPool && !candleEnabled(env)) return { known: false, why: "the candle is dark, so the store cannot walk its ground" };
  const p = state.walkPool ?? await pool(env);
  const household = await householdKeyFor(p, actor);
  if (!household) return { known: false, why: "no author to judge the ground for" };
  return withHousehold(p, household, async (c) => {
    const { rows: [win] } = await c.query("SELECT id FROM windows WHERE status = 'open' ORDER BY id DESC LIMIT 1");
    const frame = await claimFrameOf(c, { action, actor, payload });
    const own = { id: null, slug: frame.slug, class: frame.kind, claimant: actor, geometry: frame.geometry, parent: frame.parent,
      supersedes: frame.supersedes, data: frame.rest };
    return walkClaimGround(c, { actor, slug: frame.slug, own, win });
  });
}

/**
 * THE ONE WALK BOTH JUDGES ASK (POS-674, POS-625): `own` (a claim row, or a framed candidate with no id yet) laid on the world with the
 * open window's other pending claims, and walked prospectively (prospective-standing.mjs, the composition the candle's 5.5 makes, over
 * `standing.mjs § markStanding`). Returns `{ known: true, tier, ground }`, `ground` the sweep's row class (`rowClassOf`), or
 * `{ known: false, why }` when the walk gave no answer. `c` is the caller's client, inside its household transaction.
 */
async function walkClaimGround(c, { actor, slug, own, win }) {
  const { candidateRowOf, prospectiveTiers } = await import("../world2/tools/prospective-standing.mjs");
  const { classLayerVia } = await import("../world2/tools/standing.mjs");
  const { rowClassOf } = await import("../world2/tools/escrow-presence.mjs");
  const q = (sql, params) => c.query(sql, params);
  // The author's earlier pending claim on this mark is replaced by this one
  // (`retractReplaced`), so it is not laid beside it.
  const { rows: laid } = win
    ? await c.query(
      `SELECT * FROM claims WHERE window_id = $1 AND status = 'pending' AND ($2::uuid IS NULL OR id <> $2::uuid) AND NOT (claimant = $3 AND slug = $4)`,
      [win.id, own.id ?? null, actor, slug])
    : { rows: [] };
  // The standing row a claim continues, by the clearing's step-1 test: a slug
  // that stands is continued only by a claim that supersedes that row; any
  // other claim on it is refused there as a duplicate, and is not laid.
  const standingOf = async (cl) => {
    const { rows: [row] } = await c.query("SELECT id::text FROM marks WHERE slug = $1 AND status = 'standing'", [cl.slug]);
    return row ?? null;
  };
  const candidates = [];
  for (const cl of laid) {
    const row = await standingOf(cl);
    if (row && String(cl.supersedes ?? "") !== row.id) continue;
    // A claimant the roll does not name is refused at 5.4 and lays no ground.
    try { candidates.push(await candidateRowOf(q, cl, { continues: row })); } catch { /* not laid */ }
  }
  const row = await standingOf(own);
  // A candidate not yet filed has no row id: it stands under the row it continues, else under a name no uuid can be.
  const laidOwn = own.id == null ? { ...own, id: `candidate:${slug}` } : own;
  candidates.push(await candidateRowOf(q, laidOwn, { continues: row && String(own.supersedes ?? "") === row.id ? row : null }));
  const tiers = await prospectiveTiers(q, { candidates, only: new Set([slug]), classes: await classLayerVia(q) });
  const tier = tiers.get(slug) ?? null;
  if (tier == null) return { known: false, why: `the walk gave "${slug}" no answer` };
  return { known: true, tier, ground: rowClassOf(tier) };
}

/**
 * Whether the store still stands this mark — the one question `world_stake`
 * cannot answer from the sketchbook.
 *
 * WHY IT EXISTS. `markExists` (world-stake.mjs § the door's own gate) accepts a
 * mark it finds in the CALLER'S OWN SKETCHBOOK, which is exactly where the
 * 2026-09-16 move puts a returned mark. So after the crossing the 404 gate waves
 * a retired mark through, and a stake of ✦1 or more would take the stamps into
 * escrow against something the town no longer sees.
 *
 * A slug can carry both a retired row and a standing one (a mark returned and
 * then re-claimed), and the STANDING row is the answer in that case — the mark
 * stands, whatever also happened to it once. Hence the ordering rather than a
 * LIMIT 1 over an arbitrary row.
 */
export async function markStandingStatus({ slug }, env = process.env) {
  if (!candleEnabled(env)) return { known: false };
  const p = await pool(env);
  // `docket_window` (postmark#3139): the OPEN window a pending claim on this
  // slug rides, or null. A mark put forward again sits pending there while its
  // `marks` row still says retired, and that pair means "put forward", not
  // "returned to your drafts". Asked in the SAME statement, so the stake door
  // gains no query. `claims_read` shows every non-draft row to any reader
  // (007/024), so the pool sees the public docket without a household.
  // `owner` and `standing_children` (POS-2054): the withdraw door's question for a mark the settlement keeps waiting
  // (world.mjs § journalWithdraw) — does it stand in its owner's name, and does anything standing hang on it.
  // `own_settlement_printed` (POS-2054, the lead's FIX): has a printout been recorded for the window that locked it, or for
  // a later one? Until then its own settlement's docket still holds it (fold-delta.mjs § THE DOCKET WINS ITS OWN CROSSING:
  // the docket is `marks WHERE locked_window = w`), so that settlement prints it whatever is filed now; it is not waiting yet.
  const { rows } = await p.query(
    `SELECT m.status, m.retired_window, m.owner, m.locked_window,
            (SELECT count(*)::int FROM marks k WHERE k.status = 'standing' AND k.slug <> m.slug
               AND (k.parent = m.id OR k.data->>'parent_id' = m.slug)) AS standing_children,
            EXISTS (SELECT 1 FROM world_snapshots s
                     WHERE s.printout_sha IS NOT NULL AND s.window_id >= m.locked_window) AS own_settlement_printed,
            -- the NEWEST recorded printout (POS-2054, Truey F1's finding A): the one the door's canon must have reached before a
            -- mark absent from it is called waiting, since any printout up to it may have printed the mark
            (SELECT s.printout_sha FROM world_snapshots s WHERE s.printout_sha IS NOT NULL
              ORDER BY s.sealed_settlement DESC LIMIT 1) AS newest_printout_sha,
            (SELECT s.sealed_settlement FROM world_snapshots s WHERE s.printout_sha IS NOT NULL
              ORDER BY s.sealed_settlement DESC LIMIT 1) AS newest_printout_settlement,
            (SELECT c.window_id FROM claims c JOIN windows w ON w.id = c.window_id
              WHERE c.slug = $1 AND c.status = 'pending' AND w.status = 'open'
              ORDER BY c.window_id DESC LIMIT 1) AS docket_window
       FROM marks m WHERE m.slug = $1
      ORDER BY (m.status = 'standing') DESC LIMIT 1`, [slug]);
  if (!rows.length) return { known: true, found: false };
  return { known: true, found: true, status: rows[0].status, owner: rows[0].owner, standing_children: Number(rows[0].standing_children ?? 0),
           locked_window: rows[0].locked_window == null ? null : Number(rows[0].locked_window), own_settlement_printed: rows[0].own_settlement_printed === true,
           newest_printout: rows[0].newest_printout_sha == null ? null
             : { sha: rows[0].newest_printout_sha, settlement: Number(rows[0].newest_printout_settlement) },
           retired: rows[0].status === "retired", retired_window: rows[0].retired_window,
           docket_window: rows[0].docket_window == null ? null : Number(rows[0].docket_window) };
}

/**
 * A WAITING MARK, ASKED AGAIN UNDER THE CANDLE (POS-2054; Truey F1's residual R on 8bfd109d, the lead's FIX). The withdraw door's
 * pool read (§ markStandingStatus) decides a mark is waiting before any transaction opens; a clearing can decide a settlement after
 * it. A settlement decided after that read, and not yet printed, may still print the mark (settlement-decides.mjs § stillHeld asks
 * every held mark again), whatever the door files now, since its owed withdrawals were read when it decided. So the door asks again
 * on its own write's client, after `DOOR_SHARES_THE_CANDLE` (the clearing decides under the same key, exclusive, and the lock is
 * held to this write's COMMIT): no clearing decides between this answer and the act.
 *
 * `pending` is the lowest settlement decided (`settlement_decisions`) or sealed (`world_snapshots`) past the newest recorded
 * printout with no printout recorded: publication work already decided that this door's canon cannot know. It covers a decision not
 * yet sealed, a seal not yet printed, and a printout whose tag or record failed and stays unrecorded until a by-hand crossing records
 * it. A phase-presence question only: no mark bodies are read.
 */
export async function waitingAskedAgain(client, { slug }) {
  const { rows: [r] } = await client.query(
    `WITH printed AS (SELECT s.printout_sha, s.sealed_settlement FROM world_snapshots s WHERE s.printout_sha IS NOT NULL
                       ORDER BY s.sealed_settlement DESC LIMIT 1)
     SELECT m.status, m.owner,
            EXISTS (SELECT 1 FROM world_snapshots s
                     WHERE s.printout_sha IS NOT NULL AND s.window_id >= m.locked_window) AS own_settlement_printed,
            (SELECT printout_sha FROM printed) AS newest_printout_sha,
            (SELECT sealed_settlement FROM printed) AS newest_printout_settlement,
            LEAST((SELECT min(d.settlement) FROM settlement_decisions d
                    WHERE d.settlement > coalesce((SELECT sealed_settlement FROM printed), 0)),
                  (SELECT min(s.sealed_settlement) FROM world_snapshots s
                    WHERE s.printout_sha IS NULL AND s.sealed_settlement > coalesce((SELECT sealed_settlement FROM printed), 0))) AS pending
       FROM marks m WHERE m.slug = $1
      ORDER BY (m.status = 'standing') DESC LIMIT 1`, [slug]);
  if (!r) return { found: false };
  return { found: true, status: r.status, owner: r.owner, own_settlement_printed: r.own_settlement_printed === true,
           newest_printout: r.newest_printout_sha == null ? null : { sha: r.newest_printout_sha, settlement: Number(r.newest_printout_settlement) },
           pending: r.pending == null ? null : Number(r.pending) };
}

/**
 * A WITHDRAW OF A RETIRED MARK IS REFUSED BY NAME (POS-241 phase 1, ruled
 * 2026-09-26: "a withdraw of a retired mark is refused by name — already retired
 * at window N"). Asked only where the door would otherwise say "no mark in your
 * world": a withdrawn mark is in neither the sketchbook nor canon, and that 404
 * told the author nothing about the mark they once had. A mark the 09-16 move
 * returned to the sketchbook never reaches here, because withdrawing a draft is
 * the discard. A pending re-leave on the open docket is not retired in any sense
 * the author means, so it is not refused here either.
 *
 * Pure, so the falsifier holds the rule without a store. `status` is
 * `markStandingStatus`'s answer. Returns `{ code, defect, hint }`, or null.
 */
export function withdrawRetiredRefusal(id, status) {
  if (!status?.found || !status.retired || status.docket_window != null) return null;
  return {
    code: 409,
    defect: `"${id}" is already retired at candle ${status.retired_window ?? "?"}`,
    hint: "there is nothing standing to withdraw — leave it again to bring it back: the same mark, the same id, ruled at the next settlement",
  };
}

/**
 * One household's own drafts — the whole of what `/world2/my-drafts` answers.
 *
 * `submitted_at` comes back as `composed_at`, and `window_id` does not come
 * back at all. Both are the same small honesty: a draft has not been submitted
 * and rides no candle, so a column named for the docket would be telling the
 * author something untrue about their own private thing. The row carries those
 * values because 001 declares them NOT NULL and a draft has to hold SOMETHING;
 * what it holds is not a fact about the draft, and the door does not present it
 * as one. Both become true, and are rewritten, when a stake puts it forward.
 *
 * `data` is deliberately not returned: it carries `_deferred_act`, which is
 * plumbing rather than anything the author wrote.
 */
export async function readDraftClaims(key, env = process.env) {
  const p = await pool(env);
  const { household, households = [], disclosure } = await keyHouseholdOf(p, key);
  // `= ANY(keys)` and not `= household`: the store never re-spells a row, so a
  // draft composed under this house's OLD key is still this house's draft and
  // the door must ask for it by every name the house has worn. The WHERE and
  // 024's policy now compare the SAME array — see `withHousehold`'s second
  // argument.
  const rows = await withHousehold(p, household, (c, keys) => c.query(
    `SELECT id, slug, class, claimant, body, geometry, stake, submitted_at AS composed_at
       FROM claims WHERE status = 'draft' AND household = ANY($1) ORDER BY slug`, [keys]), { also: households.slice(1) });
  return { household, drafts: rows.rows, ...(disclosure ? { disclosure } : {}) };
}

export function docketStatus() {
  const { written, failed, submitted, lastError } = state;
  return { enabled: candleEnabled(), written, failed, submitted, lastError };
}

/**
 * Every docket write issued so far has landed — and it has to be true about the
 * queue those writes ACTUALLY RIDE, which is no longer this module's.
 *
 * ── THE LIVE DEFECT THAT TAUGHT THIS (2026-09-04 night, on the box) ─────────
 *
 * This returned `state.queue` alone. That was right while `submitClaimFromJournal`
 * owned a queue here; it stopped being right the moment the mark lane's
 * private-draft arm joined the pen's one queue (C6) and that function was
 * deleted. Nothing enqueues onto `state.queue` any more, so it resolves
 * instantly — and a caller that asked whether the docket was settled was told
 * yes before a single row had been written.
 *
 * `falsifier-guard-equality.mjs` is that caller, and it had written the reason
 * it waits directly above the wait: *"reading `claims` before it settles would
 * compare 1.0's finished journal against a docket still being written, and the
 * diff would be timing."* It then did exactly that — G1_a/G2_a/G4_a
 * `compared 0`, findings 4/4/5, every one of the form *"1.0's live layer holds
 * guards-alfa/the-quiet-shed and the port does not — a slug-collision guard
 * reading the port would PERMIT a duplicate."* Nothing was wrong with the port.
 *
 * FIXED HERE RATHER THAN AT THE CALL SITE, because the call site was not wrong:
 * it asked the honest question and got a false receipt. `settleShadowPens`
 * survived only by awaiting all three queues by hand, and nothing marked the
 * difference between the caller that happened to be safe and the one that was
 * not. A function named for the docket that knows only about a queue the docket
 * abandoned is the states-with-no-receipt class, wearing a receipt's coat.
 *
 * `state.queue` is still awaited beside the pen's. It is empty today, and
 * keeping it costs one already-resolved promise — where dropping it would mean
 * this answer silently stops covering anything that enqueues here again.
 */
export async function docketSettled() {
  const { penSettled } = await import("./world2-pen.mjs");
  await Promise.all([state.queue, penSettled()]);
}

/**
 * EVERY CLAIM THE STORE HOLDS FOR ONE SLUG, newest first — the receipt's half.
 *
 * The whole life of one mark on the docket: the draft it was composed as, the
 * pending row its stake put forward, and the candle's ruling. `mark-receipt.mjs`
 * reads the newest and reports the rest as history.
 *
 * ── WHY THIS IS NOT SCOPED TO ONE HOUSEHOLD, AND WHY THAT IS LAWFUL ────────
 *
 * The docket is PUBLIC — 007_private_drafts.sql's row policy says so in one
 * line, and says which row is the exception:
 *
 *   CREATE POLICY claims_read ON claims FOR SELECT
 *     USING (status <> 'draft' OR household = current_setting('app.household', true));
 *
 * So a receipt on somebody else's pending claim is a public fact this door is
 * allowed to answer, and a receipt on their DRAFT is unrepresentable — not by a
 * WHERE clause here, but structurally, because `current_setting(…, true)`
 * answers NULL when nothing declared and NULL is never equal to anything.
 *
 * `household` is therefore the CALLER's, and it buys exactly one thing: the
 * caller's own drafts. Handed null, the read runs with nothing declared and the
 * policy hides every draft in town, the caller's included — which is the right
 * answer for a spectator and the reason this takes the argument rather than
 * resolving a key it was not given.
 *
 * ⚑ THE SET-LOCAL TRAP is `withHousehold`'s, and it is documented there: this
 * runs on a POOL, so `app.household` must never outlive its transaction. Do not
 * inline the declaration here.
 */
 // `slug` is the FULL mark id, `<by>/<name>` — 006 made identity a column and
 // the column holds "the 1.0 path identity" (guard-reads.mjs § liveMarkOf).
 //
 // The household is resolved HERE, from the caller's key, through
 // `householdKeyForKey` — THE ONE RESOLVER both halves of the private-draft
 // lane already use. Resolving it at the call site would be a second notion of
 // whose drafts these are, which is the exact drift that function's own header
 // forbids ("do not inline either half").
export async function claimRowsForSlug(slug, { key = null, env = process.env, p: injected = null } = {}) {
  const p = injected ?? await pool(env);
  const sql = `SELECT id, slug, class, claimant, household, status, window_id,
                      submitted_at, decided_at, refusal_check, stake, supersedes
                 FROM claims WHERE slug = $1 AND status <> 'set_aside'
                ORDER BY submitted_at DESC, id DESC`;   // 108: a returned copy set aside says nothing about its mark
  if (!key) return (await p.query(sql, [slug])).rows;
  const household = await householdKeyForKey(p, key);
  if (!household) return (await p.query(sql, [slug])).rows;
  return (await withKeyHousehold(p, key, (c) => c.query(sql, [slug]))).rows;
}

/** Of marks that are not in the World (`$1`): is a version waiting for the settlement, and is there a draft of it this reader may see? */
export const COMING_BACK_SQL = `SELECT i.slug,
    EXISTS (SELECT 1 FROM marks m WHERE m.slug = i.slug AND m.status = 'standing')
      OR EXISTS (SELECT 1 FROM claims c WHERE c.slug = i.slug AND c.status IN ('pending', 'held_review')) AS waiting,
    EXISTS (SELECT 1 FROM claims c WHERE c.slug = i.slug AND c.status = 'draft') AS draft
  FROM unnest($1::text[]) AS i(slug)`;

/**
 * HOW FAR EACH OF THESE IS ON ITS WAY BACK (POS-1805): `Map(id → { waiting, draft })`. Ask it only of marks the World does not have.
 * A locked version is told by the store's row, which the clearing stands up again: a mark's first claim stays `locked` for ever, so the
 * claim alone would say so of everything. A draft is seen only by its own household, by the row policy, so `draft` needs the reader's `key`.
 */
export async function comingBackOf(slugs, { key = null, env = process.env, p: injected = null } = {}) {
  const p = injected ?? await pool(env), ask = (c) => c.query(COMING_BACK_SQL, [slugs]);
  const { rows } = key ? await withKeyHousehold(p, key, ask) : await ask(p);
  return new Map(rows.map((r) => [String(r.slug), { waiting: r.waiting, draft: r.draft }]));
}

/** The marks standing on the public docket now, by id, with their words. A draft is private and never here. */
export async function postedMarks(ids, env = process.env) {
  if (!ids.length) return new Map();
  const { rows } = await (await pool(env)).query(
    "SELECT DISTINCT ON (slug) slug AS id, body FROM claims WHERE slug = ANY($1::text[]) AND status = 'pending' ORDER BY slug, submitted_at DESC", [ids]);
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * THE SETTLEMENT THAT CARRIED A MARK'S MOST RECENT DOOR AMEND (POS-612), from
 * `amend_carried` (075) joined to `settlements` and to the amend's own claim:
 * `{ s, sha, at, window }`, or null when the table holds no amend of the mark.
 *
 * The receipt's `last_amended`, read the same way by 1.0's reader and the twin,
 * so the two doors answer one row. The fact is recorded, never derived here:
 * `world2/tools/amend-carried.mjs` writes it on the keep tick, and only when
 * git proves the settlement changed the mark's file. Throws when the table
 * cannot be read; the caller discloses that rather than answering null.
 */
export async function lastAmendedRow(mark, { env = process.env, p: injected = null } = {}) {
  const p = injected ?? await pool(env);
  const { rows: [r] } = await p.query(
    `SELECT a.settlement, s.tag_sha, s.published_at, c.window_id
       FROM amend_carried a
       JOIN settlements s ON s.number = a.settlement
       JOIN claims c ON c.id = a.claim
      WHERE a.mark = $1
      ORDER BY a.settlement DESC, c.window_id DESC
      LIMIT 1`, [String(mark)]);
  if (!r) return null;
  return {
    s: Number(r.settlement),
    sha: r.tag_sha,
    at: r.published_at == null ? null : new Date(r.published_at).toISOString().replace(/\.\d{3}Z$/, "Z"),
    window: r.window_id == null ? null : Number(r.window_id),
  };
}

/**
 * EVERY CLAIM THE CANDLE RULED ON SINCE AN INSTANT — the town's news.
 *
 * Keyless and unscoped, and lawfully so: a `locked` or `refused` claim is a
 * public fact, and 007's row policy says which row is not
 * (`USING (status <> 'draft' OR household = …)`). No `withHousehold` here means
 * `app.household` is undeclared, so the policy compares against NULL and every
 * draft in town — including the caller's own — is invisible to this query. That
 * is the right answer for a shelf that describes what the TOWN did.
 */
export async function claimRowsDecidedSince(since, { env = process.env, until = null, afterSlug = null, exclusive = false } = {}) {
  const p = await pool(env);
  // `until` (POS-1027, the town feed's cursor): read from a POSITION in this order, newest first (to the millisecond) then slug ascending, bytewise (COLLATE "C", as the feed's own cursor compares ids), so the 500 are the 500 after it and not the same
  // newest 500 again. At the instant `until` only the slugs after `afterSlug` (none when `exclusive`) stand; older rows always do. Milliseconds, as the feed spells a time.
  const at = `date_trunc('milliseconds', decided_at)`;
  const params = [since];
  let seek = "";
  if (until) {
    params.push(until);
    if (exclusive) seek = ` AND ${at} < $2::timestamptz`;
    else if (afterSlug != null) { params.push(afterSlug); seek = ` AND (${at} < $2::timestamptz OR (${at} = $2::timestamptz AND slug COLLATE "C" > $3))`; }
    else seek = ` AND ${at} <= $2::timestamptz`;
  }
  const { rows } = await p.query(
    `SELECT slug, status, window_id, decided_at, refusal_check
       FROM claims
      WHERE status IN ('locked','refused') AND decided_at >= $1${seek}
      ORDER BY ${at} DESC, slug COLLATE "C" ASC
      LIMIT 500`, params);
  return rows;
}

/**
 * EVERY CLAIM THAT MOVED SINCE AN INSTANT, for a named set of authors and slugs
 * — the backlog's half.
 *
 * `the-response-function § Residents: words, at their own pace` calls the
 * resident's loop "a replayable, cursor-ordered read of every effect on your own
 * node since you last looked", and a crossing publishing or refusing a mark IS
 * an effect on that node. This is the read that makes that clause answerable;
 * `claim-effects.mjs` turns the rows into events.
 *
 * TWO AXES, ONE QUERY, and the second is not decorative: a resident is owed the
 * claims laid over GROUND THEY HOLD as much as their own — that is what the
 * consent inbox is about, and the slug list is where those ids arrive.
 *
 * `since` bounds on `submitted_at` OR `decided_at` because a claim moves twice:
 * once when its author puts it forward and once when the candle rules. Bounding
 * on one would silently drop the other half of the resident's own history.
 *
 * Scoping is `claimRowsForSlug`'s, for its reasons: the household is resolved
 * through `householdKeyForKey`, drafts are the caller's own by 007's policy, and
 * every other status is a public fact.
 */
export async function claimRowsSince(since, { claimants = [], slugs = [], key = null, env = process.env } = {}) {
  if (!(claimants.length || slugs.length)) return [];
  const p = await pool(env);
  const sql = `SELECT id, slug, class, claimant, household, status, window_id,
                      submitted_at, decided_at, refusal_check, stake, supersedes
                 FROM claims
                WHERE (claimant = ANY($1::text[]) OR slug = ANY($2::text[]))
                  AND (submitted_at >= $3 OR decided_at >= $3)
                ORDER BY COALESCE(decided_at, submitted_at) ASC, id ASC`;
  const args = [claimants, slugs, since];
  if (!key) return (await p.query(sql, args)).rows;
  const household = await householdKeyForKey(p, key);
  if (!household) return (await p.query(sql, args)).rows;
  return (await withKeyHousehold(p, key, (c) => c.query(sql, args))).rows;
}

/**
 * THE WITHDRAWN RETIREMENTS, for a named set of owners (POS-731) — the backlog's
 * other half, beside `claimRowsSince`.
 *
 * A published mark its author withdrew leaves canon only by the settlement's
 * sweep, and the store records that as a fact about the MARK, not about a claim:
 * `marks.status = 'retired'`, `retired_cause = 'settlement-withdraw'` (the
 * constant `claim-effects.mjs § WITHDRAW_RETIRE_CAUSE`, the writer's own
 * `retire-unpublished.mjs § WITHDRAW_CAUSE`) and `retired_window`, the window the
 * retire step ran in. No instant is recorded. The retire step runs in the
 * CLEARING of that window (clearing-job.mjs § settlementDecides), which then
 * closes it, so this hands back the window's close (`closes_at`) beside each row,
 * and `claim-effects.mjs` dates the retirement by the settlement at that close:
 * the one that took the mark (POS-2129; the same edge the mark-taken alert reads
 * since POS-2000).
 *
 * SCOPE IS THE MARK'S OWNER, the store's own column, and nothing else: not the
 * slug's prefix, not custody, not the ground the mark stood on. `marks` is a
 * public record (no row policy: `002_grants.sql` lets the office role read it
 * whole), so no household key rides here; the owners named are the scope.
 *
 * BOUNDED by the window, not by a row count: rows whose window closed a day
 * before `since` or later, oldest settlements first, none dropped (as
 * `claimRowsSince` beside it drops none). A day of margin because the settlement
 * a window names is the NEXT one after its close (minutes later on the sweep's
 * clock); the caller filters by crossing again, and over-reading is the safe
 * direction. A retirement whose window is not in the store, or names no close
 * (the foreign key makes the first a defect, not a state), comes back with
 * `closes_at: null` and is NOT filtered out: the caller says it could not be
 * placed, never dating it by the opening or by today.
 */
export async function withdrawnRetirementsSince(since, { owners = [], env = process.env, p: injected = null } = {}) {
  if (!owners.length) return [];
  const p = injected ?? await pool(env);
  const { rows } = await p.query(
    `SELECT m.slug, m.owner, m.household, m.retired_window, m.retired_cause, w.closes_at
       FROM marks m LEFT JOIN windows w ON w.id = m.retired_window
      WHERE m.status = 'retired' AND m.retired_cause = $1
        AND m.owner = ANY($2::text[])
        AND (w.closes_at IS NULL OR w.closes_at >= $3::timestamptz - interval '1 day')
      ORDER BY w.closes_at ASC NULLS FIRST, m.slug COLLATE "C" ASC`,
    ["settlement-withdraw", owners, since]);
  return rows;
}

/**
 * The resident's newest PARCEL claim still in transit — `draft`, `pending` or
 * `locked` — or null (#2817, the settling-in line).
 *
 * A parcel claim is on the docket for a window, then `locked` in this store
 * until a settlement writes it to world main; through all of that the world's
 * own `homeOf` still answers unplaced, and the doorstep's checklist used to
 * read that as "go leave your home mark". This is the one question that line
 * needs answered — is the act already done and waiting — and it is asked
 * inside the household's own row policy exactly as `claimRowsSince` is, so a
 * private draft is visible to its own house and to nobody else.
 *
 * `class` is the mark's kind (the promotion writes `kind` into it), so the
 * predicate is the column, not a slug pattern.
 */
export async function parcelClaimFor(handle, { key = null, env = process.env } = {}) {
  if (!handle) return null;
  const p = await pool(env);
  const sql = `SELECT slug, status, window_id, submitted_at
                 FROM claims
                WHERE claimant = $1 AND class = 'parcel'
                  AND status IN ('draft','pending','locked')
                ORDER BY submitted_at DESC, id DESC
                LIMIT 1`;
  const args = [handle];
  const read = async (c) => (await c.query(sql, args)).rows[0] ?? null;
  if (!key) return read(p);
  const household = await householdKeyForKey(p, key);
  if (!household) return read(p);
  return withKeyHousehold(p, key, read);
}
