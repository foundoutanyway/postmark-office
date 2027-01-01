// pos-1629-sealed-ground-welcomes.test.mjs — the printed tree's welcome relation reaches the World's fold (POS-1629; World POS-1628).
//
// S232 printed market where the settlement held home: the office folds a ground holder's spoken welcome and rule 3's seed onto its own
// fold's input (POS-1316), and the printed World's fold never had them. The printout now writes WORLD/ground-welcomes.json before the
// World's fold (world2/tools/settlement-printout.mjs § writeSealedGroundWelcomes): ONLY THE THING AND THE GROUND (Darko, POS-1629/b), the
// COMPLETE EFFECTIVE RELATION of the printed tree after the office's own merge (the contract agreed on POS-1629), and the fold binds it to
// that working tree as its frame (`marks-fold.mjs --printout-frame`, World 90775005).
//
// What runs here is real: the seal-time bridge (§ sealedWelcomeLines: world-settlement.mjs § wordsAtSeal over a real store, the cleared
// fold of the seal's sources, ground-welcome.mjs § groundWelcomes → § consentLines), the merge (§ withWelcomes) onto the printed tree's
// loader records, the World's encoder and loader from the office's pinned closure (src/world-pins/, POS-1078 /c), and the World's fold
// CLI from that same closure, run in the printed tree as the printout runs it. The worlds and words are invented
// (test/helpers/settlement-seed.mjs: ann's plot, bo's shed on it); the two fixtures are the World's own, unchanged.
//
//   node --test test/pos-1629-sealed-ground-welcomes.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { settlementRig, MARKS, WORLD, LAW_SHA } from "./helpers/settlement-seed.mjs";
import { sealedWelcomeLines, writeSealedGroundWelcomes, welcomeLinesForPrint, effectiveWelcomePairs, PrintoutRefusal } from "../world2/tools/settlement-printout.mjs";
import { resetSettlementCaches } from "../src/world-settlement.mjs";
import { WORLD_PIN_ROOT } from "../src/world-tool.mjs";

const store = await startStore({ db: "pos1629_sealed_ground_welcomes" });
after(() => store.stop());
const skip = store.skip ?? false;
const { owner, asOffice, seed, speak } = settlementRig(store);
const ownerQ = (sql, args) => owner((c) => c.query(sql, args));

const pinned = async (name) => import(pathToFileURL(join(WORLD_PIN_ROOT, "tools", name)).href);
const { loadMarks } = await pinned("marks-fold.mjs");
const { loadGroundWelcomes, GROUND_WELCOMES_REL } = await pinned("ground-welcomes.mjs");

// THE WORLD'S RETURNED FIXTURES (World 90775005's encoder made them: ground-welcomes.fixture.json and ground-welcomes.empty.fixture.json,
// handed to POS-1629 at /var/tmp/rivet-POS-1629-w53/), byte for byte
const FIXTURE = '[\n {"thing":"bird/a-loaf","ground":"neth/the-yard"},\n {"thing":"wren/a-bench","ground":"neth/the-yard"},\n {"thing":"sol/the-bottle","ground":"sol/the-tray"}\n]\n';
const EMPTY_FIXTURE = "[]\n";

// A crate of bo's on ann's plot, with no stamp behind it: the zero-escrow thing a seal can take (Bevel, POS-1628)
const CRATE = { slug: "bo/crate", kind: "sited", owner: "bo", body: "A crate.", geometry: { at: { x: 12, y: 12 }, extent: { w: 2, h: 2 } }, parent: null, data: { date: "2026-10-01T00:00:02Z", tier: "market" } };
const S11_MARKS = [MARKS.plot, MARKS.bench, MARKS.yard, MARKS.shed, MARKS.name, CRATE];
const WELCOMES_ON = { counted: true, cutover: "S10", settlement_inferred: 11, how: "row", welcomes: true };
// the households the seal's fold reads (no register: the printed roster at law_sha, law_projection 'roster'), invented
const HOUSES = { ann: "hh:ann", bo: "hh:bo", cy: "hh:cy" };
const roster = async (c) => { for (const [h, hh] of Object.entries(HOUSES)) await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'roster', 'WORLD/households.json', $2, $3)", [LAW_SHA, h, JSON.stringify({ household: hh })]); };
const header = (id = 2) => asOffice(async (p) => (await p.query("SELECT * FROM world_snapshots WHERE id = $1", [id])).rows[0]);
const linesOf = async (S) => { resetSettlementCaches(); return asOffice((p) => sealedWelcomeLines((sql, args) => p.query(sql, args), S, { world: WORLD })); };
const plain = (lines) => Object.fromEntries([...lines].map(([g, w]) => [g, { ...w }]));

