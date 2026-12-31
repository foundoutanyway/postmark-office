// read-grammar.test.mjs — explain:, the read grammar's second move (POS-632).
//
// One table, four doors. These hold: the fixed shape; the tutorial at an
// empty path; an unknown path refused with the list; and COVERAGE: every key a
// bare read can carry has a row, so a new key with no explain reds here by
// name. The world's coverage is the v2 read with every optional block filled;
// the town's is its bare read at each shape. The household's live read needs
// the index rig, so its coverage rides test/foyer-shrink.test.mjs.
//
// Run: node --test test/read-grammar.test.mjs

import test from "node:test";
import assert from "node:assert/strict";

process.env.WORLD_APEX = "1";
const { EXPLAIN, EXPLAIN_DOORS, TUTORIAL, explainAnswer, explainRow, explainPath, keyPaths, unexplained, encodeCursor, decodeCursor, CURSOR_RE } = await import("../src/read-grammar.mjs");
const { liveLines, LIVE_KINDS, LIVE_SCAN, LIVE_HW_SQL, LIVE_AFTER_SQL, LIVE_NEWEST_SQL } = await import("../src/world-happened.mjs");
const { shapeV2, BLOCK_READS } = await import("../src/world-read-v2.mjs");
const { worldApex } = await import("../src/world-apex.mjs");
const { townApex, TOWN_DISPATCHABLE, TOWN_READABLE, TOWN_READS, TOWN_READ_NEEDS } = await import("../src/town-apex.mjs");
const { householdApex, HOUSEHOLD_DISPATCHABLE, HOUSEHOLD_OFFERED, HOUSEHOLD_READABLE, HOUSEHOLD_READ_FIELDS, HOUSEHOLD_READ_NEEDS } = await import("../src/household-apex.mjs");
const { TOOLS } = await import("../src/mcp.mjs");

const NOW = Date.parse("2026-10-15T00:08:00Z");

test("every row has the fixed shape, and changes is one of the three cadences", () => {
  assert.deepEqual(EXPLAIN_DOORS, ["world", "household", "doorstep", "town"]);
  for (const door of EXPLAIN_DOORS) for (const [path, r] of Object.entries(EXPLAIN[door])) {
    assert.equal(typeof r.what, "string", `${door} ${path}: what`);
    assert.ok(r.what.length <= 200, `${door} ${path}: what is one line`);
    assert.equal(typeof r.deeper, "string", `${door} ${path}: deeper`);
    assert.ok(["live", "settled", "weekly"].includes(r.changes), `${door} ${path}: changes`);
    for (const k of Object.keys(r)) assert.ok(["what", "detail", "deeper", "changes"].includes(k), `${door} ${path}: ${k}`);
  }
});

// The town's posts read asks "which class?" when nobody says (town-posts.mjs § judgePostsClass), so a row that sends a reader there names one.
test("every row that sends a reader to the town's posts names a class (postmark#5875)", () => {
  let seen = 0;
  for (const door of EXPLAIN_DOORS) for (const [path, r] of Object.entries(EXPLAIN[door])) for (const text of [r.deeper, r.detail ?? ""])
    for (const [call] of text.matchAll(/town \{ read: "posts"[^}]*\}(?: \})?/g)) {
      seen++;
      assert.match(call, /args: \{[^}]*class: "/, `${door} ${path}: ${call}`);
    }
  assert.ok(seen >= 5, `the rows that point there were found (${seen})`);
});

test("explain answers docs in one shape, a wildcard covers data-named keys, and an empty path is the tutorial", () => {
  const who = explainAnswer("world", "who.active");
  assert.deepEqual(Object.keys(who), ["explains", "what", "deeper", "changes"]);
  assert.equal(who.explains, "who.active");
  assert.equal(explainRow("world", "view.NNW"), EXPLAIN.world["view.*"]);
  assert.equal(explainRow("household", "papers.wright"), EXPLAIN.household["papers.*"]);
  const t = explainAnswer("town", "");
  assert.equal(t.tutorial, TUTORIAL);
  assert.match(TUTORIAL, /explain: "<path>"/);
  assert.match(TUTORIAL, /explain: "<act>" .*world \{ explain: "walk" \}/, "the tutorial a refusal sends you to says an act can be asked about");
  const bad = explainAnswer("world", "nope.nothing");
  assert.equal(bad.code, 422);
  assert.ok(bad.explainable.includes("who"));
  assert.equal(explainPath({ explain: "" }), "", "an empty explain is present, not absent");
  assert.equal(explainPath({}), null);
});

