// late-stamp-saved-place.test.mjs — A MARK A LATE STAMP BRINGS BACK GOES WHERE IT WAS LAST SAVED (POS-1776).
//
//   LAW: Bevel, World lead, 2026-12-29, POS-1776: "keep a restored note's previous saved location … Its temporary absence does not undo that
//   earlier filing. Keep the trusted saved path and declared parent for that return. Maker/title still applies to new notes and eligible
//   held notes never filed before. Existing collision checks stay; an occupied old location must not be overwritten."
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/late-stamp-saved-place.test.mjs
//   (the whole road, with the real clearing, seal and printout: late-stamp-road.test.mjs)
//
// Two halves: where the place is read (settlement-printout.mjs § savedPlacesOf, over a scratch World and a scratch store), and what the
// write-down's planner does with it (store-writedown.mjs § filingHolds, pure). Every name is invented.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { markRecord } from "../src/mark-record.mjs";
import { filingHolds, normalizeMark, planStoreWriteDown } from "../src/store-writedown.mjs";
import { savedPlacesOf } from "../world2/tools/settlement-printout.mjs";
import { filingHeldWords, filingHoldsBeforeSeal, sealedFilingHeld } from "../world2/tools/settlement-decides.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

const YARD = "sable/the-yard", YARD_DIR = "WORLD/marks/sable/the-yard";
const at = (dir) => `${dir}/mark.md`;

// ── the planner ──
const HOUSES = { sable: "rabbit", bram: "rabbit", rei: "otter", pili: "heron" };
const note = (id, parent_id = YARD) => ({ id, by: id.split("/")[0], slug: id.split("/")[1], kind: "naming", fileRec: { kind: "naming", by: id.split("/")[0], parent_id, value: "x" } });
const sited = (id, kind = "sited") => ({ id, by: id.split("/")[0], slug: id.split("/")[1], kind, fileRec: { kind, by: id.split("/")[0], at: { x: 1, y: 1 } } });
const file = (by) => `---\nkind: naming\nby: ${by}\n---\n\nx\n`;
/** The planner over a main that files `main` (path → maker) and the marks returning to `saved` (id → its folder, or { dir, filedBeneath }). */
function plan(marks, { main = {}, saved = {}, rule = true } = {}) {
  const files = { [at(YARD_DIR)]: "sable", ...main };
  const idAt = new Map(Object.entries(files).map(([p, by]) => [`${by}/${p.split("/").at(-2)}`, p]));
  const { planPath, holds } = filingHolds(marks, {
    publishedPathOf: (id) => idAt.get(id) ?? null, canonBytesAt: (p) => (files[p] ? file(files[p]) : null),
    ...(rule ? { houseOf: (h) => HOUSES[h] ?? null, marksBeneathOnMain: (dir) => Object.keys(files).some((p) => p.startsWith(`${dir}/`) && p !== at(dir)) } : {}),
    savedPlaces: new Map(Object.entries(saved).map(([id, s]) => [id, { path: at(s.dir ?? s), filedBeneath: s.filedBeneath ?? false }])),
  });
  return Object.fromEntries(marks.map((m) => { const h = holds.get(m.id); return [m.id, h ? [h.crossing_output, h.held_by_filing_of ?? null] : planPath(m)]; }));
}
/** The same answer whichever mark of the batch is planned first. */
const eitherWay = (marks, on) => { const one = plan(marks, on); assert.deepEqual(plan([...marks].reverse(), on), one, "the order of the batch decides nothing"); return one; };

test("THE SAME MARK KEEPS ITS PLACE, A NEW ONE IS FILED BY THE RULE: beside each other, on one parent", () => {
  assert.deepEqual(eitherWay([note("rei/old-bell"), note("rei/new-bell"), note("rei/once-held")], { saved: { "rei/old-bell": `${YARD_DIR}/old-bell` } }), {
    "rei/old-bell": at(`${YARD_DIR}/old-bell`),
    "rei/new-bell": at(`${YARD_DIR}/rei/new-bell`),
    "rei/once-held": at(`${YARD_DIR}/rei/once-held`),   // back too, but never filed: it has no saved place
  });
  assert.deepEqual(plan([note("rei/bell"), sited("sable/lamp")], { saved: { "rei/bell": `${YARD_DIR}/rei/bell`, "sable/lamp": "WORLD/marks/let-there-be-light/the-quay/lamp" } }),
    { "rei/bell": at(`${YARD_DIR}/rei/bell`), "sable/lamp": at("WORLD/marks/let-there-be-light/the-quay/lamp") }, "saved under the rule, or inside a region from before the freeze");
});

