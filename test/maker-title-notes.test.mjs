// maker-title-notes.test.mjs — EVERY NEW NOTE ON ANOTHER HOUSEHOLD'S MARK FILES UNDER ITS MAKER'S NAME, THEN ITS TITLE (POS-1874).
//
//   node --test test/maker-title-notes.test.mjs
//
// Darko, 2026-12-26, POS-1874/always-name-plus-title: "yeah always". Notes already filed stay where they are. The rule is
// world-journal.mjs § makerFolderRule, asked by pathFor after Gate A; the settlement asks it in store-writedown.mjs § filingHolds,
// the door in world.mjs § doorNotePlace; the door's lookup (§ filedPathOfAt) reads a nested file's maker from the file, as the
// writer does (world-drain.mjs § findMarkPath). These are the pure halves and a real git tree; settlement-printout.test.mjs test 6
// prints the case through the real printout.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { doorNoteRule, filedPathOfAt, isPublishedPathAt, makerFolderRule, marksBeneathAt, pathFor, resetPathIndex } from "../src/world-journal.mjs";
import { filingAt, inFilingOrder } from "../src/world-filing-order.mjs";
import { noteHouseIn } from "../src/households.mjs";
import { TOWN_CLAIMANT, TOWN_HOUSEHOLD_BY_NAME } from "../world2/tools/materialize.mjs";
import { loadMarks } from "../src/world-pins/tools/marks-fold.mjs";
import { filingHolds } from "../src/store-writedown.mjs";
import { writeDownHousehold } from "../src/world-drain.mjs";
import { printedDelta } from "../world2/tools/settlement-printout.mjs";
import { sealedFilingHeld, filingHeldWords } from "../world2/tools/settlement-decides.mjs";

// the guest book: bramblewick's (hh:bramble), and two visitors of other houses who both sign it "signed-the-book"
const BOOK = "bramblewick/the-guest-book";
const BOOK_DIR = "WORLD/marks/bramblewick/the-guest-book";
const HOUSES = { bramblewick: "hh:bramble", "bramble-kin": "hh:bramble", pili: "hh:pili", beck: "hh:beck" };
// the planner's `houseOf`: as households.mjs § noteHouseIn answers, a handle no house holds being its own (`solo:<handle>`)
const houseOf = (h) => (h ? HOUSES[h] ?? `solo:${h}` : null);
const note = (by, slug = "signed-the-book", parent = BOOK) => ({ id: `${by}/${slug}`, by, slug, kind: "predicated", parent_id: parent });
const rule = ({ records = new Set(), houses = HOUSES, onHold = null } = {}) => makerFolderRule({
  householdOf: (h) => houses[h] ?? null,
  parentHouseholdOf: (pid) => houses[String(pid).split("/")[0]] ?? null,
  isRecordDir: (dir) => records.has(`${dir}/mark.md`),
  onHold,
});
const plan = (rec, opts = {}) => pathFor(rec, { parentPathOf: (pid) => (pid === BOOK ? BOOK_DIR : null), notePlace: rule(opts), ...opts.extra });

test("TWO MAKERS, ONE TITLE, ANOTHER HOUSEHOLD'S MARK: both file under their maker's name, the first as well as the second", () => {
  assert.equal(plan(note("pili")), `${BOOK_DIR}/pili/signed-the-book/mark.md`, "the first signer, nested though nothing is taken");
  assert.equal(plan(note("beck")), `${BOOK_DIR}/beck/signed-the-book/mark.md`, "the second, beside it, never on it");
  assert.notEqual(plan(note("pili")), plan(note("beck")));
});

