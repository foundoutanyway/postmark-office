// world-read-shape.test.mjs — the bare world read's shape switch (POS-486).
//
// WORLD_READ_SHAPE=v0|v1|v2 picks the default bare read while fresh test agents
// measure the candidates (tools/read-eval/). Unset, the read is byte-identical
// to the read before the switch: the same object comes back, and the tool's
// description and schema are the very objects they were.
//
// ── THE RIG ─────────────────────────────────────────────────────────────────
//
// ride-bounce-names-the-stops.test.mjs's: the real world clone, hydrated to rows
// and published as the world graph snapshot, and a record holding no acts.
// kogane stands where the clone puts her, on her own parcel.
//
// Run: WORLD_CLONE=<a world checkout> node --test test/world-read-shape.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NO_WORLD, OFFICE_ROOT, worldClone } from "./fixture-paths.mjs";
import { publishWorld } from "./helpers/world-rows.mjs";

const CLONE = worldClone();
const HAVE_CLONE = Boolean(CLONE) && existsSync(join(CLONE, "WORLD", "world-state.json"));
const WHY_NOT = CLONE ? `the world clone at ${CLONE} is missing world-state.json` : NO_WORLD;

const ENV = { WORLD_MOVEMENT_V2: undefined, WORLD_PRESENCE: undefined, WORLD_APEX: "1", WORLD2_PG: "1", WORLD2_PG_URL: "postgres://world-read-shape/none", WORLD_READ_SHAPE: undefined };
const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
const setEnv = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
for (const [k, v] of Object.entries(ENV)) setEnv(k, v);

const { worldApex, APEX_TOOL, APEX_DESCRIPTION, fieldsFor } = await import("../src/world-apex.mjs");
const { __setPoolForTest } = await import("../src/world2-acts.mjs");
const { __setPoolForTest: __setPenPoolForTest } = await import("../src/world2-pen.mjs");
// THE PEN'S RECORD, UNREACHABLE AT ONCE (POS-1684, the red at 6893b8f9). This file's record (the stub above) answers the acts reads; the
// reads that go through the pen (household activity's shared batch, the calendar) were dialling WORLD2_PG_URL's made-up host instead,
// and how fast that dial fails is the runner's. Household activity waits for its batch for CALLER_WAIT_MS (1.5 s, a real timer) and
// then says `ACTIVITY_SLOW`; a batch that fails inside it says `ACTIVITY_UNAVAILABLE`. In CI the first read at a new crossing waited
// out the 1.5 s and the next did not, so two reads at one held instant differed in `lit_unknown` alone. A pen whose every connection is
// refused at once is the same record this file always meant, a store that cannot be read, minus the runner's dial time.
const PEN_UNREACHABLE = { connect: async () => { throw Object.assign(new Error("connect ECONNREFUSED: this file's record holds no pen store (world-read-shape fixture)"), { code: "ECONNREFUSED" }); } };
const { toolList, TOOLS: MCP_TOOLS } = await import("../src/mcp.mjs");
const { ONE_LINERS, namedFields, shapeRead, readShape, simplifyRing, describeAt, oneLine, paceKmH } = await import("../src/world-read-shape.mjs");
const { TOOLS } = await import("../src/mcp.mjs");
const { departurePace } = await import("../src/world-classes.mjs");

const WHO = "kogane";
const KOGANE_PARCEL = "kogane/the-well-house-parcel";
// PR-3's live lines: the act record's high-water mark and the acts after a cursor's
const LIVE = { rows: [], hw: null };
const KEY = { handles: new Set([WHO]) };
let dir;

