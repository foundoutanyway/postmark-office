// world-line.test.mjs — THE WORLD'S LIVE LINE: the server prints on a line of its own, and `main` is where work is merged.
//
//   node --test test/world-line.test.mjs
//
// The real settlement script in the bottle (test/helpers/settlement-bottle.mjs), the real pen, and real git throughout.
// The one stand-in is GitHub's API, for tools/world-ship.mjs.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { GIT_ENV, OFFICE, SETTLEMENT, SH_OK, bottle, cross, g } from "./helpers/settlement-bottle.mjs";
import { CONTAINMENT, PRINTED, bringBack } from "../deploy/world-bring-back.mjs";
import { fetchMainArgs, lineOf } from "../src/clone-line.mjs";
import { damagedClones } from "./helpers/damaged-clones.mjs";
import { penCommit } from "../src/write.mjs";
import { ensureDraftCheckout } from "../src/world-branches.mjs";
import { DERIVED, REGISTRY_REL } from "../world2/tools/settlement-printout.mjs";
import { GROUND_WELCOMES_REL } from "../src/world-pins/tools/ground-welcomes.mjs";
import { REPO, nearSettlement, ship } from "../tools/world-ship.mjs";
import { bodyFor, isBringBackWarning, titleFor } from "../deploy/settlement-escalate.mjs";

const skip = !SH_OK && "no POSIX sh";
const root = mkdtempSync(join(tmpdir(), "world-line-"));
after(() => rmSync(root, { recursive: true, force: true }));
const TAG = `settlement/S${SETTLEMENT}`, why = (r) => `exit ${r.res.status}\n${r.res.stderr}`;
const sh = (...a) => spawnSync("sh", a, { encoding: "utf8", env: { ...process.env, ...GIT_ENV } });
const follow = (clone, line = "live") => { const r = sh(join(OFFICE, "deploy", "world-line.sh"), clone, line); assert.equal(r.status, 0, r.stderr); return r.stdout; };
let n = 0;
const cloneOf = (origin) => { const d = join(root, `c${++n}`); execFileSync("git", ["clone", "-q", origin, d], { stdio: "ignore" }); return d; };
/** Somebody's work, merged into a branch of GitHub's: `files` is path → text, or null to remove. */
function lands(origin, branch, files, subject = "work") {
  const d = cloneOf(origin);
  g(d, "checkout", "-q", "-B", "w", `origin/${branch}`);
  for (const [p, text] of Object.entries(files)) { if (text === null) g(d, "rm", "-q", p); else { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), text); g(d, "add", p); } }
  g(d, "commit", "-qm", subject); g(d, "push", "-q", "origin", `w:refs/heads/${branch}`);
  return g(d, "rev-parse", "w");
}
const show = (origin, ref, path) => { try { return g(origin, "show", `${ref}:${path}`); } catch { return null; } };
const holds = (origin, a, b) => spawnSync("git", ["-C", origin, "merge-base", "--is-ancestor", a, b]).status === 0;

/** A bottle whose World keeps a live line, with the office's clone and the settlement's following it. */
function lined(opts) {
  const b = bottle({ suiteRed: false, ...opts });
  g(b.origin, "branch", "live", "main");
  follow(b.worldClone);
  const clone = cloneOf(b.origin); follow(clone);
  return { ...b, clone, cross: (env = {}) => cross(b, { SETTLEMENT_CLONE: clone, ...env }) };
}

// ── the settlement ────────────────────────────────────────────────────────────────────────────────────────────

test("one settlement printed on the line is the same print as the ordinary one: tree, words, tag and record", { skip }, () => {
  const a = bottle({ suiteRed: false }), ordinary = cross(a);
  const b = lined(), onLine = b.cross();
  assert.equal(ordinary.res.status, 0, why(ordinary)); assert.equal(onLine.res.status, 0, why(onLine));
  const print = (o, ref) => ["%T", "%s", "%an"].map((f) => g(o, "log", "-1", `--format=${f}`, ref));
  assert.deepEqual(print(b.origin, "live"), print(a.origin, "main"));
  const said = ({ settlement, status, tag, record, harm, printout }) => ({ settlement, status, tag: tag.status, record: record.status, harm: harm.ok, printout: printout.status });
  assert.deepEqual(said(onLine.receipt), said(ordinary.receipt));
  assert.equal(onLine.receipt.world_to, g(b.origin, "rev-parse", "live"));
  assert.equal(g(b.origin, "rev-parse", `${TAG}^{commit}`), g(b.origin, "rev-parse", "live"));
  assert.equal(g(b.origin, "for-each-ref", "--format=%(contents)", `refs/tags/${TAG}`), g(a.origin, "for-each-ref", "--format=%(contents)", `refs/tags/${TAG}`));
  assert.equal(g(b.origin, "rev-parse", "main"), g(b.origin, "rev-parse", "live"), "and with nothing else merged, main is that very commit");
});

test("what is merged and not shipped never runs at a settlement, and the settled marks come back beside it", { skip }, () => {
  const b = lined();
  lands(b.origin, "main", { "tools/harm-gate.mjs": 'process.stdout.write(JSON.stringify({ ok: false, checks: [] }));process.exit(1);\n', "LOGOS/new.md": "a rule not live yet\n" });
  const run = b.cross();
  assert.equal(run.res.status, 0, why(run));
  assert.equal(run.receipt.harm.ok, true, "the gate that ran is the live one");
  assert.equal(show(b.origin, "live", "LOGOS/new.md"), null);
  assert.equal(show(b.origin, TAG, "LOGOS/new.md"), null);
  assert.equal(show(b.origin, "main", "LOGOS/new.md"), "a rule not live yet", "the work is still on main");
  assert.match(show(b.origin, "main", "WORLD/marks/alpha/one/mark.md"), /one/, "and so is what the settlement wrote");
  assert.equal(show(b.origin, "main", "WORLD/marks/alpha/old/mark.md"), null, "and what it removed is gone there too");
  assert.ok(holds(b.origin, "live", "main"));
  assert.equal(run.escalations, null);
});

