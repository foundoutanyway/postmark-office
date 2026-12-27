// event-offer-door.test.mjs — POS-1808 FIX 2 and FIX 3, through the REAL mark door (world.mjs § leaveMarkViaOffice, § withdrawMarkViaOffice).
//
// LAW (Wright's fit, 2026-12-23, on Darko's "yes" to one stamp behind each kept spark, wherever it stands): "keeping one always lends a
// stamp, on any ground"; editing an unkept draft leaves it waiting on the host's list; the ordinary ground minima do not change. The
// drafts are the event offer's own (event-sparks.mjs § EVENT_DRAFTS_SQL under CHOSEN_COMPLETED_SQL): a draft spark claim whose `event`
// is a completion its host chose, filed by that host.
//
// On the journal road (prod's flags) over the pinned World clone and an embedded store, with two invented hosts: one whose household holds a real parcel in canon
// (wright's, by the registry), one who holds no ground and is welcomed on a neighbour's. The ground is the settlement's standing walk over the
// store (POS-625), so both parcels stand there (test/helpers/walk-store.mjs § standMarks); nothing stubs the walk:
//   1. ON THE HOST'S OWN PARCEL (minimum 0): an edit sent without stamps, and a keep whose purse is empty (stamps: 1, landing as ✦0), leave
//      the offer's draft a draft, its `event` kept, told the offer's own rule; a keep with a stamp to lend goes forward (the preview, which
//      reads no purse). The CONTROLS on the same ground: a draft naming a keep-all completion, and one naming no event, go forward as before.
//   2. ON GROUND THAT WELCOMES IT (POS-625's other minimum 0: the holder's consent map names the mark): an edit of the offer's draft stays a
//      draft; the same edit of a welcomed draft that is not the offer's goes forward with nothing behind it, as before. (Until this carry the
//      case was the Town Centre's backing, POS-952, which POS-625 retired.)
//   3. LET GO (FIX 3): world_withdraw_mark { mark: "<host>/<slug>" } takes the draft off the offer's list; a leaf `slug` is refused.
//   4. the verdict itself (§ eventOfferVerdict), pure.
//
// FLIP: in world.mjs § journalLeaveMark, pass `offerDraft: false` to eventOfferVerdict → 1 and 2 red on the offer's drafts (they go
// forward with no stamp) while every control holds.
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/event-offer-door.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedRegistry } from "./helpers/office-under-test.mjs";
import { standMarks } from "./helpers/walk-store.mjs";

const store = await startStore({ db: "pos1808_offer_door" });
const skip = store.skip ?? false;
const ROOT = join(import.meta.dirname, "..");
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
// THE JOURNAL ROAD WRITES NOTHING INTO THE WORLD CLONE (prod's flags, below; test/spark-verb-door.test.mjs and
// test/mark-footprint-caps.test.mjs run it the same way): the claim and its act go to the store, so the suite's pinned clone is read only.
const CLONE = saved.WORLD_CLONE || join(ROOT, "world-clone");
process.env.WORLD_CLONE = CLONE;
const { __setPoolForTest } = await import("../src/world2-pen.mjs");
let pool, owner;
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  __setPoolForTest(null); if (pool) await pool.end(); if (owner) await owner.end(); await store.stop();
});

// Two invented hosts: one shares a household with a real canon parcel's owner (wright), the other holds no ground, and an invented neighbour's
// parcel welcomes two of its marks by id. No invented handle holds a stamp in the town clone's ledger, so a keep's purse is empty there.
const HOST = "pos1808-host", GUEST = "pos1808-guest-host", NEIGHBOUR = "pos1808-neighbour";
const HOUSE = "pos1808-house", GUEST_HOUSE = "pos1808-guest-house", NEIGHBOUR_HOUSE = "pos1808-neighbour-house";
const PARCEL = "wright/the-trueing-house-parcel";
const WELCOMING = { id: `${NEIGHBOUR}/a-welcoming-plot`, by: NEIGHBOUR, kind: "parcel", tier: "home", at: { x: 40000, y: 40000 }, extent: { w: 25, h: 25 },
  consent: { [`${GUEST}/offer-c`]: "welcomed", [`${GUEST}/plain-c`]: "welcomed" } };