before(() => {
  if (!HAVE_CLONE) return;
  dir = mkdtempSync(join(tmpdir(), "read-shape-"));
  execFileSync(process.execPath, [join(OFFICE_ROOT, "src", "world-hydrate.mjs"),
    "--world", CLONE, "--no-db", "--rows-out", join(dir, "rows.json"), "--no-gexf", "--no-lints"],
  { stdio: "ignore", env: { ...process.env, TMP: dir, TEMP: dir, TMPDIR: dir } });
  publishWorld(join(dir, "rows.json"), "the world clone's head");
  __setPenPoolForTest(PEN_UNREACHABLE);
  __setPoolForTest({ async query(sql, params) {
    const text = String(sql).replace(/\s+/g, " ");
    if (/max\(id\) AS hw, count\(\*\) AS n FROM acts/.test(text)) return { rows: [{ hw: null, n: "0" }] };
    if (/SELECT id, at, crossing, actor, action, payload FROM acts/.test(text)) return { rows: [] };
    // v2's one new read (POS-632): each resident's newest public act. This
    // record holds no acts; the active split is test/world-read-v2.test.mjs's.
    if (/CROSS JOIN LATERAL \(SELECT action, at FROM acts/.test(text)) return { rows: [] };
    if (/^SELECT max\(id\)::text AS hw FROM acts$/.test(text)) return { rows: [{ hw: LIVE.hw }] };
    if (/^SELECT action, at, at_anchor, at_dx, at_dy FROM acts WHERE actor = \$1/.test(text))
      return { rows: [{ action: "say", at: new Date(Date.now() - 4 * 60000), at_anchor: KOGANE_PARCEL, at_dx: 0, at_dy: 0 },
        { action: "note-to-self", at: new Date(Date.now() - 5 * 60000), at_anchor: KOGANE_PARCEL, at_dx: 0, at_dy: 0 }] };
    if (/FROM acts WHERE id > \$1::bigint AND action = ANY/.test(text)) return { rows: LIVE.rows.filter((r) => Number(r.id) > Number(params[0])) };
    if (/FROM acts WHERE action = ANY\(\$1::text\[\]\) ORDER BY acts\.id DESC/.test(text)) return { rows: [...LIVE.rows].reverse() };
    // The apex asks the store whose household each ground is (POS-350). This
    // record holds no registry, so every handle is its own household.
    if (/^SELECT handle, household FROM identities/.test(text)) return { rows: [] };
    throw new Error(`the record was asked something it does not answer: ${text.slice(0, 160)}`);
  } });
});

after(() => {
  __setPoolForTest(null);
  __setPenPoolForTest(null);
  for (const [k, v] of Object.entries(saved)) setEnv(k, v);
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** A bare read as the MCP door makes it at `shape` (undefined = the var unset): the door passes the shape in ctx. */
async function bareAt(shape, args = {}) {
  setEnv("WORLD_READ_SHAPE", shape);
  try { return await worldApex({ handle: WHO, ...args }, KEY, shape ? { readShape: readShape() } : {}); }
  finally { setEnv("WORLD_READ_SHAPE", undefined); }
}

// ── v0: nothing moves ───────────────────────────────────────────────────────

test("v0 is the default: unset, empty or unknown, and the switch hands back the very answer it was given", () => {
  assert.equal(readShape({}), "v0");
  assert.equal(readShape({ WORLD_READ_SHAPE: "" }), "v0");
  assert.equal(readShape({ WORLD_READ_SHAPE: "v1" }), "v1");
  assert.equal(readShape({ WORLD_READ_SHAPE: "v9" }), "v0", "an unknown shape is v0, never a guess");
  const answer = { records: { a: { id: "a", weight_parts: {} } }, actions: [{ action: "say" }] };
  assert.equal(shapeRead(answer, { shape: "v0" }), answer, "the same object, untouched");
});

test("v0: the bare read, the tool's description and its schema are byte-identical with the var unset and set to v0", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const unset = JSON.stringify(await bareAt(undefined));
  assert.equal(JSON.stringify(await bareAt("v0")), unset);
  assert.ok(!unset.includes("read_shape"), "v0 carries no shape marker");
  const listed = (shape) => { setEnv("WORLD_READ_SHAPE", shape); try { return JSON.stringify(toolList().find((t) => t.name === "world")); } finally { setEnv("WORLD_READ_SHAPE", undefined); } };
  assert.equal(listed("v0"), listed(undefined));
  assert.equal(APEX_TOOL.description, APEX_DESCRIPTION, "v0 describes itself in the words it had");
  assert.deepEqual(APEX_TOOL.inputSchema.properties.cards.enum, ["names"], "v0's cards take only names");
  assert.equal(APEX_TOOL.inputSchema, APEX_TOOL.inputSchema, "the same schema object every time at v0");
});

// ── the one-liners ──────────────────────────────────────────────────────────

test("every field a one-liner names is a field of that act's real schema, and every required field is named", () => {
  for (const [action, { fields }] of Object.entries(ONE_LINERS)) {
    const real = fieldsFor(action);
    assert.ok(Object.keys(real).length || fields.length === 0, `${action} has a schema`);
    for (const name of namedFields(fields))
      assert.ok(name in real, `${action}'s line names "${name}", which its schema (${Object.keys(real).join(", ")}) does not take`);
    const named = new Set(namedFields(fields));
    for (const [name, spec] of Object.entries(real))
      if (spec?.required) assert.ok(named.has(name), `${action}'s line leaves out its required field "${name}"`);
  }
});

// ── v1 and v2 ───────────────────────────────────────────────────────────────

test("v1: bodies kept, records lean, polygons said, the ground by name, each act one line", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const full = await bareAt(undefined);
  const lean = await bareAt("v1");
  assert.equal(lean.read_shape, "v1");
  const named = new Set([...full.within.map((m) => m.id), ...full.nearby.map((o) => o.id)]);
  for (const id of named) {
    assert.ok(lean.records[id], `${id} is named by the read and keeps its record`);
    assert.equal(lean.records[id].body, full.records[id].body, `${id} keeps its body`);
  }
  for (const [id, rec] of Object.entries(lean.records)) {
    assert.ok(!("weight_parts" in rec), `${id} drops weight_parts`);
    if (full.records[id].weight !== undefined) assert.equal(rec.weight, full.records[id].weight, `${id} keeps its weight total`);
    for (const k of Object.keys(rec)) assert.ok(["id", "by", "kind", "class", "tier", "at", "extent", "body", "weight", "image", "dials", "shape", "vertices", "points"].includes(k), `${id} carries ${k}`);
    if (full.records[id].points?.length) {
      assert.equal(rec.shape, "polygon");
      assert.equal(rec.vertices, full.records[id].points.length);
      const inside = full.within.some((m) => m.id === id);
      if (inside) assert.ok(rec.points.length <= 8 && rec.points.length >= 3, `${id} (within) keeps an outline of at most 8`);
      else assert.ok(!("points" in rec), `${id} (not within) is said, not drawn`);
    }
  }
  // WLD-29, the pointer model: no class rides `records` by name and no dial table rides the read, at any shape
  assert.ok(!("the-town/resident" in lean.records) && !("the-town/resident" in full.records), "the mover's class is not carried by name");
  assert.ok(!("dials" in lean) && !("dials" in full), "no town-wide dial table");
  const groundIds = Object.keys(full.records).filter((id) => !named.has(id) && full.records[id].kind !== "class");
  assert.ok(groundIds.length > 0, "the rig's read carries a ground set");
  assert.deepEqual(lean.ground.map((g) => g.id), groundIds, "the ground set becomes names, in order");
  for (const g of lean.ground) { assert.equal(typeof g.title, "string"); assert.ok(!(g.id in lean.records)); }
  assert.deepEqual(lean.actions.map((a) => a.action), full.actions.map((a) => a.action), "the same acts, one line each");
  for (const a of lean.actions) assert.match(a.line, /Fields: .+\.$|No fields\.$/);
  assert.deepEqual(lean.granted, full.granted, "what is open is the same; only how much is said changes");
  assert.ok(JSON.stringify(lean).length < JSON.stringify(full).length / 2, "the lean read is less than half the size");
});

test("v1: cards: \"full\" gives today's cards back, and cards: \"names\" is the dial it always was", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const full = await bareAt(undefined);
  assert.deepEqual((await bareAt("v1", { cards: "full" })).actions, full.actions);
  assert.deepEqual((await bareAt("v1", { cards: "names" })).actions, (await bareAt(undefined, { cards: "names" })).actions);
});

