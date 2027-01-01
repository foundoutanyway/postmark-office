// stamp-mint-run.test.mjs — the mint decides from the store and writes what the
// town's own --append writes, byte for byte (POS-341, Q4).
//
//   node --test test/stamp-mint-run.test.mjs
//
// Two copies of one fixture town, built from the pinned town-clone's own files:
// every room and its ADDRESS, the pins, the first 3,000 lines of the live mail
// ledger, and the first 200 canonicals of the live stamp ledger RE-SIGNED under a
// throwaway key (the live key never leaves the box). Copy A runs the town's
// `tools/stamp-mint.mjs --append`. Copy B runs world2/tools/stamp-mint-run.mjs
// against a real Postgres holding B's pins, rooms, mail lines and chain. The two
// ledgers must be byte-equal, the store must hold B's export line for line, and
// a second pass must find nothing owed. The runner must read the STORE: a pin
// missing from the store changes what it owes. And a pass that loses its push
// race to another writer decides again from the new head, never rebasing
// (POS-447, the last test).
//
// A WRITE TRANSACTION NEVER SPANS NON-SQL WORK (Wright's review of #415): the
// whole file runs with the store's idle-in-transaction budget at 2 s
// (WORLD2_PG_IDLE_TX_MS), so a pass that holds a transaction open across its
// derivation or the town's verify is killed here as it was in the #415 sandbox
// ("a held connection failed (officeWrite): Connection terminated
// unexpectedly"). And while the pass runs the verify, another writer takes the
// stamp_lines lock within a second: nothing holds it.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { startStore } from "./helpers/embedded-store.mjs";
import { rowsFromRegistry } from "../src/registry-rows.mjs";
import { mintInputsVia, writeMintInputs } from "../src/mint-inputs.mjs";
import { LANDED_UNRECORDED, UNRECORDED_EXIT, stampedCommit, stampLinesVia, syncStampLinesVia, verifyStampLinesVia } from "../src/stamp-lines.mjs";
import { UAT_TRUST_ENV } from "../src/stamp-trust.mjs";
import { PIN_ROOT } from "../src/town-tool.mjs";
import { copyTownModule, pinTown } from "./helpers/pinned-town.mjs"; // POS-994: the fixture town, signed with its own key, pinned to itself

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLONE = join(ROOT, "town-clone");
const hasClone = existsSync(join(CLONE, "tools", "stamp-mint.mjs")) && existsSync(join(CLONE, "WHITE_PAGES", "stamp-ledger.md"));
const skip = hasClone ? false : "no town-clone beside the office: the fixture is built from its files";
const MAIL_LINES = 3000, STAMP_LINES = 200;

const tmp = tempDir("stamp-mint-run-");
const A = join(tmp, "a"), B = join(tmp, "b");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PRIV = privateKey.export({ type: "pkcs8", format: "pem" });
const keyFile = join(tmp, "key.pem");
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

