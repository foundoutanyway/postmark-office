#!/usr/bin/env node
// stamp-sandbox.mjs — every stamp event, scripted, on a throwaway town ledger
// and a throwaway store, on a synthetic clock (POS-366).
//
// ── WHY ─────────────────────────────────────────────────────────────────────
//
// Darko, 2026-10-04: stamps are irreversible, so each stamp event is driven on
// purpose in a throwaway environment, on a compressed clock, whatever its
// real-life cadence, and nothing that touches stamps reaches prod until this is
// green. The week plan's rule: "nothing that touches stamps reaches prod until
// the stamp sandbox has run every stamp event on a throwaway store and ledger
// and come back green on that PR's own head."
//
// ── WHAT IT RUNS ────────────────────────────────────────────────────────────
//
//   node tools/stamp-sandbox.mjs [--town <town checkout>] [--at <town ref>]
//                                [--keep] [--json] [--report <file>]
//
// One command, from the office tree whose head is under test. The office code
// it drives is THIS tree's (src/*-exec.mjs, the watchers, the drain, the
// ceremony, the ingests); the town engines it drives are the town checkout's
// own (tools/stamp-mint.mjs, ballot, epoch-close, the ferry), exactly the pair
// the box runs. `--town` defaults to this tree's `town-clone/`.
//
// WHICH TOWN (POS-1161). With neither flag the sandbox runs the town commit THE OFFICE
// PINS (src/town-pins/PINS.json's town_commit, read from the checkout): the code the
// office itself runs next to a key or the store, so the money code the sandbox
// exercises is the pinned money code, not the suite's older town (test/clone-pins.json).
// `--at <ref>` runs another commit of that checkout (a paired town PR's head: the
// workflow passes `--at HEAD` after it checks the town PR's ref out); `--town <dir>`
// alone runs that checkout's HEAD, as it always did. A checkout that does not hold the
// commit asked for stops the build by name, never falling back to another.
//
// ITS OWN PINS (POS-1161, POS-994's missing half). The re-sign below rewrites the town's
// own tools (the public key, and the ruled-welcome signatures inside stamp-verify.mjs),
// so the sandbox's clone can never hash to the office's real pins. As the dev office does
// for the same reason (deploy/postmark-dev-freshen.sh), the sandbox pins ITS OWN setup
// commit (`tools/town-pins.mjs --write --town <clone> --ref <setup commit> --out
// <sandbox dir>/town-pins`) and runs every child, and this process's own office readers,
// under TOWN_PINS_DIR pointing there. The office's real pins, its money target and the
// mismatch refusal are not touched: a clone whose pinned module is changed after setup
// still stops by name (src/town-tool.mjs § TownPinMismatch).
//
//   1. THE SANDBOX. A temp directory holding a local `git clone` of the town
//      checkout with its remotes REMOVED (nothing can push; the monthly close's
//      remote is a bare repository made inside the sandbox, ctx.townRemote), SPARSE: the whole
//      town less the letters dated before the synthetic clock's first day, which
//      no step writes (POS-652, test/helpers/clone-sparse.mjs § standinPatterns;
//      a full checkout here was ~17,000 files, twice a run). So the residents'
//      mail history before that day is not on disk: a future step that reads it
//      (a thread, a reply's parent, "answered" in the town's tools/mail-state.mjs) would see
//      an empty history and must widen the cutoff first. Then a fresh ed25519
//      key, and a fresh Postgres from test/helpers/embedded-store.mjs (every
//      migration, every role, its own port and data directory; WORLD2_PG_URL
//      and PG* are never read, so no run can reach the dev or prod store).
//      Both are deleted at the end unless --keep.
//   2. THE COPY OF THE LEDGER. The real ledger's history comes along, re-signed
//      line by line under the throwaway key (the seals do not move: a seal is a
//      hash of the text, the key only signs it), and the town's public key is
//      replaced by the throwaway one. So the town's own verifier checks the
//      whole real history and every sandbox line with one key. Real residents'
//      outboxes are emptied so only the script's letters cross.
//   3. THE STORE, seeded the way prod's was: the registry rows from the town's
//      two files, the stamp projection and escrow at the setup commit, and the
//      town index (town_stamps) seeded in a child process from a snapshot.
//   4. THE SCRIPT (tools/stamp-sandbox-script.mjs): synthetic residents, a
//      synthetic clock, and every stamp event, each through the code path the
//      box runs, each with its expected outcome written in the script.
//   5. THE CHECKS, after every step:
//        · the ledger is append-only (the old bytes are a prefix of the new);
//        · the seal chain: every seal recomputed, every new line's signature
//          verified with the sandbox key;
//        · conservation: the accounts sum to zero and none but MINT is negative;
//        · the step's expected outcome: new lines by kind, balance and staked
//          deltas per resident, and NO change to any resident it did not name;
//        · the store agrees with the git fold: stamp_projection (balance),
//          escrow_projection (open mark positions), town_stamps (balance,
//          mint_count, staked — added up delta by delta, never refolded), and
//          the funding tables' pot escrow;
//        · after every crossing, the town's own full verifier
//          (tools/stamp-verify.mjs: chain, signatures, replay, conservation,
//          lawful), as the box's crossing chain runs it, and once at the end.
//   6. THE REPORT: green, or red with the event and check that failed. Exit 0
//      green, 1 red, 2 when the sandbox itself could not be built.
//
// ── THE COMPARISON: GIT MINT AND STORE MINT ─────────────────────────────────
//
// The crossing's mint is the store's (POS-341: world2/tools/stamp-mint-run.mjs
// decides from the store's inputs and records its lines in stamp_lines), and
// the projections are checked against the git fold. The comparison is one more
// COMPARATOR below (`compareMints`, a function that reads the store and the
// clone after a step and returns the differences, each named): every pass of
// the store's runner is run again by the town's own `--append` on the same
// head, and the two must agree line for line. The script does not change.
//
// ── THE ROAD FROM PRODUCTION'S SHAPE (POS-1309) ─────────────────────────────
//
// Darko, 2026-12-08: "finish the store path". The run no longer starts store-enabled and current, which is the condition
// that hid prod's failure. It starts as prod stood at the approved read: STAMP_LINES UNSET, and the store a valid prefix
// of the chain BEHIND its export (in prod's proportion, PROD_BEHIND). Then, in the script's order:
//   · the monthly close refuses `store-not-on`, and the keep tick's switch-off road lands in Git while the store holds still;
//   · ACTIVATION, in the prod order (ctx.activate): --sync, --verify, the mint's parity over the populated copied town, and
//     only then the switch;
//   · every writer family through the landing the box runs (the door execs, the drain, settle-join, re-key, the ferry's
//     mint and ballot passes and its guard, the keep tick's --prepare/--land, the operator's verbs through
//     tools/stamp-land.mjs, a hand-run bug-stage pass, the award pass, the town's own close), and NOTHING catches the store
//     up: after every step the store's head must BE the export's (storeAgainstExport), and ledger lines a step leaves on
//     disk are red, never committed for it;
//   · the office's monthly close (src/month-close.mjs) on the sandbox's own bare remote, with an invented Starforge
//     attestation: its changed-input refusal, a stop after the first pot landed, and the restart that finishes the month.
//
// Node 22+. Runs anywhere the office suite runs (the embedded-postgres
// devDependency). Prints no secrets; holds none.

import { endWithNewline } from "../src/text-linear.mjs"; // POS-923: the trailing blanks read once, not at every blank of a long run
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, verify as edVerify } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { standinClone } from "../test/helpers/clone-sparse.mjs";
import { PIN_ROOT } from "../src/town-tool.mjs"; // the office's REAL pins: only read here, for the town commit they name

const HERE = dirname(fileURLToPath(import.meta.url));
export const OFFICE = resolve(HERE, "..");
const LEDGER_REL = "WHITE_PAGES/stamp-ledger.md";
const SANDBOX_DB = "stamp_sandbox";
const BOT = { BOT_NAME: "stamp-sandbox", BOT_EMAIL: "sandbox@postmark.invalid" };

// ── small helpers ────────────────────────────────────────────────────────────

const git = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).trim();
const importFrom = (path) => import(pathToFileURL(path).href);

/** The sandbox's environment for every child: the store and key are the sandbox's, nothing pushes, no real store is reachable. */
export function childEnv(sb, extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(PG[A-Z]*|WORLD2_[A-Z_]*URL|STAMP_KEY|TOWN_CLONE|TOWN_PUSH|STAMP_LINES)$/.test(k)) delete env[k];
  return {
    ...env, ...BOT,
    TOWN_CLONE: sb.town, STAMP_KEY: sb.keyPath, TOWN_PUSH: "0", TOWN_TZ: "America/New_York",
    WORLD2_PG: "1", WORLD2_PG_URL: sb.store.url("office_api", SANDBOX_DB),
    // POS-341: the stamp pens record their lines in stamp_lines, as the box does once 066/067 are installed. POS-1309: only
    // once the run has ACTIVATED the store (ctx.activate, the prod order's steps 6 and 7); until then the switch is unset, as prod's is
    ...(sb.storeOn ? { STAMP_LINES: "store" } : {}),
    // POS-1161: once the sandbox has pinned its own setup commit, every child reads THOSE pins, never the office's
    ...(sb.pinsDir ? { TOWN_PINS_DIR: sb.pinsDir } : {}),
    ...extra,
  };
}