// ── v2 (POS-632): the world read v2, opt-in per call ───────────────────────

const URL_RE = /https?:\/\/|\.png\b|\.jpe?g\b|token_url/;
const v2At = (args = {}) => worldApex({ handle: WHO, read_shape: "v2", ...args }, KEY, {});

test("v2: the blocks in read order, and none of v1's keys", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const v2 = await v2At();
  assert.equal(v2.read_shape, "v2");
  const keys = Object.keys(v2);
  for (const k of ["you", "now", "view", "who", "can", "law", "more", "reading_law"]) assert.ok(keys.includes(k), `v2 carries ${k}`);
  for (const k of ["within", "nearby", "records", "ground", "present", "actions", "granted", "actors", "standpoint"])
    assert.ok(!keys.includes(k), `v2 leaves ${k} out`);
  assert.ok("happened" in v2.now, "happened is always present (ruled 20:26)");
  assert.match(v2.now.happened.since, /^crossing \d+$/);
  assert.ok(v2.who.unavailable || (Array.isArray(v2.who.active) && typeof v2.who.around_but_quiet.count === "number"), "who is a block, or says why not");
  assert.equal(v2.you.handle, WHO);
  assert.ok(Array.isArray(v2.heard), "heard is read on the main thread (W4): a list, empty when the room is quiet");
});

test("v2: the view's places are v1's nearby, in the engine's rank, grouped by bearing", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const v1 = await bareAt("v1");
  const v2 = await v2At();
  const groups = Object.entries(v2.view).filter(([k]) => k !== "how");
  // POS-933: a parcel rides under its house (`parcel`), so it is a place of the view but no row of its own
  assert.deepEqual(groups.flatMap(([, rows]) => rows.flatMap((r) => [r.id, ...(r.parcel ? [r.parcel.id] : [])])).sort(), v1.nearby.map((o) => o.id).sort(), "the same places");
  const rank = new Map(v1.nearby.map((o, i) => [o.id, i]));
  for (const [b, rows] of groups)
    for (let i = 1; i < rows.length; i++) assert.ok(rank.get(rows[i - 1].id) < rank.get(rows[i].id), `${b} keeps the rank`);
  const firsts = groups.map(([, rows]) => Math.min(...rows.flatMap((r) => [rank.get(r.id), ...(r.parcel ? [rank.get(r.parcel.id)] : [])]))); // a parcel under its house still seats its group
  assert.deepEqual(firsts, [...firsts].sort((a, b) => a - b), "each group sits at its best member's rank");
});

test("v2: no url anywhere in a bare read, and a picture is a flag", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const v2 = await v2At();
  assert.doesNotMatch(JSON.stringify(v2), URL_RE);
  for (const [b, rows] of Object.entries(v2.view)) if (b !== "how") for (const r of rows) if ("image" in r) assert.equal(r.image, true);
});

// THE SIZE BUDGET IS 10,000 (Darko, 2026-10-19 13:58, on POS-632). The ≤5K was
// the build's target; Darko's 22:33 ruling put every mark's whole body back
// (bodies win; the lever is rows, never bodies), and 8K held CI meanwhile on
// Wright's word, until the read outgrew it as law granted acts (the consume card,
// +58; POS-697's field tails, ~+250): 8,069 on CI. The cap is a guard against
// runaway growth, not a target.
test("v2: within the budget as the MCP door serves it, at the rig's standpoint (10k, Darko on POS-632)", { skip: !HAVE_CLONE && WHY_NOT }, async (t) => {
  const served = JSON.stringify(await v2At(), null, 1).length; // mcp.mjs § the answer's text block
  t.diagnostic(`v2 served ${served} characters`);
  assert.ok(served <= 10000, `v2 served is ${served} characters`);
  // POS-1094: the same read as the door's default, carrying the line on the default, still inside the ceiling
  const asDefault = JSON.stringify(await worldApex({ handle: WHO }, KEY, { readShape: "v2" }), null, 1).length;
  t.diagnostic(`v2 as the default, with its line: ${asDefault} characters`);
  assert.ok(asDefault <= 10000, `v2 as the default is ${asDefault} characters`);
});

test("v2: every mark the bare read shows carries its whole body (Darko 22:33)", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const { unbodied } = await import("./helpers/mark-bodies.mjs");
  const v2 = await v2At();
  assert.deepEqual(unbodied(v2), []);
  for (const [b, rows] of Object.entries(v2.view)) if (b !== "how") for (const r of rows) assert.equal(typeof r.body, "string", r.id);
  assert.ok(v2.you.within.length >= 1 && v2.you.within.every((m) => typeof m.body === "string" && m.name));
});

