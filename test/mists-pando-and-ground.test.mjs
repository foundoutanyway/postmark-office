// mists-pando-and-ground.test.mjs — the Mists' other roads (POS-468 B).
//
// Pando Peak keeps its own air: a clearing round all
// its ground, the Post Office's landing with it, so the ride is the one link
// between Pando and the map. Proved here with the office's own ride code (its
// timetable and set-down points) and the walk door's own road reading:
//   ride in → set down in clear ground; walk inside Pando → allowed (going
//   home, for the household whose parcel is there); ride out → set down in
//   town; walk out of Pando → refused at the wall.
// And the two guards: no mark placed or moved onto ground
// behind the wall, and no portal ground that sets anyone down there.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mistsOnTheRoad, mistsWallOn, mistsGroundCheck, mistsNewGround, MISTS_FIRST_CROSSING, MISTS_UNREADABLE } from "../src/world.mjs";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { vesselServiceFrom } from "../src/world-movement.mjs";
import { depositPointFor, stopsOfService } from "../src/world-ride.mjs";
import { worldClone, NO_WORLD } from "./fixture-paths.mjs";
import { lastStandingCrossing, lastStandingKeyframe } from "./helpers/mists-standing.mjs";

const CLONE = worldClone();
const SKELETON_PATH = CLONE ? join(CLONE, "WORLD", "skeleton.json") : null;
const SKELETON = SKELETON_PATH && existsSync(SKELETON_PATH) ? JSON.parse(readFileSync(SKELETON_PATH, "utf8")) : null;
const ENGINE = CLONE ? join(CLONE, "tools", "world-engine.mjs") : null;
const READY = !!SKELETON?.mists?.clearings_m?.some((k) => k.id === "pando")
  && existsSync(ENGINE) && readFileSync(ENGINE, "utf8").includes("export function mistsRoad");
const WHY_NOT = !CLONE ? NO_WORLD : `the world clone at ${CLONE} predates Pando's clearing or mistsRoad (POS-468); the pin moves to them with the world's merge`;

const LANDING = "the-town/the-pando-landing";
const QUAY = "the-town/the-post-office";
const PANDO_PARCEL = "vermillion/the-pando-peak-parcel";
const SOURCE = readFileSync(new URL("../src/world.mjs", import.meta.url), "utf8");
const APEX = readFileSync(new URL("../src/world-apex.mjs", import.meta.url), "utf8");

test("THE PANDO ROADS: ride in, walk inside, ride out, and a walk out of Pando refused", { skip: !READY && WHY_NOT }, async () => {
  const worldState = JSON.parse(readFileSync(join(CLONE, "WORLD", "world-state.json"), "utf8"));
  const { service } = await vesselServiceFrom(worldState, { repo: CLONE });
  assert.ok(service, "the Post Office's timetable reads");
  assert.ok(stopsOfService(service).some((s) => s.markId === LANDING), "she still calls at the Pando landing");
  const at = (id) => depositPointFor(id, service) ?? worldState.marks.find((m) => m.id === id)?.at;
  const landing = at(LANDING), quay = worldState.marks.find((m) => m.id === QUAY).at;
  const home = worldState.marks.find((m) => m.id === PANDO_PARCEL).at;
  for (const c of [SKELETON.mists.schedule[0].crossing, lastStandingCrossing(SKELETON.mists)]) {   // WLD-147: a withdrawn record's last keyframe has no Mists
    // ride in: the ride sets you down at the landing, and the landing is clear ground
    assert.equal(await mistsWallOn(CLONE, SKELETON, [landing], c), null, `the landing is clear at ${c}`);
    // walk inside: from the landing home to the Pando parcel, an open road
    const inside = await mistsOnTheRoad(CLONE, SKELETON, landing, home, c);
    assert.ok(inside && !inside.refused, `the road home inside Pando walks at ${c}`);
    // ride out: the quay is clear, and the road from it into town is open
    assert.equal(await mistsWallOn(CLONE, SKELETON, [quay], c), null, `the quay is clear at ${c}`);
    assert.ok(!(await mistsOnTheRoad(CLONE, SKELETON, quay, { x: 0, y: 0 }, c))?.refused);
    // walk out: no road from Pando reaches the map
    const out = await mistsOnTheRoad(CLONE, SKELETON, landing, { x: 0, y: 0 }, c);
    assert.ok(out?.refused, `a walk out of Pando is refused at the wall at ${c}`);
  }
  // every stop she calls at is clear ground at every keyframe she called there. A stop the timetable gained after the Mists were
  // withdrawn (skeleton mists.withdrawn_from) was never a stop while the wall stood, so it is judged from the withdrawal on:
  // glyph/the-jetty joined on 2026-12-14 (POS-1600/a, Darko: "Yes, add it"; the wheelhouse line in World 130c8fcc), long after
  // crossing 289 (WLD-147). Until 2026-12-23 this judged every stop at every keyframe, and every stop then had stood since before
  // the Mists; the jetty's ground lay behind the wall's 390 m creep from the west border at crossing 272, when nothing called there.
  const AFTER_THE_MISTS = new Set(["glyph/the-jetty"]);
  assert.ok(Number.isInteger(SKELETON.mists.withdrawn_from), "the record says when the Mists were withdrawn");
  for (const c of SKELETON.mists.schedule.map((e) => e.crossing))
    for (const stop of stopsOfService(service)) {
      if (AFTER_THE_MISTS.has(stop.markId) && c < SKELETON.mists.withdrawn_from) continue;
      assert.equal(await mistsWallOn(CLONE, SKELETON, [at(stop.markId) ?? stop.at], c), null, `${stop.markId} is clear at ${c}`);
    }
  // and the late stop is judged at all: it is on the timetable, and clear at the withdrawal's keyframe
  for (const id of AFTER_THE_MISTS) assert.ok(stopsOfService(service).some((s) => s.markId === id), `${id} is one of her stops, so the exemption is not stale`);
});

