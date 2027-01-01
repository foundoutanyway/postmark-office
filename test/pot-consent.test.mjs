// pot-consent.test.mjs — the stake's choice at the Office door (POS-1305; CORE-307).
//
// THE LAW THIS ASSERTS, Darko's words (POS-1305's Rulings, 2026-12-17, in the terminal):
//   POS-1305/a: "I think for 4, the better shape is to, at stake, let a household decide whether they want to keep the
//     stamp in that pot month to month versus take it back at the month's close"
//   POS-1305/no-take-out-act: "we can't let the "take my stamps out" act exist as it can cause last minute pulls."
//   POS-1305/the-rest-of-the-shape: "Agreed on both." — (a) a household may change a staying stake to "comes back at the
//     next close", the stamp still counting in full for that close and nothing leaving mid-month; (b) a stake with no
//     choice made comes back at the close, as today; it starts at the first close after it is live.
// And Jetto's queue instruction on POS-1305 (2026-12-18): a once-only pot's stakes come back at its end, as now.
// And Rivet on CORE-307, from the independent review of postmark#5584: `pot-keep`'s `by:` is the lot's original staker,
// resolved, required in the authenticated key, never another resident of the same household.
//
// HOW: a scratch town whose tools are the OFFICE'S OWN PINNED COPIES (src/town-pins, the town's CORE-306 candidate), so
// the law under test is the law the office runs, and every act goes through the real door (household-stamps.mjs §
// potStakeViaOffice) and the real execs (pot-stake-exec.mjs, pot-keep-exec.mjs) in a subprocess under the real pen. The
// closes are the town's own deriveEpochClose rows, appended by the town's own appendSigned, and the books are judged by
// the town's own verifier. Every handle, pot and dollar here is invented. Every month is derived from today, never typed,
// so nothing here is a date bomb.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { makeTown, git } from "./helpers/month-close-town.mjs";
import { PIN_ROOT, importTownTool, townToolArgv } from "../src/town-tool.mjs";
import { potStakeViaOffice } from "../src/household-stamps.mjs";
import { choiceRow, judgeStakeChoice } from "../src/pot-stake-exec.mjs";
import { judgePotKeep } from "../src/pot-keep-exec.mjs";
import { foldFunding, foldPotLotIndex, parseLedgerText } from "../src/funding.mjs";
import { fundingRows } from "../src/town-index.mjs";
import * as indexStore from "../src/town-index-store.mjs";
import { estateRead } from "../src/household-stamps.mjs";
import { fixtureTown, putValues } from "./fixture.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import { townDay } from "../src/votes.mjs";
import { spawnSync } from "node:child_process";

