// uat-detach-household.test.mjs — POS-1330: un-join a tester on UAT, and the stamp record stays green.
//
// Darko, 2026-12-03 (CORE-210/a): "Un-join testers the present way and accept the red record on the test site this
// week". The option he chose ends: "Rivet builds a detach the check does not trip, on the week 50 train."
// The issue's falsifier: "un-join one test household on the test site, run a tick, and the verify line is green with
// the ledger's line count unchanged or grown."
//
// Every house, handle, login, id and key here is INVENTED. The store is a real Postgres, every migration applied, in a
// database actually named world2_uat, so the detach runs against the tool's own fixed fence and never a test's stand-in.
// The ledger tests build a town that carries the town's own engine (the office's pins), over a ledger signed with a key
// this file holds, and run the tick's own steps over it.
//
//   O   the overlay: read on UAT only, a production sign-in unchanged, an unreadable overlay a 503
//   D   the detach: a dry run writes nothing; the apply makes a newcomer, retires every old credential, leaves everyone
//       else and every pin, resident and printed byte alone; a join anew is reachable and resurrects nothing
//   I   idempotent: a second run is "already detached"
//   M   multi-account and the login fallback
//   R   the refusals: the present way's detach, an account elsewhere, a static key a person must decide on
//   C   concurrency: a store that moved since the dry run, a writer holding the credential tables, a failure mid-write
//   F   the fence: the wrong database, the wrong role, a server holding world2_dev, and the backend called directly
//   L   the ledger: green before, green after, green after the join anew, line count grown by the tick; the present way
//       turns it red (the control); a two-spelling welcome is refused before it can be
//
//   node --test test/uat-detach-household.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createPrivateKey, generateKeyPairSync, sign as edSign } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

import { fixtureTown, putValues } from "./fixture.mjs";
import { seedRegistry, recordInProcess } from "./helpers/office-under-test.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import { startStore, treeDatabase } from "./helpers/embedded-store.mjs";
import { paperOnPool, paperworkPoolTypes } from "../src/paperwork.mjs";
import { householdFor, keyLookup, claimLookup, oauthLookup, berthLookup, mintHouseholdKey, mintClaim, claimByAsk, cosignClaim, mintBerth,
  sha256, SignInUnreadable, DetachmentsUnreadable } from "../src/oauth.mjs";
import { staticLookup, INSERT_STATIC, staticRowArgs, RETIRED_KIND } from "../src/static-keys.mjs";
import { overlayAsked, OVERLAY_ENV, detachmentsOf } from "../src/uat-live-attachments.mjs";
import { loadRegistry, loadRegistryRows } from "../src/registry-store.mjs";
import { renderPublicRegistry } from "../src/registry-rows.mjs";
import { houseForAccount } from "../src/residency.mjs";
import { LANDED } from "../world2/tools/migrations-landed.mjs";
import { UAT_FENCE, dryRun, applyDetach, fenceRefusal, hostRefusal, parseArgs, main, ledgerCheck, registriesFor, withTownLock, townView,
  keeperState, placeRefusal, UAT_TOWN_CLONE, UAT_TOWN_LOCK, KEEP_UNITS } from "../tools/uat-detach-household.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinTown, stageTownTools } from "./helpers/pinned-town.mjs";
import { NO_TOWN, townClone, townModuleUrl } from "./fixture-paths.mjs";
import { writeRegistryFile } from "../deploy/registry-file.mjs";
import { main as welcomePass } from "../deploy/welcome-pass.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { planHouseKey, appendHouseKey, registryWith } from "../src/house-key.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// section L's town engine, read before any test is registered (see § L)
const TOWN = townClone();
const HAS_ENGINE = Boolean(TOWN) && existsSync(join(TOWN, "tools", "household-keys.mjs"));
const SKIP_L = !TOWN ? NO_TOWN : (!HAS_ENGINE && "the town clone predates tools/household-keys.mjs (town d95e81c1c)");
const ENGINE = HAS_ENGINE ? await import(townModuleUrl("tools", "stamp-mint.mjs")) : null;
const TOOL = join(ROOT, "tools", "uat-detach-household.mjs");

// ── the town, invented ───────────────────────────────────────────────────────
//   hedge-lane   the tester's house: tess's account holds two pinned residents and one unpinned one whose ADDRESS
//                `github:` line names the account (sign-in's login fallback)
//   two-doors    a house of two accounts, ann's and bo's
//   the-quay     the operator's house, opal; its static key carries opal's gh_id (roles)
const TESS = { login: "tess-gh", id: 5101 }, ANN = { login: "ann-gh", id: 5201 }, BO = { login: "bo-gh", id: 5202 }, OPAL = { login: "opal-gh", id: 5301 };
const HOUSES = () => ({
  "hedge-lane": { name: "Hedge Lane", accounts: [TESS], residents: ["tess", "tess-agent", "tess-unpinned"], since: "2026-08-01", declared_by: "fixture" },
  "two-doors": { name: "Two Doors", accounts: [ANN, BO], residents: ["ann", "bo"], since: "2026-08-03", declared_by: "fixture" },
  "the-quay": { name: "The Quay", accounts: [OPAL], residents: ["opal"], since: "2026-07-01", declared_by: "fixture" },
});
const PINS = () => ({
  ann: { login: ANN.login, id: ANN.id, pinned: "2026-08-03" },
  bo: { login: BO.login, id: BO.id, pinned: "2026-08-03" },
  opal: { login: OPAL.login, id: OPAL.id, pinned: "2026-07-01" },
  tess: { login: TESS.login, id: TESS.id, pinned: "2026-08-01" },
  "tess-agent": { login: TESS.login, id: TESS.id, pinned: "2026-08-02" },
});
const RESIDENTS = [["tess", TESS.login], ["tess-agent", TESS.login], ["tess-unpinned", TESS.login], ["ann", ANN.login], ["bo", BO.login], ["opal", OPAL.login]];

// ── the store: a database NAMED world2_uat ──────────────────────────────────
// On a pool tree, a database on the tree's own server (dropped at the end); anywhere else (CI) a server of this file's own.
async function uatStore() {
  try {
    const s = await treeDatabase(UAT_FENCE.database, { from: "floor", fresh: true });
    return { s, end: () => s.drop() };
  } catch (e) {
    if (!/no tree server/.test(String(e?.message))) throw e;
    const s = await startStore({ db: UAT_FENCE.database });
    return { s, end: () => s.stop() };
  }
}
const { s: S, end: endStore } = await uatStore();
const su = await S.connect("postgres", "postgres");
assert.equal((await su.query("SELECT 1 FROM pg_database WHERE datname = 'world2_dev'")).rowCount, 0,
  "this file's server holds a database named world2_dev already: the fence would (rightly) refuse every detach here");
{ // the town index the login fallback reads (town_residents), as the ingest writes it
  const town = fixtureTown();
  for (const [h, gh] of RESIDENTS) putValues(town, "residents", [h, JSON.stringify({ handle: h, is_office: false, last_active: null, address: { data: { since: "2026-08-01", github: gh }, body: `# ${h}` } })]);
  const w = await S.connect("law_ingester");
  try { await w.query("BEGIN"); await seedTownIndex(w, town); await w.query("COMMIT"); } finally { await w.end(); }
}
const tis = await import("../src/town-index-store.mjs");
const ixPool = new pg.Pool({ connectionString: S.url("office_api"), max: 2 });
ixPool.on("error", () => {});
tis.__setTownIndexPoolForTest(ixPool);
tis.__resetRosterForTest(); tis.__resetProbeForTest();
await tis.refreshStoreRoll(); await tis.refreshStoreProbe();
const unrecord = await recordInProcess(S);
const paperPool = new pg.Pool({ connectionString: S.url("office_api"), max: 3, types: paperworkPoolTypes(pg) });
paperPool.on("error", () => {});
const P = paperOnPool(paperPool);
const owner = await S.connect("world2_owner");
const oq = (sql, params) => owner.query(sql, params);

// UAT's sign-in, in this process: the suite's switch, since this box has no marker (every lookup reads process.env)
const wasSwitch = process.env[OVERLAY_ENV];
process.env[OVERLAY_ENV] = "1";

const clients = [];
const office = async () => { const c = await S.connect("office_api"); c.on("error", () => {}); clients.push(c); return c; };
after(async () => {
  if (wasSwitch === undefined) delete process.env[OVERLAY_ENV]; else process.env[OVERLAY_ENV] = wasSwitch;
  for (const c of clients) await c.end().catch(() => {});
  await owner.end().catch(() => {});
  await paperPool.end().catch(() => {});
  await unrecord();
  tis.__setTownIndexPoolForTest(null);
  await ixPool.end().catch(() => {});
  await su.query("DROP DATABASE IF EXISTS world2_dev WITH (FORCE)").catch(() => {});
  await su.end().catch(() => {});
  await endStore();
});