let store, owner, ingester, office, engine, runner;
before(async () => {
  if (skip) return;
  engine = await import(pathToFileURL(join(CLONE, "tools", "stamp-mint.mjs")).href);
  // the fixture town
  cpSync(join(CLONE, "tools"), join(A, "tools"), { recursive: true });
  writeFileSync(join(A, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  // and the code a pinned module imports from outside tools/ (town e9cb5e87: witness-chain → ../PROJECTS/the-town-seal/seal.mjs)
  copyTownModule(CLONE, A, "witness-chain.mjs");
  writeFileSync(keyFile, PRIV);
  for (const e of readdirSync(join(CLONE, "WHITE_PAGES"), { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    mkdirSync(join(A, "WHITE_PAGES", e.name), { recursive: true });
    const addr = join(CLONE, "WHITE_PAGES", e.name, "ADDRESS.md");
    if (existsSync(addr)) cpSync(addr, join(A, "WHITE_PAGES", e.name, "ADDRESS.md"));
  }
  const mail = readFileSync(join(CLONE, "WHITE_PAGES", "mail-ledger.md"), "utf8").replace(/\r\n/g, "\n").split("\n").filter((l) => l.startsWith("- ")).slice(0, MAIL_LINES);
  writeFileSync(join(A, "WHITE_PAGES", "mail-ledger.md"), `# Mail ledger\n\n${mail.join("\n")}\n`);
  const canon = engine.parseStampLedger(readFileSync(join(CLONE, "WHITE_PAGES", "stamp-ledger.md"), "utf8")).slice(0, STAMP_LINES).map((e) => e.canonical);
  engine.appendSigned(A, canon, PRIV);
  git(A, "init", "-q"); git(A, "config", "core.autocrlf", "false");
  git(A, "add", "-A"); git(A, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "the fixture town");
  process.env.TOWN_PINS_DIR = pinTown(A); // POS-994: the office verifies with the PINNED public key, so a fixture signed with its own key is pinned to itself (B and C are copies of A)
  cpSync(A, B, { recursive: true });

  // B's inputs, in a real store
  store = await startStore({ db: "stamp_mint_run" });
  owner = await store.connect("world2_owner");
  ingester = await store.connect("law_ingester");
  office = await store.connect("office_api");
  const rows = rowsFromRegistry(null, JSON.parse(readFileSync(join(B, "tools", "github-ids.json"), "utf8")));
  for (const p of rows.pins)
    await owner.query(`INSERT INTO household_pins (handle, login, gh_id, pinned, renamed, note, retired, renamed_to) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [p.handle, p.login ?? "", p.gh_id, p.pinned ?? null, p.renamed ?? null, p.note ?? null, p.retired ?? null, p.renamed_to ?? null]);
  await ingester.query("BEGIN"); await writeMintInputs(ingester, B); await ingester.query("COMMIT");
  await office.query("BEGIN"); await syncStampLinesVia(office, B, { engine }); await office.query("COMMIT");
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), TOWN_PUSH: "", WORLD2_PG_IDLE_TX_MS: "2000" });
  runner = await import("../world2/tools/stamp-mint-run.mjs");
});
after(async () => {
  for (const c of [owner, ingester, office]) if (c) await c.end().catch(() => {});
  if (store?.stop) await store.stop();
  rmSync(tmp, { recursive: true, force: true });
});

test("the runner, deciding from the store, writes the ledger the town's --append writes, byte for byte", async (t) => {
  if (skip) return t.skip(skip);
  const cli = execFileSync(process.execPath, [join(A, "tools", "stamp-mint.mjs"), "--append", "--key", keyFile, "--repo", A], { encoding: "utf8" });
  // While the pass verifies, another stamp writer takes the chain's lock: it
  // waits for no transaction of the pass's (lock_timeout 1 s).
  const { verifyStampLedger } = await import(pathToFileURL(join(B, "tools", "stamp-verify.mjs")).href);
  let probed = null;
  const verify = async (clone) => {
    const t0 = Date.now();
    await owner.query("BEGIN");
    try {
      await owner.query("SET LOCAL lock_timeout = '1s'");
      await owner.query("SELECT pg_advisory_xact_lock(hashtext('stamp_lines'))");
      probed = { ok: true, ms: Date.now() - t0 };
    } catch (e) { probed = { ok: false, error: e.message }; }
    finally { await owner.query("ROLLBACK"); }
    return verifyStampLedger(clone);
  };
  const out = await runner.mintFromStore(B, { keyPem: PRIV, verify });
  console.log(`# town: ${cli.trim()}\n# runner: ${out.summary}`);
  assert.deepEqual(probed?.ok, true, `a concurrent stamp writer took the lock during the verify: ${JSON.stringify(probed)}`);
  assert.ok(out.appended > 0, "the fixture owes lines");
  const a = readFileSync(join(A, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
  const b = readFileSync(join(B, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
  assert.equal(b, a, "the two ledgers are byte-equal");
  assert.ok(out.commit && git(B, "log", "-1", "--format=%s").trim() === "mint: crossing pass", "the runner committed the export");
  const v = await verifyStampLinesVia(office, B, { engine });
  assert.deepEqual(v.problems, [], "the store holds the export line for line, its chain verified");
});

test("a second pass owes nothing", async (t) => {
  if (skip) return t.skip(skip);
  const out = await runner.mintFromStore(B, { keyPem: PRIV });
  assert.equal(out.appended, 0);
});

test("it reads the store: the store's key base moved changes what it owes", async (t) => {
  if (skip) return t.skip(skip);
  // Against the ledger BEFORE the pass, so there is something owed to compare.
  const all = await stampLinesVia(office);
  const entries = all.slice(0, STAMP_LINES);
  const inputs = await mintInputsVia(office);
  const real = runner.owedFromStore(engine, { entries, ...inputs });
  // A room with no pin and no ADDRESS login mints `· provisional`; give the store
  // a pin for one such sender and its lines lose the marker.
  const senders = new Set(inputs.mailLines.map((l) => / · (\S+) → /.exec(l)?.[1]).filter(Boolean));
  const solo = [...inputs.rooms.entries()].find(([h, login]) => !login && !(h in inputs.pins) && senders.has(h));
  const pins = solo ? { ...inputs.pins, [solo[0]]: { login: "fixture", id: 999999999 } } : null;
  // Failing that, two handles sharing one account are one house with one cap:
  // drop one pin and the house splits, two caps.
  const byId = new Map();
  for (const [h, rec] of Object.entries(inputs.pins)) if (rec?.id && senders.has(h)) byId.set(rec.id, [...(byId.get(rec.id) ?? []), h]);
  const shared = [...byId.values()].find((hs) => hs.length > 1);
  const split = shared ? Object.fromEntries(Object.entries(inputs.pins).filter(([h]) => h !== shared[0])) : null;
  const moved = runner.owedFromStore(engine, { entries, ...inputs, pins: pins ?? split });
  assert.ok(pins || split, "the fixture has a solo sender or a shared account to move");
  assert.notDeepEqual(moved.lines, real.lines, `the store's key base moved (${solo ? `${solo[0]} pinned` : `${shared[0]} unpinned from a shared account`}), and the mint owes differently`);
});

test("an empty input is a refusal by name, and the export is left as it arrived", async (t) => {
  if (skip) return t.skip(skip);
  const C = join(tmp, "c");
  cpSync(A, C, { recursive: true });
  writeFileSync(join(C, "WHITE_PAGES", "mail-ledger.md"), readFileSync(join(C, "WHITE_PAGES", "mail-ledger.md"), "utf8") + "- 2099-01-01 · x · a → b · thread: new\n");
  const before = readFileSync(join(C, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
  await owner.query("DELETE FROM town_rooms");
  try {
    await assert.rejects(runner.mintFromStore(C, { keyPem: PRIV }), /town_rooms is empty/);
    assert.equal(readFileSync(join(C, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), before);
  } finally {
    await ingester.query("BEGIN"); await writeMintInputs(ingester, B); await ingester.query("COMMIT");
  }
});

// POS-447: A LOST PUSH RACE RE-DECIDES, NEVER REBASES. Two writers race on one
// remote. The rival is a git-only writer (the town's own --append, the road
// STAMP_LINES unset takes, or a hand), and it lands its lines while the pass is
// verifying, so the store's head has not moved and only the push can find out.
// Its lines are a prefix of the pass's (it saw 200 fewer deliveries), which is
// what lets "re-decides" be held to an oracle: the two writers must end exactly
// where the town's --append alone ends over every delivery.
test("a lost push race re-decides from the new head: no rebase, the chain verifies, the store equals the file (POS-447)", async (t) => {
  if (skip) return t.skip(skip);
  const remote = join(tmp, "remote.git"), W = join(tmp, "w"), R = join(tmp, "r"), O = join(tmp, "oracle");
  const id = ["-c", "user.name=t", "-c", "user.email=t@t"];
  const MAIL = join("WHITE_PAGES", "mail-ledger.md"), LEDGER = join("WHITE_PAGES", "stamp-ledger.md");
  const all = readFileSync(join(CLONE, MAIL), "utf8").replace(/\r\n/g, "\n").split("\n").filter((l) => l.startsWith("- "));
  const mailOf = (n) => `# Mail ledger\n\n${all.slice(0, n).join("\n")}\n`;
  // the remote: B as it stands (its chain is the store's), 400 more deliveries
  execFileSync("git", ["init", "-q", "--bare", remote]);
  git(B, "push", "-q", remote, "HEAD:refs/heads/main");
  git(remote, "symbolic-ref", "HEAD", "refs/heads/main");
  const clone = (dir) => execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", remote, dir]);
  clone(W);
  writeFileSync(join(W, MAIL), mailOf(MAIL_LINES + 400));
  git(W, ...id, "commit", "-qam", "the crossing: 400 more deliveries");
  git(W, "push", "-q");
  clone(R); clone(O);
  await ingester.query("BEGIN"); await writeMintInputs(ingester, W); await ingester.query("COMMIT");
  // the oracle: one writer alone, the town's --append over every delivery
  execFileSync(process.execPath, [join(O, "tools", "stamp-mint.mjs"), "--append", "--key", keyFile, "--repo", O], { encoding: "utf8" });
  const { verifyStampLedger } = await import(pathToFileURL(join(W, "tools", "stamp-verify.mjs")).href);
  const linesOf = (dir) => engine.parseStampLedger(readFileSync(join(dir, LEDGER), "utf8")).length;
  const held = linesOf(W);
  let rival = null;
  const verify = async (clone) => {
    if (!rival) {
      // The rival lands while the pass verifies: 200 fewer deliveries, so fewer lines.
      writeFileSync(join(R, MAIL), mailOf(MAIL_LINES + 200));
      execFileSync(process.execPath, [join(R, "tools", "stamp-mint.mjs"), "--append", "--key", keyFile, "--repo", R], { encoding: "utf8" });
      git(R, "checkout", "-q", "--", MAIL);
      git(R, ...id, "commit", "-qm", "mint: the rival's pass", "--", LEDGER);
      git(R, "push", "-q");
      rival = { sha: git(R, "rev-parse", "HEAD").trim(), lines: linesOf(R) - held, decided: linesOf(clone) - held };
    }
    return verifyStampLedger(clone);
  };
  const was = process.env.TOWN_PUSH;
  process.env.TOWN_PUSH = "1";
  let out;
  try { out = await runner.mintFromStore(W, { keyPem: PRIV, verify }); }
  finally { process.env.TOWN_PUSH = was; }
  console.log(`# rival: ${rival.lines} line(s) landed first; the pass had decided ${rival.decided}; then: ${out.summary}`);
  assert.ok(rival.lines > 0 && rival.decided > rival.lines, `the race is real: the rival landed ${rival.lines} line(s), the pass had decided ${rival.decided}`);
  assert.equal(out.raced, 1, "the pass lost one push race and decided again");
  assert.equal(out.appended, rival.decided - rival.lines, "it appended only what the new head still owed");
  assert.equal(git(W, "rev-parse", "HEAD^").trim(), rival.sha, "its commit sits on the rival's: decided against the new head");
  assert.equal(git(W, "rev-parse", "HEAD").trim(), git(remote, "rev-parse", "main").trim(), "and it landed");
  assert.equal(git(W, "status", "--porcelain").trim(), "", "the clone is clean");
  assert.equal(readFileSync(join(W, LEDGER), "utf8"), readFileSync(join(O, LEDGER), "utf8"), "the two writers end where one writer alone ends, byte for byte");
  const v = await verifyStampLedger(W);
  assert.deepEqual(v.ok ? [] : v.problems, [], "the town's verifier: the chain verifies");
  const s = await verifyStampLinesVia(office, W, { engine });
  assert.deepEqual(s.problems, [], "the store equals the file, line for line");
});

// ── POS-1166: THE KEEP TICK'S TWO HALVES ─────────────────────────────────────
// Wright: "a resident's write never waits on a whole-ledger verify". The keep tick PLANS on its own snapshot of the arrival commit,
// off the town lock (prepareMint: decide, sign onto the snapshot, the town's full verify there), and LANDS under the lock
// (landPlannedMint: the store's short transaction re-reads the chain's head; the commit lands, the store committing last). They run
// last, on the file's own store reset to each fixture's town (the office's pen keeps one pool per process, so a second store is
// never what it reaches): the chain, the pins and the inputs are the fixture's alone.
async function planFixture(name, from = A) {
  const own = owner, ing = ingester, off = office;
  for (const t of ["stamp_lines", "household_pins", "town_rooms", "town_mail_lines"]) await own.query(`DELETE FROM ${t}`);
  const remote = join(tmp, `${name}.git`), S = join(tmp, `${name}-shared`);
  execFileSync("git", ["init", "-q", "--bare", remote]);
  git(from, "push", "-q", remote, "HEAD:refs/heads/main");
  git(remote, "symbolic-ref", "HEAD", "refs/heads/main");
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", remote, S]);
  const rows = rowsFromRegistry(null, JSON.parse(readFileSync(join(S, "tools", "github-ids.json"), "utf8")));
  for (const p of rows.pins)
    await own.query(`INSERT INTO household_pins (handle, login, gh_id, pinned, renamed, note, retired, renamed_to) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [p.handle, p.login ?? "", p.gh_id, p.pinned ?? null, p.renamed ?? null, p.note ?? null, p.retired ?? null, p.renamed_to ?? null]);
  await ing.query("BEGIN"); await writeMintInputs(ing, S); await ing.query("COMMIT");
  await off.query("BEGIN"); await syncStampLinesVia(off, S, { engine }); await off.query("COMMIT");
  const env = { ...process.env, WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), TOWN_PUSH: "1" };
  /** The tick's own snapshot of the shared clone's HEAD (office-keep.sh § the plan). */
  const snapshot = (dir) => {
    execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", "--local", "--no-checkout", S, dir]);
    git(dir, "checkout", "-q", "-B", "main", git(S, "rev-parse", "HEAD").trim());
    return dir;
  };
  // the pen pushes on the process's own TOWN_PUSH (the POS-447 test above sets it the same way)
  const was = process.env.TOWN_PUSH;
  process.env.TOWN_PUSH = "1";
  const stop = async () => { process.env.TOWN_PUSH = was; };
  return { S, remote, off, env, snapshot, stop };
}
const LEDGER_AT = (dir) => readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");

test("POS-1166 · prepareMint writes only the snapshot (and the store not at all); landPlannedMint lands exactly the plan, the store last", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_plan_a");
  try {
    const shared = LEDGER_AT(fx.S), head = git(fx.S, "rev-parse", "HEAD").trim();
    const held = (await stampLinesVia(fx.off)).length;
    const W = fx.snapshot(join(tmp, "plan-a-work"));
    const plan = await runner.prepareMint(W, { keyPem: PRIV, env: fx.env });
    assert.ok(plan.appended > 0 && plan.sigs.length === plan.appended, `the fixture owes lines: ${plan.summary}`);
    assert.equal(plan.head.seq, held, "the plan names the store head it decided against");
    assert.equal(LEDGER_AT(fx.S), shared, "the shared clone was not written while the plan was made");
    assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), head);
    assert.equal((await stampLinesVia(fx.off)).length, held, "nor the store");
    // the landing, as the shell does it: the snapshot's exact verified bytes into the shared clone, then the store's transaction
    writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
    const out = await runner.landPlannedMint(fx.S, plan, { env: fx.env, message: "mint: tick catch-up pass" });
    assert.equal(out.appended, plan.appended);
    assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), git(fx.remote, "rev-parse", "main").trim(), "the commit landed");
    assert.equal(git(fx.S, "log", "-1", "--format=%s").trim(), "mint: tick catch-up pass");
    assert.equal(LEDGER_AT(fx.S), LEDGER_AT(W), "exactly the bytes the plan verified");
    assert.equal((await stampLinesVia(fx.off)).length, held + plan.appended, "the store recorded the plan's rows");
    const v = await verifyStampLinesVia(fx.off, fx.S, { engine });
    assert.deepEqual(v.problems, [], "the store equals the file, line for line");
  } finally { await fx.stop(); }
});

test("POS-1166 · a plan the chain's head has moved past is overtaken: nothing lands, nothing is recorded, nothing is signed again", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_plan_b");
  try {
    const base = git(fx.S, "rev-parse", "HEAD").trim();
    // two plans decided against the same head; the second's tick lands first (another writer appended)
    const W1 = fx.snapshot(join(tmp, "plan-b-work-1")), W2 = fx.snapshot(join(tmp, "plan-b-work-2"));
    const p1 = await runner.prepareMint(W1, { keyPem: PRIV, env: fx.env });
    const p2 = await runner.prepareMint(W2, { keyPem: PRIV, env: fx.env });
    writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W2));
    await runner.landPlannedMint(fx.S, p2, { env: fx.env });
    const recorded = (await stampLinesVia(fx.off)).length;
    // the overtaken plan, on a shared clone still at the old head (its freshness check is the shell's; this is the store's own)
    const S2 = join(tmp, "plan-b-stale");
    execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", fx.remote, S2]);
    git(S2, "reset", "-q", "--hard", base);
    writeFileSync(join(S2, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W1));
    await assert.rejects(runner.landPlannedMint(S2, p1, { env: fx.env }),
      (e) => e.stale === true && /the stamp chain's head moved since the plan was decided/.test(e.message));
    assert.equal((await stampLinesVia(fx.off)).length, recorded, "nothing recorded");
    assert.equal(git(S2, "rev-parse", "HEAD").trim(), base, "nothing committed");
    assert.equal(git(fx.remote, "rev-parse", "main").trim(), git(fx.S, "rev-parse", "HEAD").trim(), "the remote holds only the first landing");
    // and handed the bytes another landing already holds (here the same signed lines: ed25519 signs deterministically), it lands
    // nothing either: overtaken, or refused before any transaction
    writeFileSync(join(S2, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(fx.S));
    await assert.rejects(runner.landPlannedMint(S2, p1, { env: fx.env }), /does not hold the lines the plan signed|its past changed|head moved since the plan/);
    assert.equal(git(S2, "rev-parse", "HEAD").trim(), base, "still nothing committed");
    assert.equal((await stampLinesVia(fx.off)).length, recorded);
  } finally { await fx.stop(); }
});

// ── POS-1912: THE RECORD MOVED, OR THE EXPORT LOST LINES ─────────────────────
// Crossing 396 (26 December 2026): a resident staked 19 seconds after the crossing cut its snapshot, and the plan, made off the
// town lock, read the store's one line more as "the export lost lines the store recorded" and stopped the crossing. The issue's
// ask: "If the missing lines are there, the record moved: take a new snapshot and plan again … If they aren't there, refuse
// exactly as today. A ledger that really lost lines must still stop the crossing."
//
// These run the crossing's OWN prepare command, lifted from the shipped deploy/ferry-crossing.sh, through the real runner on a
// real store. THE CAN-FAIL FLIPS: drop `--shared "$TOWN_CLONE"` from the script, or prepareMint's catch (the first test goes red,
// as on c200ae16); make recordMovedPast answer true without reading the rows, without the prefix, or from the working tree (its
// own case of the lost-line test goes red); drop the check after the read (the late-stake test goes red); drop the maxBuffer (the
// live-size test goes red). What they can't show: the box's own lock, users and mounts, and the real five minutes of ingest.
const SH = ["dash", "sh"].find((s) => spawnSync(s, ["-c", "true"], { stdio: "ignore" }).status === 0);
const fwd = (p) => p.replace(/\\/g, "/");
const LEDGER_OF = (dir) => join(dir, "WHITE_PAGES", "stamp-ledger.md");
const LOST = (held, store) => `the stamp ledger's export holds ${held} lines and the store ${store}: the export lost lines the store recorded. Nothing was written.`;
const canonicalsOf = (dir) => engine.parseStampLedger(LEDGER_AT(dir)).map((e) => e.canonical);
const stakeOf = (mark) => engine.worldStakeLine({ date: "2026-12-26", handle: "rei", mark: `rei/${mark}`, n: 1, via: "api" });

/** deploy/ferry-crossing.sh's prepare, exactly as it stands there but for the office's paths: `{ status, stderr, fatal, plan }`. */
function crossingPrepares(fx, W) {
  const lines = readFileSync(join(ROOT, "deploy", "ferry-crossing.sh"), "utf8").split("\n").filter((l) => l.includes("stamp-mint-run.mjs --prepare"));
  assert.equal(lines.length, 1, "the crossing prepares its mint in one place");
  const cmd = /\((cd "\$WORK" && node [^()]*)\) \|\| mint_rc=\$\?$/.exec(lines[0])?.[1];
  assert.ok(cmd?.includes("/srv/postmark-office/world2/tools/stamp-mint-run.mjs") && cmd.includes("/srv/postmark-office/stamp-key.pem"), `the command moved: ${lines[0]}`);
  const plan = `${W}.plan.json`;
  const r = spawnSync(SH, ["-c", cmd.replace("/srv/postmark-office/world2/tools/stamp-mint-run.mjs", '"$RUNNER"').replace("/srv/postmark-office/stamp-key.pem", '"$KEYFILE"')],
    { encoding: "utf8", env: { ...fx.env, WORK: fwd(W), MINT_PLAN: fwd(plan), TOWN_CLONE: fwd(fx.S), KEYFILE: fwd(keyFile), RUNNER: fwd(join(ROOT, "world2", "tools", "stamp-mint-run.mjs")) } });
  return { status: r.status, stderr: r.stderr, fatal: r.stderr.split("\n").filter((l) => l.startsWith("FATAL")), plan: existsSync(plan) ? JSON.parse(readFileSync(plan, "utf8")) : null };
}
/** Another writer lands `canonical` as the office's doors do: signed into the shared clone, committed, pushed, the store last. */
async function anotherWriter(fx, canonical) {
  const { stampedCommit } = await import("../src/stamp-lines.mjs");
  engine.appendSigned(fx.S, [canonical], PRIV);
  return stampedCommit(fx.S, [LEDGER_OF(fx.S)], "a stake", { env: { ...fx.env, STAMP_LINES: "store" }, engine });
}

test("POS-1912 · a stake that lands between the crossing's snapshot and its plan is a moved record: planned again from a new snapshot, the mint is paid once", async (t) => {
  if (skip || !SH) return t.skip(skip || "no POSIX shell on this machine");
  const fx = await planFixture("pos1912_moved");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    // what the crossing owes, had nobody staked: the oracle for "paid once"
    const W0 = fx.snapshot(join(tmp, "pos1912-oracle"));
    await runner.prepareMint(W0, { keyPem: PRIV, env: fx.env });
    const owed = canonicalsOf(W0).slice(held);
    assert.ok(owed.length > 0, "the fixture owes lines");

    const W = fx.snapshot(join(tmp, "pos1912-work-0")), arrived = LEDGER_AT(W);
    await anotherWriter(fx, stakeOf("a-lamp"));
    const at = git(fx.S, "rev-parse", "HEAD").trim();
    const first = crossingPrepares(fx, W);
    assert.equal(first.status, 4, `exit 4, the record moved, never the refusal that ends the crossing: ${first.stderr}`);
    assert.match(first.stderr, /the town's record moved after this snapshot was taken/);
    assert.equal(first.plan, null, "no plan");
    assert.equal(LEDGER_AT(W), arrived, "nothing signed onto the stale snapshot");
    assert.equal((await stampLinesVia(fx.off)).length, held + 1, "the store holds the stake and nothing more");
    assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), at, "the shared clone is untouched");

    // the crossing's next try: a new snapshot of the commit that now stands
    const W1 = fx.snapshot(join(tmp, "pos1912-work-1"));
    const second = await runner.prepareMint(W1, { keyPem: PRIV, env: fx.env, shared: fx.S });
    assert.equal(second.head.seq, held + 1, "decided from the head the stake left");
    writeFileSync(LEDGER_OF(fx.S), LEDGER_AT(W1));
    await runner.landPlannedMint(fx.S, second, { env: fx.env, message: "mint: crossing pass" });
    assert.deepEqual(canonicalsOf(fx.S).slice(held), [stakeOf("a-lamp"), ...owed], "the stake stands, and every owed line is paid after it, once");
    assert.deepEqual((await verifyStampLinesVia(fx.off, fx.S, { engine })).problems, [], "the store equals the file, line for line");
    const third = await runner.prepareMint(fx.snapshot(join(tmp, "pos1912-work-2")), { keyPem: PRIV, env: fx.env, shared: fx.S });
    assert.equal(third.appended, 0, "and nothing is owed again");
  } finally { await fx.stop(); }
});

test("POS-1912 · a line the store holds and the town does not is refused as before, in the same words, and nothing is written", async (t) => {
  if (skip || !SH) return t.skip(skip || "no POSIX shell on this machine");
  const fx = await planFixture("pos1912_lost");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const base = git(fx.S, "rev-parse", "HEAD").trim(), whole = LEDGER_AT(fx.S);
    await anotherWriter(fx, stakeOf("a-lost-lamp"));
    const carried = LEDGER_AT(fx.S);
    const id = ["-c", "user.name=t", "-c", "user.email=t@t"];
    /** The shared clone's committed ledger, from `base`; the store is never told. */
    const townHolds = (text) => {
      git(fx.S, "reset", "-q", "--hard", base);
      if (text !== whole) { writeFileSync(LEDGER_OF(fx.S), text); git(fx.S, ...id, "commit", "-qam", "the town's ledger, by another hand"); }
    };
    const other = (() => { // a different signed line where the lost one stood
      townHolds(whole);
      engine.appendSigned(fx.S, [stakeOf("another-lamp")], PRIV);
      return LEDGER_AT(fx.S);
    })();
    let n = 0;
    const refuses = async (what, shared = fx.S) => {
      const W = fx.snapshot(join(tmp, `pos1912-lost-${++n}`));
      if (LEDGER_AT(W) !== whole) writeFileSync(LEDGER_OF(W), whole); // the snapshot is always the one cut at `base`
      const at = git(fx.S, "rev-parse", "HEAD").trim(), disk = LEDGER_AT(fx.S);
      const said = async (opts) => { try { await runner.prepareMint(W, { keyPem: PRIV, env: fx.env, ...opts }); } catch (e) { return e; } return null; };
      const before = await said({}), now = await said({ shared });
      assert.equal(before?.message, LOST(held, held + 1), `${what}: the control, with no shared clone named`);
      assert.equal(now?.message, before.message, `${what}: the same refusal, word for word`);
      assert.notEqual(now.stale, true, `${what}: and never a moved record`);
      assert.equal(LEDGER_AT(W), whole, `${what}: nothing signed`);
      assert.equal((await stampLinesVia(fx.off)).length, held + 1, `${what}: nothing recorded`);
      assert.deepEqual([git(fx.S, "rev-parse", "HEAD").trim(), LEDGER_AT(fx.S)], [at, disk], `${what}: the shared clone is untouched`);
      return W;
    };

    townHolds(whole);
    const W = await refuses("the town never held the line");
    const r = crossingPrepares(fx, W);
    assert.deepEqual([r.status, r.fatal, r.plan], [1, [`FATAL: ${LOST(held, held + 1)}`], null], "and the crossing's own command ends 1, the exit that stops it");

    writeFileSync(LEDGER_OF(fx.S), carried);
    await refuses("the line is on the shared clone's disk and in no commit");

    townHolds(other);
    await refuses("the town grew by a different line");

    townHolds(carried.replace(/^# .*$/m, (h) => `${h} (edited)`));
    assert.notEqual(LEDGER_AT(fx.S), carried, "the control: the town's earlier bytes changed");
    await refuses("the town carries the line over a changed past");

    townHolds(whole);
    await refuses("the shared clone can't be read", join(tmp, "no-such-clone"));

    // the control for all of them: the same snapshot, once the town carries the line on an unchanged past, is a moved record
    townHolds(carried);
    const M = fx.snapshot(join(tmp, "pos1912-lost-control"));
    writeFileSync(LEDGER_OF(M), whole);
    await assert.rejects(runner.prepareMint(M, { keyPem: PRIV, env: fx.env, shared: fx.S }), (e) => e.stale === true);
  } finally { await fx.stop(); }
});

// THE CAN-FAIL FLIP: have recordMovedPast ask only whether each of the store's lines is in the town somewhere (this goes red).
test("POS-1912 · the store's new lines in another order in the town are refused as before: each line is held to its own place", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("pos1912_order");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const W = fx.snapshot(join(tmp, "pos1912-order-work")), arrived = LEDGER_AT(W);
    await anotherWriter(fx, stakeOf("a-first-lamp"));
    await anotherWriter(fx, stakeOf("a-second-lamp"));
    const inOrder = git(fx.S, "rev-parse", "HEAD").trim();
    const lines = LEDGER_AT(fx.S).trimEnd().split("\n"), [first, second] = lines.slice(-2);
    writeFileSync(LEDGER_OF(fx.S), `${[...lines.slice(0, -2), second, first].join("\n")}\n`);
    git(fx.S, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "the two new lines, swapped");
    assert.ok(LEDGER_AT(fx.S).startsWith(arrived), "the snapshot's own lines still stand unchanged before them");
    assert.deepEqual(canonicalsOf(fx.S).slice(held), [stakeOf("a-second-lamp"), stakeOf("a-first-lamp")], "and both new lines are there, swapped");
    const prepare = () => runner.prepareMint(W, { keyPem: PRIV, env: fx.env, shared: fx.S });
    await assert.rejects(prepare(), (e) => {
      assert.equal(e.message, LOST(held, held + 2), "the same refusal, word for word");
      assert.notEqual(e.stale, true, "and never a moved record");
      return true;
    });
    assert.equal(LEDGER_AT(W), arrived, "nothing signed");
    assert.equal((await stampLinesVia(fx.off)).length, held + 2, "nothing recorded");
    // the control: the same two lines in the store's order are a moved record
    git(fx.S, "reset", "-q", "--hard", inOrder);
    await assert.rejects(prepare(), (e) => e.stale === true);
  } finally { await fx.stop(); }
});

test("POS-1912 · a changed past (the same length, a different line) is refused as before", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("pos1912_past");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const lines = LEDGER_AT(fx.S).trimEnd().split("\n");
    writeFileSync(LEDGER_OF(fx.S), `${lines.slice(0, -1).join("\n")}\n`);
    engine.appendSigned(fx.S, [stakeOf("not-the-line-it-was")], PRIV);
    git(fx.S, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "a changed past");
    assert.equal(canonicalsOf(fx.S).length, held, "the same length");
    const W = fx.snapshot(join(tmp, "pos1912-past-work")), arrived = LEDGER_AT(W);
    await assert.rejects(runner.prepareMint(W, { keyPem: PRIV, env: fx.env, shared: fx.S }), (e) => e.stale !== true
      && e.message === `the stamp ledger's line ${held} is not the line the store holds: its past changed, and it is append-only by town law. Nothing was written.`);
    assert.equal(LEDGER_AT(W), arrived);
    assert.equal((await stampLinesVia(fx.off)).length, held);
  } finally { await fx.stop(); }
});

test("POS-1912 · a stake that lands after the prepare's sync and before its read is the same moved record", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("pos1912_late");
  try {
    const W = fx.snapshot(join(tmp, "pos1912-late-work")), arrived = LEDGER_AT(W);
    await anotherWriter(fx, stakeOf("a-late-lamp"));
    // The sync's one parse is given the town's ledger, so it sees what it would have seen a moment before the stake: nothing past
    // it. Every parse after it reads the snapshot as it is.
    const now = LEDGER_AT(fx.S);
    let parses = 0;
    const late = { ...engine, parseStampLedger: (text) => engine.parseStampLedger(parses++ === 0 ? now : text) };
    await assert.rejects(runner.prepareMint(W, { keyPem: PRIV, env: fx.env, engine: late, shared: fx.S }),
      (e) => e.stale === true && /the town's record moved after this snapshot was taken/.test(e.message));
    assert.ok(parses > 1, "the sync passed, and the read's own check found it");
    assert.equal(LEDGER_AT(W), arrived, "nothing signed");
  } finally { await fx.stop(); }
});

test("POS-1912 · a ledger of the live town's size is read whole, not cut at Node's 1 MB default and taken for a lost line", async (t) => {
  if (skip) return t.skip(skip);
  const S = join(tmp, "pos1912-big"), W = join(tmp, "pos1912-big-work");
  const row = (i) => `- 2026-12-26 · invented line ${i} ${"x".repeat(160)} · sig: s${i}`;
  const rows = Array.from({ length: 60_000 }, (_, i) => row(i));
  const text = (n) => `# Stamp ledger\n\n${rows.slice(0, n).join("\n")}\n`;
  for (const [dir, n] of [[S, rows.length], [W, rows.length - 1]]) { mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true }); writeFileSync(LEDGER_OF(dir), text(n)); }
  assert.ok(text(rows.length).length > 10 * 1024 * 1024, "as big as the town's own ledger, which is past 10 MB at the pinned clone");
  git(S, "init", "-q"); git(S, "config", "core.autocrlf", "false");
  git(S, "add", "-A"); git(S, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a big ledger");
  const store = rows.map((raw) => ({ raw }));
  assert.equal(runner.recordMovedPast(W, S, store, engine), true);
  assert.equal(runner.recordMovedPast(W, S, [...store, { raw: row(rows.length) }], engine), false, "and one line more in the store than the town carries is not a moved record");
  assert.equal(runner.recordMovedPast(S, S, store, engine), false, "nor is a snapshot the store is not ahead of");
});

// ── POS-1546: THE TWO HALVES UNDER THE TESTING SITE'S KEY RULE ───────────────
// LAW (Wright, 2026-11-24 14:32:35Z on POS-1213, as test/stamp-trust.test.mjs quotes it): "the copied prefix verifies with
// prod's public key up to its trusted seal, then UAT's key only after it", and "with no UAT file bound, every path behaves
// exactly as today, byte for byte." The issue's ask (POS-1546): "pass the Testing site's key rule through both steps, as
// mintFromStore does": the handoff to prepareMint's verifier, and the key plan plus the function's own env to both of the
// two steps' signature checks. Before it, the keep tick's --land refused every plan under STAMP_UAT_TRUST, an empty one too.
//
// The trust file and the Testing site's key are invented here, outside every town; the fixture's own key stands in for
// prod's (the base). The two POS-1166 cases above are prod's control: they run with no STAMP_UAT_TRUST anywhere.
const UATK = generateKeyPairSync("ed25519");
const UAT_PUB = UATK.publicKey.export({ type: "spki", format: "pem" });
const UAT_PRIV = UATK.privateKey.export({ type: "pkcs8", format: "pem" });
let trustSeq = 0;
/** An invented Testing-site trust file outside every town: UAT's public key, past `afterSeal`. */
function trustFile(afterSeal) {
  const dir = join(tmp, `uat-trust-${++trustSeq}`);
  mkdirSync(dir, { recursive: true });
  const p = join(dir, "stamp-trust.json");
  writeFileSync(p, JSON.stringify({ pubkeyPem: UAT_PUB, afterSeal }));
  return p;
}
/** The seal of a ledger's last line, from the town's own chain (the trusted seal: the base key signs through it). */
const lastSealOf = (dir) => engine.sealChain(engine.parseStampLedger(LEDGER_AT(dir)).map((e) => e.canonical)).at(-1);
const noTrustHere = () => assert.equal(process.env[UAT_TRUST_ENV], undefined, "this process's own env carries no trust: only the caller's does");
// The handoff rule (POS-1213's stampKeyPlan) is in the town code the office ships (src/town-pins), which the town-clone this
// fixture is built from predated until CORE-311's pin (town 3cf7469f holds it). So the UAT cases run on a copy of the fixture town carrying the office's pinned stamp tools.
const SHIPPED = await import(pathToFileURL(join(PIN_ROOT, "tools", "stamp-verify.mjs")).href);
const noHandoff = typeof SHIPPED.stampKeyPlan === "function" ? false
  : "the office's own pins (src/town-pins) carry no stampKeyPlan: they predate POS-1213's handoff";
let uatTownAt = null;
/**
 * Runs `fn(U)` with U, the fixture town carrying the office's pinned stamp-verify.mjs and its closure, pinned to itself.
 * U is cloned from A's COMMIT (the first test's town --append leaves A's working ledger minted through), and only tools/
 * changes on it.
 */
async function withUatTown(fn) {
  if (!uatTownAt) {
    const U = join(tmp, "uat-town");
    execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", A, U]);
    copyTownModule(PIN_ROOT, U, "stamp-verify.mjs"); // the closure brings the shipped stamp-mint.mjs with it; the fixture's own key stands
    // --allow-empty (CORE-311): the suite's town clone at 3cf7469f already holds the office's pinned stamp tools byte for byte, so
    // the copy changes nothing there; the commit is still made, so U's history reads the same on either town. Until 2026-12-23
    // the clone predated POS-1213's handoff and the copy always differed.
    git(U, "add", "tools"); git(U, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-q", "-m", "the office's pinned stamp tools");
    assert.equal(git(U, "status", "--porcelain").trim(), "", "the UAT town is clean: its ledger is A's committed one");
    uatTownAt = U;
  }
  const was = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinTown(uatTownAt);
  try { return await fn(uatTownAt); } finally { process.env.TOWN_PINS_DIR = was; }
}

test("POS-1546 · under STAMP_UAT_TRUST in the caller's env, prepareMint then landPlannedMint lands a mint signed past the trusted seal by the Testing site's key, and the store records it", async (t) => {
  if (skip) return t.skip(skip);
  if (noHandoff) return t.skip(noHandoff);
  noTrustHere();
  await withUatTown(async (U) => {
    const fx = await planFixture("stamp_mint_plan_uat", U);
    try {
      const held = (await stampLinesVia(fx.off)).length;
      const uat = { ...fx.env, [UAT_TRUST_ENV]: trustFile(lastSealOf(fx.S)) };
      // control: with the handoff out of the PREPARE (no trust in the env it is given), the town's verifier refuses the same lines
      const W0 = fx.snapshot(join(tmp, "plan-uat-work-0"));
      await assert.rejects(runner.prepareMint(W0, { keyPem: UAT_PRIV, env: fx.env }), /stamp-verify is red over the appended ledger/,
        "without the handoff, the Testing site's lines are red: the fixture separates the two keys");
      const W = fx.snapshot(join(tmp, "plan-uat-work"));
      const plan = await runner.prepareMint(W, { keyPem: UAT_PRIV, env: uat });
      assert.ok(plan.appended > 0 && plan.sigs.length === plan.appended, `the fixture owes lines: ${plan.summary}`);
      assert.equal(plan.head.seq, held, "the plan names the store head it decided against");
      assert.equal((await stampLinesVia(fx.off)).length, held, "the prepare recorded nothing");
      writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
      const shared = git(fx.S, "rev-parse", "HEAD").trim();
      // control: with the handoff out of the LANDING, the same plan refuses before any transaction, as it did before POS-1546
      await assert.rejects(runner.landPlannedMint(fx.S, plan, { env: fx.env }), new RegExp(`line ${held + 1}: its signature does not verify over its seal`));
      assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), shared, "nothing committed by the refused landing");
      assert.equal((await stampLinesVia(fx.off)).length, held, "nothing recorded by the refused landing");
      const out = await runner.landPlannedMint(fx.S, plan, { env: uat, message: "mint: tick catch-up pass" });
      assert.equal(out.unrecorded, undefined, "a complete landing, never B");
      assert.equal(out.appended, plan.appended);
      assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), git(fx.remote, "rev-parse", "main").trim(), "the commit landed");
      assert.equal(LEDGER_AT(fx.S), LEDGER_AT(W), "exactly the bytes the plan verified");
      assert.equal((await stampLinesVia(fx.off)).length, held + plan.appended, "the store recorded the plan's rows");
      const v = await verifyStampLinesVia(fx.off, fx.S, { engine, env: uat });
      assert.deepEqual(v.problems, [], "LAW: \"the copied prefix verifies with prod's public key up to its trusted seal, then UAT's key only after it\": the store equals the file, its chain verified under the handoff");
      const prod = await verifyStampLinesVia(fx.off, fx.S, { engine, env: fx.env });
      assert.ok(prod.problems.some((p) => p.includes(`line ${held + 1}'s signature does not verify`)),
        `and under the base key alone, the first minted line is not the base key's: it is the Testing site's (${prod.problems[0]})`);
    } finally { await fx.stop(); }
  });
});

test("POS-1546 · the keep tick's own two commands, with STAMP_UAT_TRUST in their environment: an empty plan lands nothing and refuses nothing", async (t) => {
  if (skip) return t.skip(skip);
  if (noHandoff) return t.skip(noHandoff);
  noTrustHere();
  await withUatTown(async (U) => {
    const fx = await planFixture("stamp_mint_plan_uat_empty", U);
    const RUN = join(ROOT, "world2", "tools", "stamp-mint-run.mjs");
    const uatKey = join(tmp, "uat-key.pem");
    writeFileSync(uatKey, UAT_PRIV);
    /** One keep tick, as deploy/office-keep.sh runs it: --prepare on a snapshot, then --land in the shared clone. */
    const tick = (name, env) => {
      const W = fx.snapshot(join(tmp, name)), planPath = join(tmp, `${name}.plan.json`);
      const run = (args) => spawnSync(process.execPath, [RUN, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
      const prepared = run(["--prepare", planPath, "--key", env[UAT_TRUST_ENV] ? uatKey : keyFile, "--clone", W]);
      if (prepared.status !== 0) return { prepared };
      writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
      const landed = run(["--land", planPath, "--clone", fx.S, "--message", "mint: tick catch-up pass"]);
      return { prepared, landed, plan: JSON.parse(readFileSync(planPath, "utf8")) };
    };
    const said = (r) => `exit ${r?.status}: ${(r?.stdout ?? "").trim()} ${(r?.stderr ?? "").trim()}`;
    try {
      // the ledger arrives green: a production tick (no trust) lands everything the fixture owes
      const first = tick("plan-uat-empty-1", {});
      assert.equal(first.prepared.status, 0, `the production tick prepared: ${said(first.prepared)}`);
      assert.equal(first.landed?.status, 0, `and landed: ${said(first.landed)}`);
      assert.ok(first.plan.appended > 0, "the fixture owed lines, and the production tick landed them");
      const held = (await stampLinesVia(fx.off)).length, head = git(fx.S, "rev-parse", "HEAD").trim();
      // the Testing site's trust, past that green ledger's last seal, in the tick's own environment (as the box's drop-in sets it)
      const next = tick("plan-uat-empty-2", { [UAT_TRUST_ENV]: trustFile(lastSealOf(fx.S)) });
      assert.equal(next.prepared.status, 0, `the prepare owes nothing and refuses nothing: ${said(next.prepared)}`);
      assert.deepEqual([next.plan.appended, next.plan.sigs], [0, []], "an empty plan: nothing to mint");
      assert.equal(next.landed?.status, 0, `the empty landing refuses nothing (before POS-1546 it refused for want of a key plan): ${said(next.landed)}`);
      assert.match(next.landed.stdout, /nothing past the plan's head to land/, "and lands nothing");
      assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), head, "nothing committed");
      assert.equal(git(fx.remote, "rev-parse", "main").trim(), head, "nothing pushed");
      assert.equal((await stampLinesVia(fx.off)).length, held, "nothing recorded");
    } finally { await fx.stop(); }
  });
});

test("POS-1546 · the env each step is given is the one it reads: a trust in this process's own env is not read when the caller's env has none", async (t) => {
  if (skip) return t.skip(skip);
  noTrustHere();
  const fx = await planFixture("stamp_mint_plan_env");
  // a decoy no step may read: a relative path, which the trust loader refuses by name the moment anything reads it
  process.env[UAT_TRUST_ENV] = "decoy-trust-relative.json";
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const W = fx.snapshot(join(tmp, "plan-env-work"));
    const plan = await runner.prepareMint(W, { keyPem: PRIV, env: fx.env });
    assert.ok(plan.appended > 0, `prepareMint read the env it was given, not this process's: ${plan.summary}`);
    writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
    const out = await runner.landPlannedMint(fx.S, plan, { env: fx.env });
    assert.equal(out.appended, plan.appended, "and so did landPlannedMint: production's path, the base key throughout");
    assert.equal((await stampLinesVia(fx.off)).length, held + plan.appended, "the store recorded the plan's rows");
  } finally {
    delete process.env[UAT_TRUST_ENV];
    await fx.stop();
  }
});

// ── POS-1543 item 2: "LANDED, NOT RECORDED" AT THE MINT RUNNER'S OWN BRANCHES ───────────────────────────────────────────────────
// Week 52's rule (POS-1309): when Git has taken the lines and the store's save then fails, the answer is "landed, not recorded", and
// nothing retries, because a retry pays twice. stamp-lines has tests for it; the mint runner's two branches had none (the keep's
// exit-5 test uses a stub runner). Here the runner is the real command, as the ferry (--append, § mintFromStore) and the keep tick
// (--land, § landPlannedMint) run it, on the fixture town with a real bare origin; the fault is the store's own way to fail at
// COMMIT (a deferred constraint trigger, test/stamp-path-writers.test.mjs § failAtCommit), so the push has happened first.
// Each branch has its clean control (exit 0, recorded) and its pre-landing control (the origin refuses the push: nothing landed,
// nothing recorded, exit 1).

const MINT_RUN = join(ROOT, "world2", "tools", "stamp-mint-run.mjs");
/** The runner as its caller runs it: `{ status, stdout, stderr }`. */
const runMint = (args, env) => spawnSync(process.execPath, [MINT_RUN, ...args], { encoding: "utf8", env, timeout: 300_000 });
/** Every stamp_lines insert fails at COMMIT until the returned undo runs. */
async function storeFailsAtCommit() {
  await owner.query(`CREATE OR REPLACE FUNCTION pos1543_mint_fails_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'invented COMMIT failure (POS-1543 fixture)'; END $$`);
  await owner.query(`CREATE CONSTRAINT TRIGGER pos1543_mint_fails_at_commit AFTER INSERT ON stamp_lines DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION pos1543_mint_fails_at_commit()`);
  return async () => {
    await owner.query("DROP TRIGGER IF EXISTS pos1543_mint_fails_at_commit ON stamp_lines");
    await owner.query("DROP FUNCTION IF EXISTS pos1543_mint_fails_at_commit()");
  };
}
/** The origin refuses every push until the returned undo runs: a failure BEFORE anything lands. */
function originRefuses(remote) {
  const hook = join(remote, "hooks", "pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'invented: the town refuses this push (POS-1543 fixture)' >&2\nexit 1\n", { mode: 0o755 });
  return () => rmSync(hook, { force: true });
}
const LANDED_SAID = /\[stamp-lines\] LANDED, NOT RECORDED: commit ([0-9a-f]{40}) is the act's/;

test("POS-1543 · the keep tick's --land: Git takes the planned mint and the store's COMMIT fails → exit 5, LANDED and NOT recorded, the commit kept; the next tick records it and mints nothing twice", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_land_unrecorded");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const W = fx.snapshot(join(tmp, "land-unrecorded-work"));
    const plan = await runner.prepareMint(W, { keyPem: PRIV, env: fx.env });
    assert.ok(plan.appended > 0, `the fixture owes lines: ${plan.summary}`);
    const planFile = join(tmp, "land-unrecorded.plan.json");
    writeFileSync(planFile, `${JSON.stringify(plan)}\n`);
    writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
    const base = git(fx.remote, "rev-parse", "main").trim();
    const undo = await storeFailsAtCommit();
    let out;
    try { out = runMint(["--land", planFile, "--clone", fx.S], fx.env); } finally { await undo(); }
    // THE OUTCOME: exit 5, said as landed and unrecorded, never a failed mint
    assert.equal(out.status, UNRECORDED_EXIT, `exit 5 (landed, not recorded): ${out.stderr}`);
    assert.match(out.stdout, /the store did NOT record them \(the next tick's prepare does\)/);
    const said = LANDED_SAID.exec(out.stderr);
    assert.ok(said, `the journal's line names the landed commit: ${out.stderr}`);
    // THE LANDED ACT, kept: the commit is the town's main, its bytes are the plan's, and nothing was rolled back
    const tip = git(fx.remote, "rev-parse", "main").trim();
    assert.notEqual(tip, base, "the push happened");
    assert.equal(said[1], tip, "the commit it names is the one on the town's main");
    assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), tip, "the shared clone stands on it: no rollback of the landed act");
    assert.equal(git(fx.remote, "show", `main:WHITE_PAGES/stamp-ledger.md`), LEDGER_AT(W), "the town holds exactly the plan's bytes");
    assert.equal((await stampLinesVia(fx.off)).length, held, "and the store recorded none of them");
    // NO RETRY, NO DUPLICATE: the next tick's prepare records the existing lines and owes nothing; nothing is minted again
    const W2 = fx.snapshot(join(tmp, "land-unrecorded-next"));
    const next = await runner.prepareMint(W2, { keyPem: PRIV, env: fx.env });
    assert.equal(next.appended, 0, `the next tick mints nothing: ${next.summary}`);
    assert.equal((await stampLinesVia(fx.off)).length, held + plan.appended, "it recorded the landed lines, once");
    assert.equal(git(fx.remote, "rev-parse", "main").trim(), tip, "and landed nothing more");
    assert.deepEqual((await verifyStampLinesVia(fx.off, fx.S, { engine })).problems, [], "the store equals the town's file");
  } finally { await fx.stop(); }
});

test("POS-1543 · the keep tick's --land, its controls: clean, it exits 0 and records; refused before Git, it exits 4 (nothing landed) and nothing lands or is recorded", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_land_controls");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const W = fx.snapshot(join(tmp, "land-controls-work"));
    const plan = await runner.prepareMint(W, { keyPem: PRIV, env: fx.env });
    const planFile = join(tmp, "land-controls.plan.json");
    writeFileSync(planFile, `${JSON.stringify(plan)}\n`);
    writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
    const base = git(fx.remote, "rev-parse", "main").trim();
    // PRE-LANDING: the origin refuses the push, so nothing lands and the store rolls back with it
    const allow = originRefuses(fx.remote);
    let refused;
    try { refused = runMint(["--land", planFile, "--clone", fx.S], fx.env); } finally { allow(); }
    // --land's pen commits with rebase: false, so a push the origin rejects is unmade as a lost race: the CLI's exit 4, "overtaken
    // ... nothing landed" (stamp-mint-run.mjs § main). Not 5: nothing landed.
    assert.equal(refused.status, 4, `nothing landed, exit 4: ${refused.stderr}`);
    assert.doesNotMatch(refused.stderr, LANDED_SAID, "never said as landed");
    assert.equal(git(fx.remote, "rev-parse", "main").trim(), base, "nothing reached the town");
    assert.equal((await stampLinesVia(fx.off)).length, held, "nothing recorded");
    // CLEAN: the same plan lands and is recorded, exit 0
    writeFileSync(join(fx.S, "WHITE_PAGES", "stamp-ledger.md"), LEDGER_AT(W));
    const ok = runMint(["--land", planFile, "--clone", fx.S], fx.env);
    assert.equal(ok.status, 0, `landed and recorded: ${ok.stderr}`);
    assert.doesNotMatch(`${ok.stdout}${ok.stderr}`, /NOT record/);
    assert.equal((await stampLinesVia(fx.off)).length, held + plan.appended);
  } finally { await fx.stop(); }
});

test("POS-1543 · the ferry's --append: Git takes the crossing's mint and the store's COMMIT fails → exit 5, LANDED and NOT recorded, the commit kept; the next pass records it and mints nothing twice", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_append_unrecorded");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const base = git(fx.remote, "rev-parse", "main").trim();
    const undo = await storeFailsAtCommit();
    let out;
    try { out = runMint(["--append", "--key", keyFile, "--clone", fx.S], fx.env); } finally { await undo(); }
    assert.equal(out.status, UNRECORDED_EXIT, `exit 5 (landed, not recorded): ${out.stderr}`);
    assert.match(out.stdout, /^stamp-ledger: appended (\d+) line\(s\).*; the store did NOT record them \(the next stamped write or --sync does\)$/m);
    const appended = Number(/appended (\d+) line\(s\)/.exec(out.stdout)[1]);
    assert.ok(appended > 0);
    const said = LANDED_SAID.exec(out.stderr);
    assert.ok(said, `the journal's line names the landed commit: ${out.stderr}`);
    const tip = git(fx.remote, "rev-parse", "main").trim();
    assert.notEqual(tip, base, "the push happened");
    assert.equal(said[1], tip, "the commit it names is the one on the town's main");
    assert.equal(git(fx.S, "rev-parse", "HEAD").trim(), tip, "no rollback of the landed act");
    assert.equal(git(fx.S, "status", "--porcelain").trim(), "", "and the clone is clean: the export was not put back over the landed head");
    assert.equal((await stampLinesVia(fx.off)).length, held, "the store recorded none of them");
    // NO RETRY, NO DUPLICATE: the ferry's next pass records the existing lines first and owes nothing
    const again = runMint(["--append", "--key", keyFile, "--clone", fx.S], fx.env);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /stamp-ledger: up to date — nothing to mint/);
    assert.equal(git(fx.remote, "rev-parse", "main").trim(), tip, "nothing more landed");
    assert.equal((await stampLinesVia(fx.off)).length, held + appended, "the landed lines, recorded once");
    assert.deepEqual((await verifyStampLinesVia(fx.off, fx.S, { engine })).problems, []);
  } finally { await fx.stop(); }
});

