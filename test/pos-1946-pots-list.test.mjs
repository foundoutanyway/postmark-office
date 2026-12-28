// pos-1946-pots-list.test.mjs — POS-1946 with POS-789's third point: one bare fund read names every pot and how far each is from
// its goal IN THE GOAL'S OWN PERIOD; one pot by name carries its givers, stakers, staking terms and money moment; the quest board
// names each pot and how funded it is, and carries none of that detail.
//
// THE DEFECT (the agent benchmark's checks, 27 December 2026): each pot rode the fund list whole, so one pot nearly filled the page
// and a bare read answered one pot of four; the quest board carried the same pots and answered 1 quest of 13; and the lifetime
// `received_usd` sat beside a monthly `target_usd_per_epoch` as if it were progress.
//
// Every figure the tests compare against is summed HERE, from the fixture's complete dated receipts, never from the read under
// test or its capped gift list. All data is invented.
//
// THE FLIPS: make funding.mjs § potPeriodOf count every receipt (drop the month test) and the period tests go red; give the fund
// list the whole pot entry back (fundReadOf's `pots: list.map(potSummaryOf)`) and the one-page and no-address tests go red.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/pos-1946-pots-list.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { potPeriodOf } from "../src/funding.mjs";
import { potBoardOf } from "../src/queries.mjs";
import { fundReadOf, questsPage } from "../src/household-stamps.mjs";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";
import { emptyTown, put } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";

const TODAY = "2026-12-28";
const receipt = (date, usd, i, payer = "sample-giver") => ({ rail: "stripe", usd, date, receipt: `cs_${date}_${i}`, payer });
// the period's sum, computed by the test from the receipts it wrote: never by the read
const monthSum = (receipts, month) => receipts.filter((r) => r.date.startsWith(month)).reduce((n, r) => n + r.usd, 0);
const allSum = (receipts) => receipts.reduce((n, r) => n + r.usd, 0);

// ── the period, pure ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test("a monthly pot's period is the town month: the receipts dated in it, and none from the day before it began", () => {
  const rs = [receipt("2026-11-30", 40, 1), receipt("2026-12-01", 98, 2), receipt("2026-12-28", 50, 3), receipt("2027-01-01", 7, 4)];
  const p = potPeriodOf({ target_usd_per_epoch: 150, epoch_cadence: "monthly" }, rs, TODAY);
  assert.equal(p.epoch, "2026-12");
  assert.equal(p.received_usd, 148, "the first and the last day of the month count; the day either side does not");
  assert.equal(p.receipts, 2);
  assert.equal(p.short_usd, 2);
  assert.equal(p.funded_fraction, 148 / 150);
  // the first day of a month starts a new period: last month's money is not this month's
  const first = potPeriodOf({ target_usd_per_epoch: 150, epoch_cadence: "monthly" }, rs, "2027-01-01");
  assert.deepEqual([first.epoch, first.received_usd, first.short_usd], ["2027-01", 7, 143]);
});

test("a goal met or passed is short of nothing, and its fraction stops at 1", () => {
  const p = potPeriodOf({ target_usd_per_epoch: 100, epoch_cadence: "monthly" }, [receipt("2026-12-03", 60, 1), receipt("2026-12-04", 70, 2)], TODAY);
  assert.deepEqual([p.received_usd, p.short_usd, p.funded_fraction], [130, 0, 1]);
});

test("a targetless pot counts its period's dollars and claims no shortfall", () => {
  const p = potPeriodOf({ target_usd_per_epoch: null, epoch_cadence: "monthly", close: "elastic" }, [receipt("2026-12-02", 5, 1), receipt("2026-11-02", 9, 2)], TODAY);
  assert.deepEqual([p.goal_usd, p.received_usd, p.short_usd, p.funded_fraction], [null, 5, null, null]);
  assert.match(p.note, /posts no goal/);
});

test("a one-time pot's period is its whole need: every receipt it has taken", () => {
  const rs = [receipt("2026-10-20", 100, 1), receipt("2026-11-05", 25, 2), receipt("2026-12-01", 50, 3)];
  const p = potPeriodOf({ target_usd_per_epoch: 859, epoch_cadence: "once" }, rs, TODAY);
  assert.deepEqual([p.epoch, p.received_usd, p.short_usd], [null, 175, 684]);
});

test("a cadence the read does not count by is said, never guessed", () => {
  const p = potPeriodOf({ target_usd_per_epoch: 10, epoch_cadence: "weekly" }, [receipt("2026-12-27", 10, 1)], TODAY);
  assert.deepEqual([p.received_usd, p.short_usd, p.funded_fraction], [null, null, null]);
  assert.match(p.note, /"weekly"/);
});

