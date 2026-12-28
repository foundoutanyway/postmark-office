// pos-1946-pots-list.test.mjs — POS-1946 with POS-789's third point: one bare fund read names every pot and how far each is from
// its goal IN THE GOAL'S OWN PERIOD; one pot by name carries its givers, stakers, staking terms and money moment; the quest board
// names each pot and how funded it is, and carries none of that detail.
//
// THE DEFECT (the agent benchmark's checks, 27 December 2026): each pot rode the fund list whole, so one pot nearly filled the page
// and a bare read answered one pot of four; the quest board carried the same pots and answered 1 quest of 13; and the lifetime
// `received_usd` sat beside a monthly `target_usd_per_epoch` as if it were progress.
//
// THE PERIOD'S ORACLE IS THE TOWN'S OWN FOLD. Each invented pot history is written twice: as ledger lines in the town's grammar,
// which the office's pinned copy of the town's engine (src/town-pins/tools/stamp-mint.mjs, the engine the fund door itself runs)
// prices with its own `intakeCheck` and `foldPotReceipts`; and as the index's rows, which the read under test reads. The expected
// figure is the town's, never the read's. All data is invented.
//
// THE FLIPS: make funding.mjs § potPeriodOf count every receipt (drop the settled test) and the settled-reference tests go red;
// let it count the treasury's receipts and the treasury tests go red; give the fund list the whole pot entry back (fundReadOf's
// `pots: list.map(potSummaryOf)`) and the one-page and no-address tests go red.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/pos-1946-pots-list.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { potPeriodOf, treasuryOf } from "../src/funding.mjs";
import { potBoardOf } from "../src/queries.mjs";
import { fundReadOf, questsPage } from "../src/household-stamps.mjs";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";
import { emptyTown, put } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { NO_TOWN, townClone } from "./fixture-paths.mjs";

const town = await import("../src/town-pins/tools/stamp-mint.mjs");
const TREASURY = "the-town"; // ECONOMY-DIALS.json § law_side.town_issuance.treasury_handle, held below against the pinned clone

// ── one invented history, two ways ───────────────────────────────────────────────────────────────────────────────────────────
// gifts: [{ date, usd, payer, ref }]; closes: [{ epoch, date, refs }] — a close settles the receipts its holo rows name.
function history(pot, gifts, closes = []) {
  const settledBy = new Map(closes.flatMap((c) => c.refs.map((ref) => [ref, c])));
  const lines = [];
  for (const g of gifts) lines.push(`${g.date} · pot-receipt · pot:${pot} · rail: stripe · usd: ${g.usd} · from: ${g.payer} · ref: stripe:${g.ref}`);
  for (const c of closes) for (const ref of c.refs) {
    const g = gifts.find((x) => x.ref === ref);
    lines.push(`${c.date} · holo · ${g.payer} · 0 · pot:${pot} · epoch:${c.epoch} · ref: stripe:${ref}`);
  }
  const receipts = gifts.map((g) => ({ rail: "stripe", usd: g.usd, date: g.date, receipt: `stripe:${g.ref}`, payer: g.payer }));
  const roll = gifts.filter((g) => settledBy.has(g.ref)).map((g) => ({ patron: g.payer, usd: g.usd, date: g.date, receipt: `stripe:${g.ref}`, holo: 0 }));
  // a ledger line's canonical text is the line minus its signature, its "- " included (stamp-mint.mjs, the header's canonical(line))
  return { entries: lines.map((l) => ({ canonical: `- ${l}` })), receipts, roll, closed: [...new Set(closes.map((c) => c.epoch))].sort() };
}
// What the town prices as this epoch's dollars toward the goal: intakeCheck's own `received` for a pot with a target (it is the
// count behind its "$received of $target is already witnessed"); for one without, the same fold by its own parts.
function townPriced(h, pot, meta) {
  if (Number.isInteger(meta.target_usd_per_epoch)) {
    const r = town.intakeCheck({ entries: h.entries, pot, potMeta: { ...meta, uncapped: false }, usd: 1, treasury: TREASURY, from: "sample-oracle" });
    assert.equal(r.capped, true, "the oracle priced against the target");
    return r.received;
  }
  const { receipts, settled } = town.foldPotReceipts(h.entries);
  return receipts.filter((r) => r.pot === pot && !settled.has(r.ref) && r.from !== TREASURY).reduce((n, r) => n + r.usd, 0);
}
const periodOf = (meta, h) => potPeriodOf(meta, h.receipts, { settled: new Set(h.roll.map((x) => x.receipt)), treasury: TREASURY, closed: h.closed });
const gift = (date, usd, ref, payer = "sample-giver") => ({ date, usd, ref, payer });
const MONTHLY = { target_usd_per_epoch: 150, epoch_cadence: "monthly", close: "epoch" };

