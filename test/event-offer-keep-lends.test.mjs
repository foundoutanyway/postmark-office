// event-offer-keep-lends.test.mjs — POS-1808 FIX 6: an event offer's keep stands only on a stamp the ledger ACTUALLY lends.
//
// LAW (Wright's fit, 2026-12-23): "keeping one always lends a stamp, on any ground"; without one the draft stays a draft, waiting on the
// host's list (the card, docs/calendar-contract.md, world.mjs § EVENT_OFFER_WAITS). The door rules a keep before its stake runs, as for
// every mark, so a stake that then lends nothing must not leave the offer published: world.mjs § keepOfferWaiting takes the claim back off
// the docket and files the same declaration again as the draft it was, edits and `event` kept.
//
// Through the REAL leave door on the journal road (prod's flags), over the pinned World clone, an embedded store and a SCRATCH town whose
// signed ledger gives the host stamps (the stake door, its lock and its exec are the real ones, against this town only):
//   1. A FUNDED KEEP LENDS: on the host's own parcel, stamps: 1 moves one of the host's stamps behind the spark (the ledger and the
//      store's escrow say so), the claim goes on the docket, and the offer leaves the host's list.
//   2. THE LATE SEAM: the purse read said there was a stamp, then the stake lent nothing — a stake door that refuses, and one that
//      answers ✦0 applied (the own-parcel case the stake door itself keeps) — and each time the offer is back on the list as a draft,
//      with the keep's edits and its `event`, told the offer's rule; no stamp moved.
//   3. THE CONTROL: the same late refusal on a spark that is not the offer's leaves it put forward, as the ordinary road always has.
//   4. TAKEN BACK, NOT FILED AGAIN (the record refuses the mark's new claim): the answer says off the docket and off the list, never "waiting"
//      or "withdraw it", and hands back the whole edited declaration as an unstaked world_leave_mark call, which, sent, files it again.
//   5–8. THE STAKE DOOR HOLDS THE SAME RULE (the review of 5a4d4942): `world { do: "stake" }` puts a draft forward too. ✦0, or a stake from an
//      empty purse, is refused for an offer's draft with nothing written, on own ground and on the commons (5, 6); a purse that empties
//      after that look, or a ledger that refuses, leaves it the listed draft it was (7); a stake that lends keeps it, and every draft that is
//      not an offer's is answered as before (8). FLIPS: drop offerGuard from the promotion's guard → 5 and 6 red; drop § THE PURSE EMPTIED → 7 red.
//   9. ONLY THE HOST KEEPS ONE (the review of d6c02c0a; Darko: the host picks, nothing is made if they say nothing): a housemate's stake on the
//      host's offered draft is refused, on their own key and on the house's, whatever it would lend; so is their leave-mark. FLIP: drop
//      `who.handle === by &&` from offerGuard → 9 red alone.
// Test 2's answers are held to the truth too: the keep's public amend act named (taken_back), no promotion field left over, and the
// stake door's money answer kept without its docket sentence.
//
// FLIP: in world.mjs § leaveMarkAct, drop the keepOfferWaiting line → 2 reds (each keep that lent nothing stays on the docket, off the
// list) while 1 and 3 hold.
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/event-offer-keep-lends.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedRegistry } from "./helpers/office-under-test.mjs";
import { standMarks } from "./helpers/walk-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { townClone } from "./fixture-paths.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";

const TOWN_SRC = townClone();
const store = await startStore({ db: "pos1808_keep_lends" });
const skip = (store.skip ?? false) || (!TOWN_SRC && "no town clone in this tree to copy the stake engine from") || false;
const ROOT = join(import.meta.dirname, "..");
const HOST = "pos1808-lender", HOUSE = "pos1808-lender-house";
const KEY = { household: HOUSE, handles: new Set([HOST]) };
// a key holding TWO residents of the house, so the resident a call names is a real choice (test 4: the recovery copy keeps it)
const HOUSEMATE = "pos1808-housemate";
const KEY2 = { household: HOUSE, handles: new Set([HOST, HOUSEMATE]) };
// a housemate who holds stamps, on a key of their own (a house with two accounts) and on one that also acts for the host
const RICH = "pos1808-rich-housemate";
const RICH_KEY = { household: HOUSE, handles: new Set([RICH]) }, RICH_BOTH = { household: HOUSE, handles: new Set([HOST, RICH]) };
const PARCEL = "wright/the-trueing-house-parcel";
const CHOSEN = `${HOST}/a-chosen-supper`;
// the housemate hosted one too, and holds no stamp at all: the empty purse (tests 6 and 8)
const POOR = `${HOUSEMATE}/a-poor-hosts-supper`;
const COMMONS = { x: 41000, y: 41000 };

// ── THE SCRATCH TOWN, made before any office module reads TOWN_CLONE (world-stake.mjs fixes it at load) ──
const litter = [];
const scratch = (p) => { const d = tempDir(p); litter.push(d); return d; };
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "TOWN_CLONE", "TOWN_LOCK", "STAMP_KEY",
  "BOT_NAME", "BOT_EMAIL", "TOWN_PUSH", "STAMP_LINES", "TOWN_PINS_DIR", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