// ── the board: full receipts, before any list is cut ────────────────────────────────────────────────────────────────────────
const potFile = (id, over = {}) => ({ pot: id, title: `The ${id}`, status: "open", beneficiary: "sample-keeper", target_usd_per_epoch: 150,
  epoch_cadence: "monthly", received_usd: 999, close: "epoch", first_close: "2026-09-30", ...over });
const stakers = (n) => Array.from({ length: n }, (_, i) => ({ handle: `sample-staker-${i}`, staked: n - i }));
const rowsOf = (pots) => ({
  pots: pots.map(({ file, receipts, roll = [], staking = [] }) => ({ id: file.pot, json: JSON.stringify(file), roll, receipts,
    staked: staking.reduce((n, s) => n + s.staked, 0), stakers: staking })),
  invalid: [],
});

// Four pots, as the town's are shaped (a monthly bill, a second monthly bill, a targetless box, a one-time need), each heavy with the
// detail that used to fill the page: 30 receipts and 40 stakers apiece.
const many = (month, n, usd) => Array.from({ length: n }, (_, i) => receipt(`${month}-${String((i % 28) + 1).padStart(2, "0")}`, usd, i));
const BILL = { file: potFile("sample-bill"), receipts: [...many("2026-10", 20, 10), ...many("2026-12", 10, 5)], staking: stakers(40) };
const PLAN = { file: potFile("sample-plan", { target_usd_per_epoch: 200 }), receipts: [...many("2026-11", 25, 2), ...many("2026-12", 5, 30)], staking: stakers(40) };
const BOX = { file: potFile("sample-box", { target_usd_per_epoch: null, close: "elastic", min_close_usd: 5 }), receipts: many("2026-12", 30, 1), staking: stakers(40) };
const HOME = { file: potFile("sample-home", { target_usd_per_epoch: 859, epoch_cadence: "once", first_close: null }), receipts: many("2026-11", 30, 3), staking: stakers(40) };
const FOUR = [BILL, PLAN, BOX, HOME];

test("the board's period sums the COMPLETE receipts, though it lists only the newest 20", () => {
  const board = potBoardOf(rowsOf(FOUR), [], { today: TODAY });
  const bill = board.list.find((p) => p.id === "sample-bill");
  assert.equal(bill.receipts.list.length, 20, "the gift list is capped");
  assert.equal(bill.period.received_usd, monthSum(BILL.receipts, "2026-12"), "the period is not");
  const home = board.list.find((p) => p.id === "sample-home");
  assert.equal(home.period.received_usd, allSum(HOME.receipts), "a one-time pot counts every receipt, past the cap too");
});

test("funding.dollars_open keeps its meaning: the dollars no close has settled, whatever their month", () => {
  const roll = BILL.receipts.slice(0, 15).map((r) => ({ patron: r.payer, usd: r.usd, date: r.date, receipt: r.receipt, holo: 0 }));
  const [bill] = potBoardOf(rowsOf([{ ...BILL, roll }]), [], { today: TODAY }).list;
  const unsettled = allSum(BILL.receipts.slice(15));
  assert.equal(bill.funding.dollars_open, unsettled, "five October dollars no close settled, and December's");
  assert.equal(bill.funding.funded_fraction, Math.min(1, unsettled / 150));
  assert.notEqual(bill.funding.dollars_open, bill.period.received_usd, "and it is not the period, which this fixture tells apart");
  assert.equal(bill.received_usd, 999, "the file's lifetime figure is carried as the file says it, unrelabelled");
});

test("the furthest pot from its goal follows the period, not the lifetime total", () => {
  // Summed by lifetime against the goal, sample-bill ($250 in all) would look past its $150 goal and sample-plan ($200) at it. In
  // December the bill has $50 of $150 and the plan $150 of $200: the bill is furthest, by $100 to $50. Two monthly bills only, so the
  // one-time need's larger shortfall does not decide it.
  const list = potBoardOf(rowsOf([BILL, PLAN]), [], { today: TODAY }).list;
  const byLifetime = [...list].sort((a, b) => (b.target_usd_per_epoch - allSum(FOUR.find((x) => x.file.pot === b.id).receipts))
    - (a.target_usd_per_epoch - allSum(FOUR.find((x) => x.file.pot === a.id).receipts)))[0].id;
  const page = fundReadOf(list, { page: {} });
  const furthest = page.pots.filter((p) => p.status === "open" && p.period.short_usd != null).sort((a, b) => b.period.short_usd - a.period.short_usd)[0];
  assert.equal(furthest.pot, "sample-bill");
  assert.equal(furthest.period.short_usd, 150 - monthSum(BILL.receipts, "2026-12"));
  assert.notEqual(byLifetime, furthest.pot, "the lifetime comparison would have chosen the other pot");
});

