// settlement-bottle.mjs — ONE PRINTOUT CROSSING, IN A BOTTLE (POS-242; POS-1025).
//
// Moved out of test/settlement-dry-leg.test.mjs so the rehearsal runner's own
// test (world2-rehearsal-dry.test.mjs) drives the same bottle: a fixture office
// whose receipt, history, retry and settlement-auto.sh are the REAL files, and
// whose store tools, registry pair and escalation are stubs that log their argv
// and write the way the real tool writes when not told to be dry.
//
// THE PRINTOUT IS A STUB OF ITS SHELL CONTRACT (world2/tools/settlement-printout.mjs
// needs a sealed store to read): `print` writes alpha/one, removes alpha/old and
// commits `settlement: S214 printout — 1 written, 1 removed, 0 re-framed` (or,
// under --dry-run, writes and commits nothing; `quiet` changes nothing); `tag`
// cuts a REAL annotated `settlement/S214` at --commit, so the crossing's own tag
// push is the real one; `record` appends to STORE_WRITES. Each answers the JSON
// the real tool answers, and refuses on demand (PRINTOUT_SAYS, PRINTOUT_TAG,
// PRINTOUT_RECORD).

import { after } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

export const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(OFFICE, "deploy", "settlement-auto.sh");
export const scratch = mkdtempSync(join(tmpdir(), "postmark-dryleg-"));
after(() => { try { rmSync(scratch, { recursive: true, force: true }); } catch { /* litter */ } });

const has = (cmd) => { try { execFileSync("sh", ["-c", cmd], { stdio: "ignore" }); return true; } catch { return false; } };
export const SH_OK = has("sh -c 'true'");

export const GIT_ENV = {
  GIT_AUTHOR_NAME: "seed", GIT_AUTHOR_EMAIL: "seed@postmark.invalid",
  GIT_COMMITTER_NAME: "seed", GIT_COMMITTER_EMAIL: "seed@postmark.invalid",
};
export const g = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...GIT_ENV },
}).trim();

// Every stub logs `<name> <argv…>` to STUB_LOG, so a test reads which flags the
// crossing actually passed.
const LOGGER = `
import * as stubFs from "node:fs";
const logArgs = (name) => { if (process.env.STUB_LOG) stubFs.appendFileSync(process.env.STUB_LOG, name + " " + process.argv.slice(2).join(" ") + "\\n"); };
const at = (n) => { const i = process.argv.indexOf(n); return i === -1 ? null : process.argv[i + 1]; };
const flag = (n) => process.argv.includes(n);
`;

export const SETTLEMENT = 214;
export const WINDOW = 213;
export const DIGEST = "d".repeat(64);