// ── the world, stated again before each test ─────────────────────────────────
const now = () => Math.floor(Date.now() / 1000);
const STATIC = { hedge: "sk_hedge_invented_000000000000", quay: "sk_quay_invented_0000000000000", bo: "sk_bo_invented_000000000000000" };
async function world({ houses = HOUSES(), pins = PINS(), statics = null } = {}) {
  await seedRegistry(S, { schema_version: 1, note: "invented for POS-1330", households: houses }, pins);
  await oq("TRUNCATE oauth_tokens, oauth_key_claims, oauth_berths, uat_live_attachments");
  const k = {};
  // tess: her own key, an agent's claim (pmc_) for tess-agent, a resident-held key for tess, a sign-in, a co-signed berth
  k.tess = await mintHouseholdKey(P, TESS.id, TESS.login);
  const claim = await mintClaim(P, "tess-agent");
  await cosignClaim(P, (await claimByAsk(P, claim.ask)).ask_hash, TESS.id, TESS.login);
  k.claim = claim.key;
  k.resident = await mintHouseholdKey(P, TESS.id, TESS.login, { claimedHandle: "tess", cosignedBy: TESS });
  k.access = "invented-access-token-tess"; k.refresh = "invented-refresh-token-tess";
  await P.run("INSERT INTO tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created, family) VALUES (?, 'access', ?, ?, 'c', ?, ?, 'f1')", sha256(k.access), TESS.id, TESS.login, now() + 3600, now());
  await P.run("INSERT INTO tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created, family) VALUES (?, 'refresh', ?, ?, 'c', ?, ?, 'f1')", sha256(k.refresh), TESS.id, TESS.login, now() + 86400, now());
  k.berth = (await mintBerth(P, "tess-boat")).key;
  await P.run("UPDATE berths SET cosigned_gh_id = ?, cosigned_gh_login = ?, cosigned_at = ? WHERE slug = ?", TESS.id, TESS.login, now(), "tess-boat");
  // everyone else
  k.ann = await mintHouseholdKey(P, ANN.id, ANN.login);
  k.bo = await mintHouseholdKey(P, BO.id, BO.login);
  k.opal = await mintHouseholdKey(P, OPAL.id, OPAL.login);
  for (const [token, entry] of statics ?? [
    [STATIC.hedge, { household: "hedge-lane", handles: ["tess"], ghId: null }],
    [STATIC.quay, { household: "the-quay", handles: ["opal"], ghId: OPAL.id }],
    [STATIC.bo, { household: "two-doors", handles: ["bo"], ghId: null }],
  ]) await P.run(INSERT_STATIC, ...staticRowArgs(token, entry, now()));
  return k;
}

const handlesOf = async (who) => [...((await householdFor(null, who.id, who.login))?.handles ?? [])].sort();
const storeRows = async () => ({
  households: (await oq("SELECT slug, accounts, residents FROM households ORDER BY slug")).rows,
  pins: (await oq("SELECT handle, login, gh_id::text AS gh_id, pinned, retired FROM household_pins ORDER BY handle")).rows,
  tokens: (await oq("SELECT kind, gh_id::text AS gh_id, held_by, claimed_handle, household, handles FROM oauth_tokens ORDER BY kind, token_hash")).rows,
  claims: (await oq("SELECT handle, cosigned_gh_id::text AS c FROM oauth_key_claims ORDER BY handle, ask_hash")).rows,
  berths: (await oq("SELECT slug, token_hash IS NOT NULL AS live FROM oauth_berths ORDER BY slug")).rows,
  overlay: (await oq("SELECT household, gh_id::text AS gh_id, gh_login, handles FROM uat_live_attachments ORDER BY household, gh_id")).rows,
});
// The ledger check and the town lock are section L's: the store-level tests here hand the act a check that has nothing to
// say, a town fixed at one commit, and an exclusion that holds nothing (L holds the real flock over a real clone).
const FIXTURE_TOWN = "f1x7000000000000000000000000000000000000";
const NO_LEDGER = async () => ({ ok: true, red: false, lines: 0, owed: 0, new: [], town: FIXTURE_TOWN });
const QUIET = async () => ({ quiet: true, busy: false, why: null }); // no keep tick in flight (section K reads real states)
const BOUND = { exclusive: (fn) => fn(), townNow: async () => ({ sha: FIXTURE_TOWN, clean: true }), keeper: QUIET };
const NOTE = "a test, POS-1330";
async function detach(household, { accounts = null, check = NO_LEDGER, bound = BOUND } = {}) {
  const c = await office();
  const dry = await dryRun(c, { household, accounts, check });
  if (dry.status !== "dry-run") return dry;
  return applyDetach(c, { household, accounts, confirm: dry.receipt.digest, note: NOTE, check, ...bound });
}

// ── O · the overlay ──────────────────────────────────────────────────────────

test("O1 · the overlay is asked for on UAT only: the marker or the suite's switch, and nothing turns it off", () => {
  assert.equal(overlayAsked({}, { marker: "/no/such/marker" }), false, "no marker, no switch: production reads nothing");
  assert.equal(overlayAsked({ [OVERLAY_ENV]: "1" }, { marker: "/no/such/marker" }), true);
  assert.equal(overlayAsked({ [OVERLAY_ENV]: "0" }, { marker: TOOL }), true, "where the marker stands, a switch saying 0 changes nothing");
  assert.equal(overlayAsked({}, { marker: TOOL }), true, "a marker that exists asks for it");
});

test("O2 · PRODUCTION'S SIGN-IN IS UNCHANGED: an overlay row moves nothing where the overlay is not asked for", async () => {
  await world();
  await oq("INSERT INTO uat_live_attachments (household, gh_id, gh_login, handles, detached_by) VALUES ('hedge-lane', $1, $2, $3, 'test')", [TESS.id, TESS.login, ["tess", "tess-agent", "tess-unpinned"]]);
  delete process.env[OVERLAY_ENV];
  try {
    assert.deepEqual(await handlesOf(TESS), ["tess", "tess-agent", "tess-unpinned"], "not asked for (prod): pins and the login fallback answer exactly as before");
  } finally { process.env[OVERLAY_ENV] = "1"; }
  assert.deepEqual(await handlesOf(TESS), [], "asked for (UAT): the same row drops all three");
});

test("O3 · UAT'S OVERLAY UNREADABLE IS A 503, never an empty overlay that signs the old member back in", async () => {
  const k = await world();
  await oq("REVOKE SELECT ON uat_live_attachments FROM office_api");
  try {
    const e = await householdFor(null, TESS.id, TESS.login).then(() => null, (x) => x);
    assert.ok(e instanceof DetachmentsUnreadable && e instanceof SignInUnreadable, `the refusal sign-in already has: ${e}`);
    assert.equal(e.code, 503);
    assert.match(e.hint, /UAT, and the office could not read its live attachments/);
    await assert.rejects(keyLookup(P, null, null, k.tess), SignInUnreadable, "a bearer whose lookup cannot read the overlay is refused, never served");
    delete process.env[OVERLAY_ENV];
    assert.deepEqual(await handlesOf(TESS), ["tess", "tess-agent", "tess-unpinned"], "control: prod never asks, so the revoked grant changes nothing there");
  } finally {
    process.env[OVERLAY_ENV] = "1";
    await oq("GRANT SELECT ON uat_live_attachments TO office_api");
  }
});

test("O4 · the overlay's shape: a pinned handle drops only for its own account; a fallback handle for the account or its login", () => {
  const d = detachmentsOf([{ household: "h", gh_id: "5101", gh_login: "Tess-GH", handles: ["tess", "loose"] }, { household: "x", gh_id: 9, gh_login: "z", handles: [] }]);
  assert.deepEqual([...d.byId.keys()], [5101], "an id from the store's bigint, as a number; a row with no handles adds nothing");
  assert.deepEqual([...d.byLogin.keys()], ["tess-gh"], "logins fold to lower case, as the login index does");
});

// ── D · the detach ───────────────────────────────────────────────────────────

test("D1 · the dry run names what it would do, in words and counts, and writes nothing", async () => {
  await world();
  const before = await storeRows();
  const r = await dryRun(await office(), { household: "hedge-lane", check: NO_LEDGER });
  assert.equal(r.status, "dry-run", JSON.stringify(r));
  assert.deepEqual(r.receipt.accounts, [{ login: TESS.login, id: TESS.id, handles: ["tess", "tess-agent", "tess-unpinned"] }]);
  assert.deepEqual(r.receipt.static_keys, ["hedge-lane:tess"]);
  assert.deepEqual(r.receipt.would_retire, { access: 1, refresh: 1, household_keys: 2, claims: 1, berths: 1, static_keys: 1 });
  assert.match(r.receipt.digest, /^[0-9a-f]{16}$/);
  assert.doesNotMatch(JSON.stringify(r), new RegExp([sha256(STATIC.hedge), "invented-access", "pmk_", "pmc_", "pmb_"].map((s) => s.replace(/[-_]/g, "\\$&")).join("|")), "no key, token or hash in the receipt");
  assert.deepEqual(await storeRows(), before, "nothing written");
});