test("THE PARENT'S OWN HOUSEHOLD keeps the title path; a sited mark and a spark never take the note rule", () => {
  assert.equal(plan(note("bramble-kin", "a-page")), `${BOOK_DIR}/a-page/mark.md`, "a housemate's note on its own house's mark");
  assert.equal(pathFor({ id: "pili/a-lamp", by: "pili", slug: "a-lamp", kind: "sited", parent_id: BOOK }, { parentPathOf: () => BOOK_DIR, notePlace: rule() }),
    "WORLD/marks/pili/a-lamp/mark.md", "a sited mark files at its id, as before");
  assert.equal(pathFor({ id: "pili/a-spark", by: "pili", slug: "a-spark", kind: "spark", parent_id: BOOK }, { parentPathOf: () => BOOK_DIR, notePlace: rule() }),
    "WORLD/marks/pili/a-spark/mark.md", "a spark keeps its own-id branch");
  assert.equal(pathFor(note("pili"), { parentPathOf: () => BOOK_DIR }), `${BOOK_DIR}/signed-the-book/mark.md`,
    "a caller that supplies no rule plans as before (the title path)");
});

test("HELD, NEVER GUESSED: an unresolved house, an unresolved parent, and a maker folder that is itself a record", () => {
  const why = [];
  const onHold = (r, reason) => why.push([r.id, reason]);
  assert.equal(plan(note("stranger"), { onHold }), null, "a maker no house can be told for");
  assert.equal(plan(note("pili", "x", "nobody/a-mark"), { onHold }), null, "a parent the resolver cannot place is no filing (POS-1212), unchanged");
  assert.equal(pathFor(note("pili", "y", "ghost/a-mark"), { parentPathOf: () => "WORLD/marks/ghost/a-mark", notePlace: rule({ onHold }) }), null,
    "a parent whose house cannot be told");
  assert.equal(plan(note("pili"), { records: new Set([`${BOOK_DIR}/pili/mark.md`]), onHold }), null,
    "a record at <parent dir>/<maker>/ would become the note's parent: held");
  assert.deepEqual(why, [["stranger/signed-the-book", "household-unresolved"], ["pili/y", "household-unresolved"], ["pili/signed-the-book", "maker-folder-is-a-record"]]);
});

test("GATE A: a note already filed by its title alone keeps its file, amended or not; the freeze's path wins too", () => {
  const legacy = `${BOOK_DIR}/signed-the-book/mark.md`;
  assert.equal(pathFor(note("pili"), { publishedPathOf: (id) => (id === "pili/signed-the-book" ? legacy : null), parentPathOf: () => BOOK_DIR, notePlace: rule() }), legacy,
    "pili's old title-only filing is not moved");
});

test("THE SETTLEMENT'S PLANNER asks the same rule: two new signers in one batch, both nested, neither held, neither on the other", () => {
  const batch = ["pili", "beck"].map((by) => ({ id: `${by}/signed-the-book`, by, slug: "signed-the-book", kind: "predicated", household: HOUSES[by],
    fileRec: { kind: "predicated", parent_id: BOOK } }));
  const { planPath, holds } = filingHolds(batch, {
    publishedPathOf: (id) => (id === BOOK ? `${BOOK_DIR}/mark.md` : null),
    canonBytesAt: (path) => (path === `${BOOK_DIR}/mark.md` ? "---\nkind: sited\nby: bramblewick\n---\nthe book\n" : null),
    houseOf,
  });
  assert.equal(holds.size, 0, JSON.stringify([...holds]));
  assert.deepEqual(batch.map((m) => planPath(m)), [`${BOOK_DIR}/pili/signed-the-book/mark.md`, `${BOOK_DIR}/beck/signed-the-book/mark.md`]);
  // and without the store's houses, the planner plans as before (a caller that has not been given the rule's facts)
  assert.equal(filingHolds(batch, { publishedPathOf: (id) => (id === BOOK ? `${BOOK_DIR}/mark.md` : null) }).planPath(batch[0]), `${BOOK_DIR}/signed-the-book/mark.md`);
});

