// Falsifiers for the live line (deploy/live-line.mjs, POS-1412).
//
//   node --test test/live-line.test.mjs
//
// LAW (Darko, 2026-12-12, POS-1412/a): "Yes, as a hotfix", to "the live line on
// each town bug issue at release". The shape it rules (POS-1412, design read of
// 2026-12-06): "When a release goes live, the release machinery posts one line on
// each town bug issue whose fix it contains: `Live: <repo> <release> contains
// <PR>`", "idempotent, keyed on the tag and the PR, so a re-run adds nothing".
// The issue's own tests: "town 4442's early close; a train-merged fix".
//
// GitHub here is a fake: an in-memory model answered through an injected
// `fetch`, and one local HTTP server on 127.0.0.1 for the CLI's own run. No test
// reaches GitHub, and the in-process tests replace the global fetch with one
// that throws, so a call that slipped past the injection would be a red.

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync as readText } from "node:fs";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  liveLine, townRefs, proposedPr, isCarrier, tagOrder, lineFor, labelOf, FOOTER,
  OFFICE_REPO, SITE_REPO, WORLD_REPO, TOWN_REPO, PINS_PATH,
} from "../deploy/live-line.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://api.github.test";
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = () => { throw new Error("a test reached the real fetch"); }; });
test.after(() => { globalThis.fetch = realFetch; });

let shaN = 0;
const sha = () => (++shaN).toString(16).padStart(40, "0");

/**
 * The model. Each repo is one line of history (commits in order), tags naming a
 * position in it, PRs keyed by number. compare(a...b) answers the commits after a
 * up to b, as GitHub's merge-base compare does on a line.
 */
function repoModel(name = OFFICE_REPO) {
  const m = { commits: [], tags: {}, pulls: {}, contents: {} };
  m.commit = (message) => { const c = { sha: sha(), commit: { message } }; m.commits.push(c); return c; };
  m.tag = (name) => { m.tags[name] = m.commits.length - 1; };
  /** A merged PR: its own commits, then its merge commit on the line. Its head is in the repo itself, as ours are. */
  m.merge = (n, { title = `PR ${n}`, body = "", head = `pos-${n}`, headRepo = name, messages = [`work for ${n}`], files = ["src/x.mjs"], squash = false } = {}) => {
    const own = messages.map((msg) => m.commit(msg));
    const mc = squash ? m.commit(`${title} (#${n})`) : m.commit(`Merge pull request #${n} from postmark-town/${head}`);
    m.pulls[n] = { number: n, title, body, merged_at: "2026-12-12T00:00:00Z", merge_commit_sha: mc.sha, head: { ref: head, repo: { full_name: headRepo } }, own, files };
    return mc;
  };
  return m;
}