let town = null, MINT = null;
if (!skip) {
  town = scratch("pos1808-town-");
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  copyTownTools(TOWN_SRC, town);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const keyFile = join(scratch("pos1808-key-"), "stamp-key.pem");
  writeFileSync(keyFile, pem);
  git(town, "init", "-q", "-b", "main");
  MINT = await import(pathToFileURL(join(town, "tools", "stamp-mint.mjs")).href);
  MINT.appendSigned(town, [MINT.giftLine({ date: "2026-12-01", handle: HOST, n: 5, slug: "pos1808-seed", by: "the-town" }),
    MINT.giftLine({ date: "2026-12-01", handle: RICH, n: 5, slug: "pos1808-seed-2", by: "the-town" })], pem);
  git(town, "add", "-A");
  git(town, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a scratch town: the host holds 5");
  Object.assign(process.env, {
    TOWN_CLONE: town, TOWN_LOCK: join(scratch("pos1808-lock-"), "town.lock"), STAMP_KEY: keyFile, BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid",
    TOWN_PINS_DIR: pinTown(town),
    // THE JOURNAL ROAD (prod's flags, as test/event-offer-door.test.mjs): the pinned World clone is read in place, nothing written to it
    WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: saved.WORLD_CLONE || join(ROOT, "world-clone"), WORLD_SINGLE_LOG: "1",
    WORLD2_CANDLE: "1", // the claim pen files a mark's claim only with the candle lit (world2-claims.mjs § candleEnabled), as on prod
  });
  delete process.env.TOWN_PUSH; delete process.env.STAMP_LINES;
}
const liquid = () => MINT.foldBalances(MINT.parseStampLedger(readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"))).get(HOST) ?? 0;

const { __setPoolForTest } = await import("../src/world2-pen.mjs");
let pool, owner, door, canon;
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  __setPoolForTest(null); if (pool) await pool.end(); if (owner) await owner.end(); if (!(store.skip ?? false)) await store.stop();
  for (const d of litter) { try { rmSync(d, { recursive: true, force: true }); } catch { /* litter */ } }
});

const SHA = "d".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property", key: `${klass}/${name}`, data: { class: klass, parent: null, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [prop("spark", "makers", true, "constitution"), cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("spark", { extends: "sited" }),
  ...["recounting", "experienced_at", "event", "rooms", "circle", "circle_path"].map((n) => prop("spark", n, null, "sovereign"))];
const REGISTRY = { schema_version: 1, households: {
  // the host shares a household with a real canon parcel's owner, so that parcel is the host's own ground (minimum 0)
  [HOUSE]: { since: "2026-12-01", declared_by: HOST, residents: [HOST, "wright", HOUSEMATE, RICH], accounts: [{ login: "pos1808-gh3", id: 180803 }] },
} };
const spark = (slug, where, eventId, over = {}) => ({ handle: HOST, slug, kind: "sited", class: "spark", at: where, extent: { w: 4, h: 4 }, body: "the room by the window",
  properties: { recounting: "we sang", experienced_at: "2026-12-20T20:00:00.000Z", rooms: [`t1-${slug}`], ...(eventId ? { event: eventId } : {}) }, ...over });
// the mark's live claim (a draft or pending row; a retracted row is the docket's record of a promotion taken back)
const claimOf = async (id) => (await owner.query("SELECT status, body, data FROM claims WHERE slug = $1 AND status IN ('draft', 'pending')", [id])).rows[0] ?? null;
const statusesOf = async (id) => (await owner.query("SELECT status FROM claims WHERE slug = $1 ORDER BY status", [id])).rows.map((r) => r.status);
let S;
const listed = async () => (await owner.query(S.EVENT_DRAFTS_SQL, [[HOST], [CHOSEN]])).rows.map((r) => r.slug);

async function setup() {
  if (door) return;
  pool = new (await import("pg")).default.Pool({ connectionString: store.url("office_api") });
  owner = await store.connect("world2_owner");
  __setPoolForTest(pool);
  await seedRegistry(store, REGISTRY);
  const { reloadLawSnapshot, LAW_REFRESH_SQLS } = await import("../src/law-snapshot.mjs");
  await reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  (await import("../src/world-classes.mjs")).resetClassRosterCache();
  await owner.query(`INSERT INTO windows (id,opens_at,closes_at,status,cleared_at) VALUES (299,now()-interval '2 days',now()-interval '1 day','closed',now()-interval '1 day'),
    (300,now()-interval '1 day',now()+interval '1 day','open',NULL) ON CONFLICT DO NOTHING`);
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', 'a chosen supper', '', $2, $3, NULL, 0, 0, now() - interval '3 days', now() - interval '2 days', 'announced', $4::jsonb, 0, 1, 1)`,
  [CHOSEN, HOST, HOUSE, JSON.stringify({ doors_open: new Date(Date.now() - 3 * 86_400_000).toISOString(), stake: { by: HOST, n: 20 },
    completed: { act: 1, sparks: [], at: new Date().toISOString(), chosen: true } })]);
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', 'a poor hosts supper', '', $2, $3, NULL, 0, 0, now() - interval '3 days', now() - interval '2 days', 'announced', $4::jsonb, 0, 1, 1)`,
  [POOR, HOUSEMATE, HOUSE, JSON.stringify({ doors_open: new Date(Date.now() - 3 * 86_400_000).toISOString(), stake: { by: HOUSEMATE, n: 20 },
    completed: { act: 1, sparks: [], at: new Date().toISOString(), chosen: true } })]);
  door = await import("../src/world.mjs");
  S = await import("../src/event-sparks.mjs");
  canon = door.canonForGuards();
  // the host's own parcel stands in the store the settlement's walk reads (POS-625), so "own ground, minimum 0" is the walk's answer here
  await standMarks(owner, [canon.byId.get(PARCEL)], { window: 299, keyOf: () => `hh:${HOUSE}` });
}
const here = () => { const p = canon.byId.get(PARCEL); return { x: p.at.x, y: p.at.y }; };
const leave = (payload, opts) => door.leaveMarkViaOffice(process.env.WORLD_CLONE, payload, KEY, opts);

