// refresh-poke.test.mjs — POS-1522, slice 1e: the office says "survey now" to the site refresh when the pen lands a commit and when a baked act commits.
//
// THE INSTANCE. The box's site refresh looks at its key at :10 and :40. Two of the things that move that key happen inside the office: a commit landing
// on the town's main, and an act in a class the baked site is made from committing to the store. Each waited up to half an hour to be looked at. Now each
// leaves a POKE, an empty file in SITE_REFRESH_POKE_DIR, which a path unit on the box watches (deploy/site-refresh.sh § THE TRIGGER;
// test/site-refresh-trigger.test.mjs holds the refresh's side).
//
// WHAT THIS HOLDS, with the real pen on the suite's real Postgres, and a real git remote for the landing:
//   · off: with the setting unset nothing is touched, by any road;
//   · the act poke is left AFTER the commit, never inside the transaction, and only for a class in BAKED_ACT_CLASSES (a say and a walk leave none);
//   · a write that is rolled back leaves none, and leaves no mark on the pooled connection for the next write to pay;
//   · the pen's poke is left when the commit is on origin/main, and not for a commit that stayed in the clone;
//   · a poke that cannot be left is one log line in a process's life, and the caller never hears of it; no directory is off, and silent.
//
//   node --test test/refresh-poke.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire, syncBuiltinESMExports } from "node:module";

import { tempDir } from "./helpers/temp-dir.mjs";

const fsCjs = createRequire(import.meta.url)("node:fs");   // the one fs object node:fs's ESM exports are synced from (the slow-write test)

const { startStore } = await import("./helpers/embedded-store.mjs");
const store = await startStore({ db: "pos1522_refresh_poke_test" });
after(() => store.stop());
const ENV = { ...process.env, WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_PG_IDLE_TX_MS: "2000", IDEA_POSTS: "1" };

const { pokeRefresh, refreshPokeDir, POKE_DIR_ENV, POKE_WINDOW_MS, __resetPokeSaidForTest, __resetPokeWindowForTest } = await import("../src/refresh-poke.mjs");
const { BAKED_ACT_CLASSES } = await import("../src/baked-store-as-of.mjs");
const { officeWrite, insertAct } = await import("../src/world2-pen.mjs");
const { postIdea } = await import("../src/idea-store.mjs");
const { penCommit } = await import("../src/write.mjs");
const { currentCrossing } = await import("../src/crossings.mjs");
const { CLASS_VOICE, CLASS_MOVE } = await import("../src/world-journal.mjs");

const scratch = tempDir("refresh-poke-");
const POKES = join(scratch, "refresh-poke");
mkdirSync(POKES);
const pokes = () => readdirSync(POKES).sort();
// (each also forgets the pokes' ten-second window, so a test that asks again is asking afresh; the window has its own test)
const clear = () => { __resetPokeWindowForTest(); for (const f of pokes()) rmSync(join(POKES, f), { recursive: true, force: true }); };
// The office's own switch is its environment: on and off here are what the box's env file line does.
const on = (dir = POKES) => { process.env[POKE_DIR_ENV] = dir; };
const off = () => { delete process.env[POKE_DIR_ENV]; };
after(off);
// A poke is made and forgotten, so a test that expects one waits for it, and one that expects none gives it every chance to appear.
const settle = () => new Promise((ok) => setTimeout(ok, 400));
async function appears(name) {
  for (let i = 0; i < 100 && !pokes().includes(name); i++) await new Promise((ok) => setTimeout(ok, 50));
  return pokes().includes(name);
}
const left = (name, opts = {}) => new Promise((ok) => { __resetPokeWindowForTest(); pokeRefresh(name, { ...opts, done: ok }); });

const HOST = { household: "host-house", handles: new Set(["host"]) };
const actRow = (cls, action) => ({
  written_at: new Date().toISOString(), crossing: currentCrossing(Date.now()), actor: "host", action, object: null,
  at_anchor: null, at_dx: null, at_dy: null, witnesses: null, class: cls, payload: JSON.stringify({}), effect: null, household: "host",
});
const act = (cls, action) => officeWrite((client) => insertAct(client, actRow(cls, action)), { env: ENV });

