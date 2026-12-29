// pot-retired.test.mjs — a RETIRED pot at every Office door (POS-1305; CORE-307's owed build).
//
// THE LAW THIS ASSERTS. Darko, 18 December 2026: CORE-307/b, "stamps by default return on close, stamps that stay return on
// retire"; CORE-307/c, "retire happens at a close". And the town's own law built on them (CORE-306; town STAMPS.md § Pots):
// "a pot is never retired by its page or its file changing status. From its retirement on, in ledger order, the pot takes no
// new stake … Dollars that still arrive are counted at a later ordinary close, as any close counts them."
//
// So: no door signs a stake on a retired pot, with a choice or without; every door still takes a payment, and says it earns no
// holo; every read shows the pot retired, never with an address.
//
// HOW: a scratch town on the Office's own pinned copies of the town's tools. The pot is retired by the town's own command
// (tools/epoch-close.mjs --close --retire), its FILE STILL SAYS OPEN unless a test closes it, and the books are judged by the
// town's own verifier. Every handle, pot and dollar is invented, and every month is derived from today.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { makeTown, git } from "./helpers/month-close-town.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { indexStoreFromTown } from "./helpers/office-under-test.mjs";
import { openOauthDb } from "../src/oauth.mjs";
import { PIN_ROOT, importTownTool } from "../src/town-tool.mjs";
import { fundReadOf, potStakeViaOffice, questsPage } from "../src/household-stamps.mjs";
import { RETIRED_CLOSED_SAYS, RETIRED_GIFT_SAYS, RETIREMENT_UNREAD, classifyFundingRow, foldFunding, foldRetiredPots, potRetirementOf, readPots, retiredPotsOf } from "../src/funding.mjs";
import { fundGuards, fundVerify, intakeDisclosure } from "../src/fund.mjs";
import { potBoardOf } from "../src/queries.mjs";
import { derivePlan, readTown, renderPlan } from "../src/month-close.mjs";
import { resolveSession } from "../tools/stripe-watch.mjs";
import { resolveTransaction } from "../tools/paypal-watch.mjs";
import { resolveArrivals } from "../tools/usdc-watch.mjs";
import { render as renderReport } from "../tools/funding-report.mjs";
import { townDay } from "../src/votes.mjs";

