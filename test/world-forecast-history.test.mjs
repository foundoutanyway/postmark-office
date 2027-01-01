// world-forecast-history.test.mjs — THE FORECAST FOLDS A WORLD THAT CARRIES ITS GROUND WELCOMES (POS-2039).
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/world-forecast-history.test.mjs
//
// Since week 53 the World's main carries WORLD/ground-welcomes.json, and the World's fold reads it at the printed frame: the latest
// printout reachable in history (World tools/ground-welcomes.mjs § printoutFrameAt). The forecast (src/world-branches.mjs §
// foldedStateAtRef) folds an archive of main, cut into a temporary folder with no history, so the fold refused it ("REFUSING TO FOLD
// … HEAD is not a commit in /tmp/postmark-world-view-…, so no printout can be located on it") and every take-back's forecast failed.
//
// THE RIG, like the real one: a World repository whose tools are the pinned World's own (the fold the office selects, not a stand-in),
// a few invented marks, a printout commit (the printout's own subject) carrying the relation, and a town whose ledger has moved since
// that save. Every name is invented.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PINNED = process.env.WORLD_CLONE_PINNED ?? join(ROOT, "world-clone");
const skip = existsSync(join(PINNED, "tools", "marks-fold.mjs")) && existsSync(join(PINNED, "tools", "ground-welcomes.mjs")) ? false : "no World clone with the welcomes fold here";