test("the same mark changed on both: the settlement stands, main isn't touched, the file is named and a person is told", { skip }, () => {
  const b = lined(), mine = "---\nkind: sited\nby: alpha\n---\n\nold, in new words\n";
  const work = lands(b.origin, "main", { "WORLD/marks/alpha/old/mark.md": mine });
  const run = b.cross();
  assert.equal(run.res.status, 0, why(run));
  assert.equal(run.receipt.status, "published"); assert.equal(run.receipt.record.status, "recorded");
  assert.equal(g(b.origin, "rev-parse", `${TAG}^{commit}`), g(b.origin, "rev-parse", "live"));
  assert.equal(g(b.origin, "rev-parse", "main"), work, "main keeps what was merged");
  assert.equal(show(b.origin, "main", "WORLD/marks/alpha/old/mark.md"), mine.trim());
  assert.equal(show(b.origin, "live", "WORLD/marks/alpha/old/mark.md"), null, "live keeps what was settled");
  const receipt = JSON.parse(readFileSync(join(b.office, "world-bring-back.json"), "utf8"));
  assert.deepEqual([receipt.status, receipt.files], ["conflict", ["WORLD/marks/alpha/old/mark.md"]]);
  assert.match(run.escalations, /^FILED bring-back$/m);
  // a person settles it, by merging the line into main; then it is over
  const d = cloneOf(b.origin); g(d, "checkout", "-q", "main");
  spawnSync("git", ["-C", d, "merge", "-q", "-s", "resolve", "origin/live"], { env: { ...process.env, ...GIT_ENV } });
  assert.equal(readFileSync(join(d, "WORLD/marks/alpha/one/mark.md"), "utf8").includes("new words"), false, "the way the alarm names keeps the two marks apart");
  mkdirSync(join(d, "WORLD/marks/alpha/old"), { recursive: true }); writeFileSync(join(d, "WORLD/marks/alpha/old/mark.md"), mine); g(d, "add", "-A"); g(d, "commit", "-qm", "both read"); g(d, "push", "-q", "origin", "main");
  assert.equal(bringBack(b.clone).status, "held");
});

test("a merge into main while a settlement runs no longer races it; a ship does, as a merge did", { skip }, () => {
  const run = lined({ raceMain: true }).cross();
  assert.equal(run.res.status, 0, why(run));
  const b = lined();
  writeFileSync(join(b.origin, "hooks", "pre-receive"), `#!/bin/sh\nwhile read o n r; do [ "$r" = refs/heads/live ] && [ ! -e "${b.root.replace(/\\/g, "/")}/raced" ] && { touch "${b.root.replace(/\\/g, "/")}/raced"; exit 1; }; done\nexit 0\n`, { mode: 0o755 });
  const lost = b.cross();
  assert.equal(lost.res.status, 2, why(lost)); assert.equal(lost.receipt.status, "race");
  const again = b.cross();
  assert.equal(again.res.status, 0, why(again));
});

test("two clones that follow different lines stop the settlement before it reads anything, and a person is rung", { skip }, () => {
  const b = lined(), run = cross(b); // a clone made anew follows main
  assert.equal(run.res.status, 1); assert.equal(run.after, run.before);
  assert.equal(run.receipt?.status, "refused", "a receipt"); assert.match(run.receipt.detail, /the settlement's clone follows main and the office's World clone live/);
  assert.match(run.escalations ?? "", /^FILED lines$/m); assert.match(run.history ?? "", /"refused"/, "and a line in the history");
  assert.deepEqual(run.stubs.filter((s) => !s.startsWith("settlement-escalate")), [], "nothing else was asked");
  assert.equal(titleFor("lines"), "settlement refusal: lines"); assert.match(bodyFor("lines", run.receipt), /THE SETTLEMENT DID NOT RUN, AND NOTHING IS LOST/);
});

test("a dry run names what it would bring back, and moves nothing", { skip }, () => {
  const b = lined(), run = b.cross({ SETTLEMENT_DRY: "1" });
  assert.equal(run.res.status, 0, why(run)); assert.equal(run.after, run.before);
  assert.ok(run.receipt.withheld.includes("bringing live back into the World's main"), JSON.stringify(run.receipt.withheld));
  assert.equal(existsSync(join(b.office, "world-bring-back.json")), false);
});

// ── a clone's own setting, and the pen ────────────────────────────────────────────────────────────────────────

function pair() {
  const seed = join(root, `s${++n}`); mkdirSync(seed, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", seed]); writeFileSync(join(seed, "a.txt"), "1\n"); g(seed, "add", "-A"); g(seed, "commit", "-qm", "one");
  const origin = join(root, `o${n}.git`); execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]); g(seed, "push", "-q", origin, "main", "main:refs/heads/live", "main:refs/heads/draft/x");
  return { origin, clone: cloneOf(origin) };
}

