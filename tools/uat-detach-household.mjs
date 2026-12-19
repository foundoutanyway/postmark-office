#!/usr/bin/env node
// uat-detach-household.mjs — UN-JOIN ONE HOUSEHOLD ON UAT, LEAVING THE STAMP RECORD GREEN (POS-1330).
//
//   deploy/uat/detach-household.sh --household <slug> [--account <gh_id>]... --dry-run
//   deploy/uat/detach-household.sh --household <slug> [--account <gh_id>]... --apply --confirm <digest> --note "<who, which issue>"
//
// Run through the wrapper, as root, on the UAT box. The wrapper runs this file as `uat` with a clean environment, the
// office role's password piped on standard input (--password-stdin). Run directly, it holds every refusal the wrapper
// holds (below), so a direct call is no road around the fence. Its store, its town clone (/srv/postmark-office/town-clone),
// its town lock (/srv/postmark-office/town.lock) and its own code (/srv/postmark-office/tools) are all UAT's, fixed here and
// compared by real path: no argument or environment names another.
//
// WHY (CORE-210/a, Darko 2026-12-03, in the picker): "Un-join testers the present way and accept the red record on the
// test site this week" — the option he chose ends "Rivet builds a detach the check does not trip, on the week 50 train."
// The present way negates the tester's pins, and the pins are the ledger's identity: their old welcome lines then fail
// LAWFUL and UAT's tick mints nothing. This detach leaves every pin, date, retirement, resident and signed line as it
// was, and records the un-join in UAT's live-attachment overlay instead (world2/schema/104, src/uat-live-attachments.mjs).
//
// ── WHAT ONE APPLY DOES, IN ONE TRANSACTION ─────────────────────────────────
//
//   1. the fence, inside the transaction, before anything else: the connected database IS world2_uat, the role IS
//      office_api (current and session), the server holds no database named world2_dev, and the overlay table is there;
//   2. the three credential tables locked against writers (SHARE ROW EXCLUSIVE, the static-key retirement's idiom, a 2 s
//      lock timeout), and the household's row locked FOR UPDATE;
//   3. the plan made again from what is now in the store, and its digest compared with the dry run's: anything that moved
//      (a concurrent join, a new resident, a new static key, another detach) refuses, and nothing is written;
//   4. the selected accounts leave the house's `accounts` (so the join's one-household rule lets them found anew);
//   5. their old credentials are retired so none can come back when they join again: every OAuth access and refresh
//      token and every household key (pmk_, in either hand) of those accounts, every claim (pmc_) they co-signed or that
//      names a detached resident, the bearer of every berth they co-signed, and each static key that names only detached
//      residents of this house (a `retired` tombstone, the import's own refusal, POS-604);
//   6. one overlay row per account, naming the residents whose attachment ends.
//
// Pins, households' residents, the printed registry, the ledger, the verifier and its trust are not touched. Production
// sign-in never reads the overlay. Undoing a detach, and repairing the households the PRESENT way already detached
// (negated pins), is Jetto's trusted restoration, never this tool (deploy/uat/README.md § Detaching one household).
//
// ── BEFORE THE TRANSACTION: THE LEDGER IS ASKED ─────────────────────────────
//
// Taking an account out of `accounts` is not invisible to the verifier: the town folds `gh:<id>` into the house that
// lists the account (stamp-mint.mjs § houseCanonOf), with no date, and a welcome whose line and recipient spell one house
// two ways (`gh:<id>` against `hh:<slug>`) is lawful only through that fold. So every dry run and apply runs the office's
// pinned verifier over one exact commit of UAT's town clone three times, with the store's registry as the tick hands it
// over: as it is, with the accounts removed, and with them removed and joined again by a later house. A problem the second
// or third run finds that the first did not refuses the detach, naming the line.
//
// THE FIRST RUN MUST BE GREEN (apart from the tick's own "owed" sentences). The verifier stops at its first red line, so on
// a red ledger no later line is judged in any run, and a problem the detach would add there could not be seen. A red
// ledger therefore refuses every detach until Jetto's trusted restoration has made it green (deploy/uat/README.md).
//
// THE APPLY LANDS ONLY ON WHAT WAS CHECKED. The check runs off the town lock (a whole-ledger verify never holds it,
// POS-1166). The write then takes the town lock, the one every town writer takes, and holds it through its COMMIT; under it,
// the town clone must still be at the commit the verifier judged, with a clean tracked view, and the store's registry must
// still be the one the verifier was handed. Anything that moved refuses, and nothing is written.
//
// AND NO KEEP TICK IN FLIGHT. The keep plans off the lock, against the registry it wrote at its arrival, and its landing
// checks the clone, not the store, so a tick that arrived before a detach could land after it an invite line the detach
// has made red. Under the town lock, before the transaction, both keep units (postmark-office-keep.service and its
// by-hand twin) must be quiet in the local system manager: inactive or failed, never `activating` (a running oneshot).
// An unreadable or unknown state refuses too. Nothing is started or stopped. A tick that starts after that answer waits
// at its arrival for this same lock, and so reads the store after the COMMIT.
//
// ── THE FENCE: NONE OF IT IS A SWITCH ───────────────────────────────────────
//
// Before any connection: the UAT marker (root's file, deploy/uat/lib.sh), a hostname that is not prod's, the `uat` user,
// and no environment or argument that could name another target (PG* target variables, WORLD2_PG_URL, DATABASE_URL, a
// --db or --url): the target is FIXED here, 127.0.0.1:5432/world2_uat as office_api, and nothing on the command line
// changes it. This file must be UAT's office's own copy, and the clone and lock UAT's own (by real path; a copied tool
// refuses). Inside the transaction, the connected database and role are read back from the server itself. No flag skips
// any of it.
//
// NOTHING SECRET IS PRINTED OR KEPT: no password, no key, no token, no hash. The receipt and the overlay row carry
// counts, households, handles, logins and ids, which the town's own registry already shows.
//
// EXIT: 0 detached, already detached, or a dry run that would proceed; 1 refused (nothing changed; the words say why);
//       2 fenced or a bad call (nothing connected, or nothing written); 4 the COMMIT's answer never came (the store may
//       or may not hold the detach: run the dry run to see).

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { hostname, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { UAT_MARKER } from "../src/uat-live-attachments.mjs";
import { RETIRED_KIND } from "../src/static-keys.mjs";
import { registryRowsVia } from "../src/registry-store.mjs";
import { registryFromRows } from "../src/registry-rows.mjs";
import { owedOnly } from "./stamp-verify-owed.mjs";

// ── THE FIXED TARGET ─────────────────────────────────────────────────────────

/** UAT's store and the role the UAT office reads it with (deploy/uat/env/office.env.template § WORLD2_PG_URL). */
export const UAT_FENCE = Object.freeze({ database: "world2_uat", role: "office_api" });
/** Prod's store, by name (deploy/uat/lib.sh § uat_refuse_prod): a server that holds it is never UAT's. */
export const PROD_DATABASE = "world2_dev";
const UAT_HOST = "127.0.0.1";
const UAT_PORT = 5432;
/** UAT's own system user (deploy/uat/lib.sh § UAT_USER). */
export const UAT_USER = "uat";
/** Prod's private hostname (deploy/uat/lib.sh § uat_refuse_prod). */
export const PROD_HOSTNAME = /^ip-172-31-39-65/;
/** Anything in the environment that could name another target, or another town engine for the ledger check. */
export const TARGET_ENV = Object.freeze(["PGHOST", "PGHOSTADDR", "PGPORT", "PGDATABASE", "PGUSER", "PGSERVICE", "PGSERVICEFILE",
  "PGOPTIONS", "PGPASSFILE", "PGTARGETSESSIONATTRS", "WORLD2_PG_URL", "DATABASE_URL", "TOWN_PINS_DIR", "TOWN_LOCK"]);

/**
 * UAT's office, its town clone and its town lock, where the UAT kit puts them (deploy/uat/env/office.env.template §
 * TOWN_CLONE; deploy/office-keep.sh § LOCK). The command line judges and fences THESE, compared by real path, never a
 * clone or a lock a caller names: a check on another clone could miss a line on UAT's own ledger while the fixed store
 * target writes UAT's store.
 */
export const UAT_OFFICE = "/srv/postmark-office";
export const UAT_TOWN_CLONE = `${UAT_OFFICE}/town-clone`;
export const UAT_TOWN_LOCK = `${UAT_OFFICE}/town.lock`;
const UAT_TOOL = `${UAT_OFFICE}/tools/uat-detach-household.mjs`;
/** The two units that run the keep tick (deploy/postmark-office-keep{,-by-hand}.service, both oneshot, one script). */
export const KEEP_UNITS = Object.freeze(["postmark-office-keep.service", "postmark-office-keep-by-hand.service"]);

export const LOCK_TIMEOUT_MS = 2000;
export const STATEMENT_TIMEOUT_MS = 5000;
const CREDENTIAL_TABLES = "oauth_tokens, oauth_key_claims, oauth_berths";

/** A driver's words with any "(column)=(value)" detail struck, so an error can never carry a hash. */
const safe = (e, n = 200) => String(e?.message ?? e).replace(/\([^)]*\)=\([^)]*\)/g, "(…)").slice(0, n);
const refuse = (reason, extra = {}) => ({ status: "refused", reason, ...extra });