const WORLD = join(tempDir("forecast-history-world-"), "world");
const town = tempDir("forecast-history-town-");
after(() => { for (const d of [dirname(WORLD), town]) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } } });
const git = (...a) => execFileSync("git", ["-C", WORLD, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
const put = (root, path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const record = (by, x, y, w, h) => `---\nkind: sited\nby: ${by}\ndate: 2026-08-20\nat: { x: ${x}, y: ${y} }\nextent: { w: ${w}, h: ${h} }\n---\n\n${by}'s invented mark.\n`;

// sable's yard, with sable's shed standing in it: the shed's stamps fan up into the yard, so the judgment is not a sum of escrow
const YARD = "sable/the-yard", SHED = "sable/the-shed";
const SETTLED_BOOK = [{ tick: 0, holder: "sable", mark: YARD, n: 4, weight: 4 }, { tick: 0, holder: "rei", mark: SHED, n: 6, weight: 6 }];
const PENDING_BOOK = [...SETTLED_BOOK, { tick: 0, holder: "moth", mark: SHED, n: 5, weight: 5 }];
const fold = (stakes, extra = []) => {
  const path = join(tmpdir(), `forecast-history-stakes-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(path, JSON.stringify(stakes));
  try {
    return JSON.parse(execFileSync(process.execPath, [join(WORLD, "tools", "marks-fold.mjs"), "--marks-dir", join(WORLD, "WORLD", "marks"),
      "--terrain", join(WORLD, "WORLD", "skeleton.json"), "--stakes", path, "--no-write", "--json", ...extra], { cwd: WORLD, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }));
  } finally { rmSync(path, { force: true }); }
};

if (!skip) {
  cpSync(join(PINNED, "tools"), join(WORLD, "tools"), { recursive: true });
  for (const f of readdirSync(join(PINNED, "WORLD"), { withFileTypes: true })) if (!["marks", "world-state.json"].includes(f.name)) cpSync(join(PINNED, "WORLD", f.name), join(WORLD, "WORLD", f.name), { recursive: true });
  for (const f of ["mark.md", "the-town-centre/mark.md", "the-town-centre/the-keeping-works"]) cpSync(join(PINNED, "WORLD", "marks", "let-there-be-light", f), join(WORLD, "WORLD", "marks", "let-there-be-light", f), { recursive: true });
  put(WORLD, "WORLD/marks/sable/the-yard/mark.md", record("sable", 4000, 4000, 60, 60));
  put(WORLD, "WORLD/marks/sable/the-shed/mark.md", record("sable", 4005, 4005, 6, 6));
  execFileSync("git", ["init", "-q", "-b", "main", WORLD]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["core.autocrlf", "false"]]) git("config", k, v);
  // the last save, as the settlement prints it: the fold of the settled book, then the relation beside it, in the printout's commit
  writeFileSync(join(WORLD, "WORLD", "world-state.json"), `${JSON.stringify(fold(SETTLED_BOOK), null, 1)}\n`);
  writeFileSync(join(WORLD, "WORLD", "ground-welcomes.json"), "[]\n");
  git("add", "-A");
  git("commit", "-qm", "settlement: S7 printout — 2 written, 0 removed, 0 re-framed");
  pinFixtureWorld(WORLD);

  // the town's derive, read live off a ledger the test moves (test/proposed-settlement.test.mjs's own stub)
  put(town, "tools/world-stake.mjs", `
import { readFileSync } from "node:fs";
import { join } from "node:path";
const book = (repo) => JSON.parse(readFileSync(join(repo, "ledger.json"), "utf8"));
export function worldStakeState(repo) { return { positions: new Map(book(repo).map((r) => [r.mark + "|" + r.holder, r.n])), currentHouseholdOf: (h) => "house:" + h }; }
export function markEscrow(repo, mark) { return book(repo).filter((r) => r.mark === mark).reduce((n, r) => n + r.n, 0); }
export function deriveWorldMarkWeights(repo) {
  const rows = book(repo);
  const marks = [...new Set(rows.map((r) => r.mark))].map((mark) => ({ mark, escrow: rows.filter((r) => r.mark === mark).reduce((n, r) => n + r.n, 0),
    households: new Set(rows.filter((r) => r.mark === mark).map((r) => r.holder)).size, weight: rows.filter((r) => r.mark === mark).reduce((n, r) => n + r.weight, 0) }));
  return { k: 5, source: "fixture", rows, marks };
}
export function retirementBlocked() { return { blocked: false, escrow: 0 }; }
`);
  process.env.TOWN_PINS_DIR = await (await import("./helpers/pinned-town.mjs")).pinTown(town);
}
const writeBook = (rows) => writeFileSync(join(town, "ledger.json"), JSON.stringify(rows));
if (!skip) Object.assign(process.env, { WORLD_CLONE: WORLD, TOWN_CLONE: town });   // read when the office modules load
const { foldedStateAtRef } = await import("../src/world-branches.mjs");
const { forecastForMark, FOLD_UNREADABLE } = await import("../src/world-forecast.mjs");
const { worldStakeRead } = await import("../src/world-stake.mjs");
const { withdrawMarkViaOffice } = await import("../src/world.mjs");
/** `fn`, with what it logs as the forecast's failure collected. */
async function logged(fn) {
  const errors = [], was = console.error;
  console.error = (...a) => errors.push(a);
  try { return { value: await fn().catch((e) => e), forecastFailed: errors.some((a) => String(a[0]).includes("[forecast]")) }; } finally { console.error = was; }
}
/** A printout whose relation the World's fold refuses, while `fn` runs; then a good one again. */
async function withRefusingFold(fn) {
  writeFileSync(join(WORLD, "WORLD", "ground-welcomes.json"), "{ not a relation\n");
  git("commit", "-qam", "settlement: S8 printout — 0 written, 0 removed, 0 re-framed");
  try { return await fn(); } finally {
    writeFileSync(join(WORLD, "WORLD", "ground-welcomes.json"), "[]\n");
    git("commit", "-qam", "settlement: S9 printout — 0 written, 0 removed, 0 re-framed");
  }
}

test("fixture: the World carries its relation, its main is a printout, and the fold read in place, with its history, answers", { skip }, () => {
  assert.equal(git("show", "HEAD:WORLD/ground-welcomes.json"), "[]");
  assert.match(git("log", "-1", "--format=%s"), /^settlement: S7 printout/);
  const inPlace = fold(PENDING_BOOK);   // in the work tree: the fold finds the printout in this repository's own history
  assert.deepEqual(inPlace.errors, []);
  assert.ok(inPlace.marks.some((m) => m.id === SHED));
});

test("THE FOLD OF A COPY OF MAIN finds its printed frame in the clone it was cut from, and answers what the fold in place answers", { skip }, () => {
  const copy = foldedStateAtRef(WORLD, "main", { stakes: PENDING_BOOK });
  const inPlace = fold(PENDING_BOOK);
  for (const id of [YARD, SHED]) assert.equal(copy.marks.find((m) => m.id === id).weight, inPlace.marks.find((m) => m.id === id).weight, id);
  assert.ok(!readdirSync(tmpdir()).some((d) => d.startsWith("postmark-world-view-") && existsSync(join(tmpdir(), d, "WORLD", "marks", "sable", "the-shed"))), "no copy is left on disk");
});

test("THE FORECAST FOR A MARK ON MAIN ANSWERS AGAIN: moth's five stamps on sable's shed, as the next settlement's own fold makes them", { skip }, async () => {
  writeBook(PENDING_BOOK);
  const settled = fold(SETTLED_BOOK), next = fold(PENDING_BOOK);
  const shedNow = settled.marks.find((m) => m.id === SHED).weight, shedNext = next.marks.find((m) => m.id === SHED).weight;
  const yardNow = settled.marks.find((m) => m.id === YARD).weight, yardNext = next.marks.find((m) => m.id === YARD).weight;
  assert.notEqual(shedNext, shedNow, "fixture sanity: the book moved the shed");
  assert.deepEqual(await forecastForMark(SHED, { worldClone: WORLD, townClone: town, now: new Date("2026-12-30T10:00:00Z") }),
    { weight: shedNext, settled: shedNow, at: "2026-12-30T18:00:00.000Z" });
  // the yard's own escrow did not move; it changes only because the shed's stamps fan up into it, which only the World's fold knows
  assert.notEqual(yardNext, yardNow, "fixture sanity: the judgment fans the shed up into the yard");
  assert.equal((await forecastForMark(YARD, { worldClone: WORLD, townClone: town })).weight, yardNext);
});

test("…and the distinctions stand: the settled book is no change, an empty book discloses, a draft has no forecast", { skip }, async () => {
  writeBook(SETTLED_BOOK);
  assert.equal(await forecastForMark(SHED, { worldClone: WORLD, townClone: town }), null, "nothing pending: no change, not unavailable");
  writeBook([]);
  assert.match((await forecastForMark(SHED, { worldClone: WORLD, townClone: town })).unavailable, /read empty/);
  writeBook(PENDING_BOOK);
  assert.equal(await forecastForMark("rei/a-draft", { worldClone: WORLD, townClone: town }), null, "a mark main does not hold");
});

test("A FOLD THAT STILL REFUSES is disclosed in the public words, never thrown: a printout carrying a malformed relation", { skip }, async () => {
  writeBook(PENDING_BOOK);
  await withRefusingFold(async () => {
    const errors = [], was = console.error;
    console.error = (...a) => errors.push(a);
    let answer;
    try { answer = await forecastForMark(SHED, { worldClone: WORLD, townClone: town }); } finally { console.error = was; }
    assert.deepEqual(answer, { unavailable: FOLD_UNREADABLE });
    assert.match(JSON.stringify(errors), /REFUSING TO FOLD/, "the refusal itself goes to the log");
  });
});

test("THE STAKE READ still carries the forecast; its preflight form carries the same escrow and holders and folds nothing", { skip }, async () => {
  writeBook(PENDING_BOOK);
  const full = await worldStakeRead({ mark: SHED });
  assert.equal(full.proposed?.weight, fold(PENDING_BOOK).marks.find((m) => m.id === SHED).weight, "the public read forecasts, as every door that answers it");
  const { proposed, ...present } = full;
  const pre = await logged(() => withRefusingFold(() => worldStakeRead({ mark: SHED }, { forecast: false })));
  assert.deepEqual(pre.value, present, "the escrow, the holders and the retirement are the same, and no `proposed`");
  assert.equal(pre.forecastFailed, false, "no forecast ran: the fold that would refuse was never asked");
  assert.deepEqual(present.holders, [{ handle: "rei", stamps: 6 }, { handle: "moth", stamps: 5 }]);
});

test("A TAKE-BACK OF A STAKED MARK is refused by the escrow it names, before and without the forecast, even while the forecast would fail", { skip }, async () => {
  writeBook(PENDING_BOOK);
  const key = { household: "sable-house", handles: new Set(["sable"]) };
  const r = await logged(() => withRefusingFold(() => withdrawMarkViaOffice(WORLD, { mark: SHED }, key)));
  assert.equal(r.value?.code, 409, String(r.value?.stack ?? JSON.stringify(r.value)));
  assert.match(r.value.defect, /^11✦ stand in escrow on "sable\/the-shed" — a staked mark cannot be withdrawn$/);
  assert.match(r.value.hint, /^holders: rei \(6✦\), moth \(5✦\) — your own stake comes back with world \{ do: "unstake", args: \{ mark: "sable\/the-shed" \} \}; another's must be unstaked by its owner$/);
  assert.equal(r.forecastFailed, false, "the withdrawal never asked for the next settlement");
});
