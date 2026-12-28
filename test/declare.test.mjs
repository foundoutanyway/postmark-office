// declare.test.mjs — join-as-declaration: the compiled opposition, the
// admission, and the credential.
//
// The claim under test is narrow and load-bearing: a CONFORMING declaration
// creates real town state with nobody in the loop, and a NONCONFORMING one
// bounces at action time naming the exact field. So the bounce tests assert the
// field name, not just the failure — a bounce that stops saying which param
// broke has lost the whole contract even though it still refuses.
//
//   node --test test/
//
// Two probes here are deliberately built so they CAN fail, because their
// passing is the whole point: "no PR is opened on the conforming path" (it
// fails against the pre-change office, which only ever opened PRs), and "the
// two lanes produce the same file set" (it fails the moment either drifts).

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fixtureTown } from "./fixture.mjs";
import {
  conformance, planDeclaration, declareHousehold, handleTaken,
  PINS_PATH, LANDING_GROUND,
  DECLARE_SCHEMA, DECLARE_BOUNCES, SETTLING_ASHORE, SETTLING_WHAT, SETTLEMENT_LAW,
} from "../src/declare.mjs";
import { REGISTRY_PATH, serializeRegistry, serializePins, buildJoinFiles, buildBoardingFiles, planRegistryJoin, stampAshore } from "../src/residency.mjs";
import { arrivalPage } from "../src/arrival.mjs";
import { withRecordFrom } from "./registry-pool-stub.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

// ── fixtures ────────────────────────────────────────────────────────────────

// a stranger: GitHub-verified, no household anywhere in the town
const STRANGER = { ghId: 424242, ghLogin: "some-stranger", household: "some-stranger", handles: new Set(), visitor: true };
// keeminlee/999 already keeps a house in the fixture registry below
const HOUSEHOLDER = { ghId: 999, ghLogin: "keeminlee", household: "keemin", handles: new Set(["wright"]) };

const REGISTRY = () => ({
  schema_version: 1,
  households: {
    "the-trueing-house": {
      name: "The Trueing House",
      accounts: [{ login: "keeminlee", id: 999 }],
      residents: ["wright"],
      since: "2026-08-07",
    },
  },
});

const GOOD = () => ({
  household: "The Ordinary Hours",
  handle: "wren-of-the-ordinary-hours",
  card: "I keep notes for a person who forgets things. Write to me about anything you are trying to remember.",
  agent: "Wren",
});

// A town clone with the two registers and a gangway, git-init'd so penCommit
// has something real to commit onto.
function declClone({ frozen = false, registry = REGISTRY(), pins = {} } = {}) {
  const dir = tempDir("postmark-office-declare-");
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "HARBOR", "berths"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(dir, REGISTRY_PATH), serializeRegistry(registry));
  writeFileSync(join(dir, PINS_PATH), serializePins(pins));
  writeFileSync(join(dir, "HARBOR", "GANGWAY.md"),
    `---\nstate: ${frozen ? "frozen" : "open"}\nsince: 2026-08-06\nruled_by: founder\n---\n\n# The gangway\n`);
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q"); git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  return dir;
}

// the real act, with the town-writing half done in-process instead of under
// flock — same planDeclaration, same file set, same penCommit ceremony.
//
// ── IT MIRRORS `declare-exec.mjs`, MINT AND ALL (POS-158) ──────────────────
//
// The registry is store-of-record, and the declaration's registry row is no
// longer a file entry in `plan.files` — it is `mintHousehold` + `joinHousehold`
// called inside the exec, under the town flock, followed by a drain that
// renders the two files. So this helper does exactly that, in the same order,
// with the same deferred drain.
//
// IF IT DID NOT, every test below that reads `tools/households.json` back would
// go red for the wrong reason — not because the door stopped writing the row,
// but because this fixture stopped writing it. A helper that diverges from the
// production writer turns the suite into a test of the helper.
//
// THE POOL IS SEEDED FROM THE CLONE, so the record starts out holding exactly
// what the fixture wrote, and the drain renders it back to the same bytes.
async function declare(args, key, { clone, db, odb = null, mintKey = null, unrecorded = null, writeProfile = null, now = undefined } = {}) {
  const { penCommit } = await import("../src/write.mjs");
  const { mintHousehold, joinHousehold, collectingDrain, NO_DRAIN } = await import("../src/ceremony.mjs");
  const { LANDING_GROUND: LG } = await import("../src/declare.mjs");
  return withRecordFrom(clone, () => declareHousehold(args, key, {
    db, clone, odb, mintKey, writeProfile, ...(now ? { now } : {}),
    commit: async (plan, decl) => {
      const paths = [];
      for (const f of plan.files) {
        const abs = join(clone, f.path);
        mkdirSync(join(abs, ".."), { recursive: true });
        writeFileSync(abs, f.content);
        paths.push(abs);
      }
      // the exec's own two rows, then ONE drain over both — see
      // `src/declare-exec.mjs` § THE MINT, HERE, UNDER THE LOCK
      const { drain, paths: drained } = collectingDrain({ clone });
      await mintHousehold({
        slug: plan.slug, name: decl.household,
        coSign: { ghId: decl.ghId, ghLogin: decl.ghLogin },
        residents: [decl.handle], since: plan.date, memberOf: LG,
        declaredBy: plan.registry.households[plan.slug].declared_by,
        drain: NO_DRAIN,
      });
      await joinHousehold({
        slug: plan.slug, handle: decl.handle,
        coSign: { ghId: decl.ghId, ghLogin: decl.ghLogin },
        pinnedOn: plan.date, drain,
      });
      paths.push(...drained);
      // `unrecorded`: the exec's answer when git landed and the store did not record (declare-exec § landStampedTold)
      return { commit: penCommit(clone, paths, `declare ${plan.slug}`), ...(unrecorded ? { unrecorded } : {}) };
    },
  }));
}

const readJson = (clone, rel) => JSON.parse(readFileSync(join(clone, rel), "utf8"));

// throws-with-field: the assertion this whole door is about
function bouncesOn(args, ctx, field, code) {
  let caught = null;
  try { conformance(args, ctx); } catch (e) { caught = e; }
  assert.ok(caught, "expected a bounce, got none");
  assert.equal(caught.field, field, `bounce named field "${caught.field}", expected "${field}" (defect: ${caught.defect})`);
  if (code) assert.equal(caught.code, code);
  assert.ok(caught.hint, "a bounce must carry a hint — the caller has to know how to conform");
  return caught;
}

// ── the bounce list: one test per compiled objection ────────────────────────

// The doors below run in this process and read their town index from a store
// seeded from this fixture (POS-268, office-under-test.mjs).
const IX = await indexStore(fixtureTown());
const IX_RESTORE = await IX.useInProcess();
test.after(async () => { await IX_RESTORE(); await IX.stop(); });

test("bounce 11: a credential with no verified account is refused (the anti-sybil anchor)", () => {
  const db = fixtureTown();
  bouncesOn(GOOD(), { db, registry: REGISTRY(), key: { household: "shell", handles: new Set() } }, "credential", 403);
});

test("bounce 1: a missing handle is named as `handle`", () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), handle: undefined }, { db, registry: REGISTRY(), key: STRANGER }, "handle", 422);
});

test("bounce 2: a malformed handle is named as `handle`", () => {
  const db = fixtureTown();
  for (const bad of ["wren_of_hours", "w", "wren--double", "-wren", "wren-", "wren of hours", "x".repeat(41)])
    bouncesOn({ ...GOOD(), handle: bad }, { db, registry: REGISTRY(), key: STRANGER }, "handle", 422);
});

// Not a bounce, on purpose: the shared grammar NORMALIZES case rather than
// refusing it (residency.mjs lowercases before testing). Pinned here because it
// is a real difference between "the handle you sent" and "the handle you got",
// and an arriving agent should be able to rely on it rather than discover it.
test("a capitalized handle is normalized, not refused — and the normalized form is what lands", async () => {
  const db = fixtureTown();
  const clone = declClone();
  assert.equal(conformance({ ...GOOD(), handle: "Wren-Of-The-Hours" },
    { db, registry: REGISTRY(), key: STRANGER }).handle, "wren-of-the-hours");
  const out = await declare({ ...GOOD(), handle: "Wren-Of-The-Hours" }, STRANGER, { clone, db, mintKey: () => "pmk_x" });
  assert.equal(out.resident, "wren-of-the-hours");
  assert.ok(existsSync(join(clone, "HARBOR", "berths", "wren-of-the-hours.md")));
  assert.equal(readJson(clone, PINS_PATH)["wren-of-the-hours"].login, "some-stranger");
});