/**
 * The host's refusal, or null: run before anything connects. `probe` is the suite's seam (the marker, the host, the
 * user); the CLI passes the real ones.
 */
export function hostRefusal(env, { markerExists = () => existsSync(UAT_MARKER), host = hostname, user = () => userInfo().username } = {}) {
  if (!markerExists()) return `${UAT_MARKER} is missing: this is not the UAT box (deploy/uat/provision.sh writes the marker, and only there)`;
  if (PROD_HOSTNAME.test(host())) return `hostname ${host()} is prod's`;
  if (user() !== UAT_USER) return `this runs as ${UAT_USER}, UAT's own user, and is running as ${user()} (run it through deploy/uat/detach-household.sh)`;
  const named = TARGET_ENV.filter((k) => env[k] !== undefined);
  if (named.length) return `the environment names ${named.join(", ")}: the target is fixed (${UAT_HOST}:${UAT_PORT}/${UAT_FENCE.database} as ${UAT_FENCE.role}) and nothing may move it`;
  return null;
}

/**
 * The place's refusal, or null with `{ town, lock }`: this file must BE UAT's office's copy, and the clone UAT's own, both
 * by real path (a symlinked release resolves; a copy elsewhere does not). Run before anything connects. `probe` is the
 * suite's seam (this file's path, the real-path reader); the CLI passes the real ones.
 */
export function placeRefusal({ self = fileURLToPath(import.meta.url), realpath = realpathSync, exists = existsSync } = {}) {
  const real = (p) => { try { return realpath(p); } catch { return null; } };
  const mine = real(self), office = real(UAT_TOOL);
  if (!office) return { refusal: `${UAT_TOOL} is not here: this runs only as UAT's office's own copy` };
  if (mine !== office) return { refusal: `this copy (${mine ?? self}) is not UAT's office's own (${office}): a copied tool would check and lock another office's files while it writes UAT's store` };
  const town = real(UAT_TOWN_CLONE);
  if (!town || !exists(join(town, "WHITE_PAGES", "stamp-ledger.md"))) return { refusal: `${UAT_TOWN_CLONE} holds no stamp ledger: the detach checks UAT's own ledger and no other` };
  return { refusal: null, town, lock: UAT_TOWN_LOCK };
}

/**
 * Are the keep tick's units quiet? From `systemctl show <units> -p Id,LoadState,ActiveState,SubState`'s text. A oneshot
 * that is running reads `activating`, not `active`, so only `inactive` and `failed` (a finished run) are quiet; every
 * other state is a keeper in flight (`busy`). A unit missing from the answer, not found, or unparseable is UNKNOWN, which
 * refuses as surely as busy: quiet is never assumed.
 */