test("POS-1543 · the ferry's --append, its controls: refused before Git, it exits 1 and nothing lands or is recorded; clean, it exits 0 and records", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_append_controls");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const base = git(fx.remote, "rev-parse", "main").trim();
    const shared = LEDGER_AT(fx.S);
    const allow = originRefuses(fx.remote);
    let refused;
    try { refused = runMint(["--append", "--key", keyFile, "--clone", fx.S], fx.env); } finally { allow(); }
    assert.equal(refused.status, 1, `refused, exit 1: ${refused.stderr}`);
    assert.doesNotMatch(refused.stderr, LANDED_SAID, "never said as landed");
    assert.equal(git(fx.remote, "rev-parse", "main").trim(), base, "nothing reached the town");
    assert.equal(LEDGER_AT(fx.S), shared, "the export is put back to its arrival bytes");
    assert.equal((await stampLinesVia(fx.off)).length, held, "nothing recorded");
    const ok = runMint(["--append", "--key", keyFile, "--clone", fx.S], fx.env);
    assert.equal(ok.status, 0, `landed and recorded: ${ok.stderr}`);
    assert.doesNotMatch(`${ok.stdout}${ok.stderr}`, /NOT record/);
    const appended = Number(/appended (\d+) line\(s\)/.exec(ok.stdout)?.[1] ?? 0);
    assert.ok(appended > 0, ok.stdout);
    assert.equal((await stampLinesVia(fx.off)).length, held + appended);
  } finally { await fx.stop(); }
});

