// witness-settlement.test.mjs — POS-907: every decided settlement is a record in
// the town's witness chain, and the witness never changes a settlement's outcome.
//
//   node --test --test-timeout=180000 test/witness-settlement.test.mjs
//
// LAW (Darko, 2026-11-06, POS-907/a, "One chain"): mail crossings and
//   settlements are records in one chain in the town repo.
// LAW (POS-907/c, "Keep running"): "if a record fails to publish, the town keeps
//   running and the record is owed. Nothing is rolled back."
//
// Two halves. THE TOOL (world2/tools/witness-settlement.mjs) against a town clone
// whose tools/witness-chain.mjs is a STUB recording each call: what it owes,
// when, and under which lock. Then THE CROSSING: the shipped
// deploy/settlement-auto.sh, run to its first refusal, with the town's REAL
// witness, publishing into a scratch town. The real witness is the town's code
// and is not in this office's pinned town-clone until the town half ships, so
// that half SKIPS, saying so in its title, unless POSTMARK_TOWN_WITNESS_TREE
// names a town tree that has tools/witness-chain.mjs.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fileURLToPath } from "node:url";

import { settlementDecided } from "../world2/tools/witness-settlement.mjs";
import { collect, manifest } from "../tools/town-pins.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(OFFICE, "world2", "tools", "witness-settlement.mjs");
const scratch = tempDir("postmark-witness-settlement-");
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@postmark.invalid",
  GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@postmark.invalid",
};
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { env: GIT_ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sh = (s) => s.repeat(40).slice(0, 40);
let seq = 0;
const dir = (name) => { const d = join(scratch, `${name}-${++seq}`); mkdirSync(d, { recursive: true }); return d; };

const receipt = (over = {}) => JSON.stringify({ at: "2026-11-06T18:00:03Z", status: "refused", detail: "an invented refusal", town_sha: sh("a"), world_from: sh("b"), world_to: "", ...over }, null, 1) + "\n";

// ── the composer ────────────────────────────────────────────────────────────

test("COMPOSE: the receipt's own bytes, its instant, the shas it read, and the attempt; a refusal binds no World files", () => {
  const text = receipt();
  const d = settlementDecided({ receiptText: text, attempt: "2", event: "2026-11-06T18:00:01Z" });
  assert.equal(d.kind, "settlement");
  assert.equal(d.event, "settlement:2026-11-06T18:00:01Z");
  assert.equal(d.attempt, "2026-11-06T18:00:01Z#2", "the attempt names its crossing, so it is one run's name across all crossings");
  assert.equal(d.decided_at, "2026-11-06T18:00:03Z", "the receipt's instant, so the same decision recomposes to the same outcome");
  assert.deepEqual(d.outcome, { status: "refused", detail: "an invented refusal" });
  assert.deepEqual(d.inputs, { town_sha: sh("a"), world_from: sh("b") });
  assert.deepEqual(d.results, {}, "no world_to on a refusal, so none is claimed");
  assert.deepEqual([d.artifacts, d.inventory], [[], { complete: true }], "a run that moved nothing has a complete, empty inventory");
  assert.equal(d.receipt.text, text);
  assert.equal(settlementDecided({ receiptText: text, attempt: "", event: "e" }).attempt, "e#final");
  assert.deepEqual(settlementDecided({ receiptText: text, attempt: "2", event: "2026-11-06T18:00:01Z" }), d, "deterministic");
});

test("COMPOSE: a published settlement binds every World file it changed, by digest at world_to, and a removed one as absent", () => {
  const world = dir("world");
  git(world, "init", "-q", "-b", "main");
  mkdirSync(join(world, "STATE", "log"), { recursive: true });
  writeFileSync(join(world, "WORLD.md"), "before\n");
  writeFileSync(join(world, "gone.md"), "to be removed\n");
  git(world, "add", "-A"); git(world, "commit", "-qm", "from");
  const from = git(world, "rev-parse", "HEAD").trim();
  writeFileSync(join(world, "WORLD.md"), "after\n");
  writeFileSync(join(world, "STATE", "log", "294.jsonl"), "{}\n");
  rmSync(join(world, "gone.md"));
  git(world, "add", "-A"); git(world, "commit", "-qm", "to");
  const to = git(world, "rev-parse", "HEAD").trim();
  const d = settlementDecided({ receiptText: receipt({ status: "published", world_from: from, world_to: to }), attempt: "1", event: "e", sweep: world });
  assert.deepEqual(d.results, { world_to: to });
  assert.deepEqual(d.inventory, { complete: true });
  assert.deepEqual(d.artifacts.map((a) => [a.path, a.commit, a.sha256 === null]), [
    ["STATE/log/294.jsonl", to, false], ["WORLD.md", to, false], ["gone.md", to, true],
  ]);

  // THE INVENTORY THAT COULD NOT BE READ is never an empty one (Rivet's FIX, 2026-11-06)
  const rec = (over) => receipt({ status: "published", world_from: from, world_to: to, ...over });
  const noSweep = settlementDecided({ receiptText: rec({}), attempt: "1", event: "e" });
  assert.deepEqual([noSweep.artifacts, noSweep.inventory.complete], [[], false]);
  assert.match(noSweep.inventory.why, /no sweep clone was given/);
  const unreadable = settlementDecided({ receiptText: rec({ world_to: sh("c") }), attempt: "1", event: "e", sweep: world });
  assert.equal(unreadable.inventory.complete, false, "a diff the sweep clone cannot answer");
  assert.match(unreadable.inventory.why, /could not diff/);
  const noTo = settlementDecided({ receiptText: rec({ world_to: "" }), attempt: "1", event: "e", sweep: world });
  assert.deepEqual([noTo.inventory.complete, noTo.inventory.why], [false, "the receipt names no world_to for a published settlement"]);
  const quietRegistry = settlementDecided({ receiptText: rec({ status: "quiet" }), attempt: "1", event: "e", sweep: world });
  assert.equal(quietRegistry.artifacts.length, 3, "a quiet settlement that still moved World (a registry refresh) binds what it changed");

  // "COULDN'T READ" IS NEVER "NOT THERE" (Wright, 2026-11-07 00:51Z): a changed
  // file whose bytes cannot be read is not signed as removed; the inventory is
  // unread instead. The control above is the real removal (`gone.md`, null).
  const blob = execFileSync("git", ["-C", world, "rev-parse", `${to}:WORLD.md`], { encoding: "utf8" }).trim();
  rmSync(join(world, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
  const unread = settlementDecided({ receiptText: rec({}), attempt: "1", event: "e", sweep: world });
  assert.deepEqual([unread.artifacts, unread.inventory.complete], [[], false], "no inventory signed with a false deletion in it");
  assert.match(unread.inventory.why, /could not read WORLD\.md at [0-9a-f]{8}/);
});

// ── the tool, against a stub town witness ───────────────────────────────────

function stubTown() {
  const town = dir("town");
  mkdirSync(join(town, "tools"), { recursive: true });
  writeFileSync(join(town, "tools", "witness-chain.mjs"), `
import { appendFileSync, readFileSync } from "node:fs";
const [verb, ...rest] = process.argv.slice(2);
const stdin = verb === "owe" ? readFileSync(0, "utf8") : "";
appendFileSync(process.env.STUB_CALLS, JSON.stringify({ verb, rest, stdin, locked: process.env.STUB_LOCK_SEEN ?? null }) + "\\n");
process.exit(Number(process.env["STUB_" + verb.toUpperCase() + "_EXIT"] || 0));
`);
  return town;
}
// POS-994: the tool runs the office's PINNED copy of the witness chain, checked
// against the town. The stub town gets pins of its own stub (beside it, never
// inside it), named in TOWN_PINS_DIR, so what runs is still the stub.
function pinsOf(town) {
  const root = `${town}-pins`;
  const files = collect((p) => readFileSync(join(town, p)), ["witness-chain.mjs"]);
  for (const [p, { bytes }] of files) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), bytes); }
  writeFileSync(join(root, "PINS.json"), JSON.stringify(manifest(files, { townCommit: "e".repeat(40), readAt: "2026-11-16T00:00:00Z" })));
  return root;
}
function runTool(town, { attempt = "1", rec = receipt(), env = {} } = {}) {
  const d = dir("run");
  const receiptPath = join(d, "settlement-auto.json");
  writeFileSync(receiptPath, rec);
  const calls = join(d, "calls.jsonl");
  const r = spawnSync(process.execPath, [TOOL, "--receipt", receiptPath, "--attempt", attempt, "--event", "2026-11-06T18:00:01Z", "--town", town, "--lock", join(d, "town.lock")], {
    encoding: "utf8",
    env: { ...process.env, TOWN_PINS_DIR: pinsOf(town), WITNESS_KEY: join(d, "key.pem"), WITNESS_OWED: join(d, "owed"), STUB_CALLS: calls, ...env },
  });
  const seen = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  return { ...r, seen, lock: join(d, "town.lock") };
}

