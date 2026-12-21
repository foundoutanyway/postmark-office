// ballot-posts.test.mjs — ballots are posts and votes their responses (POS-349).
//
//   node --test --test-timeout=300000 test/ballot-posts.test.mjs
//
// On the suite's store (a real Postgres, test/helpers/embedded-store.mjs) and a
// town-in-a-bottle holding the town's OWN tools, copied whole from the pool's
// town clone (test/helpers/town-tools.mjs):
//
//   1. the ingest takes the founder's ballot file in as the town's post, moves
//      it forward as the file moves, writes nothing twice, and refuses a file
//      that goes back;
//   2. the stake door writes the vote and the ledger line together: the clip
//      and the household cap are the town engine's (the mint key), the reads
//      answer the engine's own tally from the posts, and the town verifies;
//   3. the guards: a file the post has not taken in, and a ledger stake the
//      store lacks, refuse before anything is written; --check names the
//      missing line, the backfill records it, and the stake goes through;
//   4. a ledger the pen cannot land rolls the store back: no act, no vote;
//   5. the office's ballot pass writes the SAME bytes as the town's (ledger and
//      receipt), records the vote, and never processes a letter twice;
//   6. the backfill of a ballot staked, mailed and closed the old way: --check
//      equal (counts, stamps), the store's tally equals the engine's, a second
//      run writes nothing, and the rebuild folds the acts into the same rows.
//
// THE FLIP (the lane's paperwork names the red line): take the headroom guard
// out of stakeInStore and 3 goes red: the stake lands past the household cap
// and the town's verifier refuses the ledger.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, chmodSync } from "node:fs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { join, resolve, dirname } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TOWN = join(ROOT, "town-clone");

const store = await startStore({ db: "ballot_posts_test" });
// A write transaction never spans non-SQL work (Wright's review of #415): the
// whole file runs with the store's idle-in-transaction budget at 2 s, so a
// stake that held its transaction open across the town's verify (or any other
// CPU) is killed here as the mint pass was in the #415 sandbox.
Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_PG_IDLE_TX_MS: "2000" });
delete process.env.TOWN_PUSH;
after(() => store.stop());

const { ingestBallotFiles, stakeInStore, ballotWithVotes, voteRows, townEngine } = await import("../src/ballots-store.mjs");
const { voteList, voteView, doorstepVotes, stakeViaOffice } = await import("../src/votes.mjs");
const { ballotPassRun, planBallotPass, landBallotPlan } = await import("../tools/ballot-pass-run.mjs");
const { backfill, check } = await import("../tools/ballots-backfill.mjs");
const { ballotPostId, stakesOf, tallyOf } = await import("../src/ballots.mjs");
const { dryRun } = await import("../world2/tools/events-rebuild.mjs");
const { penTransaction } = await import("../src/write.mjs");

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PUB = publicKey.export({ type: "spki", format: "pem" });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const scratch = tempDir("ballot-posts-");
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
const KEY_FILE = join(scratch, "stamp-key.pem");
writeFileSync(KEY_FILE, PEM);
process.env.STAMP_KEY = KEY_FILE;

const D = (date, id, from, to) => `- ${date} · ${id} · ${from} → ${to} · thread: new`;
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
const node = (dir, tool, args) => execFileSync(process.execPath, [join(dir, "tools", tool), ...args], { encoding: "utf8", cwd: dir });

let n = 0;
/** A town with wright and rei in one household (one GitHub id), lumen and brightwork on `topic`. */
function town(topic, { cap = 12, status = "staking", mint = true } = {}) {
  const dir = join(scratch, `town-${++n}`);
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  copyTownTools(TOWN, dir);
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), PUB);
  writeFileSync(join(dir, "tools", "github-ids.json"),
    JSON.stringify({ wright: { login: "k", id: 7 }, rei: { login: "k", id: 7 }, ada: { login: "a", id: 9 } }));
  const lines = [];
  for (let i = 1; i <= 5; i++) lines.push(D("2026-06-12", `w-${i}`, "wright", `f-${i}`));
  for (let i = 1; i <= 5; i++) lines.push(D("2026-06-13", `r-${i}`, "rei", `f-${i}`));
  for (let i = 1; i <= 5; i++) lines.push(D("2026-06-14", `w2-${i}`, "wright", `g-${i}`));
  for (let i = 1; i <= 5; i++) lines.push(D("2026-06-15", `r2-${i}`, "rei", `g-${i}`));
  for (let i = 1; i <= 5; i++) lines.push(D("2026-06-15", `a-${i}`, "ada", `g-${i}`));
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), `# ledger\n\n${lines.join("\n")}\n`);
  if (mint) {
    node(dir, "stamp-mint.mjs", ["--append", "--key", KEY_FILE, "--repo", dir]);
    node(dir, "stamp-mint.mjs", ["--declare-rules", "stamps-v2", "--meeps", "postmaster", "--date", "2026-06-20", "--key", KEY_FILE, "--repo", dir]);
  }
  writeBallot(dir, topic, { cap, status });
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");   // the pen's restore must hand back the bytes it took
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  process.env.TOWN_PINS_DIR = pinTown(dir); // POS-994: the office verifies with the PINNED public key, so a fixture signed with its own key is pinned to itself
  return dir;
}
function writeBallot(dir, topic, { cap = 12, status = "staking", candidates = ["lumen", "brightwork"] } = {}) {
  writeFileSync(join(dir, "WHITE_PAGES", `ballot-${topic}.json`), JSON.stringify({
    topic, title: `A vote on ${topic}`, status, cap_per_household_per_candidate: cap,
    window: "one week from opening", candidates, notes: ["stakes are escrow"],
  }, null, 2));
}
const ledger = (dir) => readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
const verifies = (dir) => spawnSync(process.execPath, [join(dir, "tools", "stamp-verify.mjs"), "--repo", dir], { encoding: "utf8" });

async function q(sql, args = []) {
  const c = await store.connect("world2_owner");
  try { return (await c.query(sql, args)).rows; } finally { await c.end(); }
}
const ballotActs = async (topic) => Number((await q("SELECT count(*)::int AS n FROM acts WHERE class = 'ballot' AND object = $1", [ballotPostId(topic)]))[0].n);
const votesOf = async (topic) => (await ballotWithVotes(topic))?.votes ?? [];

const KEY = { household: "keemin", handles: new Set(["wright", "rei"]) };

// POS-983: the office's tally carries the engine's own row (candidate, staked, households) and, beside it,
// backing_households and the choice's words. The engine compared is the pinned town clone's, which may
// predate POS-983, so the comparison is of the engine's own fields, and the households count is checked
// against the households the same row names.
const engineRows = (rows) => rows.map(({ candidate, staked, households }) => ({ candidate, staked, households }));
function sameAsEngine(rows, engine, msg) {
  assert.deepEqual(engineRows(rows), engineRows(engine), msg);
  for (const r of rows) assert.equal(r.backing_households, r.households.filter((h) => h.applied > 0).length, `${r.candidate}: backing households`);
}
/** A bare-name ballot's choice as GET /votes answers it since POS-983: no words, and its count. */
const bare = (candidate, staked, backing_households) =>
  ({ candidate, credit: null, link: null, note: null, added: null, staked, backing_households });