test("THE PLACE IS TAKEN ON MAIN: the returning mark is held under WLD-230's own name, whatever its kind; nothing is planned over the other's file, and it isn't filed anew", () => {
  const taken = `${YARD_DIR}/bell`;
  for (const back of [note("rei/bell"), sited("rei/bell"), sited("rei/bell", "parcel")])
    assert.deepEqual(plan([back], { main: { [at(taken)]: "bram" }, saved: { "rei/bell": taken } }), { "rei/bell": ["path-held-by-another-id", "bram/bell"] }, back.kind);
  // what continues it waits with it
  assert.deepEqual(eitherWay([note("rei/bell"), note("rei/on-the-bell", "rei/bell")], { main: { [at(taken)]: "bram" }, saved: { "rei/bell": taken, "rei/on-the-bell": `${taken}/on-the-bell` } }),
    { "rei/bell": ["path-held-by-another-id", "bram/bell"], "rei/on-the-bell": ["parent-held", "bram/bell"] });
});

test("THE PLACE IS MET IN THE SAME SETTLEMENT: a housemate of the parent's left a note of the same title while the mark was out. The place is the returning mark's own filing, so the new note is the one held, never two files on one path", () => {
  const marks = [note("rei/bell"), note("bram/bell")], saved = { "rei/bell": `${YARD_DIR}/bell` };
  assert.deepEqual(eitherWay(marks, { saved }), { "rei/bell": at(`${YARD_DIR}/bell`), "bram/bell": ["path-held-by-another-id", "rei/bell"] });
  assert.deepEqual(eitherWay([sited("rei/bell"), note("bram/bell")], { saved }), { "rei/bell": at(`${YARD_DIR}/bell`), "bram/bell": ["path-held-by-another-id", "rei/bell"] });
  assert.deepEqual(eitherWay([...marks, note("bram/under-it", "bram/bell")], { saved })["bram/under-it"], ["parent-held", "rei/bell"], "and what continues that note waits with it");
});

test("NEITHER FILE IS EVER WRITTEN OVER THE OTHER, whichever reaches the writer first: one file for the place, the returning mark's; the new note kept whole, held, and left out of every count; a third mark is written as ever", () => {
  const row = (id, value) => { const by = id.split("/")[0], fileRec = { kind: "naming", by, date: "2026-12-28", value, parent_id: YARD }, body = `${id}, invented.`;
    return normalizeMark({ slug: id, kind: "naming", by, household: `hh:${HOUSES[by]}`, locked_window: 9, fileRec, body, at_frame: "file", bytes: markRecord(fileRec, body) }); };
  const writer = (marks) => planStoreWriteDown(marks, { publishedPathOf: (id) => (id === YARD ? at(YARD_DIR) : null), canonBytesAt: (p) => (p === at(YARD_DIR) ? file("sable") : null),
    houseOf: (h) => HOUSES[h] ?? null, marksBeneathOnMain: () => false, savedPlaces: new Map([["rei/bell", { path: at(`${YARD_DIR}/bell`), filedBeneath: false }]]) });
  const marks = [row("rei/bell", "BELL"), row("bram/bell", "another"), row("pili/lamp", "LAMP")], given = structuredClone(marks[1]);
  for (const order of [[0, 1, 2], [1, 0, 2], [2, 1, 0], [1, 2, 0]]) {
    const { households, held, counts } = writer(order.map((i) => marks[i]));
    assert.deepEqual(households.flatMap((h) => h.upserts).map((u) => [u.id, u.path, u.bytes]).sort(), [["pili/lamp", at(`${YARD_DIR}/pili/lamp`), marks[2].bytes], ["rei/bell", at(`${YARD_DIR}/bell`), marks[0].bytes]], String(order));
    assert.deepEqual(held, [{ id: "bram/bell", by: "bram", slug: "bell", household: marks[1].household, locked_window: 9, path: at(`${YARD_DIR}/bell`), held_by_filing_of: "rei/bell", crossing_output: "path-held-by-another-id" }]);
    assert.deepEqual([counts.marks, counts.written, counts.held, counts.written_by_locked_window], [3, 2, 1, { 9: 2 }]);
  }
  assert.deepEqual(marks[1], given);
});