// ── POS-1543: "LOADED ONCE BEFORE THE TRANSACTION" (stamp-lines.mjs § stampedCommit) ─────────────────────────────────────────────
// The review's note: the Testing site's key rule is "loaded once before the transaction" in stampedCommit, and no test holds when
// or how often it loads. The rule is loaded by stampKeyPlanFor, which reads the caller's env for STAMP_UAT_TRUST only when it is NOT
// handed a plan. So the instrument is the env itself: a Proxy that records every read of STAMP_UAT_TRUST made by that loader, and
// whether the pen's write transaction (world2-pen.mjs § officeWrite) is on the stack when it happens. Held: exactly one load, before
// the transaction; both synchronizations inside it reuse the plan (no load) and land the Testing site's line under it. Taking out
// either forwarding (`keyPlan` to the first or the second syncStampLinesVia), or the preload itself, makes a load inside the
// transaction, and this test fails. A count of module executions could not see any of that: the town's module is cached.

/** The caller's env, watched: `reads` gets one `{ inTransaction }` per STAMP_UAT_TRUST read stampKeyPlanFor makes. */
function watchedEnv(base) {
  const reads = [];
  const env = new Proxy(base, {
    get(target, key, receiver) {
      if (key === UAT_TRUST_ENV) {
        const stack = String(new Error().stack);
        if (/\bstampKeyPlanFor\b/.test(stack)) reads.push({ inTransaction: /\bofficeWrite\b/.test(stack) });
      }
      return Reflect.get(target, key, receiver);
    },
  });
  return { env, reads };
}

