// pos-1710-quoted-values.test.mjs — the Office half of WLD-281: the writer, the loss guard and the World pin follow the
// quoted-value rule together, proved by round trips through the REAL writer (mark-record.mjs § markRecord), the REAL guard
// (event-sparks.mjs § recordLoss, through carriedProperties) and the office's PINNED reader (src/world-pins/tools/marks-fold.mjs
// § parseRecord, World b5e34550), never the suite clone's tools/, which sits at test/clone-pins.json's older World.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/pos-1710-quoted-values.test.mjs
//
// LAW (WLD-281, Platform's decision, Jetto with Bevel, 18 December 2026): "decode only what needs it. A whole quoted value is
// decoded only when its text holds a line break, a `#` or spaces at an edge. Every other value, including the 11 existing ones,
// reads exactly as today." And the compatibility decision the same day: "take the extension. No new refusal." "Needs it" also
// covers text that "would itself be decoded if written bare"; literal `"a\nb"` "takes one more JSON wrapper and reads back exactly".
// POS-1583 (Wright, 13 December 2026): "properties.recounting would not read back whole from the town's record: a line break ends
// the field" is the refusal that filed this.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = join(import.meta.dirname, "..");
const S = await import("../src/event-sparks.mjs");
const { markRecord } = await import("../src/mark-record.mjs");
// THE PINNED READER: the office's own copy, the one its writer and guard are held to (POS-1078), not the clone's
const fold = await import(pathToFileURL(join(ROOT, "src", "world-pins", "tools", "marks-fold.mjs")));
const PINS = JSON.parse(readFileSync(join(ROOT, "src", "world-pins", "PINS.json"), "utf8"));

const LAW = 'WLD-281: "decode only what needs it" … literal "a\\nb" "takes one more JSON wrapper and reads back exactly"';
const SPARK_PROPS = ["recounting", "experienced_at", "experienced_until", "rooms", "circle", "circle_path", "event", "picture", "image_prompt", "acts", "present", "parent_spark"];
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);

/** The door, the writer and the pinned reader, once: `{ carried, text, back }`. */
function roundTrip(k, v) {
  const carried = S.carriedProperties("spark", { [k]: v }, SPARK_PROPS);
  const text = markRecord({ kind: "spark", by: "a", date: "2026-12-18", ...(carried.fields ?? {}) }, "b");
  return { carried, text, back: fold.parseRecord(text, "WORLD/marks/a/x/mark.md") };
}
const lineOf = (text, k) => text.split("\n").find((l) => l.startsWith(`${k}: `));

test("the office pins World b5e34550 (train/2026-w53 as it ships, which holds World #530), whose reader exports needsQuoting", () => {
  assert.equal(PINS.world_commit, "b5e34550f5873e4faa89e472ba7eab5e3f2bbd61");
  assert.equal(typeof fold.needsQuoting, "function", "the pinned reader names the texts it decodes");
});

// The literal of the ruling: six characters, quote a backslash n b quote (a real backslash, not a line break)
const LITERAL = '"a\\nb"';
// and the writer's own spelling of it, taken as a text in its turn: it must be wrapped once more again
const NESTED = JSON.stringify(LITERAL);

const CARRIED = [
  ["a line break: paragraphs", "First paragraph.\n\nSecond paragraph."],
  ["a CRLF line break", "one\r\ntwo"],
  ["a #", "we sang #3 twice"],
  ["a # in an address", "pictures at https://example.org/x#y if you want them"],
  ["edge spaces", "  padded  "],
  ["U+2028 inside", `a${LS}b`],
  ["U+2029 inside", `a${PS}b`],
  ["the literal \"a\\nb\" written as text", LITERAL],
  ["nested wrapping: the literal's own written spelling, as text", NESTED],
  ["a number-shaped text with edge spaces (its quoting keeps it text)", " 42 "],
  ["a {-led text with a # (its quoting keeps it text)", "{#}"],
  ["the album's shape (POS-1583): three paragraphs, an address with a #, edge spaces",
    "  We three sat at one small table.\n\nThe second paragraph, with https://example.org/x#y in it.\n\nAnd the third.  "],
];

for (const [name, v] of CARRIED) {
  test(`CARRIED WHOLE: ${name}: the guard accepts it, the writer quotes it once (or once more), the pinned reader gives it back exactly`, () => {
    assert.equal(S.recordLoss(v), null, `${LAW}: ${JSON.stringify(v)} is not lossy`);
    const { carried, text, back } = roundTrip("recounting", v);
    assert.deepEqual(carried, { fields: { recounting: v } }, "carried by the door, never refused");
    assert.equal(lineOf(text, "recounting"), `recounting: ${JSON.stringify(v)}`, "written as one JSON string, the reader's own spelling");
    assert.deepEqual(fold.lossyValues(text), [], "the World's lint finds nothing lost");
    assert.equal(typeof back.recounting, "string");
    assert.equal(back.recounting, v, `${LAW}: read back exactly`);
  });
}