test("ONLY A RETURNING MARK IS ASKED MORE THAN BEFORE: a new sited mark, a new parcel and an amend of a filed one are planned as they were, beside a return or not", () => {
  const main = { [at("WORLD/marks/rei/lamp")]: "bram", [at("WORLD/marks/rei/plot")]: "bram", [at("WORLD/marks/rei/filed")]: "rei" };
  const marks = [sited("rei/lamp"), sited("rei/plot", "parcel"), sited("rei/filed")];
  const asEver = { "rei/lamp": at("WORLD/marks/rei/lamp"), "rei/plot": at("WORLD/marks/rei/plot"), "rei/filed": at("WORLD/marks/rei/filed") };
  assert.deepEqual(plan(marks, { main }), asEver);
  assert.deepEqual(eitherWay([...marks, note("rei/bell")], { main, saved: { "rei/bell": `${YARD_DIR}/bell` } }), { ...asEver, "rei/bell": at(`${YARD_DIR}/bell`) });
});

test("UNDER THE PARENT IT DECLARES, OR HELD: with no filing for the parent, or the parent filed somewhere else, the old folder would say it is someone else's note", () => {
  assert.deepEqual(plan([note("rei/bell", "sable/gone")], { saved: { "rei/bell": "WORLD/marks/sable/gone/bell" } }), { "rei/bell": ["parent-unresolved", null] });
  assert.deepEqual(plan([note("rei/bell", "sable/gone")], { main: { [at("WORLD/marks/sable/gone")]: "sable" }, saved: { "rei/bell": "WORLD/marks/old/gone/bell" } }), { "rei/bell": ["parent-filed-elsewhere", null] });
  // and it says so: the place it had, and the folder its parent is in now
  const { holds } = filingHolds([note("rei/bell", "sable/gone")], { publishedPathOf: (id) => (id === "sable/gone" ? at("WORLD/marks/sable/gone") : null), canonBytesAt: () => null, houseOf: (h) => HOUSES[h] ?? null,
    savedPlaces: new Map([["rei/bell", { path: at("WORLD/marks/old/gone/bell") }]]) });
  const [sealed] = sealedFilingHeld([{ ...holds.get("rei/bell"), slug: "rei/bell" }]);
  assert.deepEqual(sealed, { slug: "rei/bell", held: "parent-filed-elsewhere", path: at("WORLD/marks/old/gone/bell"), declared_parent: "sable/gone" });
  assert.match(filingHeldWords(sealed, new Set(), holds.get("rei/bell").parent_dir), /back to WORLD\/marks\/old\/gone\/bell\/mark\.md, and the mark it continues, sable\/gone, is filed in WORLD\/marks\/sable\/gone now/);
  // the parent back in the same settlement, at its own old place
  assert.deepEqual(eitherWay([note("rei/bell", "sable/quay"), sited("sable/quay")], { saved: { "rei/bell": "WORLD/marks/old/quay/bell", "sable/quay": "WORLD/marks/old/quay" } }),
    { "rei/bell": at("WORLD/marks/old/quay/bell"), "sable/quay": at("WORLD/marks/old/quay") });
});

test("NO NOTE CHANGES PARENTS BY IT (POS-1874's two checks): a record now stands between the mark and its parent; or its own folder now holds notes filed under the maker of that name", () => {
  assert.deepEqual(plan([note("rei/bell")], { main: { [at(`${YARD_DIR}/rei`)]: "bram" }, saved: { "rei/bell": `${YARD_DIR}/rei/bell` } }), { "rei/bell": ["maker-folder-is-a-record", null] });
  assert.deepEqual(plan([note("rei/pili")], { main: { [at(`${YARD_DIR}/pili/hello`)]: "pili" }, saved: { "rei/pili": { dir: `${YARD_DIR}/pili`, filedBeneath: true } } }), { "rei/pili": ["title-is-a-maker-folder", null] });
  // the same folder met in one settlement: the place is the returning mark's, so pili's new note is the one that waits
  for (const back of [note("rei/pili"), note("bram/pili"), sited("rei/pili")])
    assert.deepEqual(eitherWay([back, note("pili/hello")], { saved: { [back.id]: `${YARD_DIR}/pili` } }), { [back.id]: at(`${YARD_DIR}/pili`), "pili/hello": ["maker-folder-is-a-record", null] }, back.id);
});