test("pokeRefresh: off unless the setting names a directory; an empty file by name; made and forgotten", async () => {
  off();
  assert.equal(refreshPokeDir(), "");
  assert.equal(pokeRefresh("pen"), false, "unset: it answers at once and asks for nothing");
  assert.equal(await left("pen"), false);
  on(join(scratch, "no-such-directory"));
  assert.equal(pokeRefresh("pen"), true, "it was asked for (the answer does not wait to learn there is no directory)");
  assert.equal(await left("pen"), false, "no directory: no poke");
  assert.equal(existsSync(join(scratch, "no-such-directory")), false, "and the directory is never made");
  writeFileSync(join(scratch, "a-file"), "");
  on(join(scratch, "a-file"));
  assert.equal(await left("pen"), false, "naming a file is not naming a directory");
  on();
  assert.equal(await left("pen"), true);
  assert.deepEqual(pokes(), ["pen"]);
  assert.equal(readFileSync(join(POKES, "pen"), "utf8"), "", "it says nothing");
  assert.equal(await left("pen"), true, "a poke on top of one nobody has taken is the same one file");
  assert.deepEqual(pokes(), ["pen"]);
  for (const bad of ["", "Pen", "../pen", "a b", "x".repeat(33), "pen;rm"]) {
    assert.equal(pokeRefresh(bad), false, `${JSON.stringify(bad)} is not a name the refresh would print`);
    assert.equal(await left(bad), false);
  }
  assert.deepEqual(pokes(), ["pen"]);
  clear();
});

test("a poke that cannot be left is one log line in the process's life, and the caller is told nothing", async () => {
  on();
  __resetPokeSaidForTest();
  mkdirSync(join(POKES, "act"));   // the name is taken by a directory: the file cannot be made
  const errors = [];
  const was = console.error;
  console.error = (...a) => { errors.push(a.join(" ")); };
  try {
    assert.equal(pokeRefresh("act"), true, "the caller's answer is the same: it was asked for");
    assert.equal(await left("act"), false);
    assert.equal(await left("act"), false);
    assert.equal(await left("act"), false);
  } finally { console.error = was; }
  assert.equal(errors.length, 1, "said once, however often it fails");
  assert.match(errors[0], /^\[refresh-poke\] no poke could be left in .* \(E[A-Z]+\): the site refresh surveys on its own timer anyway\. Said once; this process will not say it again\.$/);
  __resetPokeSaidForTest();
  clear();
});

test("COALESCED (M3): a burst of 100 pokes of one name writes one; inside the window a later one is dropped; after it, another is written", async () => {
  on();
  clear();
  const t0 = 1_000_000;
  const written = await Promise.all(Array.from({ length: 100 }, (_, i) => new Promise((ok) => { pokeRefresh("act", { now: t0 + i, done: ok }); })));
  assert.equal(written.filter(Boolean).length, 1, "one file call for the whole burst: the first; the other 99 are covered by it");
  assert.deepEqual(pokes(), ["act"]);
  rmSync(join(POKES, "act"));   // the refresh took it
  assert.equal(await new Promise((ok) => { pokeRefresh("act", { now: t0 + POKE_WINDOW_MS - 1, done: ok }); }), false, "still inside the window: dropped");
  await settle();
  assert.deepEqual(pokes(), []);
  assert.equal(await new Promise((ok) => { pokeRefresh("pen", { now: t0 + 5, done: ok }); }), true, "the window is per name: the pen's poke is its own");
  assert.equal(await new Promise((ok) => { pokeRefresh("act", { now: t0 + POKE_WINDOW_MS, done: ok }); }), true, "past the window: written again");
  assert.deepEqual(pokes(), ["act", "pen"]);
  assert.equal(POKE_WINDOW_MS, 10_000);
  clear();
});

test("THE TRAILING POKE (M3, second pass): a change inside the window, after the first poke was taken, is poked at the window's end; a burst writes two", async () => {
  on();
  clear();
  const was = fsCjs.writeFile;
  let writes = 0;
  fsCjs.writeFile = (path, ...rest) => { if (String(path).startsWith(POKES)) writes++; return was(path, ...rest); };
  syncBuiltinESMExports();
  try {
    const t0 = Date.now();
    for (let i = 0; i < 100; i++) pokeRefresh("act");
    assert.equal(await appears("act"), true, "the burst's first poke, at once");
    rmSync(join(POKES, "act"));                       // the path unit started the refresh, and it took the poke
    assert.equal(pokeRefresh("act"), true);            // an act commits a moment later, inside the window
    await settle();
    assert.deepEqual(pokes(), [], "nothing yet: the window holds it");
    for (let i = 0; i < 260 && !pokes().includes("act"); i++) await new Promise((ok) => setTimeout(ok, 50));
    assert.deepEqual(pokes(), ["act"], "at the window's end the trailing poke is there: the later change does not wait for the timer's tick");
    assert.ok(Date.now() - t0 >= POKE_WINDOW_MS - 200, "and not before the window's end");
    assert.equal(writes, 2, "101 calls, two file calls: the first and the trailing one");
  } finally {
    fsCjs.writeFile = was;
    syncBuiltinESMExports();
  }
  clear();
});