const STUBS = {
  "world2/tools/await-clearing.mjs": `${LOGGER}
logArgs("await-clearing");
process.stdout.write(JSON.stringify({ window: ${WINDOW}, cleared_at: "2026-10-01T05:45:44Z", waited_s: 0 }) + "\\n");
`,
  // THE SEAL (POS-1025/d): its shell contract. Seals the docket's decision (S214, paid when SEAL_PAID is set); BLOCKED on
  // SEAL_SAYS=blocked, with the removal, a held mark and its staker named; refused on SEAL_SAYS=refused; dry under --dry-run.
  "world2/tools/settlement-seal.mjs": `${LOGGER}
logArgs("settlement-seal");
const say = (o, code = 0) => { process.stdout.write(JSON.stringify(o) + "\\n"); process.exit(code); };
if (flag("--dry-run")) say({ status: "dry", sealed: [], would: [{ window: ${WINDOW}, settlement: ${SETTLEMENT}, day: "2026-10-01", digest: "${"d".repeat(64)}" }] });
if (process.env.SEAL_SAYS === "blocked") say({ status: "blocked", sealed: [], blocked: { settlement: ${SETTLEMENT}, window: ${WINDOW}, removal: "S${SETTLEMENT}", day: "2026-10-01",
  held: [{ mark: "alpha/old-hall", leaving: ["alpha/old-hall"], open: { "alpha/old-hall": 2 }, stakers: { "alpha/old-hall": [{ handle: "bo", n: 2 }] } }],
  reason: "stamps still stand on alpha/old-hall (2✦), so the mark cannot leave yet (POS-1138) after the return", source: "live" },
  waiting: [{ window: ${WINDOW + 1}, settlement: ${SETTLEMENT + 1} }] }, 1);
if (process.env.SEAL_SAYS === "refused") say({ status: "refused", refused: "out-of-order", detail: "S${SETTLEMENT} waits for S${SETTLEMENT - 1}" }, 1);
say({ status: "sealed", sealed: [{ window: ${WINDOW}, settlement: ${SETTLEMENT}, digest: "${"d".repeat(64)}", snapshot: 7, sealed_now: true,
  ...(process.env.SEAL_PAID ? { town_return: { removal: "S${SETTLEMENT}", date: "2026-10-01", source: "live", id: "town-return:S${SETTLEMENT}", already_returned: false, returned: [{ mark: "alpha/old-hall", handle: "bo", n: 2 }], total: 2 } } : {}) }] });
`,
  // The REAL writer, over a register that answers STATE_LOG_ACTS: the real
  // writeJournalWindow merges by seq, and the real penCommit pushes when the
  // env says TOWN_PUSH=1. Only the store is a stub.
  "world2/tools/state-log-write.mjs": `${LOGGER}
import { pathToFileURL } from "node:url";
logArgs("state-log-write");
if (flag("--check")) { process.stdout.write(JSON.stringify({ window: ${WINDOW}, crossings: [] }) + "\\n"); process.exit(0); }
const acts = process.env.STATE_LOG_ACTS ? JSON.parse(process.env.STATE_LOG_ACTS) : [1];
const rows = acts.map((id) => ({
  id, at: new Date(Date.UTC(2026, 9, 1, 1, 0, id)).toISOString(), crossing: ${WINDOW}, actor: "alpha", action: "say", object: null,
  at_anchor: null, at_dx: null, at_dy: null, witnesses: null,
  class: "voice", payload: { text: "hello" }, effect: "spoken", household: "solo:alpha",
}));
// The real module runs its CLI when argv[1] names it, and so does this stub's.
process.argv[1] = "the-bottle";
const { writeStateLog } = await import(pathToFileURL(${JSON.stringify(join(OFFICE, "world2", "tools", "state-log-write.mjs"))}).href);
const out = await writeStateLog({ async query() { return { rows }; } },
  { world: at("--world"), windows: [${WINDOW}], dryRun: flag("--dry-run") });
process.stdout.write(JSON.stringify({ window: ${WINDOW}, ...out }) + "\\n");
`,
  "world2/tools/settlement-printout.mjs": `${LOGGER}
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const mode = process.argv[2];
logArgs("settlement-printout");
const say = (o, code = 0) => { process.stdout.write(JSON.stringify(o) + "\\n"); process.exit(code); };
const world = at("--world");
const git = (...a) => execFileSync("git", ["-C", world, ...a], { encoding: "utf8" }).trim();
const snapshot = { id: 77, digest: ${JSON.stringify(DIGEST)}, town_sha: "f".repeat(40) };
if (mode === "print") {
  if (process.env.PRINTOUT_SAYS === "refused")
    say({ status: "refused", refused: "reframe-refused", detail: "the frame alpha/old-hall cannot keep alpha/one exactly", reframe: { id: "alpha/one" } }, 1);
  if (process.env.PRINTOUT_SAYS === "already-printed")
    say({ status: "already-printed", settlement: ${SETTLEMENT}, window: ${WINDOW}, commit: git("rev-parse", "HEAD"), snapshot });
  // the real tool finds it by subject (settlement-printout.mjs § printoutOnMain); the stub, when told to
  if (process.env.PRINTOUT_SAYS === "already-on-main") {
    const line = git("log", "-n", "500", "--format=%H %s", "HEAD").split("\\n").find((l) => l.slice(41).startsWith("settlement: S${SETTLEMENT} printout "));
    say({ status: "already-on-main", settlement: ${SETTLEMENT}, window: ${WINDOW}, commit: line.slice(0, 40), snapshot });
  }
  const base = { settlement: ${SETTLEMENT - 1}, window: ${WINDOW - 1}, printout_sha: null, world: git("rev-parse", "HEAD") };
  if (process.env.PRINTOUT_SAYS === "quiet") {
    // a settlement that changed nothing is an EMPTY printout commit (POS-1025/a), unless dry
    writeFileSync(join(world, ".git", "printout-stakes.json"), "[]\\n");
    const quiet = { status: "quiet", settlement: ${SETTLEMENT}, window: ${WINDOW}, snapshot, base, written: [], removed: [], reframed: [], framed: [], summary: { written: 0, unchanged: 1, removed: 0, reframed: 0 } };
    if (flag("--dry-run")) say({ ...quiet, status: "dry", quiet: true });
    git("-c", "user.name=printout", "-c", "user.email=p@x.invalid", "commit", "-q", "--allow-empty", "-m", "settlement: S${SETTLEMENT} printout — 0 written, 0 removed, 0 re-framed");
    say({ ...quiet, commit: git("rev-parse", "HEAD") });
  }
  mkdirSync(join(world, "WORLD", "marks", "alpha", "one"), { recursive: true });
  writeFileSync(join(world, "WORLD", "marks", "alpha", "one", "mark.md"), "---\\nkind: sited\\nby: alpha\\n---\\n\\none\\n");
  rmSync(join(world, "WORLD", "marks", "alpha", "old"), { recursive: true, force: true });
  writeFileSync(join(world, ".git", "printout-stakes.json"), JSON.stringify([{ holder: "alpha", mark: "alpha/one", n: 1, weight: 3, tick: 0 }]) + "\\n");
  const receipt = { settlement: ${SETTLEMENT}, window: ${WINDOW}, snapshot, base,
    written: [{ id: "alpha/one", path: "WORLD/marks/alpha/one/mark.md" }], removed: [{ slug: "alpha/old", path: "WORLD/marks/alpha/old/mark.md" }],
    reframed: [], framed: [], registry: { added: [], reclassed: [], removed: ["alpha/old"] },
    ...(process.env.PRINTOUT_WELCOMES ? { ground_welcomes: { omitted: JSON.parse(process.env.PRINTOUT_WELCOMES) } } : {}),
    ...(process.env.PRINTOUT_LEFT_OUT ? { left_out: JSON.parse(process.env.PRINTOUT_LEFT_OUT) } : {}),
    summary: { written: 1, unchanged: 0, removed: 1, reframed: 0 } };
  if (flag("--dry-run")) say({ status: "dry", quiet: false, ...receipt });
  git("add", "-A", "--", "WORLD");
  git("-c", "user.name=printout", "-c", "user.email=p@x.invalid", "commit", "-qm", "settlement: S${SETTLEMENT} printout — 1 written, 1 removed, 0 re-framed");
  say({ status: "printed", ...receipt, commit: git("rev-parse", "HEAD") });
}
if (mode === "tag") {
  const tag = "settlement/S${SETTLEMENT}";
  const commit = git("rev-parse", at("--commit") + "^{commit}");
  if (process.env.PRINTOUT_TAG === "conflict")
    say({ status: "refused", refused: "tag-conflict", detail: tag + " already stands at 0cca7f2b08a3", tag, existing: "0cca7f2b08a3" }, 1);
  let existing = null;
  try { existing = git("rev-parse", "--verify", "--quiet", "refs/tags/" + tag + "^{commit}"); } catch { existing = null; }
  if (existing === commit) say({ status: "already-tagged", tag, commit, digest: snapshot.digest });
  if (existing) say({ status: "refused", refused: "tag-conflict", detail: tag + " already stands at " + existing.slice(0, 12), tag, existing }, 1);
  if (flag("--dry-run")) say({ status: "would-tag", tag, commit });
  git("-c", "user.name=printout", "-c", "user.email=p@x.invalid", "tag", "-a", tag, commit, "-m", "settlement: S${SETTLEMENT}\\nwindow: ${WINDOW}\\nsnapshot: 77\\ndigest: " + snapshot.digest);
  say({ status: "tagged", tag, commit, digest: snapshot.digest });
}
if (mode === "record") {
  if (process.env.PRINTOUT_RECORD === "fail") { console.error("record_printout: could not connect to the store"); process.exit(1); }
  appendFileSync(process.env.STORE_WRITES, "RECORDED " + at("--window") + " " + at("--commit") + "\\n");
  say({ status: "recorded", settlement: ${SETTLEMENT}, commit: at("--commit"), head_advanced: true });
}
console.error("usage: settlement-printout.mjs print|tag|record"); process.exit(2);
`,
  "deploy/settlement-escalate.mjs": `${LOGGER}
import { appendFileSync } from "node:fs";
logArgs("settlement-escalate");
appendFileSync(process.env.ESCALATIONS, "FILED " + at("--class") + "\\n");
`,
  "tools/world-households-export.mjs": `${LOGGER}
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
logArgs("world-households-export");
mkdirSync(join(at("--world"), "WORLD"), { recursive: true });
writeFileSync(join(at("--world"), "WORLD", "households.json"), JSON.stringify({ alpha: ["alpha"], n: process.env.REGISTRY_N || "1" }) + "\\n");
`,
  "deploy/settlement-registry.mjs": `${LOGGER}
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
logArgs("settlement-registry");
const target = join(at("--world"), "WORLD", "households.json");
let was = null; try { was = readFileSync(target, "utf8"); } catch { /* new */ }
const now = readFileSync(at("--fresh"), "utf8");
if (was !== now) copyFileSync(at("--fresh"), target);
process.stdout.write(JSON.stringify({ changed: was !== now, commit_message: "registry: refreshed (fixture)", summary: "1 household (fixture)", verified_at: at("--town-sha") }) + "\\n");
`,
};