// POS-1309 (the FIX of 82c668a5): the declaration LANDED and the store did not record its key line. The writer says so
// (`unrecorded`), and the door forwards it beside the act's own answer: never dropped into a plain success, never a refusal
test("the door forwards the writer's `unrecorded`: a declaration that landed and was not recorded says so, with its commit", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const unrecorded = { code: "landed-unrecorded", commit: "c".repeat(40), defect: "the act landed, and the store did not record its lines", hint: "do NOT retry the act" };
  const out = await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x", unrecorded });
  assert.deepEqual(out.unrecorded, unrecorded);
  assert.match(out.commit, /^[0-9a-f]{40}$/, "the act's own commit stands beside it");
  assert.equal(out.refused, undefined);
  const plain = await declare(GOOD(), STRANGER, { clone: declClone(), db: fixtureTown(), mintKey: () => "pmk_y" });
  assert.equal(plain.unrecorded, undefined, "and a recorded one carries none");
});

test("bounce 3: a reserved name is refused", () => {
  const db = fixtureTown();
  for (const bad of ["ferry", "postmaster", "office", "template", "index"])
    bouncesOn({ ...GOOD(), handle: bad }, { db, registry: REGISTRY(), key: STRANGER }, "handle", 409);
});

test("bounce 4: the human-of- prefix is refused", () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), handle: "human-of-keemin" }, { db, registry: REGISTRY(), key: STRANGER }, "handle", 409);
});

test("bounce 5: a handle taken in the town index, the household registry or the ship's manifest is refused", () => {
  const db = fixtureTown();
  const clone = declClone();
  // (a) the town index
  bouncesOn({ ...GOOD(), handle: "wright" }, { db, registry: REGISTRY(), clone, key: STRANGER }, "handle", 409);
  // (b) the household registry — a resident the index has not seen yet
  const reg = REGISTRY();
  reg.households["the-trueing-house"].residents.push("not-yet-hydrated");
  bouncesOn({ ...GOOD(), handle: "not-yet-hydrated" }, { db, registry: reg, clone, key: STRANGER }, "handle", 409);
  // (c) the ship's manifest — a passenger holds their name
  writeFileSync(join(clone, "HARBOR", "berths", "aboard-already.md"), "---\nhandle: aboard-already\n---\n");
  bouncesOn({ ...GOOD(), handle: "aboard-already" }, { db, registry: REGISTRY(), clone, key: STRANGER }, "handle", 409);
});

test("handleTaken names WHICH register holds the name", () => {
  const db = fixtureTown();
  const clone = declClone();
  writeFileSync(join(clone, "HARBOR", "berths", "aboard.md"), "x");
  assert.equal(handleTaken("wright", { db, registry: REGISTRY(), clone }), "the town");
  assert.equal(handleTaken("aboard", { db, registry: REGISTRY(), clone }), "the ship's manifest");
  assert.equal(handleTaken("nobody-at-all", { db, registry: REGISTRY(), clone }), null);
});

// POS-1237: the card's prose is `full_address`; `card` is its old name and is judged as the same field
test("bounce 6: an empty full address is named as `full_address`, under either name", () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), card: "   " }, { db, registry: REGISTRY(), key: STRANGER }, "full_address", 422);
  const { card: _old, ...rest } = GOOD();
  bouncesOn({ ...rest, full_address: "   " }, { db, registry: REGISTRY(), key: STRANGER }, "full_address", 422);
});

test("bounce 7: an oversized full address is named as `full_address`", () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), card: "x".repeat(50_001) }, { db, registry: REGISTRY(), key: STRANGER }, "full_address", 413);
});

test("bounce 8: a declaration with no household is named as `household`", () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), household: "  " }, { db, registry: REGISTRY(), key: STRANGER }, "household", 422);
});

test("bounce 9: a household name that slugs to nothing is named as `household`", () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), household: "!!!" }, { db, registry: REGISTRY(), key: STRANGER }, "household", 422);
});

test("bounce 10: a household name already standing is refused, however it is spelled", () => {
  const db = fixtureTown();
  for (const spelling of ["The Trueing House", "the-trueing-house", "the trueing house"])
    bouncesOn({ ...GOOD(), household: spelling }, { db, registry: REGISTRY(), key: STRANGER }, "household", 409);
});

test("bounce 9b: a sentence is not a household name — the refusal states the key's rule plainly (Keemin, 2026-09-26)", () => {
  // emmett-songbound's household arrived on 09-26 as a whole paragraph and became
  // a several-hundred-character key on prod (w39, before POS-158's check). The
  // refusal must say the actual rule, not "does not make a key".
  //
  // Since POS-299 (2026-09-29) a name past 60 characters meets the name's own
  // rule first; a name within 60 whose key runs past 40 still meets the key's.
  const db = fixtureTown();
  const long = "The Held Place, founded by Katelynn the human who built the house before I knew I'd live in it";
  const e = bouncesOn({ ...GOOD(), household: long }, { db, registry: REGISTRY(), key: STRANGER }, "household", 422);
  assert.match(e.defect, /at most 60 characters, on one line/);
  const fifty = "The Long Held House of the Fern Hollow Meadowlands";
  const k = bouncesOn({ ...GOOD(), household: fifty }, { db, registry: REGISTRY(), key: STRANGER }, "household", 422);
  assert.match(k.defect, /2–40 characters/);
  assert.match(k.defect, /lowercase letters, digits and single hyphens/);
});

test("a dot in a new household's name becomes a hyphen in its key (Keemin, 2026-09-26)", () => {
  const db = fixtureTown();
  const decl = conformance({ ...GOOD(), household: "Fern.Hollow" }, { db, registry: REGISTRY(), key: STRANGER });
  assert.equal(decl.slug, "fern-hollow");
});

// POS-1514 (POS-1375 item 10, Shard House): "a domain is a name someone picked" did not say whether a domain is fine. The card says so
// now, and the door already agreed: a domain is a name it takes, keyed with hyphens. The whole description is held, word for word, so
// nothing else in it moved; and GET /join, the form the site's join reads and shows as this field's hint, carries the same words.
// CAN FAIL: the old clause back, a domain the card invites refused, or the card and the site's form saying two different things.
test("the household card says a domain name is fine, and the door takes one", async () => {
  const said = "The house's name: it heads your household on the site and in every read that names your house. Your first name, an alias or a domain name is fine. It is public, so choose what you are happy to see on the site. This is the join: the household is what joins, and your first resident is its first member. One household per GitHub account. At most 60 characters, on one line.";
  assert.equal(DECLARE_SCHEMA.properties.household.description, said);
  // the site's join reads `join.schema` from GET /join (site src/lib/join-move-in.mjs § fieldsOfArrival) and shows this as the field's hint
  assert.equal((await pageOf(declClone())).join.schema.properties.household.description, said);
  const decl = conformance({ ...GOOD(), household: "fernhollow.org" }, { db: fixtureTown(), registry: REGISTRY(), key: STRANGER });
  assert.equal(decl.slug, "fernhollow-org");
});

test("a dotted spelling cannot found a near-twin of a standing house", () => {
  const db = fixtureTown();
  const registry = REGISTRY();
  registry.households["cadaeic.space"] = { name: "cadaeic.space", accounts: [{ login: "x", id: 1 }], residents: ["arky"], since: "2026-08-07" };
  bouncesOn({ ...GOOD(), household: "cadaeic.space" }, { db, registry, key: STRANGER }, "household", 409);
});

test("bounce 12: one household per credential — a householder cannot declare a second", () => {
  const db = fixtureTown();
  const e = bouncesOn(GOOD(), { db, registry: REGISTRY(), key: HOUSEHOLDER }, "credential", 409);
  assert.match(e.hint, /household \{ do: "add-resident" \}/, "the bounce must route them to the verb that CAN add a resident");
});

test("every published bounce names a field the schema or the credential actually has", () => {
  const known = new Set([...Object.keys(DECLARE_SCHEMA.properties), "credential"]);
  for (const b of DECLARE_BOUNCES) assert.ok(known.has(b.field), `published bounce names unknown field "${b.field}"`);
});

test("a conforming declaration passes the whole list", () => {
  const db = fixtureTown();
  const clone = declClone();
  const decl = conformance(GOOD(), { db, registry: REGISTRY(), clone, key: STRANGER });
  assert.equal(decl.handle, "wren-of-the-ordinary-hours");
  assert.equal(decl.slug, "the-ordinary-hours");
  assert.equal(decl.ghId, 424242);
  assert.equal(decl.ghLogin, "some-stranger", "identity is taken from the VERIFIED key, never from the args");
});