test("the wall helper: a point in town is clear, a point past the border is behind the wall, and before the Mists nothing is", { skip: !READY && WHY_NOT }, async () => {
  const last = lastStandingCrossing(SKELETON.mists);
  assert.equal(await mistsWallOn(CLONE, SKELETON, [{ x: 0, y: 0 }], last), null);
  const past = { x: 0, y: SKELETON.mists.border_m.minY - 500 };
  assert.deepEqual(await mistsWallOn(CLONE, SKELETON, [{ x: 0, y: 0 }, past], last), { x: past.x, y: past.y });
  assert.equal(await mistsWallOn(CLONE, SKELETON, [past], SKELETON.mists.schedule[0].crossing - 1), null);
  assert.equal(await mistsWallOn(CLONE, { physics_registry: {} }, [past], last), null, "no Mists on the record");
});

// WLD-38 (Wright, AUTHORITY 2026-10-13T05:16:12Z) replaced this door's Mists
// vetoes: placement no longer refuses ground behind the wall (422) or refuses
// while it cannot read the wall (503) — it writes the valid mark and its receipt
// carries the forecast, or `mists-forecast-unavailable`. The walk, portal and
// landing checks below keep the wall exactly as before. The real door is driven
// in test/mists-forecast.test.mjs; this pin keeps the ORDER.
test("THE PLACEMENT DOOR forecasts the Mists for the mark's ground after every other judgment and before either pen writes; it vetoes nothing", () => {
  const door = SOURCE.slice(SOURCE.indexOf("export async function leaveMarkViaOffice"), SOURCE.indexOf("export async function withdrawMarkViaOffice") > 0 ? SOURCE.indexOf("export async function withdrawMarkViaOffice") : undefined);
  // POS-1221: the calls are pinned by their own text, not the `await` before them (each now runs inside its timing segment, `actSpan("m_…", () => …)`)
  const asked = door.indexOf("placementForecast({ worldClone,");
  assert.ok(asked > 0, "the placement door asks for the forecast");
  assert.ok(asked > door.indexOf("RING_CLAIM_SENTENCE") && asked > door.indexOf("const clean = {"), "after every other judgment of the mark");
  assert.ok(door.indexOf("journalLeaveMark(clean") > 0 && asked < door.indexOf("journalLeaveMark(clean") && asked < door.indexOf("draftWrite("), "and before either pen writes");
  assert.ok(!door.includes("await mistsGroundCheck(worldClone,"), "placement no longer vetoes on the wall");
  assert.doesNotMatch(door, /this ground stands behind the wall of the Mists/);
  assert.ok(!door.includes("bounce(503, MISTS_UNREADABLE"), "nor refuses while it cannot read it");
});