const tmp = mkdtempSync(join(tmpdir(), "pot-retired-"));
after(() => { try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* litter */ } });
Object.assign(process.env, { BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid", TOWN_LOCK: join(tmp, "town.lock") });
delete process.env.TOWN_PUSH;
delete process.env.STAMP_LINES;

const existingOauthDb = (path) => { openOauthDb(path).close(); return path; };

const TODAY = townDay();
const next = (m) => { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };
const E1 = TODAY.slice(0, 7), E2 = next(E1), E3 = next(E2);
const CLOSE1 = `${E2}-01`, CLOSE2 = `${E3}-01`;
const ident = ["-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid"];
const ADDRESS = /0x[0-9a-fA-F]{40}/;
const bill = (id) => ({ pot: id, title: `The ${id}`, subtype: "bounty", status: "open", beneficiary: "keeper", epoch_cadence: "monthly", received_usd: 0, close: "epoch", target_usd_per_epoch: 10, uncapped: false });

const entriesOf = (t) => t.M.parseStampLedger(t.ledgerText());
const KEY = (h) => ({ household: `h-${h}`, handles: new Set([h]) });
const stake = (t, args) => potStakeViaOffice(t.dir, args, KEY(args.from), { channel: null });
const commit = (t, m) => { git(t.dir, "add", "-A"); git(t.dir, ...ident, "commit", "-q", "-m", m); };
const receipt = (t, pot, from, usd, ref, date) => { t.M.appendSigned(t.dir, [t.M.potReceiptLine({ date, pot, rail: "stripe", usd, from, ref })], t.pem); commit(t, "a receipt"); };
/** The town's own command, as the founder runs it. */
const closeCli = (t, pot, epoch, date, ...more) => {
  const out = execFileSync(process.execPath, [join(t.dir, "tools", "epoch-close.mjs"), "--close", "--pot", pot, "--epoch", epoch, "--date", date, "--key", t.keyFile, "--repo", t.dir, ...more], { encoding: "utf8" });
  commit(t, `close ${pot} ${epoch}`);
  return out;
};
async function verify(t) {
  const { verifyStampLedger } = await importTownTool(t.dir, "stamp-verify.mjs");
  return verifyStampLedger(t.dir, { pubkeyPem: readFileSync(join(t.dir, "tools", "stamp-pubkey.pem"), "utf8") });
}

/** Two open monthly pots, each with a staying stake and a gift. `retire`: "gone" is retired at E1's close; "here" never is. */
async function town({ retire = true } = {}) {
  const t = await makeTown({ tmp, townSource: PIN_ROOT, provisional: null, pots: { gone: bill("gone"), here: bill("here") },
    ledger: (M, { gift }) => [M.rulesLine("2026-06-12"), gift("ana", 20), gift("bo", 20), gift("dee", 20)] });
  writeFileSync(join(t.dir, "ECONOMY-DIALS.json"), JSON.stringify({ law_side: {
    town_issuance: { treasury_handle: "the-town", once_purposes: [] },
    keeping: { sigma: 0.5, rho: 0.5, rho_constitutional_ceiling: 0.5, stake_choices: { from_epoch: E1 } } } }));
  git(t.dir, "add", "-A"); git(t.dir, ...ident, "commit", "-q", "--allow-empty", "-m", "the dial");
  process.env.STAMP_KEY = t.keyFile;
  for (const pot of ["gone", "here"]) {
    const s = await stake(t, { from: "ana", pot, stamps: 4, keep: "stay" });
    assert.equal(s.error, undefined, `control: before any retirement both pots take a stake (${JSON.stringify(s)})`);
    receipt(t, pot, "dee", 5, `cs_${pot}_1`, TODAY);
  }
  if (retire) t.retired = closeCli(t, "gone", E1, CLOSE1, "--retire");
  assert.equal(JSON.parse(readFileSync(join(t.dir, "WHITE_PAGES", "pot-gone.json"), "utf8")).status, "open", "the pot's file still says open: only the ledger says it retired");
  return t;
}

// ── 1 · the stake door ───────────────────────────────────────────────────────

test("A RETIRED POT TAKES NO NEW STAKE: refused by name before anything is signed, at the preview and the act, with either choice and with none", async () => {
  const t = await town();
  assert.match(t.retired, /RETIRED:/, "control: the town's own close retired it");
  assert.equal(t.M.foldPotPositions(entriesOf(t)).get("gone|ana") ?? 0, 0, "control: and sent the staying stake home");
  const before = t.ledgerText();
  for (const preview of [true, undefined]) for (const keep of [undefined, "stay", "back"]) {
    const r = await stake(t, { from: "ana", pot: "gone", stamps: 2, ...(keep ? { keep } : {}), ...(preview ? { preview } : {}) });
    const what = `${preview ? "preview" : "act"}, keep ${keep ?? "none"}`;
    assert.equal(r.code, 409, `${what}: ${JSON.stringify(r)}`);
    assert.equal(r.defect, `pot "gone" was retired at its ${E1} close, so it takes no new stake`, what);
  }
  assert.equal(t.ledgerText(), before, "not one line was signed");
  assert.equal((await verify(t)).ok, true, "and the town's verifier still passes the ledger");
  // control: the pot beside it, not retired, takes the same stake with a choice and without, and those rows are lawful
  for (const keep of [undefined, "stay"]) assert.equal((await stake(t, { from: "ana", pot: "here", stamps: 1, ...(keep ? { keep } : {}) })).applied, 1);
  assert.notEqual(t.ledgerText(), before);
  // the law the refusal keeps: the row this door would have signed fails the whole ledger
  t.M.appendSigned(t.dir, [t.M.potStakeLine({ date: CLOSE1, handle: "ana", pot: "gone", n: 1, via: "api" })], t.pem);
  const red = await verify(t);
  assert.equal(red.ok, false);
  assert.ok(red.problems.some((p) => /a retired pot takes no new stake/.test(p)), red.problems.join(" | "));
});

// ── 2 · the reader and the reads ─────────────────────────────────────────────

test("THE RETIRE ROW IS READ AS THE TOWN READS IT: the same object, the same pots retired after every row, nothing moved by it, and a bent one named", async () => {
  const t = await town();
  const entries = entriesOf(t);
  const row = entries.find((e) => e.canonical.includes("pot-retire"));
  assert.deepEqual(classifyFundingRow(row.canonical), t.M.classifyEntry(row.canonical));
  for (let i = 0; i <= entries.length; i++) assert.deepEqual([...foldRetiredPots(entries.slice(0, i))], [...t.M.foldRetiredPots(entries.slice(0, i))], `after ${i} rows`);
  assert.deepEqual([...foldRetiredPots(entries)], [["gone", E1]], "control: exactly one pot retired");
  const without = foldFunding(entries.filter((e) => e !== row)), withIt = foldFunding(entries);
  assert.deepEqual([withIt.potEscrow, withIt.potEscrowByHandle, withIt.invalid], [without.potEscrow, without.potEscrowByHandle, without.invalid]);
  const bent = classifyFundingRow(`${row.canonical} · by: ana`);
  assert.deepEqual([bent.kind, bent.row_kind], ["invalid", "pot-retire"], "a row that claims to retire a pot and is not the town's shape is surfaced");
});

test("WHEN THE LEDGER CANNOT BE READ no pot's address is published, and the answer says why; a town with no ledger has retired nothing", () => {
  const broken = join(tmp, "broken"), empty = join(tmp, "empty");
  mkdirSync(join(broken, "WHITE_PAGES", "stamp-ledger.md"), { recursive: true }); // a folder where the file should be: there, and unreadable
  mkdirSync(join(empty, "WHITE_PAGES"), { recursive: true });
  assert.equal(retiredPotsOf(broken), null, "unreadable is null, never an empty answer that reads as not retired");
  assert.deepEqual([...retiredPotsOf(empty)], []);
  const file = { id: "here", json: JSON.stringify(bill("here")), roll: [], receipts: [], closed: [], staked: 0, stakers: [] };
  const read = (retired) => fundReadOf(potBoardOf({ pots: [file], invalid: [] }, [], { retired }).list, { pot: "here" }).pot;
  assert.deepEqual([read(null).money_moment, read(null).why, read(null).status], [null, RETIREMENT_UNREAD, "open"]);
  assert.deepEqual(potRetirementOf(broken, "here"), { unread: RETIREMENT_UNREAD });
  const unread = intakeDisclosure("here", { retirement: potRetirementOf(broken, "here") });
  assert.deepEqual([unread.address, unread.why], [null, RETIREMENT_UNREAD]);
  assert.match(read(new Map()).money_moment.address, ADDRESS, "control: the same pot, read, publishes its address");
  assert.match(intakeDisclosure("here", { retirement: potRetirementOf(empty, "here") }).address, ADDRESS);
  assert.match(intakeDisclosure(null, { retirement: { unread: RETIREMENT_UNREAD } }).address, ADDRESS, "the bare answer names no pot, and stands");
});

test("EVERY READ SHOWS A RETIRED POT RETIRED, with the one sentence and never an address: the list, the pot by name, the board, and the intake route, over a real store and server", async (t0) => {
  const t = await town();
  const s = await startStore({ db: "pot_retired" });
  if (s.skip) return t0.skip(s.skip);
  let child = null;
  try {
    const { ingest } = await import("../world2/tools/town-index-ingest.mjs");
    const w = await s.connect("law_ingester");
    try { await ingest(w, { townRepo: t.dir, sha: git(t.dir, "rev-parse", "HEAD").trim(), seed: true }); } finally { await w.end(); }
    child = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "server.mjs"), "--port", "0", "--oauth-db", existingOauthDb(join(tmp, "oauth.db")), "--roles-db", join(tmp, "roles.db")], {
      env: { ...process.env, WORLD_GRAPH_NONE: "1", TOWN_CLONE: t.dir, WORLD_CLONE: join(tmp, "no-world"), VOICES_LOG: join(tmp, "voices.jsonl"), TOWN_PUSH: "", STAMP_KEY: "",
        WORLD_STORE_DB: join(tmp, "no-world.db"), OFFICE_READ_WORKERS: "0", WORLD2_PG: "1", WORLD2_PG_URL: s.url("office_api") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const base = await new Promise((ok, no) => {
      const late = setTimeout(() => no(new Error("the office never listened")), 30_000);
      child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) { clearTimeout(late); ok(`http://127.0.0.1:${m[1]}`); } });
      child.on("exit", (c) => { clearTimeout(late); no(new Error(`the office exited early (${c})`)); });
    });
    const get = async (p) => (await fetch(base + p)).json();
    // the board, whole, as GET /quests/{h} serves it (the store's rows, the clone's ledger)
    const board = (await get("/quests/ana")).pots;
    const of = (id) => board.list.find((p) => p.id === id);
    assert.deepEqual([of("gone").status, of("gone").retired_at, of("gone").retired_note], ["retired", E1, RETIRED_GIFT_SAYS]);
    assert.deepEqual([of("here").status, "retired_at" in of("here"), "retired_note" in of("here")], ["open", false, false], "control: the pot beside it reads as it did");
    assert.deepEqual([asked(of("gone")), asked(of("here")).length > 0], [[], true], "no figure of the whole board's asks for a retired pot, and the open one's do");
    // the household's fund read over that same board, and the paged quest board
    const page = fundReadOf(board.list, { page: {} });
    assert.deepEqual(page.pots.map((p) => [p.pot, p.status, p.retired_at ?? null, p.retired_note ?? null]), [["gone", "retired", E1, RETIRED_GIFT_SAYS], ["here", "open", null, null]]);
    const gone = fundReadOf(board.list, { pot: "gone" }).pot, here = fundReadOf(board.list, { pot: "here" }).pot;
    assert.deepEqual([gone.status, gone.retired_note, gone.money_moment], ["retired", RETIRED_GIFT_SAYS, null]);
    assert.match(gone.why, new RegExp(`retired at its ${E1} close`));
    assert.equal(ADDRESS.test(JSON.stringify(gone)), false, "no address anywhere in it");
    assert.match(here.money_moment.address, ADDRESS, "control: the open pot still publishes its own");
    assert.deepEqual(questsPage({ quests: [], pots: board }, {}).pots.list.map((p) => [p.id, p.status]), [["gone", "retired"], ["here", "open"]]);
    // the intake route the site reads
    const no = await get("/fund/intake?pot=gone"), yes = await get("/fund/intake?pot=here");
    assert.deepEqual([no.address, no.retired_at, no.retired_note], [null, E1, RETIRED_GIFT_SAYS]);
    assert.equal(ADDRESS.test(JSON.stringify(no)), false);
    assert.match(yes.address, ADDRESS);
    assert.equal("retired_note" in yes, false);
    assert.match((await get("/fund/intake")).address, ADDRESS, "the bare answer is as it was");
  } finally {
    if (child && child.exitCode === null) { const over = new Promise((ok) => child.on("exit", ok)); child.kill(); await over; }
    await s.stop?.();
  }
});

