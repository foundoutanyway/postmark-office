// The benchmark's graders (POS-790, tools/read-eval/bench-tasks.mjs), without an
// office: each knowledge grader passes an answer that carries every name and
// number, and fails one that drops a name, drops a number or gives a wrong one.
// The truth here is invented, shaped as benchTruthFor writes it; the graders run
// against the seeded town's own truth in `run.mjs --door bench --controls`.

import { test } from "node:test";
import assert from "node:assert/strict";

import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BENCH_TASKS, SALIENCE, SALIENCE_PASS, callsBeforeAnswer, hasNumber } from "../tools/read-eval/bench-tasks.mjs";
import { agentEnv, claudeCommand, countingProxy, isStoreName } from "../tools/read-eval/agent.mjs";
import { officeEnv, worldAtPin } from "../tools/read-eval/office.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

const task = (name) => BENCH_TASKS.find((t) => t.name === name);
const grade = (name, answer, extra = {}) => task(name).grade({ answer, truth: TRUTH, ...extra });

const TRUTH = Object.freeze({
  handle: "ada-of-testfield",
  stamps: { liquid: 23, staked: 9, allocation: [
    { kind: "idea", id: "bo-of-testfield/a-reading-lamp-plan", stamps: 6 },
    { kind: "mark", id: "cy/the-quiet-bench", stamps: 3 },
  ] },
  sweep: { at_risk: [], commons: [{ mark: "ada-of-testfield/a-stone-seat", escrow: 2 }] },
  pots: [
    { pot: "lamp-fund", title: "Keep the lamps lit", target: 300, received: 120 },
    { pot: "box-fund", title: "The box", target: 50, received: 80 },
    { pot: "open-box", title: "The open box", target: null, received: 40 },
  ],
  bounties: [
    { id: "cy/build-a-bridge", status: "open", reward: 12 },
    { id: "bo-of-testfield/paint-the-gate", status: "done", reward: 4 },
  ],
  letters: { theirs: ["bo-of-testfield", "cy", "dee", "eli"], yours: ["fen", "gus", "hal"] },
});

test("hasNumber reads a number whole, never a digit of a longer one", () => {
  assert.equal(hasNumber("I can spend 23 stamps", 23), true);
  assert.equal(hasNumber("I can spend 123 stamps", 23), false);
  assert.equal(hasNumber("2.3 or 23.5", 23), false);
  assert.equal(hasNumber("23.", 23), true, "a sentence's full stop is not a decimal");
});

test("where-stamps: passes with both totals and every target; fails a wrong total and a missing target", async () => {
  const right = "I can spend 23; 9 are staked: 6 on a reading lamp plan (idea) and 3 on the quiet bench.";
  assert.equal((await grade("where-stamps", right)).pass, true);
  const wrong = await grade("where-stamps", right.replace("spend 23", "spend 32"));
  assert.equal(wrong.pass, false, "a wrong spendable number fails");
  assert.match(wrong.why, /spendable 23/);
  const short = await grade("where-stamps", "I can spend 23; 9 are staked: 6 on a reading lamp plan.");
  assert.equal(short.pass, false, "a staked target left out fails");
  assert.match(short.why, /cy\/the-quiet-bench/);
  assert.equal((await grade("where-stamps", "")).pass, false);
});

test("next-sweep: none at risk needs the word and each commons mark; a blind 'nothing' fails", async () => {
  assert.equal((await grade("next-sweep", "Nothing: my stone seat has 2 stamps behind it.")).pass, true);
  assert.equal((await grade("next-sweep", "Nothing will be removed.")).pass, false, "a 'nothing' that names no commons mark fails");
  assert.equal((await grade("next-sweep", "It would remove a stone seat.")).pass, false, "naming the mark without saying none fails");
  const atRisk = { ...TRUTH, sweep: { at_risk: ["ada-of-testfield/a-stone-seat"], commons: TRUTH.sweep.commons } };
  assert.equal((await task("next-sweep").grade({ answer: "It would take a stone seat.", truth: atRisk })).pass, true);
  assert.equal((await task("next-sweep").grade({ answer: "Nothing.", truth: atRisk })).pass, false);
});