// WLD-6 A (RULED by Darko 2026-10-16 20:04): turned round. Entering a ground sets you
// down at its landing point even behind the Mists' wall: you entered it, it shelters you.
test("A PORTAL GROUND sets its entrant down at its landing point even behind the wall: no wall check before the landing", () => {
  // the slice starts at the guard (review-600): a wall check added there, before landOnEnter, is caught too
  assert.ok(APEX.indexOf("export async function groundLandsAfterEnter") > 0 && APEX.indexOf("export async function groundLandsAfterEnter") < APEX.indexOf("async function landOnEnter"), "the guard stands before the landing");
  const land = APEX.slice(APEX.indexOf("export async function groundLandsAfterEnter"), APEX.indexOf("// ── the read mode"));
  assert.ok(land.indexOf("await write(WORLD_CLONE,") > 0, "the landing is written through the land pen");
  assert.equal(land.includes("mistsGroundCheck("), false, "no wall check is asked");
  assert.doesNotMatch(land, /sets no one down there; you stay where you entered/);
});

// ── FAIL CLOSED (POS-468 B, the seam review) ─────────────────────────────────
// A guard that cannot read the wall must not wave ground through it: from the
// Mists' first crossing, a world that will not load, an engine that will not
// import, or one without the reading refuses. A record with no schedule passes.
const MISTS_ON = { mists: { border_m: { minX: -10, minY: -10, maxX: 10, maxY: 10 }, schedule: [{ crossing: MISTS_FIRST_CROSSING, front_m: 0, veil: 0 }] } };
const HERE = [{ x: 0, y: 0 }];

test("FAIL CLOSED: a world that will not load refuses from the Mists' first crossing, and before it changes nothing", async () => {
  const unreadable = async () => { throw new Error("no world clone"); };
  assert.deepEqual(await mistsGroundCheck(CLONE ?? "nowhere", unreadable, HERE, MISTS_FIRST_CROSSING), { unreadable: true });
  assert.deepEqual(await mistsGroundCheck(CLONE ?? "nowhere", async () => null, HERE, MISTS_FIRST_CROSSING + 40), { unreadable: true }, "a world with no skeleton is as unread");
  assert.equal(await mistsGroundCheck(CLONE ?? "nowhere", unreadable, HERE, MISTS_FIRST_CROSSING - 1), null);
});

