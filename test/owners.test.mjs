// owners.test.mjs — a pull request waits for a yes from each side whose files it touches. Invented names and
// files throughout; the last tests read this repository's own list and workflow.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GATE_FILES, arrivalOf, changedPaths, judge, listCheck, ownerOf, parseList, run, verdict, words } from "../tools/owners.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HEAD = "a".repeat(40), OLD = "b".repeat(40), ARRIVED = "2026-12-31T10:00:00Z", AFTER = "2026-12-31T11:00:00Z", BEFORE = "2026-12-31T09:00:00Z";
const TEXT = `# a comment
@shared sam robot[bot]
@world wanda
shared src/mail.mjs
world src/walk.mjs
world src/walk-far.mjs
both src/door.mjs
world tools/gift.mjs
shared deploy/gift.sh
`;
const LIST = parseList(TEXT);
const review = (login, state = "APPROVED", at = AFTER, commit_id = HEAD) => ({ user: { login }, state, commit_id, submitted_at: at });
const ask = (paths, { author = "stranger", reviews = [], ...more } = {}) => verdict({ paths, list: LIST, author, reviews, headSha: HEAD, arrivedAt: ARRIVED, ...more });
const missing = (v) => v.sides.filter((s) => !s.yes).map((s) => s.side);

test("whose a file is: its line, its folder's, then a test by what it tests, then both", () => {
  const o = (p) => ownerOf(p, LIST);
  assert.deepEqual(o("src/mail.mjs"), { owner: "shared", by: "line" });
  assert.deepEqual(o("src/door.mjs"), { owner: "both", by: "line" });
  assert.deepEqual(o("test/walk.test.mjs"), { owner: "world", by: "test" });
  assert.deepEqual(o("test/deep/walk-in-the-rain.test.mjs"), { owner: "world", by: "test" });
  assert.deepEqual(o("test/mail-late.test.mjs"), { owner: "shared", by: "test" });
  assert.deepEqual(o("test/walker.test.mjs"), { owner: "both", by: "none" }, "a longer word is another name");
  assert.deepEqual(o("test/gift.test.mjs"), { owner: "both", by: "test" }, "two files of that name, with different owners");
  assert.deepEqual(o("src/new.mjs"), { owner: "both", by: "none" }, "nobody has named it: the safe name");
  for (const f of GATE_FILES) assert.deepEqual(o(f), { owner: "both", by: "gate" });
});

test("the longest name wins, so a test goes with the nearest file", () => {
  const list = parseList("@shared a\n@world b\nworld src/walk.mjs\nshared src/walk-far.mjs\n");
  assert.equal(ownerOf("test/walk-far-away.test.mjs", list).owner, "shared");
  assert.equal(ownerOf("test/walk-near.test.mjs", list).owner, "world");
});