const tmp = mkdtempSync(join(tmpdir(), "pot-consent-"));
after(() => { try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* litter */ } });
// the real pen, on the fixture: no push, the fixture's own lock, a fixture identity
Object.assign(process.env, { BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid", TOWN_LOCK: join(tmp, "town.lock") });
delete process.env.TOWN_PUSH;
delete process.env.STAMP_LINES;

// ── the calendar, derived from today ─────────────────────────────────────────
const TODAY = townDay();
const monthOf = (d) => d.slice(0, 7);
const nextMonth = (m) => { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };
const firstOf = (m) => `${m}-01`;
const E1 = monthOf(TODAY);                 // the month the stakes are made in
const E2 = nextMonth(E1);                  // the month after
const CLOSE1 = firstOf(E2);                // E1's close runs on the first of E2
const CLOSE2 = firstOf(nextMonth(E2));     // E2's close runs on the first of the month after

const POTS = {
  keep: { pot: "keep", subtype: "bounty", status: "open", beneficiary: "keeper", epoch_cadence: "monthly", received_usd: 0, close: "epoch", target_usd_per_epoch: 10, uncapped: false },
  home: { pot: "home", subtype: "bounty", status: "open", beneficiary: "keeper", epoch_cadence: "once", closes_at_fill: true, received_usd: 0, close: "epoch", target_usd_per_epoch: 10, uncapped: false },
};
const ident = ["-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid"];

/** A town on the office's pinned law, `from` its stake choice's first epoch (null: a dial without one). */
async function town({ from = E1 } = {}) {
  const t = await makeTown({ tmp, townSource: PIN_ROOT, provisional: null, pots: POTS,
    ledger: (M, { gift }) => [M.rulesLine("2026-06-12"), gift("ana", 20), gift("bo", 20), gift("cy", 20), gift("dee", 20)] });
  writeFileSync(join(t.dir, "ECONOMY-DIALS.json"), JSON.stringify({ law_side: {
    town_issuance: { treasury_handle: "the-town", once_purposes: [] },
    keeping: { sigma: 0.5, rho: 0.5, rho_constitutional_ceiling: 0.5, ...(from ? { stake_choices: { from_epoch: from } } : {}) } } }));
  git(t.dir, "add", "-A"); git(t.dir, ...ident, "commit", "-q", "--allow-empty", "-m", "the dial");
  process.env.STAMP_KEY = t.keyFile;
  return t;
}
const entriesOf = (t) => t.M.parseStampLedger(t.ledgerText());
const KEY = (...handles) => ({ household: `h-${handles.join("-")}`, handles: new Set(handles) });
const act = (t, args, key) => potStakeViaOffice(t.dir, args, key, { channel: null });
/** Lines the town writes by hand (a receipt, a forged row), signed and committed so the next act's clone is clean. */
function append(t, lines) { t.M.appendSigned(t.dir, lines, t.pem); git(t.dir, "add", "-A"); git(t.dir, ...ident, "commit", "-q", "-m", "by hand"); }
const receipt = (t, pot, from, usd, ref, date = TODAY) => append(t, [t.M.potReceiptLine({ date, pot, rail: "stripe", usd, from, ref })]);
/** The town's own close: its derivation, its rows, its signer. */
function close(t, pot, epoch, date) {
  // the households as the office's own close reads them (src/month-close.mjs § readTown), so the verifier's replay agrees
  const d = t.M.deriveEpochClose({ entries: entriesOf(t), households: t.M.householdKeys(t.dir), pot, potMeta: t.M.potFile(t.dir, pot), epoch, date, dial: t.M.keepingDial(t.dir) });
  assert.ok(d.ok, `the close derives: ${d.error}`);
  append(t, d.rows.map(t.M.keepingLine));
  return d;
}
const open = (t, pot, handle) => t.M.foldPotPositions(entriesOf(t)).get(`${pot}|${handle}`) ?? 0;
const balance = (t, handle) => t.M.foldBalances(entriesOf(t)).get(handle) ?? 0;
async function verify(t) {
  const { verifyStampLedger } = await importTownTool(t.dir, "stamp-verify.mjs");
  return verifyStampLedger(t.dir, { pubkeyPem: readFileSync(join(t.dir, "tools", "stamp-pubkey.pem"), "utf8") });
}

// ── 1 · the default comes back ───────────────────────────────────────────────

test("THE DEFAULT COMES BACK: a stake that says nothing writes the old row (no lot), is told so, and comes home whole at the next close", async () => {
  // LAW POS-1305/the-rest-of-the-shape (b): "a stake with no choice made comes back at the close, as today"
  const t = await town();
  const r = await act(t, { from: "ana", pot: "keep", stamps: 3 }, KEY("ana"));
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.applied, 3);
  assert.equal(r.choice?.keep, null, "the answer says no choice was made");
  assert.equal(r.choice.comes_back, "whole, at the next close", "and what that means: it comes back");
  assert.equal(r.lot, undefined, "a stake that chose nothing has no lot");
  const row = entriesOf(t).at(-1).canonical;
  assert.doesNotMatch(row, /keep:|lot:/, "the row is the old shape, byte for byte");
  receipt(t, "keep", "dee", 10, "r-1");
  const d = close(t, "keep", E1, CLOSE1);
  assert.equal(d.report.choiceLaw, true, "the close runs under the choice law (control: it is the law the default is judged by)");
  assert.equal(d.report.returned, 3, "LAW (b): the stake that chose nothing came home");
  assert.equal(open(t, "keep", "ana"), 0, "and nothing of it stays in the pot");
});

// ── 2 · a stake that stays ───────────────────────────────────────────────────

test("A STAKE THAT STAYS: keep \"stay\" signs a lot, the close leaves it in the pot, and it sizes the next month's close against that month's own dollars", async () => {
  // LAW POS-1305/a: "at stake, let a household decide whether they want to keep the stamp in that pot month to month"
  const t = await town();
  const stay = await act(t, { from: "ana", pot: "keep", stamps: 4, keep: "stay" }, KEY("ana"));
  assert.equal(stay.error, undefined, JSON.stringify(stay));
  assert.equal(stay.keep, "stay");
  assert.match(stay.lot, /^[a-z0-9][a-z0-9-]{0,63}$/, "the actual signed lot comes back on the receipt");
  assert.equal(stay.choice.lot, stay.lot);
  assert.match(stay.choice.to_change, new RegExp(`lot: "${stay.lot}", keep: "back"`), "and how to change it, with its own lot");
  assert.ok(entriesOf(t).at(-1).canonical.endsWith(` · keep: stay · lot: ${stay.lot}`), "the signed row carries the choice and the lot");
  // a second, separate stake is a separate lot: intentional stakes stay distinct
  const second = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "stay" }, KEY("ana"));
  assert.notEqual(second.lot, stay.lot, "two stakes, two lots");

  receipt(t, "keep", "dee", 10, "r-1");
  const c1 = close(t, "keep", E1, CLOSE1);
  assert.equal(c1.report.stakesOpen, 5, "every open stake sized the close, staying ones included");
  assert.equal(c1.report.returned, 0, "LAW (a): a staying stake does not come home at the close");
  assert.equal(c1.report.staying, 5);
  assert.equal(open(t, "keep", "ana"), 5, "the stamps are still in the pot");
  // a retained lot sizes later FRESH receipts: E2's close sees the mass, against E2's own dollar only
  receipt(t, "keep", "dee", 10, "r-2");
  const c2 = close(t, "keep", E2, CLOSE2);
  assert.equal(c2.report.stakesOpen, 5, "the staying mass sizes the next close");
  assert.equal(c2.report.receipts, 1, "against that close's own unsettled receipt only: a dollar mints once, ever");
});

// ── 3 · changed to come back, counting in full ───────────────────────────────

test("CHANGED TO COME BACK, COUNTED IN FULL: the change moves nothing now, and the next close sizes it in full and brings it home once", async () => {
  // LAW POS-1305/the-rest-of-the-shape (a): a staying stake changed to come back at the next close "still counts in full for that close"
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 6, keep: "stay" }, KEY("ana"));
  const before = { liquid: balance(t, "ana"), open: open(t, "keep", "ana") };
  const ch = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana"));
  assert.equal(ch.error, undefined, JSON.stringify(ch));
  assert.deepEqual({ lot: ch.change.lot, staker: ch.change.staker, was: ch.change.was, now: ch.change.now, moves_now: ch.change.moves_now },
    { lot: s.lot, staker: "ana", was: "stay", now: "back", moves_now: 0 });
  assert.ok(ch.commit, "the change really landed");
  assert.match(entriesOf(t).at(-1).canonical, new RegExp(`· pot-keep · pot:keep · lot: ${s.lot} · by: ana · keep: back · via: \\S+$`));
  assert.deepEqual({ liquid: balance(t, "ana"), open: open(t, "keep", "ana") }, before, "nothing left the pot, nothing reached the balance");

  receipt(t, "keep", "dee", 10, "r-1");
  const c = close(t, "keep", E1, CLOSE1);
  assert.equal(c.report.stakesOpen, 6, "it counted in full");
  assert.equal(c.report.fundingMintSized, 6, "a fully funded month: the whole mass, changed lot included, sizes the givers' mint");
  assert.equal(c.report.returned, 6, "and it came home whole");
  const back = c.rows.filter((r) => r.kind === "pot-return");
  assert.deepEqual(back.map((r) => [r.handle, r.n, r.lot]), [["ana", 6, s.lot]], "once, naming its lot");
  assert.equal(open(t, "keep", "ana"), 0);
  // a closed lot cannot be changed again
  const late = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana"));
  assert.equal(late.code, 409, JSON.stringify(late));
  assert.match(late.defect, /already come home/);
});