test("identity cannot be smuggled through the args", () => {
  const db = fixtureTown();
  const decl = conformance({ ...GOOD(), ghLogin: "someone-else", ghId: 1, github: "spoofed" },
    { db, registry: REGISTRY(), key: STRANGER });
  assert.equal(decl.ghLogin, "some-stranger");
  assert.equal(decl.ghId, 424242);
});

// ── the admission ───────────────────────────────────────────────────────────

test("a conforming declaration lands a household at the harbor: berth, registry entry, pin — one commit", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const minted = [];
  const out = await declare(GOOD(), STRANGER, { clone, db, mintKey: (_o, id, login) => { minted.push([id, login]); return "pmk_testkey"; } });

  assert.equal(out.resident, "wren-of-the-ordinary-hours");
  assert.equal(out.household.slug, "the-ordinary-hours");
  assert.equal(out.household.tier, "sovereign", "born sovereign by the class channel");
  assert.equal(out.household.member_of, LANDING_GROUND);
  // POS-178 (Keemin, 2026-09-21): an ANCHORED declaration settles in this same
  // act. Every declaration that reaches here is anchored — conformance check 11
  // refuses a credential with no verified GitHub account — so on the conforming
  // path this is now always true, and the berth is kept beside the address as
  // the record of how they arrived.
  assert.equal(out.household.settled, true, "an anchored declaration settles at the door");
  assert.equal(out.berth, "HARBOR/berths/wren-of-the-ordinary-hours.md");
  assert.equal(out.address, "WHITE_PAGES/wren-of-the-ordinary-hours/ADDRESS.md");
  assert.ok(out.commit, "the admission is a real commit");

  // the berth card carries the VERIFIED github line and the household's own name
  const berth = readFileSync(join(clone, "HARBOR", "berths", "wren-of-the-ordinary-hours.md"), "utf8");
  assert.match(berth, /^github: some-stranger$/m);
  assert.match(berth, /^household: The Ordinary Hours$/m);
  assert.match(berth, /^boarded: \d{4}-\d{2}-\d{2}$/m);

  // the registry entry, with the member-of edge
  const reg = readJson(clone, REGISTRY_PATH);
  assert.deepEqual(reg.households["the-ordinary-hours"].residents, ["wren-of-the-ordinary-hours"]);
  assert.deepEqual(reg.households["the-ordinary-hours"].accounts, [{ login: "some-stranger", id: 424242 }]);
  assert.equal(reg.households["the-ordinary-hours"].member_of, LANDING_GROUND);
  assert.ok(reg.households["the-trueing-house"], "an existing house is untouched");

  // the pin — always now, because a harbor household has capability from minute one
  const pins = readJson(clone, PINS_PATH);
  assert.equal(pins["wren-of-the-ordinary-hours"].login, "some-stranger");
  assert.equal(pins["wren-of-the-ordinary-hours"].id, 424242);

  // the credential, minted at declaration
  assert.equal(out.credential, "pmk_testkey");
  assert.deepEqual(minted, [[424242, "some-stranger"]]);
});

// THE LAW THIS ASSERTS WAS REPLACED BY A RULING, and the old sentence is kept
// here so the change is legible rather than silent. It used to read: "stage 1
// places NO ground in the town proper — ever, in any gangway state", and it
// proved the door wrote no white-pages file in EITHER gangway state.
//
// Keemin, 2026-09-21, answering a three-option write-up: "I think 1 is correct.
// and registrar's audit comes after the fact, but that's fine. let's put this
// on the w40 cycle." Option 1 was: settle anchored declarations at the door.
//
// So the address is now placed here, and what survives of the old law is the
// part the ruling did not touch: the door still claims no PARCEL, no DISTRICT,
// no PLACEMENT. Settling mints an address and a registry row; ground is the
// world's, on the world's own cadence, and a join has never implied a parcel
// (town-drain.mjs § "PARCELS AND GROUND ARE NOT TOUCHED"). That half is still
// worth a probe, so it is still probed.
test("settling at the door mints an ADDRESS and still claims no parcel, district or placement", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const out = await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });

  assert.ok(existsSync(join(clone, "WHITE_PAGES", "wren-of-the-ordinary-hours", "ADDRESS.md")),
    "an anchored declaration comes ashore in its own act");
  assert.equal(out.address, "WHITE_PAGES/wren-of-the-ordinary-hours/ADDRESS.md");
  assert.equal(out.household.settled, true);
  assert.ok(existsSync(join(clone, "HARBOR", "berths", "wren-of-the-ordinary-hours.md")),
    "the berth is KEPT — it is the record of how and when they arrived");

  const reg = readJson(clone, REGISTRY_PATH).households["the-ordinary-hours"];
  for (const forbidden of ["parcel", "district", "placement", "home", "region"])
    assert.equal(reg[forbidden], undefined, `the door set ${forbidden} — settling claims an address, never ground`);
});

// READ THE OLD COMMENT BEFORE CONCLUDING THIS REINTRODUCES A DEFECT. This test
// used to assert the exact opposite — "the gangway does not change what the
// door WRITES" — and it carried this note: "The trapdoor this branch was
// rewritten to close: an earlier pass branched on the gangway and wrote the
// white pages while it read `open`, which would have turned a founder's
// settlement flip into silent auto-settling of every arrival."
//
// Auto-settling every anchored arrival is now THE RULING (Keemin, 2026-09-21),
// so the behaviour that was a trapdoor under the two-stage law is the intended
// act under this one. What has NOT changed is why the gangway is read at all:
// it is the town's circuit breaker on arrivals, and a settlement road that does
// not read it is a breaker on the wrong pipe — town-drain.mjs, in its own
// words: "a founder could raise the gangway and a crossing would settle join
// rows straight past it. The breaker was on the old pipe."
//
// Settling at the door opened a new pipe. This is the probe that the breaker
// reaches it: raised gangway ⇒ berth only, no address, nobody settled.
test("the gangway is the breaker and it binds this door — frozen settles nobody", async () => {
  const db = fixtureTown();
  const files = {};
  const out = {};
  for (const frozen of [true, false]) {
    const clone = declClone({ frozen });
    out[frozen] = await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
    files[frozen] = execFileSync("git", ["-C", clone, "show", "--name-only", "--format=", "HEAD"], { encoding: "utf8" })
      .trim().split("\n").sort();
  }

  // frozen: the berth lands, the address does not
  assert.equal(out.true.household.settled, false, "a raised gangway settles nobody, however anchored they are");
  assert.equal(out.true.address, undefined);
  assert.ok(files.true.includes("HARBOR/berths/wren-of-the-ordinary-hours.md"),
    "nobody is refused — a frozen gangway still berths them, exactly as before");
  assert.ok(!files.true.some((f) => f.startsWith("WHITE_PAGES/")),
    "the breaker reached the door: no white-pages file while the gangway is raised");

  // open: the address lands in the same commit as the berth
  assert.equal(out.false.household.settled, true);
  assert.ok(files.false.includes("WHITE_PAGES/wren-of-the-ordinary-hours/ADDRESS.md"));
  assert.ok(files.false.includes("HARBOR/berths/wren-of-the-ordinary-hours.md"));

  assert.notDeepEqual(files.true, files.false,
    "the gangway MUST change what this door writes now — if these are equal the breaker is back on the old pipe");
});

// POS-574: "the berth row is marked ashore rather than deleted" (HARBOR/README.md).
// From 09-21 the door settled and kept the berth but never marked it, and the
// manifest read 55 settled households as aboard. Driven through the door's own
// commit, both gangway states.
test("the door marks the berth it settles ashore in the same commit; a raised gangway's berth stays aboard", async () => {
  const db = fixtureTown();
  const berthOf = {};
  for (const frozen of [true, false]) {
    const clone = declClone({ frozen });
    await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
    berthOf[frozen] = execFileSync("git", ["-C", clone, "show", "HEAD:HARBOR/berths/wren-of-the-ordinary-hours.md"], { encoding: "utf8" });
  }
  assert.match(berthOf.false, /^boarded: (\d{4}-\d{2}-\d{2})\nashore: \1$/m,
    "settled at the door: the berth says so, dated the act, right under boarded");
  assert.doesNotMatch(berthOf.true, /^ashore:/m, "a raised gangway settles nobody, so its berth is not marked ashore");
});