test("G4: with no cursor, happened reaches back to the previous crossing's start (review-555 § 2)", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  setEnv("WORLD_MOVEMENT_V2", "1");
  try {
    const v2 = await v2At();
    const { currentCrossing } = await import("../src/crossings.mjs");
    assert.equal(v2.now.happened.since, `crossing ${currentCrossing() - 1}`);
    assert.ok(!v2.now.happened.unavailable, "the delta is read with movement on");
  } finally { setEnv("WORLD_MOVEMENT_V2", undefined); }
});

test("v2: with presence off, who says so rather than showing an empty room", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  setEnv("WORLD_PRESENCE", undefined);
  const v2 = await v2At();
  assert.match(v2.who.unavailable ?? "", /presence is not switched on/);
});

test("v2: diagnostics rides v2 only; cards: full adds every card whole beside can, and names says can by name (POS-697 item 6)", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const d = await v2At({ diagnostics: true });
  assert.ok(d.diagnostics?.law, "the full law block is behind the flag");
  assert.ok(!("diagnostics" in await v2At()));
  assert.equal((await worldApex({ handle: WHO, diagnostics: true }, KEY, {})).code, 422);
  const glance = await v2At();
  const full = await v2At({ cards: "full" });
  assert.ok(!full.error, JSON.stringify(full).slice(0, 300));
  const acts = Object.entries(glance.can).filter(([k]) => !["not_here", "as", "unavailable"].includes(k)).flatMap(([, g]) => Object.keys(g));
  assert.ok(acts.length > 0);
  assert.deepEqual(Object.keys(full.cards).sort(), [...acts].sort(), "a card for every act can lists");
  for (const act of acts) assert.deepEqual(full.cards[act].fields, (await v2At({ read: act })).card?.fields ?? full.cards[act].fields, `${act}: the same fields its read card carries`);
  assert.deepEqual(full.can, glance.can, "can is unchanged beside the cards");
  assert.ok(!("cards" in glance), "omitted, no cards");
  const names = await v2At({ cards: "names" });
  for (const [group, list] of Object.entries(names.can)) if (!["not_here", "as", "unavailable"].includes(group)) assert.ok(Array.isArray(list) && list.every((a) => typeof a === "string"), group);
  const { unexplained } = await import("../src/read-grammar.mjs");
  assert.deepEqual(unexplained("world", full, 2), []);
  assert.equal((await v2At({ telling: true })).code, 422, "v2 tells no prose; v1 does (review-555 nit)");
});

// ONE CLOCK (POS-1684). The apex reads the process clock for the crossing it stands at (`"crossing":{"n":…}`) and this file's record
// dates its acts from it too, so two reads compared byte for byte must stand at one instant: in CI on 17 December the v1 read and the
// per-call v1 read were the same 10,025 bytes but for `"crossing":{"n":375}` against `376`, a run straddling 00:00Z. The comparison runs
// with the process clock (node:test's Date mock) held at one instant.
async function perCallShapeWins() {
  const v1 = JSON.stringify(await bareAt("v1"));
  setEnv("WORLD_READ_SHAPE", "v2");
  try {
    assert.equal(JSON.stringify(await worldApex({ handle: WHO, read_shape: "v1" }, KEY, { readShape: readShape() })), v1, "read_shape: v1 under a v2 office is today's v1");
    assert.equal((await worldApex({ handle: WHO }, KEY, { readShape: readShape() })).read_shape, "v2", "the office's default is v2 when the env says so");
  } finally { setEnv("WORLD_READ_SHAPE", undefined); }
  assert.equal((await v2At()).read_shape, "v2", "a REST call that asks gets v2 too (W1)");
  assert.ok(!("read_shape" in await worldApex({ handle: WHO }, KEY, {})), "a REST call that does not ask is v0, as ever");
  return v1;
}

test("v2: the per-call shape wins over the process's, both ways; v1 is the bytes it was", { skip: !HAVE_CLONE && WHY_NOT }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await perCallShapeWins();
});

// THE BOUNDARY, ON PURPOSE (POS-1684): the same comparison held at the last millisecond before the wall clock's next crossing boundary
// `B`, and at `B` itself. Each side is whole and byte-equal, and the two sides really stand at different crossings.
test("v2: the per-call shape wins and v1 is the bytes it was, AT EITHER SIDE OF A CROSSING BOUNDARY", { skip: !HAVE_CLONE && WHY_NOT }, async (t) => {
  const { currentCrossing, nextCrossingAt } = await import("../src/crossings.mjs");
  const B = Date.parse(nextCrossingAt(Date.now()));
  t.mock.timers.enable({ apis: ["Date"], now: B - 1 });
  const before = JSON.parse(await perCallShapeWins());
  t.mock.timers.setTime(B);
  const after = JSON.parse(await perCallShapeWins());
  const n = (a) => JSON.stringify(a).match(/"crossing":\{"n":(\d+)/)?.[1];
  assert.deepEqual([Number(n(before)), Number(n(after))], [currentCrossing(B - 1), currentCrossing(B - 1) + 1], "the two sides stand at the crossings either side of the line");
  // and at each side, household activity's answer is the record's own (a store that cannot be read), never the runner's dial time
  const { ACTIVITY_UNAVAILABLE, ACTIVITY_SLOW } = await import("../src/household-activity.mjs");
  for (const side of [before, after]) {
    assert.ok(JSON.stringify(side).includes(JSON.stringify(ACTIVITY_UNAVAILABLE).slice(1, -1)), "the lights say the store could not be read");
    assert.ok(!JSON.stringify(side).includes(JSON.stringify(ACTIVITY_SLOW).slice(1, -1)), "and never that it did not answer in time");
  }
});

test("G9: read: \"view\" is the whole view, ranked as the glance ranks it, with more seats", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const glance = await v2At();
  const whole = await worldApex({ handle: WHO, read: "view", args: { limit: 30 } }, KEY, {});
  assert.equal(whole.read, "view");
  // a place is in a view as a row of its own, or as the parcel a row carries (POS-933: a parcel rides under its house when the house is in
  // view, and a wider view can bring the house in). POS-1401: until the pin moved to World S214 this counted rows only, and at S214 the
  // glance's kogane/the-well-house-parcel is a row there and rides under a kogane house in the whole view's 30.
  const ids = (v) => Object.entries(v).filter(([k]) => k !== "how").flatMap(([, rows]) => rows.flatMap((r) => [r.id, ...(r.parcel?.id ? [r.parcel.id] : [])]));
  assert.ok(ids(whole.view).length >= ids(glance.view).length, "at least the glance's places");
  for (const id of ids(glance.view)) assert.ok(ids(whole.view).includes(id), `${id} is in the whole view too`);
  assert.doesNotMatch(JSON.stringify(whole), URL_RE);
  assert.equal((await worldApex({ handle: WHO, read: "view", args: { bogus: 1 } }, KEY, {})).code, 422, "a field the read does not take is refused by name");
  const { unbodied } = await import("./helpers/mark-bodies.mjs");
  assert.deepEqual(unbodied(whole), [], "every place in the whole view carries its whole body (Darko 22:33)");
  assert.deepEqual(unbodied(await worldApex({ handle: WHO, read: "happening" }, KEY, {})), [], "an event's place and a departure's destination too");
});

