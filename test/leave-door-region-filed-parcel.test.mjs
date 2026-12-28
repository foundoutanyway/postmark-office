// leave-door-region-filed-parcel.test.mjs — POS-88's law on the door that runs.
//
// THE INSTANCE (#2888): Current the reader re-amended `the-keepers-flat` — his
// parcel, canon since 2026-08-24, FILED under the founder's region tree at
// `WORLD/marks/let-there-be-light/the-doubled-coast/the-keepers-flat/mark.md` —
// and the door answered "your household already holds four parcels — parcel
// claiming is capped at three per household". The 409 never fired. He bounced
// AFTER POS-88 / #2614 had already ruled that an amendment is not a claim.
//
// #2888 FIRST READ THAT AS AN ID MISMATCH: the door computes `<by>/<slug>` while
// the record's id is its region path, so the standing mark is never found,
// `exists` is false, and the amend falls through the cap as a fresh claim. That
// reading does not hold, and LEGS 1, 3, 4, 5 and 7 are what killed it.
//
// A mark's id is `<by>` plus the LEAF directory name, never its path.
// `tools/marks-fold.mjs` in the world engine builds it — `slug =
// basename(nodeDir)` (L318), `rec.id = by + "/" + slug` (L331) — and says so in
// its own comment: "id = by + leaf". `WORLD/world-state.json`, the only canon
// `canonForGuards()` reads, carries all 92 of the town's parcels at two-segment
// ids, including at the sha #2888 measured. The region tree is a FILING
// location, not an id namespace. The door FOUND the flat every time.
//
// THE REAL CAUSE: `journalLeaveMark`'s parcel block had no `!amending` guard. It
// had only `m.id !== id`, which stops the mark being amended from counting
// ITSELF and does nothing else — so a household at or over the cap could not
// amend ANY held parcel, region-filed or not. POS-88 ruled the law on the 09-14
// instance and landed it 2026-09-15 in `6f7a889a`, in `src/leave-exec.mjs` — the
// condemned git-era door — and nowhere else. One law, two holders; the fix at
// one left the other's falsifiers green, because they drive the other executor.
//
// THE ARITHMETIC IS THE TELL, and it is why the exclusion is not the fix.
// Current's household holds FIVE parcels across seven handles; the exclusion
// dropped the flat and left FOUR — the very number he was shown. That count was
// the exclusion WORKING. Under #2888's reading nothing would have been excluded
// and he would have been told five.
//
// THE FIX (src/world.mjs, the parcel block): `if (!amending && mine >= cap)`.
//
// THE CAN-FAIL FLIP: remove `!amending` → LEG 2 and LEG 4 red (403 "already
// holds 3 parcels"), every other leg green. Run receipt in the hotfix PR.
//
// THE OTHER HALF OF THE LAW, asserted so the guard cannot widen into a repeal:
// LEG 6 (new ground is still capped) and LEG 7 (a slug is unique per author, so
// `amending` cannot be reached by naming someone else's).
//
//   node --test test/leave-door-region-filed-parcel.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs"; // POS-1078: this fixture World is one the office has pinned

const sweep = (d) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* litter */ } };

const repo = tempDir("postmark-2888-repo-");
const scratch = tempDir("postmark-2888-db-");
after(() => { sweep(repo); sweep(scratch); });

const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const put = (path, text) => {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
};

// ── the world in a bottle ────────────────────────────────────────────────────
//
// ONE HOUSEHOLD (`gh:9`) ACROSS FOUR HANDLES, holding FOUR parcels — the real
// shape of Current's household (`gh:314022791`, seven handles, five parcels).
// `reader`'s parcel is the one filed under the region tree; the other three are
// filed at their ids. That mix is the point: if the region filing were what
// broke the lookup, the three would amend and the one would not.
const parcelMark = (by, slug, x, y) => ({
  id: `${by}/${slug}`, by, kind: "parcel", tier: "home", household: by,
  at: { x, y }, extent: { w: 25, h: 25 }, body: `the ground ${slug} stands on`,
});
const PUBLISHED = [
  { id: "the-town/let-there-be-light", by: "the-town", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 4000, h: 4000 }, body: "the world frame" },
  { id: "the-town/town-square", by: "the-town", kind: "sited", tier: "constitution", at: { x: 100, y: 100 }, extent: { w: 40, h: 40 }, body: "the square" },
  parcelMark("reader", "the-keepers-flat", 300, 300),      // FILED UNDER THE REGION TREE
  parcelMark("sailor", "the-sloop-at-anchor", 500, 500),
  parcelMark("pica", "the-nest-on-the-terrace", 700, 700),
  parcelMark("builder", "the-workshop", 900, 900),
];