const KEY = { household: HOUSE, handles: new Set([HOST]) };
const GUEST_KEY = { household: GUEST_HOUSE, handles: new Set([GUEST]) };
const REGISTRY = { schema_version: 1, households: {
  [HOUSE]: { since: "2026-12-01", declared_by: HOST, residents: [HOST, "wright"], accounts: [{ login: "pos1808-gh", id: 180801 }] },
  [GUEST_HOUSE]: { since: "2026-12-01", declared_by: GUEST, residents: [GUEST], accounts: [{ login: "pos1808-gh2", id: 180802 }] },
  [NEIGHBOUR_HOUSE]: { since: "2026-12-01", declared_by: NEIGHBOUR, residents: [NEIGHBOUR], accounts: [{ login: "pos1808-gh4", id: 180804 }] },
} };
const SHA = "d".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property", key: `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [prop("spark", "makers", true, "constitution"), cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("spark", { extends: "sited" }),
  ...["recounting", "experienced_at", "event", "rooms", "circle", "circle_path"].map((n) => prop("spark", n, null, "sovereign"))];

// the events: a completion its host chose (the offer's), a keep-all completion (not the offer's), each by its host
const CHOSEN = `${HOST}/a-chosen-supper`, KEPT_ALL = `${HOST}/a-kept-all-supper`, GUEST_CHOSEN = `${GUEST}/a-chosen-gathering`;
async function event(id, host, house, completed) {
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ($1, 'event', $2, '', $3, $4, NULL, 0, 0, now() - interval '3 days', now() - interval '2 days', 'announced', $5::jsonb, 0, 1, 1)`,
  [id, `the ${id}`, host, house, JSON.stringify({ doors_open: new Date(Date.now() - 3 * 86_400_000).toISOString(), stake: { by: host, n: 20 }, completed })]);
}
const at = (p) => ({ x: p.at.x, y: p.at.y });
const spark = (by, slug, where, eventId, over = {}) => ({ handle: by, slug, kind: "sited", class: "spark", at: where, extent: { w: 4, h: 4 }, body: "the room by the window",
  // one room, as the completion's drafts carry: a room's spark keeps its own frame (a spark with none stands in the locked earshot circle,
  // far wider than a parcel), so this one fits inside the host's parcel
  properties: { recounting: "we sang", experienced_at: "2026-12-20T20:00:00.000Z", rooms: [`t1-${slug}`], ...(eventId ? { event: eventId } : {}) }, ...over });
const claimOf = async (id) => (await owner.query("SELECT status, data FROM claims WHERE slug = $1 ORDER BY id DESC LIMIT 1", [id])).rows[0] ?? null;

let door, canon;
async function setup() {
  if (door) return door;
  pool = new (await import("pg")).default.Pool({ connectionString: store.url("office_api") });
  owner = await store.connect("world2_owner");
  // THE JOURNAL ROAD (prod's flags, as test/spark-verb-door.test.mjs runs it): the mark lane writes the claim and rules the verdict;
  // the hold lane alone would send a leave down the git door, which rules none
  // WORLD2_CANDLE: the claim pen files a mark's claim only with the candle lit (world2-claims.mjs § candleEnabled, § claimEligible), as on prod
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1", WORLD2_CANDLE: "1" });
  __setPoolForTest(pool);
  await seedRegistry(store, REGISTRY);
  const { reloadLawSnapshot, LAW_REFRESH_SQLS } = await import("../src/law-snapshot.mjs");
  await reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  (await import("../src/world-classes.mjs")).resetClassRosterCache();
  await owner.query(`INSERT INTO windows (id,opens_at,closes_at,status,cleared_at) VALUES (299,now()-interval '2 days',now()-interval '1 day','closed',now()-interval '1 day'),
    (300,now()-interval '1 day',now()+interval '1 day','open',NULL) ON CONFLICT DO NOTHING`);
  await event(CHOSEN, HOST, HOUSE, { act: 1, sparks: [], at: new Date().toISOString(), chosen: true });
  await event(KEPT_ALL, HOST, HOUSE, { act: 2, sparks: [], at: new Date().toISOString() });
  await event(GUEST_CHOSEN, GUEST, GUEST_HOUSE, { act: 3, sparks: [], at: new Date().toISOString(), chosen: true });
  door = await import("../src/world.mjs");
  canon = door.canonForGuards();
  await standMarks(owner, [canon.byId.get(PARCEL), WELCOMING], { window: 299, keyOf: (h) => `hh:${h === NEIGHBOUR ? NEIGHBOUR_HOUSE : HOUSE}` });
  return door;
}
const leave = (payload, key = KEY) => door.leaveMarkViaOffice(process.env.WORLD_CLONE, payload, key);

test("1 · ON THE HOST'S OWN PARCEL: an edit without stamps and a keep with an empty purse leave the offer's draft a draft; a stamp lent puts it forward; other drafts there go forward as before", { skip }, async () => {
  await setup();
  const parcel = canon.byId.get(PARCEL);
  assert.equal(parcel?.kind, "parcel", "the pinned canon holds wright's parcel");
  const here = at(parcel);
  // the drafts, made as the completion makes them: unstaked, so a draft on any ground (the parcel's minimum 0 included)
  const made = await leave(spark(HOST, "offer-a", here, CHOSEN));
  assert.equal(made.put_forward, false, `a new unstaked spark is a draft: ${JSON.stringify(made)}`);
  assert.equal((await claimOf(`${HOST}/offer-a`))?.status, "draft");

  // AN EDIT, sent without stamps: on own ground the ordinary road puts an amendment forward with nothing behind it; the offer's stays
  const edited = await leave(spark(HOST, "offer-a", here, CHOSEN, { amend: true, body: "the room by the window, retold" }));
  assert.equal(edited.on_your_ground, PARCEL, "it stands on the host's own ground (minimum 0), where the ordinary road puts an edit forward at ✦0");
  assert.equal(edited.put_forward, false, `an edit of the offer's draft leaves it waiting: ${JSON.stringify(edited)}`);
  assert.equal(edited.to_publish, door.EVENT_OFFER_WAITS, "told the offer's own rule");
  assert.equal(edited.refused_the_stake, undefined, "no stake was asked, so none was refused");
  assert.equal(edited.publishing, undefined, "and never the ground's '✦0 is enough here'");
  const c1 = await claimOf(`${HOST}/offer-a`);
  assert.deepEqual([c1?.status, c1?.data?.event], ["draft", CHOSEN], "still a draft, still the event's: it stays on the host's list");

  // A KEEP WITH NO STAMP TO LEND: stamps: 1 against an empty purse lands as ✦0 (§ emptyPurseRefusalFor); the offer's draft stays a draft
  const broke = await leave(spark(HOST, "offer-a", here, CHOSEN, { amend: true, stamps: 1 }));
  assert.equal(broke.put_forward, false, `no current stamp: it stays a draft: ${JSON.stringify(broke)}`);
  assert.match(broke.stake_bounce?.defect ?? "", /nothing held/, "the purse is empty, and said so");
  assert.equal(broke.stake_bounce.hint, door.EVENT_OFFER_WAITS, "with the offer's rule, not 'on your own household's ground it goes forward'");
  assert.deepEqual([(await claimOf(`${HOST}/offer-a`))?.status], ["draft"]);

  // A KEEP THAT ASKS A STAMP is ruled forward (the preview reads no purse and moves nothing: it shows the verdict only). That the
  // keep then stands only on a stamp ACTUALLY lent is test/event-offer-keep-lends.test.mjs's (a scratch town's real ledger)
  const lent = await leave(spark(HOST, "offer-a", here, CHOSEN, { amend: true, stamps: 1, preview: true }));
  assert.equal(lent.put_forward, true, `a keep asking a stamp is ruled forward: ${JSON.stringify(lent)}`);

  // THE CONTROLS, same ground, same edit: the ordinary road is unchanged for every draft that is not the offer's
  for (const [slug, eventId, why] of [["kept-all-a", KEPT_ALL, "a keep-all completion's draft"], ["plain-a", null, "a spark naming no event"]]) {
    assert.equal((await leave(spark(HOST, slug, here, eventId))).put_forward, false, `${why}: made a draft`);
    const r = await leave(spark(HOST, slug, here, eventId, { amend: true, body: "retold" }));
    assert.equal(r.put_forward, true, `${why}: an edit on own ground goes forward with nothing behind it, as before: ${JSON.stringify(r)}`);
  }
});