test("NOT CONFIGURED: no WITNESS_KEY, no call, exit 0, said once", () => {
  const r = runTool(stubTown(), { env: { WITNESS_KEY: "" } });
  assert.equal(r.status, 0);
  assert.deepEqual(r.seen, []);
  assert.match(r.stderr, /not configured \(WITNESS_KEY, WITNESS_OWED\): this settlement owes no record/);
});

test("A RACE INSIDE THE RETRY is not a decision yet: its open entry is withdrawn, nothing is owed", () => {
  const r = runTool(stubTown(), { attempt: "2", rec: receipt({ status: "race" }) });
  assert.equal(r.status, 0);
  assert.deepEqual(r.seen.map((c) => c.verb), ["owe-close"]);
  assert.deepEqual(r.seen[0].rest, ["--owed", r.seen[0].rest[1], "--kind", "settlement", "--attempt", "2026-11-06T18:00:01Z#2"]);
  assert.match(r.stderr, /lost a race: not a decision yet/);
  const final = runTool(stubTown(), { attempt: "", rec: receipt({ status: "race" }) });
  assert.equal(final.seen[0]?.verb, "owe", "a race that outlived its retries is a decision, and is owed");
});

test("A DRY RECEIPT decided nothing, on any path (the wrapper's raced-out one included): nothing is owed", () => {
  const r = runTool(stubTown(), { attempt: "", rec: receipt({ status: "race", dry: true }) });
  assert.equal(r.status, 0);
  assert.deepEqual(r.seen.map((c) => c.verb), ["owe-close"]);
  assert.match(r.stderr, /a dry run decided nothing: no record/);
});