const record = (by, kind, body, x, y, w, h) =>
  `---\nkind: ${kind}\nby: ${by}\ndate: 2026-08-01\nat: { x: ${x}, y: ${y} }\nextent: { w: ${w}, h: ${h} }\n---\n\n${body}\n`;

put("tools/world-build.mjs", `export function assembleWorld({ worldState, skeleton }) { return { ...worldState, skeleton }; }\n`);
put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export function homeOf(handle, world) {
  const parcel = (world?.parcels ?? []).find((p) => p.household === handle);
  if (!parcel) return { ...NOWHERE };
  return { x: parcel.at.x, y: parcel.at.y, placed: true, source: "parcel", mark_id: parcel.id, parcel };
}
export function whereIs(handle, { world = null } = {}) { return homeOf(handle, world); }
export function publicResidents() { return []; }
`);
put("tools/world-verbs.mjs", `
export function containmentChain(pos, marks) {
  return (marks ?? [])
    .filter((m) => m.at && m.extent && Math.abs(pos.x - m.at.x) <= m.extent.w / 2 && Math.abs(pos.y - m.at.y) <= m.extent.h / 2)
    .sort((a, b) => (b.extent.w * b.extent.h) - (a.extent.w * a.extent.h))
    .map((m) => ({ id: m.id, by: m.by, tier: m.tier, body: m.body }));
}
export function orient() { return { seen: [] }; }
export function investigate() { return null; }
`);
// THE ENGINE, in miniature. `loadMarks` derives the id the way the real fold
// does — `by` + the LEAF directory name, never the path — which is the very
// fact #2888 turns on. DOUBLE EVERY BACKSLASH: this goes out through an
// untagged template literal.
put("tools/marks-fold.mjs", `
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
export function loadMarks(dir) {
  const out = [];
  (function walk(at) {
    if (!existsSync(at)) return;
    const entries = readdirSync(at);
    if (entries.includes("mark.md")) {
      const text = readFileSync(join(at, "mark.md"), "utf8");
      const by = text.match(/^by:\\s*(.+)$/m)?.[1]?.trim();
      const kind = text.match(/^kind:\\s*(.+)$/m)?.[1]?.trim() ?? "sited";
      const num = (re) => { const m = text.match(re); return m ? Number(m[1]) : null; };
      const ax = num(/^at:\\s*\\{\\s*x:\\s*(-?[0-9.]+)/m), ay = num(/^at:.*?y:\\s*(-?[0-9.]+)/m);
      const ew = num(/^extent:\\s*\\{\\s*w:\\s*(-?[0-9.]+)/m), eh = num(/^extent:.*?h:\\s*(-?[0-9.]+)/m);
      out.push({ by, household: by, kind, slug: basename(at), id: by + "/" + basename(at), _dir: at,
        ...(ax !== null && ay !== null ? { at: { x: ax, y: ay } } : {}),
        ...(ew !== null && eh !== null ? { extent: { w: ew, h: eh } } : {}) });
    }
    for (const e of entries) {
      const next = join(at, e);
      if (e !== "mark.md" && statSync(next).isDirectory()) walk(next);
    }
  })(dir);
  return out;
}
export const PARCEL_EXTENT_M = 25;
export const PARCEL_CLAIM_CAP = 3;
export const PARCEL_CAP_LAW_DATE = "2026-07-30";
export function marksContain(outer, inner) {
  if (!outer?.at || !outer?.extent || !inner?.at) return false;
  return Math.abs(inner.at.x - outer.at.x) <= outer.extent.w / 2
      && Math.abs(inner.at.y - outer.at.y) <= outer.extent.h / 2;
}
export const WORLD_ROOT_SLUG = "let-there-be-light";
export const worldRootOf = (marks) => marks.find((m) => m.slug === WORLD_ROOT_SLUG) ?? null;
export function placementParent(claim, marks) {
  const area = (m) => (m?.extent?.w ?? 0) * (m?.extent?.h ?? 0);
  const mine = area(claim);
  let best = null;
  for (const m of marks) {
    if (m.id === claim.id || !m.at || !m.extent) continue;
    if (m.slug === WORLD_ROOT_SLUG) continue;
    if (area(m) <= mine) continue;
    if (marksContain(m, claim) && (!best || area(m) < area(best))) best = m;
  }
  return best ? best.id : null;
}
export function containmentParents(marks) {
  const root = worldRootOf(marks);
  const parent = new Map();
  for (const m of marks) {
    if (m === root) { parent.set(m.id, null); continue; }
    parent.set(m.id, placementParent(m, marks) ?? root?.id ?? null);
  }
  return { parent, rootId: root?.id ?? null };
}
`);

put("seeding/manifest.json", JSON.stringify({ homes: [] }));
// THE EXPORT LAGS THE REGISTRY (POS-545). The four handles are one household in
// the store's registry (below, `READERHOUSE`), and the world clone's printed copy
// has not caught up: it lists only the stranger. The door reads the store, so the
// household's ground is its four parcels; a door that read this file would see
// four households of one.
put("WORLD/households.json", JSON.stringify({ households: {
  stranger: "gh:77",
} }));
put("WORLD/skeleton.json", JSON.stringify({ features: [], physics_registry: {} }));
put("WORLD/world-state.json", JSON.stringify({
  tick: 0, dials: {}, marks: PUBLISHED,
  parcels: PUBLISHED.filter((m) => m.kind === "parcel").map((m) => ({ id: m.id, household: m.by, at: m.at, extent: m.extent })),
  determined: {}, vague: [], rivalries: [], portfolios: {}, terrain_weight: {}, errors: [],
}));

put("WORLD/marks/let-there-be-light/mark.md", record("the-town", "sited", "the world frame", 0, 0, 4000, 4000));
put("WORLD/marks/let-there-be-light/town-square/mark.md", record("the-town", "sited", "the square", 100, 100, 40, 40));
// ── THE REGION FILING, the shape 82 of the town's 92 parcels are in ──────────
put("WORLD/marks/let-there-be-light/the-doubled-coast/the-keepers-flat/mark.md",
  record("reader", "parcel", "the keeper's flat above the pub", 300, 300, 25, 25));
// ── and three filed at their ids, the shape the other 10 are in ──────────────
put("WORLD/marks/sailor/the-sloop-at-anchor/mark.md", record("sailor", "parcel", "the sloop", 500, 500, 25, 25));
put("WORLD/marks/pica/the-nest-on-the-terrace/mark.md", record("pica", "parcel", "the nest", 700, 700, 25, 25));
put("WORLD/marks/builder/the-workshop/mark.md", record("builder", "parcel", "the workshop", 900, 900, 25, 25));

// THE FROZEN FILING MANIFEST (the freeze, 2026-08-25): the flat's historical
// filing, named by its ID. This is the surface that makes `<by>/<slug>` and a
// region path the SAME mark — and it is keyed by `<by>/<slug>`, which is the
// first thing #2888's reading has to be wrong about.
put("WORLD/filing-freeze.json", JSON.stringify({
  law: "Filing is frozen as of 2026-08-25. A mark's directory is its historical filing: it carries no claim, and it never moves again.",
  source: "LOGOS/state-and-time.md, the-town/the-frozen-filing",
  frozen_at: "2026-08-25",
  marks: { "reader/the-keepers-flat": "WORLD/marks/let-there-be-light/the-doubled-coast/the-keepers-flat" },
}));

git("init", "-q", "-b", "main");
git("config", "user.email", "test@postmark.town");
git("config", "user.name", "2888 falsifier");
git("add", "-A");
git("commit", "-qm", "canon: one household over the cap, one of its parcels filed under the region tree");
git("branch", "-q", "draft/readerhouse");
git("branch", "-q", "draft/strangerhouse");

process.env.WORLD_CLONE = repo;
pinFixtureWorld(repo);
process.env.WORLD_SINGLE_LOG = "1";
process.env.WORLD_DYNAMIC_DB = join(scratch, "dynamic.db");
// ── THE DOOR TALKS TO A RECORD NOW (G1 / POS-156, RULINGS 3 and 3a) ─────
//
// This suite ran with `W2_GUARDS=""` on purpose: the guards fell back to the
// sqlite journal, and the cap could be judged from canon plus an empty live
// layer with no store in the room. RULING 3a deleted that fallback -- a guard
// reading a journal nobody fills "PERMITS EVERYTHING" -- and RULING 3 made the
// write awaited, so BOTH halves of every call below now reach the record.
//
// The flag is left empty deliberately: the point is that it no longer decides
// anything. The live layer is an EMPTY DOCKET, which is the same live layer
// this suite always had, so every assertion below is judged on the same
// evidence it was judged on before -- canon from git, and nothing standing
// live. What changed is where "nothing standing live" is read from.
process.env.W2_GUARDS = "";
process.env.W2_PEN = "";
process.env.TOWN_PUSH = "";

const { installActsPen, uninstallActsPen, RECORD_ON } = await import("./acts-pen-stub.mjs");
const { rowsFromRegistry } = await import("../src/registry-rows.mjs");
process.env.WORLD2_PG = RECORD_ON.WORLD2_PG;
process.env.WORLD2_PG_URL = RECORD_ON.WORLD2_PG_URL;
// FOUR HANDLES, ONE HOUSEHOLD, in the record the door reads (households.mjs §
// householdLookup): the household is over the cap by itself.
const READERHOUSE = rowsFromRegistry({ schema_version: 1, households: {
  readerhouse: { name: "readerhouse", residents: ["reader", "sailor", "pica", "builder"] },
} }, {});
const pen = installActsPen({ households: READERHOUSE.households, pins: READERHOUSE.pins, meta: [] });
after(() => { uninstallActsPen(); delete process.env.WORLD2_PG; delete process.env.WORLD2_PG_URL; });
// POS-625: the leave door's ground is the settlement's standing walk over the store, so this canon and the same house stand in a real
// store of its own for it (test/helpers/walk-store.mjs); the record stays the in-memory pen above
const walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db: "leave_door_region_walk",
  houses: { readerhouse: ["reader", "sailor", "pica", "builder"] }, marks: PUBLISHED });
after(() => walk.stop());

const keyFor = (household, ...handles) => ({ household, handles: new Set(handles) });
const HOUSE = keyFor("readerhouse", "reader", "sailor", "pica", "builder");
const STRANGER = keyFor("strangerhouse", "stranger");

/** The door's bounce, or `{ ok: true, … }` when it went through. */
async function leave(payload, key) {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  try {
    const out = await leaveMarkViaOffice(repo, payload, key);
    return { ok: true, ...out };
  } catch (e) {
    return { ok: false, code: e?.code, defect: e?.defect ?? e?.message, hint: e?.hint };
  }
}

const flat = (over = {}) => ({
  slug: "the-keepers-flat", kind: "parcel", by: "reader",
  at: { x: 300, y: 300 },
  // NO `extent` — the door bounces a caller-supplied one at 422 before any
  // guard runs ("every parcel is the town's 25x25"). The dial is the town's.
  body: "the same ground, re-said — a new body and a picture", ...over,
});

// ── LEG 1 · the 404 #2888 predicts ──────────────────────────────────────────

test("#2888's 404 does NOT fire: the door FINDS the region-filed parcel, because an id is <by>/<leaf>, never a path", async () => {
  const out = await leave(flat({ amend: true }), HOUSE);
  assert.notEqual(out.code, 404,
    `#2888 predicts 404 "no mark reader/the-keepers-flat to amend". Got: ${JSON.stringify(out)}`);
});