test("the trailing poke's timer never keeps a process alive (unref)", () => {
  const dir = tempDir("refresh-poke-unref-");
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { pokeRefresh } from ${JSON.stringify(new URL("../src/refresh-poke.mjs", import.meta.url).href)}; pokeRefresh("act"); pokeRefresh("act");`],
  { env: { ...process.env, [POKE_DIR_ENV]: dir }, encoding: "utf8", timeout: 30_000 });
  const ms = Date.now() - t0;
  assert.equal(r.status, 0, r.stderr);
  assert.ok(ms < POKE_WINDOW_MS / 2, `a process that pokes twice and is done exits at once, not at the window's end (${ms} ms)`);
});

test("OFF: with the setting unset, a baked act commits as it always did and nothing is touched", async () => {
  off();
  clear();
  await act("stance", "oppose");
  await postIdea({ title: "A lamp by the steps", body: "For the late crossing." }, HOST, { now: Date.now(), env: ENV });
  await settle();
  assert.deepEqual(pokes(), [], "no poke, by any road");
});

test("A BAKED ACT COMMITS: the poke is left AFTER the commit, never inside the transaction", async () => {
  on();
  clear();
  let insideTheTransaction = null;
  await officeWrite(async (client) => {
    await insertAct(client, actRow("stance", "oppose"));
    await settle();                                   // every chance for an early poke to appear
    insideTheTransaction = pokes();
  }, { env: ENV });
  assert.deepEqual(insideTheTransaction, [], "while the act is written and not yet committed, nothing is said: a survey started then could read the store before the act is in it");
  assert.equal(await appears("act"), true, "once it has committed, the poke is there");
  assert.deepEqual(pokes(), ["act"]);
  clear();
  // through a real door: an idea post
  await postIdea({ title: "A bench by the quay", body: "Somewhere to watch the ferry from." }, HOST, { now: Date.now(), env: ENV });
  assert.equal(await appears("act"), true, "an idea posted through the office's own door leaves the same poke");
  clear();
});

// Holds the COMMIT the office sends on `client` for `ms`, and answers with what the poke directory held at that moment; `fail` makes the COMMIT fail (rolled back).
function atCommit(client, { ms = 400, fail = false } = {}) {
  const own = Object.prototype.hasOwnProperty.call(client, "query"), query = client.query;
  const seen = { pokes: null };
  client.query = async function (sql, ...rest) {
    if (typeof sql === "string" && /^\s*COMMIT\b/i.test(sql)) {
      await new Promise((ok) => setTimeout(ok, ms));   // every chance for a poke made before the COMMIT to appear
      seen.pokes = pokes();
      if (fail) throw new Error("the commit failed");
    }
    return query.call(this, sql, ...rest);
  };
  seen.restore = () => { if (own) client.query = query; else delete client.query; };
  return seen;
}

test("THE POKE COMES AFTER COMMIT (D3): none is there while the COMMIT is on its way, and a transaction whose COMMIT fails leaves none", async () => {
  on();
  clear();
  let seen = null;
  try {
    await officeWrite(async (client) => { seen = atCommit(client); await insertAct(client, actRow("stance", "oppose")); }, { env: ENV });
  } finally { seen?.restore(); }
  assert.deepEqual(seen.pokes, [], "at the moment the COMMIT was sent, no poke: a survey then would read a store without the act");
  assert.equal(await appears("act"), true, "after it, the poke");
  clear();
  seen = null;
  try {
    await assert.rejects(officeWrite(async (client) => { seen = atCommit(client, { fail: true }); await insertAct(client, actRow("stance", "oppose")); }, { env: ENV }), /the commit failed/);
  } finally { seen?.restore(); }
  await settle();
  assert.deepEqual(pokes(), [], "rolled back at its COMMIT: nothing committed, nothing to survey");
});

test("THE POKE NEVER DELAYS ITS CALLER (D3): with the poke directory's write slow, officeWrite returns in its usual time and pokeRefresh at once", async () => {
  on();
  clear();
  const usual = Date.now();
  await act("stance", "oppose");
  const usualMs = Date.now() - usual;
  assert.equal(await appears("act"), true);
  clear();
  const was = fsCjs.writeFile;
  fsCjs.writeFile = (path, ...rest) => (String(path).startsWith(POKES)
    ? setTimeout(() => was(path, ...rest), 3000)   // a slow disk, or a hung mount: the poke's file call takes three seconds
    : was(path, ...rest));
  syncBuiltinESMExports();
  try {
    const t0 = Date.now();
    await act("stance", "oppose");
    const ms = Date.now() - t0;
    assert.ok(ms < 1000, `officeWrite took ${ms} ms with the poke's write held three seconds (its usual time here: ${usualMs} ms): it waited for the poke`);
    assert.deepEqual(pokes(), [], "and it returned before the poke was there");
    __resetPokeWindowForTest();
    const t1 = Date.now();
    assert.equal(pokeRefresh("pen"), true);
    assert.ok(Date.now() - t1 < 50, "pokeRefresh answers at once");
    assert.deepEqual(pokes(), []);
    for (let i = 0; i < 80 && pokes().length < 2; i++) await new Promise((ok) => setTimeout(ok, 50));
    assert.deepEqual(pokes(), ["act", "pen"], "the slow writes land later, on their own");
  } finally {
    fsCjs.writeFile = was;
    syncBuiltinESMExports();
  }
  clear();
});