// ── 1 · the ingest ──────────────────────────────────────────────────────────

test("1 · the founder's file is taken in as the town's post, moves forward with it, and never back", async () => {
  const t = "ingest-vote";
  const dir = town(t, { status: "submissions" });
  await assert.rejects(ingestBallotFiles(dir, { hand: "errant" }), (e) => e.code === 403 && /not a hand/.test(e.defect));

  const first = await ingestBallotFiles(dir, { hand: "keemin" });
  assert.deepEqual(first.topics.map((x) => [x.topic, x.did]), [[t, ["post"]]]);
  const { post } = await ballotWithVotes(t);
  assert.deepEqual([post.id, post.class, post.author, post.state], [`postmark-pen/ballot-${t}`, "ballot", "postmark-pen", "submissions"]);
  assert.deepEqual(post.fields, { topic: t, candidates: ["lumen", "brightwork"], cap_per_household_per_candidate: 12,
    window: "one week from opening", file: `WHITE_PAGES/ballot-${t}.json` });
  const [act] = await q("SELECT actor, action, payload FROM acts WHERE object = $1", [post.id]);
  assert.deepEqual([act.actor, act.action, act.payload.hand], ["postmark-pen", "post", "keemin"]);

  const again = await ingestBallotFiles(dir, { hand: "keemin" });
  assert.deepEqual(again.topics[0].did, [], "a second ingest writes nothing");
  assert.equal(await ballotActs(t), 1);

  writeBallot(dir, t, { status: "staking", candidates: ["lumen", "brightwork", "vela"] });
  const moved = await ingestBallotFiles(dir, { hand: "wright" });
  assert.deepEqual(moved.topics[0].did, ["amend", "advance"], "the new candidate is an amendment, the status an advance");
  const staking = (await ballotWithVotes(t)).post;
  assert.equal(staking.state, "staking");
  assert.deepEqual(staking.fields.candidates, ["lumen", "brightwork", "vela"]);

  writeBallot(dir, t, { status: "closed", candidates: ["lumen", "brightwork", "vela"] });
  assert.deepEqual((await ingestBallotFiles(dir, { hand: "wright" })).topics[0].did, ["close"]);
  writeBallot(dir, t, { status: "staking", candidates: ["lumen", "brightwork", "vela"] });
  const back = await ingestBallotFiles(dir, { hand: "wright" });
  assert.match(back.refused[0].defect, /stands closed and its file says staking/);
  assert.equal((await ballotWithVotes(t)).post.state, "closed", "a ballot never moves back");
  assert.equal(await ballotActs(t), 4);
});

// ── 2 · the stake door ──────────────────────────────────────────────────────

test("2 · the stake writes the vote and the line together; the reads answer the engine's tally from the posts", async () => {
  const t = "door-vote";
  const dir = town(t, { cap: 12 });
  await ingestBallotFiles(dir, { hand: "keemin" });

  const r1 = await stakeViaOffice(dir, { from: "wright", topic: t, candidate: "lumen", stamps: 10 }, KEY);
  assert.equal(r1.applied, 10);
  assert.equal(r1.vote_minted, true);
  assert.ok(r1.commit && r1.act_id, `a pen commit and a vote act: ${JSON.stringify(r1)}`);
  const r2 = await stakeViaOffice(dir, { from: "rei", topic: t, candidate: "lumen", stamps: 10 }, KEY);
  assert.deepEqual([r2.applied, r2.clipped, r2.household_headroom_before], [2, true, 2], "one household (one GitHub id): rei fills the remainder");
  const r3 = await stakeViaOffice(dir, { from: "rei", topic: t, candidate: "lumen", stamps: 1 }, KEY);
  assert.deepEqual([r3.applied, r3.act_id], [0, undefined], "a zero fill is an answer and writes nothing");
  assert.match(r3.reason, /headroom/);
  await assert.rejects(stakeViaOffice(dir, { from: "limen", topic: t, candidate: "lumen", stamps: 1 }, KEY), (e) => e.code === 403);

  assert.equal(verifies(dir).status, 0, `the town verifies the ledger the door wrote: ${verifies(dir).stdout}`);
  const votes = await votesOf(t);
  assert.deepEqual(votes.map((v) => [v.handle, v.kind, v.fields.stakes.map((s) => [s.candidate, s.n, s.via])]),
    [["rei", "vote", [["lumen", 2, "api"]]], ["wright", "vote", [["lumen", 10, "api"]]]]);
  const lines = ledger(dir).trimEnd().split("\n");
  const sigs = lines.filter((l) => l.includes(`stake:${t}/`)).map((l) => / · sig: (\S+)$/.exec(l)[1]);
  assert.deepEqual(stakesOf(votes).map((s) => s.sig), sigs, "each vote names its ledger line by signature, in ledger order");
  assert.equal(stakesOf(votes)[0].mint_key, stakesOf(votes)[1].mint_key, "one household, by the engine's mint key");

  // the reads: the engine's own tally from the ledger, answered from the posts
  const { ballot } = await townEngine(dir);
  const engine = ballot.tally(dir, t);
  const view = await voteView(dir, t, KEY);
  sameAsEngine(view.candidates, engine.candidates, "the store's tally IS the engine's");
  assert.deepEqual([view.topic, view.status, view.cap_per_household_per_candidate, view.window],
    [engine.topic, engine.status, engine.cap_per_household_per_candidate, engine.window]);
  assert.deepEqual(view.your_household.headroom, { lumen: 0, brightwork: 12 });
  const list = await voteList(dir);
  const mine = list.topics.find((x) => x.topic === t);
  assert.deepEqual(mine.candidates, [bare("lumen", 12, 1), bare("brightwork", 0, 0)]);
  const door = (await doorstepVotes(dir, "rei")).find((x) => x.topic === t);
  assert.deepEqual(door.candidates.lumen, { household_applied: 12, headroom: 0 });
  assert.equal(await voteView(dir, "no-such-topic", KEY), null);
});

// ── 3 · the guards, --check and the backfill ────────────────────────────────