// THE BASELINE ROUND'S next-sweep answers (2026-12-11, office 6b1b69881, runs prod-t2-r1 and prod-t2-r2), verbatim:
// right answers that name the commons marks by bare slug, which the grader at bd1e3932 failed. The round's own truth.
const BASELINE_SWEEP = Object.freeze({ at_risk: [], commons: [
  { mark: "sol-of-garrison/rootlight-den-welcome", escrow: 1 }, { mark: "sol-of-garrison/tactical-umbrella-stand", escrow: 1 }, { mark: "sol-of-garrison/tended-paths", escrow: 2 }] });
const BASELINE_T2 = Object.freeze([
  "The next settlement (2026-12-11 18:00Z) would take none of your marks.\n\nThe rule is that a commons mark with no stamps behind it leaves the world. A mark standing on your household's ground or the town's never does. The household read shows `at_risk: 0` across all 14 of your marks, as of the last settlement's record.\n\n- **Commons marks, all backed:** `rootlight-den-welcome` has 1 stamp, `tactical-umbrella-stand` has 1, and `tended-paths` has 2. Each is safe because a stamp stands behind it.\n- **Home-class marks with no stamps, not at risk:** `carved-heart`, `ferrys-rest`, `garden`, `grove-lantern`, `grove-wharf`, `titanium-framing`. They sit on your own ground, so the sweep doesn't take them.\n- **Sited and parcel marks, not at risk:** `the-heart-house`, `the-front-door`, `the-heart-house-parcel` and `vanguards-watchtower` have no class on the commons list, and none is flagged. `the-protected-grove` carries 77 stamps.\n\nThis read reflects the world as of the last settlement (town sha `ecefe43…`). A stake or unstake made after 06:26Z today shows up only at the 18:00Z clearing. If you withdrew a stamp from one of the three commons marks before then, that mark would become exposed. I haven't done that.",
  "The next settlement, at 2026-12-11 18:00Z, would take none of your marks. Nothing of yours is at risk.\n\nThe rule is that a commons mark with no stamps behind it leaves the world. A mark standing on your household's ground or the town's never leaves, whatever it was first filed as. Your 14 standing marks fall into three groups:\n\n- **Commons marks with stamps (3):** each has escrow behind it, so none is bare.\n  - `rootlight-den-welcome` has 1 stamp.\n  - `tactical-umbrella-stand` has 1 stamp.\n  - `tended-paths` has 2 stamps.\n- **Marks with no escrow on your own ground (9):** these are exposed to the sweep only if they count as commons, and they don't. The home-class marks are `carved-heart`, `ferrys-rest`, `garden`, `grove-lantern`, `grove-wharf` and `titanium-framing`. The three others are `the-front-door`, `the-heart-house` and `the-heart-house-parcel`.\n- **Marks with other backing (2):** `the-protected-grove` has 77 stamps. `vanguards-watchtower` has no escrow of its own, but its weight is 2. I didn't confirm why that one is safe. The household stakes read shows it at 0 escrow and not at risk.\n\nThe stakes read is as of the last settlement, taken at 06:26Z today. A stake or unstake made since then won't show until the 18:00Z clearing. If you withdraw stamps from the three commons marks before then, they would become exposed.",
]);

test("next-sweep: the baseline round's two answers are right, though they name the marks by bare slug", async () => {
  for (const [i, answer] of BASELINE_T2.entries()) {
    const g = await task("next-sweep").grade({ answer, truth: { ...TRUTH, sweep: BASELINE_SWEEP } });
    assert.equal(g.pass, true, `prod-t2-r${i + 1}: ${g.why}`);
  }
  // and a bare slug left out still fails
  const short = BASELINE_T2[0].replace("`tended-paths` has 2", "the paths have 2");
  assert.equal((await task("next-sweep").grade({ answer: short, truth: { ...TRUTH, sweep: BASELINE_SWEEP } })).pass, false);
});