test("--open: the run is opened before it acts, held by the crossing's own shell", () => {
  const town = stubTown();
  const d = dir("open");
  const calls = join(d, "calls.jsonl");
  const r = spawnSync(process.execPath, [TOOL, "--open", "--attempt", "1", "--event", "2026-11-06T18:00:01Z", "--town", town, "--pid", "4242"], {
    encoding: "utf8", env: { ...process.env, TOWN_PINS_DIR: pinsOf(town), WITNESS_KEY: "k", WITNESS_OWED: join(d, "owed"), STUB_CALLS: calls },
  });
  assert.equal(r.status, 0, r.stderr);
  const [call] = readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(call.verb, "owe-open");
  assert.deepEqual(call.rest.slice(2), ["--kind", "settlement", "--event", "settlement:2026-11-06T18:00:01Z", "--attempt", "2026-11-06T18:00:01Z#1", "--pid", "4242"]);
});

test("NEVER A STDERR LINE ALONE: a receipt that cannot be read or composed is owed as incomplete, with its reason, and published", () => {
  const unreadable = runTool(stubTown(), { rec: "{ not json" });
  assert.deepEqual(unreadable.seen.map((c) => c.verb), ["owe-incomplete", "publish"]);
  assert.match(unreadable.seen[0].rest.join(" "), /--why the receipt does not parse/);
  const noInstant = runTool(stubTown(), { rec: receipt({ at: "" }) });
  assert.deepEqual(noInstant.seen.map((c) => c.verb), ["owe-incomplete", "publish"]);
  assert.match(noInstant.seen[0].rest.join(" "), /--why the settlement's outcome could not be composed: the receipt carries no `at` instant/);
});

test("A DECIDED SETTLEMENT is owed (the composed outcome, on stdin), then published under the town lock", () => {
  const r = runTool(stubTown());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.seen.map((c) => c.verb), ["owe", "publish"]);
  const owed = JSON.parse(r.seen[0].stdin);
  assert.equal(owed.kind, "settlement");
  assert.equal(owed.outcome.status, "refused");
  const hasFlock = spawnSync("flock", ["--version"], { stdio: "ignore" }).status === 0;
  if (hasFlock) assert.ok(existsSync(r.lock), "publish ran under flock on the town lock");
  assert.ok(r.seen[1].rest.includes("--key"));
});

