// stamp-sandbox-script.mjs — the stamp sandbox's script (POS-366): synthetic
// residents, a synthetic clock, and every stamp event the office knows, each
// driven through the code path the box runs and each with its expected outcome.
//
// tools/stamp-sandbox.mjs builds the throwaway town and store and runs this.
// A step is { id, event, title, run(ctx), expect, check?(ctx, result), verify? }:
//   run      does the act, through the real door, exec, watcher, drain or town tool
//   expect   the outcome, written from the LAW, never copied from a run:
//            { lines: {kind: n}, bal: {handle: Δ}, staked: {handle: Δ}, sums: [...] }
//            (tools/stamp-sandbox.mjs § judge). A resident not named must not move.
//   check    the step's own assertions beyond balances (a refusal, a plan, a read)
//   verify   run the town's full verifier after the step (every crossing does)
//
// THE CLOCK. Day 1 is the day after the ledger's (and the mail ledger's) tail,
// so every date the script writes is one the town's tools accept. One crossing
// per synthetic day; the month close jumps to the first day of the next month.
//
// THE RESIDENTS are `sbx-*` handles admitted through the drain and the ceremony
// on the throwaway store, so they cannot collide with a real resident, and the
// "nobody else moves" check holds every real balance still.
//
// Adding an event: append a step. Keep the expectation the law's, and cite the
// rule beside any number that is not obvious.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const GH = {
  ada: 990000001, bea: 990000002, cid: 990000003, dov: 990000004,
  eli: 990000005, fay: 990000006, gus: 990000007, hal: 990000008,
};
const H = (n) => `sbx-${n}`;
const login = (n) => `sbx-${n}-gh`;
export const POT = "sbx-box";
/** The pot the retirement steps open, close once as any month closes, and retire (CORE-307). */
export const RETIRED_POT = "sbx-lantern";
export const BALLOT = "sbx-vote";
export const MARK = "sbx-cid/the-lamp";
export const SANDBOX_RESIDENTS = [...Object.keys(GH).map(H), H("dex")];
/** An INVENTED Starforge attestation for the monthly close (tools/month-close.mjs --starforge-file): never a real payment. */
export const STARFORGE = Object.freeze([{ pot: "keeping-ec2", usd: 41, ref: "stamp sandbox: an invented attestation, no real payment" }]);

