// household-read-page.test.mjs — CORE-88: pages of the household reads, by size.
//
// Wright, Settled 2026-11-14 07:23Z: "Give each read a stub that points to (stances, stakes' at-risk set, needs-you) a bounded
// page with a cursor … Every page stays under the 10,000-byte cap … Keep today's unpaged answers byte-for-byte for callers who
// don't pass a cursor, unless that alone breaks the cap."
//
//   P1  an answer that fits is returned as it was: the same object, and the same delivered bytes (stances and needs-you);
//   P2  an answer that does not fit comes in pages: each page's delivered text ≤ PAGE_BYTES < the cap, the cursors chain, every
//       row is on exactly one page, and the last page says complete;
//   P3  the context of a paged stances answer is counted and read by part, and each part pages the same way;
//   P4  a needs-you that does not fit is its parts counted, each with the call that pages it; each part pages;
//   P5  a row that cannot fit alone is folded and counted (never cut), a bad part is refused by name;
//   P6  every page of every part of an invented large house, followed by cursor, is measured and matched to the source.
//
//   node --test test/household-read-page.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { fitRows, cutToCap, pageStances, pageNeeds, textBytes, startOf, PAGE_BYTES, CAP_BYTES, STANCE_PARTS, NEEDS_PARTS } from "../src/household-read-page.mjs";

const body = (n, tag) => `${tag} ${"café 庭の柵を直してください 🌱 ".repeat(n)}`.trim();
const mark = (i, by = `by-${i % 7}`, n = 4) => ({ mark: `${by}/m-${i}`, by, on_your_ground: [`r000/ground-${i % 5}`], kind: "mark", date: "2026-11-01", body: body(n, `m${i}`) });

/** A stances answer as stanceShadow shapes it, over `n` candidates read from `start`, `limit` at a time. */
function stancesAnswer(all, { start = 0, limit = 100, setDowns = [], takes = [], standing = [], ground = [] } = {}) {
  const page = all.slice(start, start + limit);
  const next = start + limit < all.length ? String(start + limit) : null;
  return { stances_awaiting: all.length, stances_awaiting_ground: "household", awaiting: page, cursor: next, complete: next == null,
    set_downs_awaiting: setDowns, ...(takes.length ? { awaiting_your_word: [...setDowns.map((r) => ({ ...r, act: "set-down" })), ...takes] } : {}), standing, ground, law: "A stance is a revisable word on an edge.",
    teach: { law_mark: "the-town/the-law", after_it_is_published: { the_law_reaches: body(3, "law") } } };
}

test("P1 · an answer that fits is returned as it was: same object, same bytes", () => {
  const small = stancesAnswer(Array.from({ length: 3 }, (_, i) => mark(i)), { limit: 20 });
  assert.ok(textBytes(small) < PAGE_BYTES);
  assert.equal(pageStances(small, {}), small);
  assert.equal(pageStances(small, { cursor: "0", limit: 20 }), small, "a cursor that changes nothing changes nothing");
  const needs = { read: "needs-you", household: "h", count: 1, stances_awaiting: { total: 1, shown: 1, rows: [{ mark: "a/b" }] }, set_downs_awaiting: { rows: [] }, key_asks: { rows: [] }, alerts: [] };
  assert.equal(pageNeeds(needs, {}), needs);
  assert.equal(textBytes(pageNeeds(needs, {})), textBytes(needs));
});

test("P2 · stances that do not fit come in pages: each ≤ the page budget, the cursors chain, every mark once", () => {
  const all = Array.from({ length: 100 }, (_, i) => mark(i));
  const first = stancesAnswer(all, { limit: 100, setDowns: Array.from({ length: 30 }, (_, i) => ({ thing: `t-${i}`, made_by: "r000", set_down_by: "o", at: null, act_id: String(i), answer: "x" })), standing: Array.from({ length: 200 }, (_, i) => ({ on: `m-${i}`, stance: "welcomed", by: "r000" })), ground: Array.from({ length: 300 }, (_, i) => `r000/g-${i}`) });
  assert.ok(textBytes(first) > CAP_BYTES, `the invented answer is over the cap: ${textBytes(first)}`);
  const seen = [];
  let cursor = null, pages = 0, a = pageStances(first, {});
  for (;;) {
    pages += 1;
    assert.ok(textBytes(a) <= PAGE_BYTES, `page ${pages}: ${textBytes(a)} bytes`);
    seen.push(...a.awaiting.map((r) => r.mark));
    cursor = a.cursor;
    if (a.complete) break;
    assert.ok(cursor != null && Number(cursor) === seen.length, "the cursor is the index of the first mark not on the page");
    a = pageStances(stancesAnswer(all, { start: Number(cursor), limit: 100, setDowns: first.set_downs_awaiting, standing: first.standing, ground: first.ground }), { cursor });
    assert.ok(pages < 100);
  }
  assert.ok(pages > 1);
  assert.deepEqual(seen, all.map((m) => m.mark), "every mark once, in the inbox's order");
  assert.equal(a.cursor, null);
});