// The household's OWN fund read, the one that hands out an address: the real door over the pooled store, in this process.
/** `run(ask, board)` with the town's index in a real store: `ask` is the household's fund read, `board` the pot board under it. Answers the reason when there is no store here. */
async function atTheDoor(t, db, run) {
  const { householdApex } = await import("../src/household-apex.mjs");
  const IX = await indexStoreFromTown(t.dir, { db });
  if (IX.store?.skip) return IX.store.skip;
  const { default: pg } = await import("pg");
  const index = await import("../src/town-index-store.mjs");
  const pool = new pg.Pool({ connectionString: IX.store.url("office_api"), max: 3 });
  pool.on("error", () => {});
  index.__setTownIndexPoolForTest(pool);
  const was = { WORLD2_PG: process.env.WORLD2_PG, WORLD2_PG_URL: process.env.WORLD2_PG_URL };
  Object.assign(process.env, { WORLD2_PG: IX.env.WORLD2_PG, WORLD2_PG_URL: IX.env.WORLD2_PG_URL });
  try {
    await run((args) => householdApex({ read: "fund", args }, KEY("ana"), { clone: t.dir, slim: true }), () => householdApex({ read: "quests", handle: "ana" }, KEY("ana"), { clone: t.dir, slim: true }));
  } finally {
    index.__setTownIndexPoolForTest(null);
    await pool.end();
    for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await IX.stop();
  }
}
const shutFile = (t, pot) => { const p = join(t.dir, "WHITE_PAGES", `pot-${pot}.json`); writeFileSync(p, `${JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status: "closed" }, null, 2)}\n`); commit(t, `${pot}'s file closes`); };