test("1 · A FUNDED KEEP LENDS: stamps: 1 on the host's own parcel moves one of the host's stamps behind the spark, and the offer leaves the list", { skip }, async () => {
  await setup();
  assert.equal(canon.byId.get(PARCEL)?.kind, "parcel", "the pinned canon holds the parcel");
  const made = await leave(spark("kept", here(), CHOSEN));
  assert.equal(made.put_forward, false, "the offer's draft, made unstaked");
  assert.deepEqual(made.ground_forecast, { standing: "home", stake_needed: 0 }, "on ground where the walk asks no stake of it");
  assert.ok((await listed()).includes(`${HOST}/kept`), "on the host's list");
  const before = liquid();
  assert.ok(before >= 1, `the scratch town gives the host a stamp to lend: ${before}`);
  const kept = await leave(spark("kept", here(), CHOSEN, { amend: true, stamps: 1 }));
  assert.equal(kept.put_forward, true, `kept: ${JSON.stringify(kept)}`);
  assert.equal(Number(kept.staked?.applied), 1, "the ledger moved one stamp");
  assert.equal(kept.kept_waiting, undefined);
  assert.equal(liquid(), before - 1, "one of the host's stamps is lent behind it, on the town's own signed ledger");
  const { worldStakeRead } = await import("../src/world-stake.mjs");
  assert.equal(Number((await worldStakeRead({ mark: `${HOST}/kept` })).escrow), 1, "and it stands in escrow behind the spark");
  assert.equal((await claimOf(`${HOST}/kept`))?.status, "pending", "on the docket");
  assert.equal((await listed()).includes(`${HOST}/kept`), false, "kept: off the host's list");
});

