// pos1545-stakes-clarity.test.mjs — POS-1545: the stakes read says what it is reading, and the tutorial says how to call it.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/pos1545-stakes-clarity.test.mjs
//
// Fresh agents in the benchmark could not tell what a mark's null `class` meant, why `at_risk` was what it was, which of the two
// `rows` lists they were reading, or how much of a mark's `escrow` was their house's; and they called `household` where their client
// listed the tool under a name of its own. Each test below holds one of those answers to the sweep's own function (the pinned
// world's tools/unpublish-verdict.mjs), never to a copy of it.
//
// THE FALSIFIER (registry unread): a registered commons mark that no longer stands, at ✦0, with its path on main, is one the sweep
// takes. Read as a mark with no row (an unread registry handed on as an empty one), the same verdict says "not-standing", false:
// a false "safe". With `published = {}` restored in stakesFor's catch, the first test reds.
//
// Invented handles and marks throughout.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { stakesFor, stakesRowsFrom, liveLedger, liveEscrow, MARKS_LIST, MARKS_KEY, JUDGED_ON_LEDGER, JUDGED_ON_COPY,
  WHY_REGISTRY_UNREAD, WHY_RULE_UNREAD, WHY_ESCROW_UNREAD, WHY_UNREGISTERED_SKIPPED } from "../src/doorstep-stakes.mjs";
import { STAKES_LIST, STAKES_KEY } from "../src/household-stakes.mjs";
import { escrowAtTownHead, escrowHoldersAt } from "../src/world2-serve.mjs";
import { TUTORIAL } from "../src/read-grammar.mjs";
import { MCP_INSTRUCTIONS } from "../src/mcp.mjs";
import { WORLD_CLONE } from "../src/world-store.mjs";
import { escrowPresenceAt } from "../world2/tools/escrow-presence.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { withoutStakesClarity } from "./helpers/twin-golden.mjs";

const V = await import(pathToFileURL(join(WORLD_CLONE, "tools", "unpublish-verdict.mjs")).href);

const ME = "wren", HOUSEMATE = "ivo", OTHER = "a-stranger";
const ID = { kettle: `${ME}/a-tin-kettle`, lamp: `${ME}/a-brass-lamp`, bench: `${ME}/a-bench`, stool: `${ME}/a-stool`, gone: `${ME}/a-faded-sign` };
const mark = (id, extra = {}) => ({ id, kind: "thing", by: ME, household: ME, tier: "market", body: "Invented.", ...extra });
const MARKS = [
  mark(ID.kettle),                         // commons row, ✦0 on market ground: at risk
  mark(ID.lamp),                           // commons row, backed by three, two of them the house's
  mark(ID.bench, { tier: "home" }),        // commons row that walks home: kept
  mark(ID.stool),                          // no registry row at all, backed
  mark(ID.gone, { tier: null }),           // commons row whose mark no longer stands, ✦0, path on main: the sweep takes it
];
const row = (id) => ({ household: ME, path: `WORLD/marks/${id}/mark.md`, class: "commons" });
const REGISTRY = { [ID.kettle]: row(ID.kettle), [ID.lamp]: row(ID.lamp), [ID.bench]: row(ID.bench), [ID.gone]: row(ID.gone) };
const holders = (o) => new Map(Object.entries(o).map(([m, by]) => [m, new Map(Object.entries(by))]));
const BY_HOLDER = holders({ [ID.lamp]: { [ME]: 1, [HOUSEMATE]: 1, [OTHER]: 1 }, [ID.stool]: { [OTHER]: 4 } });
const BY_MARK = new Map([[ID.lamp, 3], [ID.stool, 4]]);
const readers = (over = {}) => ({
  world: async () => ({ state: { marks: MARKS }, ref: "origin/main" }),
  registry: async () => REGISTRY,
  pathAt: async () => () => true,
  rule: async () => V.unpublishVerdict,
  unregistered: async () => V.unregisteredEntry,
  filingAt: async () => (id) => `WORLD/marks/${id}/mark.md`,
  escrow: async () => ({ townSha: "fixture", ingestedAt: "2026-12-30T06:00:00.000Z", byMark: BY_MARK, byHolder: BY_HOLDER, reason: null }),
  allocationPage: false,
  now: new Date("2026-12-30T05:00:00Z"),
  ...over,
});
const at = (seg, id) => seg.rows.find((r) => r.mark === id);