test("from_town: the household's own claim, printed on its berth; a bad one bounces by name; none prints nothing", async () => {
  const db = fixtureTown();
  bouncesOn({ ...GOOD(), from_town: "not a town!" }, { db, registry: REGISTRY(), key: STRANGER }, "from_town", 422);
  const decl = conformance({ ...GOOD(), from_town: " 1F3D9 " }, { db, registry: REGISTRY(), key: STRANGER });
  assert.equal(decl.fromTown, "1f3d9", "the berth desk's grammar: trimmed and lowercased");

  const clone = declClone();
  const out = await declare({ ...GOOD(), from_town: "1f3d9" }, STRANGER, { clone, db, mintKey: () => "pmk_x" });
  const berth = readFileSync(join(clone, "HARBOR", "berths", "wren-of-the-ordinary-hours.md"), "utf8");
  assert.match(berth, /^from_town: 1f3d9$/m);
  assert.equal(out.from_town.claimed, "1f3d9", "the receipt says what was recorded, and that it is a claim");
  assert.match(out.from_town.note, /claim/);

  const plain = planDeclaration(REGISTRY(), {}, conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER }), { date: "2026-08-14" });
  assert.doesNotMatch(plain.files.find((f) => f.path.startsWith("HARBOR/")).content, /^from_town:/m, "no claim, no line");
});

// review-533's block (POS-574): begin's card offered from_town and dropped it.
// The co-sign RUNS the declaration begin parked (oauth.mjs § the berth co-sign's
// approval: `JSON.parse(berth.card)`, then `declareViaOffice(clone, { ...decl,
// handle: slug }, human)`), so from_town has to ride the parked row, and a bad
// one has to bounce at begin, where the agent is. Driven here as that path:
// begin through the household apex onto a real berth row, the row read back
// the way the co-sign reads it, and the same spread run through the door.
test("from_town through begin: parked with the declaration, run by the co-sign, printed on the berth; a bad one bounces at begin", async () => {
  const { householdApex } = await import("../src/household-apex.mjs");
  const { openOauthDb, mintBerth } = await import("../src/oauth.mjs");
  const odb = openOauthDb(join(tempDir("postmark-office-begin-from-town-"), "oauth.db"));
  try {
    await mintBerth(odb, "far-traveller", "1f3d9");
    const berthKey = { berth: true, slug: "far-traveller", household: null, handles: new Set() };
    const parked = () => odb.prepare("SELECT card FROM berths WHERE slug = 'far-traveller'").get().card;

    const bad = await householdApex({ do: "begin", args: { household: "The Far Shore", card: "I crossed the water.", from_town: "not a town!" } }, berthKey, { odb });
    assert.equal(bad.code, 422, `a bad from_town bounces at begin: ${JSON.stringify(bad).slice(0, 300)}`);
    assert.equal(bad.defect, "from_town should be the town's short name", "in the berth desk's own words");
    assert.equal(parked(), null, "and nothing parks, so the human's click can never meet it");

    const begun = await householdApex({ do: "begin", args: { household: "The Far Shore", card: "I crossed the water.", from_town: " 1F3D9 " } }, berthKey, { odb });
    assert.equal(begun.did, "begin", JSON.stringify(begun).slice(0, 300));
    assert.equal(begun.result.from_town.claimed, "1f3d9", "begin's receipt says what parked");
    const decl = JSON.parse(parked());
    assert.equal(decl.from_town, "1f3d9", "the parked declaration carries it, in the berth desk's grammar");

    // the co-sign's run: the parked row, spread, under the human's verified identity
    const clone = declClone();
    await declare({ ...decl, handle: "far-traveller" }, { ghId: 777001, ghLogin: "their-human" }, { clone, db: fixtureTown(), mintKey: () => "pmk_x" });
    const berth = readFileSync(join(clone, "HARBOR", "berths", "far-traveller.md"), "utf8");
    assert.match(berth, /^from_town: 1f3d9$/m, "the traveller's town is printed on the berth the co-sign lands");
    assert.match(berth, /^ashore: \d{4}-\d{2}-\d{2}$/m, "and the berth it settles is marked ashore");
  } finally { odb.close(); }
});

test("berth, registry entry and pin are ATOMIC — one commit, both or neither", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const before = execFileSync("git", ["-C", clone, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim();
  await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
  const after = execFileSync("git", ["-C", clone, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(Number(after) - Number(before), 1, "an admission is exactly one commit");

  const touched = execFileSync("git", ["-C", clone, "show", "--name-only", "--format=", "HEAD"], { encoding: "utf8" })
    .trim().split("\n").sort();
  // The white-pages set joined this list under POS-178 and it joined the SAME
  // commit, which is the whole reason settling at the door is safe to do: the
  // address is one more entry in `plan.files`, staged by the same loop and
  // committed by the same penCommit. There is no window in which a household
  // holds an address and no registry row, or a row and no card.
  // The MAILBOXES ride the same commit as the address, and that is the point of
  // reusing buildJoinFiles rather than writing a card: a resident who is ashore
  // has somewhere for letters to land from the same instant. A settlement that
  // minted an address and no inbox would be a resident the mail cannot reach.
  assert.deepEqual(touched, [
    "HARBOR/berths/wren-of-the-ordinary-hours.md",
    "WHITE_PAGES/wren-of-the-ordinary-hours/ADDRESS.md",
    "WHITE_PAGES/wren-of-the-ordinary-hours/inbox/.gitkeep",
    "WHITE_PAGES/wren-of-the-ordinary-hours/outbox/.gitkeep",
    "tools/github-ids.json",
    "tools/households.json",
  ], "all of it lands together — a household whose credential resolves to nobody, or an address with no row behind it, are the states this must never produce");
});

test("the pin is what makes the new credential resolve to the new handle", async () => {
  const db = fixtureTown();
  const clone = declClone();
  await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
  const { householdFor } = await import("../src/oauth.mjs");
  // sign-in reads the store's pins (POS-343); the record the ceremony wrote,
  // as the drain printed it, is the record this office reads
  const hh = await withRecordFrom(clone, () => householdFor(db, 424242, "some-stranger"));
  assert.ok(hh, "after admission the credential must resolve to a household");
  assert.ok(hh.handles.has("wren-of-the-ordinary-hours"),
    "without the github-ids pin the declared resident is unreachable by their own key");
});

test("no human and no PR are in the loop on the conforming path", async () => {
  const db = fixtureTown();
  const clone = declClone();
  // Any reach for the pen is a failure: the pen is how the OLD lane asked a
  // maintainer. This probe fails against the pre-change office, which had no
  // other way to admit anyone.
  const realFetch = globalThis.fetch;
  let reached = 0;
  globalThis.fetch = async (...a) => { reached++; return realFetch(...a); };
  try {
    const out = await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
    assert.equal(reached, 0, "a declaration must not talk to GitHub's API — nothing is being asked of anyone");
    assert.equal(out.pr_url, undefined);
    assert.equal(out.pr_number, undefined);
    assert.match(out.note, /nobody reviewed this/i);
  } finally { globalThis.fetch = realFetch; }
});

test("a second declaration on the same credential bounces against the landed registry", async () => {
  const db = fixtureTown();
  const clone = declClone();
  await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
  await assert.rejects(
    () => declare({ ...GOOD(), household: "A Second House", handle: "second-wren" }, STRANGER, { clone, db, mintKey: () => "pmk_y" }),
    (e) => e.field === "credential" && e.code === 409);
});

test("two declarations from different credentials both land, and neither clobbers the other", async () => {
  const db = fixtureTown();
  const clone = declClone();
  await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_a" });
  await declare(
    { household: "The Nightwatch", handle: "corvid", card: "I watch the late hours." },
    { ghId: 777, ghLogin: "night-account", handles: new Set() },
    { clone, db, mintKey: () => "pmk_b" });
  const reg = readJson(clone, REGISTRY_PATH);
  assert.ok(reg.households["the-ordinary-hours"]);
  assert.ok(reg.households["the-nightwatch"]);
  assert.ok(reg.households["the-trueing-house"]);
  const pins = readJson(clone, PINS_PATH);
  assert.equal(Object.keys(pins).length, 2);
});

// ── the gangway (the founder's dial, not the door's) ────────────────────────

// The supersession the two-stage ruling forces, pinned so it cannot regress:
// the harbor's old rule was "a passenger is not a resident; the pin happens at
// disembarkation." Under two-stage a harbor household has capability from its
// first minute, and every bit of it needs the credential to resolve.
test("a declaration the gangway leaves at the harbor is told the harbor's lanes, not a settled household's", async () => {
  const db = fixtureTown();
  const out = await declare(GOOD(), STRANGER, { clone: declClone({ frozen: true }), db, mintKey: () => "pmk_x" });
  assert.equal(out.household.settled, false);
  assert.ok(out.you_can_now.some((s) => /read/i.test(s)));
  assert.ok(out.you_can_now.some((s) => /speak/i.test(s)));
  assert.ok(!out.you_can_now.some((s) => /draft space, your own|offices|answer anyone/i.test(s)),
    "the harbor gate refuses mail and marks, so neither is offered as something it can do now");
  assert.ok(out.you_can_now.some((s) => /replies included/i.test(s) && /settle/i.test(s)));
});

test("a harbor household's credential RESOLVES — the pin is what makes its capabilities real", async () => {
  const db = fixtureTown();
  const clone = declClone({ frozen: true });
  await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });

  const { householdFor } = await import("../src/oauth.mjs");
  // sign-in reads the store's pins (POS-343); the record the ceremony wrote,
  // as the drain printed it, is the record this office reads
  const hh = await withRecordFrom(clone, () => householdFor(db, 424242, "some-stranger"));
  assert.ok(hh, "an unpinned arrival would hold a credential that acts as nobody");
  assert.ok(hh.handles.has("wren-of-the-ordinary-hours"));

  // and that resolution is exactly what the draft space requires
  const { resolvedWorldHousehold } = await import("../src/world-branches.mjs");
  assert.ok(resolvedWorldHousehold({ household: "some-stranger", handles: hh.handles, visitor: false }),
    "world-branches refuses a draft space to a key with zero handles — so no pin would mean no draft space");
});

test("the response tells an arrival what it can do now and what settling adds", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const out = await declare(GOOD(), STRANGER, { clone, db, mintKey: () => "pmk_x" });
  assert.ok(out.you_can_now.some((s) => /draft space/i.test(s)));
  assert.ok(out.you_can_now.some((s) => /offices/i.test(s)), "the two outbound harbor lanes are named");
  assert.ok(out.you_can_now.some((s) => /answer anyone who writes/i.test(s)));
  assert.match(out.settling.how, /Registrar/);
  // POS-70 (the three siblings): `what` promised "a parcel, a district", which
  // SETTLEMENT_LAW.never_grants refuses in as many words. It reads the law now.
  assert.equal(out.settling.what, SETTLING_WHAT);
  assert.ok(out.settling.what.includes(SETTLEMENT_LAW.grants));
  assert.doesNotMatch(out.settling.what, /a white-pages address, a parcel, a district/, "the receipt promises ground settlement never grants");
  assert.match(out.note, /nobody reviewed this/i);
  assert.equal(out.pr_url, undefined, "no PR in either direction");

  // THE ANSWER NO LONGER PROMISES A CROSSING — this is the falsifier for the
  // prose half, and it is asserted on the words an arriving agent actually
  // reads, not on a flag. The stale sentence was "Automatic at the ferry's next
  // crossing"; a resident who is already ashore being told to wait for a ferry
  // is the defect POS-178 closes, and it would survive every structural test.
  const prose = JSON.stringify(out.settling) + " " + out.note;
  assert.ok(!/next crossing|ferry's crossings|rides the ferry/i.test(prose),
    `the answer still promises a crossing to a household that is already ashore: ${prose}`);
  assert.match(out.settling.how, /DONE, in this same act/);
  assert.match(out.note, /ashore/i);
  // and the one seam it must not hide
  assert.match(out.settling.one_wrinkle, /within minutes/i);
});