test("coverage: every key of a full v2 world read, to depth 2, has a row", () => {
  const full = shapeV2({
    deep: null, handle: "wright", standpoint: { x: 1, y: 2, seat: {}, arrival: {}, enters_on_arrival: {} }, spine: [{ id: "a", body: "b" }],
    here: "here", near: { id: "n/m", name: "M", body: "b" }, holdings: ["x"], stancesAwaiting: 3, note: "n", frame: { vessel: "v" }, crossing: 250, nextCrossingIn: "1h 00m",
    air: "air", canon: "S1", nextSettlement: "06:00Z", sinceCrossing: 249,
    happened: { to_you: { complete: true }, around_you: { count: 0, events: [] } },
    viewRows: [{ id: "a/b", name: "B", bearing: "N", band: "close by", distM: 5, weight: 20, lifted: true, image: true }],
    events: [{ id: "e/1", title: "E", place: { name: "P" }, phase: "underway", ends: "2026-10-15T04:00:00Z" }],
    departures: { next: [{ at: "2026-10-15T01:00:00Z", toward: "t/s" }] }, mists: { in_wall: true },
    crowd: Array.from({ length: 10 }, (_, i) => ({ handle: `r${i}`, distance_m: i, bearing: "N", band: "close by" })),
    active: new Map(Array.from({ length: 10 }, (_, i) => [`r${i}`, { action: "say", at: NOW }])), activeUnavailable: "x", nowMs: NOW,
    entries: [{ action: "say" }, { action: "candy" }], handles: ["wright", "rei"], humanHere: ["say"], notYours: [{ action: "build", because: "x" }],
    focus: { a: 1 }, found: { b: 1 }, diagnostics: { law: {} },
  });
  assert.deepEqual(unexplained("world", { ...full, heard: [], renamed: [] }, 2), []);
  assert.ok(keyPaths(full).includes("who.more_active"), "the fixture reaches the capped branch");
});

test("coverage: the town's bare read at every shape has a row for every key", async () => {
  for (const shape of [undefined, "t1", "t2"]) {
    const t = await townApex({}, null, shape ? { readShape: shape } : {});
    assert.ok(!t.error, `the town's bare read answers at ${shape ?? "t0"}`);
    assert.deepEqual(unexplained("town", t, 1), [], `town at ${shape ?? "t0"}`);
  }
});

test("the one cursor round-trips the crossing, the clock and the record's high-water mark; anything else is not a cursor", () => {
  const c = encodeCursor({ crossing: 250.4, ms: 1792022882579.7, hw: "18234" });
  assert.equal(c, "c1.250.1792022882579.18234");
  assert.match(c, CURSOR_RE);
  assert.deepEqual(decodeCursor(c), { crossing: 250, ms: 1792022882579, hw: "18234" });
  assert.deepEqual(decodeCursor("c1.250.5."), { crossing: 250, ms: 5, hw: null }, "a record that could not be read leaves the mark empty");
  for (const bad of ["", "250", "c2.250.5.1", "c1.x.5.1", "yesterday"]) assert.equal(decodeCursor(bad), null, bad);
});

test("the live lines: after a cursor's mark by the primary key, else the newest at or after the crossing's start; placed by anchor", async () => {
  const at = (m) => new Date(Date.parse("2026-10-15T00:00:00Z") + m * 60000);
  const rows = [
    { id: "11", actor: "elowen", action: "walk", at: at(1), at_anchor: "a/b", at_dx: 1, at_dy: 2 },
    { id: "12", actor: "fizz", action: "say", at: at(2), at_anchor: "a/b", at_dx: 0, at_dy: 0 },
    { id: "13", actor: "ghost", action: "take", at: at(3), at_anchor: "nowhere", at_dx: 0, at_dy: 0 },
  ];
  const asked = [];
  const query = async (sql, params) => {
    asked.push({ sql, params });
    if (sql === LIVE_HW_SQL) return [{ hw: "13" }];
    if (sql === LIVE_AFTER_SQL) return rows.filter((r) => Number(r.id) > Number(params[0])).reverse(); // newest first, as the SQL orders
    if (sql === LIVE_NEWEST_SQL) return [...rows].reverse();
    throw new Error("unexpected");
  };
  const compose = ({ anchor, dx, dy }, centreOf) => { const c = centreOf(anchor); return c ? { x: c.x + dx, y: c.y + dy } : null; };
  const centreOf = (id) => (id === "a/b" ? { x: 100, y: 200 } : null);
  const after = await liveLines({ afterId: "11", query, centreOf, compose });
  assert.deepEqual(after.lines.map((l) => [l.actor, l.type, l.payload.x]), [["fizz", "emission", 100]], "after 11 only, and an unplaceable act is left out");
  assert.equal(after.hw, "13");
  assert.deepEqual(asked.find((q) => q.sql === LIVE_AFTER_SQL).params, ["11", Object.keys(LIVE_KINDS), LIVE_SCAN]);
  const since = await liveLines({ sinceMs: at(2).getTime(), query, centreOf, compose });
  assert.deepEqual(since.lines.map((l) => l.actor), ["fizz"], "the newest at or after the start, oldest first");
  assert.equal(await liveLines({ query: async () => null, centreOf, compose }), null, "no store: the log alone");
  assert.equal(await liveLines({ query: async () => { throw new Error("down"); }, centreOf, compose }), null);
  assert.ok(!Object.keys(LIVE_KINDS).includes("note-to-self"), "a private act is never a line");
});