// ── 4 · no take-out act ──────────────────────────────────────────────────────

test("NO TAKE-OUT ACT: the hand unstake writes nothing, the door has no way to move stamps out, and a hand-written unstake fails the books", async () => {
  // LAW POS-1305/no-take-out-act: "we can't let the "take my stamps out" act exist as it can cause last minute pulls."
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  const ledger = t.ledgerText();
  // the town's founder hand, run as the office runs town tools (its pinned copy)
  const r = spawnSync(process.execPath, townToolArgv(t.dir, "epoch-close.mjs",
    ["--unstake", "--pot", "keep", "--handle", "ana", "--n", "1", "--date", TODAY, "--key", t.keyFile]), { cwd: t.dir, encoding: "utf8" });
  assert.notEqual(r.status, 0, "the hand unstake refuses");
  assert.match(`${r.stdout}${r.stderr}`, /--unstake is retired/);
  assert.equal(t.ledgerText(), ledger, "and writes nothing");
  // the door: naming stamps with a lot is refused, and so is any change but back; nothing is written
  const pull = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back", stamps: 2 }, KEY("ana"));
  assert.equal(pull.code, 422, JSON.stringify(pull));
  assert.match(pull.defect, /moves no stamps/);
  const flip = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "stay" }, KEY("ana"));
  assert.equal(flip.code, 422, JSON.stringify(flip));
  assert.equal(t.ledgerText(), ledger, "the door wrote nothing either");
  // a take-out row written by hand anyway, dated in the choice law's period, fails the town's own books
  const green = await verify(t);
  assert.equal(green.ok, true, `control: the books are green before the forged row: ${green.problems?.[0]}`);
  append(t, [t.M.potUnstakeLine({ date: TODAY, pot: "keep", handle: "ana", n: 1, via: "hand" })]);
  const red = await verify(t);
  assert.equal(red.ok, false);
  assert.ok(red.problems.some((p) => /a pot stake leaves only at a close/.test(p)), red.problems.join(" | "));
});

// ── 5 · a once-only pot's end ────────────────────────────────────────────────

test("A ONCE-ONLY POT'S END: its one close brings every stake home, a staying one included", async () => {
  // LAW (Jetto's queue instruction on POS-1305): "A once-only pot (the meeps' home) has no next month, so its stakes come back at its end, as now."
  const t = await town();
  await act(t, { from: "ana", pot: "home", stamps: 3, keep: "stay" }, KEY("ana"));
  await act(t, { from: "bo", pot: "home", stamps: 2 }, KEY("bo"));
  receipt(t, "home", "dee", 10, "r-1");
  const c = close(t, "home", E1, CLOSE1);
  assert.equal(c.report.finalClose, true, "the town reads the pot as once-only");
  assert.equal(c.report.returned, 5, "every stake came home, the staying one too");
  assert.equal(c.report.staying, 0);
  assert.equal(open(t, "home", "ana") + open(t, "home", "bo"), 0);
  // control: the same staying stake on the MONTHLY pot stays (the once-only rule is what brought it home)
  await act(t, { from: "ana", pot: "keep", stamps: 3, keep: "stay" }, KEY("ana"));
  receipt(t, "keep", "dee", 10, "r-2");
  assert.equal(close(t, "keep", E1, CLOSE1).report.staying, 3);
});

// ── 6 · the authenticated door refuses a stranger's change ───────────────────

