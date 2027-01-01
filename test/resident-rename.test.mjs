// resident-rename.test.mjs — one resident, two names: the readers find one person behind both (POS-1908).
//
// A rename keeps every record under the name it was made with (acts, room lines, snapshots, letters, sealed lines);
// the store's old pin says `renamed_to` (019). The readers that fold CURRENT state read that relationship
// (src/resident-rename.mjs § THE LENS): where the resident stands, what contains them, their circles and rooms, their
// admission, their mailbox. Every name and record here is INVENTED: the-quill is renamed wanderer; ink-a shares their
// account and household and stays who they are; zed lives next door.
//
//   L1  the lens: the rename relationship only (never the account), chains, both spellings; copies, never in place
//   L2  the dated-pay check: the PAID day judges, not the greeting's own; the next day is lawful; live kinds alike
//   L3  the plan id is one spelling of one plan
//   C1  CONTAINMENT: entered under the old name, left under the new one, at the real exit door; one manifest entry;
//       peers unchanged; without the rename the same exit has nothing to step out of (the control)
//   C2  the parse every other fold shares hands back lensed copies, the ledger's own lines untouched
//   P1  POSITIONS: a walk made under the old name governs the new name, from the whole record and from the kept
//       projection alike; the old name asks after the same resident; a walk under the new name supersedes it; peers
//       unchanged; snapshot-shaped eras read the same way
//   S1  SPEECH: a circle finds the resident's says under both names; one participant, named as now; the lines keep theirs
//   S2  a fixed room's header reads its frozen participants through the lens; the stored row is never rewritten
//   S3  SPEAK AND LISTEN through the real voices store, renamed mid-room: one speaking pace, who else is here, the room's
//       participants, the ear's own exclusion and lastPresent (warm and after a restart) all name one resident
//   A1  ADMISSION: ashore under the new name from the old row; the old name never
//   M1  MAIL: the new name's mailbox holds the old name's letters, never a housemate's
//   H1  HISTORY: a letter moved by the rename keeps its delivery date, in the whole pass and in a delta; a ferry move
//       and an unrelated move keep their own
//   T1  timings of the changed common reads, before and after, on a comparably sized synthetic store (diagnostics)
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --test test/resident-rename.test.mjs