test("THE SETTLEMENT HOLDS a note whose maker folder main already holds as a record, and names why", () => {
  const m = { id: "pili/signed-the-book", by: "pili", slug: "signed-the-book", kind: "predicated", household: "hh:pili", fileRec: { kind: "predicated", parent_id: BOOK } };
  const { holds } = filingHolds([m], {
    publishedPathOf: (id) => (id === BOOK ? `${BOOK_DIR}/mark.md` : null),
    canonBytesAt: (path) => (path === `${BOOK_DIR}/mark.md` || path === `${BOOK_DIR}/pili/mark.md` ? "---\nkind: predicated\nby: bramblewick\n---\nx\n" : null),
    houseOf,
  });
  assert.equal(holds.get(m.id)?.crossing_output, "maker-folder-is-a-record");
  const [sealed] = sealedFilingHeld([...holds.values()]);
  assert.deepEqual(sealed, { slug: "signed-the-book", held: "maker-folder-is-a-record", path: null, declared_parent: BOOK }, "sealed as a no-filing hold, never a collision");
  assert.match(filingHeldWords({ ...sealed, slug: m.id }), /its maker's folder under bramblewick\/the-guest-book is itself a mark/);
  assert.match(filingHeldWords({ slug: m.id, held: "household-unresolved", declared_parent: BOOK }), /household cannot be told/);
});

test("THE RETRY: a note held under the title-only rule, unchanged, is planned under its maker's name and printed at the next settlement; a filed note is not replayed", () => {
  const LEGACY = `${BOOK_DIR}/signed-the-book/mark.md`;
  const row = (by) => ({ id: `${by}/signed-the-book`, by, slug: "signed-the-book", kind: "predicated", household: HOUSES[by] ?? `solo:${by}`,
    fileRec: { kind: "predicated", parent_id: BOOK } });
  const [ash, pili] = [row("ash"), row("pili")];
  const { planPath, holds } = filingHolds([ash, pili], {
    publishedPathOf: (id) => ({ [BOOK]: `${BOOK_DIR}/mark.md`, "ash/signed-the-book": LEGACY })[id] ?? null,
    canonBytesAt: (path) => ({ [`${BOOK_DIR}/mark.md`]: "---\nkind: sited\nby: bramblewick\n---\nthe book\n", [LEGACY]: "---\nkind: predicated\nby: ash\n---\nash\n" })[path] ?? null,
    houseOf,
  });
  assert.equal(holds.size, 0, "pili's note no longer meets ash's file");
  assert.equal(planPath(ash), LEGACY, "ash's filed note keeps its file (Gate A)");
  assert.equal(planPath(pili), `${BOOK_DIR}/pili/signed-the-book/mark.md`, "pili's held note is planned under its maker's name");
  // the printout's delta (settlement-printout.mjs § printedDelta, 095): P held pili's (the old collision), S does not; neither version moved
  const P = [{ slug: ash.id, digest: "a1" }, { slug: pili.id, digest: "p1" }], S = [{ slug: ash.id, digest: "a1" }, { slug: pili.id, digest: "p1" }];
  assert.deepEqual(printedDelta(P, S, { pHeld: new Set([pili.id]) }), { changed: [pili.id], removed: [] },
    "pili's is printed now, though its version did not change; ash's filed, unchanged note is not written again");
  assert.deepEqual(printedDelta(P, [{ slug: ash.id, digest: "a1" }, { slug: pili.id, digest: "p2" }], { pHeld: new Set([pili.id]) }), { changed: [pili.id], removed: [] },
    "superseded while held: the one written is S's current version, once");
  assert.deepEqual(printedDelta(P, S, { pHeld: new Set([pili.id]), sHeld: new Set([pili.id]) }), { changed: [], removed: [] }, "still held: still not");
});

test("THE WRITER (world-drain.mjs § writeDownHousehold, its findMarkPath) resolves each full id: a new note lands where planned, an amend keeps its own file, nothing is overwritten", (t) => {
  const repo = tempDir("pos1874-writer-");
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const env = { ...process.env, GIT_AUTHOR_NAME: "seed", GIT_AUTHOR_EMAIL: "seed@example.invalid", GIT_COMMITTER_NAME: "seed", GIT_COMMITTER_EMAIL: "seed@example.invalid" };
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const rec = (by, body) => `---\nkind: predicated\nby: ${by}\ndate: 2026-08-01\nparent_id: ${BOOK}\nslot: sign\nvalue: ${by}\n---\n\n${body}\n`;
  const put = (path, text) => { mkdirSync(join(repo, path, ".."), { recursive: true }); writeFileSync(join(repo, path), text); };
  const LEGACY = `${BOOK_DIR}/signed-the-book/mark.md`, PILI = `${BOOK_DIR}/pili/signed-the-book/mark.md`, BECK = `${BOOK_DIR}/beck/signed-the-book/mark.md`;
  put(`${BOOK_DIR}/mark.md`, "---\nkind: sited\nby: bramblewick\ndate: 2026-08-01\n---\n\nthe book\n");
  put(LEGACY, rec("ash", "ash signed, long ago"));
  put(PILI, rec("pili", "pili signed"));
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "the book, signed twice");
  const up = (by, path, body) => ({ id: `${by}/signed-the-book`, by, slug: "signed-the-book", path,
    fileRec: { kind: "predicated", by, date: "2026-11-24", parent_id: BOOK, slot: "sign", value: by }, body });
  const write = (household, u) => writeDownHousehold(repo, { household, upserts: [u], removals: [] }, { whenIso: "2026-11-24T20:00:00.000Z", message: `pos-1874 ${household}` });
  // beck, new: lands at the nested path the plan gives, beside pili's, never on it
  assert.deepEqual(write("beck", up("beck", BECK, "beck signed")).touched.map((x) => [x.op, x.path, x.kept_filing ?? null]), [["write", BECK, null]]);
  // pili amends, under a plan that (wrongly) says the title path: the writer finds pili's own file by maker and leaf and keeps it
  assert.deepEqual(write("pili", up("pili", LEGACY, "pili signed, amended")).touched.map((x) => [x.op, x.path, x.kept_filing ?? null]), [["write", PILI, PILI]]);
  // ash amends, under a plan that says a nested path: ash's legacy title-only file is ash's, and stays where it is
  assert.deepEqual(write("ash", up("ash", `${BOOK_DIR}/ash/signed-the-book/mark.md`, "ash, amended")).touched.map((x) => [x.op, x.path, x.kept_filing ?? null]), [["write", LEGACY, LEGACY]]);
  const filesOn = (branch) => git("ls-tree", "-r", "--name-only", branch, "--", BOOK_DIR).split("\n").filter(Boolean).sort();
  assert.deepEqual(filesOn("draft/beck"), [`${BOOK_DIR}/mark.md`, BECK, PILI, LEGACY].sort());
  assert.match(git("show", `draft/beck:${PILI}`), /\npili signed$/, "pili's bytes, untouched by beck's write");
  assert.match(git("show", `draft/pili:${PILI}`), /pili signed, amended/);
  assert.match(git("show", `draft/pili:${LEGACY}`), /ash signed, long ago/, "and ash's file, untouched by pili's");
  assert.match(git("show", `draft/ash:${LEGACY}`), /ash, amended/);
  assert.deepEqual(filesOn("draft/ash"), [`${BOOK_DIR}/mark.md`, PILI, LEGACY].sort(), "no second file for ash");
});