test("KEEP RUNNING: an owe or a publish that fails leaves the tool at exit 0, saying what is owed", () => {
  const oweFails = runTool(stubTown(), { env: { STUB_OWE_EXIT: "1" } });
  assert.equal(oweFails.status, 0);
  assert.deepEqual(oweFails.seen.map((c) => c.verb), ["owe", "owe-incomplete", "publish"], "an outcome that could not be owed is owed as incomplete, and published");
  assert.match(oweFails.stderr, /owed as incomplete: the settlement's outcome could not be owed \(exit 1\)/);
  const pubFails = runTool(stubTown(), { env: { STUB_PUBLISH_EXIT: "3" } });
  assert.equal(pubFails.status, 0, 'LAW: "the record is owed"');
  assert.match(pubFails.stderr, /the record is owed, not published/);
});

// POS-994 (Truey's re-read of #1065, finding 2): the settlement half of the pin
// stop. The town's witness-chain changes after the office pinned it: the opening
// and the incomplete owe still run, from the pinned copy, without the clone's
// check (CLONE_FREE_VERBS); the owe of the decided outcome stops by name and is
// owed as incomplete, "town-pin-mismatch: <file>"; the publish stops, and the
// record stays owed for the first publish after the re-pin.
test("A PIN STOP is witnessed too: the run is opened, its outcome owed as incomplete town-pin-mismatch, and the record stays owed", () => {
  const town = stubTown();
  const pinned = `${pinsOf(town)}-before`;
  cpSync(`${town}-pins`, pinned, { recursive: true });
  writeFileSync(join(town, "tools", "witness-chain.mjs"), readFileSync(join(town, "tools", "witness-chain.mjs"), "utf8") + "// a town change the office has not reviewed\n");

  // the opening: clone-free, so the pinned copy owes it whatever the clone holds
  const d = dir("open-pinstop");
  const calls = join(d, "calls.jsonl");
  const open = spawnSync(process.execPath, [TOOL, "--open", "--attempt", "1", "--event", "2026-11-06T18:00:01Z", "--town", town, "--pid", "4242"], {
    encoding: "utf8", env: { ...process.env, TOWN_PINS_DIR: pinned, WITNESS_KEY: "k", WITNESS_OWED: join(d, "owed"), STUB_CALLS: calls },
  });
  assert.equal(open.status, 0, open.stderr);
  assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l).verb), ["owe-open"], "the run is opened from the pinned copy");

  // the decision: the owe stops by name; the incomplete owe lands; the publish is held
  const r = runTool(town, { env: { TOWN_PINS_DIR: pinned } });
  assert.equal(r.status, 0, `LAW: "the town keeps running": ${r.stderr}`);
  assert.deepEqual(r.seen.map((c) => c.verb), ["owe-incomplete"], "nothing the clone was checked for ran; the incomplete owe did");
  assert.ok(r.seen[0].rest.join(" ").includes("--why town-pin-mismatch: tools/witness-chain.mjs"), r.seen[0].rest.join(" "));
  assert.match(r.stderr, /tools\/witness-chain\.mjs is not the copy the office pinned/);
  assert.match(r.stderr, /owed as incomplete: town-pin-mismatch: tools\/witness-chain\.mjs/);
  assert.match(r.stderr, /the record is owed, not published \(the pin stopped it\)/);
});

// ── the crossing, with the town's real witness ──────────────────────────────

const TOWN_TREE = process.env.POSTMARK_TOWN_WITNESS_TREE || join(OFFICE, "town-clone");
const HAS_WITNESS = existsSync(join(TOWN_TREE, "tools", "witness-chain.mjs"));
const SH_OK = spawnSync("sh", ["-c", "true"], { stdio: "ignore" }).status === 0;
const crossingSkip = !SH_OK ? "no POSIX sh"
  : !HAS_WITNESS ? `skipped until the town's witness ships: no tools/witness-chain.mjs in ${TOWN_TREE} (set POSTMARK_TOWN_WITNESS_TREE to a town tree that has it)` : false;