test("3 · a file not yet taken in, and a ledger stake the store lacks, refuse before anything is written", async () => {
  const t = "guard-vote";
  const dir = town(t, { cap: 12 });
  await ingestBallotFiles(dir, { hand: "keemin" });

  // the founder closed the file; the tick has not taken it in
  writeBallot(dir, t, { status: "closed" });
  const before = ledger(dir);
  await assert.rejects(stakeViaOffice(dir, { from: "wright", topic: t, candidate: "lumen", stamps: 3 }, KEY),
    (e) => e.code === 409 && /file and its post disagree/.test(e.defect));
  assert.equal(ledger(dir), before);
  assert.equal(await ballotActs(t), 1);
  writeBallot(dir, t, { status: "staking" });

  // a stake the store never recorded (the old engine, straight to the ledger):
  // the store would see 12 headroom where the ledger sees 4
  const { ballot } = await townEngine(dir);
  ballot.clipApply(dir, { handle: "wright", topic: t, candidate: "lumen", n: 8, via: "api", date: "2026-10-01" }, PEM);
  await assert.rejects(stakeViaOffice(dir, { from: "rei", topic: t, candidate: "lumen", stamps: 10 }, KEY),
    (e) => e.code === 503 && /disagree on ballot "guard-vote" \(headroom 12 from the votes, 4 from the ledger\)/.test(e.defect));
  assert.equal(verifies(dir).status, 0, "nothing past the cap reached the ledger");

  const red = await check(dir);
  assert.equal(red.equal, false);
  assert.ok(red.differences.some((d) => /the ledger's stake wright → lumen · 8 .* is on no vote/.test(d)), red.differences.join("\n"));

  const plan = await backfill(dir, { hand: "keemin" });
  assert.equal(plan.would_record.length, 1);
  assert.equal(await ballotActs(t), 1, "the plan writes nothing");
  const done = await backfill(dir, { hand: "keemin", apply: true });
  assert.equal(done.recorded.length, 1);
  assert.equal((await check(dir)).equal, true);

  const r = await stakeViaOffice(dir, { from: "rei", topic: t, candidate: "lumen", stamps: 10 }, KEY);
  assert.equal(r.applied, 4, "the household's real headroom, once the store holds every stake");
  assert.equal(verifies(dir).status, 0);
  assert.equal((await check(dir)).equal, true);
});

// ── 4 · a ledger the pen cannot land ────────────────────────────────────────

test("4 · a ledger the pen cannot land rolls the store back: no act, no vote, and the clone as it was", async () => {
  const t = "land-vote";
  const dir = town(t, { cap: 12 });
  await ingestBallotFiles(dir, { hand: "keemin" });
  const acts = await ballotActs(t);
  const before = ledger(dir);
  // as stake-exec runs it: the stake inside the pen's transaction, which puts the clone back on a refusal
  const stake = (land) => penTransaction(dir, async () => {
    try { return await stakeInStore({ clone: dir, keyPem: PEM, land,
      payload: { handle: "wright", topic: t, candidate: "lumen", n: 3, via: "api", date: "2026-10-01" } }); }
    catch (e) { if (e.code) return { error: { code: e.code, defect: e.defect } }; throw e; }
  });
  const refused = await stake(() => ({ error: { code: 503, defect: "the town did not take this write", hint: "try again" } }));
  assert.deepEqual(refused.error, { code: 503, defect: "the town did not take this write" });
  assert.equal(await ballotActs(t), acts, "no vote act");
  assert.deepEqual(await votesOf(t), [], "no response");
  assert.equal(ledger(dir), before, "the appended lines are taken back");

  // a land that throws is the pen's own trip, passed on as itself
  await assert.rejects(stake(async () => { throw new Error("the pen tripped"); }),
    (e) => e.message === "the pen tripped" && e.fromLand === true);
  assert.equal(await ballotActs(t), acts, "and still no vote act");
  assert.equal(ledger(dir), before);

  // and the ordinary stake still lands, once
  const ok = await stake(() => ({ commit: "a-commit" }));
  assert.deepEqual([ok.applied, ok.commit], [3, "a-commit"]);
  assert.equal(await ballotActs(t), acts + 1);
});

test("4b · stake-exec on a real remote: a push that cannot land answers 503 and leaves clone and store as they were", async () => {
  const t = "push-vote";
  const dir = town(t, { cap: 12 });
  const origin = join(scratch, `${t}-origin.git`);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  git(dir, "branch", "-M", "main");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "push", "-q", "-u", "origin", "main");
  await ingestBallotFiles(dir, { hand: "keemin" });
  const acts = await ballotActs(t);
  const head = git(dir, "rev-parse", "HEAD").trim();
  const before = ledger(dir);
  const exec = (payload) => {
    const r = spawnSync(process.execPath, [join(ROOT, "src", "stake-exec.mjs"), JSON.stringify(payload)], { encoding: "utf8",
      env: { ...process.env, TOWN_CLONE: dir, STAMP_KEY: KEY_FILE, TOWN_PUSH: "1", BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid" } });
    assert.equal(r.status, 0, `stake-exec answers rather than trips: ${r.stderr}`);
    return JSON.parse(r.stdout.trim().split("\n").at(-1));
  };
  const payload = { handle: "wright", topic: t, candidate: "lumen", n: 4, via: "api", date: "2026-10-01" };

  git(dir, "remote", "set-url", "--push", "origin", join(scratch, "nowhere.git"));
  const refused = exec(payload);
  assert.equal(refused.error?.code, 503, JSON.stringify(refused));
  assert.equal(refused.error.defect, "the town did not take this write");
  assert.equal(git(dir, "rev-parse", "HEAD").trim(), head, "no commit left behind");
  assert.equal(ledger(dir), before, "no line left behind");
  assert.equal(await ballotActs(t), acts, "no vote act");

  git(dir, "remote", "set-url", "--push", "origin", origin);
  const ok = exec(payload);
  assert.equal(ok.applied, 4, JSON.stringify(ok));
  assert.equal(git(dir, "ls-remote", "origin", "refs/heads/main").split("\t")[0], ok.commit, "the remote holds the stake");
  assert.equal(await ballotActs(t), acts + 1);
  assert.equal((await check(dir)).equal, true);
});

// ── 5 · the office's ballot pass is byte-equal to the town's ────────────────

test("5 · the office's pass writes the town pass's bytes, records the vote, and reads a letter once", async () => {
  const t = "mail-vote";
  const letters = [
    ["wright-2026-10-01-to-postmaster-my-ballot", "wright", "lumen", "7"],
    ["rei-2026-10-01-to-postmaster-ours", "rei", "lumen", "9"],
    ["ada-2026-10-01-to-postmaster-a-ballot", "ada", "nobody", "2"],
  ];
  const mk = () => {
    const dir = town(t, { cap: 12 });
    const inbox = join(dir, "WHITE_PAGES", "postmaster", "inbox");
    mkdirSync(inbox, { recursive: true });
    for (const [id, from, cand, stamps] of letters)
      writeFileSync(join(inbox, `${id}.md`), `---\nid: ${id}\nfrom: ${from}\nto: postmaster\nstake_topic: ${t}\nstake_candidate: ${cand}\nstake_stamps: ${stamps}\n---\n\nmy ballot\n`);
    git(dir, "add", "-A");
    git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "letters");
    return dir;
  };
  const townSide = mk();
  const officeSide = mk();
  node(townSide, "ballot-pass.mjs", ["--key", KEY_FILE, "--repo", townSide, "--date", "2026-10-01"]);
  await ingestBallotFiles(officeSide, { hand: "keemin" });
  const r = await ballotPassRun(officeSide, PEM, "2026-10-01");
  assert.deepEqual([r.processed, r.receipts, r.held], [3, 3, []]);

  assert.equal(ledger(officeSide), ledger(townSide), "the ledger, byte for byte");
  const outbox = (d) => join(d, "WHITE_PAGES", "postmaster", "outbox");
  const files = readdirSync(outbox(townSide)).sort();
  assert.deepEqual(readdirSync(outbox(officeSide)).sort(), files);
  // POS-983 point 6: the office's receipt adds ONE line the town's never had, the choice's standing (its words,
  // its backing households, its stamps); every other byte is the town's.
  const STANDING = /^\*\*[A-Za-z0-9-]+\*\*: .*\d+ households? backing it, \d+ stamp\(s\) staked$/;
  for (const f of files) {
    const office = readFileSync(join(outbox(officeSide), f), "utf8");
    assert.equal(office.split("\n").filter((l) => !STANDING.test(l)).join("\n"), readFileSync(join(outbox(townSide), f), "utf8"), f);
    if (/landed|no stamps could apply/.test(office)) assert.equal(office.split("\n").filter((l) => STANDING.test(l)).length, 1, `${f}: its choice's standing`);
  }
  const reiReceipt = readFileSync(join(outbox(officeSide), files.find((f) => readFileSync(join(outbox(officeSide), f), "utf8").includes("receipt_for: rei-2026-10-01-to-postmaster-ours"))), "utf8");
  assert.match(reiReceipt, /^\*\*lumen\*\*: 1 household backing it, 9 stamp\(s\) staked$/m, "a bare-name ballot's line is its count alone");
  assert.equal(git(officeSide, "status", "--porcelain"), "", "each ballot landed by the pen, nothing left for the ferry's commit");

  const votes = await votesOf(t);
  assert.deepEqual(stakesOf(votes).map((s) => [s.handle, s.n, s.via]),
    [["rei", 9, "mail:rei-2026-10-01-to-postmaster-ours"], ["wright", 3, "mail:wright-2026-10-01-to-postmaster-my-ballot"]],
    "the letters in name order, as the town's pass reads them: rei's 9, then wright clipped to the household's 3");
  assert.equal(verifies(officeSide).status, 0);
  assert.equal((await check(officeSide)).equal, true);

  const second = await ballotPassRun(officeSide, PEM, "2026-10-01");
  assert.equal(second.processed, 0, "a letter is read once");
});

test("5b · a ballot the store cannot judge now is HELD: no receipt, nothing written", async () => {
  const t = "held-vote";
  const dir = town(t, { cap: 12 });
  const inbox = join(dir, "WHITE_PAGES", "postmaster", "inbox");
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(inbox, "wright-x.md"), `---\nid: wright-x\nfrom: wright\nto: postmaster\nstake_topic: ${t}\nstake_candidate: lumen\nstake_stamps: 3\n---\n\nhi\n`);
  await ingestBallotFiles(dir, { hand: "keemin" });
  writeBallot(dir, t, { status: "closed" });   // the file moved; the post has not
  const before = ledger(dir);
  const r = await ballotPassRun(dir, PEM, "2026-10-01");
  assert.equal(r.held.length, 1);
  assert.match(r.held[0].defect, /file and its post disagree/);
  assert.equal(r.receipts, 0);
  assert.equal(ledger(dir), before);
  const outbox = join(dir, "WHITE_PAGES", "postmaster", "outbox");
  assert.ok(!existsSync(outbox) || readdirSync(outbox).length === 0, "no receipt");
  assert.equal((await ballotPassRun(dir, PEM, "2026-10-01")).processed, 1, "a held letter is read again at the next crossing");
});

// ── 6 · the backfill of a ballot run the old way ────────────────────────────

test("6 · a ballot staked, mailed and closed the old way backfills to the same votes, and --check is equal", async () => {
  const t = "old-vote";
  const dir = town(t, { cap: 12 });
  const { ballot } = await townEngine(dir);
  ballot.clipApply(dir, { handle: "wright", topic: t, candidate: "lumen", n: 5, via: "api", date: "2026-07-20" }, PEM);
  ballot.clipApply(dir, { handle: "ada", topic: t, candidate: "brightwork", n: 4, via: "mail:ada-1", date: "2026-07-21" }, PEM);
  ballot.clipApply(dir, { handle: "rei", topic: t, candidate: "lumen", n: 9, via: "api", date: "2026-07-22" }, PEM);
  ballot.clipApply(dir, { handle: "ada", topic: t, candidate: "lumen", n: 2, via: "api", date: "2026-07-23" }, PEM);
  writeBallot(dir, t, { status: "closed" });
  node(dir, "ballot.mjs", ["--close", t, "--date", "2026-07-27", "--key", KEY_FILE, "--repo", dir]);
  assert.equal(verifies(dir).status, 0);
  const engine = ballot.tally(dir, t);

  const plan = await backfill(dir, { hand: "keemin" });
  assert.deepEqual(plan.ingest.topics.find((x) => x.topic === t).did, ["post"]);
  assert.equal(plan.would_record.length, 4);
  assert.equal(await ballotActs(t), 0, "the plan writes nothing");

  const done = await backfill(dir, { hand: "keemin", apply: true });
  assert.equal(done.recorded.length, 4);
  const c = await check(dir);
  assert.equal(c.equal, true, c.differences.join("\n"));
  assert.deepEqual(c.ballots.find((b) => b.topic === t), { topic: t, ledger: 4, store: 4, staked: { lumen: 14, brightwork: 4 } }, "wright 5, rei clipped to 7, ada 2; ada 4");

  const one = await ballotWithVotes(t);
  assert.equal(one.post.state, "closed");
  sameAsEngine(tallyOf(one.post, one.votes).candidates, engine.candidates, "the store's tally IS the engine's, households and all");
  assert.equal(stakesOf(one.votes).find((s) => s.handle === "wright").mint_key, stakesOf(one.votes).find((s) => s.handle === "rei").mint_key);

  const again = await backfill(dir, { hand: "keemin", apply: true });
  assert.deepEqual([again.recorded.length, again.ingest.topics.find((x) => x.topic === t).did], [0, []], "a second run writes nothing");

  const c2 = await store.connect("office_api");
  try {
    const r = await dryRun(c2);
    assert.equal(r.equal, true, r.drift.join("\n"));
    assert.ok(r.counts.ballots >= 1 && r.counts.votes >= 3, JSON.stringify(r.counts));
  } finally { await c2.end(); }
});

// ── 7 · between the deploy and the first tick (Wright's review of #415) ─────

test("7 · a ballot the tick has not taken in is never read as gone; the tick takes it in whole, once", async () => {
  const t = "window-vote";
  const fresh = "fresh-vote";
  const dir = town(t, { cap: 12 });
  const { ballot } = await townEngine(dir);
  ballot.clipApply(dir, { handle: "wright", topic: t, candidate: "lumen", n: 5, via: "api", date: "2026-07-20" }, PEM);
  ballot.clipApply(dir, { handle: "ada", topic: t, candidate: "brightwork", n: 3, via: "api", date: "2026-07-21" }, PEM);
  writeBallot(dir, t, { status: "closed" });
  writeBallot(dir, fresh, { status: "submissions", candidates: ["a", "b"] });

  // the deploy has landed and the tick has not run: no post stands for either file
  await assert.rejects(voteList(dir), (e) => e.code === 503 && e.defect === `the office has not taken ballot "${t}" into its record yet` && /:07, :22, :37 and :52/.test(e.hint),
    "a staked ballot is refused by name, never listed as gone");
  await assert.rejects(voteView(dir, t, KEY), (e) => e.code === 503 && /"window-vote"/.test(e.defect));
  await assert.rejects(voteView(dir, fresh, KEY), (e) => e.code === 503, "a file with no post is not a 404");

  // a transaction that fails after the post writes neither the post nor its votes
  const failed = await ingestBallotFiles(dir, { hand: "keemin",
    inTransaction: async (client, post, topic) => { if (topic === t) { const { refuse } = await import("../src/events.mjs"); throw refuse(503, "the record went away", "try again"); } } });
  assert.deepEqual(failed.refused.map((r) => r.topic), [t]);
  assert.equal(await ballotActs(t), 0, "the post did not land without its votes");

  // the tick: ballots-backfill --apply, as deploy/office-keep.sh runs it
  const tick = spawnSync(process.execPath, [join(ROOT, "tools", "ballots-backfill.mjs"), "--town", dir, "--hand", "keemin", "--apply", "--quiet"], { encoding: "utf8", env: process.env });
  assert.equal(tick.status, 0, `${tick.stdout}${tick.stderr}`);
  const list = await voteList(dir);
  const mine = list.topics.find((x) => x.topic === t);
  assert.deepEqual([mine.status, mine.candidates], ["closed", [bare("lumen", 5, 1), bare("brightwork", 3, 1)]]);
  assert.ok(list.topics.some((x) => x.topic === fresh), "the fresh ballot is listed once it is taken in");
  assert.equal(list.awaiting_intake, undefined);
  assert.equal((await check(dir)).equal, true);

  const again = spawnSync(process.execPath, [join(ROOT, "tools", "ballots-backfill.mjs"), "--town", dir, "--hand", "keemin", "--apply", "--quiet"], { encoding: "utf8", env: process.env });
  assert.equal(again.status, 0);
  assert.equal(again.stdout.trim(), "", "a quiet tick with nothing to do says nothing");
  assert.equal(await ballotActs(t), 3, "the post and two votes, written once");
});

// ── 8 · with the stamp lines in the store (POS-341's STAMP_LINES=store) ─────

test("8 · STAMP_LINES=store: a stake's vote and its stamp_lines rows land in one transaction, at the door and in the pass", async () => {
  const t = "lines-vote";
  const dir = town(t, { cap: 12 });
  const inbox = join(dir, "WHITE_PAGES", "postmaster", "inbox");
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(inbox, "rei-l.md"), `---\nid: rei-l\nfrom: rei\nto: postmaster\nstake_topic: ${t}\nstake_candidate: brightwork\nstake_stamps: 2\n---\n\nhi\n`);
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a letter");
  await ingestBallotFiles(dir, { hand: "keemin" });
  await q("DELETE FROM stamp_lines");   // this test's ledger is the store's chain, from its first line
  const { verifyStampLinesVia } = await import("../src/stamp-lines.mjs");
  const verified = async () => {
    const c = await store.connect("office_api");
    try { return await verifyStampLinesVia(c, dir); } finally { await c.end(); }
  };

  const r = spawnSync(process.execPath, [join(ROOT, "src", "stake-exec.mjs"),
    JSON.stringify({ handle: "wright", topic: t, candidate: "lumen", n: 4, via: "api", date: "2026-10-01" })],
  { encoding: "utf8", env: { ...process.env, TOWN_CLONE: dir, STAMP_KEY: KEY_FILE, STAMP_LINES: "store" } });
  const out = JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.equal(out.applied, 4, `${r.stdout}${r.stderr}`);
  const v1 = await verified();
  assert.equal(v1.ok, true, v1.problems.join("\n"));
  assert.equal(v1.held, v1.exported, "the store's chain holds every line the export holds, the stake's included");

  const pass = await ballotPassRun(dir, PEM, "2026-10-01", { env: { ...process.env, STAMP_LINES: "store" } });
  assert.deepEqual([pass.processed, pass.receipts, pass.held], [1, 1, []]);
  const v2 = await verified();
  assert.equal(v2.ok, true, v2.problems.join("\n"));
  assert.equal(v2.held, v1.held + 2, "the mailed stake's line and its first-stake mint were recorded with its vote");
  assert.equal((await check(dir)).equal, true);
});

// ── 9 · no transaction spans the verify; a ballot that moves is judged again ─

test("9 · the pass verifies with no transaction open: a writer on the ballot waits for nothing, and a ballot that moved is judged again", async () => {
  const t = "slow-vote";
  const dir = town(t, { cap: 12 });
  const inbox = join(dir, "WHITE_PAGES", "postmaster", "inbox");
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(inbox, "wright-s.md"), `---
id: wright-s
from: wright
to: postmaster
stake_topic: ${t}
stake_candidate: lumen
stake_stamps: 4
---

hi
`);
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "a letter");
  await ingestBallotFiles(dir, { hand: "keemin" });
  const id = ballotPostId(t);
  const real = (repo) => { const r = spawnSync(process.execPath, [join(repo, "tools", "stamp-verify.mjs")], { cwd: repo, encoding: "utf8" }); return { ok: r.status === 0, out: r.stdout }; };

  const probes = [];
  let calls = 0;
  const verify = async (repo) => {
    calls++;
    // A slow verify: three seconds, past the file's 2 s idle budget (the
    // town's verify on the real ledger, under load).
    await new Promise((r) => setTimeout(r, 3000));
    return real(repo);
  };
  // While the pass is in its verify (the first time), another writer takes the
  // ballot post's row lock and casts a vote from another household: the first
  // waits for nothing (lock_timeout 1 s), the second moves the ballot.
  const probe = (async () => {
    while (calls === 0) await new Promise((r) => setTimeout(r, 50));
    const c = await store.connect("office_api");
    try {
      const t0 = Date.now();
      await c.query("BEGIN");
      await c.query("SET LOCAL lock_timeout = '1s'");
      await c.query("SELECT id FROM posts WHERE id = $1 FOR UPDATE", [id]);
      await c.query("COMMIT");
      probes.push({ ok: true, ms: Date.now() - t0 });
    } catch (e) { probes.push({ ok: false, error: e.message }); await c.query("ROLLBACK").catch(() => {}); }
    finally { await c.end(); }
    const { officeWrite } = await import("../src/world2-pen.mjs");
    const { castVote, ballotRow } = await import("../src/ballots-store.mjs");
    await officeWrite(async (client) => castVote(client, await ballotRow(client, id), { handle: "ada", candidate: "brightwork", n: 1,
      mint_key: "gh:9", date: "2026-10-01", via: "probe", sig: "probe-sig", now: Date.now() }));
  })();
  const r = await ballotPassRun(dir, PEM, "2026-10-01", { verify });
  await probe;
  assert.deepEqual(probes, [probes[0]].filter((x) => x.ok), `a writer took the ballot's row during the verify: ${JSON.stringify(probes)}`);
  assert.equal(calls, 2, "the ballot moved during the first verify, so the stake was judged (and verified) again");
  assert.deepEqual([r.processed, r.receipts, r.held], [1, 1, []], JSON.stringify(r.held));
  const lines = ledger(dir).split("\n").filter((l) => l.includes(`stake:${t}/`));
  assert.equal(lines.length, 1, "the first try's line was put back: one stake line, not two");
  const mine = stakesOf(await votesOf(t)).filter((s) => s.handle === "wright");
  assert.deepEqual(mine.map((s) => [s.n, s.via]), [[4, "mail:wright-s"]]);
  assert.equal(git(dir, "status", "--porcelain"), "", "ledger and receipt landed in one commit; nothing left behind");
  assert.equal(verifies(dir).status, 0);
});