test("ITS OLD FOLDER'S MARK IS GONE: with nothing placed above it the file's numbers are the World's own; with something the framer can't read, or no framer, it waits and the rest is written; any other mark still refuses", () => {
  const row = (id, x) => normalizeMark({ slug: id, kind: "sited", by: id.split("/")[0], household: "hh:otter", locked_window: 9, at_frame: "world", body: "Invented.",
    fileRec: { kind: "sited", by: id.split("/")[0], date: "2026-12-28", at: { x, y: 5 }, extent: { w: 1, h: 1 } }, bytes: "" });
  const old = "WORLD/marks/old/quay/lamp", none = Object.assign(() => ({}), { batch() {} });
  const write = (over, frame) => planStoreWriteDown([row("rei/lamp", 100), row("rei/new", 7)], { publishedPathOf: () => null, toFileFrame: frame, savedPlaces: new Map([["rei/lamp", { path: at(old), filedBeneath: false }]]),
    canonBytesAt: (p) => (over && p === at("WORLD/marks/old/quay") ? `---\nkind: sited\nby: old\n${over}\n---\n\nx\n` : null) });
  const said = ({ households, held }) => [households.flatMap((h) => h.upserts).map((u) => [u.id, u.path, u.fileRec.at.x]).sort(), held.map((h) => [h.id, h.crossing_output])];
  const NEW = ["rei/new", at("WORLD/marks/rei/new"), 7], waits = [[NEW], [["rei/lamp", "saved-place-unframed"]]];
  assert.deepEqual(said(write(null, none)), [[["rei/lamp", at(old), 100], NEW], []]);
  assert.deepEqual(said(write("value: no place of its own", none)), [[["rei/lamp", at(old), 100], NEW], []]);
  assert.deepEqual(said(write("at: { x: 90, y: 5 }", none)), waits);
  assert.deepEqual(said(write(null, null)), waits);
  assert.throws(() => planStoreWriteDown([{ ...row("rei/lamp", 100), plannedPath: at(old) }], { publishedPathOf: () => null, canonBytesAt: () => null, toFileFrame: none }), (e) => e.reason === "mark-frame-unresolved");
});

test("A FRAME THAT ISN'T WRITTEN FRAMES NOTHING: a returning mark held at its place lends no centre to one filed inside it", () => {
  const row = (id, x) => normalizeMark({ slug: id, kind: "sited", by: id.split("/")[0], household: "hh:otter", locked_window: 9, at_frame: "world", body: "Invented.",
    fileRec: { kind: "sited", by: id.split("/")[0], date: "2026-12-28", at: { x, y: 5 }, extent: { w: 1, h: 1 } }, bytes: "" });
  let batch = null;
  const frame = Object.assign(() => ({}), { batch: (r) => { batch = r; } });
  planStoreWriteDown([row("rei/quay", 100), row("rei/lamp", 103)], { publishedPathOf: () => null, toFileFrame: frame, canonBytesAt: (p) => (p === at("WORLD/marks/old/quay") ? file("someone") : null),
    savedPlaces: new Map([["rei/quay", { path: at("WORLD/marks/old/quay") }], ["rei/lamp", { path: at("WORLD/marks/old/quay/lamp") }]]) });
  assert.deepEqual(batch.map((r) => [r.id, r.path]), [["rei/lamp", at("WORLD/marks/old/quay/lamp")]]);
});

// ── where the place is read ──
const store = await startStore({ db: "late_stamp_saved_place" });
after(() => store.stop());
const skip = store.skip ?? false;
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();