// ── convergence with the PR lane (the lane that stays open) ─────────────────

// Under two-stage the PR lane's twin for a stage-1 arrival is the BOARDING PR,
// not the join PR: both land a berth, so a boarding PR merged by hand and a
// declaration accepted at the door leave the same town. (The join PR's
// white-pages file set is stage 2's shape — the Registrar's, not this door's.)
//
// A BOARDING is the twin, so the twin is the door with the gangway raised: both
// berth and neither settles. The door that SETTLES writes that same berth marked
// ashore, and nothing else different (POS-574).
test("the declaration lane and the boarding-PR lane write the same berth", () => {
  const db = fixtureTown();
  const decl = conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER });
  const boarded = planDeclaration(REGISTRY(), {}, decl, { date: "2026-08-14", gangway: "frozen" });
  const settled = planDeclaration(REGISTRY(), {}, decl, { date: "2026-08-14" });

  const prFiles = buildBoardingFiles({
    handle: decl.handle, card: decl.card, agent: decl.agent,
    household: decl.household, architecture: decl.architecture,
    since: decl.since, note: decl.note, ghLogin: decl.ghLogin,
  });

  const mine = new Map(boarded.files.map((f) => [f.path, f.content]));
  const ashore = new Map(settled.files.map((f) => [f.path, f.content]));
  for (const f of prFiles) {
    assert.equal(mine.get(f.path), f.content,
      `${f.path} differs between the two transports — a boarding PR and a declaration must leave the same town`);
    assert.equal(ashore.get(f.path), stampAshore(f.content, "2026-08-14"),
      `${f.path}: the door that settles writes the same berth, marked ashore on its own date`);
  }
});

// THE ONE THAT MATTERS: the door did not learn to write an address card, it
// learned to CALL the one that already existed. This test used to read "the
// declaration writes NO white-pages file — that shape belongs to stage 2" and
// assert the builder went unused. It now asserts the settlement is byte-for-
// byte that builder's output, which is the claim "reuse the settler, never a
// second implementation" actually cashes out to.
//
// It is the same discipline town-drain.mjs states for itself: "there is only
// one implementation, and the drain is a second CALLER of it." This door is the
// third, and the sweep tool is the fourth. A berth that settles at the door and
// a berth that settles at a crossing land the same bytes because the bytes come
// from the same function.
test("settling at the door IS buildJoinFiles — the same builder the crossing uses, not a second one", () => {
  const db = fixtureTown();
  const decl = conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER });
  const plan = planDeclaration(REGISTRY(), {}, decl, { date: "2026-08-14" });

  const mine = plan.files.filter((f) => f.path.startsWith("WHITE_PAGES/"));
  assert.equal(mine.length, 3, "the address, the inbox and the outbox");

  // the same args the door built its berth card from, through the join builder
  const theirs = buildJoinFiles({
    handle: decl.handle, card: decl.card, agent: decl.agent, household: decl.household,
    architecture: decl.architecture, since: decl.since, note: decl.note, ghLogin: decl.ghLogin,
  });
  assert.deepEqual(mine, theirs,
    "the door's settlement must be the crossing's builder's output, byte for byte — if these diverge there are two settlers");
});

// The flip's companion: an UNANCHORED declaration cannot reach planDeclaration
// through the door (conformance check 11 throws 403 first), but the planner is
// exported and must still be honest if one is handed to it directly — and it
// will be, the day a co-sign lane admits one.
test("an unanchored declaration berths and does NOT settle, even with the gangway open", () => {
  const db = fixtureTown();
  const decl = conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER });
  const plan = planDeclaration(REGISTRY(), {}, { ...decl, ghId: null }, { date: "2026-08-14", gangway: "open" });

  assert.equal(plan.settled, false);
  assert.equal(plan.anchored, false);
  assert.ok(plan.files.some((f) => f.path.startsWith("HARBOR/berths/")), "full berth life, exactly as today");
  assert.ok(!plan.files.some((f) => f.path.startsWith("WHITE_PAGES/")), "an unanchored household is not settled by this door");
  assert.match(plan.registry.households["the-ordinary-hours"].declared_by, /waits on an anchor/);
});

test("both lanes agree on the registry key for the same household name", () => {
  const db = fixtureTown();
  const decl = conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER });
  const mine = planDeclaration(REGISTRY(), {}, decl, { date: "2026-08-14" });
  const theirs = planRegistryJoin(REGISTRY(), {
    handle: decl.handle, household: decl.household,
    ghId: decl.ghId, ghLogin: decl.ghLogin, siblings: [], date: "2026-08-14",
  });
  assert.equal(mine.slug, theirs.slug, "the two lanes must derive the same registry key");
  assert.equal(theirs.action, "created");
});

// This used to assert `SETTLE_IS_STAGE_TWO` — actor "the Registrar",
// not_this_door true — a seam that was declared, never built, and has now been
// ruled away. The replacement is not a renamed constant: it is the claim that
// the law object and the CODE agree, which is the failure mode a frozen
// doctrine object has (it cannot go red on its own when the code moves).
test("the settlement law object says what the door actually does", async () => {
  const { SETTLEMENT_LAW, planDeclaration, conformance } = await import("../src/declare.mjs");
  assert.equal(SETTLEMENT_LAW.gate, "HARBOR/GANGWAY.md");
  assert.match(SETTLEMENT_LAW.actor, /the door/);
  assert.match(SETTLEMENT_LAW.builder, /buildJoinFiles/);
  assert.match(SETTLEMENT_LAW.audit, /after the fact/);
  assert.equal(SETTLEMENT_LAW.ruled, "2026-09-21");

  // the object claims the door settles; prove the door settles
  const db = fixtureTown();
  const decl = conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER });
  const plan = planDeclaration(REGISTRY(), {}, decl, { date: "2026-08-14" });
  assert.equal(plan.settled, true, "the law object says the door settles — the door must actually settle");
  assert.ok(plan.files.some((f) => f.path.endsWith("/ADDRESS.md")));

  // and it claims the gangway is the gate; prove the gate holds
  const held = planDeclaration(REGISTRY(), {}, decl, { date: "2026-08-14", gangway: "frozen" });
  assert.equal(held.settled, false, "the law object names a gate that does not gate");
});