test("THE HOUSEHOLD'S OWN FUND READ SHOWS IT TOO, in the list and by name; and once the founder closes the file, every read says the pot takes no more dollars", async (t0) => {
  const t = await town();
  assert.equal(RETIRED_CLOSED_SAYS, "This pot has retired and its stakes have gone home. It takes no more dollars. If you've just sent some, write to the Postmaster and say which other pot you'd like it in. If we don't hear from you in two weeks, we send it back.");
  assert.ok(!RETIRED_GIFT_SAYS.includes("Postmaster"), "a gift the pot still records needs no letter");
  for (const [file, says] of [["open", RETIRED_GIFT_SAYS], ["closed", RETIRED_CLOSED_SAYS]]) {
    if (file === "closed") shutFile(t, "gone");
    const skipped = await atTheDoor(t, `pot_retired_apex_${file}`, async (ask) => {
      const list = await ask({}), gone = (await ask({ pot: "gone" })).pot, here = (await ask({ pot: "here" })).pot;
      assert.deepEqual(list.pots.map((p) => [p.pot, p.status, p.retired_note ?? null]), [["gone", "retired", says], ["here", "open", null]], `the file says ${file}: the list`);
      assert.deepEqual([gone.status, gone.retired_at, gone.retired_note, gone.money_moment], ["retired", E1, says, null], `the file says ${file}: by name`);
      assert.equal(gone.stakeable, null, "and it offers no staking terms");
      assert.ok(here.stakeable.says, "control: the open pot says how to stake on it");
      assert.equal(ADDRESS.test(JSON.stringify([list, gone])), false, "and no address in either");
      assert.match(here.money_moment.address, ADDRESS, "control: the open pot publishes its own at this door");
    });
    if (skipped) return t0.skip(skipped);
    assert.equal(intakeDisclosure("gone", { retirement: potRetirementOf(t.dir, "gone") }).retired_note, says, `the file says ${file}: the intake route's answer`);
  }
});