/** The store's connection fields for a role, for a child that reads PG* (the town-index CLI). */
function pgEnv(sb, role) {
  const u = new URL(sb.store.url(role, SANDBOX_DB));
  return { PGHOST: u.hostname, PGPORT: u.port, PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1) };
}

// ── the ledger, re-signed under the sandbox key ──────────────────────────────

/**
 * Every signed line of `text` re-signed with `keyPem`. The seals do not move,
 * with ONE exception: a line whose text NAMES an earlier line by that line's
 * signature. A bug-post correction burn does (`for: correction:<sig of the stage
 * mint it burns>`, POS-649), and the town's verifier demands the burn's sig be
 * the sig of the line it corrects. Re-signing changes that earlier sig, so the
 * naming line is rewritten to the new sig, which changes its text and so every
 * seal from it on: the walk below is sequential, each seal taken from the lines
 * as they now stand. Nothing here knows the correction grammar: any 86-character
 * token that is an earlier line's old signature is carried to its new one.
 * Uses the town's own sealChain / signSeal / sha256hex (`engine` is the clone's
 * tools/stamp-mint.mjs). Lines that carried no signature stay unsigned, so
 * the verifier judges the copy exactly as it judges the original.
 */
export function resignLedger(text, keyPem, engine) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const entries = engine.parseStampLedger(text);
  const oldToNew = new Map(); // an earlier line's old signature -> its signature under keyPem
  const canonicals = [];
  const seals = [];
  let i = 0;
  const out = lines.map((raw) => {
    if (!raw.startsWith("- ")) return raw;
    const e = entries[i];
    let canonical = e.canonical;
    for (const tok of new Set(canonical.match(/[A-Za-z0-9_-]{86}/g) ?? [])) if (oldToNew.has(tok)) canonical = canonical.split(tok).join(oldToNew.get(tok));
    // the town's chain is seal = sha256hex(previous seal + text), from sealChain's own first seal; the end of this walk checks it against sealChain whole
    const seal = i === 0 ? engine.sealChain([canonical])[0] : engine.sha256hex(seals[i - 1] + canonical);
    canonicals.push(canonical); seals.push(seal); i++;
    if (!e.sig) return canonical === e.canonical ? raw : canonical;
    const sig = engine.signSeal(seal, keyPem);
    oldToNew.set(e.sig, sig);
    return `${canonical} · sig: ${sig}`;
  });
  if (i !== entries.length) throw new Error(`re-sign walked ${i} entries of ${entries.length}`);
  const whole = engine.sealChain(canonicals);
  if (whole.some((s, k) => s !== seals[k])) throw new Error("re-sign: the seals walked line by line are not the town's sealChain over the same lines");
  return out.join("\n");
}

// ── the checks ───────────────────────────────────────────────────────────────

/**
 * The seal chain over `nextText`, given that `prevText` was already checked:
 * the old bytes must be the new bytes' prefix (append-only), every seal is
 * recomputed, and every NEW line's signature must verify with `pubPem`.
 */
export function chainCheck(engine, prevText, nextText, pubPem) {
  const problems = [];
  const prev = endWithNewline(prevText);
  if (!nextText.startsWith(prev.trimEnd())) problems.push("append-only: the ledger's earlier bytes changed");
  const before = engine.parseStampLedger(prevText).length;
  const entries = engine.parseStampLedger(nextText);
  const seals = engine.sealChain(entries.map((e) => e.canonical));
  const pub = createPublicKey(pubPem);
  for (let i = before; i < entries.length; i++) {
    const e = entries[i];
    if (!e.sig) { problems.push(`unsigned line ${i + 1}: ${e.canonical.slice(0, 120)}`); continue; }
    if (!edVerify(null, Buffer.from(seals[i], "utf8"), pub, Buffer.from(e.sig, "base64url")))
      problems.push(`bad signature at line ${i + 1}: ${e.canonical.slice(0, 120)}`);
  }
  return { problems, appended: entries.slice(before) };
}

/** Conservation: every account sums to zero against MINT, and nothing but MINT is negative. */
export function conservation(engine, entries) {
  const bal = engine.foldBalances(entries);
  const problems = [];
  let sum = 0;
  for (const [acct, n] of bal) {
    sum += n;
    if (n < 0 && acct !== "MINT") problems.push(`${acct} is negative (${n})`);
  }
  if (sum !== 0) problems.push(`the accounts sum to ${sum}, not 0`);
  return problems;
}

/** A resident's view of the ledger: balance, staked and minted per account. */
export function holdings(engine, entries) {
  return {
    bal: engine.foldBalances(entries),
    staked: engine.foldStaked(entries),
    minted: engine.foldMintCount(entries),
  };
}

const isSystem = (acct) => acct === "MINT" || acct === "BURN" || acct.startsWith("stake:");

/**
 * The step's expectation against what happened. `expect`:
 *   lines:  { <kind>: n }            new ledger lines by the town's classifyEntry kind (exact; unlisted kinds must be 0)
 *   bal:    { <handle>: delta }      liquid balance delta (exact)
 *   staked: { <handle>: delta }      open-stake delta (exact)
 *   sums:   [{ handles, bal }]       a group's summed balance delta, for laws that cap a household, not a handle
 *   touches:[handle]                 residents allowed to move without an exact figure (rare; named in the report)
 *   others: "may-move"               the real town's residents may move (the catch-up step only: the copied
 *                                    town's own owed mints and bundles, which the box's next tick would write)
 * Every resident not named anywhere must not move at all.
 */
export function judge(engine, expect, before, after, appended) {
  const problems = [];
  const kinds = {};
  for (const e of appended) { const k = engine.classifyEntry(e.canonical).kind; kinds[k] = (kinds[k] ?? 0) + 1; }
  const wantLines = expect.lines ?? {};
  for (const k of new Set([...Object.keys(kinds), ...Object.keys(wantLines)]))
    if (expect.others !== "may-move" && (kinds[k] ?? 0) !== (wantLines[k] ?? 0)) problems.push(`lines of kind ${k}: expected ${wantLines[k] ?? 0}, got ${kinds[k] ?? 0}`);

  const delta = (m, a) => (after[m].get(a) ?? 0) - (before[m].get(a) ?? 0);
  const named = new Set([
    ...Object.keys(expect.bal ?? {}), ...Object.keys(expect.staked ?? {}),
    ...(expect.sums ?? []).flatMap((s) => s.handles), ...(expect.touches ?? []),
  ]);
  for (const [h, want] of Object.entries(expect.bal ?? {}))
    if (delta("bal", h) !== want) problems.push(`${h}: balance moved ${delta("bal", h)}, expected ${want}`);
  for (const [h, want] of Object.entries(expect.staked ?? {}))
    if (delta("staked", h) !== want) problems.push(`${h}: staked moved ${delta("staked", h)}, expected ${want}`);
  for (const s of expect.sums ?? []) {
    const got = s.handles.reduce((t, h) => t + delta("bal", h), 0);
    if (got !== s.bal) problems.push(`${s.handles.join("+")}: balance moved ${got} together, expected ${s.bal}`);
  }
  // nobody else moves: a step that pays or debits a resident it did not name is red
  const accounts = new Set([...before.bal.keys(), ...after.bal.keys(), ...before.staked.keys(), ...after.staked.keys()]);
  for (const a of accounts) {
    if (isSystem(a) || named.has(a)) continue;
    if (expect.others === "may-move" && !a.startsWith("sbx-")) continue;
    if (expect.bal?.[a] === undefined && delta("bal", a) !== 0) problems.push(`${a} was not named and its balance moved ${delta("bal", a)}`);
    if (expect.staked?.[a] === undefined && delta("staked", a) !== 0) problems.push(`${a} was not named and its stake moved ${delta("staked", a)}`);
  }
  for (const h of Object.keys(expect.bal ?? {})) if (expect.staked?.[h] === undefined && delta("staked", h) !== 0)
    problems.push(`${h}: staked moved ${delta("staked", h)}, expected 0`);
  return { problems, kinds };
}

// ── the store: the comparators ───────────────────────────────────────────────
//
// Each reads the store and the clone after a step and returns the differences
// as sentences. POS-341's store mint adds itself here.

