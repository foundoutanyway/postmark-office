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
import { doorNoteRule, filedPathOfAt, isPublishedPathAt, makerFolderRule, pathFor, resetPathIndex } from "../src/world-journal.mjs";
import { filingHolds } from "../src/store-writedown.mjs";
import { writeDownHousehold } from "../src/world-drain.mjs";
import { printedDelta } from "../world2/tools/settlement-printout.mjs";
import { sealedFilingHeld, filingHeldWords } from "../world2/tools/settlement-decides.mjs";

// the guest book: bramblewick's (hh:bramble), and two visitors of other houses who both sign it "signed-the-book"
const BOOK = "bramblewick/the-guest-book";
const BOOK_DIR = "WORLD/marks/bramblewick/the-guest-book";
const HOUSES = { bramblewick: "hh:bramble", "bramble-kin": "hh:bramble", pili: "hh:pili", beck: "hh:beck" };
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
    parentHouseholdOf: (id) => (id === BOOK ? "hh:bramble" : null),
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
    parentHouseholdOf: () => "hh:bramble",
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
    parentHouseholdOf: (id) => (id === BOOK ? "hh:bramble" : null),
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
  const registry = (h) => ({ bramblewick: { key: "hh:bramble" } })[h] ?? null;
  const door = (houses) => doorNoteRule(repo, sha, { houses, parentMakerOf: (pid) => String(pid).split("/")[0] });
  assert.equal(pathFor(note("dom"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door(registry) }),
    `${BOOK_DIR}/dom/signed-the-book/mark.md`);
  assert.equal(pathFor(note("bramblewick", "a-page"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door(registry) }),
    `${BOOK_DIR}/a-page/mark.md`, "the parent's own maker keeps the title path");
  assert.equal(pathFor(note("dom"), { publishedPathOf: filed, parentPathOf: () => BOOK_DIR, notePlace: door(null) }), null,
    "a registry the door cannot read tells no house: no path, never a guess");
  put(`${BOOK_DIR}/dom/mark.md`, "bramblewick"); git("add", "."); git("commit", "-q", "-m", "a mark named dom under the book");
  const sha2 = git("rev-parse", "HEAD");
  assert.equal(pathFor(note("dom"), { publishedPathOf: filedPathOfAt(repo, sha2), parentPathOf: () => BOOK_DIR,
    notePlace: doorNoteRule(repo, sha2, { houses: registry, parentMakerOf: (pid) => String(pid).split("/")[0] }) }), null,
    "dom's folder is a record on main: held, never nested under it");
});