test("P3 · a paged stances answer counts its context and each context part pages by size", () => {
  const setDowns = Array.from({ length: 80 }, (_, i) => ({ thing: `thing-${i}`, made_by: "r000", owner: "r001", set_down_by: `o${i}`, at: "2026-11-12T00:00:00Z", act_id: String(i), answer: body(2, "answer") }));
  const takes = Array.from({ length: 40 }, (_, i) => ({ thing: `take-${i}`, owner: "r001", act: "take", by: `t${i}`, act_id: String(i), answer: body(2, "answer") }));
  const standing = Array.from({ length: 150 }, (_, i) => ({ on: `m-${i}`, stance: "welcomed", by: "r000", note: body(1, "n") }));
  const ground = Array.from({ length: 500 }, (_, i) => `r000/ground-${i}`);
  const answer = stancesAnswer(Array.from({ length: 5 }, (_, i) => mark(i)), { limit: 20, setDowns, takes, standing, ground });
  assert.ok(textBytes(answer) > CAP_BYTES);
  const page = pageStances(answer, {});
  assert.ok(textBytes(page) <= PAGE_BYTES);
  assert.equal(page.awaiting.length, 5, "the marks ride: the context is what folded");
  for (const k of ["standing", "ground", "set_downs_awaiting", "awaiting_your_word", "teach", "law"]) assert.ok(!(k in page), `${k} is not carried on a paged page`);
  assert.deepEqual(Object.keys(page.context).sort(), ["ground", "note", "set_downs", "standing", "takes", "teach"]);
  assert.equal(page.context.set_downs.total, 80);
  assert.equal(page.context.set_downs.read, 'household { read: "stances", args: { part: "set_downs" } }');
  assert.equal(page.context.takes.total, 40);
  assert.equal(page.context.standing.total, 150);
  // each part, walked by cursor: every row once, every page fits
  for (const [part, rows] of [["set_downs", setDowns], ["takes", takes], ["standing", standing], ["ground", ground]]) {
    const got = [];
    let cursor = null;
    for (let i = 0; i < 100; i++) {
      const p = pageStances(answer, { part, ...(cursor ? { cursor } : {}) });
      assert.ok(textBytes(p) <= PAGE_BYTES, `${part} page ${i}: ${textBytes(p)}`);
      assert.equal(p.total, rows.length);
      got.push(...p.rows);
      if (p.complete) break;
      cursor = p.cursor;
      assert.equal(Number(cursor), got.length);
    }
    assert.deepEqual(got, rows, `${part}: every row, once, in order`);
  }
  const t = pageStances(answer, { part: "teach" });
  assert.deepEqual([t.law, t.teach], [answer.law, answer.teach]);
  assert.deepEqual(Object.keys(STANCE_PARTS), ["set_downs", "takes", "standing", "ground"]);
});

