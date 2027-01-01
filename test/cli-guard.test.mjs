// The CLI-guard falsifier — every module with a CLI tail, both faces.
//
// THE CLASS (2026-09-08, found twice in one night, in two lanes). A tool module
// with a CLI tail runs that tail at IMPORT unless guarded; a process.exit() in
// the tail kills the importer, and the whole importing test file vanishes as one
// failing unit ("tests 1, pass 0, fail 1") instead of one red assertion. The
// guard most tools carried — `pathToFileURL(process.argv[1]).href ===
// import.meta.url` — is FALSE when the entry path reaches the file through a
// Windows junction (the ESM loader realpaths the entry; argv[1] is not), so the
// tool exits 0 having done nothing (HQ memory `junctions-defeat-main-guards`,
// 2026-09-05: 33 fixture reds). The office's sound idioms are the basename
// compare (src/world-drain.mjs) and the realpath compare
// (world2/tools/await-clearing.mjs); this lane converted every fragile guard to
// the latter. (The realpath exemplar was world2/tools/dispatcher.mjs until the
// subscription was parked on 2026-09-10 — the idiom outlived the file that
// taught it, and every citation in this repo was repointed with it.)
//
// FACE ONE — the import is inert. For every tool, a small importer
// (test/helpers/cli-guard-importer.mjs) is spawned as the ENTRY and imports the
// tool; it is spawned twice, at its plain path and through a junction so that
// process.argv[1] carries the exact shape the old guards failed on. The proof
// that nothing ran is that stdout is the importer's sentinel line and nothing
// else, and the exit is 0. The import happens in a CHILD so that a regression
// is one legible red here rather than this file vanishing — the shape of the
// vanish is recorded in the lane report, not reproduced by design.
//
// FACE TWO — isMain fires when the tool IS the entry. A guard that is never
// true is a tool that does nothing and exits 0. Each tool is spawned as the
// entry, again plain and through a junction, with the cheapest arguments that
// make its tail speak (a --help, a usage refusal, a missing-file refusal) and
// the test asserts the tail's own words and exit code. Nothing here reaches a
// network, a database, or a file outside a temp dir: every proof stops at the
// tool's first refusal. The junction arm is the one that matters (the atlas
// lane's reviewer, 2026-09-08): by its real path the old guard passes every
// check, and only through a junction does it fall silent — "produced no output
// and exited 0" is the named red, and a grep for the idiom cannot see it.
//
// THE ROSTER IS LIVE. The manifest below is checked against a scan of src/,
// tools/, world2/ and deploy/ for anything carrying an entry guard; a new
// guarded tool that is not listed here fails the roster test, and a listed
// tool that has lost its guard fails it too. The denominator is read from the
// tree, never assumed.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, rmSync, rmdirSync, realpathSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const IMPORTER = "test/helpers/cli-guard-importer.mjs";

// Paths that do not exist at all — the refusals below are all "no X at <path>",
// never a write; the child's cwd is the scratch dir so a tool that did write a
// default file would write it there, and the after() sweeps it.
const SCRATCH = tempDir("cli-guard-");
const NOWHERE = join(SCRATCH, "does-not-exist");
const NOWHERE_DB = join(SCRATCH, "does-not-exist.db");
const NOWHERE_OUT = join(SCRATCH, "out.json");

// The junction — a real `mklink /J` on Windows (the shape the 2026-09-05 reds
// arrived through), a directory symlink elsewhere; both are paths the ESM
// loader realpaths away, which is exactly the mismatch under test. Torn down
// with `rmdir` (the link only) — NEVER a recursive delete, which through a
// junction is a delete of the office itself — and the office's tracked files
// are read before and after so the teardown is proven, not assumed.
//
// TRACKED FILES, NOT A FILE COUNT (POS-490). This file used to count every file
// under the office, and the count moved for reasons that were not this file's:
// the suite runs files side by side, and a spawned office in another file writes
// telemetry/loop-lag-*.json into the same tree while this one counts (CI run
// 38092902239: 25097 !== 25094). Git's index is the instrument that does not move
// under a neighbour: a delete through the junction removes tracked files, and a
// tool writing over the tree changes them. An untracked file appearing is not
// judged here, because a neighbour's telemetry is exactly that.
const git = (...args) => spawnSync("git", ["-C", ROOT, ...args], { encoding: "utf8" });
const TRACKED = git("ls-files", "-z").stdout.split("\0").filter(Boolean);
assert.ok(TRACKED.length > 0, "the office must be a git checkout with tracked files, or the teardown proof below proves nothing");
const changedTracked = () => git("status", "--porcelain", "--untracked-files=no").stdout;
const CHANGED_BEFORE = changedTracked();
const LINK_DIR = tempDir("cli-guard-link-");
const LINK = join(LINK_DIR, "office");
if (process.platform === "win32") {
  const mk = spawnSync("cmd", ["/c", "mklink", "/J", LINK, ROOT], { encoding: "utf8" });
  assert.equal(mk.status, 0, `mklink /J failed: ${mk.stdout}${mk.stderr}`);
} else {
  symlinkSync(ROOT, LINK);
}
assert.equal(realpathSync(LINK), ROOT, "the junction must resolve to the office root");

