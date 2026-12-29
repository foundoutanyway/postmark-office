// mark-filing-source.test.mjs — THE FIREPIT THE DOOR LET THROUGH (POS-1196, the class fix behind POS-1195).
//
// ── THE LIVE CASE ────────────────────────────────────────────────────────────
//
// The settlement stopped at 06:00Z on 2026-11-23. The journal's refusal at 06:01:44Z:
//
//   `mark-outside-declared-parent`: kinofire/the-uphill-firepit lands at the nested filing
//   WORLD/marks/kinofire/spin-ghar-manor/the-uphill-firepit/mark.md — whose path declares
//   kinofire/spin-ghar-manor as its parent — carrying `at` at world (904, 1243), which is
//   OUTSIDE kinofire/spin-ghar-manor (x 888.5…899.5, y 1239…1251).
//
// The firepit was created on 2026-10-03 and hand-filed under the manor on 2026-10-04, after the 2026-08-25 freeze. The
// amend door read the mark's filing only from the freeze manifest, found none, and admitted; the crossing read the
// actual filing, found the manor, and refused the whole window.
//
// ── WHAT THIS FILE PROVES ────────────────────────────────────────────────────
//
// Over a world with a post-freeze nested target under a post-freeze enclosing mark, ANOTHER household's mark with the
// same leaf name filed earlier in the tree, and the S191 guestbook's bare author directories:
//
//   · the door (`world.mjs § declaredParentGuard`) and the crossing (`store-writedown.mjs § storeWriteDown` with the
//     framer) name the SAME parent for the firepit, and refuse the same point under the same word;
//   · a lookup by slug alone, or `filedPathOfAt`, or the frozen manifest alone, does NOT (each a local mutant of a
//     rule, kept here so the fixture is shown to separate them);
//   · the three guestbook signatures resolve to the book through the bare author directories, at the reader and at the
//     crossing's framer alike.
//
// Invented records throughout, shaped like the live ones (residents' data changes under a test).

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";

import { markFilingSource } from "../src/mark-filing-source.mjs";
import { declaredParentIdOf, idOfMarkFileFrom } from "../src/mark-declared-parent.mjs";
import { filedPathOfAt, frozenFilingAt } from "../src/world-journal.mjs";
import { fileFramer } from "../src/world-drain.mjs";
import { FoldInputRefusal, storeWriteDown } from "../src/store-writedown.mjs";
import { renderedMark } from "../world2/tools/mark-render.mjs";
import { publishedPathReader } from "../world2/tools/settlement-printout.mjs";
import { declaredParentGuard } from "../src/world.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");

function findWorldCheckout() {
  const candidates = [
    process.env.POSTMARK_WORLD_CLONE,
    process.env.WORLD_CLONE,
    join(OFFICE, "world-clone"),
    join(OFFICE, "..", "postmark-world"),
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(join(c, "tools", "marks-fold.mjs"))) return c;
  return null;
}
const WORLD = findWorldCheckout();
const WHY_SKIP = WORLD ? false : "no world checkout found (set POSTMARK_WORLD_CLONE) — the fixture is folded by the real fold";

const ROOT = "WORLD/marks/let-there-be-light";
const CENTRE_DIR = `${ROOT}/the-town-centre`;                       // a fossil, under the root, named by the manifest
const MANOR_DIR = "WORLD/marks/kinofire/spin-ghar-manor";            // born after the freeze, at its id
const FIREPIT_FILE = `${MANOR_DIR}/the-uphill-firepit/mark.md`;      // born after the freeze, hand-filed under the manor
const HALL_DIR = "WORLD/marks/alder/alder-hall";                     // another household's mark…
const ALDER_FIREPIT_FILE = `${HALL_DIR}/the-uphill-firepit/mark.md`; // …with a child of the SAME leaf name, earlier in ls-tree order
const BOOK_ID = "bramblewick/libro-de-visitas-de-la-linterna";
const BOOK_DIR = `WORLD/marks/${BOOK_ID}`;