// THE PRINTED TREE: the marks the printout wrote, as the World's tree loader reads them (records, not a fold's published marks); a mark's
// authored `consent` map is a frontmatter field, as on the World
const rec = (m) => [m.slug, `---\nkind: ${m.kind}\nby: ${m.owner}\n${m.data.owned_by ? `owned_by: ${m.data.owned_by}\n` : ""}date: ${m.data.date}\nat: { x: ${m.geometry.at.x}, y: ${m.geometry.at.y} }\nextent: { w: ${m.geometry.extent.w}, h: ${m.geometry.extent.h} }\n${m.consent ? `consent: ${JSON.stringify(m.consent)}\n` : ""}---\n\n${m.body}\n`];
function printedTree(marks, { households = {} } = {}) {
  const world = tempDir("pos1629-world-");
  for (const [slug, text] of marks.map(rec)) {
    const dir = join(world, "WORLD", "marks", slug.split("/")[1]);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "mark.md"), text);
  }
  writeFileSync(join(world, "WORLD", "households.json"), JSON.stringify({ households }));
  return world;
}
const SEAL = (n = 11) => ({ sealed_settlement: n, id: String(n - 9), digest: `sha256:${"a".repeat(64)}` });
const carrierOf = (world) => readFileSync(join(world, GROUND_WELCOMES_REL), "utf8");
const pairsOf = (world) => loadGroundWelcomes(join(world, GROUND_WELCOMES_REL)).map((p) => ({ ...p }));

// THE WORLD'S FOLD, AS THE PRINTOUT RUNS IT: the pinned CLI in the printed tree (a git work tree), `--stakes` and `--printout-frame`
// (§ printSettlement's spawn). → `{ status, stderr, tier(id) }`.
function foldCli(world) {
  if (!existsSync(join(world, "tools"))) {
    cpSync(join(WORLD_PIN_ROOT, "tools"), join(world, "tools"), { recursive: true });
    execFileSync("git", ["init", "-q", world], { stdio: "ignore" });
    writeFileSync(join(world, ".git", "printout-stakes.json"), "[]\n");
  }
  rmSync(join(world, "WORLD", "world-state.json"), { force: true });
  const r = spawnSync(process.execPath, [join(world, "tools", "marks-fold.mjs"), "--stakes", join(world, ".git", "printout-stakes.json"), "--printout-frame"],
    { cwd: world, encoding: "utf8", maxBuffer: 1 << 26 });
  const state = r.status === 0 ? JSON.parse(readFileSync(join(world, "WORLD", "world-state.json"), "utf8")) : null;
  return { status: r.status, stderr: r.stderr, tier: (id) => state?.marks.find((m) => m.id === id)?.tier };
}
/** The fold's tier for `id` with `pairs` in the carrier's place (an effective pair removed): the falsifier, run in place and undone. */
const tierWithout = (world, id, pairs) => {
  const was = carrierOf(world);
  writeFileSync(join(world, GROUND_WELCOMES_REL), `${JSON.stringify(pairs)}\n`);
  try { return foldCli(world).tier(id); } finally { writeFileSync(join(world, GROUND_WELCOMES_REL), was); }
};