test("2 · THE LATE SEAM: a stake that lends nothing after the keep was ruled — refused, or ✦0 applied — leaves the offer a draft on the list, with its edits", { skip }, async () => {
  await setup();
  const refused = async () => ({ error: "bounce", code: 503, defect: "the stake could not be recorded", hint: "a test's late refusal" });
  // THE REAL STAKE DOOR, its ledger answering as the town's exec does for a balance that had nothing free when the stake ran
  const { worldStakeViaOffice } = await import("../src/world-stake.mjs");
  const nothing = (args, key) => worldStakeViaOffice(args, key, { ledger: async () => ({ applied: 0, balance_before: 0, reason: "your balance has no stamps free to stake" }) });
  for (const [slug, stake, why] of [["late-refused", refused, "a stake door that refuses"], ["late-nothing", nothing, "the real stake door, its ledger moving ✦0"]]) {
    assert.equal((await leave(spark(slug, here(), CHOSEN))).put_forward, false, `${why}: the offer's draft, made`);
    const before = liquid();
    const out = await leave(spark(slug, here(), CHOSEN, { amend: true, stamps: 1, body: "the room by the window, kept" }), { stake });
    assert.equal(out.put_forward, false, `${why}: not put forward: ${JSON.stringify(out)}`);
    assert.match(out.kept_waiting ?? "", /taken back off the docket and stands as your draft again/, `${why}: said so`);
    assert.equal(out.to_publish, door.EVENT_OFFER_WAITS, `${why}: told the offer's rule`);
    assert.equal(out.offer_not_restored, undefined, `${why}: put back`);
    // FIX 6 A: the answer tells the truth about what was public, and nothing in it still promises a docket
    assert.equal(out.taken_back?.claim, "retracted", `${why}: the keep's claim, taken back`);
    assert.ok(Number.isFinite(Number(out.taken_back?.act)), `${why}: the keep's public amend act, named: ${JSON.stringify(out.taken_back)}`);
    assert.match(out.taken_back.says, /public amend act .* stays in the world's log/, `${why}: and said to stay in the log`);
    assert.notEqual(out.seq, out.taken_back.act, `${why}: the answer's own act is the draft's, not the keep's`);
    assert.doesNotMatch(out.privacy, /not yet a line in the world's log/, `${why}: never that nothing reached the log`);
    for (const k of ["superseded", "amended", "publishing"]) assert.equal(out[k], undefined, `${why}: no stale ${k}`);
    if (out.staked) {
      for (const k of ["effect", "put_forward", "claim", "window"]) assert.equal(k in out.staked, false, `${why}: the stake door's docket field ${k} is gone from its money answer`);
      assert.equal(Number(out.staked.applied), 0, `${why}: and its money fact stays: ✦0 applied`);
    }
    const c = await claimOf(`${HOST}/${slug}`);
    assert.deepEqual([c?.status, c?.body, c?.data?.event], ["draft", "the room by the window, kept", CHOSEN], `${why}: a draft again, with the keep's edits and its event`);
    assert.ok((await statusesOf(`${HOST}/${slug}`)).includes("retracted"), `${why}: the promotion was taken back off the docket`);
    assert.ok((await listed()).includes(`${HOST}/${slug}`), `${why}: back on the host's list`);
    assert.equal(liquid(), before, `${why}: no stamp moved`);
  }
});

test("3 · THE CONTROL: the same late refusal on a spark that is not the offer's leaves it put forward, as the ordinary road always has", { skip }, async () => {
  await setup();
  const refused = async () => ({ error: "bounce", code: 503, defect: "the stake could not be recorded", hint: "a test's late refusal" });
  assert.equal((await leave(spark("plain", here(), null))).put_forward, false);
  const out = await leave(spark("plain", here(), null, { amend: true, stamps: 1 }), { stake: refused });
  assert.equal(out.put_forward, true, `not the offer's: ruled as before: ${JSON.stringify(out)}`);
  assert.equal(out.kept_waiting, undefined);
  assert.equal((await claimOf(`${HOST}/plain`))?.status, "pending");
});

test("4 · TAKEN BACK BUT NOT FILED AGAIN (FIX 6 B): the answer says it is off the docket and off the list, and hands back the whole edited declaration as an unstaked world_leave_mark call that files it again", { skip }, async () => {
  await setup();
  const slug = "late-lost";
  // THE APEX'S OWN CALL SHAPE (the 3d34 lead read): world { handle, do: "leave-mark", args } reaches the door with the top-level
  // `handle` in its payload, and here that handle is a real choice — the key holds two residents
  const asApex = (payload, opts) => door.leaveMarkViaOffice(process.env.WORLD_CLONE, payload, KEY2, opts);
  assert.equal(spark(slug, here(), CHOSEN).handle, HOST, "the payload names its resident as the apex does: a top-level handle");
  assert.equal((await asApex(spark(slug, here(), CHOSEN))).put_forward, false, "the offer's draft, made");
  // the stake lends nothing, and the record will not take a NEW claim for this mark until the test lets it: the retraction (an
  // UPDATE of the pending row) succeeds, the filing again (a draft's claim is an INSERT, its act private inside it) does not.
  // (Renaming `acts` could not do this: a draft writes no act row, so the filing went through — suite 51456663949.)
  const id = `${HOST}/${slug}`;
  const away = async () => {
    await owner.query("CREATE OR REPLACE FUNCTION pos1808_refuse_refile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'pos1808 test: the record refuses this claim'; END $$");
    await owner.query(`CREATE TRIGGER pos1808_refuse_refile BEFORE INSERT ON claims FOR EACH ROW WHEN (NEW.slug = '${id}') EXECUTE FUNCTION pos1808_refuse_refile()`);
    return { error: "bounce", code: 503, defect: "the stake could not be recorded", hint: "a test's late refusal" };
  };
  let out;
  try { out = await asApex(spark(slug, here(), CHOSEN, { amend: true, stamps: 1, body: "the room by the window, lost" }), { stake: away }); }
  finally {
    await owner.query("DROP TRIGGER IF EXISTS pos1808_refuse_refile ON claims");
    await owner.query("DROP FUNCTION IF EXISTS pos1808_refuse_refile()");
  }
  assert.equal(out.put_forward, false, `off the docket: ${JSON.stringify(out)}`);
  assert.equal(out.kept_waiting, undefined, "never said to be waiting");
  assert.match(out.offer_not_restored ?? "", /taken back off the docket, but it could not be filed again as your draft/);
  assert.match(out.offer_not_restored, /not on your list now, nor on the docket/);
  assert.doesNotMatch(out.offer_not_restored, /stands (there|on the docket)|withdraw it/i, "no claim to withdraw, and none said to stand");
  assert.equal(out.taken_back?.claim, "retracted");
  assert.deepEqual([out.re_leave?.do, out.re_leave?.tool], ["leave-mark", "world_leave_mark"], "the world door's act, and the tool it goes to");
  const args = out.re_leave.args;
  for (const k of ["stamps", "amend", "preview"]) assert.equal(k in args, false, `the call carries no ${k} (an explicit stamps: 0 would put it forward on own ground)`);
  // THE NAMED TOOL'S OWN VALIDATOR (src/validate-args.mjs, as src/mcp.mjs runs it before world_leave_mark): the copy is a call that
  // tool takes — no envelope `handle`, no class it does not list — and it names the resident the keep was left as
  const { validateArgs } = await import("../src/validate-args.mjs");
  const tool = door.WORLD_TOOLS.find((t) => t.name === "world_leave_mark");
  assert.equal(validateArgs(tool, structuredClone(args)), null, `world_leave_mark takes the copy as it stands: ${JSON.stringify(args)}`);
  assert.equal("handle" in args, false, "the apex's envelope key is not carried into the tool's call");
  assert.equal(args.by, HOST, "the resident the keep named, of the two this key holds");
  assert.equal(args.kind, "spark", "a spark, named by its class");
  assert.deepEqual([args.slug, args.body, args.properties?.event, args.properties?.recounting, args.properties?.rooms],
    [slug, "the room by the window, lost", CHOSEN, "we sang", [`t1-${slug}`]], "the whole edited declaration, its event included");
  assert.equal(await claimOf(`${HOST}/${slug}`), null, "no live claim: the state the answer says");
  assert.equal((await listed()).includes(`${HOST}/${slug}`), false, "and off the list");
  assert.ok((await statusesOf(`${HOST}/${slug}`)).includes("retracted"));
  // the handed-back call, sent as it stands under the same two-resident key, files the draft again AS THAT RESIDENT, back on the
  // list with the edits and event
  // as the world door hands it to the leave door (POS-1859: the one call the connector lists): the envelope's handle beside the args.
  // The handle is in the answer because that door asks a key holding two which one stands, before it reads `by`
  assert.equal(out.re_leave.handle, HOST, "the envelope's handle, for the world door");
  const again = await door.leaveMarkViaOffice(process.env.WORLD_CLONE, { ...structuredClone(args), handle: out.re_leave.handle }, KEY2);
  assert.equal(again.put_forward, false, `filed again unstaked, a draft: ${JSON.stringify(again)}`);
  assert.equal(again.id, `${HOST}/${slug}`, "as the resident it names");
  const c = (await owner.query("SELECT status, body, data, claimant FROM claims WHERE slug = $1 AND status IN ('draft', 'pending')", [`${HOST}/${slug}`])).rows[0];
  assert.deepEqual([c?.status, c?.claimant, c?.body, c?.data?.event], ["draft", HOST, "the room by the window, lost", CHOSEN]);
  assert.ok((await listed()).includes(`${HOST}/${slug}`), "back on the host's list");
});

// ── THE STAKE DOOR (the review of 5a4d4942) ──
// everything a refused stake may not touch: the claim whole, the acts, the ledger
const untouched = async (id) => JSON.stringify([(await owner.query("SELECT id, status, window_id, stake, body, data FROM claims WHERE slug = $1 ORDER BY id", [id])).rows,
  (await owner.query("SELECT count(*)::int AS n FROM acts")).rows[0].n, readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8")]);
const listedOf = async (who, event) => (await owner.query(S.EVENT_DRAFTS_SQL, [[who], [event]])).rows.map((r) => r.slug);
const stakeDoor = async (args, deps) => (await import("../src/world-stake.mjs")).worldStakeViaOffice(args, KEY2, deps);
const drafted = async (who, slug, where, event) => {
  const r = await door.leaveMarkViaOffice(process.env.WORLD_CLONE, spark(slug, where, event, { handle: who }), KEY2);
  assert.equal(r.put_forward, false, `${slug}: the draft, made: ${JSON.stringify(r)}`);
  return `${who}/${slug}`;
};

test("5 · THE STAKE DOOR, ✦0: an offer's draft is not put forward with no stamp, on the host's own parcel or on the commons; nothing is written and it stays on the list", { skip }, async () => {
  await setup();
  for (const [slug, where] of [["zero-home", here()], ["zero-commons", COMMONS]]) {
    const id = await drafted(HOST, slug, where, CHOSEN);
    const before = await untouched(id);
    const out = await stakeDoor({ handle: HOST, mark: id, stamps: 0 });
    assert.deepEqual([out.error, out.code, out.put_forward], ["bounce", 422, false], `${slug}: refused: ${JSON.stringify(out)}`);
    assert.match(out.defect, /lends no stamp, so .* stays your draft$/);
    assert.equal(out.hint, door.EVENT_OFFER_WAITS, "the leave door's own sentence");
    assert.equal(await untouched(id), before, `${slug}: nothing written, no act, no ledger line`);
    assert.ok((await listedOf(HOST, CHOSEN)).includes(id), `${slug}: still on the offer's list`);
    const seen = await stakeDoor({ handle: HOST, mark: id, stamps: 0, preview: true });
    assert.deepEqual([seen.preview, seen.put_forward, seen.hint], [true, false, door.EVENT_OFFER_WAITS], "and the preview says the same");
  }
});

test("6 · THE STAKE DOOR, an empty purse: stamps: 1 with none to lend leaves an offer's draft as it was, on the host's own parcel and on the commons", { skip }, async () => {
  await setup();
  for (const [slug, where] of [["poor-home", here()], ["poor-commons", COMMONS]]) {
    const id = await drafted(HOUSEMATE, slug, where, POOR);
    const before = await untouched(id);
    const out = await stakeDoor({ handle: HOUSEMATE, mark: id, stamps: 1 });
    assert.deepEqual([out.error, out.code, out.put_forward, out.held], ["bounce", 422, false, 0], `${slug}: refused: ${JSON.stringify(out)}`);
    assert.match(out.defect, /you have no stamp to lend, so .* stays your draft$/);
    assert.equal(await untouched(id), before, `${slug}: nothing written`);
    assert.deepEqual(await statusesOf(id), ["draft"], `${slug}: never put forward, so nothing was retracted`);
    assert.ok((await listedOf(HOUSEMATE, POOR)).includes(id), `${slug}: still on the offer's list`);
    assert.equal((await stakeDoor({ handle: HOUSEMATE, mark: id, stamps: 1, preview: true })).put_forward, false, "and the preview says the same");
  }
});

test("7 · THE STAKE DOOR, the purse emptied after the look (or the ledger refused): the offer is a draft on the list again, whole, wherever it stands", { skip }, async () => {
  await setup();
  const empties = async () => ({ applied: 0, balance_before: 0, reason: "your balance has no stamps free to stake" });
  const refuses = async () => ({ error: "bounce", code: 503, defect: "the stake could not be recorded", hint: "a test's late refusal" });
  for (const [slug, where, ledger, code] of [["late-home", here(), empties, 422], ["late-commons", COMMONS, empties, 422], ["late-ledger", here(), refuses, 503]]) {
    const id = await drafted(HOST, slug, where, CHOSEN);
    const was = await claimOf(id), held = liquid();
    const out = await stakeDoor({ handle: HOST, mark: id, stamps: 1 }, { ledger });
    assert.deepEqual([out.error, out.code, out.put_forward], ["bounce", code, false], `${slug}: ${JSON.stringify(out)}`);
    assert.match(out.defect, /no stamp was lent behind .*, so it is your draft again/);
    assert.equal(out.held, code === 503 ? undefined : 0, `${slug}: held is said only when the ledger said it`);
    assert.match(out.kept_waiting ?? "", /taken back off the docket and stands as your draft again/);
    assert.equal(out.taken_back?.claim, "retracted");
    assert.match(out.taken_back.says, /public leave-mark act .* stays in the world's log/, "what did go public is named");
    assert.equal(out.offer_not_restored, undefined);
    const now = await claimOf(id);
    const fields = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith("_") && k !== "date"));
    assert.deepEqual([now?.status, now?.body, fields(now.data)], ["draft", was.body, fields(was.data)], `${slug}: the same draft, every field`);
    assert.ok((await listedOf(HOST, CHOSEN)).includes(id), `${slug}: back on the offer's list`);
    assert.equal(liquid(), held, `${slug}: no stamp moved`);
  }
});

test("7b · A LANDING NOBODY COULD CONFIRM IS NOT A NO (POS-1918: POS-1808 meets POS-2046): the stamp may be lent, so the keep stands, and neither door says that no stamp was lent", { skip }, async () => {
  await setup();
  const { UNCONFIRMED_DEFECT, STAKE_UNCONFIRMED, stampsHint, wentRead, isUnconfirmed } = await import("../src/unconfirmed.mjs");
  const unsure = { code: 503, defect: UNCONFIRMED_DEFECT, hint: stampsHint(wentRead()) };
  const never = (out, where) => assert.doesNotMatch(JSON.stringify(out), /no stamp was lent|No stamp moved|your draft again/, `${where}: ${JSON.stringify(out).slice(0, 900)}`);
  // the leave door: the keep and its stamp in one act
  const atLeave = `${HOST}/unsure-leave`;
  assert.equal((await leave(spark("unsure-leave", here(), CHOSEN))).put_forward, false, "the offer's draft, made");
  const kept = await leave(spark("unsure-leave", here(), CHOSEN, { amend: true, stamps: 1, body: "the room by the window, kept" }), { stake: (await lostAnswer(false)).stake });
  never(kept, "the leave door");
  const UNSURE = "Nobody could say just now whether your stamp was lent. What to do is under if_it_never_landed.";   // Wright, 31 December 2026
  for (const o of [kept.stake_bounce, kept]) assert.doesNotMatch(JSON.stringify(o), /next boat/, "the general sentence, which waits for the boat, is not said here");
  assert.equal(kept.stake_bounce.hint, UNSURE);
  assert.equal(kept.put_forward, true); assert.ok(isUnconfirmed(kept.stake_bounce)); assert.ok(kept.publishing.note.includes(STAKE_UNCONFIRMED));
  assert.deepEqual([(await claimOf(atLeave))?.status, (await statusesOf(atLeave)).includes("retracted")], ["pending", false], "the keep's claim stands on the docket");
  // the stake door: a stamp put behind the offered draft
  const atStake = await drafted(HOST, "unsure-stake", here(), CHOSEN);
  const out = await stakeDoor({ handle: HOST, mark: atStake, stamps: 1 }, { ledger: async () => ({ error: "bounce", ...unsure }) });
  never(out, "the stake door");
  assert.ok(isUnconfirmed(out)); assert.equal(out.hint, UNSURE); assert.doesNotMatch(JSON.stringify(out), /next boat/);
  // THE CONTROL: any other mark is told the general sentence, as before
  const plain = await stakeDoor({ handle: HOST, mark: await drafted(HOST, "unsure-plain", here(), null), stamps: 1 }, { ledger: async () => ({ error: "bounce", ...unsure }) });
  assert.match(plain.hint, /Don't make it again yet.*next boat/); assert.equal(plain.if_it_never_landed, undefined);
  assert.deepEqual([(await claimOf(atStake))?.status, (await statusesOf(atStake)).includes("retracted")], ["pending", false]);
});

// Wright's words, 31 December 2026
const NEVER_LANDED = "Look again in half an hour. If no stamp stands behind it, keep it again. If the town then says there is no such mark, a settlement turned it away because it had no stamp. "
  + "In that case send the call under re_leave exactly as it is, and the spark is kept anew with one stamp.";
// The town's own exec writes every stamp below; only its ANSWER is lost. `landed` says whether the line had reached the ledger.
const lostAnswer = async (landed) => {
  const { UNCONFIRMED_DEFECT, stampsHint, wentRead } = await import("../src/unconfirmed.mjs");
  const { worldStakeViaOffice, runExec } = await import("../src/world-stake.mjs");
  const unsure = { error: "bounce", code: 503, defect: UNCONFIRMED_DEFECT, hint: stampsHint(wentRead()) };
  const really = async (f) => { if (landed) assert.equal(Number((await f()).applied), 1, "the stamp did land"); return unsure; };
  const ledger = (p) => really(() => runExec(p));
  return { ledger, stake: (a, k) => worldStakeViaOffice(a, k, { ledger }) };   // the leave door's stake is the real stake door's, only its ledger's answer lost
};
/** The answer of a keep whose stamp the ledger already held: kept, nothing more lent, in Wright's words (31 December 2026), and never an error. */
const isKept = (a, id) => assert.deepEqual([a?.error, a?.put_forward, a?.applied, a?.already_lent, a?.kept, a?.note], [undefined, true, 0, 1,
  `“${id}” is kept already, with one stamp of yours behind it, so no second one was lent.`,
  "Keeping a spark lends one stamp, once. When a settlement has published it, you can put more stamps behind it if you like."], JSON.stringify(a)?.slice(0, 500));
const settlementRefuses = async (id) => {
  const job = await store.connect("clearing_job");
  try { await job.query("UPDATE claims SET status = 'refused', refusal_check = 'escrow-absent', decided_at = now() WHERE slug = $1 AND status = 'pending'", [id]); } finally { await job.end(); }
};
const behind = async (id) => Number((await (await import("../src/world-stake.mjs")).worldStakeRead({ mark: id })).escrow ?? 0);
const moreStamps = (slug, n) => {
  MINT.appendSigned(town, [MINT.giftLine({ date: "2026-12-02", handle: HOST, n, slug, by: "the-town" })], readFileSync(process.env.STAMP_KEY, "utf8"));
  git(town, "add", "-A"); git(town, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", slug);
};

test("7c · KEPT AGAIN AFTER A LOST ANSWER, at either door: one stamp is lent if the first never landed, and none more if it did (POS-1918)", { skip }, async () => {
  await setup(); moreStamps("pos1918-again", 20);
  for (const landed of [true, false]) for (const first of ["leave", "stake"]) for (const [where, at] of [["home", here()], ["commons", COMMONS]]) {
    const slug = `again-${landed ? "landed" : "lost"}-${first}-${where}`, id = await drafted(HOST, slug, at, CHOSEN), held = liquid(), lost = await lostAnswer(landed);
    const keep = (body, opts) => leave(spark(slug, at, CHOSEN, { amend: true, stamps: 1, body }), opts);
    const out = first === "leave" ? await keep("kept", { stake: lost.stake }) : await stakeDoor({ handle: HOST, mark: id, stamps: 1 }, { ledger: lost.ledger });
    assert.equal(out.put_forward, true, `${slug}: ${JSON.stringify(out).slice(0, 600)}`);
    assert.equal(out.if_it_never_landed?.says, NEVER_LANDED, `${slug}: told how`);
    assert.deepEqual([out.if_it_never_landed.look, out.if_it_never_landed.keep_again], [`world { read: "stake", args: { mark: "${id}" } }`, `world { do: "stake", args: { mark: "${id}", stamps: 1 } }`], "with the two calls");
    // the host looks: the stake read says which it was
    assert.equal(await behind(id), landed ? 1 : 0, `${slug}: the look tells the truth`);
    // …and keeps it again; that answer can be lost too, at either door, and says the same (Truey's review)
    const blind = async () => ({ error: "bounce", code: 503, defect: "The town may have taken this, but the office couldn't confirm it in time.", hint: "wait for the next boat" });
    const lostAgain = await keep("kept", { stake: async (a, k) => (await import("../src/world-stake.mjs")).worldStakeViaOffice(a, k, { ledger: blind }) });
    for (const o of [lostAgain, await stakeDoor({ handle: HOST, mark: id, stamps: 1 }, { ledger: blind })]) {
      assert.deepEqual([o.put_forward, o.if_it_never_landed?.says, o.if_it_never_landed?.re_leave?.args?.body, o.if_it_never_landed?.re_leave?.args?.properties?.event], [true, NEVER_LANDED, "kept", CHOSEN], `${slug}: ${JSON.stringify(o).slice(0, 500)}`);
      assert.doesNotMatch(JSON.stringify(o), /next boat/, `${slug}: never told to wait for the boat`);
    }
    // …first by the leave door, then by the stake door
    const again = await keep("kept again");
    assert.equal(again.put_forward, true); assert.equal(await behind(id), 1, `${slug}: one stamp behind it`); assert.equal(held - liquid(), 1, `${slug}: one stamp lent`);
    if (landed) { isKept(again.staked, id); assert.equal(again.publishing.note, "One stamp of yours already stands behind it, so this added none. The next settlement decides on it.", `${slug}: the note counts what stands, not what was asked`); }
    assert.equal(again.stake_bounce, undefined, `${slug}: kept is no refusal`);
    isKept(await stakeDoor({ handle: HOST, mark: id, stamps: 1 }), id);
    assert.deepEqual([await behind(id), held - liquid(), (await claimOf(id))?.status], [1, 1, "pending"], `${slug}: still the one`);
  }
  // THE CONTROL: a spark no event offered takes its author's second stamp while it waits, as before
  const plain = await drafted(HOST, "again-plain", here(), null), had = liquid();
  for (let i = 0; i < 2; i++) assert.equal(Number((await stakeDoor({ handle: HOST, mark: plain, stamps: 1 })).applied), 1);
  assert.equal(had - liquid(), 2);
});

test("7d · THE SETTLEMENT REFUSED IT for want of the stamp that never landed: nothing is charged for a mark that isn't there, and re_leave, sent as it stands, keeps it anew with one stamp (POS-1918)", { skip }, async () => {
  await setup(); moreStamps("pos1918-refused", 5);
  // the settlement's own role refuses the claim, as its commons gate does (clearing-job.mjs § 5.5). `landed`: the stamp was in the ledger after all
  for (const landed of [false, true]) {
    const slug = `refused-${landed ? "landed" : "lost"}`, id = await drafted(HOST, slug, COMMONS, CHOSEN), held = liquid();
    const out = await leave(spark(slug, COMMONS, CHOSEN, { amend: true, stamps: 1, body: "kept, with my words" }), { stake: (await lostAnswer(landed)).stake });
    await settlementRefuses(id);
    assert.equal(await claimOf(id), null); assert.equal((await listedOf(HOST, CHOSEN)).includes(id), false, "neither on the docket nor on the list");
    const spent = held - liquid();
    const gone = await stakeDoor({ handle: HOST, mark: id, stamps: 1 });
    assert.equal(gone.code, 404); assert.match(gone.defect, /^no mark /); assert.equal(held - liquid(), spent, "nothing is charged");
    assert.equal(out.if_it_never_landed.says, NEVER_LANDED);
    const { re_leave } = out.if_it_never_landed, { validateArgs } = await import("../src/validate-args.mjs");
    assert.equal(validateArgs(door.WORLD_TOOLS.find((t) => t.name === "world_leave_mark"), structuredClone(re_leave.args)), null, "a call the tool takes");
    const anew = await door.leaveMarkViaOffice(process.env.WORLD_CLONE, { ...structuredClone(re_leave.args), handle: re_leave.handle }, KEY2);
    assert.equal(anew.put_forward, true, JSON.stringify(anew).slice(0, 600));
    const c = await claimOf(id);
    assert.deepEqual([c?.status, c?.body, c?.data?.event], ["pending", "kept, with my words", CHOSEN], "its words and its event");
    assert.deepEqual([await behind(id), held - liquid()], [1, 1], "one stamp, whether or not the first had landed");
  }
});

test("7f · REFUSED WITH THE STAMP STILL BEHIND IT, then left again in the host's own words: keeping that draft lends nothing more at either door, and it is kept, never taken back (Truey's review of POS-1918)", { skip }, async () => {
  await setup(); moreStamps("pos1918-behind", 6);
  for (const door2 of ["leave", "stake"]) {
    const slug = `behind-${door2}`, id = await drafted(HOST, slug, COMMONS, CHOSEN), held = liquid();
    assert.equal((await leave(spark(slug, COMMONS, CHOSEN, { amend: true, stamps: 1, body: "kept" }))).put_forward, true);
    await settlementRefuses(id);
    assert.equal((await leave(spark(slug, COMMONS, CHOSEN, { body: "in my own words" }))).put_forward, false, "left again, a draft");
    assert.equal(await behind(id), 1, "the first stamp still stands behind it");
    for (let i = 0; i < 2; i++) {
      const out = door2 === "leave" ? await leave(spark(slug, COMMONS, CHOSEN, { amend: true, stamps: 1, body: "in my own words" })) : await stakeDoor({ handle: HOST, mark: id, stamps: 1 });
      assert.doesNotMatch(JSON.stringify(out), /no stamp was lent|your draft again/, JSON.stringify(out).slice(0, 700));
      isKept(door2 === "leave" ? out.staked : out, id); assert.equal(out.put_forward, true);
      assert.deepEqual([await behind(id), held - liquid(), (await claimOf(id))?.status], [1, 1, "pending"], `${door2}, time ${i + 1}: kept, with the one stamp`);
    }
  }
});

test("7g · TWO KEEPS AT ONCE: whichever reaches the ledger first, one stamp is lent; and a docket that cannot be read lends nothing on a guess (Truey's review of POS-1918)", { skip }, async () => {
  await setup(); moreStamps("pos1918-race", 4);
  const { runExec } = await import("../src/world-stake.mjs");
  const id = await drafted(HOST, "raced", here(), CHOSEN), held = liquid();
  let second = null;
  // the first keep has put the draft forward and is about to ask the ledger; the retry gets there before it
  const first = await stakeDoor({ handle: HOST, mark: id, stamps: 1 }, { ledger: async (p) => { second = await stakeDoor({ handle: HOST, mark: id, stamps: 1 }); return runExec(p); } });
  assert.equal(Number(second.applied), 1); isKept(first, id);
  assert.deepEqual([await behind(id), held - liquid(), (await claimOf(id))?.status], [1, 1, "pending"]);
  const blind = await stakeDoor({ handle: HOST, mark: id, stamps: 1 }, { keptAndWaiting: async () => { throw new Error("the docket is down"); }, ledger: async () => { throw new Error("the ledger was asked"); } });
  assert.deepEqual([blind.error, blind.code], ["bounce", 503]);
  assert.deepEqual([blind.defect, blind.hint], [`The town couldn't read just now what is waiting for the next settlement, so no stamp of yours went behind "${id}".`, "Your stamps are untouched: try the same stake again shortly."]); // Wright's words, 31 December 2026
  assert.deepEqual([await behind(id), held - liquid()], [1, 1]);
});

test("7e · LET GO after a lost answer: the spark comes off the docket", { skip }, async () => {
  await setup();
  const id = await drafted(HOST, "unsure-let-go", COMMONS, CHOSEN);
  await leave(spark("unsure-let-go", COMMONS, CHOSEN, { amend: true, stamps: 1, body: "kept" }), { stake: (await lostAnswer(false)).stake });
  assert.equal((await claimOf(id))?.status, "pending");
  const out = await door.callWorldTool("world_withdraw_mark", { mark: id, handle: HOST }, KEY);
  assert.equal(out.withdrawn, true, JSON.stringify(out)); assert.equal(await claimOf(id), null);
});

test("8 · THE STAKE DOOR, the controls: a stake that lends keeps the offer; a draft that is not an offer's is answered as before", { skip }, async () => {
  await setup();
  const kept = await drafted(HOST, "staked-kept", here(), CHOSEN), held = liquid();
  const out = await stakeDoor({ handle: HOST, mark: kept, stamps: 1 });
  assert.deepEqual([out.put_forward, Number(out.applied), liquid()], [true, 1, held - 1], `one stamp lent: ${JSON.stringify(out)}`);
  assert.equal((await claimOf(kept))?.status, "pending");
  assert.equal((await listedOf(HOST, CHOSEN)).includes(kept), false, "kept: off the list");
  const zero = await stakeDoor({ handle: HOST, mark: await drafted(HOST, "plain-zero", here(), null), stamps: 0 });
  assert.equal(zero.put_forward, true, `✦0 on own ground still puts any other draft forward: ${JSON.stringify(zero)}`);
  const plain = await drafted(HOUSEMATE, "plain-poor", here(), null);
  const poor = await stakeDoor({ handle: HOUSEMATE, mark: plain, stamps: 1 });
  assert.equal(poor.put_forward, true, `and an empty purse on own ground is as it was for any other draft: ${JSON.stringify(poor)}`);
});

test("9 · ONLY THE HOST KEEPS ONE: a housemate's stake on the host's offered draft is refused with nothing written, and the host can then keep it; the housemate may back it after, and may still stake any other draft of the house", { skip }, async () => {
  await setup();
  const { worldStakeViaOffice } = await import("../src/world-stake.mjs");
  const id = await drafted(HOST, "hosts-choice", here(), CHOSEN);
  const before = await untouched(id);
  for (const [key, stamps] of [[RICH_KEY, 1], [RICH_KEY, 0], [RICH_BOTH, 1]]) {
    for (const preview of [true, false]) {
      const out = await worldStakeViaOffice({ handle: RICH, mark: id, stamps, ...(preview ? { preview } : {}) }, key);
      const what = `${key === RICH_BOTH ? "the house's key" : "their own key"}, ✦${stamps}${preview ? ", preview" : ""}`;
      assert.deepEqual([out.error, out.code, out.put_forward, out.preview], ["bounce", 403, false, preview ? true : undefined], `${what}: ${JSON.stringify(out)}`);
      assert.match(out.defect, new RegExp(`only ${HOST} chooses whether to keep it`), what);
      assert.equal(/send handle:/.test(out.hint), key === RICH_BOTH, `${what}: told how to act as the host only when the key can`);
      assert.equal(await untouched(id), before, `${what}: no claim, act or ledger line written`);
    }
  }
  assert.ok((await listedOf(HOST, CHOSEN)).includes(id), "still on the host's list");
  // the leave door, for the same case: not theirs to leave, as it always was
  await assert.rejects(door.leaveMarkViaOffice(process.env.WORLD_CLONE, spark("hosts-choice", here(), CHOSEN, { handle: undefined, by: HOST, amend: true, stamps: 1 }), RICH_KEY), (e) => e.code === 403);
  await assert.rejects(door.leaveMarkViaOffice(process.env.WORLD_CLONE, spark("hosts-choice", here(), CHOSEN, { handle: RICH, amend: true, stamps: 1 }), RICH_BOTH), (e) => e.code === 404);
  assert.equal(await untouched(id), before, "leave-mark wrote nothing either");
  // the host keeps it, and then a housemate's stamp stands behind it beside the host's
  assert.equal((await stakeDoor({ handle: HOST, mark: id, stamps: 1 })).put_forward, true, "the host keeps it");
  assert.equal(Number((await worldStakeViaOffice({ handle: RICH, mark: id, stamps: 1 }, RICH_KEY)).applied), 1, "once kept, a housemate may back it");
  // a spark the host kept long ago already STANDS, and has a later draft of its host's: an ordinary amendment, so the offer's rule is over
  const old = await drafted(HOST, "kept-long-ago", here(), CHOSEN);
  await standMarks(owner, [{ id: old, by: HOST, kind: "spark", at: here(), extent: { w: 4, h: 4 } }], { window: 299, keyOf: () => `hh:${HOUSE}` });
  for (const preview of [true, false]) {
    const backed = await worldStakeViaOffice({ handle: RICH, mark: old, stamps: 1, ...(preview ? { preview } : {}) }, RICH_KEY);
    assert.equal(backed.error, undefined, `a standing spark takes a housemate's stamp${preview ? " (preview)" : ""}: ${JSON.stringify(backed)}`);
  }
  // the control: a housemate's stake still puts any other draft of the house forward
  const plain = await drafted(HOST, "plain-housemate", here(), null);
  assert.equal((await worldStakeViaOffice({ handle: RICH, mark: plain, stamps: 1 }, RICH_KEY)).put_forward, true, "an ordinary draft: as before");
});