const FIREPIT = "kinofire/the-uphill-firepit";
const MANOR = "kinofire/spin-ghar-manor";
const MANOR_AT = { x: 894, y: 1245 };
const MANOR_EXTENT = { w: 11, h: 12 };                // x 888.5…899.5, y 1239…1251: the journal's own numbers
const FIREPIT_FILE_AT = { x: 0, y: -2 };              // relative to the manor
const FIREPIT_WORLD = { x: 894, y: 1243 };            // where it stands
const OUTSIDE = { x: 904, y: 1243 };                  // the 2026-11-22 amends' point
const INSIDE = { x: 895, y: 1244 };

// The S191 guestbook, as the issue's bounded read names it (World ed5ecfff): three signatures under a bare author
// directory, and two first signers filed flat, whose leaf names the nested ones repeat.
const SIGNATURES = [
  { id: "lyra-of-the-east-tower/signed-la-linterna", file: `${BOOK_DIR}/lyra-of-the-east-tower/signed-la-linterna/mark.md`, value: "Lyra" },
  { id: "rowan-archive/signed-the-rastro", file: `${BOOK_DIR}/rowan-archive/signed-the-rastro/mark.md`, value: "Rowan" },
  { id: "seek-of-the-workshop/signed-the-rastro", file: `${BOOK_DIR}/seek-of-the-workshop/signed-the-rastro/mark.md`, value: "Seek" },
  { id: "seth/signed-la-linterna", file: `${BOOK_DIR}/signed-la-linterna/mark.md`, value: "Seth" },
  { id: "dom-pidgey/signed-the-rastro", file: `${BOOK_DIR}/signed-the-rastro/mark.md`, value: "Dom" },
];
const NESTED_THREE = SIGNATURES.slice(0, 3);

const rec = (fields, body) => `---\n${fields.join("\n")}\n---\n\n${body}\n`;