// ── the fund read: every pot on one page; one pot by name ───────────────────────────────────────────────────────────────────
test("one bare fund read names every pot, its goal and this period's dollars, on one page and complete", () => {
  const list = potBoardOf(rowsOf(FOUR), [], { today: TODAY }).list;
  const page = fundReadOf(list, { page: {} });
  assert.ok(textBytes(page) <= PAGE_BYTES, `${textBytes(page)} bytes`);
  assert.deepEqual([page.total, page.shown, page.complete], [4, 4, true]);
  for (const src of FOUR) {
    const row = page.pots.find((p) => p.pot === src.file.pot);
    assert.ok(row, `${src.file.pot} is on the page`);
    assert.equal(row.status, "open");
    assert.equal(row.period.goal_usd, src.file.target_usd_per_epoch ?? null);
    const want = src.file.epoch_cadence === "once" ? allSum(src.receipts) : monthSum(src.receipts, "2026-12");
    assert.equal(row.period.received_usd, want, `${src.file.pot}: this period's dollars`);
    assert.equal(row.lifetime_received_usd, allSum(src.receipts), `${src.file.pot}: the lifetime total, named as one`);
    assert.equal(row.escrow, src.staking.reduce((n, s) => n + s.staked, 0));
    assert.equal(row.stakers_total, 40);
    assert.equal(row.read, `household { read: "fund", args: { pot: "${src.file.pot}" } }`);
  }
  assert.equal(page.pots.find((p) => p.pot === "sample-box").close, "elastic", "the close word rides the list");
  assert.equal(page.pots.find((p) => p.pot === "sample-box").min_close_usd, 5);
  assert.equal(page.pots.find((p) => p.pot === "sample-bill").first_close, "2026-09-30");
});

test("the list carries no address, no gifts and no stakers: those are one named pot's", () => {
  const page = fundReadOf(potBoardOf(rowsOf(FOUR), [], { today: TODAY }).list, { page: {} });
  const text = JSON.stringify(page.pots);
  assert.equal(/0x[0-9a-fA-F]{40}/.test(text), false, "no address beside the list");
  for (const k of ["money_moment", "gifts", "stakers", "stakeable"]) assert.equal(page.pots.some((p) => k in p), false, `no ${k} in the list`);
});

test("one pot by name answers its gifts, its stakers, its staking terms and, while open, its money moment", () => {
  const list = potBoardOf(rowsOf(FOUR), [], { today: TODAY }).list;
  const { pot } = fundReadOf(list, { pot: "sample-bill" });
  assert.equal(pot.pot, "sample-bill");
  assert.deepEqual([pot.gifts.total, pot.gifts.shown], [30, 20]);
  assert.equal(pot.stakers.length, 20);
  assert.equal(pot.stakers_total, 40);
  assert.ok(pot.stakeable.published_close, "the staking terms");
  assert.ok(pot.money_moment, "an open pot's money moment");
  assert.equal(pot.period.received_usd, monthSum(BILL.receipts, "2026-12"), "and the same period the list shows");
  // a pot that is not open: named, it still carries no address
  const closedList = potBoardOf(rowsOf([{ ...BILL, file: potFile("sample-bill", { status: "closed" }) }]), [], { today: TODAY }).list;
  const closed = fundReadOf(closedList, { pot: "sample-bill" }).pot;
  assert.equal(closed.money_moment, null);
  assert.equal(/0x[0-9a-fA-F]{40}/.test(JSON.stringify(closed)), false);
});

test("a pot the town does not have is refused by name, with the ones it does", () => {
  const r = fundReadOf(potBoardOf(rowsOf(FOUR), [], { today: TODAY }).list, { pot: "sample-nothing" });
  assert.equal(r.error, "bounce");
  assert.equal(r.code, 404);
  assert.deepEqual(r.pots, ["sample-bill", "sample-plan", "sample-box", "sample-home"]);
});