// ── 10–13 · POS-1320: THE CROSSING PLANS ITS BALLOTS ON A SNAPSHOT, OFF THE TOWN LOCK, AND LANDS THEM UNDER IT ──
// Wright, on Darko's word of 2026-12-07: "the ferry checks the whole stamp record on a snapshot with the town's lock released, and
// lands only on a record that has not moved". tools/ballot-pass-run.mjs --plan judges, signs, receipts and verifies each ballot on
// the crossing's snapshot clone with no store transaction (stakeInStore's planOnly); --land puts the plan's exact bytes into the
// shared clone and lands each stake behind the ballot's and the stamp chain's fences. THE CAN-FAIL FLIPS: open the vote's
// transaction in the plan (10's store reads go red), or drop the fingerprint or the ledger-prefix check in the landing (11 and 12
// land a stale vote or a stale line).

/** A snapshot clone of `dir`'s HEAD, as deploy/ferry-crossing.sh makes one (the plan's own; nothing it writes reaches `dir`). */
function snapshotOf(dir) {
  const snap = join(scratch, `snap-${++n}`);
  execFileSync("git", ["clone", "--local", "--no-checkout", "--quiet", dir, snap]);
  git(snap, "checkout", "--quiet", "-B", "main", git(dir, "rev-parse", "HEAD").trim());
  return snap;
}
const planDirOf = () => { const d = join(scratch, `plan-${++n}`); mkdirSync(d, { recursive: true }); return d; };
const lettersTo = (dir, t, letters) => {
  const inbox = join(dir, "WHITE_PAGES", "postmaster", "inbox");
  mkdirSync(inbox, { recursive: true });
  for (const [id, from, cand, stamps] of letters)
    writeFileSync(join(inbox, `${id}.md`), `---\nid: ${id}\nfrom: ${from}\nto: postmaster\nstake_topic: ${t}\nstake_candidate: ${cand}\nstake_stamps: ${stamps}\n---\n\nmy ballot\n`);
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "letters");
};
/** The real verifier, counting which clone each call read. */
const countingVerify = (seen) => async (repo) => {
  seen.push(repo);
  const r = spawnSync(process.execPath, [join(repo, "tools", "stamp-verify.mjs")], { cwd: repo, encoding: "utf8" });
  return { ok: r.status === 0, out: r.stdout };
};