test("the literal \"a\\nb\" is six characters and is wrapped ONCE MORE, never written bare (bare, the reader would decode it to a\\u000Ab)", () => {
  assert.equal(LITERAL.length, 6);
  const { text, back } = roundTrip("recounting", LITERAL);
  assert.equal(lineOf(text, "recounting"), 'recounting: "\\"a\\\\nb\\""', "one more JSON wrapper");
  assert.notEqual(lineOf(text, "recounting"), `recounting: ${LITERAL}`, "and NOT the bare spelling");
  // the control: written bare, the pinned reader would decode it into a line break (why it needs the wrapper)
  assert.equal(fold.parseRecord(`---\nrecounting: ${LITERAL}\n---\nb\n`, "x.md").recounting, "a\nb");
  assert.equal(back.recounting, LITERAL);
});

test("nested wrapping holds at every depth: a text wrapped n times reads back as that text (n = 0 … 4)", () => {
  let v = "a\nb";
  for (let n = 0; n <= 4; n++) {
    assert.equal(S.recordLoss(v), null, `depth ${n}`);
    assert.equal(roundTrip("recounting", v).back.recounting, v, `depth ${n}: ${JSON.stringify(v)}`);
    v = JSON.stringify(v);
  }
});

// ── THE EXISTING QUOTE-LED VALUES, BYTE-UNCHANGED (the eleven derived_from literals, and the four recountings that are not whole
// literals), read from World train b5e34550's own records and frozen in test/fixtures/wld-281-quote-led-values.json ──

const QUOTE_LED = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "wld-281-quote-led-values.json"), "utf8"));

test("the fixture holds every quote-led line on the World train: 15, of which the 11 existing derived_from literals", () => {
  assert.equal(QUOTE_LED.world_commit, PINS.world_commit, "read at the commit the office pins");
  assert.equal(QUOTE_LED.lines.length, 15);
  assert.equal(QUOTE_LED.lines.filter((l) => l.line.startsWith("derived_from: ")).length, 11);
  assert.equal(QUOTE_LED.lines.filter((l) => l.line.startsWith("recounting: ")).length, 4);
});

test("THE 11 EXISTING VALUES (and the 4 other quote-led ones) read exactly as written, and the writer writes each one back byte for byte", () => {
  for (const { path, line } of QUOTE_LED.lines) {
    const [, key, raw] = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    assert.equal(fold.needsQuoting(raw), false, `${path}: the rule does not decode it ("Every other value, including the 11 existing ones, reads exactly as today")`);
    const read = fold.parseRecord(`---\n${line}\n---\nb\n`, path)[key];
    assert.equal(read, raw.trim(), `${path}: read as written, quotes and escapes kept`);
    assert.equal(S.recordLoss(read), null, `${path}: the guard accepts it, as today`);
    const written = markRecord({ kind: "thing", by: "the-town", [key]: read }, "b");
    assert.equal(lineOf(written, key), line, `${path}: re-rendered byte for byte`);
  }
});

// ── THE REFUSALS THAT STAY ("No new refusal", and none lifted beyond the rule: numeric, type and structure refusals remain) ──