test("a list that can't be read whole is refused: a bad line, a file twice, a side nobody speaks for", () => {
  assert.throws(() => parseList(`${TEXT}theirs src/x.mjs\n`), /line 10 can't be read/);
  assert.throws(() => parseList(`${TEXT}@both sam\n`), /line 10 can't be read/);
  assert.throws(() => parseList(`${TEXT}both src/mail.mjs\n`), /names src\/mail\.mjs a second time/);
  assert.throws(() => parseList("@shared sam\n"), /names nobody for world/);
  for (const bad of ["shared? src/x.mjs", "world? src/x.mjs", "@shared? sam", "both ? src/x.mjs", "both?src/x.mjs"]) assert.throws(() => parseList(`${TEXT}${bad}\n`), /can't be read/, bad);
  assert.equal(parseList(TEXT.replaceAll("\n", "\r\n")).files.get("src/mail.mjs"), "shared", "Windows line endings are read too");
});

test("a file nobody has read is both, and a folder speaks for what has no line of its own", () => {
  const list = parseList(`${TEXT}both? src/odd.mjs\nboth? docs/\nworld docs/map/\nshared docs/map/key.md\n`), o = (p) => ownerOf(p, list);
  assert.deepEqual(o("src/odd.mjs"), { owner: "both", by: "line" });
  assert.deepEqual([...list.unread], ["src/odd.mjs", "docs/"]);
  assert.deepEqual([o("docs/a.md"), o("docs/x/b.md"), o("docs/map/c.md"), o("docs/map/key.md")], [{ owner: "both", by: "folder" }, { owner: "both", by: "folder" }, { owner: "world", by: "folder" }, { owner: "shared", by: "line" }]);
  assert.equal(o("docs.md").by, "none", "a folder's name is not a beginning of letters");
  assert.equal(o("test/map.test.mjs").by, "none", "and no test is named for a folder");
});

test("only the sides whose files are touched are asked, and a file that is both asks both", () => {
  assert.deepEqual(missing(ask(["src/mail.mjs"])), ["shared"]);
  assert.deepEqual(missing(ask(["src/walk.mjs"])), ["world"]);
  assert.deepEqual(missing(ask(["src/door.mjs"])), ["shared", "world"]);
  assert.deepEqual(missing(ask(["src/mail.mjs", "src/walk.mjs"])), ["shared", "world"]);
});

test("opening it is that side's yes, and nobody else's", () => {
  assert.equal(ask(["src/walk.mjs"], { author: "Wanda" }).ok, true, "GitHub's names ignore capitals");
  assert.deepEqual(missing(ask(["src/door.mjs"], { author: "wanda" })), ["shared"]);
  assert.deepEqual(missing(ask(["src/walk.mjs"], { author: "sam" })), ["world"]);
  assert.equal(ask(["src/mail.mjs"], { author: "robot[bot]" }).ok, true);
  assert.equal(ask(["src/mail.mjs"], { author: "robot" }).ok, false, "a person who took an App's name isn't the App");
});

test("an approval counts for its own side, at the last commit, given after that commit arrived", () => {
  const both = ["src/door.mjs"];
  assert.deepEqual(missing(ask(both, { reviews: [review("sam")] })), ["world"]);
  assert.equal(ask(both, { reviews: [review("sam"), review("wanda")] }).ok, true);
  assert.equal(ask(both, { reviews: [review("sam"), review("stranger")] }).ok, false);
  const one = (r, more) => ask(["src/walk.mjs"], { reviews: [r], ...more }).sides[0];
  assert.match(one(review("wanda", "APPROVED", AFTER, OLD)).why, /approved an earlier commit/);
  assert.match(one(review("wanda", "APPROVED", BEFORE)).why, /before the last commit did/);
  assert.match(one(review("wanda"), { arrivedAt: null }).why, /no record of when/);
  assert.match(one(review("wanda", "COMMENTED")).why, /nobody has said yes yet/);
});

test("a workflow's own approval counts for nobody", () => {
  assert.equal(ask(["src/walk.mjs"], { reviews: [review("github-actions[bot]")] }).ok, false);
});

test("a request for changes holds until whoever asked approves, or it is withdrawn", () => {
  const files = ["src/walk.mjs"], asked = review("wanda", "CHANGES_REQUESTED", ARRIVED);
  assert.match(ask(files, { author: "wanda", reviews: [asked] }).sides[0].why, /wanda asked for changes/, "also against a yes by opening");
  assert.equal(ask(files, { reviews: [asked, review("wanda")] }).ok, true);
  assert.equal(ask(files, { author: "wanda", reviews: [{ ...asked, state: "DISMISSED" }] }).ok, true);
  assert.equal(ask(files, { reviews: [{ ...review("wanda"), state: "DISMISSED" }] }).ok, false, "a withdrawn approval is no yes");
  assert.equal(ask(files, { author: "wanda", reviews: [review("sam", "CHANGES_REQUESTED")] }).ok, true, "the other side isn't asked here");
});

test("somebody on both sides answers for both", () => {
  const list = parseList(TEXT.replace("@world wanda", "@world wanda sam"));
  assert.equal(verdict({ paths: ["src/door.mjs"], list, author: "x", reviews: [review("sam")], headSha: HEAD, arrivedAt: ARRIVED }).ok, true);
});

test("a rename counts under both names, so moving a file away needs its owner", () => {
  const paths = changedPaths([{ filename: "src/mail-walk.mjs", previous_filename: "src/walk.mjs", status: "renamed" }]);
  assert.deepEqual(missing(ask(paths, { author: "sam" })), ["world"]);
});

test("neither side changes the list, the rule or the workflow alone", () => {
  for (const f of GATE_FILES) {
    assert.deepEqual(missing(ask([f], { author: "sam" })), ["world"], f);
    assert.deepEqual(missing(ask([f], { author: "wanda" })), ["shared"], f);
  }
});

test("when GitHub's list may be cut short, both sides are asked, and the words say so", () => {
  const v = ask(["src/mail.mjs"], { author: "sam", whole: false });
  assert.deepEqual(missing(v), ["world"]);
  assert.match(words(v).join("\n"), /didn't list every file/);
});

test("a file without a line is named, so the list can be kept", () => {
  assert.match(words(ask(["src/new.mjs"], { author: "sam" })).join("\n"), /Not on the list, so both: src\/new\.mjs/);
  assert.doesNotMatch(words(ask(["src/mail.mjs"], { author: "sam" })).join("\n"), /Not on the list/);
});

const file = (filename, sha = HEAD, status = "modified") => ({ filename, status, contents_url: `https://api.github.com/x/${filename}?ref=${sha}` });
const pull = (sha = HEAD, changed_files = 1) => ({ head: { sha, ref: "a-branch", repo: { full_name: "o/r" } }, base: { ref: "train/y1-w40" }, user: { login: "sam" }, changed_files });

test("GitHub's file list has to be the judged commit's, and whole", () => {
  assert.deepEqual(listCheck([file("a")], pull(), HEAD), { moved: false, whole: true });
  assert.equal(listCheck([file("a")], pull(OLD), HEAD).moved, true);
  assert.equal(listCheck([file("a")], pull(), HEAD, pull(OLD)).moved, true, "moved before the list was read");
  assert.equal(listCheck([file("a", OLD)], pull(), HEAD).whole, false, "the list is still of the commit before");
  assert.equal(listCheck([file("a")], pull(HEAD, 2), HEAD).whole, false, "one file isn't listed");
  assert.equal(listCheck([file("a"), file("a")], pull(HEAD, 2), HEAD).whole, false, "one listed twice doesn't stand in");
  assert.equal(listCheck([file("a", OLD, "removed")], pull(), HEAD).whole, true, "a removed file names an older commit");
});

test("the arrival is the log's newest entry, or unknown", () => {
  const at = (after, timestamp, activity_type = "push") => ({ after, timestamp, activity_type });
  assert.equal(arrivalOf([at(HEAD, ARRIVED), at(OLD, BEFORE)], HEAD), ARRIVED);
  assert.equal(arrivalOf([at(OLD, AFTER), at(HEAD, ARRIVED)], HEAD), null, "the branch moved on, or the log is behind");
  assert.equal(arrivalOf([at("0".repeat(40), AFTER, "branch_deletion"), at(HEAD, ARRIVED)], HEAD), ARRIVED, "a deleted branch brought no commit");
  assert.equal(arrivalOf([], HEAD), null);
});

/** GitHub, made up: `answers` by the start of the path; a number is an error with that status. */
const fake = (over = {}) => {
  const asked = [];
  const answers = { "/files": [file("src/walk.mjs")], "/reviews": [], "/contents/": TEXT, "/activity": [{ after: HEAD, timestamp: ARRIVED, activity_type: "push" }], "/pulls/7": pull(), ...over };
  const gh = (path) => {
    asked.push(path);
    const key = ["/files", "/reviews", "/contents/", "/activity", "/pulls/7"].find((k) => path.includes(k));
    const a = typeof answers[key] === "function" ? answers[key](path) : answers[key];
    if (typeof a === "number") throw Object.assign(new Error(`HTTP ${a}`), { status: a });
    return a;
  };
  return { gh, asked };
};
const go = (over, own = TEXT) => { const f = fake(over); return judge({ repo: "o/r", pr: 7, headSha: HEAD, gh: f.gh, ownList: () => own, waitMs: 0 }).then((v) => ({ v, asked: f.asked })); };

test("the list is read from the branch the pull request goes into; a branch from before the list goes by main's", async () => {
  const { v, asked } = await go();
  assert.deepEqual(missing(v), ["world"]);
  assert.ok(asked.some((p) => p.endsWith("/contents/tools/owners.txt?ref=train%2Fy1-w40")), asked.join("\n"));
  const theirs = TEXT.replace("world src/walk.mjs", "shared src/walk.mjs");
  assert.equal((await go({ "/contents/": theirs })).v.ok, true, "the branch's own list decides");
  assert.equal((await go({ "/contents/": 404 }, theirs)).v.ok, true, "no list there, so main's");
  await assert.rejects(go({ "/contents/": 502 }, theirs), /502/, "couldn't read is never 'there is none'");
});

test("an approval is placed by the activity log, and a log that can't be read places nothing", async () => {
  const approved = { "/reviews": [review("wanda")] };
  assert.equal((await go(approved)).v.ok, true);
  assert.match((await go({ ...approved, "/activity": 404 })).v.sides[0].why, /no record of when/);
  const { asked } = await go({ "/reviews": [review("stranger")] });
  assert.ok(!asked.some((p) => p.includes("/activity")), "a stranger's approval doesn't need placing");
});

test("a commit that arrived while it was read is left to its own check", async () => {
  assert.deepEqual((await go({ "/pulls/7": pull(OLD) })).v, { moved: true });
});

test("while it watches it is green whatever it finds, and says what it would do; when it blocks, it blocks", async () => {
  const env = { REPO: "o/r", PR: "7", HEAD_SHA: HEAD };
  const at = async (over, block) => { const said = []; const code = await run({ ...env, OWNERS_BLOCK: block }, { gh: fake(over).gh, log: (s) => said.push(s), waitMs: 0 }); return [code, said[0]]; };
  assert.deepEqual(await at({}, "0"), [0, `owners: watching only, nothing is blocked. would hold · #7 at ${HEAD.slice(0, 8)}`]);
  assert.deepEqual(await at({}, "1"), [1, `owners: held · #7 at ${HEAD.slice(0, 8)}`]);
  const yes = { "/reviews": [review("wanda")] };
  assert.equal((await at(yes, "1"))[0], 0);
  assert.equal((await at({ "/reviews": 502 }, "1"))[0], 2, "couldn't tell is not a yes");
  const [code, said] = await at({ "/reviews": 502 }, "0");
  assert.equal(code, 0); assert.match(said, /could not tell/);
  assert.equal((await at(yes, undefined))[0], 0);
});

test("a file's name can't write a line of its own into the log", async () => {
  const said = [], name = "a\n::error::made up\r";
  await run({ REPO: "o/r", PR: "7", HEAD_SHA: HEAD, OWNERS_BLOCK: "0" }, { gh: fake({ "/files": [{ filename: name, status: "added", contents_url: `https://x/?ref=${HEAD}` }] }).gh, log: (s) => said.push(s), waitMs: 0 });
  assert.ok(said.some((s) => s.includes("a\\u000a::error::made up\\u000d")), said.join("|")); assert.ok(!said.some((s) => /[\r\n]/.test(s)));
});

// ── this repository's own list and workflow ─────────────────────────────────

const own = parseList(readFileSync(join(ROOT, "tools", "owners.txt"), "utf8"));

test("the list can be read, in order, and the gate's own files need no line; a line whose file is gone is only named", (t) => {
  const here = new Set(execFileSync("git", ["-C", ROOT, "ls-files"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n"));
  const paths = [...own.files.keys()];
  assert.ok(paths.length > 500, `it names ${paths.length} files`);
  // never red: whoever removes or renames a file would otherwise have to change the list, and so ask both sides
  const gone = paths.filter((p) => !here.has(p) && !(p.endsWith("/") && [...here].some((h) => h.startsWith(p))));
  t.diagnostic(gone.length ? `${gone.length} lines name a file that is gone: ${gone.join(", ")}` : "every line names a file that is here");
  assert.deepEqual(paths, [...paths].sort((a, b) => (a < b ? -1 : 1)), "in the order of their paths, so that two changes seldom meet");
  assert.deepEqual(paths.filter((p) => GATE_FILES.has(p)), []);
});

test("the workflow runs main's copy, checks out nothing of the pull request, reads only, and doesn't block yet", () => {
  const yml = readFileSync(join(ROOT, ".github", "workflows", "owners.yml"), "utf8").split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(yml, /^  pull_request_target:$/m);
  assert.match(yml, /^ {10}ref: main$/m);
  assert.doesNotMatch(yml, /secrets\.|: write|ref: \$\{\{/);
  assert.match(yml, /OWNERS_BLOCK: "0"/);
  // while it only watches it can't stop anybody: not a train that has no copy of this file, and not by a step that fails or hangs
  assert.match(yml, /^ {4}branches: \[main\]$/m);
  const steps = yml.slice(yml.indexOf("    steps:\n")).split(/^ {6}- /m).slice(1), limits = steps.map((s) => Number(/^ {8}timeout-minutes: (\d+)$/m.exec(s)?.[1]));
  assert.equal(steps.length, 3); assert.ok(steps.every((s) => /^ {8}continue-on-error: true$/m.test(s)));
  assert.ok(limits.reduce((a, b) => a + b) < Number(/^ {4}timeout-minutes: (\d+)$/m.exec(yml)[1]), `the steps' own limits (${limits}) end before the job's`);
});