test("THE DOOR'S LOOKUP resolves each full id beside a legacy title-only file, and knows a record-bearing maker folder", (t) => {
  const repo = tempDir("pos1874-");
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  git("init", "-q"); git("config", "user.name", "fixture"); git("config", "user.email", "fixture@example.invalid");
  const put = (path, by) => { mkdirSync(join(repo, path, ".."), { recursive: true }); writeFileSync(join(repo, path), `---\nkind: predicated\nby: ${by}\n---\nsigned\n`); };
  put(`${BOOK_DIR}/mark.md`, "bramblewick");
  put(`${BOOK_DIR}/signed-the-book/mark.md`, "ash");                    // the legacy, title-only signature: unmoved
  put(`${BOOK_DIR}/pili/signed-the-book/mark.md`, "pili");              // two new ones, under their makers' names
  put(`${BOOK_DIR}/beck/signed-the-book/mark.md`, "beck");
  git("add", "."); git("commit", "-q", "-m", "the book");
  resetPathIndex();
  const sha = git("rev-parse", "HEAD");
  const filed = filedPathOfAt(repo, sha);
  assert.equal(filed("ash/signed-the-book"), `${BOOK_DIR}/signed-the-book/mark.md`, "the legacy file, its own maker's");
  assert.equal(filed("pili/signed-the-book"), `${BOOK_DIR}/pili/signed-the-book/mark.md`);
  assert.equal(filed("beck/signed-the-book"), `${BOOK_DIR}/beck/signed-the-book/mark.md`);
  assert.equal(filed("dom/signed-the-book"), null, "a maker with no file of that title finds none, never another's");
  const onMain = isPublishedPathAt(repo, sha);
  assert.equal(onMain(`${BOOK_DIR}/mark.md`), true);
  assert.equal(onMain(`${BOOK_DIR}/pili/mark.md`), false, "pili's folder is no record");
  // and the door's own rule (the one the preview, the write and the drafts view ask) for a third signer, against this tree: nested,
  // the legacy and the other two untouched; a handle no house holds is its own house, as the settlement stores it
  const registry = (h) => (h === "bramblewick" ? "hh:bramble" : `solo:${h}`);
  const door = (houseOf) => doorNoteRule(repo, sha, { houseOf, parentMakerOf: (pid) => String(pid).split("/")[0] });
  assert.equal(pathFor(note("dom"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door(registry) }),
    `${BOOK_DIR}/dom/signed-the-book/mark.md`);
  assert.equal(pathFor(note("bramblewick", "a-page"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door(registry) }),
    `${BOOK_DIR}/a-page/mark.md`, "the parent's own maker keeps the title path");
  assert.equal(pathFor(note("dom"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door(null) }), null,
    "a registry the door cannot read tells no house: no path, never a guess");
  put(`${BOOK_DIR}/dom/mark.md`, "bramblewick"); git("add", "."); git("commit", "-q", "-m", "a mark named dom under the book");
  const sha2 = git("rev-parse", "HEAD");
  assert.equal(pathFor(note("dom"), { publishedPathOf: filedPathOfAt(repo, sha2), parentPathOf: () => BOOK_DIR,
    notePlace: doorNoteRule(repo, sha2, { houseOf: registry, parentMakerOf: (pid) => String(pid).split("/")[0] }) }), null,
    "dom's folder is a record on main: held, never nested under it");
});