test("G9: read: \"who\", \"happened\" and \"happening\" answer their block whole, under its own name", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  for (const block of ["who", "happened", "happening"]) {
    const r = await worldApex({ handle: WHO, read: block }, KEY, {});
    assert.equal(r.read, block);
    assert.ok(block in r, `${block} rides under its own name`);
    assert.deepEqual(Object.keys(r).sort(), ["read", block, "cursor", "reading_law"].sort());
  }
});

test("PR-3: every v2 read hands back a cursor; passing it back reads only what came after it, live", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const { CURSOR_RE, decodeCursor } = await import("../src/read-grammar.mjs");
  setEnv("WORLD_MOVEMENT_V2", "1");
  LIVE.rows = [];
  LIVE.hw = "100";
  try {
    const first = await v2At();
    assert.match(first.cursor, CURSOR_RE);
    assert.equal(decodeCursor(first.cursor).hw, "100", "the record's high-water mark at this read");
    assert.ok(first.more.includes(`since: "${first.cursor}"`), "the more line carries this read's own cursor (PR-5)");
    LIVE.rows = [{ id: "101", actor: "elowen", action: "walk", at: new Date(), at_anchor: KOGANE_PARCEL, at_dx: 3, at_dy: 0 }];
    LIVE.hw = "101";
    const next = await v2At({ since: first.cursor });
    assert.equal(next.now.happened.since, "your last read (the cursor)");
    assert.deepEqual(next.now.happened.around_you.events.map((e) => e.who), ["elowen"], "only the act after the cursor");
    assert.equal(next.now.happened.complete, true, "nothing was cut");
    const old = await v2At({ since: "c1.0.0.100" });
    assert.equal(old.now.happened.complete, false, "a reach back past the last 14 crossings is clamped, and said");
    assert.match(old.now.happened.reach, /clamped to the last 14 crossings/);
    assert.equal(decodeCursor(next.cursor).hw, "101");
    LIVE.rows = [];
    const quiet = await v2At({ since: next.cursor });
    assert.equal(quiet.now.happened.around_you.count, 0, "nothing new is a true answer");
  } finally { setEnv("WORLD_MOVEMENT_V2", undefined); LIVE.rows = []; LIVE.hw = null; }
});

test("POS-687: world { since_crossing: n } and a crossing number in since answer `happened`, renamed with no until, and unclamped however far back", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const { currentCrossing } = await import("../src/crossings.mjs");
  const { HAPPENED_REACH } = await import("../src/world-apex.mjs");
  setEnv("WORLD_MOVEMENT_V2", "1");
  try {
    const n = Math.max(0, currentCrossing() - HAPPENED_REACH - 5); // past the v2 read's reach
    for (const [args, field] of [[{ since_crossing: n }, "since_crossing"], [{ since: n }, "since (a crossing number)"]]) {
      const r = await worldApex({ handle: WHO, ...args }, KEY, {});
      assert.ok(!r.error, JSON.stringify(r).slice(0, 300));
      assert.ok(r.happened && typeof r.happened === "object" && !r.happened.unavailable, `${field}: the read carries happened`);
      assert.equal(r.happened.reach, undefined, `${field}: the old spelling's reach is never clamped`);
      assert.deepEqual(r.renamed, [{ field, now: 'since: "<cursor>" (the cursor from your last reply)', answers_until: null }]);
    }
  } finally { setEnv("WORLD_MOVEMENT_V2", undefined); }
  const props = APEX_TOOL.inputSchema.properties;
  for (const k of ["since", "since_crossing"]) assert.doesNotMatch(props[k].description, /until train\//, `${k}: no end date in its words`);
});