test.after(() => {
  if (process.platform === "win32") {
    const rm = spawnSync("cmd", ["/c", "rmdir", LINK], { encoding: "utf8" });
    assert.equal(rm.status, 0, `rmdir of the junction failed: ${rm.stdout}${rm.stderr}`);
  } else {
    unlinkSync(LINK);
  }
  rmdirSync(LINK_DIR); // non-recursive on purpose: loud if the link were somehow still inside
  rmSync(SCRATCH, { recursive: true, force: true }); // the tools' cwd and refusal paths — holds no link
  const gone = TRACKED.filter((f) => !existsSync(join(ROOT, f)));
  assert.deepEqual(gone.slice(0, 5), [], `${gone.length} tracked file(s) vanished across the run — the teardown reached through the junction`);
  assert.equal(changedTracked(), CHANGED_BEFORE, "a tracked file changed across the run — a tool wrote into the tree");
});

// ── the roster ───────────────────────────────────────────────────────────────
// file → how to make the tail speak without touching anything real.
//   args:   argv after the script
//   env:    overrides (undefined = delete the key from the child's env)
//   code:   expected exit code
//   needle: a substring the tail's own words must contain (stdout+stderr)
const NO_PG = { WORLD2_PG_URL: undefined, WORLD2_PG: undefined, WORLD2_CLEARING_URL: undefined, WORLD2_OFFICE_URL: undefined, PGDATABASE: undefined, PGUSER: undefined };
const ROSTER = {
  // src/
  "src/dynamic-store.mjs": { args: [], env: { WORLD_DYNAMIC_DB: NOWHERE_DB }, code: 0, needle: '"present": false' },
  "src/town-tool.mjs": { args: [], code: 2, needle: "usage: town-tool.mjs run <name> --clone <town clone>" }, // POS-994: the shell's door to a pinned town module
  "src/stamp-verify-pinned.mjs": { args: [], code: 2, needle: "usage: stamp-verify-pinned.mjs --pinned" }, // POS-994: the pinned verifier, with the pinned key
  "src/pot-stake-exec.mjs": { args: ["{}"], env: { STAMP_KEY: NOWHERE, TOWN_CLONE: NOWHERE }, code: 0, needle: "not-yet-open" },
  // POS-1305: the one change a staying pot stake may take, the stake exec's twin — no key, so it answers not-yet-open and touches nothing
  "src/pot-keep-exec.mjs": { args: ["{}"], env: { STAMP_KEY: NOWHERE, TOWN_CLONE: NOWHERE }, code: 0, needle: "not-yet-open" },
  "src/parcel-room-exec.mjs": { args: ["{}"], env: { STAMP_KEY: NOWHERE, TOWN_CLONE: NOWHERE }, code: 0, needle: "not-yet-open" },
  // POS-1035: the hosting stake's executor tail (event-sparks.mjs § execMain) — no key, so it answers not-yet-open and touches nothing
  "src/event-sparks.mjs": { args: ["{}"], env: { STAMP_KEY: NOWHERE, TOWN_CLONE: NOWHERE }, code: 0, needle: "not-yet-open" },
  "src/store-writedown.mjs": { args: [], env: NO_PG, code: 2, needle: "--input <fold-input.json> is required" },
  "src/world-drain.mjs": { args: ["--at", "not-a-date"], code: 2, needle: "unparseable --at" },
  // world.db is retired (POS-270 lane W 3b): the world tails read the store's
  // snapshot, so with no store reachable each one says it has no world graph.
  "src/world-lints.mjs": { args: [], env: NO_PG, code: 1, needle: "no world graph" },
  "src/world-serve.mjs": { args: [], env: { WORLD_CLONE: NOWHERE }, code: 0, needle: "{" },
  // Not a CLI: it reads process.argv[1] only to NAME the process in its boot
  // line. Run bare with no store, that line is the whole tail (lane W 3b).
  "src/world-graph-snapshot.mjs": { args: [], env: { ...NO_PG, WORLD_GRAPH_PG_URL: undefined, NODE_TEST_CONTEXT: undefined }, code: 0, needle: "world-graph-snapshot.mjs stands on its floor" },
  // Was KNOWN RED ON ANY HYDRATED TREE: the tail read `OFFICE_ROOT/world.db`
  // whatever the env said, so it exited 0 wherever one had ever been hydrated.
  // It reads the store's snapshot now (lane W 3b), and NO_PG is a control that
  // is real: with no store, it exits 1 and says why, on every tree.
  "src/world-store.mjs": { args: [], env: NO_PG, code: 1, needle: "no world graph" },
  // tools/
  "tools/backfill-home-shelf.mjs": { args: ["--manifest", NOWHERE], code: 2, needle: "no manifest at" },
  // STAR-102: the release train's ship gate reads GitHub; bare, with no repo or token, it says its usage and asks nothing
  "tools/release-train-gate.mjs": { args: [], env: { GITHUB_REPOSITORY: undefined, GH_TOKEN: undefined }, code: 2, needle: "usage: GITHUB_REPOSITORY" },
  // POS-606: the town signpost's one amend; bare, it asks for --dry-run or --apply and loads nothing of the office
  "tools/town-signpost-amend.mjs": { args: [], env: {}, code: 2, needle: "pass exactly one of --dry-run or --apply" },
  // POS-219: refuses with neither --dry-run nor --apply before it imports a door or reads anything
  "tools/home-picture-carry.mjs": { args: [], code: 2, needle: "pass exactly one of --dry-run or --apply" },
  "tools/avatar-carry.mjs": { args: [], code: 2, needle: "pass exactly one of --dry-run or --apply" },
  "tools/seed-sheets.mjs": { args: [], code: 2, needle: "pass exactly one of --dry-run or --apply" },
  "tools/media-thumbnails-backfill.mjs": { args: ["--from-record", NOWHERE], code: 2, needle: "no record at" },
  // POS-737: an unknown flag is a usage refusal before the paper or the store is opened
  "tools/media-sweep.mjs": { args: ["--nowhere"], code: 2, needle: "media-sweep: unknown --nowhere" },
  // POS-737: no --url is a usage refusal before the paper is opened
  "tools/cover-word.mjs": { args: [], code: 2, needle: "cover-word: usage: node tools/cover-word.mjs --act <n>" },
  "tools/media-takedown.mjs": { args: [], code: 2, needle: "media-takedown: which file? --url" },
  // POS-722: with no telemetry dir it refuses by name before reading anything
  "tools/mcp-usage.mjs": { args: ["--since", "2026-10-20", "--dir", NOWHERE], code: 2, needle: "no telemetry at" },
  // POS-904: bare, with no credential in reach, it refuses for want of --state before it reads a clone or sends anything
  "tools/bluesky-publish.mjs": { args: [], env: { BSKY_IDENTIFIER: undefined, BSKY_APP_PASSWORD: undefined }, code: 2, needle: "--state <dir> is required" },
  "tools/bluesky-pds-proof.mjs": { args: [], env: { BSKY_IDENTIFIER: undefined, BSKY_APP_PASSWORD: undefined }, code: 2, needle: "usage: bluesky-pds-proof.mjs" },
  // POS-428 (#403): with no telemetry clone it refuses by name before any capture or network read.
  "tools/traffic-snapshot.mjs": { args: [], env: { TELEMETRY_REPO: NOWHERE }, code: 1, needle: "no clone at" },
  "tools/box-rollcall.mjs": { args: ["--manifest", NOWHERE], code: 2, needle: "the roll-call itself could not run" },
  // POS-216: refuses on a missing town clone before reading or writing anything
  "tools/ops-activity.mjs": { args: ["--town", NOWHERE], env: NO_PG, code: 2, needle: "no town clone at" },
  // POS-282: refuses a by-hand file that is not JSON before any channel is read
  // or anything written; offline and pointed at scratch in case it ever does not
  "tools/ops-awareness.mjs": { args: ["--by-hand", join(ROOT, "tools", "ops-awareness.mjs")], env: { AWARENESS_OFFLINE: "1", OPS_ROOT: NOWHERE }, code: 2, needle: "is not JSON" },
  "tools/capture-doorstep-golden.mjs": { args: [], code: 0, needle: "{" },
  "tools/capture-household-golden.mjs": { args: [], code: 0, needle: "{" },
  "tools/convert-idea-marks.mjs": { args: [], env: { OFFICE_KEEP: undefined, INVOCATION_ID: undefined }, code: 1, needle: "--town <town-clone> is required" }, // POS-854: bare, it asks for the town clone and reads nothing
  "tools/crossing-replay-check.mjs": { args: ["--db", NOWHERE_DB, "--world", NOWHERE], code: 2, needle: "GATE REFUSED" },
  "tools/crossing-save.mjs": { args: ["--world", NOWHERE], code: 1, needle: "GATE REFUSED world-clone" },
  "tools/funding-report.mjs": { args: ["--clone", NOWHERE, "--out", NOWHERE_OUT], code: 0, needle: "" },
  "tools/month-close.mjs": { args: [], code: 2, needle: "usage: month-close.mjs plan --month YYYY-MM" }, // POS-851: the manual monthly close; no verb is a usage refusal before it reads anything
  "tools/harbor-watch.mjs": { args: [], code: 2, needle: "usage: harbor-watch.mjs" },
  // POS-576: Wright's read of invited households. A bad --since refuses before
  // any store is asked; NO_PG on top, so a regression that reached for a
  // connection fails on it.
  // POS-770: the arrivals read. A bad --days refuses before any log or store is read.
  "tools/arrivals.mjs": { args: ["--days", "0"], env: NO_PG, code: 2, needle: "--days takes a whole number of days" },
  "tools/invites.mjs": { args: ["--since", "not-a-date"], env: NO_PG, code: 2, needle: "--since takes an ISO instant" },
  "tools/hydrate-equivalence.mjs": { args: ["--a", NOWHERE, "--b", `${NOWHERE}-b`], code: 2, needle: "not a world checkout:" },
  "tools/ledger-freeze.mjs": { args: ["--at", "not-a-date"], code: 2, needle: "unparseable --at" },
  // POS-178. A safe entry proof for a tool that WRITES THE WHITE PAGES: a clone
  // that is not a town checkout, so it refuses before it reads a berth, plans a
  // settlement or reaches the pen. --apply is not passed and could not write
  // anyway; the dry run is the default and the refusal comes first.
  // POS-187's two. Both refuse on USAGE with no flag, which is before either
  // reads the town clone, opens a Postgres connection or writes anything — the
  // same "stops at the tool's first refusal" shape as the rest of this roster.
  // NO_PG on top of that, so a regression that reached for a connection fails
  // on the connection rather than quietly finding one.
  // POS-159's third, on the same shape and for the same reason it matters
  // MORE here than anywhere: a backfill whose entry guard is defeated by a
  // junction exits 0 having read no roll and written no row, which is
  // indistinguishable from the correct answer on today's town (0 planned).
  "tools/registry-backfill.mjs": { args: [], env: NO_PG, code: 1, needle: "pass exactly one of --dry-run or --apply" },
  "tools/registry-drain.mjs": { args: [], env: NO_PG, code: 1, needle: "pass exactly one of --check, --apply or --ingest-missing" },
  "tools/standing-drain.mjs": { args: [], env: NO_PG, code: 2, needle: "pass exactly one of --check or --apply" },
  "world2/tools/crossing-receipt.mjs": { args: [], env: NO_PG, code: 2, needle: "--receipt <settlement-auto.json> is required" },
  "tools/gangway-drain.mjs": { args: [], env: NO_PG, code: 2, needle: "pass exactly one of --check or --apply" },
  "tools/registry-seed.mjs": { args: [], env: NO_PG, code: 1, needle: "pass exactly one of --dry-run or --apply" },
  // POS-193 (fix-forward, 2026-09-23): the baseline tool refuses at its first gate
  // when the named tip cannot be resolved — before any gh call and before the
  // suite runs. #170 merged on the new test file alone and the roster went red.
  // The bug stage pass (Posts phase 2): no --town, so it refuses before it
  // imports the town engine, reads the store, spawns a mint or touches a key.
  "tools/bug-stage-plan.mjs": { args: [], env: NO_PG, code: 1, needle: "--town <town-clone> is required" },
  "tools/post-award-plan.mjs": { args: [], env: { ...NO_PG, OFFICE_KEEP: undefined, INVOCATION_ID: undefined }, code: 1, needle: "--town <town-clone> is required" },
  "tools/quest-pay-plan.mjs": { args: [], env: { ...NO_PG, OFFICE_KEEP: undefined, INVOCATION_ID: undefined }, code: 1, needle: "--town <town-clone> is required" },
  // The offline agent view (Posts phase 2): no --out, so it refuses before it
  // drives any door or writes a page.
  "tools/agent-view.mjs": { args: [], env: NO_PG, code: 2, needle: "--out <file.html> is required" },
  // The ballots (POS-349): the office's ballot pass refuses with no --key before
  // it reads a letter, the store or a key; the backfill with no --town before
  // it imports the town engine or reads the store.
  "tools/ballot-pass-run.mjs": { args: [], env: NO_PG, code: 1, needle: "usage: ballot-pass-run.mjs --key FILE" },
  "tools/ballots-backfill.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: ballots-backfill.mjs --town <clone>" },
  "tools/settle-anchored-berths.mjs": { args: ["--clone", NOWHERE], code: 1, needle: "not a town checkout" },
  "tools/owners.mjs": { args: [], code: 2, needle: "owners: REPO, PR and HEAD_SHA are required" }, // bare, it refuses before any read
  "tools/world-ship.mjs": { args: [], code: 2, needle: "usage: node tools/world-ship.mjs --world" }, // bare, it refuses before it asks GitHub
  "deploy/world-bring-back.mjs": { args: [], code: 2, needle: "usage: node deploy/world-bring-back.mjs --world" }, // bare, it refuses before it reads a clone
  "tools/ship-guard.mjs": { args: [], code: 2, needle: "usage: node tools/ship-guard.mjs" },
  // POS-740: the hand set-down refuses with no --handle before it reads the world or the store.
  "tools/set-down-ashore.mjs": { args: [], code: 2, needle: "usage: node tools/set-down-ashore.mjs --handle" },
  // POS-341: the owed-tolerant verify refuses a directory with no town verifier before it runs anything.
  "tools/stamp-verify-owed.mjs": { args: [], code: 2, needle: "stamp-verify-owed: no town at" },
  // POS-1166: the operator's read-only dry pass refuses a missing --town before it reads or clones anything.
  "tools/keep-dry-pass.mjs": { args: [], code: 2, needle: "usage: node tools/keep-dry-pass.mjs --town" },
  "tools/town-pins.mjs": { args: [], code: 2, needle: "usage: town-pins.mjs --write" }, // POS-994: writes or checks the office's pins
  "tools/world-pins.mjs": { args: [], code: 2, needle: "usage: world-pins.mjs --write" }, // POS-1078: writes or checks the office's World pins
  "tools/site-sentinel.mjs": { args: ["--now", "not-a-date", "--dry-run", "--state", NOWHERE_OUT, "--out", NOWHERE_OUT], env: { SENTINEL_DISCORD_WEBHOOK: undefined }, code: 1, needle: "site-sentinel" },
  // The PayPal rail (POS-183 part 2): no PAYPAL_ENV, so it refuses before it reads
  // a credential, a clone, PayPal or the ledger.
  "tools/paypal-watch.mjs": { args: [], env: { ...NO_PG, PAYPAL_ENV: undefined, PAYPAL_CLIENT_ID: undefined, PAYPAL_SECRET: undefined }, code: 1, needle: "PAYPAL_ENV must be live or sandbox" },
  "tools/stripe-watch.mjs": { args: ["--clone", NOWHERE], code: 1, needle: "no town clone with the funding seam" },
  // POS-988: the sandboxed seal's client refuses with no --clone before it reads a file or a socket.
  "tools/town-seal-sandbox.mjs": { args: [], code: 2, needle: "usage: town-seal-sandbox.mjs --clone" },
  // POS-994: the sandboxed town tools' client refuses with no tool or no --clone before it reads a file or a socket.
  "tools/town-tool-sandbox.mjs": { args: [], code: 2, needle: "usage: town-tool-sandbox.mjs <ferry|verify|quests> --clone" },
  // POS-1462: the settlement shadow's CLI refuses with no verb before it reads a verdict, a slot or a store.
  "tools/settlement-shadow.mjs": { args: [], code: 2, needle: "usage: settlement-shadow.mjs accept --verdict" },
  // POS-1309: the supported landing for a town verb's ledger lines refuses with no clone and message before it reads a ledger or a store.
  "tools/stamp-land.mjs": { args: [], code: 2, needle: "usage: stamp-land.mjs --clone" },
  // POS-1320: the crossing's snapshot cutter refuses with no --clone, --commit or --dest before it reads a clone or writes anything.
  "tools/ferry-snapshot.mjs": { args: [], code: 2, needle: "usage: ferry-snapshot.mjs --clone" },
  "tools/train-week-check.mjs": { args: [], code: 2, needle: "usage: node tools/train-week-check.mjs" },
  "tools/town-closing-words.mjs": { args: [], code: 2, needle: "usage: node tools/town-closing-words.mjs" }, // POS-1412: the PR check; bare, it refuses before reading git
  "tools/usdc-watch.mjs": { args: ["--clone", NOWHERE], code: 1, needle: "no town clone with the funding seam" },
  "tools/vessel-parity.mjs": { args: ["--world", NOWHERE], env: NO_PG, code: 9, needle: "vessel-parity tripped" },
  "tools/world-gexf.mjs": { args: ["--out", NOWHERE_OUT], env: NO_PG, code: 1, needle: "no world graph" },
  // deploy/
  "deploy/publish-windows.mjs": { args: [], code: 2, needle: "usage: node deploy/publish-windows.mjs" },
  // POS-1035: the keep tick's event-sparks pass — no arguments, so it answers its usage and touches nothing
  "deploy/event-sparks-pass.mjs": { args: [], code: 2, needle: "usage: node deploy/event-sparks-pass.mjs" },
  "deploy/durable-rooms-pass.mjs": { args: [], code: 2, needle: "usage: node deploy/durable-rooms-pass.mjs" },
  // STAR-237: the keep tick's Hearth joins and queued entry pay — no arguments, so it answers its usage and touches nothing
  "deploy/hearth-joins.mjs": { args: [], code: 2, needle: "usage: node deploy/hearth-joins.mjs" },
  "deploy/settlement-escalate.mjs": { args: ["--dry-run", "--credentials", NOWHERE], code: 0, needle: "" },
  // POS-1732: the candle's Actions reader; with no --repo/--sha it answers its usage before any request
  "deploy/settlement-candle-remote.mjs": { args: [], code: 2, needle: "usage: settlement-candle-remote.mjs --repo" },
  // POS-1412: the live line; with no --repo/--to it refuses before reading a credential or the network
  "deploy/live-line.mjs": { args: [], code: 2, needle: "usage: node deploy/live-line.mjs" },
  // --recurring answers with an exit code and no words, by design (settlement-auto.sh reads it
  // as a POSIX `if`); exit 1 against a never-true guard's 0 is the whole proof here.
  "deploy/settlement-history.mjs": { args: ["--recurring", "3", "--history", NOWHERE], code: 1, needle: "", silent: true },
  // A safe entry proof for a tool that SIGNS: no --town, so it refuses before it
  // reads a plan, spawns a mint or touches a key. The needle is that refusal.
  "deploy/registry-file.mjs": { args: [], code: 2, needle: "usage: registry-file.mjs <path>" },
  "deploy/keep-history.mjs": { args: [], code: 2, needle: "usage: keep-history.mjs write" },
  // CORE-165: UAT's migration plan; no --db or --release, so it refuses on usage before it runs sudo or psql.
  "deploy/uat/migrate-plan.mjs": { args: [], code: 2, needle: "usage: migrate-plan.mjs --db" },
  // POS-1330: the UAT detach's backend. Off the UAT box (no marker) its host fence refuses before it reads or connects anything.
  "tools/uat-detach-household.mjs": { args: [], env: { ...NO_PG, PGHOST: undefined, PGPORT: undefined }, code: 2, needle: "REFUSED before anything was read" },
  "deploy/welcome-pass.mjs": { args: [], code: 1, needle: "--town <town-clone> is required" },
  "deploy/invite-pass.mjs": { args: [], code: 1, needle: "--town <town-clone> is required" },
  "deploy/settle-pass.mjs": { args: [], code: 1, needle: "--town <town-clone> is required" },
  "tools/rekey-household.mjs": { args: [], code: 1, needle: "--from <slug> --to <slug> --name" },
  // POS-788: no --handle or --to, so it refuses on usage before it reads the store, a key or a clone.
  "tools/move-resident.mjs": { args: [], code: 2, needle: "--handle <handle> --to <household> are required" },
  // POS-1908: no --from or --to, so it refuses on usage before it reads the store, a key or a clone.
  "tools/rename-resident.mjs": { args: [], code: 2, needle: "--from <old> --to <new> are required" },
  "tools/move-housemate.mjs": { args: [], code: 2, needle: "--handle <handle> --from <household> --to <household> are required" },
  // POS-1259: bare, it asks for --dry-run or --apply before it reads the store, the clone or GitHub
  "tools/bind-household-account.mjs": { args: [], code: 2, needle: "pass exactly one of --dry-run or --apply" },
  // POS-1829: bare, the same, before it reads the store, the clone or GitHub
  "tools/admit-hand-join.mjs": { args: [], code: 2, needle: "pass exactly one of --dry-run or --apply" },
  "tools/repair-dreaming-household.mjs": { args: ["--bogus"], code: 2, needle: "no arguments but --dry-run" },
  // --help: the usage line, before any clone, key or Postgres (a bare run builds the whole sandbox).
  "tools/stamp-sandbox.mjs": { args: ["--help"], code: 0, needle: "usage: node tools/stamp-sandbox.mjs" },
  // POS-354: --help only; any other run reads the dev office's env files and dials its store.
  "tools/dev-rehearsal.mjs": { args: ["--help"], code: 0, needle: "usage: node tools/dev-rehearsal.mjs" },
  // POS-354: no --town or --key, so it refuses on usage before it reads a key or a clone.
  "tools/dev-ledger-resign.mjs": { args: [], code: 2, needle: "usage: node tools/dev-ledger-resign.mjs" },
  // POS-560: --help only; `up` builds a seed and starts an office, every other command reads the sandbox's folder.
  "tools/sandbox.mjs": { args: ["--help"], code: 0, needle: "usage: node tools/sandbox.mjs" },
  // world2/tools/
  // No --world-repo: stops on usage before any git read or Postgres connect (POS-212).
  "world2/tools/adopt-solo.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: adopt-solo.mjs" },
  // The ashore backfill (POS-444): with no store named it refuses before it opens anything.
  "world2/tools/ashore-backfill.mjs": { args: [], env: NO_PG, code: 2, needle: "no --pg-url, no PG* environment, and no WORLD2_PG_URL" },
  "world2/tools/await-clearing.mjs": { args: [], env: NO_PG, code: 2, needle: "--since <iso8601> is required" },
  // No --sqlite: stops on usage before any sqlite open or Postgres connect (POS-154).
  "world2/tools/backfill-departures.mjs": { args: [], env: NO_PG, code: 2, needle: "--sqlite <dynamic.db> is required" },
  "world2/tools/backfill-register.mjs": { args: [], env: NO_PG, code: 2, needle: "--class must be one of" },
  "world2/tools/escrow-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: escrow-ingest.mjs --town-repo <checkout>" },
  "world2/tools/falsifier-conversations-equality.mjs": { args: [], env: NO_PG, code: 2, needle: "--voices-log <path> is required" },
  // Read only, and refuses without --dry before any connect (POS-457).
  "world2/tools/household-key-census.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: household-key-census.mjs --dry" },
  "world2/tools/fold-input-cli.mjs": { args: [], env: NO_PG, code: 2, needle: "--world-sha <sha> is required" },
  "world2/tools/falsifier-pen-flip.mjs": { args: ["--help"], env: NO_PG, code: 0, needle: "usage" },
  "world2/tools/falsifier-projection-equality.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: falsifier-projection-equality.mjs" },
  "world2/tools/falsifier-review-closure.mjs": { args: [], env: NO_PG, code: 2, needle: "WORLD2_PG_URL missing" },
  // Behind its entry guard since 2026-10-05 (POS-406): no --world-repo stops on
  // usage before any git read or Postgres connect.
  "world2/tools/falsifier-standing-equality.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: falsifier-standing-equality.mjs" },
  // Read only (POS-404): no WORLD2_PG_URL stops before any Postgres connect.
  "world2/tools/stranded-claims.mjs": { args: [], env: NO_PG, code: 2, needle: "WORLD2_PG_URL missing" },
  // No --base: stops on usage before any HTTP (POS-142).
  "world2/tools/falsifier-twins-equality.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: falsifier-twins-equality.mjs" },
  // Behind its entry guard since 2026-10-01 (POS-142 S3): no --world-repo stops
  // on usage before any env rewrite, import of the pens, or Postgres connect.
  "world2/tools/falsifier-guard-equality.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: falsifier-guard-equality.mjs" },
  // The guard's G5 alone, read-only: no --world-repo stops on usage first.
  "world2/tools/falsifier-guard-g5.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: falsifier-guard-g5.mjs" },
  // No --world-repo: stops on usage before any git read or Postgres connect (POS-142 S3 item 3).
  "world2/tools/prod-flip-falsifiers.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: prod-flip-falsifiers.mjs" },
  "world2/tools/law-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: law-ingest.mjs" },
  "world2/tools/graph-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: graph-ingest.mjs" },
  "tools/arena-archive.mjs": { args: [], env: {}, code: 2, needle: "usage: arena-archive.mjs" },
  "world2/tools/ledger-backfill.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: WORLD2_PG_URL=" },
  "world2/tools/pointer-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: pointer-ingest.mjs --world-repo" },
  // No connection named: stops before any Postgres (POS-302).
  "world2/tools/position-snapshot.mjs": { args: [], env: NO_PG, code: 2, needle: "no --pg-url, no PG* environment, and no WORLD2_PG_URL" },
  "world2/tools/replay-ingest.mjs": { args: ["--help"], env: NO_PG, code: 0, needle: "usage: replay-ingest.mjs" },
  // No --tree: stops on usage before any git read or Postgres connect (POS-242).
  "world2/tools/rehearse.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: rehearse.mjs" },
  "world2/tools/return-past-takes.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: return-past-takes.mjs" },
  // The calendar's rebuild (POS-207): no --dry-run, so it refuses before it
  // opens any connection — it has no write mode at all.
  "world2/tools/events-rebuild.mjs": { args: [], env: NO_PG, code: 2, needle: "only --dry-run exists" },
  // The quests' one-time posting (POS-294): no --hand, so it refuses before it
  // reads the registry or opens any connection.
  "world2/tools/quests-post.mjs": { args: [], env: NO_PG, code: 2, needle: "--hand <wright|keemin> is required" },
  // The earpiece's deliverer (POS-209): bare, it is usage and opens nothing —
  // the timer passes --run, and even then W2_EARPIECE=1 gates every read.
  "world2/tools/earpiece-deliver.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: earpiece-deliver.mjs --run" },
  // No --world-repo: stops on usage before any git or Postgres (POS-142 Proposal B).
  "world2/tools/mark-carried-backfill.mjs": { args: [], env: NO_PG, code: 2, needle: "--world-repo <checkout> is required" },
  // No --world-repo: stops on usage before any git or Postgres (POS-612, 075).
  "world2/tools/amend-carried.mjs": { args: [], env: NO_PG, code: 2, needle: "--world-repo <checkout> is required" },
  "world2/tools/review-rule.mjs": { args: [], env: NO_PG, code: 2, needle: "review-rule.mjs: which claim?" },
  "world2/tools/spire-forward-reconcile.mjs": { args: [], env: NO_PG, code: 2, needle: "spire-forward-reconcile.mjs: pass --claim" },
  "world2/tools/roll-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: roll-ingest.mjs" },
  "world2/tools/seed-import.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: seed-import.mjs" },
  // No --world-repo: stops on usage before any git or Postgres (postmark#2897).
  "world2/tools/settlements-backfill.mjs": { args: [], env: NO_PG, code: 2, needle: "--world-repo <checkout> is required" },
  "world2/tools/snapshot-backfill.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: snapshot-backfill.mjs --world-repo <clone> --town-repo <clone>" },
  "world2/tools/snapshot-export.mjs": { args: ["--help"], env: NO_PG, code: 2, needle: "usage:" },
  "world2/tools/stamp-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: stamp-ingest.mjs" },
  // POS-341: the mint from the store. Each stops before any store or clone is read.
  "world2/tools/stamp-lines.mjs": { args: [], env: NO_PG, code: 2, needle: "say --sync or --verify" },
  "world2/tools/stamp-mint-parity.mjs": { args: ["--clone", NOWHERE], env: NO_PG, code: 2, needle: "no town clone with tools/stamp-mint.mjs" },
  "world2/tools/stamp-mint-run.mjs": { args: [], env: NO_PG, code: 1, needle: "say --append" },
  // POS-341 part 4: the quest snapshot on the store's key base. Stops on a clone that is not a town, before any store is read.
  "world2/tools/quest-snapshot-run.mjs": { args: ["--clone", NOWHERE], env: NO_PG, code: 1, needle: "no town clone with tools/quest-progress.mjs" },
  "world2/tools/town-index-ingest.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: town-index-ingest.mjs" },
  "world2/tools/replay-rooms.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: replay-rooms.mjs" },
  "world2/tools/state-log-rederive.mjs": { args: [], env: { ...NO_PG, WORLD2_PG_URL: "postgres://nobody@localhost/not_scratch" }, code: 2, needle: "REFUSED · WORLD2_PG_URL must name" },
  // POS-155 gave this tool a second door (`--window <N>`, a candle window) beside
  // the exact-crossing `--windows`, so its no-args sentence names both. The
  // needle moved with the sentence, which is this roster working: the CLI was
  // restructured, the guard went red, and the new words had to be chosen rather
  // than arrived at.
  "world2/tools/state-log-write.mjs": { args: [], env: NO_PG, code: 2, needle: "--world <checkout> is required, and one of --window" },
  // A safe entry proof for a tool that WRITES to the live world store: no flag,
  // so it stops on usage. The store is opened lazily precisely so this refusal
  // never reaches Postgres — NO_PG below would make a connection fail anyway,
  // but the tool must not have tried.
  "world2/tools/paperwork-import.mjs": { args: [], env: NO_PG, code: 2, needle: "--pg-url is required" },
  // POS-392's import: no mode, so it refuses before it reads a clone or dials the store.
  "world2/tools/notes-import.mjs": { args: [], env: NO_PG, code: 2, needle: "pass exactly one of --dry-run or --apply" },
  "world2/tools/window-reanchor.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: window-reanchor.mjs --dry-run | --apply" },
  "world2/tools/witness-settlement.mjs": { args: [], env: NO_PG, code: 2, needle: "witness-settlement: --receipt, --event and --town are required" },
  // POS-1025: the printout refuses a missing mode before it reads a seal or opens a store.
  "world2/tools/settlement-printout.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: settlement-printout.mjs print" },
  // POS-1025/d: the seal step refuses with no --through before it pays anything, reads a decision or opens a store.
  "world2/tools/settlement-seal.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: settlement-seal.mjs --through <window>" },
  // POS-1025: the cutover's one copy of the registry refuses with no --world-repo before it reads a file or a store.
  "world2/tools/publications-seed.mjs": { args: [], env: NO_PG, code: 2, needle: "usage: publications-seed.mjs --world-repo" },
};