test("POS-1543 · stampedCommit loads the Testing site's key rule ONCE, before its transaction, and both synchronizations inside it reuse it", async (t) => {
  if (skip) return t.skip(skip);
  if (noHandoff) return t.skip(noHandoff);
  noTrustHere();
  await withUatTown(async (U) => {
    const fx = await planFixture("stamp_lines_load_once", U);
    try {
      const ledger = join(fx.S, "WHITE_PAGES", "stamp-ledger.md");
      const held = (await stampLinesVia(fx.off)).length;
      const trust = trustFile(lastSealOf(fx.S));
      // the instrument's own control: a load it is handed no plan for is seen, and seen outside any transaction
      const probe = watchedEnv({ ...fx.env, [UAT_TRUST_ENV]: trust });
      const { stampKeyPlanFor } = await import("../src/stamp-lines.mjs");
      const plan = await stampKeyPlanFor(fx.S, probe.env);
      assert.equal(typeof plan, "function", "the shipped town's stampKeyPlan");
      assert.deepEqual(probe.reads, [{ inTransaction: false }], "a load is seen once");
      assert.equal(await stampKeyPlanFor(fx.S, probe.env, plan), plan, "and a handed plan is handed back");
      assert.equal(probe.reads.length, 1, "with no second read: reuse is invisible to the instrument, a load is not");
      // THE COMMIT: a line past the trusted seal, signed by the Testing site's key, landed through the store under STAMP_LINES=store
      engine.appendSigned(fx.S, ["- 2026-12-18 · rules: pos-1543-load-once"], UAT_PRIV);
      const { env, reads } = watchedEnv({ ...fx.env, STAMP_LINES: "store", [UAT_TRUST_ENV]: trust });
      const commit = await stampedCommit(fx.S, [ledger], "stake: POS-1543 load once", { env, engine });
      assert.equal(commit, git(fx.remote, "rev-parse", "main").trim(), "the commit landed on the town's main");
      assert.deepEqual(reads, [{ inTransaction: false }],
        "the rule was loaded exactly once, before the transaction; neither synchronization inside it loaded it again");
      assert.equal((await stampLinesVia(fx.off)).length, held + 1, "the store recorded the Testing site's line, under the reused plan");
      const v = await verifyStampLinesVia(fx.off, fx.S, { engine, env: { ...fx.env, [UAT_TRUST_ENV]: trust } });
      assert.deepEqual(v.problems, [], "the store equals the file, its last line verified under the Testing site's key");
    } finally { await fx.stop(); }
  });
});