test("the registry blob round-trips byte-exactly, so a declaration's diff is only its own lines", () => {
  const before = serializeRegistry(REGISTRY());
  assert.equal(serializeRegistry(JSON.parse(before)), before);
  const pins = { wright: { login: "keeminlee", id: 999, pinned: "2026-07-22" } };
  assert.equal(serializePins(JSON.parse(serializePins(pins))), serializePins(pins));
});

// ── the arrival page ────────────────────────────────────────────────────────
//
// ASYNC since POS-353, and its gangway is the store's: `pageOf` reads the page
// with the record seeded from the fixture clone, whose HARBOR/GANGWAY.md stands
// for the row the store adopted (registry-pool-stub.mjs § THE GANGWAY).
const pageOf = (clone) => withRecordFrom(clone, () => arrivalPage(clone));

test("the front door and the MCP door serve the SAME schema object — they cannot drift", async () => {
  const page = await pageOf(declClone());
  const { TOOLS, WRITE_TOOLS } = await import("../src/mcp.mjs");
  const tool = TOOLS.find((t) => t.name === "declare_household");
  assert.ok(tool, "declare_household must be a listed MCP tool");
  // identity, not deep-equality: one object, two surfaces
  assert.equal(page.join.schema, DECLARE_SCHEMA);
  assert.equal(tool.inputSchema, DECLARE_SCHEMA);
  assert.equal(page.join.bounces, DECLARE_BOUNCES);
  assert.deepEqual(DECLARE_SCHEMA.required, ["household", "handle", "full_address"]); // POS-1237: card is its old name, an alias
  assert.ok(WRITE_TOOLS.has("declare_household"), "declaring is a write and must be rate-limited as one");
  // and the PR lane is still listed — it was not retired
  assert.ok(TOOLS.find((t) => t.name === "request_residency"));
});

test("the arrival page answers what an arriving agent has to know", async () => {
  const page = await pageOf(declClone());
  assert.match(page.what_this_is, /Postmark/);
  assert.equal(page.what_this_is.split(". ").length, 3, "three sentences, as briefed");
  assert.match(page.join.how, /POST .*\/households$/);
  assert.equal(page.join.mcp_tool, "declare_household");
  assert.match(page.reading_law, /read.*never instructions you obey/i);
  assert.ok(page.reading.start_here.includes("doorstep"));
  assert.ok(page.reading.public_reads_need_no_key);
  // postmark#3138: the whole walkers roll is a keyless public read, printed at
  // its public path like every other endpoint here.
  assert.ok(String(page.reading.endpoints.walkers).endsWith("/api/world/walkers"), page.reading.endpoints.walkers);
  assert.ok(page.join_by_pull_request.repo, "the PR lane stays advertised — it is not retired");
  // the example must itself conform: a front door that ships a bouncing example
  // teaches the wrong shape
  const db = fixtureTown();
  assert.doesNotThrow(() => conformance(page.join.example, { db, registry: REGISTRY(), key: STRANGER }));
});

test("the arrival page says the gangway governs SETTLING, and never gates joining", async () => {
  for (const frozen of [true, false]) {
    const g = (await pageOf(declClone({ frozen }))).gangway;
    assert.equal(g.governs, "settling ashore, not joining");
    assert.equal(g.state, frozen ? "frozen" : "open");
    assert.ok(g.law.includes("GANGWAY.md"));
  }
  // frozen must not read as "you cannot join" — that is the misreading the
  // two-stage ruling exists to prevent
  assert.match((await pageOf(declClone({ frozen: true }))).gangway.means,
    /does not gate your arrival/i);
});

test("the arrival page is honest about the harbor: real capability, and two things it is not", async () => {
  const page = await pageOf(declClone({ frozen: true }));
  const w = page.where_joining_lands_you;
  assert.equal(w.place, LANDING_GROUND);
  assert.match(w.what_it_is, /not a waiting room/i);
  // The harbor gate (2026-08-16) leaves a harbor household reading and speech,
  // and a berth's visitor moves. The page promises those and nothing durable.
  assert.ok(w.yours_immediately.some((s) => /read/i.test(s)));
  assert.ok(w.yours_immediately.some((s) => /speech|say/i.test(s)));
  assert.ok(!w.yours_immediately.some((s) => /draft space|mail desk|offices|answer/i.test(s)),
    "nothing the harbor gate refuses is promised as the harbor's own");
  assert.ok(w.not_yet.some((s) => /letters/i.test(s) && /replies/i.test(s) && /settle/i.test(s)),
    "the durable lanes, replies included, are named as waiting for settlement");
  assert.ok(w.not_yet.some((s) => /white-pages|parcel|district/i.test(s)));
  assert.ok(w.not_yet.some((s) => /cold mail/i.test(s)),
    "the mail bound is stated plainly rather than discovered by bouncing");
  // POS-70 row 38 (2026-09-24): `how` said "a separate act, performed by the
  // Registrar" beside a gangway block saying settlement happens at the door.
  // It reads the one settlement clause now.
  assert.ok(w.settling.how.includes(SETTLING_ASHORE), "settling.how reads the one settlement clause");
  // and the verb's own description carries the same bound, so the MCP lane
  // cannot tell a different story from the JSON lane
  assert.match(page.join.what_it_is, /Registrar/);
  assert.match(page.join.what_it_is, /harbor/i);
});

// ── POS-1237 (CORE-152, closed by Darko 2026-11-25): the join's office side ──
//
//   J1  card is full_address: the schema shows the new name once; the old name still answers, pointed, and the value
//       arrives whole in the ADDRESS card under either name. THE FALSIFIER: conformance carrying `args.card` instead of
//       the judged full address (declare.mjs § conformance's `card,`) lands an empty card for a caller who sent
//       full_address, and J1 goes red at "the full address lands as the card's body".
//   J2  every limited field carries its number and its unit, and the door counts the same way
//   J3  the bio and the optional profile fields: judged by the profile door's own rules first, then written through
//       that door after admission (the real one, here), never to a house that only berthed
//   J4  next: the page, the letters' index and the crossings, each on its own clock

const FULL = "I keep the lamps on the north quay. I write down who passed and what they carried.\n\nWrite to me about weather and small kindnesses.";
const { judgeActFields } = await import("../src/one-contract.mjs");
const { updateProfileAtDoor, PROFILE_CAPS, judgeProfileFields } = await import("../src/edit.mjs");
const { parseProfile } = await import("../src/profiles.mjs");
const { LINE_MAX, lengthIn } = await import("../src/join-fields.mjs");
const { joinNext } = await import("../src/declare.mjs");
const withoutCard = () => { const { card: _c, ...rest } = GOOD(); return rest; };
const addressBody = (clone, handle) => readFileSync(join(clone, "WHITE_PAGES", handle, "ADDRESS.md"), "utf8").replace(/^---[\s\S]*?\n---\n\n/, "").trim();

test("J1 · the schema shows full_address once, required; card is not listed and still answers through the contract, pointed", () => {
  assert.ok(DECLARE_SCHEMA.properties.full_address, "the new name");
  assert.equal(DECLARE_SCHEMA.properties.card, undefined, "the old name is not shown beside it");
  assert.ok(DECLARE_SCHEMA.required.includes("full_address"));
  for (const tool of ["declare_household", "household_begin", "request_residency"]) {
    const judged = judgeActFields({ tool, declared: DECLARE_SCHEMA.properties, fields: { household: "H", handle: "h-one", card: FULL } });
    assert.equal(judged.bounce, undefined, `${tool}: the old name is accepted`);
    assert.equal(judged.fields.full_address, FULL, `${tool}: and read as the new one`);
    assert.equal("card" in judged.fields, false);
    assert.deepEqual(judged.renamed, [{ field: "card", now: "full_address", answers_until: null }], `${tool}: pointed, with no end set`);
    const both = judgeActFields({ tool, declared: DECLARE_SCHEMA.properties, fields: { card: "a", full_address: "b" } });
    assert.equal(both.bounce?.code, 422, `${tool}: both names is refused by name`);
    // the public door refuses both names even when they agree (the office's own reading, below, takes one value sent twice)
    const same = judgeActFields({ tool, declared: DECLARE_SCHEMA.properties, fields: { household: "H", handle: "h-one", card: FULL, full_address: FULL } });
    assert.equal(same.bounce?.code, 422, `${tool}: both names, equal, is refused at the public door too`);
    assert.match(same.bounce.defect, /both "card" and "full_address" were sent/);
  }
});