async function compareStampProjection(sb, { sha, entries }) {
  // the git side is the town's own fold, read here and not from the ingest's derivation
  const bal = sb.engine.foldBalances(entries);
  const rows = [...sb.engine.currentHouseholds(sb.town).keys()].map((handle) => ({ handle, balance: Number(bal.get(handle) ?? 0) }));
  const held = new Map((await sb.q("law_ingester", "SELECT handle, balance FROM stamp_projection WHERE town_sha = $1", [sha])).map((r) => [r.handle, Number(r.balance)]));
  const out = [];
  if (!held.size) out.push(`stamp_projection holds no rows at ${sha.slice(0, 9)}`);
  for (const r of rows) if (held.get(r.handle) !== r.balance) out.push(`stamp_projection ${r.handle}: store ${held.get(r.handle)}, git fold ${r.balance}`);
  return out;
}

async function compareEscrow(sb, { sha, entries }) {
  const pos = sb.engine.foldWorldMarkPositions(entries);
  const rows = await sb.q("law_ingester", "SELECT mark, holder, n FROM escrow_projection WHERE town_sha = $1", [sha]);
  const out = [];
  const held = new Map();
  for (const r of rows) {
    held.set(`${r.mark}|${r.holder}`, Number(r.n));
  }
  for (const [k, n] of pos) if (held.get(k) !== n) out.push(`escrow_projection ${k}: store ${held.get(k)}, git fold ${n}`);
  for (const [k, n] of held) if (!pos.has(k)) out.push(`escrow_projection ${k}: store ${n}, git fold has no open position`);
  return out;
}

async function compareTownStamps(sb, { entries }) {
  const h = holdings(sb.engine, entries);
  const rows = await sb.q("law_ingester", "SELECT handle, balance, mint_count, staked FROM town_stamps");
  const held = new Map(rows.map((r) => [r.handle, r]));
  const out = [];
  for (const [a, n] of h.bal) {
    if (isSystem(a)) continue;
    const r = held.get(a);
    const want = { balance: n, mint_count: h.minted.get(a) ?? 0, staked: h.staked.get(a) ?? 0 };
    if (!r) { if (n || want.mint_count || want.staked) out.push(`town_stamps has no row for ${a} (git: ${JSON.stringify(want)})`); continue; }
    for (const col of ["balance", "mint_count", "staked"])
      if (Number(r[col]) !== want[col]) out.push(`town_stamps ${a}.${col}: store ${r[col]}, git fold ${want[col]}`);
  }
  return out;
}

async function comparePotEscrow(sb, { entries }) {
  const pos = sb.engine.foldPotPositions(entries);
  const tables = await sb.q("law_ingester", "SELECT to_regclass('town_pot_escrow') AS t");
  if (!tables[0]?.t) return [];
  const rows = await sb.q("law_ingester", "SELECT pot, staked FROM town_pot_escrow");
  // the index keeps per-pot totals; compare those
  const want = new Map();
  for (const [k, n] of pos) { const pot = k.split("|")[0]; want.set(pot, (want.get(pot) ?? 0) + n); }
  const out = [];
  const held = new Map(rows.map((r) => [r.pot, Number(r.staked)]));
  for (const [pot, n] of want) if (pot.startsWith("sbx-") && held.get(pot) !== n) out.push(`town_pot_escrow ${pot}: store ${held.get(pot)}, git fold ${n}`);
  return out;
}

/**
 * THE GIT MINT AGAINST THE STORE MINT (POS-366, the comparison; POS-341 Q4).
 * Every pass of the store's runner this step (ctx.mintPass records the head it
 * started on and the head it left) is run again by the town's OWN `--append`
 * in a twin checkout at the starting head: the same mail, the same rooms, the
 * same ledger, and the store's pins as the registry seeded them. The two
 * ledgers must agree line for line, signature included (a seal is the text's
 * and the key is one key, so equal lines sign equal); the first line that
 * differs is named. A pass that appended nothing is held to an --append that
 * appends nothing. Exported for test/stamp-sandbox.test.mjs.
 *
 * IT COUNTS WHAT IT COMPARED (Wright's review of #435): `sb.mintCompared`
 * holds the passes run again and the ledger lines held side by side, the run's
 * report carries both, and a run that compared no pass or no line is RED
 * (`mintComparisonProblem`): a comparison that saw nothing is not a green.
 */