// ann welcomes bo's shed on her plot, and says neutral on bo's crate there, both before S11's seal; S11 holds the crate (taken)
const SEALED_WORDS = [{ actor: "ann", on: "bo/shed", stance: "welcomed" }, { actor: "ann", on: "bo/crate", stance: "neutral" }];
const sealWith = (o = {}) => seed({ sealWords: SEALED_WORDS, s11Marks: S11_MARKS, s11Stances: WELCOMES_ON, before: roster, ...o });
const PRINTED = [MARKS.plot, MARKS.bench, MARKS.yard, MARKS.shed];             // S11's printed tree: the crate it took is not in it
const CRATE_TAKEN = new Map([["bo/crate", { slug: "bo/crate", held: "town-return", mark: "bo/crate" }]]);
const withConsent = (m, consent) => ({ ...m, consent });

test("THE WORLD'S FIXTURES, FROM THE REAL WRITER: an authored welcome, a spoken line and a seed line make the positive fixture's bytes; no welcome makes the empty one's", async () => {
  const at = (x, y, w = 4) => ({ at: { x, y }, extent: { w, h: w } });
  const m = (slug, kind, owner, g, data = {}) => ({ slug, kind, owner, body: slug, geometry: g, parent: null, data: { date: "2026-09-01T00:00:00Z", ...data } });
  // neth's yard welcomes bird's loaf by its own authored map (no word touched it); wren's bench is welcomed there by a spoken line; sol's
  // bottle, given to dom, is welcomed on sol's tray by rule 3's seed line
  const marks = [withConsent(m("neth/the-yard", "parcel", "neth", at(0, 0, 40)), { "bird/a-loaf": "welcomed" }), m("bird/a-loaf", "sited", "bird", at(5, 5)),
    m("wren/a-bench", "sited", "wren", at(10, 10)), m("sol/the-tray", "sited", "sol", at(200, 200)), m("sol/the-bottle", "sited", "sol", at(200, 200, 0.4), { owned_by: "dom" })];
  const world = printedTree(marks);
  const lines = new Map([["neth/the-yard", { "wren/a-bench": "welcomed" }], ["sol/the-tray", { "sol/the-bottle": "welcomed" }]]);
  const out = await writeSealedGroundWelcomes(world, SEAL(), { lines, applies: true, held: new Map() });
  assert.equal(carrierOf(world), FIXTURE, "the writer's bytes are the World's positive fixture");
  assert.deepEqual(out, { path: GROUND_WELCOMES_REL, pairs: 3, lines: 2, omitted: [], applies: true });
  const bare = printedTree(marks.map(({ consent, ...rest }) => rest));
  await writeSealedGroundWelcomes(bare, SEAL(), { lines: new Map(), applies: true, held: new Map() });
  assert.equal(carrierOf(bare), EMPTY_FIXTURE, "no welcome in the tree is the World's empty fixture, written");
  for (const [name, bytes] of [["ground-welcomes.fixture.json", FIXTURE], ["ground-welcomes.empty.fixture.json", EMPTY_FIXTURE]]) {
    const returned = join("/var/tmp/rivet-POS-1629-w53", name);
    if (existsSync(returned)) assert.equal(readFileSync(returned, "utf8"), bytes, `${name} is still the fixture the World returned`);
  }
});

test("THE SEAL'S SPOKEN WELCOME REACHES THE FOLD: the real bridge's line makes the pair, the fresh fold binds it and prints bo's shed home; the pair removed, market", { skip }, async () => {
  await sealWith();
  const got = await linesOf(await header());
  assert.equal(got.applies, true);
  assert.deepEqual(plain(got.lines), { "ann/plot": { "bo/shed": "welcomed", "bo/crate": null } }, "the office's own lines, off S11's cleared fold with S11's words");
  const world = printedTree(PRINTED, { households: HOUSES });
  const out = await writeSealedGroundWelcomes(world, SEAL(), { ...got, held: CRATE_TAKEN });
  // THE CARRIER, before any fold: the thing and the ground, nothing else
  assert.equal(carrierOf(world), '[\n {"thing":"bo/shed","ground":"ann/plot"}\n]\n');
  // THE FRESH FOLD READS IT AS ITS OWN FRAME
  const fresh = foldCli(world);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.match(fresh.stderr, /of the fresh printout, this working tree: 1 welcome\(s\) bound, 0 authored welcome\(s\) resolved away, 0 not bound/);
  assert.equal(fresh.tier("bo/shed"), "home", "the settlement held home, and the printed World now agrees");
  assert.equal(tierWithout(world, "bo/shed", []), "market", "the pair removed: the World prints market, as S232 did");
  // THE ABSENCE S DECIDED: the crate's neutral line is left out, named with the seal's own decision, and nothing comes back
  assert.deepEqual(out, { path: GROUND_WELCOMES_REL, pairs: 1, lines: 1, omitted: [{ ground: "ann/plot", thing: "bo/crate", word: null, absent: [{ id: "bo/crate", source: "seal", held: "town-return" }] }], applies: true });
  assert.equal(loadMarks(join(world, "WORLD", "marks")).some((m) => m.id === "bo/crate"), false, "no record is resurrected");
});