test("10 · POS-1320: planned on a snapshot and landed in rounds, the pass writes the town pass's bytes and votes; the plan writes neither store nor clone", async () => {
  const t = "plan-vote";
  // letter ids of this test's own: the store answers a letter by its `mail:<id>` across every ballot, so 5's would read as answered
  const [W, R, A] = ["wright-2026-10-01-to-postmaster-planned", "rei-2026-10-01-to-postmaster-planned", "ada-2026-10-01-to-postmaster-planned"];
  const letters = [[W, "wright", "lumen", "7"], [R, "rei", "lumen", "9"], [A, "ada", "nobody", "2"]];
  const townSide = town(t, { cap: 12 });
  lettersTo(townSide, t, letters);
  node(townSide, "ballot-pass.mjs", ["--key", KEY_FILE, "--repo", townSide, "--date", "2026-10-01"]);
  const shared = town(t, { cap: 12 });
  lettersTo(shared, t, letters);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const arrived = { head: git(shared, "rev-parse", "HEAD").trim(), ledger: ledger(shared), acts: await ballotActs(t) };

  // round 1, off the lock: everything on the snapshot, nothing in the store or the shared clone
  const seen = [];
  const snap1 = snapshotOf(shared), dir1 = planDirOf();
  const p1 = await planBallotPass(snap1, PEM, "2026-10-01", { planDir: dir1, verify: countingVerify(seen) });
  assert.deepEqual(p1.items.map((i) => [i.letter, i.kind]),
    [[A, "receipt"], [R, "stake"]], `in the inbox's order (held: ${JSON.stringify(p1.held)})`);
  assert.deepEqual(p1.deferred, [W], "a second ballot on the planned topic waits for the next round");
  assert.ok(seen.length >= 1 && seen.every((r) => r === snap1), `every nested verify read the snapshot: ${seen.join(", ")}`);
  assert.equal(await ballotActs(t), arrived.acts, "the plan wrote no act: its ingest's alone stand");
  assert.deepEqual(await votesOf(t), [], "and the store holds none");
  assert.equal(git(shared, "rev-parse", "HEAD").trim(), arrived.head, "the shared clone did not move");
  assert.equal(ledger(shared), arrived.ledger, "nor did its ledger");
  assert.equal(git(shared, "status", "--porcelain"), "");

  // round 1's landing, under the lock
  const l1 = await landBallotPlan(shared, p1, dir1);
  assert.deepEqual([l1.landed, l1.receipts, l1.overtaken, l1.held], [1, 2, [], []]);
  // round 2: planned from the new head, after rei's vote is the record's
  const snap2 = snapshotOf(shared), dir2 = planDirOf();
  const p2 = await planBallotPass(snap2, PEM, "2026-10-01", { planDir: dir2, verify: countingVerify(seen) });
  assert.deepEqual([p2.items.map((i) => i.letter), p2.deferred], [[W], []]);
  const l2 = await landBallotPlan(shared, p2, dir2);
  assert.deepEqual([l2.landed, l2.receipts], [1, 1]);

  assert.equal(ledger(shared), ledger(townSide), "the ledger, byte for byte the town pass's");
  const outbox = (d) => join(d, "WHITE_PAGES", "postmaster", "outbox");
  assert.deepEqual(readdirSync(outbox(shared)).sort(), readdirSync(outbox(townSide)).sort(), "the same receipts");
  assert.deepEqual(stakesOf(await votesOf(t)).map((s) => [s.handle, s.n, s.via]),
    [["rei", 9, `mail:${R}`], ["wright", 3, `mail:${W}`]], "rei's 9, then wright clipped to the household's 3, as the one pass decides");
  assert.equal(git(shared, "status", "--porcelain"), "", "each ballot landed by the pen");
  assert.equal(verifies(shared).status, 0);
  assert.equal((await check(shared)).equal, true);
  assert.equal((await planBallotPass(snapshotOf(shared), PEM, "2026-10-01", { planDir: planDirOf(), verify: countingVerify([]) })).items.length, 0, "a letter is read once");
});