export async function compareMints(sb) {
  const out = [];
  const tally = (sb.mintCompared ??= { passes: 0, lines: 0 });
  for (const { before, after } of sb.mintRuns?.splice(0) ?? []) {
    const twin = join(sb.dir, `mint-twin-${before.slice(0, 9)}`);
    git(sb.town, "worktree", "add", "-q", "--detach", twin, before);
    try {
      const r = spawnSync(process.execPath, [join(twin, "tools", "stamp-mint.mjs"), "--append", "--key", sb.keyPath, "--repo", twin],
        { cwd: twin, env: childEnv(sb), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      if (r.status !== 0) { out.push(`the town's --append at ${before.slice(0, 9)} exited ${r.status}: ${`${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-2).join(" | ")}`); continue; }
      const held = sb.engine.parseStampLedger(git(sb.town, "show", `${before}:${LEDGER_REL}`)).length;
      const town = sb.engine.parseStampLedger(readFileSync(join(twin, LEDGER_REL), "utf8"));
      const store = sb.engine.parseStampLedger(git(sb.town, "show", `${after}:${LEDGER_REL}`));
      const at = (sha) => sha.slice(0, 9);
      tally.passes++;
      tally.lines += Math.max(town.length, store.length) - held;
      for (let i = 0; i < Math.max(town.length, store.length); i++) {
        if (town[i]?.raw === store[i]?.raw) continue;
        out.push(`the mint at ${at(before)} → ${at(after)}: line ${i + 1} differs (the town's --append wrote ${town.length - held} line(s), the store's runner ${store.length - held})\n` +
          `      town --append: ${town[i]?.raw ?? "(no line)"}\n      store runner : ${store[i]?.raw ?? "(no line)"}`);
        break;
      }
    } finally {
      git(sb.town, "worktree", "remove", "--force", twin);
    }
  }
  return out;
}

/** The run's verdict on the comparison itself: a sentence when it compared nothing, else null. */
export function mintComparisonProblem(tally) {
  const { passes = 0, lines = 0 } = tally ?? {};
  if (!passes) return "the git mint against the store mint compared no runner pass: nothing was held to the town's --append";
  if (!lines) return `the git mint against the store mint compared ${passes} runner pass(es) and no ledger line: every pass appended nothing`;
  return null;
}

export const COMPARATORS = [
  ["stamp_projection", compareStampProjection],
  ["escrow_projection", compareEscrow],
  ["town_stamps", compareTownStamps],
  ["town_pot_escrow", comparePotEscrow],
  ["the git mint against the store mint", compareMints],
];

// ── the store against its export, after every step (POS-1309) ───────────────
//
// Darko, 2026-12-08 (POS-1309/b): "finish the store path". Once the switch is on, every supported successful landing leaves
// the store's chain and its signed export at the same head: the run NEVER catches the store up (no stamp-lines --sync after
// a step, no residue commit of the ledger), so a writer that lands around the store leaves it behind and the step is red.
// Before the switch, the store does not move at all: a writer that recorded into it with the switch unset is red too.

/** Prod's store at the approved read (Rivet, 2026-12-07): a valid prefix of 44,110 lines against 47,204 exported. */
export const PROD_BEHIND = Object.freeze({ held: 44_110, exported: 47_204 });

/** How many of `n` exported lines a store behind in prod's proportion holds: at least one line behind, never none held. */
export function behindPrefix(n, { held, exported } = PROD_BEHIND) {
  if (n < 2) return 0;
  return Math.min(n - 1, Math.max(1, Math.floor((n * held) / exported)));
}

/** The switch, for this process's own office modules (children read it from childEnv). */
export function setSwitch(sb, on) {
  sb.storeOn = Boolean(on);
  if (sb.storeOn) process.env.STAMP_LINES = "store";
  else delete process.env.STAMP_LINES;
}

/**
 * The store's head against the export, as sentences (none when they agree). `head` is stamp_lines' last row
 * ({ seq, canonical, sig, seal }) or null; `entries` the export's parsed lines; `seals` their chain. With the switch on the
 * head must BE the export's last line; with it off it must be `before`, the head the step started on (the store never moves
 * with the switch unset).
 */
export function storeAgainstExport({ on, head, before = null, entries, seals }) {
  const at = (h) => (h ? `${h.seq} (${String(h.seal).slice(0, 12)})` : "empty");
  if (!on) {
    if ((head?.seq ?? 0) !== (before?.seq ?? 0) || (head?.seal ?? null) !== (before?.seal ?? null))
      return [`the store moved with the switch unset: its head was ${at(before)} and is ${at(head)}`];
    return [];
  }
  const n = entries.length;
  if ((head?.seq ?? 0) !== n) return [`the store's head is ${at(head)} and the export holds ${n} line(s): a landing went around the store, which is now ${n - (head?.seq ?? 0)} line(s) behind (or ahead)`];
  const last = entries[n - 1];
  if (n && (head.canonical !== last.canonical || head.sig !== last.sig || head.seal !== seals[n - 1]))
    return [`the store's head ${at(head)} is not the export's line ${n}: the text, signature or seal differs`];
  return [];
}

// ── the sandbox ──────────────────────────────────────────────────────────────

/**
 * Build the throwaway town and store. Answers the sandbox object the script
 * drives (`sb`). `log` receives progress lines.
 */
/** The town commit the office pins: the code it runs next to a key or the store (src/town-pins/PINS.json). */
export const pinnedTownCommit = (root = PIN_ROOT) => JSON.parse(readFileSync(join(root, "PINS.json"), "utf8")).town_commit;

/** The ref the sandbox runs the town at: `--at`, else the office's pinned commit for the default checkout, else null (a named checkout's own HEAD). */
export const townRefToRun = ({ townSource = null, townAt = null, pinned = pinnedTownCommit } = {}) => townAt ?? (townSource == null ? pinned() : null);

/**
 * `ref` as a commit of the town checkout `source`, or a setup error naming what to fetch. Never another commit in its place:
 * a sandbox that quietly ran the wrong town would be green about code the office does not run.
 */
export function townCommitOf(source, ref) {
  try { return git(source, "rev-parse", "--verify", `${ref}^{commit}`); }
  catch {
    throw Object.assign(new Error(`the town checkout at ${source} does not hold ${ref}${/^[0-9a-f]{40}$/.test(ref) ? " (the commit the office pins)" : ""}: fetch it first (git -C ${source} fetch origin ${ref}), or name the town with --town / --at`), { setup: true });
  }
}

export async function openSandbox({ townSource, townAt = null, log = () => {} } = {}) {
  const source = resolve(townSource ?? join(OFFICE, "town-clone"));
  if (!existsSync(join(source, LEDGER_REL))) throw new Error(`no ${LEDGER_REL} under ${source}: --town must be a town checkout`);
  // POS-1161: the pinned town by default; a named checkout without --at runs its own HEAD; --at names a commit of it
  const want = townRefToRun({ townSource, townAt });
  const sourceSha = want ? townCommitOf(source, want) : git(source, "rev-parse", "HEAD");
  const dir = mkdtempSync(join(tmpdir(), "stamp-sandbox-"));
  const sb = { dir, source, sourceSha, townAt: want, town: join(dir, "town"), keyPath: join(dir, "sandbox-key.pem"), steps: [], cleanups: [] };

  // the key: fresh, throwaway, never the box's
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  sb.keyPem = privateKey.export({ type: "pkcs8", format: "pem" });
  sb.pubPem = publicKey.export({ type: "spki", format: "pem" });
  writeFileSync(sb.keyPath, sb.keyPem);

  // the town: a local clone with no remote, on its own branch, sparse (POS-652): every
  // letter a step writes is dated on or after the clock's first day, so only the older
  // ones are left out, and `git add` takes everything the script writes
  sb.before = clockStart((rel) => git(source, "show", `${sourceSha}:${rel}`));
  log(`cloning the town at ${sourceSha.slice(0, 9)} (${source}), less the letters dated before ${sb.before}`);
  // LF as the box has it: standinClone keeps a Windows machine's autocrlf from rewriting the ledger's bytes
  standinClone("town", source, sb.town, { before: sb.before });
  for (const r of git(sb.town, "remote").split("\n").filter(Boolean)) git(sb.town, "remote", "remove", r);
  git(sb.town, "checkout", "-q", "-B", "sandbox", sourceSha);
  git(sb.town, "config", "user.name", BOT.BOT_NAME);
  git(sb.town, "config", "user.email", BOT.BOT_EMAIL);
  if (git(sb.town, "remote")) throw new Error("the sandbox town still has a remote");

  sb.engine = await importFrom(join(sb.town, "tools", "stamp-mint.mjs"));
  return sb;
}

/** The setup commit: real outboxes emptied, the ledger re-signed, the sandbox public key in place. */
export function prepareTown(sb, { log = () => {} } = {}) {
  const wp = join(sb.town, "WHITE_PAGES");
  let held = 0;
  for (const room of readdirSync(wp, { withFileTypes: true })) {
    if (!room.isDirectory()) continue;
    const ob = join(wp, room.name, "outbox");
    if (!existsSync(ob)) continue;
    for (const f of readdirSync(ob, { withFileTypes: true })) {
      if (f.name === ".gitkeep") continue;
      rmSync(join(ob, f.name), { recursive: true, force: true });
      held++;
    }
  }
  const { lines, carried } = resignTown(sb.town, sb.keyPem, sb.engine);
  git(sb.town, "add", "-A");
  git(sb.town, "commit", "-q", "-m", `sandbox: the ledger re-signed under a throwaway key; ${held} real outbox item(s) set aside`);
  log(`setup commit: ${held} real outbox item(s) set aside, ${lines} ledger lines re-signed` +
    (carried.length ? `; ${carried.length} ruled exception(s) the town names by signature carried to the new signature (${carried.map((c) => `${c.file}:line ${c.line}`).join(", ")})` : ""));
  return { held, carried };
}

/**
 * THE SANDBOX'S OWN PINS (POS-1161). After the setup commit (the re-sign and the carried signatures), pin THAT commit's pinned
 * modules into `<sandbox dir>/town-pins` with the office's own writer (tools/town-pins.mjs --write --out, the dev office's route),
 * check them against the clone, and point TOWN_PINS_DIR at them: for every child (childEnv) and for this process's own office readers.
 * The office's real pins stay as they were; the folder is outside the clone (the writer refuses one inside it) and goes with the
 * sandbox's directory. Answers `{ pinsDir, setupCommit, files }`; throws a setup error when the pins cannot be written or do not check.
 */
export function pinSandboxTown(sb, { log = () => {} } = {}) {
  const setupCommit = git(sb.town, "rev-parse", "HEAD");
  const pinsDir = join(sb.dir, "town-pins");
  const run = (args) => spawnSync(process.execPath, [join(OFFICE, "tools", "town-pins.mjs"), ...args], { cwd: OFFICE, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, TOWN_PINS_DIR: "" } });
  const written = run(["--write", "--town", sb.town, "--ref", setupCommit, "--out", pinsDir]);
  if (written.status !== 0) throw Object.assign(new Error(`the sandbox's own town pins could not be written: ${(written.stderr || written.stdout || "").trim().split("\n").slice(-1)[0]}`), { setup: true });
  const checked = run(["--check", "--town", sb.town, "--out", pinsDir]);
  if (checked.status !== 0) throw Object.assign(new Error(`the sandbox's own town pins do not match its clone at the setup commit: ${(checked.stderr || checked.stdout || "").trim().split("\n").slice(0, 3).join(" | ")}`), { setup: true });
  const files = Object.keys(JSON.parse(readFileSync(join(pinsDir, "PINS.json"), "utf8")).files).length;
  const had = Object.hasOwn(process.env, "TOWN_PINS_DIR"), prior = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinsDir;
  sb.cleanups.push(() => { if (had) process.env.TOWN_PINS_DIR = prior; else delete process.env.TOWN_PINS_DIR; });
  Object.assign(sb, { pinsDir, setupCommit });
  log(`pins: the sandbox's own ${files} pinned town files at its setup commit ${setupCommit.slice(0, 9)} (TOWN_PINS_DIR; the office's real pins untouched)`);
  return { pinsDir, setupCommit, files };
}

/**
 * A TOWN CHECKOUT MOVED ONTO ANOTHER KEY, in its working tree (no commit): the
 * ledger re-signed line by line (the seals do not move), the town's public key
 * replaced by `keyPem`'s, and the ruled exceptions the town names by signature
 * carried to the new signatures. The one re-sign the sandbox, the dev rehearsal's
 * local stand-in and the dev box's freshen (tools/dev-ledger-resign.mjs) all use.
 * Answers `{ lines, carried, pubPem }`.
 */
export function resignTown(town, keyPem, engine) {
  const ledgerPath = join(town, LEDGER_REL);
  const text = readFileSync(ledgerPath, "utf8");
  const copy = resignLedger(text, keyPem, engine);
  writeFileSync(ledgerPath, copy);
  const pubPem = createPublicKey(keyPem).export({ type: "spki", format: "pem" });
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), pubPem);
  const carried = carryRuledSignatures(town, engine.parseStampLedger(text), engine.parseStampLedger(copy));
  return { lines: engine.parseStampLedger(text).length, carried, pubPem };
}

/**
 * THE TOWN NAMES SOME RULED EXCEPTIONS BY SIGNATURE (stamp-verify.mjs §
 * RULED_WELCOMES: three welcome lines the founder ruled stay out). A signature
 * is bound to the key, so the re-signed copy would turn exactly those lines red.
 * Each old signature that appears in a town tool is replaced, in the throwaway
 * clone only, by the new signature of the SAME line: the exception still names
 * that one line and nothing else.
 */
export function carryRuledSignatures(town, before, after) {
  const map = new Map();
  before.forEach((e, i) => { if (e.sig && after[i]?.sig && after[i].canonical === e.canonical) map.set(e.sig, { sig: after[i].sig, line: i + 1 }); });
  const carried = [];
  const dir = join(town, "tools");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".mjs"))) {
    const p = join(dir, f);
    let src = readFileSync(p, "utf8");
    const found = [...new Set(src.match(/[A-Za-z0-9_-]{86}/g) ?? [])].filter((s) => map.has(s));
    if (!found.length) continue;
    for (const s of found) { src = src.split(s).join(map.get(s).sig); carried.push({ file: `tools/${f}`, line: map.get(s).line }); }
    writeFileSync(p, src);
  }
  return carried;
}