// the real witness's whole closure as the loader walks it: stamp-mint imports ./registry-source.mjs (a dynamic import, still walked)
// and, at the town 3cce44ba of POS-1401's pin move, ./census-fold.mjs
const WITNESS_FILES = ["tools/witness-chain.mjs", "tools/stamp-mint.mjs", "tools/registry-source.mjs", "tools/census-fold.mjs", "tools/crossings.mjs", "PROJECTS/the-town-seal/seal.mjs"];

function crossingFixture() {
  const root = dir("crossing");
  const keys = () => { const { privateKey, publicKey } = generateKeyPairSync("ed25519"); return { priv: privateKey.export({ type: "pkcs8", format: "pem" }), pub: publicKey.export({ type: "spki", format: "pem" }) }; };
  const witness = keys();
  const stamp = keys();
  // the town: its real witness tools, the published witness key, a different stamp key
  const seed = join(root, "town-seed");
  for (const f of WITNESS_FILES) { mkdirSync(dirname(join(seed, f)), { recursive: true }); copyFileSync(join(TOWN_TREE, f), join(seed, f)); }
  mkdirSync(join(seed, "WITNESS"), { recursive: true });
  writeFileSync(join(seed, "WITNESS", "witness-pubkey.pem"), witness.pub);
  writeFileSync(join(seed, "tools", "stamp-pubkey.pem"), stamp.pub);
  git(root, "init", "-q", "-b", "main", seed);
  git(seed, "add", "-A"); git(seed, "commit", "-qm", "the town");
  const townOrigin = join(root, "town.git");
  git(root, "init", "-q", "--bare", "-b", "main", townOrigin);
  git(seed, "push", "-q", townOrigin, "main");
  const town = join(root, "town");
  git(root, "clone", "-q", townOrigin, town);
  // the world: one commit, a sweep clone of it
  const wseed = join(root, "world-seed");
  mkdirSync(join(wseed, "WORLD"), { recursive: true });
  writeFileSync(join(wseed, "WORLD", "households.json"), "{}\n");
  git(root, "init", "-q", "-b", "main", wseed);
  git(wseed, "add", "-A"); git(wseed, "commit", "-qm", "the world");
  const worldOrigin = join(root, "world.git");
  git(root, "init", "-q", "--bare", "-b", "main", worldOrigin);
  git(wseed, "push", "-q", worldOrigin, "main");
  const sweep = join(root, "sweep");
  git(root, "clone", "-q", worldOrigin, sweep);
  const harbor = join(root, "harbor");
  mkdirSync(harbor, { recursive: true });
  const key = join(root, "witness-key.pem");
  writeFileSync(key, witness.priv);
  return { root, town, townOrigin, sweep, harbor, key, owed: join(root, "owed") };
}

function runCrossing(fx, env = {}) {
  return spawnSync("sh", [join(OFFICE, "deploy", "settlement-auto.sh")], {
    encoding: "utf8", cwd: OFFICE, timeout: 170000,
    env: {
      ...GIT_ENV,
      OFFICE_ROOT: OFFICE, TOWN_CLONE: fx.town, WORLD_CLONE: fx.sweep, SETTLEMENT_CLONE: fx.sweep,
      SETTLEMENT_REPORT: join(fx.harbor, "settlement-auto.json"), SETTLEMENT_HISTORY: join(fx.harbor, "history.jsonl"),
      SETTLEMENT_ATTEMPT: "1", TOWN_LOCK: join(fx.root, "town.lock"),
      WITNESS_KEY: fx.key, WITNESS_OWED: fx.owed,
      // no store: the crossing refuses at its first store read, the earliest decision it can reach
      WORLD2_PG: "", WORLD2_PG_URL: "",
      ...env,
    },
  });
}