test("A STRANGER'S CHANGE IS REFUSED, AND SO IS A HOUSEMATE'S: the row's `by:` is the lot's own staker, required in the key, never substituted", async () => {
  // LAW (Rivet on CORE-307, from the independent review of postmark#5584): "requires `pot-keep`'s `by:` to equal the lot's
  // original staker handle. Resolve that handle, require it in the authenticated household key's handles, and pass it to
  // `potKeepLine`; do not substitute another resident of the same household."
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  const ledger = t.ledgerText();
  // another household entirely
  const stranger = await act(t, { from: "cy", pot: "keep", lot: s.lot, keep: "back" }, KEY("cy"));
  assert.equal(stranger.code, 403, JSON.stringify(stranger));
  assert.match(stranger.defect, /is ana's stake, and your key does not act for ana/);
  // a housemate's key: bo lives with ana, and his key does not act for her
  const housemate = await act(t, { from: "bo", pot: "keep", lot: s.lot, keep: "back" }, { household: "h-ana-bo", handles: new Set(["bo"]) });
  assert.equal(housemate.code, 403, JSON.stringify(housemate));
  // the household's key holds both, and names bo: still refused, never written as bo and never quietly as ana
  const sub = await act(t, { from: "bo", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana", "bo"));
  assert.equal(sub.code, 403, JSON.stringify(sub));
  assert.match(sub.defect, /was staked by ana, not bo/);
  // and the preview refuses alike (one judgment)
  const pv = await act(t, { from: "bo", pot: "keep", lot: s.lot, keep: "back", preview: true }, KEY("ana", "bo"));
  assert.equal(pv.code, 403, JSON.stringify(pv));
  assert.equal(t.ledgerText(), ledger, "none of the refusals wrote a line");
  // control: the same household key naming the staker lands, and the row says ana
  const own = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana", "bo"));
  assert.equal(own.error, undefined, JSON.stringify(own));
  assert.match(entriesOf(t).at(-1).canonical, / · by: ana · keep: back · /);
  // the judgment itself, directly: a lot the key does not hold is refused whoever `from` says
  const lots = t.M.foldPotLotIndex(entriesOf(t));
  assert.equal(judgePotKeep({ lots, pots: [{ id: "keep" }], pot: "keep", lot: s.lot, from: undefined, handles: ["bo"] }).error.code, 403);
});

// ── 7 · the books balance at a close with stakes staying ─────────────────────

test("THE BOOKS BALANCE: a close that leaves stakes staying passes the town's verifier, and stamps are conserved", async () => {
  // LAW (Jetto's queue instruction on POS-1305): "The close's books balance with stakes staying."
  const t = await town();
  const total = () => { const b = t.M.foldBalances(entriesOf(t)); return ["ana", "bo", "cy", "dee", "keeper"].reduce((a, h) => a + (b.get(h) ?? 0), 0); };
  await act(t, { from: "ana", pot: "keep", stamps: 4, keep: "stay" }, KEY("ana"));
  const back = await act(t, { from: "bo", pot: "keep", stamps: 3, keep: "back" }, KEY("bo"));
  await act(t, { from: "cy", pot: "keep", stamps: 2 }, KEY("cy"));
  const s2 = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "stay" }, KEY("ana"));
  await act(t, { from: "ana", pot: "keep", lot: s2.lot, keep: "back" }, KEY("ana"));
  receipt(t, "keep", "dee", 10, "r-1");
  const liquidBefore = total();
  const c = close(t, "keep", E1, CLOSE1);
  assert.equal(c.report.stakesOpen, 10, "4 + 3 + 2 + 1 sized the close");
  assert.equal(c.report.returned, 6, "bo's back lot 3, cy's no-choice 2, ana's changed lot 1");
  assert.equal(c.report.staying, 4, "ana's first lot stays");
  assert.equal(back.keep, "back");
  const v = await verify(t);
  assert.equal(v.ok, true, `the town's verifier replays the close: ${v.problems?.join(" | ")}`);
  // conservation: what came home plus the holo minted is exactly what the liquid books rose by, and the pot holds the rest
  const holo = c.rows.filter((r) => r.kind === "holo").reduce((a, r) => a + r.n, 0);
  assert.equal(total() - liquidBefore, c.report.returned + holo, "liquid rose by the returns and the holo, nothing more");
  const pot = t.M.foldBalances(entriesOf(t)).get("stake:pot/keep") ?? 0;
  assert.equal(pot, 4, "the pot's escrow is the staying lot, exactly");
  // the office's own read of the same ledger agrees with the town's (the store's pot_escrow / pot_stakers rows)
  const f = foldFunding(parseLedgerText(t.ledgerText()));
  assert.deepEqual(f.invalid, [], "the office reads every new row: none surfaced invalid");
  assert.equal(f.potEscrow.get("keep"), 4);
  assert.deepEqual([...f.potEscrowByHandle].map(([h, m]) => [h, m.get("keep")]), [["ana", 4]]);
});

// ── the projection: signed rows, store and door agree ────────────────────────

test("THE PER-LOT PROJECTION: the signed lots, the office's fold, the store's town_pot_lots and the household's books are one answer", async (t0) => {
  // the brief's acceptance: "signed/store/public projections agree" — the derived per-lot projection (107_pot_choices.sql)
  // beside the aggregates, canonically rebuilt from the signed rows, never authoritative
  const t = await town();
  const s1 = await act(t, { from: "ana", pot: "keep", stamps: 4, keep: "stay" }, KEY("ana"));
  const s2 = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  await act(t, { from: "ana", pot: "keep", lot: s2.lot, keep: "back" }, KEY("ana"));
  const b = await act(t, { from: "bo", pot: "keep", stamps: 3, keep: "back" }, KEY("bo"));
  await act(t, { from: "cy", pot: "keep", stamps: 1 }, KEY("cy"));
  const entries = entriesOf(t);
  const open = (m) => [...m.values()].filter((l) => l.n > 0).map(({ pot, lot, handle, n, keep, changed }) => ({ pot, lot, handle, n, keep, changed }))
    .sort((x, y) => (x.lot < y.lot ? -1 : 1));
  // signed: the town's own fold (the pinned copy) and the office's restatement of it are equal
  const signed = open(t.M.foldPotLotIndex(entries));
  assert.deepEqual(open(foldPotLotIndex(entries)), signed, "the office's lot fold is the town's, lot for lot");
  assert.deepEqual(signed.map((l) => [l.lot, l.handle, l.n, l.keep, l.changed]).sort(),
    [[s1.lot, "ana", 4, "stay", false], [s2.lot, "ana", 2, "back", true], [b.lot, "bo", 3, "back", false]].sort(),
    "control: three open lots, one changed; cy's stake chose nothing and has no lot");
  // the ingest's rows, written into a real store as the ingest writes them
  const funding = await fundingRows(t.dir, { log: { log() {}, warn() {} } });
  assert.equal(funding.pot_lots.length, 3);
  const s = await startStore({ db: "pot_consent_lots" });
  if (s.skip) return t0.skip(s.skip);
  try {
    const db = fixtureTown();
    for (const [name, rows] of Object.entries(funding)) { db[name] = []; for (const r of rows) putValues(db, name, r); }
    const w = await s.connect("law_ingester");
    try { await seedTownIndex(w, db); } finally { await w.end(); }
    const api = await s.connect("office_api");
    try {
      const stored = await indexStore.potLots(api, ["ana", "bo", "cy"]);
      const flat = [...stored].flatMap(([handle, ls]) => ls.map((l) => ({ pot: l.pot, lot: l.lot, handle, n: l.staked, keep: l.keep, changed: l.changed })))
        .sort((x, y) => (x.lot < y.lot ? -1 : 1));
      assert.deepEqual(flat, signed, "the store holds exactly the signed lots");
      assert.equal(stored.has("cy"), false, "a stake that chose nothing is no lot");
      // the household's own books carry the lots beside the aggregate, which still counts everything
      const books = await estateRead(KEY("ana", "bo", "cy"), { ix: indexStore.storeIndex(api, t.dir) });
      const ana = books.residents.find((r) => r.handle === "ana").escrow.by_pot.find((p) => p.pot === "keep");
      assert.equal(ana.staked, 6);
      assert.deepEqual(ana.lots.map((l) => l.lot).sort(), [s1.lot, s2.lot].sort());
      const cy = books.residents.find((r) => r.handle === "cy").escrow.by_pot.find((p) => p.pot === "keep");
      assert.deepEqual(cy, { pot: "keep", staked: 1 }, "no lots key where there are none: the old shape, unchanged");
    } finally { await api.end(); }
  } finally { await s.stop?.(); }
  // a store without 107 answers null, never an empty map that would read as "no lots"
  assert.equal(await indexStore.potLots({ query: async () => ({ rows: [{ present: false }] }) }, ["ana"]), null);
});

test("THE REAL INGEST WRITES THE LOTS: seed and then a delta through world2/tools/town-index-ingest.mjs leave town_pot_lots equal to the signed lots", async (t0) => {
  // The review of #1535, F4: the projection arm above seeds through the test helper; this drives the ingest's own writer (its
  // potLotsIn gate, the seed's table loop and the delta's diffTable over pot_lots) with lots present.
  const { ingest } = await import("../world2/tools/town-index-ingest.mjs");
  const t = await town();
  const s1 = await act(t, { from: "ana", pot: "keep", stamps: 3, keep: "stay" }, KEY("ana"));
  await act(t, { from: "bo", pot: "keep", stamps: 1 }, KEY("bo"));
  const signed = () => [...t.M.foldPotLotIndex(entriesOf(t)).values()].filter((l) => l.n > 0)
    .map((l) => [l.pot, l.lot, l.handle, l.n, l.keep, l.changed]).sort();
  const s = await startStore({ db: "pot_consent_ingest" });
  if (s.skip) return t0.skip(s.skip);
  const c = await s.connect("law_ingester");
  try {
    const stored = async () => (await c.query("SELECT pot, lot, handle, staked, keep, changed FROM town_pot_lots"))
      .rows.map((r) => [r.pot, r.lot, r.handle, r.staked, r.keep, r.changed]).sort();
    await ingest(c, { townRepo: t.dir, sha: git(t.dir, "rev-parse", "HEAD").trim(), seed: true });
    assert.deepEqual(await stored(), signed(), "the seed wrote every open lot");
    assert.equal((await stored()).length, 1, "control: one lot (bo's stake chose nothing)");
    // a change and a new staying stake, then a delta: the lot table moves with the ledger
    await act(t, { from: "ana", pot: "keep", lot: s1.lot, keep: "back" }, KEY("ana"));
    const s2 = await act(t, { from: "cy", pot: "keep", stamps: 2, keep: "stay" }, KEY("cy"));
    await ingest(c, { townRepo: t.dir, sha: git(t.dir, "rev-parse", "HEAD").trim() });
    assert.deepEqual(await stored(), signed(), "the delta rewrote the lots to the ledger's");
    assert.deepEqual((await stored()).map((r) => [r[1], r[4], r[5]]).sort(), [[s1.lot, "back", true], [s2.lot, "stay", false]].sort());
  } finally { await c.end(); await s.stop?.(); }
});

// ── a retirement is the town's act, never the monthly close's (CORE-307/b and /c; CORE-306) ─────────

// What the plan says of staying stamps in a pot whose file is not open. Until 28 December 2026 this asserted that the act "is not
// built"; the town at the Office's pin has it (tools/epoch-close.mjs --close --retire), so the note names it.
const WAITS = /4 staked stamp\(s\) in it chose to stay, and they go home only when the pot is retired at one of its closes \(the town's tools\/epoch-close\.mjs --close --retire, by the founder, while the pot's file says open\): nothing here returns or counts them/;

test("A CLOSED FILE IS NOT A RETIREMENT: the monthly close never stands in for the retire act; a pot no longer open is skipped, its staying stamps named with the act that sends them home, nothing returned or counted", async () => {
  // LAW CORE-307/b (Darko, 2026-12-18): "I think "retire" should be its own thing that causes this, rather than flaky logic on
  // sendings stamps on the last close. so stamps by default return on close, stamps that stay return on retire". CORE-307/c
  // (Darko, 18 December 2026): "retire happens at a close". The act is the town's own (CORE-306), and what it does at the
  // Office's doors is test/pot-retired.test.mjs's. This asserts that the monthly close does not approximate it.
  const { readTown, derivePlan, stayingIn } = await import("../src/month-close.mjs");
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 4, keep: "stay" }, KEY("ana"));
  await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "back" }, KEY("ana"));
  await act(t, { from: "bo", pot: "keep", stamps: 1 }, KEY("bo"));
  assert.equal(stayingIn(t.M, entriesOf(t), "keep"), 4, "only the staying lot waits; back and no-choice stamps are the close's");
  // the pot's file is set to closed (a founder's file act; it is not the retire act and claims to be none)
  const p = join(t.dir, "WHITE_PAGES", "pot-keep.json");
  writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status: "closed" }, null, 2) + "\n");
  git(t.dir, "add", "-A"); git(t.dir, ...ident, "commit", "-q", "-m", "keep closes");
  const plan = derivePlan({ engine: t.M, town: readTown(t.dir, t.M), month: E1, date: CLOSE1, attested: [] });
  const keep = plan.pots.find((x) => x.pot === "keep");
  assert.equal(keep.status, "skipped");
  assert.equal(keep.code, "not-open");
  assert.match(keep.reason, WAITS);
  assert.equal(keep.lines, undefined, "no row is planned for it: nothing returned, nothing counted");
  // and the REVIEWED-ORDER loop, the one every real monthly pot goes through, says the same (the review of #1535, F3)
  const ordered = derivePlan({ engine: t.M, town: readTown(t.dir, t.M), month: E1, date: CLOSE1, attested: [], order: ["keep"] })
    .pots.find((x) => x.pot === "keep");
  assert.equal(ordered.order, 1, "control: the pot went through the reviewed-order loop");
  assert.equal(ordered.status, "skipped");
  assert.equal(ordered.code, "not-open");
  assert.match(ordered.reason, WAITS);
  assert.equal(ordered.lines, undefined, "no row is planned for it there either");
  assert.equal(open(t, "keep", "ana"), 6, "and the ledger still holds every stamp it held");
  assert.ok(s.lot, "control: the staying stake was made");
  // and the note is true: the town refuses to retire it while its file says closed, and retires it once the file says open
  const retire = () => spawnSync(process.execPath, [join(t.dir, "tools", "epoch-close.mjs"), "--close", "--retire", "--pot", "keep", "--epoch", E1, "--date", CLOSE1, "--key", t.keyFile, "--repo", t.dir], { encoding: "utf8" });
  const shut = retire();
  assert.notEqual(shut.status, 0);
  assert.match(`${shut.stdout}${shut.stderr}`, /is closed, not open/);
  assert.equal(open(t, "keep", "ana"), 6, "nothing moved");
  writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status: "open" }, null, 2) + "\n");
  assert.equal(retire().status, 0);
  assert.equal(open(t, "keep", "ana"), 0, "the retirement sent every stake home, the staying one too");
  // control: a town whose pot holds no staying lot gives exactly the skip line it always gave, in both loops
  const t2 = await town();
  await act(t2, { from: "ana", pot: "keep", stamps: 2, keep: "back" }, KEY("ana"));
  await act(t2, { from: "bo", pot: "keep", stamps: 1 }, KEY("bo"));
  assert.equal(stayingIn(t2.M, entriesOf(t2), "keep"), 0);
  const p2 = join(t2.dir, "WHITE_PAGES", "pot-keep.json");
  writeFileSync(p2, JSON.stringify({ ...JSON.parse(readFileSync(p2, "utf8")), status: "closed" }, null, 2) + "\n");
  git(t2.dir, "add", "-A"); git(t2.dir, ...ident, "commit", "-q", "-m", "keep closes");
  for (const order of [undefined, ["keep"]]) {
    const again = derivePlan({ engine: t2.M, town: readTown(t2.dir, t2.M), month: E1, date: CLOSE1, attested: [], ...(order ? { order } : {}) })
      .pots.find((x) => x.pot === "keep");
    assert.equal(again.reason, "closed, not open", `order ${JSON.stringify(order ?? "default")}`);
  }
});