/** The store, seeded as prod's was. The town index seeds in a child from a snapshot; `sb.indexReady` resolves when it has. */
export async function openStore(sb, { log = () => {} } = {}) {
  const { startStore } = await importFrom(join(OFFICE, "test/helpers/embedded-store.mjs"));
  sb.store = await startStore({ db: SANDBOX_DB });
  sb.cleanups.push(() => sb.store.stop());
  const clients = new Map();
  sb.q = async (role, text, params = []) => {
    if (!clients.has(role)) clients.set(role, await sb.store.connect(role, SANDBOX_DB));
    return (await clients.get(role).query(text, params)).rows;
  };
  sb.client = async (role) => { if (!clients.has(role)) clients.set(role, await sb.store.connect(role, SANDBOX_DB)); return clients.get(role); };
  sb.cleanups.unshift(async () => { for (const c of clients.values()) await c.end().catch(() => {}); });

  // in-process office modules read process.env: point it at the sandbox, and nowhere else
  const env = childEnv(sb);
  for (const k of Object.keys(process.env)) if (/^(PG[A-Z]*|WORLD2_[A-Z_]*URL)$/.test(k)) delete process.env[k];
  Object.assign(process.env, {
    WORLD2_PG: env.WORLD2_PG, WORLD2_PG_URL: env.WORLD2_PG_URL, STAMP_KEY: sb.keyPath, TOWN_PUSH: "0",
    TOWN_CLONE: sb.town, TOWN_TZ: env.TOWN_TZ, ...BOT,
  });
  setSwitch(sb, Boolean(sb.storeOn));
  const u = new URL(process.env.WORLD2_PG_URL);
  if (u.hostname !== "127.0.0.1") throw new Error(`the sandbox store must be local, not ${u.hostname}`);

  // the registry, from the town's two files (the store is the record since POS-158)
  const { rowsFromRegistry } = await importFrom(join(OFFICE, "src/registry-rows.mjs"));
  const { insertRegistryRows } = await importFrom(join(OFFICE, "src/registry-store.mjs"));
  const readJson = (rel) => JSON.parse(readFileSync(join(sb.town, rel), "utf8"));
  const counts = await insertRegistryRows(rowsFromRegistry(readJson("tools/households.json"), readJson("tools/github-ids.json")));
  log(`store: registry seeded (${counts.households} households, ${counts.pins} pins)`);

  // the stamp projection at the setup commit
  sb.sha = git(sb.town, "rev-parse", "HEAD");
  await ingestStamps(sb);

  // PRODUCTION'S SHAPE (POS-1309): the switch is unset and the store holds a VALID PREFIX of the chain, behind its export
  // in the proportion prod's was at the approved read (44,110 of 47,204 lines, 2026-12-07). Every line is the real one,
  // sealed and signature-checked by the store's own stampRowsPast; only the tail is left out, as a store whose sync stopped.
  // The town index below is seeded with the switch unset, so it folds on the file's key base, as prod's did before the switch.
  const { stampRowsPast, insertStampRowsVia, lockStampLinesVia } = await importFrom(join(OFFICE, "src/stamp-lines.mjs"));
  const rows = stampRowsPast(sb.town, null, { engine: sb.engine });
  const held = behindPrefix(rows.length);
  const pen = await sb.client("office_api");
  await pen.query("BEGIN");
  try { await lockStampLinesVia(pen); await insertStampRowsVia(pen, rows.slice(0, held)); await pen.query("COMMIT"); }
  catch (e) { await pen.query("ROLLBACK").catch(() => {}); throw e; }
  sb.storeStart = { held, exported: rows.length };
  log(`store: the chain recorded BEHIND its export, as prod's: ${held} of ${rows.length} lines; the switch is unset`);

  // the town index: the whole history once, in a child, from a snapshot (the box seeded it once too)
  const snap = join(sb.dir, "town-at-setup");
  standinClone("town", sb.town, snap, { before: sb.before }); // sparse as the town is (POS-652)
  const seedSha = sb.sha;
  sb.indexHead = seedSha;
  sb.indexReady = new Promise((ok, no) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [join(OFFICE, "world2/tools/town-index-ingest.mjs"), "--town-repo", snap, "--sha", seedSha, "--seed", "--json"],
      { cwd: OFFICE, env: { ...childEnv(sb), ...pgEnv(sb, "law_ingester") }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("exit", (code) => {
      if (code === 0) { log(`store: town index seeded in ${Math.round((Date.now() - t0) / 1000)} s`); ok(); }
      else {
        // the error's own sentence first, then the stack's tail: the tail alone named only where (#442's first run)
        const lines = (err || out).trim().split("\n");
        const why = lines.find((l) => /Error|FATAL|refus/.test(l));
        no(new Error(`the town index seed exited ${code}: ${[why, ...lines.slice(-2)].filter(Boolean).join(" | ")}`));
      }
    });
  });
  sb.indexReady.catch(() => {});
}

/** stamp-ingest's one transaction at the clone's HEAD: stamps, roll, escrow. */
export async function ingestStamps(sb) {
  const { deriveStamps, writeStamps } = await importFrom(join(OFFICE, "world2/tools/stamp-ingest.mjs"));
  const { deriveRoll } = await importFrom(join(OFFICE, "world2/tools/roll-ingest.mjs"));
  const { deriveEscrow } = await importFrom(join(OFFICE, "world2/tools/escrow-ingest.mjs"));
  const townSha = git(sb.town, "rev-parse", "HEAD");
  const [{ rows }, roll, escrow] = await Promise.all([deriveStamps({ townRepo: sb.town }), deriveRoll({ townRepo: sb.town }), deriveEscrow({ townRepo: sb.town })]);
  await writeStamps(await sb.client("law_ingester"), { townSha, rows, rollRows: roll.rows, escrowRows: escrow.rows });
  return townSha;
}

/** The town index's delta from its head to the clone's HEAD (the stamp folds added, never refolded). */
export async function ingestIndexDelta(sb) {
  await sb.indexReady;
  const { ingest } = await importFrom(join(OFFICE, "world2/tools/town-index-ingest.mjs"));
  const sha = git(sb.town, "rev-parse", "HEAD");
  if (sha === sb.indexHead) return;
  await ingest(await sb.client("law_ingester"), { townRepo: sb.town, sha });
  sb.indexHead = sha;
}