test("P4 · needs-you that does not fit is its parts counted, each paged by its call", () => {
  const big = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const answer = {
    read: "needs-you", household: "big-house", residents: ["r000"], as_of: "x", count: 999, shown: 20,
    stances_awaiting: { total: 700, shown: 20, rows: big(20, (i) => ({ mark: `a/b-${i}`, cause: body(3, "cause"), act: body(2, "act") })) },
    set_downs_awaiting: { rows: big(40, (i) => ({ thing: `t-${i}`, cause: body(3, "cause") })) },
    takes_awaiting: { rows: big(10, (i) => ({ thing: `k-${i}`, cause: body(3, "cause") })) },
    unplaced_bounces: { rows: big(50, (i) => ({ handle: "r000", path: `p-${i}`, reason: body(2, "r"), cause: body(2, "c") })) },
    key_asks: { rows: big(6, (i) => ({ handle: `r${i}`, asks_standing: "d", cause: body(2, "c"), cosign_link: null, why_no_link: body(5, "why") })), unavailable: "the key store could not be read for every resident — the list below may be short" },
    likeness_question: { rows: [{ household: "h", residents: ["r000"], cause: body(3, "c"), link: "l" }] },
    stakes_at_risk: { next_settlement: { at: "2026-11-15T00:00:00.000Z" }, rows: big(60, (i) => ({ mark: `r000/shed-${i}`, cause: body(3, "cause"), act: "world { do: stake }" })) },
    alerts: big(30, (i) => ({ kind: "mark-taken", severity: "act", about: { mark: `r000/a-${i}`, body: body(4, "body") }, message: body(3, "m"), act: { verb: "world.stake", args: { mark: `r000/a-${i}` } }, since: "d", until: null })),
    alerts_unread: [{ kind: "x", reason: "the store could not be reached" }],
    recountings_awaiting: { rows: big(8, (i) => ({ event: `r000/supper-${i}`, drafts: [`r000/supper-${i}`], host: "r000", cause: body(3, "cause"), act: body(2, "act"),
      as_it_stands: [{ slug: `supper-${i}`, kind: "spark", amend: true, body: "Supper", at: { x: 1, y: 2 }, extent: { w: 38, h: 68 }, properties: { recounting: body(2, "r"), present: ["hh:a", "hh:b"] } }] })) },
  };
  assert.ok(textBytes(answer) > CAP_BYTES * 5);
  const sk = pageNeeds(answer, {});
  assert.ok(textBytes(sk) <= PAGE_BYTES, `${textBytes(sk)}`);
  assert.equal(sk.count, 999);
  assert.equal(sk.key_asks.unavailable, answer.key_asks.unavailable, "an unavailable word survives");
  assert.deepEqual(sk.alerts_unread, answer.alerts_unread);
  for (const k of Object.keys(NEEDS_PARTS)) {
    // a part the answer does not say (POS-1808's sparks_to_choose, said only when there are some) is not in its skeleton either
    if (!(k in answer)) { assert.equal(k in sk, false, `${k}: not said, not counted`); continue; }
    const rows = NEEDS_PARTS[k](answer);
    assert.equal(sk[k].total, rows.length, `${k}: counted`);
    assert.equal(sk[k].read, `household { read: "needs-you", args: { part: "${k}" } }`);
    const got = [];
    let cursor = null;
    for (let i = 0; i < 200; i++) {
      const p = pageNeeds(answer, { part: k, ...(cursor ? { cursor } : {}) });
      assert.ok(textBytes(p) <= PAGE_BYTES, `${k} page ${i}: ${textBytes(p)}`);
      got.push(...p.rows);
      if (k === "stakes_at_risk") assert.deepEqual(p.next_settlement, answer.stakes_at_risk.next_settlement);
      if (k === "key_asks") assert.equal(p.unavailable, answer.key_asks.unavailable, "and on its pages");
      if (p.complete) break;
      cursor = p.cursor;
    }
    assert.deepEqual(got, rows, `${k}: every row once, whole (as needs-you gives them), in order`);
  }
  assert.match(sk.stances_awaiting.read, /read: "stances", args: \{ limit: 100 \}/, "the marks are read at stances");
});

test("P5 · a part that does not exist is refused by name", () => {
  const answer = stancesAnswer([mark(1)], { limit: 20 });
  assert.equal(pageStances(answer, { part: "nope" }).defect, 'part: "nope" is not a part of the stances read');
  assert.equal(pageNeeds({ read: "needs-you" }, { part: "nope" }).defect, 'part: "nope" is not a part of the needs-you read');
});

// ── a single field over the cap: cut with a plain marker (Wright, verified 08:37Z), never paged ──────────────
const bytes = (s) => Buffer.byteLength(s, "utf8");
/** The cut field's kept text and its marker, split; the marker says exactly how many bytes were cut and where the whole text is. */
const split = (cut) => {
  const m = / \[…cut (\d+) bytes; (the whole text: (.*)|no read is verified to hold this field whole)\]$/s.exec(cut);
  assert.ok(m, `a marker at the end of: ${cut.slice(-160)}`);
  return { kept: cut.slice(0, m.index), cutBytes: Number(m[1]), source: m[3] ?? null };
};