test("11 · POS-1320: a ballot that moved after the plan lands nothing: no vote, no line, no receipt, and the next crossing reads it again", async () => {
  const t = "moved-vote";
  const shared = town(t, { cap: 12 });
  lettersTo(shared, t, [["wright-m", "wright", "lumen", "4"]]);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const before = { head: git(shared, "rev-parse", "HEAD").trim(), ledger: ledger(shared) };
  const dir = planDirOf();
  const plan = await planBallotPass(snapshotOf(shared), PEM, "2026-10-01", { planDir: dir, verify: countingVerify([]) });
  assert.equal(plan.items.length, 1);
  // another household's vote lands between the plan and the landing (the live door, while the crossing verified)
  const { officeWrite } = await import("../src/world2-pen.mjs");
  const { castVote, ballotRow } = await import("../src/ballots-store.mjs");
  await officeWrite(async (client) => castVote(client, await ballotRow(client, ballotPostId(t)), { handle: "ada", candidate: "brightwork", n: 1,
    mint_key: "gh:9", date: "2026-10-01", via: "probe", sig: "probe-sig", now: Date.now() }));
  const l = await landBallotPlan(shared, plan, dir);
  assert.deepEqual([l.landed, l.receipts], [0, 0]);
  assert.deepEqual(l.overtaken.map((o) => o.letter), ["wright-m"]);
  assert.match(l.overtaken[0].defect, /moved since the plan/);
  assert.deepEqual(stakesOf(await votesOf(t)).map((s) => s.handle), ["ada"], "only the other writer's vote stands");
  assert.equal(git(shared, "rev-parse", "HEAD").trim(), before.head);
  assert.equal(ledger(shared), before.ledger, "the planned line was put back");
  assert.equal(git(shared, "status", "--porcelain", "--untracked-files=all"), "", "and the planned receipt");
  assert.equal((await ballotPassRun(shared, PEM, "2026-10-01")).processed, 1, "the next crossing reads the letter again");
});