test("PR-4: investigate: on a resident rides the bare read, v1 and v2, with public acts only", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  for (const shape of [undefined, "v2"]) {
    const r = await worldApex({ handle: WHO, investigate: WHO, ...(shape ? { read_shape: shape } : {}) }, KEY, {});
    assert.ok(!r.error, JSON.stringify(r).slice(0, 300));
    assert.equal(r.investigated?.kind, "resident", `investigated rides ${shape ?? "v0"}`);
    // POS-659: every instance read carries a one-line class pointer
    assert.equal(r.investigated.class_pointer, 'kind: resident · an entity — explain: "resident"', `the pointer rides ${shape ?? "v0"}`);
    assert.deepEqual(r.investigated.recent.acts.map((a) => a.did), ["said something"], "the say as the fact of it; the note never");
    assert.ok(!JSON.stringify(r.investigated).includes("note-to-self"));
    const { unbodied } = await import("./helpers/mark-bodies.mjs");
    assert.deepEqual(unbodied(r.investigated), [], "every mark under investigated carries its body");
    // POS-697 G2b: v2 answers the focus alone; v0 is the whole read plus investigated, as before
    if (shape === "v2") assert.deepEqual(Object.keys(r), ["you", "investigated", "more", "reading_law", "read_shape"]);
    else assert.ok(Array.isArray(r.within), "v0 keeps the whole read");
  }
  assert.ok(!("investigated" in await v2At()), "absent when not asked");
  assert.equal((await worldApex({ handle: WHO, investigate: KOGANE_PARCEL }, KEY, {})).code, 422, "a mark is mark:'s");
  // POS-659: and a mark's read (the mark: focus, world_investigate's own answer) points at its class, which explain: climbs
  // ⚑ EITHER WORLD (LOGOS v2 part 2, W2): the kind rung files parcel under
  // sited, so the chain and the pointer gain a rung there. Each world's chain is
  // pinned with the pointer it must print; any other chain is a change to read.
  const PARCEL_POINTER_BY_CHAIN = {
    "mark,postmark-node": 'kind: parcel · a mark — explain: "parcel"', // the world CI pins
    "sited,mark,postmark-node": 'kind: parcel · a sited · a mark — explain: "parcel"', // W2
  };
  const parcel = (await worldApex({ handle: WHO, mark: KOGANE_PARCEL }, KEY, {})).focus;
  const climbed = await worldApex({ explain: "parcel" }, KEY, {});
  assert.equal(climbed.class, "the-town/parcel");
  const chain = climbed.extends.map((c) => c.class).join();
  assert.ok(Object.hasOwn(PARCEL_POINTER_BY_CHAIN, chain), `parcel climbs ${chain}, which neither world files`);
  assert.equal(parcel?.class_pointer, PARCEL_POINTER_BY_CHAIN[chain], JSON.stringify(parcel ?? null).slice(0, 200));
  assert.equal((await worldApex({ handle: WHO, investigate: WHO, mark: KOGANE_PARCEL }, KEY, {})).code, 422, "one focus at a time");
  assert.equal((await worldApex({ handle: WHO, investigate: WHO, read: "view" }, KEY, {})).code, 422);
  // a creature (POS-637 PR-C): one no fold holds is "no creature", or the law is unreadable and it says so
  const creature = (await v2At({ investigate: "creature:wolf-270-1" })).investigated;
  assert.ok(creature.code === 404 || /creatures' law cannot be read/.test(creature.unavailable ?? ""), JSON.stringify(creature).slice(0, 200));
});

test("explain: every key of the real v2 read at the rig's standpoint has a row", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const { unexplained } = await import("../src/read-grammar.mjs");
  assert.deepEqual(unexplained("world", await v2At(), 2), []);
  assert.deepEqual(unexplained("world", await v2At({ diagnostics: true }), 2), []);
  assert.deepEqual(unexplained("world", await v2At({ investigate: WHO }), 2), []);
});

test("v1: the description says the lean read and its size, and cards takes \"full\"", () => {
  for (const shape of ["v1"]) {
    setEnv("WORLD_READ_SHAPE", shape);
    try {
      assert.match(APEX_TOOL.description, /SIZE: a bare call is the lean read, roughly \d+k characters as of 2026-11/);   // POS-896: the sentence's as-of month moves with the measurement it states (16,009 / 16,290 chars, 2026-11)
      assert.doesNotMatch(APEX_TOOL.description, /50–80k/);
      assert.doesNotMatch(APEX_TOOL.description, /the full mark record/);
      assert.match(APEX_TOOL.description, /read_shape: "v2" is the compact read, at about half this size, and the door's default once it is set so/, "POS-687: the SIZE sentence names v2; POS-1094: it no longer calls v2 opt-in");
      assert.doesNotMatch(APEX_TOOL.description, /opt-in/);
      assert.deepEqual(APEX_TOOL.inputSchema.properties.cards.enum, ["names", "full"]);
    } finally { setEnv("WORLD_READ_SHAPE", undefined); }
  }
});

test("an outline keeps at most 8 vertices, from the ring itself", () => {
  const ring = Array.from({ length: 20 }, (_, i) => [Math.round(100 * Math.cos(i / 20 * 2 * Math.PI)), Math.round(100 * Math.sin(i / 20 * 2 * Math.PI))]);
  const out = simplifyRing(ring, 8);
  assert.equal(out.length, 8);
  for (const p of out) assert.ok(ring.some((q) => q[0] === p[0] && q[1] === p[1]), "every kept vertex is one of the ring's");
});

test("a description that moved fails soft: the v0 words come back, nothing throws (#455 review, finding 2)", () => {
  const moved = "a description someone rewrote";
  assert.equal(describeAt(moved, "v1"), moved);
  assert.notEqual(describeAt(APEX_DESCRIPTION, "v1"), APEX_DESCRIPTION, "the real description still swaps; this test is the loud signal when it stops");
});

// ── the numbers in the lines, held against their sources (#455 review, finding 5) ──

test("walk's pace is the resident class's dial: the class's own dial gives the line, and a changed dial changes it", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  // WLD-29, the pointer model: no dial table rides the read, so the line is
  // priced from the class's own dial, as the walk itself is (departurePace)
  const dial = departurePace();
  assert.ok(Number(dial) > 0, "the class carries the pace dial");
  const full = await bareAt(undefined);
  assert.ok(!("dials" in full) && !("the-town/resident" in full.records), "the read carries no dial table and no class by name");
  const lean = await bareAt("v1");
  assert.ok(lean.actions.find((a) => a.action === "walk").line.includes(`about ${dial / 12} km an hour`), "the line says the class's pace");
  const walk = full.actions.find((a) => a.action === "walk");
  assert.match(oneLine(walk, { pace: paceKmH({ pace_km_per_crossing: 120 }) }).line, /about 10 km an hour/);
  assert.doesNotMatch(oneLine(walk).line, /km an hour/, "with no dial in hand the line names no speed");
  // the shape is handed the class's dial: a different dial, a different line
  const shaped = shapeRead(full, { shape: "v1", paceKmPerCrossing: 36, within: full.within.map((m) => m.id), named: [...full.within, ...full.nearby].map((m) => m.id) });
  assert.match(shaped.actions.find((a) => a.action === "walk").line, /about 3 km an hour/);
});