function fakeGithub({ repos, issues = {} }) {
  const calls = [];
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const pageOf = (list, u) => {
    const per = Number(u.searchParams.get("per_page") || 30), page = Number(u.searchParams.get("page") || 1);
    return list.slice((page - 1) * per, page * per);
  };
  const fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    const u = new URL(url);
    assert.equal(u.origin, API, `only the fake API is reached: ${url}`);
    assert.match(opts.headers?.Authorization ?? "", /^Bearer tok-/, "every call carries the token");
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method, path: decodeURIComponent(u.pathname), body });
    const p = decodeURIComponent(u.pathname).replace(/^\//, "");
    let mm;
    if ((mm = /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/.exec(p)) && mm[1] === TOWN_REPO) {
      const iss = issues[mm[2]];
      if (!iss) return json(404, { message: "Not Found" });
      if (method === "POST") { iss.comments.push({ body: body.body, by: "postmark-pen" }); return json(201, { id: iss.comments.length }); }
      return json(200, pageOf(iss.comments, u));
    }
    if ((mm = /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(p)) && mm[1] === TOWN_REPO) {
      const iss = issues[mm[2]];
      return iss ? json(200, { number: Number(mm[2]), ...(iss.pr ? { pull_request: {} } : {}) }) : json(404, { message: "Not Found" });
    }
    if (!(mm = /^repos\/([^/]+\/[^/]+)\/(.+)$/.exec(p))) return json(404, { message: "Not Found" });
    const r = repos[mm[1]];
    if (!r) return json(404, { message: "Not Found" });
    const rest = mm[2];
    const at = (ref) => (ref in r.tags ? r.tags[ref] : r.commits.findIndex((c) => c.sha === ref));
    if (rest === "tags") return json(200, pageOf(Object.keys(r.tags).reverse().map((name) => ({ name })), u));
    if ((mm = /^compare\/(.+)\.\.\.(.+)$/.exec(rest))) {
      const [a, b] = [at(mm[1]), at(mm[2])];
      if (a < 0 || b < 0) return json(404, { message: "Not Found" });
      const list = b > a ? r.commits.slice(a + 1, b + 1) : [];
      return json(200, { status: b > a ? "ahead" : b === a ? "identical" : "behind", total_commits: list.length, commits: pageOf(list, u) });
    }
    if ((mm = /^pulls\/(\d+)(\/commits|\/files)?$/.exec(rest))) {
      const pr = r.pulls[mm[1]];
      if (!pr) return json(404, { message: "Not Found" });
      if (mm[2] === "/commits") return json(200, pageOf(pr.own, u));
      if (mm[2] === "/files") return json(200, pageOf(pr.files.map((filename) => ({ filename })), u));
      const { own, files, ...shown } = pr;
      return json(200, shown);
    }
    if ((mm = /^contents\/(.+)$/.exec(rest))) {
      const ref = u.searchParams.get("ref");
      const c = r.contents[`${mm[1]}@${ref}`];
      return c ? json(200, { content: Buffer.from(JSON.stringify(c)).toString("base64"), encoding: "base64" }) : json(404, { message: "Not Found" });
    }
    return json(404, { message: "Not Found" });
  };
  return { fetch, calls, posts: () => calls.filter((c) => c.method === "POST") };
}

const issue = (comments = []) => ({ comments: comments.map((body) => ({ body })) });
const quiet = () => {};
const run = (gh, args) => liveLine({ token: "tok-1", api: API, fetch: gh.fetch, log: quiet, ...args });
const firstLine = (post) => post.body.body.split("\n")[0];

// ── the reporter's exact cases ──────────────────────────────────────────────

test("town 4442: a fix merged to main gets its live line only at the release that contains it, never at the merge", async () => {
  // LAW: "a bug's issue is not closed by a merge while its post stands below shipped; the reporter's exact cases (town 4442's early close …) are tests"
  const office = repoModel();
  office.commit("w48.30's own work"); office.tag("release/2026-w48.30");
  office.commit("an unrelated hotfix"); office.tag("release/2026-w48.31");
  // Office #1316's merge into main, its body as it was: the closing-word form an old PR carries
  office.merge(1316, { head: "hotfix/pos-1384-x", body: "closes POS-1384\n\nFixes postmark-town/postmark#4442" });
  office.tag("release/2026-w48.32");
  const issues = { 4442: issue() };
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues });

  // The release live at the merge (w48.31) does not contain it: nothing is said.
  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.30", to: "release/2026-w48.31" });
  assert.equal(gh.posts().length, 0, "the release that does not contain #1316 says nothing on 4442");

  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.31", to: "release/2026-w48.32" });
  const posts = gh.posts();
  assert.equal(posts.length, 1, "exactly one comment, on the release that contains it");
  assert.equal(posts[0].path, `/repos/${TOWN_REPO}/issues/4442/comments`);
  assert.equal(firstLine(posts[0]), "Live: postmark-office release/2026-w48.32 contains https://github.com/postmark-town/postmark-office/pull/1316");
  assert.ok(posts[0].body.body.endsWith(FOOTER), "the footer says what said it and that it records no rung");
});