test("2 · ON GROUND THAT WELCOMES IT: an edit of the offer's draft stays a draft; the same edit of a welcomed draft that is not the offer's goes forward with nothing behind it, as before", { skip }, async () => {
  await setup();
  const there = WELCOMING.at;
  assert.equal((await leave(spark(GUEST, "offer-c", there, GUEST_CHOSEN), GUEST_KEY)).put_forward, false, "made a draft");
  const edited = await leave(spark(GUEST, "offer-c", there, GUEST_CHOSEN, { amend: true, body: "retold" }), GUEST_KEY);
  assert.deepEqual(edited.ground_forecast, { standing: "home", stake_needed: 0 }, "the walk asks no stake of it there: the holder's consent map welcomes it");
  assert.equal(edited.put_forward, false, `the offer's draft stays waiting on a welcoming ground too: ${JSON.stringify(edited)}`);
  assert.equal(edited.to_publish, door.EVENT_OFFER_WAITS, "told the offer's own rule");
  assert.deepEqual([(await claimOf(`${GUEST}/offer-c`))?.status], ["draft"]);
  // the control: the same resident's plain spark on the same spot, welcomed too, edited: the walk asks nothing, so it goes forward
  assert.equal((await leave(spark(GUEST, "plain-c", there, null), GUEST_KEY)).put_forward, false);
  const carried = await leave(spark(GUEST, "plain-c", there, null, { amend: true, body: "retold", preview: true }), GUEST_KEY);
  assert.equal(carried.put_forward, true, `not the offer's: judged as before: ${JSON.stringify(carried)}`);
});