test("PRESENT-EMPTY IS NOT ABSENT: the fresh fold refuses a tree with no relation, rather than read an older one; `[]` folds", { skip }, async () => {
  await sealWith();
  const world = printedTree(PRINTED, { households: HOUSES });
  await writeSealedGroundWelcomes(world, SEAL(), { ...(await linesOf(await header())), held: CRATE_TAKEN });
  rmSync(join(world, GROUND_WELCOMES_REL));
  const absent = foldCli(world);
  assert.equal(absent.status, 1);
  assert.match(absent.stderr, /REFUSING TO FOLD — --printout-frame: this tree carries no WORLD\/ground-welcomes\.json/);
  writeFileSync(join(world, GROUND_WELCOMES_REL), EMPTY_FIXTURE);
  const empty = foldCli(world);
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(empty.tier("bo/shed"), "market", "an empty relation is a relation: no welcome in the frame");
});

// ── RULE 3'S SEED, PROVED IN THE RECORD (POS-1316 → POS-1628): no word from the ground's holder, the welcome is the gift's ─────────────
// dom takes sol's bottle and sets it down on sol's tray; sol answers that set-down "welcomed", which gives dom the bottle (rule 4) and, the
// tray being the giving household's ground, welcomes it there (rule 3). Everything is the real read: the hold acts and the owner's word in
// the store with the households their rows recorded, the bottle's one locked claim, S10's World KEPT under its digest (the settlement in
// force at the word, sealed after the set-down) standing the bottle on the tray, and S11 sealing the gift. Invented throughout.
const box2 = (g) => `((${g.at.x - g.extent.w / 2},${g.at.y - g.extent.h / 2}),(${g.at.x + g.extent.w / 2},${g.at.y + g.extent.h / 2}))`;
const GIFT = {
  plot: { slug: "sol/plot", kind: "parcel", owner: "sol", body: "Sol's plot.", geometry: { at: { x: 100, y: 100 }, extent: { w: 25, h: 25 } }, parent: null, data: { date: "2026-09-01T00:00:00Z", tier: "market" } },
  tray: { slug: "sol/tray", kind: "sited", owner: "sol", body: "A welcome tray.", geometry: { at: { x: 100, y: 100 }, extent: { w: 4, h: 4 } }, parent: null, data: { date: "2026-09-02T00:00:00Z", tier: "market" } },
  bottle: { slug: "sol/bottle", kind: "sited", owner: "sol", body: "A bottle.", geometry: { at: { x: 100, y: 100 }, extent: { w: 0.4, h: 0.4 } }, parent: null, data: { date: "2026-09-03T00:00:00Z", tier: "market", owned_by: "dom" } },
};
const GIFT_HOUSES = { sol: "hh:sols-house", dom: "hh:doms-house" };
let giftClaim = null;
async function sealTheGift() {
  const before = async (c) => {
    for (const [h, hh] of Object.entries(GIFT_HOUSES)) await c.query("INSERT INTO law_projection (law_sha, kind, path, key, data) VALUES ($1, 'roster', 'WORLD/households.json', $2, $3)", [LAW_SHA, h, JSON.stringify({ household: hh })]);
    const b = GIFT.bottle;
    giftClaim = String((await c.query(
      `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, submitted_at, decided_at)
       VALUES (500, 'sited', 'sol', 'hh:sols-house', 'locked', $1, $2, $3::box, 0, $4, $5, '2026-09-20T00:00:00Z', '2026-09-21T00:00:00Z') RETURNING id`,
      [b.body, JSON.stringify({ slug: b.slug, ...b.geometry }), box2(b.geometry), JSON.stringify({ by: "sol", date: b.data.date }), b.slug])).rows[0].id);
    const act = async (at, actor, cls, action, payload, household) => (await c.query(
      "INSERT INTO acts (at, actor, action, object, class, payload, household) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [at, actor, action, b.slug, cls, JSON.stringify(payload), household])).rows[0].id;
    await act("2026-10-01T10:00:00Z", "dom", "holding", "take", { thing: b.slug, holder: "dom", previous_holder: null }, "hh:doms-house");
    const drop = await act("2026-10-01T12:00:00Z", "dom", "holding", "drop", { thing: b.slug, holder: null, previous: "dom" }, "hh:doms-house");
    await act("2026-10-02T12:00:00Z", "sol", "stance", "declare-stance-on", { stance: "welcomed", by: "sol", answers: "set-down", act: { act_id: String(drop), by: "dom" } }, "hh:sols-house");
  };
  // sealWords: none spoken, but S11 is sealed through the stance acts there are (the gift's word)
  const { s10 } = await seed({ sealWords: [], s11Marks: [GIFT.plot, GIFT.tray, GIFT.bottle], s11Stances: WELCOMES_ON, before });
  // S10's World, kept under its digest, as the page keeps it: the bottle stands on sol's sovereign tray, on sol's plot
  const kept = { marks: [
    { id: "sol/plot", kind: "parcel", by: "sol", declared_household: "hh:sols-house", sovereign: true },
    { id: "sol/tray", kind: "sited", by: "sol", declared_household: "hh:sols-house", sovereign: true, placementParent: "sol/plot" },
    { id: "sol/bottle", kind: "sited", by: "sol", declared_household: "hh:sols-house", placementParent: "sol/tray" }] };
  await ownerQ("INSERT INTO world_snapshot_folds (digest, state) VALUES ($1, $2)", [s10, JSON.stringify(kept)]);
}

test("RULE 3'S SEED, END TO END: a proved gift on the giver's tray, with no word from the ground, is the pair { bottle, tray } and nothing about how; the fresh fold prints the bottle home; the pair removed, market", { skip }, async () => {
  await sealTheGift();
  const got = await linesOf(await header());
  assert.equal(got.applies, true);
  assert.equal(got.welcomes.spoken.size, 0, "no ground word was spoken: the welcome is the gift's alone");
  assert.deepEqual([...got.welcomes.seeds.keys()], ["sol/bottle"], "the real resolveTransfers proved one seed");
  assert.equal(got.welcomes.seeds.get("sol/bottle").ground, "sol/tray", "on the ground the kept World stood the bottle on");
  assert.equal(got.versions.get("sol/bottle")?.current?.id != null && String(got.versions.get("sol/bottle").current.id), giftClaim, "the seal's own version of the bottle");
  assert.deepEqual(plain(got.lines), { "sol/tray": { "sol/bottle": "welcomed" } }, "consentLines puts the seed's welcome on the tray it names");
  const world = printedTree([GIFT.plot, GIFT.tray, GIFT.bottle], { households: GIFT_HOUSES });
  const out = await writeSealedGroundWelcomes(world, SEAL(), { ...got, held: new Map() });
  assert.deepEqual([out.pairs, out.lines, out.omitted], [1, 1, []]);
  assert.equal(carrierOf(world), '[\n {"thing":"sol/bottle","ground":"sol/tray"}\n]\n', "the thing and the ground: no seed, no word, no claim, no household");
  const fresh = foldCli(world);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.tier("sol/bottle"), "home", "the gift's welcome reaches the printed World");
  assert.equal(tierWithout(world, "sol/bottle", []), "market", "the pair removed: market, as S232 printed the bottle");
});

test("AN AUTHORED WELCOME NO WORD TOUCHED IS A PAIR: the relation is complete, whether S recorded welcomes or not", { skip }, async () => {
  // the plot's own map welcomes the shed, and S11 has no word on it
  const authored = [withConsent(MARKS.plot, { "bo/shed": "welcomed" }), MARKS.bench, MARKS.yard, MARKS.shed];
  await sealWith({ sealWords: [] });
  const quiet = await linesOf(await header());
  assert.equal(quiet.lines.size, 0, "S11 resolved no line");
  const world = printedTree(authored, { households: HOUSES });
  await writeSealedGroundWelcomes(world, SEAL(), { ...quiet, held: new Map() });
  assert.deepEqual(pairsOf(world), [{ thing: "bo/shed", ground: "ann/plot" }]);
  const fresh = foldCli(world);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.tier("bo/shed"), "home");
  assert.equal(tierWithout(world, "bo/shed", []), "market", "the authored pair removed, the World resolves the welcome away: so it must be listed");
  // a seal sealed before it recorded welcomes (POS-1316 C): no lines, and the tree's authored welcome is still its relation
  await sealWith({ s11Stances: { ...WELCOMES_ON, welcomes: undefined } });
  const legacy = await linesOf(await header());
  assert.equal(legacy.applies, false);
  const old = printedTree(authored, { households: HOUSES });
  await writeSealedGroundWelcomes(old, SEAL(), { ...legacy, held: new Map() });
  assert.deepEqual(pairsOf(old), [{ thing: "bo/shed", ground: "ann/plot" }], "never [] over an authored welcome");
});