// ── the quest board: each pot by name and how funded; none of its detail ───────────────────────────────────────────────────
test("the paged quest board names each pot and its period's fraction, and the pots' detail costs it nothing", () => {
  // invented quests small enough that thirteen of them and four pots fit one page: what this holds is that the pots' detail adds nothing
  const quest = (i) => ({ id: `sample-quest-${i}`, title: `The ${i}th quest`, source: "x".repeat(300), progress: 0, measured: true });
  const board = (pots) => ({ handle: "sample-resident", quests: Array.from({ length: 13 }, (_, i) => quest(i)), pots: potBoardOf(rowsOf(pots), [], { today: TODAY }) });
  const heavy = questsPage(board(FOUR), {});
  // ten times the detail and the same period: 200 more receipts from another year on each monthly pot, 400 stakers on every pot
  const heavier = questsPage(board(FOUR.map((p) => ({ ...p, staking: stakers(400),
    receipts: p.file.epoch_cadence === "monthly" ? [...many("2025-03", 200, 9), ...p.receipts] : p.receipts }))), {});
  assert.deepEqual([heavy.quests.length, heavy.pots.list.length], [13, 4], "13 quests and 4 pots, one page");
  assert.equal(textBytes(heavier), textBytes(heavy), "byte for byte: the board carries none of the pots' detail, however much there is");
  const bill = heavy.pots.list.find((p) => p.id === "sample-bill");
  assert.deepEqual(Object.keys(bill), ["id", "title", "status", "epoch", "funded_fraction", "read"]);
  assert.equal(bill.funded_fraction, monthSum(BILL.receipts, "2026-12") / 150);
  assert.equal(heavy.pots.list.find((p) => p.id === "sample-box").funded_fraction, null, "a pot with no goal has no fraction");
  assert.equal(/0x[0-9a-fA-F]{40}|"patrons"|"receipts"|"stakers"/.test(JSON.stringify(heavy.pots)), false);
});

// ── the door: both shapes of the call, and the grammar ──────────────────────────────────────────────────────────────────────
// The day the door counts on is the town's (TOWN_TZ, America/New_York by default), so the fixture's receipts are dated in it.
const townToday = new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(new Date());
const MONTH = townToday.slice(0, 7);
const DOOR_RECEIPTS = [{ rail: "stripe", usd: 40, date: `${MONTH}-01`, receipt: "cs_door_1", payer: "outside:stripe" },
  { rail: "stripe", usd: 25, date: "2020-01-15", receipt: "cs_door_0", payer: "outside:stripe" }];
const KEY = { household: "hh:sample-house", handles: new Set(["sample-resident"]) };
let IX = null, restore = null, skip = false, householdApex;
before(async () => {
  const town = emptyTown();
  for (const id of ["door-bill", "door-box"])
    put(town, "pots", { id, json: JSON.stringify(potFile(id, id === "door-box" ? { target_usd_per_epoch: null, close: "elastic", min_close_usd: 5 } : {})) });
  for (const r of DOOR_RECEIPTS) put(town, "pot_receipts", { pot: "door-bill", ...r });
  IX = await indexStore(town, { db: "pos_1946_pots" });
  if (IX.store?.skip) { skip = IX.store.skip; return; }
  restore = await IX.useInProcess();
  ({ householdApex } = await import("../src/household-apex.mjs"));
});
after(async () => { await restore?.(); await IX?.stop(); });

test("the door: the bare read lists both pots with this month's dollars, and pot: names one, in the envelope and at the top level alike", async (t) => {
  if (skip) return t.skip(skip);
  const bare = await householdApex({ read: "fund" }, KEY, {});
  assert.deepEqual(bare.pots.map((p) => p.pot).sort(), ["door-bill", "door-box"]);
  const bill = bare.pots.find((p) => p.pot === "door-bill");
  assert.deepEqual([bill.period.epoch, bill.period.received_usd, bill.period.short_usd], [MONTH, 40, 110]);
  assert.equal(bill.lifetime_received_usd, 65);
  // the connector's shape (args envelope, the slim skin) and the REST query string's (top level) answer the same pot
  const viaArgs = await householdApex({ read: "fund", args: { pot: "door-bill" } }, KEY, { slim: true });
  const viaQuery = await householdApex({ read: "fund", pot: "door-bill" }, KEY, {});
  assert.equal(viaArgs.pot?.pot, "door-bill");
  assert.deepEqual(viaQuery, viaArgs);
});

test("the door's grammar takes pot: and still refuses a field it does not read, naming pot among the ones it does", async (t) => {
  if (skip) return t.skip(skip);
  const r = await householdApex({ read: "fund", args: { pots: "door-bill" } }, KEY, { slim: true });
  assert.equal(r.error, "bounce");
  assert.match(JSON.stringify(r), /"pot"/);
  const none = await householdApex({ read: "fund", args: { pot: "door-nothing" } }, KEY, { slim: true });
  assert.equal(none.code, 404);
});