test(`THE CROSSING: a refused settlement is a signed record on the town's chain, and the crossing's exit is its own${crossingSkip ? ` (${crossingSkip})` : ""}`, { skip: crossingSkip }, () => {
  const fx = crossingFixture();
  const r = runCrossing(fx);
  assert.notEqual(r.status, 0, "the crossing refused, as it would have without the witness");
  const rec = JSON.parse(readFileSync(join(fx.harbor, "settlement-auto.json"), "utf8"));
  assert.equal(rec.status, "refused", r.stderr.slice(-2000));
  const names = git(fx.townOrigin, "ls-tree", "--name-only", "main:WITNESS/records").trim().split("\n");
  assert.deepEqual(names, ["00000001.json"], `one record reached the town:\n${r.stderr.slice(-2000)}`);
  const record = JSON.parse(git(fx.townOrigin, "show", "main:WITNESS/records/00000001.json"));
  const d = record.body.decided;
  assert.deepEqual([d.kind, d.outcome.status], ["settlement", "refused"]);
  assert.match(d.event, /^settlement:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(d.attempt, `${d.event.slice("settlement:".length)}#1`, "the run's decision replaced its open entry: one record, not an open one beside it");
  assert.equal(d.receipt.text, readFileSync(join(fx.harbor, "settlement-auto.json"), "utf8"), "the record carries the receipt the harbor serves, byte for byte");
  assert.equal(readdirSync(fx.owed).filter((n) => n.endsWith(".json")).length, 0, "the owed queue is paid");
});

test(`THE CROSSING, WITNESS UNREACHABLE: the town declines the push; the crossing's exit is its own, the record stays owed, and the next publish pays it once${crossingSkip ? ` (${crossingSkip})` : ""}`, { skip: crossingSkip }, () => {
  const fx = crossingFixture();
  const hook = join(fx.townOrigin, "hooks", "pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho declined >&2\nexit 1\n", { mode: 0o755 });
  const r = runCrossing(fx);
  const without = runCrossing(crossingFixture(), { WITNESS_KEY: "" });
  assert.equal(r.status, without.status, "the same exit with the witness failing as with no witness at all");
  assert.match(r.stderr, /the record is owed, not published/);
  assert.equal(readdirSync(fx.owed).filter((n) => n.endsWith(".json")).length, 1, 'LAW: "the record is owed"');
  rmSync(hook);
  const pay = spawnSync(process.execPath, [join(fx.town, "tools", "witness-chain.mjs"), "publish", "--repo", fx.town, "--owed", fx.owed, "--key", fx.key], { encoding: "utf8" });
  assert.equal(pay.status, 0, pay.stderr);
  assert.deepEqual(git(fx.townOrigin, "ls-tree", "--name-only", "main:WITNESS/records").trim().split("\n"), ["00000001.json"], "one record, once");
});

test(`THE CROSSING DIES AFTER OPENING (set -eu, before any report): the run is still owed, and the next publish records it as incomplete${crossingSkip ? ` (${crossingSkip})` : ""}`, { skip: crossingSkip }, () => {
  const fx = crossingFixture();
  // World's origin goes away: the sweep's fetch fails under set -eu, after the
  // open and before any decision, the window the 11-06 review named.
  const worldOrigin = join(fx.root, "world.git");
  execFileSync("mv", [worldOrigin, `${worldOrigin}.gone`]);
  const r = runCrossing(fx);
  assert.notEqual(r.status, 0);
  assert.ok(!existsSync(join(fx.harbor, "settlement-auto.json")), "it died before any report, so no receipt");
  const names = readdirSync(fx.owed).filter((n) => n.endsWith(".json"));
  assert.equal(names.length, 1, "the run's debt survived it");
  assert.equal(JSON.parse(readFileSync(join(fx.owed, names[0]), "utf8")).state, "open");
  const pay = spawnSync(process.execPath, [join(fx.town, "tools", "witness-chain.mjs"), "publish", "--repo", fx.town, "--owed", fx.owed, "--key", fx.key], { encoding: "utf8" });
  assert.equal(pay.status, 0, pay.stderr);
  const record = JSON.parse(git(fx.townOrigin, "show", "main:WITNESS/records/00000001.json"));
  assert.deepEqual([record.body.decided.kind, record.body.decided.outcome.status], ["settlement", "incomplete"], 'LAW: "the record is owed"');
  assert.match(record.body.decided.attempt, /#1$/);
});

test(`THE CROSSING, DRY: a dry run decides nothing and is witnessed as nothing${crossingSkip ? ` (${crossingSkip})` : ""}`, { skip: crossingSkip }, () => {
  const fx = crossingFixture();
  runCrossing(fx, { SETTLEMENT_DRY: "1", SETTLEMENT_CLONE: join(fx.root, "dry-sweep") });
  assert.equal(spawnSync("git", ["-C", fx.townOrigin, "rev-parse", "--verify", "-q", "main:WITNESS/records"]).status === 0, false, "no record");
  assert.ok(!existsSync(fx.owed) || readdirSync(fx.owed).length === 0, "and nothing owed");
});