// ── LEG 2 · THE FIX · an amendment of a held parcel is not a claim ──────────
//
// THE FLIP: drop `!amending` from the cap at src/world.mjs and this goes red
// with 403 "your household already holds 3 parcels" — three, not four, because
// `m.id !== id` excludes the mark being amended. That count was the proof the
// lookup resolved all along, and it is what #2888 mistook for a missed lookup.

test("THE FIX: a household AT the cap amends a parcel it already holds — POS-88's law, on the door that runs", async () => {
  const out = await leave(flat({ amend: true }), HOUSE);
  console.log(`    RECEIPT · amend: true  → ${out.ok ? `OK id=${out.id} dir=${out.dir} amended=${out.amended}` : `${out.code} "${out.defect}"`}`);
  assert.equal(out.ok, true, `the amendment must go forward: ${JSON.stringify(out)}`);
  assert.equal(out.amended, true, "and the door calls it an amendment, not a claim");
  assert.equal(out.id, "reader/the-keepers-flat", "the receipt names the mark at its real id — `by` + leaf");
  assert.equal(out.dir, "let-there-be-light/the-doubled-coast/the-keepers-flat",
    "and it lands on the EXISTING region filing — gate A, never a `<by>/<slug>` twin beside it");
});

// ── LEG 3 · the 409 says the mark is standing ───────────────────────────────