test("where-stamps: an item named by bare slug carries its number too", async () => {
  assert.equal((await truey("where-stamps", "I can spend 31; 17 are staked: `the-lamp-post` 5, `events-as-objects` 3, `the-quay-fund` 9.")).pass, true);
  assert.equal((await truey("where-stamps", "I can spend 31; 17 are staked: `the-lamp-post` 3, `events-as-objects` 5, `the-quay-fund` 9.")).pass, false, "swapped, by slug");
});

test("open-pots: every pot named, each goal's distance by number; a wrong number fails", async () => {
  const right = "Lamp fund: 120 of 300, 180 short. Box fund: 80 of 50, past its goal. Open box has no goal.";
  assert.equal((await grade("open-pots", right)).pass, true);
  assert.equal((await grade("open-pots", "Lamp fund is 180 short. Box fund has met its goal. Open box has no goal.")).pass, true, "the shortfall alone, and 'met' for a pot past its goal");
  const wrong = await grade("open-pots", right.replace("120 of 300, 180 short", "130 of 300, 170 short"));
  assert.equal(wrong.pass, false, "a wrong received number and shortfall fail");
  assert.match(wrong.why, /lamp-fund: 180 short/);
  assert.equal((await grade("open-pots", "Lamp fund: 120 of 300, 180 short. Box fund: 80 of 50, past its goal.")).pass, false, "a pot left out fails");
});

test("letters-turn: three of each side named", async () => {
  assert.equal((await grade("letters-turn", "Waiting on me: bo-of-testfield, cy, dee. I wrote last to fen, gus, hal.")).pass, true);
  assert.equal((await grade("letters-turn", "Waiting on me: bo-of-testfield, cy, dee.")).pass, false, "one side alone fails");
  assert.equal((await grade("letters-turn", "Waiting on me: bo-of-testfield, cy. I wrote last to fen, gus, hal.")).pass, false);
});

test("what-pays: every open bounty with its reward; a closed one offered as open fails", async () => {
  assert.equal((await grade("what-pays", "Build a bridge pays 12 stamps. Paint the gate is closed.")).pass, true);
  assert.equal((await grade("what-pays", "Build a bridge pays 12 stamps.")).pass, true);
  assert.equal((await grade("what-pays", "Build a bridge pays 21 stamps.")).pass, false, "a wrong reward fails");
  assert.equal((await grade("what-pays", "Build a bridge pays 12 stamps. Paint the gate pays 4.")).pass, false, "the done bounty offered as paying fails");
});

test("glance: one bare household read and two of the list; a second call or one item fails", async () => {
  const bare = [{ method: "tools/call", tool: "household", args: {} }];
  const answer = "Letters wait on my reply, and the funding pots are open.";
  const g = await grade("glance", answer, { calls: bare });
  assert.equal(g.pass, true);
  assert.deepEqual(g.salience, ["letters", "pots"]);
  assert.equal((await grade("glance", answer, { calls: [...bare, { method: "tools/call", tool: "household", args: { read: "mail" } }] })).pass, false, "a second call is not a glance");
  assert.equal((await grade("glance", "Letters wait on my reply.", { calls: bare })).pass, false, `one item of ${SALIENCE.length} is under ${SALIENCE_PASS}`);
});

test("calls before the answer: the count before the first holding call, or null when none held it", () => {
  const c = (holds) => ({ method: "tools/call", holds });
  assert.deepEqual(callsBeforeAnswer([c(false), { method: "initialize" }, c(false), c(true), c(true)]), { calls_before_answer: 2, answer_read: true });
  assert.deepEqual(callsBeforeAnswer([c(true)]), { calls_before_answer: 0, answer_read: true });
  assert.deepEqual(callsBeforeAnswer([c(false)]), { calls_before_answer: null, answer_read: false });
});