test("D2 · THE DETACH: tess arrives as a newcomer, every old credential is dead, and nobody else and no pin, resident or printed pin moves", async () => {
  const k = await world();
  const before = await storeRows();
  const printedBefore = renderPublicRegistry(await loadRegistryRows());
  assert.deepEqual(await handlesOf(TESS), ["tess", "tess-agent", "tess-unpinned"], "before: a member");
  assert.ok(houseForAccount(await loadRegistry(), TESS.id, TESS.login), "before: the join's one-household rule refuses her");

  const r = await detach("hedge-lane");
  assert.equal(r.status, "detached", JSON.stringify(r));
  assert.deepEqual(r.receipt.retired, { tokens: 4, claims: 1, berths: 1, static_keys: 1 });

  // a newcomer
  assert.deepEqual(await handlesOf(TESS), [], "sign-in reaches none of her old residents, by pin or by the login fallback");
  assert.equal(houseForAccount(await loadRegistry(), TESS.id, TESS.login), null, "the join's one-household rule lets her found a house");
  // every old credential
  assert.equal(await keyLookup(P, null, null, k.tess), null, "her own pmk_");
  assert.equal(await keyLookup(P, null, null, k.resident), null, "the resident-held pmk_");
  assert.equal(await claimLookup(P, null, null, k.claim), null, "the agent's pmc_");
  assert.equal(await oauthLookup(P, null, null, k.access), null, "the sign-in's access token");
  assert.equal(await berthLookup(P, null, null, k.berth), null, "the co-signed berth's bearer");
  assert.equal(await staticLookup(P, STATIC.hedge), null, "the static key naming tess");
  assert.equal((await oq("SELECT kind, household, handles FROM oauth_tokens WHERE token_hash = $1", [sha256(STATIC.hedge)])).rows[0]?.kind, RETIRED_KIND,
    "a retired row on its hash, so the static-key import refuses to write it back");
  // everyone else, unchanged
  assert.deepEqual((await keyLookup(P, null, null, k.ann))?.handles, new Set(["ann"]));
  assert.deepEqual((await keyLookup(P, null, null, k.bo))?.handles, new Set(["bo"]));
  assert.deepEqual((await keyLookup(P, null, null, k.opal))?.handles, new Set(["opal"]));
  assert.deepEqual(await staticLookup(P, STATIC.quay), { household: "the-quay", handles: new Set(["opal"]), ghId: OPAL.id }, "the operator's static key and its roles' gh_id");
  assert.deepEqual((await staticLookup(P, STATIC.bo))?.handles, new Set(["bo"]));
  // the record
  const after = await storeRows();
  assert.deepEqual(after.pins, before.pins, "THE PINS KEEP THEIR IDS, DATES AND RETIREMENT");
  assert.deepEqual(renderPublicRegistry(await loadRegistryRows()).pins, printedBefore.pins, "the printed tools/github-ids.json is byte for byte the same");
  assert.deepEqual(after.households.map((h) => [h.slug, h.residents]), before.households.map((h) => [h.slug, h.residents]), "every house keeps its residents");
  assert.deepEqual(after.households.find((h) => h.slug === "hedge-lane").accounts, [], "only hedge-lane's account left");
  assert.deepEqual(after.households.filter((h) => h.slug !== "hedge-lane"), before.households.filter((h) => h.slug !== "hedge-lane"));
  assert.deepEqual(after.overlay, [{ household: "hedge-lane", gh_id: String(TESS.id), gh_login: TESS.login, handles: ["tess", "tess-agent", "tess-unpinned"] }]);
  const row = (await oq("SELECT detached_by, retired FROM uat_live_attachments")).rows[0];
  assert.equal(row.detached_by, NOTE);
  assert.deepEqual(row.retired, { tokens: 4, claims: 1, berths: 1, static_keys: 1 }, "counts only");
});

test("D3 · A JOIN ANEW: the new house's resident is reachable at once, and nothing old comes back with it", async () => {
  const k = await world();
  assert.equal((await detach("hedge-lane")).status, "detached");
  // the declaration's two store writes (the door's own plan is declare.test.mjs's): a new house, a new pin, the same account
  await oq("INSERT INTO households (slug, ord, name, accounts, residents, since, declared_by) VALUES ('fresh-start', 99, 'Fresh Start', $1::jsonb, '{tess-new}', '2026-12-04', 'tess-new')", [JSON.stringify([TESS])]);
  await oq("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('tess-new', $1, $2, '2026-12-04')", [TESS.login, TESS.id]);
  assert.deepEqual(await handlesOf(TESS), ["tess-new"], "the new pin answers; tess, tess-agent and tess-unpinned stay dropped");
  // the old credentials, asked BEFORE any new key is minted: a mint rotates the human's old key away by itself, and would
  // hide a detach that left it live (the flip that removed the pmk_ retirement stayed green here until this order)
  for (const [name, old] of [["her own pmk_", k.tess], ["the resident-held pmk_", k.resident]])
    assert.equal(await keyLookup(P, null, null, old), null, `${name} does not acquire the new house`);
  assert.equal(await claimLookup(P, null, null, k.claim), null);
  assert.equal(await berthLookup(P, null, null, k.berth), null, "the old berth does not upgrade into the new house");
  const fresh = await mintHouseholdKey(P, TESS.id, TESS.login);
  assert.deepEqual((await keyLookup(P, null, null, fresh))?.handles, new Set(["tess-new"]), "her new house's key acts for its own resident only");
});

// ── I · idempotent ───────────────────────────────────────────────────────────

test("I1 · a second run is 'already detached' and writes nothing; the overlay keeps one row", async () => {
  await world();
  assert.equal((await detach("hedge-lane")).status, "detached");
  const once = await storeRows();
  const c = await office();
  assert.equal((await dryRun(c, { household: "hedge-lane", check: NO_LEDGER })).status, "already");
  const again = await applyDetach(c, { household: "hedge-lane", confirm: "0000000000000000", note: NOTE, check: NO_LEDGER, ...BOUND });
  assert.equal(again.status, "already");
  assert.deepEqual(again.already, [TESS]);
  assert.deepEqual(await storeRows(), once);
});

// ── M · multi-account and the login fallback ────────────────────────────────

test("M1 · one account of a two-account house: ann leaves, bo stays a member with his keys, and his static key stands", async () => {
  const k = await world();
  const r = await detach("two-doors", { accounts: [ANN.id] });
  assert.equal(r.status, "detached", JSON.stringify(r));
  assert.deepEqual(r.receipt.accounts, [{ login: ANN.login, id: ANN.id, handles: ["ann"] }]);
  assert.deepEqual(await handlesOf(ANN), []);
  assert.deepEqual(await handlesOf(BO), ["bo"]);
  assert.deepEqual((await keyLookup(P, null, null, k.bo))?.handles, new Set(["bo"]));
  assert.equal(await keyLookup(P, null, null, k.ann), null);
  assert.deepEqual((await staticLookup(P, STATIC.bo))?.handles, new Set(["bo"]));
  assert.deepEqual((await oq("SELECT accounts FROM households WHERE slug = 'two-doors'")).rows[0].accounts, [BO]);
  assert.deepEqual(await handlesOf(TESS), ["tess", "tess-agent", "tess-unpinned"], "another house is untouched");
});

test("M2 · THE LOGIN FALLBACK: the unpinned resident whose github line names the account is dropped, and the pinned exclusion set still holds", async () => {
  await world();
  assert.ok((await handlesOf(TESS)).includes("tess-unpinned"), "before: the fallback gives it to her (or this test proves nothing)");
  assert.equal((await detach("hedge-lane")).status, "detached");
  assert.ok(!(await handlesOf(TESS)).includes("tess-unpinned"), "after: the fallback is suppressed too");
  // the pinned handles never reach the login road, even with their pins' attachment dropped: a stranger with the login gets nothing
  assert.deepEqual([...((await householdFor(null, 999999, TESS.login))?.handles ?? [])], [], "another account carrying the login reaches none of them");
});

// ── R · the refusals: nothing changes ───────────────────────────────────────

async function refusedWith(re, setup) {
  const k = await setup();
  const before = await storeRows();
  const r = await dryRun(await office(), { household: "hedge-lane", check: NO_LEDGER });
  assert.equal(r.status, "refused", JSON.stringify(r));
  assert.match(r.reason, re);
  assert.deepEqual(await storeRows(), before);
  return k;
}