test("THE DOOR'S RETIRE SENTENCE names the present choice, \"set to stay\", on the real choice.says and change.says, and promises nothing for a lot changed to come back", async () => {
  // LAW CORE-307/b (Darko, 2026-12-18): "stamps that stay return on retire". The door's sentence names the present choice, as
  // World #527 at 678d9c61 does (Rivet's FIX on #1535 at ce8e6316). CORE-307/c (Darko, 18 December 2026): "retire happens at a
  // close". A lot already changed to come back keeps its promised close and full count (as Rivet reads CORE-307/c). This
  // asserts the wording only, never a retire outcome.
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  const ch = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana"));
  assert.equal(ch.error, undefined, JSON.stringify(ch));
  for (const [where, says] of [["choice.says", s.choice?.says], ["change.says", ch.change?.says]]) {
    assert.ok(typeof says === "string" && says.length > 0, `${where} is on the real answer`);
    assert.ok(says.includes("Retiring a pot is its own act, and it sends home the stakes set to stay in it."), `${where}: ${says}`);
    assert.equal(/that stayed/.test(says), false, `${where} must not promise retirement to a lot that formerly stayed: ${says}`);
  }
});

test("A STAYING STAKE ON A ONCE-ONLY POT is told its one close brings it home, at the preview and the receipt, and is offered no change; on a monthly pot it still stays", async () => {
  // LAW (Jetto's queue instruction on POS-1305): "A once-only pot (the meeps' home) has no next month, so its stakes come back
  // at its end, as now." The town's potTakesOnce; test 5 above. The choice is taken, never refused (the review of #1535, F2).
  const { ONCE_COMES_BACK } = await import("../src/household-stamps.mjs");
  const t = await town();
  const pv = await act(t, { from: "ana", pot: "home", stamps: 2, keep: "stay", preview: true }, KEY("ana"));
  const r = await act(t, { from: "ana", pot: "home", stamps: 2, keep: "stay" }, KEY("ana"));
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.keep, "stay", "the choice is taken on a once-only pot, not refused");
  for (const [where, c] of [["preview", pv.choice], ["receipt", r.choice]]) {
    assert.equal(c.comes_back, ONCE_COMES_BACK, `${where}: ${JSON.stringify(c)}`);
    assert.equal(/stays/.test(c.comes_back), false, `${where} must not say the stake stays`);
    assert.equal("to_change" in c, false, `${where} offers no change on a once-only pot`);
  }
  // control: the same stake on the monthly pot keeps today's wording, and its change
  const m = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  assert.match(m.choice.comes_back, /it stays in the pot from close to close/);
  assert.match(m.choice.to_change, new RegExp(`lot: "${m.lot}", keep: "back"`));
});