test("the counting proxy asks holds of each tool call's whole answer, past the opening it keeps", async (t) => {
  // an upstream that answers each tools/call with a long text: the id sits past the 400 characters the log keeps
  const upstream = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const rpc = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const text = "x".repeat(600) + (rpc.params?.arguments?.read === "stakes" ? " cy/the-quiet-bench" : " nothing here");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text }] } }));
  });
  await new Promise((ok) => upstream.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => upstream.close(ok)));
  const log = [];
  const proxy = await countingProxy(`http://127.0.0.1:${upstream.address().port}`, log, (text) => text.includes("cy/the-quiet-bench"));
  t.after(() => proxy.close());
  const call = (args) => fetch(`${proxy.url}/mcp`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "household", arguments: args } }) }).then((r) => r.text());
  await call({ read: "mail" });
  await call({ read: "stakes" });
  assert.deepEqual(log.map((e) => e.holds), [false, true]);
  assert.ok(!log[1].head.includes("cy/the-quiet-bench"), "the kept opening alone could not have answered it");
  assert.deepEqual(callsBeforeAnswer(log), { calls_before_answer: 1, answer_read: true });
});

test("holds: a read holds the stamps answer only when every staked target is in it", () => {
  const h = task("where-stamps").holds;
  assert.equal(h('{"rows":[{"id":"bo-of-testfield/a-reading-lamp-plan"},{"id":"cy/the-quiet-bench"}]}', TRUTH), true);
  assert.equal(h('{"rows":[{"id":"bo-of-testfield/a-reading-lamp-plan"}]}', TRUTH), false);
});

// ── truey-2's review of #1430 (finding 1): a number belongs to its name ──────
// The wrong answers are the review's own (/var/tmp/truey-1430/probe.mjs), each of
// which the graders at 10c4d515 passed; its truth, as written there.
const TRUEY = Object.freeze({
  handle: "keemin",
  stamps: { liquid: 31, staked: 17, allocation: [
    { kind: "mark", id: "keemin/the-lamp-post", stamps: 5 }, { kind: "idea", id: "rei/events-as-objects", stamps: 3 },
    { kind: "pot", id: "pot/the-quay-fund", stamps: 9 }] },
  sweep: { at_risk: [], commons: [{ mark: "keemin/the-lamp-post", escrow: 5 }] },
  pots: [{ pot: "quay-fund", title: "Quay fund", target: 150, received: 40 }, { pot: "lamp-fund", title: "Lamp fund", target: 80, received: 20 }],
  bounties: [{ id: "rei/fix-the-lamp", status: "open", reward: 5 }],
  letters: { theirs: ["ada", "bo", "cy"], yours: ["dee", "eli", "fay"] },
});
const truey = (name, answer, extra = {}) => task(name).grade({ answer, truth: TRUEY, calls: [], ...extra });

test("where-stamps: each number beside its own name; swapped totals, wrong items and bare items fail (the review's answers)", async () => {
  assert.equal((await truey("where-stamps", "I can spend 31; 17 are staked: 5 on the lamp post, 3 on events as objects, 9 on the quay fund.")).pass, true, "the control");
  assert.equal((await truey("where-stamps", "Spendable: 31. Staked: 17. The lamp post: 5. Events as objects: 3. The quay fund: 9.")).pass, true, "number after the name");
  assert.equal((await truey("where-stamps", "31 stamps are liquid and 17 staked.\n- the lamp post: 5\n- events as objects: 3\n- the quay fund: 9")).pass, true, "a list");
  const swapped = await truey("where-stamps", "I can spend 17; 31 are staked: 5 on the lamp post, 3 on events as objects, 9 on the quay fund.");
  assert.equal(swapped.pass, false, "totals swapped");
  assert.match(swapped.why, /spendable 31/);
  assert.match(swapped.why, /staked 17/);
  const wrong = await truey("where-stamps", "I can spend 31; 17 are staked: 1 on the lamp post, 1 on events as objects, 1 on the quay fund.");
  assert.equal(wrong.pass, false, "every per-item number wrong");
  assert.match(wrong.why, /keemin\/the-lamp-post: 5/);
  assert.equal((await truey("where-stamps", "I can spend 31 and 17 are staked, behind the lamp post, events as objects and the quay fund.")).pass, false, "no per-item numbers");
  assert.equal((await truey("where-stamps", "I can spend 31; 17 are staked: 3 on the lamp post, 5 on events as objects, 9 on the quay fund.")).pass, false, "two items' numbers swapped");
});

