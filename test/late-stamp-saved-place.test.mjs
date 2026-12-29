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
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { markRecord } from "../src/mark-record.mjs";
import { filingHolds, normalizeMark, planStoreWriteDown } from "../src/store-writedown.mjs";
import { savedPlacesOf } from "../world2/tools/settlement-printout.mjs";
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
  assert.deepEqual(plan([note("rei/bell", "sable/gone")], { main: { [at("WORLD/marks/sable/gone")]: "sable" }, saved: { "rei/bell": "WORLD/marks/old/gone/bell" } }), { "rei/bell": ["parent-unresolved", null] });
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
  for (const w of [10, 11, 12, 13, 14, 15]) await c.query("INSERT INTO windows (id, opens_at, closes_at, status, receipts) VALUES ($1::int, timestamptz '2026-11-01Z' + $1::int * interval '12 hours', timestamptz '2026-11-01Z' + ($1::int + 1) * interval '12 hours', 'closed', $2)",
    [w, w === 13 ? late(["rei/bell", "rei/pili", "sable/kept", "rei/never-filed"]) : {}]);
  const hex = (n) => String(n).padStart(64, "0");
  await c.query("INSERT INTO mark_versions (digest, row) SELECT encode(sha256('{}'), 'hex'), '{}'");
  for (const [w, slugs] of Object.entries(lists)) for (const slug of slugs) await c.query("INSERT INTO world_snapshot_marks (marks_digest, slug, digest) VALUES ($1, $2, encode(sha256('{}'), 'hex'))", [hex(w.slice(1)), slug]);
  for (const [w, sha] of [[10, p10], [11, p11], [13, null], [14, null]]) await c.query(
    "INSERT INTO world_snapshots (window_id, digest, marks_digest, marks, printout_sha, sealed_settlement) VALUES ($1, $2, $2, 0, $3, $4)", [w, hex(w), sha, 90000 + w]);

  const ALL = ["rei/bell", "rei/pili", "sable/kept", "rei/never-filed", "rei/stranger"];
  const ask = async (window, more = {}) => Object.fromEntries(await savedPlacesOf((q, a) => c.query(q, a), { window, slugs: ALL, repos: [W], main: { repo: W, sha: p13 }, ...more }));
  assert.deepEqual(await ask(13), { "rei/bell": { path: BELL, filedBeneath: false }, "rei/pili": { path: PILI, filedBeneath: true } },
    "where each was last kept; not the one still on main, the one never filed, nor one no late stamp brought back");
  assert.deepEqual(await ask(12), {}, "before it came back there is nothing to say");

  // HELD, IT IS STILL THAT MARK; TAKEN DOWN SINCE, A MARK UNDER ITS NAME IS A NEW ONE
  assert.deepEqual(Object.keys(await ask(14)), ["rei/bell", "rei/pili"]);
  assert.deepEqual(Object.keys(await ask(15)), ["rei/pili"], "settlement 14's list no longer had the bell");

  // THE CLEARING'S OWN WORD, BEFORE ITS RECEIPT IS WRITTEN: which mark and which window, and nothing it says beside them is a place
  assert.deepEqual(await ask(12, { restored: [{ slug: "rei/bell", left_window: 11, path: "WORLD/marks/elsewhere/mark.md" }] }), { "rei/bell": { path: BELL, filedBeneath: false } });

  // A CHECKOUT OF ONE COMMIT DOESN'T HOLD IT
  const shallow = join(tempDir("saved-place-shallow-"), "world");
  execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(W).href, shallow]);
  assert.ok(existsSync(join(shallow, ".git", "shallow")));
  const main = { repo: shallow, sha: p13 };
  await assert.rejects(ask(13, { repos: [shallow, null], main }), new RegExp(`the World commit before ${p11.slice(0, 12)}, the last that kept rei/bell's file, is not in`));
  assert.deepEqual((await ask(13, { repos: [shallow, W], main }))["rei/bell"], { path: BELL, filedBeneath: false });
});

test("THE BOX HANDS THE CLEARING THE WORLD'S PAST: the checkout that keeps whole history, beside the one-commit one", () => {
  const sh = (name) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "deploy", name), "utf8");
  assert.match(sh("world2-clearing.sh"), /WORLD_REPO_ARG=\(--world-repo "\$WORLD_CLONE_DIR"\)[\s\S]*?WORLD_REPO_ARG\+=\(--world-history "\$WORLD2_LAB\/ingest-clones\/world-blessed"\)[\s\S]*?\nelse/);
  assert.match(sh("world2-refresh-clone.sh"), /if \[ "\$1" = world-blessed \]; then DEPTH=\(--single-branch\)/);
});