// ── the scan: which files carry an entry guard at all ────────────────────────
const GUARD_RE = /process\.argv\[1\]/;
function* walk(dir) {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === "viewer" || e === "schema") continue;
    // POS-994: src/town-pins/ holds byte copies of the TOWN's modules, pinned; their
    // entry guards are the town's own, and the office runs them only through
    // src/town-tool.mjs (on this roster), never as an entry of its own.
    if (e === "town-pins" && dir.endsWith("src")) continue;
    // POS-1078: src/world-pins/ is the same for the WORLD's marks-fold and consent
    // (marks-fold's own CLI entry is the World's; the office imports the pinned
    // copy only through src/world-tool.mjs, never as an entry of its own).
    if (e === "world-pins" && dir.endsWith("src")) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(mjs|js|cjs)$/.test(e)) yield p;
  }
}
// Raw source, comments included: a comment that only mentions argv[1] is a rare
// false positive that fails loudly (and is fixed by rewording it); a comment
// stripper that misreads a `/*` inside a string silently drops a real guard,
// which is the worse failure and the one the first draft of this scan had.
const guarded = [];
for (const dir of ["src", "tools", "world2", "deploy"]) {
  for (const p of walk(join(ROOT, dir))) {
    if (GUARD_RE.test(readFileSync(p, "utf8"))) guarded.push(relative(ROOT, p).replace(/\\/g, "/"));
  }
}