test("the treasury the period sets apart is the one the town's dials declare", { skip: NO_TOWN || false }, () => {
  assert.equal(treasuryOf(townClone()), TREASURY);
  assert.equal(treasuryOf("/nowhere/at/all"), null, "a dial that cannot be read is null, never a guessed name");
});

// ── the period, against the town's fold ─────────────────────────────────────────────────────────────────────────────────────
test("a first epoch spans months: opened 20 December, closing 31 January, both months' gifts count", () => {
  const meta = { ...MONTHLY, first_close: "2027-01-31" };
  const h = history("sample-new", [gift("2026-12-20", 100, "a"), gift("2027-01-03", 20, "b")]);
  const p = periodOf(meta, h);
  assert.equal(townPriced(h, "sample-new", meta), 120, "the town prices both");
  assert.deepEqual([p.basis, p.received_usd, p.short_usd, p.funded_fraction], ["open-epoch", 120, 30, 120 / 150]);
  assert.deepEqual([p.settled_through, p.first_epoch_closes], [null, "2027-01-31"], "labelled by the file's first close, no invented month");
});

test("a month whose close has not run is still open: December's gifts count in January until the December close", () => {
  const gifts = [gift("2026-11-05", 90, "n1"), gift("2026-12-04", 40, "d1"), gift("2026-12-30", 30, "d2"), gift("2027-01-01", 10, "j1")];
  const h = history("sample-bill", gifts, [{ epoch: "2026-11", date: "2026-12-01", refs: ["n1"] }]);
  const p = periodOf(MONTHLY, h);
  assert.equal(townPriced(h, "sample-bill", MONTHLY), 80);
  assert.deepEqual([p.received_usd, p.receipts, p.short_usd], [80, 3, 70]);
  assert.deepEqual([p.settled_through, p.first_epoch_closes], ["2026-11", null]);
});

test("an older gift no close has settled still counts, and a settled one does not, whatever their dates", () => {
  const gifts = [gift("2026-10-02", 25, "o1"), gift("2026-10-03", 35, "o2"), gift("2026-12-10", 50, "d1")];
  const h = history("sample-bill", gifts, [{ epoch: "2026-10", date: "2026-11-01", refs: ["o1"] }]);
  const p = periodOf(MONTHLY, h);
  assert.equal(townPriced(h, "sample-bill", MONTHLY), 85);
  assert.equal(p.received_usd, 85, "October's unsettled $35 rides in the open epoch beside December's $50");
});

test("an ordinary month after its predecessor closed: the period is that month's gifts", () => {
  const gifts = [gift("2026-11-03", 60, "n1"), gift("2026-11-20", 40, "n2"), gift("2026-12-01", 98, "d1"), gift("2026-12-28", 50, "d2")];
  const h = history("sample-bill", gifts, [{ epoch: "2026-11", date: "2026-12-01", refs: ["n1", "n2"] }]);
  const p = periodOf(MONTHLY, h);
  assert.equal(townPriced(h, "sample-bill", MONTHLY), 148);
  assert.deepEqual([p.received_usd, p.short_usd, p.funded_fraction], [148, 2, 148 / 150]);
});

test("a treasury receipt funds nothing toward the goal: set apart, and still in the lifetime total", () => {
  const gifts = [gift("2026-12-02", 60, "d1"), gift("2026-12-03", 50, "t1", TREASURY), gift("2026-12-04", 30, "d2")];
  const h = history("sample-bill", gifts);
  const p = periodOf(MONTHLY, h);
  assert.equal(townPriced(h, "sample-bill", MONTHLY), 90, "the town's intake leaves the treasury's $50 out");
  assert.deepEqual([p.received_usd, p.receipts, p.treasury_usd, p.short_usd], [90, 2, 50, 60]);
  const [pot] = potBoardOf({ pots: [{ id: "sample-bill", json: JSON.stringify({ ...MONTHLY, pot: "sample-bill" }), ...h, staked: 0, stakers: [] }], invalid: [] }, [], { treasury: TREASURY }).list;
  assert.equal(pot.receipts.sum_usd, 140, "the lifetime witnessed total keeps the treasury's dollars");
  assert.equal(pot.funding.dollars_open, 140, "and funding.dollars_open keeps its meaning: every unsettled witnessed dollar");
  assert.equal(pot.period.received_usd, 90);
});