test("FAIL CLOSED: an engine that will not import, or one without the reading, refuses from the first crossing", async () => {
  assert.deepEqual(await mistsGroundCheck("G:/no/such/clone", async () => MISTS_ON, HERE, MISTS_FIRST_CROSSING), { unreadable: true });
  const dir = mkdtempSync(join(tmpdir(), "mists-old-engine-"));
  try {
    mkdirSync(join(dir, "tools"));
    writeFileSync(join(dir, "tools", "world-engine.mjs"), "export const DIALS = {};\n");
    assert.deepEqual(await mistsGroundCheck(dir, async () => MISTS_ON, HERE, MISTS_FIRST_CROSSING), { unreadable: true }, "no mistsAt / mistsHere");
    assert.equal(await mistsGroundCheck(dir, async () => MISTS_ON, HERE, MISTS_FIRST_CROSSING - 1), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("THE QUIET PASS: a record that truly carries no Mists schedule is not refused, at any crossing", async () => {
  assert.equal(await mistsGroundCheck("G:/no/such/clone", async () => ({ physics_registry: {} }), HERE, MISTS_FIRST_CROSSING + 100), null);
});

test("the floor the office holds while it cannot read the record is the record's own first crossing", { skip: !READY && WHY_NOT }, () => {
  assert.equal(MISTS_FIRST_CROSSING, SKELETON.mists.schedule[0].crossing);
});

test("FAIL CLOSED AT THE DOORS: the mark door answers 503 in plain words with Retry-After; the landing sets no one down", () => {
  assert.equal(MISTS_UNREADABLE, "the office cannot read the world to check the wall; try again");
  const server = readFileSync(new URL("../src/server.mjs", import.meta.url), "utf8");
  assert.ok(server.includes('if (code === 503 && obj?.defect === MISTS_UNREADABLE && !res.hasHeader?.("retry-after"))') && server.includes('res.setHeader("retry-after", String(MISTS_RETRY_AFTER_S));'), "the 503 carries Retry-After");
  // a ground's landing no longer reads the wall at all (WLD-6 A), so it cannot fail on reading it
  const land = APEX.slice(APEX.indexOf("export async function groundLandsAfterEnter"), APEX.indexOf("// ── the read mode"));
  assert.equal(land.includes("MISTS_UNREADABLE"), false);
});

// ── THE TOWN'S OWN GREAT MARKS (POS-468 B) ───────────────────────────────────
// Its sea, its channel and the root's box already reach behind the wall by the
// last keyframe. An amend is asked only about the ground it adds, so re-filing
// one in place is not refused; moving or widening it onto the wall still is.
test("AN AMEND ASKS ONLY ABOUT THE GROUND IT ADDS: the-sea's real outline, re-filed at the last keyframe, passes; moved south, it is refused", { skip: !READY && WHY_NOT }, async () => {
  const { ringOf } = await import("../src/ring-box.mjs");
  const worldState = JSON.parse(readFileSync(join(CLONE, "WORLD", "world-state.json"), "utf8"));
  const sea = worldState.marks.find((m) => m.id === "the-town/the-sea");
  const last = lastStandingCrossing(SKELETON.mists);
  const outline = ringOf(sea.points);
  assert.ok(outline?.length > 10, "the sea carries its outline");
  // the problem: the whole outline reaches behind the wall by the last keyframe
  assert.ok((await mistsGroundCheck(CLONE, async () => SKELETON, outline, last))?.wall, "the-sea's own ground reaches behind the wall");
  // re-filed in place: no new ground, nothing asked, nothing refused
  assert.deepEqual(mistsNewGround(sea, outline), { points: [], edges: [] });
  // the root's 320 km box, re-filed as it stands: nothing new either
  const root = worldState.marks.find((m) => m.id === "the-town/let-there-be-light");
  const hw = root.extent.w / 2, hh = root.extent.h / 2;
  assert.deepEqual(mistsNewGround(root, [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: root.at.x + x, y: root.at.y + y }))), { points: [], edges: [] });
  // moved 3 km south: the new ground is asked, and the wall refuses it
  const moved = outline.map((p) => ({ x: p.x, y: p.y + 3000 }));
  const fresh = mistsNewGround(sea, moved);
  assert.ok(fresh.edges.length > 0);
  assert.ok((await mistsGroundCheck(CLONE, async () => SKELETON, fresh, last))?.wall, "moved onto the wall, refused");
  // a new placement has no old footprint: all of it is asked
  assert.equal(mistsNewGround(null, outline).edges.length, outline.length, "every side of a new mark is asked");
});

test("THE SIDES ARE ASKED, NOT ONLY THE CORNERS: a thin outline whose corners stand in town and in Pando's clearing is refused", { skip: !READY && WHY_NOT }, async () => {
  const last = lastStandingCrossing(SKELETON.mists);
  const pando = SKELETON.mists.clearings_m.find((k) => k.id === "pando");
  const thin = [{ x: 0, y: 0 }, { x: pando.x, y: pando.y }, { x: pando.x + 5, y: pando.y }];
  assert.equal(await mistsWallOn(CLONE, SKELETON, thin, last), null, "every corner stands clear (the bare-corner check would pass it)");
  const seen = await mistsGroundCheck(CLONE, async () => SKELETON, mistsNewGround(null, thin), last);
  assert.ok(seen?.wall, "its side runs through the wall, and it is refused");
});

test("A FILLED NOTCH IS NEW GROUND: an amend that fills a concave notch reaching into the wall is refused, and one that keeps it is not", { skip: !READY && WHY_NOT }, async () => {
  const last = lastStandingCrossing(SKELETON.mists);
  const m = SKELETON.mists, eastFace = m.border_m.maxX - lastStandingKeyframe(m).front_m;   // the east wall's face at the last standing keyframe
  const x0 = eastFace - 300, x1 = eastFace + 200;                       // the mark straddles the face
  // an old mark already standing across the face, with a notch cut in from the west
  const notched = [[x0, 0], [x1, 0], [x1, 300], [x0, 300], [x0, 200], [eastFace + 100, 200], [eastFace + 100, 100], [x0, 100]].map(([x, y]) => ({ x, y }));
  const old = { at: { x: (x0 + x1) / 2, y: 150 }, points: notched.map((p) => [p.x, p.y]) };
  const same = mistsNewGround(old, notched);
  assert.deepEqual(same, { points: [], edges: [] }, "re-filed as it stands, it adds nothing");
  const filled = [[x0, 0], [x1, 0], [x1, 300], [x0, 300]].map(([x, y]) => ({ x, y }));
  const fresh = mistsNewGround(old, filled);
  assert.ok(fresh.edges.length > 0, "filling the notch adds ground");
  assert.ok((await mistsGroundCheck(CLONE, async () => SKELETON, fresh, last))?.wall, "and the notch reached into the wall, so it is refused");
  // filling a notch that lies wholly on clear ground is not refused
  const clearOld = { at: { x: 0, y: 150 }, points: notched.map((p) => [p.x - 3000, p.y]) };
  const clearFill = filled.map((p) => ({ x: p.x - 3000, y: p.y }));
  assert.equal(await mistsGroundCheck(CLONE, async () => SKELETON, mistsNewGround(clearOld, clearFill), last), null);
});