export async function closeSandbox(sb, { keep = false, log = () => {} } = {}) {
  for (const c of sb.cleanups) { try { await c(); } catch (e) { log(`cleanup: ${e.message}`); } }
  if (keep) { log(`kept: ${sb.dir}`); return; }
  try { rmSync(sb.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { log(`left ${sb.dir} behind (${e.code ?? e.message})`); }
}

// ── the run ──────────────────────────────────────────────────────────────────

const readLedger = (sb) => readFileSync(join(sb.town, LEDGER_REL), "utf8");

/** The town's own full verifier, as the box's crossing chain runs it. */
export function fullVerify(sb) {
  const r = spawnSync(process.execPath, [join(sb.town, "tools", "stamp-verify.mjs")], { cwd: sb.town, env: childEnv(sb), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const text = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  return { ok: r.status === 0, line: text.split("\n").filter(Boolean).slice(-1)[0] ?? "", text };
}

/**
 * Run the script. Answers `{ green, steps: [{ id, event, title, ok, problems, notes, ms }], ... }`.
 * Stops at the first red step: what follows a red step would be judged against
 * a state the script did not intend.
 */
// ── WHERE IT NEVER RUNS (POS-994, Wright 2026-11-16 08:5x EST) ───────────────
// This sandbox is exempt from the office's pin law (test/town-tool.test.mjs §
// the source law) BY NAME, for one reason: its whole job is to run the --town
// checkout's OWN engines (stamp-mint, ballot, epoch-close, the ferry), often a
// town PR's, against this office tree, which is exactly the code the office
// otherwise refuses to run unpinned. That is safe only where no real mint key
// can be reached. So it refuses to start where one is present: the box's key
// path, or the path the office environment names for the mint (STAMP_KEY).
/** The places a real stamp key would be on a machine that mints. */
export const stampKeyPaths = (env = process.env) => [
  "/srv/postmark-office/stamp-key.pem",      // prod's mint key
  "/srv/postmark-office-dev/stamp-key.pem",  // dev's own mint key (POS-354)
  env.STAMP_KEY,                             // the office env's mint key
  env.WITNESS_KEY,                           // the witness's key (Truey's review of #1065: "a key or the store")
].filter(Boolean);

/**
 * Null where none of `paths` exists and no store credential is named; else the
 * sentence the sandbox refuses with. The store's credentials (WORLD2_PG_URL) are
 * refused like a key (Truey's re-read of #1065, finding 6: "a key or the store").
 */
export function stampKeyRefusal(paths = stampKeyPaths(), { storeUrl = process.env.WORLD2_PG_URL } = {}) {
  if (storeUrl) return `stamp-sandbox: refused — the store's credentials are present (WORLD2_PG_URL). The sandbox runs the town checkout's own engines, unpinned (POS-994), so it never runs where the store can be reached; it opens its own store.`;
  const hit = paths.find((p) => existsSync(p));
  return hit ? `stamp-sandbox: refused — a stamp key is present at ${hit}. The sandbox runs the town checkout's own engines, unpinned (POS-994), so it never runs where a mint key can be reached; run it on a machine without one.` : null;
}

export async function runSandbox({ townSource, townAt = null, keep = false, log = () => {} } = {}) {
  const refused = stampKeyRefusal();
  if (refused) throw new Error(refused);
  const t0 = Date.now();
  const report = { green: false, office_head: null, town_source: null, town_sha: null, steps: [], verifies: 0 };
  try { report.office_head = git(OFFICE, "rev-parse", "HEAD"); } catch { /* an exported tree */ }
  let sb;
  try {
    sb = await openSandbox({ townSource, townAt, log });
    report.town_source = sb.source;
    report.town_sha = sb.sourceSha;
    report.town_at = sb.townAt; // the ref asked for: the office's pinned commit by default, null for a named checkout's own HEAD
    report.sandbox = sb.dir;
    prepareTown(sb, { log });
    report.pins = pinSandboxTown(sb, { log }); // before the store: the in-process readers and every child run under the sandbox's own pins
    await openStore(sb, { log });

    // the whole real history, verified once under the sandbox key, before any event
    const v0 = fullVerify(sb);
    report.verifies++;
    report.history = v0.line;
    if (!v0.ok) throw Object.assign(new Error(`the re-signed history does not verify: ${v0.line}`), { setup: true });
    log(`history: ${v0.line}`);

    const { scenario } = await importFrom(join(HERE, "stamp-sandbox-script.mjs"));
    const ctx = await makeContext(sb, { log });
    const steps = scenario(ctx);
    report.events = [...new Set(steps.map((s) => s.event))];
    let prevText = readLedger(sb);
    let before = holdings(sb.engine, sb.engine.parseStampLedger(prevText));

    const { stampHeadVia } = await importFrom(join(OFFICE, "src/stamp-lines.mjs"));
    const storeHead = async () => stampHeadVia(await sb.client("office_api"));
    report.store = { start: sb.storeStart, activated_at: null, checks: 0 };
    for (const step of steps) {
      const s0 = Date.now();
      const rec = { id: step.id, event: step.event, title: step.title, ok: false, problems: [], notes: [], findings: [] };
      report.steps.push(rec);
      log(`· ${step.id} [${step.event}] ${step.title}`);
      const headBefore = await storeHead();
      let result;
      try { result = await step.run(ctx); }
      catch (e) { rec.problems.push(`the step threw: ${String(e?.stack ?? e).split("\n").slice(0, 4).join(" | ")}`); }
      if (result?.notes) rec.notes.push(...result.notes);
      // a door's refusal is an answer, not a throw: name it, so a red step says why nothing landed
      for (const r of [result, ...(Array.isArray(result) ? result : [])])
        if (r?.error) rec.notes.push(`a door refused: ${r.error.code ?? ""} ${r.error.defect ?? JSON.stringify(r.error)}`.trim());

      const nextText = readLedger(sb);
      const entries = sb.engine.parseStampLedger(nextText);
      const chain = chainCheck(sb.engine, prevText, nextText, sb.pubPem);
      rec.problems.push(...chain.problems.map((p) => `seal chain: ${p}`));
      rec.problems.push(...conservation(sb.engine, entries).map((p) => `conservation: ${p}`));
      const after = holdings(sb.engine, entries);
      const expect = typeof step.expect === "function" ? step.expect(ctx, result) : (step.expect ?? {});
      const j = judge(sb.engine, expect, before, after, chain.appended);
      rec.problems.push(...j.problems.map((p) => `expected outcome: ${p}`));
      rec.lines = j.kinds;
      if (step.check) {
        try {
          // a check's "finding: …" is a defect the script has measured and named but does not gate on
          // (a ruling or another lane's fix is owed); it is reported on every run until it stops being true
          for (const p of (await step.check(ctx, result)) ?? []) {
            if (/^finding: /.test(p)) rec.findings.push(p.slice(9));
            else rec.problems.push(`${step.event}: ${p}`);
          }
        } catch (e) { rec.problems.push(`the step's own check threw: ${e.message}`); }
      }
      if (step.finding) rec.findings.push(step.finding);

      // POS-1309: ledger lines left on disk are a landing that did not happen. The run never commits them for the writer: a
      // raw commit of the ledger is exactly the bypass this run exists to catch. (Other files a step leaves are committed.)
      if (git(sb.town, "status", "--porcelain", "--", LEDGER_REL))
        rec.problems.push(`unlanded: the step left ${chain.appended.length} ledger line(s) on disk that no supported landing took (a raw commit of them would go around the store)`);
      if (git(sb.town, "status", "--porcelain")) { git(sb.town, "add", "-A"); git(sb.town, "commit", "-q", "-m", `sandbox: ${step.id} residue`); rec.notes.push("the step left uncommitted files; the sandbox committed them"); }

      // POS-1309: the store against its export, with NO catch-up: equal heads with the switch on, an unmoved store with it off
      try {
        const head = await storeHead();
        const seals = sb.engine.sealChain(entries.map((e) => e.canonical));
        rec.problems.push(...storeAgainstExport({ on: sb.storeOn, head, before: headBefore, entries, seals }).map((p) => `store (its head against the export): ${p}`));
        rec.store = `${sb.storeOn ? "switch on" : "switch unset"}; store head ${head?.seq ?? 0}, export ${entries.length}`;
        rec.notes.push(`the store: ${rec.store}`);
        report.store.checks++;
        if (sb.storeOn && !report.store.activated_at) report.store.activated_at = step.id;
      } catch (e) { rec.problems.push(`store (its head against the export): ${String(e?.message ?? e).slice(0, 300)}`); }
      const sha = git(sb.town, "rev-parse", "HEAD");
      try {
        await ingestStamps(sb);
        await ingestIndexDelta(sb);
        for (const [name, cmp] of COMPARATORS)
          rec.problems.push(...(await cmp(sb, { sha, entries })).map((p) => `store (${name}): ${p}`));
      } catch (e) { rec.problems.push(`store: ${String(e?.message ?? e).slice(0, 300)}`); }

      if (step.verify) {
        const v = fullVerify(sb);
        report.verifies++;
        rec.verify = v.line;
        if (!v.ok) rec.problems.push(`stamp-verify: ${v.line}`);
      }
      rec.ms = Date.now() - s0;
      rec.ok = rec.problems.length === 0;
      log(`  ${rec.ok ? "green" : "RED"} (${Math.round(rec.ms / 100) / 10} s)${rec.ok ? "" : "\n    " + rec.problems.join("\n    ")}`);
      prevText = nextText;
      before = after;
      if (!rec.ok) break;
    }

    // POS-1309: a run whose store never switched on rehearsed nothing of the store path: red, whatever its steps said
    if (report.steps.length && report.steps.every((s) => s.ok) && !sb.storeOn)
      report.steps.push({ id: "final", event: "activation", title: "the store was activated", ok: false, problems: ["the run ended with the switch unset: activation never went green"], notes: [] });
    if (report.steps.length && report.steps.every((s) => s.ok)) {
      const v = fullVerify(sb);
      report.verifies++;
      report.final_verify = v.line;
      report.green = v.ok;
      if (!v.ok) report.steps.push({ id: "final", event: "verify", title: "the town's full verifier over the finished ledger", ok: false, problems: [`stamp-verify: ${v.line}`], notes: [] });
      report.mint_comparison = { passes: sb.mintCompared?.passes ?? 0, lines: sb.mintCompared?.lines ?? 0 };
      const none = mintComparisonProblem(report.mint_comparison);
      if (none) {
        report.green = false;
        report.steps.push({ id: "final", event: "comparison", title: "the git mint against the store mint compared something", ok: false, problems: [none], notes: [] });
      }
    }
  } catch (e) {
    report.error = String(e?.message ?? e);
    report.setup_failed = Boolean(e?.setup) || !report.steps.length;
  } finally {
    if (sb) await closeSandbox(sb, { keep, log });
    report.ms = Date.now() - t0;
  }
  return report;
}

// ── the context the script drives ────────────────────────────────────────────

const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The synthetic clock's first day: the day after the newest line of the stamp and mail ledgers. `read(rel)` answers a file's text. */
export function clockStart(read) {
  const tail = (rel) => {
    const m = [...read(rel).matchAll(/^- (\d{4}-\d{2}-\d{2}) /gm)];
    return m.length ? m.map((x) => x[1]).sort().at(-1) : "1970-01-01";
  };
  return addDays([tail(LEDGER_REL), tail("WHITE_PAGES/mail-ledger.md")].sort().at(-1), 1);
}

async function makeContext(sb, { log }) {
  const start = clockStart((rel) => readFileSync(join(sb.town, rel), "utf8"));

  const ctx = {
    sb, log, town: sb.town, office: OFFICE, keyPath: sb.keyPath, engine: sb.engine,
    clock: { start, date: start, addDays },
    env: (extra) => childEnv(sb, extra),
    git: (...a) => git(sb.town, ...a),
    importOffice: (rel) => importFrom(join(OFFICE, rel)),
    importTown: (rel) => importFrom(join(sb.town, rel)),
    entries: () => sb.engine.parseStampLedger(readLedger(sb)),
    holdings: () => holdings(sb.engine, sb.engine.parseStampLedger(readLedger(sb))),

    /** Move the clock to an absolute date (never backwards). */
    setDate(date) { if (date < ctx.clock.date) throw new Error(`the clock never runs backwards (${ctx.clock.date} → ${date})`); ctx.clock.date = date; },
    nextDay() { ctx.clock.date = addDays(ctx.clock.date, 1); return ctx.clock.date; },

    /** The town-index delta at the clone's HEAD (the ferry chain's ingest, POS-341 Q2). */
    ingest: () => ingestIndexDelta(sb),
    /** The mint pass from the store (world2/tools/stamp-mint-run.mjs), which commits its own lines. */
    mintPass(message) {
      const before = git(sb.town, "rev-parse", "HEAD");
      const run = ctx.officeTool("world2/tools/stamp-mint-run.mjs", ["--append", "--key", sb.keyPath, "--clone", sb.town, "--message", message]);
      // the comparator runs the town's --append from `before` and holds it to `after` (compareMints)
      (sb.mintRuns ??= []).push({ before, after: git(sb.town, "rev-parse", "HEAD") });
      return run;
    },
    /**
     * ACTIVATION, in the prod order (deploy/DEPLOY.md § the store mint at the crossing, steps 6 and 7; deploy/STAMP-STORE-CUTOVER.md):
     * the chain recorded (stamp-lines --sync), proved (--verify), the mint's parity over the populated town (stamp-mint-parity),
     * and only when all three are green, the switch. A red one leaves the switch unset. Answers each command's exit and output.
     */
    activate() {
      const run = (rel, args) => ctx.officeTool(rel, args, { allowFail: true });
      const before = run("world2/tools/stamp-lines.mjs", ["--verify", "--clone", sb.town]);
      const sync = run("world2/tools/stamp-lines.mjs", ["--sync", "--clone", sb.town]);
      const verify = sync.code === 0 ? run("world2/tools/stamp-lines.mjs", ["--verify", "--clone", sb.town]) : null;
      const parity = verify?.code === 0 ? run("world2/tools/stamp-mint-parity.mjs", ["--clone", sb.town]) : null;
      if (parity?.code === 0) setSwitch(sb, true);
      return { before, sync, verify, parity, on: sb.storeOn };
    },

    /**
     * THE SUPPORTED LANDING FOR LINES A TOWN VERB WROTE (POS-1309): tools/stamp-land.mjs, as an operator runs it after a
     * hand-run verb (the crossing no longer runs it: deploy/ferry-crossing.sh § ledger_landed). With the switch unset it is the plain pen
     * commit and the store is not touched; with it on, the store's landing. Any other file the act wrote is committed after.
     */
    land(message) {
      const r = ctx.officeTool("tools/stamp-land.mjs", ["--clone", sb.town, "--message", message, "--json"], { allowFail: true });
      let out = null;
      try { out = JSON.parse(r.out.trim().split("\n").filter((l) => l.startsWith("{")).at(-1)); } catch { /* named below */ }
      if (r.code !== 0 || !out) throw new Error(`stamp-land did not land "${message}" (exit ${r.code}): ${r.out.trim().split("\n").slice(-2).join(" | ")}`);
      ctx.commit(message);
      return out;
    },

    /** Commit what a step wrote that is NOT the stamp ledger (a pot or ballot file, letters, posts). Never the ledger: that is a landing. */
    commit(message) {
      if (!git(sb.town, "status", "--porcelain")) return null;
      if (git(sb.town, "status", "--porcelain", "--", LEDGER_REL))
        throw new Error(`a raw commit ("${message}") would take the stamp ledger around the store: its lines land through a supported landing (the writer's own, or ctx.land)`);
      git(sb.town, "add", "-A");
      git(sb.town, "commit", "-q", "-m", message);
      return git(sb.town, "rev-parse", "HEAD");
    },

    /**
     * THE KEEP TICK'S MINT AND WELCOME, as deploy/office-keep.sh runs them. Switch unset: the town's own --append, the welcome
     * pass, one pen commit (the switch-off road). Switch on (POS-1166, POS-1309): --prepare decides what is owed from the store
     * and appends it, the welcome pass writes its lines, and --land lands every line past the plan's head through the store,
     * even when the mint owed nothing ("mint: tick pass (welcome, bug stages)").
     */
    keepTick() {
      const date = ctx.clock.date;
      const welcome = () => ctx.officeTool("deploy/welcome-pass.mjs", ["--town", sb.town, "--key", sb.keyPath, "--date", date], { allowFail: true });
      if (!sb.storeOn) {
        const mint = ctx.townTool("stamp-mint.mjs", ["--append", "--key", sb.keyPath, "--repo", sb.town]);
        const wel = welcome();
        const landed = ctx.land("mint: tick catch-up pass");
        return { mint: mint.out, welcome: wel.out, welcomeCode: wel.code, landed };
      }
      const plan = join(sb.dir, "keep-mint-plan.json");
      const prep = ctx.officeTool("world2/tools/stamp-mint-run.mjs", ["--prepare", plan, "--key", sb.keyPath, "--clone", sb.town]);
      const wel = welcome();
      const message = /"appended":0[,}]/.test(readFileSync(plan, "utf8")) ? "mint: tick pass (welcome, bug stages)" : "mint: tick catch-up pass";
      const landed = ctx.officeTool("world2/tools/stamp-mint-run.mjs", ["--land", plan, "--clone", sb.town, "--message", message]);
      ctx.commit("welcome: tick pass (files)");
      return { mint: `${prep.out}${landed.out}`, welcome: wel.out, welcomeCode: wel.code, landed: landed.out };
    },

    /** A town tool, as the box runs it (cwd the clone). Throws on a non-zero exit unless `allowFail`. */
    townTool(tool, args = [], { allowFail = false } = {}) {
      const r = spawnSync(process.execPath, [join(sb.town, "tools", tool), ...args], { cwd: sb.town, env: childEnv(sb), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      if (r.status !== 0 && !allowFail) throw new Error(`${tool} ${args.join(" ")} exited ${r.status}: ${out.trim().split("\n").slice(-4).join(" | ")}`);
      return { code: r.status, out };
    },

    /** An office deploy/ or tools/ script, as the box runs it. */
    officeTool(rel, args = [], { allowFail = false, extraEnv = {} } = {}) {
      const r = spawnSync(process.execPath, [join(OFFICE, rel), ...args], { cwd: OFFICE, env: childEnv(sb, extraEnv), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      if (r.status !== 0 && !allowFail) throw new Error(`${rel} exited ${r.status}: ${out.trim().split("\n").slice(-4).join(" | ")}`);
      return { code: r.status, out };
    },

    /** One office pen exec (src/<name>-exec.mjs), one JSON line back. */
    exec(name, payload) {
      const r = spawnSync(process.execPath, [join(OFFICE, "src", `${name}.mjs`), JSON.stringify(payload)], { cwd: OFFICE, env: childEnv(sb), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      const last = (r.stdout ?? "").trim().split("\n").filter(Boolean).at(-1);
      if (r.status !== 0 || !last) throw new Error(`${name} exited ${r.status}: ${(r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" | ")}`);
      return JSON.parse(last);
    },

    /** A letter in a resident's outbox, for the next crossing. */
    letter(from, to, { slug = null, pays = null, fields = {}, body = "A sandbox letter." } = {}) {
      ctx.letterSeq = (ctx.letterSeq ?? 0) + 1;
      const s = slug ?? `sandbox-${ctx.letterSeq}`;
      const id = `${from}-${ctx.clock.date}-to-${to}-${s}`;
      const fm = { id, from, to, date: ctx.clock.date, thread: "new", ...(pays != null ? { pays } : {}), ...fields };
      const dir = join(sb.town, "WHITE_PAGES", from, "outbox");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${id}.md`), `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n\n${body}\n`);
      return id;
    },

    /**
     * One crossing, in the box's order (deploy/postmark-ferry.service): the
     * ferry delivers, the mint pass appends, the ballot pass applies mailed
     * stakes (the office's own pass since POS-349, judged from the store, which
     * lands each ballot itself); then the keep tick's welcome pass
     * (deploy/office-keep.sh).
     * Each writer's rows are committed as the box commits them. The full
     * verifier runs once, after the crossing (the step's `verify: true`).
     */
    // POS-341: the mint pass is the office's runner, deciding from the store, as
    // the ferry chain runs it: the town-index ingest reads the ferry's commit
    // first, and the runner lands its own lines through the store. POS-1309: so
    // does every other writer here. The ballot pass lands each ballot itself; a
    // ledger line still on disk before the catch-all commit is, with the switch on,
    // a suffix no landing carried, and the box's crossing REFUSES it
    // (deploy/ferry-crossing.sh § ledger_landed, since week 52 took main: Rivet on
    // POS-1309, 2026-12-10), so the sandbox stops on it too; with the switch off
    // the box's catch-all commits it, as this lands it. The welcome is the keep
    // tick's, which lands through the store. Nothing catches the store up afterwards.
    async crossing({ welcome = true } = {}) {
      const date = ctx.clock.date;
      const ferry = ctx.townTool("ferry.mjs", ["--no-git", "--date", date]);
      ctx.commit(`ferry: crossing ${date}`);
      await ctx.ingest();
      const mint = ctx.mintPass("mint: crossing pass");
      const ballot = ctx.officeTool("tools/ballot-pass-run.mjs", ["--town", sb.town, "--key", sb.keyPath, "--date", date]);
      if (git(sb.town, "status", "--porcelain", "--", LEDGER_REL)) {
        if (sb.storeOn) throw new Error("the crossing's ballot pass left ledger lines no landing carried, with STAMP_LINES=store: the box refuses them (deploy/ferry-crossing.sh § ledger_landed, POS-1309), and so does the sandbox");
        ctx.land("ballot: crossing pass (ledger)");
      }
      ctx.commit("ballot: crossing pass");
      const keep = welcome ? ctx.keepTick() : null;
      return { ferry: ferry.out, mint: mint.out, ballot: ballot.out, welcome: keep?.welcome ?? null, welcomeCode: keep?.welcomeCode ?? null, keep: keep?.mint ?? null };
    },

    /**
     * THE DRAIN'S LANDING (src/town-bridge.mjs, POS-1309): the files the drain wrote, its signed registry lines among them,
     * land as one stamped commit through the store (stamp-lines.mjs § stampedCommit). With the switch unset, the pen commit.
     */
    async landDrain(touched, message) {
      const { stampedCommit } = await ctx.importOffice("src/stamp-lines.mjs");
      return stampedCommit(sb.town, touched.map((rel) => join(sb.town, rel)), message);
    },

    /**
     * THE TOWN'S REMOTE FOR THE MONTHLY CLOSE. src/month-close.mjs lands each pot only when TOWN_PUSH=1, and proves it by
     * origin/main (it brings the clone to the town first, and refuses a landing it cannot see on the remote). The sandbox's
     * remote is a bare repository INSIDE its own directory, made here and thrown away with it: nothing can reach a real
     * remote. Every child still runs with TOWN_PUSH=0 (childEnv); only the close, in this process, pushes, and only there.
     */
    townRemote() {
      if (sb.origin) return sb.origin;
      const origin = join(sb.dir, "origin.git");
      execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
      git(sb.town, "remote", "add", "origin", origin);
      git(sb.town, "config", "push.default", "upstream");
      git(sb.town, "push", "-q", "origin", "HEAD:main");
      git(sb.town, "fetch", "-q", "origin", "main");
      git(sb.town, "branch", "-q", "--set-upstream-to", "origin/main");
      if (git(sb.town, "remote", "get-url", "origin") !== origin) throw new Error("the sandbox town's remote is not its own bare repository");
      return (sb.origin = origin);
    },

    /** Run `fn` as the box's close runs: pushing to the sandbox's own remote, under a town lock inside the sandbox; restored after. */
    async pushing(fn) {
      ctx.townRemote();
      const keep = { TOWN_PUSH: process.env.TOWN_PUSH, TOWN_LOCK: process.env.TOWN_LOCK };
      Object.assign(process.env, { TOWN_PUSH: "1", TOWN_LOCK: join(sb.dir, "town.lock") });
      try { return await fn(); }
      finally { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
    },
  };
  return ctx;
}

// ── the report ───────────────────────────────────────────────────────────────

export function renderReport(r) {
  const out = [];
  out.push(`# stamp sandbox: ${r.green ? "GREEN" : "RED"}`);
  out.push("");
  out.push(`office head ${r.office_head ?? "(unknown)"} · town ${r.town_sha ?? "(none)"} (${r.town_source ?? "?"}) · ${Math.round((r.ms ?? 0) / 1000)} s · ${r.verifies} full verifies`);
  if (r.pins) out.push(`pins: the sandbox's own ${r.pins.files} town files at its setup commit ${String(r.pins.setupCommit).slice(0, 9)}; the office's real pins untouched`);
  if (r.history) out.push(`history under the sandbox key: ${r.history}`);
  if (r.store?.start) out.push(`the store at the start: ${r.store.start.held} of ${r.store.start.exported} lines, the switch unset (prod's shape); switched on at step ${r.store.activated_at ?? "(never)"}; its head held to the export after ${r.store.checks} step(s), with no catch-up`);
  if (r.error) out.push(`\nTHE SANDBOX ${r.setup_failed ? "COULD NOT BE BUILT" : "TRIPPED"}: ${r.error}`);
  out.push("");
  for (const s of r.steps) {
    out.push(`${s.ok ? "ok " : "RED"} ${s.id} [${s.event}] ${s.title}${s.ms != null ? ` (${Math.round(s.ms / 100) / 10} s)` : ""}`);
    if (s.lines && Object.keys(s.lines).length) out.push(`      lines: ${Object.entries(s.lines).map(([k, n]) => `${k} ${n}`).join(", ")}`);
    for (const n of s.notes ?? []) out.push(`      note: ${n}`);
    for (const f of s.findings ?? []) out.push(`      FINDING: ${f}`);
    for (const p of s.problems ?? []) out.push(`      ✗ ${p}`);
  }
  if (r.final_verify) out.push(`\nfinal: ${r.final_verify}`);
  if (r.mint_comparison) out.push(`the git mint against the store mint: ${r.mint_comparison.passes} runner pass(es), ${r.mint_comparison.lines} ledger line(s) compared`);
  if (r.events) out.push(`\nevents covered: ${r.events.join(", ")}`);
  const red = r.steps.find((s) => !s.ok);
  out.push("");
  out.push(r.green ? "GREEN: every stamp event ran on a throwaway store and ledger and matched its expected outcome."
    : red ? `RED at ${red.id} [${red.event}]: ${red.problems[0]}` : `RED: ${r.error ?? "no step ran"}`);
  return out.join("\n");
}

// ── CLI ──────────────────────────────────────────────────────────────────────

const USAGE = "usage: node tools/stamp-sandbox.mjs [--town <town checkout>] [--at <town ref>] [--keep] [--json] [--report <file>]  (no --town/--at: the town commit the office pins)";

async function main(argv = process.argv.slice(2)) {
  if (argv.includes("--help") || argv.includes("-h")) { console.log(USAGE); return 0; }
  const refused = stampKeyRefusal();
  if (refused) { console.error(refused); return 3; }
  const arg = (n) => { const i = argv.indexOf(n); return i === -1 ? null : argv[i + 1]; };
  const known = new Set(["--town", "--at", "--keep", "--json", "--report"]);
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    if (!known.has(argv[i])) { console.error(`unknown flag ${argv[i]}\n${USAGE}`); return 2; }
  }
  if (argv.includes("--at") && !(arg("--at") ?? "").trim()) { console.error(`--at names a town ref\n${USAGE}`); return 2; }
  const town = arg("--town");
  if (town && !existsSync(join(town, LEDGER_REL))) { console.error(`no ${LEDGER_REL} under ${town}\n${USAGE}`); return 2; }
  const json = argv.includes("--json");
  const report = await runSandbox({
    townSource: town, townAt: arg("--at"), keep: argv.includes("--keep"),
    log: json ? () => {} : (l) => console.log(l),
  });
  const text = renderReport(report);
  const reportPath = arg("--report");
  if (reportPath) writeFileSync(reportPath, (json ? JSON.stringify(report, null, 2) : text) + "\n");
  console.log(json ? JSON.stringify(report, null, 2) : `\n${text}`);
  return report.green ? 0 : report.setup_failed ? 2 : 1;
}

// The junction lesson: compare real paths (test/cli-guard.test.mjs spawns this through a junction).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) main().then((code) => process.exit(code), (e) => { console.error(String(e?.stack ?? e)); process.exit(2); });