test("only the classes the baked site is made from: each of them pokes; a say, a walk, a take and a bug leave none", async () => {
  on();
  clear();
  for (const [cls, action] of [[CLASS_VOICE, "say"], [CLASS_MOVE, "walk"], ["holding", "take"], ["bug", "post"], ["appearance", "describe"]]) await act(cls, action);
  await settle();
  assert.deepEqual(pokes(), [], "none of these is in the key, so none is a reason to survey");
  for (const cls of BAKED_ACT_CLASSES) {
    await act(cls, "post");
    assert.equal(await appears("act"), true, `an act of class ${cls} pokes`);
    clear();
  }
  assert.deepEqual([...BAKED_ACT_CLASSES].sort(), ["event", "idea", "quest", "stance"], "the list is the token's own (src/baked-store-as-of.mjs): what moves the key is what pokes");
});

test("A WRITE THAT IS ROLLED BACK leaves no poke, and no mark for the next write on that connection to pay", async () => {
  on();
  clear();
  await assert.rejects(officeWrite(async (client) => {
    await insertAct(client, actRow("stance", "oppose"));
    throw Object.assign(new Error("the door refused"), { code: 409, defect: "refused" });
  }, { env: ENV }), /the door refused/);
  await settle();
  assert.deepEqual(pokes(), [], "nothing committed, nothing to survey");
  // the pool hands the same few connections round: a say on each of them must not pay for the stance that was rolled back
  for (let i = 0; i < 8; i++) await act(CLASS_VOICE, "say");
  await settle();
  assert.deepEqual(pokes(), [], "the rolled-back mark went with the rollback");
});

// ── the pen: a commit landed on the town's main ───────────────────────────────

const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: "pipe" }).trim();
function town(name) {
  const origin = join(scratch, `${name}-origin.git`);
  const clone = join(scratch, `${name}-clone`);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], { stdio: "pipe" });
  execFileSync("git", ["clone", "-q", origin, clone], { stdio: "pipe" });
  git(clone, "config", "user.name", "fixture"); git(clone, "config", "user.email", "fixture@postmark.invalid");
  git(clone, "config", "core.autocrlf", "false");
  writeFileSync(join(clone, "README.md"), "a town\n");
  git(clone, "add", "-A"); git(clone, "commit", "-qm", "the town"); git(clone, "push", "-q", "origin", "HEAD:main");
  git(clone, "branch", "--set-upstream-to=origin/main");
  return { origin, clone };
}

test("THE PEN LANDS A COMMIT: the poke is left once origin/main holds it; a commit that stayed in the clone leaves none", async () => {
  const pushWas = process.env.TOWN_PUSH;
  try {
    on();
    clear();
    // not pushed: the commit is only in this clone, and the box's refresh reads the town from its remote
    delete process.env.TOWN_PUSH;
    const local = town("local");
    writeFileSync(join(local.clone, "note.md"), "a local write\n");
    const kept = penCommit(local.clone, [join(local.clone, "note.md")], "a write that stays here");
    assert.match(String(kept), /^[0-9a-f]{40}$/);
    await settle();
    assert.deepEqual(pokes(), [], "nothing the refresh can see moved, so nothing is said");

    process.env.TOWN_PUSH = "1";
    const t = town("pushed");
    writeFileSync(join(t.clone, "note.md"), "a landed write\n");
    const sha = penCommit(t.clone, [join(t.clone, "note.md")], "a write that lands");
    assert.equal(git(t.origin, "rev-parse", "main"), sha, "the commit is on the remote's main");
    assert.equal(await appears("pen"), true, "and the pen's poke is left");
    assert.deepEqual(pokes(), ["pen"]);
    clear();

    // a save that changes nothing commits nothing, lands nothing and pokes nothing
    assert.equal(penCommit(t.clone, [join(t.clone, "note.md")], "nothing to say"), null);
    await settle();
    assert.deepEqual(pokes(), []);

    // off: the same landing with the setting unset is the landing it always was
    off();
    writeFileSync(join(t.clone, "note.md"), "another landed write\n");
    const again = penCommit(t.clone, [join(t.clone, "note.md")], "a write that lands, trigger off");
    assert.equal(git(t.origin, "rev-parse", "main"), again);
    await settle();
    assert.deepEqual(pokes(), []);
  } finally {
    if (pushWas === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = pushWas;
  }
});