test("THE FALSIFIER · an unread registry judges no row: registered and at_risk are null, why says so, and the page claims no safety", async () => {
  const seg = await stakesFor([ME, HOUSEMATE], readers({ registry: async () => { throw new Error("registry file gone"); } }));
  for (const r of seg.rows) {
    assert.equal(r.class, null);
    assert.equal(r.registered, null, `${r.mark}: not read is not "no row"`);
    assert.equal(r.at_risk, null, `${r.mark}: an unjudged row is never false`);
    assert.equal(r.why, WHY_REGISTRY_UNREAD);
  }
  assert.equal(seg.at_risk, null);
  assert.equal(seg.judged_on, null);
  assert.ok(!("note" in seg) || !/nothing of yours is at risk/.test(seg.note), "no quiet note on an unjudged page");
  assert.match(seg.registry_unavailable, /no row is judged/);
  assert.doesNotMatch(seg.registry_unavailable, /null is never at risk/);
  // the control: read, the same mark is the sweep's to take, and the verdict its own
  const read = await stakesFor([ME, HOUSEMATE], readers());
  const gone = at(read, ID.gone);
  assert.equal(gone.at_risk, true);
  assert.deepEqual([gone.class, gone.why], ["commons", V.unpublishVerdict(REGISTRY[ID.gone], { escrow: 0, pathOnMain: true, standing: null, held: false }).why]);
});

test("every judged row carries the sweep's own reason beside its verdict, and registered tells a row from no row", async () => {
  const seg = await stakesFor([ME, HOUSEMATE], readers());
  const expect = {
    [ID.kettle]: V.unpublishVerdict(REGISTRY[ID.kettle], { escrow: 0, pathOnMain: true, standing: "market", held: false }),
    [ID.lamp]: V.unpublishVerdict(REGISTRY[ID.lamp], { escrow: 3, pathOnMain: true, standing: "market", held: false }),
    [ID.bench]: V.unpublishVerdict(REGISTRY[ID.bench], { escrow: 0, pathOnMain: true, standing: "home", held: false }),
    [ID.stool]: V.unpublishVerdict(V.unregisteredEntry(null), { escrow: 4, standing: "market", held: false, currentPath: "x" }),
  };
  for (const [id, v] of Object.entries(expect)) {
    const r = at(seg, id);
    assert.deepEqual([r.at_risk, r.why], [v.unpublish, v.why], id);
  }
  assert.deepEqual(new Set(seg.rows.map((r) => r.why)), new Set(["commons-unbacked", "backed", "walks-not-commons"]), "the reasons are the engine's own, not one word for every row");
  assert.equal(at(seg, ID.stool).registered, false);
  assert.equal(at(seg, ID.stool).class, null, "no row: no class, and the row still judged by where the mark stands");
  assert.equal(at(seg, ID.kettle).class, "commons");
  assert.ok(!("registered" in at(seg, ID.kettle)), "a class is a row's: registered rides only beside a null class");
  assert.equal(at(seg, ID.kettle).act !== undefined, true, "an at-risk row keeps its act");
});

test("a verdict that could not be reached says why, in a word of its own, and stays null", async () => {
  const noRule = await stakesFor([ME], readers({ rule: async () => null }));
  assert.ok(noRule.rows.every((r) => r.at_risk === null && r.why === WHY_RULE_UNREAD));
  const noEscrow = await stakesFor([ME], readers({ escrow: async () => ({ townSha: null, byMark: null, reason: "no town head" }) }));
  assert.ok(noEscrow.rows.every((r) => r.at_risk === null && r.why === WHY_ESCROW_UNREAD && r.escrow === null && !("escrow_yours" in r)), "no total read: no share either");
  const oldEngine = await stakesFor([ME], readers({ unregistered: async () => null }));
  assert.deepEqual([at(oldEngine, ID.stool).at_risk, at(oldEngine, ID.stool).why], [false, WHY_UNREGISTERED_SKIPPED]);
});

test("escrow is everybody's and escrow_yours the residents' share, from the same copy; no holders read is null, never a share from elsewhere", async () => {
  const seg = await stakesFor([ME, HOUSEMATE], readers());
  assert.deepEqual([at(seg, ID.lamp).escrow, at(seg, ID.lamp).escrow_yours], [3, 2]);
  assert.deepEqual([at(seg, ID.stool).escrow, at(seg, ID.stool).escrow_yours], [4, 0], "staked by a stranger only: everybody's 4, yours 0");
  assert.equal(at(seg, ID.kettle).escrow, 0);
  assert.ok(!("escrow_yours" in at(seg, ID.kettle)), "no stamps: no share to say");
  const one = await stakesFor([ME], readers());
  assert.equal(at(one, ID.lamp).escrow_yours, 1, "one resident named: that resident's share");
  const noHolders = await stakesFor([ME, HOUSEMATE], readers({ escrow: async () => ({ townSha: "fixture", byMark: BY_MARK, reason: null }) }));
  const staked = noHolders.rows.filter((r) => r.escrow > 0);
  assert.equal(staked.length, 2);
  assert.ok(staked.every((r) => r.escrow_yours === null), "a total with no holders read leaves the share unknown, never 0");
  // the pure rows: a share is only ever of the map it is handed
  const rows = stakesRowsFrom({ handles: [ME], marks: [mark(ID.lamp)], registry: REGISTRY, byMark: BY_MARK, holders: null, rule: V.unpublishVerdict, pathOnMain: () => true });
  assert.equal(rows[0].escrow_yours, null);
});