// POS-1784: THE COMMAND EXITS ON ITS OWN ONCE ITS WORK IS DONE. Every store-touching run of the command used to linger after its
// answer until pg's idle connections timed out (pg-pool's default, 10 s), because nothing ended the pen's pool: three to ten such
// runs in this file were most of its time. The command now ends the pool when main has answered (world2-pen.mjs § endPen). The
// bound is on the gap between the command's answer and its exit, not on its work, so a slow runner can't fail it and a pool left
// open (that ten-second wait) always does.
const EXIT_GAP_MS = 4000;
/** Runs the real command; resolves `{ status, stdout, stderr, gapMs }`, `gapMs` from its last output to its exit. */
const runTimed = (args, env, command = MINT_RUN) => new Promise((done) => {
  const child = spawn(process.execPath, [command, ...args], { env });
  let stdout = "", stderr = "", lastOut = null;
  child.stdout.on("data", (b) => { stdout += b; lastOut = Date.now(); });
  child.stderr.on("data", (b) => { stderr += b; });
  child.on("exit", (status) => done({ status, stdout, stderr, gapMs: lastOut == null ? null : Date.now() - lastOut }));
});

test("POS-1784 · the ferry's --append, run as a command, exits on its own right after its answer: its pool is ended, not waited out", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_mint_exit");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    const first = await runTimed(["--append", "--key", keyFile, "--clone", fx.S], fx.env);
    assert.equal(first.status, 0, `the command landed the mint: exit ${first.status} ${first.stdout.trim()} ${first.stderr.trim()}`);
    assert.ok((await stampLinesVia(fx.off)).length > held, "and the store recorded it: the pool was used before it was ended");
    assert.ok(first.gapMs != null && first.gapMs < EXIT_GAP_MS, `the process exited ${first.gapMs} ms after its answer (bound ${EXIT_GAP_MS} ms; a pool left open waits ~10 s)`);
    const again = await runTimed(["--append", "--key", keyFile, "--clone", fx.S], fx.env);
    assert.equal(again.status, 0, "a second run owes nothing and exits 0");
    assert.ok(again.gapMs != null && again.gapMs < EXIT_GAP_MS, `and exits on its own too, ${again.gapMs} ms after its answer`);
  } finally { await fx.stop(); }
});