test("a treasury the office cannot read is said, and nothing is set apart", () => {
  const h = history("sample-bill", [gift("2026-12-02", 60, "d1"), gift("2026-12-03", 50, "t1", TREASURY)]);
  const p = potPeriodOf(MONTHLY, h.receipts, { settled: new Set(), treasury: null, closed: [] });
  assert.equal(p.received_usd, 110);
  assert.match(p.treasury_note, /could not be read/);
});

test("a goal met or passed is short of nothing, and its fraction stops at 1", () => {
  const h = history("sample-bill", [gift("2026-12-03", 100, "a"), gift("2026-12-04", 70, "b")]);
  const p = periodOf(MONTHLY, h);
  assert.equal(townPriced(h, "sample-bill", MONTHLY), 170);
  assert.deepEqual([p.received_usd, p.short_usd, p.funded_fraction], [170, 0, 1]);
});

test("a targetless pot counts its open epoch's dollars and claims no shortfall", () => {
  const meta = { target_usd_per_epoch: null, epoch_cadence: "monthly", close: "elastic", min_close_usd: 5 };
  const h = history("sample-box", [gift("2026-11-02", 9, "n1"), gift("2026-12-02", 5, "d1"), gift("2026-12-09", 3, "d2")], [{ epoch: "2026-11", date: "2026-12-01", refs: ["n1"] }]);
  const p = periodOf(meta, h);
  assert.equal(townPriced(h, "sample-box", meta), 8);
  assert.deepEqual([p.goal_usd, p.received_usd, p.short_usd, p.funded_fraction], [null, 8, null, null]);
  assert.match(p.note, /posts no goal/);
});

test("a one-time pot's period is its whole need: every gift it has taken, the treasury's set apart", () => {
  const meta = { target_usd_per_epoch: 859, epoch_cadence: "once", closes_at_fill: true, close: "epoch" };
  const h = history("sample-home", [gift("2026-10-20", 100, "a"), gift("2026-11-05", 25, "b"), gift("2026-12-01", 50, "c"), gift("2026-12-02", 40, "t", TREASURY)]);
  const p = periodOf(meta, h);
  assert.equal(townPriced(h, "sample-home", meta), 175);
  assert.deepEqual([p.basis, p.received_usd, p.treasury_usd, p.short_usd], ["whole-need", 175, 40, 684]);
});

test("a cadence the read does not count by is said, never guessed", () => {
  const p = potPeriodOf({ target_usd_per_epoch: 10, epoch_cadence: "weekly" }, [{ rail: "stripe", usd: 10, date: "2026-12-27", receipt: "x", payer: "y" }], { treasury: TREASURY });
  assert.deepEqual([p.basis, p.received_usd, p.short_usd, p.funded_fraction], [null, null, null, null]);
  assert.match(p.note, /"weekly"/);
});

// ── the board: full receipts and the roll, before any list is cut ───────────────────────────────────────────────────────────
const potFile = (id, over = {}) => ({ pot: id, title: `The ${id}`, status: "open", beneficiary: "sample-keeper", ...MONTHLY,
  received_usd: 999, first_close: "2026-09-30", ...over });
const stakers = (n) => Array.from({ length: n }, (_, i) => ({ handle: `sample-staker-${i}`, staked: n - i }));
const rowsOf = (pots) => ({
  pots: pots.map(({ file, h, staking = [] }) => ({ id: file.pot, json: JSON.stringify(file), roll: h.roll, receipts: h.receipts, closed: h.closed,
    staked: staking.reduce((n, s) => n + s.staked, 0), stakers: staking })),
  invalid: [],
});
const boardOf = (pots) => potBoardOf(rowsOf(pots), [], { treasury: TREASURY });
const sum = (gs) => gs.reduce((n, g) => n + g.usd, 0);
// `n` gifts in a month, refs named by pot and month
const many = (pot, month, n, usd) => Array.from({ length: n }, (_, i) => gift(`${month}-${String((i % 28) + 1).padStart(2, "0")}`, usd, `${pot}-${month}-${i}`));