test("READ FROM THE WORLD'S OWN PAST: the commit before the printout that took the file away", { skip }, async (t) => {
  const W = join(tempDir("saved-place-world-"), "world");
  mkdirSync(W, { recursive: true });
  git(W, "init", "-q", "-b", "main"); git(W, "config", "user.name", "t"); git(W, "config", "user.email", "t@example.invalid"); git(W, "config", "core.autocrlf", "false");
  /** One commit on the scratch World: files written (path → maker), files taken away. */
  const commit = (put = {}, gone = []) => {
    for (const [p, by] of Object.entries(put)) { mkdirSync(dirname(join(W, p)), { recursive: true }); writeFileSync(join(W, p), file(by)); }
    for (const p of gone) git(W, "rm", "-q", p);
    git(W, "add", "-A"); git(W, "commit", "-q", "--allow-empty", "-m", "x");
    return git(W, "rev-parse", "HEAD");
  };
  const BELL = at(`${YARD_DIR}/bell`), PILI = at(`${YARD_DIR}/pili`), KEPT = at("WORLD/marks/sable/kept");
  const p9 = commit({ [at("WORLD/marks/rei/bell")]: "rei" });
  git(W, "rm", "-q", at("WORLD/marks/rei/bell"));
  const p10 = commit({ [at(YARD_DIR)]: "sable", [at(`${YARD_DIR}/rei/bell`)]: "rei", [PILI]: "rei", [KEPT]: "sable" });
  // before settlement 11 prints, the bell's file is somewhere else than settlement 10 left it: the last tree that kept it is what counts
  commit({ [BELL]: "rei", [at(`${YARD_DIR}/bram/bell`)]: "bram", [at(`${YARD_DIR}/bell/on-the-bell`)]: "bell" }, [at(`${YARD_DIR}/rei/bell`)]);
  const p11 = commit({}, [BELL, PILI]);
  const p13 = commit({ [at(`${YARD_DIR}/pili/hello`)]: "pili", [at(`${YARD_DIR}/bell/on-the-bell/later`)]: "rei" });   // pili's note is new there; the bell keeps the child it had

  const lists = { w10: ["rei/bell", "rei/pili", "sable/kept", "rei/never-filed"], w11: [], w13: ["rei/bell", "rei/pili", "sable/kept", "rei/never-filed"], w14: ["rei/pili"] };
  const c = await store.connect("world2_owner");
  t.after(() => c.end());
  await c.query("TRUNCATE world_snapshots, world_snapshot_marks, mark_versions, settlement_decisions, windows CASCADE");
  const late = (slugs) => ({ late_stamp: { town_sha: "t", restored: slugs.map((slug) => ({ slug, left_window: 11 })), not_restored: [], unchecked: [] } });
  for (const w of [9, 10, 11, 12, 13, 14, 15]) await c.query("INSERT INTO windows (id, opens_at, closes_at, status, receipts) VALUES ($1::int, timestamptz '2026-11-01Z' + $1::int * interval '12 hours', timestamptz '2026-11-01Z' + ($1::int + 1) * interval '12 hours', 'closed', $2)",
    [w, w === 13 ? late(["rei/bell", "rei/pili", "sable/kept", "rei/never-filed"]) : {}]);
  const hex = (n) => String(n).padStart(64, "0");
  await c.query("INSERT INTO mark_versions (digest, row) SELECT encode(sha256('{}'), 'hex'), '{}'");
  for (const [w, slugs] of Object.entries(lists)) for (const slug of slugs) await c.query("INSERT INTO world_snapshot_marks (marks_digest, slug, digest) VALUES ($1, $2, encode(sha256('{}'), 'hex'))", [hex(w.slice(1)), slug]);
  for (const [w, sha] of [[9, p9], [10, p10], [11, p11], [13, null], [14, null]]) await c.query(
    "INSERT INTO world_snapshots (window_id, digest, marks_digest, marks, printout_sha, sealed_settlement) VALUES ($1, $2, $2, 0, $3, $4)", [w, hex(w), sha, 90000 + w]);

  const ALL = ["rei/bell", "rei/pili", "sable/kept", "rei/never-filed", "rei/stranger"];
  const ask = async (window, more = {}) => Object.fromEntries(await savedPlacesOf((q, a) => c.query(q, a), { window, slugs: ALL, repos: [W], main: { repo: W, sha: p13 }, ...more }));
  assert.deepEqual(await ask(13), { "rei/bell": { path: BELL, filedBeneath: false }, "rei/pili": { path: PILI, filedBeneath: true } },
    "where each was last kept; not the one still on main, the one never filed, nor one no late stamp brought back");
  assert.deepEqual(await ask(12), {}, "before it came back there is nothing to say");

  // HELD, IT IS STILL THAT MARK; TAKEN DOWN SINCE, A MARK UNDER ITS NAME IS A NEW ONE
  assert.deepEqual(Object.keys(await ask(14)), ["rei/bell", "rei/pili"]);
  assert.deepEqual(Object.keys(await ask(15)), ["rei/pili"], "settlement 14's list no longer had the bell");

  // HELD, OUT AGAIN AND BACK AGAIN: it had no file to lose the second time, so it is the first time's place. Unless it was another mark in between
  await c.query("UPDATE windows SET receipts = $2 WHERE id = $1", [15, { late_stamp: { restored: [{ slug: "rei/pili", left_window: 14 }, { slug: "rei/bell", left_window: 14 }] } }]);
  await c.query("UPDATE world_snapshots SET printout_sha = $1 WHERE window_id = 14", [p13]);
  assert.deepEqual(await ask(15), { "rei/bell": { path: BELL, filedBeneath: false }, "rei/pili": { path: PILI, filedBeneath: true } });
  await c.query("DELETE FROM world_snapshot_marks WHERE marks_digest = $1 AND slug = 'rei/bell'", [hex(13)]);
  assert.deepEqual(Object.keys(await ask(15)), ["rei/pili"]);
  await c.query("INSERT INTO world_snapshot_marks (marks_digest, slug, digest) VALUES ($1, 'rei/bell', encode(sha256('{}'), 'hex'))", [hex(13)]);
  await c.query("UPDATE windows SET receipts = '{}' WHERE id = 15"); await c.query("UPDATE world_snapshots SET printout_sha = NULL WHERE window_id = 14");

  // THE CLEARING'S OWN WORD, BEFORE ITS RECEIPT IS WRITTEN: which mark and which window, and nothing it says beside them is a place
  assert.deepEqual(await ask(12, { restored: [{ slug: "rei/bell", left_window: 11, path: "WORLD/marks/elsewhere/mark.md" }] }), { "rei/bell": { path: BELL, filedBeneath: false } });

  // A CHECKOUT OF ONE COMMIT DOESN'T HOLD IT
  const shallow = join(tempDir("saved-place-shallow-"), "world");
  execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(W).href, shallow]);
  assert.ok(existsSync(join(shallow, ".git", "shallow")));
  const main = { repo: shallow, sha: p13 };
  assert.deepEqual((await ask(13, { repos: [shallow, W], main }))["rei/bell"], { path: BELL, filedBeneath: false });

  // NO SUCH PRINTOUT ON RECORD: the last one before that window kept the file, wherever main has gone since
  await c.query("UPDATE world_snapshots SET printout_sha = NULL WHERE window_id = 11");
  assert.deepEqual((await ask(13))["rei/bell"], { path: at(`${YARD_DIR}/rei/bell`), filedBeneath: false });
  await c.query("UPDATE world_snapshots SET printout_sha = $1 WHERE window_id = 11", [p11]);

  // ── THE LAW PEN'S CHECKOUT, IN EVERY STATE IT CAN BE FOUND IN: read, or said to be unread; never an error, a wait or a wrong place ──
  const clone = (name, ...more) => { const to = join(tempDir(`saved-place-${name}-`), "world"); execFileSync("git", ["clone", "-q", ...more, pathToFileURL(W).href, to]); return to; };
  const unread = async (repo, more = {}) => { const got = await ask(13, { repos: [repo], main, ...more });
    assert.deepEqual(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.unread])), Object.fromEntries(["rei/bell", "rei/never-filed", "rei/pili", ...("main" in more ? ["sable/kept"] : [])].map((k) => [k, `the World's commit that last kept its file (${p11.slice(0, 12)}^) could not be read`])));
    return got["rei/bell"].detail; };
  assert.match(await unread(join(W, "not-there")), /not-there/);
  assert.equal(await unread(null), "no World checkout was given");
  const empty = tempDir("saved-place-empty-");
  await unread(empty);                                                                       // the folder is there, the clone isn't yet
  await unread(shallow);                                                                     // one commit
  const behind = clone("behind"); git(behind, "reset", "-q", "--hard", p10); git(behind, "update-ref", "-d", "refs/remotes/origin/main"); git(behind, "update-ref", "-d", "refs/remotes/origin/HEAD");
  git(behind, "reflog", "expire", "--expire=now", "--all"); git(behind, "gc", "-q", "--prune=now");
  await unread(behind);                                                                      // the settlement isn't fetched yet

  // half of a commit is no commit: the tree is there and the file that names the maker isn't, which must not read as "never filed"
  const torn = clone("torn"), blob = git(torn, "rev-parse", `${p11}^:${BELL}`), whole = join(tempDir("saved-place-torn-pack-"), "objects");
  mkdirSync(whole, { recursive: true });
  for (const f of readdirSync(join(torn, ".git", "objects", "pack"))) renameSync(join(torn, ".git", "objects", "pack", f), join(whole, f));
  for (const f of readdirSync(whole).filter((x) => x.endsWith(".pack"))) execFileSync("git", ["-C", torn, "unpack-objects", "-q"], { input: readFileSync(join(whole, f)) });
  assert.equal((await ask(13, { repos: [torn], main }))["rei/bell"].path, BELL);
  renameSync(join(torn, ".git", "objects", blob.slice(0, 2), blob.slice(2)), join(whole, "the-blob"));
  assert.match(await unread(torn), /could not be read/);

  // IN USE: every lock another git can hold is held, and a fetch, reset and clean run beside the read; it answers, and leaves the checkout as it was
  const inUse = clone("in-use");
  const filesOf = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = join(e.parentPath ?? e.path, e.name), s = statSync(f); return [f, s.size, s.mtimeMs]; }).sort();
  for (const l of ["index.lock", "HEAD.lock", "packed-refs.lock", "shallow.lock", "config.lock", "FETCH_HEAD.lock"]) writeFileSync(join(inUse, ".git", l), "");
  const was = filesOf(inUse);
  assert.equal((await ask(13, { repos: [inUse], main }))["rei/bell"].path, BELL);
  assert.deepEqual(filesOf(inUse), was, "nothing in it is written, or touched");
  const busy = clone("busy");
  const pen = spawn("sh", ["-c", "for i in 1 2 3 4 5 6; do git fetch -q origin main && git reset -q --hard FETCH_HEAD && git clean -qfdx || exit 1; done"], { cwd: busy, stdio: "ignore" });
  const done = new Promise((ok) => pen.on("close", ok));
  let asked = 0;
  while (pen.exitCode === null || !asked) { assert.equal((await ask(13, { repos: [busy], main }))["rei/bell"].path, BELL); asked += 1; await new Promise((ok) => setImmediate(ok)); }
  assert.equal(await done, 0, "and the law pen's own refresh is never in its way");

  // SLOW: past its time it is unread
  assert.match(await unread(W, { within: 0, main: null }), /took too long/);
});