test("P9 · a stance row whose body alone is over the cap: the body is cut with its exact byte count and the mark's read, the row's identity stands, the walk goes on", () => {
  const original = "庭の柵 café 🌱 ".repeat(1500); // 3-, 1- and 4-byte characters
  const huge = { mark: "x/y", by: "x", on_your_ground: ["r000/g"], kind: "mark", date: "2026-11-01", body: original };
  assert.ok(bytes(original) > CAP_BYTES);
  const answer = stancesAnswer([huge, mark(1)], { limit: 20, ground: Array.from({ length: 1000 }, (_, i) => `r000/g-${i}`) });
  const p = pageStances(answer, {});
  assert.ok(textBytes(p) <= CAP_BYTES, `${textBytes(p)} bytes`);
  assert.equal(p.awaiting.length, 1, "the page is that one row");
  assert.deepEqual([p.awaiting[0].mark, p.awaiting[0].by, p.awaiting[0].on_your_ground], ["x/y", "x", ["r000/g"]], "identity stands");
  const { kept, cutBytes, source } = split(p.awaiting[0].body);
  assert.equal(source, 'GET /household?read=stances&cursor=0&limit=1 → awaiting[0].body; the mark itself: world { mark: "x/y" }', "the canonical REST stances read at this row's own cursor, and the mark's own read");
  assert.ok(original.startsWith(kept), "what is kept is the text's own beginning");
  assert.ok(!kept.includes("�"), "cut on a whole character");
  assert.equal(bytes(kept) + cutBytes, bytes(original), "kept bytes + cut bytes = the field's bytes, exactly");
  assert.equal(p.cursor, "1", "and the next row is where the walk goes on");
  assert.ok(!("body_folded" in p.awaiting[0]));
});

test("P10 · a lone row that fits the cap goes out whole, even past the 9,000 page target; never cut merely to reach it", () => {
  const original = "x".repeat(8300); // with the page's own context, the lone row is between the 9,000 target and the 10,000 cap
  const answer = stancesAnswer([{ mark: "x/y", by: "x", on_your_ground: ["r000/g"], kind: "mark", date: "d", body: original }, mark(1)], { limit: 20, ground: Array.from({ length: 800 }, (_, i) => `r000/g-${i}`) });
  const p = pageStances(answer, {});
  assert.ok(textBytes(p) > PAGE_BYTES && textBytes(p) <= CAP_BYTES, `${textBytes(p)} bytes`);
  assert.equal(p.awaiting[0].body, original, "the body is whole");
});

test("P11 · an alert's nested about.body over the cap is cut and its marker names the REST needs-you read and the row (both producer shapes)", () => {
  const big = "庭".repeat(4000);
  const alert = (kind, mark) => ({ kind, severity: "act", about: { mark, body: big }, message: "m", act: { verb: "world.stake", args: { mark } }, since: "d", until: null });
  const needs = (rows) => ({ read: "needs-you", household: "h", residents: ["r000"], as_of: "x", count: rows.length, alerts: rows, alerts_unread: [] });
  const taken = pageNeeds(needs([alert("mark-taken", "r000/old")]), { part: "alerts" });
  assert.ok(textBytes(taken) <= CAP_BYTES, `${textBytes(taken)}`);
  const t = split(taken.rows[0].about.body);
  assert.equal(t.source, "GET /household?read=needs-you&household=h → alerts[0].about.body", "the canonical REST needs-you read, the alert's own row (a drafts list or a receipt is not the retired body)");
  assert.equal(bytes(t.kept) + t.cutBytes, bytes(big), "exact");
  assert.deepEqual([taken.rows[0].kind, taken.rows[0].about.mark, taken.rows[0].act.verb], ["mark-taken", "r000/old", "world.stake"], "the alert is still identified and actionable");
  const escrow = pageNeeds(needs([alert("escrow-on-missing-mark", "r001/ghost")]), { part: "alerts" });
  assert.ok(textBytes(escrow) <= CAP_BYTES);
  const e = split(escrow.rows[0].about.body);
  assert.equal(e.source, "GET /household?read=needs-you&household=h → alerts[0].about.body", "the other producer shape has the same opening: the alert row");
  assert.equal(bytes(e.kept) + e.cutBytes, bytes(big));
});

test("P12 · a top-level message over the cap is cut too (the office composes it: no other copy), and two long fields are both counted", () => {
  const msg = "y".repeat(12000);
  const row = { kind: "info", severity: "info", about: { mark: "r000/a", body: "z".repeat(12000) }, message: msg, act: { verb: "x", args: {} }, since: "d", until: null };
  const p = pageNeeds({ read: "needs-you", household: "h", count: 1, alerts: [row] }, { part: "alerts" });
  assert.ok(textBytes(p) <= CAP_BYTES, `${textBytes(p)}`);
  const m = split(p.rows[0].message);
  assert.equal(m.source, "GET /household?read=needs-you&household=h → alerts[0].message");
  assert.equal(bytes(m.kept) + m.cutBytes, bytes(msg));
  const b = split(p.rows[0].about.body);
  assert.equal(bytes(b.kept) + b.cutBytes, 12000, "the second long field is counted by its own bytes");
  assert.equal(b.source, "GET /household?read=needs-you&household=h → alerts[0].about.body");
});