// The real files the crossing composes its receipt and its history with (and the receipt's own import: WLD-224's reading).
const REAL = ["deploy/settlement-auto.sh", "deploy/settlement-receipt.mjs", "deploy/parcel-captures-reading.mjs", "deploy/settlement-history.mjs", "deploy/settlement-retry.sh",
  "deploy/world-bring-back.mjs", "deploy/world-line.sh", "src/clone-line.mjs"];

let seq = 0;

/** The harm gate's prefix under `raceMain`: once (the clone dir is the marker), another writer lands WORLD/raced.md on origin's main. */
const racer = (origin, dir) => `import { execFileSync as racerGit } from "node:child_process";
import { existsSync as racerHas, mkdirSync as racerMk, writeFileSync as racerWrite } from "node:fs";
if (!racerHas(${JSON.stringify(dir)})) {
  const rg = (...a) => racerGit("git", a, { stdio: "ignore" });
  rg("clone", "-q", ${JSON.stringify(origin)}, ${JSON.stringify(dir)});
  racerMk(${JSON.stringify(join(dir, "WORLD"))}, { recursive: true });
  racerWrite(${JSON.stringify(join(dir, "WORLD", "raced.md"))}, "a write that landed mid-crossing\\n");
  rg("-C", ${JSON.stringify(dir)}, "add", "-A");
  rg("-C", ${JSON.stringify(dir)}, "-c", "user.name=racer", "-c", "user.email=r@x.invalid", "commit", "-qm", "raced: a disjoint write on main");
  rg("-C", ${JSON.stringify(dir)}, "push", "-q", "origin", "HEAD:main");
}
`;