test("A CHANGE ON A POT THAT IS NOT OPEN still lands, and no preview, receipt, says or repeat refusal promises a close, a count or a retirement outcome; escrow is unchanged", async () => {
  // Rivet's ruling on the review of #1535, F1: "The change ruling adds no pot-status condition. Preserve the one-way change,
  // but on a pot that is not open let no preview, receipt, explanation or repeat-refusal wording promise a close, counting or
  // retirement outcome. Regress real answers and unchanged escrow, with the open-pot control."
  const { CHANGE_NOT_OPEN_SAYS, CHANGE_NOT_OPEN_PREVIEW_SAYS, STAKE_CHOICE_SAYS } = await import("../src/household-stamps.mjs");
  const promises = /next close|count|retir|sends home|comes? home/i;
  const t = await town();
  const a = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  const b = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "stay" }, KEY("ana"));
  // control: on the open pot, today's wording, at the preview and the act alike; the change and its repeat refusal both
  // name the next close
  const okPv = await act(t, { from: "ana", pot: "keep", lot: a.lot, keep: "back", preview: true }, KEY("ana"));
  const ok = await act(t, { from: "ana", pot: "keep", lot: a.lot, keep: "back" }, KEY("ana"));
  for (const c of [okPv.change, ok.change]) {
    assert.equal(c.comes_back, "whole, at the next close, where it still counts in full");
    assert.equal(c.says, STAKE_CHOICE_SAYS);
  }
  const subject = (dir) => git(dir, "log", "-1", "--format=%s").trim();
  assert.equal(subject(t.dir), `pot-keep: ana's lot ${a.lot} on pot/keep comes back at the next close (via api)`, "control: the open pot's commit subject, unchanged");
  const openAgain = await act(t, { from: "ana", pot: "keep", lot: a.lot, keep: "back" }, KEY("ana"));
  assert.match(openAgain.defect, /already comes back at the next close/);
  // the pot's file is set to closed
  const p = join(t.dir, "WHITE_PAGES", "pot-keep.json");
  writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status: "closed" }, null, 2) + "\n");
  git(t.dir, "add", "-A"); git(t.dir, ...ident, "commit", "-q", "-m", "keep closes");
  const before = { liquid: balance(t, "ana"), open: open(t, "keep", "ana") };
  const pv = await act(t, { from: "ana", pot: "keep", lot: b.lot, keep: "back", preview: true }, KEY("ana"));
  const r = await act(t, { from: "ana", pot: "keep", lot: b.lot, keep: "back" }, KEY("ana"));
  assert.equal(r.error, undefined, `the one-way change still lands: ${JSON.stringify(r)}`);
  assert.ok(r.commit, "and is really written");
  assert.match(entriesOf(t).at(-1).canonical, new RegExp(`· pot-keep · pot:keep · lot: ${b.lot} · by: ana · keep: back · `));
  // the commit that landed it names no close either (Rivet's read of #1535 at 627c0667)
  assert.equal(promises.test(subject(t.dir)), false, `the commit subject promises nothing: ${subject(t.dir)}`);
  assert.equal(subject(t.dir), `pot-keep: ana's lot ${b.lot} on pot/keep set to come back; the pot is not open, so no close is named (via api)`);
  // the preview speaks of what would happen, the act of what did (Rivet's read of #1535 at 627c0667: the preview tense)
  assert.equal(/is recorded/.test(`${pv.change.comes_back} ${pv.change.says}`), false, `the preview records nothing: ${pv.change.says}`);
  assert.match(r.change.says, /the change is recorded/, "the act says what happened");
  for (const [where, c, said] of [["preview", pv.change, CHANGE_NOT_OPEN_PREVIEW_SAYS], ["receipt", r.change, CHANGE_NOT_OPEN_SAYS]]) {
    assert.equal(c.comes_back, said, `${where}: ${JSON.stringify(c)}`);
    assert.equal(c.says, said, `${where}`);
    for (const k of ["comes_back", "says"]) assert.equal(promises.test(c[k]), false, `${where}.${k} promises nothing: ${c[k]}`);
    assert.equal(c.moves_now, 0);
  }
  assert.deepEqual({ liquid: balance(t, "ana"), open: open(t, "keep", "ana") }, before, "nothing left the pot, nothing reached the balance");
  // the repeat refusal on the closed pot names no close either
  const again = await act(t, { from: "ana", pot: "keep", lot: b.lot, keep: "back" }, KEY("ana"));
  assert.equal(again.code, 409, JSON.stringify(again));
  assert.equal(promises.test(`${again.defect} ${again.hint}`), false, `the repeat refusal promises nothing: ${again.defect} | ${again.hint}`);
  assert.match(again.defect, /is already set to come back \(changed once already\)/);
});