test("P13 · the teaching block bypassed no fit: over the cap its longest strings are cut with where each lives; within the cap it is whole", () => {
  const long = "the response function says that ".repeat(400);
  const teach = { what_opposed_does: "short", any_latency: long, from: "LOGOS/the-response-function.md",
    after_it_is_published: { the_law_reaches: "law ".repeat(2000), law_mark: "the-town/the-late-welcome", unruled: ["a", long].join(" ") }, law_mark: "the-town/the-law" };
  const answer = { ...stancesAnswer([mark(1)], { limit: 20 }), teach, law: "A stance is a revisable word on an edge." };
  assert.ok(bytes(JSON.stringify(teach)) > CAP_BYTES);
  const t = pageStances(answer, { part: "teach" });
  assert.ok(textBytes(t) <= CAP_BYTES, `${textBytes(t)}`);
  assert.equal(t.law, answer.law);
  assert.equal(t.teach.what_opposed_does, "short", "a short string is not touched");
  const cuts = [["any_latency", t.teach.any_latency, long], ["the_law_reaches", t.teach.after_it_is_published.the_law_reaches, teach.after_it_is_published.the_law_reaches], ["unruled", t.teach.after_it_is_published.unruled, teach.after_it_is_published.unruled]];
  let cutOnes = 0;
  for (const [name, field, original] of cuts) {
    if (!/\[…cut \d+ bytes;/.test(field)) continue;
    cutOnes += 1;
    const { kept, cutBytes, source } = split(field);
    assert.equal(bytes(kept) + cutBytes, bytes(original), `${name}: exact`);
    if (name === "any_latency") assert.equal(source, "GET /household?read=stances → teach.any_latency; quoted from LOGOS/the-response-function.md in the world checkout");
    if (name === "the_law_reaches") assert.equal(source, 'GET /household?read=stances → teach.after_it_is_published.the_law_reaches; quoted from world { mark: "the-town/the-late-welcome" }');
    if (name === "unruled") assert.equal(source, 'GET /household?read=stances → teach.after_it_is_published.unruled; quoted from LOGOS/the-response-function.md in the world checkout and world { mark: "the-town/the-late-welcome" }');
  }
  assert.ok(cutOnes >= 1);
  // within the cap: whole, the same strings
  const small = { ...answer, teach: { ...teach, any_latency: "short", after_it_is_published: { ...teach.after_it_is_published, the_law_reaches: "short", unruled: "short" } } };
  assert.deepEqual(pageStances(small, { part: "teach" }).teach, small.teach);
});

test("P14 · a field with no string long enough to cut is delivered as it is, never looped on; cutToCap says what it cut", () => {
  const row = { a: Array.from({ length: 400 }, (_, i) => `field ${i} `.repeat(5)) }; // many strings, none over the cut floor
  const { answer, cuts } = cutToCap(row, (r) => ({ rows: [r] }), { cap: 1000 });
  assert.equal(cuts.length, 0);
  assert.ok(textBytes(answer) > 1000, "nothing was long enough to cut, so it is what it is: the Build names this limit");
  const { cuts: two } = cutToCap({ x: "a".repeat(3000), y: "b".repeat(2900) }, (r) => ({ rows: [r] }), { cap: 2500, sourceOf: (p) => (p[0] === "x" ? "src-x" : null) });
  assert.deepEqual(two.map((c) => [c.path, c.source]).sort(), [["x", "src-x"], ["y", null]]);
  assert.equal(two.reduce((n, c) => n + bytes(c.kept) + c.cut_bytes, 0), two.reduce((n, c) => n + bytes(c.original), 0));
});

test("P6 · fitRows: the largest prefix that fits, deterministic, with the cursor of the first row off the page", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ i, s: "x".repeat(300) }));
  const build = (page, next) => ({ rows: page, cursor: next });
  const { answer, taken, next } = fitRows(rows, 0, build, { budget: 2000 });
  assert.ok(textBytes(answer) <= 2000);
  assert.ok(textBytes(build(rows.slice(0, taken + 1), String(taken + 1))) > 2000, "one more row would not fit");
  assert.equal(next, String(taken));
  assert.deepEqual(fitRows(rows, 49, build, { budget: 2000 }).answer, { rows: [rows[49]], cursor: null });
  assert.equal(fitRows([], 0, build).next, null);
  assert.equal(startOf("7"), 7);
  assert.equal(startOf("junk"), 0);
  assert.equal(startOf(undefined), 0);
});