test("NEUTRAL REMOVES AN AUTHORED WELCOME: S's sealed neutral leaves the pair out, and the fresh fold resolves the authored welcome away", { skip }, async () => {
  await sealWith({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "neutral" }] });
  const got = await linesOf(await header());
  assert.deepEqual(plain(got.lines), { "ann/plot": { "bo/shed": null } });
  const world = printedTree([withConsent(MARKS.plot, { "bo/shed": "welcomed" }), MARKS.bench, MARKS.yard, MARKS.shed], { households: HOUSES });
  await writeSealedGroundWelcomes(world, SEAL(), { ...got, held: new Map() });
  assert.equal(carrierOf(world), EMPTY_FIXTURE);
  const fresh = foldCli(world);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.match(fresh.stderr, /0 welcome\(s\) bound, 1 authored welcome\(s\) resolved away/);
  assert.equal(fresh.tier("bo/shed"), "market");
  assert.match(readFileSync(join(world, "WORLD", "marks", "plot", "mark.md"), "utf8"), /consent: \{"bo\/shed":"welcomed"\}/, "no authored record is rewritten");
});

test("OPPOSITION STAYS: a spoken welcome on a thing the ground's own map opposes is no pair, and the shed is not home", { skip }, async () => {
  await sealWith({ sealWords: [{ actor: "ann", on: "bo/shed", stance: "welcomed" }] });
  const got = await linesOf(await header());
  assert.deepEqual(plain(got.lines), { "ann/plot": { "bo/shed": "welcomed" } });
  const world = printedTree([withConsent(MARKS.plot, { "bo/shed": "opposed" }), MARKS.bench, MARKS.yard, MARKS.shed], { households: HOUSES });
  await writeSealedGroundWelcomes(world, SEAL(), { ...got, held: new Map() });
  assert.equal(carrierOf(world), EMPTY_FIXTURE);
  const fresh = foldCli(world);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.notEqual(fresh.tier("bo/shed"), "home");
});