// Four pots shaped as the town's are (a monthly bill, a second monthly bill, a targetless box, a one-time need), each heavy with the
// detail that used to fill the page: 30 receipts and 40 stakers apiece. Each monthly pot's earlier months are closed.
const BILL_GIFTS = [...many("bill", "2026-10", 20, 10), ...many("bill", "2026-12", 10, 5)];
const PLAN_GIFTS = [...many("plan", "2026-11", 25, 2), ...many("plan", "2026-12", 5, 30)];
const BOX_GIFTS = [...many("box", "2026-11", 10, 1), ...many("box", "2026-12", 20, 1)];
const closeOf = (gs, epoch, date) => ({ epoch, date, refs: gs.filter((g) => g.date.startsWith(epoch)).map((g) => g.ref) });
const BILL = { file: potFile("sample-bill"), h: history("sample-bill", BILL_GIFTS, [closeOf(BILL_GIFTS, "2026-10", "2026-11-01")]), staking: stakers(40) };
const PLAN = { file: potFile("sample-plan", { target_usd_per_epoch: 200 }), h: history("sample-plan", PLAN_GIFTS, [closeOf(PLAN_GIFTS, "2026-11", "2026-12-01")]), staking: stakers(40) };
const BOX = { file: potFile("sample-box", { target_usd_per_epoch: null, close: "elastic", min_close_usd: 5 }), h: history("sample-box", BOX_GIFTS, [closeOf(BOX_GIFTS, "2026-11", "2026-12-01")]), staking: stakers(40) };
const HOME_GIFTS = many("home", "2026-11", 30, 3);
const HOME = { file: potFile("sample-home", { target_usd_per_epoch: 859, epoch_cadence: "once", closes_at_fill: true, first_close: null }), h: history("sample-home", HOME_GIFTS), staking: stakers(40) };
const FOUR = [BILL, PLAN, BOX, HOME];
const priced = (p) => townPriced(p.h, p.file.pot, p.file);

test("the board's period is the town's open epoch, from the COMPLETE receipts, though it lists only the newest 20", () => {
  const board = boardOf(FOUR);
  const bill = board.list.find((p) => p.id === "sample-bill");
  assert.equal(bill.receipts.list.length, 20, "the gift list is capped");
  assert.equal(bill.period.received_usd, priced(BILL), "the period is not");
  assert.equal(bill.period.received_usd, 50);
  assert.equal(bill.period.settled_through, "2026-10");
  const home = board.list.find((p) => p.id === "sample-home");
  assert.equal(home.period.received_usd, priced(HOME), "a one-time pot counts every receipt, past the cap too");
});

test("funding.dollars_open keeps its meaning and the file's figure is carried unrelabelled", () => {
  const [bill] = boardOf([BILL]).list;
  assert.equal(bill.funding.dollars_open, 50, "the unsettled dollars, as before");
  assert.equal(bill.funding.funded_fraction, 50 / 150);
  assert.equal(bill.received_usd, 999, "the file's lifetime figure, as the file says it");
});

test("the furthest pot from its goal follows the period, not the lifetime total", () => {
  // Summed by lifetime against the goal, sample-bill ($250 in all) would look past its $150 goal and sample-plan ($200) at it. In
  // their open epochs the bill has $50 of $150 and the plan $150 of $200: the bill is furthest, $100 short to the plan's $50.
  const list = boardOf([BILL, PLAN]).list;
  const lifetimeShort = (id) => list.find((p) => p.id === id).target_usd_per_epoch - sum(FOUR.find((x) => x.file.pot === id).h.receipts);
  const byLifetime = ["sample-bill", "sample-plan"].sort((a, b) => lifetimeShort(b) - lifetimeShort(a))[0];
  const page = fundReadOf(list, { page: {} });
  const furthest = page.pots.filter((p) => p.status === "open" && p.period.short_usd != null).sort((a, b) => b.period.short_usd - a.period.short_usd)[0];
  assert.equal(furthest.pot, "sample-bill");
  assert.equal(furthest.period.short_usd, 150 - priced(BILL));
  assert.notEqual(byLifetime, furthest.pot, "the lifetime comparison would have chosen the other pot");
});