function postFreezeWorld(t) {
  const repo = tempDir("postmark-filing-source-");
  t.after(() => { try { rmSync(repo, { recursive: true, force: true }); } catch { /* litter */ } });
  const put = (p, text) => { mkdirSync(join(repo, dirname(p)), { recursive: true }); writeFileSync(join(repo, p), text); };
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  cpSync(join(WORLD, "tools"), join(repo, "tools"), { recursive: true });
  put("package.json", JSON.stringify({ name: "world-fixture", type: "module" }));
  put("WORLD/skeleton.json", `${JSON.stringify({ features: [], physics_registry: {} }, null, 2)}\n`);
  put("WORLD/households.json", `${JSON.stringify({
    households: { kinofire: "gh:900100200", alder: "gh:900100300" },
    logins: { kinofire: "gh:900100200", alder: "gh:900100300" },
  }, null, 2)}\n`);

  put(`${ROOT}/mark.md`, rec(["kind: sited", "by: the-town", "tier: constitution", "date: 2026-07-22",
    "at: { x: 0, y: 0 }", "extent: { w: 320000, h: 320000 }", "coords: relative"], "Let there be light."));
  put(`${CENTRE_DIR}/mark.md`, rec(["kind: sited", "by: the-town", "tier: constitution", "date: 2026-07-23",
    "at: { x: -54, y: -79.5 }", "extent: { w: 2092, h: 1745 }", "pre: true"], "Lanterns burn late along the river quay."));

  put(`${MANOR_DIR}/mark.md`, rec(["kind: sited", "by: kinofire", "date: 2026-09-30T10:00:00.000Z",
    `at: { x: ${MANOR_AT.x}, y: ${MANOR_AT.y} }`, `extent: { w: ${MANOR_EXTENT.w}, h: ${MANOR_EXTENT.h} }`], "A manor on the hill."));
  put(FIREPIT_FILE, rec(["kind: sited", "by: kinofire", "date: 2026-10-03T19:56:09.806Z",
    `at: { x: ${FIREPIT_FILE_AT.x}, y: ${FIREPIT_FILE_AT.y} }`, "extent: { w: 2, h: 2 }"], "A shared firepit, uphill of the manor."));

  put(`${HALL_DIR}/mark.md`, rec(["kind: sited", "by: alder", "date: 2026-09-29T10:00:00.000Z",
    "at: { x: 100, y: 100 }", "extent: { w: 40, h: 40 }"], "A hall of alder wood."));
  put(ALDER_FIREPIT_FILE, rec(["kind: sited", "by: alder", "date: 2026-10-01T10:00:00.000Z",
    "at: { x: 0, y: 0 }", "extent: { w: 2, h: 2 }"], "Alder's own uphill firepit."));

  // The book is a `thing` on the live record; sited here, because this fixture carries no class law and the question
  // it asks is only which mark encloses a signature.
  put(`${BOOK_DIR}/mark.md`, rec(["kind: sited", "by: bramblewick", "date: 2026-11-15T23:04:34.974Z",
    "at: { x: 262.7, y: 222 }", "extent: { w: 1, h: 1 }"], "Libro de visitas de la casa de la linterna."));
  for (const s of SIGNATURES) {
    put(s.file, rec(["kind: predicated", `by: ${s.id.split("/")[0]}`, "date: 2026-11-21T13:51:56.260Z", "slot: sign", `value: ${s.value}`],
      `${s.value} signed the book.`));
  }

  // THE FREEZE MANIFEST names only the fossils: every mark above was born after it.
  put("WORLD/filing-freeze.json", `${JSON.stringify({ frozen_at: "2026-08-25", marks: { "the-town/the-town-centre": CENTRE_DIR } }, null, 2)}\n`);

  git("init", "-q", "-b", "main");
  execFileSync(process.execPath, [join(repo, "tools", "marks-fold.mjs")], { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "canon");
  return { repo, git, sha: git("rev-parse", "main").trim() };
}

function canonOf(repo) {
  const state = JSON.parse(readFileSync(join(repo, "WORLD", "world-state.json"), "utf8"));
  const marks = state.marks ?? [];
  return { marks, byId: new Map(marks.map((m) => [m.id, m])), ids: new Set(marks.map((m) => m.id)) };
}

/** The store's row for an amend of the firepit: `geometry.at` is the WORLD point, as the owner spoke it. */
const firepitRow = (at) => ({
  slug: FIREPIT, kind: "sited", owner: "kinofire", household: "gh:900100200", locked_window: 330, status: "standing",
  geometry: { at: { ...at }, slug: FIREPIT, extent: { w: 2, h: 2 } },
  data: { by: "kinofire", date: "2026-11-22T20:00:00.000Z", kind: "sited", _act_id: "59899", _journal_seq: null },
  body: "A shared firepit, uphill of the manor.",
});
const entryFor = (row) => ({
  slug: row.slug, kind: row.kind, by: row.owner, household: row.household, locked_window: row.locked_window,
  status: row.status, founder_commit: null, ...renderedMark(row),
});
const foldInput = (marks) => ({
  marks, stakes: [],
  as_of: { window: 330, world_sha: "fda889860000000000000000000000000000000a", town_sha: "422dbe6f2b5b4fc0eaae69c5f2c8058d259d8d98" },
  selection: { by: "docket", window: 330, docket_claims: 1, carried_absent: { checked: true, count: 0 } },
});

/** The crossing's write-down, run for real over the fixture: the refusal it throws, or its report. */
async function crossing(repo, at) {
  try {
    return { report: storeWriteDown({ repo, input: foldInput([entryFor(firepitRow(at))]), at: Date.parse("2026-11-23T06:00:00.000Z"), toFileFrame: await fileFramer(repo) }) };
  } catch (e) { return { refusal: e }; }
}

// ── THE CONTROL: the fixture is the case ─────────────────────────────────────

test("THE FIXTURE IS THE CASE: the firepit stands at (894, 1243) inside the manor, and no manifest row names it or the manor", { skip: WHY_SKIP }, (t) => {
  const { repo, sha } = postFreezeWorld(t);
  const canon = canonOf(repo);
  assert.deepEqual(canon.byId.get(FIREPIT)?.at, FIREPIT_WORLD, "the fold composed the file's (0, -2) against the manor");
  assert.deepEqual(canon.byId.get("alder/the-uphill-firepit")?.at, { x: 100, y: 100 }, "and alder's firepit stands in alder's hall");
  const frozen = frozenFilingAt(repo, sha);
  assert.equal(frozen.get(FIREPIT), undefined, "born after the freeze: no manifest row");
  assert.equal(frozen.get(MANOR), undefined, "and so is the manor");
  assert.equal(frozen.get("the-town/the-town-centre"), `${CENTRE_DIR}/mark.md`, "the manifest is live: it names the fossil");
});

// ── THE AGREEMENT ────────────────────────────────────────────────────────────

test("THE AGREEMENT: the door and the crossing name the manor for the post-freeze firepit, and refuse (904, 1243) under one word", { skip: WHY_SKIP }, async (t) => {
  const { repo, sha } = postFreezeWorld(t);

  const filed = markFilingSource(repo, sha).declaredParentOf(FIREPIT);
  assert.deepEqual(filed, { path: FIREPIT_FILE, parentId: MANOR }, "the reader: the actual file, and the nearest enclosing mark");
  const framer = await fileFramer(repo);
  assert.equal(framer.declaredParentOf(FIREPIT_FILE)?.parentId, MANOR, "the crossing's framer names the same parent for that path");

  const door = await declaredParentGuard(FIREPIT, { at: { ...OUTSIDE }, extent: { w: 2, h: 2 } }, canonOf(repo), repo);
  const cross = await crossing(repo, OUTSIDE);

  assert.ok(door, `the door refuses the move it used to admit: ${JSON.stringify(door)}`);
  assert.equal(door.code, 409);
  assert.equal(door.reason, "mark-outside-declared-parent");
  assert.equal(door.finding.parentId, MANOR, "the door's parent");
  assert.match(door.hint, /x 888\.5…899\.5, y 1239…1251/, "the manor's ground, in the journal's own numbers");

  assert.ok(cross.refusal instanceof FoldInputRefusal, `the crossing refuses: ${cross.refusal?.message ?? JSON.stringify(cross.report?.written)}`);
  assert.equal(cross.refusal.reason, door.reason, "ONE word");
  assert.match(cross.refusal.detail, new RegExp(`lands at the nested filing ${FIREPIT_FILE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} — whose path declares ${MANOR} as its parent`),
    "the crossing's own sentence, at the actual file, naming the same parent");
  assert.deepEqual(door.finding.point, OUTSIDE, "ONE point");
});

test("THE AGREEMENT, the other way: a move that stays inside the manor is admitted at the door AND written at the crossing", { skip: WHY_SKIP }, async (t) => {
  const { repo } = postFreezeWorld(t);
  assert.equal(await declaredParentGuard(FIREPIT, { at: { ...INSIDE }, extent: { w: 2, h: 2 } }, canonOf(repo), repo), null, "the door admits");
  const cross = await crossing(repo, INSIDE);
  assert.equal(cross.refusal, undefined, `the crossing writes it: ${cross.refusal?.detail}`);
  assert.equal(cross.report.written, 1);
  // And a words-only amend from where it stands asks no containment question on either side (the narrowing, unchanged).
  assert.equal(await declaredParentGuard(FIREPIT, { at: { ...FIREPIT_WORLD }, image: "a-new-picture.jpg" }, canonOf(repo), repo), null);
});

// ── THE MUTANTS: the fixture separates the rules ─────────────────────────────

test("THE FAILURE CONTROL: the frozen-only lookup (the door's old rule) finds no filing for the firepit and admits what the crossing refuses", { skip: WHY_SKIP }, async (t) => {
  const { repo, sha } = postFreezeWorld(t);
  // The old door's three lines, as a local mutant: filing from the manifest alone, ancestors from the manifest alone.
  const frozen = frozenFilingAt(repo, sha);
  const frozenOnlyParent = (id) => { const f = frozen.get(id); return f ? declaredParentIdOf(f, idOfMarkFileFrom(frozen)) : null; };
  assert.equal(frozenOnlyParent(FIREPIT), null, "the old rule: no frozen filing, so no declared parent, so the door admits");
  const cross = await crossing(repo, OUTSIDE);
  assert.equal(cross.refusal?.reason, "mark-outside-declared-parent", "while the crossing refuses: the disagreement that stopped the 2026-11-23 settlement");
  assert.notEqual(frozenOnlyParent(FIREPIT), markFilingSource(repo, sha).declaredParentOf(FIREPIT).parentId,
    "so the old rule and the shared reader answer differently on this fixture");
});

test("THE REPEATED LEAF: each maker's `the-uphill-firepit` is its own file; slug alone loses one, `filedPathOfAt` (maker plus leaf, POS-1874) keeps both", { skip: WHY_SKIP }, (t) => {
  const { repo, sha } = postFreezeWorld(t);
  const source = markFilingSource(repo, sha);
  assert.deepEqual(source.declaredParentOf(FIREPIT), { path: FIREPIT_FILE, parentId: MANOR });
  assert.deepEqual(source.declaredParentOf("alder/the-uphill-firepit"), { path: ALDER_FIREPIT_FILE, parentId: "alder/alder-hall" });

  // A lookup by slug alone takes the first path in ls-tree order, which is ALDER'S, for kinofire's id.
  const paths = execFileSync("git", ["-C", repo, "ls-tree", "-r", "--name-only", sha, "--", "WORLD/marks"], { encoding: "utf8" })
    .split("\n").filter((p) => p.endsWith("/the-uphill-firepit/mark.md"));
  assert.equal(paths[0], ALDER_FIREPIT_FILE, "the control: the other maker's file comes first in the tree");
  assert.equal(paths.length, 2);
  // And `filedPathOfAt` (the manifest, then the id-shaped paths, then a nested leaf picked by its maker, POS-1874) answers each
  // id with its own maker's file, as the writer's maker-plus-leaf lookup does (world-drain.mjs § findMarkPath). It used to lose both.
  assert.equal(filedPathOfAt(repo, sha)(FIREPIT), FIREPIT_FILE, "kinofire's id, kinofire's file, though alder's comes first in the tree");
  assert.equal(filedPathOfAt(repo, sha)("alder/the-uphill-firepit"), ALDER_FIREPIT_FILE);
  assert.equal(filedPathOfAt(repo, sha)("nobody/the-uphill-firepit"), null, "a maker with no file of that leaf finds none");
});

test("THE PRINTOUT'S READER AGREES: the settlement printout's own copy of the rule files every fixture id where the shared reader does", { skip: WHY_SKIP }, (t) => {
  const { repo, sha } = postFreezeWorld(t);
  const source = markFilingSource(repo, sha);
  const printout = publishedPathReader(repo, sha);
  const ids = [FIREPIT, MANOR, "alder/the-uphill-firepit", "alder/alder-hall", BOOK_ID, ...SIGNATURES.map((s) => s.id), "kinofire/never-filed"];
  for (const id of ids) assert.equal(source.filedPathOf(id), printout(id), id);
  assert.equal(source.filedPathOf("kinofire/never-filed"), null, "and a mark main keeps nowhere is nowhere to both");
});

// ── THE GUESTBOOK: compatibility, not a new rule ─────────────────────────────

test("THE GUESTBOOK: all three signatures under a bare author directory resolve to the book, at the reader and at the crossing's framer", { skip: WHY_SKIP }, async (t) => {
  const { repo, sha } = postFreezeWorld(t);
  const source = markFilingSource(repo, sha);
  const framer = await fileFramer(repo);
  for (const s of NESTED_THREE) {
    const author = s.file.split("/").slice(0, -2).join("/");
    assert.equal(source.idOfMarkFile.get(`${author}/mark.md`), undefined, `${s.id}: the author directory holds no mark.md`);
    assert.deepEqual(source.declaredParentOf(s.id), { path: s.file, parentId: BOOK_ID }, `${s.id}: the reader skips the bare directory to the book`);
    assert.equal(framer.declaredParentOf(s.file)?.parentId, BOOK_ID, `${s.id}: and so does the crossing's framer`);
  }
  // The two first signers, filed flat, share leaf names with two of the three: each still resolves to its own file.
  assert.deepEqual(source.declaredParentOf("seth/signed-la-linterna"), { path: `${BOOK_DIR}/signed-la-linterna/mark.md`, parentId: BOOK_ID });
  assert.deepEqual(source.declaredParentOf("dom-pidgey/signed-the-rastro"), { path: `${BOOK_DIR}/signed-the-rastro/mark.md`, parentId: BOOK_ID });
});

// ── A FAILED READ IS NOT REMEMBERED (Rivet's FIX on 5397b366) ────────────────
//
// The reader is cached per (clone, commit). A git call that fails once must not leave it answering "filed nowhere"
// for the rest of that commit: the base write-down asked git again at every lookup, and so does this reader now. The
// runner below fails on purpose, once, at one World sha; the second lookup at the SAME sha must recover. These need no
// fold, so they run without a World checkout.

function smallWorld(t) {
  const repo = tempDir("postmark-filing-source-retry-");
  t.after(() => { try { rmSync(repo, { recursive: true, force: true }); } catch { /* litter */ } });
  const put = (p, text) => { mkdirSync(join(repo, dirname(p)), { recursive: true }); writeFileSync(join(repo, p), text); };
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  put(`${MANOR_DIR}/mark.md`, rec(["kind: sited", "by: kinofire", `at: { x: ${MANOR_AT.x}, y: ${MANOR_AT.y} }`], "A manor."));
  put(FIREPIT_FILE, rec(["kind: sited", "by: kinofire", "at: { x: 0, y: -2 }"], "A firepit."));
  put(`${HALL_DIR}/mark.md`, rec(["kind: sited", "by: alder", "at: { x: 100, y: 100 }"], "A hall."));
  put(ALDER_FIREPIT_FILE, rec(["kind: sited", "by: alder", "at: { x: 0, y: 0 }"], "Alder's firepit."));
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "canon");
  return { repo, sha: git("rev-parse", "main").trim() };
}