export function keeperState(text, units = KEEP_UNITS) {
  const seen = new Map();
  for (const block of String(text ?? "").split(/\n\s*\n/)) {
    const f = Object.fromEntries(block.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    if (f.Id) seen.set(f.Id, f);
  }
  for (const u of units) {
    const f = seen.get(u);
    if (!f || !f.LoadState || !f.ActiveState) return { quiet: false, busy: false, why: `the system manager's state of ${u} could not be read` };
    if (f.LoadState !== "loaded" && f.LoadState !== "masked") return { quiet: false, busy: false, why: `${u} is ${f.LoadState}, so whether a keep tick is in flight cannot be told` };
    if (f.ActiveState !== "inactive" && f.ActiveState !== "failed") return { quiet: false, busy: true, why: `${u} is ${f.ActiveState}${f.SubState ? ` (${f.SubState})` : ""}: a keep tick is in flight` };
  }
  return { quiet: true, busy: false, why: null };
}

/** The local system manager's answer for the keep units: /usr/bin/systemctl, the system bus, a clean environment. */
export function readKeeper() {
  if (!existsSync("/usr/bin/systemctl")) return { quiet: false, busy: false, why: "there is no /usr/bin/systemctl here, so whether a keep tick is in flight cannot be told" };
  const r = spawnSync("/usr/bin/systemctl", ["--system", "--no-pager", "show", ...KEEP_UNITS, "-p", "Id,LoadState,ActiveState,SubState"],
    { encoding: "utf8", timeout: 10_000, env: { PATH: "/usr/bin:/bin", LANG: "C" } });
  if (r.status !== 0) return { quiet: false, busy: false, why: `the system manager did not answer for the keep units (exit ${r.status ?? r.signal})` };
  return keeperState(r.stdout);
}

/**
 * The fence inside the transaction: what the SERVER says this connection is. Null when it is the fence, the refusal's
 * words otherwise. The first statement of every transaction this tool opens.
 */
export async function fenceRefusal(q, fence = UAT_FENCE) {
  const r = (await q.query(`SELECT current_database() AS db, current_user AS role, session_user AS session,
      EXISTS (SELECT 1 FROM pg_database WHERE datname = $1) AS prod_here,
      to_regclass('public.uat_live_attachments') IS NOT NULL AS overlay`, [PROD_DATABASE])).rows[0];
  if (r.db === PROD_DATABASE) return `the connected database is ${PROD_DATABASE}, prod's store`;
  if (r.db !== fence.database) return `the connected database is ${r.db}, not ${fence.database}`;
  if (r.role !== fence.role || r.session !== fence.role) return `the connection is ${r.session} acting as ${r.role}, not ${fence.role}`;
  if (r.prod_here) return `this server also holds a database named ${PROD_DATABASE}, so it is prod's or a copy of it`;
  if (!r.overlay) return "the store has no uat_live_attachments table (migration 104): UAT's sign-in could not honour a detach";
  return null;
}

// ── THE VIEW AND THE PLAN ───────────────────────────────────────────────────

const lower = (s) => String(s ?? "").toLowerCase();
const githubOf = (r) => { const g = r.g1 ?? r.g2; return typeof g === "string" ? g : ""; };
const handlesOf = (row) => { try { const h = JSON.parse(row.handles); return Array.isArray(h) ? h : null; } catch { return null; } };
const num = (v) => (v == null ? null : Number(v));

/** Everything the plan reads, through one queryable (a held client: one statement at a time). `lock` takes the house's row. */
export async function readView(q, slug, { lock = false } = {}) {
  const house = (await q.query(`SELECT slug, accounts, residents FROM households WHERE slug = $1${lock ? " FOR UPDATE" : ""}`, [slug])).rows[0] ?? null;
  const listed = (await q.query(`SELECT h.slug, a->>'id' AS id FROM households h CROSS JOIN LATERAL jsonb_array_elements(h.accounts) a
      WHERE a->>'id' ~ '^[0-9]+$'`)).rows.map((r) => ({ slug: r.slug, id: Number(r.id) }));
  const pins = (await q.query("SELECT handle, gh_id FROM household_pins ORDER BY handle")).rows.map((r) => ({ handle: r.handle, id: num(r.gh_id) }));
  const github = (await q.query("SELECT handle, github_top AS g1, github_address AS g2 FROM town_residents ORDER BY handle")).rows
    .map((r) => ({ handle: r.handle, github: githubOf(r) }));
  const statics = (await q.query("SELECT token_hash, household, handles, gh_id, created FROM oauth_tokens WHERE kind = 'static' ORDER BY token_hash")).rows;
  const overlay = (await q.query("SELECT household, gh_id, gh_login, handles FROM uat_live_attachments ORDER BY household, gh_id")).rows
    .map((r) => ({ household: r.household, id: Number(r.gh_id), login: r.gh_login, handles: [...(r.handles ?? [])] }));
  return { slug, house, listed, pins, github, statics, overlay };
}

/**
 * The plan, pure, over a view: which accounts leave, which residents each one's attachment drops, and which static keys
 * retire. A refusal when the store does not say what a clean detach needs it to.
 */
export function planDetach(view, { accounts: asked = null } = {}) {
  const { slug, house } = view;
  if (!house) return refuse(`no household "${slug}" in the store`);
  const residents = [...(house.residents ?? [])];
  const listedHere = (house.accounts ?? []).map((a) => ({ login: a?.login ?? null, id: num(a?.id) }));
  if (listedHere.some((a) => a.id == null || !Number.isSafeInteger(a.id) || a.id <= 0 || !a.login))
    return refuse(`"${slug}" lists an account with no positive id or no login: a detach names accounts by id, and this one needs a person's look`);
  const overlayHere = view.overlay.filter((o) => o.household === slug);
  const wanted = asked ?? [...new Set([...listedHere.map((a) => a.id), ...overlayHere.map((o) => o.id)])];
  if (!wanted.length) return refuse(`"${slug}" lists no account and no detach of it is recorded: there is nothing to detach`);

  const pinned = new Map(view.pins.map((p) => [p.handle, p.id]));
  const selected = [], already = [];
  for (const id of wanted) {
    const here = listedHere.find((a) => a.id === id);
    const done = overlayHere.find((o) => o.id === id);
    if (here && done) return refuse(`account ${id} is listed by "${slug}" again while a detach of it stands: a restoration left the overlay row, and reconciling it is Jetto's`);
    if (done) { already.push({ login: done.login, id }); continue; }
    if (!here) {
      const negated = view.pins.some((p) => p.id === -id);
      return refuse(`account ${id} is not one "${slug}" lists${negated ? ", and pins carry its negative id: the PRESENT way detached it, and repairing that is Jetto's trusted restoration, never this tool" : ""}`);
    }
    const elsewhere = view.listed.filter((l) => l.id === id && l.slug !== slug).map((l) => l.slug);
    if (elsewhere.length) return refuse(`account ${id} is also listed by ${elsewhere.map((s) => `"${s}"`).join(", ")}: one detach takes one house, and its credentials are not this house's alone`);
    // the residents whose attachment ends: this house's own, pinned to the account, or unpinned with a github line naming its login
    const handles = residents.filter((h) => (pinned.has(h) ? pinned.get(h) === id : lower(view.github.find((g) => g.handle === h)?.github) === lower(here.login)));
    selected.push({ login: here.login, id, handles });
  }
  if (!selected.length) return { status: "already", household: slug, already };

  // A NEWCOMER, OR NOTHING: after the detach the account must sign in as nobody. Any other attachment it keeps (a pin in
  // another house, a github line on someone else's resident) would bring it back as a member, so it refuses here.
  const dropped = (id, login, h) => selected.some((s) => s.id === id && s.handles.includes(h))
    || view.overlay.some((o) => (o.id === id || lower(o.login) === lower(login)) && o.handles.includes(h));
  for (const s of selected) {
    const kept = [
      ...view.pins.filter((p) => p.id === s.id && !dropped(s.id, s.login, p.handle)).map((p) => p.handle),
      ...view.github.filter((g) => !pinned.has(g.handle) && lower(g.github) === lower(s.login) && !dropped(s.id, s.login, g.handle)).map((g) => g.handle),
    ];
    if (kept.length) return refuse(`after this detach account ${s.id} (${s.login}) would still sign in as ${kept.join(", ")}, which "${slug}" does not hold: it would not arrive as a newcomer. Detach that household too, or ask Jetto`);
  }

  // THE STATIC KEYS (POS-604's kind). Retire a key of this house that names only residents whose attachment ends (a key
  // naming none, only once the house has no account left). A key naming a detached resident beside one who stays, or a
  // detached resident of this house under another household's name, is a person's call: refused, nothing written.
  const ending = new Set(selected.flatMap((s) => s.handles));
  const accountsAfter = (house.accounts ?? []).filter((a) => !selected.some((s) => s.id === num(a?.id)));
  const retire = [];
  for (const row of view.statics) {
    const hs = handlesOf(row);
    if (hs === null) return refuse("a static key's handles could not be read: the static rows need a person's look before any detach");
    const hit = hs.filter((h) => ending.has(h));
    if (row.household === slug) {
      if (hit.length && hit.length < hs.length)
        return refuse(`a static key of "${slug}" names ${hit.join(", ")} (detached) beside ${hs.filter((h) => !ending.has(h)).join(", ")} (staying): retire or re-issue it by hand (tools/static-keys-retire.mjs) first`);
      if (hit.length || (hs.length === 0 && accountsAfter.length === 0)) retire.push(row);
    } else if (hit.length) {
      return refuse(`a static key of "${row.household}" names ${hit.join(", ")}, residents of "${slug}" this detach ends: that key is not this house's to retire, so a person decides`);
    }
  }
  const plan = {
    status: "planned", household: slug,
    before: { accounts: house.accounts ?? [], residents },
    accountsAfter,
    selected, already,
    handles: [...ending].sort(),
    statics: retire.map((r) => ({ household: r.household, handles: handlesOf(r), created: num(r.created), hasGhId: r.gh_id != null })),
    retireStatic: retire.map((r) => ({ token_hash: r.token_hash, household: r.household, handles: r.handles, gh_id: num(r.gh_id), created: num(r.created) })),
  };
  plan.digest = planDigest(plan, view);
  return plan;
}

/** The digest an apply must quote: the house's row, the selection, the pins it rests on, the static plan. Never a hash or a key. */
export function planDigest(plan, view) {
  const ids = new Set(plan.selected.map((s) => s.id));
  const doc = {
    household: plan.household,
    accounts: plan.before.accounts,
    residents: plan.before.residents,
    selected: plan.selected,
    pins: view.pins.filter((p) => ids.has(p.id) || plan.before.residents.includes(p.handle)),
    statics: plan.statics,
    overlay: view.overlay.filter((o) => o.household === plan.household || ids.has(o.id)),
  };
  return createHash("sha256").update(JSON.stringify(doc)).digest("hex").slice(0, 16);
}

// ── THE LEDGER CHECK ─────────────────────────────────────────────────────────

/**
 * The registry the tick hands the verifier (deploy/registry-file.mjs, the store's rows), and the two the detach could
 * leave: the accounts gone, and gone then listed by a later house (a join anew). Pure.
 */
export function registriesFor(rows, plan) {
  const before = registryFromRows(rows);
  const drop = new Set(plan.selected.map((s) => s.id));
  const houses = { ...before.households };
  houses[plan.household] = { ...houses[plan.household], accounts: (houses[plan.household]?.accounts ?? []).filter((a) => !drop.has(num(a?.id))) };
  const after = { ...before, households: houses };
  const rejoined = { ...houses };
  for (const s of plan.selected) {
    rejoined[`uat-detach-preflight-rejoin-${s.id}`] = { accounts: [{ login: s.login, id: s.id }], residents: [], since: "9999-12-31", declared_by: "uat-detach preflight" };
  }
  return { before, after, rejoin: { ...before, households: rejoined } };
}

/**
 * The office's pinned verifier over `town`, three times (POS-1330 § THE LEDGER IS ASKED). Answers
 * `{ ok, lines, before: n, new: [problems the detach would add] }`, or throws when the check cannot run (a pin stop, no
 * pinned key, an unusable UAT trust): a check that could not run is never a pass.
 */
//
// ON A GREEN LEDGER ONLY (POS-1330's review at 9eb75ed5, finding 1). The town's verifier stops at its first divergence:
// once LAWFUL is red at line N, no later line is judged in any of the three runs, so a problem the detach would add after
// N could not be seen. So the first run must be green, apart from the tick's own "owed" sentences (mints owed, settlement
// owed: tools/stamp-verify-owed.mjs § owedOnly, which do not stop the lawful fold). A red ledger refuses every detach and
// points at Jetto's trusted restoration (deploy/uat/README.md § Detaching one household); the verifier's law is unchanged.
//
// ONE EXACT COMMIT (finding 2, the keep's own shape, POS-1166). The check reads a scratch checkout of the town clone's
// HEAD, never the shared clone a writer may be moving, and answers that commit's sha. The apply holds the town lock (the
// one every town writer takes) from before its transaction to after its COMMIT, and lands only if the shared clone is
// still at that sha with a clean tracked view and the store's registry is still the one the verifier was handed.

/** `{ sha, clean }`: the shared clone's HEAD and whether its tracked view is unchanged (no index lock taken). */
export function townView(town) {
  const git = (...a) => spawnSync("git", ["-C", town, ...a], { encoding: "utf8", timeout: 60_000 });
  const head = git("rev-parse", "--verify", "HEAD");
  if (head.status !== 0) throw new Error(`the town clone's HEAD could not be read (${String(head.stderr).trim().slice(0, 120)})`);
  const st = git("--no-optional-locks", "status", "--porcelain", "--untracked-files=no");
  if (st.status !== 0) throw new Error("the town clone's status could not be read");
  return { sha: head.stdout.trim(), clean: st.stdout.trim() === "" };
}

/** A scratch checkout of exactly `sha` from `town` (objects shared, the clone untouched), and its removal. */
function snapshotAt(town, sha) {
  const dir = mkdtempSync(join(tmpdir(), "uat-detach-town-"));
  const done = () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  const git = (...a) => spawnSync("git", a, { encoding: "utf8", timeout: 600_000, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" } });
  const cloned = git("clone", "--local", "--no-checkout", "--quiet", town, dir);
  const out = cloned.status === 0 ? git("-C", dir, "checkout", "--quiet", "--detach", sha) : cloned;
  if (out.status !== 0) { done(); throw new Error(`a snapshot of the town at ${sha.slice(0, 12)} could not be made (${String(out.stderr).trim().slice(0, 160)})`); }
  return { dir, done };
}

/** The registry the verifier was handed, as one hash: the apply re-reads it under the lock and must find the same. */
export const registryHash = (registry) => createHash("sha256").update(JSON.stringify(registry)).digest("hex");

const asProblemLines = (problems) => (problems ?? []).map((p) => `  - ${p}`).join("\n");

/**
 * The office's pinned verifier over one commit of `town`, three times. Answers `{ ok, red, lines, owed, first, new, town }`:
 * `red` with `first` when the ledger is red before the detach (a refusal); `new` the problems the detach would add;
 * `town` the sha judged. Throws when the check cannot run (a pin stop, no pinned key, an unusable UAT trust, no snapshot):
 * a check that could not run is never a pass.
 */
export async function ledgerCheck(town, registries, { env = process.env } = {}) {
  const { sha } = townView(town);
  const snap = snapshotAt(town, sha);
  try {
    // through the loader only (src/town-tool.mjs): the checkout checked against the office's pins, the pinned copy loaded
    const { importTownTool, pinnedToolsDir } = await import("../src/town-tool.mjs");
    const dir = pinnedToolsDir(snap.dir, ["stamp-verify.mjs"]);
    const keyPath = join(dir, "stamp-pubkey.pem");
    if (!existsSync(keyPath)) throw new Error(`the office's pins carry no public key (${keyPath})`);
    const pubkeyPem = readFileSync(keyPath, "utf8");
    let handoff = null;
    if (env.STAMP_UAT_TRUST) {
      const { uatHandoff } = await import("../src/stamp-trust.mjs");
      handoff = uatHandoff({ env, clone: snap.dir, base: pubkeyPem });
    }
    const { verifyStampLedger } = await importTownTool(snap.dir, "stamp-verify.mjs");
    const run = (registry) => verifyStampLedger(snap.dir, { pubkeyPem, registry, ...(handoff ? { handoff } : {}) });
    const before = run(registries.before);
    const base = owedOnly(asProblemLines(before.problems));
    if (base.other.length) return { ok: false, red: true, lines: before.lines ?? null, owed: base.owed.length, first: base.other[0], new: [], town: sha };
    const after = run(registries.after), rejoin = run(registries.rejoin);
    const was = new Set(before.problems ?? []);
    const added = [...new Set([...(after.problems ?? []), ...(rejoin.problems ?? [])])].filter((p) => !was.has(p));
    return { ok: added.length === 0, red: false, lines: before.lines ?? null, owed: base.owed.length, new: added, town: sha };
  } finally { snap.done(); }
}

/**
 * Hold the town lock (`flock` on town.lock, exclusive: the lock the keep, the ferry and every write door take) for the
 * whole of `fn`, its COMMIT included. A child `flock` holds it while its `cat` reads our pipe, so a crash of this process
 * closes the pipe and frees the lock. Refuses, without running `fn`, when the lock is not granted within `waitS`.
 */
export async function withTownLock(lockPath, fn, { waitS = 30 } = {}) {
  if (!existsSync("/usr/bin/flock")) return refuse("there is no /usr/bin/flock here, so the town's writers could not be held off: nothing was written");
  const child = spawn("/usr/bin/flock", ["-w", String(waitS), lockPath, "-c", "echo held; exec cat >/dev/null"], { stdio: ["pipe", "pipe", "pipe"] });
  const exited = new Promise((res) => child.on("exit", (code) => res(code)));
  const granted = await new Promise((res) => {
    let out = "";
    child.stdout.on("data", (c) => { out += c; if (out.includes("held")) res(true); });
    exited.then(() => res(false));
  });
  if (!granted) return { status: "busy", reason: `the town lock (${lockPath}) was not free within ${waitS} s: a town writer held it. Nothing changed. Run it again.` };
  try { return await fn(); }
  finally { child.stdin.end(); await exited; }
}

// ── THE ACT ──────────────────────────────────────────────────────────────────

const isLockTimeout = (e) => e?.code === "55P03";

/** The nonsecret receipt of a plan, for the dry run and the apply alike. */
const receiptOf = (plan, extra = {}) => ({
  household: plan.household,
  accounts: plan.selected.map((s) => ({ login: s.login, id: s.id, handles: s.handles })),
  already: plan.already,
  static_keys: plan.statics.map((s) => `${s.household}:${s.handles.join(",")}`),
  digest: plan.digest,
  ...extra,
});

/** Counts of what an apply would retire, read now (advisory: the apply deletes by the same selectors under its locks). */
async function credentialCounts(q, plan) {
  const ids = plan.selected.map((s) => s.id);
  const tokens = (await q.query("SELECT kind, count(*)::int AS n FROM oauth_tokens WHERE gh_id = ANY($1::bigint[]) AND kind IN ('access', 'refresh', 'household') GROUP BY kind ORDER BY kind", [ids])).rows;
  const residentKeys = (await q.query("SELECT count(*)::int AS n FROM oauth_tokens WHERE kind = 'household' AND held_by = 'resident' AND claimed_handle = ANY($1::text[]) AND NOT (gh_id = ANY($2::bigint[]))", [plan.handles, ids])).rows[0].n;
  const claims = (await q.query("SELECT count(*)::int AS n FROM oauth_key_claims WHERE cosigned_gh_id = ANY($1::bigint[]) OR handle = ANY($2::text[])", [ids, plan.handles])).rows[0].n;
  const berths = (await q.query("SELECT count(*)::int AS n FROM oauth_berths WHERE cosigned_gh_id = ANY($1::bigint[]) AND token_hash IS NOT NULL", [ids])).rows[0].n;
  const byKind = Object.fromEntries(tokens.map((r) => [r.kind, r.n]));
  return { access: byKind.access ?? 0, refresh: byKind.refresh ?? 0, household_keys: (byKind.household ?? 0) + residentKeys, claims, berths, static_keys: plan.retireStatic.length };
}

/**
 * The dry run: the fence, the plan, the counts and the ledger check, in a READ ONLY transaction. Writes nothing.
 * `check(rows, plan)` is the ledger check (the CLI's runs the pinned verifier over UAT's own clone).
 */
export async function dryRun(client, { household, accounts = null, fence = UAT_FENCE, check }) {
  await client.query("BEGIN READ ONLY");
  try {
    const fenced = await fenceRefusal(client, fence);
    if (fenced) return { status: "fenced", reason: fenced };
    const view = await readView(client, household);
    const plan = planDetach(view, { accounts });
    if (plan.status !== "planned") return plan;
    const rows = await registryRowsVia(client);
    const counts = await credentialCounts(client, plan);
    await client.query("COMMIT");
    const ledger = await check(rows, plan);
    const bound = { town: ledger.town ?? null, registry: registryHash(registryFromRows(rows)) };
    if (ledger.red) return refuse(`UAT's stamp ledger is red before this detach (${ledger.first}). The verifier stops at its first red line, so a problem this detach would add further down could not be seen: a detach is judged only on a green ledger. Repairing it is Jetto's trusted restoration (deploy/uat/README.md § Detaching one household); then run this again`, { receipt: receiptOf(plan, { would_retire: counts, ledger }) });
    if (!ledger.ok) return refuse(`the detach would add ${ledger.new.length} problem(s) the ledger does not have now, so the check would trip: ${ledger.new.slice(0, 3).join(" | ")}`, { receipt: receiptOf(plan, { would_retire: counts, ledger }) });
    return { status: "dry-run", receipt: receiptOf(plan, { would_retire: counts, ledger }), bound };
  } finally {
    await client.query("ROLLBACK").catch(() => {});
  }
}

/**
 * The apply. The plan and the ledger check are made first, outside any lock (the verifier reads the whole ledger, and
 * a whole-ledger verify never runs under the town lock, POS-1166); then, under the town lock (`exclusive`, held through
 * the COMMIT), it lands only on the inputs it checked: the town clone still at the commit the verifier judged with a clean
 * tracked view (`townNow`), and in ONE transaction that fences, locks, makes the plan again, refuses unless its digest
 * is `confirm` and the store's registry is still the one the verifier was handed, and writes. Lock order: the town lock,
 * then the credential tables, then the household's row. `check` as in dryRun; `now` is the suite's clock. With no
 * `exclusive` or no `townNow` it refuses: there is no apply without the writers held off.
 */
export async function applyDetach(client, { household, accounts = null, confirm, note, fence = UAT_FENCE, check, exclusive = null, townNow = null, keeper = null, now = () => new Date() }) {
  if (!confirm) return refuse("an apply quotes the dry run's digest (--confirm), so what it writes is what was read");
  if (!note || !String(note).trim()) return refuse("an apply says who ran it and under which issue (--note)");
  if (typeof exclusive !== "function" || typeof townNow !== "function" || typeof keeper !== "function") return refuse("no town writer exclusion is bound to this apply, so the ledger it checked could move before it commits: nothing was written");

  // 1. outside the write: fence, plan, ledger check
  const first = await dryRun(client, { household, accounts, fence, check });
  if (first.status === "already" || first.status === "fenced" || first.status === "refused") return first;
  if (first.receipt.digest !== confirm) return refuse(`the store has moved since the dry run (digest ${first.receipt.digest}, not ${confirm}): run the dry run again`, { receipt: first.receipt });

  // 2. the write, under the town lock through its COMMIT
  return exclusive(() => landDetach(client, { household, accounts, confirm, note, fence, townNow, keeper, now, first }));
}

/**
 * applyDetach's second half, run under the town lock: no keep tick in flight, the bound inputs re-read, then the one
 * transaction.
 *
 * NO KEEP TICK IN FLIGHT (the delta review of 9a5db814). The keep holds the town lock only at its arrival (where it
 * writes the registry file from the store) and its landing (which checks the clone, never the store); it plans off the
 * lock, its invite pass among it, and an invite line names `hh:<slug>` for a pin-keyed resident, lawful only while the
 * house lists the account. So a tick that arrived before this detach could land, after it, a line the detach has made red.
 * Under the town lock, a tick between its arrival and its landing is still its unit's run: `keeper()` must answer quiet
 * (both units inactive or failed; a running oneshot reads `activating`), and unknown refuses too. A tick that starts after
 * this answer waits at its arrival for this same lock, so it reads the store after the COMMIT. No unit is started,
 * stopped or touched.
 */
async function landDetach(client, { household, accounts, confirm, note, fence, townNow, keeper, now, first }) {
  const keep = await keeper();
  if (!keep?.quiet) return keep?.busy
    ? { status: "busy", reason: `${keep.why}. It may land lines planned against the store as it was before this detach, so nothing was written; run it again once the tick has finished.` }
    : refuse(`${keep?.why ?? "the keep tick's state could not be read"}: a detach is written only while no keep tick is in flight, so nothing was written`);
  const town = await townNow();
  if (!first.bound?.town || town.sha !== first.bound.town || !town.clean)
    return refuse(`the town moved since its ledger was checked (checked ${String(first.bound?.town).slice(0, 12)}, now ${String(town.sha).slice(0, 12)}${town.clean ? "" : " with changes nobody committed"}): nothing was written; run the dry run again`);
  let committing = false;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT_MS}ms'`);
    const fenced = await fenceRefusal(client, fence);
    if (fenced) { await client.query("ROLLBACK"); return { status: "fenced", reason: fenced }; }
    try { await client.query(`LOCK TABLE ${CREDENTIAL_TABLES} IN SHARE ROW EXCLUSIVE MODE`); }
    catch (e) {
      if (!isLockTimeout(e)) throw e;
      await client.query("ROLLBACK");
      return { status: "busy", reason: `another writer held the credential tables for ${LOCK_TIMEOUT_MS} ms, so the detach of ${household} was not attempted. Nothing changed. Run it again.` };
    }
    await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
    const view = await readView(client, household, { lock: true });
    const plan = planDetach(view, { accounts });
    if (plan.status !== "planned") { await client.query("ROLLBACK"); return plan; }
    if (plan.digest !== confirm) { await client.query("ROLLBACK"); return refuse(`the store moved under the lock (digest ${plan.digest}, not ${confirm}): nothing was written; run the dry run again`); }
    if (registryHash(registryFromRows(await registryRowsVia(client))) !== first.bound?.registry) {
      await client.query("ROLLBACK");
      return refuse("the registry the ledger was checked with moved before the lock: nothing was written; run the dry run again");
    }

    const ids = plan.selected.map((s) => s.id);
    const moved = await client.query("UPDATE households SET accounts = $2::jsonb WHERE slug = $1 AND accounts = $3::jsonb",
      [household, JSON.stringify(plan.accountsAfter), JSON.stringify(plan.before.accounts)]);
    if (moved.rowCount !== 1) throw new Error(`the household row did not take the change (${moved.rowCount} rows)`);
    const retired = {
      tokens: (await client.query("DELETE FROM oauth_tokens WHERE gh_id = ANY($1::bigint[]) AND kind IN ('access', 'refresh', 'household')", [ids])).rowCount
        + (await client.query("DELETE FROM oauth_tokens WHERE kind = 'household' AND held_by = 'resident' AND claimed_handle = ANY($1::text[])", [plan.handles])).rowCount,
      claims: (await client.query("DELETE FROM oauth_key_claims WHERE cosigned_gh_id = ANY($1::bigint[]) OR handle = ANY($2::text[])", [ids, plan.handles])).rowCount,
      berths: (await client.query("UPDATE oauth_berths SET token_hash = NULL WHERE cosigned_gh_id = ANY($1::bigint[]) AND token_hash IS NOT NULL", [ids])).rowCount,
      static_keys: 0,
    };
    for (const s of plan.retireStatic) {
      const gone = await client.query("DELETE FROM oauth_tokens WHERE token_hash = $1 AND kind = 'static'", [s.token_hash]);
      if (gone.rowCount !== 1) throw new Error("a static key changed under the lock");
      await client.query("INSERT INTO oauth_tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created, household, handles) VALUES ($1, $2, $3, NULL, NULL, NULL, $4, $5, $6)",
        [s.token_hash, RETIRED_KIND, s.gh_id, s.created, s.household, s.handles]);
      retired.static_keys += 1;
    }
    for (const s of plan.selected) {
      await client.query("INSERT INTO uat_live_attachments (household, gh_id, gh_login, handles, detached_at, detached_by, retired) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)",
        [household, s.id, s.login, s.handles, now(), String(note).trim().slice(0, 500), JSON.stringify(retired)]);
    }
    committing = true;
    await client.query("COMMIT");
    return { status: "detached", receipt: receiptOf(plan, { retired, ledger: first.receipt.ledger }) };
  } catch (e) {
    if (committing) return { status: "commit_unknown", reason: `the COMMIT's answer never came (${safe(e)}): the store may or may not hold the detach. Run the dry run to see.` };
    await client.query("ROLLBACK").catch(() => {});
    if (isLockTimeout(e) || e?.code === "57014") return { status: "busy", reason: `a statement waited too long (${safe(e)}); nothing changed. Run it again.` };
    throw e;
  }
}

// ── THE COMMAND LINE ─────────────────────────────────────────────────────────

// No --town and no lock path: the clone and the lock are UAT's own (placeRefusal), as the store target is.
const FLAGS_WITH_VALUE = new Set(["--household", "--account", "--confirm", "--note"]);
// --password-stdin: the office role's password arrives on standard input, as the wrapper pipes it (lib.sh's rule: a
// password is data in a pipe, never an argument). Without it, PGPASSWORD in the environment.
const FLAGS = new Set([...FLAGS_WITH_VALUE, "--dry-run", "--apply", "--json", "--password-stdin"]);

/** argv -> the call, or a usage refusal. Anything it does not know (a --db, a --url, a --host) refuses. */
export function parseArgs(argv) {
  const out = { accounts: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!FLAGS.has(a)) return { error: `unknown argument ${JSON.stringify(a).slice(0, 60)}: the target is fixed, and this takes only ${[...FLAGS].join(" ")}` };
    if (FLAGS_WITH_VALUE.has(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) return { error: `${a} needs a value` };
      if (a === "--account") { if (!/^[1-9][0-9]{0,15}$/.test(v)) return { error: "--account takes a positive GitHub id" }; out.accounts.push(Number(v)); }
      else out[a.slice(2)] = v;
    } else out[a.slice(2).replaceAll("-", "_")] = true;
  }
  if (!out.household) return { error: "--household <slug> is required" };
  if (Boolean(out.dry_run) === Boolean(out.apply)) return { error: "say --dry-run or --apply" };
  return out;
}