// ── the fund read: every pot on one page; one pot by name ───────────────────────────────────────────────────────────────────
test("one bare fund read names every pot, its goal and its period's dollars, on one page and complete", () => {
  const page = fundReadOf(boardOf(FOUR).list, { page: {} });
  assert.ok(textBytes(page) <= PAGE_BYTES, `${textBytes(page)} bytes`);
  assert.deepEqual([page.total, page.shown, page.complete], [4, 4, true]);
  for (const src of FOUR) {
    const row = page.pots.find((p) => p.pot === src.file.pot);
    assert.ok(row, `${src.file.pot} is on the page`);
    assert.equal(row.status, "open");
    assert.equal(row.period.goal_usd, src.file.target_usd_per_epoch ?? null);
    assert.equal(row.period.received_usd, priced(src), `${src.file.pot}: the town's own figure for the period`);
    assert.equal(row.lifetime_received_usd, sum(src.h.receipts), `${src.file.pot}: the lifetime total, named as one`);
    assert.equal(row.escrow, src.staking.reduce((n, s) => n + s.staked, 0));
    assert.equal(row.stakers_total, 40);
    assert.equal(row.read, `household { read: "fund", args: { pot: "${src.file.pot}" } }`);
  }
  assert.equal(page.pots.find((p) => p.pot === "sample-box").close, "elastic", "the close word rides the list");
  assert.equal(page.pots.find((p) => p.pot === "sample-box").min_close_usd, 5);
  assert.equal(page.pots.find((p) => p.pot === "sample-bill").first_close, "2026-09-30");
});

test("the list carries no address, no gifts and no stakers: those are one named pot's", () => {
  const page = fundReadOf(boardOf(FOUR).list, { page: {} });
  const text = JSON.stringify(page.pots);
  assert.equal(/0x[0-9a-fA-F]{40}/.test(text), false, "no address beside the list");
  for (const k of ["money_moment", "gifts", "stakers", "stakeable"]) assert.equal(page.pots.some((p) => k in p), false, `no ${k} in the list`);
});

test("one pot by name answers its gifts, its stakers, its staking terms and, while open, its money moment", () => {
  const { pot } = fundReadOf(boardOf(FOUR).list, { pot: "sample-bill" });
  assert.equal(pot.pot, "sample-bill");
  assert.deepEqual([pot.gifts.total, pot.gifts.shown], [30, 20]);
  assert.equal(pot.stakers.length, 20);
  assert.equal(pot.stakers_total, 40);
  assert.ok(pot.stakeable.published_close, "the staking terms");
  assert.ok(pot.money_moment, "an open pot's money moment");
  assert.equal(pot.period.received_usd, priced(BILL), "and the same period the list shows");
  // a pot that is not open: named, it still carries no address
  const closed = fundReadOf(boardOf([{ ...BILL, file: potFile("sample-bill", { status: "closed" }) }]).list, { pot: "sample-bill" }).pot;
  assert.equal(closed.money_moment, null);
  assert.equal(/0x[0-9a-fA-F]{40}/.test(JSON.stringify(closed)), false);
});

test("a pot the town does not have is refused by name, with the ones it does", () => {
  const r = fundReadOf(boardOf(FOUR).list, { pot: "sample-nothing" });
  assert.equal(r.error, "bounce");
  assert.equal(r.code, 404);
  assert.deepEqual(r.pots, ["sample-bill", "sample-plan", "sample-box", "sample-home"]);
});

// ── the quest board: each pot by name and how funded; none of its detail ───────────────────────────────────────────────────
test("the paged quest board names each pot and its period's fraction, and the pots' detail costs it nothing", () => {
  // invented quests small enough that thirteen of them and four pots fit one page: what this holds is that the pots' detail adds nothing
  const quest = (i) => ({ id: `sample-quest-${i}`, title: `The ${i}th quest`, source: "x".repeat(300), progress: 0, measured: true });
  const board = (pots) => ({ handle: "sample-resident", quests: Array.from({ length: 13 }, (_, i) => quest(i)), pots: boardOf(pots) });
  const heavy = questsPage(board(FOUR), {});
  // ten times the detail and the same period: 200 more settled receipts from another year on each monthly pot, 400 stakers on every pot
  const heavier = questsPage(board(FOUR.map((p) => {
    if (p.file.epoch_cadence !== "monthly") return { ...p, staking: stakers(400) };
    const old = many(p.file.pot, "2025-03", 200, 9);
    const all = [...old, ...p.h.receipts.map((r) => ({ date: r.date, usd: r.usd, ref: r.receipt.slice("stripe:".length), payer: r.payer }))];
    const closes = [{ epoch: "2025-03", date: "2025-04-01", refs: old.map((g) => g.ref) },
      ...p.h.closed.map((epoch) => closeOf(all.filter((g) => !g.ref.includes("2025-03")), epoch, "x"))];
    return { ...p, staking: stakers(400), h: { ...history(p.file.pot, all, closes) } };
  })), {});
  assert.deepEqual([heavy.quests.length, heavy.pots.list.length], [13, 4], "13 quests and 4 pots, one page");
  assert.equal(textBytes(heavier), textBytes(heavy), "byte for byte: the board carries none of the pots' detail, however much there is");
  const bill = heavy.pots.list.find((p) => p.id === "sample-bill");
  assert.deepEqual(Object.keys(bill), ["id", "title", "status", "funded_fraction", "read"]);
  assert.equal(bill.funded_fraction, priced(BILL) / 150);
  assert.equal(heavy.pots.list.find((p) => p.id === "sample-box").funded_fraction, null, "a pot with no goal has no fraction");
  assert.equal(/0x[0-9a-fA-F]{40}|"patrons"|"receipts"|"stakers"/.test(JSON.stringify(heavy.pots)), false);
});