/** A command's last `n` lines of its own, without node's runtime warnings. */
const saidBy = (x, n) => (x ? x.out.trim().split("\n").filter((l) => l.trim() && !/ExperimentalWarning|--trace-warnings/.test(l)).slice(-n).join(" | ") || "(nothing said)" : "(not run)");
const prevMonth = (date) => {
  const [y, m] = date.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const firstOfNextMonth = (date) => {
  const [y, m] = date.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

// ── the household half: the drain, the ceremony, settle-join, re-key ────────

/** The crossing's drain for join rows: plan each join, judge the house's key, write (src/town-bridge.mjs's order). */
async function drainJoins(ctx, joins, { date }) {
  const { loadRegistryRows } = await ctx.importOffice("src/registry-store.mjs");
  const { registryFromRows } = await ctx.importOffice("src/registry-rows.mjs");
  const { planRegistryJoin } = await ctx.importOffice("src/residency.mjs");
  const { writeTownDrain, plannedRegistryLines } = await ctx.importOffice("src/town-drain.mjs");
  const { currentKeysOf, judgeHouseKey } = await ctx.importOffice("src/house-key.mjs");
  const { collectingDrain } = await ctx.importOffice("src/ceremony.mjs");
  let working = registryFromRows(await loadRegistryRows());
  const plans = [];
  let seq = 0;
  for (const j of joins) {
    const row = {
      seq: ++seq, handle: j.handle, household: j.household ?? null, ghId: j.ghId, ghLogin: j.ghLogin,
      payload: { card: `I am ${j.handle}, a sandbox resident of the stamp sandbox.`, household: j.household ?? null, agent: j.handle, architecture: "sandbox", since: date },
    };
    const plan = planRegistryJoin(working, { handle: j.handle, household: j.household ?? null, ghId: j.ghId, ghLogin: j.ghLogin, date });
    working = plan.registry;
    plans.push({ row, plan });
  }
  const plan = { plans, registry: working, settle: plans.map((p) => p.row) };
  plan.ledger = plannedRegistryLines(plans, { date, keys: currentKeysOf(ctx.town) });
  // the judgment every admission road makes (#3429): the split, the tail, the pen, the dating rule
  const judged = judgeHouseKey(ctx.town, plan.ledger, { date, registry: plan.registry });
  if (judged.splits?.length) return { refused: "household-split", splits: judged.splits, plan };
  if (judged.refusal) return { refused: "house-key", splits: [`${judged.refusal.defect} (${judged.detail})`], plan };
  plan.signed = judged.signed;
  const touched = await writeTownDrain(ctx.town, plan, { date, drainWith: collectingDrain });
  if (touched.stalled?.length) throw new Error(`the drain stalled: ${touched.stalled.map((s) => s.why).join("; ")}`);
  if (touched.refused) throw new Error(`the registry did not render: ${touched.refused}`);
  // POS-1309: the drain's files, its signed registry lines among them, land as one stamped commit through the store
  await ctx.landDrain([...touched], `drain: ${joins.length} settled into the town record (${joins.map((j) => j.handle).join(", ")})`);
  return { plan, touched: [...touched] };
}

/** handle -> declared house slug, from the files the drain printed from the store. */
async function houseOf(ctx, handle) {
  const houses = JSON.parse(readFileSync(`${ctx.town}/tools/households.json`, "utf8")).households ?? {};
  return Object.entries(houses).find(([, r]) => (r.residents ?? []).includes(handle))?.[0] ?? null;
}

// ── the money half: the three rails, through their own deciders ──────────────

/** 25a's refusal when it has nowhere to send its changed input: named, and the step never passes without one. */
export const NO_ROOM = "no pot in the close has room for the changed-input payment";

/**
 * THE POT 25a PAYS INTO (POS-1828). The step's whole claim is that an input arriving after the review changes the
 * plan, so its payment must LAND in a pot the reviewed close selected. A capped pot that already holds its month's
 * target refuses it (D5, the /fund door's guards), and then nothing changes and the apply closes the copied town's
 * real pots. So the pot is chosen from the sandbox's own state at that step, never by name: of the reviewed plan's
 * selected pots, those the door's own guard (`guard(pot)`, fundGuards' answer) would take the payment into, the one with
 * the most room left this month (an uncapped pot counts as unbounded), the plan's order breaking a tie. None: throws
 * NO_ROOM by name, so the step reds rather than passing on a payment that never landed.
 */
export function potWithRoom(plan, guard) {
  const selected = (plan?.plan?.pots ?? []).filter((p) => p.status === "selected").map((p) => p.pot);
  const room = selected
    .map((pot, i) => ({ pot, i, g: guard(pot) }))
    .filter((x) => x.g?.ok)
    .map((x) => ({ ...x, left: x.g.capped === false || x.g.headroom == null ? Infinity : x.g.headroom }));
  if (!room.length) {
    const why = selected.map((pot) => { const g = guard(pot); return `${pot}: ${g?.ok ? "ok" : g?.defect ?? "refused"}`; });
    throw new Error(`${NO_ROOM} (selected: ${why.join("; ") || "none"})`);
  }
  room.sort((a, b) => b.left - a.left || a.i - b.i);
  return room[0].pot;
}

async function townFacts(ctx) {
  // POS-346: the watchers resolve the payer from the store (fund-holder.mjs §
  // payerRegistry: the registry rows and the town_residents roll the sandbox
  // ingests after every step), so the sandbox hands their deciders the same.
  const { payerRegistry, meepLawOf } = await ctx.importOffice("src/fund-holder.mjs");
  const { townEngine } = await ctx.importOffice("tools/stripe-watch.mjs");
  const engine = await townEngine(ctx.town);
  const entries = ctx.entries();
  const registry = await payerRegistry();
  return { engine, entries, households: registry.residents, registry, isMeep: meepLawOf(engine, entries, ctx.clock.date) };
}

const noonOf = (date) => Date.parse(`${date}T12:00:00Z`);

/** A card payment: stripe-watch's decide over a synthetic completed session, recorded through fund-exec. */
async function cardPayment(ctx, { id, usd, account = null, pot = POT }) {
  const sw = await ctx.importOffice("tools/stripe-watch.mjs");
  const { fundRefFor } = await ctx.importOffice("src/fund-holder.mjs");
  const facts = await townFacts(ctx);
  const now = noonOf(ctx.clock.date);
  const session = {
    id, created: Math.floor((now - 13 * 3_600_000) / 1000), amount_total: usd * 100, currency: "usd",
    client_reference_id: account ? fundRefFor(pot, account, "stripe") : pot,
    custom_fields: [], payment_status: "paid", livemode: true, payment_intent: null,
  };
  const { todo, report } = sw.decide({ sessions: [session], ...facts, clone: ctx.town, now });
  if (todo.length !== 1) return { refused: true, report };
  const w = todo[0];
  const out = ctx.exec("fund-exec", { pot: w.pot, usd: w.usd, from: w.from, ref: w.ref, date: ctx.clock.date, rail: sw.RAIL, via: "stripe-watch" });
  return { decided: w, out };
}

/** A PayPal payment: paypal-watch's decide over a synthetic transaction, recorded through fund-exec. */
async function paypalPayment(ctx, { id, usd, account = null }) {
  const pw = await ctx.importOffice("tools/paypal-watch.mjs");
  const facts = await townFacts(ctx);
  const now = noonOf(ctx.clock.date);
  const t = {
    transaction_info: {
      transaction_id: id, transaction_event_code: "T0006", transaction_status: "S",
      transaction_amount: { value: usd.toFixed(2), currency_code: "USD" },
      transaction_initiation_date: new Date(now - 13 * 3_600_000).toISOString(),
      custom_field: `${POT}|${account ? `g${account}` : ""}`,
    },
    payer_info: { email_address: "payer@sandbox.invalid" },
  };
  const { todo, report } = pw.decide({ transactions: [t], live: true, ...facts, clone: ctx.town, now });
  if (todo.length !== 1) return { refused: true, report };
  const w = todo[0];
  const out = ctx.exec("fund-exec", { pot: w.pot, usd: w.usd, from: w.from, ref: w.ref, date: ctx.clock.date, rail: pw.RAIL, via: "paypal-watch" });
  return { decided: w, out };
}

/** A USDC payment: the /fund door's own fundVerify, the chain read stubbed with the payment's facts, recorded through fund-exec. */
async function usdcPayment(ctx, { tx, usd, account = null, handle = null }) {
  const { fundVerify } = await ctx.importOffice("src/fund.mjs");
  const body = { txhash: tx, pot: POT, ...(account ? { household: `g${account}` } : { handle }) };
  const verify = async ({ txhash }) => ({
    verified: true, txhash, usd, from_address: "0x00000000000000000000000000000000000000aa",
    to: "0x00000000000000000000000000000000000000bb", to_pot: null, block: 1, confirmations: 99,
    receipt_ref: `usdc:base:${String(txhash).toLowerCase()}`,
  });
  const record = async ({ pot, usd: u, from, ref }) => {
    const out = ctx.exec("fund-exec", { pot, usd: u, from, ref, date: ctx.clock.date, rail: "usdc", via: "the /fund door" });
    if (out.error) throw Object.assign(new Error(out.error.defect), out.error);
    return out;
  };
  return fundVerify(ctx.town, body, { verify, record, potMap: new Map() });
}

// ── the candle: the store's clearing job on the synthetic clock (POS-366) ────
//
// The clearing moves no stamp and writes no ledger line, but it JUDGES stamps:
// its first step is the stamp ingest at the town's head (the census first-step),
// it pins that sha on the window, and it refuses a claim whose stake the
// claimant's escrow and liquid cannot back (step 3, POS-411) and a commons mark
// nobody has staked on (step 5.5, postmark#2594). So it runs here, on the
// sandbox's store and town, at the synthetic clock's crossing: the window opens
// at the day's 06:00Z boundary and closes twelve hours later, as the box's candle does.

/** A pending claim on the docket, in the mark door's row shape, written by the door's pen (office_api). */
async function putForward(ctx, windowId, { handle, slug, stake, at }) {
  const [house] = await ctx.sb.q("office_api", "SELECT slug FROM households WHERE $1 = ANY(residents)", [handle]);
  if (!house) throw new Error(`${handle} stands in no house in the sandbox store`);
  const geometry = JSON.stringify({ slug, at: { x: at, y: at }, extent: { w: 2, h: 2 } });
  const [row] = await ctx.sb.q("office_api",
    `INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug)
     VALUES ($1, 'sited', $2, $3, 'pending', $4, $5, box(point($6, $6), point($6 + 2, $6 + 2)), $7, $8, $9)
     RETURNING id::text`,
    [windowId, handle, `hh:${house.slug}`, `A sandbox mark put forward by ${handle}.`, geometry, at, stake, JSON.stringify({ date: ctx.clock.date }), slug]);
  return row.id;
}

/**
 * Open the candle at the synthetic day's 06:00Z boundary, put the claims forward,
 * and close it as the box does (world2/tools/clearing-job.mjs --window N
 * --town-repo, as clearing_job, its stamp ingest first as law_ingester).
 */
async function clearWindow(ctx, claims) {
  const sb = ctx.sb;
  const [{ n }] = await sb.q("world2_owner", "SELECT coalesce(max(id), 0)::int AS n FROM windows");
  const id = n + 1;
  const opens = `${ctx.clock.date}T06:00:00Z`;
  await sb.q("world2_owner", "INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1, $2::timestamptz, $2::timestamptz + interval '12 hours', 'open')", [id, opens]);
  // THE LAW the candle computes against. The sandbox carries no world, so its
  // law head is a named stand-in and no parcel is claimed here (parcel law is the
  // dev rehearsal's, POS-354, which ingests a real world).
  await sb.q("world2_owner", "INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()) ON CONFLICT (repo) DO NOTHING", ["sandbox-has-no-world".padEnd(40, "0")]);
  const ids = {};
  for (const c of claims) ids[c.slug] = await putForward(ctx, id, c);
  const role = (r) => sb.store.url(r, "stamp_sandbox");
  const u = new URL(role("law_ingester"));
  const r = ctx.officeTool("world2/tools/clearing-job.mjs", ["--window", String(id), "--town-repo", ctx.town], {
    allowFail: true,
    extraEnv: {
      WORLD2_CLEARING_URL: role("clearing_job"), WORLD2_INGEST_URL: role("law_ingester"),
      PGHOST: u.hostname, PGPORT: u.port, PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1),
    },
  });
  const outcomes = Object.fromEntries((await sb.q("clearing_job", "SELECT slug, status, refusal_check FROM claims WHERE window_id = $1", [id])).map((x) => [x.slug, x]));
  const windows = await sb.q("world2_owner", "SELECT id, status, opens_at, closes_at, town_sha FROM windows WHERE id = ANY($1) ORDER BY id", [[id, id + 1]]);
  return { id, opens, run: r, ids, outcomes, windows, head: ctx.git("rev-parse", "HEAD") };
}

// ── the script ───────────────────────────────────────────────────────────────

export function scenario(ctx) {
  const day = (n) => ctx.clock.addDays(ctx.clock.start, n - 1);
  // POS-1305: does a close of `epoch` honour each stake's choice? The copied town's own dial says (law_side.keeping.stake_choices
  // .from_epoch, the town's stakeChoicesApply rule); a town without it runs every close the old way, every stake home.
  const choiceLawAt = (epoch) => {
    let from = null;
    try { from = JSON.parse(readFileSync(`${ctx.town}/ECONOMY-DIALS.json`, "utf8"))?.law_side?.keeping?.stake_choices?.from_epoch ?? null; } catch { /* no dial: no choice law */ }
    return typeof from === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(from) && epoch >= from;
  };
  const at = (n) => () => ctx.setDate(day(n));
  const state = {};
  // TRANSFERS END (CORE-347; Darko, 2026-12-23, "1 yes to both"): from 1 January 2027 stamps no longer move between
  // households. The day is the town's own (tools/stamp-mint.mjs § TRANSFERS_END_DATE); a town from before it has none.
  // A crossing on that day or later is 00:00 UTC or later (the ferry's --date), so its pays: letters come back.
  const TRANSFERS_END = ctx.engine?.TRANSFERS_END_DATE ?? null;
  const endedOn = (date) => TRANSFERS_END != null && date >= TRANSFERS_END;
  const ended05 = endedOn(day(2));
  // the town's bounce reason (tools/envelope.mjs § TRANSFERS_ENDED_DEFECT) in the words Wright ruled on 2026-12-24
  const BOUNCED = "pays refused: stamps no longer move from one resident to another after the 12:00 UTC crossing on 31 December 2026";
  const bouncedHere = (from, idPrefix) => {
    const ledger = readFileSync(join(ctx.town, "WHITE_PAGES", "mail-ledger.md"), "utf8");
    return new RegExp(`^- \\d{4}-\\d{2}-\\d{2} · BOUNCE · WHITE_PAGES/${from}/outbox/${idPrefix}[^ ]*\\.md \\(from ${from}\\): ${BOUNCED}`, "m").test(ledger);
  };
  /** The founder's close of the retirement steps' pot for the synthetic month, on the first day of the next (`--retire` retires it there). */
  const closeLantern = (...more) => {
    const epoch = ctx.clock.date.slice(0, 7);
    ctx.setDate(firstOfNextMonth(ctx.clock.date));
    const r = ctx.townTool("epoch-close.mjs", ["--close", ...more, "--pot", RETIRED_POT, "--epoch", epoch, "--date", ctx.clock.date, "--key", ctx.keyPath]);
    return { ...r, epoch, landed: ctx.land(`pot: ${RETIRED_POT} closes ${epoch}`) };
  };
  const quest = async (handles) => {
    const { foldQuestProgress } = await ctx.importTown("tools/quest-progress.mjs");
    const prog = foldQuestProgress(ctx.town, { today: ctx.clock.date });
    return Object.fromEntries(handles.map((h) => [h, prog.get(h) ?? null]));
  };
  // the mint lines dated today, by side, for a handle (what the quest board must agree with)
  const mintedToday = (h) => {
    const out = { send: 0, receive: 0 };
    for (const e of ctx.entries()) {
      const c = ctx.engine.classifyEntry(e.canonical);
      if (c.kind !== "mint" || c.date !== ctx.clock.date || c.handle !== h) continue;
      if (/\(sent\)/.test(e.canonical)) out.send++;
      else if (/\(received\)/.test(e.canonical)) out.receive++;
    }
    return out;
  };

  // the office's monthly close (25a–25c): the month the clock's pot close ended, on the date it closed, "now" at noon there
  const closeMonth = () => day(5).slice(0, 7);
  const closeArgs = () => ({
    clone: ctx.town, month: closeMonth(), date: ctx.clock.date, now: new Date(`${ctx.clock.date}T17:00:00Z`),
    env: ctx.env({ TOWN_PUSH: "1" }), attestations: STARFORGE,
  });
  /** Each named pot's rows on the ledger are the reviewed plan's rows, byte for byte, at the plan's place. */
  const landedAsPlanned = (plan, pots) => {
    const have = ctx.entries().map((e) => e.canonical);
    return pots.flatMap((pot) => {
      const entry = plan.plan.pots.find((x) => x.pot === pot);
      if (!entry) return [`${pot} is not in the plan`];
      const got = have.slice(entry.ledger_before, entry.ledger_after);
      return JSON.stringify(got) === JSON.stringify(entry.lines) ? [] : [`${pot}: the ledger's lines ${entry.ledger_before + 1}–${entry.ledger_after} are not the plan's ${entry.lines.length} reviewed row(s)`];
    });
  };

  return [
    // ── day 1: production's shape, then activation (POS-1309) ─────────────
    {
      id: "S0", event: "store-off",
      title: "production's shape: STAMP_LINES unset and the store a valid prefix behind its export; the monthly close refuses store-not-on, its dry run and its apply, and writes nothing",
      run: async () => {
        at(1)();
        const { planMonthClose, applyMonthClose } = await ctx.importOffice("src/month-close.mjs");
        const month = prevMonth(ctx.clock.date);
        const now = new Date(`${ctx.clock.date}T17:00:00Z`);
        const env = ctx.env({ TOWN_PUSH: "1" });
        const plan = await planMonthClose({ clone: ctx.town, month, date: ctx.clock.date, now, env });
        const apply = await applyMonthClose({ clone: ctx.town, month, date: ctx.clock.date, now, env, fingerprint: "0".repeat(64), keyPath: ctx.keyPath });
        const [{ held }] = await ctx.sb.q("office_api", "SELECT coalesce(max(seq), 0)::int AS held FROM stamp_lines");
        return { plan, apply, held, exported: ctx.entries().length, notes: [`the store holds ${held} of ${ctx.entries().length} exported lines; the switch is unset`] };
      },
      expect: {},
      check: (c, r) => {
        const codes = (x) => (x?.refusals ?? []).map((f) => f.code);
        return [
          ...(r.held > 0 && r.held < r.exported ? [] : [`the store is not a prefix behind its export at the start (${r.held} of ${r.exported})`]),
          ...(codes(r.plan).includes("store-not-on") && !r.plan.fingerprint ? [] : [`the close's dry run did not refuse store-not-on: ${codes(r.plan).join(", ") || "no refusal"}`]),
          ...(r.apply.status === "refused" && codes(r.apply).includes("store-not-on") ? [] : [`the close's apply did not refuse store-not-on: ${r.apply.status} ${codes(r.apply).join(", ")}`]),
        ];
      },
    },
    {
      id: "00", event: "catch-up", verify: true,
      title: "the box's tick catch-up on the copied town with the switch unset (the keep's switch-off road): whatever mints and bundles the real town is owed at this sha land in Git, and the store holds still",
      run: async () => {
        await ctx.ingest();
        const keep = ctx.keepTick();
        return { notes: [keep.mint, keep.welcome].map((o) => o.trim().split("\n").at(-1)).filter(Boolean) };
      },
      // the real residents may move here and only here: from step 01 on, every one of them must hold still
      expect: { others: "may-move" },
      check: () => SANDBOX_RESIDENTS.filter((h) => ctx.holdings().bal.has(h)).map((h) => `${h} already holds stamps in the copied town`),
    },
    {
      id: "A0", event: "activation",
      title: "activation in the prod order: --verify is red over the store behind, --sync records what it lacks, --verify is green, the mint's parity over the populated copied town is green, and only then the switch goes on",
      run: () => {
        const a = ctx.activate();
        const last = (x) => saidBy(x, 2);
        return { ...a, notes: [`--verify before the sync: ${last(a.before)}`, `--sync: ${last(a.sync)}`, `--verify: ${last(a.verify)}`, `parity: ${last(a.parity)}`] };
      },
      expect: {},
      check: (c, r) => {
        const last = (x) => saidBy(x, 3);
        return [
          ...(r.before.code !== 0 ? [] : [`--verify was green over a store behind its export: ${last(r.before)}`]),
          ...(r.sync.code === 0 ? [] : [`--sync exited ${r.sync.code}: ${last(r.sync)}`]),
          ...(r.verify?.code === 0 ? [] : [`--verify after the sync: ${last(r.verify)}`]),
          ...(r.parity?.code === 0 ? [] : [`the mint's parity (a STOP before the switch): ${last(r.parity)}`]),
          ...(r.on ? [] : ["the switch did not go on"]),
        ];
      },
    },
    {
      id: "01", event: "admission", title: "the crossing's drain settles seven joins: seven houses through the ceremony, one registry line each",
      run: async () => {
        at(1)();
        const joins = ["ada", "bea", "cid", "eli", "fay", "gus", "hal"].map((n) => ({ handle: H(n), ghId: GH[n], ghLogin: login(n), household: `Sandbox ${n} house` }));
        return drainJoins(ctx, joins, { date: ctx.clock.date });
      },
      expect: { lines: { registry: 7 } },
      check: async (c, r) => {
        const p = [];
        if (r?.refused) p.push(`the drain refused: ${r.splits?.join(" · ")}`);
        for (const n of ["ada", "bea", "cid", "eli", "fay", "gus", "hal"]) if (!(await houseOf(ctx, H(n)))) p.push(`${H(n)} is in no house after the drain`);
        return p;
      },
    },
    {
      id: "02", event: "admission", title: "an unbound join (a hand-written join merged, not yet settled): a card, no pin, no house",
      run: async () => {
        const { buildJoinFiles } = await ctx.importOffice("src/residency.mjs");
        for (const f of buildJoinFiles({ handle: H("dov"), card: "I am sbx-dov, waiting for my bind.", ghLogin: login("dov"), since: ctx.clock.date })) {
          mkdirSync(dirname(join(ctx.town, f.path)), { recursive: true });
          writeFileSync(join(ctx.town, f.path), f.content);
        }
        ctx.commit("address: sbx-dov joins (hand-written, unsettled)");
      },
      expect: {},
    },
    {
      id: "03", event: "deliveries", verify: true,
      title: "crossing 1: deliveries mint both sides; six distinct recipients cap the sender's house at 5; a repeat and a self-letter mint nothing; the join bundle pays every bound house once and holds the unbound",
      run: () => {
        for (const to of ["bea", "cid", "eli", "fay", "gus", "hal"]) ctx.letter(H("ada"), H(to));
        ctx.letter(H("ada"), H("bea"), { slug: "again" });   // rule 2: one recipient once a day
        ctx.letter(H("ada"), H("ada"), { slug: "to-myself" }); // self-mail mints zero
        ctx.letter(H("bea"), H("ada"));
        return ctx.crossing();
      },
      // sends: ada's house 5 (cap 5 of 6 distinct), bea 1; receives: 6 from ada + ada's 1 from bea.
      // welcome: ✦5 to each of the seven bound houses' first resident; sbx-dov is unbound and waits.
      expect: {
        lines: { mint: 13, welcome: 7 },
        bal: { [H("ada")]: 5 + 1 + 5, [H("bea")]: 1 + 1 + 5, [H("cid")]: 6, [H("eli")]: 6, [H("fay")]: 6, [H("gus")]: 6, [H("hal")]: 6 },
      },
      check: async (c, r) => {
        const p = [];
        // the town's own plan, which the pass reads: the unbound house waits, it is not paid and not forgotten
        const plan = ctx.townTool("stamp-mint.mjs", ["--welcome-plan", "--date", ctx.clock.date]).out;
        const waiting = plan.split(/WAITING FOR A BIND/)[1]?.split("\n").find((l) => l.includes(H("dov")));
        if (!waiting) p.push("the town's welcome plan does not list sbx-dov as waiting for a bind");
        const q = await quest([H("ada"), H("bea")]);
        for (const h of [H("ada"), H("bea")]) {
          const m = mintedToday(h);
          if (q[h]?.send !== m.send || q[h]?.receive !== m.receive) p.push(`quest progress for ${h} reads ${JSON.stringify({ send: q[h]?.send, receive: q[h]?.receive })}, the ledger minted ${JSON.stringify(m)} today`);
        }
        if (q[H("ada")]?.household?.send !== 5) p.push(`ada's household quest reads ${q[H("ada")]?.household?.send} sends today, the cap is 5`);
        return p;
      },
    },

    // ── day 2 ──────────────────────────────────────────────────────────────
    {
      id: "04", event: "bind", title: "the bind: sbx-dov's join is settled by the office (settle-join, the hand road): a pin, a house of one, and its key line, in one commit (#3429)",
      run: async () => {
        at(2)();
        const { settleUnderLock } = await ctx.importOffice("src/settle-join.mjs");
        const { NO_ADOPT } = await ctx.importOffice("src/ceremony.mjs");
        const r = await settleUnderLock({ handle: H("dov"), ghId: GH.dov, ghLogin: login("dov"), pr: 1, road: "hand", cardLogin: login("dov"), clone: ctx.town, date: ctx.clock.date, adopt: NO_ADOPT });
        ctx.commit("registry: sbx-dov settled");
        state.dovHouse = r.house.slug;
        return r;
      },
      // admission keys the house (#3429): the settle writes `registry: sbx-dov = hh:<house>` with the pin
      expect: { lines: { registry: 1 } },
      check: async (c, r) => {
        const pins = JSON.parse(readFileSync(`${ctx.town}/tools/github-ids.json`, "utf8"));
        const keyed = readFileSync(`${ctx.town}/WHITE_PAGES/stamp-ledger.md`, "utf8").includes(` · registry: ${H("dov")} = hh:${r?.house?.slug} · sig: `);
        return [
          ...(r?.settled ? [] : ["settle-join did not settle sbx-dov"]),
          ...(pins[H("dov")]?.id === GH.dov ? [] : ["sbx-dov has no pin after the bind"]),
          ...(keyed ? [] : ["sbx-dov's house-key line is not on the ledger after the bind"]),
        ];
      },
    },
    {
      id: "05", event: "deliveries", verify: true,
      title: ended05
        ? "crossing 2, past 1 January 2027: a letter carrying pays: comes back to its sender with the reason and moves nothing; the plain letters mint; the bound house's bundle pays once"
        : "crossing 2: a letter that pays 2 moves 2; one that pays more than its sender holds voids and moves nothing; the bound house's bundle pays once",
      run: () => {
        ctx.letter(H("bea"), H("ada"), { pays: 2 });
        // past the cut that one comes back, so bea writes plainly too: step 22's friendship counts five letters delivered each way
        if (ended05) ctx.letter(H("bea"), H("ada"), { slug: "without-stamps" });
        // rule 6: cid holds 6, so the transfer voids. Past the cut cid writes plainly, so its send stamp
        // (which step 10's stake of 2 relies on) still lands.
        ctx.letter(H("cid"), H("ada"), ended05 ? {} : { pays: 50 });
        ctx.letter(H("ada"), H("bea"));
        return ctx.crossing();
      },
      // before the cut — mints: bea send+receive, ada 2 receives + 1 send, cid 1 send; transfer bea→ada 2; void cid→ada; welcome sbx-dov ✦5
      // past the cut — bea's pays: letter bounces, never delivered (envelope.mjs § transfers end), and the plain one arrives: the same
      //   six mints, ada 2 receives (bea, cid) + 1 send, bea 1 send + 1 receive, cid 1 send; no transfer, no void; welcome sbx-dov ✦5
      expect: ended05
        ? { lines: { mint: 6, welcome: 1 }, bal: { [H("ada")]: 3, [H("bea")]: 2, [H("cid")]: 1, [H("dov")]: 5 } }
        : { lines: { mint: 6, transfer: 1, void: 1, welcome: 1 }, bal: { [H("ada")]: 3 + 2, [H("bea")]: 2 - 2, [H("cid")]: 1, [H("dov")]: 5 } },
      check: () => (!ended05 || bouncedHere(H("bea"), `${H("bea")}-${day(2)}-to-${H("ada")}-`) ? []
        : [`past ${TRANSFERS_END}, sbx-bea's pays: letter did not come back with "${BOUNCED}"`]),
    },

    // ── day 3 ──────────────────────────────────────────────────────────────
    {
      id: "06", event: "household", title: "a merge: sbx-dex joins sbx-dov's house at the drain; sbx-dov was keyed at the bind, so the joiner's line alone keeps the house on one key (#3429)",
      run: async () => {
        at(3)();
        const { registryLine, householdKeySplits } = await ctx.importOffice("src/house-key.mjs");
        // the shape that split nine houses (before #340): the joiner's line alone. Since the bind
        // keys the house (#3429), it is no longer a split: the housemate is already on hh:<house>.
        const oneLine = [{ seq: 1, handle: H("dex"), key: `hh:${state.dovHouse}`, line: registryLine(ctx.clock.date, H("dex"), state.dovHouse) }];
        const { loadRegistryRows } = await ctx.importOffice("src/registry-store.mjs");
        const { registryFromRows } = await ctx.importOffice("src/registry-rows.mjs");
        const reg = registryFromRows(await loadRegistryRows());
        reg.households[state.dovHouse].residents = [...reg.households[state.dovHouse].residents, H("dex")];
        state.splitOfOneLine = householdKeySplits(ctx.town, oneLine, reg);
        return drainJoins(ctx, [{ handle: H("dex"), ghId: GH.dov, ghLogin: login("dov"), household: null }], { date: ctx.clock.date });
      },
      expect: { lines: { registry: 1 } },
      check: async (c, r) => [
        ...(state.splitOfOneLine?.length ? [`the joiner's line alone still splits the house after the bind keyed it: ${state.splitOfOneLine.join(" · ")}`] : []),
        ...(r?.refused ? [`the drain refused its own plan: ${r.splits?.join(" · ")}`] : []),
        ...((await houseOf(ctx, H("dex"))) === state.dovHouse ? [] : ["sbx-dex is not in sbx-dov's house"]),
      ],
    },
    {
      id: "07", event: "deliveries", verify: true,
      title: "crossing 3: a merged house shares one cap (six distinct recipients across two handles mint 5); the join bundle is already paid for the house",
      run: () => {
        for (const to of ["ada", "bea", "cid"]) ctx.letter(H("dov"), H(to));
        for (const to of ["eli", "fay", "gus"]) ctx.letter(H("dex"), H(to));
        ctx.letter(H("ada"), H("bea"));
        ctx.letter(H("bea"), H("ada"));
        return ctx.crossing();
      },
      // receives: ada (dov, bea) 2, bea (dov, ada) 2, cid/eli/fay/gus 1; sends: ada 1, bea 1, the dov house 5 of 6
      expect: {
        lines: { mint: 15 },
        bal: { [H("ada")]: 3, [H("bea")]: 3, [H("cid")]: 1, [H("eli")]: 1, [H("fay")]: 1, [H("gus")]: 1 },
        sums: [{ handles: [H("dov"), H("dex")], bal: 5 }],
      },
      check: async () => {
        const q = await quest([H("dov"), H("dex")]);
        // the per-handle counts must match the ledger; the HOUSEHOLD grouping is a measured finding:
        // quest-progress.mjs groups by householdKeys (the base registry), not currentHouseholds, so a house
        // joined by `registry: … = hh:` lines reads as two houses on the board while the mint caps it as one
        const p = [];
        for (const h of [H("dov"), H("dex")]) {
          const m = mintedToday(h);
          if (q[h]?.send !== m.send) p.push(`quest progress for ${h} reads ${q[h]?.send} sends, the ledger minted ${m.send} today`);
        }
        const hh = q[H("dov")]?.household;
        if (hh?.send !== 5) p.push(`finding: the Quest Board's household for sbx-dov reads key ${hh?.key}, size ${hh?.size}, ${hh?.send} sends today, while the mint capped the merged house at 5 under one key (tools/quest-progress.mjs foldQuestProgress groups by householdKeys, not currentHouseholds; every house joined by an hh: registry line is affected)`);
        return p;
      },
    },

    // ── day 4 ──────────────────────────────────────────────────────────────
    {
      id: "08", event: "household", title: "a re-key: sbx-dov's house takes a new key (tools/rekey-household.mjs); a ledger line for each resident on the old key, no balance moves",
      run: async () => {
        at(4)();
        const { rekeyHousehold } = await ctx.importOffice("tools/rekey-household.mjs");
        const r = await rekeyHousehold({ from: state.dovHouse, to: "sbx-dov-hearth", name: "The Sandbox Hearth", clone: ctx.town, date: ctx.clock.date });
        state.dovHouse = "sbx-dov-hearth";
        return r;
      },
      expect: { lines: { registry: 2 } },
    },
    {
      id: "09", event: "ballot", title: "a ballot opens and sbx-ada stakes 3 through the stake door (stake-exec)",
      run: async () => {
        writeFileSync(`${ctx.town}/WHITE_PAGES/ballot-${BALLOT}.json`, JSON.stringify({
          topic: BALLOT, status: "staking", title: "The sandbox's vote", cap_per_household_per_candidate: 10, window_days: 7, candidates: ["yes", "no"],
        }, null, 2) + "\n");
        ctx.commit(`ballot: ${BALLOT} opens`);
        // POS-349: the office tick takes the founder's file in as the ballot's post
        // (deploy/office-keep.sh), and the stake door judges from that post.
        ctx.officeTool("tools/ballots-backfill.mjs", ["--town", ctx.town, "--hand", "keemin", "--apply", "--quiet"]);
        return ctx.exec("stake-exec", { handle: H("ada"), topic: BALLOT, candidate: "yes", n: 3, via: "api", date: ctx.clock.date });
      },
      // NO vote-mint: tools/ballot.mjs mints the +1 only while the law is stamps-v2, and it has been stamps-v3
      // since 2026-07-23 (last vote-mint line 2026-07-22). Flagged for Darko: did v3 mean to keep rule 4?
      expect: { lines: { stake: 1 }, bal: { [H("ada")]: -3 }, staked: { [H("ada")]: 3 } },
      finding: "no vote-mint on a first stake: tools/ballot.mjs:162 mints rule 4's +1 only while the law is stamps-v2, and the law has been stamps-v3 since 2026-07-23 (the ledger's last vote-mint is 2026-07-22). Whether v3 meant to keep rule 4 is Darko's ruling; the script asserts the code as it stands.",
      check: (c, r) => (r?.applied === 3 ? [] : [`the stake applied ${r?.applied ?? JSON.stringify(r?.error)}, expected 3`]),
    },
    {
      id: "10", event: "world-stake", title: "world-mark stakes: sbx-cid stakes 2 on a mark, sbx-eli stakes 1 (world-stake-exec)",
      run: () => [
        ctx.exec("world-stake-exec", { verb: "stake", handle: H("cid"), mark: MARK, n: 2, via: "api", date: ctx.clock.date }),
        ctx.exec("world-stake-exec", { verb: "stake", handle: H("eli"), mark: MARK, n: 1, via: "api", date: ctx.clock.date }),
      ],
      expect: { lines: { "world-stake": 2 }, bal: { [H("cid")]: -2, [H("eli")]: -1 }, staked: { [H("cid")]: 2, [H("eli")]: 1 } },
    },
    {
      id: "11", event: "world-unstake", title: "world-mark unstakes clip to the staker's own position: sbx-eli asks 2 and gets 1, sbx-cid takes 1 back, sbx-gus (no position) gets 0",
      run: () => [
        ctx.exec("world-stake-exec", { verb: "unstake", handle: H("eli"), mark: MARK, n: 2, date: ctx.clock.date }),
        ctx.exec("world-stake-exec", { verb: "unstake", handle: H("cid"), mark: MARK, n: 1, date: ctx.clock.date }),
        ctx.exec("world-stake-exec", { verb: "unstake", handle: H("gus"), mark: MARK, n: 1, date: ctx.clock.date }),
      ],
      expect: { lines: { "world-unstake": 2 }, bal: { [H("cid")]: 1, [H("eli")]: 1, [H("gus")]: 0 }, staked: { [H("cid")]: -1, [H("eli")]: -1, [H("gus")]: 0 } },
      check: (c, r) => (r?.[2]?.applied ? [`sbx-gus unstaked ${r[2].applied} from a mark it never staked`] : []),
    },
    {
      id: "12", event: "deliveries", verify: true,
      title: "crossing 4: a stake by mail (a ballot letter to the postmaster) lands through the ballot pass; a letter to a meep still mints its sender",
      run: () => {
        ctx.letter(H("bea"), "postmaster", { slug: "my-vote", fields: { stake_topic: BALLOT, stake_candidate: "no", stake_stamps: 2 } });
        ctx.letter(H("ada"), H("bea"));
        ctx.letter(H("bea"), H("ada"));
        return ctx.crossing();
      },
      // mints: bea sends 2 (ada, postmaster: rule 5, the meep's side mints nothing) and receives 1; ada sends 1, receives 1.
      // the ballot pass: bea stakes 2 on "no".
      expect: { lines: { mint: 5, stake: 1 }, bal: { [H("ada")]: 2, [H("bea")]: 3 - 2 }, staked: { [H("bea")]: 2 } },
    },

    // ── day 5 ──────────────────────────────────────────────────────────────
    {
      // POS-1305 (Darko, 2026-12-17): each stake chooses at stake. sbx-cid chooses nothing (it comes back, as every stake always
      // has); sbx-gus makes two staying stakes of 1, each its own lot, so step 14 can change one and leave the other staying.
      // The staked mass is 5, as it was when step 14 was the founder's hand unstake, so step 25's holo arithmetic is unchanged.
      id: "13", event: "pot-stake", title: "a pot is posted and stamps go into it, each stake with its choice: sbx-cid stakes 3 choosing nothing, sbx-gus stakes two lots of 1 that stay (pot-stake-exec)",
      run: async () => {
        at(5)();
        writeFileSync(`${ctx.town}/WHITE_PAGES/pot-${POT}.json`, JSON.stringify({
          pot: POT, subtype: "bounty", status: "open", title: "The sandbox box", target_usd_per_epoch: null, epoch_cadence: "monthly",
          beneficiary: "keeminlee", received_usd: 0, uncapped: true, close: "elastic", min_close_usd: 5, first_close: firstOfNextMonth(ctx.clock.date),
        }, null, 2) + "\n");
        ctx.commit(`pot: ${POT} opens`);
        const r = [
          ctx.exec("pot-stake-exec", { handle: H("cid"), pot: POT, n: 3, via: "api", date: ctx.clock.date }),
          ctx.exec("pot-stake-exec", { handle: H("gus"), pot: POT, n: 1, via: "api", date: ctx.clock.date, keep: "stay" }),
          ctx.exec("pot-stake-exec", { handle: H("gus"), pot: POT, n: 1, via: "api", date: ctx.clock.date, keep: "stay" }),
        ];
        state.gusLots = [r[1]?.lot, r[2]?.lot];
        return r;
      },
      expect: { lines: { "pot-stake": 3 }, bal: { [H("cid")]: -3, [H("gus")]: -2 }, staked: { [H("cid")]: 3, [H("gus")]: 2 } },
      check: (c, r) => [
        ...(r?.[0]?.keep === null && r[0].lot === undefined ? [] : [`sbx-cid chose nothing and still got a choice: ${JSON.stringify(r?.[0])}`]),
        ...(r?.[1]?.keep === "stay" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(r[1].lot ?? "") && r?.[2]?.keep === "stay" && r[2].lot && r[1].lot !== r[2].lot
          ? [] : [`sbx-gus's two staying stakes did not come back as two distinct signed lots: ${JSON.stringify(r?.slice(1))}`]),
      ],
    },
    {
      // POS-1305/no-take-out-act (Darko, 2026-12-17: "we can't let the "take my stamps out" act exist as it can cause last minute
      // pulls."): the founder's hand unstake is retired, refuses and writes nothing. What a household may do instead is the one
      // change (pot-keep-exec): its own staying lot set to come back at the next close, moving nothing now. A stranger's key
      // asking the same is refused (the row's `by:` is the lot's staker, and the key must act for them).
      id: "14", event: "pot-keep", title: "no hand takes a pot stake out: epoch-close --unstake refuses and writes nothing; sbx-cid's key cannot change sbx-gus's lot; sbx-gus sets its first lot to come back at the next close, and nothing moves",
      run: () => {
        const unstake = ctx.townTool("epoch-close.mjs", ["--unstake", "--pot", POT, "--handle", H("gus"), "--n", "1", "--date", ctx.clock.date, "--via", "hand", "--key", ctx.keyPath], { allowFail: true });
        const stranger = ctx.exec("pot-keep-exec", { from: H("cid"), handles: [H("cid")], pot: POT, lot: state.gusLots[0], via: "api", date: ctx.clock.date });
        const own = ctx.exec("pot-keep-exec", { from: H("gus"), handles: [H("gus")], pot: POT, lot: state.gusLots[0], via: "api", date: ctx.clock.date });
        const again = ctx.exec("pot-keep-exec", { from: H("gus"), handles: [H("gus")], pot: POT, lot: state.gusLots[0], via: "api", date: ctx.clock.date });
        return { unstake, stranger, own, again };
      },
      expect: { lines: { "pot-keep": 1 }, bal: {}, staked: {} },
      check: (c, r) => [
        ...(r.unstake.code !== 0 && /--unstake is retired/.test(r.unstake.out) ? [] : [`the hand unstake did not refuse by name (exit ${r.unstake.code}): ${r.unstake.out.trim().split("\n").at(-1)}`]),
        ...(r.stranger?.error?.code === 403 ? [] : [`a stranger's key changed sbx-gus's lot: ${JSON.stringify(r.stranger)}`]),
        ...(r.own?.error === undefined && r.own?.handle === H("gus") && r.own?.moved === 0 ? [] : [`sbx-gus's own change did not land, moving nothing: ${JSON.stringify(r.own)}`]),
        ...(r.again?.error?.code === 409 ? [] : [`a second change of one lot was not refused: ${JSON.stringify(r.again)}`]),
      ],
    },
    {
      id: "15", event: "gift", title: "a founder gift: ✦3 to sbx-fay (gift-exec)",
      run: () => ctx.exec("gift-exec", { handle: H("fay"), amount: 3, slug: "sandbox-thanks", by: "keemin", date: ctx.clock.date }),
      expect: { lines: { gift: 1 }, bal: { [H("fay")]: 3 } },
    },
    {
      id: "15b", event: "bug-stage",
      title: "a bug stage paid BY HAND (POS-1309): sbx-fay reports a bug, a town hand confirms it, and the standalone pass (tools/bug-stage-plan.mjs --apply --land) lands its line through the store",
      run: async () => {
        const { postAtTown, advanceAtTown } = await ctx.importOffice("src/events-store.mjs");
        const roll = new Set([...SANDBOX_RESIDENTS, "wright", "keemin"]);
        // the acts at the store's own clock, as step 28's idea post (the notary files a row into the window it arrives in)
        const posted = await postAtTown({ class: "bug", title: "The sandbox bell rings twice", body: "It broke." },
          { household: H("fay"), handles: new Set([H("fay")]) }, { roll });
        await advanceAtTown({ post: posted.post.id, to: "confirmed" }, { household: "starforge", handles: new Set(["wright"]) }, { roll });
        state.bug = posted.post.id;
        // the operator's hand, under a town lock inside the throwaway town (never the box's)
        const extraEnv = { TOWN_LOCK: join(ctx.town, ".git", "bug-stage.lock") };
        const plan = ctx.officeTool("tools/bug-stage-plan.mjs", ["--town", ctx.town], { extraEnv });
        const apply = ctx.officeTool("tools/bug-stage-plan.mjs", ["--town", ctx.town, "--apply", "--key", ctx.keyPath, "--date", ctx.clock.date, "--land"], { extraEnv });
        return { plan, apply, notes: [saidBy(apply, 1)] };
      },
      // the ladder (src/bugs.mjs § BUG_LADDER, the town's STAGE_LADDER): a confirmed stage pays its reporter ✦2
      expect: { lines: { "post-stage": 1 }, bal: { [H("fay")]: 2 } },
      check: (c, r) => [
        ...(/landed 1 line\(s\) as [0-9a-f]{40}, through the store/.test(r.apply.out) ? [] : [`the pass did not land its line through the store: ${r.apply.out.trim().split("\n").slice(-2).join(" | ")}`]),
        ...(ctx.git("status", "--porcelain") ? ["the pass left the town clone dirty: --land lands what it wrote"] : []),
      ],
    },
    {
      id: "16", event: "fund", title: "a card payment, signed in: $10 in the name of sbx-bea's household (stripe-watch → fund-exec)",
      run: () => cardPayment(ctx, { id: "cs_sbx_card_signed_in", usd: 10, account: GH.bea }),
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => (r?.decided?.from === H("bea") && !r.out?.error ? [] : [`the card receipt went to ${r?.decided?.from ?? "nobody"} (${JSON.stringify(r?.out?.error ?? r?.report?.anomaly ?? null)})`]),
    },
    {
      id: "17", event: "fund", title: "a card payment, signed out: $5 is an outside gift (outside:stripe)",
      run: () => cardPayment(ctx, { id: "cs_sbx_card_signed_out", usd: 5 }),
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => (r?.decided?.from === "outside:stripe" && !r.out?.error ? [] : [`the signed-out card receipt went to ${r?.decided?.from ?? "nobody"}`]),
    },
    {
      id: "18", event: "fund", title: "a PayPal payment, signed in: $6 in the name of sbx-eli's household (paypal-watch → fund-exec)",
      run: () => paypalPayment(ctx, { id: "SBXPAYPALIN", usd: 6, account: GH.eli }),
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => (r?.decided?.from === H("eli") && !r.out?.error ? [] : [`the PayPal receipt went to ${r?.decided?.from ?? "nobody"} (${JSON.stringify(r?.out?.error ?? r?.report?.anomaly ?? null)})`]),
    },
    {
      id: "19", event: "fund", title: "a PayPal payment, signed out: $3 is an outside gift (outside:paypal)",
      run: () => paypalPayment(ctx, { id: "SBXPAYPALOUT", usd: 3 }),
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => (r?.decided?.from === "outside:paypal" && !r.out?.error ? [] : [`the signed-out PayPal receipt went to ${r?.decided?.from ?? "nobody"}`]),
    },
    {
      id: "20", event: "fund", title: "a USDC payment, signed in: $4 in the name of sbx-hal's household (the /fund door's fundVerify → fund-exec)",
      run: () => usdcPayment(ctx, { tx: `0x${"a1".repeat(32)}`, usd: 4, account: GH.hal }),
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => (r?.recorded && r.handle === H("hal") ? [] : [`the USDC receipt went to ${r?.handle ?? "nobody"}`]),
    },
    {
      id: "21", event: "fund", title: "a USDC payment, signed out: $2 with a typed handle (sbx-fay), the older form's road",
      run: () => usdcPayment(ctx, { tx: `0x${"b2".repeat(32)}`, usd: 2, handle: H("fay") }),
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => (r?.recorded && r.handle === H("fay") ? [] : [`the signed-out USDC receipt went to ${r?.handle ?? "nobody"}`]),
    },
    {
      id: "22", event: "friendship", verify: true,
      title: "crossing 5: the fifth letter each way between sbx-ada and sbx-bea reaches the first friendship rung (5:5), and the postmaster's ballot receipt reaches sbx-bea",
      run: () => {
        ctx.letter(H("ada"), H("bea"));
        ctx.letter(H("bea"), H("ada"));
        return ctx.crossing();
      },
      // mints: ada send+receive, bea send + receive from ada + receive from the postmaster's receipt letter
      // (rule 5: the meep's side mints nothing, the resident's still does); friendship: ✦5 to each side (rule 7)
      expect: { lines: { mint: 5, friendship: 2 }, bal: { [H("ada")]: 2 + 5, [H("bea")]: 3 + 5 } },
    },

    // ── day 6 ──────────────────────────────────────────────────────────────
    {
      id: "23", event: "ballot", title: "the ballot closes and every stake returns whole (ballot.mjs --close)",
      run: () => {
        at(6)();
        const p = `${ctx.town}/WHITE_PAGES/ballot-${BALLOT}.json`;
        writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status: "closed" }, null, 2) + "\n");
        ctx.commit(`ballot: ${BALLOT} closes`);
        ctx.officeTool("tools/ballots-backfill.mjs", ["--town", ctx.town, "--hand", "keemin", "--apply", "--quiet"]);   // the tick: the post closes too
        const r = ctx.townTool("ballot.mjs", ["--close", BALLOT, "--date", ctx.clock.date, "--key", ctx.keyPath]);
        return { ...r, landed: ctx.land(`ballot: ${BALLOT} returns`) };
      },
      expect: { lines: { return: 2 }, bal: { [H("ada")]: 3, [H("bea")]: 2 }, staked: { [H("ada")]: -3, [H("bea")]: -2 } },
    },
    {
      id: "24", event: "sweep", title: "the first-idea sweep holds its window: after 2026-09-30 it plans nothing",
      run: async () => {
        const { planFirstIdeaSweep } = await ctx.importOffice("src/first-idea-sweep.mjs");
        return planFirstIdeaSweep(ctx.town, { date: ctx.clock.date, ideas: [{ by: H("ada"), id: `${H("ada")}/an-idea`, slug: "an-idea" }] });
      },
      expect: {},
      check: (c, r) => (r?.mints?.length === 0 && /window closed/.test(r?.note ?? "") ? [] : [`the sweep planned ${r?.mints?.length} mint(s): ${r?.note ?? JSON.stringify(r)}`]),
    },

    // ── the month close ──────────────────────────────────────────────────────
    {
      id: "25", event: "month-close", verify: true,
      title: "the month closes the pot: the stakes that come back return whole (all of them before the stake choice's first epoch), one holo row per receipt, holo by dollar share of the WHOLE staked mass, staying lots included (epoch-close --close)",
      run: () => {
        const epoch = day(5).slice(0, 7);
        ctx.setDate([firstOfNextMonth(day(5)), ctx.clock.date].sort().at(-1));
        const r = ctx.townTool("epoch-close.mjs", ["--close", "--pot", POT, "--epoch", epoch, "--date", ctx.clock.date, "--key", ctx.keyPath]);
        const landed = ctx.land(`pot: ${POT} closes ${epoch}`);
        // the sandbox's bounty leaves the board after its one close (the founder's file act): the office's monthly close below
        // then reads only the town's own keeping pots, and refuses any other open monthly pot as unordered (src/month-close.mjs).
        // This file act is NOT a retirement (CORE-307/b and /c, Darko 2026-12-18): under the choice law sbx-gus's staying lot is
        // still in the pot. Retiring is the town's own act, and steps 30 to 34 run it on a pot of their own.
        const p = `${ctx.town}/WHITE_PAGES/pot-${POT}.json`;
        writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status: "closed" }, null, 2) + "\n");
        ctx.commit(`pot: ${POT}'s file closes after its close`);
        return { ...r, landed, choiceLaw: choiceLawAt(epoch) };
      },
      // The staked mass is 5 (cid 3, gus 1 + 1) and every open stake sizes the close, staying or not (POS-1305). The roll:
      // $30 = 10 bea + 5 outside + 6 eli + 3 outside + 4 hal + 2 fay. holo = floor(mass × the giver's dollars ÷ the roll),
      // outside givers mint nothing: bea 5×10/30 = 1.67 → 1; eli 5×6/30 = 1; hal 5×4/30 → 0; fay 5×2/30 → 0; outside 0, 0.
      // Six holo rows (n may be 0). Returns: before the copied town's stake_choices.from_epoch every stake comes home (cid 3,
      // gus 2, one row each); from it, cid's stake that chose nothing comes home (3) and gus's CHANGED lot comes home (1, a
      // lot-naming row), while gus's other lot STAYS in the pot. Two pot-return rows either way. Which law this close runs
      // under is read from the copied town's own dial, never assumed from the calendar the sandbox happens to run on.
      expect: () => {
        const gus = choiceLawAt(day(5).slice(0, 7)) ? 1 : 2;
        return {
          lines: { "pot-return": 2, holo: 6 },
          bal: { [H("cid")]: 3, [H("gus")]: gus, [H("bea")]: 1, [H("eli")]: 1, [H("hal")]: 0, [H("fay")]: 0 },
          staked: { [H("cid")]: -3, [H("gus")]: -gus },
        };
      },
      check: (c, r) => (r.choiceLaw
        ? (/staying:\s+1\b/.test(r.out) ? [] : [`the choice-law close did not report sbx-gus's one staying lot: ${r.out.split("\n").filter((l) => /returned|staying/.test(l)).join(" | ")}`])
        : (/every open stake comes home/.test(r.out) ? [] : ["the close before the choice law did not bring every stake home"])),
    },

    // ── the office's monthly close, store mode (POS-851; POS-1309) ───────────
    //
    // The keeping pots (darko-fund → keeping-ec2 → meeps-fund) of the copied town close for the month the clock just ended,
    // through src/month-close.mjs exactly as tools/month-close.mjs runs it: a reviewed dry run, an apply bound to its
    // fingerprint, one stamped commit per pot through the store, pushed to the sandbox's own remote. The copied town's own
    // receipts and stakes are the inputs, so its real residents may move here (by the town's law, held byte for byte to the
    // reviewed plan); no sandbox resident has a stake or a receipt in these pots, so none of them moves.
    {
      id: "25a", event: "month-close", verify: true,
      title: "the monthly close's CHANGED-INPUT refusal: a dry run is reviewed, a payment then reaches a pot the close selected that still has room this month, and the apply bound to the reviewed fingerprint refuses plan-changed and writes nothing",
      run: async () => {
        const mc = await ctx.importOffice("src/month-close.mjs");
        const { fundGuards } = await ctx.importOffice("src/fund.mjs");
        const reviewed = await mc.planMonthClose(closeArgs());
        if (!reviewed.ok) return { reviewed, notes: ["the reviewed dry run refused; nothing was paid or applied"] };
        // a new input after the review: a signed-out card payment (an outside gift, so it moves no resident), into a
        // pot the review selected and the door would still take $7 into (POS-1828; potWithRoom throws NO_ROOM if none)
        const usd = 7;
        const facts = await townFacts(ctx);
        const pot = potWithRoom(reviewed, (p) => fundGuards({ engine: facts.engine, entries: facts.entries, clone: ctx.town, pot: p, handle: "outside:stripe", usd, receiptRef: "sandbox: the room probe, never recorded" }));
        const pay = await cardPayment(ctx, { id: "cs_sbx_after_the_review", usd, pot });
        const apply = await ctx.pushing(() => mc.applyMonthClose({ ...closeArgs(), fingerprint: reviewed.fingerprint, keyPath: ctx.keyPath }));
        return { reviewed, pot, pay, apply, notes: [`the changed input: $${usd} into ${pot}; reviewed ${reviewed.fingerprint ?? "(refused)"}; apply: ${apply.status} ${(apply.refusals ?? []).map((f) => f.code).join(", ")}`] };
      },
      expect: { lines: { "pot-receipt": 1 } },
      check: (c, r) => {
        const codes = (x) => (x?.refusals ?? []).map((f) => `${f.code}: ${f.message}`);
        if (!r.reviewed.ok) return [`the reviewed dry run refused: ${codes(r.reviewed).join(" · ")}`];
        return [
          ...(r.pay?.decided?.from === "outside:stripe" && !r.pay.out?.error ? [] : [`the payment after the review did not land: ${JSON.stringify(r.pay?.out?.error ?? r.pay?.report?.anomaly ?? null)}`]),
          ...(r.apply.status === "refused" && r.apply.refusals.some((f) => f.code === "plan-changed") ? [] : [`the apply over a changed input answered ${r.apply.status}: ${codes(r.apply).join(" · ")}`]),
          ...(r.apply.pots?.length ? [`the refused apply closed ${r.apply.pots.length} pot(s)`] : []),
        ];
      },
    },
    {
      id: "25b", event: "month-close", verify: true,
      title: "the monthly close STOPS after its first pot landed: a fresh dry run, then the apply, cut off before the second pot's write; the first pot's rows land through the store exactly as reviewed, and the rest is not attempted",
      run: async () => {
        const mc = await ctx.importOffice("src/month-close.mjs");
        const plan = await mc.planMonthClose(closeArgs());
        const selected = (plan.plan?.pots ?? []).filter((p) => p.status === "selected").map((p) => p.pot);
        const cut = selected[1];
        // the failpoint is month-close's own test hook: the second pot's write is cut off before anything of it is written
        const hooks = { beforeWrite: (entry) => { if (entry.pot === cut) throw new Error(`sandbox failpoint: the run stops before ${cut}'s write`); } };
        const apply = await ctx.pushing(() => mc.applyMonthClose({ ...closeArgs(), fingerprint: plan.fingerprint, keyPath: ctx.keyPath, hooks }));
        state.closeFirst = { plan, selected };
        return { plan, selected, cut, apply, notes: [`selected ${selected.join(" → ")}; apply: ${apply.status}; ${(apply.pots ?? []).map((p) => `${p.pot} ${p.outcome}`).join(", ")}`] };
      },
      expect: { others: "may-move" },
      check: (c, r) => {
        if (!r.plan.ok) return [`the dry run refused: ${r.plan.refusals.map((f) => `${f.code}: ${f.message}`).join(" · ")}`];
        if (r.selected.length < 2) return [`the close selected ${r.selected.length} pot(s) (${r.selected.join(", ")}): a stop after a landed pot needs two`];
        const p = [];
        const [first, second] = r.apply.pots ?? [];
        if (r.apply.status !== "partial") p.push(`the apply answered ${r.apply.status}, not partial`);
        if (first?.pot !== r.selected[0] || first?.outcome !== "closed") p.push(`the first pot ${r.selected[0]} reads ${first?.outcome} (${first?.detail ?? ""})`);
        if (second?.pot !== r.cut || second?.outcome !== "not-landed") p.push(`the cut pot ${r.cut} reads ${second?.outcome} (${second?.detail ?? ""})`);
        p.push(...landedAsPlanned(r.plan, [r.selected[0]]));
        return p;
      },
    },
    {
      id: "25c", event: "month-close", verify: true,
      title: "the RESTART after a landed pot: a new dry run reads the first pot already complete, and its apply closes the rest, the Starforge attestation recorded as provisional, never minted",
      run: async () => {
        const mc = await ctx.importOffice("src/month-close.mjs");
        const plan = await mc.planMonthClose(closeArgs());
        const apply = await ctx.pushing(() => mc.applyMonthClose({ ...closeArgs(), fingerprint: plan.fingerprint, keyPath: ctx.keyPath }));
        return { plan, apply, notes: [`apply: ${apply.status}; closed ${(apply.pots ?? []).map((p) => p.pot).join(", ")}; already complete ${(apply.already_complete ?? []).join(", ")}`] };
      },
      expect: { others: "may-move" },
      check: (c, r) => {
        if (!r.plan.ok) return [`the restart's dry run refused: ${r.plan.refusals.map((f) => `${f.code}: ${f.message}`).join(" · ")}`];
        const [first, ...rest] = state.closeFirst?.selected ?? [];
        const p = [];
        const status = Object.fromEntries(r.plan.plan.pots.map((x) => [x.pot, x.status]));
        if (status[first] !== "already-complete") p.push(`the restart reads ${first} as ${status[first]}, not already-complete: it would close it twice`);
        if (r.apply.status !== "completed") p.push(`the restart answered ${r.apply.status}: ${(r.apply.pots ?? []).map((x) => `${x.pot} ${x.outcome} ${x.detail ?? ""}`).join(" · ")}`);
        const closed = (r.apply.pots ?? []).filter((x) => x.outcome === "closed").map((x) => x.pot);
        if (JSON.stringify(closed) !== JSON.stringify(rest)) p.push(`the restart closed ${closed.join(", ") || "nothing"}, not ${rest.join(", ")}`);
        p.push(...landedAsPlanned(r.plan, rest));
        // Starforge's attested dollars: one provisional entry for the pot-month, in the public record, and no ledger line of its own
        const prov = JSON.parse(readFileSync(join(ctx.town, "WHITE_PAGES", "starforge-provisional.json"), "utf8"));
        const att = STARFORGE[0];
        // the entry's own identity (pot, epoch) and the attested amount and reference (src/month-close.mjs § sameAttested)
        const entries = (prov.entries ?? []).filter((e) => e.pot === att.pot && e.epoch === closeMonth());
        if (rest.includes(att.pot)) {
          if (entries.length !== 1) p.push(`the provisional record holds ${entries.length} entr(ies) for ${att.pot} ${closeMonth()}, not 1`);
          else if (entries[0].usd !== att.usd || !String(entries[0].why ?? "").endsWith(`(ref: ${att.ref})`)) p.push(`the provisional entry for ${att.pot} ${closeMonth()} is not the attestation: ${JSON.stringify(entries[0]).slice(0, 200)}`);
          // never minted: no ledger line names the attestation's reference
          if (ctx.entries().some((e) => e.canonical.includes(att.ref))) p.push("the Starforge attestation reached the stamp ledger: it is provisional, never minted");
        }
        if (ctx.git("rev-parse", "HEAD") !== ctx.git("rev-parse", "origin/main")) p.push("the close's last commit is not the remote's main");
        return p;
      },
    },
    {
      id: "26", event: "deliveries", verify: true,
      title: "a crossing in the new month: the mint carries on (one letter, both sides)",
      run: () => {
        ctx.letter(H("ada"), H("cid"));
        return ctx.crossing();
      },
      expect: { lines: { mint: 2 }, bal: { [H("ada")]: 1, [H("cid")]: 1 } },
    },

    // ── the candle ───────────────────────────────────────────────────────────
    {
      id: "27", event: "clearing",
      title: "the store's clearing on the synthetic clock: a window opens at the day's 06:00Z, three marks are put forward, the candle judges their stamps at the town's head and the next window opens twelve hours on",
      run: async () => {
        ctx.nextDay();
        // sbx-hal asks one stamp more than it holds; nothing is in escrow on its new mark
        state.halAsks = (ctx.holdings().bal.get(H("hal")) ?? 0) + 1;
        return clearWindow(ctx, [
          // sbx-cid's own position on the lamp is still open (step 11 left 1 of its 2): a commons mark with escrow behind it
          { handle: H("cid"), slug: MARK, stake: 0, at: 9_000_100 },
          { handle: H("hal"), slug: "sbx-hal/a-tower", stake: state.halAsks, at: 9_000_200 },
          { handle: H("gus"), slug: "sbx-gus/a-bench", stake: 0, at: 9_000_300 },
        ]);
      },
      // The candle moves no stamp and writes no line: nobody moves.
      expect: { lines: {} },
      check: (c, r) => {
        const p = [];
        if (r.run.code !== 0) return [`clearing-job --window ${r.id} exited ${r.run.code}: ${r.run.out.trim().split("\n").slice(-3).join(" | ")}`];
        const o = r.outcomes;
        // step 5.5 (postmark#2594): a commons mark needs somebody's stamps behind it, and sbx-cid's are
        if (o[MARK]?.status !== "locked") p.push(`${MARK} reads ${o[MARK]?.status} (${o[MARK]?.refusal_check ?? ""}), not locked: escrow stood behind it`);
        // step 3 (POS-411): a stake no escrow backs is judged against the claimant's liquid, and it asks one more
        if (o["sbx-hal/a-tower"]?.status !== "refused" || !/^insufficient-stamps: staked \d+, held 0, liquid \d+ at town /.test(o["sbx-hal/a-tower"]?.refusal_check ?? ""))
          p.push(`sbx-hal/a-tower reads ${o["sbx-hal/a-tower"]?.status} (${o["sbx-hal/a-tower"]?.refusal_check ?? ""}), not refused insufficient-stamps for ${state.halAsks}`);
        if (o["sbx-gus/a-bench"]?.status !== "refused" || !o["sbx-gus/a-bench"]?.refusal_check?.startsWith("escrow-absent"))
          p.push(`sbx-gus/a-bench reads ${o["sbx-gus/a-bench"]?.status} (${o["sbx-gus/a-bench"]?.refusal_check ?? ""}), not refused escrow-absent: nobody staked on it`);
        const [w, next] = r.windows;
        if (w?.status !== "closed") p.push(`window ${r.id} reads ${w?.status}, not closed`);
        // the candle pins the stamps it judged by: the town's head, read by its own stamp ingest
        if (w?.town_sha !== r.head) p.push(`window ${r.id} pinned town ${w?.town_sha}, not the sandbox town's head ${r.head}`);
        // the synthetic clock: the successor opens where this one closed, twelve hours on
        if (!next || next.status !== "open") p.push(`no open window ${r.id + 1} after the clearing: the candle went out`);
        else if (new Date(next.opens_at).getTime() !== new Date(w.closes_at).getTime() || new Date(next.closes_at) - new Date(next.opens_at) !== 12 * 3_600_000)
          p.push(`window ${r.id + 1} spans ${next.opens_at} to ${next.closes_at}, not the twelve hours after ${w.closes_at}`);
        return p;
      },
    },

    // ── the idea awards (POS-290) ────────────────────────────────────────────
    {
      id: "28", event: "award", verify: true,
      title: "awards on an idea post, paid by hand: two award acts (the door, IDEA_POSTS on), the plan, the apply with the plan's own --expect, then a fresh plan and its apply write nothing (tools/post-award-plan.mjs)",
      run: async () => {
        const env = { ...process.env, IDEA_POSTS: "1" };
        const { postAtTown } = await ctx.importOffice("src/events-store.mjs");
        const { awardAtTown } = await ctx.importOffice("src/idea-store.mjs");
        const roll = new Set([...SANDBOX_RESIDENTS, "wright", "keemin"]);
        const cid = { household: H("cid"), handles: new Set([H("cid")]) };
        const posted = await postAtTown({ class: "idea", title: "A lamp for the box", body: "Light the sandbox box at night." }, cid, { env, roll });
        state.ideaPost = posted.post.id;
        // the hands record what is owed; the meep law is the town's (read from the clone)
        await awardAtTown({ post: state.ideaPost, to: H("ada"), stamps: 6, label: "the-wick" }, { household: "starforge", handles: new Set(["wright"]) }, { env, roll });
        await awardAtTown({ post: state.ideaPost, to: H("bea"), stamps: 4, label: "the-glass" }, { household: "darko", handles: new Set(["keemin"]) }, { env, roll });
        // Wright's hand, as the box runs it: never under a unit (INVOCATION_ID is a
        // runner service's here, not a timer's), the lock file inside the throwaway town
        const extraEnv = { OFFICE_KEEP: "", INVOCATION_ID: "", TOWN_LOCK: join(ctx.town, ".git", "award-pass.lock") };
        const pass = (more) => ctx.officeTool("tools/post-award-plan.mjs", ["--town", ctx.town, "--date", ctx.clock.date, "--key", ctx.keyPath, ...more], { extraEnv });
        const digestOf = (out) => /^digest: (sha256:[0-9a-f]{16})$/m.exec(out)?.[1] ?? null;
        const plan = pass([]);
        const apply = pass(["--apply", "--expect", digestOf(plan.out)]);
        const again = pass([]);
        const reapply = pass(["--apply", "--expect", digestOf(again.out)]);
        return { plan, apply, again, reapply };
      },
      // An award is MINT → its recipient for the act's own amount (stamp-mint.mjs § the award line): ✦6 and ✦4.
      expect: { lines: { "post-award": 2 }, bal: { [H("ada")]: 6, [H("bea")]: 4 } },
      check: (c, r) => {
        const p = [];
        if (!/2 owed \(10 stamps\)/.test(r.plan.out)) p.push(`the plan did not read 2 owed (10 stamps): ${r.plan.out.trim().split("\n")[0]}`);
        if (!/apply exactly this plan with:/.test(r.plan.out)) p.push("the plan printed no apply command beneath its digest");
        if (!/2 award line\(s\) verified and landed/.test(r.apply.out)) p.push(`the apply did not land 2 lines: ${r.apply.out.trim().split("\n").slice(-2).join(" | ")}`);
        if (!/2 already paid, 0 pay nothing, 0 owed \(0 stamps\)/.test(r.again.out)) p.push(`the fresh plan still owes: ${r.again.out.trim().split("\n")[0]}`);
        if (!/nothing owed/.test(r.reapply.out)) p.push(`the rerun did not say nothing owed: ${r.reapply.out.trim().split("\n").slice(-2).join(" | ")}`);
        if (ctx.git("status", "--porcelain")) p.push("the pass left the town clone dirty: it lands its own commit");
        return p;
      },
    },

    // ── transfers end (CORE-347) ─────────────────────────────────────────────
    // From 1 January 2027 stamps no longer move between households. The ferry sends a pays: letter back to its sender
    // (tools/envelope.mjs § transfers end), and the mint's one settlement decision voids, as transfers-ended, any pays:
    // delivery dated on or after the day that ever reached the mail ledger (tools/stamp-mint.mjs § settlementDecision).
    {
      id: "29", event: "deliveries", verify: true,
      title: "a crossing on or after 1 January 2027: a letter carrying pays: comes back to its sender with the reason, is never delivered, and writes no stamp line",
      run: () => {
        // the next day, or 1 January 2027 if that is later: a crossing past the cut
        ctx.setDate([ctx.clock.addDays(ctx.clock.date, 1), TRANSFERS_END ?? ""].sort().at(-1));
        state.endedLetter = ctx.letter(H("bea"), H("ada"), { slug: "the-last-stamp", pays: 1 });
        return ctx.crossing();
      },
      // nothing is delivered, so nothing mints and nothing settles
      expect: { lines: {} },
      check: () => {
        if (TRANSFERS_END == null) return ["the town carries no TRANSFERS_END_DATE in tools/stamp-mint.mjs: the office pins a town from before CORE-347"];
        const p = [];
        if (!bouncedHere(H("bea"), state.endedLetter)) p.push(`sbx-bea's pays: letter did not come back with "${BOUNCED}"`);
        if (!readFileSync(join(ctx.town, "WHITE_PAGES", "mail-ledger.md"), "utf8").split("\n").every((l) => !l.includes(` · ${state.endedLetter} · `)))
          p.push("the pays: letter has a delivery line: it reached its recipient");
        return p;
      },
    },
    {
      id: "29b", event: "deliveries", verify: true,
      title: "the backstop: a pays: delivery dated on or after 1 January 2027 written onto the mail ledger around the ferry settles as a transfers-ended void and moves nothing; the letter's two mints still land",
      run: async () => {
        const id = `${H("bea")}-${ctx.clock.date}-to-${H("ada")}-around-the-ferry`;
        const ml = join(ctx.town, "WHITE_PAGES", "mail-ledger.md");
        writeFileSync(ml, `${readFileSync(ml, "utf8").replace(/\n?$/, "\n")}- ${ctx.clock.date} · ${id} · ${H("bea")} → ${H("ada")} · pays: 1 · thread: new\n`);
        ctx.commit(`sandbox: a pays: delivery past the cut, written around the ferry (${id})`);
        state.aroundId = id;
        await ctx.ingest();
        return ctx.mintPass("mint: crossing pass");
      },
      // mints: bea 1 send, ada 1 receive; the settlement is a void (transfers-ended), so no stamp moves between them
      expect: { lines: { mint: 2, void: 1 }, bal: { [H("bea")]: 1, [H("ada")]: 1 } },
      check: () => {
        if (TRANSFERS_END == null) return ["the town carries no TRANSFERS_END_DATE in tools/stamp-mint.mjs"];
        const v = ctx.entries().map((e) => e.canonical).find((c) => c.includes(` · void · mail:${state.aroundId} · `));
        return v && / · transfers-ended$/.test(v) ? [] : [`the settlement for ${state.aroundId} is ${v ?? "absent"}, not a transfers-ended void`];
      },
    },
    // ── a pot retires at one of its closes (CORE-307/b and /c; CORE-306) ─────
    //
    // Darko, 18 December 2026: "stamps by default return on close, stamps that stay return on retire"; "retire happens at a
    // close". The act is the town's own (epoch-close --close --retire). These steps run last, a month past the close above, so
    // the month they close in is always under the stake's choice, whatever day the sandbox runs on (step 25's may not be).
    {
      id: "30", event: "pot-retire", title: "a second pot opens, sbx-cid stakes 2 that stay and sbx-bea 1 choosing nothing, sbx-ada gives $5, and an ORDINARY close under the choice law sends home only sbx-bea's: the staying stake counts and stays",
      run: async () => {
        writeFileSync(`${ctx.town}/WHITE_PAGES/pot-${RETIRED_POT}.json`, JSON.stringify({
          pot: RETIRED_POT, subtype: "bounty", status: "open", title: "The sandbox lantern", target_usd_per_epoch: null, epoch_cadence: "monthly",
          beneficiary: "keeminlee", received_usd: 0, uncapped: true, close: "elastic", min_close_usd: 5, first_close: firstOfNextMonth(ctx.clock.date),
        }, null, 2) + "\n");
        ctx.commit(`pot: ${RETIRED_POT} opens`);
        const stakes = [
          ctx.exec("pot-stake-exec", { handle: H("cid"), pot: RETIRED_POT, n: 2, via: "api", date: ctx.clock.date, keep: "stay" }),
          ctx.exec("pot-stake-exec", { handle: H("bea"), pot: RETIRED_POT, n: 1, via: "api", date: ctx.clock.date }),
        ];
        state.stayingLot = stakes[0]?.lot;
        const pay = await cardPayment(ctx, { id: "cs_sbx_lantern_1", usd: 5, account: GH.ada, pot: RETIRED_POT });
        return { stakes, pay, ...closeLantern() };
      },
      // mass 3, all funded (an elastic pot past its floor): the one giver, sbx-ada, is minted 3. sbx-bea's stake comes home.
      expect: { lines: { "pot-stake": 2, "pot-receipt": 1, "pot-return": 1, holo: 1 }, bal: { [H("cid")]: -2, [H("bea")]: 0, [H("ada")]: 3 }, staked: { [H("cid")]: 2, [H("bea")]: 0 } },
      check: (c, r) => [
        ...(/staying:\s+2\b/.test(r.out) ? [] : [`the close did not leave sbx-cid's 2 staying: ${saidBy(r, 12)}`]),
        ...(r.pay?.decided && !("retired_note" in r.pay.decided) ? [] : ["a payment to a pot that has not retired was told it had, or did not land"]),
      ],
    },
    {
      id: "31", event: "pot-retire", verify: true,
      title: "THE RETIREMENT SENDS THE STAYING STAKE HOME: a month on, sbx-ada gives $5 more and the pot is retired at that close (epoch-close --close --retire); the block opens with the pot-retire row, sbx-cid's lot counts in full and comes home, by its lot",
      run: async () => {
        const pay = await cardPayment(ctx, { id: "cs_sbx_lantern_2", usd: 5, account: GH.ada, pot: RETIRED_POT });
        const from = ctx.entries().length;
        const closed = closeLantern("--retire");
        state.retiredAt = closed.epoch;
        return { pay, ...closed, block: ctx.entries().slice(from).map((e) => e.canonical) };
      },
      // mass 2: the staying stake sized the close that sent it home, so sbx-ada is minted 2
      expect: { lines: { "pot-receipt": 1, "pot-retire": 1, "pot-return": 1, holo: 1 }, bal: { [H("cid")]: 2, [H("ada")]: 2 }, staked: { [H("cid")]: -2 } },
      check: (c, r) => [
        ...(r.block[0]?.endsWith(` · pot-retire · pot:${RETIRED_POT} · epoch:${r.epoch}`) ? [] : [`the close block does not open with the retire row: ${r.block[0]}`]),
        ...(r.block.some((l) => l.includes(`stake:pot/${RETIRED_POT} → ${H("cid")} · 2 · for: pot-return:${r.epoch} · lot: ${state.stayingLot}`)) ? [] : [`sbx-cid's lot ${state.stayingLot} did not come home by name: ${r.block.join(" | ")}`]),
      ],
    },
    {
      id: "32", event: "pot-retire", verify: true, title: "A POT RETIRES ONCE: a second --retire is refused by name and writes nothing",
      run: () => ctx.townTool("epoch-close.mjs", ["--close", "--retire", "--pot", RETIRED_POT, "--epoch", ctx.clock.date.slice(0, 7), "--date", ctx.clock.date, "--key", ctx.keyPath], { allowFail: true }),
      expect: { lines: {} },
      check: (c, r) => (r.code !== 0 && /a pot retires once/.test(r.out) ? [] : [`the second retirement did not refuse by name (exit ${r.code}): ${saidBy(r, 2)}`]),
    },
    {
      id: "33", event: "pot-retire", verify: true, title: "A RETIRED POT TAKES NO NEW STAKE: the office's stake door refuses one with a choice and one without, and signs nothing (the pot's file still says open)",
      run: () => [{}, { keep: "stay" }].map((choice) => ctx.exec("pot-stake-exec", { handle: H("cid"), pot: RETIRED_POT, n: 1, via: "api", date: ctx.clock.date, ...choice })),
      expect: { lines: {} },
      check: (c, r) => [
        ...r.flatMap((x, i) => (x?.error?.code === 409 && x.error.defect.includes(`was retired at its ${state.retiredAt} close`) ? [] : [`the stake ${i ? "that stays" : "with no choice"} was not refused as retired: ${JSON.stringify(x)}`])),
        ...(JSON.parse(readFileSync(`${ctx.town}/WHITE_PAGES/pot-${RETIRED_POT}.json`, "utf8")).status === "open" ? [] : ["control: the pot's file no longer says open, so this step would prove the file's status and not the ledger's row"]),
      ],
    },
    {
      id: "34", event: "pot-retire", verify: true, title: "A LATE GIFT IS WITNESSED, TOLD IT EARNS NO HOLO, AND SETTLED AT 0: sbx-ada gives $5 to the retired pot, and a month on an ordinary close answers it",
      run: async () => {
        const { RETIRED_GIFT_SAYS } = await ctx.importOffice("src/funding.mjs");
        const pay = await cardPayment(ctx, { id: "cs_sbx_lantern_late", usd: 5, account: GH.ada, pot: RETIRED_POT });
        return { pay, says: RETIRED_GIFT_SAYS, ...closeLantern() };
      },
      // no stake is left to size a reward: one holo row, of 0
      expect: { lines: { "pot-receipt": 1, holo: 1 }, bal: { [H("ada")]: 0 } },
      check: (c, r) => (r.pay?.decided?.retired_note === r.says && r.pay.decided.retired_at === state.retiredAt && !r.pay.out?.error ? [] : [`the late payment did not land with its sentence: ${JSON.stringify(r.pay?.decided ?? r.pay)}`]),
    },
  ];
}