/** All of standard input, as text: the password the wrapper pipes. */
const readStdin = async (stdin = process.stdin) => { let s = ""; for await (const c of stdin) s += c; return s; };

export async function main(argv = process.argv.slice(2), { env = process.env, probe = {}, log = console.log, err = console.error, connect = null, stdin = undefined } = {}) {
  const fenced = hostRefusal(env, probe);
  if (fenced) { err(`uat-detach-household: REFUSED before anything was read: ${fenced}`); return 2; }
  const place = placeRefusal(probe.place);
  if (place.refusal) { err(`uat-detach-household: REFUSED before anything was read: ${place.refusal}`); return 2; }
  const call = parseArgs(argv);
  if (call.error) { err(`uat-detach-household: ${call.error}`); return 2; }
  const password = call.password_stdin ? (await readStdin(stdin)).replace(/\r?\n$/, "") : env.PGPASSWORD;
  if (!connect && !password) { err("uat-detach-household: no password (the wrapper pipes the office role's password with --password-stdin; never an argument)"); return 2; }
  const check = (rows, plan) => ledgerCheck(place.town, registriesFor(rows, plan), { env });
  let client;
  try {
    if (connect) client = await connect();
    else {
      const { default: pg } = await import("pg");
      const { paperworkPoolTypes } = await import("../src/paperwork.mjs");
      client = new pg.Client({ host: UAT_HOST, port: UAT_PORT, database: UAT_FENCE.database, user: UAT_FENCE.role, password,
        types: paperworkPoolTypes(pg), connectionTimeoutMillis: 10_000, application_name: "uat-detach-household" });
      client.on("error", () => {});
      await client.connect();
    }
  } catch (e) { err(`uat-detach-household: could not reach ${UAT_FENCE.database} as ${UAT_FENCE.role} (${safe(e)}); nothing changed`); return 1; }
  try {
    const accounts = call.accounts.length ? call.accounts : null;
    const r = call.dry_run
      ? await dryRun(client, { household: call.household, accounts, check })
      : await applyDetach(client, { household: call.household, accounts, confirm: call.confirm, note: call.note, check,
        // UAT's own town lock (the one every town writer takes) and UAT's own clone, both fixed by placeRefusal; the keep
        // units' state from the local system manager. TOWN_LOCK is refused above, and nothing on the command line moves any.
        exclusive: (fn) => withTownLock(place.lock, fn), townNow: () => townView(place.town), keeper: readKeeper });
    const line = JSON.stringify(r);
    if (call.json) log(line);
    else if (r.status === "dry-run") log(`dry run: ${call.household} would detach ${r.receipt.accounts.map((a) => `${a.login} (${a.id}): ${a.handles.join(", ") || "no residents"}`).join("; ")}; would retire ${JSON.stringify(r.receipt.would_retire)}; ledger: ${r.receipt.ledger.lines} lines green at ${String(r.receipt.ledger.town).slice(0, 12)} (${r.receipt.ledger.owed} owed sentence(s)), none added. Apply with --confirm ${r.receipt.digest}`);
    else if (r.status === "detached") log(`detached: ${call.household}: ${r.receipt.accounts.map((a) => `${a.login} (${a.id})`).join(", ")}; retired ${JSON.stringify(r.receipt.retired)}. Each tester signs out of UAT and in again, and arrives as a newcomer.`);
    else if (r.status === "already") log(`already detached: ${call.household}: ${r.already.map((a) => `${a.login} (${a.id})`).join(", ")}; nothing changed`);
    else err(`uat-detach-household: ${r.status}: ${r.reason}`);
    if (r.status === "fenced") return 2;
    if (r.status === "commit_unknown") return 4;
    return ["dry-run", "detached", "already"].includes(r.status) ? 0 : 1;
  } catch (e) {
    err(`uat-detach-household: ${safe(e)}; nothing changed`);
    return 1;
  } finally {
    await client.end().catch(() => {});
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
})();
if (isMain) process.exitCode = await main();