// POS-2046: THE SAME FOR THE TWO OTHER COMMANDS THE KEEP TICK AND THE FERRY WAIT FOR UNDER THE TOWN LOCK. Each run that touches the
// store held the lock ten seconds past its answer. The exit codes stay main's: 0 done, 1 refused.
test("POS-2046 · stamp-lines --sync, run as a command, exits on its own right after its answer, with its own exit code", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("stamp_lines_exit");
  const SYNC = join(ROOT, "world2", "tools", "stamp-lines.mjs");
  try {
    const held = (await stampLinesVia(fx.off)).length;
    engine.appendSigned(fx.S, ["- 2026-12-18 · rules: pos-2046-sync-exits"], PRIV);
    // refused: the store fails at COMMIT, so nothing is recorded and the exit is 1 (its answer goes to stderr, so the whole run is bounded)
    const undo = await storeFailsAtCommit();
    let refused;
    try { refused = await runTimed(["--sync", "--clone", fx.S], fx.env, SYNC); } finally { await undo(); }
    assert.equal(refused.status, 1, `refused, exit 1: ${refused.stdout} ${refused.stderr}`);
    assert.match(refused.stderr, /stamp_lines: nothing recorded/);
    assert.equal((await stampLinesVia(fx.off)).length, held);
    // recorded, and then nothing left to record: 0 both times, and gone right after the answer
    for (const [n, says] of [[1, "it records the line"], [0, "a second run has nothing to record"]]) {
      const run = await runTimed(["--sync", "--clone", fx.S], fx.env, SYNC);
      assert.equal(run.status, 0, `${says}: ${run.stderr}`);
      assert.match(run.stdout, new RegExp(`^stamp_lines: ${n} line\\(s\\) recorded past`, "m"));
      assert.equal((await stampLinesVia(fx.off)).length, held + 1, says);
      assert.ok(run.gapMs != null && run.gapMs < EXIT_GAP_MS, `${says}, and exits ${run.gapMs} ms after its answer (bound ${EXIT_GAP_MS} ms; a pool left open waits ~10 s)`);
    }
  } finally { await fx.stop(); }
});

test("POS-2046 · the ferry's quest snapshot, run as a command, exits on its own right after its answer", async (t) => {
  if (skip) return t.skip(skip);
  const fx = await planFixture("quest_snapshot_exit");
  try {
    mkdirSync(join(fx.S, "TOWN_BULLETIN"), { recursive: true });
    cpSync(join(CLONE, "quest-registry.json"), join(fx.S, "quest-registry.json"));
    const run = await runTimed(["--clone", fx.S], fx.env, join(ROOT, "world2", "tools", "quest-snapshot-run.mjs"));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^quests\.md: written \(\d+ bytes, the store's key base\)/m);
    assert.ok(existsSync(join(fx.S, "TOWN_BULLETIN", "quests.md")), "the page was written from the store's base");
    assert.ok(run.gapMs != null && run.gapMs < EXIT_GAP_MS, `the process exited ${run.gapMs} ms after its answer (bound ${EXIT_GAP_MS} ms; a pool left open waits ~10 s)`);
  } finally { await fx.stop(); }
});