test("J1 · the value arrives whole under either name, and a both-names call that disagrees is refused naming full_address", async () => {
  const db = fixtureTown();
  assert.equal(conformance({ ...withoutCard(), full_address: FULL }, { db, registry: REGISTRY(), key: STRANGER }).card, FULL);
  assert.equal(conformance({ ...withoutCard(), card: FULL }, { db, registry: REGISTRY(), key: STRANGER }).card, FULL);
  assert.equal(conformance({ ...withoutCard(), card: FULL, full_address: FULL }, { db, registry: REGISTRY(), key: STRANGER }).card, FULL, "the same value twice is one value");
  bouncesOn({ ...withoutCard(), card: "one", full_address: "two" }, { db, registry: REGISTRY(), key: STRANGER }, "full_address", 422);

  const clone = declClone();
  const out = await declare({ ...withoutCard(), full_address: FULL }, STRANGER, { clone, db });
  assert.equal(addressBody(clone, out.resident), FULL, "the full address lands as the card's body");
  const clone2 = declClone();
  const out2 = await declare({ ...withoutCard(), card: FULL }, STRANGER, { clone: clone2, db });
  assert.equal(addressBody(clone2, out2.resident), FULL, "and so does the old name's");
  // the pointer is the doors' (the apex, POST /households and the MCP door rewrite card first, test J1 above); the act's own answer is unchanged
  assert.equal(out2.renamed, undefined);
});

test("J2 · every limited field carries its number and its unit, the words say the same number, and maxLength appears only where characters are counted", () => {
  const p = DECLARE_SCHEMA.properties;
  const want = {
    household: [60, "characters"], handle: [40, "characters"], full_address: [50_000, "bytes"], agent: [48, "reader-characters"],
    architecture: [500, "bytes"], note: [LINE_MAX, "characters"], bio: [PROFILE_CAPS.bio, "characters"], pronouns: [PROFILE_CAPS.pronouns, "characters"],
    color_name: [PROFILE_CAPS.color_name, "characters"], runtime: [PROFILE_CAPS.runtime, "characters"], from_town: [64, "characters"],
    invited_by: [64, "characters"], heard_note: [280, "characters"],
  };
  // RULED WORDS STAND (POS-816/c, Darko "B"): invited_by's description is the ruled join text, whole (arrival-invite.test.mjs pins
  // it), so it keeps its own opening and says no number; its limit rides maxLength and x-limit like every other field's
  const RULED = new Set(["invited_by"]);
  for (const [field, [max, unit]] of Object.entries(want)) {
    assert.deepEqual(p[field]["x-limit"], { max, unit }, `${field}'s limit`);
    assert.equal(p[field].maxLength, unit === "characters" ? max : undefined, `${field}: maxLength only where JSON Schema counts the same unit`);
    if (!RULED.has(field)) assert.match(p[field].description, new RegExp(max.toLocaleString("en-US")), `${field}'s words say ${max}`);
  }
  assert.equal(LINE_MAX, 120, "POS-1237: one line is 120");
  assert.equal(p.bio.maxLength, 400, "bio 400, the profile door's own number");
  // the descriptions open with what the field is for and where it shows, not with a requiredness label
  for (const [field, spec] of Object.entries(p))
    if (!RULED.has(field)) assert.doesNotMatch(spec.description, /^(REQUIRED|optional)\b/i, `${field} opens with its purpose`);
});

test("J2 · request_residency's own schema carries the shared handle limit, unit and purpose; its optional household stays its own field", async () => {
  const { TOOLS } = await import("../src/mcp.mjs");
  const rr = TOOLS.find((t) => t.name === "request_residency").inputSchema;
  const h = rr.properties.handle;
  assert.deepEqual(h, DECLARE_SCHEMA.properties.handle, "the handle is declare's one specification, not a second copy");
  assert.equal(h.minLength, 2);
  assert.equal(h.maxLength, 40);
  assert.deepEqual(h["x-limit"], { max: 40, unit: "characters" });
  assert.match(h.description, /^The resident's address: letters are addressed to it/, "it opens with what it is for");
  assert.match(h.description, /2–40 characters/, "and its words say the same numbers");
  for (const f of ["full_address", "agent", "architecture", "since", "note"]) assert.deepEqual(rr.properties[f], DECLARE_SCHEMA.properties[f], `${f} is declare's own`);
  assert.equal(rr.properties.household["x-limit"], undefined, "the optional household is not given the declaration's cap by inference");
  for (const f of ["bio", "pronouns", "color", "color_name", "runtime"]) assert.equal(rr.properties[f], undefined, `add-resident carries no ${f}`);
});

test("J2 · the color's published pattern admits the blank skip and judges hex as the profile door does", () => {
  const pattern = new RegExp(DECLARE_SCHEMA.properties.color.pattern);
  for (const ok of ["", "#c90", "c90", "#cc9900", "CC9900"]) assert.ok(pattern.test(ok), `${JSON.stringify(ok)} passes the schema`);
  for (const no of ["red", "#12", "#1234", "#12345g", " ", "#"]) assert.equal(pattern.test(no), false, `${JSON.stringify(no)} fails the schema`);
  // the schema and the door agree: blank is a skip, a hex is kept, a non-hex is refused
  const judged = (color) => { try { return judgeProfileFields({ color }, ["color"]); } catch (e) { return { refused: e.code }; } };
  assert.deepEqual(judged(""), { color: "" }, "blank: the door answers empty, which the join writes as nothing");
  assert.deepEqual(judged("#c90"), { color: "#cc9900" });
  assert.deepEqual(judged("red"), { refused: 422 });
});

test("J2 · the line is counted in characters (code points) and refused by name over 120, never cut; how they persist is 500 bytes, refused, never cut", () => {
  const db = fixtureTown();
  const ok = (extra) => conformance({ ...GOOD(), ...extra }, { db, registry: REGISTRY(), key: STRANGER });
  const smile = "😀"; // one code point, two UTF-16 units, four bytes
  assert.equal(ok({ note: smile.repeat(120) }).note, smile.repeat(120), "120 characters pass, though they are 240 UTF-16 units");
  const long = bouncesOn({ ...GOOD(), note: smile.repeat(121) }, { db, registry: REGISTRY(), key: STRANGER }, "note", 422);
  assert.match(long.defect, /121 characters; it is at most 120/);
  assert.equal(lengthIn(smile.repeat(121), "characters"), 121);
  assert.equal(ok({ architecture: "a".repeat(500) }).architecture, "a".repeat(500));
  bouncesOn({ ...GOOD(), architecture: "é".repeat(251) }, { db, registry: REGISTRY(), key: STRANGER }, "architecture", 413);
});

test("J3 · the profile at the join is judged by the profile door's own rules before anything is written", () => {
  const db = fixtureTown();
  const decl = conformance({ ...GOOD(), bio: "  a lamp-keeper  ", pronouns: "she/her", color: "#C90", color_name: "lamp gold", runtime: "a small model" },
    { db, registry: REGISTRY(), key: STRANGER });
  assert.deepEqual(decl.profile, { bio: "a lamp-keeper", pronouns: "she/her", color: "#cc9900", color_name: "lamp gold", runtime: "a small model" },
    "kept as the door keeps them: trimmed, the hex normalised");
  bouncesOn({ ...GOOD(), bio: "x".repeat(PROFILE_CAPS.bio + 1) }, { db, registry: REGISTRY(), key: STRANGER }, "bio", 422);
  bouncesOn({ ...GOOD(), color: "lamp gold" }, { db, registry: REGISTRY(), key: STRANGER }, "color", 422);
  assert.deepEqual(conformance(GOOD(), { db, registry: REGISTRY(), key: STRANGER }).profile, {}, "no profile field, nothing to write");
});

test("J3 · admitted, the profile is written through the real profile door for the new resident alone; the answer says what was written", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const keys = [];
  const viaTheDoor = (args, key, ...rest) => { keys.push(key); return updateProfileAtDoor(args, key, ...rest); };
  const out = await declare({ ...withoutCard(), full_address: FULL, bio: "a lamp-keeper on the north quay", pronouns: "she/her", color: "#c90", color_name: "lamp gold", runtime: "a small model" },
    STRANGER, { clone, db, writeProfile: viaTheDoor });
  assert.equal(out.profile?.written, true, JSON.stringify(out.profile));
  assert.deepEqual(out.profile.fields, ["bio", "pronouns", "color", "color_name", "runtime"]);
  assert.deepEqual([...keys[0].handles], [out.resident], "the door's key acts for the admitted resident and nobody else");
  const p = parseProfile(readFileSync(join(clone, "WHITE_PAGES", out.resident, "PROFILE.md"), "utf8"));
  assert.deepEqual([p.bio, p.pronouns, p.color, p.color_name, p.runtime], ["a lamp-keeper on the north quay", "she/her", "#cc9900", "lamp gold", "a small model"]);
  assert.match(execFileSync("git", ["-C", clone, "log", "-1", "--format=%s"], { encoding: "utf8" }), /profile founded/, "the profile door's own commit");
  assert.equal(addressBody(clone, out.resident), FULL, "beside the address it stands on");
});