test("AN ABSENCE THE SEAL DID NOT DECIDE IS REFUSED BY NAME: the same crate line with no held entry stops the printout, and no carrier is written", { skip }, async () => {
  await sealWith();
  const got = await linesOf(await header());
  const world = printedTree(PRINTED, { households: HOUSES });
  await assert.rejects(writeSealedGroundWelcomes(world, SEAL(), { ...got, held: new Map() }),
    (e) => e instanceof PrintoutRefusal && e.reason === "ground-welcomes-unbound" && !e.each && /bo\/crate/.test(e.detail) && /nothing was printed/.test(e.detail));
  assert.equal(existsSync(join(world, GROUND_WELCOMES_REL)), false, "nothing written for a line that cannot be bound");
});

// THE WRITE-DOWN PLAN'S OWN HOLD (Rivet's lead FIX at 278c54d0): this printout's planner held the crate (store-writedown.mjs §
// planStoreWriteDown's `plan.held`; this entry is invented, in the shape of its POS-1212 hold), and S's held list does not name it
test("AN ABSENCE THIS PRINTOUT'S WRITE-DOWN PLAN HELD IS EXPLAINED TOO: the crate's line is left out and named with the plan's own cause; the shed's pair still binds", { skip }, async () => {
  await sealWith();
  const got = await linesOf(await header());
  const world = printedTree(PRINTED, { households: HOUSES });
  const planHeld = [{ id: "bo/crate", by: "bo", slug: "crate", household: "hh:bo", locked_window: 11, path: null, held_by_filing_of: null, declared_parent: "bo/a-gone-shed", crossing_output: "parent-unresolved" }];
  const out = await writeSealedGroundWelcomes(world, SEAL(), { ...got, held: new Map(), planHeld });
  assert.deepEqual(out.omitted, [{ ground: "ann/plot", thing: "bo/crate", word: null, absent: [{ id: "bo/crate", source: "write-down", held: "parent-unresolved" }] }],
    "the planner's hold, named as the planner's, with its own cause: not S's decision");
  assert.equal(carrierOf(world), '[\n {"thing":"bo/shed","ground":"ann/plot"}\n]\n', "only the thing and the ground");
  const fresh = foldCli(world);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.tier("bo/shed"), "home", "the surviving line's pair still binds");
  // and without the plan's hold the same line is unexplained, and refuses (the control: the input is what explains it)
  const bare = printedTree(PRINTED, { households: HOUSES });
  await assert.rejects(writeSealedGroundWelcomes(bare, SEAL(), { ...got, held: new Map() }),
    (e) => e instanceof PrintoutRefusal && e.reason === "ground-welcomes-unbound" && /neither S's held list nor this printout's write-down plan/.test(e.detail));
});