test("R1 · the PRESENT way's detach (no account listed, negated pins) is refused, and named as Jetto's restoration", async () => {
  const houses = HOUSES(); houses["hedge-lane"].accounts = [];
  const pins = PINS(); pins.tess.id = -TESS.id; pins["tess-agent"].id = -TESS.id;
  await world({ houses, pins });
  const out = await dryRun(await office(), { household: "hedge-lane", accounts: [TESS.id], check: NO_LEDGER });
  assert.equal(out.status, "refused");
  assert.match(out.reason, /PRESENT way detached it, and repairing that is Jetto's trusted restoration/);
});

test("R2 · an account that would still sign in elsewhere (a pin in another house) is refused: it would not arrive a newcomer", async () => {
  await refusedWith(/would still sign in as tess-away/, async () => {
    const houses = HOUSES(); houses["the-quay"].residents.push("tess-away");
    const pins = PINS(); pins["tess-away"] = { login: TESS.login, id: TESS.id, pinned: "2026-09-01" };
    return world({ houses, pins });
  });
});

test("R3 · a static key naming a detached resident beside one who stays, or under another house, is a person's call", async () => {
  await refusedWith(/names tess \(detached\) beside opal-helper \(staying\)/, () => world({ statics: [[STATIC.hedge, { household: "hedge-lane", handles: ["tess", "opal-helper"], ghId: null }]] }));
  await refusedWith(/a static key of "the-quay" names tess/, () => world({ statics: [[STATIC.quay, { household: "the-quay", handles: ["opal", "tess"], ghId: OPAL.id }]] }));
});

test("R4 · an account another house also lists, and a house with nothing to detach, are refused", async () => {
  await refusedWith(/also listed by "the-quay"/, async () => { const h = HOUSES(); h["the-quay"].accounts.push(TESS); return world({ houses: h }); });
  const h = HOUSES(); h["hedge-lane"].accounts = [];
  await world({ houses: h });
  assert.match((await dryRun(await office(), { household: "hedge-lane", check: NO_LEDGER })).reason, /lists no account and no detach of it is recorded/);
  assert.match((await dryRun(await office(), { household: "no-such-house", check: NO_LEDGER })).reason, /no household "no-such-house"/);
});

test("R5 · an apply without the dry run's digest or a note writes nothing", async () => {
  await world();
  const before = await storeRows();
  const c = await office();
  assert.match((await applyDetach(c, { household: "hedge-lane", note: NOTE, check: NO_LEDGER, ...BOUND })).reason, /quotes the dry run's digest/);
  assert.match((await applyDetach(c, { household: "hedge-lane", confirm: "x", check: NO_LEDGER, ...BOUND })).reason, /says who ran it/);
  assert.match((await applyDetach(c, { household: "hedge-lane", confirm: "0123456789abcdef", note: NOTE, check: NO_LEDGER, ...BOUND })).reason, /moved since the dry run/);
  assert.deepEqual(await storeRows(), before);
});

// ── C · concurrency and rollback ────────────────────────────────────────────

test("C1 · THE STORE MOVED SINCE THE DRY RUN (a resident joined the house): the apply refuses and writes nothing", async () => {
  await world();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
  await oq("UPDATE households SET residents = residents || '{tess-late}' WHERE slug = 'hedge-lane'");
  const before = await storeRows();
  const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...BOUND });
  assert.equal(r.status, "refused");
  assert.match(r.reason, /moved since the dry run/);
  assert.deepEqual(await storeRows(), before);
});

test("C1b · THE STORE MOVES WHILE THE LEDGER IS CHECKED (a join lands between the plan and the lock): the locked read refuses", async () => {
  await world();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
  let moved = null;
  // the ledger check runs between the apply's first plan and its write transaction; a writer lands in exactly that gap
  const racing = async () => {
    await oq("UPDATE households SET residents = residents || '{tess-late}' WHERE slug = 'hedge-lane'");
    moved = await storeRows();
    return NO_LEDGER();
  };
  const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: racing, ...BOUND });
  assert.equal(r.status, "refused", JSON.stringify(r));
  assert.match(r.reason, /moved under the lock/, "the dry run's digest matched; the locked re-read is what caught it");
  assert.deepEqual(await storeRows(), moved, "nothing but the racing writer's own change");
});

test("C1c · THE REGISTRY THE LEDGER WAS CHECKED WITH MOVES (another house's row, outside this plan's digest): the lock's re-read refuses", async () => {
  await world();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
  let moved = null;
  const racing = async () => {
    await oq("UPDATE households SET name = 'The Quay, Renamed' WHERE slug = 'the-quay'");
    moved = await storeRows();
    return NO_LEDGER();
  };
  const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: racing, ...BOUND });
  assert.equal(r.status, "refused", JSON.stringify(r));
  assert.match(r.reason, /the registry the ledger was checked with moved/, "this house's digest still matched: the verifier's whole input is what moved");
  assert.deepEqual(await storeRows(), moved, "nothing but the racing writer's own change");
});

test("R6 · AN APPLY WITH NO TOWN WRITER EXCLUSION BOUND writes nothing: there is no road that skips the lock", async () => {
  await world();
  const before = await storeRows();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
  for (const half of [{}, { exclusive: BOUND.exclusive }, { townNow: BOUND.townNow }, { exclusive: BOUND.exclusive, townNow: BOUND.townNow }, { keeper: BOUND.keeper }]) {
    const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...half });
    assert.equal(r.status, "refused");
    assert.match(r.reason, /no town writer exclusion is bound/);
  }
  assert.deepEqual(await storeRows(), before);
});

test("C2 · A WRITER HOLDS THE CREDENTIAL TABLES (a sign-in mid-mint): busy, nothing changed; once it commits, its token is retired too", async () => {
  await world();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
  const writer = await office();
  await writer.query("BEGIN");
  await writer.query("INSERT INTO oauth_tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created) VALUES ($1, 'access', $2, $3, 'c', $4, $5)",
    [sha256("invented-late-sign-in"), TESS.id, TESS.login, now() + 3600, now()]);
  const before = await storeRows();
  const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...BOUND });
  assert.equal(r.status, "busy", JSON.stringify(r));
  assert.match(r.reason, /Nothing changed/);
  assert.deepEqual(await storeRows(), before, "the act waited at its lock and wrote nothing");
  await writer.query("COMMIT");
  const again = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...BOUND });
  assert.equal(again.status, "detached");
  assert.equal(await oauthLookup(P, null, null, "invented-late-sign-in"), null, "the token minted while it waited is retired with the rest");
});

test("C3 · A FAILURE MID-WRITE ROLLS BACK EVERYTHING: the account, the keys and the static key are as they were", async () => {
  const k = await world();
  const before = await storeRows();
  await oq(`CREATE FUNCTION pos1330_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'pos1330 planted failure'; END $$`);
  await oq("CREATE TRIGGER pos1330_refuse BEFORE INSERT ON uat_live_attachments FOR EACH ROW EXECUTE FUNCTION pos1330_refuse()");
  try {
    const c = await office();
    const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
    await assert.rejects(applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...BOUND }), /pos1330 planted failure/);
  } finally {
    await oq("DROP TRIGGER pos1330_refuse ON uat_live_attachments");
    await oq("DROP FUNCTION pos1330_refuse()");
  }
  assert.deepEqual(await storeRows(), before, "the overlay's INSERT is the last write: everything before it rolled back");
  assert.ok((await keyLookup(P, null, null, k.tess))?.handles.has("tess"), "her key still works: nothing was half-done");
});

// ── F · the fence ────────────────────────────────────────────────────────────

test("F1 · INSIDE THE TRANSACTION: the server is asked which database and role this is, and the wrong ones write nothing", async () => {
  await world();
  const before = await storeRows();
  // the wrong role on the right database
  const ownerConn = await S.connect("world2_owner"); clients.push(ownerConn);
  assert.match(String(await fenceRefusal(ownerConn)), /acting as world2_owner, not office_api/);
  assert.equal((await dryRun(ownerConn, { household: "hedge-lane", check: NO_LEDGER })).status, "fenced");
  // the right role, and the fence names a database this is not: the tool's real fence on any other store reads the same
  const c = await office();
  assert.match(String(await fenceRefusal(c, { database: "world2_elsewhere", role: "office_api" })), /connected database is world2_uat, not world2_elsewhere/);
  const r = await applyDetach(c, { household: "hedge-lane", confirm: "x", note: NOTE, fence: { database: "world2_elsewhere", role: "office_api" }, check: NO_LEDGER, ...BOUND });
  assert.equal(r.status, "fenced");
  assert.equal(await fenceRefusal(c), null, "control: the real fence passes on world2_uat as office_api");
  assert.deepEqual(await storeRows(), before);
});