test("a train-merged fix gets its line when the release containing the train merge goes live; the ship PR is not said twice", async () => {
  // LAW: the issue's second case, "a train-merged fix"; Jetto's read: "its live line is posted when the release containing the train merge goes live"
  const office = repoModel();
  office.commit("prod before the week"); office.tag("release/2026-w48.36");
  office.merge(1401, { head: "hotfix/pos-1497", body: "closes POS-1497" }); office.tag("release/2026-w48.37");
  // into the train: never closes anything at its merge
  office.merge(1420, { head: "pos-1388-fix", body: "closes POS-1388\n\nRefs postmark-town/postmark#5001" });
  // the carriers quote it, with real carriers' heads and titles: a take-main (#1436's shape), a train
  // copy (#1145's), a take-main on a hand-named head (#1226's) and the ship (#1174's)
  office.merge(1436, { head: "take-main/office-w50-main-5c4fa536", title: "train/2026-w50 takes main at 5c4fa536 (release/2026-w48.36)", body: "Refs postmark-town/postmark#5001" });
  office.merge(1437, { head: "train-copy/pos-1388-w50", title: "POS-1388 (train copy): the fix", body: "Refs postmark-town/postmark#5001" });
  office.merge(1438, { head: "jetto/w50-takes-main-w48.37", title: "train/2026-w50 takes main: w48.37", body: "Refs postmark-town/postmark#5001" });
  office.merge(1440, { head: "train/2026-w50", title: "Ship w50: train/2026-w50 into main", body: "the week: Refs postmark-town/postmark#5001" });
  office.tag("release/2026-w50");
  const issues = { 5001: issue() };
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues });

  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.36", to: "release/2026-w48.37" });
  assert.equal(gh.posts().length, 0, "the hotfix release before the ship does not contain the train merge");

  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.37", to: "release/2026-w50" });
  const posts = gh.posts();
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body.body.split("\n").filter((l) => l.startsWith("Live:")),
    ["Live: postmark-office release/2026-w50 contains https://github.com/postmark-town/postmark-office/pull/1420"],
    "only the fix's own PR is said: the take-mains, the train copy and the ship carry it and are not");
});

test("the real w48 ship's range: its three take-mains name town issues, and nothing is posted", async () => {
  // From the reviewer's dry read of the w48 ship: before carriers were read by name and title, it posted
  // "w48 contains #1166" on town 4459 and "w48 contains #1146" on 4577, both carriers
  // (heads take-main/office-w48-3dbf98ac and take-main/w47.20). The fixture is that range as GitHub
  // answered it: all 87 confirmed PRs, with their real heads, titles and named town issues.
  const real = JSON.parse(readText(new URL("./fixtures/live-line-w48-range.json", import.meta.url), "utf8"));
  assert.equal(real.prs.length, 87, "the whole range, not a sample");
  assert.deepEqual(real.prs.filter((p) => p.refs.length).map((p) => [p.n, p.head, p.refs]), [
    [1146, "take-main/w47.20", [4577]],
    [1153, "take-main/w48-1ab1ac4f", [4577]],
    [1166, "take-main/office-w48-3dbf98ac", [4459]],
  ], "the fixture still holds the case it was taken for");
  const office = repoModel();
  office.commit("w47.23"); office.tag(real.from);
  for (const p of real.prs) {
    office.merge(p.n, { head: p.head, headRepo: p.head_repo, title: p.title, body: p.refs.map((r) => `Refs postmark-town/postmark#${r}`).join("\n") });
  }
  office.tag(real.to);
  const issues = { 4459: issue(), 4577: issue() };
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues });
  await run(gh, { repo: OFFICE_REPO, from: real.from, to: real.to });
  assert.equal(gh.posts().length, 0, "the carriers post nothing");
  // and the rule names exactly the carriers among the 87: every take-main, train copy and the ship, no fix
  const carriers = real.prs.filter((p) => isCarrier({ head: { ref: p.head, repo: { full_name: p.head_repo } }, title: p.title }, OFFICE_REPO)).map((p) => p.n);
  assert.equal(carriers.length, 25);
  for (const p of real.prs) {
    const said = /takes main|train cop(y|ies)|^Ship w48/i.test(p.title);
    assert.equal(carriers.includes(p.n), said, `#${p.n} (${p.head}: ${p.title}) is ${said ? "" : "not "}a carrier by its own title`);
  }
});