test("the numeric, type and structure refusals stay, each with its reason, and the pinned reader or lint really would lose each", () => {
  const cases = [
    ["image_prompt", "2026", /a number-shaped text is read back as a number/],
    ["event", "007", /number-shaped/],
    ["image_prompt", "-12.5", /number-shaped/],
    ["recounting", "{the toast}", /starts with \{/],
    ["recounting", "{\"toast\": 1}", /starts with \{/],
    ["recounting", "[an aside]", /read back as a list, or refused by the World's lint/],
    ["recounting", "[1, 2]", /read back as a list/],
    ["circle", 1e21, /is not read back as the same number/],
    ["circle", Number.NaN, /is not read back as the same number/],
    ["acts", true, /a true\/false is read back as text/],
    ["rooms", ["t1794686460000-pica#2"], /a # inside it/],
    ["present", ["pica#house"], /a # inside it/],
  ];
  for (const [k, v, re] of cases) {
    const r = S.carriedProperties("spark", { [k]: v }, SPARK_PROPS);
    assert.match(r.refused?.defect ?? "", re, `${k}: ${JSON.stringify(v)} is still refused`);
    const text = markRecord({ kind: "spark", by: "a", date: "2026-12-18", [k]: v }, "b");
    const back = fold.parseRecord(text, "x.md");
    assert.ok(JSON.stringify(back[k]) !== JSON.stringify(v) || fold.lossyValues(text).length > 0, `the pinned reader or lint would have lost ${k}`);
  }
});

// ── A STRUCTURE HOLDING U+2028 OR U+2029 (POS-1713; the review of #1543, F1) ──
// The guard accepts a list or object holding either line separator; the writer's two JSON arms wrote it raw, and the pinned reader's
// bare field matcher could not read across it, so the whole field was dropped with no refusal. Written as JSON's own escape, it
// reads back whole. (The two characters are built from their codes, LS and PS above, never typed into this file.)
const ESCAPE = String.fromCharCode(92) + "u202";   // the start of either escape as the writer spells it

test("POS-1713: a list and an object holding U+2028 or U+2029 are accepted, written on one matchable line, and read back whole, as the same type", () => {
  const cases = [
    ["a list holding U+2028", "rooms", ["room" + LS + "one", "room two"]],
    ["a list holding U+2029", "rooms", ["room" + PS + "one"]],
    ["an object holding U+2028", "acts", { toast: "first" + LS + "second", n: 2 }],
    ["an object holding U+2029", "acts", { toast: "first" + PS + "second", nested: ["deep" + PS + "er"] }],
  ];
  for (const [what, k, v] of cases) {
    const { carried, text, back } = roundTrip(k, v);
    assert.equal(carried.refused, undefined, `${what}: the guard accepts it, no new refusal`);
    const line = lineOf(text, k);
    assert.ok(line, `${what}: the writer writes the field`);
    assert.ok(!line.includes(LS) && !line.includes(PS), `${what}: no raw line separator on the written line`);
    assert.ok(line.includes(ESCAPE), `${what}: spelled as JSON's own escape`);
    assert.ok(Object.hasOwn(back, k), `${what}: the pinned reader keeps the field`);
    assert.equal(Array.isArray(back[k]), Array.isArray(v), `${what}: the same type`);
    assert.deepEqual(back[k], v, `${what}: the complete value, exactly`);
    assert.deepEqual(fold.lossyValues(text), [], `${what}: the World's lint names no loss`);
  }
});

test("POS-1713 controls: an ordinary structure, a numeric pair and a text with a separator are written as before; the # refusal stands", () => {
  assert.equal(lineOf(markRecord({ kind: "spark", by: "a", rooms: ["one", "two"] }, "b"), "rooms"), 'rooms: ["one","two"]', "an ordinary list, byte for byte");
  assert.equal(lineOf(markRecord({ kind: "spark", by: "a", acts: { toast: "x", n: 1 } }, "b"), "acts"), 'acts: {"toast":"x","n":1}', "an ordinary object, byte for byte");
  assert.equal(lineOf(markRecord({ kind: "sited", by: "a", at: { x: 1.5, y: -2 } }, "b"), "at"), "at: { x: 1.5, y: -2 }", "a numeric pair keeps its bare spelling");
  // a text holding a separator keeps its own quoted-text rule and reads back whole, as before
  assert.equal(roundTrip("recounting", "one" + LS + "two").back.recounting, "one" + LS + "two");
  assert.match(S.carriedProperties("spark", { rooms: ["pica" + LS + "#2"] }, SPARK_PROPS).refused?.defect ?? "", /a # inside it/, "a # inside a structure is still refused");
});

// ── THE GUARD ACCEPTS EXACTLY WHAT ROUND-TRIPS: a seeded grid over the characters the rule turns on ──

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test("over a seeded grid of 4000 texts: every text needsQuoting names is accepted, and every accepted text reads back exactly through the pinned reader", () => {
  const rnd = mulberry32(1710);
  const A = ["a", "b", " ", "#", "\n", "\r", "\"", "\\", "{", "}", "[", "]", "1", ".", "-", ":", "n", LS, PS, "\t"];
  let accepted = 0, quoted = 0;
  for (let i = 0; i < 4000; i++) {
    const n = 1 + Math.floor(rnd() * 8);
    let v = ""; for (let j = 0; j < n; j++) v += A[Math.floor(rnd() * A.length)];
    const lost = S.recordLoss(v);
    if (fold.needsQuoting(v)) { quoted++; assert.equal(lost, null, `needsQuoting(${JSON.stringify(v)}) is carried`); }
    if (lost) continue;
    accepted++;
    const text = markRecord({ kind: "spark", by: "a", date: "2026-12-18", recounting: v }, "b");
    assert.equal(fold.parseRecord(text, "x.md").recounting, v, `${LAW}: ${JSON.stringify(v)} was accepted, so it reads back whole`);
  }
  assert.ok(quoted > 1000 && accepted > quoted, `the grid reaches both arms (quoted ${quoted}, accepted ${accepted})`);
});

test("a staked event's title and invitation are held to the same guard: a # or paragraphs now survive as its spark's record", () => {
  assert.equal(S.sparkTextRefusal({ title: "Sorbet #2", body: "line one\nline two" }), null);
  assert.match(S.sparkTextRefusal({ title: "2026", body: "fine" })?.defect ?? "", /title would not survive as its spark's record: a number-shaped text/);
});