test("F2 · A SERVER HOLDING world2_dev IS PROD'S: refused inside the transaction; and 104 there grants office_api nothing", async () => {
  await world();
  const before = await storeRows();
  await su.query("CREATE DATABASE world2_dev OWNER world2_owner TEMPLATE template0");
  try {
    const c = await office();
    assert.match(String(await fenceRefusal(c)), /also holds a database named world2_dev/);
    assert.equal((await dryRun(c, { household: "hedge-lane", check: NO_LEDGER })).status, "fenced");
    // the migration on a store named world2_dev: the table, and no grant for the office's role
    const dev = await S.connect("world2_owner", "world2_dev");
    try {
      await dev.query("CREATE TABLE registry (object text PRIMARY KEY, kind text NOT NULL, owner_pen text NOT NULL, consumers text[] NOT NULL DEFAULT '{}', ruling text NOT NULL)");
      await dev.query(readFileSync(join(ROOT, "world2", "schema", "104_uat_live_attachments.sql"), "utf8"));
      const g = (await dev.query("SELECT has_table_privilege('office_api', 'uat_live_attachments', 'SELECT') AS s, has_table_privilege('office_api', 'uat_live_attachments', 'INSERT') AS i")).rows[0];
      assert.deepEqual(g, { s: false, i: false }, "prod's store: the table stands, unwritable and unread by the office");
      assert.equal((await dev.query(`SELECT (${LANDED["104_uat_live_attachments.sql"].probe}) AS landed`)).rows[0].landed, true, "and the landed probe reads it as landed there");
    } finally { await dev.end(); }
  } finally { await su.query("DROP DATABASE IF EXISTS world2_dev WITH (FORCE)"); }
  const here = (await oq(`SELECT (${LANDED["104_uat_live_attachments.sql"].probe}) AS landed, has_table_privilege('office_api', 'uat_live_attachments', 'INSERT') AS i,
    has_table_privilege('office_api', 'uat_live_attachments', 'UPDATE') AS u, has_table_privilege('office_api', 'uat_live_attachments', 'DELETE') AS d`)).rows[0];
  assert.deepEqual(here, { landed: true, i: true, u: false, d: false }, "UAT's store: SELECT and INSERT for the office's role, never UPDATE or DELETE");
  assert.deepEqual(await storeRows(), before);
});

test("F3 · BEFORE ANY CONNECTION: no marker, prod's hostname, the wrong user, or anything naming a target refuses", async () => {
  const ok = { markerExists: () => true, host: () => "town-rig", user: () => "uat" };
  assert.equal(hostRefusal({}, ok), null, "control: UAT's box, UAT's user, a clean environment");
  assert.match(String(hostRefusal({}, { ...ok, markerExists: () => false })), /marker is missing/);
  assert.match(String(hostRefusal({}, { ...ok, host: () => "ip-172-31-39-65.us-east-2.compute.internal" })), /is prod's/);
  assert.match(String(hostRefusal({}, { ...ok, user: () => "root" })), /running as root/);
  for (const k of ["PGHOST", "PGDATABASE", "PGUSER", "PGPORT", "PGOPTIONS", "PGSERVICE", "WORLD2_PG_URL", "DATABASE_URL", "TOWN_PINS_DIR"])
    assert.match(String(hostRefusal({ [k]: "x" }, ok)), new RegExp(`names ${k}`), `${k} moves nothing; it refuses`);
  for (const bad of [["--household", "h", "--dry-run", "--db", "world2_dev"], ["--household", "h", "--dry-run", "--url", "postgres://x"], ["--household", "h", "--dry-run", "--force"],
    ["--household", "h", "--dry-run", "--town", "/elsewhere"], ["--household", "h", "--dry-run", "--lock", "/elsewhere/town.lock"]])
    assert.match(parseArgs(bad).error, /unknown argument/, "no argument names a target, and there is no bypass switch");
  // main: refused before it reads or connects anything
  const err = [];
  const reached = () => { throw new Error("main reached a connection"); };
  assert.equal(await main(["--household", "hedge-lane", "--dry-run"], { env: {}, probe: { ...ok, markerExists: () => false }, connect: reached, err: (s) => err.push(s), log: () => {} }), 2);
  assert.match(err.join("\n"), /REFUSED before anything was read: .*marker is missing/);
  assert.equal(await main(["--household", "hedge-lane", "--dry-run"], { env: { PGHOST: "prod.example" }, probe: ok, connect: reached, err: () => {}, log: () => {} }), 2);
});

test("F4 · THE BACKEND CALLED DIRECTLY, as a process, on a box that is not UAT's: exit 2 before anything is read", () => {
  const r = spawnSync(process.execPath, [TOOL, "--household", "hedge-lane", "--dry-run"], { encoding: "utf8", env: { PATH: process.env.PATH }, timeout: 60_000 });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /REFUSED before anything was read: \/etc\/postmark-uat\/marker is missing/);
  assert.ok(!existsSync("/etc/postmark-uat/marker"), "control: this box really has no UAT marker");
});

// ── K · no keep tick in flight; P · UAT's own clone, lock and code (the delta review of 9a5db814) ─────────────────────

const unitBlock = (id, load, active, sub = "dead") => `Id=${id}\nLoadState=${load}\nActiveState=${active}\nSubState=${sub}\n`;
const keepText = (scheduled, byHand) => `${unitBlock(KEEP_UNITS[0], ...scheduled)}\n${unitBlock(KEEP_UNITS[1], ...byHand)}`;

test("K1 · the keep units' state: only inactive and failed are quiet; a running oneshot (activating) and every other running state are busy; anything unreadable is unknown", () => {
  const says = (text) => { const k = keeperState(text); return k.quiet ? "quiet" : k.busy ? "busy" : "unknown"; };
  const cases = {
    "both inactive": [keepText(["loaded", "inactive"], ["loaded", "inactive"]), "quiet"],
    "scheduled failed last run, by-hand inactive": [keepText(["loaded", "failed", "failed"], ["loaded", "inactive"]), "quiet"],
    "by-hand masked": [keepText(["loaded", "inactive"], ["masked", "inactive"]), "quiet"],
    "SCHEDULED RUNNING (oneshot: activating)": [keepText(["loaded", "activating", "start"], ["loaded", "inactive"]), "busy"],
    "BY HAND RUNNING (oneshot: activating)": [keepText(["loaded", "inactive"], ["loaded", "activating", "start"]), "busy"],
    "active": [keepText(["loaded", "active", "exited"], ["loaded", "inactive"]), "busy"],
    "deactivating": [keepText(["loaded", "inactive"], ["loaded", "deactivating", "stop-sigterm"]), "busy"],
    "reloading": [keepText(["loaded", "reloading"], ["loaded", "inactive"]), "busy"],
    "by-hand not found": [keepText(["loaded", "inactive"], ["not-found", "inactive"]), "unknown"],
    "by-hand missing from the answer": [unitBlock(KEEP_UNITS[0], "loaded", "inactive"), "unknown"],
    "a unit with no ActiveState": [`Id=${KEEP_UNITS[0]}\nLoadState=loaded\n\n${unitBlock(KEEP_UNITS[1], "loaded", "inactive")}`, "unknown"],
    "nothing": ["", "unknown"],
    "noise": ["Failed to connect to bus: No such file or directory\n", "unknown"],
  };
  const got = Object.fromEntries(Object.entries(cases).map(([name, [text]]) => [name, says(text)]));
  assert.deepEqual(got, Object.fromEntries(Object.entries(cases).map(([name, [, want]]) => [name, want])), "the whole verdict map");
  assert.match(keeperState(keepText(["loaded", "activating", "start"], ["loaded", "inactive"])).why, /postmark-office-keep\.service is activating \(start\): a keep tick is in flight/);
});

test("K2 · UNDER THE LOCK, BEFORE ANY WRITE: a scheduled or by-hand keep tick in flight is busy, an unknown state refuses, and a quiet keeper lets the detach land", async () => {
  await world();
  const before = await storeRows();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: NO_LEDGER });
  let inside = false;
  const lockSeen = { exclusive: async (fn) => { inside = true; try { return await fn(); } finally { inside = false; } } };
  const asked = [];
  const keeperOf = (text) => async () => { asked.push(inside); return keeperState(text); };
  for (const [name, text, status, re] of [
    ["scheduled", keepText(["loaded", "activating", "start"], ["loaded", "inactive"]), "busy", /postmark-office-keep\.service is activating \(start\): a keep tick is in flight\. It may land lines planned against the store as it was/],
    ["by hand", keepText(["loaded", "inactive"], ["loaded", "activating", "start"]), "busy", /postmark-office-keep-by-hand\.service is activating/],
    ["unknown", keepText(["loaded", "inactive"], ["not-found", "inactive"]), "refused", /not-found, so whether a keep tick is in flight cannot be told: a detach is written only while no keep tick is in flight/],
  ]) {
    const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...BOUND, ...lockSeen, keeper: keeperOf(text) });
    assert.equal(r.status, status, `${name}: ${JSON.stringify(r)}`);
    assert.match(r.reason, re, name);
    assert.deepEqual(await storeRows(), before, `${name}: the account, every credential and the overlay untouched`);
  }
  const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: NO_LEDGER, ...BOUND, ...lockSeen, keeper: keeperOf(KEEP_QUIET) });
  assert.equal(r.status, "detached", JSON.stringify(r));
  assert.deepEqual(asked, [true, true, true, true], "the keepers were asked under the town lock, every time");
});