test("PR-5: the MCP server's instructions are the tutorial, the same text explain: \"\" answers, with the reading law", async () => {
  const { MCP_INSTRUCTIONS, READING_LAW } = await import("../src/mcp.mjs");
  assert.ok(MCP_INSTRUCTIONS.includes(TUTORIAL));
  assert.ok(MCP_INSTRUCTIONS.includes(READING_LAW));
  for (const move of ["1. Look:", "2. Ask:", "3. Go deeper:", "4. Catch up:"]) assert.ok(TUTORIAL.includes(move), move);
  assert.match(MCP_INSTRUCTIONS, /DARKO/);
});

// until POS-1094 (2026-11-16) this asserted: v2 "the recommended way to look", plain world { } "the older, fuller read (still the default)"
test("POS-687/POS-1094: the tutorial's plain world { } is the compact v2 glance, the default; the older read is read_shape: \"v1\"; only v2 hands a cursor", () => {
  const lines = TUTORIAL.split("\n");
  const worlds = lines.filter((l) => /world \{/.test(l) && /^\s+(world|household) /.test(l));
  assert.match(worlds[0], /world \{ \}.*the compact glance.*read_shape: "v2", the default.*world \{ read_shape: "v1" \} is the older, fuller read/);
  assert.doesNotMatch(TUTORIAL, /opt-in|still the default|recommended way to look/);
  assert.match(lines.find((l) => /^\s+household \{ \}/.test(l)), /read_shape: "v2", the default; "v1" is the older read/);
  assert.match(lines.find((l) => l.includes("4. Catch up:")), /the doorstep and the v2 world read hand you a cursor/);
  assert.doesNotMatch(TUTORIAL, /2026-w44/);
});

test("a gap longer than the scan is a glance of its NEWEST acts; the mark handed back is the top; complete is false (review-559 § 1)", async () => {
  const N = LIVE_SCAN + 200;
  const rows = Array.from({ length: N }, (_, i) => ({ id: String(1001 + i), actor: `r${i}`, action: "walk", at: new Date(1e12 + i * 1000), at_anchor: "a/b", at_dx: 0, at_dy: 0 }));
  const query = async (sql, params) => {
    if (sql === LIVE_HW_SQL) return [{ hw: String(1000 + N) }];
    if (sql === LIVE_AFTER_SQL) { const after = rows.filter((r) => Number(r.id) > Number(params[0])); return (/ORDER BY acts\.id DESC/.test(sql) ? after.reverse() : after).slice(0, params[2]); } // the store honours the SQL's own order
    throw new Error("unexpected");
  };
  const got = await liveLines({ afterId: "1000", query, centreOf: () => ({ x: 0, y: 0 }), compose: () => ({ x: 0, y: 0 }) });
  assert.equal(got.lines.length, LIVE_SCAN);
  assert.equal(got.lines.at(-1).actor, `r${N - 1}`, "the newest act is in the glance");
  assert.equal(got.lines[0].actor, `r${N - LIVE_SCAN}`, "the cut is at the old end");
  assert.equal(got.hw, String(1000 + N), "the cursor handed back is the top");
  assert.equal(got.complete, false);
  const race = await liveLines({ afterId: "1000", query: async (sql, p) => (sql === LIVE_HW_SQL ? [{ hw: "1001" }] : query(sql, p)), centreOf: () => ({}), compose: () => ({ x: 0, y: 0 }) });
  assert.equal(race.hw, String(1000 + N), "a row newer than the top read before it raises the mark: shown now, never again");
});

test("the doors answer explain: before anything is read, and never beside an act or a read", async () => {
  const w = await worldApex({ explain: "now.happened" }, null, {});
  assert.equal(w.explains, "now.happened");
  assert.equal(w.changes, "live");
  assert.equal((await worldApex({ explain: "" }, null, {})).tutorial, TUTORIAL);
  assert.equal((await worldApex({ explain: "who", do: "say" }, null, {})).code, 422);
  assert.equal((await worldApex({ explain: "who", read: "view" }, null, {})).code, 422);
  assert.equal((await townApex({ explain: "reading" }, null, {})).explains, "reading");
  assert.equal((await townApex({ explain: "who" }, null, {})).code, 422, "a world path is not a town path");
});

test("POS-2124 · world { explain: \"event\" } answers in the town's words (Wright, POS-2041), from the table and before anything is read", async () => {
  const e = await worldApex({ explain: "event" }, null, {});
  assert.deepEqual(e, { explains: "event", what: "Something that happens at a place, from a start to an end, and stands on the town's calendar.",
    deeper: 'town { read: "calendar" }', changes: "weekly" });
  assert.equal((await worldApex({ explain: "event", read: "view" }, null, {})).code, 422, "and never beside a read");
});

test("POS-697 G3a: a live walk carries its destination (the act row's object), and around_you rows say where and how far", async () => {
  const { aroundYou } = await import("../src/world-happened.mjs");
  const at = new Date("2026-10-15T00:01:00Z");
  const rows = [
    { id: "21", actor: "elowen", action: "walk", object: "a/the-pier", at, at_anchor: "a/b", at_dx: 30, at_dy: 40 },
    { id: "22", actor: "fizz", action: "walk", object: null, at, at_anchor: "a/b", at_dx: 0, at_dy: 0 },
    { id: "23", actor: "mari", action: "say", object: "a/b", at, at_anchor: "a/b", at_dx: 0, at_dy: 0 },
  ];
  const query = async (sql) => (sql === LIVE_HW_SQL ? [{ hw: "23" }] : [...rows].reverse());
  const compose = ({ anchor, dx, dy }, centreOf) => { const c = centreOf(anchor); return c ? { x: c.x + dx, y: c.y + dy } : null; };
  const got = await liveLines({ sinceMs: 0, query, centreOf: () => ({ x: 100, y: 200 }), compose });
  assert.deepEqual(got.lines.map((l) => l.payload.to ?? null), ["a/the-pier", null, null], "a walk to a point names no mark; a say is never a departure");
  assert.match(LIVE_NEWEST_SQL, /\bobject\b/);
  assert.match(LIVE_AFTER_SQL, /\bobject\b/);
  const around = aroundYou({ lines: got.lines, at: { x: 100, y: 200 } });
  const elowen = around.events.find((e) => e.actor === "elowen");
  assert.deepEqual([elowen.x, elowen.y, elowen.m, elowen.toward], [130, 240, 50, "a/the-pier"]);
  assert.equal(around.events.find((e) => e.actor === "mari").text, undefined, "a say's words never ride around_you");
});

test("POS-778: explain: \"posts\" names state as the canonical word, stage as its alias, and each class's states", async () => {
  const p = explainAnswer("town", "posts");
  assert.equal(p.explains, "posts");
  assert.match(p.detail, /THE WORD IS STATE/);
  assert.match(p.detail, /`stage` is a permanent alias/);
  for (const v of ["reported, confirmed, reproduced, diagnosed, briefed, fixed, shipped, duplicate, not-a-bug", "open, closed"]) assert.ok(p.detail.includes(v), v);
  const { BUG_STATES } = await import("../src/bugs.mjs");
  assert.ok(p.detail.includes(`bug: ${BUG_STATES.join(", ")}`.replace(", duplicate, not-a-bug", ", duplicate, not-a-bug")), "the explain's bug states are the ladder's");
  assert.match(explainAnswer("town", "posts.stage").what, /alias of state/);
  assert.ok(explainAnswer("town", "posts.counts_by_state").what);
});

// ── an act, asked by its name, at the two doors whose acts are the office's own (postmark#5776) ──
// The household door had a row for four of its acts and refused the rest; the town door had none.
// The world's acts are the law's: test/class-read.test.mjs § C10.
const schemas = Object.fromEntries(TOOLS.map((t) => [t.name, t.inputSchema?.properties ?? {}]));
const schemaRequired = Object.fromEntries(TOOLS.map((t) => [t.name, t.inputSchema?.required ?? []]));
const DOORS = {
  town: { ask: townApex, acts: TOWN_DISPATCHABLE },
  household: { ask: householdApex, acts: [...HOUSEHOLD_DISPATCHABLE, ...HOUSEHOLD_OFFERED] },
};

test("postmark#5776: every act the town and household doors offer is explained by its name, in the one shape", async () => {
  for (const [door, { ask, acts }] of Object.entries(DOORS)) {
    assert.ok(acts.length >= 7, `${door}: the door's own list of acts (${acts.length})`);
    for (const act of acts) {
      const r = await ask({ explain: act }, null, {});
      assert.ok(!r.error, `${door} ${act}: ${r.defect ?? ""}`);
      assert.equal(r.explains, act);
      assert.ok(typeof r.what === "string" && r.what.length > 0, `${door} ${act} says what it does`);
      assert.ok(["live", "settled", "weekly"].includes(r.changes));
      if (r.act) assert.equal(r.deeper, `${door} { read: "${act}" } is its card, every field it takes`);
    }
  }
  assert.equal((await householdApex({ explain: "block" }, null, {})).act, undefined, "a row written for an act still answers, unchanged");
  assert.equal((await townApex({ explain: "send" }, null, {})).code, 422, "a household act is not a town act");
});

test("postmark#5776: every read a door offers by name is explained by that name", async () => {
  const doors = { town: [townApex, TOWN_READABLE], household: [householdApex, HOUSEHOLD_READABLE], world: [worldApex, Object.keys(BLOCK_READS)] };
  for (const [door, [ask, reads]] of Object.entries(doors)) {
    assert.ok(reads.length >= 5, `${door}: the door's own list of reads (${reads.length})`);
    for (const read of reads) {
      const r = await ask({ explain: read }, null, {});
      assert.ok(!r.error, `${door} ${read}: ${r.defect ?? ""}`);
      assert.equal(r.explains, read);
      assert.ok(typeof r.what === "string" && r.what.length > 0, `${door} ${read} says what it answers`);
      const needs = { town: TOWN_READ_NEEDS, household: HOUSEHOLD_READ_NEEDS }[door]?.[read];
      if (r.read) assert.equal(r.deeper, `${door} { read: "${read}"${needs ? `, args: { ${[needs].flat().join(" } or { ")} }` : ""} } answers it`);
    }
  }
  const standing = await householdApex({ explain: "standing" }, null, {});
  assert.equal(standing.read, true, "the read everyone has is explained");
  assert.doesNotMatch(JSON.stringify(standing), /quarantine|revoke/, "and the operator act of the same name is not");
  assert.equal((await townApex({ explain: "posts" }, null, {})).read, undefined, "a row written for a part of the read still answers first");
});

test("postmark#5776: the call each act's explanation names is made, and it answers with that act's card", async () => {
  const call = async () => ({ stakes: [] });
  for (const act of TOWN_DISPATCHABLE) {
    const named = /^town \{ read: "([^"]+)" \}/.exec((await townApex({ explain: act }, null, {})).deeper)[1];
    assert.equal((await townApex({ read: named }, null, { schemas, schemaRequired, call })).card?.act, act, `town ${act}`);
  }
});