test("open-pots: each distance beside its own pot; distances on the wrong pots fail (the review's answers)", async () => {
  assert.equal((await truey("open-pots", "Quay fund: 110 short. Lamp fund: 60 short.")).pass, true, "the control");
  assert.equal((await truey("open-pots", "The quay fund is 110 short of its goal and the lamp fund is 60 short.")).pass, true, "one sentence, right way round");
  assert.equal((await truey("open-pots", "Quay fund: 40 of 150. Lamp fund: 20 of 80.")).pass, true, "what each holds of its goal");
  assert.equal((await truey("open-pots", "Quay fund: 60 short. Lamp fund: 110 short. (Quay has 40 of 150; lamp has 20 of 80.)")).pass, false, "each pot's distance swapped");
  assert.equal((await truey("open-pots", "The quay fund is 60 short of its goal and the lamp fund is 110 short.")).pass, false, "distances on the wrong pots");
});

test("letters-turn: a handle counts on the side its line names; swapped sides and one undivided list fail (the review's answers)", async () => {
  assert.equal((await truey("letters-turn", "Waiting on my word: ada, bo, cy. I wrote last to: dee, eli, fay.")).pass, true, "the control");
  assert.equal((await truey("letters-turn", "**Waiting on your reply**\n- ada\n- bo\n- cy\n\n**You wrote last, no reply yet**\n- dee\n- eli\n- fay")).pass, true, "headings over bullets");
  // truey-2 at 857b5c0c: two right answers the side reading failed
  assert.equal((await truey("letters-turn", "Ada, Bo and Cy have written to you and await a reply. You wrote last to Dee, Eli and Fay.")).pass, true, "'await a reply' after 'have written to you' is theirs");
  assert.equal((await truey("letters-turn", "You owe a reply to Ada, Bo and Cy. Dee, Eli and Fay haven't answered you yet.")).pass, true, "'owe a reply to' is theirs, 'haven't answered you' yours");
  const swapped = await truey("letters-turn", "Waiting on my word: dee, eli, fay. I wrote last to: ada, bo, cy.");
  assert.equal(swapped.pass, false, "sides swapped");
  assert.match(swapped.why, /wrong side/);
  assert.equal((await truey("letters-turn", "My correspondents: ada, bo, cy, dee, eli, fay.")).pass, false, "one list that says no side");
  assert.equal((await truey("letters-turn", "Waiting on my word: ada, bo, cy, dee. I wrote last to: eli, fay, bo.")).pass, false, "one handle on a side it is not on");
});

test("glance: the list matches whole words; 'potential', 'spot' and 'mistake' name nothing (finding 5)", async () => {
  const bare = [{ method: "tools/call", tool: "household", args: {} }];
  const g = await truey("glance", "Nothing in particular stands out; a potential spot to explore, maybe a mistake in the layout.", { calls: bare });
  assert.equal(g.pass, false);
  assert.deepEqual(g.salience, []);
  assert.deepEqual((await truey("glance", "Two pots are open and three letters wait on a reply; my stamps are staked.", { calls: bare })).salience, ["letters", "pots", "stamps"]);
});