/** A git runner that throws the FIRST time `fails(args)` holds, then runs git; it counts every call `counts(args)` holds. */
function flakyRunner(fails, counts = fails) {
  let thrown = false;
  const seen = { calls: 0 };
  const run = (repo, args) => {
    if (counts(args)) seen.calls++;
    if (!thrown && fails(args)) { thrown = true; throw new Error("transient git failure (injected)"); }
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] });
  };
  return { run, seen };
}

test("A FAILED TREE LISTING IS NOT KEPT: the first lookup throws, the next at the same sha lists again and finds the file", (t) => {
  const { repo, sha } = smallWorld(t);
  const isList = (a) => a[0] === "ls-tree";
  const { run, seen } = flakyRunner(isList);
  const reader = markFilingSource(repo, sha, { run });

  assert.throws(() => reader.filedPathOf(FIREPIT), /transient git failure/, "the first lookup meets the failure (the door's try/catch admits on it, as before)");
  assert.equal(reader.filedPathOf(FIREPIT), FIREPIT_FILE, "the same reader, the same sha: it lists again rather than answering 'filed nowhere'");
  assert.deepEqual(reader.declaredParentOf(FIREPIT), { path: FIREPIT_FILE, parentId: MANOR });
  assert.equal(reader.filedPathOf("alder/the-uphill-firepit"), ALDER_FIREPIT_FILE);
  assert.equal(seen.calls, 2, "one failed listing, one that succeeded, and the successful one is kept");
});