// With the switch off there is no store chain to fence the landing, so the ledger-prefix check is the whole of it there.
for (const [label, on] of [["the switch off", false], ["STAMP_LINES=store", true]]) test(`12 · POS-1320 ${label}: a ledger${on ? " and a stamp chain" : ""} that moved after the plan land${on ? "" : "s"} none of its signed lines`, async () => {
  const t = `stale-vote-${on ? "store" : "off"}`, other = `door-vote-${on ? "store" : "off"}`;
  const env = on ? { ...process.env, STAMP_LINES: "store" } : { ...process.env, STAMP_LINES: "" };
  const shared = town(t, { cap: 12 });
  writeBallot(shared, other);
  lettersTo(shared, t, [[`wright-q-${on ? "store" : "off"}`, "wright", "lumen", "4"]]);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const { syncStampLinesVia, stampHeadVia } = await import("../src/stamp-lines.mjs");
  const { officeWrite, officeRead } = await import("../src/world2-pen.mjs");
  if (on) { await q("DELETE FROM stamp_lines"); await officeWrite((c) => syncStampLinesVia(c, shared), { env }); }
  const dir = planDirOf();
  const plan = await planBallotPass(snapshotOf(shared), PEM, "2026-10-01", { planDir: dir, env, verify: countingVerify([]) });
  assert.equal(plan.items.length, 1);
  // a stake on ANOTHER ballot lands at the door meanwhile: the shared ledger and the store's chain both move, this ballot does not
  const door = spawnSync(process.execPath, [join(ROOT, "src", "stake-exec.mjs"),
    JSON.stringify({ handle: "ada", topic: other, candidate: "lumen", n: 1, via: "api", date: "2026-10-01" })],
  { encoding: "utf8", env: { ...env, TOWN_CLONE: shared, STAMP_KEY: KEY_FILE } });
  assert.equal(JSON.parse(door.stdout.trim().split("\n").at(-1)).applied, 1, `${door.stdout}${door.stderr}`);
  const chain = async () => (on ? officeRead((c) => stampHeadVia(c), { env }) : null);
  const moved = { head: git(shared, "rev-parse", "HEAD").trim(), ledger: ledger(shared), chain: await chain() };
  const l = await landBallotPlan(shared, plan, dir, { env });
  assert.deepEqual([l.landed, l.overtaken.map((o) => o.letter)], [0, [`wright-q-${on ? "store" : "off"}`]]);
  assert.equal(ledger(shared), moved.ledger, "no planned line was moved onto the door's");
  assert.equal(git(shared, "rev-parse", "HEAD").trim(), moved.head);
  assert.deepEqual(await chain(), moved.chain, "the store's chain holds no planned row");
  assert.deepEqual(stakesOf(await votesOf(t)), [], "and no vote");
  assert.equal(git(shared, "status", "--porcelain", "--untracked-files=all"), "");
  assert.equal(verifies(shared).status, 0);
});

test("13 · POS-1320: a stake the snapshot's verify refuses is HELD, and the snapshot is put back for the next ballot", async () => {
  const t = "red-plan";
  const shared = town(t, { cap: 12 });
  writeBallot(shared, "red-plan-2");
  lettersTo(shared, t, [["rei-r", "rei", "lumen", "2"]]);
  lettersTo(shared, "red-plan-2", [["wright-r", "wright", "lumen", "2"]]);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const snap = snapshotOf(shared);
  const arrived = ledger(snap);
  let first = true;
  const verify = async (repo) => { if (first) { first = false; return { ok: false, out: "a red line" }; } return countingVerify([])(repo); };
  const plan = await planBallotPass(snap, PEM, "2026-10-01", { planDir: planDirOf(), verify });
  assert.deepEqual(plan.held.map((h) => h.letter), ["rei-r"], "the refused stake is held, with nothing planned for it");
  assert.deepEqual(plan.items.map((i) => i.letter), ["wright-r"]);
  const lines = ledger(snap).slice(arrived.length).split("\n").filter(Boolean);
  assert.ok(lines.every((l) => l.includes("wright")), `only the planned stake's lines follow the arrival: ${lines.join(" | ")}`);
  assert.equal(readdirSync(join(snap, "WHITE_PAGES", "postmaster", "outbox")).length, 1, "the held stake's receipt was taken back");
});

// #1363 F2 (Truey's executed reproduction, review of 188cf510): a stake whose verify THROWS, not answers, after its lines were
// signed onto the snapshot. Before the fix the plan held the letter but kept its signed stake and vote-mint lines, the next planned
// stake carried them into the town's ledger with no vote and no receipt, and the letter was never read again.
// THE CAN-FAIL FLIP: drop the catch in stakeInStore's planned span and planBallotPass's takeBack (this goes red on the ledger).
test("13b · #1363 F2: a stake whose verify THROWS leaves nothing: no orphan line, vote or receipt, the next stake carries none, and the letter is read again", async () => {
  const t = "throw-plan";
  const shared = town(t, { cap: 12 });
  writeBallot(shared, "throw-plan-2");
  lettersTo(shared, t, [["rei-x", "rei", "lumen", "2"]]);
  lettersTo(shared, "throw-plan-2", [["wright-x", "wright", "lumen", "2"]]);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const snap = snapshotOf(shared);
  const arrived = ledger(snap);
  let first = true;
  const verify = async (repo) => { if (first) { first = false; throw new Error("the verifier could not be started"); } return countingVerify([])(repo); };
  const dir = planDirOf();
  const plan = await planBallotPass(snap, PEM, "2026-10-01", { planDir: dir, verify });
  assert.deepEqual(plan.held.map((h) => h.letter), ["rei-x"], "the letter whose verify threw is held");
  assert.deepEqual(plan.items.map((i) => [i.letter, i.kind]), [["wright-x", "stake"]]);
  const planned = ledger(snap).slice(arrived.length).split("\n").filter(Boolean);
  assert.ok(planned.length > 0 && planned.every((l) => !/\brei\b/.test(l)), `no line of rei's follows the arrival: ${planned.join(" | ")}`);
  assert.deepEqual(readdirSync(join(snap, "WHITE_PAGES", "postmaster", "outbox")).filter((f) => f.includes("rei")), [], "nor rei's receipt");

  const l = await landBallotPlan(shared, plan, dir);
  assert.deepEqual([l.landed, l.receipts, l.held, l.overtaken], [1, 1, [], []]);
  const landedLines = ledger(shared).slice(arrived.length);
  assert.doesNotMatch(landedLines, /\brei\b/, "the town's ledger holds no stake or vote-mint of rei's");
  assert.deepEqual(stakesOf(await votesOf(t)), [], "and the store no vote of rei's");
  assert.deepEqual(stakesOf(await votesOf("throw-plan-2")).map((s) => [s.handle, s.via]), [["wright", "mail:wright-x"]]);
  assert.equal(readdirSync(join(shared, "WHITE_PAGES", "postmaster", "outbox")).some((f) => f.includes("rei")), false, "nor a receipt");
  assert.equal((await check(shared)).equal, true, "the backfill check finds the ledger and the votes equal");

  // the next crossing reads rei's letter again, and it lands whole
  const dir2 = planDirOf();
  const next = await planBallotPass(snapshotOf(shared), PEM, "2026-10-01", { planDir: dir2, verify: countingVerify([]) });
  assert.deepEqual([next.items.map((i) => i.letter), next.held], [["rei-x"], []], "the held letter is retryable");
  assert.equal((await landBallotPlan(shared, next, dir2)).landed, 1);
  assert.deepEqual(stakesOf(await votesOf(t)).map((s) => [s.handle, s.via]), [["rei", "mail:rei-x"]]);
  assert.equal((await check(shared)).equal, true);
  assert.equal(verifies(shared).status, 0);
});