// ── THE REVIEW'S FIX (POS-1874, review of e9c5168e; Bevel's batched fix, 2026-12-27) ─────────────────────────────────────────────────

// A tree in a bottle: the book (bramblewick's, sited) and whatever notes a case files under it, committed on main.
const SITED_BOOK = "---\nkind: sited\nby: bramblewick\ndate: 2026-08-01\nat: { x: 0, y: 0 }\nextent: { w: 4, h: 4 }\n---\n\nthe guest book\n";
const signed = (by, value = by) => `---\nkind: predicated\nby: ${by}\ndate: 2026-11-24\nslot: sign\nvalue: ${value}\n---\n\n${by} signed\n`;
function bookTree(t, files) {
  const repo = tempDir("pos1874-fix-");
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const env = { ...process.env, GIT_AUTHOR_NAME: "seed", GIT_AUTHOR_EMAIL: "seed@example.invalid", GIT_COMMITTER_NAME: "seed", GIT_COMMITTER_EMAIL: "seed@example.invalid" };
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const put = (path, text) => { mkdirSync(join(repo, path, ".."), { recursive: true }); writeFileSync(join(repo, path), text); };
  put(`${BOOK_DIR}/mark.md`, SITED_BOOK);
  for (const [path, text] of Object.entries(files)) put(path, text);
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "the book");
  resetPathIndex();
  return { repo, git, put, sha: git("rev-parse", "HEAD"), loaded: () => loadMarks(join(repo, "WORLD", "marks")).filter((m) => m?.id && !m._error) };
}
const KIN_PILI = "bramble-kin/pili";                       // a housemate's note on the book, titled with pili's handle
const PILI_SIGNED = "pili/signed-the-book";
const PILI_FILE = `${BOOK_DIR}/pili/signed-the-book/mark.md`;
const row = (id, kind = "predicated", parent = BOOK) => { const [by, slug] = id.split("/"); return { id, by, slug, kind, household: houseOf(by), fileRec: { kind, parent_id: parent } }; };