test("a carrier is ours: a fork's PR from a branch named like one is still a fix", () => {
  assert.equal(isCarrier({ head: { ref: "take-main/x", repo: { full_name: OFFICE_REPO } }, title: "t" }, OFFICE_REPO), true);
  assert.equal(isCarrier({ head: { ref: "take-main/x", repo: { full_name: "a-resident/postmark-office" } }, title: "t" }, OFFICE_REPO), false);
  assert.equal(isCarrier({ head: { ref: "pos-1143-sited-take", repo: { full_name: OFFICE_REPO } }, title: "POS-1143: the take executor refuses a classless sited piece" }, OFFICE_REPO), false, "a word like take in a fix's name is not a carrier");
  // a hand-named take-main whose title forgets the words (#1219's head, a shorter title) is still read by its head
  assert.equal(isCarrier({ head: { ref: "jetto/w49-takes-main-w48.6", repo: { full_name: OFFICE_REPO } }, title: "STAR-237's hotfix (w48.6) into week 49" }, OFFICE_REPO), true);
  assert.equal(isCarrier({ head: { ref: "pos-1086/train-copy-1110", repo: { full_name: OFFICE_REPO } }, title: "#1110 for the week" }, OFFICE_REPO), true);
  // POS-1574: a week named by the town's age, in a carrier's head or title
  assert.equal(isCarrier({ head: { ref: "jetto/y1-w32-takes-y1-w31", repo: { full_name: OFFICE_REPO } }, title: "frozen fixes forward" }, OFFICE_REPO), true);
  assert.equal(isCarrier({ head: { ref: "jetto/forward", repo: { full_name: OFFICE_REPO } }, title: "y1-w32 takes y1-w31's fixes" }, OFFICE_REPO), true);
  assert.equal(isCarrier({ head: { ref: "jetto/forward", repo: { full_name: OFFICE_REPO } }, title: "y1-w32 takes y1 notes" }, OFFICE_REPO), false, "y1 alone is not a week");
});

test("a re-run posts nothing, and a line already said by anyone is not said again", async () => {
  // LAW: "idempotent, keyed on the tag and the PR, so a re-run adds nothing"
  const office = repoModel();
  office.commit("base"); office.tag("release/2026-w48.40");
  office.merge(1500, { body: "Refs postmark-town/postmark#6001, postmark-town/postmark#6002" });
  office.merge(1501, { body: "Refs postmark-town/postmark#6001" });
  office.tag("release/2026-w48.41");
  const said = lineFor({ repo: OFFICE_REPO, tag: "release/2026-w48.41", pr: 1500 });
  const issues = { 6001: issue(), 6002: issue([`Hand-said earlier:\n${said}`]) };
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues });

  const first = await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.40", to: "release/2026-w48.41" });
  assert.equal(gh.posts().length, 1, "one comment: 6002 already carried its line");
  assert.equal(gh.posts()[0].path, `/repos/${TOWN_REPO}/issues/6001/comments`);
  assert.deepEqual(gh.posts()[0].body.body.split("\n").filter((l) => l.startsWith("Live:")), [
    "Live: postmark-office release/2026-w48.41 contains https://github.com/postmark-town/postmark-office/pull/1500",
    "Live: postmark-office release/2026-w48.41 contains https://github.com/postmark-town/postmark-office/pull/1501",
  ], "ONE comment per issue per run, one line per PR");
  assert.deepEqual(first.already, [6002]);

  const second = await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.40", to: "release/2026-w48.41" });
  assert.equal(gh.posts().length, 1, "the re-run posted nothing");
  assert.deepEqual(second.posted, []);
  assert.deepEqual(second.already, [6001, 6002]);
});