test("judged_on names the balance: the ledger now with escrow_now and its share where the stamps moved, else the copy", async () => {
  const live = new Map([[ID.lamp, 1], [ID.stool, 4]]);
  const liveHolders = holders({ [ID.lamp]: { [OTHER]: 1 }, [ID.stool]: { [OTHER]: 4 } });
  const seg = await stakesFor([ME, HOUSEMATE], readers({ escrow: async () => ({ townSha: "fixture", byMark: BY_MARK, byHolder: BY_HOLDER, live, liveHolders, reason: null }) }));
  assert.equal(seg.judged_on, JUDGED_ON_LEDGER);
  assert.deepEqual([at(seg, ID.lamp).escrow, at(seg, ID.lamp).escrow_yours, at(seg, ID.lamp).escrow_now, at(seg, ID.lamp).escrow_now_yours], [3, 2, 1, 0]);
  assert.ok(!("escrow_now" in at(seg, ID.stool)) && !("escrow_now_yours" in at(seg, ID.stool)), "unmoved: no second pair");
  const copy = await stakesFor([ME, HOUSEMATE], readers());
  assert.equal(copy.judged_on, JUDGED_ON_COPY);
});

test("liveLedger: each mark's holders beside its total, from one fold; liveEscrow is its total, unchanged", async () => {
  const positions = async () => ({ positions: new Map([
    ["a", { family: "mark", target: ID.lamp, handle: ME, n: 2 }], ["b", { family: "mark", target: ID.lamp, handle: OTHER, n: 1 }],
    ["c", { family: "pot", target: "a-pot", handle: ME, n: 9 }]]) });
  const l = await liveLedger({ positions });
  assert.deepEqual([...l.byMark], [[ID.lamp, 3]]);
  assert.deepEqual([...l.byHolder.get(ID.lamp)], [[ME, 2], [OTHER, 1]]);
  assert.deepEqual([...(await liveEscrow({ positions }))], [[ID.lamp, 3]]);
  assert.equal(await liveLedger({ positions: async () => ({ positions: new Map() }) }), null, "no position on any mark: unread, never nobody's");
});