test("A WORD AFTER THE SEAL CANNOT ALTER IT: ann's later neutral on the shed leaves S11's welcome as sealed", { skip }, async () => {
  await sealWith();
  const before = plain((await linesOf(await header())).lines);
  await speak({ actor: "ann", on: "bo/shed", stance: "neutral", at: "2026-10-20T00:00:00Z" });
  assert.deepEqual(plain((await linesOf(await header())).lines), before, "S11's lines are its seal's");
  assert.equal(before["ann/plot"]["bo/shed"], "welcomed");
});

test("EVERY PRINTOUT WRITES ITS OWN RELATION: a seal with no welcome, over a tree with none, writes [] over a stale file", { skip }, async () => {
  const world = printedTree(PRINTED, { households: HOUSES });
  await sealWith();
  await writeSealedGroundWelcomes(world, SEAL(11), { ...(await linesOf(await header())), held: CRATE_TAKEN });
  assert.equal(pairsOf(world).length, 1, "control: S11's relation holds its welcome");
  // a seal that counts no stance at all: no words are read, and the tree has no authored welcome
  await sealWith({ s11Stances: null });
  const none = await linesOf(await header());
  assert.deepEqual([none.applies, none.lines.size], [false, 0]);
  await writeSealedGroundWelcomes(world, SEAL(12), { ...none, held: new Map() });
  assert.equal(carrierOf(world), EMPTY_FIXTURE, "the stale relation is replaced, never left and never deleted");
  assert.equal(foldCli(world).tier("bo/shed"), "market", "and the World folds this printout's (no) welcomes, not yesterday's");
});