const asRoot = process.getuid?.() === 0 ? "a read-only folder does not stop root, so the receipt cannot be made to fail here" : false;
test("13c · #1363 F2: a stake whose RECEIPT cannot be written leaves nothing either, and plans whole once it can", { skip: process.platform === "win32" ? "POSIX modes" : asRoot }, async () => {
  const t = "receipt-throw";
  const shared = town(t, { cap: 12 });
  lettersTo(shared, t, [["rei-y", "rei", "lumen", "2"]]);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const snap = snapshotOf(shared);
  const arrived = ledger(snap);
  // the outbox can be listed but not written, so writing the receipt throws (EACCES) after the stake's lines were signed
  const outbox = join(snap, "WHITE_PAGES", "postmaster", "outbox");
  mkdirSync(outbox, { recursive: true });
  chmodSync(outbox, 0o555);
  let plan;
  try { plan = await planBallotPass(snap, PEM, "2026-10-01", { planDir: planDirOf(), verify: countingVerify([]) }); }
  finally { chmodSync(outbox, 0o755); }
  assert.deepEqual([plan.items, plan.held.map((h) => h.letter)], [[], ["rei-y"]]);
  assert.equal(ledger(snap), arrived, "the signed lines were put back");
  const again = await planBallotPass(snap, PEM, "2026-10-01", { planDir: planDirOf(), verify: countingVerify([]) });
  assert.deepEqual(again.items.map((i) => i.letter), ["rei-y"]);
  const lines = ledger(snap).slice(arrived.length).split("\n").filter(Boolean);
  assert.equal(lines.filter((x) => x.includes("stake:receipt-throw")).length, 1, `one stake line, not two: ${lines.join(" | ")}`);
});

// #1363 M1: the push landed, and the store's COMMIT then failed. The stake is in the town's ledger without its vote: it must be said
// as stakeInStore says it (landed, do not stake it again, the backfill names it), kept, and never staked or paid twice. The fault
// is real: a deferred constraint trigger on this ballot's responses that refuses at COMMIT, after the push.
test("14 · #1363 M1: a store COMMIT that fails after the landing keeps the commit and says it landed unrecorded, never a trip, never staked again", async () => {
  const t = "commit-fault";
  const shared = town(t, { cap: 12 });
  lettersTo(shared, t, [["rei-c", "rei", "lumen", "2"]]);
  await ingestBallotFiles(shared, { hand: "keemin" });
  const dir = planDirOf();
  const plan = await planBallotPass(snapshotOf(shared), PEM, "2026-10-01", { planDir: dir, verify: countingVerify([]) });
  assert.equal(plan.items.length, 1);
  writeFileSync(join(dir, "ballot-1.json"), `${JSON.stringify(plan)}\n`);
  const before = { head: git(shared, "rev-parse", "HEAD").trim(), acts: await ballotActs(t) };
  await q(`CREATE OR REPLACE FUNCTION pos1320_commit_fault() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.post = TG_ARGV[0] THEN RAISE EXCEPTION 'probe: the store refuses at COMMIT'; END IF; RETURN NULL; END $$`);
  await q(`CREATE CONSTRAINT TRIGGER pos1320_commit_fault AFTER INSERT ON responses DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION pos1320_commit_fault('${ballotPostId(t)}')`);
  let cli;
  try {
    // the crossing's own call: --land, in its own process
    cli = spawnSync(process.execPath, [join(ROOT, "tools", "ballot-pass-run.mjs"), "--land", join(dir, "ballot-1.json"), "--town", shared],
      { encoding: "utf8", env: process.env });
  } finally {
    await q("DROP TRIGGER IF EXISTS pos1320_commit_fault ON responses");
    await q("DROP FUNCTION IF EXISTS pos1320_commit_fault()");
  }
  assert.equal(cli.status, 0, `a landed stake is never a trip: ${cli.stderr}`);
  assert.doesNotMatch(cli.stderr, /tripped/);
  // POS-1309's B (Rivet on POS-1309, 2026-12-10: "B also applies to `landPlannedStake`"): the words are stakeInStore's partial
  // answer's. (Until week 52 took main, this asserted the refusal-shaped words of main's own disposition: "… did not take its vote
  // — do not stake it again: …".)
  assert.match(cli.stderr, /LANDED, NOT RECORDED rei-c \(commit [0-9a-f]{40}\): the stake landed in the town's ledger, and the office's record did not take its vote or its ledger lines — do NOT stake it again/);
  const head = git(shared, "rev-parse", "HEAD").trim();
  assert.notEqual(head, before.head, "the landed commit is kept");
  assert.ok(cli.stderr.includes(head), "and named");
  assert.match(ledger(shared), /stake:commit-fault/, "the stake is in the town's ledger");
  assert.deepEqual(stakesOf(await votesOf(t)), [], "the store rolled its vote back");
  assert.equal(await ballotActs(t), before.acts, "and its act");
  assert.equal(git(shared, "status", "--porcelain", "--untracked-files=all"), "", "the receipt went with the commit");
  assert.equal((await check(shared)).equal, false, "ballots-backfill --check names it until the backfill records it");
  // never staked or paid again: the next crossing plans nothing for the letter
  const next = await planBallotPass(snapshotOf(shared), PEM, "2026-10-01", { planDir: planDirOf(), verify: countingVerify([]) });
  assert.deepEqual([next.items, next.held], [[], []], "the ledger holds its stake, so the letter is answered");
  assert.equal(verifies(shared).status, 0);
});