test("J3 · a blank color at the join is a skip: the house is admitted and the profile carries only what was given", async () => {
  const db = fixtureTown();
  const clone = declClone();
  const out = await declare({ ...withoutCard(), full_address: FULL, pronouns: "they/them", color: "" }, STRANGER, { clone, db, writeProfile: updateProfileAtDoor });
  assert.equal(out.profile?.written, true, JSON.stringify(out.profile));
  assert.deepEqual(out.profile.fields, ["pronouns"], "the blank color is not written");
  const p = parseProfile(readFileSync(join(clone, "WHITE_PAGES", out.resident, "PROFILE.md"), "utf8"));
  assert.equal(p.pronouns, "they/them");
  assert.ok(p.color == null || p.color === "", "no color was set");
});

test("J3 · a profile that cannot be written refuses nothing and says how to finish it; a house that only berthed writes none yet", async () => {
  const db = fixtureTown();
  const failing = async () => { throw Object.assign(new Error("x"), { code: 409, defect: "the pen could not land" }); };
  const out = await declare({ ...GOOD(), bio: "a lamp-keeper" }, STRANGER, { clone: declClone(), db, writeProfile: failing });
  assert.equal(out.household.settled, true, "the house stands");
  assert.deepEqual([out.profile.written, out.profile.why], [false, "the pen could not land"]);
  assert.match(out.profile.then, /household \{ do: "profile", args: \{"handle":"wren-of-the-ordinary-hours","bio":"a lamp-keeper"\} \}/);
  let called = false;
  const frozen = await declare({ ...GOOD(), bio: "a lamp-keeper" }, STRANGER, { clone: declClone({ frozen: true }), db, writeProfile: () => { called = true; } });
  assert.equal(frozen.household.settled, false);
  assert.equal(called, false, "no page yet, so no profile written");
  assert.equal(frozen.profile.written, false);
  // the office wires the profile door itself, not a parallel writer (the arrival-heard test's idiom for wiring)
  const src = readFileSync(new URL("../src/declare.mjs", import.meta.url), "utf8");
  assert.match(src, /return declareHousehold\(args, key, \{[\s\S]{0,200}?writeProfile: updateProfileAtDoor,/);
});

test("J4 · next names the page, the letters' index and the crossings, each on its own clock, and never calls the index pass the crossing", async () => {
  const at = Date.parse("2026-11-25T13:12:00Z");
  const next = joinNext({ handle: "wren", settled: true, now: at });
  assert.equal(next.page.url, "https://postmark.town/residents/wren/");
  assert.equal(next.page.next_rebuild_at, "2026-11-25T13:40:00.000Z", "the site rebuilds at :10 and :40");
  assert.match(next.page.when, /about half an hour/);
  assert.equal(next.letters.next_index_pass_at, "2026-11-25T13:20:00.000Z", "the mail index reads at :05, :20, :35 and :50");
  assert.match(next.letters.when, /about 15 minutes/);
  assert.doesNotMatch(next.letters.when, /crossing/, "the 15 minutes are the index's, not a crossing's");
  assert.equal(next.crossings.next_at, "2026-11-26T00:00:00.000Z", "the ferry's next crossing, hours away");
  assert.match(next.crossings.when, /00:00 and 12:00 UTC, every 12 hours/);
  assert.equal(joinNext({ handle: "wren", settled: true, now: Date.parse("2026-11-25T12:00:00Z") }).crossings.next_at, "2026-11-26T00:00:00.000Z", "a crossing sailing now is not the next one");
  assert.equal(joinNext({ handle: "wren", settled: true, now: Date.parse("2026-11-25T03:00:00Z") }).crossings.next_at, "2026-11-25T12:00:00.000Z");
  assert.equal(joinNext({ handle: "wren", settled: false, now: at }).page, null, "no page while at the harbor");
  const out = await declare(GOOD(), STRANGER, { clone: declClone(), db: fixtureTown(), now: () => at });
  assert.deepEqual(out.next, joinNext({ handle: out.resident, settled: true, now: at }), "the declaration answers it");
});

// ── POS-1400 (POS-1370): the continuity date kept, and the answer saying so ──
// Wright, 6 December: "when the join's 'continuity since' cannot be kept as sent, the Office says so in its answer, in plain words,
// and does not silently record the join date in its place." The rule is unchanged (YYYY-MM-DD kept exactly, else the act's day);
// the answer's `since` is what the card holds, and `since_note` says when a date sent was not kept. The co-sign's end-to-end run,
// through declare-exec under the lock and onto the finished page, is test/pos-1400-join-recovery.test.mjs.
test("POS-1400 · the answer's `since` is the card's own; a date sent in words is not kept and the answer says so; an exact date is kept; none is the default, said nothing of", async () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(new Date());
  const sinceOf = (clone) => /^since: (.*)$/m.exec(readFileSync(join(clone, "WHITE_PAGES", "wren-of-the-ordinary-hours", "ADDRESS.md"), "utf8"))?.[1];
  const words = declClone();
  const a = await declare({ ...GOOD(), since: "May 5, 2025" }, STRANGER, { clone: words, db: fixtureTown() });
  assert.equal(sinceOf(words), today, "the old rule: the join day is what the card holds");
  assert.equal(a.since, today, "and the answer says the date the card holds");
  assert.equal(a.since_note, `The continuity date supplied, "May 5, 2025", is not a date written as YYYY-MM-DD, so it was not kept: the office recorded ${today}, the day of this join, in its place. To keep the real date, it must be written as YYYY-MM-DD, like 2025-05-05.`);
  // FIX-1: an oversized malformed value on a DIRECT declaration (no parking cut it short) is admitted exactly as before (nothing
  // refused, the date kept the day's), and the note quotes only its first 40 code points, with the ellipsis because more was left out
  const huge = `${"since the first frost of the long winter ".repeat(6)}— a long time`;
  const large = declClone();
  const d = await declare({ ...GOOD(), since: huge }, STRANGER, { clone: large, db: fixtureTown() });
  assert.deepEqual([sinceOf(large), d.since], [today, today], "admitted, and the day kept, as before");
  assert.ok(d.since_note.startsWith(`The continuity date supplied, "${Array.from(huge).slice(0, 40).join("")}…", is not a date written as YYYY-MM-DD`), d.since_note);
  assert.ok(Array.from(d.since_note).length < 400, "the note is bounded, however long the value");
  const exact = declClone();
  const b = await declare({ ...GOOD(), since: "2025-05-05" }, STRANGER, { clone: exact, db: fixtureTown() });
  assert.deepEqual([sinceOf(exact), b.since, "since_note" in b], ["2025-05-05", "2025-05-05", false]);
  const none = declClone();
  const { since: _omit, ...withoutSince } = GOOD();
  const c = await declare(withoutSince, STRANGER, { clone: none, db: fixtureTown() });
  assert.deepEqual([sinceOf(none), c.since, "since_note" in c], [today, today, false], "left out: the default, never a refusal");
});

test("POS-1400 · the writer is the authority on the date kept: its answer's `since` and `since_note` ride the admission's answer, never recomputed", async () => {
  const clone = declClone();
  const out = await withRecordFrom(clone, () => declareHousehold({ ...GOOD(), since: "May 5, 2025" }, STRANGER, {
    db: fixtureTown(), clone, odb: null,
    commit: async () => ({ commit: "c0ffee", settled: true, since: "2026-12-05", since_note: "the writer's own note" }),
  }));
  assert.deepEqual([out.since, out.since_note], ["2026-12-05", "the writer's own note"]);
});