test("a PR naming no town issue posts nothing (and reads no town issue)", async () => {
  // LAW: the brief's fourth case; a bare mention, a same-named sibling repo or a Linear id is not a town bug
  const site = repoModel(SITE_REPO);
  site.commit("base"); site.tag("release/2026-w49");
  site.merge(600, { body: "closes POS-1526\n\nSee postmark-town/postmark#7001 for the talk. Fixes #12. Closes postmark-town/postmark-office#1316. prefixes postmark-town/postmark#7002" });
  site.tag("release/2026-w49.1");
  const gh = fakeGithub({ repos: { [SITE_REPO]: site }, issues: { 7001: issue(), 7002: issue() } });
  await run(gh, { repo: SITE_REPO, from: "release/2026-w49", to: "release/2026-w49.1" });
  assert.equal(gh.posts().length, 0);
  assert.equal(gh.calls.filter((c) => c.path.startsWith(`/repos/${TOWN_REPO}/`)).length, 0, "no town issue was even read");
});

// ── the range and its PRs ───────────────────────────────────────────────────

test("a resident's fork PR from their own main is a fix, not a carrier; a subject alone proves no PR", async () => {
  const office = repoModel();
  office.commit("base"); office.tag("release/2026-w48.50");
  office.merge(1600, { head: "main", headRepo: "a-resident/postmark-office", body: "Refs postmark-town/postmark#8001" });
  // a plain commit whose subject LOOKS like a merge of #1316: GitHub's PR 1316 is not merged at this commit
  office.pulls[1316] = { number: 1316, title: "old", body: "Refs postmark-town/postmark#8002", merged_at: "2026-11-30T00:00:00Z", merge_commit_sha: "f".repeat(40), head: { ref: "x", repo: { full_name: OFFICE_REPO } }, own: [], files: [] };
  office.commit("Merge pull request #1316 from postmark-town/x (a copied subject)");
  office.tag("release/2026-w48.51");
  const issues = { 8001: issue(), 8002: issue() };
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues });
  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.50", to: "release/2026-w48.51" });
  assert.deepEqual(gh.posts().map((p) => p.path), [`/repos/${TOWN_REPO}/issues/8001/comments`]);
});

test("a closing word in a PR's own commit message names its bug too (an old PR's)", async () => {
  const office = repoModel();
  office.commit("base"); office.tag("release/2026-w48.60");
  office.merge(1700, { body: "closes POS-1", messages: ["POS-1: the fix\n\nResolves https://github.com/postmark-town/postmark/issues/9001"] });
  office.tag("release/2026-w48.61");
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues: { 9001: issue() } });
  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.60", to: "release/2026-w48.61" });
  assert.deepEqual(gh.posts().map((p) => p.path), [`/repos/${TOWN_REPO}/issues/9001/comments`]);
});

test("without --from, the release before is the newest tag of the same kind below --to, by number", async () => {
  const office = repoModel();
  office.commit("a"); office.tag("release/2026-w48.9");
  office.commit("b"); office.tag("release/2026-w48.10");
  office.merge(1800, { body: "Refs postmark-town/postmark#9101" }); office.tag("release/2026-w50");
  office.commit("c"); office.tag("release/2026-w52"); // above --to: never the base
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues: { 9101: issue() } });
  const r = await run(gh, { repo: OFFICE_REPO, to: "release/2026-w50" });
  assert.equal(r.from, "release/2026-w48.10", "w48.10 sorts above w48.9: weeks and re-cuts are numbers, not strings");
  assert.equal(gh.posts().length, 1);
  assert.ok(gh.calls.some((c) => c.path === `/repos/${OFFICE_REPO}/compare/release/2026-w48.10...release/2026-w50`));
});