test("THE POT'S READING STAYS INTERNAL: no `once` (or other context metadata) rides a real stake or change answer, and the once-only wording stands", async () => {
  // Rivet's read of #1535 at 627c0667: "internal `once` escapes through the executor and `potStakeViaOffice` into public
  // `result.once`. The brief requires context metadata to stay internal. Regress its absence on the real once-only receipt
  // while preserving the correct choice wording."
  const { ONCE_COMES_BACK } = await import("../src/household-stamps.mjs");
  const internal = ["once", "open", "takesOnce"];
  const t = await town();
  const r = await act(t, { from: "ana", pot: "home", stamps: 2, keep: "stay" }, KEY("ana"));
  assert.equal(r.error, undefined, JSON.stringify(r));
  for (const k of internal) assert.equal(k in r, false, `the once-only receipt carries no ${k}`);
  assert.equal(r.choice.comes_back, ONCE_COMES_BACK, "and keeps the once-only wording (F2)");
  // control: the monthly receipt carries none either, and its staying wording is unchanged
  const m = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  for (const k of internal) assert.equal(k in m, false, `the monthly receipt carries no ${k}`);
  assert.equal(m.choice.comes_back, "not at a close until you change it: it stays in the pot from close to close, and counts at each one");
  const ch = await act(t, { from: "ana", pot: "keep", lot: m.lot, keep: "back" }, KEY("ana"));
  for (const k of internal) {
    assert.equal(k in ch, false, `the change answer carries no ${k}`);
    assert.equal(k in ch.change, false, `nor its change block ${k}`);
  }
});

// ── the door's own checks ────────────────────────────────────────────────────

test("an invalid choice is refused by name, at the preview and the act, and writes nothing", async () => {
  const t = await town();
  const ledger = t.ledgerText();
  for (const preview of [true, undefined]) {
    const r = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "maybe", ...(preview ? { preview } : {}) }, KEY("ana"));
    assert.equal(r.code, 422, JSON.stringify(r));
    assert.match(r.defect, /keep must be "stay" or "back"/);
  }
  assert.equal(t.ledgerText(), ledger);
});

test("a town whose dial names no first choice epoch refuses a choice (never a guess), and still takes a stake with none", async () => {
  const t = await town({ from: null });
  const r = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "stay" }, KEY("ana"));
  assert.equal(r.code, 409, JSON.stringify(r));
  assert.match(r.defect, /names no first close for the stake's choice/);
  const plain = await act(t, { from: "ana", pot: "keep", stamps: 1 }, KEY("ana"));
  assert.equal(plain.error, undefined, JSON.stringify(plain));
  assert.equal(judgeStakeChoice({ keep: "stay", dial: { choicesFrom: E1 } }).keep, "stay", "control: the same choice with the dial is taken");
});

test("A CLOSE BEFORE THE CHOICE'S FIRST EPOCH brings every stake home, a staying one included (December's close is unchanged)", async () => {
  // LAW POS-1305/the-rest-of-the-shape (b): "it starts at the first close after it is live"
  const t = await town({ from: E2 });
  const s = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  assert.match(s.choice.from_close, new RegExp(`honoured from the close of ${E2}`), "the door says when the choice starts counting");
  receipt(t, "keep", "dee", 10, "r-1");
  const c = close(t, "keep", E1, CLOSE1);
  assert.equal(c.report.choiceLaw, false);
  assert.equal(c.report.returned, 2, "an earlier close returns every stake whole, as before");
  assert.equal((await verify(t)).ok, true);
});