/**
 * ONE PRINTOUT CROSSING, IN A BOTTLE. `harm` makes the harm gate name a mark
 * (`"env"`: only under BOTTLE_HARM=1); `suiteRed` reddens the post-push
 * checker; `registryN` seeds the world's households file so a crossing's
 * refresh can be made to change nothing. Origin's hook logs every push it
 * receives to `pushes`, one line per ref, so a test can count them.
 * `raceMain` makes the harm gate, which runs after the printout and before
 * publish_main, land one commit on origin's main from another clone, once per
 * bottle, touching only WORLD/raced.md: a race on paths disjoint from
 * everything the crossing wrote (POS-1629).
 */
export function bottle({ harm = false, suiteRed = true, registryN = null, suiteReds = null, realEscalate = false, raceMain = false } = {}) {
  const root = join(scratch, `b${++seq}`);
  const office = join(root, "office");
  mkdirSync(join(root, "harbor"), { recursive: true });
  // `realEscalate`: the REAL escalator, which with no credential prints ISSUE-WANTED and the whole
  // body, gated on the receipt's own fields — the wiring test's observable (settlement-suite-red-escalates).
  for (const f of realEscalate ? [...REAL, "deploy/settlement-escalate.mjs"] : REAL) {
    mkdirSync(dirname(join(office, f)), { recursive: true });
    copyFileSync(join(OFFICE, f), join(office, f));
  }
  for (const [f, src] of Object.entries(STUBS)) {
    if (realEscalate && f === "deploy/settlement-escalate.mjs") continue;
    mkdirSync(dirname(join(office, f)), { recursive: true });
    writeFileSync(join(office, f), src);
  }

  // the world: canon on main, a harm gate, a checker suite
  const seed = join(root, "world-seed");
  mkdirSync(join(seed, "tools"), { recursive: true });
  mkdirSync(join(seed, "WORLD", "marks", "alpha", "old"), { recursive: true });
  writeFileSync(join(seed, "WORLD", "marks", "alpha", "old", "mark.md"), "---\nkind: sited\nby: alpha\n---\n\nold\n");
  if (registryN != null) writeFileSync(join(seed, "WORLD", "households.json"), JSON.stringify({ alpha: ["alpha"], n: String(registryN) }) + "\n");
  // The gate records the acts it was handed, so a test reads what the printout declared.
  const gateArgs = `import { appendFileSync, readFileSync } from "node:fs";\nconst i = process.argv.indexOf("--sweep");\nif (process.env.STUB_LOG) appendFileSync(process.env.STUB_LOG, "harm-gate " + process.argv.slice(2).join(" ") + " ACTS " + readFileSync(process.argv[i + 1], "utf8").replace(/\\s+/g, "") + "\\n");\n`
    + (raceMain ? racer(join(root, "world.git"), join(root, "raced")) : "");
  // `harm: "crash"` is a gate that cannot gate (exit 2, no report); `harm: "absent"` is a world with no gate at all.
  if (harm !== "absent") writeFileSync(join(seed, "tools", "harm-gate.mjs"), gateArgs + (harm === "env"
    ? 'if (process.env.BOTTLE_HARM === "1") { process.stdout.write(JSON.stringify({ ok: false, checks: [{ name: "moved", ok: false, count: 1, rows: ["alpha/one: moved with no act"] }] }) + "\\n"); process.exit(1); }\nprocess.stdout.write(JSON.stringify({ ok: true, checks: [] }) + "\\n");\n'
    : harm === "crash"
    ? 'console.error("harm-gate: could not gate — no WORLD/world-state.json — the fold did not run"); process.exit(2);\n'
    : harm
    ? 'process.stdout.write(JSON.stringify({ ok: false, checks: [{ name: "moved", ok: false, count: 1, rows: ["alpha/one: moved with no act"] }] }) + "\\n"); process.exit(1);\n'
    : 'process.stdout.write(JSON.stringify({ ok: true, checks: [] }) + "\\n");\n'));
  const reds = suiteReds ?? ["not ok 1 - a fixture red"];
  writeFileSync(join(seed, "package.json"), JSON.stringify({ name: "world-fixture", scripts: {
    "test:candle": suiteRed ? `node -e "${reds.map((r) => `console.log('${r}');`).join("")} process.exit(1)"` : "node -e \"\"",
  } }));
  execFileSync("git", ["init", "-q", "-b", "main", seed], { stdio: "ignore" });
  g(seed, "add", "-A");
  g(seed, "commit", "-qm", "canon");
  const origin = join(root, "world.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], { stdio: "ignore" });
  g(seed, "push", "-q", origin, "main");
  const pushes = join(root, "pushes");
  writeFileSync(join(origin, "hooks", "post-receive"), `#!/bin/sh\ncat >> "${pushes.replace(/\\/g, "/")}"\n`, { mode: 0o755 });
  // The office's world clone is only where the crossing reads origin's URL.
  const worldClone = join(root, "world-clone");
  execFileSync("git", ["clone", "-q", origin, worldClone], { stdio: "ignore" });

  // the town: a fetchable origin; the registry stubs do not read it
  const townSeed = join(root, "town-seed");
  mkdirSync(townSeed, { recursive: true });
  writeFileSync(join(townSeed, "README.md"), "town\n");
  execFileSync("git", ["init", "-q", "-b", "main", townSeed], { stdio: "ignore" });
  g(townSeed, "add", "-A");
  g(townSeed, "commit", "-qm", "town");
  const townOrigin = join(root, "town.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", townOrigin], { stdio: "ignore" });
  g(townSeed, "push", "-q", townOrigin, "main");
  const townClone = join(root, "town");
  execFileSync("git", ["clone", "-q", townOrigin, townClone], { stdio: "ignore" });

  return { root, office, origin, worldClone, townClone, pushes };
}

