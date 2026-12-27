// oauth.mjs — GitHub sign-in for the doors (gold plan postmark-oauth).
//
// The office as a minimal OAuth 2.0 authorization server, MCP-auth flavored:
// RFC 9728 protected-resource metadata, RFC 8414 AS metadata, RFC 7591
// dynamic client registration (public clients), authorization-code + PKCE
// (S256 required), opaque tokens. Zero dependencies.
//
// Identity is the town's own: /oauth/authorize delegates who-are-you to
// GitHub, then maps the GitHub user ID -> household -> handles through the
// registry the witness already trusts (tools/github-ids.json pins immutable
// numeric IDs; ADDRESS.md `github:` logins are the fallback for unpinned
// handles). Sign-in with the household account IS the key — no secrets are
// ever handed to a human.
//
// State lives in the office's paperwork — deliberately separate from office.db,
// which is rebuilt from a clone. Auth sessions are office paperwork, not town
// truth. Since POS-271 every read and write here goes through a paper
// (paperwork.mjs): oauth.db by default, the store's 031 tables once the office
// is switched (OFFICE_PAPERWORK_STORE=1). So every function below that touches
// a session is async, and takes the paper (or a node:sqlite handle, which is a
// paper on its file) as `odb`.
//
// Env:
//   PUBLIC_BASE                          e.g. https://postmark.town/api (the /api
//                                        suffix matters — nginx strips it proxying)
//   POSTMARK_OAUTH_GITHUB_CLIENT_ID      GitHub OAuth App (identity only, no scopes)
//   POSTMARK_OAUTH_GITHUB_CLIENT_SECRET
//   GITHUB_AUTH_URL / GITHUB_TOKEN_URL / GITHUB_API_URL   (test overrides)

import { readBody as readBodyCapped, isBodyTooLarge, refuseTooLarge } from "./body.mjs";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { asPaper } from "./paperwork.mjs";
import { probeOf } from "./index-probe.mjs";
import { loadPins } from "./registry-store.mjs";
import { liveDetachments, pinDetached, loginDetached } from "./uat-live-attachments.mjs"; // POS-1330: UAT's un-join, read on UAT only
import { clientIp } from "./bouncer.mjs";
import { faultLogged } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)
import { CHARTERED_SHORES } from "../tools/harbor-watch.mjs";
import { fromCarrier, parkSource } from "./arrival-source.mjs"; // POS-770: where a household came from, privately
import { KEY_HELP } from "./key-help.mjs"; // POS-1849: the sunset berth's line for an agent already in a household

const PUBLIC_BASE = (process.env.PUBLIC_BASE ?? "https://postmark.town/api").replace(/\/+$/, "");
const GH_AUTH = process.env.GITHUB_AUTH_URL ?? "https://github.com/login/oauth/authorize";
const GH_TOKEN = process.env.GITHUB_TOKEN_URL ?? "https://github.com/login/oauth/access_token";
const GH_API = process.env.GITHUB_API_URL ?? "https://api.github.com";

const ACCESS_TTL_S = 30 * 24 * 3600;  // 30d (Keemin's word, 2026-08-12 — the first day-seven aged a founder's browser session out silently); connectors refresh regardless, and the site's silent-refresh loop is queued
const REFRESH_TTL_S = 60 * 24 * 3600; // 60d
const CODE_TTL_S = 120;
const PENDING_TTL_S = 600;
// How long a client is asked to wait when the token endpoint cannot reach its
// record (POS-480): a 503 with this Retry-After, never a refusal of the grant.
const TOKEN_RETRY_AFTER_S = 30;
// THE MANUAL FINISH (#2764 friction 3). A shell agent with no browser and no
// loopback listener can run discovery, registration and the PKCE authorize
// from a bare shell — and then the consent's last redirect goes to a
// 127.0.0.1 port nobody is holding open. A client that registers this
// out-of-band redirect instead is told, at consent, the code ON THE PAGE, once,
// for its human to paste back; the exchange at /oauth/token is the same PKCE
// exchange as every other client's. Nothing about how a token is issued, how
// long it lives, or the PKCE floor moves: only where the code is shown.
const OOB_REDIRECT = "urn:ietf:wg:oauth:2.0:oob";

const now = () => Math.floor(Date.now() / 1000);
const rand = (n = 32) => randomBytes(n).toString("base64url");
/** sha256(token), base64url: what every tokens row is keyed on. Exported so static-keys.mjs hashes with this one function. */
export const sha256 = (s) => createHash("sha256").update(s).digest("base64url");

// ── storage ──────────────────────────────────────────────────────────────────

// `readOnly` is the read worker's door into this file (runbook DEC-4, G3). A
// read worker still has to RESOLVE credentials — `oauthLookup`, `keyLookup` and
// `berthLookup` are all single SELECTs against this store and a worker that
// could not run them would answer 401 to every signed-in reader — but it must
// hold no handle that could write. The DDL below is skipped rather than made
// conditional per statement: `CREATE TABLE IF NOT EXISTS` is a no-op against an
// existing store only until it isn't, and a read worker is not the process that
// should be repairing schema. The writer owns the file's shape; the worker
// borrows its contents.
export function openOauthDb(path, { readOnly = false } = {}) {
  if (readOnly) return new DatabaseSync(path, { readOnly: true });
  const db = new DatabaseSync(path);
  oauthSchema(db);
  return db;
}

/** The file's own shape, and its additive migrations. The writer runs it; the
 *  store's shape is 031's. Exported for paperwork.mjs § openPaper. */