test("a change refused: a lot that is not there, a lot already coming back, a second change", async () => {
  const t = await town();
  const b = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "back" }, KEY("ana"));
  const s = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "stay" }, KEY("ana"));
  const none = await act(t, { from: "ana", pot: "keep", lot: "no-such-lot", keep: "back" }, KEY("ana"));
  assert.equal(none.code, 404, JSON.stringify(none));
  const already = await act(t, { from: "ana", pot: "keep", lot: b.lot, keep: "back" }, KEY("ana"));
  assert.equal(already.code, 409, JSON.stringify(already));
  assert.equal((await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana"))).error, undefined);
  const twice = await act(t, { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, KEY("ana"));
  assert.equal(twice.code, 409, JSON.stringify(twice));
  assert.match(twice.defect, /changed once already/);
  assert.equal((await verify(t)).ok, true, "and every row the door did write is lawful");
});

test("A STAYING STAKE SENT TWICE LANDS ONCE: the preview answers the balance and says to send it back with the choice; the second is refused and moves nothing", async () => {
  const t = await town();
  const ask = { from: "ana", pot: "keep", stamps: 3, keep: "stay" };
  const p = await act(t, { ...ask, preview: true }, KEY("ana"));
  assert.equal(p.if_liquid, 20, "the balance it was judged by");
  assert.match(JSON.stringify(p.stamps.to_confirm), /keep: \\"stay\\", if_liquid: 20/, "the call to make carries the choice and the balance, so neither is lost");
  const first = await act(t, { ...ask, if_liquid: p.if_liquid }, KEY("ana"));
  assert.deepEqual([first.error, first.applied, first.keep], [undefined, 3, "stay"], JSON.stringify(first));
  const after = t.ledgerText();
  const second = await act(t, { ...ask, if_liquid: p.if_liquid }, KEY("ana"));
  assert.deepEqual([second.code, second.defect], [409, "ana holds 17 liquid now, not 20"]);
  assert.equal(t.ledgerText(), after, "not a line was signed");
  assert.deepEqual([open(t, "keep", "ana"), balance(t, "ana")], [3, 17]);
  // control: without the condition the same call stakes again, as a second lot of its own
  const third = await act(t, ask, KEY("ana"));
  assert.equal(third.applied, 3);
  assert.notEqual(third.lot, first.lot);
  assert.equal(open(t, "keep", "ana"), 6);
});

test("A CHANGE REFUSES if_liquid BY NAME, at the preview and the act, and writes nothing; without it the change lands, and lands once", async () => {
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 2, keep: "stay" }, KEY("ana"));
  const change = { from: "ana", pot: "keep", lot: s.lot, keep: "back" }, before = t.ledgerText();
  // the true balance, a wrong one, and one no preview could answer: all three are refused as the field, not judged
  for (const if_liquid of [18, 5, "18"]) for (const preview of [true, undefined]) {
    const r = await act(t, { ...change, if_liquid, ...(preview ? { preview } : {}) }, KEY("ana"));
    assert.deepEqual([r.code, r.defect], [422, "a change names a lot and takes no if_liquid"], JSON.stringify(r));
    assert.match(r.hint, /leave if_liquid out/);
  }
  assert.equal(t.ledgerText(), before, "nothing was written");
  assert.equal((await act(t, change, KEY("ana"))).error, undefined, "control: the same change without it lands");
  const landed = t.ledgerText();
  assert.notEqual(landed, before);
  assert.equal((await act(t, change, KEY("ana"))).code, 409, "and the hint is true: sent again, it is refused");
  assert.equal(t.ledgerText(), landed);
});

test("PREVIEW AND ACT AGREE, for a choice and for a change; the preview writes nothing and names no lot", async () => {
  const t = await town();
  const ledger = t.ledgerText();
  const args = { from: "ana", pot: "keep", stamps: 3, keep: "stay" };
  const pv = await act(t, { ...args, preview: true }, KEY("ana"));
  assert.equal(t.ledgerText(), ledger, "the preview wrote nothing");
  assert.equal(pv.choice.keep, "stay");
  assert.equal(pv.choice.lot, undefined, "a preview mints no lot");
  const r = await act(t, args, KEY("ana"));
  assert.deepEqual(r.stamps.this_act, pv.stamps.this_act);
  assert.deepEqual(r.stamps.after, pv.stamps.after);
  assert.equal(r.choice.keep, pv.choice.keep);
  const cpv = await act(t, { from: "ana", pot: "keep", lot: r.lot, keep: "back", preview: true }, KEY("ana"));
  const after = t.ledgerText();
  const c = await act(t, { from: "ana", pot: "keep", lot: r.lot, keep: "back" }, KEY("ana"));
  assert.notEqual(t.ledgerText(), after, "control: the act wrote");
  for (const k of ["lot", "pot", "staker", "stamps", "was", "now", "moves_now"]) assert.equal(c.change[k], cpv.change[k], k);
});

test("THE LOT IS MINTED ONCE, FRESH ON ITS POT: a name already staked is passed over, and a builder that drops the choice is refused, never written", async (t0) => {
  const t = await town();
  const s = await act(t, { from: "ana", pot: "keep", stamps: 1, keep: "stay" }, KEY("ana"));
  const mint = await importTownTool(t.dir, "stamp-mint.mjs");
  const names = [s.lot, "fresh-lot-1"];
  const row = choiceRow({ mint, entries: entriesOf(t), payload: { handle: "ana", pot: "keep", date: TODAY, via: "api", keep: "stay" }, applied: 1, lotOf: () => names.shift() });
  assert.equal(row.lot, "fresh-lot-1", "the taken name is passed over: two stakes never share a lot");
  // a town builder from before the choice (it drops keep and lot without a word)
  const old = { ...mint, potStakeLine: ({ date, handle, pot, n, via }) => `- ${date} · ${handle} → stake:pot/${pot} · ${n} · via: ${via}` };
  const refused = choiceRow({ mint: old, entries: [], payload: { handle: "ana", pot: "keep", date: TODAY, via: "api", keep: "stay" }, applied: 1 });
  assert.equal(refused.error?.defect, "town-law-predates-choice");
  const plain = choiceRow({ mint: old, entries: [], payload: { handle: "ana", pot: "keep", date: TODAY, via: "api" }, applied: 1 });
  assert.equal(plain.error, undefined, "control: the same old builder writes a stake that chose nothing");
});