// ── the door: the store's rows, both shapes of the call, and the grammar ─────────────────────────────────────────────────────
// An October gift the October close settled, a December gift no close has, and a treasury dollar: through the store, the period is
// December's gift alone, and `settled_through` the close the index recorded.
const KEY = { household: "hh:sample-house", handles: new Set(["sample-resident"]) };
const CTX = { clone: NO_TOWN ? undefined : townClone() };
let IX = null, restore = null, skip = NO_TOWN || false, householdApex;
before(async () => {
  if (skip) return;
  const t = emptyTown();
  for (const id of ["door-bill", "door-box"])
    put(t, "pots", { id, json: JSON.stringify(potFile(id, id === "door-box" ? { target_usd_per_epoch: null, close: "elastic", min_close_usd: 5 } : {})) });
  const rows = [["2026-10-12", 25, "stripe:cs_door_0", "sample-giver"], ["2026-12-01", 40, "stripe:cs_door_1", "sample-giver"], ["2026-12-02", 15, "stripe:cs_door_t", TREASURY]];
  for (const [date, usd, receipt, payer] of rows) put(t, "pot_receipts", { pot: "door-bill", rail: "stripe", usd, date, receipt, payer });
  put(t, "funding_roll", { pot: "door-bill", patron: "sample-giver", usd: 25, date: "2026-10-12", receipt: "stripe:cs_door_0", holo: 0 });
  put(t, "funding_holo", { party: "sample-giver", pot: "door-bill", holo: 0, epoch: "2026-10", date: "2026-11-01", receipt: "stripe:cs_door_0" });
  IX = await indexStore(t, { db: "pos_1946_pots" });
  if (IX.store?.skip) { skip = IX.store.skip; return; }
  restore = await IX.useInProcess();
  ({ householdApex } = await import("../src/household-apex.mjs"));
});
after(async () => { await restore?.(); await IX?.stop(); });

test("the door: the bare read lists both pots with the open epoch's dollars, and pot: names one, in the envelope and at the top level alike", async (t) => {
  if (skip) return t.skip(skip);
  const bare = await householdApex({ read: "fund" }, KEY, CTX);
  assert.deepEqual(bare.pots.map((p) => p.pot).sort(), ["door-bill", "door-box"]);
  const bill = bare.pots.find((p) => p.pot === "door-bill");
  assert.deepEqual([bill.period.received_usd, bill.period.treasury_usd, bill.period.short_usd, bill.period.settled_through], [40, 15, 110, "2026-10"]);
  assert.equal(bill.lifetime_received_usd, 80);
  // the connector's shape (args envelope, the slim skin) and the REST query string's (top level) answer the same pot
  const viaArgs = await householdApex({ read: "fund", args: { pot: "door-bill" } }, KEY, { ...CTX, slim: true });
  const viaQuery = await householdApex({ read: "fund", pot: "door-bill" }, KEY, CTX);
  assert.equal(viaArgs.pot?.pot, "door-bill");
  assert.equal(viaArgs.pot.period.received_usd, 40, "the named pot's period is the list's");
  assert.deepEqual(viaQuery, viaArgs);
});

test("the door's grammar takes pot: and still refuses a field it does not read, naming pot among the ones it does", async (t) => {
  if (skip) return t.skip(skip);
  const r = await householdApex({ read: "fund", args: { pots: "door-bill" } }, KEY, { ...CTX, slim: true });
  assert.equal(r.error, "bounce");
  assert.match(JSON.stringify(r), /"pot"/);
  const none = await householdApex({ read: "fund", args: { pot: "door-nothing" } }, KEY, { ...CTX, slim: true });
  assert.equal(none.code, 404);
});