test("P1 · UAT'S OWN CLONE, LOCK AND CODE: a symlinked release resolves; a copied tool, a missing office or a clone with no ledger refuses before anything is read", async () => {
  const REL = "/srv/releases/r50";
  const links = { [`${"/srv/postmark-office"}/tools/uat-detach-household.mjs`]: `${REL}/tools/uat-detach-household.mjs`, [UAT_TOWN_CLONE]: `${REL}/town-clone` };
  const realpath = (p) => { if (links[p]) return links[p]; if (p.startsWith(REL)) return p; throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); };
  const exists = (p) => p === `${REL}/town-clone/WHITE_PAGES/stamp-ledger.md`;
  const canonical = placeRefusal({ self: `${REL}/tools/uat-detach-household.mjs`, realpath, exists });
  assert.deepEqual(canonical, { refusal: null, town: `${REL}/town-clone`, lock: UAT_TOWN_LOCK }, "the office's own copy through its symlink: UAT's clone and UAT's lock");
  assert.equal(UAT_TOWN_LOCK, "/srv/postmark-office/town.lock");
  assert.match(String(placeRefusal({ self: "/home/someone/copy/tools/uat-detach-household.mjs", realpath: (p) => (p.startsWith("/home/") ? p : realpath(p)), exists }).refusal),
    /this copy \(\/home\/someone\/copy\/tools\/uat-detach-household\.mjs\) is not UAT's office's own/);
  assert.match(String(placeRefusal({ self: TOOL }).refusal), /\/srv\/postmark-office\/tools\/uat-detach-household\.mjs is not here/, "this box has no UAT office: refused");
  assert.match(String(placeRefusal({ self: `${REL}/tools/uat-detach-household.mjs`, realpath, exists: () => false }).refusal), /town-clone holds no stamp ledger/);
  // main: the place is refused before anything is read or connected, and no argument names another clone or lock
  const err = [];
  const ok = { markerExists: () => true, host: () => "town-rig", user: () => "uat" };
  const copied = { self: "/home/someone/copy/tools/uat-detach-household.mjs", realpath: (p) => (p.startsWith("/home/") ? p : realpath(p)), exists };
  assert.equal(await main(["--household", "hedge-lane", "--dry-run"], { env: {}, probe: { ...ok, place: copied }, connect: () => { throw new Error("reached a connection"); }, err: (s) => err.push(s), log: () => {} }), 2);
  assert.match(err.join("\n"), /REFUSED before anything was read: this copy .* is not UAT's office's own/);
  assert.match(String(parseArgs(["--household", "h", "--dry-run", "--town", "/srv/postmark-office/town-clone"]).error), /unknown argument "--town"/, "not even UAT's own path: the clone is never an argument");
});

// ── the wrapper's own refusals (TEXT PIN, weak: reads the script; the refusals run on UAT's box only) ───────────────

test("TEXT PIN (weak): the wrapper sources lib.sh's guards first, pins the office's binding, and pipes the password", () => {
  const sh = readFileSync(join(ROOT, "deploy", "uat", "detach-household.sh"), "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  const at = (s) => sh.indexOf(s);
  for (const g of ["uat_require_root", "uat_refuse_prod", "uat_require_marker", "uat_require_user"]) assert.ok(at(g) > at('. "$HERE/lib.sh"') && at(g) < at("runuser"), `${g} runs before the backend`);
  assert.match(sh, /office_api:\(\[\^@\/\]\+\)@\(localhost\|127\\\.0\\\.0\\\.1\):5432\/world2_uat\$/, "the office's binding must be exactly UAT's");
  assert.match(sh, /printf '%s' "\$pw" \| runuser -u "\$UAT_USER" -- env -i /, "the password is a pipe into a clean environment, as uat");
  assert.match(sh, /uat-detach-household\.mjs" --password-stdin "\$@"\n?$/m, "no --town is handed to the backend: its clone is fixed");
  assert.match(sh, /town="\$OFFICE\/town-clone"/);
  assert.match(sh, /\[ "\$\(realpath -e "\$office_town" 2>\/dev\/null\)" = "\$\(realpath -e "\$town" 2>\/dev\/null\)" \]/, "the office's TOWN_CLONE must be UAT's clone, by real path");
  assert.doesNotMatch(sh, /PGPASSWORD=|password=\$|echo "\$pw"/, "no password in an argument or on the screen");
});

// ── L · the ledger: the issue's falsifier, through the tick's own steps ─────────────────────────────────────────────
//
// A town carrying the town's own engine (the office's pins of it), its registry printed from this store, a ledger
// signed with a key this file holds: tess's house paid its welcome bundle under `gh:5101`, as the line CORE-210's red
// tick named. The verify is the tick's arrival check (tools/stamp-verify-owed.mjs --registry <the store's registry file>,
// as office-keep.sh runs it); the mint is the tick's catch-up (src/town-tool.mjs run stamp-mint.mjs --append) and its
// welcome pass (deploy/welcome-pass.mjs). The town's engine is imported at the top of this file, before any test: a
// top-level await after the first test() lets the runner finish and run the teardown before these are registered.

const git =(dir, ...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
const ledgerLines = (dir) => readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8").split("\n").filter((l) => l.startsWith("- "));
const ADDRESSED = [...RESIDENTS.filter(([h]) => h !== "tess-unpinned")];

/** Print the store's registry into the town, as the drain does. */
async function printRegistry(dir) {
  const printed = renderPublicRegistry(await loadRegistryRows());
  writeFileSync(join(dir, REGISTRY_PATH), printed.households);
  writeFileSync(join(dir, PINS_PATH), printed.pins);
}
const address = (dir, h, gh) => {
  mkdirSync(join(dir, "WHITE_PAGES", h), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\ngithub: ${gh}\n---\n\n# ${h}\n`);
};

/** The town, its ledger signed: rules, the genesis mail's mints, and tess's welcome under `welcomeKey`. */
async function ledgerTown({ welcomeKey = `gh:${TESS.id}`, earlier = [] } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const dir = tempDir("pm-uat-detach-town-");
  mkdirSync(join(dir, "tools"), { recursive: true });
  await printRegistry(dir);
  for (const [h, gh] of ADDRESSED) address(dir, h, gh);
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), "# mail\n\n- 2026-08-05 · tess-2026-08-05-to-opal · tess → opal\n- 2026-08-06 · ann-2026-08-06-to-bo · ann → bo\n");
  const rules = ["- 2026-08-05 · rules: stamps-v1"]; // the town's rule: the ledger opens on its first delivery's day
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `# the ledger\n\n${rules.join("\n")}\n`);
  const { laws, revisions } = ENGINE.parseLaws(ENGINE.parseStampLedger(rules.join("\n") + "\n"));
  const mints = ENGINE.deriveMints(ENGINE.parseDeliveries(dir), ENGINE.householdKeys(dir), { laws, revisions }).map(ENGINE.mintLine);
  const lines = [...rules, ...mints, ...earlier.map(ENGINE.welcomeLine), ENGINE.welcomeLine({ date: "2026-08-10", handle: "tess", household: welcomeKey })];
  const seals = ENGINE.sealChain(lines);
  const key = createPrivateKey(pem);
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"),
    `# the ledger\n\n${lines.map((l, i) => `${l} · sig: ${edSign(null, Buffer.from(seals[i], "utf8"), key).toString("base64url")}`).join("\n")}\n`);
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const keyFile = join(tempDir("pm-uat-detach-pen-"), "stamp-key.pem");
  writeFileSync(keyFile, pem);
  stageTownTools(dir, TOWN); // before git init: the engine is committed with the town, as UAT's town carries it
  git(dir, "init", "-q"); git(dir, "config", "core.autocrlf", "false"); git(dir, "add", "-A"); git(dir, "commit", "-qm", "seed");
  const pins = pinTown(dir);
  return { dir, keyFile, pins, lock: join(tempDir("pm-uat-detach-lock-"), "town.lock") };
}