test("P7 · stances of 9,001 to 10,000 bytes fit the connector and come back untouched; one over the cap is paged", () => {
  const ground = (n) => Array.from({ length: n }, (_, i) => `r000/ground-${i}`);
  const at = (n) => stancesAnswer(Array.from({ length: 3 }, (_, i) => mark(i)), { limit: 20, ground: ground(n) });
  let n = 1;
  while (textBytes(at(n)) <= PAGE_BYTES) n++;
  let seen = 0;
  for (; textBytes(at(n)) <= CAP_BYTES; n++) {
    const a = at(n);
    assert.ok(textBytes(a) > PAGE_BYTES);
    assert.equal(pageStances(a, {}), a, `${textBytes(a)} bytes: the same object, not paged`);
    assert.equal(pageStances(a, { cursor: "0" }), a);
    seen += 1;
  }
  assert.ok(seen > 5, `${seen} sizes tried in the window`);
  const over = at(n);
  assert.ok(textBytes(over) > CAP_BYTES);
  const page = pageStances(over, {});
  assert.ok(page.context && textBytes(page) <= PAGE_BYTES, "one answer over the cap is paged, to the page budget");
});

test("P8 · needs-you of 9,001 to 10,000 bytes fits the connector and comes back untouched; one over the cap is its parts counted", () => {
  const make = (n) => ({ read: "needs-you", household: "h", residents: ["r000"], as_of: "x", count: n, shown: n,
    stances_awaiting: { total: 0, shown: 0, rows: [] }, set_downs_awaiting: { rows: [] }, unplaced_bounces: { rows: [] }, key_asks: { rows: [] },
    likeness_question: { rows: [{ household: "h", residents: ["r000"], cause: "c", link: "https://postmark.town/likeness?household=h", hand_it_over: "give it to your human" }] },
    stakes_at_risk: { next_settlement: null, rows: Array.from({ length: n }, (_, i) => ({ mark: `r000/shed-${i}`, class: "commons", escrow: 0, at_risk: true, cause: "c".repeat(40) })) }, alerts: [] });
  let n = 1;
  while (textBytes(make(n)) <= PAGE_BYTES) n++;
  let seen = 0;
  for (; textBytes(make(n)) <= CAP_BYTES; n++) {
    const a = make(n);
    assert.equal(pageNeeds(a, {}), a, `${textBytes(a)} bytes: the same object, rows and the likeness link intact`);
    seen += 1;
  }
  assert.ok(seen >= 1);
  const over = pageNeeds(make(n), {});
  assert.ok(over.paged && textBytes(over) <= PAGE_BYTES);
});

test("P6 · a recounting row's copies go out whole or not at all: kept while the row fits, the rest counted and pointed to, never cut", async () => {
  const { copiesThatFit, COPIES_BUDGET_BYTES } = await import("../src/household-read-page.mjs");
  const copy = (i, n) => ({ slug: `fair-${i}`, kind: "spark", amend: true, body: "Fair", at: { x: 1.5, y: 0 }, extent: { w: 0, h: 120 },
    properties: { recounting: "x".repeat(300), rooms: [`t${i}-host`], present: Array.from({ length: n }, (_, k) => `hh:house-number-${k}`) } });
  const row = (copies) => ({ event: "host/fair", drafts: copies.map((c) => `host/${c.slug}`), host: "host", cause: "c", act: "a", as_it_stands: copies });
  // fits: untouched, byte for byte
  const small = row([copy(0, 30)]);
  assert.equal(copiesThatFit(small, 0, "house"), small);
  // a row with no copies is never touched, however big
  const bare = { event: "host/x", drafts: ["host/x"], cause: "c".repeat(20000) };
  assert.equal(copiesThatFit(bare, 0, "house"), bare);
  // too big: whole copies kept in order while they fit, the rest counted with where the whole row is
  const many = row(Array.from({ length: 20 }, (_, i) => copy(i, 120)));
  assert.ok(textBytes(many) > CAP_BYTES);
  const fit = copiesThatFit(many, 3, "house");
  assert.ok(textBytes(fit) <= COPIES_BUDGET_BYTES, `${textBytes(fit)}`);
  assert.ok(fit.as_it_stands.length >= 1);
  assert.deepEqual(fit.as_it_stands, many.as_it_stands.slice(0, fit.as_it_stands.length), "each kept copy whole, in order");
  assert.equal(fit.as_it_stands.length + fit.as_it_stands_rest.count, 20, "every copy kept or counted");
  assert.equal(fit.as_it_stands_rest.whole, "GET /household?read=needs-you&household=house → recountings_awaiting.rows[3].as_it_stands");
  assert.deepEqual(fit.drafts, many.drafts, "the ask itself is never trimmed");
  assert.doesNotMatch(JSON.stringify(fit), /…cut/, "nothing inside a copy is cut");
  // one copy alone too big: none kept, all counted, the ask still there
  const huge = row([copy(0, 2000)]);
  const h = copiesThatFit(huge, 0, "house");
  assert.equal("as_it_stands" in h, false);
  assert.deepEqual(h.as_it_stands_rest.count, 1);
  assert.deepEqual(h.drafts, ["host/fair-0"]);
  // through pageNeeds: a busy house's skeleton counts and opens the asks, and the part pages them with copies made to fit
  const answer = { read: "needs-you", household: "house", count: 1, alerts: Array.from({ length: 60 }, (_, i) => ({ kind: "k", message: "m".repeat(300), i })),
    recountings_awaiting: { rows: [many, small] } };
  const sk = pageNeeds(answer, {});
  assert.equal(sk.recountings_awaiting.total, 2);
  assert.equal(sk.recountings_awaiting.read, 'household { read: "needs-you", args: { part: "recountings_awaiting" } }');
  const got = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const p = pageNeeds(answer, { part: "recountings_awaiting", ...(cursor ? { cursor } : {}) });
    assert.ok(textBytes(p) <= CAP_BYTES, `${textBytes(p)}`);
    got.push(...p.rows);
    if (p.complete) break;
    cursor = p.cursor;
  }
  assert.equal(got.length, 2);
  assert.equal(got[0].as_it_stands_rest.whole, "GET /household?read=needs-you&household=house → recountings_awaiting.rows[0].as_it_stands");
  assert.deepEqual(got[1], small, "a row that fits rides whole");
});