import test, { after, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import {
  renameLensOf, IDENTITY_LENS, adoptLensFrom, __forgetLens, lensNow, actorsThrough, keysThrough, participantsThrough, bodyParticipantsThrough,
  datedPayLines, dayAfter, planIdOf, canonicalJson, GREET_LINE_RE,
} from "../src/resident-rename.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NO_WORLD, worldClone, townClone, townModuleUrl } from "./fixture-paths.mjs";

const OLD = "the-quill", NEW = "wanderer";
const PINS = () => ({
  [OLD]: { login: "ink-gh", id: 7101, pinned: "2026-12-25", retired: "2026-12-27", renamed_to: NEW },
  [NEW]: { login: "ink-gh", id: 7101, pinned: "2026-12-25" },
  "ink-a": { login: "ink-gh", id: 7101, pinned: "2026-10-02" },
  zed: { login: "zed-gh", id: 999, pinned: "2026-06-12" },
});
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const git = (dir, ...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();

// ── L1 the lens ─────────────────────────────────────────────────────────────

test("L1 · the lens joins only renamed pins, follows a chain, and never names an account's other residents", () => {
  const lens = renameLensOf(PINS());
  assert.equal(lens.size, 1);
  assert.equal(lens.current(OLD), NEW);
  assert.equal(lens.current(NEW), NEW);
  assert.equal(lens.current("ink-a"), "ink-a", "a housemate on the same account is someone else");
  assert.deepEqual(lens.spellingsOf(NEW), [NEW, OLD]);
  assert.deepEqual(lens.spellingsOf(OLD), [NEW, OLD]);
  assert.deepEqual(lens.spellingsOf("ink-a"), ["ink-a"]);
  assert.equal(lens.same(OLD, NEW), true);
  assert.equal(lens.same(OLD, "ink-a"), false);
  assert.equal(lens.renamed(OLD), true);
  assert.equal(lens.renamed(NEW), false);
  // a chain, and a loop that cannot hang
  const chain = renameLensOf({ a: { renamed_to: "b" }, b: { renamed_to: "c" }, c: {} });
  assert.equal(chain.current("a"), "c");
  assert.deepEqual(chain.spellingsOf("c"), ["c", "a", "b"]);
  const loop = renameLensOf({ x: { renamed_to: "y" }, y: { renamed_to: "x" } });
  assert.ok(["x", "y"].includes(loop.current("x")));
  // copies, never in place; the same array when nothing is renamed
  const recs = [{ handle: OLD, iso: "t1" }, { handle: "zed", iso: "t2" }];
  const frozen = JSON.stringify(recs);
  const out = actorsThrough(recs, lens);
  assert.deepEqual(out.map((r) => r.handle), [NEW, "zed"]);
  assert.equal(out[1], recs[1], "an untouched record is the same object");
  assert.equal(JSON.stringify(recs), frozen, "the records themselves are not changed");
  const plain = [{ handle: "zed" }];
  assert.equal(actorsThrough(plain, lens), plain);
  assert.equal(actorsThrough(recs, IDENTITY_LENS), recs);
  const m = keysThrough(new Map([[OLD, ["a"]], [NEW, ["b"]], ["zed", ["c"]]]), lens, (kept, moved) => [...kept, ...moved]);
  assert.deepEqual([...m], [[NEW, ["a", "b"]], ["zed", ["c"]]]);
  assert.deepEqual(participantsThrough([OLD, "zed", NEW], lens), [NEW, "zed"]);
  const body = { live: [{ id: "t1", participants: [OLD, "ink-a"] }], closed: [{ participants: ["zed"] }] };
  const read = bodyParticipantsThrough(body, lens);
  assert.deepEqual(read.live[0].participants, [NEW, "ink-a"]);
  assert.equal(read.closed, body.closed, "an untouched branch is the same object");
  assert.deepEqual(body.live[0].participants, [OLD, "ink-a"], "the body read is a copy");
});

// ── L2 the dated-pay check ──────────────────────────────────────────────────

const TOWN = townClone();
const CLASSIFY = TOWN && existsSync(join(TOWN, "tools", "census-fold.mjs")) ? (await import(townModuleUrl("tools", "census-fold.mjs"))).classifyEntry : null;

test("L2 · THE QUAY CASE: a greeting is judged by the day it was PAID; retiring that day refuses, the next day is lawful", () => {
  const ledger = [
    "- 2026-12-20 · rules: stamps-v1",
    `- 2026-12-26 · MINT → ${OLD} · 1 · for: greet:hh:inkwell/2026-12-24/say-901 · by: the-town · sig: invented`,
    "- 2026-12-26 · MINT → zed · 1 · for: greet:hh:zeds/2026-12-26/say-902 · by: the-town · sig: invented",
  ].join("\n");
  // greeted on the 24th, paid on the 26th: the 25th and the 26th are refused, though both are after the greeting
  for (const d of ["2026-12-24", "2026-12-25", "2026-12-26"]) {
    const r = datedPayLines(ledger, OLD, d);
    assert.equal(r.lines.length, 1, `retiring on ${d} would turn the line paid on the 26th red`);
    assert.deepEqual({ kind: r.lines[0].kind, date: r.lines[0].date, day: r.lines[0].day }, { kind: "greet", date: "2026-12-26", day: "2026-12-24" });
    assert.equal(r.earliest, "2026-12-27");
  }
  assert.deepEqual(datedPayLines(ledger, OLD, "2026-12-27").lines, [], "the next day: lawful");
  assert.deepEqual(datedPayLines(ledger, "ink-a", "2026-12-26"), { lines: [], earliest: null }, "a housemate's lines are theirs");
  assert.ok(GREET_LINE_RE.test(`- 2026-12-26 · MINT → ${OLD} · 1 · for: greet:hh:inkwell/2026-12-24/say-901 · by: the-town`));
  assert.equal(GREET_LINE_RE.test(`- 2026-12-26 · MINT → ${OLD} · 1 · for: greet:hh:inkwell/2026-12-24/say-901 · by: zed`), false, "only the town's greeting mint is the Quay line");
  assert.equal(dayAfter("2026-12-31"), "2027-01-01");
});

test("L2b · the live dated-pay kinds (first-idea, quest-pay) are read through the pinned town classifier alike", { skip: !CLASSIFY && "the town clone carries no census-fold.mjs" }, () => {
  const ledger = [
    `- 2026-12-26 · MINT → ${OLD} · 5 · for: first-idea:the-quill/kite · by: the-town · sig: invented`,
    `- 2026-12-27 · MINT → ${OLD} · 3 · for: quest:hearth/hh:inkwell · by: the-town · sig: invented`,
    `- 2026-12-27 · MINT → ${OLD} · 1 · for: zed-2026-12-25-to-the-quill-welcome (received) · sig: invented`,
  ].join("\n");
  const r = datedPayLines(ledger, OLD, "2026-12-27", { classify: CLASSIFY });
  assert.deepEqual(r.lines.map((l) => [l.kind, l.date]), [["quest-pay", "2026-12-27"]], "the delivery mint is not judged by the live-resident rule");
  assert.equal(r.earliest, "2026-12-28");
  assert.deepEqual(datedPayLines(ledger, OLD, "2026-12-26", { classify: CLASSIFY }).lines.map((l) => l.kind), ["first-idea", "quest-pay"]);
});

// ── L3 the plan id ──────────────────────────────────────────────────────────

test("L3 · the plan id is one spelling of one plan: key order never moves it, any value does", () => {
  const a = { act: "rename-resident", from: OLD, to: NEW, holds: { kept: { "acts.say": 5, ashore: 1 } } };
  const b = { holds: { kept: { ashore: 1, "acts.say": 5 } }, to: NEW, from: OLD, act: "rename-resident" };
  assert.equal(planIdOf(a), planIdOf(b));
  assert.equal(planIdOf({ ...a, id: "ignored" }), planIdOf(a), "the id is not part of what it names");
  assert.notEqual(planIdOf({ ...a, holds: { kept: { "acts.say": 6, ashore: 1 } } }), planIdOf(a), "one more say is another plan");
  assert.equal(canonicalJson({ b: [1, { d: 2, c: null }], a: "x" }), '{"a":"x","b":[1,{"c":null,"d":2}]}');
});

// ── C1 / C2 containment ─────────────────────────────────────────────────────

const CLONE = worldClone();
const GRAMMAR = CLONE && ["enter-exit.mjs", "thresholds.mjs"].find((n) => existsSync(join(CLONE, "tools", n)));
const WHY_NO_WORLD = CLONE ? `the world clone at ${CLONE} carries no enter-exit grammar` : NO_WORLD;
const SHIP = "the-town/the-post-office";
const key = (...handles) => ({ handles: new Set(handles) });

/** world-crossings.test.mjs § officeWith: the world off the clone's fold, a standing, an in-memory ledger and a pen that appends to it. */
async function officeWith({ at = 200, standing = { x: -9, y: 35.5 }, ledger = "" } = {}) {
  const worldState = JSON.parse(readFileSync(join(CLONE, "WORLD", "world-state.json"), "utf8"));
  const mod = await import(`file:///${join(CLONE, "tools", GRAMMAR).replace(/\\/g, "/")}`);
  const thresholds = mod.parseEnterExitLedger ? mod : { ...mod, parseEnterExitLedger: mod.parseThresholdLedger };
  let text = ledger;
  const written = [];
  return {
    thresholds, text: () => text, written,
    deps: {
      world: async () => worldState,
      ledger: async () => text,
      standpointOf: async (who) => ({ ...standing, name: who }),
      now: () => at,
      record: async ({ lines, handle }) => {
        written.push(...lines);
        text += lines.join("\n") + "\n";
        return { lines, within: thresholds.occupancyAt(thresholds.parseEnterExitLedger(text).acts, at).get(handle) ?? [], commit: "deadbeef", pushed: false };
      },
    },
  };
}

test("C1 · CONTAINMENT: entered under the old name, left under the new one at the real exit door; one manifest entry; peers unchanged", { skip: !GRAMMAR && WHY_NO_WORLD }, async () => {
  const { enterViaOffice, exitViaOffice, occupancyViaOffice } = await import("../src/world-crossings.mjs");
  __forgetLens();
  const o = await officeWith();
  // before the rename: the-quill and zed both enter the post office
  await enterViaOffice(CLONE, { mark: SHIP, handle: OLD, accept: true }, key(OLD), o.deps);
  await enterViaOffice(CLONE, { mark: SHIP, handle: "zed", accept: true }, key("zed"), o.deps);
  const ledgerAtRename = o.text();

  // THE CONTROL: with no rename relationship, the new name is inside nothing, and the exit door has nothing to step out of
  await assert.rejects(() => exitViaOffice(CLONE, { handle: NEW }, key(NEW), o.deps), (e) => e.code === 422 && /not within anything/.test(e.defect));

  // the rename: the old pin says renamed_to
  adoptLensFrom(PINS());
  const before = await occupancyViaOffice(CLONE, {}, { ...o.deps, now: () => 200 });
  assert.deepEqual(before.occupants[SHIP].filter((h) => h === NEW || h === OLD), [NEW], "the resident appears ONCE in the manifest, under the name they hold now");
  assert.ok(before.occupants[SHIP].includes("zed"), "the peer is where they were");
  assert.equal(before.within[OLD], undefined);
  assert.ok(before.within[NEW].includes(SHIP));
  assert.equal(before.acts, o.written.length, "the manifest's act count is the record's own");

  // NEW-NAME ACTIVITY: the exit door, under the new name, steps out of the room entered under the old one
  const out = await exitViaOffice(CLONE, { handle: NEW }, key(NEW), o.deps);
  assert.equal(out.target, SHIP, "a bare exit steps out of the innermost thing the resident is in");
  assert.ok(o.written.at(-1).includes(` ${NEW} `) && o.written.at(-1).includes("exits"), "the exit is written under the name the resident acts with now");
  assert.ok(o.text().startsWith(ledgerAtRename), "the passages written under the old name are untouched");
  const afterExit = await occupancyViaOffice(CLONE, {}, { ...o.deps, now: () => 200 });
  assert.equal((afterExit.occupants[SHIP] ?? []).some((h) => h === NEW || h === OLD), false, "out, under both names");
  assert.ok(afterExit.occupants[SHIP].includes("zed"), "the peer is still inside");
  __forgetLens();
});

test("C2 · the parse every other occupancy fold shares hands back lensed copies; the ledger's own lines are untouched", { skip: !GRAMMAR && WHY_NO_WORLD }, async () => {
  const { parsedLedger } = await import("../src/enter-exit-ledger.mjs");
  const o = await officeWith();
  await enterViaOffice2(o, OLD);
  __forgetLens();
  const plain = parsedLedger(o.thresholds.parseEnterExitLedger, o.text());
  assert.equal(plain.acts[0].handle, OLD);
  adoptLensFrom(PINS());
  const lensed = parsedLedger(o.thresholds.parseEnterExitLedger, o.text());
  assert.equal(lensed.acts[0].handle, NEW);
  assert.equal(lensed.acts[0].line, plain.acts[0].line, "the line is the ledger's own, naming the old handle");
  assert.ok(lensed.acts[0].line.includes(OLD));
  assert.equal(plain.acts[0].handle, OLD, "the kept parse was not changed in place");
  assert.equal(parsedLedger(o.thresholds.parseEnterExitLedger, o.text()), lensed, "kept for the same lens");
  __forgetLens();
  assert.equal(parsedLedger(o.thresholds.parseEnterExitLedger, o.text()), plain, "a town without a rename is handed the parse itself");
});
async function enterViaOffice2(o, who) {
  const { enterViaOffice } = await import("../src/world-crossings.mjs");
  return enterViaOffice(CLONE, { mark: SHIP, handle: who, accept: true }, key(who), o.deps);
}

// ── P1 positions ────────────────────────────────────────────────────────────

const FLAGS = ["WORLD_MOVEMENT_V2", "WORLD2_PG", "WORLD2_PG_URL", "WORLD_POSITIONS"];

test("P1 · POSITIONS: the old name's walk governs the new name, from the whole record and the kept projection alike; a new walk supersedes it; peers unchanged", { skip: !CLONE && NO_WORLD }, async () => {
  const { WORLD_CLONE } = await import("../src/world-store.mjs");
  if (!existsSync(join(WORLD_CLONE, "WORLD", "walk-ledger.md"))) return;
  const { useGuardReader, DEPARTURE_HEAD_SQL, DEPARTURE_NEWEST_SQL } = await import("../src/world2-guards.mjs");
  const { normalizeRow } = await import("../src/world-journal.mjs");
  const { worldToolModule } = await import("../src/dynamic-entities.mjs");
  const { recordOfMovement, governingOf } = await import("../src/position-projection.mjs");
  const world = await import("../src/world.mjs");
  const was = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
  const STORE = [];
  process.env.WORLD_MOVEMENT_V2 = "1";
  process.env.WORLD2_PG = "1";
  process.env.WORLD2_PG_URL = "postgres://resident-rename-positions/none";
  delete process.env.WORLD_POSITIONS;
  const restore = useGuardReader(async (fn) => fn({
    query: async (sql, params) => {
      if (!/FROM acts/i.test(String(sql))) return { rows: [] };
      const deps = STORE.filter((r) => (params?.[0] ?? []).includes(r.action));
      if (sql === DEPARTURE_HEAD_SQL) return { rows: deps.filter((r) => r.id > Number(params[1])).map((r) => ({ id: r.id })) };
      if (sql === DEPARTURE_NEWEST_SQL) return { rows: deps.slice(-1).map((r) => ({ id: r.id })) };
      return { rows: deps };
    },
  }));
  const walk = await worldToolModule("walk.mjs", { repo: WORLD_CLONE });
  const B = Date.parse("2026-12-25T15:00:00.000Z");
  const file = (actor, i, toward) => {
    const m = { actor, from: { x: 10 * i, y: 0 }, toward, crossing: walk.fractionalCrossing(B + i * 60_000), at: new Date(B + i * 60_000).toISOString(), within: null, toMark: null, pace: null };
    const row = normalizeRow(world.walkEntry({ crossing: m.crossing, who: actor, targetMarkId: null, stampAt: null, witnesses: null, from: m.from, toward: m.toward,
      pace: null, targetExtent: null, household: null, writtenAt: m.at, declaredBy: actor }));
    STORE.push({ id: 90_000 + STORE.length, at: new Date(row.written_at), crossing: String(row.crossing), actor: row.actor, action: row.action, payload: JSON.parse(row.payload) });
    return m;
  };
  const fold = { marks: [{ id: "the-town/the-quay", at: { x: -35, y: 12 }, extent: { w: 20, h: 20 } }], parcels: [], households: {} };
  const both = async (h) => {
    process.env.WORLD_POSITIONS = "1";
    world.positionProjection.invalidate();
    const on = await world.residentStandpoint(h, fold);
    delete process.env.WORLD_POSITIONS;
    const off = await world.residentStandpoint(h, fold);
    assert.deepEqual(on, off, `${h}: the kept projection answers as the whole record`);
    return off;
  };
  mock.timers.enable({ apis: ["Date"], now: B + 3_600_000 });
  try {
    __forgetLens();
    file(OLD, 0, { x: 300, y: 120 });
    file("zed", 1, { x: -200, y: 40 });
    const oldBefore = await both(OLD);
    const zedBefore = await both("zed");
    assert.equal(oldBefore.placed, true);
    const newBefore = await both(NEW);
    assert.notDeepEqual([newBefore.x, newBefore.y], [oldBefore.x, oldBefore.y], "the control: with no rename, the new name has no walk of its own");

    // A KEPT PROJECTION BORN BEFORE THE RENAME (up to its age, on the box): it still holds the old name's record, and the
    // standpoint reads it through the lens itself, so the new name stands where the old one walked from the first read
    process.env.WORLD_POSITIONS = "1";
    world.positionProjection.invalidate();
    await world.positionProjection.departures();
    adoptLensFrom(PINS());
    const stale = await world.residentStandpoint(NEW, fold);
    delete process.env.WORLD_POSITIONS;
    assert.deepEqual([stale.x, stale.y], [oldBefore.x, oldBefore.y], "a projection that predates the rename answers the new name");

    const asNew = await both(NEW);
    assert.deepEqual([asNew.x, asNew.y, asNew.source], [oldBefore.x, oldBefore.y, oldBefore.source], "the walk made under the old name governs the new name");
    const asOld = await both(OLD);
    assert.deepEqual([asOld.x, asOld.y], [oldBefore.x, oldBefore.y], "and the old name asks after the same resident");
    assert.deepEqual(await both("zed"), zedBefore, "the peer is untouched");
    const snapshot = STORE.map((r) => JSON.stringify(r));

    // NEW-NAME ACTIVITY: a walk under the new name supersedes the old one's
    file(NEW, 2, { x: 50, y: -60 });
    const moved = await both(NEW);
    assert.deepEqual([moved.x, moved.y], [50, -60]);
    assert.deepEqual(await both("zed"), zedBefore);
    assert.deepEqual(STORE.slice(0, snapshot.length).map((r) => JSON.stringify(r)), snapshot, "the acts written before are byte-identical");

    // ONE ACTOR: the governing records read through the lens hold the resident once, under the new name
    const eras = await world.departuresAcrossEras(WORLD_CLONE);
    const gov = governingOf(eras.departures);
    assert.equal(gov.has(OLD), false);
    assert.deepEqual([gov.get(NEW).toward.x, gov.get(NEW).toward.y], [50, -60]);
    // SNAPSHOT + DELTA: an eras answer shaped as the snapshot read hands it (store records with a snapshot) is read the same way
    const snap = world.erasThroughRenames({ departures: [{ handle: OLD, iso: "s", toward: { x: 1, y: 1 } }, { handle: NEW, iso: "d", toward: { x: 2, y: 2 } }], snapshot: { window_id: 1 } }, lensNow());
    assert.deepEqual([...governingOf(snap.departures)].map(([h, r]) => [h, r.iso]), [[NEW, "d"]], "the delta under the new name governs the snapshot's row under the old");
    assert.deepEqual(snap.snapshot, { window_id: 1 });
  } finally {
    mock.timers.reset();
    restore();
    world.positionProjection.invalidate();
    __forgetLens();
    for (const k of FLAGS) if (was[k] == null) delete process.env[k]; else process.env[k] = was[k];
  }
});

// ── S1 / S2 speech ──────────────────────────────────────────────────────────

test("S1 · SPEECH: a circle finds the resident's says under both names, one participant named as now; each line keeps the name it was said under", async () => {
  const { withRead, circleView } = await import("../src/circles.mjs");
  const at = Date.parse("2026-12-25T15:00:00Z");
  const voices = [
    { id: 101, handle: OLD, at, said: "invented a", text: "invented a", x: 0, y: 0 },
    { id: 102, handle: "zed", at: at + 1000, said: "invented b", text: "invented b", x: 0, y: 0, reply_to: 101 },
    { id: 103, handle: NEW, at: at + 2000, said: "invented c", text: "invented c", x: 0, y: 0, reply_to: 102 },
  ];
  __forgetLens();
  assert.equal(withRead(voices, NEW).says, 1, "the control: with no rename, only the new name's own say");
  adoptLensFrom(PINS());
  const w = withRead(voices, NEW);
  assert.equal(w.says, 2, "both says, under both names");
  assert.deepEqual(w.lines.filter((l) => !l.context).map((l) => l.handle), [OLD, NEW], "each line keeps the name it was said under");
  assert.equal(withRead(voices, OLD).says, 2, "asked by the old name, the same resident");
  const view = circleView(voices, { caller: NEW });
  assert.deepEqual(view.lines.filter((l) => l.you).map((l) => l.handle), [OLD, NEW], "both are marked as the caller's own");
  assert.equal(withRead(voices, "zed").says, 1, "the peer's circle is theirs");
  __forgetLens();
});

test("S2 · a fixed room's header reads its frozen participants through the lens; the stored row is not rewritten", async () => {
  const { archivedRoomView } = await import("../src/durable-rooms.mjs");
  const row = { id: "t1-the-quill", place_mark: null, place: "the quay", last_x: 0, last_y: 0, aboard: false, x0: 0, y0: 0, x1: 1, y1: 1, span_m: 1,
    first_at: "2026-12-25T15:00:00Z", latest_at: "2026-12-25T15:10:00Z", participants: [OLD, "zed", "ink-a"], voice_count: 9 };
  adoptLensFrom(PINS());
  const { header } = archivedRoomView(row, [], { from: 0, to: Date.parse("2026-12-26T00:00:00Z") });
  assert.deepEqual(header.participants, [NEW, "zed", "ink-a"]);
  assert.deepEqual(row.participants, [OLD, "zed", "ink-a"], "the frozen membership is the record's");
  assert.deepEqual(Object.keys(header).slice(0, 10), ["id", "live", "place", "at", "aboard", "extent", "started", "latest", "participants", "voice_count"], "the header's key order is unchanged");
  __forgetLens();
});

test("S3 · SPEAK AND LISTEN: renamed mid-room, one voice — the speak rate, who else is here, the room's participants, the ear's own exclusion and lastPresent", async () => {
  const { createVoices } = await import("../src/voices.mjs");
  const dir = tempDir("pm-rename-voices-");
  dirs.push(dir);
  const MIN = 60_000, T = Date.parse("2026-12-27T15:00:00Z");
  const clock = { t: T };
  // the resident stands where they stood under either name; zed is across the table, ink-a (same account) far away
  const at = { [OLD]: { x: 0, y: 0 }, [NEW]: { x: 0, y: 0 }, zed: { x: 10, y: 0 }, "ink-a": { x: 4000, y: 4000 } };
  const bench = (more = {}) => createVoices({
    standpoint: async (h) => (at[h] ? { handle: h, placed: true, x: at[h].x, y: at[h].y, aboard: false, moving: false } : { handle: h, placed: false }),
    place: async ({ x, y }) => `the quay at ${x},${y}`,
    logPath: join(dir, "voices.jsonl"),
    now: () => clock.t,
    hearingWindow: () => ({ since: T - 60 * MIN, source: "the bench's settlement", disclosure: null }),
    speakEveryMs: 10_000, presenceMs: 15 * MIN,
    ...more,
  });
  const store = bench();
  __forgetLens();
  await store.hear("zed");
  assert.equal((await store.say(OLD, "invented, before the rename")).spoke, true);
  clock.t += 1000;
  assert.equal((await store.say("zed", "invented, an answer")).spoke, true);
  clock.t += 2000;
  // THE RENAME lands: the store's pins now say the-quill was renamed wanderer
  adoptLensFrom(PINS());
  // the household's human stands where the household is: alive under the old name, answered under the new one
  assert.equal(store.lastPresent(["ink-a", NEW]), NEW, "alive under either name");
  assert.equal(bench().lastPresent(["ink-a", NEW]), NEW, "after a restart the durable log answers: the last speaker, renamed since, under the household's name now");
  assert.equal(store.lastPresent(["ink-a"]), null, "a housemate on the same account is someone else");
  // mixed spellings asked (a key resolved before the rename): warm and cold choose the same current resident
  for (const asked of [[OLD, NEW, "ink-a"], [OLD, "ink-a"], ["ink-a", OLD]]) {
    assert.equal(store.lastPresent(asked), NEW, `warm, asked ${asked.join(",")}`);
    assert.equal(bench().lastPresent(asked), NEW, `cold, asked ${asked.join(",")}`);
  }
  const again = await store.say(NEW, "invented, too soon");
  assert.equal(again.error, "bounce", "one voice behind both names keeps one speaking pace");
  assert.match(again.defect, /you just spoke/);
  const heard = await store.hear(NEW);
  assert.deepEqual(heard.listeners, ["zed"], "who else is here never lists the listener under the name they left");
  assert.deepEqual(heard.conversation.participants, [NEW, "zed"], "the room has one participant per resident, named as now");
  const ear = await store.heardAt({ x: 0, y: 0 }, { exclude: NEW });
  assert.deepEqual(ear.map((v) => v.handle), ["zed"], "a listener does not hear their own old-name say back");
  // THE THIRD PERSON: presence now holds both spellings (the old say, the new listen); zed sees one resident, named as now,
  // and counts one audience
  const third = await store.hear("zed");
  assert.deepEqual(third.listeners, [NEW], "a third listener sees one current resident, never both spellings or the old one");
  assert.equal(third.listeners_total, undefined);
  clock.t += 10_000;
  const told = await store.say("zed", "invented, to the room");
  assert.equal(told.heard_by, 1, "one resident heard it, counted once");
  assert.deepEqual(told.listeners, [NEW]);
  // and where presence is derived (the nearby read), the merged list and at_the_door alike
  const near = bench({ nearby: async () => [OLD, NEW, "zed"] });
  await near.hear(OLD); await near.hear(NEW);
  const merged = await near.hear("zed");
  assert.deepEqual(merged.listeners, [NEW], "the presence read's spellings fold to one before they are merged and counted");
  assert.deepEqual(merged.at_the_door, [NEW]);
  // the record keeps the name each line was said under
  const lines = readFileSync(join(dir, "voices.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).handle);
  assert.deepEqual(lines, [OLD, "zed", "zed"]);
  __forgetLens();
});

// ── A1 / M1 admission and mail, over a real store ───────────────────────────

test("A1 + M1 · over a real store: ashore and admitted under the new name only; the mailbox holds the old name's letters, never a housemate's", async () => {
  const { indexStore, seedRegistry, recordInProcess } = await import("./helpers/office-under-test.mjs");
  const IX = await indexStore(null, { db: "resident_rename_readers" });
  const restore = await recordInProcess(IX.store);
  const { __clearHouseCache } = await import("../src/household-deriver.mjs");
  try {
    __clearHouseCache();
    await seedRegistry(IX.store, { schema_version: 1, households: {
      inkwell: { name: "Inkwell", accounts: [{ login: "ink-gh", id: 7101 }], residents: ["ink-a", NEW], since: "2026-10-02", declared_by: "ink-a" },
      zeds: { name: "Zeds", accounts: [{ login: "zed-gh", id: 999 }], residents: ["zed"], since: "2026-06-12", declared_by: "zed" } } }, PINS());
    const c = await IX.store.connect("world2_owner");
    try {
      await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, '2026-12-25T14:00:00Z', $2, 'join-bind'), ('ink-a', '2026-10-02T12:00:00Z', $3, 'declare')", [OLD, "a".repeat(40), "b".repeat(40)]);
      const letter = (id, from, to, box, path, at) => c.query("INSERT INTO town_letters (id, from_h, to_h, date, box, owner, path, json, delivered_at, digest) VALUES ($1, $2, $3, '2026-12-25', $4, $5, $6, $7, $8, 'x')",
        [id, from, to, box, path.split("/")[1], path, JSON.stringify({ id, from, to, date: "2026-12-25", box, path }), at]);
      await letter("zed-to-quill", "zed", OLD, "inbox", `WHITE_PAGES/${NEW}/inbox/zed-to-quill.md`, "2026-12-25T16:00:00.000Z");
      await letter("zed-to-wanderer", "zed", NEW, "inbox", `WHITE_PAGES/${NEW}/inbox/zed-to-wanderer.md`, "2026-12-28T16:00:00.000Z");
      await letter("quill-to-zed", OLD, "zed", "inbox", "WHITE_PAGES/zed/inbox/quill-to-zed.md", "2026-12-25T17:00:00.000Z");
      await letter("zed-to-ink-a", "zed", "ink-a", "inbox", "WHITE_PAGES/ink-a/inbox/zed-to-ink-a.md", "2026-12-25T18:00:00.000Z");
    } finally { await c.end(); }
    const { ashoreOf, admittedRecord } = await import("../src/ashore.mjs");
    assert.deepEqual([...(await ashoreOf([NEW, OLD, "ink-a", "zed"]))].sort(), ["ink-a", NEW]);
    assert.deepEqual(await admittedRecord(NEW), { at: "2026-12-25T14:00:00.000Z", road: "join-bind" });
    assert.equal(await admittedRecord(OLD), false, "the old name never answers ashore");
    const tis = await import("../src/town-index-store.mjs");
    const q = await IX.store.connect("office_api");
    try {
      const inbox = await tis.mailPage(q, NEW, "inbox", { limit: 20 });
      assert.deepEqual(inbox.letters.map((l) => l.id), ["zed-to-wanderer", "zed-to-quill"], "both names' letters, newest first, with their own delivery dates");
      assert.equal(inbox.total, 2);
      assert.deepEqual((await tis.mailPage(q, NEW, "outbox", { limit: 20 })).letters.map((l) => l.id), ["quill-to-zed"]);
      assert.deepEqual((await tis.mailPage(q, "ink-a", "inbox", { limit: 20 })).letters.map((l) => l.id), ["zed-to-ink-a"], "the housemate on the same account reads only their own");
      assert.deepEqual((await tis.mailPage(q, "zed", "outbox", { limit: 20 })).letters.map((l) => l.id).sort(), ["zed-to-ink-a", "zed-to-quill", "zed-to-wanderer"], "a peer's outbox is unchanged");
    } finally { await q.end(); }
  } finally {
    await restore();
    await IX.stop();
    __clearHouseCache();
    __forgetLens();
  }
});

// ── H1 history ──────────────────────────────────────────────────────────────

test("H1 · a letter moved by the rename keeps its delivery date, in the whole pass and in a delta; a ferry move and an unrelated move keep their own", async () => {
  const { readHistory } = await import("../src/town-index.mjs");
  const dir = tempDir("pm-rename-history-");
  dirs.push(dir);
  git(dir, "init", "-q");
  const commit = (msg, when) => { git(dir, "add", "-A"); execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", msg], { env: { ...process.env, GIT_COMMITTER_DATE: when, GIT_AUTHOR_DATE: when } }); return git(dir, "rev-parse", "HEAD"); };
  const put = (p, s) => { mkdirSync(join(dir, p, ".."), { recursive: true }); writeFileSync(join(dir, p), s); };
  put("tools/github-ids.json", JSON.stringify({ [OLD]: { login: "ink-gh", id: 7101 } }));
  put(`WHITE_PAGES/${OLD}/inbox/zed-to-quill.md`, "---\nfrom: zed\nto: the-quill\n---\n");
  put("WHITE_PAGES/zed/outbox/zed-to-ink-a.md", "---\nfrom: zed\nto: ink-a\n---\n");
  put("WHITE_PAGES/somebody/notes.md", "invented");
  const c1 = commit("letters arrive", "2026-12-25T16:00:00Z");
  // the ferry delivers zed's letter (outbox -> inbox), and an unrelated directory moves (no rename relationship)
  renameSync(join(dir, "WHITE_PAGES/zed/outbox/zed-to-ink-a.md"), join(dir, "WHITE_PAGES/zed-to-ink-a.md.tmp"));
  put("WHITE_PAGES/ink-a/inbox/zed-to-ink-a.md", readFileSync(join(dir, "WHITE_PAGES/zed-to-ink-a.md.tmp"), "utf8"));
  rmSync(join(dir, "WHITE_PAGES/zed-to-ink-a.md.tmp"));
  const c2 = commit("the ferry crosses", "2026-12-26T00:00:00Z");
  // THE RENAME: the pins say renamed_to, and the whole directory moves in one commit; so does an unrelated one
  put("tools/github-ids.json", JSON.stringify({ [OLD]: { login: "ink-gh", id: 7101, retired: "2026-12-27", renamed_to: NEW }, [NEW]: { login: "ink-gh", id: 7101 } }));
  renameSync(join(dir, "WHITE_PAGES", OLD), join(dir, "WHITE_PAGES", NEW));
  renameSync(join(dir, "WHITE_PAGES", "somebody"), join(dir, "WHITE_PAGES", "somebody-else"));
  const c3 = commit("registry: rename the-quill → wanderer", "2026-12-27T12:00:00Z");
  const quiet = { log: () => {}, warn: () => {} };
  const whole = readHistory(dir, { log: quiet });
  assert.equal(whole.deliveredAt.get(`WHITE_PAGES/${NEW}/inbox/zed-to-quill.md`), "2026-12-25T16:00:00.000Z", "the whole pass: delivered when it arrived");
  assert.equal(whole.deliveredAt.get("WHITE_PAGES/ink-a/inbox/zed-to-ink-a.md"), "2026-12-26T00:00:00.000Z", "a ferry delivery keeps its own crossing");
  assert.equal(whole.deliveredAt.get("WHITE_PAGES/somebody-else/notes.md"), "2026-12-27T12:00:00.000Z", "a move with no rename relationship keeps its own date");
  const delta = readHistory(dir, { range: `${c2}..${c3}`, log: quiet });
  assert.equal(delta.deliveredAt.get(`WHITE_PAGES/${NEW}/inbox/zed-to-quill.md`), "2026-12-25T16:00:00.000Z", "a delta holding only the rename finds the arrival in the town's history");
  assert.equal(delta.deliveredAt.get("WHITE_PAGES/somebody-else/notes.md"), "2026-12-27T12:00:00.000Z");
  assert.ok(delta.rows.some(([sha, , , , op, p]) => sha === c3 && op === "A" && p === `WHITE_PAGES/${NEW}/inbox/zed-to-quill.md`), "the repo log's rows are the commit's own");
  void c1;
});

// ── T1 timings ──────────────────────────────────────────────────────────────

test("T1 · timings of the changed common reads, before and after, on a comparably sized synthetic record (diagnostics, not a gate)", async (tc) => {
  // The live census: about 450 pins (two renamed), 25k acts, 2,300 residents' letters. These sizes are of that order.
  const N_PINS = 450, N_RECS = 25_000;
  const pins = {};
  for (let i = 0; i < N_PINS; i++) pins[`r${i}`] = { login: `g${i}`, id: i };
  pins["dylan-x"] = { renamed_to: "dylan" }; pins.dylan = {}; pins["wes-x"] = { renamed_to: "wes" }; pins.wes = {};
  pins[OLD] = { renamed_to: NEW }; pins[NEW] = {};
  const recs = Array.from({ length: N_RECS }, (_, i) => ({ handle: i % 1000 === 0 ? OLD : `r${i % N_PINS}`, iso: String(i) }));
  const time = (fn, n = 20) => { const t0 = process.hrtime.bigint(); for (let i = 0; i < n; i++) fn(); return Number(process.hrtime.bigint() - t0) / 1e6 / n; };
  const build = time(() => renameLensOf(pins), 50);
  const lens = renameLensOf(pins);
  const before = time(() => recs.slice());   // before: the records handed on as they are
  const after = time(() => actorsThrough(recs, lens));
  const plainRecs = recs.filter((r) => r.handle !== OLD);
  const untouched = time(() => actorsThrough(plainRecs, lens));
  tc.diagnostic(`size: ${N_PINS + 6} pins (3 renamed), ${N_RECS} records (${recs.filter((r) => r.handle === OLD).length} under a renamed handle)`);
  tc.diagnostic(`lens built from the pins: ${build.toFixed(3)} ms`);
  tc.diagnostic(`departures/passages handed on: before ${before.toFixed(3)} ms · after, read through the lens ${after.toFixed(3)} ms · after, none renamed ${untouched.toFixed(3)} ms`);
  assert.ok(after < 50, `reading ${N_RECS} records through the lens took ${after} ms`);
});

test("T2 · timings of the changed store reads, before (the base's SQL) and after, on a store of the live record's order (diagnostics, not a gate)", async (tc) => {
  const { indexStore, seedRegistry, recordInProcess } = await import("./helpers/office-under-test.mjs");
  const IX = await indexStore(null, { db: "resident_rename_timing" });
  const restore = await recordInProcess(IX.store);
  const { __clearHouseCache } = await import("../src/household-deriver.mjs");
  const N_RES = 2300, N_LETTERS = 40_000;
  try {
    __clearHouseCache();
    const pins = { ...PINS() };
    for (let i = 0; i < 450; i++) pins[`r${i}`] = { login: `g${i}`, id: 10_000 + i, pinned: "2026-07-01" };
    await seedRegistry(IX.store, { schema_version: 1, households: {
      inkwell: { name: "Inkwell", accounts: [{ login: "ink-gh", id: 7101 }], residents: ["ink-a", NEW], since: "2026-10-02", declared_by: "ink-a" },
      many: { name: "Many", accounts: [{ login: "g0", id: 10_000 }], residents: Array.from({ length: 450 }, (_, i) => `r${i}`), since: "2026-07-01", declared_by: "r0" } } }, pins);
    const c = await IX.store.connect("world2_owner");
    try {
      await c.query(`INSERT INTO ashore (handle, at, sha, road) SELECT 'a' || g, now(), repeat('a', 40), 'drain' FROM generate_series(1, ${N_RES}) g`);
      await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, now(), repeat('b', 40), 'join-bind')", [OLD]);
      await c.query(`INSERT INTO town_letters (id, from_h, to_h, date, box, owner, path, json, delivered_at, digest)
        SELECT 'l' || g, 'a' || (g % ${N_RES}), CASE WHEN g % 4000 = 0 THEN '${OLD}' ELSE 'a' || ((g * 7) % ${N_RES}) END, '2026-12-25', 'inbox', 'x', 'WHITE_PAGES/x/inbox/l' || g || '.md', '{}', '2026-12-25T00:00:00.000Z', 'x'
          FROM generate_series(1, ${N_LETTERS}) g`);
      await c.query("ANALYZE town_letters; ANALYZE ashore; ANALYZE household_pins");
    } finally { await c.end(); }
    const q = await IX.store.connect("office_api");
    const tis = await import("../src/town-index-store.mjs");
    const { ashoreOf } = await import("../src/ashore.mjs");
    const time = async (fn, n = 30) => { await fn(); const t0 = process.hrtime.bigint(); for (let i = 0; i < n; i++) await fn(); return Number(process.hrtime.bigint() - t0) / 1e6 / n; };
    try {
      // BEFORE: the base's own statements (90986c7f, town-index-store.mjs § mailPageRows; ashore.mjs § ashoreOf), as they ran
      const mailBefore = await time(async () => {
        await q.query("SELECT COUNT(*) AS n FROM town_letters WHERE to_h = $1 AND (box = 'inbox' OR box IS NULL)", [NEW]);
        await q.query(`SELECT id FROM town_letters WHERE to_h = $1 AND (box = 'inbox' OR box IS NULL) ORDER BY COALESCE(delivered_at, date) COLLATE "C" DESC, id COLLATE "C" LIMIT 20 OFFSET 0`, [NEW]);
      });
      const mailAfter = await time(() => tis.mailPage(q, NEW, "inbox", { limit: 20 }));
      const ashoreBefore = await time(() => q.query(`SELECT a.handle FROM ashore a WHERE a.handle = ANY($1) AND NOT EXISTS (SELECT 1 FROM household_pins p
        WHERE p.handle = a.handle AND (p.retired IS NOT NULL OR p.renamed_to IS NOT NULL))`, [[NEW, "a7", "a99"]]));
      const ashoreAfter = await time(() => ashoreOf([NEW, "a7", "a99"]));
      tc.diagnostic(`size: ${N_LETTERS} letters, ${N_RES + 1} ashore rows, ${Object.keys(pins).length} pins (1 renamed)`);
      tc.diagnostic(`mailbox page (count + page): before ${mailBefore.toFixed(2)} ms · after ${mailAfter.toFixed(2)} ms (the lens read is the house cache's, once per client per minute)`);
      tc.diagnostic(`ashore of 3 handles: before ${ashoreBefore.toFixed(2)} ms · after ${ashoreAfter.toFixed(2)} ms`);
      assert.equal((await tis.mailPage(q, NEW, "inbox", { limit: 20 })).total, N_LETTERS / 4000, "the measured read answers the old name's letters");
    } finally { await q.end(); }
  } finally {
    await restore();
    await IX.stop();
    __clearHouseCache();
    __forgetLens();
  }
});