test("cli-guard roster: every module carrying an entry guard is on the roster, and nothing on the roster has lost its guard", () => {
  const listed = Object.keys(ROSTER).sort();
  const found = guarded.sort();
  assert.deepEqual(found, listed,
    `roster drift — add the new tool with a safe entry proof, or a listed tool no longer reads process.argv[1]:\n` +
    `  guarded but unlisted: ${found.filter((f) => !listed.includes(f)).join(", ") || "—"}\n` +
    `  listed but unguarded: ${listed.filter((f) => !found.includes(f)).join(", ") || "—"}`);
});

test("cli-guard roster: no two roster tools share a basename (the basename idiom's one blind spot)", () => {
  const names = Object.keys(ROSTER).map((f) => f.split("/").pop());
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(dup, [], `basename collisions on the roster: ${dup.join(", ")}`);
});

// ── the spawns ───────────────────────────────────────────────────────────────
function childEnv(overrides = {}) {
  const env = { ...process.env };
  for (const [k, v] of Object.entries(overrides)) { if (v === undefined) delete env[k]; else env[k] = v; }
  return env;
}
function run(script, args, env, label) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: SCRATCH, env, encoding: "utf8", timeout: 90_000 });
  const detail = `\n  [${label}] ${script} ${args.join(" ")}\n  exit=${r.status} signal=${r.signal}${r.error ? ` error=${r.error.message}` : ""}\n  stdout: ${r.stdout.slice(0, 600)}\n  stderr: ${r.stderr.slice(0, 600)}`;
  assert.equal(r.error, undefined, `spawn failed / timed out${detail}`);
  return { ...r, detail };
}