test("leave-mark's ≤150 and 1✦ are the door's own: the body cap and the commons stake as the act's schema states them", () => {
  const lm = TOOLS.find((t) => t.name === "world_leave_mark");
  assert.match(lm.inputSchema.properties.body.description, /maximum 150 characters/, "the body cap the line repeats");
  assert.match(lm.description, /pass stamps: 1 to stake it/, "the commons stake the line repeats");
  assert.ok(ONE_LINERS["leave-mark"].fields.includes("body (≤150)"));
  assert.match(ONE_LINERS["leave-mark"].says, /elsewhere you stake 1✦/);
});

test("v2: the description says the v2 read and its size, and read_shape is on every shape's schema", () => {
  setEnv("WORLD_READ_SHAPE", "v2");
  try {
    // POS-1094: true size (8,315 served at the rig, 8,389 with the line on the default), the default, and v1 callable
    assert.match(APEX_TOOL.description, /SIZE: a bare call is the world read v2, the default read, roughly 8k characters/);
    assert.match(APEX_TOOL.description, /read_shape: "v1" is the older, fuller read/);
    assert.doesNotMatch(APEX_TOOL.description, /opt-in/);
    assert.match(APEX_TOOL.inputSchema.properties.read_shape.description, /default/);
    assert.doesNotMatch(APEX_TOOL.inputSchema.properties.read_shape.description, /opt-in|Omit it for the older/);
  } finally { setEnv("WORLD_READ_SHAPE", undefined); }
  assert.deepEqual(APEX_TOOL.inputSchema.properties.read_shape.enum, ["v1", "v2"], "W1: a caller picks v1 or v2; v0 stays the REST cockpit's and the env's");
});

test("the lean read's stated size is near what it measures at the rig's standpoint", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  for (const shape of ["v1"]) {
    const chars = JSON.stringify(await bareAt(shape)).length;
    setEnv("WORLD_READ_SHAPE", shape);
    try {
      const stated = Number(/the lean read, roughly (\d+)k characters/.exec(APEX_TOOL.description)?.[1]) * 1000;
      assert.ok(chars > stated * 0.5 && chars < stated * 1.5, `${shape}: measured ${chars}, stated roughly ${stated}`);
    } finally { setEnv("WORLD_READ_SHAPE", undefined); }
  }
});

// ── NO TOWN-WIDE TABLE AT ANY VERSION, AND THE LEAN SIZE IS THE DIGEST-FREE ONE ──
// (WLD-29, the pointer model: Wright, AUTHORITY 2026-10-13T19:16:02.257Z.)
// Neither the dials digest nor the activity map rides a default read at v0, v1
// or v2; the 18k/17k budget the digest was given is gone with it. Measured at
// kogane on the CI world pin: before WLD-29 (train 13a9c24f, ddc8cdd2) v1
// 14,200 chars; with the digest (5db0d39f) 16,362; the pointer model 14,055.
// On train/2026-w43 of 10-17 (world pin daef8487) v1 measures 15,613, so
// SIZE_LEAN kept the train's own ~15k. SIZE_LEAN states what the read measures
// without the digest and never a budget, and it is kept factual (POS-896): v1
// measures 16,009 chars at world pin 7f5f61c8 and 16,290 at 8ed486ed (kogane's
// standpoint, measured 2026-11-05), the same keys and the same 19 records, the growth
// being two more `not_yours` rows (data in an existing field, no new field), so
// it says roughly 16k. The stated number must stay within
// 85–108% of the measured read: the old 17k text fails it, and so does a dials
// table put back on the read (the control below proves the check can see one).
// v2 is the world read v2 since POS-632 (world-read-v2.mjs § shapeV2), its own
// shape with its own size words: it is held to carrying no table here, and its
// size is that module's to pin.
const stated = (shape) => Number(/the lean read, roughly (\d+)k characters/.exec(describeAt(APEX_DESCRIPTION, shape))?.[1]) * 1000;