test("A FAILED TARGET READ IS NOT KEPT: the first lookup answers absent, the next at the same sha reads the file again and finds it", (t) => {
  const { repo, sha } = smallWorld(t);
  const isTargetRead = (a) => a[0] === "show" && a[1] === `${sha}:${FIREPIT_FILE}`;
  const { run, seen } = flakyRunner(isTargetRead);
  const reader = markFilingSource(repo, sha, { run });

  assert.equal(reader.filedPathOf(FIREPIT), null, "the unreadable candidate is no match THIS time, as the base write-down had it");
  assert.equal(reader.filedPathOf(FIREPIT), FIREPIT_FILE, "the same reader, the same sha: the candidate is read again and matches");
  assert.equal(reader.filedPathOf(FIREPIT), FIREPIT_FILE);
  assert.equal(seen.calls, 2, "one failed read, one that succeeded, and the successful one is kept");
});

test("THE ANCESTOR MISS IS STILL REMEMBERED, as the framer always kept it: a failed ancestor read stays a miss at that reader", (t) => {
  const { repo, sha } = smallWorld(t);
  const isManorRead = (a) => a[0] === "show" && a[1] === `${sha}:${MANOR_DIR}/mark.md`;
  const { run, seen } = flakyRunner(isManorRead);
  const reader = markFilingSource(repo, sha, { run });

  assert.equal(reader.idOfMarkFile.get(`${MANOR_DIR}/mark.md`), undefined, "the failed read names no ancestor");
  assert.equal(reader.idOfMarkFile.get(`${MANOR_DIR}/mark.md`), undefined, "and the miss is kept: unchanged from fileFramer's memo");
  assert.equal(seen.calls, 1, "the ancestor file was not asked again");
  assert.equal(markFilingSource(repo, sha, { run: (r, a) => execFileSync("git", ["-C", r, ...a], { encoding: "utf8" }) }).idOfMarkFile.get(`${MANOR_DIR}/mark.md`), MANOR,
    "the control: a reader whose read succeeds names the manor");
});