for (const [file, proof] of Object.entries(ROSTER)) {
  test(`cli-guard: ${file}`, () => {
    const env = childEnv(proof.env);
    const shapes = [["plain", ROOT], ["junction", LINK]];

    // FACE ONE — inert on import, argv[1] plain and junction-shaped.
    for (const [shape, base] of shapes) {
      const r = run(join(base, IMPORTER), [join(base, file)], env, `import via ${shape}`);
      assert.equal(r.status, 0, `import of ${file} did not leave the importer alive (the tail fired)${r.detail}`);
      assert.match(r.stdout, /^IMPORT-INERT \d+ms\n$/, `stdout is not only the importer's sentinel — the tail wrote something${r.detail}`);
    }

    // FACE TWO — isMain fires when the tool is the entry, plain and through the junction.
    for (const [shape, base] of shapes) {
      const r = run(join(base, file), proof.args, env, `entry via ${shape}`);
      const said = r.stdout + r.stderr;
      assert.equal(r.status, proof.code, `exit code — a guard that is never true exits 0 with nothing said${r.detail}`);
      assert.ok(said.includes(proof.needle), `the tail's own words are missing (wanted ${JSON.stringify(proof.needle)})${r.detail}`);
      if (!proof.silent) assert.ok(said.trim().length > 0, `the tool said nothing at all — the guard did not fire${r.detail}`);
    }
  });
}