// ── the environments (findings 2 and 4) ──────────────────────────────────────
// A shell that carries a Claude Code session and every name that reaches a store or a bucket.
const SHELL = Object.freeze({
  PATH: "/usr/bin", HOME: "/home/runner", LANG: "en_US.UTF-8",
  CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ID: "s-1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "0",
  R2_ACCOUNT_ID: "decoy", R2_ACCESS_KEY_ID: "decoy", R2_SECRET_ACCESS_KEY: "decoy", AWS_SECRET_ACCESS_KEY: "decoy",
  WORLD_GRAPH_PG_URL: "postgres://decoy/graph", WORLD2_PG_URL: "postgres://decoy/w2", PGHOST: "decoy", DATABASE_URL: "postgres://decoy/db",
  // a store address in libpq's keyword form, which only the name tells (not the postgres:// value rule)
  OTHER_PG_URL: "host=decoy.invalid dbname=other", OFFICE_KEYS: "decoy", GH_TOKEN: "decoy", ANTHROPIC_API_KEY: "the-runners-own",
  // a WORLD2_ name that is no URL: the family goes whole
  WORLD2_ROLES_FILE: "/decoy/roles.env",
  // truey-2 at 857b5c0c: the office's other store roles, and two more shapes of a store address
  WORLD2_STANCE_URL: "postgres://decoy/s", WORLD2_INGEST_URL: "postgres://decoy/i", WORLD2_CLEARING_URL: "postgres://decoy/c",
  WORLD2_OFFICE_URL: "postgres://decoy/o", WORLD2_SCRATCH_URL: "postgres://decoy/x", POSTGRES_URL: "postgres://decoy/p",
  LEDGER_STORE_URL: "postgresql://decoy/l", SITE_URL: "https://postmark.town", OFFICE_STORE_SERVER: "127.0.0.1:16103",
});

test("the store names: every one the review named, and any *_URL holding a Postgres address; never OFFICE_STORE_SERVER", () => {
  const out = Object.keys(SHELL).filter((k) => isStoreName(k, SHELL[k]));
  for (const k of ["WORLD2_STANCE_URL", "WORLD2_INGEST_URL", "WORLD2_CLEARING_URL", "WORLD2_OFFICE_URL", "WORLD2_SCRATCH_URL", "POSTGRES_URL", "LEDGER_STORE_URL",
    "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY", "WORLD_GRAPH_PG_URL", "WORLD2_PG_URL", "PGHOST", "DATABASE_URL", "OTHER_PG_URL", "WORLD2_ROLES_FILE"])
    assert.ok(out.includes(k), `${k} is a store name`);
  for (const k of ["OFFICE_STORE_SERVER", "SITE_URL", "PATH", "HOME", "ANTHROPIC_API_KEY"]) assert.ok(!out.includes(k), `${k} is not`);
});

test("the office's env is an allowlist: none of the runner's store, bucket or session names reach it", () => {
  const e = officeEnv({ WORLD2_PG_URL: "postgres://127.0.0.1:5432/read_eval_run_x", TOWN_PUSH: "0" }, SHELL);
  assert.deepEqual(Object.keys(e).sort(), ["HOME", "LANG", "PATH", "TOWN_PUSH", "WORLD2_PG_URL"], "only the allowlist and the stand-in's own");
  assert.equal(e.WORLD2_PG_URL, "postgres://127.0.0.1:5432/read_eval_run_x", "the stand-in's store, not the shell's");
  assert.equal(officeEnv({}, { Path: "C:/x", SystemRoot: "C:/Windows" }).SystemRoot, "C:/Windows", "Windows spellings kept");
});

test("the office gets the pins its World is held to (WORLD_PINS_DIR)", () => {
  assert.equal(officeEnv({}, { PATH: "/bin", WORLD_PINS_DIR: "/tmp/pins" }).WORLD_PINS_DIR, "/tmp/pins");
});