test("A GIT THAT NEVER ANSWERS IS STOPPED: the clearing holds the candle's lock while it asks", { skip: skip || (process.platform === "win32" ? "a stand-in git on the PATH needs a shebang" : false) }, async () => {
  const bin = tempDir("saved-place-hung-git-"), was = process.env.PATH;
  writeFileSync(join(bin, "git"), "#!/bin/sh\nexec sleep 60\n", { mode: 0o755 });
  process.env.PATH = `${bin}:${was}`;
  const t0 = Date.now();
  try {
    const got = await savedPlacesOf(async () => ({ rows: [{ slug: "rei/bell", ref: "a".repeat(40), stood: true }] }), { window: 1, slugs: ["rei/bell"], repos: [bin, bin, bin], within: 400 });
    assert.match(got.get("rei/bell").unread, /could not be read/);
  } finally { process.env.PATH = was; }
  assert.ok(Date.now() - t0 < 5000, "all the checkouts share the one limit");
});

test("A PLACE THAT COULDN'T BE READ IS A HOLD, never the rule's guess, and what continues the mark waits with it", () => {
  const { holds, planPath } = filingHolds([note("rei/bell"), note("rei/on-the-bell", "rei/bell"), note("rei/new")], { publishedPathOf: (id) => (id === YARD ? at(YARD_DIR) : null), canonBytesAt: () => null, houseOf: (h) => HOUSES[h] ?? null,
    savedPlaces: new Map([["rei/bell", { unread: "not read" }]]) });
  assert.deepEqual([holds.get("rei/bell").crossing_output, holds.get("rei/bell").path, holds.has("rei/on-the-bell"), planPath(note("rei/new"))], ["saved-place-unread", null, true, at(`${YARD_DIR}/rei/new`)]);
  assert.deepEqual(sealedFilingHeld([holds.get("rei/bell")].map((h) => ({ ...h, slug: h.id }))), [{ slug: "rei/bell", held: "saved-place-unread", path: null, declared_parent: YARD }]);
  assert.match(filingHeldWords({ slug: "rei/bell", held: "saved-place-unread" }), /could not be read, so it is not filed on a guess/);
});