/** Every value under one of these keys, at any depth: the figures that ask for money, price what has come against a need, or name a close to come. */
const ASKS = ["target_usd_per_epoch", "goal_usd", "short_usd", "funded_fraction", "first_close", "first_epoch_closes"];
const asked = (v) => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => (ASKS.includes(k) && x !== null ? [`${k}: ${JSON.stringify(x)}`] : asked(x))) : []);
/** Words that send a giver's money to a pot, or promise something for it. */
const INVITES = /can still take|send that much|converts|more can be taken|next epoch|the close thanks you|headroom/;

test("A RETIRED POT ASKS FOR NOTHING, WHATEVER ITS HISTORY: one with gifts, one that never had any, one whose last month was empty; at every read, at the money door for a small gift and one too big, and in the operator's report", async (t0) => {
  const first = `${E3}-28`; // a first close still to come: the town retires a pot before it all the same
  const pots = Object.fromEntries(["gave", "never", "quiet", "here"].map((id) => [id, { ...bill(id), first_close: first }]));
  const t = await makeTown({ tmp, townSource: PIN_ROOT, provisional: null, pots, ledger: (M, { gift }) => [M.rulesLine("2026-06-12"), gift("ana", 40), gift("dee", 20),
    ...Object.keys(pots).map((pot) => M.potStakeLine({ date: TODAY, handle: "ana", pot, n: 4, via: "api", keep: "stay", lot: `lot-${pot}` }))] });
  writeFileSync(join(t.dir, "ECONOMY-DIALS.json"), JSON.stringify({ law_side: { town_issuance: { treasury_handle: "the-town", once_purposes: [] },
    keeping: { sigma: 0.5, rho: 0.5, rho_constitutional_ceiling: 0.5, stake_choices: { from_epoch: E1 } } } }));
  commit(t, "the dial");
  receipt(t, "quiet", "dee", 7, "cs_quiet", TODAY);
  closeCli(t, "quiet", E1, CLOSE1);
  receipt(t, "gave", "dee", 5, "cs_gave", CLOSE1);
  const RETIRED = ["gave", "never", "quiet"];
  for (const pot of RETIRED) closeCli(t, pot, E2, CLOSE2, "--retire");
  const skipped = await atTheDoor(t, "pot_retired_histories", async (ask, quests) => {
    const list = await ask({}), board = (await quests()).pots.list;
    for (const pot of RETIRED) {
      const one = (await ask({ pot })).pot, row = list.pots.find((p) => p.pot === pot), quest = board.find((p) => p.id === pot);
      for (const [where, read] of [["the list", row], ["by name", one], ["the quest board", quest]]) assert.deepEqual([read.status, asked(read)], ["retired", []], `${pot}, ${where}`);
      assert.deepEqual([row.period.note, one.period.note], Array(2).fill("this pot has retired: it asks for nothing more"), pot);
      assert.equal(one.lifetime_received_usd, { gave: 5, never: 0, quiet: 7 }[pot], `${pot}: what it took is still on the record`);
    }
    const here = (await ask({ pot: "here" })).pot;
    assert.deepEqual(asked(here), [`first_close: "${first}"`, "target_usd_per_epoch: 10", `first_epoch_closes: "${first}"`, "goal_usd: 10", "short_usd: 10", "funded_fraction: 0"], "control: the open pot still says all of it");
  });
  if (skipped) return t0.skip(skipped);
  const guard = (pot, usd) => fundGuards({ engine: t.M, entries: entriesOf(t), clone: t.dir, pot, handle: "dee", usd, receiptRef: "x" });
  for (const pot of RETIRED) {
    const big = guard(pot, 20);
    assert.deepEqual([big.ok, big.code, `${big.defect} ${big.hint}`], [false, 409, "This pot has retired. It can still record $10, and your gift is $20, so none of it has been recorded. Write to the Postmaster and say which other pot you'd like it in. If we don't hear from you in two weeks, we send it back."], `${pot}: too big, with room left`);
    assert.equal(INVITES.test(JSON.stringify(big)), false, JSON.stringify(big));
    const small = await pay(t, pot, `0x${{ gave: "a", never: "b", quiet: "c" }[pot].repeat(64)}`, CLOSE2);
    assert.deepEqual([small.recorded, small.retired_note], [true, RETIRED_GIFT_SAYS], pot);
    assert.equal(INVITES.test(JSON.stringify(small)), false, JSON.stringify(small));
  }
  assert.match(guard("here", 20).hint, /can still take \$10 this epoch — send that much/, "control: the open pot names the room it has");
  const live = await pay(t, "here", `0x${"d".repeat(64)}`, CLOSE2);
  assert.deepEqual([live.headroom_before, live.headroom_after, INVITES.test(live.what_this_buys)], [10, 5, true], "control: and its receipt says what is left and what the gift buys");
  const entries = entriesOf(t), report = renderReport({ now: Date.now(), pots: readPots(t.dir).pots, potsInvalid: [], fold: foldFunding(entries), retired: foldRetiredPots(entries), rails: [], anomalyRows: [], stripe: { hold: [] }, usdcReport: null, registry: { addresses: 0, mapped_pots: 0 } });
  for (const pot of [...RETIRED, "here"]) {
    const part = report.split("### ").find((s) => s.startsWith(`The ${pot} `));
    assert.deepEqual([/status \*\*retired\*\* at its /.test(part), /_none — it has retired_/.test(part), /% of the posted need|first close/.test(part)], pot === "here" ? [false, false, true] : [true, true, false], `${pot}: the operator's report\n${part}`);
  }
});