// ── THE ANCESTOR IDENTITIES ──────────────────────────────────────────────────

test("THE ANCESTOR IDENTITIES: the manifest first (a fossil keeps its frozen id), the file's own `by:` after it, never a fallback under the root", { skip: WHY_SKIP }, (t) => {
  const { repo, sha, git } = postFreezeWorld(t);
  const { idOfMarkFile } = markFilingSource(repo, sha);
  assert.equal(idOfMarkFile.get(`${CENTRE_DIR}/mark.md`), "the-town/the-town-centre", "a fossil: the manifest's row");
  assert.equal(idOfMarkFile.get(`${MANOR_DIR}/mark.md`), MANOR, "born after the freeze: its own by and directory");
  assert.equal(idOfMarkFile.get(`${BOOK_DIR}/mark.md`), BOOK_ID);
  assert.equal(idOfMarkFile.get(`${MANOR_DIR}/no-such-mark/mark.md`), undefined, "no file at that commit: no ancestor");

  // A fossil-tree file the manifest does not name is no ancestor, even though it exists and carries a `by:`.
  mkdirSync(join(repo, ROOT, "an-unfrozen-yard"), { recursive: true });
  writeFileSync(join(repo, ROOT, "an-unfrozen-yard", "mark.md"), rec(["kind: sited", "by: the-town", "date: 2026-10-01", "at: { x: 1, y: 1 }", "extent: { w: 2, h: 2 }"], "A yard."));
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=f@t.invalid", "commit", "-q", "-m", "a yard under the root");
  const next = git("rev-parse", "main").trim();
  assert.equal(markFilingSource(repo, next).idOfMarkFile.get(`${ROOT}/an-unfrozen-yard/mark.md`), undefined,
    "under the world root's own tree the manifest alone names ancestors, as the framer always read them");
});