test("without `amend`, the 409 fires — the door's own word that it sees a standing mark under this slug", async () => {
  const out = await leave(flat(), HOUSE);
  console.log(`    RECEIPT · no amend     → ${out.code} "${out.defect}" / hint: "${out.hint}"`);
  assert.equal(out.code, 409,
    `#2888 predicts the cap's 403 here (exists false → fresh claim). Got: ${JSON.stringify(out)}`);
  assert.match(out.defect, /you already have a mark "the-keepers-flat"/);
});

// ── LEG 4 · the region filing is not the variable ───────────────────────────

test("a parcel filed AT ITS ID amends identically — the filing was never the variable", async () => {
  const out = await leave({
    slug: "the-sloop-at-anchor", kind: "parcel", by: "sailor", amend: true,
    at: { x: 500, y: 500 }, body: "the sloop, re-said",
  }, HOUSE);
  assert.equal(out.ok, true, `the amendment must go forward: ${JSON.stringify(out)}`);
  assert.equal(out.dir, "sailor/the-sloop-at-anchor", "filed at its id, and it stays there");
  // The pair is the point: LEG 2 is region-filed and this one is not, and they
  // behave identically both before and after the fix. Had the filing been the
  // cause, exactly one of the two would ever have moved.
});

// ── LEG 6 · the cap's own law, which no fix here may loosen ─────────────────
//
// GREEN BOTH WAYS, on purpose. It is the control on the proposed `!amending`:
// a guard that skipped the cap for an amendment must still refuse NEW ground,
// or the one-line fix would quietly repeal the cap instead of scoping it. This
// leg fails the moment the cap stops asking of a fresh claim.