test("THE OTHER SIDE OF THE MAKER FOLDER, ON MAIN (finding 1): a housemate's note titled `pili` is held, never filed over pili's folder; pili's note keeps its parent and slot", (t) => {
  const tree = bookTree(t, { [PILI_FILE]: signed("pili") });
  const filed = filedPathOfAt(tree.repo, tree.sha);
  const canonBytesAt = (path) => { try { return tree.git("show", `${tree.sha}:${path}`); } catch { return null; } };
  // the settlement's planner
  const { planPath, holds } = filingHolds([row(KIN_PILI)], { publishedPathOf: filed, canonBytesAt, houseOf, marksBeneathOnMain: marksBeneathAt(tree.repo, tree.sha) });
  assert.equal(planPath(row(KIN_PILI)), null, "no path");
  assert.equal(holds.get(KIN_PILI)?.crossing_output, "title-is-a-maker-folder");
  assert.match(filingHeldWords({ slug: KIN_PILI, held: "title-is-a-maker-folder", declared_parent: BOOK }), /names a maker's folder under bramblewick\/the-guest-book that already holds notes/);
  assert.deepEqual(sealedFilingHeld([...holds.values()]).map((h) => h.held), ["title-is-a-maker-folder"], "sealed as a no-filing hold, never a collision");
  // the door and the drafts view (one rule): the same note has no `dir`
  const door = doorNoteRule(tree.repo, tree.sha, { houseOf, parentMakerOf: (pid) => String(pid).split("/")[0] });
  assert.equal(pathFor(note("bramble-kin", "pili"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door }), null);
  // an ordinary housemate's note still files by its title, and the forward hold is unchanged (the folder is no record)
  assert.equal(pathFor(note("bramble-kin", "a-page"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door }), `${BOOK_DIR}/a-page/mark.md`);
  assert.equal(pathFor(note("pili", "a-second-word"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door }), `${BOOK_DIR}/pili/a-second-word/mark.md`,
    "pili's next note joins pili's folder");
  // what the hold keeps: the World's loader reads pili's note as the book's, slot `sign`
  const pili = () => tree.loaded().find((m) => m.id === PILI_SIGNED);
  assert.deepEqual({ parent: pili().parent, slot: pili().slot }, { parent: BOOK, slot: "sign" });
  // and what it prevents (the control): the housemate's file at the plain path would silently re-parent pili's note, for good
  tree.put(`${BOOK_DIR}/pili/mark.md`, signed("bramble-kin", "kin"));
  assert.deepEqual({ parent: pili().parent, slot: pili().slot }, { parent: KIN_PILI, slot: "sign" }, "the loader takes the nearest folder holding a mark.md");
});

test("THE OTHER SIDE OF THE MAKER FOLDER, IN ONE BATCH (finding 1): pili's nested note and a housemate's note titled `pili`, in either order: the plain note is held, pili's files nested", () => {
  const publishedPathOf = (id) => (id === BOOK ? `${BOOK_DIR}/mark.md` : null);
  const canonBytesAt = (path) => (path === `${BOOK_DIR}/mark.md` ? SITED_BOOK : null);
  for (const order of [[PILI_SIGNED, KIN_PILI], [KIN_PILI, PILI_SIGNED]]) {
    const batch = order.map((id) => row(id));
    const { planPath, holds } = filingHolds(batch, { publishedPathOf, canonBytesAt, houseOf, marksBeneathOnMain: () => false });
    assert.deepEqual([...holds.entries()].map(([id, h]) => [id, h.crossing_output]), [[KIN_PILI, "title-is-a-maker-folder"]], `order ${order.join(", ")}`);
    assert.equal(planPath(batch.find((m) => m.id === PILI_SIGNED)), PILI_FILE, `order ${order.join(", ")}: pili's note nested`);
  }
  // a batch that holds no maker's note under that title files the housemate's note by its title, as before
  const alone = filingHolds([row(KIN_PILI)], { publishedPathOf, canonBytesAt, houseOf, marksBeneathOnMain: () => false });
  assert.equal(alone.holds.size, 0);
  assert.equal(alone.planPath(row(KIN_PILI)), `${BOOK_DIR}/pili/mark.md`);
});

test("ONE DERIVER FOR EVERY ROAD (finding 2): noteHouseIn answers the house, its own `solo:` for a handle no house holds, and the town by materialize's own name", () => {
  const registry = { schema_version: 2, households: { bramble: { name: "Bramble", residents: ["bramblewick", "bramble-kin"] } } };
  const h = noteHouseIn(registry, {});
  assert.equal(h("bramblewick"), "hh:bramble");
  assert.equal(h("bramble-kin"), "hh:bramble");
  assert.equal(h("pili"), "solo:pili");
  assert.equal(h(TOWN_CLAIMANT), TOWN_HOUSEHOLD_BY_NAME, "the town by name, as ownerHouseholdFor names it");
  assert.equal(h(""), null);
  // the planner asks it of the maker AND of the parent's maker, never a row's stored `household`: a stale row changes nothing
  const stale = { ...row(PILI_SIGNED), household: "hh:bramble" };
  const { planPath } = filingHolds([stale], { publishedPathOf: (id) => (id === BOOK ? `${BOOK_DIR}/mark.md` : null), canonBytesAt: () => null, houseOf: h });
  assert.equal(planPath(stale), PILI_FILE);
});

test("THE SNAPSHOT'S FILING FORECAST (finding 3): a note absent from law_sha is forecast where the printout files it, so the fold's order is the loader's on the printed tree; the next snapshot's Gate A keeps it", (t) => {
  // owner's house, with owner's own note filed by its title; zed (another house) leaves a note titled `a-note` after law_sha
  const HOUSE = "WORLD/marks/owner/the-house";
  const tree = bookTree(t, {
    [`${HOUSE}/mark.md`]: "---\nkind: sited\nby: owner\ndate: 2026-08-01\nat: { x: 10, y: 10 }\nextent: { w: 4, h: 4 }\n---\n\nthe house\n",
    [`${HOUSE}/m-note/mark.md`]: signed("owner"),
  });
  const records = [
    { id: "owner/the-house", by: "owner", slug: "the-house", kind: "sited", parent: null },
    { id: "owner/m-note", by: "owner", slug: "m-note", kind: "predicated", parent: "owner/the-house" },
    { id: "zed/a-note", by: "zed", slug: "a-note", kind: "predicated", parent: "owner/the-house" },
  ];
  const ids = (rs) => rs.map((r) => r.id).filter((id) => records.some((x) => x.id === id));
  const law = filingAt(tree.repo, tree.sha);
  const forecast = ids(inFilingOrder(records, law, { houseOf }));
  // the printout files zed's note under zed's name; the loader then walks the printed tree
  tree.put(`${HOUSE}/zed/a-note/mark.md`, signed("zed"));
  tree.git("add", "-A"); tree.git("commit", "-qm", "the printout");
  const walked = ids(tree.loaded());
  assert.deepEqual(forecast, ["owner/the-house", "owner/m-note", "zed/a-note"]);
  assert.deepEqual(forecast, walked, "the forecast is the printed tree's own order");
  assert.notDeepEqual(ids(inFilingOrder(records, law)), walked, "the title-only forecast (no facts) is the order inversion --published reported");
  // the next snapshot: its law_sha files the note, so Gate A answers its filing and the order stands
  const next = filingAt(tree.repo, tree.git("rev-parse", "HEAD"));
  assert.equal(next.filed.get("zed/a-note"), `${HOUSE}/zed/a-note`);
  assert.deepEqual(ids(inFilingOrder(records, next, { houseOf })), walked);
  assert.deepEqual(ids(inFilingOrder(records, next)), walked, "and with no facts at all, the filing alone gives it");
});