// POS-1574 (Darko, 2026-12-22): "Switch now, as ruled: `train/y1-w31`, with every tool reading both forms."
test("both forms: the release before release/y1-w31 is the newest ISO-form tag, and a town tag is never below an ISO one (POS-1574)", async () => {
  const office = repoModel();
  office.commit("a"); office.tag("release/2026-w54");
  office.commit("b"); office.tag("release/2026-w54.3");
  office.merge(1950, { body: "Refs postmark-town/postmark#9301" }); office.tag("release/y1-w31");
  office.commit("c"); office.tag("release/y1-w31.1");
  office.commit("d"); office.tag("release/y1-w9");     // a town name below y1-w31 by number, and above every ISO name
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues: { 9301: issue() } });
  const first = await run(gh, { repo: OFFICE_REPO, to: "release/y1-w31" });
  assert.equal(first.from, "release/y1-w9", "y1-w9 is below y1-w31 by number, and above w54.3 by form; as text it would sort above");
  const gh2 = fakeGithub({ repos: { [OFFICE_REPO]: (() => { const o = repoModel(); o.commit("a"); o.tag("release/2026-w54.3"); o.commit("b"); o.tag("release/2026-w54"); o.merge(1951, { body: "Refs postmark-town/postmark#9302" }); o.tag("release/y1-w31"); return o; })() }, issues: { 9302: issue() } });
  const r = await run(gh2, { repo: OFFICE_REPO, to: "release/y1-w31" });
  assert.equal(r.from, "release/2026-w54.3", "the newest ISO-form tag, by number");
  assert.equal(gh2.posts().length, 1);
  assert.ok(gh2.calls.some((c) => c.path === `/repos/${OFFICE_REPO}/compare/release/2026-w54.3...release/y1-w31`));
  const shipped = await run(fakeGithub({ repos: { [OFFICE_REPO]: office }, issues: { 9301: issue() } }), { repo: OFFICE_REPO, to: "release/2026-w54.3" });
  assert.equal(shipped.from, "release/2026-w54", "an ISO --to never reaches up into the town's names");
});

test("a rollback or a redeploy of the same tag says nothing", async () => {
  const office = repoModel();
  office.commit("a"); office.tag("release/2026-w48.70");
  office.merge(1900, { body: "Refs postmark-town/postmark#9201" }); office.tag("release/2026-w48.71");
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues: { 9201: issue() } });
  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.71", to: "release/2026-w48.70" });
  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w48.71", to: "release/2026-w48.71" });
  assert.equal(gh.posts().length, 0);
});

// ── the World: the settlement, and the code the office pins ─────────────────

test("World: a fix is said at its settlement as S<n>; one in office-pinned World code waits for the office release that pins it", async () => {
  // LAW (the brief): "World: the settlement tag; Office-pinned World code rides the Office release" (POS-1078: "Pin it, and the World waits")
  const world = repoModel(WORLD_REPO);
  world.commit("S170's crossing"); world.tag("settlement/S170");
  const pinFrom = world.commits.at(-1).sha;
  world.merge(480, { squash: true, title: "WLD-300: a law fix", body: "Refs postmark-town/postmark#9301", files: ["LOGOS/x.md"] });
  world.merge(481, { squash: true, title: "WLD-301: the fold fix", body: "Refs postmark-town/postmark#9302", files: ["tools/consent.mjs"] });
  const pinTo = world.commits.at(-1).sha;
  world.commit("S171's crossing"); world.tag("settlement/S171");

  const office = repoModel();
  const pins = (commit) => ({ world_repo: WORLD_REPO, world_commit: commit, files: { "tools/consent.mjs": {}, "tools/marks-fold.mjs": {} } });
  office.contents[`${PINS_PATH}@main`] = pins(pinFrom);
  office.commit("w50"); office.tag("release/2026-w50");
  office.contents[`${PINS_PATH}@release/2026-w50`] = pins(pinFrom);
  office.merge(1950, { head: "hotfix/pos-9-world-pin", body: "closes POS-9" }); office.tag("release/2026-w50.1");
  office.contents[`${PINS_PATH}@release/2026-w50.1`] = pins(pinTo);

  const issues = { 9301: issue(), 9302: issue() };
  const gh = fakeGithub({ repos: { [WORLD_REPO]: world, [OFFICE_REPO]: office }, issues });

  const s = await run(gh, { repo: WORLD_REPO, from: "settlement/S170", to: "settlement/S171" });
  assert.deepEqual(gh.posts().map((p) => [p.path, firstLine(p)]), [
    [`/repos/${TOWN_REPO}/issues/9301/comments`, "Live: postmark-world S171 contains https://github.com/postmark-town/postmark-world/pull/480"],
  ], "the law fix is live at S171; the pinned fold fix is not");
  assert.deepEqual(s.rides.map((x) => x.pr), [481]);

  await run(gh, { repo: OFFICE_REPO, from: "release/2026-w50", to: "release/2026-w50.1" });
  assert.deepEqual(gh.posts().slice(1).map((p) => [p.path, firstLine(p)]), [
    [`/repos/${TOWN_REPO}/issues/9302/comments`, "Live: postmark-office release/2026-w50.1 contains https://github.com/postmark-town/postmark-world/pull/481"],
  ], "the office release that moved the pin over #481 says it, under the office's tag; #480 (no pinned file) is not said again");
});