test("3 · LET GO (FIX 3): world_withdraw_mark { mark: \"<host>/<slug>\" } takes the offer's draft off the list; a leaf slug is refused", { skip }, async () => {
  await setup();
  const S = await import("../src/event-sparks.mjs");
  const parcel = canon.byId.get(PARCEL);
  await leave(spark(HOST, "offer-b", at(parcel), CHOSEN));
  const listed = async () => (await owner.query(S.EVENT_DRAFTS_SQL, [[HOST], [CHOSEN]])).rows.map((r) => r.slug);
  assert.ok((await listed()).includes(`${HOST}/offer-b`), "on the offer's list");
  const offer = S.sparksOffer({ id: CHOSEN, title: "a chosen supper", host: HOST, drafts: [`${HOST}/offer-b`] });
  assert.equal(offer.let_go, `world { do: "withdraw", args: { mark: "${HOST}/offer-b" } } — lets that draft go: it leaves your drafts and this list`);
  await assert.rejects(door.withdrawMarkViaOffice(process.env.WORLD_CLONE, { slug: "offer-b" }, KEY), (e) => e.code === 422, "the door takes no leaf slug");
  await door.withdrawMarkViaOffice(process.env.WORLD_CLONE, { mark: `${HOST}/offer-b` }, KEY);
  assert.equal((await listed()).includes(`${HOST}/offer-b`), false, "withdrawn through the door: off the list");
});

test("4 · the verdict (§ eventOfferVerdict): an offer's draft goes forward only by a stamp lent; every other verdict passes through unchanged", async () => {
  const { putForwardVerdict, eventOfferVerdict } = await import("../src/world.mjs");
  const cases = [];
  for (const staking of [true, false])
    for (const stamps of [0, 1, 2])
      for (const groundMin of [0, 1])
        for (const groundTier of ["home", "constitution", "market"]) cases.push({ staking, stamps, amending: true, escrowBehind: 0, groundMin, groundTier });
  let held = 0, lent = 0;
  for (const c of cases) {
    const v = putForwardVerdict(c);
    assert.deepEqual(eventOfferVerdict(v, { offerDraft: false, staking: c.staking, stamps: c.stamps }), v, "not the offer's: unchanged");
    const o = eventOfferVerdict(v, { offerDraft: true, staking: c.staking, stamps: c.stamps });
    // a stamp asked: the ordinary verdict, marked as the offer's keep so the door holds it to the stamp actually lent (FIX 6)
    if (c.staking && c.stamps >= 1) { assert.deepEqual(o, { ...v, event_offer: true, event_offer_keep: true }, "a stamp lent: the ordinary verdict, marked"); lent++; }
    else { assert.deepEqual([o.put_forward, o.carried_by, o.event_offer], [false, null, true], JSON.stringify(c)); held++; }
  }
  assert.ok(held > 0 && lent > 0, "both sides exercised");
});