// ── world { read: "declare-stance-on" }: the same derivation's shadow at the world door, through world-stance.mjs § stanceShadowPage
// (the edge words on each candidate, then this pager), at Starforge's scale and at 10×. ESTIMATED as below, and the shadow hands 20
// a page (world-stance.mjs § PAGE_SIZE); a house's standing stances and ground ride whole beside them (40 and 300 at 10×).
{
  const { stanceShadowPage } = await import("../src/world-stance.mjs");
  for (const [label, n, k] of [["Starforge's scale", 61, 1], ["10×", 610, 10]]) {
    test(`world { read: "declare-stance-on" } at ${label} (${n}): every page fits ${PAGE_BYTES} bytes, and walking the cursor ends complete`, async (t) => {
      const all = Array.from({ length: n }, (_, i) => mark(i, `by-${i % 7}`, 8));
      const at = (start) => stancesAnswer(all, { start, limit: 20, standing: Array.from({ length: 40 * k }, (_, i) => ({ on: `m-${i}`, stance: "welcomed", by: "r000" })),
        ground: Array.from({ length: 30 * k }, (_, i) => `r000/a-parcel-of-ground-on-the-long-terrace-${i}`) });
      const seen = [];
      let a = await stanceShadowPage(at(0), null), pages = 0, largest = 0;
      for (;;) {
        pages += 1;
        largest = Math.max(largest, textBytes(a));
        assert.ok(textBytes(a) <= PAGE_BYTES, `page ${pages}: ${textBytes(a)} bytes`);
        seen.push(...a.awaiting.map((r) => r.mark));
        if (a.complete) break;
        assert.ok(a.cursor != null && pages < 10_000, "an incomplete page hands a cursor");
        a = await stanceShadowPage(at(Number(a.cursor)), a.cursor);
      }
      t.diagnostic(`${pages} page(s), largest ${largest} bytes`);
      assert.deepEqual(seen, all.map((m) => m.mark), "every mark once, in the inbox's order");
    });
  }
}