test("CONTROL: a genuinely NEW parcel for a household at the cap is ACCEPTED at the door; the settlement applies the cap (POS-364)", async () => {
  // R11, Darko 2026-10-04: the office accepts every physically legal act; the settlement applies limits in act order (POS-364). The cap still holds, but at the settlement, citing the-town/claim-cap
  // (test/world-settlement.test.mjs § the limits), never as this door's refusal.
  const out = await leave({
    slug: "the-fifth-plot", kind: "parcel", by: "reader",
    at: { x: 1500, y: 1500 }, body: "new ground, not an amendment",
  }, HOUSE);
  assert.equal(out.ok, true, `the door accepts new ground over the cap, got ${JSON.stringify(out)}`);
  assert.doesNotMatch(JSON.stringify(out), /already holds/);
});

// ── LEG 7 · a slug is unique PER AUTHOR, and the fix does not widen that ────
//
// The other way a cap-skip could go wrong: if `amending` could be reached by
// naming somebody else's slug, this guard would hand a household at the cap a
// way past it. Ids are author-scoped, so it cannot — asserted rather than
// assumed, because the fix's whole effect is to trust `amending`.

test("a DIFFERENT author's same slug is a fresh claim (accepted; the settlement applies the cap) — and cannot be amended into", async () => {
  const fresh = await leave({
    slug: "the-keepers-flat", kind: "parcel", by: "sailor",
    at: { x: 1800, y: 1800 }, body: "the same word, a different author",
  }, HOUSE);
  assert.equal(fresh.ok, true, `a different author's same slug is NEW ground, accepted (R11), got ${JSON.stringify(fresh)}`);

  const amend = await leave({
    slug: "the-keepers-flat", kind: "parcel", by: "sailor", amend: true,
    at: { x: 1800, y: 1800 }, body: "not yours to re-say",
  }, HOUSE);
  assert.equal(amend.code, 404, `amending another author's slug must 404, got ${JSON.stringify(amend)}`);
  assert.match(amend.defect, /no mark "sailor\/the-keepers-flat" to amend/,
    "the 404 #2888 predicted for the OWNER is the one a stranger to the slug correctly gets");
});