test("NO DIGEST AT ANY VERSION: v0, v1 and v2 carry no `dials` and no `activity`, and the lean read measures what SIZE_LEAN says — a digest put back is past it", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const full = await bareAt(undefined);
  for (const shape of [undefined, "v0", "v1", "v2"]) {
    const r = await bareAt(shape);
    for (const k of ["dials", "activity", "households", "house_of"]) assert.ok(!(k in r), `${shape ?? "unset"}: the read carries \`${k}\``);
    assert.ok(!JSON.stringify(r).includes('"house_of"'), `${shape ?? "unset"}: a resident→house map rides somewhere in the read`);
  }
  const { worldDialsPage } = await import("../src/world.mjs");
  const table = (await worldDialsPage()).dials;
  assert.ok(Object.keys(table).length > 10 && table["the-town/resident"], "the page's dial table exists, at its own door");
  for (const shape of ["v1"]) {
    const lean = await bareAt(shape);
    const chars = JSON.stringify(lean).length;
    console.log(`    LEAN SIZE · ${shape} ${chars} chars, stated roughly ${stated(shape)}`);
    assert.ok(chars >= stated(shape) * 0.85 && chars <= stated(shape) * 1.08, `${shape}: measured ${chars}, stated roughly ${stated(shape)}`);
    assert.doesNotMatch(describeAt(APEX_DESCRIPTION, shape), /pinned under/, `${shape}: the digest's budget is gone`);
    // the control: the same read with the dial table put back is past the stated size
    const back = shapeRead({ ...full, dials: table }, { shape, paceKmPerCrossing: 60, within: full.within.map((m) => m.id), named: [...full.within, ...full.nearby].map((m) => m.id) });
    assert.ok(JSON.stringify(back).length > stated(shape) * 1.08, `${shape}: a dial table back on the read (${JSON.stringify(back).length}) would not be seen`);
  }
});

// ── POS-745 / POS-811: the pointers the doors hand out lead somewhere ───────

test("POS-745 F1: every world.<read> the doorstep hands out answers when followed", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const { herePart } = await import("../src/doorstep-apex.mjs");
  const glance = await v2At();
  // the real glance gives world.you and world.who; a synthetic happening_here gives the third pointer
  const items = herePart({ ...glance, happening_here: [{ what: "a gathering", kind: "event", phase: "underway", place: { id: "kogane/the-well-house-parcel" } }] });
  const froms = items.map((it) => it.from).filter((f) => /^world\./.test(f));
  for (const want of ["world.you", "world.who", "world.happening"]) assert.ok(froms.includes(want), "the doorstep hands out " + want);
  for (const from of new Set(froms)) {
    const r = await worldApex({ handle: WHO, read: from.slice("world.".length), read_shape: "v2" }, KEY, {});
    assert.ok(!r.error, from + " is followed to a 200, not " + JSON.stringify(r).slice(0, 200));
    assert.equal(r.read, from.slice("world.".length));
  }
  const you = await worldApex({ handle: WHO, read: "you", read_shape: "v2" }, KEY, {});
  assert.deepEqual(you.you, glance.you, "read: \"you\" is the glance's own you, whole (the houses in within keep their lit flags)");
});

test("POS-745 F2: the bounce's readable_here lists the v2 blocks, and each listed block answers", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const { BLOCK_READS } = await import("../src/world-read-v2.mjs");
  const bounced = await worldApex({ handle: WHO, read: "no-such-act" }, KEY, {});
  assert.equal(bounced.code, 422);
  for (const b of Object.keys(BLOCK_READS)) {
    assert.ok(bounced.readable_here.includes(b), "readable_here lists " + b);
    assert.ok(bounced.hint.split("readable too, each whole: ")[1]?.split(/[,.]\s*/).includes(b), "the hint says " + b);
    const r = await worldApex({ handle: WHO, read: b }, KEY, {});
    assert.ok(!r.error, "following " + b + " from the bounce answers: " + JSON.stringify(r).slice(0, 160));
  }
  assert.ok(bounced.readable_here.includes("say"), "the acts are still listed");
});

test("POS-745 F3: world_note names the read that gives the note back, and that read answers", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  // POS-1377: world_note is DELISTED (the apex writes it: world { do: "note-to-self" }) but still DEFINED and callable, so its description is read
  // from the definition, which is what a direct caller sees; membership in the roster is a different question from being listed.
  assert.ok(!toolList().some((t) => t.name === "world_note"), "world_note is no longer listed");
  const note = MCP_TOOLS.find((t) => t.name === "world_note");
  assert.ok(note, "world_note is still defined");
  assert.match(note.description, /world \{ do: "note-to-self", handle: "<own-resident>", args: \{ body: "…" \} \}/, "and names the apex write that replaces it");
  assert.doesNotMatch(note.description, /world_orient/, "no tool by that name is listed");
  const m = /world \{ read: "([a-z-]+)" \}/.exec(note.description);
  assert.ok(m, "it names a world read: " + note.description.slice(0, 300));
  assert.ok(!toolList().some((t) => t.name === "world_orient"), "the old name is not a listed tool");
  const r = await worldApex({ handle: WHO, read: m[1] }, KEY, {});
  assert.ok(!r.error, JSON.stringify(r).slice(0, 200));
  assert.ok("note" in r, "the read answers { note }");
});

test("POS-811: a say receipt's latest (milliseconds) passed as since on a world read says what it is", { skip: !HAVE_CLONE && WHY_NOT }, async () => {
  const latest = 1792022882579; // what voices.mjs hands back as 'latest'
  setEnv("WORLD_MOVEMENT_V2", "1");
  try {
    for (const args of [{ since: latest }, { since: String(latest) }, { since_crossing: latest }, { read: "happened", since_crossing: latest }, { read: "happened", since: latest }, { read: "who", since: String(latest) }]) {
      const r = await v2At(args);
      assert.equal(r.code, 422, JSON.stringify(args) + " bounces");
      assert.match(r.defect, /say timestamp \(milliseconds\), not a cursor/);
      assert.match(r.hint, /read: "say"/, "it says where the stamp belongs");
      assert.match(r.hint, /the cursor the v2 read handed you/, "and what since takes");
    }
    // what since DOES take still answers: the v2 read's own cursor, and an old crossing number
    const first = await v2At();
    assert.ok(!(await v2At({ since: first.cursor })).error);
    assert.ok(!(await v2At({ since: 250 })).error);
  } finally { setEnv("WORLD_MOVEMENT_V2", undefined); }
});