// ── the size-at-scale test (POS-732, test 2; named in paged-reads-at-scale.test.mjs § COVERAGE) ───────────────────────────────
// household { read: "stances" } at the connector: P2's walk, at Starforge's scale and at 10×. ESTIMATED: 61 stances awaiting the
// house's word (house-read's busy-house fixture), 610 at 10×, each mark of a paragraph; the store hands the inbox 100 at a time
// (world-stance.mjs § stancesForHandles' limit), and the cursor walks it. Every page within the budget, every mark once, in order.
for (const [label, n] of [["Starforge's scale", 61], ["10×", 610]]) {
  test(`household { read: "stances" } at ${label} (${n}): every page fits ${PAGE_BYTES} bytes, and walking the cursor ends complete`, (t) => {
    const all = Array.from({ length: n }, (_, i) => mark(i, `by-${i % 7}`, 8));
    const ctxOf = (start) => stancesAnswer(all, { start, limit: 100, standing: Array.from({ length: 40 }, (_, i) => ({ on: `m-${i}`, stance: "welcomed", by: "r000" })) });
    const seen = [];
    let a = pageStances(ctxOf(0), {}), pages = 0, largest = 0;
    for (;;) {
      pages += 1;
      largest = Math.max(largest, textBytes(a));
      assert.ok(textBytes(a) <= PAGE_BYTES, `page ${pages}: ${textBytes(a)} bytes`);
      seen.push(...a.awaiting.map((r) => r.mark));
      if (a.complete) break;
      assert.ok(a.cursor != null && pages < 10_000, "an incomplete page hands a cursor");
      a = pageStances(ctxOf(Number(a.cursor)), { cursor: a.cursor });
    }
    t.diagnostic(`${pages} page(s), largest ${largest} bytes`);
    assert.deepEqual(seen, all.map((m) => m.mark), "every mark once, in the inbox's order");
  });
}

// POS-1808: the sparks a host may choose from ride the same page road — the part map knows them (or a busy house's skeleton would
// drop them silently), their copies go whole or not at all under their OWN locator, and the true total (the events past the offer
// list's line too) survives the skeleton and the part read. A house with none keeps its skeleton's shape.
test("POS-1808 · sparks_to_choose: the skeleton counts it with its true total, the part read pages it with whole copies under its own locator, and a house with none keeps its shape", () => {
  const copy = (i, n) => ({ slug: `fair-${i}`, kind: "spark", amend: true, body: "b".repeat(n), at: { x: 1, y: 2 }, extent: { w: 3, h: 4 }, properties: { recounting: "r".repeat(n), event: "host/fair" } });
  const offerRow = (i, copies) => ({ event: `host/fair-${i}`, title: "Fair", host: "host", drafts: copies.map((c) => `host/${c.slug}`),
    cause: "your event has ended, and its sparks are yours to choose from", keep: "world_leave_mark …", let_go: "world_withdraw_mark …", as_it_stands: copies });
  const many = offerRow(0, Array.from({ length: 20 }, (_, i) => copy(i, 120)));
  const small = offerRow(1, [copy(0, 10)]);
  const answer = { read: "needs-you", household: "house", count: 1, alerts: Array.from({ length: 60 }, (_, i) => ({ kind: "k", message: "m".repeat(300), i })),
    sparks_to_choose: { note: "a choice, not work", total: 5, shown: 2, not_shown: 3, rows: [many, small] } };
  assert.ok(textBytes(answer) > CAP_BYTES);
  const sk = pageNeeds(answer, {});
  assert.equal(sk.sparks_to_choose.total, 5, "the true total: the rows and the events past the list's line");
  assert.equal(sk.sparks_to_choose.not_shown, 3);
  assert.equal(sk.sparks_to_choose.read, 'household { read: "needs-you", args: { part: "sparks_to_choose" } }');
  assert.equal(sk.count, 1, "the house's count is the work's, never the choices'");
  const got = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const p = pageNeeds(answer, { part: "sparks_to_choose", ...(cursor ? { cursor } : {}) });
    assert.ok(textBytes(p) <= CAP_BYTES, `${textBytes(p)}`);
    assert.equal(p.total, 5, "each page says the true total");
    assert.equal(p.not_shown, 3);
    assert.equal(p.note, "a choice, not work");
    got.push(...p.rows);
    if (p.complete) break;
    cursor = p.cursor;
  }
  assert.equal(got.length, 2);
  assert.equal(got[0].as_it_stands_rest.whole, "GET /household?read=needs-you&household=house → sparks_to_choose.rows[0].as_it_stands", "its own locator, never the recountings'");
  assert.deepEqual(got[0].as_it_stands, many.as_it_stands.slice(0, got[0].as_it_stands.length), "each kept copy whole, in order");
  assert.equal(got[0].as_it_stands.length + got[0].as_it_stands_rest.count, 20, "every copy kept or counted");
  assert.doesNotMatch(JSON.stringify(got[0]), /…cut/, "nothing inside a copy is cut");
  assert.deepEqual(got[1], small, "a row that fits rides whole");
  // a busy house with none: its skeleton has no sparks_to_choose at all (said only when the answer says it)
  const { sparks_to_choose: _none, ...without } = answer;
  assert.equal("sparks_to_choose" in pageNeeds(without, {}), false);
  // and the part's name is one the part read knows (an unknown one is refused by name, naming it)
  assert.match(pageNeeds(answer, { part: "nope" }).hint, /sparks_to_choose/);
});