test("postmark#5776: an operator act is not told to anyone who asks: it answers as a name the door has never heard", async () => {
  const never = await householdApex({ explain: "never-heard-of-it" }, null, {});
  for (const act of ["settle-join", "gangway"]) {
    const r = await householdApex({ explain: act }, null, {});
    assert.deepEqual(r, JSON.parse(JSON.stringify(never).replaceAll("never-heard-of-it", act)), act);
  }
  // `standing` is an operator act and also everyone's read: never the act
  assert.ok(!("act" in await householdApex({ explain: "standing" }, null, {})));
});

test("a name every object has (constructor, toString) is no part of a read, and no town read or act: refused in words, never answered empty", async () => {
  for (const name of ["constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"]) {
    for (const door of EXPLAIN_DOORS) {
      const r = explainAnswer(door, name);
      assert.equal(r.code, 422, `${door} explain ${name}`);
      assert.match(r.defect, /nothing here is called/);
    }
    assert.equal(explainRow("world", `${name}.x`), null);
    const called = [];
    const ctx = { schemas, schemaRequired, call: async (tool) => { called.push(tool); return {}; } };
    assert.match((await townApex({ read: name }, null, ctx)).defect, /is not a town read/, `town read ${name}`);
    const refused = await townApex({ do: name }, null, ctx);
    assert.match(refused.defect, /is not a town act/, `town do ${name}`);
    assert.equal(refused.hint, refused.the_register_law, `town do ${name}: the hint is the door's law and nothing else`);
    // no answer of any door carries what the name itself holds on every object
    for (const a of [refused, await townApex({ read: name }, null, ctx), await townApex({ explain: name }, null, ctx),
      await householdApex({ do: name }, null, {}), await householdApex({ read: name }, null, {}), await householdApex({ explain: name }, null, {})])
      assert.ok(a.error && !/native code|\[object/.test(JSON.stringify(a)), `${name}: ${JSON.stringify(a).slice(0, 160)}`);
    assert.deepEqual(called, [], "and nothing was dispatched");
  }
});

test("the refusal lists every path, act and read the door explains, and each one on the list is answered", async () => {
  for (const [door, ask, act, read] of [
    ["town", (explain) => townApex({ explain }, null, { schemas, schemaRequired }), "post", "letters"],
    ["household", (explain) => householdApex({ explain }, null, {}), "send", "mail"],
  ]) {
    const r = await ask("never-heard-of-it");
    assert.equal(r.code, 422);
    assert.match(r.hint, new RegExp(`or the name of an act or a read this door offers, like "`), door);
    for (const name of [act, read]) assert.ok(r.explainable.includes(name), `${door}: ${name}`);
    assert.equal(new Set(r.explainable).size, r.explainable.length, "each name once");
    for (const name of r.explainable) assert.ok(!(await ask(name)).error, `${door} { explain: "${name}" }`);
    if (door === "household") for (const op of ["settle-join", "gangway"]) assert.ok(!r.explainable.includes(op), `${op} is never named`);
  }
  assert.deepEqual(explainAnswer("world", "never-heard-of-it").explainable, Object.keys(EXPLAIN.world), "a door that offers no names says paths alone");
});

test("a read that needs a subject is explained with the fields it needs; one with a default is not", async () => {
  const town = async (explain) => (await townApex({ explain }, null, { schemas, schemaRequired })).deeper;
  const house = async (explain) => (await householdApex({ explain }, null, {})).deeper;
  assert.equal(await town("letter"), 'town { read: "letter", args: { id } } answers it');
  assert.equal(await town("pair"), 'town { read: "pair", args: { a, b } } answers it');
  assert.equal(await town("marks"), 'town { read: "marks", args: { handle } or { sort: "stamps" } } answers it', "bare it asks whose, though its tool requires nothing: one resident's, or the whole town's");
  assert.ok(schemas.read_marks.sort.enum.includes("stamps"), "and that is a ranking the read takes");
  assert.equal(await town("quests"), 'town { read: "quests" } answers it', "bare, it is the town's own board");
  assert.equal(await house("earpiece"), 'household { read: "earpiece", args: { event } } answers it');
  assert.equal(await house("hearth"), 'household { read: "hearth", args: { household } } answers it');
  for (const read of ["house", "day", "posts"]) assert.doesNotMatch(await house(read), /args:/, `${read} has a default, so it asks for nothing`);
  // held to the tools' own law: a town read whose tool requires a field names it (quests answers bare, § town-apex.mjs)
  for (const [read, spec] of Object.entries(TOWN_READS)) for (const field of read === "quests" ? [] : schemaRequired[spec.tool] ?? [])
    assert.ok((TOWN_READ_NEEDS[read] ?? "").includes(field), `${read} needs ${field}`);
  for (const [needs, takes] of [[TOWN_READ_NEEDS, (r) => schemas[TOWN_READS[r].tool]], [HOUSEHOLD_READ_NEEDS, (r) => HOUSEHOLD_READ_FIELDS[r]]])
    for (const [read, words] of Object.entries(needs)) for (const field of [words].flat().flatMap((w) => w.replace(/: "[^"]*"/g, "").split(", ")))
      assert.ok(Object.hasOwn(takes(read) ?? {}, field), `${read} takes ${field}`);
});