test("the two lists are named apart, and each keeps its keys and its paging", async () => {
  const pager = { stakes: { total: 3, ledger_staked: 3, count: 1, rows: [{ kind: "mark", id: ID.lamp, stamps: 2, at_risk: false, own: true, by: [{ handle: ME, stamps: 1 }, { handle: HOUSEMATE, stamps: 1 }] }] } };
  const seg = await stakesFor([ME, HOUSEMATE], readers({ allocationPage: { limit: 2, offset: 0 }, allocation: async () => pager.stakes, limit: 2 }));
  assert.equal(seg.list, MARKS_LIST);
  assert.equal(seg.key, MARKS_KEY);
  assert.equal(seg.allocation.list, STAKES_LIST);
  assert.equal(seg.allocation.key, STAKES_KEY);
  assert.notEqual(seg.list, seg.allocation.list);
  assert.ok(Array.isArray(seg.rows) && Array.isArray(seg.allocation.rows), "both lists are still `rows`");
  assert.equal(seg.rows.length, 2, "the marks part pages at the limit");
  assert.equal(seg.count, MARKS.length, "the count is the whole report's");
  assert.equal(seg.next_offset, 2);
  for (const k of ["class", "registered", "escrow", "escrow_yours", "at_risk", "why", "allocation.rows"]) assert.ok(MARKS_KEY.includes(k), `the key says what ${k} is`);
  assert.match(MARKS_KEY, /escrow: everybody's stamps/);
  assert.match(MARKS_KEY, /allocation\.rows: your house's stakes/);
  assert.match(STAKES_KEY, /top-level rows: your marks/);
});

test("escrowHoldersAt: the same copy as the candle's reader, by holder, in one statement, over a real store", async (t) => {
  const store = await startStore({ db: "pos1545_holders" });
  t.after(() => store.stop());
  const owner = await store.connect("world2_owner");
  t.after(() => owner.end());
  const SHA = "pos1545holders000000000000000000000000000";
  for (const [m, h, n] of [[ID.lamp, ME, 1], [ID.lamp, HOUSEMATE, 1], [ID.lamp, OTHER, 1], [ID.stool, OTHER, 4]])
    await owner.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1,$2,$3,'h','o',$4,0)", [SHA, m, h, n]);
  await owner.query("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ('another-sha',$1,$2,'h','o',9,0)", [ID.lamp, ME]);
  await owner.query("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('town', $1, now()) ON CONFLICT (repo) DO UPDATE SET sha = EXCLUDED.sha", [SHA]);
  const api = await store.connect("office_api");
  t.after(() => api.end());
  const q = (sql, params) => api.query(sql, params);
  const both = await escrowHoldersAt(q, { townSha: SHA });
  assert.deepEqual([...both.byMark].sort(), [...(await escrowPresenceAt(q, { townSha: SHA }))].sort(), "its totals are the candle's own");
  assert.deepEqual(Object.fromEntries([...both.byHolder.get(ID.lamp)]), { [ME]: 1, [HOUSEMATE]: 1, [OTHER]: 1 }, "another sha's stamps are not in it");
  assert.equal(await escrowHoldersAt(q, { townSha: "nothing-here" }), null, "no row at that sha is unread, as escrowPresenceAt says");
  const head = await escrowAtTownHead({ p: api, holders: true });
  assert.equal(head.townSha, SHA);
  assert.equal(head.byHolder.get(ID.stool).get(OTHER), 4);
  const plain = await escrowAtTownHead({ p: api });
  assert.ok(!("byHolder" in plain), "the docket's own read is unchanged");
});

test("withoutStakesClarity sets aside exactly what the producer adds, where it adds it, and nothing else", () => {
  const body = "Invented. It says: and `later_stakes` with them.";
  const record = { serves: "household.stakes", args: { handle: ME }, later_stakes: "x", count: 2, at_risk: 0,
    abridged: `drops \`rule\`, and \`later_stakes\` with them.`,
    allocation: { key: STAKES_KEY, ledger_staked: 3, rows: [] },
    rows: [
      { mark: ID.lamp, kind: "thing", body, class: null, escrow: 3, at_risk: false, escrow_now: 1 },
      { mark: ID.kettle, kind: "thing", body, class: "commons", escrow: 0, at_risk: true },
      { mark: ID.bench, kind: "thing", body, class: "commons", escrow: 2, at_risk: true, escrow_now: 0 },
    ] };
  const live = () => {
    const a = structuredClone(record);
    Object.assign(a, { judged_on: JUDGED_ON_LEDGER, list: MARKS_LIST, key: MARKS_KEY });
    a.abridged = "drops `rule`, and `later_stakes` and the rows' `key` with them.";
    a.allocation.list = STAKES_LIST;
    Object.assign(a.rows[0], { registered: false, escrow_yours: 2, why: "backed", escrow_now_yours: 0 });
    Object.assign(a.rows[1], { why: "commons-unbacked" });
    Object.assign(a.rows[2], { escrow_yours: 1, why: "commons-unbacked" });
    return a;
  };
  const masked = (a) => withoutStakesClarity("control", JSON.stringify(a)).out;
  assert.equal(masked(live()), JSON.stringify(record), "the allowed control: the producer's additions, and only those, set aside");
  const forbidden = {
    "registered beside a class": (a) => { a.rows[1].registered = true; },
    "a share beside no stamps": (a) => { a.rows[1].escrow_yours = 0; },
    "a live share beside no live stamps": (a) => { a.rows[2].escrow_now_yours = 0; },
    "a mark's own body rewritten with the new sentence": (a) => { a.rows[0].body = body.split("and `later_stakes` with them.").join("and `later_stakes` and the rows' `key` with them."); },
    "a list name that is not the producer's": (a) => { a.list = "something else"; },
    "a judged_on that is not the producer's": (a) => { a.judged_on = "yesterday"; },
    "an allocation name that is not the producer's": (a) => { a.allocation.list = "your marks"; },
  };
  for (const [name, change] of Object.entries(forbidden)) {
    const a = live();
    change(a);
    assert.notEqual(masked(a), JSON.stringify(record), `the forbidden control "${name}" is still a difference`);
  }
});

test("the tutorial, which is the MCP door's instructions and explain's answer, says to call each tool by the name the client lists", () => {
  for (const text of [TUTORIAL, MCP_INSTRUCTIONS]) {
    assert.match(text, /this server's own names/);
    assert.match(text, /call each by the name your client's tool list shows for it/);
    assert.doesNotMatch(text, /mcp__/, "no client's prefix is taught as the name");
  }
});