test("A RETRY OF THE SAME SEAL WRITES THE SAME BYTES; ON A MOVED MAIN IT WRITES THAT TREE'S RELATION, FRESH", { skip }, async () => {
  await sealWith();
  const world = printedTree(PRINTED, { households: HOUSES });
  const write = async () => {
    await writeSealedGroundWelcomes(world, SEAL(), { ...(await linesOf(await header())), held: CRATE_TAKEN });
    return carrierOf(world);
  };
  const first = await write();
  assert.equal(await write(), first);
  // between a raced push and its re-run, a pull request lands on main: cy's yard now authors a welcome for the shed (invented)
  const yard = join(world, "WORLD", "marks", "yard", "mark.md");
  writeFileSync(yard, readFileSync(yard, "utf8").replace("\n---\n", `\nconsent: {"bo/shed":"welcomed"}\n---\n`));
  const rerun = await write();
  assert.notEqual(rerun, first, "the re-run's relation is its own tree's, not the raced printout's");
  assert.deepEqual(pairsOf(world), [{ thing: "bo/shed", ground: "ann/plot" }, { thing: "bo/shed", ground: "cy/yard" }]);
});

test("welcomeLinesForPrint leaves out only what S or the write-down plan held, each by its own source and cause; any other absence, mixed or alone, is unbound; present lines are untouched", () => {
  const lines = new Map([
    ["g/plot", { "t/held": null, "t/lost": "welcomed", "t/here": "welcomed", "t/planned": "welcomed" }],
    ["g/gone", { "t/here": "welcomed", "t/planned": "welcomed" }],
    ["g/vanished", { "t/held": "welcomed" }],
  ]);
  const printed = new Set(["g/plot", "t/here"]);
  const held = new Map([["t/held", { held: "limit" }], ["g/gone", { held: "town-return" }]]);
  const planHeld = new Map([["t/planned", { id: "t/planned", crossing_output: "path-held-by-another-id" }]]);
  const out = welcomeLinesForPrint(lines, { printed, held, planHeld });
  assert.deepEqual(plain(out.lines), { "g/plot": { "t/here": "welcomed" } });
  assert.deepEqual(out.omitted, [
    { ground: "g/plot", thing: "t/held", word: null, absent: [{ id: "t/held", source: "seal", held: "limit" }] },
    { ground: "g/plot", thing: "t/planned", word: "welcomed", absent: [{ id: "t/planned", source: "write-down", held: "path-held-by-another-id" }] },
    { ground: "g/gone", thing: "t/here", word: "welcomed", absent: [{ id: "g/gone", source: "seal", held: "town-return" }] },
    { ground: "g/gone", thing: "t/planned", word: "welcomed", absent: [{ id: "g/gone", source: "seal", held: "town-return" }, { id: "t/planned", source: "write-down", held: "path-held-by-another-id" }] },
  ]);
  assert.deepEqual(out.unbound, [
    { ground: "g/plot", thing: "t/lost", word: "welcomed", absent: ["t/lost"], unexplained: ["t/lost"] },
    { ground: "g/vanished", thing: "t/held", word: "welcomed", absent: ["g/vanished", "t/held"], unexplained: ["g/vanished"] },
  ], "a known absence beside an unknown one is still unbound");
  // without the plan's holds, its absences are unexplained again: nothing else stands in for that input
  assert.deepEqual(welcomeLinesForPrint(lines, { printed, held }).unbound.map((u) => `${u.ground} ${u.thing}`),
    ["g/plot t/lost", "g/plot t/planned", "g/gone t/planned", "g/vanished t/held"]);
});

test("effectiveWelcomePairs: authored welcomes kept, a line's welcome added, its null removing, opposition kept, and only the tree's own things", () => {
  const marks = [
    { id: "g/a", consent: { "t/1": "welcomed", "t/2": "welcomed", "t/3": "opposed", "t/away": "welcomed", "g/a": "welcomed" } },
    { id: "g/b" }, { id: "t/1" }, { id: "t/2" }, { id: "t/3" }, { id: "t/4" }, { id: "t/bad", _error: "unreadable" },
  ];
  const lines = new Map([["g/a", { "t/2": null, "t/3": "welcomed" }], ["g/b", { "t/4": "welcomed", "t/bad": "welcomed" }]]);
  assert.deepEqual(effectiveWelcomePairs(marks, lines), [{ thing: "t/1", ground: "g/a" }, { thing: "t/4", ground: "g/b" }]);
  assert.deepEqual(marks[0].consent, { "t/1": "welcomed", "t/2": "welcomed", "t/3": "opposed", "t/away": "welcomed", "g/a": "welcomed" }, "no record is changed");
});