test("World: no PINS.json on the office's main means nothing is held back", async () => {
  const world = repoModel(WORLD_REPO);
  world.commit("x"); world.tag("settlement/S10");
  world.merge(5, { squash: true, title: "fix", body: "Refs postmark-town/postmark#9401", files: ["tools/consent.mjs"] });
  world.tag("settlement/S11");
  const gh = fakeGithub({ repos: { [WORLD_REPO]: world, [OFFICE_REPO]: repoModel() }, issues: { 9401: issue() } });
  await run(gh, { repo: WORLD_REPO, from: "settlement/S10", to: "settlement/S11" });
  assert.equal(firstLine(gh.posts()[0]), "Live: postmark-world S11 contains https://github.com/postmark-town/postmark-world/pull/5");
});

// ── refusals ────────────────────────────────────────────────────────────────

test("no credential: nothing is read and nothing posted, and the run says so", async () => {
  const lines = [];
  const r = await liveLine({ repo: OFFICE_REPO, to: "release/2026-w50", token: null, api: API, fetch: () => { throw new Error("read with no credential"); }, log: (s) => lines.push(s) });
  assert.equal(r.reason, "no-credential");
  assert.match(lines.join("\n"), /no usable GitHub credential: nothing read, nothing posted/);
});

test("a read that fails stops the run before any post; a wrong repo or tag is refused as usage", async () => {
  const office = repoModel();
  office.commit("a"); office.tag("release/2026-w48.80");
  office.merge(2000, { body: "Refs postmark-town/postmark#9501" }); office.tag("release/2026-w48.81");
  const gh = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues: {} });
  const broken = async (url, opts) => (String(url).includes("/pulls/2000/commits") ? new Response("{}", { status: 502 }) : gh.fetch(url, opts));
  await assert.rejects(liveLine({ repo: OFFICE_REPO, from: "release/2026-w48.80", to: "release/2026-w48.81", token: "tok-1", api: API, fetch: broken, log: quiet }), /502/);
  assert.equal(gh.posts().length, 0);
  await assert.rejects(run(gh, { repo: TOWN_REPO, to: "release/2026-w50" }), (e) => e.name === "Error" && /not one this tool says/.test(e.message));
  await assert.rejects(run(gh, { repo: WORLD_REPO, to: "release/2026-w50" }), /not a settlement\/S<n> tag/);
});

// ── the readers ─────────────────────────────────────────────────────────────