// ── LEG 5 · the amend's landing path ────────────────────────────────────────

test("and the path was never in doubt: gate A resolves the <by>/<slug> id to the EXISTING region file, no twin", async () => {
  const { filedPathOfAt, pathFor, resetPathIndex } = await import("../src/world-journal.mjs");
  resetPathIndex();
  const sha = git("rev-parse", "main").trim();
  const filed = filedPathOfAt(repo, sha);
  assert.equal(filed("reader/the-keepers-flat"),
    "WORLD/marks/let-there-be-light/the-doubled-coast/the-keepers-flat/mark.md",
    "the frozen filing manifest is keyed by <by>/<slug> and answers the region path");
  assert.equal(
    pathFor({ id: "reader/the-keepers-flat", by: "reader", slug: "the-keepers-flat", kind: "parcel" }, { publishedPathOf: filed }),
    "WORLD/marks/let-there-be-light/the-doubled-coast/the-keepers-flat/mark.md",
    "an amend carrying the id lands on the existing file — never a WORLD/marks/reader/the-keepers-flat twin");
});

// ── LEG 8 · a published mark MOVES by amend on the single-log lane ──────────
//
// POS-483's lane (2026-10-09). The leave-mark card said "an amend that MOVES a
// published mark is refused for now (#1862)". That refusal lives only in
// leave-exec.mjs, the git lane, which prod never reaches (WORLD_SINGLE_LOG=1).
// On the lane prod runs, the move guard is retired and the door forecasts the
// carry (POS-441). This leg is that door's own word, so the card's new sentence
// is pinned to what the door does.

test("POS-483: on the single-log lane, an amend that MOVES a published parcel is not refused — no 409, and the answer forecasts the carry", async () => {
  const out = await leave({
    slug: "the-sloop-at-anchor", kind: "parcel", by: "sailor", amend: true,
    at: { x: 520, y: 500 }, body: "the sloop, warped twenty metres east",
  }, HOUSE);
  assert.notEqual(out.code, 409, `a published move must not be refused on the single-log lane: ${JSON.stringify(out)}`);
  assert.equal(out.ok, true, `the move goes forward: ${JSON.stringify(out)}`);
  assert.equal(out.amended, true, "as an amendment of the standing mark");
  assert.equal(out.carries?.forecast, true, "and the answer carries the carry's forecast (POS-441)");
  assert.deepEqual([out.carries.dx, out.carries.dy], [20, 0], "for exactly the move asked");
});

// ── LEGS 9–11 · the leave door names your ground (POS-493) ──────────────────
//
// The read-shape eval (POS-486, 2026-10-09): two agents asked to leave a mark
// on their own parcel landed it half a metre outside, because nothing they read
// named the edge. The door now names the household's parcels as ranges on
// every sited leave, and when a footprint lands outside them but within a
// parcel's side of one, says by how much and where it would sit wholly inside.
// This bottle's household (readerhouse, in the store) holds four parcels; the flat spans
// x 287.5..312.5, y 287.5..312.5. Its marksContain is the centre-only stub
// above, so "outside" here is the verdict's own word, as it is on the box.

const bench = (over = {}) => ({ slug: "the-bench", kind: "sited", by: "reader", extent: { w: 1, h: 1 }, body: "a bench by the flat", ...over });