test("a clone says which line it follows, and one without the setting follows main", { skip }, () => {
  const { origin, clone } = pair();
  assert.equal(lineOf(clone), "main"); assert.deepEqual(fetchMainArgs(clone), ["fetch", "-q", "origin", "main"]);
  const other = cloneOf(origin); assert.match(follow(other), /follows live/);
  assert.equal(lineOf(other), "live");
  const work = lands(origin, "main", { "a.txt": "work\n" }), settled = lands(origin, "live", { "b.txt": "settled\n" });
  g(other, "fetch", "-q", "--prune", "origin");
  assert.equal(g(other, "rev-parse", "origin/main"), settled, "what it calls origin/main is the live line");
  assert.notEqual(g(other, "rev-parse", "origin/main"), work);
  assert.ok(g(other, "rev-parse", "origin/draft/x"), "the other branches still come");
  follow(other, "main"); assert.equal(lineOf(other), "main"); assert.equal(g(other, "rev-parse", "origin/main"), work, "and back again");
  const own = cloneOf(origin); g(own, "config", "--add", "remote.origin.fetch", "+refs/notes/*:refs/notes/*");
  const was = g(own, "config", "--get-regexp", "^remote\\."); follow(own); follow(own); assert.doesNotMatch(g(own, "config", "--get-all", "remote.origin.fetch"), /notes/); follow(own, "main");
  assert.equal(g(own, "config", "--get-regexp", "^remote\\."), was, "and the way back gives the clone its own settings, whatever they were");
  assert.notEqual(sh(join(OFFICE, "deploy", "world-line.sh"), other, "nowhere").status, 0);
  assert.equal(lineOf(other), "main", "a line GitHub doesn't have changes nothing");
  g(clone, "config", "remote.origin.push", "HEAD:refs/heads/x"); assert.throws(() => lineOf(clone), /doesn't know/, "never a guess");
});

test("somebody else's clone is never given a line: git's own refusal stands, and nothing in it changes", { skip }, () => {
  const { origin, clone } = pair(), was = [readFileSync(join(clone, ".git", "config"), "utf8"), g(clone, "rev-parse", "origin/main")];
  // git's own way of playing another account in a test. The made-up GitHub is let through, or the refusal would be about that one
  const safe = join(root, `safe-${++n}`); execFileSync("git", ["config", "--file", safe, "safe.directory", origin]);
  const env = { ...process.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: "1", GIT_CONFIG_GLOBAL: safe, GIT_CONFIG_SYSTEM: "/dev/null" };
  for (const line of ["live", "main"]) {
    const r = spawnSync("sh", [join(OFFICE, "deploy", "world-line.sh"), clone, line], { encoding: "utf8", env });
    assert.notEqual(r.status, 0, line); assert.ok(r.stderr.includes(`dubious ownership in repository at '${clone}'`), r.stderr); assert.equal(r.stdout, "");
  }
  assert.deepEqual([readFileSync(join(clone, ".git", "config"), "utf8"), g(clone, "rev-parse", "origin/main")], was);
});

test("the shared pen lands on the line, also after losing a race, and never on main", { skip }, () => {
  const { origin, clone } = pair(); follow(clone);
  const main = g(origin, "rev-parse", "main"), was = process.env.TOWN_PUSH;
  process.env.TOWN_PUSH = "1";
  try {
    writeFileSync(join(clone, "save.txt"), "one\n"); const one = penCommit(clone, [join(clone, "save.txt")], "save one");
    assert.equal(g(origin, "rev-parse", "live"), one);
    lands(origin, "live", { "theirs.txt": "x\n" });
    writeFileSync(join(clone, "save.txt"), "two\n"); const two = penCommit(clone, [join(clone, "save.txt")], "save two");
    assert.equal(g(origin, "rev-parse", "live"), two); assert.equal(show(origin, "live", "theirs.txt"), "x");
  } finally { if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was; }
  assert.equal(g(origin, "rev-parse", "main"), main);
});

test("a clone whose own .git is damaged says nothing, never main: every place that asks stops, and the repository around it is left alone", { skip }, async (t) => {
  const { origin } = pair(), make = (at) => { execFileSync("git", ["clone", "-q", origin, at], { stdio: "ignore" }); follow(at); };
  const d = damagedClones(join(root, `d${++n}`), make), around = () => [g(d.inside, "rev-parse", "HEAD"), readFileSync(join(d.inside, "kept.txt"), "utf8"), g(d.inside, "config", "--list", "--local")];
  t.after(d.heal); writeFileSync(join(d.inside, "not-added.txt"), "1\n"); const before = around();
  assert.ok(d.all.length >= 8);
  for (const [name, at] of d.all) {
    assert.throws(() => lineOf(at), /can't be read as a clone/, name); assert.throws(() => fetchMainArgs(at), /can't be read as a clone/, name); assert.throws(() => bringBack(at), /can't be read as a clone/, name);
    for (const args of [["--say", at], [at], [at, "main"], [at, "live"]]) { const r = sh(join(OFFICE, "deploy", "world-line.sh"), ...args); assert.deepEqual([r.status, r.stdout], [2, ""], `${name}: ${args}`); }
    const reset = sh(join(OFFICE, "deploy", "shadow-refs-reset.sh"), at); assert.notEqual(reset.status, 0, name);
    await assert.rejects(ship({ world: at, api: async () => { throw new Error("GitHub was asked"); }, covers: async () => {}, clock: NOON }), /can't be read as a clone/, name);
  }
  assert.deepEqual(around(), before); assert.ok(existsSync(join(d.inside, "not-added.txt")), "nothing was cleaned away around them");
  // a linked worktree's .git is a file, and the pens work in such ones: it says what its clone says
  const whole = cloneOf(origin); follow(whole); const tree = join(root, `t${++n}`); g(whole, "worktree", "add", "-q", "--detach", tree, "origin/main");
  assert.equal(lineOf(tree), "live"); assert.equal(sh(join(OFFICE, "deploy", "world-line.sh"), "--say", tree).stdout, "live\n");
});

test("a settlement whose own clone or the office's can't be read stops, with a receipt and a ring; it never prints on main instead", { skip }, (t) => {
  for (const which of ["office", "settlement", "both"]) {
    const b = lined(), d = damagedClones(join(root, `d${++n}`), (at) => { execFileSync("git", ["clone", "-q", b.origin, at], { stdio: "ignore" }); follow(at); }); t.after(d.heal);
    const bad = d.all.find(([name]) => name === "HEAD gone")[1], run = b.cross({ ...(which !== "settlement" ? { WORLD_CLONE: bad } : {}), ...(which !== "office" ? { SETTLEMENT_CLONE: bad } : {}) });
    assert.equal(run.res.status, 1, which); assert.equal(run.after, run.before); assert.equal(run.receipt?.status, "refused"); assert.match(run.receipt.detail, /can't be read/); assert.match(run.escalations ?? "", /^FILED lines$/m);
  }
  assert.match(bodyFor("lines", { status: "refused", detail: "x" }), /Can't be read:\*\* that clone's own `\.git` is damaged[^]*isn't cloned by hand[^]*`deploy\/DEPLOY\.md` step 2c/, "whoever is rung is told what to do about this one too");
  // no clone of its own yet, and the office's can't be read: none is made from the repository around it
  const c = lined(), around = damagedClones(join(root, `d${++n}`), (at) => execFileSync("git", ["clone", "-q", c.origin, at], { stdio: "ignore" })), none = join(root, `none-${n}`); t.after(around.heal);
  g(around.inside, "remote", "set-url", "origin", around.inside); // one that would answer
  const first = c.cross({ SETTLEMENT_CLONE: none, WORLD_CLONE: around.all.find(([name]) => name === "HEAD gone")[1] });
  assert.equal(first.res.status, 1); assert.equal(existsSync(none), false); assert.equal(first.receipt?.status, "refused"); assert.match(first.escalations ?? "", /^FILED lines$/m);
  // today's settlement, on main, with an office clone that can't be read: it stops too, where until now it would have gone on
  const b = bottle({ suiteRed: false }), d = damagedClones(join(root, `d${++n}`), (at) => execFileSync("git", ["clone", "-q", b.origin, at], { stdio: "ignore" })); t.after(d.heal);
  const own = cloneOf(b.origin), run = cross(b, { SETTLEMENT_CLONE: own, WORLD_CLONE: d.all.find(([name]) => name === "HEAD gone")[1] });
  assert.equal(run.res.status, 1); assert.match(run.escalations ?? "", /^FILED lines$/m);
});

test("a process that was up before the setting hears of it", { skip }, () => {
  const { origin, clone } = pair(), was = process.env.TOWN_PUSH; process.env.TOWN_PUSH = "1";
  try {
    writeFileSync(join(clone, "save.txt"), "one\n"); penCommit(clone, [join(clone, "save.txt")], "before"); assert.deepEqual(fetchMainArgs(clone), ["fetch", "-q", "origin", "main"]);
    g(origin, "update-ref", "refs/heads/live", "main"); follow(clone);
    lands(origin, "live", { "theirs.txt": "x\n" }); // so the pen loses a race and has to fetch the line
    writeFileSync(join(clone, "save.txt"), "two\n"); const two = penCommit(clone, [join(clone, "save.txt")], "after");
    assert.equal(g(origin, "rev-parse", "live"), two);
  } finally { if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was; }
});

test("after a bring-back the clone still calls the live line main, so a law nobody shipped can't reach it", { skip }, () => {
  const { origin, clone } = pair(), was = process.env.TOWN_PUSH; process.env.TOWN_PUSH = "1";
  const save = (n) => { writeFileSync(join(clone, "save.txt"), `${n}\n`); penCommit(clone, [join(clone, "save.txt")], `save ${n}`); };
  const at = lands(origin, "main", { "LOGOS/law.md": "the law that is live\n" }); g(origin, "update-ref", "refs/heads/live", at);
  try {
    follow(clone); g(clone, "checkout", "-q", "-B", "main", "origin/main");
    lands(origin, "main", { "LOGOS/law.md": "a law nobody shipped\n" }); save(1);
    assert.deepEqual([bringBack(clone).status, g(clone, "rev-parse", "origin/main")], ["brought", g(origin, "rev-parse", "live")], "origin/main is the live line, right after the push");
    // whatever git does on a push to an address it knows: the clone is never the one that pushes, and its credentials go along
    g(clone, "config", "credential.helper", "!kept"); const seen = join(root, `push-${++n}`), shim = join(root, `shim-${n}`); mkdirSync(shim);
    const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), path = process.env.PATH;
    writeFileSync(join(shim, "git"), `#!/bin/sh\ncase " $* " in *" push "*) echo "$*" >> "${seen}";; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    lands(origin, "live", { "settled.txt": "x\n" }); process.env.PATH = `${shim}:${path}`; let r; try { r = bringBack(clone); } finally { process.env.PATH = path; }
    assert.equal(r.status, "brought"); const pushed = readFileSync(seen, "utf8");
    assert.ok(!pushed.includes(clone) && pushed.includes("credential.helper=!kept"), pushed); g(clone, "config", "--unset", "credential.helper");
    save(2); bringBack(clone);
    // GitHub can't be reached just when a draft's seat is made ready, and that moves the clone's main to what it calls origin/main
    const url = g(clone, "remote", "get-url", "origin"); g(clone, "remote", "set-url", "origin", `${url}.gone`);
    try { ensureDraftCheckout(clone, "somebody"); } catch { /* the seat is not the question */ } finally { g(clone, "remote", "set-url", "origin", url); }
    g(clone, "checkout", "-q", "main"); save(3);
  } finally { if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was; }
  assert.equal(show(origin, "live", "LOGOS/law.md"), "the law that is live"); assert.equal(show(origin, "live", "save.txt"), "3");
  assert.equal(show(origin, "main", "LOGOS/law.md"), "a law nobody shipped");
});

test("after every bring-back it looks where origin/main stands: off the live line it is put back, and that rings", { skip }, () => {
  const { origin, clone } = pair(), name = "refs/remotes/origin/main", stands = () => g(clone, "rev-parse", name), live = () => g(origin, "rev-parse", "live");
  const astray = () => { g(clone, "fetch", "-q", "--refmap=", "origin", "main"); g(clone, "update-ref", name, g(origin, "rev-parse", "main")); };
  follow(clone); lands(origin, "main", { "law.md": "nobody shipped this\n" }); lands(origin, "live", { "s.txt": "settled\n" });
  // moved by hand just before the push, as a git with new habits would
  let r = bringBack(clone, { between: astray });
  assert.equal(r.status, "failed"); assert.match(r.detail, /origin\/main stood on [0-9a-f]{12}, which isn't live; it is back on/); assert.ok(isBringBackWarning(r)); assert.match(bodyFor("bring-back", r), /that nobody shipped for live/);
  assert.equal(stands(), live()); assert.equal(show(origin, "main", "s.txt"), "settled", "and what is live did come back"); assert.doesNotMatch(bodyFor("bring-back", r), /marks did come back/, "which the alarm can't know: a conflict rings with it too");
  // a git whose own default is another kind of commit id: the repository that pushes is made like the clone
  lands(origin, "live", { "h.txt": "x\n" }); const hash = process.env.GIT_DEFAULT_HASH; process.env.GIT_DEFAULT_HASH = "sha256";
  try { assert.equal(bringBack(clone).status, "brought"); } finally { if (hash === undefined) delete process.env.GIT_DEFAULT_HASH; else process.env.GIT_DEFAULT_HASH = hash; }
  assert.equal(bringBack(clone).status, "held", "the next one is quiet");
  astray(); r = bringBack(clone); assert.equal(r.status, "failed", "also when there was nothing to bring"); assert.equal(stands(), live());
  // a dry run changes nothing, this neither
  astray(); const off = stands(); assert.equal(bringBack(clone, { dryRun: true }).status, "held"); assert.equal(stands(), off); bringBack(clone);
  // the line itself went on meanwhile, and somebody fetched: that is no alarm
  lands(origin, "live", { "s.txt": "two\n" });
  assert.equal(bringBack(clone, { between: () => { lands(origin, "live", { "t.txt": "three\n" }); g(clone, "fetch", "-q", "origin"); } }).status, "brought"); assert.equal(stands(), live());
});

test("bringing back: nothing to do, a step forward, a merge, a race, and a clone that follows main", { skip }, () => {
  const { origin, clone } = pair();
  assert.deepEqual(bringBack(clone), { status: "main" });
  follow(clone); assert.equal(bringBack(clone).status, "held");
  const settled = lands(origin, "live", { "b.txt": "settled\n" });
  assert.equal(bringBack(clone, { dryRun: true }).status, "would-bring"); assert.notEqual(g(origin, "rev-parse", "main"), settled);
  assert.deepEqual([bringBack(clone).merged, g(origin, "rev-parse", "main")], [false, settled]);
  lands(origin, "main", { "c.txt": "work\n" }); lands(origin, "live", { "d.txt": "more\n" });
  const files = g(clone, "status", "--porcelain"), head = g(clone, "rev-parse", "HEAD");
  let raced = false;
  const r = bringBack(clone, { between: () => { if (!raced) { raced = true; lands(origin, "main", { "e.txt": "raced\n" }); } } });
  assert.deepEqual([r.status, r.merged], ["brought", true]);
  assert.deepEqual(["b.txt", "c.txt", "d.txt", "e.txt"].map((p) => show(origin, "main", p)), ["settled", "work", "more", "raced"], "nothing is lost on the way");
  assert.deepEqual([g(clone, "status", "--porcelain"), g(clone, "rev-parse", "HEAD")], [files, head], "the clone's files and branch stay");
  lands(origin, "live", { "f.txt": "x\n" });
  const never = bringBack(clone, { between: () => lands(origin, "main", { [`r${++n}.txt`]: "again\n" }) });
  assert.equal(never.status, "failed"); assert.match(never.detail, /after 3 tries/);
});

test("a mark removed and a similar one added is no rename: a change to the first never lands in the second", { skip }, () => {
  const { origin, clone } = pair(), text = (l) => `---\nkind: sited\n---\n\n${Array.from({ length: 12 }, (_, i) => `line ${i}`).join("\n")}\n${l}\n`;
  const at = lands(origin, "main", { "WORLD/marks/a/mark.md": text("last") }); g(origin, "update-ref", "refs/heads/live", at); follow(clone);
  const work = lands(origin, "main", { "WORLD/marks/a/mark.md": text("last").replace("line 2", "words for a, and only a") });
  lands(origin, "live", { "WORLD/marks/a/mark.md": null, "WORLD/marks/b/mark.md": text("last") });
  const r = bringBack(clone);
  assert.deepEqual([r.status, r.files, g(origin, "rev-parse", "main")], ["conflict", ["WORLD/marks/a/mark.md"], work]);
});

test("the same file changed on both: apart it is merged, on the same lines it is named, and a mode, a binary or a removal is never guessed", { skip }, () => {
  const { origin, clone } = pair(), ten = (a, b) => `${a}\n${Array.from({ length: 8 }, (_, i) => i).join("\n")}\n${b}\n`;
  const at = lands(origin, "main", { "one.txt": ten("a", "b"), "two.txt": "x\n", "gone.txt": "g\n", "é b.txt": "u\n", "bin": "\0a" }); g(origin, "update-ref", "refs/heads/live", at); follow(clone);
  lands(origin, "main", { "one.txt": ten("A", "b"), "two.txt": "same\n" }); lands(origin, "live", { "one.txt": ten("a", "B"), "two.txt": "same\n", "é b.txt": null });
  assert.equal(bringBack(clone).status, "brought");
  assert.deepEqual([show(origin, "main", "one.txt"), show(origin, "main", "two.txt"), show(origin, "main", "é b.txt")], [ten("A", "B").trim(), "same", null]);
  const main = lands(origin, "main", { "gone.txt": "changed\n", bin: "\0b", "new.txt": "mine\n" }); lands(origin, "live", { "gone.txt": null, bin: "\0c", "new.txt": "theirs\n" });
  const r = bringBack(clone);
  assert.deepEqual([r.status, [...r.files].sort(), g(origin, "rev-parse", "main")], ["conflict", ["bin", "gone.txt", "new.txt"], main]);
});

test("a file on one side and a folder of that name on the other are named, and neither is lost", { skip }, () => {
  for (const [mine, theirs] of [[{ "STATE/log": "a file\n" }, { "STATE/log/one.json": "1\n" }], [{ "STATE/log/one.json": "1\n" }, { "STATE/log": "a file\n" }], [{ "x/y/z/deep.md": "1\n" }, { "x/y": "a file\n" }]]) {
    const { origin, clone } = pair(); follow(clone);
    const main = lands(origin, "main", mine); lands(origin, "live", theirs); const r = bringBack(clone);
    assert.deepEqual([r.status, r.files, g(origin, "rev-parse", "main")], ["conflict", [Object.keys(mine).concat(Object.keys(theirs)).sort((a, b) => a.length - b.length)[0]], main]);
  }
  // and where the line itself turned the file into a folder, there is nothing to settle
  const { origin, clone } = pair(), at = lands(origin, "main", { "n": "1\n" }); g(origin, "update-ref", "refs/heads/live", at); follow(clone);
  lands(origin, "main", { "w.txt": "work\n" }); lands(origin, "live", { "n": null }); lands(origin, "live", { "n/one": "2\n" });
  assert.equal(bringBack(clone).status, "brought"); assert.deepEqual([show(origin, "main", "n/one"), show(origin, "main", "w.txt")], ["2", "work"]);
});

/** A World whose fold makes the list as the real one does: one row per mark, and a count. */
const FOLD = (row) => `import { readdirSync } from "node:fs";\nif (process.env.TOWN_PUSH || process.env.GIT_DIR) throw new Error("it was given settings of ours");\nexport const loadMarks = (d) => readdirSync(d).sort();\nexport const containmentMap = (m) => ({ count: m.length, marks: m.map((id) => (${row})) });\n`;
const LIST = (ids, extra = {}) => `${JSON.stringify({ count: ids.length, marks: ids.map((id) => ({ id, ...extra })) }, null, 2)}\n`;
function listed() {
  const p = pair(), ids = Array.from({ length: 12 }, (_, i) => `m${10 + i}`), file = (id) => `WORLD/marks/${id}/mark.md`;
  const at = lands(p.origin, "main", { "tools/marks-fold.mjs": FOLD("{ id }"), [CONTAINMENT]: LIST(ids), ...Object.fromEntries(ids.map((id) => [file(id), `${id}\n`])) });
  g(p.origin, "update-ref", "refs/heads/live", at); follow(p.clone);
  return { ...p, ids, adds: (branch, id, more = {}) => lands(p.origin, branch, { [file(id)]: `${id}\n`, [CONTAINMENT]: LIST([...ids, id].sort()), ...more }), list: () => `${show(p.origin, "main", CONTAINMENT)}\n` };
}

test("the list that counts itself is made again by the live fold, never merged by lines", { skip }, () => {
  const w = listed(); w.adds("main", "m105"); w.adds("live", "m205");
  process.env.TOWN_PUSH = "1"; let r; try { r = bringBack(w.clone); } finally { delete process.env.TOWN_PUSH; }
  assert.equal(r.status, "brought", JSON.stringify(r)); assert.equal(w.list(), LIST([...w.ids, "m105", "m205"].sort()), "14 marks, and it says 14");
  lands(w.origin, "live", { "s.txt": "a save\n" }); assert.equal(bringBack(w.clone).status, "brought"); assert.equal(JSON.parse(w.list()).count, 14, "a save that touches no mark leaves it");
});

test("only one side moved a mark: its list is taken, and no fold is asked", { skip }, () => {
  for (const [side, other] of [["main", "live"], ["live", "main"]]) {
    const w = listed(); lands(w.origin, "live", { "tools/marks-fold.mjs": "throw new Error('asked');\n" });
    w.adds(side, "m105"); lands(w.origin, other, { "other.txt": "1\n" });
    assert.equal(bringBack(w.clone).status, "brought", side); assert.equal(JSON.parse(w.list()).count, 13);
  }
});

test("when main's fold would answer differently, or its list is behind its marks, the list is named and nothing is pushed", { skip }, () => {
  const a = listed(), ids = [...a.ids, "m105"].sort(); a.adds("live", "m205");
  const main = lands(a.origin, "main", { "tools/marks-fold.mjs": FOLD("{ id, more: 1 }"), "WORLD/marks/m105/mark.md": "x\n", [CONTAINMENT]: LIST(ids, { more: 1 }) });
  const r = bringBack(a.clone); assert.deepEqual([r.status, r.files, g(a.origin, "rev-parse", "main")], ["conflict", [CONTAINMENT], main]); assert.match(r.detail, /main changed the fold, or its list is behind/);
  const b = listed(); b.adds("live", "m205"); lands(b.origin, "main", { "WORLD/marks/m105/mark.md": "x\n" }); assert.deepEqual(bringBack(b.clone).files, [CONTAINMENT]);
  const c = listed(); c.adds("live", "m205", { "tools/marks-fold.mjs": "export const loadMarks = () => { throw new Error('a mark it cannot read'); };\nexport const containmentMap = 1;\n" }); c.adds("main", "m105");
  assert.throws(() => bringBack(c.clone), /couldn't make WORLD\/containment\.json: .*a mark it cannot read/s);
});

test("what a settlement writes out of the store is never merged by lines, and the list of it is the printout's own", { skip }, () => {
  assert.deepEqual([...PRINTED, CONTAINMENT].sort(), [...DERIVED, REGISTRY_REL, GROUND_WELCOMES_REL, "WORLD/households.json"].sort());
  const ten = (a, b) => `${a}\n${Array.from({ length: 8 }, (_, i) => i).join("\n")}\n${b}\n`;
  for (const file of ["WORLD/world-state.json", "STATE/log/1.jsonl"]) {
    const { origin, clone } = pair(), at = lands(origin, "main", { [file]: ten("a", "b") }); g(origin, "update-ref", "refs/heads/live", at); follow(clone);
    const main = lands(origin, "main", { [file]: ten("A", "b") }); lands(origin, "live", { [file]: ten("a", "B") });
    const r = bringBack(clone); assert.deepEqual([r.status, r.files, g(origin, "rev-parse", "main")], ["conflict", [file], main]);
  }
});

test("the alarm is a warning with its own standing issue, and only over a receipt that says so", () => {
  assert.equal(titleFor("bring-back"), "settlement warning: bring-back");
  assert.ok(isBringBackWarning({ status: "conflict" }) && isBringBackWarning({ status: "failed" }) && !isBringBackWarning({ status: "brought" }) && !isBringBackWarning({ status: "published" }));
  const body = bodyFor("bring-back", { status: "conflict", files: ["WORLD/marks/a/mark.md"], at: "2026-12-31T00:00:00Z" });
  assert.match(body, /THE LIVE TOWN GOES ON, AND NOTHING IS LOST/); assert.match(body, /WORLD\/marks\/a\/mark\.md/);
  assert.match(body, /The World's lead, Darko or Wright, decides which text is right, and Postmark puts it in/);
});

// ── the ship ──────────────────────────────────────────────────────────────────────────────────────────────────

/** GitHub over a real bare repository: what it answers is git's own. `prs` is number → { merged?, sha?, base?, … }, filled by `prLands`. */
function hub(origin, { suite = "success", prs = {} } = {}) {
  const calls = [], repo = { full_name: REPO };
  const whole = (n, p) => ({ number: Number(n), merged: !!p.sha, merged_at: p.sha ? "x" : null, merge_commit_sha: p.sha ?? p.trial ?? null, mergeable: "mergeable" in p ? p.mergeable : true, head: { sha: p.head ?? "b".repeat(40) }, base: { ref: p.base ?? "main", repo } });
  const api = async (method, path, body) => {
    calls.push(`${method} ${path.replace(/^repos\/[^/]+\/[^/]+\//, "").split("?")[0]}`);
    let m;
    if ((m = /git\/ref\/heads\/(.+)$/.exec(path))) return { object: { sha: g(origin, "rev-parse", `refs/heads/${m[1]}`) } };
    if (/check-runs/.test(path)) return { check_runs: suite ? [{ id: 1, conclusion: "failure" }, { id: 2, conclusion: suite }] : [] };
    if ((m = /commits\/([0-9a-f]{40})\/pulls/.exec(path))) return Object.entries(prs).filter(([, p]) => p.sha === m[1] || p.seenAt === m[1]).map(([n, p]) => whole(n, p));
    if ((m = /pulls\/(\d+)$/.exec(path))) return whole(m[1], prs[m[1]] ?? {});
    if (method === "PATCH") { assert.equal(body.force, false); const cur = g(origin, "rev-parse", "refs/heads/live"); if (!holds(origin, cur, body.sha)) throw Object.assign(new Error("HTTP 422"), { status: 422 }); g(origin, "update-ref", "refs/heads/live", body.sha); return {}; }
    throw new Error(path);
  };
  return { api, calls };
}
const NOON = () => new Date("2026-12-31T12:00:00Z");
/** A town with somebody who ships from a clone of their own. */
function shipper() {
  const p = pair(), prs = {}, world = cloneOf(p.origin);
  const prLands = (n, subject = `Merge pull request #${n} from a/b`) => (prs[n] = { ...prs[n], sha: lands(p.origin, "main", { [`p${n}.txt`]: "1\n" }, subject) }).sha;
  const go = (o = {}, h = {}) => { const k = hub(p.origin, { prs, ...h }); return ship({ world, api: k.api, covers: async () => {}, go: true, clock: NOON, ...o }).then((r) => ({ ...r, calls: k.calls })); };
  const live = () => g(p.origin, "rev-parse", "live");
  const refused = async (re, o, h) => { const was = live(); await assert.rejects(go(o, h), re); assert.equal(live(), was, "and the line stays"); };
  const merge = async (n) => { prLands(n); };
  return { ...p, prs, world, prLands, go, live, refused, merge };
}

test("a ship moves the line to main's own commit, and names what goes live", { skip }, async () => {
  const w = shipper(), work = w.prLands(12);
  const look = await w.go({ go: false }); assert.deepEqual([look.shipped, look.prs], [false, [12]]); assert.notEqual(w.live(), work); assert.ok(!look.calls.some((c) => c.startsWith("PATCH")));
  assert.deepEqual([(await w.go()).shipped, w.live()], [true, work]);
  assert.equal((await w.go()).shipped, false, "a second time there is nothing to ship");
});

test("every step of main is accounted for: a squash, an edited title, a straight push", { skip }, async () => {
  const w = shipper(); let merged = 0; const merge = async (n) => { merged++; await w.merge(n); };
  w.prLands(5, "A better door (#5)"); w.prLands(6, "the title somebody wrote over GitHub's");
  await w.refused(/would also ship #5, #6/, { merge, pr: 7, reviewed: "abc" }); assert.equal(merged, 0);
  assert.deepEqual((await w.go({ go: false })).prs, [5, 6]);
  const pushed = lands(w.origin, "main", { "q.txt": "1\n" }, "Merge pull request #99 from a/b"); // its words claim a pull request that GitHub doesn't know
  await w.refused(new RegExp(`no pull request accounts for ${pushed.slice(0, 7)}.*Merge pull request #99.*--read ${pushed}`), { merge, pr: 7, reviewed: "abc", all: true }); assert.equal(merged, 0);
  await w.refused(/no pull request accounts for/); await w.refused(/no pull request accounts for/, { read: [pushed.slice(0, 8)] });
  w.prs[8] = { seenAt: pushed }; await w.refused(/no pull request accounts for/, {}); // an open pull request that holds the commit is no merge
  w.prs[8] = { seenAt: pushed, sha: pushed, base: "train/x" }; await w.refused(/no pull request accounts for/, {}); // nor is one merged somewhere else
  delete w.prs[8]; assert.deepEqual((await w.go({ read: [pushed] })).prs, [5, 6]); assert.equal(w.live(), pushed);
});

test("what the bring-back joined is known by making it again, never by its words", { skip }, async () => {
  const w = shipper(), c = cloneOf(w.origin); follow(c);
  w.prLands(5); lands(w.origin, "live", { "s.txt": "settled\n" }); assert.equal(bringBack(c).merged, true);
  assert.deepEqual((await w.go({ go: false })).prs, [5]);
  // the same two parents and the same words, with something slipped in
  const back = g(w.origin, "rev-parse", "main"), d = cloneOf(w.origin); g(d, "checkout", "-q", back); writeFileSync(join(d, "slipped.txt"), "x\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "--no-edit"); g(w.origin, "fetch", "-q", d, "HEAD"); g(w.origin, "update-ref", "refs/heads/main", g(d, "rev-parse", "HEAD"));
  await w.refused(/no pull request accounts for .*what is live comes back into main/);
});

test("a ship refuses, and the line stays: marks that aren't back, a red or missing suite, code the office doesn't run, a commit that isn't a step of main, a settlement near", { skip }, async () => {
  const w = shipper(); w.prLands(1);
  await w.refused(/is failure, not a success/, {}, { suite: "failure" });
  await w.refused(/is not there, not a success/, {}, { suite: null });
  await w.refused(/doesn't run this/, { covers: async () => { throw new Error("the office doesn't run this"); } });
  await w.refused(/isn't one of main's own steps/, { to: lands(w.origin, "draft/x", { "y.txt": "2\n" }) });
  await w.refused(/a settlement is near/, { clock: () => new Date("2026-12-31T17:10:00Z") });
  const d = cloneOf(w.origin); g(d, "checkout", "-q", "-b", "pr"); writeFileSync(join(d, "half.txt"), "1\n"); g(d, "add", "-A"); g(d, "commit", "-qm", "half of it"); const half = g(d, "rev-parse", "pr");
  g(d, "checkout", "-q", "main"); g(d, "merge", "-q", "--no-ff", "-m", "two", "pr"); g(d, "push", "-q", "origin", "main"); w.prs[2] = { sha: g(d, "rev-parse", "main") };
  await w.refused(/isn't one of main's own steps/, { to: half }); // it is on main, but only as a part of a pull request
  await w.refused(/main isn't a line/, { line: "main" });
  lands(w.origin, "live", { "settled.txt": "1\n" });
  await w.refused(/doesn't hold everything that is live/);
});

test("merge and ship are one command: a resident's change is on the line when it ends", { skip }, async () => {
  const w = shipper(), r = await w.go({ merge: w.merge, pr: 7, reviewed: "abc" }, { suite: null });
  assert.deepEqual([r.shipped, r.prs, show(w.origin, "live", "p7.txt")], [true, [7], "1"]);
});

test("a merge that would take somebody else's unshipped work along stops before it merges, unless told", { skip }, async () => {
  const w = shipper(); w.prLands(5); let merged = 0; const merge = async (n) => { merged++; await w.merge(n); };
  await w.refused(/would also ship #5/, { merge, pr: 7, reviewed: "abc" }); assert.equal(merged, 0);
  assert.deepEqual((await w.go({ merge, pr: 7, reviewed: "abc", all: true })).prs, [5, 7]);
  lands(w.origin, "live", { "settled.txt": "1\n" });
  await w.refused(/main doesn't hold everything that is live/, { merge, pr: 8, reviewed: "abc", all: true }); assert.equal(merged, 1, "and nothing is merged while main lacks what is live");
});

test("the office is asked before the merge, of what the merge would be; a no leaves it unmerged", { skip }, async () => {
  const w = shipper(), asked = []; let merged = 0; const merge = async (n) => { merged++; await w.merge(n); };
  const no = async (sha) => { asked.push(sha); throw new Error("the office doesn't run this"); };
  w.prs[7] = { head: "c".repeat(40), trial: "d".repeat(40) }; await w.refused(/doesn't run this/, { merge, pr: 7, reviewed: "abc", covers: no });
  w.prs[7] = { head: "c".repeat(40), trial: "d".repeat(40), mergeable: null }; await w.refused(/doesn't run this/, { merge, pr: 7, reviewed: "abc", covers: no });
  assert.deepEqual([asked, merged], [["d".repeat(40), "c".repeat(40)], 0]);
  w.prs[7] = { base: "train/x" }; await w.refused(/goes into train\/x, not into main.*Nothing was merged/, { merge, pr: 7, reviewed: "abc" });
  const sha = w.prLands(6); await w.refused(new RegExp(`#6 is merged already. Ship it with --to ${sha}`), { merge, pr: 6, reviewed: "abc", all: true }); assert.equal(merged, 0);
});

test("what came in while the merge tool ran stops the move, and so does a settlement that came near: merged, and not live, in plain words", { skip }, async () => {
  const late = /#7 WENT THROUGH THE MERGE TOOL AND IS NOT LIVE: /;
  const a = shipper(); await a.refused(new RegExp(late.source + "#9 came in meanwhile"), { merge: async (n) => { a.prLands(9); await a.merge(n); }, pr: 7, reviewed: "abc", all: true });
  const b = shipper(); await b.refused(new RegExp(late.source + "no pull request accounts for"), { merge: async (n) => { lands(b.origin, "main", { "q.txt": "1\n" }, "pushed"); await b.merge(n); }, pr: 7, reviewed: "abc" });
  const c = shipper(); let now = "16:55"; const clock = () => new Date(`2026-12-31T${now}:00Z`);
  await c.refused(new RegExp(late.source + "a settlement is near"), { merge: async (n) => { await c.merge(n); now = "17:20"; }, pr: 7, reviewed: "abc", clock });
  const d = shipper(); await assert.rejects(d.go({ merge: async (n) => { await d.merge(n); lands(d.origin, "live", { "s.txt": "settled\n" }); }, pr: 7, reviewed: "abc" }), new RegExp(late.source + "main doesn't hold everything that is live"));
  assert.equal(show(d.origin, "live", "p7.txt"), null);
  const e = shipper(); await e.refused(new RegExp(late.source + "GitHub is away"), { merge: e.merge, pr: 7, reviewed: "abc", covers: (() => { let k = 0; return async () => { if (k++) throw new Error("GitHub is away"); }; })() });
  now = "12:00"; assert.equal((await c.go({ clock })).shipped, true, "and afterwards it ships by the command it named");
  // without a merge, the hour is asked again too
  const f = shipper(); f.prLands(1); now = "16:59"; await f.refused(/a settlement is near/, { clock, covers: async () => { now = "17:00"; } });
});

test("the hour around a settlement", () => {
  const at = (t) => nearSettlement(new Date(`2026-12-31T${t}:00Z`));
  assert.deepEqual(["04:59", "05:00", "06:29", "06:30", "16:59", "17:00", "18:29", "18:30"].map(at), [false, true, true, false, false, true, true, false]);
});