/** The tick's arrival check over the town, with the store's registry handed over as office-keep.sh hands it. */
async function tickVerify(t) {
  const file = join(tempDir("pm-uat-detach-reg-"), "registry.json");
  const w = await writeRegistryFile(file);
  assert.ok(w.written, `the store's registry file: ${w.why}`);
  const r = spawnSync(process.execPath, [join(ROOT, "tools", "stamp-verify-owed.mjs"), "--repo", t.dir, "--registry", file],
    { encoding: "utf8", env: { ...process.env, TOWN_PINS_DIR: t.pins }, timeout: 120_000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}`, lines: ledgerLines(t.dir).length };
}
/** The pinned verifier the detach's own check runs, with this town's pins in force for the call. */
const withPins = async (t, fn) => {
  const was = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = t.pins;
  try { return await fn(); } finally { if (was === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = was; }
};
const realCheck = (t) => (rows, plan) => withPins(t, () => ledgerCheck(t.dir, registriesFor(rows, plan)));
/**
 * The real exclusion over the fixture town: a flock on a town.lock of its own, the clone's own view under it, and the keep
 * units' state as the system manager would print it (`keepText`, parsed by the tool's own keeperState; quiet by default).
 */
const KEEP_QUIET = "Id=postmark-office-keep.service\nLoadState=loaded\nActiveState=inactive\nSubState=dead\n\nId=postmark-office-keep-by-hand.service\nLoadState=loaded\nActiveState=inactive\nSubState=dead\n";
const realBound = (t, { waitS = 30, inside = null, keepText = KEEP_QUIET } = {}) => ({
  exclusive: (fn) => withTownLock(t.lock, async () => { const r = await fn(); if (inside) await inside(r); return r; }, { waitS }),
  townNow: async () => townView(t.dir),
  keeper: async () => keeperState(keepText),
});
/** Can another town writer take the lock right now? (flock -n: never waits) */
const lockFree = (t) => spawnSync("/usr/bin/flock", ["-n", t.lock, "true"]).status === 0;
const withEnv = async (vars, fn) => {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try { return await fn(); } finally { for (const [k, v] of Object.entries(was)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};

test("L1 · THE FALSIFIER: detach, the tick reads green with the line count unchanged; join anew, the tick mints and reads green with it grown", { skip: SKIP_L }, async () => {
  await world();
  const t = await ledgerTown();
  const v0 = await tickVerify(t);
  assert.equal(v0.code, 0, `the fixture is green before anything (a canonical fixture): ${v0.out}`);
  assert.match(ledgerLines(t.dir).join("\n"), /for: welcome:gh:5101 · by: the-town/, "tess's house holds its welcome under the key CORE-210's red line named");

  const r = await detach("hedge-lane", { check: realCheck(t), bound: realBound(t) });
  assert.equal(r.status, "detached", JSON.stringify(r));
  assert.deepEqual(r.receipt.ledger, { ok: true, red: false, lines: v0.lines, owed: 0, new: [], town: git(t.dir, "rev-parse", "HEAD") },
    "the detach asked the ledger first, at the town's own commit: green, nothing added");
  await printRegistry(t.dir); git(t.dir, "commit", "-qam", "the drain after the detach");
  const v1 = await tickVerify(t);
  assert.equal(v1.code, 0, `AFTER THE DETACH THE TICK READS GREEN: ${v1.out}`);
  assert.equal(v1.lines, v0.lines, "the line count unchanged");

  const ledger0 = ledgerLines(t.dir);

  // tess joins anew: the declaration's store writes, and its house key line through the declaration's own writer
  // (src/house-key.mjs, as src/declare-exec.mjs calls it: the new house is `hh:fresh-start` from its first day)
  await oq("INSERT INTO households (slug, ord, name, accounts, residents, since, declared_by) VALUES ('fresh-start', 99, 'Fresh Start', $1::jsonb, '{tess-new}', '2026-12-04', 'tess-new')", [JSON.stringify([TESS])]);
  await oq("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('tess-new', $1, $2, '2026-12-04')", [TESS.login, TESS.id]);
  assert.deepEqual(await handlesOf(TESS), ["tess-new"], "she signs in as her new resident only");
  await printRegistry(t.dir);
  address(t.dir, "tess-new", TESS.login);
  const keyed = await withPins(t, () => withEnv({ STAMP_KEY: t.keyFile }, async () => planHouseKey(t.dir, [{ handle: "tess-new", slug: "fresh-start", residents: ["tess-new"] }],
    { date: "2026-12-04", registry: registryWith(await loadRegistry(), "fresh-start", ["tess-new"]) })));
  assert.equal(keyed?.refusal, null, `the declaration's house key: ${keyed?.detail}`);
  appendHouseKey(t.dir, keyed.signed);
  appendFileSync(join(t.dir, "WHITE_PAGES", "mail-ledger.md"), "- 2026-12-04 · tess-new-2026-12-04-to-opal · tess-new → opal\n");
  git(t.dir, "add", "-A"); git(t.dir, "commit", "-qm", "the join, and a letter");

  // the tick: arrival check, mint catch-up, welcome pass, verify
  const arrival = await tickVerify(t);
  assert.equal(arrival.code, 0, `the arrival check (owed mints are not red): ${arrival.out}`);
  const mint = spawnSync(process.execPath, [join(ROOT, "src", "town-tool.mjs"), "run", "stamp-mint.mjs", "--clone", t.dir, "--", "--append", "--key", t.keyFile],
    { encoding: "utf8", cwd: t.dir, env: { ...process.env, TOWN_PINS_DIR: t.pins }, timeout: 120_000 });
  assert.equal(mint.status, 0, `the mint catch-up: ${mint.stdout}${mint.stderr}`);
  const bare = (from, to) => ledgerLines(t.dir).slice(from, to).map((l) => l.replace(/ · sig: \S+$/, ""));
  const keyedAt = v1.lines, mintedFrom = keyedAt + keyed.signed.length, minted = ledgerLines(t.dir).length;
  assert.deepEqual(bare(keyedAt, mintedFrom), ["- 2026-12-04 · registry: tess-new = hh:fresh-start"], "the declaration keyed her new house");
  assert.deepEqual(bare(mintedFrom, minted), ["- 2026-12-04 · MINT → tess-new · 1 · for: tess-new-2026-12-04-to-opal (sent)", "- 2026-12-04 · MINT → opal · 1 · for: tess-new-2026-12-04-to-opal (received)"],
    "THE MINT PROGRESSES: her letter owed two stamps and the catch-up appended them");
  // the welcome pass: her new house is owed its bundle (a new key, never paid); two-doors and the-quay, which the fixture
  // left unwelcomed, are owed theirs too, and two-doors' second account is the town declining a second bundle (non-fatal)
  const welcome = await withPins(t, () => welcomePass(["--town", t.dir, "--key", t.keyFile, "--date", "2026-12-04"], { registryRows: undefined }));
  assert.equal(welcome, 1, "the pass ran and the town declined one bundle (bo's house already paid through ann): its refusals are non-fatal on the tick");
  const welcomed = bare(minted);
  assert.ok(welcomed.includes("- 2026-12-04 · MINT → tess-new · 5 · for: welcome:hh:fresh-start · by: the-town"), `her new house's welcome, under its new key: ${welcomed.join(" | ")}`);
  assert.ok(!welcomed.some((l) => / → tess · |welcome:gh:5101/.test(l)), "no second bundle for the old house, and none under the old key");
  const v2 = await tickVerify(t);
  assert.equal(v2.code, 0, `AFTER THE JOIN ANEW THE TICK READS GREEN: ${v2.out}`);
  assert.ok(v2.lines > v0.lines, `the line count grown (${v0.lines} -> ${v2.lines})`);
  assert.deepEqual(ledgerLines(t.dir).slice(0, ledger0.length), ledger0, "every earlier line stands, byte for byte");
});

test("L2 · THE CONTROL: the PRESENT way (negated pins) turns the same ledger red, on the line CORE-210 named", { skip: SKIP_L }, async () => {
  await world();
  const t = await ledgerTown();
  assert.equal((await tickVerify(t)).code, 0, "green before");
  await oq("UPDATE households SET accounts = '[]'::jsonb WHERE slug = 'hedge-lane'");
  await oq("UPDATE household_pins SET gh_id = -gh_id, note = 'CORE-210' WHERE gh_id = $1", [TESS.id]);
  await printRegistry(t.dir); git(t.dir, "commit", "-qam", "the present way's detach");
  const v = await tickVerify(t);
  assert.equal(v.code, 1, `red: ${v.out}`);
  assert.match(v.out, /LAWFUL fails — welcome names household "gh:5101" but "tess" is gh:-5101 at 2026-08-10/);
});

test("L3 · A WELCOME SPELLED TWO WAYS (hh:<slug> against the pin's gh:<id>) holds only through the account: the detach refuses before it could trip", { skip: SKIP_L }, async () => {
  await world();
  const t = await ledgerTown({ welcomeKey: "hh:hedge-lane" });
  assert.equal((await tickVerify(t)).code, 0, "green before: the town folds gh:5101 into hedge-lane through its accounts");
  const before = await storeRows();
  const r = await dryRun(await office(), { household: "hedge-lane", check: realCheck(t) });
  assert.equal(r.status, "refused", JSON.stringify(r));
  assert.match(r.reason, /would add 1 problem\(s\) the ledger does not have now, so the check would trip: line \d+: LAWFUL fails — welcome names household "hh:hedge-lane" but "tess" is gh:5101/);
  assert.deepEqual(await storeRows(), before, "nothing written");
  // the control: take the account out anyway, and the tick turns red on exactly that line
  await oq("UPDATE households SET accounts = '[]'::jsonb WHERE slug = 'hedge-lane'");
  const v = await tickVerify(t);
  assert.equal(v.code, 1, v.out);
  assert.match(v.out, /LAWFUL fails — welcome names household "hh:hedge-lane" but "tess" is gh:5101/);
});

// ── the review of 9eb75ed5: a red baseline, and the inputs bound through the commit ─────────────────────────────────