/** Every ref on the bare origin, tags included: what "nothing left the run" is measured on. */
export const originRefs = (origin) => g(origin, "for-each-ref", "--format=%(refname) %(objectname)");

export function cross(b, env = {}) {
  const clone = join(b.root, `clone-${++seq}`);
  const files = {
    stubLog: join(b.root, `stubs-${seq}.log`),
    storeWrites: join(b.root, `store-writes-${seq}.log`),
    escalations: join(b.root, `escalations-${seq}.log`),
    report: join(b.root, "harbor", `receipt-${seq}.json`),
  };
  const before = originRefs(b.origin);
  const res = spawnSync("sh", [SCRIPT], {
    encoding: "utf8",
    env: {
      ...process.env,
      ...GIT_ENV,
      OFFICE_ROOT: b.office,
      TOWN_CLONE: b.townClone,
      WORLD_CLONE: b.worldClone,
      SETTLEMENT_CLONE: env.SETTLEMENT_CLONE ?? clone,
      SETTLEMENT_REPORT: files.report,
      STATE_LOG_SOURCE: "store",
      // As on the box: /etc/postmark-office.env carries TOWN_PUSH=1, which
      // makes the photograph's penCommit a push unless the crossing says not.
      TOWN_PUSH: "1",
      // The printout's pen, as /etc/postmark-world2-clearing.env carries it. The stub never connects.
      WORLD2_CLEARING_URL: "postgres://nobody@127.0.0.1:1/world2_rehearsal",
      // One attempt: the retry is settlement-retry.test.mjs's.
      SETTLEMENT_ATTEMPT: "1",
      STUB_LOG: files.stubLog,
      STORE_WRITES: files.storeWrites,
      ESCALATIONS: files.escalations,
      ...env,
    },
  });
  const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
  let receipt = null;
  try { receipt = JSON.parse(read(files.report)); } catch { /* none */ }
  return {
    res, receipt, clone: env.SETTLEMENT_CLONE ?? clone, files, before, after: originRefs(b.origin),
    stubs: (read(files.stubLog) ?? "").split("\n").filter(Boolean),
    storeWrites: read(files.storeWrites),
    escalations: read(files.escalations),
    history: read(files.report.replace(/\.json$/, "-history.jsonl")),
  };
}