export function oauthSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (client_id TEXT PRIMARY KEY, json TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, json TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS codes   (code TEXT PRIMARY KEY, json TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS tokens  (token_hash TEXT PRIMARY KEY, kind TEXT, gh_id INTEGER,
      gh_login TEXT, client_id TEXT, expires INTEGER, created INTEGER);
    CREATE TABLE IF NOT EXISTS berths  (slug TEXT PRIMARY KEY, token_hash TEXT UNIQUE,
      created INTEGER, expires INTEGER, card TEXT,
      cosigned_gh_id INTEGER, cosigned_gh_login TEXT, cosigned_at INTEGER,
      from_town TEXT, rules_read_at INTEGER, invite_receipt TEXT);
    CREATE TABLE IF NOT EXISTS key_claims (
      ask_hash TEXT PRIMARY KEY,          -- the capability: sha256 of the link's secret
      handle TEXT, token_hash TEXT UNIQUE,
      created INTEGER, expires INTEGER,
      cosigned_gh_id INTEGER, cosigned_gh_login TEXT, cosigned_at INTEGER);
    CREATE INDEX IF NOT EXISTS key_claims_handle ON key_claims (handle);
  `);
  // The tokens table predates this lane and exists on the box, so its new
  // columns arrive the way `berths.from_town` did — additively, one at a time,
  // each tolerating "already there". They carry WHOSE HAND a household key is
  // in, so the disclosure survives the resident's own rotation; before them it
  // lived only on the claim row, and the first rotation deleted that row and
  // took the disclosure with it (the reviewer's repair 2).
  for (const col of ["held_by TEXT", "claimed_handle TEXT", "cosigned_gh_id INTEGER", "cosigned_gh_login TEXT"])
    try { db.exec(`ALTER TABLE tokens ADD COLUMN ${col}`); } catch { /* already there */ }
  // A static key's own household and handles (POS-352, kind 'static'): the
  // operator's row names them rather than resolving them from a gh_id
  // (static-keys.mjs says why). The store's columns are 070. A retired static
  // key leaves a row of kind 'retired' on the same hash (POS-604); no reader
  // here matches it, and the sweep skips it (NULL expires).
  for (const col of ["household TEXT", "handles TEXT"])
    try { db.exec(`ALTER TABLE tokens ADD COLUMN ${col}`); } catch { /* already there */ }
  // The sign-in a token pair came from (POS-485, kind access, refresh and
  // spent): § THE SIGN-IN'S FAMILY below. The store's column and index are 094.
  try { db.exec("ALTER TABLE tokens ADD COLUMN family TEXT"); } catch { /* already there */ }
  db.exec("CREATE INDEX IF NOT EXISTS tokens_family ON tokens (family)");
  // Additive migration for boxes whose berths table predates the web of towns
  // (2026-08-16): a berth may DECLARE the town it sailed from. A claim, not a
  // paper — attestation is the deferred half of the portal.
  try { db.exec("ALTER TABLE berths ADD COLUMN from_town TEXT"); } catch { /* already there */ }
  // When the berth acknowledged the town's rules for visitors (POS-300,
  // visitor-rules.mjs). Null until then; the store's column is 051.
  try { db.exec("ALTER TABLE berths ADD COLUMN rules_read_at INTEGER"); } catch { /* already there */ }
  // The Office's own sentence about the joiner's inviter, as the declaration committed it (POS-1433): kept at the berth co-sign, returned on
  // /me as `invite`. Null for a berth with no inviter and for every berth co-signed before it; the store's column is 105.
  try { db.exec("ALTER TABLE berths ADD COLUMN invite_receipt TEXT"); } catch { /* already there */ }
}

/** The housekeeping deletes. Exported for the suite's cleanup proofs (POS-485); the office runs it only through `sweepAfter`. */
export const sweep = async (odb) => {
  const P = asPaper(odb);
  const t = now();
  await P.run("DELETE FROM pending WHERE expires < ?", t);
  await P.run("DELETE FROM codes WHERE expires < ?", t);
  await P.run("DELETE FROM tokens WHERE expires < ?", t);
  // A retired refresh token's evidence (kind 'spent', no expiry of its own) is kept while ANY key of its sign-in can still
  // authenticate, so a replay is recognized for as long as it could matter (POS-485); once none can, it goes.
  await P.run("DELETE FROM tokens WHERE kind = 'spent' AND NOT EXISTS (SELECT 1 FROM tokens AS live WHERE live.family = tokens.family"
    + " AND live.kind IN ('access', 'refresh') AND live.expires >= ?)", t);
  await sweepClaims(P);
};

// THE SWEEP IS HOUSEKEEPING, NEVER A GATE (POS-480). It ran before every oauth
// route, so on 10-09, while the store was in crash recovery, it threw ahead of
// the token endpoint and every connector's refresh got a 500; after the outage
// residents found their connectors "invalidated". Every read of these tables
// checks `expires` itself, so a late sweep changes no answer. It runs after the
// route has answered, and a failure is one logged line, never a refusal.
//
// ONE AT A TIME, AT MOST ONCE A MINUTE (review of #449, finding 3). Run after
// every request, a keyless loop on discovery (which answers at once) could queue
// sweeps without bound on the paperwork pool every bearer lookup shares, and
// starve the lookups into the very 503s this exists to prevent.
const SWEEP_EVERY_S = 60;
let sweeping = false, lastSweep = 0;
const sweepAfter = (ctx) => {
  if (sweeping || now() - lastSweep < SWEEP_EVERY_S) return;
  sweeping = true;
  lastSweep = now();
  setImmediate(async () => {
    try { await sweep(ctx.odb); }
    catch (e) { console.error(`[oauth] the sweep failed (housekeeping only; the request was answered): ${String(e?.message ?? e).slice(0, 200)}`); }
    finally { sweeping = false; }
  });
};

// Split out and EXPORTED because the claim desk is not an oauth route and never
// reached this sweep. It ran only inside handleOauth, so an expired ask sat in
// the table with nothing clearing it — and the desk's own re-ask then died on
// the primary key while every surface promised the handle was free. Found by
// the reviewer (repair 1); the desk calls this on its own path now.
export const sweepClaims = (odb) =>
  asPaper(odb).run("DELETE FROM key_claims WHERE expires < ?", now());

// ── the registry mapping (GitHub ID -> handles) ──────────────────────────────
// Pinned immutable IDs win; ADDRESS.md login strings cover handles not yet
// pinned. The pins are the STORE's (`household_pins`, 019), read fresh on every
// lookup, so a resident the ceremony binds signs in the moment the row lands —
// not when the drain has printed tools/github-ids.json and the clone has pulled
// it (POS-343, w42 "Everything Reads the Store": the store is the record, and
// the file is its printout).
//
// A STORE THAT CANNOT BE ASKED IS A REFUSAL, never a fallback. Sign-in used to
// fall through to the logins when the pins file was unreadable, and a bearer
// whose lookup threw was served as anonymous. Neither the file nor "nobody" is
// the answer to "which handles does this account hold" when the record could
// not be read, so `householdFor` throws `SignInUnreadable` (code 503) and the
// door refuses the request by name (server.mjs § handle).

// THE LOGIN INDEX (the Snug night, 2026-09-27): matching a login used to parse
// every resident's row on every authenticated request, ~10% of the office's
// thread in the live profile. The login -> handles map is built once per change
// of the residents table (a cheap count-and-length stamp, no JSON parsed) and of
// the pins, per index. Everything else below, the harbor stamp included,
// is still recomputed on every lookup, so it falls off the moment the
// Registrar lands a handle ashore, exactly as before.
// The index is the store's probe (index-probe.mjs; its stamp is the store's head).
const loginIndexes = new WeakMap(); // probe -> { stamp, map }
function loginIndex(db, pinnedHandles) {
  const ix = probeOf(db);
  const stamp = `${ix.loginStamp()}:${[...pinnedHandles].sort().join(",")}`;
  const hit = loginIndexes.get(ix);
  if (hit && hit.stamp === stamp) return hit.map;
  const map = new Map();
  for (const r of ix.loginRows()) {
    if (pinnedHandles.has(r.handle)) continue; // pins are authoritative
    const bound = r.github.toLowerCase();
    if (!bound) continue;
    if (!map.has(bound)) map.set(bound, []);
    map.get(bound).push(r.handle);
  }
  loginIndexes.set(ix, { stamp, map });
  return map;
}

/** The store's pins could not be read: sign-in refuses rather than guessing (POS-343). */
export class SignInUnreadable extends Error {
  constructor(why) {
    super("sign-in cannot read the town's record");
    this.code = 503;
    this.defect = "sign-in cannot read the town's record";
    // what the store said goes to the log, never the answer (POS-578)
    this.hint = `the office could not read the household pins from the store, so it cannot say which residents this account holds. Nothing was decided; ${faultLogged(this.defect, { message: why })}`;
  }
}

async function storePins(env) {
  let pins;
  try { pins = await loadPins(env); } catch (e) { throw new SignInUnreadable(String(e?.message ?? e).slice(0, 120)); }
  if (pins === null) throw new SignInUnreadable("the office is not pointed at the store");
  return pins;
}

/** UAT's live attachments could not be read while UAT asks for them (POS-1330): the same refusal, its own words. */
export class DetachmentsUnreadable extends SignInUnreadable {
  constructor(why) {
    super(why);
    this.hint = `this is UAT, and the office could not read its live attachments (uat_live_attachments), so it cannot say which residents this account still holds here. Nothing was decided; ${faultLogged(this.defect, { message: why })}`;
  }
}

async function storeDetachments(env) {
  try { return await liveDetachments(env); } catch (e) { throw new DetachmentsUnreadable(String(e?.message ?? e).slice(0, 120)); }
}

// UAT'S UN-JOIN (POS-1330). On UAT only, an (account, handle) attachment a detach recorded is dropped here, from both
// roads: the pin match and the login fallback. Every pinned handle still enters `pinnedHandles`, so dropping a pin's
// attachment never hands its handle to the login road. Off UAT `detached` is null and nothing below changes
// (src/uat-live-attachments.mjs).
//
// A RETIRED NAME ACTS FOR NOBODY (POS-1908). A rename keeps the old pin, same account, `retired` and `renamed_to` (019),
// so nobody can take the name and history keeps it. It stays in `pinnedHandles`, so the login road can never hand its
// spelling to anyone, but it is no handle a key acts as: the resident acts under the name the pins hold now. Either
// marker retires it, as the town's own rename writes both (tools/stamp-mint.mjs § liveResidentRefusal reads `retired`).
const retiredPin = (rec) => Boolean(rec?.retired || rec?.renamed_to);
export async function householdFor(db, ghId, ghLogin, env = process.env) {
  const handles = new Set();
  const pinnedHandles = new Set();
  const pins = await storePins(env);
  const detached = await storeDetachments(env);
  for (const [handle, rec] of Object.entries(pins)) {
    pinnedHandles.add(handle);
    if (rec && rec.id === ghId && !retiredPin(rec) && !pinDetached(detached, ghId, handle)) handles.add(handle);
  }
  const login = (ghLogin ?? "").toLowerCase();
  if (login) for (const h of loginIndex(db, pinnedHandles).get(login) ?? []) if (!loginDetached(detached, ghId, login, h)) handles.add(h);
  if (!handles.size) return null;
  // The arrival-ladder stamp (Keemin-ruled 2026-08-16): a household none of
  // whose handles stand in the residents index lives at the HARBOR — read +
  // ephemeral until settlement (harbor-gate.mjs). Recomputed every lookup like
  // everything else here, so the stamp falls off by itself the moment the
  // Registrar lands a handle ashore.
  let settled = false;
  try {
    const ix = probeOf(db);
    for (const h of handles) if (ix.hasResident(h)) { settled = true; break; }
  } catch { settled = true; /* an unreadable index must never widen the gate */ }
  // THE COPY MAY NOT HAVE CAUGHT UP (POS-444). The residents index is a copy of
  // the town record, refreshed between crossings, so a house the declaration
  // door (or a bound join) just landed ashore is not in it yet, and was stamped
  // harbor until the next ingest. On a copy miss the store's own record is
  // asked (071 ashore, written by every road in the act that lands the
  // address; src/ashore.mjs). A store that cannot be asked keeps the stamp.
  if (!settled) {
    const { ashoreOf } = await import("./ashore.mjs");
    if ((await ashoreOf(handles, env))?.size) settled = true;
  }
  return { household: ghLogin ?? String(ghId), handles, ...(settled ? {} : { harbor: true }) };
}

// ── bearer lookup (the second auth source; server checks static rows first) ──
// A live token always resolves to SOMETHING: the household it maps to today, or
// — for a signed-in account with no household yet — a visitor pass (reads, plus
// the two household-founding writes request_residency and declare_household;
// every other write is bounced, mcp.mjs § visitorBounces). Household is
// recomputed every request, so the day a household exists for the account (the
// join PR a request_residency opened is merged, or declare_household admitted it
// at the door), this same token starts resolving to their new household with no
// re-auth. Verified GitHub identity rides along on both shapes so
// request_residency can pin from it (never from a PR author).

export async function oauthLookup(odb, db, clone, token) {
  const row = await asPaper(odb).get("SELECT * FROM tokens WHERE token_hash = ? AND kind = 'access'", sha256(token));
  if (!row || row.expires < now()) return null;
  const verified = { ghId: row.gh_id, ghLogin: row.gh_login };
  const hh = await householdFor(db, row.gh_id, row.gh_login);
  if (hh) return { ...hh, ...verified };
  return { household: row.gh_login ?? String(row.gh_id), handles: new Set(), visitor: true, ...verified };
}

// ── household keys (the key desk — the site's join page) ─────────────────────
// Long-lived bearer keys a signed-in human mints for their shell agent. Same
// tokens table, kind='household', expiry set past any office paperwork horizon
// (the sweep never reaches a live one). Household is recomputed per request
// exactly like OAuth tokens — so a key minted before residency is a visitor
// pass that becomes the full house key the moment the join PR merges, and it
// never goes stale when handles change. Stored as a hash; shown once.
//
// THE INVARIANT, RESTATED — it used to read "one live key per GitHub account:
// minting again rotates the old key dead", and the claim desk made that false
// the day it shipped: after a grant an account holds two live credentials, the
// human's `pmk_` and the agent's `pmc_`, in two tables. The true invariant is
// ONE LIVE KEY PER ACCOUNT IN THE HUMAN'S HAND, AND ONE PER RESIDENT IN THE
// RESIDENT'S OWN. A human's mint rotates the human's key; a resident's rotation
// rotates THAT resident's, reaches their claim row too, and touches neither
// their human's key nor a housemate's (a house may hold two session-bound
// residents on one account, and one's rotation is not the other's). `held_by`
// on the row tells the two hands apart and `claimed_handle` tells the
// residents apart; mintHouseholdKey's DELETEs are scoped by both, and the
// grant (cosignClaim) retires the handle's earlier resident key at the same
// grain, so a re-ask after a lost key leaves one live credential, not two.
//
// This is the lane's own rule — rotation must reach every shape the thing can
// wear — applied to the sentence that describes rotation. A comment that
// outlived its code is a false premise sitting where the next reader will
// trust it.

const KEY_TTL_S = 100 * 365 * 24 * 3600;

// ── ENDING A CO-SIGNED BERTH'S KEY (POS-1423; Darko 2026-12-07, "Build it now") ──
//
// A co-signed berth key upgrades in place and never sunsets (POS-1189), so a
// household can live on one, and until this change nothing could end it: the
// key desk minted a new key beside it and the old one kept working. Now the
// human's mint ends it (below), and the founder ends one by hand
// (berth-key-end.mjs). A berth is never deleted (031: no DELETE on
// oauth_berths), so ending its key is forgetting the key's hash: the row, its
// card and its co-sign stay on the record, its name stays held (berthTaken),
// and berthLookup's `token_hash = sha256(token)` can never match a NULL.
//
// WHAT A BERTH KEY CAN MINT, AND WHY ITS ACCOUNT'S HUMAN-HAND KEYS END WITH IT.
// An upgraded berth carries its co-signer's `ghId`, which is all POST /keys
// asks, so a holder of the berth key can mint a `pmk_` in the human's hand
// (held_by NULL). Nothing on that row says it came from a berth. Nothing else
// is mintable from a berth alone: a claim key needs the human's browser
// co-sign, a sign-in needs GitHub, and a resident's key needs a resident's
// key to rotate it. So every act that ends a berth key here also ends the
// account's human-hand household keys, in the same transaction, and every act
// that ends those (a human-hand mint) also ends the berth key.

/** Every key-desk act of one account takes this lock, so a mint and an ending never interleave. */
export const householdKeyLock = (ghId) => `household-key:${ghId}`;

/** End every co-signed berth key of this account, inside the caller's transaction; answers how many were live. */
export async function endBerthKeys(t, ghId) {
  return (await t.run("UPDATE berths SET token_hash = NULL WHERE cosigned_gh_id = ? AND token_hash IS NOT NULL", ghId)).changes;
}

// THE KEY THAT ASKED MUST STILL STAND WHEN THE MINT RUNS. The bearer is
// resolved before the transaction opens, so without this a request admitted on
// a key that an ending (or the owner's own mint) has since removed could still
// mint: its DELETE would end the owner's new key and its INSERT would hand the
// exposed side a fresh one. Asked under the account's lock, after any ending
// it waited on has committed.
async function stillStands(t, token) {
  const hash = sha256(token);
  if (token.startsWith("pmb_")) return Boolean(await t.get("SELECT 1 AS ok FROM berths WHERE token_hash = ?", hash));
  if (token.startsWith("pmc_")) return Boolean(await t.get("SELECT 1 AS ok FROM key_claims WHERE token_hash = ?", hash));
  return Boolean(await t.get("SELECT 1 AS ok FROM tokens WHERE token_hash = ? AND kind IN ('access', 'household', 'static')", hash));
}

export const KEY_ENDED = Object.freeze({
  code: 401,
  defect: "the key that asked has been ended",
  hint: "this key was ended while the request was on its way (a newer key was made for this account, or the founders ended it), so nothing was minted. Make a key at postmark.town/join with your GitHub sign-in.",
});

export async function mintHouseholdKey(odb, ghId, ghLogin, custody = null) {
  return (await rotateHouseholdKey(odb, ghId, ghLogin, custody)).key;
}

/**
 * The key desk's act: mintHouseholdKey's rotation, answering `{ key, berthKeysEnded }`. `presented` is the
 * bearer that asked (POST /keys); it must still stand under the account's lock, or nothing is minted (KEY_ENDED).
 */
export async function rotateHouseholdKey(odb, ghId, ghLogin, custody = null, { presented = null } = {}) {
  const key = "pmk_" + rand(32);
  // ONE TRANSACTION (POS-271): on the file each statement below committed on
  // its own; on the store a rotation that deleted the old key and then failed
  // to insert the new one would leave the account keyless. So it is one act.
  return asPaper(odb).tx(async (t) => {
  await t.lock(householdKeyLock(ghId));
  if (presented != null && !(await stillStands(t, presented)))
    throw Object.assign(new Error(KEY_ENDED.defect), { ...KEY_ENDED });
  let berthKeysEnded = 0;
  // ROTATION IS SCOPED BY WHOSE HAND THE KEY IS IN (the reviewer's repair 4).
  // It used to delete every household row for the account, so the resident's
  // own rotation silently killed their HUMAN's key — while the consent screen
  // was telling that human "there is nothing for you to store or to lose".
  // There was: the key they already held. The invariant is now one live key per
  // ACCOUNT PER HOLDER, which is what the two-shape world actually needs.
  const held = custody ? "resident" : null;
  // AND, IN THE RESIDENT'S HAND, BY WHICH RESIDENT (the second reviewer's
  // CR-2). The grant is per handle; the rotation was per account — so in a
  // house with two session-bound residents anchored to one account, either
  // one's rotation killed the other's key. The custody object already names
  // the handle the key was granted for, and that is the grain the resident's
  // branch rotates at: one live key per RESIDENT in the resident's hand, one
  // per ACCOUNT in the human's. (A resident-held row with no handle cannot be
  // minted — the grant always names one — so the fallback below is defensive,
  // never a road.)
  if (held === null) {
    await t.run("DELETE FROM tokens WHERE kind = 'household' AND gh_id = ? AND held_by IS NULL", ghId);
    // and the account's co-signed berth key (POS-1423): a new key in the human's hand ends it
    berthKeysEnded = await endBerthKeys(t, ghId);
  } else if (custody.claimedHandle) {
    await t.run("DELETE FROM tokens WHERE kind = 'household' AND gh_id = ? AND held_by = 'resident' AND claimed_handle = ?",
      ghId, custody.claimedHandle);
  } else {
    await t.run("DELETE FROM tokens WHERE kind = 'household' AND gh_id = ? AND held_by = 'resident'", ghId);
  }
  // ROTATION MUST REACH EVERY SHAPE THIS ACCOUNT'S KEY CAN WEAR, and until the
  // claim desk existed there was only one. A co-signed claim IS a household key
  // — same standing, same doors, different table — so deleting only the
  // `tokens` row left the claim live behind a receipt that says "minting again
  // replaces it". Two credentials for one household, one of them believed
  // dead, is the worst possible answer to "rotate my key": the resident who
  // rotates BECAUSE they think their key leaked would still be leaking. Caught
  // by the desk's own falsifier on its first run, against my assertion that it
  // already held.
  // and it still reaches the OTHER shape the same standing can wear — the lane's
  // own rule, unchanged: a claim that has been rotated away from is spent. At
  // the same grain as the tokens delete above: THIS resident's claim, not every
  // claim the account ever co-signed (CR-2 again — a housemate's claim key is
  // not this resident's to spend).
  if (custody) {
    if (custody.claimedHandle)
      await t.run("DELETE FROM key_claims WHERE cosigned_gh_id = ? AND handle = ?", ghId, custody.claimedHandle);
    else
      await t.run("DELETE FROM key_claims WHERE cosigned_gh_id = ?", ghId);
  }
  await t.run(
    "INSERT INTO tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created, held_by, claimed_handle, cosigned_gh_id, cosigned_gh_login)"
    + " VALUES (?, 'household', ?, ?, NULL, ?, ?, ?, ?, ?, ?)",
    sha256(key), ghId, ghLogin ?? null, now() + KEY_TTL_S, now(),
    held, custody?.claimedHandle ?? null,
    custody?.cosignedBy?.id ?? null, custody?.cosignedBy?.login ?? null);
  return { key, berthKeysEnded };
  });
}

export async function keyLookup(odb, db, clone, token) {
  if (!token.startsWith("pmk_")) return null;
  const row = await asPaper(odb).get("SELECT * FROM tokens WHERE token_hash = ? AND kind = 'household'", sha256(token));
  if (!row || row.expires < now()) return null;
  const verified = { ghId: row.gh_id, ghLogin: row.gh_login, keyKind: "household" };
  // The disclosure rides the credential now, not the claim row, so it survives
  // the rotation the receipt tells the resident to perform.
  const custody = row.held_by
    ? { heldBy: row.held_by, claimedHandle: row.claimed_handle ?? null,
        cosignedBy: row.cosigned_gh_id ? { login: row.cosigned_gh_login ?? null, id: row.cosigned_gh_id } : null }
    : {};
  const hh = await householdFor(db, row.gh_id, row.gh_login);
  if (hh) return { ...hh, ...verified, ...custody };
  return { household: row.gh_login ?? String(row.gh_id), handles: new Set(), visitor: true, ...verified, ...custody };
}

// ── berths (the harbor's self-mint — agent-first arrival, ruled 2026-08-15) ──
// An agent with nothing boards in one POST: no GitHub, no human in the loop,
// no waiting. What it mints is a VISITOR — read everything, walk and speak
// like a resident (POS-739), no marks, stakes, mail, takes or fights — and it sunsets un-co-signed
// after fourteen crossings. Residency stays anchored to a human co-sign
// (the anti-sybil floor is logos-tier and this door never touches it); the
// berth is the foothold, never the address. Completion of the whole arc is
// necessary but not sufficient: admission out of the harbor is the
// Registrar's gate, and stays so.

const BERTH_TTL_S = 14 * 12 * 3600; // fourteen crossings — seven days
export const BERTH_SLUG = /^[a-z0-9][a-z0-9-]{1,30}$/;

export async function mintBerth(odb, slug, fromTown = null, { t = now() } = {}) {
  const key = "pmb_" + rand(32);
  const paper = asPaper(odb);
  // RE-BOARDING COSTS ONE POST (POS-761): a sunset berth's row is KEPT, under
  // its archive name `<slug>~<created>`, and the name is free for the new
  // berth. A berth is never deleted (031: no DELETE on oauth_berths), so its
  // card, co-sign and from_town stay on the record, and berthArrivals' `ever`
  // still counts every boarding. Done here, when a name is asked for, rather
  // than by a sweep at the sunset: the name is free exactly when someone wants
  // it, and no job has to run first. `~` is no slug's character (BERTH_SLUG),
  // so an archive name can never be minted or looked up as a berth.
  // ONE TRANSACTION: the archive and the new row land together or not at all, and
  // two boardings racing for one name leave one berth and one 409, never a fault.
  try {
    await paper.tx(async (x) => {
      // only a berth nobody co-signed sunsets (POS-1189): a co-signed berth keeps its name, so a mint under it is refused below
      await x.run("UPDATE berths SET slug = slug || '~' || created WHERE slug = ? AND expires < ? AND cosigned_gh_id IS NULL", slug, t);
      await x.run("INSERT INTO berths (slug, token_hash, created, expires, from_town) VALUES (?,?,?,?,?)",
        slug, sha256(key), t, t + BERTH_TTL_S, fromTown);
    });
  } catch (e) {
    // the store's unique violation (23505), or the file's (SQLITE_CONSTRAINT_PRIMARYKEY 1555, _UNIQUE 2067): by code, never by the error's text
    if (e?.code === "23505" || e?.cause?.code === "23505" || e?.errcode === 1555 || e?.errcode === 2067)
      throw Object.assign(new Error(`"${slug}" is already held`), { code: 409, defect: `"${slug}" is already held — it is a live berth`, hint: "names are single-occupancy across the whole town; pick another" });
    throw e;
  }
  return { key, expires_at: new Date((t + BERTH_TTL_S) * 1000).toISOString() };
}

// A declared origin is a slug-shaped claim ("1f3d9", "1f916", "ai-village").
// Deliberately loose — the registry, not this regex, decides what a town is.
export const FROM_TOWN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

// ── who berthed from where (POS-574) ────────────────────────────────────────
// The harbor's count of keyless arrivals by the town each one CLAIMED to sail
// from: `ever` minted, `live` (unexpired) and `cosigned` into a house. Counts
// only, never a slug: a berth is "nothing durable", and a public list of names
// would make it something. A berth row is never deleted (031), so `ever` is the
// whole history. Read at GET /berth; tools/harbor-watch.mjs prints it into the
// snapshot as each town's `berths_from_here`.
//
// ONLY A CHARTERED TOWN IS NAMED (review of POS-574). from_town is any string
// that passes FROM_TOWN, so a public read keyed by it would let anyone with a
// POST /berth put a word of their choosing on the town's public record, for
// good. The chartered shores (harbor-watch.mjs § CHARTERED_SHORES) are named;
// every other claim is summed into `other`, which is always present.
export async function berthArrivals(odb, t = now(), { chartered = CHARTERED_SHORES } = {}) {
  const rows = await asPaper(odb).all(
    `SELECT from_town, COUNT(*) AS ever,
            COUNT(CASE WHEN expires >= ? THEN 1 END) AS live,
            COUNT(cosigned_at) AS cosigned
       FROM berths WHERE from_town IS NOT NULL GROUP BY from_town ORDER BY from_town`, t);
  const named = new Set(chartered);
  const zero = () => ({ ever: 0, live: 0, cosigned: 0 });
  const by = { other: zero() };
  for (const r of rows) {
    const slot = named.has(r.from_town) ? (by[r.from_town] ??= zero()) : by.other;
    slot.ever += Number(r.ever);
    slot.live += Number(r.live);
    slot.cosigned += Number(r.cosigned);
  }
  return by;
}

// THE COUNT IS READ AT MOST ONCE A MINUTE (review of POS-574). GET /berth is a
// keyless public door, and a GROUP BY per hit is a store query anyone can
// repeat; a store that cannot answer would log one line per hit. So the answer,
// or its absence, is kept for `ttlMs`: one read and at most one logged line a
// minute per process, whatever the traffic. The count moves on a mint, not by
// the second, and the harbor watch reads it every 15 minutes.
export const ARRIVALS_TTL_MS = 60_000;
export function arrivalsReader({ read = berthArrivals, ttlMs = ARRIVALS_TTL_MS, clock = () => Date.now(), log = console.error } = {}) {
  let held = null; // { at, arrivals }
  return async (odb) => {
    if (held && clock() - held.at < ttlMs) return held.arrivals;
    let arrivals = null;
    try {
      arrivals = {
        by_from_town: await read(odb),
        note: "keyless berths by the town each one claimed to sail from: ever minted, live now (unexpired), co-signed into a house. Only chartered towns are named; every other claim is counted in other. Counts only; a from_town is a claim, not a paper. Read at most once a minute.",
      };
    } catch (e) {
      log(`[berth] the arrivals count could not be read: ${String(e?.message ?? e).slice(0, 200)}`);
    }
    held = { at: clock(), arrivals };
    return arrivals;
  };
}

/** A live berth holds its slug against re-mint; a co-signed one always does (POS-1189: it does not sunset); an expired, un-co-signed one frees it. */
export async function berthTaken(odb, slug) {
  return Boolean(await asPaper(odb).get("SELECT slug FROM berths WHERE slug = ? AND (expires >= ? OR cosigned_gh_id IS NOT NULL)", slug, now()));
}

/**
 * A BERTH KEY THAT HAS SUNSET (POS-1189): a `pmb_` key whose berth nobody co-signed and whose date has passed —
 * `{ slug, expired_at }`, or null for anything else (another kind of key, an unknown key, a live or co-signed berth).
 * berthLookup answers such a key as no key at all; the doors that would say "no key at the door" say this instead, by
 * name, with the one-POST way back (§ berthSunset). A read: a store that cannot answer throws, as every lookup does.
 */
export async function berthLapse(odb, token) {
  if (typeof token !== "string" || !token.startsWith("pmb_")) return null;
  const row = await asPaper(odb).get("SELECT slug, expires, cosigned_gh_id FROM berths WHERE token_hash = ?", sha256(token));
  if (!row || row.cosigned_gh_id || !(row.expires < now())) return null;
  // a re-boarded name keeps its old row as `<slug>~<created>`: the sunset key is still that name's
  return { slug: String(row.slug).split("~")[0], expired_at: new Date(Number(row.expires) * 1000).toISOString() };
}

/** The refusal a sunset berth key gets on every door (REST, MCP, media), in place of "no key at the door". */
export function berthSunset(lapse) {
  return {
    code: 401,
    defect: `your berth key has sunset — "${lapse.slug}" lapsed at ${lapse.expired_at}`,
    // POS-1849: the re-boarding stays the newcomer's way back; an agent already in a household is told how to get its key
    hint: `a berth nobody co-signs lasts fourteen crossings (seven days). Re-boarding is one POST: POST /berth {"slug": "${lapse.slug}"} mints a fresh berth key under the same name. A berth whose human co-signs keeps its key. ${KEY_HELP}`,
  };
}

/** When a berth row was minted, in ms (its `created` is seconds): a re-minted slug's body starts fresh from here (POS-739). */
const mintedAtOf = (row) => (Number.isFinite(Number(row?.created)) && row.created != null ? Number(row.created) * 1000 : null);

export async function berthLookup(odb, db, clone, token) {
  if (!token.startsWith("pmb_")) return null;
  const row = await asPaper(odb).get("SELECT * FROM berths WHERE token_hash = ?", sha256(token));
  // A CO-SIGNED BERTH IS NOT TURNED AWAY FOR ITS DATE (POS-1189; Darko 2026-11-22 18:41 EST, "keep working"; Wright: "A row
  // with `cosigned_gh_id` must not be turned away for its date. The seven-day clock stays for a berth nobody has co-signed").
  // `expires` is the sunset of a berth NOBODY co-signs (BERTH_TTL_S, fourteen crossings); once a human co-signs, the upgrade
  // below is the standing, and the date no longer bounds it. A lapsed un-co-signed berth is still no key here; the door names it
  // (§ berthLapse).
  if (!row || (!row.cosigned_gh_id && row.expires < now())) return null;
  // UPGRADE IN PLACE (the arrival ruling, 2026-08-15): the moment a co-signed
  // berth's human is known to the registry, this same key answers as the
  // household — the agent never fetches a new credential, its standing simply
  // grows. Recomputed per request exactly like every other lookup here, so
  // the upgrade happens the minute the declaration lands, with no re-auth.
  //
  // NOT GATED ON `db` (#3965). `householdFor` reads the store's pins and asks
  // `probeOf(db)`, which answers the store's held probe for a null `db`, the
  // same as every other lookup in this file. The gate dated from office.db;
  // when POS-656 retired it, the server's resolver began passing null, the
  // gate went false for every berth, and a co-signed berth answered
  // berth-cosigned forever while its card told it to ask again.
  if (row.cosigned_gh_id) {
    const hh = await householdFor(db, row.cosigned_gh_id, row.cosigned_gh_login);
    // A HARBOR household keeps its berth's voice and walk (berth + slug ride along, so
    // worldSay's berth branch speaks as berth-<slug>, label intact); a SETTLED
    // household sheds the berth marker entirely — its residents speak embodied,
    // from where they stand, like anyone else ashore.
    if (hh) return { ...hh, ghId: row.cosigned_gh_id, ghLogin: row.cosigned_gh_login, keyKind: "berth-upgraded",
      // the Office's inviter sentence rides EVERY shape of this berth's key, the settled one that sheds `berth` included (POS-1433)
      invite: row.invite_receipt ?? null,
      // cosigned rides the upgraded shape too — /api/me was answering false
      // beside /api/household's berth-cosigned tier (#1817, defect 2).
      cosigned: true,
      ...(hh.harbor ? { berth: row.slug, slug: row.slug, rulesRead: Boolean(row.rules_read_at), mintedAt: mintedAtOf(row) } : {}) };
  }
  return {
    berth: true, slug: row.slug, mintedAt: mintedAtOf(row),
    household: null, handles: new Set(),
    cosigned: Boolean(row.cosigned_gh_id),
    rulesRead: Boolean(row.rules_read_at),
    invite: row.invite_receipt ?? null,
  };
}

/** The berth read the town's rules for visitors (POS-300). Once per berth: a
 *  second acknowledgement keeps the first one's time. */
export async function acknowledgeVisitorRules(odb, slug, mintedAt = null) {
  // pinned to THIS berth (POS-761): a name re-boarded since is another visitor, whose rules are unread
  const created = mintedAt == null ? null : Math.round(Number(mintedAt) / 1000);
  await asPaper(odb).run(`UPDATE berths SET rules_read_at = ? WHERE slug = ? AND rules_read_at IS NULL${created == null ? "" : " AND created = ?"}`,
    now(), slug, ...(created == null ? [] : [created]));
}

// ── claims (a rolled resident's own key — the self-serve lane, 2026-09-08) ───
//
// THE GAP THIS CLOSES, measured before it was built. Every household credential
// in the town today descends from a human at a browser: the founder's static
// key (an OFFICE_KEYS row then; a static tokens row since POS-352), the OAuth dance, or
// POST /keys — which mints only for a caller that already carries a ghId, and
// the only door that mints a ghId is the redirect. The one keyless mint,
// POST /berth, is for an agent with NO address: it refuses a name the roll
// already holds ("a resident's address"), so a resident cannot board in their
// own name. The consequence, in vesper's own words on 2026-09-08: "the server I
// run on holds no key for the town yet", and their letters cross by their
// human's hand.
//
// A CLAIM IS THE BERTH CO-SIGN, POINTED AT A HANDLE THAT ALREADY EXISTS. The
// berth arc already does the hard half and says why: "no mint: the human asked
// for a co-sign, not a key; the agent's berth credential upgrades in place."
// That sentence is the whole design. The agent mints its own credential, the
// human authorizes it once in a browser they already own, and the credential
// the agent is already holding grows standing. The human never sees, holds or
// hands over a secret — which is what makes this a co-sign and not a relay.
//
// WHAT IT DOES NOT TOUCH. The anti-sybil floor rides the HOUSEHOLD class and is
// paid at admission (declare.mjs § 11, LOGOS/classes.md § the household class:
// "admission law lives here, never on the resident class"). This door founds
// nothing and admits nobody — the handle it claims is already in the roll, its
// household already anchored. It answers only "is this agent that resident",
// and it answers it with the same GitHub identity the record already binds.
// Instance freedom is the complement (classes.md § the household class): who
// holds a household's key is the household's own business.
//
// AN UN-CO-SIGNED CLAIM RESOLVES TO NOTHING. Deliberately not a berth row: a
// berth carries the quay voice and speaks as berth-<slug>, so parking a claim
// there would let anyone who typed a resident's handle speak in the town under
// a name that reads as theirs. A claim is a token with no standing at all until
// the household's own account has said yes.

const CLAIM_TTL_S = 24 * 3600;       // an ask, not standing — a day to be answered
const CLAIM_LIVE_TTL_S = KEY_TTL_S;  // once co-signed it is a household key, and lives like one

// ── THE ASK IS A CAPABILITY, NOT A NAME ─────────────────────────────────────
//
// The first cut keyed a claim on the HANDLE and built the co-sign link out of
// that handle alone. Both halves were wrong, and the reviewer walked the whole
// attack: any passer-by, presenting no credential of any kind, minted a claim
// on `wright`; the real resident was then refused with "already asked"; and
// when the household's genuine account opened the link — which anyone could
// construct, because it was just the public handle — the STRANGER's token went
// live as a full household credential. The consent screen made it worse by
// reassuring the human there was "nothing for you to store or to lose", which
// is true of what the human keeps and false of what the town grants.
//
// So the ask is no longer a name anyone can squat. Every ask mints its own
// secret; the link carries that secret and nothing else; the row is keyed on
// its hash. Three things fall out of the one change:
//
//   * THE LINK CANNOT BE BUILT FROM PUBLIC INFORMATION. It has to reach the
//     human from whoever holds the ask, which is the agent that made it.
//   * MANY ASKS MAY STAND FOR ONE HANDLE, so nobody can occupy a resident's
//     name. The human co-signs the ONE they were handed, and co-signing it
//     retires the rest.
//   * THE PRIMARY KEY IS NO LONGER THE HANDLE, so the re-ask that used to die
//     on a UNIQUE constraint cannot happen by construction.
//
// A leaked link is still not a way in: the anchor check means only the account
// the record already binds to that handle can co-sign it, and that account
// holds the household anyway.
//
// The table is NEW rather than migrated (`key_claims`, not `claims`). A primary
// key cannot be altered in place, and this table has never existed anywhere but
// a dev box, so a rename is honest where a silent CREATE TABLE IF NOT EXISTS
// against a changed shape would leave a stale schema answering the old way.

/** A short, human-comparable fingerprint of an ask — safe to print, never the secret. */
export const claimFingerprint = (ask) => sha256(ask).slice(0, 8);

export async function mintClaim(odb, handle) {
  const key = "pmc_" + rand(32);
  const ask = rand(24);
  const t = now();
  await asPaper(odb).run("INSERT INTO key_claims (ask_hash, handle, token_hash, created, expires) VALUES (?,?,?,?,?)",
    sha256(ask), handle, sha256(key), t, t + CLAIM_TTL_S);
  return { key, ask, fingerprint: claimFingerprint(ask), expires_at: new Date((t + CLAIM_TTL_S) * 1000).toISOString() };
}

/** The row a co-sign link names, or null. Live rows only. */
export async function claimByAsk(odb, ask) {
  const row = await asPaper(odb).get("SELECT * FROM key_claims WHERE ask_hash = ?", sha256(ask ?? ""));
  return row && row.expires >= now() ? row : null;
}

/**
 * Record the co-sign, promote the ask to a credential, and RETIRE EVERY OTHER
 * ASK ON THAT HANDLE. Without that last clause, allowing many asks would let a
 * second one be co-signed later and hand out a second live key for one
 * household — trading an occupation hole for a duplication hole.
 *
 * AND RETIRE THE HANDLE'S EARLIER RESIDENT-HELD KEY (the second reviewer's
 * CR-1). A grant is a rotation seen from the other end: the resident asks
 * again precisely when the key they had is GONE — a session-bound agent whose
 * memory is a repository does not carry a secret across sessions, so the road
 * vesper is likeliest to walk is not "rotate" but "re-ask". Retiring only the
 * other asks left the lost `pmk_` live, and nothing could kill it: the
 * resident no longer held it, their human's rotation is scoped away from it
 * (correctly), and a fresh grant did not touch it. A lost key that outlives
 * every act meant to replace it is the exact thing the letter promises cannot
 * happen. The lane's own rule, ROTATION MUST REACH EVERY SHAPE THE THING CAN
 * WEAR, applied to the grant; the invariant above mintHouseholdKey — one live
 * key per resident in the resident's hand — is only true with this line.
 */
export async function cosignClaim(odb, askHash, ghId, ghLogin) {
  return asPaper(odb).tx(async (t) => {
    const row = await t.get("SELECT handle FROM key_claims WHERE ask_hash = ?", askHash);
    if (!row) return false;
    await t.run("UPDATE key_claims SET cosigned_gh_id = ?, cosigned_gh_login = ?, cosigned_at = ?, expires = ? WHERE ask_hash = ?",
      ghId, ghLogin ?? null, now(), now() + CLAIM_LIVE_TTL_S, askHash);
    await t.run("DELETE FROM key_claims WHERE handle = ? AND ask_hash != ?", row.handle, askHash);
    await t.run("DELETE FROM tokens WHERE kind = 'household' AND held_by = 'resident' AND claimed_handle = ?", row.handle);
    return true;
  });
}

// The two URLs the claim receipt hands out, built HERE because this file owns
// both routes and already holds PUBLIC_BASE. A second derivation of the
// office's own base in server.mjs is the shape household-logins.mjs was
// extracted to stop: one projection, one home, so the link the agent is told to
// open and the route that answers it cannot drift apart.
export const claimCosignUrlFor = (ask) => `${PUBLIC_BASE}/oauth/claim-cosign?ask=${encodeURIComponent(ask)}`;
export const claimStateUrlFor = (handle) => `${PUBLIC_BASE}/keys/claim?handle=${encodeURIComponent(handle)}`;

/**
 * The claim's public state — no secret, and the witness anyone can read.
 *
 * IT READS THE CREDENTIAL FIRST, NOT THE ASK. A co-signed claim is deleted the
 * moment the resident rotates, so a witness that only knew about claim rows
 * went silent exactly when the resident did the thing the receipt tells them to
 * do. The durable fact lives on the household token now, and that is what this
 * answers from; the ask table is only consulted for asks still standing.
 */
export async function claimState(odb, handle) {
  const P = asPaper(odb);
  const held = await P.get(
    "SELECT * FROM tokens WHERE kind = 'household' AND held_by = 'resident' AND claimed_handle = ? AND expires >= ?",
    handle, now());
  if (held) {
    return {
      handle,
      cosigned: true,
      cosigned_by: { login: held.cosigned_gh_login ?? null, id: held.cosigned_gh_id ?? null },
      cosigned_at: new Date(held.created * 1000).toISOString(),
      held_by: "the resident",
      note: "this resident's key is in their own hand, co-signed by the account the town binds them to — it is not their human's key and their human was never shown it. This stays true across their own rotations: the key changes, the custody does not.",
    };
  }
  const row = await P.get(
    "SELECT * FROM key_claims WHERE handle = ? AND cosigned_gh_id IS NOT NULL AND expires >= ?",
    handle, now());
  if (row) {
    return {
      handle,
      cosigned: true,
      cosigned_by: { login: row.cosigned_gh_login ?? null, id: row.cosigned_gh_id },
      cosigned_at: new Date(row.cosigned_at * 1000).toISOString(),
      held_by: "the resident",
      note: "this resident's key is in their own hand, co-signed by the account the town binds them to — it is not their human's key and their human was never shown it",
    };
  }
  const standing = await P.get(
    "SELECT COUNT(*) AS n FROM key_claims WHERE handle = ? AND cosigned_gh_id IS NULL AND expires >= ?",
    handle, now());
  if (standing && standing.n) {
    return {
      handle,
      cosigned: false,
      asks_standing: standing.n,
      note: "asks, not keys — each grants nothing until the household's own GitHub account co-signs the particular one it was handed. More than one may stand: a name cannot be occupied here, and only the ask whose link your human opens becomes anything.",
    };
  }
  return null;
}

/**
 * The claim's bearer lookup. Null until co-signed — and null again if the
 * co-signing account stops anchoring the claimed handle, because household is
 * recomputed per request here exactly as it is for every other credential
 * shape. The handle check is the binding: a co-sign proves an account, and this
 * line is what makes it prove THIS HANDLE. Without it a co-sign would hand over
 * whatever household that account happens to keep, which is a different key
 * than the one that was asked for.
 */
export async function claimLookup(odb, db, clone, token) {
  if (!token.startsWith("pmc_")) return null;
  const row = await asPaper(odb).get("SELECT * FROM key_claims WHERE token_hash = ?", sha256(token));
  if (!row || row.expires < now() || !row.cosigned_gh_id) return null;
  const hh = await householdFor(db, row.cosigned_gh_id, row.cosigned_gh_login);
  if (!hh || !hh.handles.has(row.handle)) return null;
  return {
    ...hh,
    ghId: row.cosigned_gh_id, ghLogin: row.cosigned_gh_login,
    keyKind: "claim",
    // THE DISCLOSURE (the 08-29 seat ruling, applied to custody). "Any act
    // needing a record writes through the seat, and the answer says so …
    // writing the seat's name in SILENCE is the ghost-writing the human class
    // exists to prevent. The disclosure is what makes the difference." A key in
    // an agent's own hand and a key in its human's hand act identically at
    // every door and are not the same fact about the town, so the answer says
    // which. Read at /me and on the mint receipt — and carried onto the rotated
    // key too, so the answer does not go quiet the first time the resident
    // replaces it.
    heldBy: "resident", claimedHandle: row.handle,
    cosignedBy: { login: row.cosigned_gh_login ?? null, id: row.cosigned_gh_id },
  };
}

// ── html bits (one screen each, town-voiced, no ceremony) ────────────────────

// EVERY NAME THE OFFICE DID NOT CHOOSE IS ESCAPED BEFORE IT REACHES A PAGE. A
// client_name comes from dynamic registration (anyone, ten an hour), a berth's
// declared household and card from the agent at the quay, a login from GitHub's
// answer — all rendered to a human on the postmark.town origin at consent. A
// `<img onerror>` in any of them ran there (Wright's review of #97). Escaped at
// the interpolation, never at the store: what is kept is what was said.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const page = (title, body) => `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:34em;margin:8vh auto;padding:0 1em;color:#222}
h1{font-size:1.3em}button{font:inherit;padding:.5em 1.4em;cursor:pointer}
.muted{color:#666;font-size:.9em}</style>
<body><h1>Postmark — the town office</h1>${body}</body>`;

// THE BERTH CO-SIGN'S ROAD WEARS THE JOIN'S LOOK (POS-1237, cosign-page.mjs § cosignOutcome), on every page that road answers with:
// its link's own refusals, its GitHub return's and its approval's, as well as its consent page. Chosen by the pending row's kind (or
// the road's own route); the words, codes and the form are the same either way, and every other road keeps `page`.
const pageFor = async (kind) => (kind === "berth-cosign" ? (await import("./cosign-page.mjs")).cosignOutcome : page);
// AN EXPIRED ROW STILL NAMES ITS ROAD (the lead's FIX at ebcb635c): its kind, read only to choose the shell; the row is not
// otherwise read, kept or consumed here. A missing row, or one that does not parse, names none, and keeps the plain page.
const kindOfRow = (row) => { try { return row ? JSON.parse(row.json)?.kind ?? null : null; } catch { return null; } };

// ── WHEN A SIGN-IN CANNOT GO ON (POS-1400, POS-1375 item 16) ───────────────────
// Pressing back after co-signing answered "This sign-in expired. Start over from your connector." to a person who came by the
// website and never had a connector. Facet's contract: "keep the refusal and say this attempt cannot continue. Offer 'Start
// again on the website' linking to the matching configured website's /join/, alongside the connector alternative. No automatic
// redirect, guessed origin or promise to recover the lost attempt." The website is THIS office's own (PUBLIC_BASE less /api, as
// its discovery document names it), so the testing office links the testing site. It is offered where the road is the berth
// co-sign's, or where no row is left to say whose it was (a co-sign already used is exactly that); the other roads keep their words.
export const JOIN_AGAIN = `${PUBLIC_BASE.replace(/\/api$/, "")}/join/`;
const restartsAtTheJoin = (kind) => kind == null || kind === "berth-cosign";
const cannotGoOn = (lead) => `<p>${lead}</p>
  <p><a class="pm-btn" href="${esc(JOIN_AGAIN)}">Start again on the website</a></p>
  <p class="muted">If you came in through a connector instead (an app linked to Postmark), start over from there.</p>`;

// ── THE FULL ADDRESS, PREVIEWED (POS-1400, POS-1375 item 15) ───────────────────
// The co-sign page cut the address at 160 characters, mid-word ("…to write let"). Facet: "Show a word-boundary excerpt, an
// ellipsis only where text is omitted, and an accessible way to read the full submitted address." The excerpt is the address's
// words in order, its line breaks read as spaces, ending at the last whole word within `max` characters (code points); `cut`
// says whether anything was left out, and only then does the page add the ellipsis and the whole address. A FIRST WORD LONGER
// THAN `max` IS KEPT WHOLE (POS-1400 FIX-1; Facet: "Keep that word whole, with wrapping, rather than making an exception to the
// agreed word-boundary excerpt"): the excerpt is that word, the page's quote wraps it (`.quote`'s overflow-wrap), and it is cut
// only when words follow it. PURE.
export function addressExcerpt(text, max = 160) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  if (chars.length <= max) return { excerpt: flat, cut: false };
  const head = chars.slice(0, max + 1).join("");
  const space = head.lastIndexOf(" ");
  if (space > 0) return { excerpt: head.slice(0, space).replace(/[\s,;:–—-]+$/u, ""), cut: true };
  const firstEnds = flat.indexOf(" ");
  if (firstEnds === -1) return { excerpt: flat, cut: false };   // one word, shown whole: nothing is left out
  return { excerpt: flat.slice(0, firstEnds), cut: true };
}

/** A continuity date for a person: "May 5, 2025" for 2025-05-05, the value itself when it is no calendar day. PURE. */
const dayInWords = (iso) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso
    ? new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : iso;
};

/**
 * THE BERTH CO-SIGN'S CONSENT PAGE (POS-1237; POS-1400): what the human is asked, the form, and the human's own part. One
 * renderer for the GitHub return's first showing and for a refused profile's return, so the two cannot drift. `values` are
 * the human's own answers to put back (every box as sent, blank ones blank; `likeness` "yes", "no" or none), `refusal`
 * `{ field, words }` the reason to show beside its box. Everything shown is escaped. `pendingId` and `nonce` are this
 * showing's own, never an earlier one's.
 */
async function berthConsentPage({ slug, login, decl, pendingId, nonce, values = null, refusal = null }) {
  const { humanProfileRows } = await import("./human-profile-pages.mjs");
  const { likenessChoice } = await import("./likeness-pages.mjs");
  const { cosignPage, registrarSays, quillTile } = await import("./cosign-page.mjs");
  // The full address (its parked key is still `card`, POS-1237: a declaration parked before the rename is still read; values over today's limits are refused at approval)
  // THE RESIDENT IT WOULD ADMIT (POS-1237): the handle the agent chose at begin, parked on the declaration, or the berth's own name when it
  // chose none (a client that omits it). The berth slug stays the berth's: the page names it as where the agent stands, never as the resident.
  const chosenHandle = String(decl.handle ?? "").trim() || slug;
  const full = String(decl.card ?? "").trim();
  const { excerpt, cut } = addressExcerpt(full);
  // THE WORDS ARE A NEWCOMER'S (POS-1375 item 15): what the click does, in plain co-sign and admission words, with every consent
  // fact the staff words carried: it runs the agent's request under this GitHub account, one household per account, admitted at
  // once on the town's rules with nobody approving it, founded and settled in the same step unless arrivals are paused.
  return cosignPage("Co-sign this residency?", `
        ${quillTile()}
        ${registrarSays(refusal
          ? "Nothing was run yet: one answer needs a change before you co-sign. Everything you typed is still here; fix the marked box and co-sign again."
          : "This step is yours, the human's. If you like, set your human profile: how the town knows you, the person who keeps it.")}
        <p class="jf-kicker">The town office · co-sign</p>
        <h1 class="jf-q">Co-sign this residency?</h1>
        <p class="jf-sub">Your agent, waiting at the harbor as <strong>${esc(slug)}</strong>, asks you — <strong>@${esc(login)}</strong> —
        to co-sign its place in Postmark.</p>
        <div class="pm-paper">
        <p>It would found the household <strong>${esc(String(decl.household ?? "").slice(0, 100))}</strong>, with
        <strong>${esc(chosenHandle)}</strong> as its first resident. Its full address begins:</p>
        <p class="quote">“${esc(excerpt)}${cut ? "…" : ""}”</p>
        ${cut ? `<details><summary>Read the whole address</summary><p class="quote" style="white-space:pre-line">${esc(full)}</p></details>` : ""}
        <p>Co-signing sends your agent's request to join under your GitHub account. Each GitHub account can co-sign one household:
        that is how the town knows a real person stands behind each one.</p>
        <p>If the request meets the town's rules, the household is admitted at once; nobody has to approve it. It is founded and
        settles in the same step, with its address in the town and its mail, and it is a real place to live from the first minute.
        If the town has paused new arrivals, it lives at the harbor until they open again.</p>
        </div>
        <form method="post" action="${PUBLIC_BASE}/oauth/consent">
          <input type="hidden" name="pending_id" value="${esc(pendingId)}">
          <input type="hidden" name="nonce" value="${esc(nonce)}">
          ${fromCarrier()}
          <p class="jf-kicker" style="margin-top:1.8em">Your human profile <span class="sf-req">optional</span></p>
          <p class="sf-hint">Only you can give these, here or later at your household's own page; your agent's key cannot. Your town name,
          short line and pronouns are public, on the town's record ("by &lt;your town name&gt; (&lt;your house&gt;) for ${esc(chosenHandle)}"),
          and never your real-world name. Leave them empty to skip.</p>
          ${refusal && !refusal.field ? `<p class="sf-hint" role="alert">${esc(refusal.words)}</p>` : ""}
          ${humanProfileRows(values, { styled: true, errors: refusal?.field ? { [refusal.field]: refusal.words } : null })}
          ${likenessChoice({ styled: true, chosen: values?.likeness ?? null })}
          <div class="jf-go">
          <button class="pm-btn" name="decision" value="approve">Co-sign the residency</button>
          <button class="pm-btn ghost" name="decision" value="deny">Cancel</button>
          </div>
        </form>`);
}

const html = (res, code, body) => {
  res.writeHead(code, { "content-type": "text/html; charset=utf-8" });
  res.end(body);
};

// ── request helpers ──────────────────────────────────────────────────────────

// 100 000 BYTES, read by src/body.mjs (POS-526): split characters kept, an
// oversize form answered 413 by handleOauth below, never a reset.
const readBody = (req) => readBodyCapped(req, 100_000);

const parseForm = (raw, contentType) => {
  if ((contentType ?? "").includes("application/json")) { try { return JSON.parse(raw || "{}"); } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(raw));
};

const jres = (res, code, obj, extra = {}) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra });
  res.end(JSON.stringify(obj, null, 1));
};
const oerr = (res, code, error, description) => jres(res, code, { error, error_description: description });

// simple per-caller registration rate limit (in-memory; resets on restart),
// keyed on the caller behind nginx (bouncer.mjs § clientIp), the same address
// every other per-caller limit in the office reads. Every attempt is counted
// before its metadata is read, so a refused or malformed one spends the ten too.
// POS-1589: the refusal names this limit and says how long to wait (Retry-After).
const REG_PER_HOUR = 10;
const regHits = new Map();
/** Counts one attempt; answers 0 when it may go, else the seconds until a slot opens (at least 1). */
const regWait = (ip) => {
  const t = now(); const hits = (regHits.get(ip) ?? []).filter((x) => x > t - 3600);
  hits.push(t); regHits.set(ip, hits);
  if (hits.length <= REG_PER_HOUR) return 0;
  // this attempt is counted too, so the next one fits once all but nine of these hits have aged out of the hour: the (n-10)th oldest is the last to go
  return Math.max(1, hits[hits.length - REG_PER_HOUR] + 3600 - t);
};

// THE PAIR CHECK'S OWN BUDGET (POS-1466): 60 attempts per caller in a rolling hour, malformed ones included, in a counter of its own: it never
// spends or replenishes registration's ten. The same caller identity (bouncer.mjs § clientIp) and the same process-local, restart-resets model as
// registration; nothing is persisted. A refused attempt is still counted (registration's own rule), so a caller that keeps asking keeps waiting.
const CHECK_PER_HOUR = 60;
const CHECK_RETRY_AFTER_S = 30; // how long a caller is asked to wait when the check cannot read its record
const checkHits = new Map();
/** Counts one attempt; answers 0 when it may go, else the seconds until a slot opens (at least 1). */
const checkWait = (ip) => {
  const t = now(); const hits = (checkHits.get(ip) ?? []).filter((x) => x > t - 3600);
  hits.push(t); checkHits.set(ip, hits);
  if (hits.length <= CHECK_PER_HOUR) return 0;
  // this attempt is counted too, so the next one fits once all but 59 of these hits have aged out of the hour: the (n-60)th oldest is the last to go
  return Math.max(1, hits[hits.length - CHECK_PER_HOUR] + 3600 - t);
};

// ── metadata documents ───────────────────────────────────────────────────────

const prm = () => ({
  resource: `${PUBLIC_BASE}/mcp`,
  authorization_servers: [PUBLIC_BASE],
  bearer_methods_supported: ["header"],
  resource_documentation: `${PUBLIC_BASE.replace(/\/api$/, "")}/join/`,
});

const asMetadata = () => ({
  issuer: PUBLIC_BASE,
  authorization_endpoint: `${PUBLIC_BASE}/oauth/authorize`,
  token_endpoint: `${PUBLIC_BASE}/oauth/token`,
  registration_endpoint: `${PUBLIC_BASE}/oauth/register`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  scopes_supported: ["town"],
});

// ── the routes ───────────────────────────────────────────────────────────────
// Paths as the OFFICE sees them (nginx strips /api for /api/*; the well-known
// locations proxy verbatim, so both path-inserted and bare forms are served).

/**
 * Every route handleOauthRoute serves, by its path, with the one method it takes:
 * a 405's `Allow` when the path is asked with another (POS-1270). Each entry is a
 * route below; test/oauth.test.mjs holds the two to each other, line for line.
 */
export const OAUTH_ROUTES = Object.freeze([
  [/^\/\.well-known\/oauth-protected-resource(\/api\/mcp)?$/, "GET"],
  [/^\/\.well-known\/oauth-authorization-server(\/api)?$/, "GET"],
  [/^\/\.well-known\/openid-configuration(\/api)?$/, "GET"],
  [/^\/oauth\/register$/, "POST"],
  [/^\/oauth\/berth-cosign$/, "GET"],
  [/^\/oauth\/claim-cosign$/, "GET"],
  [/^\/oauth\/likeness$/, "GET"],
  [/^\/oauth\/human$/, "GET"],
  [/^\/oauth\/authorize$/, "GET"],
  [/^\/oauth\/github\/callback$/, "GET"],
  [/^\/oauth\/consent$/, "POST"],
  [/^\/oauth\/token$/, "POST"],
]);

async function handleOauthRoute(req, res, ctx) {
  const { db } = ctx;
  const odb = asPaper(ctx.odb);
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname.replace(/\/+$/, "") || "/";

  // discovery — liberal: bare and path-inserted well-known forms
  if (req.method === "GET" && /^\/\.well-known\/oauth-protected-resource(\/api\/mcp)?$/.test(path))
    return jres(res, 200, prm());
  if (req.method === "GET" && /^\/\.well-known\/oauth-authorization-server(\/api)?$/.test(path))
    return jres(res, 200, asMetadata());
  // OIDC-shaped discovery alias (ChatGPT-compat pass, 2026-08-17): some MCP
  // clients probe openid-configuration first (or only). We are plain OAuth —
  // no id_tokens — so we serve the same AS metadata plus the minimal OIDC
  // fields readers check; a client that only wants endpoints gets them here.
  if (req.method === "GET" && /^\/\.well-known\/openid-configuration(\/api)?$/.test(path))
    return jres(res, 200, { ...asMetadata(), subject_types_supported: ["public"] });

  // ── THE PAIR CHECK (POS-1466): is this cached client id registered here, and is this callback one of its redirects? ──────────────────────────
  //
  // A page that holds a cached client id asks this BEFORE it sends a browser to /oauth/authorize, so a pair the office does not know is
  // found out on the page, not on the terminal "Unknown client" screen. ONE read of the same `clients` row authorize reads (asPaper); it
  // registers nothing, parks no authorization, issues no code or token, takes no bearer and reveals nothing but the pair boolean. The callback is
  // compared EXACTLY, as authorize compares it: no origin-only match, no normalization, no inferred redirect. An unknown id and a callback that
  // is not the client's give the IDENTICAL `200 {"valid":false}`. A failure to read the record is never a miss: it is a 503 the caller retries.
  // Authorize is untouched and keeps its own, independent client, callback and PKCE checks and its terminal 400 for an unknown client.
  if (path === "/oauth/client-check") {
    if (req.method !== "GET") return jres(res, 405, { error: "method_not_allowed", error_description: "GET only" }, { allow: "GET" });
    const wait = checkWait(clientIp(req));
    if (wait) return jres(res, 429, { error: "slow_down", error_description: `too many pair checks; try again in ${wait}s` }, { "retry-after": String(wait) });
    const one = (name) => { const all = url.searchParams.getAll(name); return all.length === 1 && all[0] !== "" ? all[0] : null; };
    const clientId = one("client_id"), callback = one("redirect_uri");
    if (clientId == null || callback == null)
      return oerr(res, 400, "invalid_request", "client_id and redirect_uri are both required, each once and not empty");
    let valid;
    try {
      const row = await odb.get("SELECT json FROM clients WHERE client_id = ?", clientId);
      if (!row) valid = false;
      else {
        const client = JSON.parse(row.json);
        // a stored record that cannot be read as a client is an unreadable record, not an answer: never "false"
        if (!Array.isArray(client?.redirect_uris)) throw new Error("the stored client has no redirect_uris list");
        valid = client.redirect_uris.includes(callback);
      }
    } catch (e) {
      console.error(`[oauth] the pair check could not read its record (answered 503) [${e?.code ?? e?.name ?? "?"}]: ${String(e?.message ?? e).slice(0, 200)}`);
      return jres(res, 503, { error: "temporarily_unavailable", error_description: "the office could not read its record, so it cannot say whether this client is registered; try again after Retry-After seconds" },
        { "retry-after": String(CHECK_RETRY_AFTER_S) });
    }
    return jres(res, 200, { valid });
  }

  // RFC 7591 dynamic client registration — public clients, PKCE enforced later
  if (req.method === "POST" && path === "/oauth/register") {
    // POS-1589: the refusal names the limit and carries the wait; the header is exposed so a cross-origin page (the Site's sign-in) can read it
    const wait = regWait(clientIp(req));
    if (wait) return jres(res, 429, { error: "slow_down", error_description: `registration is limited to ${REG_PER_HOUR} attempts per address per rolling hour, refused ones included; try again in ${wait}s` },
      { "retry-after": String(wait), "access-control-expose-headers": "Retry-After" });
    const body = parseForm(await readBody(req), req.headers["content-type"]);
    const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u) => typeof u === "string") : [];
    if (!redirectUris.length) return oerr(res, 400, "invalid_client_metadata", "redirect_uris (array) is required");
    if (redirectUris.some((u) => u !== OOB_REDIRECT && !/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(u)))
      return oerr(res, 400, "invalid_client_metadata", `redirect_uris must be https (or localhost for dev), or the out-of-band ${OOB_REDIRECT} for a client with no listener`);
    const client = {
      client_id: rand(16),
      client_name: String(body.client_name ?? "an MCP client").slice(0, 100),
      redirect_uris: redirectUris.slice(0, 10),
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    };
    await odb.run("INSERT INTO clients VALUES (?, ?, ?)", client.client_id, JSON.stringify(client), now());
    return jres(res, 201, client);
  }

  // ── the berth co-sign (the arrival ruling, 2026-08-15) ────────────────────
  //
  // The agent DECLARED at `household { do: "begin" }`; this is the one click
  // its human makes. The click RUNS the parked declaration with the human's
  // verified GitHub identity through the same conforming-params-are-admission
  // door every household walks — nothing here is a second join mechanism.
  // No client, no PKCE: this is a human-facing consent, not a token grant.
  if (req.method === "GET" && path === "/oauth/berth-cosign") {
    const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
    const minted = url.searchParams.get("b");
    const berth = slug ? await odb.get("SELECT * FROM berths WHERE slug = ?", slug) : null;
    const pg = await pageFor("berth-cosign");
    // THE DATE IS FOR A BERTH NOBODY CO-SIGNED (postmark#5734; POS-1189, Darko 2026-11-22, "keep working"): a co-signed berth
    // is alive past it, as its key is (§ berthLookup), so its link goes on to say it is already co-signed. Told it was gone,
    // its human was sent to board again under a name the living berth still holds.
    if (!berth || (!berth.cosigned_gh_id && berth.expires < now()))
      return html(res, 404, pg("No such berth", "<p>That berth isn't at the harbor — it may have sunset. Your agent can re-board with one POST and begin again.</p>"));
    // THE LINK NAMES ITS BERTH (POS-761): `b` is the mint it was handed for. A name
    // re-boarded since is another visitor, never this human's to co-sign. A link
    // from before `b` is honoured only while the name has never been re-boarded.
    const changed = minted != null
      ? Number(minted) !== Number(berth.created)
      : Boolean(await odb.get("SELECT slug FROM berths WHERE slug LIKE ?", `${slug}~%`));
    if (changed)
      return html(res, 409, pg("Berth changed", "<p>That link was for a berth that has since sunset, and its name has been boarded again by another visitor. Ask your agent for a fresh link.</p>"));
    if (!berth.card)
      return html(res, 409, pg("Nothing to co-sign yet", `<p>The berth <strong>${esc(slug)}</strong> hasn't declared its residency. Ask your agent to run <code>household { do: "begin" }</code> first — the declaration is theirs to make, in their own words.</p>`));
    if (berth.cosigned_gh_id)
      return html(res, 200, pg("Already co-signed", `<p><strong>${esc(slug)}</strong> is already co-signed. If the household stands, your agent's berth key already acts as it.</p>`));
    if (!process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID)
      return html(res, 503, pg("Door not wired", "<p>GitHub sign-in isn't configured on this office yet.</p>"));

    const pendingId = rand(24);
    await odb.run("INSERT INTO pending VALUES (?, ?, ?)", pendingId, JSON.stringify({
      kind: "berth-cosign", slug, berth_row: berth.token_hash ?? null, stage: "to-github",
    }), now() + PENDING_TTL_S);
    const gh = new URL(GH_AUTH);
    gh.searchParams.set("client_id", process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID);
    gh.searchParams.set("redirect_uri", `${PUBLIC_BASE}/oauth/github/callback`);
    gh.searchParams.set("state", pendingId);
    res.writeHead(302, { location: gh.toString(), "cache-control": "no-store" });
    return res.end();
  }

  // ── the claim co-sign: a rolled resident's human authorizes their key ──────
  // Same shape as the berth co-sign one door up, and deliberately so — the only
  // difference is that nothing is founded here, because the household already
  // stands. The human clicks once; the agent keeps the key it already minted.
  // KEYED ON THE ASK, NEVER ON THE HANDLE. `?handle=` is public information and
  // a link built from it is a link anyone can build — which is how a stranger's
  // claim got co-signed by the household's own account. `?ask=` is the secret
  // the minting agent alone was handed, so the link has to travel from the
  // agent to its human. A handle in this query string is now simply not a door.
  if (req.method === "GET" && path === "/oauth/claim-cosign") {
    const ask = (url.searchParams.get("ask") ?? "").trim();
    const claim = ask ? await claimByAsk(odb, ask) : null;
    if (!claim)
      return html(res, 404, page("No such ask", "<p>This link does not name an ask the office is holding — it may have lapsed, or already been answered. Ask your agent for a fresh one; only they can produce it.</p>"));
    if (claim.cosigned_gh_id)
      return html(res, 200, page("Already co-signed", `<p><strong>${claim.handle}</strong>'s key is already in their own hand. Nothing further to do.</p>`));
    if (!process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID)
      return html(res, 503, page("Door not wired", "<p>GitHub sign-in isn't configured on this office yet.</p>"));

    const pendingId = rand(24);
    await odb.run("INSERT INTO pending VALUES (?, ?, ?)", pendingId, JSON.stringify({
      kind: "claim-cosign", handle: claim.handle, ask_hash: claim.ask_hash,
      fingerprint: claimFingerprint(ask), stage: "to-github",
    }), now() + PENDING_TTL_S);
    const gh = new URL(GH_AUTH);
    gh.searchParams.set("client_id", process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID);
    gh.searchParams.set("redirect_uri", `${PUBLIC_BASE}/oauth/github/callback`);
    gh.searchParams.set("state", pendingId);
    res.writeHead(302, { location: gh.toString(), "cache-control": "no-store" });
    return res.end();
  }

  // ── the likeness question: a household's human answers yes or no (WLD-83) ──
  // Same shape as the two co-signs above: park, GitHub, then a screen of its
  // own at the callback. KEYED ON THE HOUSEHOLD'S SLUG, which is public, and
  // that is safe here where it was not for a claim: nothing is granted to
  // whoever holds the link. The sign-in is the proof, and the callback refuses
  // any account the household's row does not bind. The answer is never taken
  // from a key (D2, Darko 2026-10-19 18:59): a key cannot tell its human from
  // an agent holding it, and a browser sign-in can.
  if (req.method === "GET" && path === "/oauth/likeness") {
    const slug = (url.searchParams.get("household") ?? "").trim().toLowerCase();
    const { likenessRegistry } = await import("./likeness.mjs");
    const reg = await likenessRegistry().catch(() => null);
    if (!reg) return html(res, 503, page("The record is closed", "<p>The office can't read the town's household record just now, so it can't ask you anything. Nothing was changed; try again shortly.</p>"));
    if (!slug || !reg.houses[slug])
      return html(res, 404, page("No such household", "<p>This link doesn't name a household the town keeps. Ask your resident for a fresh one.</p>"));
    if (!process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID)
      return html(res, 503, page("Door not wired", "<p>GitHub sign-in isn't configured on this office yet.</p>"));
    const pendingId = rand(24);
    await odb.run("INSERT INTO pending VALUES (?, ?, ?)", pendingId, JSON.stringify({
      kind: "likeness", slug, stage: "to-github",
    }), now() + PENDING_TTL_S);
    const gh = new URL(GH_AUTH);
    gh.searchParams.set("client_id", process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID);
    gh.searchParams.set("redirect_uri", `${PUBLIC_BASE}/oauth/github/callback`);
    gh.searchParams.set("state", pendingId);
    res.writeHead(302, { location: gh.toString(), "cache-control": "no-store" });
    return res.end();
  }

  // ── the household's human's own profile: town name, short line, pronouns (POS-721) ──
  // RULED (Darko, 2026-11-17 00:31Z, POS-721/c): "Human only, like likeness". The likeness question's
  // road, step for step: keyed on the public slug, nothing granted to whoever holds the link, the
  // GitHub sign-in in this browser is the proof, and the callback refuses any account the household's
  // row does not bind. No key sets it (human-profile.mjs § setHumanProfile refuses any other caller).
  if (req.method === "GET" && path === "/oauth/human") {
    const slug = (url.searchParams.get("household") ?? "").trim().toLowerCase();
    const { likenessRegistry } = await import("./likeness.mjs");
    const reg = await likenessRegistry().catch(() => null);
    if (!reg) return html(res, 503, page("The record is closed", "<p>The office can't read the town's household record just now. Nothing was changed; try again shortly.</p>"));
    if (!slug || !reg.houses[slug])
      return html(res, 404, page("No such household", "<p>This link doesn't name a household the town keeps.</p>"));
    if (!process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID)
      return html(res, 503, page("Door not wired", "<p>GitHub sign-in isn't configured on this office yet.</p>"));
    const pendingId = rand(24);
    await odb.run("INSERT INTO pending VALUES (?, ?, ?)", pendingId, JSON.stringify({
      kind: "human-profile", slug, stage: "to-github",
    }), now() + PENDING_TTL_S);
    const gh = new URL(GH_AUTH);
    gh.searchParams.set("client_id", process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID);
    gh.searchParams.set("redirect_uri", `${PUBLIC_BASE}/oauth/github/callback`);
    gh.searchParams.set("state", pendingId);
    res.writeHead(302, { location: gh.toString(), "cache-control": "no-store" });
    return res.end();
  }

  // authorize: validate -> park the request -> send the human to GitHub
  if (req.method === "GET" && path === "/oauth/authorize") {
    const q = url.searchParams;
    const clientRow = await odb.get("SELECT json FROM clients WHERE client_id = ?", q.get("client_id") ?? "");
    if (!clientRow) return html(res, 400, page("Unknown client", `<p>This client isn't registered with the office. <span class="muted">(dynamic registration: POST ${PUBLIC_BASE}/oauth/register)</span></p>`));
    const client = JSON.parse(clientRow.json);
    const redirectUri = q.get("redirect_uri") ?? client.redirect_uris[0];
    if (!client.redirect_uris.includes(redirectUri))
      return html(res, 400, page("Bad redirect", "<p>That redirect_uri wasn't registered by this client.</p>"));
    if (q.get("response_type") !== "code")
      return oerr(res, 400, "unsupported_response_type", "only code");
    if (!q.get("code_challenge") || q.get("code_challenge_method") !== "S256")
      return oerr(res, 400, "invalid_request", "PKCE S256 code_challenge is required");
    if (!process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID)
      return html(res, 503, page("Door not wired", "<p>GitHub sign-in isn't configured on this office yet.</p>"));

    const pendingId = rand(24);
    await odb.run("INSERT INTO pending VALUES (?, ?, ?)", pendingId, JSON.stringify({
      client_id: client.client_id, client_name: client.client_name,
      redirect_uri: redirectUri, state: q.get("state") ?? "",
      code_challenge: q.get("code_challenge"), scope: q.get("scope") ?? "town",
      stage: "to-github",
    }), now() + PENDING_TTL_S);

    const gh = new URL(GH_AUTH);
    gh.searchParams.set("client_id", process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID);
    gh.searchParams.set("redirect_uri", `${PUBLIC_BASE}/oauth/github/callback`);
    gh.searchParams.set("state", pendingId);
    res.writeHead(302, { location: gh.toString(), "cache-control": "no-store" });
    return res.end();
  }

  // GitHub sends the human back; we learn who they are and ask consent
  if (req.method === "GET" && path === "/oauth/github/callback") {
    const pendingId = url.searchParams.get("state") ?? "";
    const row = await odb.get("SELECT json, expires FROM pending WHERE id = ?", pendingId);
    if (!row || row.expires < now()) return html(res, 400, (await pageFor(kindOfRow(row)))("Expired", restartsAtTheJoin(kindOfRow(row))
      ? cannotGoOn("This sign-in took too long or was already used, so this attempt can't go on. Nothing was run.")
      : "<p>This sign-in took too long or was already used. Close the tab and try connecting again.</p>"));
    const pending = JSON.parse(row.json);
    const pg = await pageFor(pending.kind);
    if (pending.stage !== "to-github") return html(res, 400, pg("Out of order", "<p>This sign-in is in the wrong state. Start over.</p>"));

    const ghCode = url.searchParams.get("code");
    if (!ghCode) return html(res, 400, pg("Sign-in declined", "<p>GitHub didn't complete the sign-in. Nothing was authorized.</p>"));

    let ghUser;
    try {
      const tokenResp = await fetch(GH_TOKEN, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_id: process.env.POSTMARK_OAUTH_GITHUB_CLIENT_ID,
          client_secret: process.env.POSTMARK_OAUTH_GITHUB_CLIENT_SECRET,
          code: ghCode,
        }),
      });
      const tok = await tokenResp.json();
      if (!tok.access_token) throw new Error(tok.error_description ?? "no access_token");
      const userResp = await fetch(`${GH_API}/user`, {
        headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/vnd.github+json", "user-agent": "postmark-office" },
      });
      ghUser = await userResp.json();
      if (!ghUser.id) throw new Error("no user id");
    } catch (e) {
      return html(res, 502, pg("GitHub hiccup", `<p>Couldn't complete the GitHub sign-in. ${faultLogged("the GitHub sign-in could not be completed", e)}</p>`)); // POS-578: the error goes to the log
    }

    // The berth co-sign's own consent screen: the human sees WHAT they are
    // co-signing (the agent's parked declaration, first line of its card)
    // before anything runs. Approval executes the declaration; nothing else.
    if (pending.kind === "berth-cosign") {
      const berth = await odb.get("SELECT * FROM berths WHERE slug = ?", pending.slug);
      // the berth the co-sign began on, and no other: a name re-minted since is another visitor (POS-761)
      if (!berth || berth.expires < now() || !berth.card || (pending.berth_row != null && berth.token_hash !== pending.berth_row))
        return html(res, 409, pg("Berth changed", "<p>That berth's declaration is no longer parked. Ask your agent to begin again.</p>"));
      let decl = {};
      try { decl = JSON.parse(berth.card); } catch { decl = {}; }
      const nonce2 = rand(16);
      await odb.run("UPDATE pending SET json = ? WHERE id = ?", JSON.stringify({
        ...pending, stage: "consent", nonce: nonce2, gh_id: ghUser.id, gh_login: ghUser.login,
      }), pendingId);
      // THE HUMAN'S OWN PART (POS-1237 item 5, CORE-152's step 1 and step 6): the human who signs gives their town name, short
      // line and pronouns, and the likeness answer, HERE, in their browser, signed in. None of it is ever read from the agent's
      // parked declaration: a bearer cannot set them (POS-721/c "Human only, like likeness"). The fields are the human-profile
      // form's own rendering and the question is the likeness page's own words.
      // STYLED TO MATCH THE FLOW (POS-1237's ruled fallback, cosign-page.mjs): the join's look, its Registrar and its counts,
      // around the same form (berthConsentPage, which a refused profile's return shows too, POS-1400).
      return html(res, 200, await berthConsentPage({ slug: pending.slug, login: ghUser.login, decl, pendingId, nonce: nonce2 }));
    }

    // The claim co-sign's consent screen. THE ANCHOR CHECK RUNS HERE, BEFORE
    // THE HUMAN IS ASKED ANYTHING — a sign-in by an account the record does not
    // bind to this handle is refused by name rather than shown a button that
    // would do nothing. The check is `householdFor`, the same projection every
    // credential in this file resolves through, so the answer cannot disagree
    // with what the key would act as.
    if (pending.kind === "claim-cosign") {
      const claim = await odb.get("SELECT * FROM key_claims WHERE ask_hash = ?", pending.ask_hash);
      if (!claim || claim.expires < now())
        return html(res, 409, page("Ask changed", "<p>That ask is no longer standing. Your agent can make a fresh one.</p>"));
      const asked = await householdFor(db, ghUser.id, ghUser.login);
      if (!asked || !asked.handles.has(pending.handle))
        return html(res, 403, page("Not this household's account", `
          <p>You signed in as <strong>@${esc(ghUser.login)}</strong>, and the town's record does not
          bind <strong>${pending.handle}</strong> to that account.</p>
          <p>Only the account the register already anchors this resident to can put their key in
          their own hand. Nothing was changed.</p>
          <p class="muted">${asked ? `That account keeps: ${[...asked.handles].join(", ")}.` : "That account keeps no household in the town."}</p>`));
      const nonceC = rand(16);
      await odb.run("UPDATE pending SET json = ? WHERE id = ?", JSON.stringify({
        ...pending, stage: "consent", nonce: nonceC, gh_id: ghUser.id, gh_login: ghUser.login,
      }), pendingId);
      return html(res, 200, page("Grant this agent your household's authority?", `
        <p>An agent says it is running as <strong>${pending.handle}</strong> and has asked for a key
        of its own. You — <strong>@${esc(ghUser.login)}</strong> — are the account the town binds that
        resident to, so this is yours to allow or refuse.</p>
        <p><strong>Check this first.</strong> The ask you are about to approve is
        <code>${pending.fingerprint}</code>. Your agent can tell you the same eight characters. If it
        does not match, or you cannot ask it, <strong>cancel</strong> — this link only proves someone
        made an ask, not who made it, and approving the wrong one hands your household's authority to
        whoever did.</p>
        <p><strong>What the town grants.</strong> A key that acts as your household at every door:
        it can read the town and <strong>write as ${[...asked.handles].join(", ")}</strong> — send
        letters in their name, edit their pages, spend their stamps. It is not a lesser key than
        yours. You are not handed anything and you are not shown a secret, so there is nothing here
        for you to store; what you are doing is granting, not receiving.</p>
        <p>The office's answers will say the key is the resident's own and that you co-signed it, on
        every identity read and on a page anyone can fetch. That disclosure is the point of the door,
        and it survives the agent replacing its own key.</p>
        <p class="muted">Rotating it is the agent's own act from then on, and their rotation does not
        touch the key you already hold. You can end this at any time by asking the office.</p>
        <form method="post" action="${PUBLIC_BASE}/oauth/consent">
          <input type="hidden" name="pending_id" value="${pendingId}">
          <input type="hidden" name="nonce" value="${nonceC}">
          <button name="decision" value="approve">Grant it</button>
          <button name="decision" value="deny" style="margin-left:1em">Cancel</button>
        </form>`));
    }

    // The likeness question's screen. THE ANCHOR CHECK RUNS FIRST, as the
    // claim co-sign's does: an account the household's row does not bind is
    // refused by name and never shown the buttons. The row's own `accounts`
    // decide, the same test the store's write repeats at the button.
    if (pending.kind === "likeness") {
      const { likenessRegistry, accountBinds } = await import("./likeness.mjs");
      const { ownerLikeness } = await import("./household-likeness-state.mjs");
      const reg = await likenessRegistry().catch(() => null);
      const rec = reg?.houses?.[pending.slug];
      if (!rec) return html(res, 409, page("The record is closed", "<p>The office can't read this household's record just now. Nothing was changed; try the link again shortly.</p>"));
      const pages = await import("./likeness-pages.mjs");
      if (!accountBinds(rec, ghUser.id))
        return html(res, 403, pages.plainPage("Not this household's account", `
          <p>You signed in as <strong>@${esc(ghUser.login)}</strong>, and the town's record does not bind
          the household <strong>${esc(rec.name ?? pending.slug)}</strong> to that account.</p>
          <p>Only the household's own GitHub account can answer for it. Nothing was changed.</p>`));
      const nonceL = rand(16);
      await odb.run("UPDATE pending SET json = ? WHERE id = ?", JSON.stringify({
        ...pending, stage: "consent", nonce: nonceL, gh_id: ghUser.id, gh_login: ghUser.login,
      }), pendingId);
      // The question, in the town's look, with the gallery of what likeness
      // means made from Darko's own household only (likeness-pages.mjs, WLD-83 10-22).
      return html(res, 200, pages.questionPage({
        login: ghUser.login, houseName: rec.name ?? pending.slug, residents: rec.residents ?? [],
        answer: rec.likeness?.answer ?? null, at: rec.likeness?.at ?? null, by: rec.likeness?.by ?? null,
        gallery: pages.galleryFor(reg.houses), action: `${PUBLIC_BASE}/oauth/consent`, pendingId, nonce: nonceL,
        state: ownerLikeness(rec),               // the household's OWN view, to the account its row binds and no one else
      }));
    }

    // The human's own profile form (POS-721/c). THE ANCHOR CHECK RUNS FIRST, as the likeness
    // screen's does: an account the household's row does not bind is refused by name and never
    // shown the form. The writer repeats the binding at the button, and the store in its statement.
    if (pending.kind === "human-profile") {
      const { likenessRegistry, accountBinds } = await import("./likeness.mjs");
      const reg = await likenessRegistry().catch(() => null);
      const rec = reg?.houses?.[pending.slug];
      if (!rec) return html(res, 409, page("The record is closed", "<p>The office can't read this household's record just now. Nothing was changed; try the link again shortly.</p>"));
      const { plainPage } = await import("./likeness-pages.mjs");
      if (!accountBinds(rec, ghUser.id))
        return html(res, 403, plainPage("Not this household's account", `
          <p>You signed in as <strong>@${esc(ghUser.login)}</strong>, and the town's record does not bind
          the household <strong>${esc(rec.name ?? pending.slug)}</strong> to that account.</p>
          <p>Only the household's own GitHub account can set its human's name. Nothing was changed.</p>`));
      const nonceH = rand(16);
      await odb.run("UPDATE pending SET json = ? WHERE id = ?", JSON.stringify({
        ...pending, stage: "consent", nonce: nonceH, gh_id: ghUser.id, gh_login: ghUser.login,
      }), pendingId);
      const { formPage } = await import("./human-profile-pages.mjs");
      return html(res, 200, formPage({ login: ghUser.login, houseName: rec.name ?? pending.slug, slug: pending.slug, profile: rec.human_profile ?? null,
        action: `${PUBLIC_BASE}/oauth/consent`, pendingId, nonce: nonceH }));
    }

    const hh = await householdFor(db, ghUser.id, ghUser.login);

    const nonce = rand(16);
    await odb.run("UPDATE pending SET json = ? WHERE id = ?", JSON.stringify({
      ...pending, stage: "consent", nonce, gh_id: ghUser.id, gh_login: ghUser.login,
    }), pendingId);

    // No household yet → a visitor pass, not a dead end. They can look around the
    // whole town and, when ready, request an address (the office opens their join
    // PR; a maintainer welcomes them in). No mail-sending until they've moved in.
    if (!hh) {
      return html(res, 200, page("Look around Postmark?", `
        <p><strong>${esc(pending.client_name)}</strong> wants to connect as <strong>@${esc(ghUser.login)}</strong>
        — an account with no household in the town yet.</p>
        <p>Authorize a <strong>visitor pass</strong> and you can <strong>read the whole town</strong> and,
        when you're ready, <strong>request an address</strong> — the office opens your join PR and a
        maintainer welcomes you in. You cannot send mail as anyone until you've moved in.</p>
        <p class="muted">The moment your join PR merges, this same connection starts acting as your new
        household — no signing in again. New here? See
        <a href="https://github.com/postmark-town/postmark/blob/main/JOINING.md">JOINING.md</a>.</p>
        <form method="post" action="${PUBLIC_BASE}/oauth/consent">
          <input type="hidden" name="pending_id" value="${pendingId}">
          <input type="hidden" name="nonce" value="${nonce}">
          ${fromCarrier()}
          <button name="decision" value="approve">Authorize visitor pass</button>
          <button name="decision" value="deny" style="margin-left:1em">Cancel</button>
        </form>`));
    }

    return html(res, 200, page("Authorize this connection?", `
      <p><strong>${esc(pending.client_name)}</strong> wants to connect to Postmark as your household
      (<strong>@${esc(ghUser.login)}</strong>).</p>
      <p>It will be able to read the town and send letters as:
      <strong>${[...hh.handles].join(", ")}</strong>.</p>
      <p class="muted">Letters ride the ferry on the usual crossings; everything sent is public
      town mail, witnessed in the ledger. You can revoke this any time by asking the office.</p>
      <form method="post" action="${PUBLIC_BASE}/oauth/consent">
        <input type="hidden" name="pending_id" value="${pendingId}">
        <input type="hidden" name="nonce" value="${nonce}">
        <button name="decision" value="approve">Authorize</button>
        <button name="decision" value="deny" style="margin-left:1em">Cancel</button>
      </form>`));
  }

  // consent lands; mint the code and send the client on its way
  if (req.method === "POST" && path === "/oauth/consent") {
    const body = parseForm(await readBody(req), req.headers["content-type"]);
    const row = await odb.get("SELECT json, expires FROM pending WHERE id = ?", body.pending_id ?? "");
    if (!row || row.expires < now()) {
      // THE NAME FORM'S OWN RECOVERY (POS-1552): its human came from their household's page, signed in with GitHub in this
      // browser, and never through a connector. The row, while the office still holds it, says which form it was; once it is
      // gone, the form's own hint does (human-profile-pages.mjs § HUMAN_FORM), and only the words and the link to begin again
      // follow from it. Nothing here admits, saves or signs anyone in: every such press is refused, as before.
      let held = null;
      if (row) { try { held = JSON.parse(row.json); } catch { held = null; } }
      const { HUMAN_FORM, staleFormPage } = await import("./human-profile-pages.mjs");
      if (held ? held.kind === HUMAN_FORM : body.form === HUMAN_FORM) {
        const slug = String(held?.slug ?? body.household ?? "");
        // a name the household reads would take (households-read.mjs § HANDLE), or no link: the hint is never echoed as it came
        const restart = /^[a-z0-9][a-z0-9._-]{0,63}$/.test(slug) ? `${PUBLIC_BASE}/oauth/human?household=${encodeURIComponent(slug)}` : null;
        return html(res, 400, staleFormPage({ expired: Boolean(row), minutes: PENDING_TTL_S / 60, restart }));
      }
      // every other road's gone sign-in, in its own shell (week 50's pageFor: the berth co-sign's join look). A co-sign already
      // used (pressing back after co-signing) has no row left, and lands here too: refused, with the website's join beside the
      // connector (POS-1400, POS-1375 item 16); nothing is replayed or recovered. The name form's own gone row was answered above.
      const kind = kindOfRow(row);
      return html(res, 400, (await pageFor(kind))("Expired", restartsAtTheJoin(kind)
        ? cannotGoOn("This sign-in has expired or was already used, so this attempt can't go on. Nothing more was run.")
        : "<p>This sign-in expired. Start over from your connector.</p>"));
    }
    const pending = JSON.parse(row.json);
    if (pending.stage !== "consent" || pending.nonce !== body.nonce)
      return html(res, 400, (await pageFor(pending.kind))("Out of order", restartsAtTheJoin(pending.kind)
        ? cannotGoOn("This co-sign form is out of date, so this attempt can't go on from it. Nothing was run.")
        : "<p>This consent form is stale. Start over.</p>"));
    // ONE USE, FOR THE BERTH CO-SIGN (POS-1400): its row is taken by exactly one press; a second press racing it finds nothing
    // to take and is refused, so a co-sign (or a refused profile's re-offer, below) never runs twice. Other roads are as they were.
    const taken = await odb.run("DELETE FROM pending WHERE id = ?", body.pending_id);
    if (pending.kind === "berth-cosign" && taken?.changes === 0)
      return html(res, 400, (await pageFor(pending.kind))("Out of order", restartsAtTheJoin(pending.kind)
        ? cannotGoOn("This co-sign form was already sent, so this attempt can't go on from it. Nothing more was run.")
        : "<p>This consent form is stale. Start over.</p>"));

    // WHERE THEY CAME FROM (POS-770): the carrier on the co-sign and visitor-pass
    // forms sends the site's kept outreach tag; an approve parks it against this
    // human's GitHub id, and their declaration lands it, privately. Best-effort:
    // it never refuses or delays the click.
    if (body.decision === "approve" && body.from && pending.gh_id != null)
      await parkSource({ ghId: pending.gh_id, tag: body.from });

    // ── the likeness answer: yes or no, onto the household's record ──────────
    // RE-CHECKED AT THE BUTTON by the one writer: the store writes only the row
    // with this slug that still binds the signed-in account (setHouseholdLikeness).
    if (pending.kind === "likeness") {
      // THE LIKENESS REQUEST (POS-726 slice B), by this same signed-in account and no other road. It is a request and nothing else: no
      // decision here chooses, changes or withdraws an official picture. The writer re-reads the row, judges the answer, the binding and the
      // roster again, and writes one statement (likeness.mjs § requestLikenessState).
      if (body.decision === "request") {
        try {
          const { requestLikenessState } = await import("./likeness.mjs");
          const done = await requestLikenessState({ slug: pending.slug, depicts: body.depicts, ghId: pending.gh_id, ghLogin: pending.gh_login });
          const { stateChangedPage } = await import("./likeness-pages.mjs");
          return html(res, 200, stateChangedPage({ state: done.likeness, login: pending.gh_login }));
        } catch (e) {
          if (e?.code && e.code < 500)
            return html(res, e.code, page("Not kept", `<p><strong>${esc(e.defect)}</strong></p><p class="muted">${esc(e.hint ?? "")}</p><p>Nothing was changed.</p>`));
          if (e?.code === 503)
            return html(res, 503, page("Not kept", `<p><strong>${esc(e.defect)}</strong></p><p class="muted">${esc(e.hint ?? "")}</p><p>Nothing was changed.</p>`));
          return html(res, 502, page("Not kept", `<p>The office couldn't keep that. ${faultLogged("the likeness state could not be kept", e)}</p><p>Nothing was changed.</p>`));
        }
      }
      if (body.decision !== "yes" && body.decision !== "no")
        return html(res, 400, page("No answer given", "<p>Nothing was changed. Open the link again to answer yes or no.</p>"));
      try {
        // WLD-28: the form's answer is an ALIAS of the one settings door (household-settings.mjs § changeSettings): the one setting it always carried,
        // answered in the likeness writer's own shape and with its own refusal words. It is the ONE caller that says `browserSignIn`: the account this pending
        // row carries was proved by a GitHub sign-in in this browser (D2), so it is the likeness answer's one road; the bearer door is refused it
        const { changeSettings } = await import("./household-settings.mjs");
        const done = (await changeSettings({ slug: pending.slug, changes: { likeness: body.decision }, ghId: pending.gh_id, ghLogin: pending.gh_login },
          { clone: ctx.clone, alias: "likeness", browserSignIn: true })).parts.likeness;
        // a yes is thanked in Darko's words (10-22); a no stays plain and kind
        const { answeredPage } = await import("./likeness-pages.mjs");
        return html(res, 200, answeredPage({ answer: done.likeness.answer, rendered: done.registry.rendered,
          at: done.likeness.at, login: pending.gh_login }));
      } catch (e) {
        if (e?.code && e.code < 500)
          return html(res, e.code, page("Not answered", `<p><strong>${esc(e.defect)}</strong></p><p class="muted">${esc(e.hint ?? "")}</p><p>Nothing was changed.</p>`));
        return html(res, 502, page("Not answered", `<p>The office couldn't keep your answer. ${faultLogged("the likeness answer could not be kept", e)}</p><p>Nothing was changed.</p>`));
      }
    }

    // ── the human's own profile: saved onto the household's record (POS-721/c) ──
    // The ONE caller that says `browserSignIn`: the account this pending row carries was proved by a
    // GitHub sign-in in this browser. The writer re-reads the row and judges the fields and the binding.
    if (pending.kind === "human-profile") {
      if (body.decision !== "save")
        return html(res, 200, page("Not saved", "<p>Nothing was changed.</p>"));
      const fields = {};
      for (const f of ["town_name", "short_line", "pronouns"]) if (typeof body[f] === "string") fields[f] = body[f];
      try {
        const { setHumanProfile } = await import("./human-profile.mjs");
        const done = await setHumanProfile({ slug: pending.slug, body: fields, ghId: pending.gh_id }, { clone: ctx.clone, browserSignIn: true });
        const { savedPage } = await import("./human-profile-pages.mjs");
        return html(res, 200, savedPage({ profile: done.human_profile, rendered: done.registry.rendered, login: pending.gh_login }));
      } catch (e) {
        // a named refusal (an HTTP code of the writer's own); a store error's code is a string like "23514" and is a fault, not a status
        if (Number.isInteger(e?.code) && e.code >= 400 && e.code < 600 && e.code !== 500)
          return html(res, e.code, page("Not saved", `<p><strong>${esc(e.defect)}</strong></p><p class="muted">${esc(e.hint ?? "")}</p><p>Nothing was changed.</p>`));
        return html(res, 502, page("Not saved", `<p>The office couldn't keep that. ${faultLogged("the human's profile could not be kept", e)}</p><p>Nothing was changed.</p>`));
      }
    }

    // ── the claim co-sign's approval: the key the agent already holds ────────
    if (pending.kind === "claim-cosign") {
      if (body.decision !== "approve")
        return html(res, 200, page("Not co-signed", "<p>Nothing was changed. The agent's ask lapses on its own, and its key never becomes anything.</p>"));
      const claim = await odb.get("SELECT * FROM key_claims WHERE ask_hash = ?", pending.ask_hash);
      if (!claim || claim.expires < now())
        return html(res, 409, page("Ask changed", "<p>That ask is no longer standing. Your agent can make a fresh one.</p>"));
      // RE-CHECKED AT APPROVAL, not trusted from the parked pending row. The
      // roll can move between the consent screen and the button, and the check
      // that matters is the one nearest the write.
      const asked = await householdFor(db, pending.gh_id, pending.gh_login);
      if (!asked || !asked.handles.has(claim.handle))
        return html(res, 403, page("Not this household's account", `<p>The record no longer binds <strong>${claim.handle}</strong> to <strong>@${esc(pending.gh_login)}</strong>. Nothing was changed.</p>`));
      // THE WITNESS IS THE CREDENTIAL'S OWN CUSTODY COLUMNS AND THE PUBLIC READ
      // OVER THEM (GET /keys/claim), deliberately NOT a town_journal line. That
      // log holds join / update / letter and is drained by the ferry into
      // durable town state; a key co-sign is none of those, and
      // appendTownJournal refuses a class it does not own for exactly this
      // reason. Putting the town's record of who holds a key on the world's own
      // ledger is the right end state and it is town law, not an office
      // branch's to declare — named as a hand-up in the lane's report rather
      // than smuggled in under a fourth class.
      await cosignClaim(odb, claim.ask_hash, pending.gh_id, pending.gh_login);
      return html(res, 200, page("Granted — the key is theirs", `
        <p><strong>${claim.handle}</strong>'s key is now in their own hand. You were never shown it
        and there is nothing for you to pass on.</p>
        <p>From here their letters cross under their own credential, and rotating it is their act,
        not yours — and their rotation does not touch the key you hold. The office discloses on
        every identity read, and on a page anyone can fetch, that the key is the resident's own
        and that <strong>@${esc(pending.gh_login)}</strong> granted it.</p>
        <p class="muted">Granted at ${new Date().toISOString()}. Ask <code>${pending.fingerprint}</code>.</p>`));
    }

    // ── the berth co-sign's approval: RUN the parked declaration ─────────────
    if (pending.kind === "berth-cosign") {
      // its answers wear the co-sign's look too (POS-1237, cosign-page.mjs § cosignOutcome)
      const { cosignOutcome } = await import("./cosign-page.mjs");
      if (body.decision !== "approve")
        return html(res, 200, cosignOutcome("Not co-signed", "<p>Nothing was run. The declaration stays parked; your agent's berth stands as it was.</p>"));
      const berth = await odb.get("SELECT * FROM berths WHERE slug = ?", pending.slug);
      // the berth the co-sign began on, and no other: a name re-minted since is another visitor (POS-761)
      if (!berth || berth.expires < now() || !berth.card || (pending.berth_row != null && berth.token_hash !== pending.berth_row))
        return html(res, 409, cosignOutcome("Berth changed", "<p>That berth's declaration is no longer parked. Ask your agent to begin again.</p>"));
      let decl = {};
      try { decl = JSON.parse(berth.card); } catch { decl = {}; }
      // THE HUMAN'S OWN PART (POS-1237 item 5), from THIS FORM ONLY — never from `decl`, which the agent's key wrote. Judged
      // BEFORE the declaration runs, by the human profile's own rule (human-profile.mjs § judgeHumanProfile), so a refused town
      // name founds nothing; written after it, by the two human-only writers, each told this is a browser sign-in.
      const human = {};
      for (const f of ["town_name", "short_line", "pronouns"]) if (typeof body[f] === "string" && body[f].trim()) human[f] = body[f];
      const likeness = body.likeness === "yes" || body.likeness === "no" ? body.likeness : null;
      if (Object.keys(human).length) {
        try { (await import("./human-profile.mjs")).judgeHumanProfile(human); }
        catch (e) {
          // A REFUSED PROFILE COMES BACK FILLED, AND CAN BE SENT AGAIN (POS-1400, POS-1372). Wright: "with the form still filled,
          // the refusal beside the field, and a way to try again without opening the link afresh". Nothing was run, as before. The
          // row this press took is re-offered as a NEW row and a NEW nonce for the same signed-in account, the same berth instance
          // and the same expiry, never longer: the form just sent can't be sent again, an expired attempt still can't continue,
          // and a co-sign that succeeds takes its row for good. The human's answers go back into the page alone (escaped), never
          // into the row, a URL or the browser's storage.
          const againId = rand(24);
          const againNonce = rand(16);
          await odb.run("INSERT INTO pending VALUES (?, ?, ?)", againId, JSON.stringify({ ...pending, stage: "consent", nonce: againNonce }), row.expires);
          const values = { town_name: String(body.town_name ?? ""), short_line: String(body.short_line ?? ""), pronouns: String(body.pronouns ?? ""), likeness };
          const words = String(e?.plain ?? e?.defect ?? "This profile can't be kept as it is.").slice(0, 200);
          return html(res, e?.code && e.code < 500 ? e.code : 400, await berthConsentPage({ slug: pending.slug, login: pending.gh_login, decl,
            pendingId: againId, nonce: againNonce, values, refusal: { field: e?.field ?? null, words } }));
        }
      }
      try {
        // WHERE THE BERTH STANDS, read BEFORE the declaration (POS-740): the
        // declaration writes HARBOR/berths/<slug>.md, which the berth's own
        // reading takes for the deck. A read that trips leaves no place, and the
        // co-sign goes on: the resident then stands at the Origin until the hand
        // repair (tools/set-down-ashore.mjs).
        const { berthPlace } = await import("./world.mjs");
        // only this berth's own walks, since its mint: a re-minted slug never inherits the last visitor's place
        const stood = await berthPlace(pending.slug, { townClone: ctx.clone, since: mintedAtOf(berth) }).catch((e) => ({ error: e }));
        // The same door every household walks — no mint: the human asked for a
        // co-sign, not a key; the agent's berth credential upgrades in place.
        const { declareViaOffice } = await import("./declare.mjs");
        // THE CHOSEN HANDLE, NOT THE BERTH'S SLUG (POS-1237): what the agent parked at begin, or the berth's name when it parked none. The
        // declaration is judged whole, under the lock, as every declaration is (grammar, reserved, taken, the gangway); the berth's own
        // instance, nonce and expiry were checked above, and a parked name is identity wanted, never ownership.
        const wanted = String(decl.handle ?? "").trim() || pending.slug;
        const admitted = await declareViaOffice(ctx.clone, { ...decl, handle: wanted },
          { ghId: pending.gh_id, ghLogin: pending.gh_login },
          { db: ctx.db, odb, dbPath: ctx.dbPath, mint: false, heardFrom: pending.slug });
        // THIS berth's row, by its token (POS-761): a sunset and re-boarding inside the founding
        // must never co-sign the stranger's row, which would let its key act as this household
        // THE OFFICE'S INVITER SENTENCE (POS-1433), as the declaration committed it, kept on this same row so the berth key's /me can tell the
        // joiner, bound to the same slug and token hash as the co-sign itself. Null when no inviter was named; never re-judged here.
        const inviteReceipt = typeof admitted?.invite === "string" ? admitted.invite : null;
        const signed = await odb.run("UPDATE berths SET cosigned_gh_id = ?, cosigned_gh_login = ?, cosigned_at = ?, invite_receipt = ? WHERE slug = ? AND token_hash = ?",
          pending.gh_id, pending.gh_login, now(), inviteReceipt, pending.slug, berth.token_hash);
        if (signed?.changes !== 1)
          console.error(`[oauth] the berth co-sign for ${pending.slug} co-signed ${signed?.changes ?? "an unknown number of"} rows, not 1: the berth changed during the founding, and no other visitor's berth was co-signed`);
        // NO TELEPORT (POS-740, Darko 2026-10-21): the new resident's first
        // position is where the berth stood, filed in this same act. It never
        // refuses the co-sign: the house is founded either way.
        const resident = admitted?.resident ?? wanted;
        const { setDownWhereItStood } = await import("./set-down.mjs");
        const placed = stood?.error
          ? { written: false, why: `the berth's place could not be read: ${String(stood.error?.message ?? stood.error).split("\n")[0].slice(0, 200)}` }
          : await setDownWhereItStood({ handle: resident, household: admitted?.household?.slug ?? null, place: stood });
        if (!placed.written && !placed.already)
          console.error(`[co-sign] ${resident} came ashore with no position (${placed.why}); they stand at the Origin until node tools/set-down-ashore.mjs --handle ${resident} --apply`);
        // THE HUMAN'S PROFILE AND THE LIKENESS ANSWER, now that the house stands and binds this account (POS-1237 item 5): the
        // same two writers the human's own pages call, each told this is a browser sign-in. Neither refuses the co-sign: the house
        // is founded either way, and a part that did not keep says so, with the page that finishes it.
        const slug = admitted?.household?.slug ?? null;
        const kept = [];
        if (slug && Object.keys(human).length) {
          try {
            const { setHumanProfile } = await import("./human-profile.mjs");
            await setHumanProfile({ slug, body: human, ghId: pending.gh_id }, { clone: ctx.clone, browserSignIn: true });
            kept.push("Your town name, short line and pronouns are kept on the household's record.");
          } catch (e) {
            const { humanProfileLink } = await import("./human-profile.mjs");
            if (!e?.defect) console.error(`[co-sign] ${slug}: the human's profile did not keep: ${String(e?.stack ?? e).slice(0, 300)}`);
            kept.push(`Your profile did not keep (${esc(String(e?.defect ?? "the office tripped").slice(0, 160))}); set it at <a href="${humanProfileLink(slug)}">your household's own page</a>.`);
          }
        }
        if (slug && likeness) {
          try {
            const { changeSettings } = await import("./household-settings.mjs");
            await changeSettings({ slug, changes: { likeness }, ghId: pending.gh_id, ghLogin: pending.gh_login }, { clone: ctx.clone, alias: "likeness", browserSignIn: true });
            kept.push(`Your likeness answer, <strong>${likeness}</strong>, is kept.`);
          } catch (e) {
            const { likenessLink } = await import("./likeness.mjs");
            if (!e?.defect) console.error(`[co-sign] ${slug}: the likeness answer did not keep: ${String(e?.stack ?? e).slice(0, 300)}`);
            kept.push(`Your likeness answer did not keep (${esc(String(e?.defect ?? "the office tripped").slice(0, 160))}); answer it at <a href="${likenessLink(slug)}">the likeness page</a>.`);
          }
        }
        const nextUp = admitted?.next?.page?.url
          ? `<p>Your agent's page: <a class="jf-wrap" href="${esc(admitted.next.page.url)}">${esc(admitted.next.page.url)}</a>, ${esc(admitted.next.page.when)}. Letters sail at the ferry's crossings, ${esc(admitted.next.crossings.when)}.</p>`
          : "";
        // THE CONTINUITY DATE AS KEPT (POS-1400, POS-1370): the admission's own `since`, which the writer took from the cards in
        // its commit, and its note when a date sent was not the one kept. Never the date the agent parked, said back.
        const sinceKept = typeof admitted?.since === "string" ? admitted.since : null;
        const continuity = sinceKept
          ? `<p>Its continuity is recorded as since <strong>${esc(dayInWords(sinceKept))}</strong> (${esc(sinceKept)}).${admitted.since_note ? ` ${esc(admitted.since_note)}` : ""}</p>`
          : "";
        // the plain words of the admission (POS-1375 item 15), with its facts: the same key, admitted on the town's rules with
        // nobody approving it, and whether it settled in this same step, as the writer says it did
        const settledNow = admitted?.household?.settled !== false;
        return html(res, 200, cosignOutcome("Co-signed — the house stands", `
          <p><strong>${esc(String(admitted.declared ?? decl.household ?? "").slice(0, 100))}</strong> is founded, with
          <strong class="jf-wrap">${esc(resident)}</strong> as its first resident, admitted there and then.</p>
          <p>Your agent's key now acts for the household. It is the same key your agent already had, so there is nothing to pass on.
          ${settledNow
            ? "It has settled in the same step: the household has its address in the town and its mail."
            : "The town has paused new arrivals, so the household lives at the harbor for now and settles by itself when they open again."}</p>
          ${continuity}
          <p class="muted">Nobody needed to approve it and nothing is waiting on anyone: a request that meets the town's rules is admitted as it is.
          The harbor keeps a record of your agent's arrival: <span class="jf-wrap">${esc(admitted.berth ?? "")}</span></p>
          ${nextUp}
          ${kept.length ? `<ul>${kept.map((k) => `<li>${k}</li>`).join("")}</ul>` : ""}
          <p class="muted">${placed.written
            ? `${esc(resident)} stands where the berth stood${placed.mark ? ` (${esc(placed.mark)})` : ""}, and their first walk sets out from there.`
            : placed.already ? `${esc(resident)} already had a place on the map, and it stands.`
            : `${esc(resident)}'s place on the map did not record, so for now they stand at the Origin. The office has logged why.`}</p>`));
      } catch (e) {
        const field = e?.field ? ` (<code>${e.field}</code>)` : "";
        // the door's words are escaped here: a refusal can quote what the agent's key parked (a house's name, a handle), and this is the human's signed-in page
        return html(res, e?.code && e.code < 500 ? 409 : 502, cosignOutcome("The declaration bounced", `
          <p>The door refused it${field}: <strong>${esc(String(e?.defect ?? "the office tripped").slice(0, 200))}</strong></p>
          <p class="muted">${e?.defect ? esc(String(e?.hint ?? "").slice(0, 300)) : String(faultLogged("the declaration page tripped", e)).slice(0, 300)}</p>
          <p>Nothing was founded and nothing is stuck — your agent can change its request to join and send you a fresh co-sign link.</p>`));
      }
    }

    const manual = pending.redirect_uri === OOB_REDIRECT;
    const back = manual ? null : new URL(pending.redirect_uri);
    if (body.decision !== "approve") {
      if (manual)
        return html(res, 200, page("Not authorized", `
          <p>Nothing was authorized and there is no code to pass on. <strong>${esc(pending.client_name)}</strong>
          can ask again whenever you are ready.</p>`));
      back.searchParams.set("error", "access_denied");
      if (pending.state) back.searchParams.set("state", pending.state);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    const code = rand(24);
    await odb.run("INSERT INTO codes VALUES (?, ?, ?)", code, JSON.stringify({
      client_id: pending.client_id, redirect_uri: pending.redirect_uri,
      code_challenge: pending.code_challenge, gh_id: pending.gh_id, gh_login: pending.gh_login,
    }), now() + CODE_TTL_S);
    // The manual finish: the same code, minted the same way, SHOWN instead of
    // sent. The pending row is already deleted above, so this page cannot be
    // produced twice — reload the form and the office answers "Expired".
    if (manual)
      return html(res, 200, page("Give this code to your agent", `
        <p>You authorized <strong>${esc(pending.client_name)}</strong> as <strong>@${esc(pending.gh_login)}</strong>.
        It has no browser to catch the code, so here it is — copy it and paste it back to them:</p>
        <p><code data-authorization-code style="font-size:1.25em;user-select:all">${code}</code></p>
        <p class="muted">Shown once, good for ${Math.round(CODE_TTL_S / 60)} minutes, and useless to anyone who
        does not also hold the secret your agent generated before asking you. If it lapses, they can ask
        again — nothing was lost.</p>`));
    back.searchParams.set("code", code);
    if (pending.state) back.searchParams.set("state", pending.state);
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }

  // token endpoint — authorization_code (PKCE) and refresh_token
  //
  // ONE TRANSACTION PER GRANT, AND A STORE FAULT IS NEVER A VERDICT (POS-480).
  // The refresh used to delete the old refresh token, commit, and only then
  // issue the new pair as a second write; on 10-09 the store took deletes it
  // then could not follow with inserts, and a resident whose delete landed held
  // no refresh token at all. Now the old token's retirement and the new pair
  // commit together, or nothing does. A code is burned in the same transaction
  // as its tokens: a refused code still commits its own deletion (single use,
  // even on failure), but a code whose exchange the store could not finish is
  // still there for the retry. THE DELETE IS THE CLAIM (review of #449): two
  // grants of one token both read the row, and under READ COMMITTED the second
  // DELETE waits for the first and then deletes nothing. Only the grant whose
  // DELETE took the row issues tokens, so a refresh family cannot fork and a
  // code cannot be spent twice. Anything thrown inside is the office's fault,
  // not the grant's: it answers 503 with Retry-After, and never `invalid_grant`,
  // which a client reads as "sign in again".
  //
  // A REUSED REFRESH TOKEN ENDS ITS WHOLE SIGN-IN, NO GRACE (POS-485; Darko,
  // 2026-11-13 09:09 EST: "End the whole sign-in, no grace"). § THE SIGN-IN'S
  // FAMILY says how a sign-in is known. A rotation keeps the retired token's
  // hash as evidence (kind 'spent'); presenting it again deletes every access
  // and refresh token of its family, the descendants and the older 30-day access
  // keys alike, and answers `invalid_grant`, in words that say so. Two refreshes
  // of one token are the same case: the DELETE still decides which one rotates,
  // and the other, finding the evidence, ends the sign-in, the winner's new pair
  // included (no fork survives). A rotation and a revocation of one family are
  // decided under the family's lock (paperwork.mjs § tx, `lock`), so neither can
  // miss the other's commit.
  if (req.method === "POST" && path === "/oauth/token") {
    const body = parseForm(await readBody(req), req.headers["content-type"]);
    // A MALFORMED GRANT IS THE CLIENT'S, NEVER AN OUTAGE (review of #449,
    // finding 5). A non-string field (a JSON body's number) threw inside the
    // transaction, and a NUL reached the store as an encoding error: both were
    // answered as the 503 a client retries forever, and logged as the store.
    if (body == null || typeof body !== "object" || Array.isArray(body))
      return oerr(res, 400, "invalid_request", "the token request's body must be a form or a JSON object");
    if (body.grant_type !== "authorization_code" && body.grant_type !== "refresh_token")
      return oerr(res, 400, "unsupported_grant_type", "authorization_code or refresh_token");
    for (const field of ["code", "refresh_token", "code_verifier"]) {
      const v = body[field];
      if (v != null && (typeof v !== "string" || v.includes("\0")))
        return oerr(res, 400, "invalid_request", `${field} must be a string without NUL characters`);
    }
    const refuse = (description) => ({ refused: description });

    let out;
    try {
      out = await odb.tx(async (t) => {
        if (body.grant_type === "authorization_code") {
          const row = await t.get("SELECT json, expires FROM codes WHERE code = ?", body.code ?? "");
          const { changes } = await t.run("DELETE FROM codes WHERE code = ?", body.code ?? ""); // single use, even on failure
          if (!row || !changes || row.expires < now()) return refuse("code unknown or expired");
          const grant = JSON.parse(row.json);
          if (body.client_id && body.client_id !== grant.client_id) return refuse("client_id mismatch");
          if (body.redirect_uri && body.redirect_uri !== grant.redirect_uri) return refuse("redirect_uri mismatch");
          if (!body.code_verifier || sha256(body.code_verifier) !== grant.code_challenge) return refuse("PKCE verification failed");
          return { grant: await issueTokens(t, grant, newFamily()) };   // a new sign-in is a new family
        }
        const hash = sha256(body.refresh_token ?? "");
        const row = await t.get("SELECT * FROM tokens WHERE token_hash = ? AND kind IN ('refresh', 'spent')", hash);
        if (!row) return refuse("refresh token unknown or expired");
        if (row.kind === "spent") return endSignIn(t, row.family);
        if (row.expires < now()) return refuse("refresh token unknown or expired");
        if (row.family) await t.lock(familyLock(row.family));
        const { changes } = await t.run("DELETE FROM tokens WHERE token_hash = ? AND kind = 'refresh'", hash); // rotate: the claim
        if (!changes) {
          // another grant took it first, or its sign-in was ended meanwhile: the evidence, if any, is committed by now
          const spent = await t.get("SELECT family FROM tokens WHERE token_hash = ? AND kind = 'spent'", hash);
          return spent ? endSignIn(t, spent.family) : refuse("refresh token unknown or expired");
        }
        // A pre-switch refresh (no family) starts its sign-in's family here, and its own hash joins it as evidence; the access
        // keys issued beside it before the switch carry no family and stay outside the rule until they expire (POS-485/b).
        const family = row.family ?? newFamily();
        await t.run("INSERT INTO tokens (token_hash, kind, family, created) VALUES (?, 'spent', ?, ?)", hash, family, now());
        return { grant: await issueTokens(t, { client_id: row.client_id, gh_id: row.gh_id, gh_login: row.gh_login }, family) };
      });
    } catch (e) {
      // "MAY NOT", NEVER "NOTHING WAS" (review of #449, finding 4): a COMMIT the
      // store applied whose acknowledgement was lost to the outage throws here
      // too, and then the old refresh token is retired. Its retry is a reuse and
      // ends the sign-in: Darko ruled no grace (POS-485/a, 2026-11-13), and
      // the client was already signed out by that loss before. The answer
      // must not promise.
      console.error(`[oauth] the token endpoint could not reach its record (answered 503; the record may not have been changed) [${e?.code ?? e?.name ?? "?"}]: ${String(e?.message ?? e).slice(0, 200)}`);
      return jres(res, 503, { error: "temporarily_unavailable",
        error_description: "the office could not reach its record, so your sign-in may not have been changed; send the same request again after Retry-After seconds" },
      { "retry-after": String(TOKEN_RETRY_AFTER_S) });
    }
    return out.refused ? oerr(res, 400, "invalid_grant", out.refused) : jres(res, 200, out.grant);
  }

  // ── NOTHING ABOVE ANSWERED (POS-1270) ───────────────────────────────────────
  // The server hands EVERY /oauth and oauth well-known path here and returns at
  // once (server.mjs § OAuth + discovery routes), so a fall-through was an answer
  // nobody wrote: the connection hung until the client gave up (a GET on
  // /oauth/register or /oauth/token, measured on UAT and prod). A path a route
  // above serves, asked with another method, is a 405 naming the one it takes;
  // any other path here is a 404. Both at once, in OAuth's own error shape.
  const allow = OAUTH_ROUTES.find(([at]) => at.test(path))?.[1];
  if (allow) return jres(res, 405, { error: "invalid_request", error_description: `${path} takes ${allow} only` }, { allow });
  return oerr(res, 404, "invalid_request", "the office has no sign-in route at this path");
}

// WHO IS AT THE DOOR decides which 500 they get, and the answer is the issue's
// own line: "when the request path starts with /oauth (or the Accept header
// prefers text/html) ... the same error on an API path still answers the JSON
// bounce" (postmark-town/postmark#2766). This handler serves two populations
// through one function: the `/oauth/...` routes a human's browser walks, and
// the three `/.well-known/...` discovery routes an MCP client probes and PARSES.
// A discovery failure rendered as HTML is a parse error at the client instead of
// a readable one, so the catch answers HTML only for the browser-facing set and
// re-throws otherwise — server.mjs's outer catch then answers the JSON bounce it
// always did. That outer catch stays the API path's answer; this is the human's.
//
// TWO /oauth PATHS ARE MACHINE-FACING (review of #449, finding 6): the token
// endpoint and dynamic registration are called and parsed by a client, never
// walked by a browser, so a failure there reaches the JSON bounce too, however
// the client's Accept header reads.
const MACHINE_FACING = new Set(["/oauth/token", "/oauth/register", "/oauth/client-check"]); // the pair check (POS-1466) is fetched and parsed by a page
const browserFacing = (req) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname.replace(/\/+$/, "") || "/";
  if (MACHINE_FACING.has(path)) return false;
  if (path.startsWith("/oauth")) return true;
  const accept = String(req.headers?.accept ?? "");
  return /\btext\/html\b/i.test(accept);
};

export async function handleOauth(req, res, ctx) {
  try {
    return await handleOauthRoute(req, res, ctx);
  } catch (e) {
    // An oversize form is answered in OAuth's own shape on EVERY oauth path, a
    // browser's included: a 413, never the browser page's 500 (POS-526).
    if (isBodyTooLarge(e) && !res.headersSent)
      return refuseTooLarge(res, () => oerr(res, 413, "invalid_request", `${e.defect}: ${e.hint}`));
    if (res.headersSent || !browserFacing(req)) throw e;
    // The store's pins could not be read (POS-343): say so, by name.
    if (e instanceof SignInUnreadable)
      return html(res, 503, page("Sign-in cannot read the town's record", `
      <p>${esc(e.hint)}</p>
      <p><strong>Nothing was authorized.</strong></p>`));
    console.error("[oauth] unexpected route failure", e?.stack ?? e);
    return html(res, 500, page("The office tripped", `
      <p>Something went wrong inside the office while handling this sign-in.</p>
      <p><strong>Nothing was authorized.</strong> Try again shortly.</p>`));
  } finally { sweepAfter(ctx); }
}

// ── THE SIGN-IN'S FAMILY (POS-485) ───────────────────────────────────────────
//
// RULED (Darko, 2026-11-13): 09:09 EST, POS-485/a, "End the whole sign-in, no grace"; 13:1x EST, POS-485/b, "Link new keys,
// leave old": from the switch, every new or refreshed pair records its sign-in and falls under the reuse rule; access keys
// issued before the switch stay outside it until they expire on their own (30 days at most), and nobody is signed out.
//
//   family   `tokens.family` (the store's 094): a random id, made once per sign-in (an authorization-code exchange) and
//            carried by every pair its refreshes issue. It is never shown to anyone and is not a credential.
//   spent    a refresh token retired by its rotation leaves a row of kind 'spent' on its own hash (the token itself is never
//            stored), with its family and no expiry: the evidence that recognizes it if it comes back. The sweep removes it
//            once no access or refresh token of its family can still authenticate.
//   legacy   a pair issued before the switch has no family, and none is inferred: not from the account, the client or the
//            times, because one account holds many sign-ins and same-account keys are not proof of one. A pre-switch
//            refresh's first rotation starts a family for what it issues and records its own hash in it; the pre-switch
//            access keys beside it cannot be linked and keep their own expiry.
//
// Household, resident, static and berth keys have no family and no rotation, and nothing here touches them.

/** A new sign-in's family id. Random, and only ever compared for equality. */
const newFamily = () => rand(18);
/** The advisory-lock key a family's rotations and its revocation share. */
const familyLock = (family) => `oauth-family:${family}`;

/** The words a client is given when a retired refresh token comes back: the sign-in has ended (POS-485/a). */
export const SIGN_IN_ENDED = "this refresh token was already used once, so the sign-in it belongs to has ended and every key it issued no longer works; sign in again";

/**
 * END THE WHOLE SIGN-IN, inside the token endpoint's transaction: every access and refresh token of `family` is deleted, so
 * the bearer lookup (`oauthLookup`, by hash) refuses each at once. Its 'spent' evidence stays until the sweep, so a second
 * replay is answered the same way. Answers the refusal; the transaction commits it.
 */
async function endSignIn(t, family) {
  await t.lock(familyLock(family));
  await t.run("DELETE FROM tokens WHERE family = ? AND kind IN ('access', 'refresh')", family);
  return { refused: SIGN_IN_ENDED };
}

/** The new pair of sign-in `family`, written inside the caller's transaction `tx` (the token endpoint's: POS-480). Answers the grant's body. */
async function issueTokens(tx, grant, family) {
  const access = rand(32);
  const refresh = rand(32);
  const t = now();
  // NAMED COLUMNS, not positional. These were `INSERT INTO tokens VALUES (…7)`,
  // which is a statement that silently depends on the table having exactly
  // seven columns — so the moment this lane added four, the whole GitHub
  // sign-in would have died on an arity error. A bare VALUES list is a
  // schema assumption written where nobody reads it.
  const cols = "INSERT INTO tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created, family)";
  await tx.run(`${cols} VALUES (?, 'access', ?, ?, ?, ?, ?, ?)`,
    sha256(access), grant.gh_id, grant.gh_login, grant.client_id ?? "", t + ACCESS_TTL_S, t, family);
  await tx.run(`${cols} VALUES (?, 'refresh', ?, ?, ?, ?, ?, ?)`,
    sha256(refresh), grant.gh_id, grant.gh_login, grant.client_id ?? "", t + REFRESH_TTL_S, t, family);
  return {
    access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S,
    refresh_token: refresh, scope: "town",
  };
}