test("THE CLOSED FILE'S SENTENCE IS TRUE AT EVERY MONEY DOOR: /fund/verify, the three watchers and the town's own receipt command each refuse the payment, and none is written", async () => {
  const t = await town();
  const taken = await pay(t, "gone", `0x${"c3".repeat(32)}`, CLOSE1);
  assert.deepEqual([taken.recorded, taken.retired_note], [true, RETIRED_GIFT_SAYS], "control: while the file says open it is recorded, as that sentence says");
  shutFile(t, "gone");
  const before = t.ledgerText();
  await assert.rejects(pay(t, "gone", `0x${"d4".repeat(32)}`, CLOSE1), (e) => { assert.deepEqual([e.code, e.defect, e.hint], [409, 'pot "gone" is closed, not open', RETIRED_CLOSED_SAYS], "the giver it turns away is asked what the pot's reads ask"); return true; });
  const seen = watchers(t);
  for (const [name, decide] of seen) { const r = decide("gone"); assert.notEqual(r.disposition, "witness", `${name}: ${JSON.stringify(r)}`); assert.match(JSON.stringify(r), /is closed, not open/, name); assert.equal(decide("here").disposition, "witness", `${name}, control`); }
  const cli = spawnSync(process.execPath, [join(t.dir, "tools", "epoch-close.mjs"), "--receipt", "--pot", "gone", "--rail", "grant", "--usd", "5", "--from", "dee", "--ref", "late", "--date", CLOSE1, "--key", t.keyFile, "--repo", t.dir], { encoding: "utf8" });
  assert.notEqual(cli.status, 0);
  assert.equal(t.ledgerText(), before, "nothing was written by any of them");
  // control: a pot that is closed and never retired says nothing of the kind
  shutFile(t, "here");
  await assert.rejects(pay(t, "here", `0x${"e5".repeat(32)}`, CLOSE1), (e) => { assert.deepEqual([e.code, e.hint], [409, "a closed or draft pot takes no dollars; opening one is the founder's word"]); return true; });
});