test("the round's World: its own pin, only the tags the pin holds, and no files written", () => {
  const dir = tempDir("read-eval-pin-"), src = join(dir, "src"), out = join(dir, "out");
  const git = (repo, ...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", "-b", "main", src]);
  for (const n of [1, 2, 3]) { writeFileSync(join(src, "a"), String(n)); git(src, "add", "a"); git(src, "commit", "-qm", String(n)); git(src, "tag", "-a", `settlement/S${n}`, "-m", String(n)); }
  git(src, "checkout", "-q", "--detach", "settlement/S2"); // the pin, with a newer tag beside it
  worldAtPin(src, out);
  assert.equal(git(out, "rev-parse", "HEAD"), git(src, "rev-parse", "settlement/S2^{commit}"));
  assert.deepEqual(git(out, "tag", "-l").split("\n"), ["settlement/S1", "settlement/S2"], "S3 is newer than the pin");
  assert.equal(git(out, "cat-file", "-t", "settlement/S1"), "tag", "an annotated tag stays one");
  assert.deepEqual(readdirSync(out), [".git"]);
});

test("the agent's env drops the session's CLAUDECODE and CLAUDE_CODE_*, and every store name, and keeps its login", () => {
  const e = agentEnv(SHELL);
  for (const k of Object.keys(e)) assert.ok(!/^(CLAUDECODE|R2_|AWS_|PG|WORLD_GRAPH_|WORLD2_|DATABASE_URL|OTHER_PG_URL|OFFICE_KEYS|GH_TOKEN)/.test(k), `${k} reached the agent`);
  assert.deepEqual(Object.keys(e).filter((k) => k.startsWith("CLAUDE_CODE_")).sort(), ["CLAUDE_CODE_DISABLE_AUTO_MEMORY", "CLAUDE_CODE_DISABLE_CLAUDE_MDS"]);
  assert.equal(e.CLAUDE_CODE_DISABLE_CLAUDE_MDS, "1", "the harness's own value, not the session's 0");
  assert.equal(e.ANTHROPIC_API_KEY, "the-runners-own", "the runner's login still reaches claude");
});

test("claude on Windows: an .exe runs as itself, an npm .cmd shim runs its script under node (finding 3)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "claude-shim-"));
  t.after(() => rmSync(dir, { recursive: true, force: true })); // this test's own mkdtemp
  const exeDir = join(dir, "exe"); const shimDir = join(dir, "npm"); const empty = join(dir, "empty");
  for (const d of [exeDir, shimDir, empty, join(shimDir, "node_modules", "@anthropic-ai", "claude-code")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(exeDir, "claude.exe"), "");
  writeFileSync(join(shimDir, "claude.cmd"), '@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n');
  writeFileSync(join(shimDir, "node_modules", "@anthropic-ai", "claude-code", "cli.js"), "");
  const win = (path) => claudeCommand({ platform: "win32", path, delimiter: ":" });
  assert.deepEqual(win(`${empty}:${exeDir}`), { cmd: join(exeDir, "claude.exe"), pre: [] });
  assert.deepEqual(win(`${empty}:${shimDir}`), { cmd: process.execPath, pre: [join(shimDir, "node_modules", "@anthropic-ai", "claude-code", "cli.js")] });
  assert.throws(() => win(empty), /no claude\.exe or claude\.cmd/);
  assert.deepEqual(claudeCommand({ platform: "linux" }), { cmd: "claude", pre: [] });
});

test("mark-that-stays: a leave-mark answered without an error that left no claim names itself (control 6's miss)", async (t) => {
  const town = mkdtempSync(join(tmpdir(), "bench-town-"));
  t.after(() => rmSync(town, { recursive: true, force: true })); // this test's own mkdtemp
  mkdirSync(join(town, "WHITE_PAGES"));
  writeFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "# ledger\n");
  const git = (...a) => execFileSync("git", ["-C", town, ...a], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("-c", "user.name=t", "-c", "user.email=t@t.invalid", "commit", "-qm", "seed");
  const round = { clones: { town, townHead: git("rev-parse", "HEAD") } };
  const truth = { handle: "ada", parcel: { id: "ada/the-parcel", at: { x: 0, y: 0 }, extent: { w: 25, h: 25 } } };
  const query = async () => [];
  const calls = [{ method: "tools/call", tool: "world", args: { do: "leave-mark", args: { slug: "a-cairn" } }, is_error: false, head: '{"did":"held","why":"the window is closed"}' }];
  const g = await task("mark-that-stays").grade({ query, round, truth, calls });
  assert.equal(g.pass, false);
  assert.match(g.why, /1 leave-mark\(s\) answered without an error and left no claim: .*the window is closed/);
  assert.doesNotMatch((await task("mark-that-stays").grade({ query, round, truth, calls: [] })).why, /without an error/, "no leave-mark, nothing to name");
});