test("townRefs: Refs and every closing word, any case, lists and the URL form; never a mention, a sibling repo or a word inside a word", () => {
  assert.deepEqual(townRefs("Refs postmark-town/postmark#4442"), [4442]);
  assert.deepEqual(townRefs("refs: postmark-town/postmark#1, postmark-town/postmark#2 and postmark-town/postmark#3"), [1, 2, 3]);
  for (const w of ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved", "FIXES", "Ref", "References"]) {
    assert.deepEqual(townRefs(`${w} postmark-town/postmark#10`), [10], w);
  }
  assert.deepEqual(townRefs("Fixes https://github.com/postmark-town/postmark/issues/11"), [11]);
  assert.deepEqual(townRefs("see postmark-town/postmark#12"), [], "a bare mention names nothing");
  assert.deepEqual(townRefs("Refs postmark-town/postmark-office#13 · Fixes #14 · closes POS-1412"), [], "another repo, this repo, a Linear id");
  assert.deepEqual(townRefs("prefixes postmark-town/postmark#15"), [], "a word inside a word");
  assert.deepEqual(townRefs("Refs postmark-town/postmark#16x"), [], "not a whole number");
});

test("proposedPr and tagOrder read the shapes GitHub and the release tools write", () => {
  assert.equal(proposedPr("Merge pull request #1431 from postmark-town/hotfix/pos-1112-ferry-rebase-once\n\nbody"), 1431);
  assert.equal(proposedPr("WLD-300: a law fix (#480)"), 480);
  assert.equal(proposedPr("Merge branch 'main' into hotfix/x"), null);
  // [form, year, week, k] since POS-1574 (until 2026-12-22 these asserted [year, week, k]): form 0 is ISO, 1 the town's age
  assert.deepEqual(tagOrder("release/2026-w48.36", "release"), [0, 2026, 48, 36]);
  assert.deepEqual(tagOrder("release/2026-w50", "release"), [0, 2026, 50, 0]);
  assert.deepEqual(tagOrder("release/y1-w31.2", "release"), [1, 1, 31, 2]);
  assert.equal(tagOrder("release/y0-w31", "release"), null);
  assert.equal(tagOrder("train/y1-w31", "release"), null);
  assert.equal(tagOrder("settlement/S171", "release"), null);
  assert.deepEqual(tagOrder("settlement/S171", "settlement"), [171]);
  assert.equal(labelOf("settlement/S171"), "S171");
  assert.equal(labelOf("release/2026-w50"), "release/2026-w50");
});

// ── the CLI, end to end, against a fake GitHub on loopback ──────────────────

test("the CLI reads the box's credential store and says the line through a real HTTP round trip", async (t) => {
  const office = repoModel();
  office.commit("a"); office.tag("release/2026-w48.90");
  office.merge(2100, { body: "Refs postmark-town/postmark#9601" }); office.tag("release/2026-w48.91");
  const issues = { 9601: issue() };
  const model = fakeGithub({ repos: { [OFFICE_REPO]: office }, issues });
  const seen = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen.push({ method: req.method, auth: req.headers.authorization });
    const r = await model.fetch(`${API}${req.url}`, { method: req.method, headers: { Authorization: req.headers.authorization }, body: raw || undefined });
    res.writeHead(r.status, { "content-type": "application/json" });
    res.end(await r.text());
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const dir = mkdtempSync(join(tmpdir(), "live-line-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cred = join(dir, ".git-credentials");
  writeFileSync(cred, "https://postmark-pen:tok-cli@github.com\n");

  const child = spawn(process.execPath, [join(ROOT, "deploy/live-line.mjs"), "--repo", OFFICE_REPO, "--from", "release/2026-w48.90", "--to", "release/2026-w48.91", "--credentials", cred, "--api", `http://127.0.0.1:${server.address().port}`], { env: { ...process.env, LIVE_LINE_CRED: "", LIVE_LINE_API: "" } });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const code = await new Promise((ok) => child.on("close", ok));
  assert.equal(code, 0, out);
  assert.ok(seen.length > 0 && seen.every((s) => s.auth === "Bearer tok-cli"), "every request carried the store's token");
  assert.equal(issues[9601].comments.length, 1);
  assert.equal(issues[9601].comments[0].body.split("\n")[0], "Live: postmark-office release/2026-w48.91 contains https://github.com/postmark-town/postmark-office/pull/2100");
  assert.doesNotMatch(out, /tok-cli/, "the token is never printed");
});