test("A RETIREMENT IS NOTICED WITHOUT A RESTART: a pot read before it retires, then retired, reads retired the next time", async () => {
  const t = await town({ retire: false });
  assert.deepEqual([...retiredPotsOf(t.dir)], [], "read once while nothing has retired");
  assert.equal(potRetirementOf(t.dir, "gone"), null);
  closeCli(t, "gone", E1, CLOSE1, "--retire");
  assert.deepEqual([...retiredPotsOf(t.dir)], [["gone", E1]], "and again after: the ledger moved, so the answer does");
  assert.equal(potRetirementOf(t.dir, "gone").at, E1);
});

// ── 3 · the money doors ──────────────────────────────────────────────────────

const PAYERS = { houses: {}, pins: {}, residents: new Set(["ana", "bo", "dee"]) };
const chain = (usd) => async ({ txhash }) => ({ verified: true, txhash, usd, from_address: "0xaa", to: "0xbb", to_pot: null, block: 1, confirmations: 99, receipt_ref: `usdc:base:${txhash}` });
const pay = (t, pot, tx, date) => fundVerify(t.dir, { txhash: tx, pot, handle: "dee" }, { engine: t.M, payers: PAYERS, potMap: new Map(), verify: chain(5),
  record: async ({ pot: p, usd, from, ref }) => { const line = t.M.potReceiptLine({ date, pot: p, rail: "usdc", usd, from, ref }); t.M.appendSigned(t.dir, [line], t.pem); commit(t, "paid"); return { line, commit: null }; } });

test("A LATE PAYMENT IS STILL TAKEN, AND TOLD WHAT IT EARNS: the receipt carries the one sentence, a later close settles it at 0 holo, and the ledger verifies", async () => {
  const t = await town();
  const late = await pay(t, "gone", `0x${"a1".repeat(32)}`, CLOSE1);
  assert.deepEqual([late.recorded, late.pot, late.usd_recorded, late.retired_at, late.retired_note], [true, "gone", 5, E1, RETIRED_GIFT_SAYS]);
  const live = await pay(t, "here", `0x${"b2".repeat(32)}`, CLOSE1);
  assert.deepEqual([live.recorded, "retired_note" in live], [true, false], "control: a payment to the pot beside it is told nothing of the kind");
  // the sentence is true: the town's own close, one month on, for both pots
  closeCli(t, "gone", E2, CLOSE2);
  closeCli(t, "here", E2, CLOSE2);
  const holo = (pot) => entriesOf(t).map((e) => t.M.classifyEntry(e.canonical)).filter((c) => c.kind === "holo" && c.pot === pot && c.epoch === E2).map((c) => c.n);
  assert.deepEqual(holo("gone"), [0], "the late gift was settled, and earned nothing");
  assert.ok(holo("here").some((n) => n > 0), "control: the same dollars on the pot that still holds its staying stake earned holo");
  assert.equal((await verify(t)).ok, true);
});

/** The three payment watchers' own deciders over the town as it stands, each by name. */
function watchers(t) {
  const now = Date.now(), old = now - 14 * 3_600_000;
  const base = { engine: t.M, entries: entriesOf(t), clone: t.dir, households: PAYERS.residents, registry: PAYERS, now };
  const card = (pot) => resolveSession({ session: `cs_w_${pot}`, receipt_ref: `stripe:cs_w_${pot}`, created: Math.floor(old / 1000), amount_total: 500, currency: "usd", client_reference_id: pot, payment_status: "paid", livemode: true, handle_typed: "dee" }, base);
  const paypal = (pot) => resolveTransaction({ txn: `PP${pot}`, receipt_ref: `paypal:PP${pot}`, event_code: "T0006", created: old, status: "S", live: true, currency: "usd", amount_cents: 500, pot_named: pot, account: null, handle_typed: "dee" }, base);
  const usdc = (pot) => { const r = resolveArrivals({ ...base, arrivals: [{ txhash: `0x${pot}`, receipt_ref: `usdc:base:0x${pot}`, from_address: "0xdee", to_address: `0x${pot}`, usd: 5, ts: old }], potFor: (a) => a.slice(2), handleFor: () => "dee" }); return r.witness[0] ? { disposition: "witness", ...r.witness[0] } : r; };
  return [["the card", card], ["PayPal", paypal], ["USDC", usdc]];
}