test("MAIN ITSELF UNREAD: with the last printout in neither checkout a returning mark is held, since something may stand at its place; every other mark is admitted unchecked, as before", async () => {
  const q = async (sql) => { assert.match(sql, /FROM world_snapshots WHERE printout_sha IS NOT NULL/); return { rows: [{ sealed_settlement: 9, printout_sha: "f".repeat(40) }] }; };
  const here = join(dirname(fileURLToPath(import.meta.url)), ".."), rows = [{ slug: "rei/bell" }, { slug: "rei/new" }];
  const ask = (more) => filingHoldsBeforeSeal(q, { worldRepo: here, windowId: 5, rows, ...more });
  for (const worldHistory of [null, join(here, "no-such-checkout")]) {
    const { held, against, unchecked } = await ask({ worldHistory, back: new Set(["rei/bell"]) });
    assert.deepEqual([[...held.keys()], held.get("rei/bell").crossing_output, against], [["rei/bell"], "saved-place-unread", null]);
    assert.match(unchecked, /is not in/);
  }
  assert.equal((await ask({ worldHistory: null })).held.size, 0);
});

test("THE BOX HANDS THE CLEARING THE WORLD'S PAST, whether or not its own checkout refreshed, and says so when it has none", () => {
  const sh = (name) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "deploy", name), "utf8");
  const script = sh("world2-clearing.sh"), block = script.slice(script.indexOf('WORLD_HISTORY_DIR="'), script.indexOf("\nfi\n", script.indexOf('WORLD_HISTORY_DIR="')) + 4);
  assert.ok(script.indexOf("WORLD_REPO_ARG=()") < script.indexOf(block) && script.indexOf(block) < script.indexOf('"${WORLD_REPO_ARG[@]}"'), "after the World's own refresh, before the clearing");
  const lab = tempDir("saved-place-lab-").replace(/\\/g, "/");
  const run = (args) => spawnSync("bash", ["-uo", "pipefail", "-c", `WORLD2_LAB="$1"; WORLD_REPO_ARG=(${args}); ${block}printf '[%s]' "\${WORLD_REPO_ARG[@]}"`, "x", lab], { encoding: "utf8" });
  for (const args of ["", "--world-repo w"]) {
    const none = run(args);
    assert.deepEqual([none.status, none.stdout.includes("--world-history")], [0, false]);
    assert.match(none.stderr, /no World checkout with its history at .*world-blessed: a mark a late stamp should bring back waits/);
  }
  mkdirSync(join(lab, "ingest-clones", "world-blessed", ".git"), { recursive: true });
  for (const args of ["", "--world-repo w"]) assert.deepEqual([run(args).status, run(args).stderr, run(args).stdout.endsWith(`[--world-history][${lab}/ingest-clones/world-blessed]`)], [0, "", true]);
  // and that checkout holds the whole past: the refresh script's own choice for it, run, and its cure for one that was cut short before
  const refresh = sh("world2-refresh-clone.sh"), depth = refresh.split("\n").filter((l) => /^if .*DEPTH=\(/.test(l));
  assert.equal(depth.length, 1);
  const chosen = (which) => spawnSync("bash", ["-uo", "pipefail", "-c", `${depth[0]}\nprintf '%s ' "\${DEPTH[@]}"`, "x", which], { encoding: "utf8" });
  assert.deepEqual([chosen("world-blessed").status, chosen("world-blessed").stdout], [0, "--single-branch "], "no --depth: every commit of the branch");
  const cut = refresh.split("\n").find((l) => l.includes('.git/shallow" ]')), asked = (which) => spawnSync("bash", ["-uo", "pipefail", "-c", `DIR="$2"\n${cut}\necho unshallow\nfi`, "x", which, lab], { encoding: "utf8" }).stdout.trim();
  mkdirSync(join(lab, ".git"), { recursive: true });
  assert.equal(asked("world-blessed"), "");
  writeFileSync(join(lab, ".git", "shallow"), "x\n");
  assert.equal(asked("world-blessed"), "unshallow");
  assert.match(refresh.slice(refresh.indexOf(cut)), /^[^\n]*\n\s*git -C "\$DIR" fetch --quiet --unshallow origin/);
});