test("L4 · A RED LEDGER REFUSES EVERY DETACH: an earlier red line would hide the later two-spelling welcome this detach breaks", { skip: SKIP_L }, async () => {
  await world();
  // ann's welcome names a key her house never had (an earlier red line), and tess's later welcome is L3's: lawful only
  // through hedge-lane's account. The verifier stops at ann's line, so tess's is judged in no run.
  const t = await ledgerTown({ welcomeKey: "hh:hedge-lane", earlier: [{ date: "2026-08-09", handle: "ann", household: "gh:9999" }] });
  const v0 = await tickVerify(t);
  assert.equal(v0.code, 1, "the fixture is red before anything (or this test proves nothing)");
  assert.match(v0.out, /LAWFUL fails — welcome names household "gh:9999" but "ann" is gh:5201/);
  assert.doesNotMatch(v0.out, /"tess"/, "and the red line hides tess's: the verifier stopped before it");
  const before = await storeRows();
  const r = await dryRun(await office(), { household: "hedge-lane", check: realCheck(t) });
  assert.equal(r.status, "refused", JSON.stringify(r));
  assert.match(r.reason, /UAT's stamp ledger is red before this detach \(line \d+: LAWFUL fails — welcome names household "gh:9999" but "ann" is gh:5201/);
  assert.match(r.reason, /Jetto's trusted restoration/);
  assert.equal(r.receipt.ledger.red, true);
  const c = await office();
  const applied = await applyDetach(c, { household: "hedge-lane", confirm: "0000000000000000", note: NOTE, check: realCheck(t), ...realBound(t) });
  assert.equal(applied.status, "refused", "the apply refuses on the same baseline, before its lock");
  assert.deepEqual(await storeRows(), before, "the account, every credential and the overlay are untouched");
});

test("L5 · THE TOWN MOVES BETWEEN THE CHECK AND THE LOCK (a keeper lands, or a write is left uncommitted): refused, nothing written; then re-prepared, it lands", { skip: SKIP_L }, async () => {
  await world();
  const t = await ledgerTown();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: realCheck(t) });
  assert.equal(dry.status, "dry-run", JSON.stringify(dry));
  const before = await storeRows();
  // an invented keeper: its landing commits after the ledger was checked and before the detach's lock
  const landing = async (rows, plan) => {
    const r = await realCheck(t)(rows, plan);
    appendFileSync(join(t.dir, "WHITE_PAGES", "mail-ledger.md"), "- 2026-12-04 · opal-2026-12-04-to-bo · opal → bo\n");
    git(t.dir, "commit", "-qam", "a keeper's landing, after the check");
    return r;
  };
  const moved = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: landing, ...realBound(t) });
  assert.equal(moved.status, "refused", JSON.stringify(moved));
  assert.match(moved.reason, /the town moved since its ledger was checked/);
  assert.deepEqual(await storeRows(), before, "nothing written");
  // a writer that changed a tracked file and has not committed: the view is not a commit the check could have judged
  const dirtying = async (rows, plan) => {
    const r = await realCheck(t)(rows, plan);
    appendFileSync(join(t.dir, "WHITE_PAGES", "mail-ledger.md"), "- 2026-12-04 · bo-2026-12-04-to-opal · bo → opal\n");
    return r;
  };
  const dirty = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: dirtying, ...realBound(t) });
  assert.match(dirty.reason ?? "", /with changes nobody committed/, JSON.stringify(dirty));
  assert.deepEqual(await storeRows(), before);
  git(t.dir, "commit", "-qam", "the writer finishes");
  // re-prepared on the town as it now is, it lands
  const again = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: realCheck(t), ...realBound(t) });
  assert.equal(again.status, "detached", JSON.stringify(again));
  assert.equal(again.receipt.ledger.town, git(t.dir, "rev-parse", "HEAD"), "judged at the commit it landed on");
});

test("L6 · THE TOWN'S WRITERS ARE HELD OFF THROUGH THE COMMIT, and a writer already holding the lock makes the detach wait, then refuse", { skip: SKIP_L }, async () => {
  await world();
  const t = await ledgerTown();
  const c = await office();
  // a writer holding town.lock: the detach waits its 1 s, answers busy, and writes nothing
  const holder = spawn("/usr/bin/flock", [t.lock, "-c", "echo held; exec cat >/dev/null"], { stdio: ["pipe", "pipe", "ignore"] });
  await new Promise((res) => holder.stdout.on("data", (d) => { if (String(d).includes("held")) res(); }));
  const before = await storeRows();
  const dry = await dryRun(c, { household: "hedge-lane", check: realCheck(t) });
  const busy = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: realCheck(t), ...realBound(t, { waitS: 1 }) });
  assert.equal(busy.status, "busy", JSON.stringify(busy));
  assert.match(busy.reason, /was not free within 1 s: a town writer held it\. Nothing changed/);
  assert.deepEqual(await storeRows(), before);
  holder.stdin.end();
  await new Promise((res) => holder.on("exit", res));
  // held through the commit: inside the lock, after the COMMIT, no writer can take it, and the detach is already visible
  const seen = {};
  const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: realCheck(t),
    ...realBound(t, { inside: async () => {
      seen.free = lockFree(t);
      seen.overlay = (await oq("SELECT count(*)::int AS n FROM uat_live_attachments")).rows[0].n;
    } }) });
  assert.equal(r.status, "detached", JSON.stringify(r));
  assert.deepEqual(seen, { free: false, overlay: 1 }, "the COMMIT landed while the town lock was still held, and no other writer could take it");
  assert.equal(lockFree(t), true, "released once the apply returned");
});

/** Append one line to a town's ledger, signed onto its chain with the fixture's pen (as the keep's invite pass signs). */
function appendSigned(dir, keyFile, line) {
  const path = join(dir, "WHITE_PAGES", "stamp-ledger.md");
  const bare = readFileSync(path, "utf8").split("\n").filter((l) => l.startsWith("- ")).map((l) => l.replace(/ · sig: \S+$/, ""));
  const seals = ENGINE.sealChain([...bare, line]);
  appendFileSync(path, `${line} · sig: ${edSign(null, Buffer.from(seals.at(-1), "utf8"), createPrivateKey(readFileSync(keyFile))).toString("base64url")}\n`);
}

test("L7 · A KEEP TICK PLANNED BEFORE THE DETACH (an invite lawful only through the account): busy while it is in flight; the control shows the tick it would have turned red", { skip: SKIP_L }, async () => {
  // hedge-lane was invited by the-quay, and tess's welcome is on the ledger, so the keep's invite pass owes tess the
  // invited side: `invite:hh:hedge-lane/hh:the-quay/invited`. Its house check is canon(houseAt(tess)) = canon(gh:5101),
  // hh:hedge-lane only while hedge-lane lists tess's account.
  const houses = HOUSES();
  houses["hedge-lane"].invited_by = { by: "the-quay", named: "opal", at: "2026-08-01T12:00:00.000Z" };
  await world({ houses });
  const t = await ledgerTown();
  assert.equal((await tickVerify(t)).code, 0, "green before");
  // THE KEEPER ARRIVES AND PLANS OFF THE LOCK: its own clone of the arrival commit, the invite signed there, its strict
  // verify green against the registry it read at its arrival (the store as it is now)
  const kdir = tempDir("pm-uat-detach-keeper-");
  git(kdir, "clone", "-q", t.dir, ".");
  const invite = ENGINE.inviteInvitedLine({ date: "2026-12-04", handle: "tess", invited: "hh:hedge-lane", inviter: "hh:the-quay" });
  appendSigned(kdir, t.keyFile, invite);
  git(kdir, "commit", "-qam", "the keep's candidate: the invite pass");
  const planned = await tickVerify({ ...t, dir: kdir });
  assert.equal(planned.code, 0, `the keeper's candidate verifies against the registry it read: ${planned.out}`);

  // WHILE THAT TICK IS IN FLIGHT (its unit activating, scheduled or by hand), the detach refuses busy under the lock
  const before = await storeRows();
  const c = await office();
  const dry = await dryRun(c, { household: "hedge-lane", check: realCheck(t) });
  assert.equal(dry.status, "dry-run", "the ledger as committed is green and has no invite line yet: the check alone cannot see it");
  for (const running of [keepText(["loaded", "activating", "start"], ["loaded", "inactive"]), keepText(["loaded", "inactive"], ["loaded", "activating", "start"])]) {
    const r = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: realCheck(t), ...realBound(t, { keepText: running }) });
    assert.equal(r.status, "busy", JSON.stringify(r));
    assert.match(r.reason, /a keep tick is in flight/);
    assert.deepEqual(await storeRows(), before, "accounts, credentials and overlay untouched");
  }
  const unknown = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: realCheck(t), ...realBound(t, { keepText: "" }) });
  assert.equal(unknown.status, "refused", "an unreadable keeper state refuses");
  assert.deepEqual(await storeRows(), before);

  // THE CONTROL, what the keeper check closes: a detach let through while that tick is mid-flight, and the tick's landing
  // after it (its baseline is the clone, which the detach never moved) leaves the next tick red on the invite line
  const through = await applyDetach(c, { household: "hedge-lane", confirm: dry.receipt.digest, note: NOTE, check: realCheck(t), ...realBound(t, { keepText: KEEP_QUIET }) });
  assert.equal(through.status, "detached", "a quiet keeper: the detach lands (the positive path)");
  git(t.dir, "pull", "-q", "--ff-only", kdir, "HEAD");
  const next = await tickVerify(t);
  assert.equal(next.code, 1, `the landed candidate is red under the new registry: ${next.out}`);
  assert.match(next.out, /the invited side names household "hh:hedge-lane" but "tess" is gh:5101/);
});