test("THE THREE WATCHERS WITNESS IT AS EVER, and each one's plan carries the same sentence", async () => {
  const t = await town();
  for (const [name, decide] of watchers(t)) {
    const gone = decide("gone"), here = decide("here");
    assert.deepEqual([gone.disposition, gone.pot, gone.usd, gone.retired_at, gone.retired_note], ["witness", "gone", 5, E1, RETIRED_GIFT_SAYS], `${name}: ${JSON.stringify(gone)}`);
    assert.deepEqual([here.disposition, "retired_note" in here], ["witness", false], `${name}, control`);
  }
  // past the posted need the town's intake refuses, as on any pot; the hint does not promise a retired pot a fresh month
  const over = (pot) => fundGuards({ engine: t.M, entries: entriesOf(t), clone: t.dir, pot, handle: "dee", usd: 5, receiptRef: "x" });
  receipt(t, "gone", "dee", 10, "cs_fill_gone", CLOSE1); receipt(t, "here", "dee", 5, "cs_fill_here", CLOSE1);
  assert.deepEqual([over("gone").ok, `${over("gone").defect} ${over("gone").hint}`], [false, "This pot has retired. It can still record $0, and your gift is $5, so none of it has been recorded. Write to the Postmaster and say which other pot you'd like it in. If we don't hear from you in two weeks, we send it back."]);
  assert.match(over("here").hint, /the next epoch opens fresh/, "control");
});

// ── 4 · the month close ──────────────────────────────────────────────────────

test("THE MONTH CLOSE CLOSES A RETIRED POT OVER ITS LATE PAYMENTS, SAYS IT RETIRED, and never retires one itself", async () => {
  const t = await town();
  const plan = (month, date) => derivePlan({ engine: t.M, town: readTown(t.dir, t.M), month, date, attested: [], order: ["gone", "here"] });
  assert.equal(plan(E1, CLOSE1).pots.find((p) => p.pot === "gone").status, "already-complete", "the month it retired in is closed: this command does not close it twice");
  assert.equal(plan(E2, CLOSE2).pots.find((p) => p.pot === "gone").code, "empty", "with nothing owed there is no close to make");
  receipt(t, "gone", "dee", 5, "cs_late", CLOSE1);
  receipt(t, "here", "dee", 5, "cs_live", CLOSE1);
  const p = plan(E2, CLOSE2);
  const [gone, here] = ["gone", "here"].map((id) => p.pots.find((x) => x.pot === id));
  assert.deepEqual([gone.status, gone.retired_at, gone.report.fundingMint], ["selected", E1, 0]);
  assert.equal(gone.lines.length, 1);
  assert.match(gone.lines[0], / · holo · dee · 0 · pot:gone /);
  assert.deepEqual([here.status, "retired_at" in here], ["selected", false]);
  assert.equal([...gone.lines, ...here.lines].some((l) => l.includes("pot-retire")), false, "no plan of this command's carries a retirement");
  const said = renderPlan({ ok: true, refusals: [], fingerprint: "f", plan: { ...p, month: E2, date: CLOSE2, tz: "tz", order: ["gone", "here"], town_commit: "0".repeat(40) } });
  assert.equal(said.split(RETIRED_GIFT_SAYS).length - 1, 1, "the printout says it once, for the retired pot alone");
  assert.match(said, new RegExp(`retired at its ${E1} close`));
});

test("TWO SENTENCES, ONE HOME: no source file types the words again", () => {
  const files = execFileSync("git", ["-C", join(import.meta.dirname, ".."), "grep", "-l", "-e", "A gift that reaches it now", "-e", "gone home. It takes no more dollars", "--", "src", "tools", "world2"], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(files, ["src/funding.mjs"]);
});