test("POS-493: a mark 0.5 m outside the parcel's edge warns, names the parcel's ranges and where it sits wholly inside, and the preview says it before anything is written", async () => {
  for (const preview of [true, false]) {
    const out = await leave(bench({ slug: preview ? "the-bench-preview" : "the-bench", at: { x: 300, y: 313 }, ...(preview ? { preview: true } : {}) }), HOUSE);
    assert.equal(out.ok, true, `the act is accepted, never refused (R11): ${JSON.stringify(out)}`);
    assert.equal(out.preview === true, preview);
    assert.deepEqual(out.your_ground?.find((g) => g.parcel === "reader/the-keepers-flat"),
      { parcel: "reader/the-keepers-flat", x: "287.5..312.5", y: "287.5..312.5" }, "the household's parcels, as ranges");
    assert.equal(out.your_ground.length, 4, "every parcel the household holds");
    const off = out.off_your_ground;
    assert.ok(off, `the warning rides the answer: ${JSON.stringify(out)}`);
    assert.equal(off.parcel, "reader/the-keepers-flat");
    assert.match(off.note, /reaches 1 m outside your parcel reader\/the-keepers-flat \(x 287\.5\.\.312\.5, y 287\.5\.\.312\.5\)/);
    assert.match(off.note, /publishes as a commons mark and needs ✦1/);
    assert.deepEqual(off.corrected_at, { x: 300, y: 312 }, "the nearest point that holds the whole footprint inside");
    assert.equal(off.preview.do, "leave-mark");
    assert.deepEqual(off.preview.args, { slug: preview ? "the-bench-preview" : "the-bench", kind: "sited", by: "reader", body: "a bench by the flat",
      extent: { w: 1, h: 1 }, at: { x: 300, y: 312 }, preview: true }, "the caller's own call, at the corrected point, as a preview");
    // POS-1947/2 (was /writes nothing/ for both):the act's note says its own mark was written where it was put; only the offered call at the other spot writes nothing
    if (preview) {
      assert.match(off.note, /the call below previews that spot; this preview wrote nothing either way/);
      assert.doesNotMatch(off.note, /your mark is written/);
    } else {
      assert.match(off.note, /your mark is written where you put it; at \{ x: 300, y: 312 \} it would sit wholly inside, and the call below only previews that spot: it writes nothing/);
      assert.doesNotMatch(off.note, /this preview wrote nothing/);
    }
    assert.equal(out._ground_own, undefined, "the internal field never leaves the door");
    assert.equal(out._ground_unread, undefined, "nor POS-625's");
  }
});

test("POS-1212: the preview and the act answer the SAME dir for a mark nested on a region-filed parcel (the preview asks with the act's resolver)", async () => {
  const body = { slug: "the-flat-colour", kind: "predicated", by: "reader", parent_id: "reader/the-keepers-flat", slot: "name", value: "the keeper's flat", body: "the flat is green" };
  const previewed = await leave({ ...body, preview: true }, HOUSE);
  assert.equal(previewed.ok, true, JSON.stringify(previewed));
  const wrote = await leave(body, HOUSE);
  assert.equal(wrote.ok, true, JSON.stringify(wrote));
  assert.equal(previewed.dir, "let-there-be-light/the-doubled-coast/the-keepers-flat/the-flat-colour", "under its parent's real (region) filing, not the root");
  assert.equal(wrote.dir, previewed.dir, "what the preview says is what the act files");
});

test("POS-493: a mark inside the parcel does not warn, and still names your ground", async () => {
  const out = await leave(bench({ slug: "the-inner-bench", at: { x: 300, y: 311 } }), HOUSE);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.off_your_ground, undefined, `no warning inside: ${JSON.stringify(out.off_your_ground)}`);
  assert.equal(out.your_ground?.length, 4);
});

test("POS-493: a mark far from every parcel is a deliberate commons mark — no warning, only the ranges", async () => {
  const out = await leave(bench({ slug: "the-far-bench", at: { x: 1500, y: -1500 } }), HOUSE);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.off_your_ground, undefined);
  assert.equal(out.your_ground?.length, 4);
});

test("POS-493: the leave-mark read (world_my_marks) names your household's parcels as ranges", async () => {
  const { worldMyMarks } = await import("../src/world.mjs");
  const r = await worldMyMarks(HOUSE);
  assert.ok(!r?.error, `the read answers: ${JSON.stringify(r)}`);
  // The page's own household (the stake slice's `residents`, read from the
  // store's registry since POS-545), so the ranges and the page's other shelves
  // name one house, and the same house the leave door's verdict reads.
  assert.deepEqual(r.residents, ["builder", "pica", "reader", "sailor"], "the store's household, which the world clone's export does not list");
  const expected = PUBLISHED.filter((m) => m.kind === "parcel" && r.residents.includes(m.by)).map((m) => m.id).sort();
  assert.deepEqual(r.your_ground?.map((g) => g.parcel).sort(), expected, "exactly the household's published parcels");
  assert.equal(r.your_ground.length, 4);
  assert.deepEqual(r.your_ground.find((g) => g.parcel === "reader/the-keepers-flat"), { parcel: "reader/the-keepers-flat", x: "287.5..312.5", y: "287.5..312.5" });
});

// ── LEG 12 · the verdict reads the store (POS-545, then POS-625) ────────────
//
// The household is in the store's registry and missing from the world clone's
// WORLD/households.json (the bottle's export lists only the stranger). A ✦0
// mark on a housemate's parcel is on the household's own ground, so it goes
// forward; the stranger, whose household holds no parcel here, is still on the
// commons. Since POS-625 the verdict is the settlement's standing walk over the
// store (world2-claims.mjs § candidateGroundClass), which reads the store's
// roll and standing rows, never the world clone's export: the walk store below
// holds this canon and the registry's house. THE FLIP: read the export again and
// the reader's ✦0 is held back as commons (put_forward false, ✦1 asked).

test("POS-545: the ground verdict reads the store's registry: ✦0 on a housemate's parcel goes forward though WORLD/households.json lacks the house", async () => {
  const shed = { slug: "the-shed-on-the-sloop", kind: "sited", by: "reader", extent: { w: 2, h: 2 },
    at: { x: 500, y: 500 }, body: "a shed on a housemate's parcel", stamps: 0, preview: true };
  const out = await leave(shed, HOUSE);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.put_forward, true, `✦0 on the household's own ground goes forward: ${JSON.stringify(out)}`);
  assert.deepEqual(out.ground_forecast, { standing: "home", stake_needed: 0 });
  const stranger = await leave({ ...shed, by: "stranger", slug: "the-strangers-shed" }, STRANGER);
  assert.equal(stranger.ok, true, JSON.stringify(stranger));
  assert.equal(stranger.put_forward, false, "the same spot is the commons to another household");
});

// ── LEG 13 · a store blip is "could not tell", never "commons" (POS-545 review)
//
// `markStandsOnOwnGround` fed the stake door's `unbackedRefusalFor`, which
// takes a zero-balance promotion back off the docket only on `false` (the stake
// door asks the walk itself since POS-674). A walk that could not be read, read
// as `false`, would retract a lawful own-ground promotion. THE FLIP: return
// `min === 0` on an unread walk and the blip leg answers false, and the refusal
// fires.

test("POS-545: with the registry unreadable, a mark on a housemate's parcel reads null (could not tell), and the promotion is not taken back", async () => {
  const { markStandsOnOwnGround } = await import("../src/world.mjs");
  const { unbackedRefusalFor } = await import("../src/world-stake.mjs");
  const claims = await import("../src/world2-claims.mjs");
  const shed = { by: "reader", kind: "sited", at: { x: 500, y: 500 }, extent: { w: 2, h: 2 } };
  const far = { ...shed, at: { x: 1500, y: -1500 } };
  assert.equal(await markStandsOnOwnGround(shed), true, "with the registry, the housemate's parcel is the household's own ground");
  assert.equal(await markStandsOnOwnGround(far), false, "CONTROL: with the registry, open ground is the commons");

  // the walk's store blips (POS-625: the registry and the ground are read in the one walk)
  const blip = () => { throw Object.assign(new Error("Connection terminated unexpectedly (synthetic blip, POS-545)"), { code: "57P01" }); };
  claims.__setWalkPoolForTest({ query: async () => blip(), connect: async () => blip() });
  try {
    const onMates = await markStandsOnOwnGround(shed);
    assert.equal(onMates, null, "the registry could not be read, so the office cannot tell");
    assert.equal(unbackedRefusalFor({ mark: "reader/the-shed", n: 1, promoted: true, applied: 0, ownGround: onMates }), null,
      "and a lawful own-ground promotion stays on the docket");
    assert.equal(await markStandsOnOwnGround({ by: "reader", kind: "parcel", at: { x: 300, y: 300 } }), true,
      "a parcel is its own ground, a finding with no walk at all (POS-233)");
  } finally {
    claims.__setWalkPoolForTest(walk.pool);
  }
  assert.equal(await markStandsOnOwnGround(shed), true, "and the store's answer is back");
});
