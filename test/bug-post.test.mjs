// bug-post.test.mjs — the bug class on the post machine (Posts phase 2, first slice).
//
//   node --test test/bug-post.test.mjs
//
// The gate, in its order (the brief, 2026-09-29):
//
//   1. a resident posts a bug as themselves; a non-hand's advance is refused by
//      name and writes nothing; a hand's advance to confirmed records the stage
//      with the reporter credited;
//   2. a stake on a bug is refused by name — at post, and at the stake door;
//   3. the town's hands post on a resident's behalf (`for`): the reporter is
//      credited and the act names the hand; nobody else may;
//   4. the reporter amends until confirmed, the hands after; only what changed
//      is recorded;
//   5. the advance's law: forward only, a skip pays nothing, credit from
//      reproduced on, a size at fixed, a grade at briefed, a duplicate names a
//      standing bug, side exits only early, a finished bug moves no further,
//      and a bug is never closed;
//   6. the posts read answers class "bug" with its finished states, and the
//      rebuild folds the bug acts back into exactly the rows the pen wrote;
//   7. (Wright's review of #257) `for` and `credit` must name a resident in
//      the office's residents index, refused by name and writing nothing; an
//      office that cannot read its index refuses rather than guessing;
//   8. (POS-298, the critter) an advance to fixed carries the critter its fixer
//      named, refused by name without it and on any other stage; the post
//      keeps it with named_by = the fix's credit, as plain text, and the
//      rebuild folds it;
//  10. (Darko, 2026-10-07) any advance may carry link, the work that earned
//      the stage on the town's own repos; the post keeps one per stage in
//      fields.links, refused by name off the town's repos, and the rebuild
//      folds it.
//  11. (POS-547, Darko 2026-10-09) the bug read carries `history`: one row per
//      stage act, { stage, at, hand, credit, link, stamps_paid }, with
//      stamps_paid joined from the store's stamp_lines, null where no line
//      stands; a store with no chain says so rather than calling every stage
//      unpaid.
//  12. (POS-558, Darko 2026-10-10) the bug read pages in the office's grammar
//      (limit, offset; total, shown, complete, next_offset), and every page
//      carries `catchers`, the Hall of Fame's totals over the whole record.
//      The bug read's order is the jar's (Wright's review of #481): open by
//      the furthest stage, the named, the legacy shelf, the set aside.
//  13. (POS-649, a hotfix, Darko 2026-10-15) diagnosed, briefed and fixed each
//      need a link of their own kind (a comment, issue, letter or the
//      resident's own PR, never a founder's; a PR), and the credited resident
//      must be its author: the GitHub account's id bound to their household,
//      or the letter's sender's household; a founder's work credits only a
//      founder. Any doubt refuses and writes nothing.
//  14. (POS-649) a paid stage is re-credited as its own act, under the same
//      author check; a founder may be the new credit (Darko 2026-10-15 19:02).
//      GitHub is a local stub here (GITHUB_API_URL), the letters a stub table.
//  16. (POS-713, a hotfix, Darko 2026-10-20 08:58) every rung is recorded, in
//      order: a jump is refused at every rung, naming the first unrecorded
//      stage and both ways forward; `{ post, skip, reason }` records one rung
//      as skipped, its own act, crediting no one; the read shows it as a
//      history row; a skipped stage is never re-credited; a bug already past a
//      gap before the rule moves on from where it stands, never back-filled.
//      The tests above walk their bugs with skipThrough, since a jump bounces.
//  17. (the stage guard, Darko 2026-10-28 "Staff now, ship w45") fixed waits
//      for its linked PR to MERGE and shipped waits for a tag, commit or
//      settlement that CONTAINS the fix's merge (bug-stage-guard.mjs): an open,
//      draft or closed PR refuses fixed; a tag that does not exist, does not
//      hold the merge, is on another repo or is a PR refuses shipped; GitHub
//      down refuses both (503), writing nothing; every other stage and a bug
//      whose fixed was skipped are untouched; force: "<why>" is wright's and
//      keemin's alone and writes the reason and what it went past on the act.
//      GitHub is the stub above: pull() serves a merged PR, tagFor() a tag.
//  18. (POS-912 W2, Wright settled 2026-11-05 17:51:47Z) a merged carrier whose body's
//      FIRST LINE is `carries: <repo>#<n>` credits the CARRIED PR's author through
//      the same judge, when both net diffs agree by patch-id AND byte for byte in
//      what they change; the fixed link stays the carrier and the act gains no
//      field. "ab" for "a b" (one patch-id) refuses; so do a self, cross-repo or
//      chained declaration, an unmerged carrier (force or not), a changed context
//      line, a partial carry, a binary, rename or mode change, an empty diff, a diff
//      that is not the PR's own count, a hunk cut short, and anything GitHub can't
//      show. carryPull() serves a PR's JSON and its diff at its base and head.
//      (Wright 19:57, answer 2, and his 2026-11-06 22:01Z call on POS-867) a hidden
//      line can't credit, because a line below the first is plain text: every body
//      that hid it in any review round earns nothing, and credits with the same line
//      first. A sample was read on GitHub's own renderer.
//  20. (POS-867, POS-892; Wright 2026-11-05 15:41Z, widened 2026-11-07 17:16:15Z)
//      Starforge's own Apps, by bot user id AND login, credit wright only: an App's
//      PR earns fixed, its issue comment diagnosed or briefed, and nothing else. A
//      login or an id alone, a resident, keemin and Truey never do, and no App is a
//      founder account (POS-931/b's rows came out; its § 18 test is re-pinned).
//      (POS-1233; Darko's go 2026-11-25, Wright 13:55 EST) Facet's App is the fifth,
//      under the same rule: its id AND login pass, its forgeries and a pairing
//      crossed with another App's do not, and it credits wright only.
//
// ⚑ THE STORE IS A JS STUB (`acts-pen-stub.mjs`), as in quest-posts.test.mjs:
// this proves which acts and rows the pen writes and what the reads make of
// them, nothing about Postgres.
//
// THE FLIPS (NOTES.md in the lane folder holds the red lines): make
// judgeBugHand accept any handle and 1 goes red; drop the residents-index
// check from judgeHandleField and 7 goes red; the critter's four flips are in
// the bug-critter lane's NOTES.md. POS-649's flips: drop the founder's-PR refusal
// (bug-credit.mjs) and #3757's case goes red (it is accepted: wright's own PR
// is a founder's work crediting a founder, so the author check alone passes
// it); refuse every PR at diagnosed and briefed again and 13's own-PR case
// goes red; restore the recredit's founder refusal and 14's founder case goes
// red; skip the author
// check and 13's household, founder and unbound cases go red; make the link
// optional again and 13's missing-link case goes red.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { createServer } from "node:http";
import { installActsPen, uninstallActsPen, RECORD_ON } from "./acts-pen-stub.mjs";
import { holdMedia } from "./helpers/media-ledger.mjs";

Object.assign(process.env, RECORD_ON);
const { postAtTown, amendAtTown, advanceAtTown, closeAtTown } = await import("../src/events-store.mjs");
const { postsAtOffice } = await import("../src/town-posts.mjs");
const { townPostEvent } = await import("../src/town-post.mjs");
const { townStake } = await import("../src/town-stake.mjs");
const { compareRebuild, dryRun } = await import("../world2/tools/events-rebuild.mjs");
const { BUG_FINISHED } = await import("../src/bugs.mjs");
const { foldPostActs } = await import("../src/events.mjs");
const { planStages } = await import("../tools/bug-stage-plan.mjs"); // POS-1810: the stage pass, over this file's own advances

// The real clock: the pen refuses a row stamped for a window older than the open one.
const NOW = Date.now();

const WRIGHT = { household: "starforge", handles: new Set(["wright"]) };
const ERRANT = { household: "errant", handles: new Set(["errant"]) };
const FINN = { household: "finn", handles: new Set(["finn"]) };

// ── 13's accounts (POS-649): who wrote what on GitHub, and the houses they're bound to ──
// the-harbor's human signs in as harbor-human; finn is a solo resident pinned
// to finn-gh; drifter is bound to nothing; the founders' ids are their real ones.
const GH_ACCOUNT = Object.freeze({
  harbor: { id: 1001, login: "harbor-human" },
  finn: { id: 1002, login: "finn-gh" },
  drifter: { id: 1003, login: "drifter" },
  doors: { id: 334016343, login: "commander-and-chief" },
  wright: { id: 306351151, login: "wright-starforge" },
  keemin: { id: 67605380, login: "keeminlee" },
  // Starforge's own Apps, by the real ids of their bot users (20, and POS-931's 18), and the forgeries that must not pass for one
  rivetApp: { id: 340608403, login: "rivet-starforge[bot]" },
  bevelApp: { id: 341174930, login: "bevel-starforge[bot]" },
  jettoApp: { id: 342797059, login: "jetto-starforge[bot]" },
  artiApp: { id: 351277522, login: "arti-starforge[bot]" },
  facetApp: { id: 356377803, login: "facet-starforge[bot]" },
  trueyApp: { id: 350924601, login: "truey-starforge[bot]" },
  appLoginOnly: { id: 1004, login: "rivet-starforge[bot]" },
  appIdOnly: { id: 340608403, login: "not-rivet" },
  appIdNotBotId: { id: 5263298, login: "rivet-starforge[bot]" },
  // Facet's App's forgeries (POS-1233): the login alone, the id alone, its App ID as an account id, the
  // login without [bot], and its login on another App's bot user (a pairing crossed between two rows)
  facetLoginOnly: { id: 1005, login: "facet-starforge[bot]" },
  facetIdOnly: { id: 356377803, login: "not-facet" },
  facetAppIdNotBotId: { id: 5749264, login: "facet-starforge[bot]" },
  facetLookalike: { id: 356377803, login: "facet-starforge" },
  facetCrossed: { id: 351277522, login: "facet-starforge[bot]" },
});
// whose account a resident's own work on GitHub comes from
const ACCOUNT_OF = { errant: "harbor", ada: "harbor", finn: "finn", kinofire: "doors", "wayward-archivist": "doors", wright: "wright", keemin: "keemin" };

const HOUSES = [
  { slug: "the-harbor", ord: 1, residents: ["errant", "ada"], accounts: [GH_ACCOUNT.harbor] },
  { slug: "house-of-many-doors", ord: 2, residents: ["kinofire", "wayward-archivist"], accounts: [GH_ACCOUNT.doors] },
  { slug: "starforge", ord: 3, residents: ["wright", "mari"], accounts: [GH_ACCOUNT.keemin] },
];
const PINS = [{ handle: "finn", login: "finn-gh", gh_id: 1002 }];
// The office's residents index (the door reads the store's roll; see mcp.mjs § rollOf).
const ROLL = new Set(["wright", "keemin", "errant", "ada", "finn", "kinofire", "wayward-archivist", "mari"]);

// ── GitHub, stubbed: the one GET an earned advance makes (bug-credit.mjs) ────
const GITHUB = new Map();   // API path -> { status, body }, or { status, text } for a diff (18)
const github = createServer((req, res) => {
  // no reused socket: a synchronous git call (18's premise) can outlast the server's 5 s keep-alive, and fetch then reuses a closed socket and reads as GitHub down
  res.shouldKeepAlive = false;
  const hit = GITHUB.get(req.url) ?? { status: 404, body: { message: "Not Found" } };
  // a diff is served as GitHub serves one asked for application/vnd.github.diff: the text itself
  if (hit.text !== undefined) { res.writeHead(hit.status, { "content-type": "text/plain; charset=utf-8" }); res.end(hit.text); return; }
  res.writeHead(hit.status, { "content-type": "application/json" });
  res.end(JSON.stringify(hit.body));
});
await new Promise((ok) => github.listen(0, "127.0.0.1", ok));
const GITHUB_UP = `http://127.0.0.1:${github.address().port}`;
process.env.GITHUB_API_URL = GITHUB_UP;
github.unref();   // never holds the run open; closing it in an after hook ran early under --test-name-pattern

let ghSeq = 5000;
const userOf = (who) => GH_ACCOUNT[ACCOUNT_OF[who] ?? who];
/** An issue comment by `who`'s account, served by the stub; its link. */
function comment(who, { repo = "postmark", issue = 3500, id = ++ghSeq } = {}) {
  GITHUB.set(`/repos/postmark-town/${repo}/issues/comments/${id}`,
    { status: 200, body: { id, issue_url: `https://api.github.com/repos/postmark-town/${repo}/issues/${issue}`, user: userOf(who) } });
  return `https://github.com/postmark-town/${repo}/issues/${issue}#issuecomment-${id}`;
}
/** The merge commit a stubbed pull request carries (17): 40 hex, one per number. */
const shaOf = (n) => Number(n).toString(16).padStart(40, "c");
/**
 * A pull request by `who`'s account; its link. MERGED unless said otherwise
 * (17): since the stage guard, fixed waits for the merge.
 */
function pull(who, { repo = "postmark-office", n = ++ghSeq, state = "merged", draft = false } = {}) {
  GITHUB.set(`/repos/postmark-town/${repo}/pulls/${n}`, { status: 200, body: { number: n, user: userOf(who), draft,
    state: state === "open" ? "open" : "closed", merged: state === "merged", merge_commit_sha: state === "merged" ? shaOf(n) : null } });
  return `https://github.com/postmark-town/${repo}/pull/${n}`;
}
/**
 * A release tag on `fixLink`'s repo, served by the stub (17): it exists, and
 * GitHub's compare says it holds (or does not hold) the fix's merge. Its link.
 */
function tagFor(fixLink, { tag = "release/2026-w45", holds = true, exists = true } = {}) {
  const [, repo, n] = /postmark-town\/([^/]+)\/pull\/(\d+)$/.exec(fixLink);
  const base = `/repos/postmark-town/${repo}`;
  if (exists) GITHUB.set(`${base}/git/ref/tags/${tag}`, { status: 200, body: { ref: `refs/tags/${tag}` } });
  GITHUB.set(`${base}/compare/${shaOf(n)}...refs/tags/${tag}?per_page=1`, exists ? { status: 200, body: { status: holds ? "ahead" : "diverged" } } : { status: 404, body: { message: "Not Found" } });
  return `https://github.com/postmark-town/${repo}/releases/tag/${tag}`;
}
/** An issue opened by `who`'s account (a pull request when `pr`, as GitHub's issues API answers one); its link. */
function issue(who, { repo = "postmark", n = ++ghSeq, pr = false } = {}) {
  GITHUB.set(`/repos/postmark-town/${repo}/issues/${n}`,
    { status: 200, body: { number: n, user: userOf(who), ...(pr ? { pull_request: { url: "x" } } : {}) } });
  return `https://github.com/postmark-town/${repo}/issues/${n}`;
}

// ── the town's letters, as the store's town index holds them ────────────────
const LETTERS = new Map();   // id -> the letter's json
const letter = (id, from, to = "wright") => { LETTERS.set(id, { id, from, to, title: id, body: "the plan" }); return id; };

// ── the posts table, in memory, answering exactly the queries asked ─────────
function bugTables() {
  const posts = new Map();
  // the store's stamp_lines (066): canonical lines in ledger order, or null for
  // a store that has no such table yet
  const ledger = { lines: [], deltas: [] };
  const sealOf = (n) => createHash("sha256").update(ledger.lines.slice(0, n).join("\n")).digest("hex");
  const like = (pat) => new RegExp(`^${pat.split("%").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "s");
  const PC = ["id", "class", "title", "body", "author", "household", "place_mark", "place_x", "place_y",
    "starts", "ends", "state", "fields", "revised", "posted_act", "last_act"];
  const asJson = (v) => (typeof v === "string" ? JSON.parse(v) : v);
  const copy = (r) => ({ ...r, fields: { ...r.fields } });
  const byClass = (cls) => [...posts.values()].filter((r) => r.class === cls).sort((a, b) => a.id.localeCompare(b.id)).map(copy);
  const also = [
    [/^INSERT INTO posts/i, (q, p) => {
      if (posts.has(p[0])) throw new Error(`duplicate key value violates unique constraint "posts_pkey"`);
      const r = Object.fromEntries(PC.map((k, i) => [k, p[i]]));
      r.fields = asJson(r.fields);
      posts.set(p[0], r);
      return { rows: [], rowCount: 1 };
    }],
    [/^UPDATE posts SET/i, (q, p) => {
      const r = posts.get(p[0]);
      Object.assign(r, { title: p[1], body: p[2], place_mark: p[3], place_x: p[4], place_y: p[5],
        starts: p[6], ends: p[7], state: p[8], fields: asJson(p[9]), revised: p[10], last_act: p[11] });
      return { rows: [], rowCount: 1 };
    }],
    [/FROM posts WHERE id = \$1 AND class = \$2$/i, (q, p) => {
      const r = posts.get(p[0]);
      const hit = r && r.class === p[1];
      return { rows: hit ? [copy(r)] : [], rowCount: hit ? 1 : 0 };
    }],
    [/^SELECT id, state, ends FROM posts WHERE id LIKE \$1$/i, (q, p) => {
      const pre = p[0].replace(/%$/, "");
      const rows = [...posts.values()].filter((r) => r.id.startsWith(pre)).map((r) => ({ id: r.id, state: r.state, ends: r.ends }));
      return { rows, rowCount: rows.length };
    }],
    // POS-942: the bug class's rows carry their body (household-posts.mjs § BODY_CLASSES), so the read may ask for it
    [/^SELECT id, class, title, author, household, starts, ends, fields, state, last_act(?:, body)? FROM posts WHERE class = \$1 ORDER BY id$/i, (q, p) => {
      const rows = byClass(p[0]);
      return { rows, rowCount: rows.length };
    }],
    [/^SELECT post, handle, state FROM responses WHERE post = ANY\(\$1\) ORDER BY post, handle$/i, () => ({ rows: [], rowCount: 0 })],
    [/^SELECT \* FROM posts WHERE class = \$1 ORDER BY id$/i, (q, p) => { const rows = byClass(p[0]); return { rows, rowCount: rows.length }; }],
    [/^SELECT \* FROM responses WHERE kind = \$1 ORDER BY post, handle$/i, () => ({ rows: [], rowCount: 0 })],
    [/^SELECT to_regclass\('stamp_lines'\) IS NOT NULL AS ok$/i, () => ({ rows: [{ ok: ledger.lines !== null }], rowCount: 1 })],
    // The chain is read as a delta since POS-290 (post-history.mjs): its head,
    // the seal at the seq a process reached, and the post lines past it. Each
    // row's seq is its place in the list and its seal a digest of what it holds,
    // so a test that swaps the chain out is, as on a restored store, another chain.
    [/^SELECT seq, seal FROM stamp_lines ORDER BY seq DESC LIMIT 1$/i, () => {
      if (ledger.lines === null) throw new Error('relation "stamp_lines" does not exist');
      const n = ledger.lines.length;
      return n ? { rows: [{ seq: n, seal: sealOf(n) }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }],
    [/^SELECT seal FROM stamp_lines WHERE seq = \$1$/i, (q, p) => {
      const n = Number(p[0]);
      return n >= 1 && n <= ledger.lines.length ? { rows: [{ seal: sealOf(n) }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }],
    [/^SELECT seq, canonical FROM stamp_lines WHERE seq > \$1 AND seq <= \$2 AND canonical LIKE \$3 ORDER BY seq$/i, (q, p) => {
      ledger.deltas.push([Number(p[0]), Number(p[1])]);
      const rows = ledger.lines.map((canonical, i) => ({ seq: i + 1, canonical }))
        .filter((r) => r.seq > Number(p[0]) && r.seq <= Number(p[1]) && like(p[2]).test(r.canonical));
      return { rows, rowCount: rows.length };
    }],
    // the recredit's row lock (review-3842-578 § 3): the bug's row, FOR UPDATE
    [/^SELECT id FROM posts WHERE id = \$1 AND class = \$2 FOR UPDATE$/i, (q, p) => {
      const r = posts.get(p[0]);
      const hit = r && r.class === p[1];
      return { rows: hit ? [{ id: r.id }] : [], rowCount: hit ? 1 : 0 };
    }],
    [/^SELECT json FROM town_letters WHERE id = \$1$/i, (q, p) => {
      const l = LETTERS.get(p[0]);
      return l ? { rows: [{ json: JSON.stringify(l) }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }],
  ];
  return { posts, also, ledger };
}

function setup() {
  const t = bugTables();
  process.env.GITHUB_API_URL = GITHUB_UP;
  const pen = installActsPen({ households: HOUSES, pins: PINS, also: t.also });
  return { ...t, pen };
}
test.afterEach(() => uninstallActsPen());

async function refusedWith(p, code, re) {
  await assert.rejects(p, (e) => { assert.equal(e.code, code, `${e.code} ${e.defect}`); if (re) assert.match(`${e.defect} ${e.hint}`, re); return true; });
}

const BUG = { class: "bug", title: "The door sticks", body: "The front door of the post office does not open on the second try." };
const ID = "errant/the-door-sticks";

// POS-713: an advance moves one rung, and a rung no one earned is skipped on the record.
const LADDER = ["reported", "confirmed", "reproduced", "diagnosed", "briefed", "fixed", "shipped"];
/** Skip every rung after where `id` stands, through `stage`, one skip act each (wright's hand). */
async function skipThrough(id, stage, reason = "no one earned it in this test") {
  const at = (await postsAtOffice({ class: "bug", post: id }, { now: NOW, roll: ROLL })).post.state;
  for (const s of LADDER.slice(LADDER.indexOf(at) + 1, LADDER.indexOf(stage) + 1))
    await advanceAtTown({ post: id, skip: s, reason }, WRIGHT, { now: NOW, roll: ROLL });
}

// ── 1 ───────────────────────────────────────────────────────────────────────

test("1 · a resident posts a bug as themselves; a non-hand's advance is refused by name and writes nothing; a hand's advance to confirmed credits the reporter", async () => {
  const { pen, posts } = setup();
  const r = await postAtTown({ ...BUG, steps: "Open it, close it, open it again.", record: "act 4171" }, ERRANT, { now: NOW, roll: ROLL });
  assert.equal(r.post.id, ID);
  assert.deepEqual([r.post.class, r.post.author, r.post.household, r.post.state], ["bug", "errant", "hh:the-harbor", "reported"]);
  assert.deepEqual(r.post.fields, { steps: "Open it, close it, open it again.", record: "act 4171" });
  assert.match(r.receipt, /posted: errant\/the-door-sticks \(a bug\), reported by errant\./);
  assert.match(r.receipt, /A bug takes no stake/);
  const [posted] = pen.rows();
  assert.deepEqual([posted.class, posted.action, posted.actor, posted.object], ["bug", "post", "errant", ID]);

  const before = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed" }, FINN, { now: NOW, roll: ROLL }), 403, /only the town's hands advance a bug/);
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed" }, ERRANT, { now: NOW, roll: ROLL }), 403, /only the town's hands advance a bug/);
  assert.equal(pen.rows().length, before, "a refused advance wrote an act");
  assert.equal(posts.get(ID).state, "reported");

  const a = await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual([a.stage, a.credit, a.hand, a.stamps], ["confirmed", "errant", "wright", 2]);
  assert.match(a.receipt, /advanced: errant\/the-door-sticks reported → confirmed by wright's hand; the ladder owes errant 2 stamps for confirmed, paid by the reviewed stage pass \(not by this act\)/);
  const adv = pen.rows().at(-1);
  assert.deepEqual([adv.class, adv.action, adv.actor, adv.object], ["bug", "advance", "wright", ID]);
  assert.deepEqual(JSON.parse(adv.payload), { post: ID, from: "reported", to: "confirmed", credit: "errant", hand: "wright" });
  assert.equal(posts.get(ID).state, "confirmed");
  assert.equal(posts.get(ID).author, "errant", "the advance moved the stage, not the authorship");
});

// ── 2 ───────────────────────────────────────────────────────────────────────

test("2 · a stake on a bug is refused by name — at post, at the stake door, and on the other acts", async () => {
  const { pen } = setup();
  const atPost = await townPostEvent({ ...BUG, stamps: 3 }, ERRANT);
  assert.equal(atPost.error, "bounce");
  assert.equal(atPost.code, 422);
  assert.match(atPost.defect, /a bug takes no stake/);
  assert.match(atPost.hint, /it feels odd to wait for stakers for a clearly broken thing/);
  assert.equal(pen.rows().length, 0, "a refused post wrote an act");

  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  // The stake door: a bug is not a mark, and the refusal says it is a bug, by name.
  const staked = await townStake({ mark: ID, stamps: 2 }, FINN);
  assert.equal(staked.error, "bounce");
  assert.equal(staked.code, 422);
  assert.match(staked.defect, /"errant\/the-door-sticks" is a bug, and a bug takes no stake/);
  assert.equal(staked.class, "bug");
  // …and a mark the town does not hold that is NOT a bug still gets the lane guard's own answer
  const stray = await townStake({ mark: "errant/no-such-thing", stamps: 2 }, FINN);
  assert.notEqual(stray.class, "bug");
  await refusedWith(amendAtTown({ post: ID, stamps: 1 }, ERRANT, { now: NOW, roll: ROLL }), 422, /takes no stake/);
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", stamps: 1 }, WRIGHT, { now: NOW, roll: ROLL }), 422, /takes no stake/);
  assert.equal(pen.rows().length, 1);
});

// ── 3 ───────────────────────────────────────────────────────────────────────

test("3 · a hand posts on a resident's behalf: the reporter is the author and is credited, the act names the hand; a non-hand's `for` is refused", async () => {
  const { pen } = setup();
  const r = await postAtTown({ ...BUG, for: "ada" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(r.post.id, "ada/the-door-sticks");
  assert.deepEqual([r.post.author, r.post.household, r.hand], ["ada", "hh:the-harbor", "wright"]);
  assert.match(r.receipt, /reported by ada, put up by wright's hand/);
  const act = pen.rows().at(-1);
  assert.equal(act.actor, "ada");
  assert.equal(JSON.parse(act.payload).hand, "wright");
  const a = await advanceAtTown({ post: "ada/the-door-sticks", to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(a.credit, "ada", "confirmed credits the reporter, not the hand that put it up");

  await refusedWith(postAtTown({ ...BUG, for: "ada" }, ERRANT, { now: NOW, roll: ROLL }), 403, /only the town's hands post a bug on a resident's behalf/);
  await refusedWith(postAtTown({ ...BUG, for: "Not A Handle" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /for names a resident by handle/);
  // a second bug with the same title takes the next id; ids are never reused
  const again = await postAtTown({ ...BUG, for: "ada" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(again.post.id, "ada/the-door-sticks-2");
});

// ── 4 ───────────────────────────────────────────────────────────────────────

test("4 · the reporter amends until confirmed and the hands after; only the changed fields are recorded", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  const am = await amendAtTown({ post: ID, steps: "Open, close, open.", title: BUG.title }, ERRANT, { now: NOW, roll: ROLL });
  assert.deepEqual(am.amended, ["steps"], "the unchanged title is not recorded");
  assert.deepEqual(JSON.parse(pen.rows().at(-1).payload), { post: ID, changed: ["steps"], fields: { steps: "Open, close, open." } });
  await refusedWith(amendAtTown({ post: ID, title: "mine now" }, FINN, { now: NOW, roll: ROLL }), 403, /not yours to amend/);
  // issue is amendable (Wright's ruling on #257): the reporter links a discussion opened after the post
  const linked = await amendAtTown({ post: ID, issue: "https://github.com/postmark-town/postmark/issues/1" }, ERRANT, { now: NOW, roll: ROLL });
  assert.deepEqual(linked.amended, ["issue"]);
  assert.deepEqual(JSON.parse(pen.rows().at(-1).payload).fields, { issue: "https://github.com/postmark-town/postmark/issues/1" });
  await refusedWith(amendAtTown({ post: ID, issue: "https://example.com/x" }, ERRANT, { now: NOW, roll: ROLL }), 422, /GitHub issue on the town's own repos/);
  await refusedWith(amendAtTown({ post: ID, body: "x".repeat(601) }, ERRANT, { now: NOW, roll: ROLL }), 422, /at most 600 characters/);
  await refusedWith(amendAtTown({ post: ID, steps: "Open, close, open." }, ERRANT, { now: NOW, roll: ROLL }), 422, /nothing to amend/);

  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await refusedWith(amendAtTown({ post: ID, title: "The door sticks, twice" }, ERRANT, { now: NOW, roll: ROLL }), 409, /only the town's hands amend it now/);
  const byHand = await amendAtTown({ post: ID, record: "https://postmark.town/api/release" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual(byHand.amended, ["record"]);
  assert.equal(JSON.parse(pen.rows().at(-1).payload).hand, "wright");
  assert.equal(posts.get(ID).fields.record, "https://postmark.town/api/release");
  assert.equal(posts.get(ID).fields.steps, "Open, close, open.", "an amend of one field left the other standing");
  // POS-389: a housemate's OWN key naming the hand is not the hand
  const ownKey = { household: "starforge", handles: new Set(["wright", "mari"]), keyKind: "claim", heldBy: "resident", claimedHandle: "mari" };
  await refusedWith(amendAtTown({ post: ID, handle: "wright", record: "https://postmark.town/api/other" }, ownKey, { now: NOW, roll: ROLL }), 403, /not yours to amend/);
  await refusedWith(advanceAtTown({ post: ID, handle: "wright", to: "not-a-bug" }, ownKey, { now: NOW, roll: ROLL }), 403, /not this key's own hand/);
});

// ── 5 ───────────────────────────────────────────────────────────────────────

test("5 · the advance's law: forward only, a skip pays nothing, credit from reproduced on, size at fixed, grade at briefed", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await refusedWith(advanceAtTown({ post: ID, to: "reported" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /not a stage a bug advances to/);
  await refusedWith(advanceAtTown({ post: ID, to: "wontfix" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /not a stage a bug advances to/);

  // a jump is refused (POS-713): it names the first unrecorded rung and both ways forward, and writes nothing
  const n0 = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL }), 409,
    /^"errant\/the-door-sticks" stands reported, and confirmed is not recorded yet record or skip confirmed first: \{ post, to: "confirmed", … \} when someone earned it, or \{ post, skip: "confirmed", reason \} when no one did \(a skip credits no one and pays nothing\)$/);
  await refusedWith(advanceAtTown({ post: ID, to: "shipped" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /stands reported, and confirmed is not recorded yet/);
  assert.equal(pen.rows().length, n0, "a refused jump wrote an act");
  // the rungs no one earned are skipped on the record, one per call; each rung's own law is judged one rung below it
  await skipThrough(ID, "confirmed");
  await refusedWith(advanceAtTown({ post: ID, to: "reproduced" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /reproduced names whom it credits/);
  await skipThrough(ID, "reproduced");
  const jump = await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(jump.stamps, 5);
  assert.doesNotMatch(jump.receipt, /skipped/);
  await refusedWith(advanceAtTown({ post: ID, to: "reproduced", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /already stands diagnosed/);
  // POS-1810: not-a-bug may now leave from here (its own test below); a duplicate still may not, in its unchanged words
  await refusedWith(advanceAtTown({ post: ID, to: "duplicate", of: "finn/nothing" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /^a bug leaves as duplicate only from reported or confirmed /);
  await refusedWith(advanceAtTown({ post: ID, to: "briefed", credit: "finn", size: "M" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /size is fixed's/);
  await refusedWith(advanceAtTown({ post: ID, to: "briefed", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /briefed needs a grade/);

  const brief = await advanceAtTown({ post: ID, to: "briefed", credit: "finn", grade: "heavy", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(brief.stamps, 5, "a heavy revision pays 5");
  // POS-1810: diagnosed is the last not-a-bug exit; briefed has none
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL }), 409,
    /^a bug leaves as not-a-bug only from reported, confirmed, reproduced or diagnosed "errant\/the-door-sticks" stands briefed; move it forward along /);
  await refusedWith(advanceAtTown({ post: ID, to: "fixed", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /fixed needs a size/);
  const FINN_PR = pull("finn");
  const fix = await advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "M", critter: "Hinge Nibbler", link: FINN_PR }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(fix.stamps, 25);
  const { links, ...rest } = posts.get(ID).fields;
  assert.deepEqual(rest, { grade: "heavy", size: "M", critter: "Hinge Nibbler", named_by: "finn" });
  assert.deepEqual(Object.keys(links), ["diagnosed", "briefed", "fixed"], "each earned stage keeps its link");
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /leaves as not-a-bug only from reported, confirmed, reproduced or diagnosed/);
  await refusedWith(advanceAtTown({ post: ID, to: "duplicate", of: "finn/nothing" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /leaves as duplicate only from reported or confirmed/);
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /shipped pays nothing and credits no one/);
  const ship = await advanceAtTown({ post: ID, to: "shipped", link: tagFor(FINN_PR) }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(ship.stamps, 0);
  assert.match(ship.receipt, /shipped pays nothing/);
  await refusedWith(advanceAtTown({ post: ID, to: "shipped" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /is finished \(shipped\)/);
  await refusedWith(amendAtTown({ post: ID, title: "x" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /is finished/);
  // …but a hand may still link its issue, at any stage
  const late = await amendAtTown({ post: ID, issue: "https://github.com/postmark-town/postmark-office/issues/256" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual(late.amended, ["issue"]);
  assert.equal(posts.get(ID).fields.issue, "https://github.com/postmark-town/postmark-office/issues/256");
  await refusedWith(closeAtTown({ post: ID }, WRIGHT, { now: NOW, roll: ROLL }), 422, /a bug is not closed/);
  assert.equal(pen.rows().filter((r) => r.action === "advance").length, 4);
  // the reporter may not link it after confirmed
  await refusedWith(amendAtTown({ post: ID, issue: "https://github.com/postmark-town/postmark/issues/2" }, ERRANT, { now: NOW, roll: ROLL }), 409, /is finished/);
});

test("5 · a duplicate names a standing bug that is not itself; not-a-bug leaves from confirmed", async () => {
  const { posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await postAtTown({ ...BUG, title: "The door sticks again" }, FINN, { now: NOW, roll: ROLL });
  const dup = "finn/the-door-sticks-again";
  await refusedWith(advanceAtTown({ post: dup, to: "duplicate" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /names the bug it duplicates/);
  await refusedWith(advanceAtTown({ post: dup, to: "duplicate", of: dup }, WRIGHT, { now: NOW, roll: ROLL }), 422, /not a duplicate of itself/);
  await refusedWith(advanceAtTown({ post: dup, to: "duplicate", of: "finn/nothing" }, WRIGHT, { now: NOW, roll: ROLL }), 404, /no bug "finn\/nothing"/);
  await refusedWith(advanceAtTown({ post: dup, to: "confirmed", of: ID }, WRIGHT, { now: NOW, roll: ROLL }), 422, /of is duplicate's/);
  const d = await advanceAtTown({ post: dup, to: "duplicate", of: ID }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(d.stamps, 0);
  assert.deepEqual([posts.get(dup).state, posts.get(dup).fields.of], ["duplicate", ID]);
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(posts.get(ID).state, "not-a-bug");
});

test("5 · a bug's text is judged: title and body required, body ≤ 600, issue on the town's own repos", async () => {
  setup();
  await refusedWith(postAtTown({ class: "bug", body: "x" }, ERRANT, { now: NOW, roll: ROLL }), 422, /a bug needs a title/);
  await refusedWith(postAtTown({ class: "bug", title: "x" }, ERRANT, { now: NOW, roll: ROLL }), 422, /a bug needs a body/);
  await refusedWith(postAtTown({ ...BUG, body: "y".repeat(601) }, ERRANT, { now: NOW, roll: ROLL }), 422, /a bug's body is at most 600 characters/);
  await refusedWith(postAtTown({ ...BUG, issue: "https://github.com/someone-else/postmark/issues/1" }, ERRANT, { now: NOW, roll: ROLL }), 422, /GitHub issue on the town's own repos/);
  const ok = await postAtTown({ ...BUG, issue: "https://github.com/postmark-town/postmark-office/issues/256" }, ERRANT, { now: NOW, roll: ROLL });
  assert.equal(ok.post.fields.issue, "https://github.com/postmark-town/postmark-office/issues/256");
  // a stray field of another lane is refused by name at the door
  const stray = await townPostEvent({ ...BUG, starts: "2026-10-01T00:00:00Z" }, ERRANT);
  assert.match(stray.defect, /a bug does not take: starts/);
});

// ── CORE-32 · the reporter's self-fix declaration ───────────────────────────
//
// `fix_myself` is an optional boolean at POST only: the reporter says they'd like first go at fixing it themselves. It is recorded, not enforced: only
// `true` is carried (fields.fix_myself), so false and omission leave every record byte-for-byte as before. The tests below fail if the card advertises
// the field and the writer drops it, at each seam: the post act's payload, the posts row, the posts read, and the rebuild.

test("CORE-32 · fix_myself: true is carried from the door through the act, the row, the read and the rebuild; the card advertises it (and amend does not)", async () => {
  const { pen, posts } = setup();
  const { BUG_POST_PROPERTIES, TOWN_POST_TOOLS } = await import("../src/town-post.mjs");
  assert.equal(BUG_POST_PROPERTIES.fix_myself?.type, "boolean", "the card advertises the field, as a boolean");
  assert.match(BUG_POST_PROPERTIES.fix_myself.description, /^class "bug", post only: optional — true says you'd like first go at the cause, the brief and the fix yourself: your seven days run from reproduced/);
  const amendCard = TOWN_POST_TOOLS.find((t) => t.name === "town_amend").inputSchema.properties;
  assert.equal("fix_myself" in amendCard, false, "amend does not take it");

  // through the REAL door seam (townPostEvent validates the lane, then the writer)
  const viaDoor = await townPostEvent({ ...BUG, fix_myself: true }, ERRANT, { roll: ROLL });
  assert.equal(viaDoor?.error, undefined, JSON.stringify(viaDoor));
  const r = await postAtTown({ ...BUG, title: "The latch sticks", fix_myself: true }, ERRANT, { now: NOW, roll: ROLL });
  assert.equal(r.post.fields.fix_myself, true, "the post answer carries it: the writer did not drop it");
  assert.equal(JSON.parse(pen.rows().at(-1).payload).fields.fix_myself, true, "the post act's payload carries it");
  assert.equal(posts.get(r.post.id).fields.fix_myself, true, "the posts row carries it");
  const read = await postsAtOffice({ class: "bug", post: r.post.id }, { now: NOW, roll: ROLL });
  assert.equal(read.post.fields.fix_myself, true, "the ladder read the Bug Catcher uses carries it");
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));   // the rebuild folds the act back into exactly the row the pen wrote, flag included
  // amend takes no such control: it neither changes it nor records it
  await refusedWith(amendAtTown({ post: r.post.id, fix_myself: false }, ERRANT, { now: NOW, roll: ROLL }), 422, /nothing to amend/);
  assert.equal(posts.get(r.post.id).fields.fix_myself, true, "an amend did not touch it");
});

test("CORE-32 · both published bug-argument lists name fix_myself (the town tool's description and the flat town_post description), as the card does", () => {
  // The delisted flat tool teaches nothing: a resident's agent learns the bug post from these two sentences, so a field missing from either goes unused.
  for (const file of ["src/town-apex.mjs", "src/mcp.mjs"]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(src.includes('args: { class: \\"bug\\", title, body, issue?, steps?, record?, fix_myself?, handle? }') || src.includes('args { class: \\"bug\\", title, body (at most 600 characters), issue?, steps?, record?, fix_myself?, handle? }'), `${file}: the bug's argument list names fix_myself?`);
    assert.ok(!/issue\?, steps\?, record\?, handle\?/.test(src), `${file}: no bug argument list is left without it`);
  }
});

test("CORE-32 · fix_myself: false and omitted both leave the record exactly as before (the open default)", async () => {
  const { pen } = setup();
  const omitted = await postAtTown({ ...BUG, title: "The latch sticks" }, ERRANT, { now: NOW, roll: ROLL });
  const unset = await postAtTown({ ...BUG, title: "The hinge sticks", fix_myself: false }, ERRANT, { now: NOW, roll: ROLL });
  assert.deepEqual(omitted.post.fields, {});
  assert.deepEqual(unset.post.fields, {}, "false records nothing");
  const [a, b] = pen.rows().slice(-2).map((x) => JSON.parse(x.payload).fields);
  assert.deepEqual([a, b], [{}, {}]);
  assert.equal((await postsAtOffice({ class: "bug", post: unset.post.id }, { now: NOW, roll: ROLL })).post.fields.fix_myself, undefined);
});

test("CORE-32 · fix_myself must be a boolean: a string, number, null or object is refused by name and writes nothing; and it is a bug's only", async () => {
  const { pen } = setup();
  const before = pen.rows().length;
  for (const bad of ["true", "yes", 1, 0, null, {}, []]) {
    const refused = await postAtTown({ ...BUG, fix_myself: bad }, ERRANT, { now: NOW, roll: ROLL }).then(() => null, (e) => e);
    assert.ok(refused, `${JSON.stringify(bad)} was accepted`);
    assert.equal(refused.code, 422);
    assert.equal(refused.field, "fix_myself");
    assert.match(refused.defect, /fix_myself is true or false/);
  }
  assert.equal(pen.rows().length, before, "a refused post wrote an act");
  // another class refuses it by name, at the door's own lane check
  for (const cls of ["event", "quest", "ballot"]) {
    const stray = await townPostEvent({ class: cls, title: "t", body: "b", quest: "q", topic: "t", fix_myself: true }, WRIGHT);
    assert.match(stray?.defect ?? "", /does not take: .*fix_myself/, `class ${cls}`);
  }
  assert.equal(pen.rows().length, before, "no act was written for another class");
});

// ── 6 ───────────────────────────────────────────────────────────────────────

test("6 · the posts read answers class bug with its finished states; the rebuild folds the bug acts into exactly the rows the pen wrote", async () => {
  const { pen } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await postAtTown({ ...BUG, for: "ada" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await amendAtTown({ post: ID, steps: "Twice." }, WRIGHT, { now: NOW, roll: ROLL });
  const FIXED_BY_FINN = pull("finn");
  await skipThrough(ID, "briefed");
  await advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "S", critter: "Stickle", link: FIXED_BY_FINN }, WRIGHT, { now: NOW, roll: ROLL });

  const r = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
  assert.deepEqual(r.finished, [...BUG_FINISHED]);
  assert.deepEqual(r.finished, ["shipped", "duplicate", "not-a-bug"]);
  assert.equal(r.total, 2);
  const one = r.posts.find((p) => p.id === ID);
  assert.deepEqual([one.class, one.state, one.author, one.latest.act], ["bug", "fixed", "errant", "advance"]);
  assert.deepEqual(one.fields, { steps: "Twice.", size: "S", critter: "Stickle", named_by: "finn", links: { fixed: FIXED_BY_FINN } });
  const single = await postsAtOffice({ class: "bug", post: "ada/the-door-sticks" }, { now: NOW, roll: ROLL });
  assert.equal(single.post.state, "reported");
  // POS-942: the reporter's own words are on the public read, the list's rows and one post alike, exactly as posted
  assert.equal(one.body, BUG.body, "the list row carries the body");
  assert.equal(single.post.body, BUG.body, "and so does one post, read by its id");
  assert.ok(r.posts.every((p) => typeof p.body === "string"), "every bug row on the page has a body field");

  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
  assert.deepEqual([out.counts.bug_acts, out.counts.bugs], [8, 2], "two posts, the amend, confirmed, three skips and fixed");
  // and the equality can fail: a row the acts do not derive is drift
  const acts = pen.rows().filter((a) => a.class === "bug").map((a) => ({ ...a, payload: JSON.parse(a.payload) }));
  const drifted = compareRebuild({ posts: [{ id: "errant/ghost", class: "bug", title: "", body: "", author: "errant", state: "reported", fields: {}, revised: 0, posted_act: 1, last_act: 1 }], responses: [] }, acts);
  assert.equal(drifted.equal, false);
});

// ── 7 ───────────────────────────────────────────────────────────────────────

test("7 · for and credit name a resident in the office's residents index, or are refused by name and write nothing; no index, no guess", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  const before = pen.rows().length;
  await refusedWith(postAtTown({ ...BUG, for: "tpyo" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /"tpyo" is not a resident here/);
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await refusedWith(advanceAtTown({ post: ID, to: "reproduced", credit: "tpyo" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /"tpyo" is not a resident here/);
  assert.equal(pen.rows().length, before + 1, "a refused for or credit wrote an act");
  assert.equal(posts.get(ID).state, "confirmed");
  // an office that cannot read its residents index refuses; it never records an unchecked handle
  await refusedWith(advanceAtTown({ post: ID, to: "reproduced", credit: "finn" }, WRIGHT, { now: NOW, roll: null }), 503, /cannot read its residents index/);
  await refusedWith(postAtTown({ ...BUG, for: "ada" }, WRIGHT, { now: NOW }), 503, /cannot read its residents index/);
  // confirmed's default credit is the reporter, who posted it, so it needs no index
  const ok = await advanceAtTown({ post: ID, to: "reproduced", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(ok.credit, "finn");
});

// ── 8 ───────────────────────────────────────────────────────────────────────

/** Walk the door-sticks bug up to briefed, crediting finn; returns nothing. */
async function toBriefed() {
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await skipThrough(ID, "reproduced");
  await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "briefed", credit: "finn", grade: "light", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
}

test("8 · an advance to fixed without a critter is refused by name, says who names it and how, and writes nothing", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const before = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "M", link: pull("finn") }, WRIGHT, { now: NOW, roll: ROLL }), 422,
    /fixed needs a critter: the resident who fixes a bug names it .*critter: "<name>", 1–40 characters on one line — the fixer chooses it and tells the town's hands \(wright, keemin, bugcatcher\) in the PR or the issue/);
  for (const bad of ["", "   ", 7, "Hinge\nNibbler", "x".repeat(41)])
    await refusedWith(advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "M", critter: bad }, WRIGHT, { now: NOW, roll: ROLL }), 422, /critter is/);
  assert.equal(pen.rows().length, before, "a refused fixed wrote an act");
  assert.equal(posts.get(ID).state, "briefed");
  // 40 characters is a name; the count is characters, not UTF-16 units
  const ok = await advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "M", critter: "🐛".repeat(40), link: pull("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(ok.critter, "🐛".repeat(40));
});

test("8 · critter on any stage but fixed is refused by name", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await postAtTown({ ...BUG, title: "The door sticks again" }, FINN, { now: NOW, roll: ROLL });
  const before = pen.rows().length;
  const WHY = /critter is fixed's: the resident who fixes a bug names it .*only an advance to fixed takes critter/;
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", critter: "Nib" }, WRIGHT, { now: NOW, roll: ROLL }), 422, WHY);
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug", critter: "Nib" }, WRIGHT, { now: NOW, roll: ROLL }), 422, WHY);
  await refusedWith(advanceAtTown({ post: "finn/the-door-sticks-again", to: "duplicate", of: ID, critter: "Nib" }, WRIGHT, { now: NOW, roll: ROLL }), 422, WHY);
  assert.equal(pen.rows().length, before);
  // each later rung refuses a critter from the rung below it (POS-713: an advance moves one rung), and then records without one
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  for (const [to, more] of [["reproduced", {}], ["diagnosed", { link: comment("finn") }], ["briefed", { grade: "light", link: comment("finn") }]]) {
    const n = pen.rows().length;
    await refusedWith(advanceAtTown({ post: ID, to, credit: "finn", critter: "Nib", ...more }, WRIGHT, { now: NOW, roll: ROLL }), 422, WHY);
    assert.equal(pen.rows().length, n);
    await advanceAtTown({ post: ID, to, credit: "finn", ...more }, WRIGHT, { now: NOW, roll: ROLL });
  }
  await advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "S", critter: "Nib", link: pull("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", critter: "Nib" }, WRIGHT, { now: NOW, roll: ROLL }), 422, WHY);
  assert.equal(posts.get(ID).state, "fixed");
});

test("8 · a fixed bug's posts read carries critter and named_by (the fixer's credit), and the rebuild folds them", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const ADA_PR = pull("ada");
  const fix = await advanceAtTown({ post: ID, to: "fixed", credit: "ada", size: "L", critter: "  Hinge Nibbler  ", link: ADA_PR }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual([fix.critter, fix.credit, fix.stamps], ["Hinge Nibbler", "ada", 50]);
  assert.ok(fix.receipt.endsWith(`; its critter is "Hinge Nibbler", named by ada; fixed points at ${ADA_PR}`), fix.receipt);
  assert.deepEqual(JSON.parse(pen.rows().at(-1).payload),
    { post: ID, from: "briefed", to: "fixed", credit: "ada", fields: { size: "L", critter: "Hinge Nibbler", named_by: "ada", links: { ...posts.get(ID).fields.links, fixed: ADA_PR } }, hand: "wright" });
  assert.deepEqual([posts.get(ID).fields.critter, posts.get(ID).fields.named_by], ["Hinge Nibbler", "ada"]);

  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual([one.state, one.fields.critter, one.fields.named_by], ["fixed", "Hinge Nibbler", "ada"]);
  const all = (await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL })).posts.find((p) => p.id === ID);
  assert.deepEqual([all.fields.critter, all.fields.named_by], ["Hinge Nibbler", "ada"]);
  // shipping it keeps the name
  await advanceAtTown({ post: ID, to: "shipped", link: tagFor(ADA_PR) }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual([posts.get(ID).fields.critter, posts.get(ID).fields.named_by], ["Hinge Nibbler", "ada"]);

  // the rebuild: the acts alone derive the name and its namer, and the table agrees
  const acts = pen.rows().filter((a) => a.class === "bug").map((a) => ({ ...a, payload: JSON.parse(a.payload) }));
  const rebuilt = foldPostActs(acts).posts.get(ID);
  assert.deepEqual([rebuilt.fields.critter, rebuilt.fields.named_by], ["Hinge Nibbler", "ada"]);
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
  // …and a stored row that lost the name is drift
  const lost = { ...posts.get(ID), fields: { ...posts.get(ID).fields } };
  delete lost.fields.critter;
  const drifted = compareRebuild({ posts: [lost], responses: [] }, acts);
  assert.equal(drifted.equal, false);
  assert.match(drifted.drift.join("\n"), /fields: stored .* the acts derive .*"critter":"Hinge Nibbler"/);
});

test("8 · a name with markup is stored and returned as plain text, exactly as sent", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const NAME = `<b>Bitey</b> & <img src=x onerror="1">`;
  assert.ok([...NAME].length <= 40);
  const fix = await advanceAtTown({ post: ID, to: "fixed", credit: "finn", size: "M", critter: NAME, link: pull("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(fix.critter, NAME);
  assert.equal(JSON.parse(pen.rows().at(-1).payload).fields.critter, NAME, "the act keeps the characters, not an escaped or stripped copy");
  assert.equal(posts.get(ID).fields.critter, NAME);
  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.equal(one.fields.critter, NAME);
  assert.equal(typeof one.fields.critter, "string");
});

// ── 9 · the reveal at ship (POS-236) ───────────────────────────────────────

const { revealAtTown } = await import("../src/events-store.mjs");
// Three pictures the town holds: a candidate is checked against the media
// ledger before the reveal is written (POS-738).
const PAINTED = ["1", "2", "3"].map((n) => `https://media.postmark.town/media/iris/${n.repeat(64)}.png`);
holdMedia(...PAINTED);
const ADA = { household: "the-harbor", handles: new Set(["ada"]) };

async function toShipped() {
  await toBriefed();
  const PR = pull("ada");
  await advanceAtTown({ post: ID, to: "fixed", credit: "ada", size: "M", critter: "Hinge Nibbler", link: PR }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "shipped", link: tagFor(PR) }, WRIGHT, { now: NOW, roll: ROLL });
}

test("9 · the reveal: a hand sets Iris's three candidates, the fixer picks one, the jar reads the picked image, and the rebuild folds it", async () => {
  const { pen, posts } = setup();
  await toShipped();

  const set = await revealAtTown({ post: ID, candidates: PAINTED }, WRIGHT, { now: NOW });
  assert.deepEqual(set.reveal, { candidates: PAINTED, pick: null, image: null, picked_by: null });
  assert.match(set.receipt, /candidates set on errant\/the-door-sticks by wright's hand: 3 images for "Hinge Nibbler"; ada picks one/);
  const setAct = pen.rows().at(-1);
  assert.deepEqual([setAct.class, setAct.action, setAct.actor, setAct.object], ["bug", "reveal", "wright", ID]);
  assert.equal(posts.get(ID).state, "shipped", "a reveal moves no stage");

  const before = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.equal(before.fields.reveal.image, null, "until the pick, the jar has no image to show");

  const pick = await revealAtTown({ post: ID, pick: 2 }, ADA, { now: NOW });
  assert.deepEqual(pick.reveal, { candidates: PAINTED, pick: 2, image: PAINTED[1], picked_by: "ada" });
  assert.match(pick.receipt, /revealed: errant\/the-door-sticks's critter "Hinge Nibbler" is candidate 2, chosen by ada/);
  assert.deepEqual(JSON.parse(pen.rows().at(-1).payload), { post: ID, reveal: pick.reveal, hand: "ada" });

  // the jar: the posts read carries the picked image beside the name and its namer
  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual([one.fields.critter, one.fields.named_by, one.fields.reveal.image], ["Hinge Nibbler", "ada", PAINTED[1]]);
  const all = (await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL })).posts.find((p) => p.id === ID);
  assert.equal(all.fields.reveal.image, PAINTED[1]);

  // the rebuild: the acts alone derive the reveal, and the table agrees
  const acts = pen.rows().filter((a) => a.class === "bug").map((a) => ({ ...a, payload: JSON.parse(a.payload) }));
  assert.deepEqual(foldPostActs(acts).posts.get(ID).fields.reveal, pick.reveal);
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
});

test("9 · CORE-25: one portrait per critter: a hand's single-candidate reveal sets the image at once, with no pick, and the jar and the rebuild read it", async () => {
  // RULED, Darko 2026-10-27 09:14 EDT and 2026-10-29 00:04 EDT (CORE-25/a): "one portrait plus a certificate letter (no pick from three)".
  // Until 2026-11-06 this asserted that a reveal held exactly three candidates and the fixer chose.
  const { pen, posts } = setup();
  await toShipped();

  const done = await revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW });
  assert.deepEqual(done.reveal, { candidates: [PAINTED[0]], pick: 1, image: PAINTED[0], picked_by: "wright" },
    'LAW CORE-25: "one portrait per critter … with no pick step": the town hand\'s one candidate is the image');
  assert.match(done.receipt, /revealed: errant\/the-door-sticks's critter "Hinge Nibbler" has its portrait, set by wright; the jar shows it from now on/);
  assert.deepEqual(JSON.parse(pen.rows().at(-1).payload), { post: ID, reveal: done.reveal, hand: "wright" });
  assert.equal(posts.get(ID).state, "shipped", "a reveal moves no stage");

  // the jar reads the image off the post, as it reads a picked one
  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual([one.fields.critter, one.fields.named_by, one.fields.reveal.image], ["Hinge Nibbler", "ada", PAINTED[0]]);

  // the rebuild: the acts alone derive the reveal, and the table agrees
  const acts = pen.rows().filter((a) => a.class === "bug").map((a) => ({ ...a, payload: JSON.parse(a.payload) }));
  assert.deepEqual(foldPostActs(acts).posts.get(ID).fields.reveal, done.reveal);
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));

  // the namer has nothing to pick, and the refusal writes nothing.
  // Until 2026-11-06 this also asserted a hand's second one-portrait reveal was a 409; CORE-25/d rules that a redraw, below.
  const n = pen.rows().length;
  await refusedWith(revealAtTown({ post: ID, pick: 1 }, ADA, { now: NOW }), 409, /critter is revealed/);
  assert.equal(pen.rows().length, n, "a refused reveal wrote an act");
});

test("9 · CORE-25/d: a town hand's one-portrait reveal on a critter that already has an image replaces it, with no counter, and the jar and the rebuild read the newest", async () => {
  // RULED, Darko 2026-11-06 (CORE-25/d): "Let a town hand's reveal replace the image". Until then a revealed critter took no second reveal.
  const { pen, posts } = setup();
  await toShipped();
  const KEEMIN9 = { household: "starforge", handles: new Set(["keemin"]) };

  await revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW });
  const redraw = await revealAtTown({ post: ID, candidates: [PAINTED[1]] }, KEEMIN9, { now: NOW });
  assert.deepEqual(redraw.reveal, { candidates: [PAINTED[1]], pick: 1, image: PAINTED[1], picked_by: "keemin" },
    'LAW CORE-25/d: "Let a town hand\'s reveal replace the image": image, candidates and picked_by are the new hand\'s');
  assert.match(redraw.receipt, /revealed: errant\/the-door-sticks's critter "Hinge Nibbler" has a new portrait, set by keemin; it replaces the earlier one, and the jar shows it from now on/);
  assert.deepEqual(JSON.parse(pen.rows().at(-1).payload), { post: ID, reveal: redraw.reveal, hand: "keemin" });
  assert.equal(posts.get(ID).state, "shipped", "a redraw moves no stage");

  // no counter: a third portrait lands the same way
  const third = await revealAtTown({ post: ID, candidates: [PAINTED[2]] }, WRIGHT, { now: NOW });
  assert.equal(third.reveal.image, PAINTED[2]);

  // the jar reads the newest image off the post
  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual([one.fields.critter, one.fields.named_by, one.fields.reveal.image, one.fields.reveal.picked_by], ["Hinge Nibbler", "ada", PAINTED[2], "wright"]);

  // the rebuild: the three reveal acts alone derive the newest reveal, and the table agrees
  const acts = pen.rows().filter((a) => a.class === "bug");
  assert.equal(acts.filter((a) => a.action === "reveal").length, 3, "each redraw is its own act");
  const folded = foldPostActs(acts.map((a) => ({ ...a, payload: JSON.parse(a.payload) }))).posts.get(ID).fields.reveal;
  assert.deepEqual(folded, third.reveal);
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
});

test("9 · CORE-25/d: a hand also replaces an image the fixer picked from an older set of three", async () => {
  const { posts } = setup();
  await toShipped();
  await revealAtTown({ post: ID, candidates: PAINTED }, WRIGHT, { now: NOW });
  await revealAtTown({ post: ID, pick: 2 }, ADA, { now: NOW });
  assert.equal(posts.get(ID).fields.reveal.image, PAINTED[1]);
  const redraw = await revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW });
  assert.deepEqual(redraw.reveal, { candidates: [PAINTED[0]], pick: 1, image: PAINTED[0], picked_by: "wright" });
  assert.equal(posts.get(ID).fields.reveal.image, PAINTED[0]);
});

test("9 · CORE-25/d: the refusals' words are true for both roads: a revealed critter names who can change its image, and no image yet points at the one-portrait reveal", async () => {
  const { posts } = setup();
  await toShipped();
  const hint = async (p) => { try { await p; } catch (e) { return e.hint; } assert.fail("expected a refusal"); };
  // no reveal yet: a pick has nothing to choose, and the hint must not say Iris paints three
  const none = await hint(revealAtTown({ post: ID, pick: 1 }, ADA, { now: NOW }));
  assert.doesNotMatch(none, /Iris paints three/, "the stale three-candidates hint");
  assert.match(none, /candidates: \[one media URL\]/);
  // revealed: the hint must not say the image was chosen by its fixer (a hand's reveal set it), and must say who may replace it
  await revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW });
  assert.equal(posts.get(ID).fields.reveal.picked_by, "wright");
  const done = await hint(revealAtTown({ post: ID, pick: 1 }, ADA, { now: NOW }));
  assert.doesNotMatch(done, /chosen once, by its fixer/, "the stale chosen-once hint");
  assert.match(done, /only a town hand's one-portrait reveal replaces it/);
});

test("9 · CORE-25/d control: on a revealed critter a non-hand, a pick and a set of three are still refused, writing nothing and leaving the image", async () => {
  const { pen, posts } = setup();
  await toShipped();
  const before = pen.rows().length;
  await revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW });
  assert.equal(pen.rows().length, before + 1, "control: the writer is live, the first portrait wrote its act");
  const refusedUnchanged = async (p, codes, re) => {
    const n = pen.rows().length;
    await assert.rejects(p, (e) => { assert.ok(codes.includes(e.code), `${e.code} ${e.defect}`); if (re) assert.match(`${e.defect} ${e.hint}`, re); return true; });
    assert.equal(pen.rows().length, n, "a refused reveal wrote an act");
    assert.equal(posts.get(ID).fields.reveal.image, PAINTED[0], "a refused reveal moved the image");
  };
  // not a hand: the fixer who named the critter, and a resident, are refused (403 hands only; 409 revealed before CORE-25/d)
  await refusedUnchanged(revealAtTown({ post: ID, candidates: [PAINTED[1]] }, ADA, { now: NOW }), [403, 409]);
  await refusedUnchanged(revealAtTown({ post: ID, candidates: [PAINTED[1]] }, FINN, { now: NOW }), [403, 409]);
  // a pick, by the fixer or a hand; a set of three, by a hand or a resident
  await refusedUnchanged(revealAtTown({ post: ID, pick: 1 }, ADA, { now: NOW }), [409], /critter is revealed/);
  await refusedUnchanged(revealAtTown({ post: ID, pick: 1 }, WRIGHT, { now: NOW }), [409], /critter is revealed/);
  await refusedUnchanged(revealAtTown({ post: ID, candidates: PAINTED }, WRIGHT, { now: NOW }), [409], /critter is revealed/);
  await refusedUnchanged(revealAtTown({ post: ID, candidates: PAINTED }, FINN, { now: NOW }), [403, 409]);
});

test("9 · CORE-25/d: a hand's redraw runs every guard first: a media URL the town holds, one portrait not two or none, never with a pick, and the image stays on a refusal", async () => {
  const { pen, posts } = setup();
  await toShipped();
  await revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW });
  const refusedUnchanged = async (p, codes, re) => {
    const n = pen.rows().length;
    await assert.rejects(p, (e) => { assert.ok(codes.includes(e.code), `${e.code} ${e.defect}`); if (re) assert.match(`${e.defect} ${e.hint}`, re); return true; });
    assert.equal(pen.rows().length, n, "a refused reveal wrote an act");
    assert.equal(posts.get(ID).fields.reveal.image, PAINTED[0], "a refused reveal moved the image");
  };
  await refusedUnchanged(revealAtTown({ post: ID, candidates: ["https://example.com/x.png"] }, WRIGHT, { now: NOW }), [422], /a candidate is a media URL/);
  await refusedUnchanged(revealAtTown({ post: ID, candidates: [`https://media.postmark.town/media/iris/${"4".repeat(64)}.png`] }, WRIGHT, { now: NOW }), [422], /the town holds no file at that URL/);
  await refusedUnchanged(revealAtTown({ post: ID, candidates: PAINTED.slice(0, 2) }, WRIGHT, { now: NOW }), [422], /a reveal holds one portrait/);
  await refusedUnchanged(revealAtTown({ post: ID, candidates: [PAINTED[1]], pick: 1 }, WRIGHT, { now: NOW }), [422], /one at a time/);
  // control: the writer is live: the same hand's good portrait replaces it
  await revealAtTown({ post: ID, candidates: [PAINTED[1]] }, WRIGHT, { now: NOW });
  assert.equal(posts.get(ID).fields.reveal.image, PAINTED[1], "the writer is live");
});

test("9 · CORE-25: the single-candidate reveal keeps every guard of the three: a hand only, shipped only, a media URL the town holds, and never an empty or two-image list", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const PR9 = pull("ada");
  await advanceAtTown({ post: ID, to: "fixed", credit: "ada", size: "M", critter: "Hinge Nibbler", link: PR9 }, WRIGHT, { now: NOW, roll: ROLL });
  const refusedNothingWritten = async (p, code, re) => {
    const n = pen.rows().length;
    const had = JSON.stringify(posts.get(ID));
    await refusedWith(p, code, re);
    assert.equal(pen.rows().length, n, "a refused reveal wrote an act");
    assert.equal(JSON.stringify(posts.get(ID)), had, "a refused reveal changed the post");
  };
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [PAINTED[0]] }, WRIGHT, { now: NOW }), 409, /stands fixed, and a critter is revealed when its fix ships/);
  await advanceAtTown({ post: ID, to: "shipped", link: tagFor(PR9) }, WRIGHT, { now: NOW, roll: ROLL });

  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [PAINTED[0]] }, FINN, { now: NOW }), 403, /only the town's hands set a critter's candidates/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [PAINTED[0]] }, ADA, { now: NOW }), 403, /only the town's hands set a critter's candidates/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [] }, WRIGHT, { now: NOW }), 422, /a reveal holds one portrait/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: PAINTED.slice(0, 2) }, WRIGHT, { now: NOW }), 422, /a reveal holds one portrait/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: ["https://example.com/x.png"] }, WRIGHT, { now: NOW }), 422, /a candidate is a media URL/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [`https://media.postmark.town/media/iris/${"4".repeat(64)}.png`] }, WRIGHT, { now: NOW }), 422, /the town holds no file at that URL/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [PAINTED[0]], pick: 1 }, WRIGHT, { now: NOW }), 422, /one at a time/);

  // control: the writer is live: the same hand's one good portrait lands
  const done = await revealAtTown({ post: ID, candidates: [PAINTED[2]] }, WRIGHT, { now: NOW });
  assert.equal(done.reveal.image, PAINTED[2]);
  assert.equal(posts.get(ID).fields.reveal.image, PAINTED[2], "the writer is live: the good portrait is on the post");
});

test("9 · the reveal's refusals each write nothing: not shipped, not a hand, not three media URLs, no candidates, not the fixer, a pick out of range, both at once, and after the pick", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const PR9 = pull("ada");
  await advanceAtTown({ post: ID, to: "fixed", credit: "ada", size: "M", critter: "Hinge Nibbler", link: PR9 }, WRIGHT, { now: NOW, roll: ROLL });
  const refusedNothingWritten = async (p, code, re) => {
    const n = pen.rows().length;
    const had = JSON.stringify(posts.get(ID));
    await refusedWith(p, code, re);
    assert.equal(pen.rows().length, n, "a refused reveal wrote an act");
    assert.equal(JSON.stringify(posts.get(ID)), had, "a refused reveal changed the post");
  };
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: PAINTED }, WRIGHT, { now: NOW }), 409, /stands fixed, and a critter is revealed when its fix ships/);
  await advanceAtTown({ post: ID, to: "shipped", link: tagFor(PR9) }, WRIGHT, { now: NOW, roll: ROLL });

  await refusedNothingWritten(revealAtTown({ post: ID, candidates: PAINTED }, FINN, { now: NOW }), 403, /only the town's hands set a critter's candidates/);
  // until 2026-11-06 this was /a reveal holds 3 candidates/; CORE-25 lets a hand set one portrait, so two is still the refused count
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: PAINTED.slice(0, 2) }, WRIGHT, { now: NOW }), 422, /a reveal holds one portrait, or 3 candidates/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [...PAINTED.slice(0, 2), "https://example.com/x.png"] }, WRIGHT, { now: NOW }), 422, /a candidate is a media URL/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [PAINTED[0], PAINTED[0], PAINTED[1]] }, WRIGHT, { now: NOW }), 422, /three different images/);
  // POS-738: a right-shaped URL whose bytes the town never held is refused, by name
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: [...PAINTED.slice(0, 2), `https://media.postmark.town/media/iris/${"4".repeat(64)}.png`] }, WRIGHT, { now: NOW }), 422, /the town holds no file at that URL/);
  await refusedNothingWritten(revealAtTown({ post: ID, pick: 1 }, ADA, { now: NOW }), 409, /has no candidates yet/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: PAINTED, pick: 1 }, WRIGHT, { now: NOW }), 422, /one at a time/);
  await refusedNothingWritten(revealAtTown({ post: ID }, WRIGHT, { now: NOW }), 422, /one at a time/);

  await revealAtTown({ post: ID, candidates: PAINTED }, WRIGHT, { now: NOW });
  await refusedNothingWritten(revealAtTown({ post: ID, pick: 1 }, FINN, { now: NOW }), 403, /only ada, who fixed it and named the critter, picks its image/);
  await refusedNothingWritten(revealAtTown({ post: ID, pick: 1 }, WRIGHT, { now: NOW }), 403, /only ada/);
  await refusedNothingWritten(revealAtTown({ post: ID, pick: 4 }, ADA, { now: NOW }), 422, /pick is 1–3/);

  await revealAtTown({ post: ID, pick: 3 }, ADA, { now: NOW });
  await refusedNothingWritten(revealAtTown({ post: ID, pick: 1 }, ADA, { now: NOW }), 409, /critter is revealed/);
  await refusedNothingWritten(revealAtTown({ post: ID, candidates: PAINTED }, WRIGHT, { now: NOW }), 409, /critter is revealed/);
  await refusedWith(revealAtTown({ post: "errant/no-such-bug", pick: 1 }, ADA, { now: NOW }), 404, /no bug/);
});

// ── 10 · the link: the post points at the work that earned each stage (Darko, 2026-10-07) ──

test("10 · an advance may carry link, kept per stage in fields.links; the posts read and the rebuild carry them", async () => {
  const { pen, posts } = setup();
  await postAtTown({ ...BUG, issue: "https://github.com/postmark-town/postmark/issues/3500" }, ERRANT, { now: NOW, roll: ROLL });
  const CAUSE = comment("finn", { id: 111 });
  const BRIEF = comment("finn", { id: 222 });
  const PR = pull("ada", { n: 410 });
  assert.deepEqual([CAUSE, BRIEF, PR], ["https://github.com/postmark-town/postmark/issues/3500#issuecomment-111",
    "https://github.com/postmark-town/postmark/issues/3500#issuecomment-222", "https://github.com/postmark-town/postmark-office/pull/410"]);
  const TAG = "https://github.com/postmark-town/postmark-office/releases/tag/release/2026-w42";
  await skipThrough(ID, "reproduced");
  const d = await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: `  ${CAUSE}  ` }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(d.link, CAUSE);
  assert.match(d.receipt, new RegExp(`; diagnosed points at ${CAUSE.replace(/[.#/]/g, "\$&")}$`));
  await advanceAtTown({ post: ID, to: "briefed", credit: "finn", grade: "light", link: BRIEF }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "fixed", credit: "ada", size: "S", critter: "Stickle", link: PR }, WRIGHT, { now: NOW, roll: ROLL });
  tagFor(PR, { tag: "release/2026-w42" });   // the stub serves it, holding the merge (17)
  const ship = await advanceAtTown({ post: ID, to: "shipped", link: TAG }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(ship.stamps, 0, "a link pays nothing");
  const LINKS = { diagnosed: CAUSE, briefed: BRIEF, fixed: PR, shipped: TAG };
  assert.deepEqual(posts.get(ID).fields.links, LINKS);
  assert.equal(posts.get(ID).fields.issue, "https://github.com/postmark-town/postmark/issues/3500", "the issue stays beside the links");
  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual(one.fields.links, LINKS);
  const acts = pen.rows().filter((a) => a.class === "bug").map((a) => ({ ...a, payload: JSON.parse(a.payload) }));
  assert.deepEqual(foldPostActs(acts).posts.get(ID).fields.links, LINKS, "the acts alone derive the links");
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
});

test("10 · a link off the town's repos, empty, too long, or not text is refused by name and writes nothing; no link is fine", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  const n = pen.rows().length;
  const had = JSON.stringify(posts.get(ID));
  const HOW = /link: one URL — the work that earned the stage, on github\.com\/postmark-town\//;
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", link: "https://github.com/someone/else/issues/1" }, WRIGHT, { now: NOW, roll: ROLL }), 422, HOW);
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", link: "https://evil.example/postmark-town/x" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /link points at the town's own repos/);
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", link: "   " }, WRIGHT, { now: NOW, roll: ROLL }), 422, /link is empty/);
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", link: 7 }, WRIGHT, { now: NOW, roll: ROLL }), 422, /link is text/);
  await refusedWith(advanceAtTown({ post: ID, to: "confirmed", link: `https://github.com/postmark-town/postmark/issues/1#${"x".repeat(300)}` }, WRIGHT, { now: NOW, roll: ROLL }), 422, /link is at most 300 characters/);
  assert.equal(pen.rows().length, n, "a refused link wrote an act");
  assert.equal(JSON.stringify(posts.get(ID)), had);
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(posts.get(ID).fields.links, undefined, "an advance without a link sets no links");
});

// ── 11 · the history: who did each stage, and what it paid (POS-547, Darko 2026-10-09) ──

const { stagePaidOf } = await import("../src/bugs.mjs");
const { NO_CHAIN } = await import("../src/town-posts.mjs");
const stageLine = (handle, n, post, stage) => `- 2026-10-09 · MINT → ${handle} · ${n} · for: post:${post}/${stage} · by: the-town`;
const FIX_PR = pull("errant", { n: 462 });

/** A bug put up for ada by wright's hand, then confirmed, reproduced by finn, and fixed by errant with a critter. */
async function throughFixed() {
  await postAtTown({ ...BUG, for: "ada" }, WRIGHT, { now: NOW, roll: ROLL });
  const id = "ada/the-door-sticks";
  await amendAtTown({ post: id, steps: "Twice." }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: id, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: id, to: "reproduced", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL });
  await skipThrough(id, "briefed", "the fix came straight from the steps");
  await advanceAtTown({ post: id, to: "fixed", credit: "errant", size: "M", critter: "Hinge Nibbler", link: FIX_PR }, WRIGHT, { now: NOW, roll: ROLL });
  return id;
}

test("11 · the bug read carries history: the post and each advance, in order, with their credits, hands and links; stamps_paid from the ledger's line, null without one", async () => {
  const { ledger } = setup();
  const id = await throughFixed();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });   // a second bug, with only its post
  ledger.lines = [
    "- 2026-10-01 · MINT → wright · 5 · for: welcome:the-harbor · by: the-town",         // not a stage line
    stageLine("ada", 2, id, "confirmed"),
    stageLine("errant", 25, id, "fixed"),
    stageLine("finn", 3, "errant/the-door-sticks", "reproduced"),                          // another post's stage
  ];

  const one = (await postsAtOffice({ class: "bug", post: id }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual(one.history.map(({ at, ...r }) => r), [
    { stage: "reported", state: "reported", hand: "wright", credit: "ada", link: null, stamps_paid: null },
    { stage: "confirmed", state: "confirmed", hand: "wright", credit: "ada", link: null, stamps_paid: 2 },
    { stage: "reproduced", state: "reproduced", hand: "wright", credit: "finn", link: null, stamps_paid: null },
    { stage: "diagnosed", state: "diagnosed", skipped: true, reason: "the fix came straight from the steps", hand: "wright", credit: null, link: null, stamps_paid: null },
    { stage: "briefed", state: "briefed", skipped: true, reason: "the fix came straight from the steps", hand: "wright", credit: null, link: null, stamps_paid: null },
    { stage: "fixed", state: "fixed", hand: "wright", credit: "errant", link: FIX_PR, stamps_paid: 25 },
  ], "six stage rows (the amend moves no stage; POS-713: the two skips are rows, crediting no one), the reproduced line not yet written");
  for (const r of one.history) assert.equal(new Date(r.at).toISOString(), r.at, "at is an ISO instant");

  // the list carries the same history on every row
  const r = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
  assert.equal(r.unavailable, undefined, "a store with a chain says nothing is missing");
  assert.deepEqual(r.posts.find((p) => p.id === id).history, one.history);
  assert.deepEqual(r.posts.find((p) => p.id === ID).history.map(({ at, ...x }) => x),
    [{ stage: "reported", state: "reported", hand: null, credit: "errant", link: null, stamps_paid: null }],
    "a bug posted by its reporter has no hand, and another post's line is not its");
});

// ── POS-1810 · diagnosed is the last not-a-bug exit ─────────────────────────
//
// Emily, for Quality, 2026-12-22: "A bug post should be able to leave as not-a-bug from reproduced and from diagnosed as well … So diagnosed is
// the last exit, and briefed and fixed don't need one." Kept with it: "What's paid stays paid, and the cause that shows it earns its rung."

test("POS-1810 · not-a-bug leaves from diagnosed: it pays nothing and credits no one, and every stage earned before it, paid or owed, stands", async () => {
  const { pen, posts, ledger } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "reproduced", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL });
  const CAUSE = comment("finn");
  await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: CAUSE }, WRIGHT, { now: NOW, roll: ROLL });
  // confirmed and reproduced already paid; diagnosed earned and not yet paid
  ledger.lines = [stageLine("errant", 2, ID, "confirmed"), stageLine("finn", 3, ID, "reproduced")];
  const before = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post.history;

  // the exit takes no credit and no stage's fields, and a refusal writes nothing
  const n0 = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /not-a-bug pays nothing and credits no one/);
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug", grade: "light" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /grade is briefed's/);
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug", of: "finn/nothing" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /of is duplicate's/);
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug" }, FINN, { now: NOW, roll: ROLL }), 403);
  assert.equal(pen.rows().length, n0, "a refused exit wrote an act");

  const out = await advanceAtTown({ post: ID, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(out.stamps, 0, "the exit pays nothing");
  assert.equal(posts.get(ID).state, "not-a-bug");
  assert.equal(posts.get(ID).fields.links.diagnosed, CAUSE, "the cause that showed it stays on the post");

  const after = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post.history;
  assert.deepEqual(after.slice(0, before.length), before, "every earlier row stands as it was: credits, hands, links and what each was paid");
  assert.deepEqual(after.slice(before.length).map(({ at, ...r }) => r),
    [{ stage: "not-a-bug", state: "not-a-bug", hand: "wright", credit: null, link: null, stamps_paid: null }], "one row more, crediting no one");
  assert.deepEqual(before.map((r) => [r.stage, r.credit, r.stamps_paid]),
    [["reported", "errant", null], ["confirmed", "errant", 2], ["reproduced", "finn", 3], ["diagnosed", "finn", null]]);

  // the stage pass reads the advances, not where the post now stands: the paid stay paid, the earned diagnosis is still owed, the exit is no row
  const plan = planStages({ acts: pen.rows(), houseOf: (h) => ({ errant: "errant", finn: "finn" })[h] ?? null, isMeep: () => false,
    paid: new Set([`${ID}/confirmed`, `${ID}/reproduced`]) });
  assert.deepEqual(plan.map((r) => [r.stage, r.handle, r.n, r.owed, r.why]), [
    ["confirmed", "errant", 2, false, "already paid"],
    ["reproduced", "finn", 3, false, "already paid"],
    ["diagnosed", "finn", 5, true, "owed"],
  ]);

  // and it is finished: no advance, skip or duplicate moves it again
  await refusedWith(advanceAtTown({ post: ID, to: "briefed", credit: "finn", grade: "light", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL }), 409, /is finished \(not-a-bug\)/);
  await refusedWith(advanceAtTown({ post: ID, skip: "briefed", reason: "r" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /is finished \(not-a-bug\)/);
  await refusedWith(advanceAtTown({ post: ID, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /is finished \(not-a-bug\)/);
});

test("POS-1810 · not-a-bug leaves from reproduced; duplicate still leaves only from reported or confirmed, and briefed and fixed have no side exit", async () => {
  const { posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "reproduced", credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL });
  await postAtTown({ ...BUG, title: "The door sticks again" }, FINN, { now: NOW, roll: ROLL });
  await refusedWith(advanceAtTown({ post: ID, to: "duplicate", of: "finn/the-door-sticks-again" }, WRIGHT, { now: NOW, roll: ROLL }), 409,
    /^a bug leaves as duplicate only from reported or confirmed "errant\/the-door-sticks" stands reproduced; /);
  const out = await advanceAtTown({ post: ID, to: "not-a-bug", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.equal(out.stamps, 0);
  assert.equal(posts.get(ID).state, "not-a-bug");

  // a post past diagnosed cannot leave that way, whether it got there by an advance or by a skip
  const late = "finn/the-door-sticks-again";
  await skipThrough(late, "briefed");
  await refusedWith(advanceAtTown({ post: late, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /leaves as not-a-bug only from reported, confirmed, reproduced or diagnosed .* stands briefed;/);
  await refusedWith(advanceAtTown({ post: late, to: "duplicate", of: ID }, WRIGHT, { now: NOW, roll: ROLL }), 409, /leaves as duplicate only from reported or confirmed .* stands briefed;/);
  assert.equal(posts.get(late).state, "briefed");
});

test("11 · a store with no stamp chain, or no stamp_lines at all, still answers history, with stamps_paid null and unavailable saying why", async () => {
  const { ledger } = setup();
  const id = await throughFixed();
  for (const lines of [[], null]) {
    ledger.lines = lines;
    const r = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
    assert.equal(r.unavailable, NO_CHAIN);
    const h = r.posts.find((p) => p.id === id).history;
    assert.deepEqual(h.map((x) => [x.stage, x.credit, x.stamps_paid]),
      [["reported", "ada", null], ["confirmed", "ada", null], ["reproduced", "finn", null], ["diagnosed", null, null], ["briefed", null, null], ["fixed", "errant", null]]);
  }
});

test("11 · the stage line is read in the town's own grammar: its stageMintLine parses, and nothing else does", async (t) => {
  const { existsSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const tool = resolve(process.env.TOWN_CLONE ?? "town-clone", "tools", "stamp-mint.mjs");
  assert.deepEqual(stagePaidOf(stageLine("finn", 10, "errant/the-door-sticks", "briefed")),
    { handle: "finn", n: 10, post: "errant/the-door-sticks", stage: "briefed" });
  for (const not of [stageLine("finn", 10, "errant/the-door-sticks", "shipped"), "- 2026-10-09 · MINT → finn · 5 · for: welcome:x · by: the-town",
    `${stageLine("finn", 10, "errant/the-door-sticks", "briefed")} · sig: abc`, ""])
    assert.equal(stagePaidOf(not), null, not);
  if (!existsSync(tool)) return t.skip(`no town clone at ${tool} (TOWN_CLONE names one)`);
  const { stageMintLine } = await import(pathToFileURL(tool).href);
  if (typeof stageMintLine !== "function") return t.skip("this town's stamp-mint.mjs has no stageMintLine");
  const line = stageMintLine({ date: "2026-10-09", handle: "wildcat", n: 25, post: "wildcat/leave-mark-preview", stage: "fixed" });
  assert.deepEqual(stagePaidOf(line), { handle: "wildcat", n: 25, post: "wildcat/leave-mark-preview", stage: "fixed" });
});

// ── 12 · the bug read pages, and every page carries the catchers (POS-558, Darko 2026-10-10) ──

const { BUG_PAGE } = await import("../src/town-posts.mjs");

/** throughFixed's bug, errant's own bug, and finn's report ruled not a bug. */
async function threeBugs() {
  const id = await throughFixed();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await postAtTown({ class: "bug", title: "The bell rings twice", body: "The ferry bell rings twice at every crossing." }, FINN, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: "finn/the-bell-rings-twice", to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL });
  return id;
}

test("12 · the bug read pages in the office's grammar: total, shown, limit, offset, complete, next_offset and more_note; the pages walk the one order", async () => {
  setup();
  await threeBugs();
  const all = await postsAtOffice({ class: "bug", limit: 200 }, { now: NOW, roll: ROLL });
  assert.deepEqual([all.total, all.shown, all.limit, all.offset, all.complete, all.next_offset], [3, 3, 200, 0, true, undefined]);
  const p1 = await postsAtOffice({ class: "bug", limit: 2 }, { now: NOW, roll: ROLL });
  assert.deepEqual([p1.total, p1.shown, p1.limit, p1.offset, p1.complete, p1.next_offset], [3, 2, 2, 0, false, 2]);
  assert.equal(p1.posts.length, 2);
  assert.match(p1.more_note, /^1 further bug — call again with offset: 2$/);
  const p2 = await postsAtOffice({ class: "bug", limit: "2", offset: "2" }, { now: NOW, roll: ROLL });   // the GET door hands strings
  assert.deepEqual([p2.shown, p2.offset, p2.complete, "next_offset" in p2, "more_note" in p2], [1, 2, true, false, false]);
  assert.deepEqual([...p1.posts, ...p2.posts].map((p) => p.id), all.posts.map((p) => p.id), "the pages are not the one order, cut");
  for (const p of p1.posts) assert.ok(Array.isArray(p.history), "a paged row lost its history");
  // until 2026-12-10 this asserted the bare read's page was BUG_PAGE (50) at every door; POS-732 (Rivet's Settled) moved the agent's
  // doors to the one default, 20, and the plain REST list keeps the bug class's own 50 for its snapshot readers
  const bare = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
  assert.equal(bare.limit, 20, "at the agent's doors the bug class's default page is the one default");
  const plainList = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL, whole: true });
  assert.equal(plainList.limit, BUG_PAGE, "and the plain REST list keeps the class's own");
  assert.equal(BUG_PAGE, 50);
  assert.equal((await postsAtOffice({ class: "bug", limit: 999 }, { now: NOW, roll: ROLL })).limit, 200);
  assert.equal((await postsAtOffice({ class: "bug", limit: "x", offset: -4 }, { now: NOW, roll: ROLL })).offset, 0);
  // one post is still one post, unpaged
  assert.equal((await postsAtOffice({ class: "bug", post: ID, limit: 1 }, { now: NOW, roll: ROLL })).post.id, ID);
});

test("12 · the town's glance shows the five newest open bugs, and says all that moved since a cursor, where the held read's page is cut", async () => {
  setup();
  // twelve older ones further along, which the read lists first, and eight newer
  for (let i = 1; i <= 20; i++) {
    const at = { now: NOW - (21 - i) * 60_000, roll: ROLL };
    await postAtTown({ class: "bug", title: `Bug number ${i}`, body: `It broke ${i} times. `.repeat(28) }, ADA, at);
    if (i <= 12) await advanceAtTown({ post: `ada/bug-number-${i}`, to: "confirmed" }, WRIGHT, at);
  }
  const held = await postsAtOffice({ class: "bug", limit: 200 }, { now: NOW });
  assert.ok(held.posts.length < 20 && held.posts.every((p) => p.state === "confirmed"), `control: the cap leaves ${held.shown}, and none of the newer ones`);
  const { townApex } = await import("../src/town-apex.mjs");
  const { encodeCursor } = await import("../src/read-grammar.mjs");
  const ctx = { readShape: "v2", nowMs: NOW, call: async () => ({ error: "bounce" }), canon: async () => null, registry: async () => null };
  const bugs = (g) => g.posts.rows.filter((r) => r.startsWith("bug ")).map((r) => /bug-number-(\d+)/.exec(r)[1]).join(" ");
  assert.equal(bugs(await townApex({}, null, ctx)), "20 19 18 17 16");
  const moved = await townApex({ since: encodeCursor({ crossing: 1, ms: NOW - 3.5 * 60_000 }) }, null, ctx);
  assert.deepEqual([bugs(moved), moved.posts.rows_shown], ["20 19 18", "3 of 3"]);
});

test("12 · every page carries the catchers over the whole record: stamps paid and bugs credited per handle; a bug ruled not a bug credits only a stage that paid", async () => {
  const { ledger } = setup();
  const id = await threeBugs();
  ledger.lines = [stageLine("ada", 2, id, "confirmed"), stageLine("errant", 25, id, "fixed")];
  const want = [
    { handle: "errant", stamps: 25, bugs: 2 },   // the fix on ada's bug, and the report of their own
    { handle: "ada", stamps: 2, bugs: 1 },       // reported for them by wright's hand, and confirmed
    { handle: "finn", stamps: 0, bugs: 1 },      // reproduced ada's, unpaid; their own report was not a bug
  ];
  for (const [limit, offset] of [[200, 0], [1, 0], [1, 2]]) {
    const r = await postsAtOffice({ class: "bug", limit, offset }, { now: NOW, roll: ROLL });
    assert.deepEqual(r.catchers, want, `the page at ${offset} of ${limit} summed something else`);
  }
  // a chain that cannot be read says null, never 0
  ledger.lines = [];
  const r = await postsAtOffice({ class: "bug", limit: 1 }, { now: NOW, roll: ROLL });
  assert.equal(r.unavailable, NO_CHAIN);
  assert.deepEqual(r.catchers.map((c) => [c.handle, c.stamps, c.bugs]), [["errant", null, 2], ["ada", null, 1], ["finn", null, 1]]);
});

test("12 · the bug read walks the jar's order across a page cut: open by the furthest stage, the named, the legacy shelf, the set aside; newest first within each", async () => {
  setup();
  const at = { now: NOW, roll: ROLL };
  const post = async (title, house) => { await postAtTown({ class: "bug", title, body: `${title}, as it happened.` }, house, at); };
  // the whole list, unheld: the plain REST list (POS-732 holds the agent's page under the cap, and bug rows carry their history)
  const idOf = async (title) => (await postsAtOffice({ class: "bug", limit: 200 }, { ...at, whole: true })).posts.find((p) => p.title === title).id;
  // POS-713: the rungs below a stage are skipped on the record first; a side exit leaves from where it stands
  const go = async (title, to, extra = {}) => {
    const id = await idOf(title);
    if (LADDER.includes(to)) await skipThrough(id, LADDER[LADDER.indexOf(to) - 1]);
    return advanceAtTown({ post: id, to, ...extra }, WRIGHT, at);
  };
  // oldest act first, so each later act is newer
  await post("Reported, older", ERRANT);
  await post("Confirmed", FINN); await go("Confirmed", "confirmed");
  await post("Fixed, named", ERRANT); await go("Fixed, named", "fixed", { credit: "finn", size: "S", critter: "Stickle", link: pull("finn") });
  await post("Shipped, named", FINN); const QUILL_PR = pull("errant"); await go("Shipped, named", "fixed", { credit: "errant", size: "S", critter: "Quill", link: QUILL_PR }); await go("Shipped, named", "shipped", { link: tagFor(QUILL_PR) });
  await post("The legacy fix, older", ERRANT); await go("The legacy fix, older", "shipped");
  await post("Not one", FINN); await go("Not one", "not-a-bug");
  await postAtTown({ class: "bug", title: "Reported, newer", body: "Reported, newer, as it happened.", for: "ada" }, WRIGHT, at);
  await post("A legacy fix, newer", ERRANT); await go("A legacy fix, newer", "shipped");
  const want = ["Fixed, named", "Confirmed", "Reported, newer", "Reported, older", "Shipped, named", "A legacy fix, newer", "The legacy fix, older", "Not one"];
  const all = await postsAtOffice({ class: "bug", limit: 200 }, { ...at, whole: true });
  assert.deepEqual(all.posts.map((p) => p.title), want);
  const pages = [];
  for (let offset = 0; offset < all.total; offset += 3) pages.push((await postsAtOffice({ class: "bug", limit: 3, offset }, at)).posts.map((p) => p.title));
  assert.deepEqual(pages, [want.slice(0, 3), want.slice(3, 6), want.slice(6)], "the pages cut the jar's order somewhere else");
});

// ── 13 · an earned stage's credit is its linked work's author (POS-649, a hotfix, Darko 2026-10-15) ──

const KINO_BUG = "kinofire/false-sweep-warning";
const WORLD_208 = pull("wright", { repo: "postmark-world", n: 208 });   // wright's own PR, the safety half
const KINO_PLAN = letter("kinofire-2026-10-12-to-wright-the-sweep-plan", "kinofire");
const KINO = { household: "house-of-many-doors", handles: new Set(["kinofire"]) };

/**
 * Kino's bug, confirmed and standing at `stands` (the rungs after confirmed
 * skipped, POS-713), so the stage under test is one rung on; `pen` and
 * `posts` for the "writes nothing" checks.
 */
async function kinoBug(stands = "reproduced") {
  const t = setup();
  await postAtTown({ class: "bug", title: "False sweep warning", body: "The sweep warns about a mark that is fine." }, KINO, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: KINO_BUG, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await skipThrough(KINO_BUG, stands);
  return t;
}
/** Refused with `code` and `re`, and nothing written: no act, the post unchanged. */
async function refusedNothing({ pen, posts }, p, code, re) {
  const n = pen.rows().length;
  const had = JSON.stringify(posts.get(KINO_BUG));
  await refusedWith(p, code, re);
  assert.equal(pen.rows().length, n, "a refused advance wrote an act");
  assert.equal(JSON.stringify(posts.get(KINO_BUG)), had, "a refused advance changed the post");
}
const adv = (fields) => advanceAtTown({ post: KINO_BUG, ...fields }, WRIGHT, { now: NOW, roll: ROLL });
const esc = (s) => s.replace(/[.#/?()]/g, "\\$&");

test("13 · #3757's exact case: briefed, credit wright, linking world#208 (a founder's PR) is refused, and teaches what earns briefed", async () => {
  const t = await kinoBug("diagnosed");
  await refusedNothing(t, adv({ to: "briefed", grade: "light", credit: "wright", link: WORLD_208 }), 422,
    /^https:\/\/github\.com\/postmark-town\/postmark-world\/pull\/208 is a founder's pull request \(GitHub account wright-starforge \(id 306351151\)\), and a founder's pull request never earns briefed briefed is earned by the brief: link the issue comment, the issue, the letter, or the resident's own pull request that holds it; its author is who's credited, and a founder's pull request never earns it — the founders' own builds are paid at fixed/);
});

test("13 · (RULED, Darko 2026-10-15 19:02 EDT; review-649 § 2) a resident's own PR earns diagnosed and briefed; a founder's PR never does, for anyone, linked as a PR or as the issue GitHub answers as one", async () => {
  const t = await kinoBug();
  // a founder's PR, at diagnosed or briefed, for a founder or a resident
  await refusedNothing(t, adv({ to: "diagnosed", credit: "kinofire", link: pull("wright") }), 422, /is a founder's pull request \(GitHub account wright-starforge \(id 306351151\)\), and a founder's pull request never earns diagnosed/);
  await refusedNothing(t, adv({ to: "diagnosed", credit: "mari", link: pull("keemin") }), 422, /is a founder's pull request \(GitHub account keeminlee \(id 67605380\)\), and a founder's pull request never earns diagnosed/);
  await refusedNothing(t, adv({ to: "diagnosed", credit: "wright", link: issue("wright", { pr: true }) }), 422, /is a founder's pull request .* never earns diagnosed/);
  // another household's PR is still another household's work
  await refusedNothing(t, adv({ to: "diagnosed", credit: "kinofire", link: pull("errant") }), 422, /of hh:the-harbor, and kinofire stands in hh:house-of-many-doors/);
  // the resident's own PR, and the housemate's
  assert.equal((await adv({ to: "diagnosed", credit: "kinofire", link: pull("kinofire") })).credit, "kinofire");
  assert.equal((await adv({ to: "briefed", grade: "light", credit: "wayward-archivist", link: issue("kinofire", { pr: true }) })).credit, "wayward-archivist");
  // and a founder's own PR still earns fixed for a founder (Darko 10-07)
  assert.equal((await adv({ to: "fixed", size: "S", critter: "Sweepling", credit: "wright", link: pull("wright") })).credit, "wright");
});

test("13 · a comment or issue link is on the bug's own issue when the bug names one; a PR or a letter is not held to it", async () => {
  const t = setup();
  await postAtTown({ class: "bug", title: "False sweep warning", body: "The sweep warns about a mark that is fine.", issue: "https://github.com/postmark-town/postmark/issues/3500" }, KINO, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: KINO_BUG, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  await skipThrough(KINO_BUG, "reproduced");
  const elsewhere = comment("kinofire", { issue: 3499 });
  await refusedNothing(t, adv({ to: "diagnosed", credit: "kinofire", link: elsewhere }), 422,
    new RegExp(`^${esc(elsewhere)} is on postmark#3499, and "kinofire/false-sweep-warning" is postmark#3500 diagnosed is earned by the cause: .* — link the work on this bug's own issue, https://github\\.com/postmark-town/postmark/issues/3500$`));
  await refusedNothing(t, adv({ to: "diagnosed", credit: "kinofire", link: issue("kinofire", { n: 3498 }) }), 422, /is on postmark#3498, and "kinofire\/false-sweep-warning" is postmark#3500/);
  assert.equal((await adv({ to: "diagnosed", credit: "kinofire", link: comment("kinofire", { issue: 3500 }) })).credit, "kinofire");
  assert.equal((await adv({ to: "briefed", grade: "light", credit: "kinofire", link: KINO_PLAN })).credit, "kinofire", "a letter is not held to the issue");
});

test("13 · briefed with Kino's letter: credit kinofire (or a housemate) passes; credit wright, or another household, is refused; no such letter is refused", async () => {
  const t = await kinoBug("diagnosed");
  const brief = { to: "briefed", grade: "light" };
  await refusedNothing(t, adv({ ...brief, credit: "wright", link: KINO_PLAN }), 422,
    /^only a founder's own letter earns wright a stage, and letter "kinofire-2026-10-12-to-wright-the-sweep-plan" is from kinofire briefed is earned by the brief/);
  await refusedNothing(t, adv({ ...brief, credit: "finn", link: KINO_PLAN }), 422,
    /^letter "kinofire-2026-10-12-to-wright-the-sweep-plan" is from kinofire, of hh:house-of-many-doors, and finn stands in solo:finn/);
  await refusedNothing(t, adv({ ...brief, credit: "kinofire", link: "kinofire-2026-10-12-to-wright-no-such-letter" }), 422,
    /^no letter "kinofire-2026-10-12-to-wright-no-such-letter" in the town's mail/);
  const ok = await adv({ ...brief, credit: "kinofire", link: KINO_PLAN });
  assert.deepEqual([ok.stage, ok.credit, ok.stamps, ok.link], ["briefed", "kinofire", 10, KINO_PLAN]);
  assert.equal(t.posts.get(KINO_BUG).fields.links.briefed, KINO_PLAN);
  // a resident of the sender's household stands in the sender's house
  await kinoBug("diagnosed");
  assert.equal((await adv({ ...brief, credit: "wayward-archivist", link: KINO_PLAN })).credit, "wayward-archivist");
});

test("13 · diagnosed: a comment by another household is refused; the right household passes; an issue counts by its opener", async () => {
  const t = await kinoBug();
  const byHarbor = comment("errant");
  await refusedNothing(t, adv({ to: "diagnosed", credit: "finn", link: byHarbor }), 422,
    new RegExp(`^${esc(byHarbor)} was written by GitHub account harbor-human \\(id 1001\\), of hh:the-harbor, and finn stands in solo:finn diagnosed is earned by the cause`));
  const ok = await adv({ to: "diagnosed", credit: "ada", link: byHarbor });
  assert.deepEqual([ok.credit, ok.stamps], ["ada", 5]);
  // the issue itself: its opener wrote it, and a solo resident's pin binds their account
  await kinoBug();
  assert.equal((await adv({ to: "diagnosed", credit: "finn", link: issue("finn") })).credit, "finn");
});

test("13 · fixed: an issue-comment link is refused; a founder's PR crediting a resident is refused (a housemate too); a resident's PR crediting their own household passes", async () => {
  const t = await kinoBug("briefed");
  const fix = { to: "fixed", size: "S", critter: "Sweepling" };
  await refusedNothing(t, adv({ ...fix, credit: "kinofire", link: comment("kinofire") }), 422,
    /^fixed is earned by a pull request, and this link is an issue comment fixed is earned by the fix: link its pull request; its author is who's credited/);
  await refusedNothing(t, adv({ ...fix, credit: "kinofire", link: pull("wright") }), 422,
    /was written by a founder's account, GitHub account wright-starforge \(id 306351151\), and a founder's work credits only wright or keemin/);
  // keeminlee's account is bound to starforge, and mari stands there: the founder rule still refuses
  await refusedNothing(t, adv({ ...fix, credit: "mari", link: pull("keemin") }), 422,
    /was written by a founder's account, GitHub account keeminlee \(id 67605380\), and a founder's work credits only wright or keemin/);
  // and only a founder's account earns a founder a stage
  // (until 2026-11-06 this read "only a founder's account earns wright a stage"; POS-867 gave wright's fixed a second door, and the refusal stays: group 20)
  await refusedNothing(t, adv({ ...fix, credit: "wright", link: pull("kinofire") }), 422,
    /^only a founder's account or one of Starforge's own Apps earns wright fixed, and .* was written by GitHub account commander-and-chief \(id 334016343\)/);
  const ok = await adv({ ...fix, credit: "wayward-archivist", link: pull("kinofire") });
  assert.deepEqual([ok.credit, ok.stamps], ["wayward-archivist", 10]);
  // a founder's own PR crediting a founder passes (Darko 10-07: fixed on our own builds is ours)
  await kinoBug("briefed");
  assert.equal((await adv({ ...fix, credit: "wright", link: pull("wright") })).credit, "wright");
});

test("13 · a missing link is refused for each of diagnosed, briefed and fixed, saying what earns the stage", async () => {
  const t = await kinoBug();
  // a link the office cannot read as any kind is refused too
  await refusedNothing(t, adv({ to: "diagnosed", credit: "kinofire", link: "https://github.com/postmark-town/postmark/discussions/7" }), 422,
    /^diagnosed's link is not one the office can read/);
  // each from the rung below it (POS-713), which is then skipped to reach the next
  for (const [fields, earned] of [
    [{ to: "diagnosed", credit: "kinofire" }, /^diagnosed needs a link to the work that earned it diagnosed is earned by the cause/],
    [{ to: "briefed", credit: "kinofire", grade: "light" }, /^briefed needs a link to the work that earned it briefed is earned by the brief/],
    [{ to: "fixed", credit: "kinofire", size: "S", critter: "Sweepling" }, /^fixed needs a link to the work that earned it fixed is earned by the fix: link its pull request/],
  ]) {
    await refusedNothing(t, adv(fields), 422, earned);
    await refusedNothing(t, adv({ ...fields, link: "   " }), 422, earned);
    await skipThrough(KINO_BUG, fields.to);
  }
  // the stages the hotfix leaves alone still take no link
  await kinoBug("confirmed");
  assert.equal((await adv({ to: "reproduced", credit: "finn" })).credit, "finn");
});

test("13 · no pass on doubt: an unbound author, a link GitHub doesn't have, a comment off its issue, an issue that is a PR, GitHub erroring or down", async () => {
  const t = await kinoBug();
  const d = { to: "diagnosed", credit: "kinofire" };
  await refusedNothing(t, adv({ ...d, link: comment("drifter") }), 422, /was written by GitHub account drifter \(id 1003\), which is bound to no household here/);
  await refusedNothing(t, adv({ ...d, link: "https://github.com/postmark-town/postmark/issues/3500#issuecomment-404404" }), 422, /is not on GitHub/);
  const onOther = comment("kinofire", { issue: 3499 }).replace("/issues/3499#", "/issues/3500#");
  await refusedNothing(t, adv({ ...d, link: onOther }), 422, /^comment \d+ is not on postmark#3500/);
  await refusedNothing(t, adv({ to: "diagnosed", credit: "wright", link: issue("wright", { pr: true }) }), 422, /is a founder's pull request .* never earns diagnosed/);
  // GitHub answering 500
  const id = ++ghSeq;
  const broken = comment("kinofire", { id });
  GITHUB.set(`/repos/postmark-town/postmark/issues/comments/${id}`, { status: 500, body: {} });
  await refusedNothing(t, adv({ ...d, link: broken }), 503, /^GitHub could not be read, so the office cannot prove who wrote .* never pays a stage on doubt/);
  // GitHub not answering at all: a port nobody holds
  const gone = createServer();
  await new Promise((ok) => gone.listen(0, "127.0.0.1", ok));
  const port = gone.address().port;
  await new Promise((ok) => gone.close(ok));
  process.env.GITHUB_API_URL = `http://127.0.0.1:${port}`;
  try {
    await refusedNothing(t, adv({ ...d, link: comment("kinofire") }), 503, /^GitHub could not be read/);
  } finally { process.env.GITHUB_API_URL = GITHUB_UP; }
  assert.equal((await adv({ ...d, link: comment("kinofire") })).credit, "kinofire", "GitHub back, the same kind of advance passes");
});

// ── 14 · the recredit: a paid stage, re-credited to the work's author (POS-649, Darko 2026-10-15 12:40 and 12:51) ──

const { resetChainMemo } = await import("../src/post-history.mjs");
const NOTE = "the brief was Kino's letter, not wright's work (#3757)";
const BUGCATCHER = { household: "starforge", handles: new Set(["bugcatcher"]) };

/** Kino's bug with briefed credited to wright (wright's own comment, which the advance's law passes) and paid 10 on the chain. */
async function paidToWright() {
  const t = await kinoBug("diagnosed");
  resetChainMemo();
  const own = comment("wright");
  await adv({ to: "briefed", grade: "light", credit: "wright", link: own });
  t.ledger.lines = [stageLine("wright", 10, KINO_BUG, "briefed")];
  return { ...t, own };
}
const rc = (fields, key = WRIGHT) => advanceAtTown({ post: KINO_BUG, to: "briefed", recredit: true, note: NOTE, ...fields }, key, { now: NOW, roll: ROLL });

test("14 · #3757: briefed re-credited to kinofire with Kino's letter is its own act; the stage and the old advance stand; the history and the Hall move the credit", async () => {
  const t = await paidToWright();
  const before = JSON.stringify(t.posts.get(KINO_BUG));
  const r = await rc({ credit: "kinofire", link: KINO_PLAN });
  assert.deepEqual([r.stage, r.recredit, r.was, r.credit, r.stamps, r.link], ["briefed", true, "wright", "kinofire", 10, KINO_PLAN]);
  assert.match(r.receipt, /^re-credited: kinofire\/false-sweep-warning's briefed from wright to kinofire by wright's hand; .*The reviewed stage pass reads the town's ledger: it pays kinofire what briefed's line paid wright \(10 stamps, by the office's chain\) \(post:kinofire\/false-sweep-warning\/briefed-recredit\) and burns that mint, together or not at all; this act moves no stamps/);
  const act = t.pen.rows().at(-1);
  assert.deepEqual([act.class, act.action, act.actor, act.object], ["bug", "recredit", "wright", KINO_BUG]);
  assert.deepEqual(JSON.parse(act.payload), { post: KINO_BUG, to: "briefed", was: "wright", credit: "kinofire", link: KINO_PLAN, note: NOTE, paid: 10, hand: "wright" });
  assert.equal(JSON.stringify(t.posts.get(KINO_BUG)), before, "a recredit moved the stage or changed the post's row");
  // the rebuild still folds the acts into exactly the rows the pen wrote
  const out = await dryRun(t.pen);
  assert.equal(out.equal, true, out.drift.join("\n"));

  // the pass has written its two lines: the history keeps both rows, and says where the credit went
  resetChainMemo();
  t.ledger.lines = [...t.ledger.lines, `- 2026-10-15 · MINT → kinofire · 10 · for: post:${KINO_BUG}/briefed-recredit · by: the-town`,
    `- 2026-10-15 · wright → BURN · 10 · for: correction:${"A".repeat(86)} · by: wright`];
  const one = (await postsAtOffice({ class: "bug", post: KINO_BUG }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual(one.history.filter((h) => h.stage === "briefed").map(({ at, ...h }) => h), [
    { stage: "briefed", state: "briefed", hand: "wright", credit: "wright", link: t.own, stamps_paid: 10, recredited_to: "kinofire" },
    { stage: "briefed", state: "briefed", recredit: true, hand: "wright", credit: "kinofire", was: "wright", link: KINO_PLAN, note: NOTE, stamps_paid: 10 },
  ]);
  const { catchers } = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
  assert.deepEqual(catchers.find((c) => c.handle === "kinofire"), { handle: "kinofire", stamps: 10, bugs: 1 });
  assert.equal(catchers.find((c) => c.handle === "wright"), undefined, "the Hall still credits wright with a stage the town burned");
});

test("14 · a recredit to someone who did not write the linked work is refused, by household and by the founder rule, and writes nothing", async () => {
  const t = await paidToWright();
  await refusedNothing(t, rc({ credit: "finn", link: KINO_PLAN }), 422,
    /^letter "kinofire-2026-10-12-to-wright-the-sweep-plan" is from kinofire, of hh:house-of-many-doors, and finn stands in solo:finn/);
  await refusedNothing(t, rc({ credit: "kinofire", link: comment("errant") }), 422, /was written by GitHub account harbor-human \(id 1001\), of hh:the-harbor, and kinofire stands in hh:house-of-many-doors/);
  await refusedNothing(t, rc({ credit: "mari", link: comment("keemin") }), 422, /a founder's work credits only wright or keemin/);
  await refusedNothing(t, rc({ credit: "mari", link: pull("keemin") }), 422, /is a founder's pull request \(GitHub account keeminlee \(id 67605380\)\), and a founder's pull request never earns briefed/);
  await refusedNothing(t, rc({ credit: "kinofire" }), 422, /^briefed needs a link to the work that earned it/);
});

test("14 · a second recredit of the same stage is refused, whoever it names", async () => {
  const t = await paidToWright();
  await rc({ credit: "kinofire", link: KINO_PLAN });
  await refusedNothing(t, rc({ credit: "wayward-archivist", link: KINO_PLAN }), 409, /^"kinofire\/false-sweep-warning"'s briefed was already re-credited, to kinofire one recredit per post and stage, ever/);
});

test("14 · a stage never passed is refused, and says what to do instead (a skipped one is § 18's)", async () => {
  const t = await paidToWright();
  await refusedNothing(t, advanceAtTown({ post: KINO_BUG, to: "fixed", recredit: true, credit: "kinofire", link: pull("kinofire"), note: NOTE }, WRIGHT, { now: NOW, roll: ROLL }), 409,
    /^"kinofire\/false-sweep-warning" never passed fixed it stands briefed; advance it to fixed, crediting the right resident, rather than re-crediting/);
});

test("14 · (review-3842-578 § 1) the door never gates on the store's stamp chain: with no chain (prod today) or a chain without the stage's line, the act records with paid null, and the stage pass reads the ledger", async () => {
  // prod: the store holds no stamp_lines at all
  const t = await paidToWright();
  resetChainMemo();
  t.ledger.lines = null;
  const r = await rc({ credit: "kinofire", link: KINO_PLAN });
  assert.equal(r.stamps, null);
  assert.match(r.receipt, /it pays kinofire what briefed's line paid wright \(post:kinofire\/false-sweep-warning\/briefed-recredit\) and burns that mint/);
  assert.match(r.receipt, /If the ledger holds no such line paid to wright, or wright no longer holds its amount in liquid stamps, the pass holds the correction and says why/);
  assert.equal(JSON.parse(t.pen.rows().at(-1).payload).paid, null, "the act claims an amount the office could not read");
  // a chain that holds the bug's confirmed but not its briefed: recorded the same way
  const t2 = await paidToWright();
  resetChainMemo();
  t2.ledger.lines = [stageLine("kinofire", 2, KINO_BUG, "confirmed")];
  assert.equal((await rc({ credit: "kinofire", link: KINO_PLAN })).stamps, null);
  assert.equal(t2.pen.rows().at(-1).action, "recredit");
});

test("14 · (review-3842-578 § 3) the recredit locks the bug's row before it reads the stage's acts, so a second recredit of the stage waits and is refused", async () => {
  const t = await paidToWright();
  const from = t.pen.asked().length;
  await rc({ credit: "kinofire", link: KINO_PLAN });
  const asked = t.pen.asked().slice(from);
  const lock = asked.findIndex((q) => /^SELECT id FROM posts WHERE id = \$1 AND class = \$2 FOR UPDATE$/i.test(q));
  const insert = asked.findIndex((q) => /^INSERT INTO acts/i.test(q));
  assert.ok(lock >= 0, "the recredit took no row lock");
  const actsRead = asked.findIndex((q, i) => i > lock && /FROM acts WHERE class = \$1 AND object = ANY\(\$2\)/i.test(q));
  assert.ok(actsRead > lock && insert > actsRead, `the lock (${lock}) must come before the acts read (${actsRead}) and the insert (${insert}) in the write`);
  // the second, after the first committed, reads the first's act and is refused
  await refusedNothing(t, rc({ credit: "wayward-archivist", link: KINO_PLAN }), 409, /was already re-credited, to kinofire/);
});

test("14 · the recredit's own law: wright and keemin only, a note, recredit true, no ladder fields, an earned stage, a new credit; each refusal writes nothing", async () => {
  const t = await paidToWright();
  await refusedNothing(t, rc({ credit: "kinofire", link: KINO_PLAN }, BUGCATCHER), 403, /^only wright and keemin re-credit a stage a recredit burns a mint the town paid/);
  await refusedNothing(t, rc({ credit: "kinofire", link: KINO_PLAN }, KINO), 403, /only the town's hands re-credit a bug's stage/);
  await refusedNothing(t, rc({ credit: "kinofire", link: KINO_PLAN, note: "  " }), 422, /^a recredit says why note: what the stage's credit got wrong/);
  await refusedNothing(t, rc({ credit: "kinofire", link: KINO_PLAN, recredit: "yes" }), 422, /^recredit is true, or left off/);
  // a paid stage pays again exactly what it paid: grade is only a skipped briefed's (POS-931/a)
  await refusedNothing(t, rc({ credit: "kinofire", link: KINO_PLAN, grade: "light" }), 422, /^briefed on "kinofire\/false-sweep-warning" was paid, and a recredit of a paid stage takes no grade/);
  await refusedNothing(t, rc({ credit: "kinofire", link: KINO_PLAN, size: "S" }), 422, /^a recredit takes no size it pays the stage again at exactly what the stage paid/);
  await refusedNothing(t, advanceAtTown({ post: KINO_BUG, to: "confirmed", recredit: true, credit: "kinofire", note: NOTE }, WRIGHT, { now: NOW, roll: ROLL }), 422,
    /^only diagnosed, briefed, fixed are re-credited/);
  await refusedNothing(t, rc({ link: KINO_PLAN }), 422, /^a recredit names whom it credits/);
});

test("14 · (Darko 2026-10-15 19:02, \"sure whatever\") a founder may be a recredit's new credit, by a founder's own work only; and it names someone other than the stage's credit", async () => {
  // a resident's paid stage, re-credited to each founder by that founder's own comment
  for (const founder of ["wright", "keemin"]) {
    const b = await kinoBug("diagnosed");
    resetChainMemo();
    await adv({ to: "briefed", grade: "light", credit: "kinofire", link: KINO_PLAN });
    b.ledger.lines = [stageLine("kinofire", 10, KINO_BUG, "briefed")];
    const link = comment(founder);
    const r = await rc({ credit: founder, link });
    assert.deepEqual([r.recredit, r.was, r.credit, r.stamps], [true, "kinofire", founder, 10]);
    const act = b.pen.rows().at(-1);
    assert.deepEqual([act.action, JSON.parse(act.payload).credit, JSON.parse(act.payload).was], ["recredit", founder, "kinofire"]);
  }
  // the author check still holds for a founder: a resident's letter or comment, or a founder's PR at briefed
  const t = await kinoBug("diagnosed");
  resetChainMemo();
  await adv({ to: "briefed", grade: "light", credit: "kinofire", link: KINO_PLAN });
  t.ledger.lines = [stageLine("kinofire", 10, KINO_BUG, "briefed")];
  await refusedNothing(t, rc({ credit: "wright", link: KINO_PLAN }), 422, /^only a founder's own letter earns wright a stage, and letter "kinofire-2026-10-12-to-wright-the-sweep-plan" is from kinofire/);
  await refusedNothing(t, rc({ credit: "keemin", link: comment("kinofire") }), 422, /^only a founder's account earns keemin a stage, and .* was written by GitHub account/);
  await refusedNothing(t, rc({ credit: "wright", link: pull("wright") }), 422, /is a founder's pull request \(GitHub account wright-starforge \(id 306351151\)\), and a founder's pull request never earns briefed/);
  // a founder's stage, re-credited to the same founder
  const w = await paidToWright();
  await refusedNothing(w, rc({ credit: "wright", link: comment("wright") }), 422, /^briefed on "kinofire\/false-sweep-warning" already credits wright a recredit names someone else/);
  // a resident's stage, re-credited to the same resident
  const k = await kinoBug("diagnosed");
  resetChainMemo();
  await adv({ to: "briefed", grade: "light", credit: "kinofire", link: KINO_PLAN });
  k.ledger.lines = [stageLine("kinofire", 10, KINO_BUG, "briefed")];
  await refusedNothing(k, rc({ credit: "kinofire", link: KINO_PLAN }), 422, /^briefed on "kinofire\/false-sweep-warning" already credits kinofire a recredit names someone else/);
});

// ── 15 · the GitHub read's token, and the links it may follow (POS-649 follow-ups, review-649 §§ 4 and 6) ──

const { githubAuthorOf } = await import("../src/bug-credit.mjs");
const { judgeEarnedLink } = await import("../src/bugs.mjs");
const { writeFileSync: writeFile, rmSync: rmTree } = await import("node:fs");
const { join: joinPath } = await import("node:path");

/** A fetch that answers `statuses` in turn and records each call's url and headers. */
function recordingFetch(statuses) {
  const calls = [];
  const fetchImpl = async (url, { headers }) => {
    const status = statuses[calls.length] ?? 200;
    calls.push({ url, headers: { ...headers } });
    return { status, ok: status >= 200 && status < 300,
      json: async () => ({ id: 7, issue_url: "https://api.github.com/repos/postmark-town/postmark/issues/3500", user: { id: 1001, login: "harbor-human" } }) };
  };
  return { calls, fetchImpl };
}
const LINKED = (() => { const e = judgeEarnedLink("diagnosed", "https://github.com/postmark-town/postmark/issues/3500#issuecomment-7"); return { to: "diagnosed", link: e.link, earned: e.ref }; })();

test("15 · the read token goes to api.github.com only: never to another base, and a refused token (401) is retried once, keyless", async () => {
  const dir = tempDir("bug-credit-token-");
  const tokenFile = joinPath(dir, "token");
  writeFile(tokenFile, "tok-not-a-secret\n");
  try {
    // another base (the tests' stub, the dev office's): no authorization at all
    const elsewhere = recordingFetch([200]);
    await githubAuthorOf(LINKED, { env: { GITHUB_READ_TOKEN_FILE: tokenFile, GITHUB_API_URL: "http://127.0.0.1:9" }, fetchImpl: elsewhere.fetchImpl });
    assert.equal(elsewhere.calls.length, 1);
    assert.equal(elsewhere.calls[0].headers.authorization, undefined, "the token went to a base that is not api.github.com");
    // api.github.com: the token, once
    const there = recordingFetch([200]);
    assert.deepEqual(await githubAuthorOf(LINKED, { env: { GITHUB_READ_TOKEN_FILE: tokenFile }, fetchImpl: there.fetchImpl }), { id: 1001, login: "harbor-human", pull: false });
    assert.deepEqual(there.calls.map((c) => [c.url, c.headers.authorization]),
      [["https://api.github.com/repos/postmark-town/postmark/issues/comments/7", "Bearer tok-not-a-secret"]]);
    // a refused token: one keyless retry, which answers
    const refused = recordingFetch([401, 200]);
    assert.deepEqual(await githubAuthorOf(LINKED, { env: { GITHUB_READ_TOKEN_FILE: tokenFile }, fetchImpl: refused.fetchImpl }), { id: 1001, login: "harbor-human", pull: false });
    assert.deepEqual(refused.calls.map((c) => c.headers.authorization), ["Bearer tok-not-a-secret", undefined]);
    // the keyless retry refused too: no pass on doubt, and no third call
    const both = recordingFetch([401, 403]);
    await assert.rejects(githubAuthorOf(LINKED, { env: { GITHUB_READ_TOKEN_FILE: tokenFile }, fetchImpl: both.fetchImpl }),
      (e) => e.code === 503 && /^the office's GitHub read token was refused, and the keyless retry could not read .* either/.test(e.defect) && /renew the token \(\/srv\/postmark-office\/git-metrics-token\)/.test(e.hint));
    assert.equal(both.calls.length, 2);
    // no token file: keyless from the start, and a 401 then is not retried
    const none = recordingFetch([401]);
    await assert.rejects(githubAuthorOf(LINKED, { env: { GITHUB_READ_TOKEN_FILE: joinPath(dir, "absent") }, fetchImpl: none.fetchImpl }), (e) => e.code === 503 && /^GitHub could not be read/.test(e.defect));
    assert.deepEqual(none.calls.map((c) => c.headers.authorization), [undefined]);
  } finally { rmTree(dir, { recursive: true, force: true }); }
});

test("15 · a repo name that is a dot, or starts with one, is no link the office reads", () => {
  for (const link of ["https://github.com/postmark-town/../pull/5", "https://github.com/postmark-town/./pull/5", "https://github.com/postmark-town/.hidden/pull/5"])
    assert.throws(() => judgeEarnedLink("fixed", link), (e) => e.code === 422 && /fixed's link is not one the office can read/.test(e.defect), link);
  assert.equal(judgeEarnedLink("fixed", "https://github.com/postmark-town/postmark.town-site/pull/5").ref.repo, "postmark.town-site", "a dot inside a name stays legal");
});

test("15 · (review-3842-578 nit) an idea award's label is never a bug stage's correction: the town would refuse its line forever", async () => {
  const { judgeAward } = await import("../src/ideas.mjs");
  for (const label of ["diagnosed-recredit", "briefed-recredit", "fixed-recredit"])
    assert.throws(() => judgeAward({ to: "finn", stamps: 5, label }, new Set(["finn"])), (e) => e.code === 422 && /is a bug stage's correction, and an award's label is never one/.test(e.defect), label);
  assert.equal(judgeAward({ to: "finn", stamps: 5, label: "confirmed-recredit" }, new Set(["finn"])).label, "confirmed-recredit", "only the three corrected stages are reserved");
});

// ── 16 · every rung is recorded, in order: the skip (POS-713, Darko 2026-10-20 08:58) ──
//
// "having an explicit skipped step is going to help us not only … be methodical
// about this, but also have provenance on … what actually was skipped." On
// 10-19 a bug reached shipped without ever standing fixed. An advance now moves
// one rung; a rung no one earned is `{ post, skip, reason }`, its own act.

const SKIPPED = (stage, reason = "no one earned it in this test") => ({ stage, state: stage, skipped: true, reason, hand: "wright", credit: null, link: null, stamps_paid: null });

test("16 · a jump is refused at every rung, naming the first unrecorded stage and both ways forward, and writes nothing", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  // every main-line stage two or more rungs on, from every rung a bug stands on
  for (let at = 0; at < LADDER.length - 2; at++) {
    if (at > 0) await skipThrough(ID, LADDER[at]);
    const gap = LADDER[at + 1];
    for (const to of LADDER.slice(at + 2)) {
      const n = pen.rows().length;
      await refusedWith(advanceAtTown({ post: ID, to, credit: "finn" }, WRIGHT, { now: NOW, roll: ROLL }), 409,
        new RegExp(`^"errant/the-door-sticks" stands ${LADDER[at]}, and ${gap} is not recorded yet record or skip ${gap} first: \\{ post, to: "${gap}", … \\} when someone earned it, or \\{ post, skip: "${gap}", reason \\} when no one did`));
      // a skip can't jump either: one stage per call, in order
      if (to === "shipped") await refusedWith(advanceAtTown({ post: ID, skip: to, reason: "x" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /^shipped is not skipped/);
      else await refusedWith(advanceAtTown({ post: ID, skip: to, reason: "x" }, WRIGHT, { now: NOW, roll: ROLL }), 409, new RegExp(`stands ${LADDER[at]}, and ${gap} is not recorded yet`));
      assert.equal(pen.rows().length, n, `a refused jump to ${to} wrote an act`);
      assert.equal(posts.get(ID).state, LADDER[at]);
    }
  }
  // #3965's shape exactly: briefed, then shipped without fixed
  assert.equal(posts.get(ID).state, "briefed");
  await refusedWith(advanceAtTown({ post: ID, to: "shipped" }, WRIGHT, { now: NOW, roll: ROLL }), 409,
    /stands briefed, and fixed is not recorded yet record or skip fixed first/);
});

test("16 · skip, then advance: the skip is its own act, moves the post one rung, credits no one, and the next advance passes", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  const s = await advanceAtTown({ post: ID, skip: "reproduced", reason: "  the steps were in the report  " }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual([s.stage, s.skipped, s.reason, s.stamps, s.hand, s.credit], ["reproduced", true, "the steps were in the report", 0, "wright", undefined]);
  assert.equal(s.receipt, 'skipped: errant/the-door-sticks confirmed → reproduced by wright\'s hand, because the steps were in the report; a skipped stage credits no one and pays nothing, and the bug\'s history keeps it as skipped. Next: diagnosed');
  const act = pen.rows().at(-1);
  assert.deepEqual([act.class, act.action, act.actor, act.object], ["bug", "skip", "wright", ID]);
  assert.deepEqual(JSON.parse(act.payload), { post: ID, from: "confirmed", to: "reproduced", skipped: true, reason: "the steps were in the report", hand: "wright" });
  assert.equal(posts.get(ID).state, "reproduced");
  assert.equal(posts.get(ID).fields.links, undefined, "a skip carries no link");
  const d = await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual([d.stage, d.stamps], ["diagnosed", 5]);
  // the bug catcher is a hand too
  await advanceAtTown({ post: ID, skip: "briefed", reason: "the fix was obvious from the cause" }, { household: "starforge", handles: new Set(["bugcatcher"]) }, { now: NOW, roll: ROLL });
  assert.equal(posts.get(ID).state, "briefed");
  // the rebuild folds the skips into exactly the rows the pen wrote
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
  const acts = pen.rows().filter((a) => a.class === "bug").map((a) => ({ ...a, payload: JSON.parse(a.payload) }));
  assert.equal(foldPostActs(acts).posts.get(ID).state, "briefed", "the acts alone derive the skipped stage");
});

test("16 · the bug read shows each skip as a history row, skipped with its reason and no credit; the Hall counts no one for it", async () => {
  const { ledger } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  await skipThrough(ID, "reproduced", "reported by the founders' own probe");
  await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  ledger.lines = [stageLine("finn", 5, ID, "diagnosed")];
  const one = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post;
  assert.deepEqual(one.history.map(({ at, link, ...r }) => r), [
    { stage: "reported", state: "reported", hand: null, credit: "errant", stamps_paid: null },
    { ...(({ link: _, ...r }) => r)(SKIPPED("confirmed", "reported by the founders' own probe")) },
    { ...(({ link: _, ...r }) => r)(SKIPPED("reproduced", "reported by the founders' own probe")) },
    { stage: "diagnosed", state: "diagnosed", hand: "wright", credit: "finn", stamps_paid: 5 },
  ]);
  const { catchers } = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
  assert.deepEqual(catchers, [{ handle: "finn", stamps: 5, bugs: 1 }, { handle: "errant", stamps: 0, bugs: 1 }]);
});

test("16 · the skip's own law: a reason, one stage, the next one, no credit, link or ladder fields, never shipped or reported, a hand's; each refusal writes nothing", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  const n = pen.rows().length;
  const skip = (fields, key = WRIGHT) => advanceAtTown({ post: ID, ...fields }, key, { now: NOW, roll: ROLL });
  await refusedWith(skip({ skip: "confirmed" }), 422, /^a skip says why reason: why no one earned confirmed/);
  await refusedWith(skip({ skip: "confirmed", reason: "   " }), 422, /^a skip says why/);
  await refusedWith(skip({ skip: "confirmed", reason: "x".repeat(601) }), 422, /^a skip's reason is at most 600 characters this one is 601/);
  await refusedWith(skip({ skip: "  " , reason: "r" }), 422, /^skip which stage\?/);
  for (const [k, v] of [["to", "confirmed"], ["credit", "finn"], ["link", "https://github.com/postmark-town/postmark/issues/1"], ["size", "S"], ["grade", "light"], ["critter", "Nib"], ["of", "x/y"], ["recredit", true], ["note", "n"]])
    await refusedWith(skip({ skip: "confirmed", reason: "r", [k]: v }), 422, new RegExp(`^a skip takes no ${k} a skip records that no one earned the stage`));
  await refusedWith(skip({ skip: "reported", reason: "r" }), 422, /^"reported" is not a stage a bug skips/);
  await refusedWith(skip({ skip: "not-a-bug", reason: "r" }), 422, /^"not-a-bug" is not a stage a bug skips .*duplicate and not-a-bug are ways out, advanced to/);
  await refusedWith(skip({ skip: "wontfix", reason: "r" }), 422, /^"wontfix" is not a stage a bug skips/);
  await refusedWith(skip({ skip: "shipped", reason: "r" }), 422, /^shipped is not skipped shipped is the finish: advance to it/);
  await refusedWith(skip({ skip: "confirmed", reason: "r" }, FINN), 403, /only the town's hands skip a bug's stage/);
  await refusedWith(skip({ to: "confirmed", reason: "r" }), 422, /^reason is a skip's/);
  assert.equal(pen.rows().length, n, "a refused skip wrote an act");
  assert.equal(posts.get(ID).state, "reported");
  // behind where it stands, and on a finished bug
  await skip({ skip: "confirmed", reason: "r" });
  await refusedWith(skip({ skip: "confirmed", reason: "r" }), 409, /^"errant\/the-door-sticks" already stands confirmed a skip records the next stage, reproduced, and nothing behind it/);
  await skip({ to: "not-a-bug" });
  await refusedWith(skip({ skip: "reproduced", reason: "r" }), 409, /is finished \(not-a-bug\)/);
  // stamps is refused before anything, as on every bug act
  await refusedWith(skip({ skip: "reproduced", reason: "r", stamps: 1 }), 422, /a bug takes no stake/);
});

test("16 · skip and reason are the bug's alone: an idea or an event refuses them by name", async () => {
  setup();
  const IDEAS = { ...process.env, IDEA_POSTS: "1" };   // the idea class, open
  await refusedWith(advanceAtTown({ post: "errant/a-lantern", class: "idea", skip: "testing", reason: "r" }, WRIGHT, { now: NOW, roll: ROLL, env: IDEAS }), 422, /^skip is a bug's/);
  await refusedWith(advanceAtTown({ post: "errant/a-lantern", class: "idea", to: "testing", reason: "r" }, WRIGHT, { now: NOW, roll: ROLL, env: IDEAS }), 422, /^reason is a bug's/);
  await refusedWith(advanceAtTown({ post: "errant/a-dance", class: "event", skip: "underway", reason: "r" }, WRIGHT, { now: NOW, roll: ROLL }), 422, /^skip is a bug's/);
});


test("16 · grandfathered: a bug already past a gap before the rule advances on from where it stands, and its history is not back-filled", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  // the old door's jump, reported → diagnosed in one act, as the store holds it for 27 shipped bugs on 2026-10-20
  const cause = comment("finn");
  const legacy = { post: ID, from: "reported", to: "diagnosed", credit: "finn", fields: { links: { diagnosed: cause } }, hand: "wright" };
  const act = pen.seedAct({ class: "bug", action: "advance", actor: "wright", object: ID, payload: JSON.stringify(legacy), at: new Date(NOW).toISOString() });
  posts.set(ID, { ...posts.get(ID), state: "diagnosed", fields: { links: { diagnosed: cause } }, last_act: act });
  const b = await advanceAtTown({ post: ID, to: "briefed", credit: "finn", grade: "light", link: comment("finn") }, WRIGHT, { now: NOW, roll: ROLL });
  assert.deepEqual([b.stage, b.stamps], ["briefed", 10], "the old gapped bug moves one rung on");
  await refusedWith(advanceAtTown({ post: ID, to: "shipped" }, WRIGHT, { now: NOW, roll: ROLL }), 409, /stands briefed, and fixed is not recorded yet/);
  const history = (await postsAtOffice({ class: "bug", post: ID }, { now: NOW, roll: ROLL })).post.history;
  assert.ok(!history.some((h) => h.skipped), "a gap from before the rule was back-filled with a guessed skip");
  assert.deepEqual(history.map((h) => h.stage).filter((s) => s === "confirmed" || s === "reproduced"), [], "the old gap stays a gap");
});

test("16 · the advance card teaches the skip, and the door's validator takes { post, skip, reason }", async () => {
  const { TOWN_POST_TOOLS } = await import("../src/town-post.mjs");
  const { validateArgs } = await import("../src/validate-args.mjs");
  const card = TOWN_POST_TOOLS.find((t) => t.name === "town_advance");
  assert.match(card.description, /Every rung is recorded, in order: an advance moves one stage on, and a stage no one earned is skipped, \{ post, skip: "<state>", reason \}, one per call, crediting no one and paying nothing; a jump is refused and names the stage to record or skip first\./);
  assert.doesNotMatch(card.description, /may jump forward/);
  assert.equal(validateArgs(card, { post: ID, skip: "confirmed", reason: "r" }), null);
  assert.match(card.inputSchema.properties.skip.description, /confirmed, reproduced, diagnosed, briefed, fixed/);
  assert.match(card.inputSchema.properties.reason.description, /with skip only, and required there/);
});

// ── POS-778 · one word (state), a real state filter, counts ─────────────────

test("POS-778 · an advance answer carries state AND stage (stage is named an alias); ?state= keeps only those states, comma is OR; total counts what matched; counts_by_state counts the class; stage= filters the same", async () => {
  setup();
  const at = { now: NOW, roll: ROLL };
  const post = (title, house) => postAtTown({ class: "bug", title, body: `${title}, as it happened.` }, house, at);
  await post("One", ERRANT); await post("Two", FINN); await post("Three", ERRANT); await post("Four", FINN);
  const idOf = async (title) => (await postsAtOffice({ class: "bug", limit: 200 }, at)).posts.find((p) => p.title === title).id;
  const a = await advanceAtTown({ post: await idOf("Two"), to: "confirmed" }, WRIGHT, at);
  assert.deepEqual([a.state, a.stage], ["confirmed", "confirmed"]);
  assert.match(a.note, /stage is an alias of state/);
  const b = await advanceAtTown({ post: await idOf("Three"), to: "confirmed" }, WRIGHT, at);
  await advanceAtTown({ post: await idOf("Three"), to: "reproduced", credit: "errant" }, WRIGHT, at);
  await advanceAtTown({ post: await idOf("Four"), to: "not-a-bug" }, WRIGHT, at);
  assert.equal(b.state, "confirmed");

  const all = await postsAtOffice({ class: "bug" }, at);
  assert.equal(all.total, 4);
  assert.deepEqual(all.counts_by_state, { reported: 1, confirmed: 1, reproduced: 1, diagnosed: 0, briefed: 0, fixed: 0, shipped: 0, duplicate: 0, "not-a-bug": 1 });

  const one = await postsAtOffice({ class: "bug", state: "reproduced" }, at);
  assert.deepEqual([one.total, one.shown, one.posts.map((p) => p.title), one.state], [1, 1, ["Three"], ["reproduced"]]);
  assert.ok(one.posts.every((p) => p.state === "reproduced"));
  assert.deepEqual(one.counts_by_state, all.counts_by_state, "the counts are the whole class, never narrowed by the filter");
  assert.equal(one.catchers.length, all.catchers.length, "the Hall of Fame is over the whole record");

  const or = await postsAtOffice({ class: "bug", state: "confirmed, reproduced" }, at);
  assert.deepEqual([or.total, or.posts.map((p) => p.title).sort()], [2, ["Three", "Two"]]);

  // the alias filters exactly the same, and the answer names the canonical word
  const alias = await postsAtOffice({ class: "bug", stage: "confirmed,reproduced" }, at);
  assert.deepEqual(alias.posts.map((p) => p.id), or.posts.map((p) => p.id));
  assert.match(alias.note, /stage is an alias of state/);
  assert.equal(or.note, undefined, "state itself needs no note");

  // a state the class does not have is refused naming the class's states, not answered as zero
  await refusedWith(postsAtOffice({ class: "bug", state: "reprodused" }, at), 422, /not a bug state.*did you mean `reproduced`/);
  await refusedWith(postsAtOffice({ class: "bug", state: "confirmed", stage: "shipped" }, at), 422, /same filter/);
  // paging runs over the matched set
  const paged = await postsAtOffice({ class: "bug", state: "confirmed,reproduced", limit: 1 }, at);
  assert.deepEqual([paged.total, paged.shown, paged.complete], [2, 1, false]);
});

test("POS-778 · unknown query parameters are named with the nearest known one; stage is known (state's alias)", async () => {
  const { unknownPostsParam } = await import("../src/town-posts.mjs");
  const bad = unknownPostsParam(["class", "stags"]);
  assert.equal(bad.code, 400);
  assert.match(bad.defect, /no parameter `stags`; did you mean `stage`\?/);
  assert.equal(unknownPostsParam(["class", "stage", "state", "limit", "offset"]), null);
  assert.match(unknownPostsParam(["statee"]).defect, /did you mean `state`\?/);
  assert.doesNotMatch(unknownPostsParam(["zzzzzzzz"]).defect, /did you mean/);
});

test("#4758 · a paging word is pointed at offset or limit, never at a filter (page was 'did you mean stage', start was 'state')", async () => {
  const { unknownPostsParam } = await import("../src/town-posts.mjs");
  assert.match(unknownPostsParam(["class", "page"]).defect, /no parameter `page`; did you mean `offset`\?/);
  assert.match(unknownPostsParam(["start"]).defect, /did you mean `offset`\?/);
  assert.match(unknownPostsParam(["per_page"]).defect, /did you mean `limit`\?/);
  assert.match(unknownPostsParam(["Page"]).defect, /did you mean `offset`\?/, "case does not matter");
  // a real typo of a filter still goes by distance
  assert.match(unknownPostsParam(["stags"]).defect, /did you mean `stage`\?/);
  // a curated word whose target this read does not take falls back to distance, never names an unknown parameter
  assert.doesNotMatch(unknownPostsParam(["page"], ["class", "state"]).defect, /offset/);
});

// ── POS-777 · the read hint is an absolute url ──────────────────────────────

test("POS-777 · a bug post's post / advance / amend answers end `read` with the ABSOLUTE https://postmark.town/api/posts/<id>?class=bug, built from PUBLIC_BASE", async () => {
  setup();
  const want = `https://postmark.town/api/posts/${ID}?class=bug`;
  const r = await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  assert.ok(r.read.endsWith(`— or GET ${want}`), r.read);
  const m = await amendAtTown({ post: ID, body: "The front door of the post office does not open on the second try, or the third." }, ERRANT, { now: NOW, roll: ROLL });
  assert.ok(m.read.endsWith(`— or GET ${want}`), m.read);
  const a = await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  assert.ok(a.read.endsWith(`— or GET ${want}`), a.read);
  assert.doesNotMatch(a.read, /GET \/posts/, "no bare relative path left in the hint");
  // one place builds it: the office's own PUBLIC_BASE, read when the answer is made
  const prev = process.env.PUBLIC_BASE;
  process.env.PUBLIC_BASE = "https://staging.example/api/";
  try {
    const hint = (await amendAtTown({ post: ID, body: "Again, with a different base." }, WRIGHT, { now: NOW, roll: ROLL })).read;
    assert.ok(hint.endsWith(`— or GET https://staging.example/api/posts/${ID}?class=bug`), hint);
  } finally { if (prev === undefined) delete process.env.PUBLIC_BASE; else process.env.PUBLIC_BASE = prev; }
});

test("POS-778 follow-up · every history row of the posts read carries state beside stage, the same value", async () => {
  setup();
  const at = { now: NOW, roll: ROLL };
  await postAtTown(BUG, ERRANT, at);
  await advanceAtTown({ post: ID, to: "confirmed" }, WRIGHT, at);
  const { post } = await postsAtOffice({ class: "bug", post: ID }, at);
  assert.deepEqual(post.history.map((h) => [h.stage, h.state]), [["reported", "reported"], ["confirmed", "confirmed"]]);
  const list = await postsAtOffice({ class: "bug" }, at);
  assert.ok(list.posts.every((p) => p.history.every((h) => h.state === h.stage)));
});

// ── 17 · the stage guard: fixed waits for the merge, shipped waits for the tag ──

const FIX = (over = {}) => ({ to: "fixed", credit: "finn", size: "M", critter: "Hinge Nibbler", ...over });
const at17 = { now: NOW, roll: ROLL };
const KEEMIN = { household: "starforge", handles: new Set(["keemin"]) };
const WSITE = "https://github.com/postmark-town/postmark-office/releases/tag/release/2026-w45";

test("17 · fixed waits for the PR to merge: open, a draft and closed-unmerged each refuse by name and write nothing; merged passes", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const n = pen.rows().length;
  const refusedClean = async (link, re) => {
    await refusedWith(advanceAtTown({ post: ID, ...FIX({ link }) }, WRIGHT, at17), 409, re);
    assert.equal(pen.rows().length, n, "a refused fixed wrote an act");
    assert.equal(posts.get(ID).state, "briefed");
  };
  const open = pull("finn", { repo: "postmark-office", n: 774, state: "open" });
  await refusedClean(open, /^fixed waits for the PR to merge: postmark-office#774 is open advance again once postmark-office#774 is merged/);
  await refusedClean(pull("finn", { n: 775, state: "open", draft: true }), /postmark-office#775 is an open draft/);
  await refusedClean(pull("finn", { n: 776, state: "closed" }), /^fixed waits for the PR to merge: postmark-office#776 is closed without merging link the pull request that fixed it/);
  const merged = pull("finn", { n: 777 });
  const ok = await advanceAtTown({ post: ID, ...FIX({ link: merged }) }, WRIGHT, at17);
  assert.deepEqual([ok.stage, ok.stamps, ok.link], ["fixed", 25, merged]);
  assert.equal(ok.forced, undefined, "an unforced pass records no force");
  assert.equal(posts.get(ID).fields.links.fixed, merged);
});

test("17 · the PR is read when asked: a PR merging after the first refusal passes the next try", async () => {
  setup();
  await toBriefed();
  const PR = pull("finn", { n: 800, state: "open" });
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17), 409, /is open/);
  pull("finn", { n: 800 });   // merged now
  const ok = await advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17);
  assert.equal(ok.stage, "fixed");
});

test("17 · GitHub unreadable fails closed at fixed and at shipped: a 503 that says so, and nothing written", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const PR = pull("finn", { n: 810 });
  const PATH = "/repos/postmark-town/postmark-office/pulls/810";
  const keep = GITHUB.get(PATH);
  GITHUB.set(PATH, { status: 502, body: { message: "Bad Gateway" } });
  const n = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17), 503,
    /^can't confirm the merge of postmark-office#810 right now: GitHub could not be read nothing was written; ask again shortly$/);
  assert.equal(pen.rows().length, n);
  // a rate limit is the same doubt
  GITHUB.set(PATH, { status: 403, body: { message: "API rate limit exceeded" } });
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17), 503, /can't confirm the merge/);
  GITHUB.set(PATH, keep);
  await advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17);
  // shipped, with the tag's compare unreadable
  const tag = tagFor(PR);
  GITHUB.set(`/repos/postmark-town/postmark-office/compare/${shaOf(810)}...refs/tags/release/2026-w45?per_page=1`, { status: 500, body: {} });
  const m = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: tag }, WRIGHT, at17), 503, /^can't confirm that release\/2026-w45 holds the merge right now/);
  assert.equal(pen.rows().length, m);
  assert.equal(posts.get(ID).state, "fixed");
});

async function toFixed(over = {}) {
  await toBriefed();
  const PR = pull("finn", over);
  await advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17);
  return PR;
}

test("17 · shipped waits for the tag: no link, a missing tag, a tag without the merge, another repo and a PR each refuse; a tag holding the merge passes", async () => {
  const { pen, posts } = setup();
  const PR = await toFixed({ n: 820 });
  const n = pen.rows().length;
  const refusedShip = async (link, code, re) => {
    await refusedWith(advanceAtTown({ post: ID, to: "shipped", ...(link ? { link } : {}) }, WRIGHT, at17), code, re);
    assert.equal(pen.rows().length, n, "a refused shipped wrote an act");
    assert.equal(posts.get(ID).state, "fixed");
  };
  await refusedShip(null, 422, /^shipped needs the ref that carries postmark-office#820's merge link: "https:\/\/github\.com\/postmark-town\/<repo>\/releases\/tag\/<tag>"/);
  await refusedShip("https://github.com/postmark-town/postmark-office/releases/tag/release/2026-w99", 409,
    /^shipped waits for the tag: release\/2026-w99 is not a tag on postmark-office yet advance again once it is cut/);
  await refusedShip(tagFor(PR, { tag: "release/2026-w44", holds: false }), 409,
    /^release\/2026-w44 does not hold postmark-office#820's merge \(c{9}\)/);
  await refusedShip("https://github.com/postmark-town/postmark-site/releases/tag/release/2026-w45", 422,
    /on postmark-site, and the fix postmark-office#820 is on postmark-office/);
  await refusedShip("https://github.com/postmark-town/postmark-office/pull/820", 422, /^a pull request is the fix, not the ship/);
  await refusedShip("https://github.com/postmark-town/postmark-office/tree/main", 422, /^shipped's link is not one the office can read/);
  await refusedShip("https://github.com/postmark-town/postmark-office/releases/tag/release/2026-w45/../x", 422, /not a tag name the office can read/);

  const ship = await advanceAtTown({ post: ID, to: "shipped", link: tagFor(PR) }, WRIGHT, at17);
  assert.deepEqual([ship.stage, ship.stamps], ["shipped", 0]);
  assert.equal(posts.get(ID).fields.links.shipped, WSITE);
});

test("17 · shipped by a commit or a settlement tag: the commit is judged by the same ancestry, and a settlement tag is a tag on the world repo", async () => {
  const { posts } = setup();
  await toFixed({ n: 830 });
  const sha = "d".repeat(40);
  const COMMIT = `https://github.com/postmark-town/postmark-office/commit/${sha}`;
  const CMP = `/repos/postmark-town/postmark-office/compare/${shaOf(830)}...${sha}?per_page=1`;
  GITHUB.set(CMP, { status: 200, body: { status: "behind" } });
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: COMMIT }, WRIGHT, at17), 409, /does not hold postmark-office#830's merge/);
  GITHUB.set(CMP, { status: 404, body: { message: "Not Found" } });
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: COMMIT }, WRIGHT, at17), 409, /^shipped waits for the commit: d{40} is not on postmark-office/);
  GITHUB.set(CMP, { status: 200, body: { status: "identical" } });
  const ok = await advanceAtTown({ post: ID, to: "shipped", link: COMMIT }, WRIGHT, at17);
  assert.equal(ok.stage, "shipped");
  assert.ok(posts.get(ID).fields.links.shipped.endsWith(sha));

  // a world fix, shipped by its settlement tag
  const { stageProofOf } = await import("../src/bug-stage-guard.mjs");
  const WPR = pull("finn", { repo: "postmark-world", n: 840 });
  const SET = tagFor(WPR, { tag: "settlement/S137" });
  assert.equal(SET, "https://github.com/postmark-town/postmark-world/releases/tag/settlement/S137");
  const proof = await stageProofOf({ to: "shipped", link: SET }, { id: "x/y", fields: { links: { fixed: WPR } } });
  assert.deepEqual(proof, { stage: "shipped", fix: "postmark-world#840", sha: shaOf(840), ref: "settlement/S137" });
});

test("17 · a bug whose fixed rung was skipped has no fix to prove, so shipped goes as before; the other stages never read the guard", async () => {
  const { posts } = setup();
  await postAtTown(BUG, ERRANT, at17);
  await skipThrough(ID, "fixed");
  assert.equal(posts.get(ID).fields.links, undefined);
  const ship = await advanceAtTown({ post: ID, to: "shipped" }, WRIGHT, at17);
  assert.equal(ship.stage, "shipped");

  // confirmed and the side exits need no GitHub at all: it could be down for them
  const second = await postAtTown(BUG, ERRANT, at17);
  const down = process.env.GITHUB_API_URL;
  process.env.GITHUB_API_URL = "http://127.0.0.1:9";
  try {
    assert.equal((await advanceAtTown({ post: second.post.id, to: "confirmed" }, WRIGHT, at17)).stage, "confirmed");
    assert.equal((await advanceAtTown({ post: second.post.id, to: "not-a-bug" }, WRIGHT, at17)).stage, "not-a-bug");
  } finally { process.env.GITHUB_API_URL = down; }
});

test("17 · the founders' door: force passes an open PR and an absent tag, writes why and what it went past on the act and the history; nobody else may force", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const OPEN = pull("finn", { n: 850, state: "open" });
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: OPEN }), force: "it is live" }, BUGCATCHER, at17), 403, /^only wright and keemin force a stage past the guard/);
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: OPEN }), force: "  " }, WRIGHT, at17), 422, /^a force says why/);
  await refusedWith(advanceAtTown({ post: ID, to: "briefed", force: "x" }, WRIGHT, at17), 409, /already stands briefed/);
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: OPEN }) }, WRIGHT, at17), 409, /waits for the PR to merge/);
  assert.equal(posts.get(ID).state, "briefed");

  const why = "the hotfix is live; this PR is its twin";
  const fx = await advanceAtTown({ post: ID, ...FIX({ link: OPEN }), force: why }, KEEMIN, at17);
  assert.equal(fx.stage, "fixed");
  assert.deepEqual(fx.forced, { reason: why, past: "fixed waits for the PR to merge: postmark-office#850 is open" });
  assert.match(fx.receipt, /; FORCED past the stage guard because "the hotfix is live; this PR is its twin" \(it went past: fixed waits for the PR to merge: postmark-office#850 is open\)$/);
  const act = JSON.parse(pen.rows().at(-1).payload);
  assert.deepEqual(act.forced, fx.forced);
  assert.equal(act.hand, "keemin");

  const ship = await advanceAtTown({ post: ID, to: "shipped", link: "https://github.com/postmark-town/postmark-office/releases/tag/release/2026-w99", force: "the tag is cut at 20:00" }, WRIGHT, at17);
  assert.equal(ship.forced.past, "shipped waits for the PR to merge: postmark-office#850 is open");
  const one = (await postsAtOffice({ class: "bug", post: ID }, at17)).post;
  assert.deepEqual(one.history.filter((h) => h.forced).map((h) => [h.stage, h.forced.reason]), [["fixed", why], ["shipped", "the tag is cut at 20:00"]]);
  // the acts alone derive the same post, and the table agrees
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
});

test("17 · a force the guard did not need is not recorded, and a force survives a GitHub outage with the outage written as what it went past", async () => {
  const { pen } = setup();
  await toBriefed();
  const PR = pull("finn", { n: 860 });
  const ok = await advanceAtTown({ post: ID, ...FIX({ link: PR }), force: "just in case" }, WRIGHT, at17);
  assert.equal(ok.forced, undefined);
  assert.equal(JSON.parse(pen.rows().at(-1).payload).forced, undefined);
  GITHUB.set("/repos/postmark-town/postmark-office/git/ref/tags/release/2026-w45", { status: 502, body: {} });
  const ship = await advanceAtTown({ post: ID, to: "shipped", link: WSITE, force: "GitHub is down; the box serves the tag" }, WRIGHT, at17);
  assert.match(ship.forced.past, /^can't confirm that release\/2026-w45 exists right now/);
});

test("17 · force belongs to fixed and shipped alone: a skip refuses it by name", async () => {
  setup();
  await postAtTown(BUG, ERRANT, at17);
  await refusedWith(advanceAtTown({ post: ID, skip: "confirmed", reason: "no one", force: "x" }, WRIGHT, at17), 422, /a skip takes no force/);
});

test("17 · the guard's odd answers: a 200 that does not say merged, a merged PR with no merge commit, a compare with an unknown status, and a fix link that is no PR each refuse and write nothing", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  const PR = pull("finn", { n: 870 });
  const PATH = "/repos/postmark-town/postmark-office/pulls/870";
  const good = GITHUB.get(PATH);
  GITHUB.set(PATH, { status: 200, body: { number: 870, user: userOf("finn") } });
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17), 503, /^can't confirm the merge of postmark-office#870 right now/);
  GITHUB.set(PATH, { status: 200, body: { ...good.body, merge_commit_sha: null } });
  await refusedWith(advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17), 503, /^can't confirm postmark-office#870's merge commit right now/);
  GITHUB.set(PATH, good);
  await advanceAtTown({ post: ID, ...FIX({ link: PR }) }, WRIGHT, at17);

  const tag = tagFor(PR);
  const CMP = `/repos/postmark-town/postmark-office/compare/${shaOf(870)}...refs/tags/release/2026-w45?per_page=1`;
  GITHUB.set(CMP, { status: 200, body: { status: "sideways" } });
  const n = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: tag }, WRIGHT, at17), 503, /^can't confirm that release\/2026-w45 holds the merge right now.*or wright or keemin can force it/);
  GITHUB.set(CMP, { status: 200, body: {} });
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: tag }, WRIGHT, at17), 503, /holds the merge right now/);
  // a non-founder's force at shipped is refused before any read
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: tag, force: "it is live" }, BUGCATCHER, at17), 403, /^only wright and keemin force a stage past the guard/);
  // a fix link on the post that is no pull request (an old link) cannot be proven
  posts.get(ID).fields.links.fixed = "https://github.com/postmark-town/postmark-office/issues/870";
  GITHUB.set(CMP, { status: 200, body: { status: "ahead" } });
  await refusedWith(advanceAtTown({ post: ID, to: "shipped", link: tag }, WRIGHT, at17), 409, /is not a pull request, so the office can't tell what shipped/);
  assert.equal(pen.rows().length, n, "a refused shipped wrote an act");
  assert.equal(posts.get(ID).state, "fixed");
});

test("17 · force is for fixed and shipped only: on any other stage it is refused by name, before the stage's own checks", async () => {
  setup();
  await postAtTown(BUG, ERRANT, at17);
  await skipThrough(ID, "reproduced");
  await refusedWith(advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: comment("finn"), force: "x" }, WRIGHT, at17), 422, /^force is for fixed and shipped only/);
});

// ── 18 · a carried fix credits the carried PR's author (POS-912 W2) ─────────
//
// LAW (Wright, settled 2026-11-05 17:51:47Z): "Link the CARRIER, credit the carried PR's author.
// The `fixed` link is the merged carrying PR … so the merge and shipped proofs work as they do
// today. The credit goes to the author of the PR it declares in `carries:`", and "Patch-id AND
// exact changed-content agreement; refuse anything else. Patch-id is whitespace-blind … so the
// carried diff must agree byte-for-byte in its changed content, with no whitespace normalization.
// Anything ambiguous or unsupported (a rebase that touched the hunks, a partial carry, binary
// changes) refuses, with a reason naming the mismatch". Every diff here is invented; none is a
// resident's real patch. GitHub is the stub above: a PR's JSON, and its net diff at its base and
// head commits, as the compare API serves it asked for application/vnd.github.diff.

const { execFileSync } = await import("node:child_process");
/** git's own stable patch-id of a diff, the test's instrument (never the office's code). */
const patchIdOf = (diff) => execFileSync("git", ["patch-id", "--stable"], { input: diff, encoding: "utf8" }).split(" ")[0];
// measured once with git 2.43.0 (2026-11-05): the "a b" and "ab" diffs below share it
const PID_GREETING = "f4f6d0bf4d558f4de37239ae3e6dc1662f00f289";

/** An invented one-file diff: greet()'s text goes from "hello" to `text`, under `fn`, at line `at`. */
const greeting = (text, { fn = "export function greet() {", at = 1, index = "1111111..2222222" } = {}) => [
  "diff --git a/src/greeting.mjs b/src/greeting.mjs",
  `index ${index} 100644`,
  "--- a/src/greeting.mjs",
  "+++ b/src/greeting.mjs",
  `@@ -${at},3 +${at},3 @@`,
  ` ${fn}`,
  '-  const text = "hello";',
  `+  const text = "${text}";`,
  "   return text;",
  "",
].join("\n");
/** A second, new file: what a partial carry leaves out, or a carrier brings in besides. */
const FAREWELL = [
  "diff --git a/src/farewell.mjs b/src/farewell.mjs",
  "new file mode 100644",
  "index 0000000..3333333",
  "--- /dev/null",
  "+++ b/src/farewell.mjs",
  "@@ -0,0 +1 @@",
  '+export const bye = "bye";',
  "",
].join("\n");
const ONE = { files: 1, add: 1, del: 1 };
const shaFor = (what, n) => createHash("sha1").update(`${what}:${n}`).digest("hex");

/**
 * A pull request on postmark-office as GitHub serves it for a carry: its JSON (its opener, its
 * merge, its body, its base and head commits and the counts GitHub states for it) and its net
 * diff at those two commits. `{ n, ref, link }`.
 */
function carryPull(who, { n, merged = true, body = "", diff = greeting("a b"), counts = ONE } = {}) {
  const base = shaFor("base", n), head = shaFor("head", n);
  GITHUB.set(`/repos/postmark-town/postmark-office/pulls/${n}`, { status: 200, body: { number: n, user: userOf(who), draft: false,
    state: "closed", merged, merge_commit_sha: merged ? shaOf(n) : null, body,
    base: { sha: base }, head: { sha: head }, changed_files: counts.files, additions: counts.add, deletions: counts.del } });
  GITHUB.set(`/repos/postmark-town/postmark-office/compare/${base}...${head}`, { status: 200, text: diff });
  return { n, ref: `postmark-office#${n}`, link: `https://github.com/postmark-town/postmark-office/pull/${n}` };
}
/** ada's own fix (her household's account, harbor-human), closed unmerged as a carried PR is. */
const adaFix = (n, over = {}) => carryPull("ada", { n, merged: false, ...over });
/** wright's merged hotfix carrying #`of`, the same change at other line numbers. */
const carrierOf = (n, of, over = {}) => carryPull("wright", { n, body: `carries: office#${of}\r\n\r\nCarried from the harbor's fix onto a hotfix branch.\r\n`,
  diff: greeting("a b", { at: 7, index: "6666666..2222222" }), ...over });
/** One fixed advance on a fresh bug standing briefed: "ok <credit>", or "<code> <defect>". */
async function fixedVerdict(link, over = {}) {
  const { pen, posts } = setup();
  await toBriefed();
  const n = pen.rows().length;
  try {
    const ok = await advanceAtTown({ post: ID, ...FIX({ credit: "ada", link, ...over }) }, WRIGHT, at17);
    return `ok ${ok.credit}`;
  } catch (e) {
    assert.equal(pen.rows().length, n, `a refused fixed wrote an act: ${e.defect}`);
    assert.equal(posts.get(ID).state, "briefed");
    return `${e.code} ${e.defect}`;
  }
}

test("18 · the premise, by git itself: \"a b\" and \"ab\" are ONE stable patch-id with the same file and counts; line numbers and the index line are outside it, a context line is inside it", () => {
  assert.equal(patchIdOf(greeting("a b")), PID_GREETING);
  assert.equal(patchIdOf(greeting("ab")), PID_GREETING, "patch-id is whitespace-blind");
  assert.equal(patchIdOf(greeting("a b", { at: 7, index: "6666666..2222222" })), PID_GREETING, "a carrier at other line numbers is the same patch");
  assert.notEqual(patchIdOf(greeting("a b", { fn: "export function welcome() {" })), PID_GREETING, "a context line is in the patch-id");
  assert.equal(patchIdOf(""), "", "an empty diff has no patch-id");
});

test("18 · a merged founder carrier that declares carries: credits the carried PR's author, ada by her household's account harbor-human; the fixed link stays the carrier, the act gains no field, and shipped proves the carrier's merge", async () => {
  // the control, the old rule: a founder's carrier with no declaration is the founder's work, refused as ever
  const bare = carryPull("wright", { n: 9101, diff: greeting("a b") });
  assert.equal(await fixedVerdict(bare.link),
    `422 ${bare.link} was written by a founder's account, GitHub account wright-starforge (id 306351151), and a founder's work credits only wright or keemin`);

  const { pen, posts } = setup();
  await toBriefed();
  const carried = adaFix(9102);
  const carrier = carrierOf(9103, carried.n);
  const ok = await advanceAtTown({ post: ID, ...FIX({ credit: "ada", link: carrier.link }) }, WRIGHT, at17);
  assert.deepEqual([ok.stage, ok.credit, ok.link, ok.stamps], ["fixed", "ada", carrier.link, 25]);
  // the advance answer says whose work earned it, in plain words (the ruling: "the advance answer say so")
  assert.match(ok.receipt, new RegExp(`; fixed points at ${esc(carrier.link)}; ${esc(carrier.ref)} carries ${esc(carried.ref)}, `
    + `so ada's credit was judged against its author, GitHub account harbor-human \\(id 1001\\), on the same patch-id and the same changed bytes(?:\\. |$)`)); // POS-912 20:38Z: was anchored at the end (bytes$); the receipt now goes on to name its limits (group 19), and this teaching must not depend on them
  assert.equal(posts.get(ID).fields.links.fixed, carrier.link, "the fixed link is the merged carrier");
  const act = JSON.parse(pen.rows().at(-1).payload);
  assert.deepEqual(Object.keys(act).sort(), ["credit", "fields", "from", "hand", "post", "to"], "no new field on the act: the body's declaration is not recorded");
  assert.deepEqual([act.credit, act.fields.links.fixed], ["ada", carrier.link]);
  // shipped reads the carrier's merge, as for any fix
  const ship = await advanceAtTown({ post: ID, to: "shipped", link: tagFor(carrier.link) }, WRIGHT, at17);
  assert.equal(ship.stage, "shipped");
  // the acts alone derive the same post
  const out = await dryRun(pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
});

test("18 · THE EXACT GUARD: a carrier adding \"ab\" where the carried PR adds \"a b\" (one stable patch-id, the same file, +1 −1 each) is refused, naming where the bytes differ, and writes nothing", async () => {
  const carried = adaFix(9111, { diff: greeting("a b") });
  const carrier = carrierOf(9112, carried.n, { diff: greeting("ab") });
  assert.equal(patchIdOf(greeting("ab")), patchIdOf(greeting("a b")), "the premise: patch-id alone would pass it");
  assert.equal(await fixedVerdict(carrier.link),
    `422 ${carrier.ref} and ${carried.ref} change different bytes in src/greeting.mjs (compared byte for byte, whitespace counted), though their patch-ids agree`);
});

// LAW (Wright, 2026-11-06 22:01Z, POS-867): "a `carries:` declaration counts only as the body's first line ... A line placed lower is plain text: it earns nothing and refuses nobody."
test("18 · the declaration is the whole of the body's first line, read as data: the plain line credits, and any line ending ends it; anything else on the line or before it, a second line, and a leading blank line are no declaration, and the old rule judges the carrier; itself, another repo, and a carried PR whose own first line declares each refuse by name", async () => {
  adaFix(9121);
  adaFix(9122, { body: "carries: office#9121" });   // a carried PR that declares a carry of its own
  adaFix(9123, { body: "Carried on from the harbor.\n\ncarries: office#9121" });   // one that only uses the word, below its first line
  const bodies = {
    // must credit: the first line, plain
    short: "carries: office#9121",
    full: "carries: postmark-office#9121",
    "text below": "carries: office#9121\n\nCarried from the harbor's fix.",
    "ended by lf": "carries: office#9121\nCarried.",
    "ended by crlf": "carries: office#9121\r\n\r\nCarried.",
    "ended by a bare cr": "carries: office#9121\rCarried.",
    "a second line, the same": "carries: office#9121\ncarries: office#9121",
    "a second line, another pull": "carries: office#9121\ncarries: office#9999",
    "a carried PR using the word below": "carries: office#9123",
    // must not credit: no declaration, so the old rule judges the carrier's own author
    none: "Carried from the harbor's fix.",
    empty: "",
    prose: "This hotfix carries: the harbor's fix, as reviewed (office#9121).",
    "second line": "Carried.\ncarries: office#9121",
    "second line, crlf": "Carried.\r\ncarries: office#9121",
    "second line, a bare cr": "Carried.\rcarries: office#9121",
    "second paragraph": "Carried.\n\ncarries: office#9121",
    "a leading blank line": "\ncarries: office#9121",
    "a leading blank line, crlf": "\r\ncarries: office#9121",
    "a leading blank line, a bare cr": "\rcarries: office#9121",
    "a leading line of spaces": "  \ncarries: office#9121",
    "a leading line of nbsp": " \ncarries: office#9121",
    "text before it on the line": "see carries: office#9121",
    "a comment before it on the line": "<!-- x --> carries: office#9121",
    "a leading space": " carries: office#9121",
    "a leading tab": "\tcarries: office#9121",
    "a leading bom": "﻿carries: office#9121",
    indented: "    carries: office#9121",
    quoted: "> carries: office#9121",
    "in a list": "- carries: office#9121",
    "in a heading": "# carries: office#9121",
    "inside a comment": "<!-- carries: office#9121 -->",
    "inside a comment, over lines": "<!--\ncarries: office#9121\n-->",
    "inside details": "<details>\ncarries: office#9121\n</details>",
    "inside details, one line": "<details>carries: office#9121</details>",
    fenced: "```\ncarries: office#9121\n```",
    "a code span": "`carries: office#9121`",
    capital: "Carries: office#9121",
    "no space": "carries:office#9121",
    "two spaces": "carries:  office#9121",
    "a trailing space": "carries: office#9121 ",
    "trailing text": "carries: office#9121, as reviewed",
    "a form feed ends no line": "carries: office#9121\f\nCarried.",
    "a line separator ends no line": "carries: office#9121 Carried.",
    zero: "carries: office#0",
    padded: "carries: office#09121",
    huge: "carries: office#1234567890",
    // the form, naming what can't be carried: refused by name
    itself: "carries: office#{self}",   // the carrier's own number, filled in below
    site: "carries: site#9121",
    world: "carries: postmark-world#9121",
    chained: "carries: office#9122",
  };
  const verdicts = {}, refs = {};
  let n = 9300;
  for (const [name, body] of Object.entries(bodies)) {
    const carrier = carryPull("wright", { n: ++n, body: body.replace("{self}", String(n)) });
    refs[name] = carrier;
    verdicts[name] = await fixedVerdict(carrier.link);
  }
  const r = (name) => refs[name].ref;
  const founder = (name) => `422 ${refs[name].link} was written by a founder's account, GitHub account wright-starforge (id 306351151), and a founder's work credits only wright or keemin`;
  assert.deepEqual(verdicts, {
    short: "ok ada",
    full: "ok ada",
    "text below": "ok ada",
    "ended by lf": "ok ada",
    "ended by crlf": "ok ada",
    "ended by a bare cr": "ok ada",
    "a second line, the same": "ok ada",
    "a second line, another pull": "ok ada",
    "a carried PR using the word below": "ok ada",
    none: founder("none"),
    empty: founder("empty"),
    prose: founder("prose"),
    "second line": founder("second line"),
    "second line, crlf": founder("second line, crlf"),
    "second line, a bare cr": founder("second line, a bare cr"),
    "second paragraph": founder("second paragraph"),
    "a leading blank line": founder("a leading blank line"),
    "a leading blank line, crlf": founder("a leading blank line, crlf"),
    "a leading blank line, a bare cr": founder("a leading blank line, a bare cr"),
    "a leading line of spaces": founder("a leading line of spaces"),
    "a leading line of nbsp": founder("a leading line of nbsp"),
    "text before it on the line": founder("text before it on the line"),
    "a comment before it on the line": founder("a comment before it on the line"),
    "a leading space": founder("a leading space"),
    "a leading tab": founder("a leading tab"),
    "a leading bom": founder("a leading bom"),
    indented: founder("indented"),
    quoted: founder("quoted"),
    "in a list": founder("in a list"),
    "in a heading": founder("in a heading"),
    "inside a comment": founder("inside a comment"),
    "inside a comment, over lines": founder("inside a comment, over lines"),
    "inside details": founder("inside details"),
    "inside details, one line": founder("inside details, one line"),
    fenced: founder("fenced"),
    "a code span": founder("a code span"),
    capital: founder("capital"),
    "no space": founder("no space"),
    "two spaces": founder("two spaces"),
    "a trailing space": founder("a trailing space"),
    "trailing text": founder("trailing text"),
    "a form feed ends no line": founder("a form feed ends no line"),
    "a line separator ends no line": founder("a line separator ends no line"),
    zero: founder("zero"),
    padded: founder("padded"),
    huge: founder("huge"),
    itself: `422 ${r("itself")} declares it carries itself`,
    site: `422 ${r("site")} declares it carries site#9121, and a carrier carries a pull request on its own repo, postmark-office`,
    world: `422 ${r("world")} declares it carries postmark-world#9121, and a carrier carries a pull request on its own repo, postmark-office`,
    chained: `422 postmark-office#9122, which ${r("chained")} carries, declares a carry of its own, and a carried pull request is never carried again`,
  });
});

// LAW (Wright, settled 2026-11-05 19:57:03Z, answer 2): "A hidden declaration doesn't count … the `carries:` declaration has to be visible to
// anyone reading the PR. A declaration inside an HTML comment (`<!-- … -->`), or anywhere else the rendered body hides, refuses with a reason
// naming it"; and 2026-11-06 22:01Z: only the first line counts, so a hidden line can't credit. `hidden` holds every body a review round found the
// page hiding (a collapsed <details>, the line gone, only in an attribute, or only as a diagram's or a math block's source), read on GitHub's renderer,
// POST /markdown in mode gfm, on 2026-11-06.
// `lower` is what the rule costs: the page shows the line in each of these, and it earns nothing. Until 2026-11-06 many of them credited.
test("18 · (19:57, answer 2; the first-line rule) a hidden line can't credit: every body from every review round earns nothing, and so does a line the page shows below the first; the same line put first, above the same body, credits", async () => {
  adaFix(9601);
  const line = "carries: office#9601";
  const hidden = {
    // the first rounds: a comment, and an element that collapses
    "comment, multi-line": `Carried.\n\n<!--\n${line}\n-->`,
    "comment, one line": `Carried.\n\n<!-- ${line} -->`,
    "comment, unclosed": `Carried.\n\n<!-- notes for the reviewer\n\n${line}`,
    "details, no blank line": `<details><summary>Notes</summary>\n${line}\n</details>`,
    "details, blank lines": `<details>\n<summary>Notes</summary>\n\n${line}\n\n</details>`,
    "details, unclosed": `Carried.\n\n<details>\n\n${line}`,
    "details, one line": `<details><summary>Notes</summary>${line}</details>`,
    // the review at f9adbdf9, F1
    "a self-closed details": `<details/>\n\n${line}`,
    "a /> inside an attribute": `<details title="/>">\n\n${line}`,
    "an escaped backtick": `\\\`<details>\`\n\n${line}`,
    "an autolink taking the backtick": `<http://a\`b> <details> \` >\n\n${line}`,
    "a tag taking the backtick": `<a title="\`"/> <details> \`/>\n\n${line}`,
    "an hr's block, then a span": `<hr>\n\`<details>\`\n\n${line}`,
    "a br's block, then a span": `<br>\n\`<details>\`\n\n${line}`,
    "a close tag's block, then a span": `</div>\n\`<details>\`\n\n${line}`,
    "an hr's block, then a fence": `<hr>\n\`\`\`\n<details>\n\`\`\`\n\n${line}`,
    "a self-closed tag's block, then a fence": `<widget/>\n\`\`\`\n<details>\n\`\`\`\n\n${line}`,
    details: `<details>\n\n${line}`,
    "details, split": `<details\n>\n\n${line}\n\n</details>`,
    // an HTML parser ends a comment at <!-->, <!---> and --!>, and a fence in a list ends with the list
    "a comment closed early by <!-->": `<!--> <details> -->\n\n${line}`,
    "a comment closed early by <!--->": `<!---> <details> -->\n\n${line}`,
    "a comment closed early by --!>": `<!-- a --!> <details> -->\n\n${line}`,
    "a comment closed early, a tag on its own line": `<!-->\n\n<details>\n\n-->\n\n${line}`,
    "a comment opened in a fence a list ended": `- a\n\n  \`\`\`\n<!--\n  \`\`\`\n\n${line}`,
    "a tag in a fence a list ended": `- a\n\n  \`\`\`\n<details>\n  \`\`\`\n\n${line}`,
    "a close tag holding the line in an attribute": `</div x="\n\n${line}\n\n">`,
    "a tag on a comment's closing line": `<!--\n--> <details>\n\n${line}`,
    "a tag after a closed comment": `<!-- x --> <details>\n\n${line}`,
    "processing instruction": `<?\n${line}\n?>`,
    cdata: `<![CDATA[\n${line}\n]]>`,
    "processing instruction, blank lines": `<?\n\n${line}\n\n?>`,
    "cdata, blank lines": `<![CDATA[\n\n${line}\n\n]]>`,
    "close tag in a code span": `<details>\n\n\`\` \`</details>\` \`\`\n\n${line}`,
    "close tag in a fence": `<details>\n\n\`\`\`\n</details>\n\`\`\`\n\n${line}`,
    "close tag, indented as code": `<details>\n\n    </details>\n\n${line}`,
    "start tag past a run with no partner": `\`<details>\`\`\n\n${line}`,
    "start tag past a span over lines": `x \`y\nz\` <details> \`w\`\n\n${line}`,
    "start tag past a line that is no fence": `\`\`\` a\`b\n<details>\n\`\`\`\nx\n\`\`\`\n\`\`\` i\n\`\`\`\n\n${line}`,
    // a title or a label running on from the text above
    "reference title": `[notes]: https://example.com "notes\n${line}\n"`,
    "reference title, label over lines": `[no\ntes]: https://example.com "notes\n${line}\n"`,
    "reference title, in a list": `- [notes]: https://example.com "notes\n${line}\n"`,
    "a link title": `see [a](/u "b\n${line}\n")`,
    "an image alt": `![a\n${line}\n](x.png)`,
    // the review at d4f8eb75, F1: a comment opened in a quote or a list ends with it, and the --> outside is only text
    "a comment opened in a quote": `> <!-- a\n\n-->\n\n${line}`,
    "a comment opened in a list": `- <!-- a\n\n-->\n\n${line}`,
    "a comment opened in a numbered list": `1. <!-- a\n\n-->\n\n${line}`,
    "a comment opened in a list in a quote": `> - <!-- a\n\n-->\n\n${line}`,
    "a comment opened in a list's second block": `- a\n\n  <!-- b\n\n-->\n\n${line}`,
    "a comment opened in a quote, closed mid-line": `> <!-- a\n\nb --> c\n\n${line}`,
    "a comment opened in a quote, closed on the next line": `> <!-- a\n-->\n\n${line}`,
    // the same review, F2: a line of Unicode space isn't blank on the page
    "a title over a line of nbsp": `[a]: /u "\n \n${line}\n"`,
    "a title over a line of u3000": `[a]: /u "\n　\n${line}\n"`,
    "a title over a line of ufeff": `[a]: /u "\n﻿\n${line}\n"`,
    "a title over a line of u2003": `[a]: /u "\n \n${line}\n"`,
    "a title over a line of form feed": `[a]: /u "\n\f\n${line}\n"`,
    "a title over a line of vertical tab": `[a]: /u "\n\v\n${line}\n"`,
    "a link title over a line of nbsp": `[a](/u "\n \n${line}\n")`,
    "an image alt over a line of nbsp": `![a\n \n${line}\n](x.png)`,
    "a footnote over a line of nbsp": `[^1]: x\n \n${line}`,
    "a label over a line of nbsp": `[\n \n${line}\n]: /u`,
    // and F3: a bare CR ends a line on the page
    "a bare cr, then a mermaid fence": `a\r\`\`\`mermaid\n\n${line}\n\n\`\`\``,
    "a bare cr, then a math fence": `a\r\`\`\`math\n\n${line}\n\n\`\`\``,
  };
  const lower = {
    plain: `Carried from the harbor's fix.\n\n${line}`,
    "running on from prose": `Carried.\n${line}`,
    "a closed template comment": `<!-- Describe what this PR changes. -->\n\n${line}`,
    "a comment over lines": `<!--\nA note for the author.\n-->\n\n${line}`,
    "a closed comment holding a tag": `<!-- <details> -->\n\n${line}`,
    "closed details": `<details><summary>Notes</summary>\n\nThe long notes.\n\n</details>\n\n${line}`,
    "a code span holding a tag": `Use \`<details>\` for notes.\n\n${line}`,
    "a code span naming the form": `The line is \`carries: <repo>#<n>\`, so:\n\n${line}`,
    "a closed fence with no tag": `\`\`\`\nplain text\n\`\`\`\n\n${line}`,
    "a closed fence holding a tag": `\`\`\`\n<details>\n\`\`\`\n\n${line}`,
    "a < that starts nothing": `a < b\n\n${line}`,
    "an autolink": `<https://example.com>\n\n${line}`,
    "a void tag": `First.<br>\n\n${line}`,
    "a self-closed tag": `<widget/>\n\n${line}`,
    "a stray close tag": `</details>\n\n${line}`,
    "a generic": `Map<string, number> holds it.\n\n${line}`,
    "a comparison with no space": `Refuses when count<limit, as before.\n\n${line}`,
    "a reference definition": `[x]: https://example.com\n\n${line}`,
    "a span over lines closed above": `a \`b\nc\` d\n\n${line}`,
    "a declaration span": `<!x\n${line}\n>`,
    script: `<script>\n${line}\n</script>`,
    style: `Carried.\n\n<style>\n\n${line}\n`,
    "in a fence, an info string closing nothing": `\`\`\`\n\`\`\`js\n${line}\n\`\`\``,
    "in a fence in a list, out of step": `- a\n  \`\`\`\nb\n\n\`\`\`\n\n${line}\n\n\`\`\``,
    "above a setext line": `Carried.\n\n${line}\n---`,
  };
  const verdicts = {}, firsts = {}, links = {};
  let n = 12000;
  for (const [name, body] of Object.entries({ ...hidden, ...lower })) {
    const carrier = carrierOf(++n, 9601, { body });
    links[name] = carrier.link;
    verdicts[name] = await fixedVerdict(carrier.link);
    firsts[name] = await fixedVerdict(carrierOf(++n, 9601, { body: `${line}\n\n${body}` }).link);
  }
  const names = Object.keys(links);
  assert.equal(names.length, Object.keys(hidden).length + Object.keys(lower).length, "no row shares a name");
  assert.deepEqual(verdicts, Object.fromEntries(names.map((name) => [name, `422 ${links[name]} was written by a founder's account, GitHub account wright-starforge (id 306351151), and a founder's work credits only wright or keemin`])),
    "a line below the first is plain text, so the old rule judges the carrier");
  assert.deepEqual(firsts, Object.fromEntries(names.map((name) => [name, "ok ada"])), "nothing below a first line takes its credit away");
});

test("18 · a credit refused because there's no declaration says a carry is declared on the body's first line, whoever's carrier it is; and an honest PR that uses the word is plain text: it refuses nobody, whatever stands above it", async () => {
  const body = "Carried.\n\ncarries: office#9501";
  adaFix(9501);
  const hints = {};
  for (const [who, n] of [["wright", 9502], ["rivetApp", 9503], ["finn", 9504]]) {
    const { link } = carryPull(who, { n, body });
    setup();
    await toBriefed();
    await assert.rejects(advanceAtTown({ post: ID, ...FIX({ credit: "ada", link }) }, WRIGHT, at17), (e) => { hints[who] = e.code === 422 && /first line/.test(e.hint); return true; });
  }
  assert.deepEqual(hints, { wright: true, rivetApp: true, finn: true }, "LAW (Wright, 2026-11-06): the reason says a carry is declared on the body's first line");
  // an honest resident's own fix, using the word: each credits her, as it would with no such line
  const honest = {
    "below a void tag": "First.<br>\n\nThis carries: the fix for #4441",
    "below an element": "<details>log</details>\n\nThis carries: the fix for #4441",
    "a comment": "<!-- note: carries: see #12 -->",
    "the first line, no declaration": "Carries: nothing of note",
    "a line of the form, lower": "The fix.\n\ncarries: office#9501",
  };
  const verdicts = {};
  let n = 9510;
  for (const [name, text] of Object.entries(honest)) verdicts[name] = await fixedVerdict(carryPull("ada", { n: ++n, body: text }).link);
  assert.deepEqual(verdicts, Object.fromEntries(Object.keys(honest).map((name) => [name, "ok ada"])));
});

test("18 · (a text pin, labelled: it reads the doc, not behaviour) the contract's carried-fix bullet says the declaration is the body's first line, that a first line not of the form declares nothing, and that a line below is plain text", () => {
  const doc = readFileSync(new URL("../docs/posts-contract.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const [bullet] = doc.split("\n").filter((l) => l.startsWith("  - **A carried fix credits the carried PR's author"));
  assert.match(bullet, /\bfirst line\b/);
  assert.match(bullet, /\bfirst line that isn't the form, whole\b/, "or a reader expects a 422 for a malformed line, from \"Everything else refuses\"");
  assert.match(bullet, /\bplain text\b/);
  assert.doesNotMatch(bullet, /line of its own|could start markup/, "the old scan's words are gone");
});

test("18 · the carried author is judged as any author: another household's account, an unbound one and a founder's each refuse, naming the carried PR and its carrier, and write nothing", async () => {
  const cases = { finn: ["finn", 9141, 9142], drifter: ["drifter", 9143, 9144], keemin: ["keemin", 9145, 9146] };
  const verdicts = {}, links = {};
  for (const [name, [who, c, k]] of Object.entries(cases)) {
    const carried = carryPull(who, { n: c, merged: false });
    const carrier = carrierOf(k, c);
    links[name] = `${carried.link} (carried by ${carrier.link})`;
    verdicts[name] = await fixedVerdict(carrier.link, name === "keemin" ? { credit: "mari" } : {});
  }
  assert.deepEqual(verdicts, {
    finn: `422 ${links.finn} was written by GitHub account finn-gh (id 1002), of solo:finn, and ada stands in hh:the-harbor`,
    drifter: `422 ${links.drifter} was written by GitHub account drifter (id 1003), which is bound to no household here`,
    keemin: `422 ${links.keemin} was written by a founder's account, GitHub account keeminlee (id 67605380), and a founder's work credits only wright or keemin`,
  });
});

test("18 · the carrier must be merged: unmerged it waits at the stage guard, and a founder's force past the guard still never credits a carry", async () => {
  const carried = adaFix(9151);
  const open = carrierOf(9152, carried.n, { merged: false });
  assert.equal(await fixedVerdict(open.link), `409 fixed waits for the PR to merge: ${open.ref} is closed without merging`);
  assert.equal(await fixedVerdict(open.link, { force: "the hotfix is live" }), `409 a carried credit waits for its carrier to merge: ${open.ref} is not merged`);
});

test("18 · the change must be the same, or it is refused naming the mismatch: a changed context line, a partial carry either way, a binary change, a rename, a mode change and an empty diff", async () => {
  const BINARY = ["diff --git a/img/door.png b/img/door.png", "index 4444444..5555555 100644", "Binary files a/img/door.png and b/img/door.png differ", ""].join("\n");
  const RENAME = ["diff --git a/src/greeting.mjs b/src/greet.mjs", "similarity index 100%", "rename from src/greeting.mjs", "rename to src/greet.mjs", ""].join("\n");
  const MODE = ["diff --git a/src/greeting.mjs b/src/greeting.mjs", "old mode 100644", "new mode 100755", ""].join("\n");
  const TWO = { files: 2, add: 2, del: 1 };
  // [the carried PR's diff and counts, the carrier's]
  const cases = {
    context: [[greeting("a b"), ONE], [greeting("a b", { fn: "export function welcome() {" }), ONE]],
    "carrier brings more": [[greeting("a b"), ONE], [greeting("a b") + FAREWELL, TWO]],
    "carrier carries part": [[greeting("a b") + FAREWELL, TWO], [greeting("a b"), ONE]],
    binary: [[greeting("a b"), ONE], [BINARY, { files: 1, add: 0, del: 0 }]],
    rename: [[RENAME, { files: 1, add: 0, del: 0 }], [greeting("a b"), ONE]],
    mode: [[greeting("a b"), ONE], [MODE, { files: 1, add: 0, del: 0 }]],
    empty: [[greeting("a b"), ONE], ["", { files: 0, add: 0, del: 0 }]],
  };
  const verdicts = {}, refs = {};
  let n = 9160;
  for (const [name, [[dd, dc], [rd, rc]]] of Object.entries(cases)) {
    const carried = adaFix(++n, { diff: dd, counts: dc });
    const carrier = carrierOf(++n, carried.n, { diff: rd, counts: rc });
    refs[name] = [carrier.ref, carried.ref];
    verdicts[name] = await fixedVerdict(carrier.link);
  }
  const notSame = (name) => {
    const [c, d] = refs[name];
    return `422 ${c} and ${d} are not the same patch (their patch-ids differ): a rebase that touched the hunks, a partial carry, or another change`;
  };
  assert.deepEqual(verdicts, {
    context: notSame("context"),
    "carrier brings more": notSame("carrier brings more"),
    "carrier carries part": notSame("carrier carries part"),
    binary: `422 ${refs.binary[0]}'s diff holds a binary change (img/door.png), which the office does not compare, so the carry can't be checked`,
    rename: `422 ${refs.rename[1]}'s diff holds a rename or copy (src/greeting.mjs), which the office does not compare, so the carry can't be checked`,
    mode: `422 ${refs.mode[0]}'s diff holds a mode change (src/greeting.mjs), which the office does not compare, so the carry can't be checked`,
    empty: `422 ${refs.empty[0]}'s diff changes nothing, so there is no patch to carry`,
  });
});

test("18 · no pass on doubt: a carried PR GitHub doesn't have, one with no commits to diff, a diff GitHub won't serve, a diff that is not the PR's own count and a hunk cut short each refuse and write nothing", async () => {
  const verdicts = {};
  // the carried PR is not on GitHub
  verdicts.missing = await fixedVerdict(carrierOf(9181, 9180).link);
  // the carried PR answers without its head commit
  const headless = adaFix(9182);
  const path = `/repos/postmark-town/postmark-office/pulls/${headless.n}`;
  GITHUB.set(path, { status: 200, body: { ...GITHUB.get(path).body, head: null } });
  verdicts.headless = await fixedVerdict(carrierOf(9183, headless.n).link);
  // GitHub errs serving the carrier's diff
  const down = carrierOf(9185, adaFix(9184).n);
  GITHUB.set(`/repos/postmark-town/postmark-office/compare/${shaFor("base", 9185)}...${shaFor("head", 9185)}`, { status: 500, body: { message: "boom" } });
  verdicts.down = await fixedVerdict(down.link);
  // the carrier's diff is one file where GitHub counts two: cut short, or against another base
  verdicts.short = await fixedVerdict(carrierOf(9187, adaFix(9186).n, { counts: { files: 2, add: 2, del: 1 } }).link);
  // a hunk whose header promises three lines on each side and holds two (the counts still agree)
  const cut = greeting("a b").replace("   return text;\n", "");
  verdicts.cut = await fixedVerdict(carrierOf(9189, adaFix(9188).n, { diff: cut }).link);
  assert.deepEqual(verdicts, {
    missing: `422 postmark-office#9180, which postmark-office#9181 declares it carries, is not on GitHub`,
    headless: `503 GitHub could not show postmark-office#9182's commits, so the office cannot prove postmark-office#9183 carries postmark-office#9182`,
    down: `503 GitHub could not serve postmark-office#9185's diff (too large, unreadable or GitHub down), so the office cannot prove postmark-office#9185 carries postmark-office#9184`,
    short: `422 postmark-office#9187's diff (1 file, +1 −1) is not the pull request's own (2 files, +2 −1): cut short, or against another base, so the carry can't be checked`,
    cut: `422 postmark-office#9189's diff has a hunk shorter than its header in src/greeting.mjs: cut short, so the carry can't be checked`,
  });
});

test("18 · only fixed reads a carry: a PR linked at diagnosed is judged by its own author, whatever its body declares; and a recredit of fixed may link a carrier, under the same proof", async () => {
  setup();
  await postAtTown(BUG, ERRANT, at17);
  await skipThrough(ID, "reproduced");
  // finn's PR, declaring it carries ada's: at diagnosed the carry is not read, so ada is refused and finn passes
  adaFix(9191);
  const finnPr = carryPull("finn", { n: 9192, body: "carries: office#9191" });
  await refusedWith(advanceAtTown({ post: ID, to: "diagnosed", credit: "ada", link: finnPr.link }, WRIGHT, at17), 422,
    new RegExp(`^${esc(finnPr.link)} was written by GitHub account finn-gh \\(id 1002\\), of solo:finn, and ada stands in hh:the-harbor`));
  assert.equal((await advanceAtTown({ post: ID, to: "diagnosed", credit: "finn", link: finnPr.link }, WRIGHT, at17)).credit, "finn");

  // fixed credited to finn by finn's own PR, then re-credited to ada by a carrier of her fix
  setup();
  await toBriefed();
  await advanceAtTown({ post: ID, ...FIX({ link: pull("finn", { n: 9193 }) }) }, WRIGHT, at17);
  const carried = adaFix(9194);
  const recredit = (link) => advanceAtTown({ post: ID, to: "fixed", recredit: true, credit: "ada", link, note: "the fix was the harbor's, carried onto a hotfix" }, WRIGHT, at17);
  await refusedWith(recredit(carrierOf(9195, carried.n, { diff: greeting("ab") }).link), 422, /change different bytes in src\/greeting\.mjs/);
  const ok = await recredit(carrierOf(9196, carried.n).link);
  assert.deepEqual([ok.recredit, ok.was, ok.credit], [true, "finn", "ada"]);
  assert.match(ok.receipt, /; postmark-office#9196 carries postmark-office#9194, so ada's credit was judged against its author, GitHub account harbor-human \(id 1001\), on the same patch-id and the same changed bytes\. /);
});

// ── 19 · POS-912, Wright's 20:38:59Z word: the location limit is NAMED, beside the body-mutability one ──────────────────────────
//
// LAW (Wright, settled 2026-11-05 20:38:59Z): "Yes, keep whole patch-id, context included ... a carry whose context drifted beyond
// whitespace refuses, fails closed, and a founder handles it by hand." And: "Two identical edits in two identical windows of one file
// share a patch-id and changed bytes, because hunk coordinates aren't compared. With whole patch-id, that needs the context to match
// too, so it only happens with truly duplicated code ... Name it in the ladder's docs and the advance answer as an explicit limit,
// beside the body-mutability one from 17:51Z, so Darko sees both at his money look."
//
// WORDS ONLY: nothing here changes what credits. The surfaces that carry the words are read where a caller reads them: the advance
// answer's receipt and the recredit's (through the real door), the fixed stage's own help (the refusal that teaches what earns it),
// and the contract's carried-fix bullet (a TEXT PIN, labelled: it reads a doc, not behaviour). Each clause is its own regex,
// independent of any sentence, and each surface's verdict is compared as one map, so a red names the missing clause. The question is
// not called open and the meaning is not called proved: the words state a limit, nothing more.
const LOCATION_CLAUSES = {
  repeatedWindows: /\brepeated\b[^.;]*\bwindows?\b/i,                              // identical changes in identical repeated windows of one file
  differentLocations: /\bdifferent (?:locations|places)\b/i,                        // ... can match at different locations
  coordinatesNotCompared: /\bcoordinates\b[^.;]*\bnot compared\b|\bnot compared\b[^.;]*\bcoordinates\b/i, // because hunk coordinates are not compared
  contextKept: /\bcontext\b[^.;]*\bpatch-id\b|\bpatch-id\b[^.;]*\bcontext\b/i,       // whole patch-id, context included, stays
};
const BY_HAND_CLAUSE = { founderByHand: /\bfounder\b[^.;]*\bby hand\b/i };          // a refused carry is handled by a founder by hand
const MUTABILITY_CLAUSE = { bodyEditedAfter: /\b(?:edited|changed) afterwards?\b/i }; // the body's declaration can be edited afterwards (17:51Z, kept)
const allTrue = (clauses) => Object.fromEntries(Object.keys(clauses).map((k) => [k, true]));
const verdictOfText = (text, clauses) => Object.fromEntries(Object.entries(clauses).map(([k, re]) => [k, re.test(String(text))]));
const NOT_CLAIMED = /\b(?:proves?|proved|guarantees?|verifies|verified) (?:the |that the )?(?:location|locations)\b/i;

test("19 · the advance answer for a carried fix names the location limit beside the body-mutability one, and the carry still credits the same way", async () => {
  const { pen, posts } = setup();
  await toBriefed();
  // the limit as it happens: the carried PR edits the window at line 1, the carrier makes the byte-identical edit in another window of the file
  const carried = adaFix(9201, { diff: greeting("a b", { at: 1 }) });
  const carrier = carrierOf(9202, carried.n, { diff: greeting("a b", { at: 40, index: "6666666..2222222" }) });
  const ok = await advanceAtTown({ post: ID, ...FIX({ credit: "ada", link: carrier.link }) }, WRIGHT, at17);
  // nothing that credits moved: the stage, the credit, the link, the stamps, and the act's keys
  assert.deepEqual([ok.stage, ok.credit, ok.link, ok.stamps], ["fixed", "ada", carrier.link, 25]);
  assert.deepEqual(Object.keys(JSON.parse(pen.rows().at(-1).payload)).sort(), ["credit", "fields", "from", "hand", "post", "to"]);
  assert.equal(posts.get(ID).fields.links.fixed, carrier.link);
  // the kept teaching: whose work, and on what comparison
  assert.match(ok.receipt, new RegExp(`${esc(carrier.ref)} carries ${esc(carried.ref)}, so ada's credit was judged against its author, GitHub account harbor-human \\(id 1001\\), on the same patch-id and the same changed bytes`));
  const want = { ...LOCATION_CLAUSES, ...BY_HAND_CLAUSE, ...MUTABILITY_CLAUSE };
  assert.deepEqual(verdictOfText(ok.receipt, want), allTrue(want),
    `LAW (POS-912, 20:38Z): the location limit is named in the advance answer, beside the body-mutability one — the receipt was: ${ok.receipt}`);
  assert.doesNotMatch(ok.receipt, NOT_CLAIMED, "and the words claim no proof of location");
});

test("19 · the recredit's answer names the same two limits", async () => {
  setup();
  await toBriefed();
  await advanceAtTown({ post: ID, ...FIX({ link: pull("finn", { n: 9203 }) }) }, WRIGHT, at17);
  const carried = adaFix(9204, { diff: greeting("a b", { at: 1 }) });
  const carrier = carrierOf(9205, carried.n, { diff: greeting("a b", { at: 40, index: "6666666..2222222" }) });
  const ok = await advanceAtTown({ post: ID, to: "fixed", recredit: true, credit: "ada", link: carrier.link, note: "the fix was the harbor's, carried onto a hotfix" }, WRIGHT, at17);
  assert.deepEqual([ok.recredit, ok.was, ok.credit], [true, "finn", "ada"]);
  assert.match(ok.receipt, /on the same patch-id and the same changed bytes\. /, "the kept teaching, and the receipt's next sentence");
  const want = { ...LOCATION_CLAUSES, ...BY_HAND_CLAUSE, ...MUTABILITY_CLAUSE };
  assert.deepEqual(verdictOfText(ok.receipt, want), allTrue(want),
    `LAW (POS-912, 20:38Z): the recredit answer names the two limits too — the receipt was: ${ok.receipt}`);
  assert.match(ok.receipt, /The reviewed stage pass reads the town's ledger/, "and the sentence after it is kept");
});

test("19 · the fixed stage's own help (the refusal that teaches what earns it) does not promise more than the comparison proves: it names the location limit", async () => {
  setup();
  await toBriefed();
  let said = "";
  await assert.rejects(advanceAtTown({ post: ID, ...FIX({ credit: "ada" }) }, WRIGHT, at17), (e) => { said = `${e.defect} ${e.hint}`; return e.code === 422; });
  assert.match(said, /^fixed needs a link to the work that earned it fixed is earned by the fix: link its pull request/, "the kept opening of the help");
  assert.deepEqual(verdictOfText(said, LOCATION_CLAUSES), allTrue(LOCATION_CLAUSES),
    `LAW (POS-912, 20:38Z): EARNED_BY.fixed must not promise more than the comparison proves — the help was: ${said}`);
  assert.doesNotMatch(said, NOT_CLAIMED);
});

test("19 · (a text pin, labelled: it reads the doc, not behaviour) the contract's carried-fix bullet names the location limit beside the body-mutability one", () => {
  const doc = readFileSync(new URL("../docs/posts-contract.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const bullets = doc.split("\n").filter((l) => l.startsWith("  - **A carried fix credits the carried PR's author"));
  assert.equal(bullets.length, 1, "the contract has exactly one carried-fix bullet");
  const want = { ...LOCATION_CLAUSES, ...BY_HAND_CLAUSE, ...MUTABILITY_CLAUSE };
  assert.deepEqual(verdictOfText(bullets[0], want), allTrue(want),
    `LAW (POS-912, 20:38Z): the ladder's docs name the location limit beside the body-mutability one`);
  assert.doesNotMatch(bullets[0], NOT_CLAIMED);
});

// ── 20: Starforge's own Apps earn wright fixed, and by a comment diagnosed or briefed ──────────────────────────────
// LAW (POS-892, Wright 2026-11-05 15:41:22Z): "trusted Starforge Apps, identified by App ID (never a matching
// login), may earn wright `fixed` only, never `diagnosed`, `briefed` or any resident's credit." WIDENED (POS-867;
// Darko 2026-11-07 12:12 EST, "One app rule, widened"; Wright 2026-11-07 17:16:15Z): all four Apps, by id and
// login, crediting wright only, "and widened so an app's comment can earn diagnosed and briefed as well as an
// app's PR earning fixed". Rivet's and Bevel's Apps are no longer founder accounts (POS-931/b's rows came out).
const { judgeEarnedCredit } = await import("../src/bug-credit.mjs");
const { HOUSE_APPS, FOUNDER_ACCOUNTS } = await import("../src/bugs.mjs");
const APP_REFUSES_CREDIT = (link, who, id) => `422 ${link} was written by one of Starforge's own Apps, GitHub account ${who} (id ${id}), and an App's work credits only wright`;
// the accounts that must not pass for one of the Apps (Facet's five since POS-1233)
const FORGED_APPS = ["appLoginOnly", "appIdOnly", "appIdNotBotId", "trueyApp",
  "facetLoginOnly", "facetIdOnly", "facetAppIdNotBotId", "facetLookalike", "facetCrossed"];

test("20 · (the falsifier) a merged PR by each lead's App earns wright fixed, paid as a founder's own fix; the act is the ordinary one, and shipped proves its merge", async () => {
  for (const app of ["rivetApp", "bevelApp", "jettoApp", "artiApp", "facetApp"]) {
    const { pen, posts } = setup();
    await toBriefed();
    const link = pull(app);
    const ok = await advanceAtTown({ post: ID, ...FIX({ credit: "wright", link }) }, WRIGHT, at17);
    assert.deepEqual([ok.stage, ok.credit, ok.stamps, ok.link], ["fixed", "wright", 25, link], `LAW (POS-892): ${app}'s merged PR earns wright fixed`);
    assert.equal(posts.get(ID).fields.links.fixed, link);
    assert.deepEqual(Object.keys(JSON.parse(pen.rows().at(-1).payload)).sort(), ["credit", "fields", "from", "hand", "post", "to"]);
    assert.equal((await advanceAtTown({ post: ID, to: "shipped", link: tagFor(link) }, WRIGHT, at17)).stage, "shipped");
  }
  // the town's repo too: limen's post, town#4294, by Rivet's App, was this refusal (POS-867)
  assert.equal(await fixedVerdict(pull("rivetApp", { repo: "postmark" }), { credit: "wright" }), "ok wright");
});

test("20 · (the control) a resident's PR is unchanged: it credits its own household, and still never earns wright; an App's PR is still held to the merge", async () => {
  const harbor = pull("ada");
  assert.equal(await fixedVerdict(harbor), "ok ada");
  assert.equal(await fixedVerdict(harbor, { credit: "wright" }),
    `422 only a founder's account or one of Starforge's own Apps earns wright fixed, and ${harbor} was written by GitHub account harbor-human (id 1001)`);
  assert.equal(await fixedVerdict(harbor, { credit: "keemin" }),
    `422 only a founder's account earns keemin a stage, and ${harbor} was written by GitHub account harbor-human (id 1001)`);
  const open = pull("rivetApp", { n: 9701, state: "open" });
  assert.equal(await fixedVerdict(open, { credit: "wright" }), "409 fixed waits for the PR to merge: postmark-office#9701 is open");
});

test("20 · an App's work earns only wright: at fixed, keemin and any resident refuse, even a resident whose handle is pinned to the App's bot user", async () => {
  // Facet's App too (POS-1233: "credit wright only"), and a credit named for Facet is no exception
  for (const app of ["rivetApp", "facetApp"]) {
    const link = pull(app);
    const { login, id } = GH_ACCOUNT[app];
    const credits = ["keemin", "ada", "finn"];
    const verdicts = {};
    for (const credit of credits) verdicts[credit] = await fixedVerdict(link, { credit });
    assert.deepEqual(verdicts, Object.fromEntries(credits.map((c) => [c, APP_REFUSES_CREDIT(link, login, id)])), app);
    // the binding never reaches the judge's household road: pinned or not, an App credits no resident
    const pinned = { registry: {}, pins: { ada: { id } } };
    // and a credit in the App's own name (judged pure: the fixture town has no such resident) refuses on the same rule
    for (const credit of ["ada", app === "facetApp" ? "facet" : "rivet"])
      assert.throws(() => judgeEarnedCredit({ to: "fixed", credit, link: "L" }, { gh: { id, login, pull: true } }, pinned),
        (e) => e.code === 422 && e.defect === `L was written by one of Starforge's own Apps, GitHub account ${login} (id ${id}), and an App's work credits only wright`, `${app} ${credit}`);
  }
});

test("20 · (the widened falsifier, POS-867 17:16Z) each App's issue comment earns wright diagnosed, and then briefed: the ordinary act, the comment its link", async () => {
  for (const app of ["rivetApp", "bevelApp", "jettoApp", "artiApp", "facetApp"]) {
    const t = await kinoBug();
    const cause = comment(app);
    const d = await adv({ to: "diagnosed", credit: "wright", link: cause });
    assert.deepEqual([d.stage, d.credit, d.link], ["diagnosed", "wright", cause], `LAW (POS-867, 17:16Z): ${app}'s comment earns wright diagnosed`);
    assert.deepEqual(JSON.parse(t.pen.rows().at(-1).payload).credit, "wright");
    const brief = comment(app);
    const b = await adv({ to: "briefed", grade: "light", credit: "wright", link: brief });
    assert.deepEqual([b.stage, b.credit, b.link], ["briefed", "wright", brief], `LAW (POS-867, 17:16Z): ${app}'s comment earns wright briefed`);
  }
});

test("20 · an App's comment credits wright only: keemin, the bug's own resident and a resident pinned to the App's bot user each refuse, at diagnosed and at briefed, and write nothing", async () => {
  const t = await kinoBug();
  for (const credit of ["keemin", "kinofire", "ada"]) {
    const link = comment("bevelApp");
    await refusedNothing(t, adv({ to: "diagnosed", credit, link }), 422,
      new RegExp(`^${esc(link)} was written by one of Starforge's own Apps, GitHub account bevel-starforge\\[bot\\] \\(id 341174930\\), and an App's work credits only wright `));
  }
  const pinned = { registry: {}, pins: { ada: { id: 341174930 } } };
  assert.throws(() => judgeEarnedCredit({ to: "briefed", credit: "ada", link: "L", earned: { kind: "comment" } }, { gh: { id: 341174930, login: "bevel-starforge[bot]", pull: false } }, pinned),
    (e) => e.code === 422 && e.defect === "L was written by one of Starforge's own Apps, GitHub account bevel-starforge[bot] (id 341174930), and an App's work credits only wright");
  await adv({ to: "diagnosed", credit: "wright", link: comment("bevelApp") });
  await refusedNothing(t, adv({ to: "briefed", grade: "light", credit: "keemin", link: comment("bevelApp") }), 422, /and an App's work credits only wright /);
});

test("20 · only an App's comment is widened: its issue, and its PR (by the pulls or the issues API), still never earn diagnosed or briefed, for anyone; a founder's comment still does", async () => {
  const notThis = (link) => new RegExp(`^${esc(link)} was written by one of Starforge's own Apps, GitHub account rivet-starforge\\[bot\\] \\(id 340608403\\), and an App's pull request earns only fixed, and its issue comment only diagnosed or briefed `);
  const t = await kinoBug();
  for (const link of [issue("rivetApp"), issue("rivetApp", { pr: true }), pull("rivetApp")])
    for (const credit of ["wright", "kinofire"])
      await refusedNothing(t, adv({ to: "diagnosed", credit, link }), 422, notThis(link));
  assert.equal((await adv({ to: "diagnosed", credit: "wright", link: comment("wright") })).credit, "wright", "the control: the same stage, a founder's comment");
  for (const link of [issue("rivetApp"), pull("rivetApp")])
    await refusedNothing(t, adv({ to: "briefed", grade: "light", credit: "wright", link }), 422, notThis(link));
  // judged pure: a comment is the link's kind, never a PR; and fixed takes the App's PR, never a comment's author
  const rivet = (pull) => ({ gh: { id: 340608403, login: "rivet-starforge[bot]", pull } });
  const judged = (to, kind, pull) => {
    try { judgeEarnedCredit({ to, credit: "wright", link: "L", earned: { kind } }, rivet(pull), { registry: {}, pins: {} }); return "ok"; }
    catch (e) { return e.code; }
  };
  assert.deepEqual([judged("diagnosed", "comment", false), judged("briefed", "comment", false), judged("diagnosed", "comment", true),
    judged("diagnosed", "issue", false), judged("briefed", "pull", true), judged("diagnosed", undefined, false), judged("fixed", "pull", true), judged("fixed", "comment", false)],
  ["ok", "ok", 422, 422, 422, 422, "ok", 422]);
});

test("20 · identity at diagnosed and briefed is the bot user's id AND its login too: a matching login, a matching id, an App ID as an account id and Truey's App each comment as anyone else, for wright or keemin", async () => {
  for (const to of ["diagnosed", "briefed"]) {
    const t = await kinoBug(to === "briefed" ? "diagnosed" : "reproduced");
    const at = to === "briefed" ? { grade: "light" } : {};
    for (const who of FORGED_APPS) {
      const { id, login } = GH_ACCOUNT[who];
      const by = `GitHub account ${esc(login).replace(/[[\]]/g, "\\$&")} \\(id ${id}\\)`;
      const link = comment(who);
      await refusedNothing(t, adv({ to, ...at, credit: "wright", link }), 422,
        new RegExp(`^only a founder's account or one of Starforge's own Apps earns wright ${to}, and ${esc(link)} was written by ${by}`));
      await refusedNothing(t, adv({ to, ...at, credit: "keemin", link: comment(who) }), 422,
        new RegExp(`^only a founder's account earns keemin a stage, and .* was written by ${by}`));
    }
  }
});

test("20 · no App is a founder account: the founders are the two people, so an App's id never reaches the founders' road (POS-931/b's two rows came out, POS-867)", () => {
  assert.deepEqual(FOUNDER_ACCOUNTS, { 306351151: "wright-starforge", 67605380: "keeminlee" });
  for (const a of HOUSE_APPS) assert.equal(Object.hasOwn(FOUNDER_ACCOUNTS, String(a.bot_id)), false, `${a.slug}'s bot user is a founder account`);
  // the id alone, with any other login, is nobody's founder work: keemin and wright both refuse, at every stage
  const idOnly = { gh: { id: 340608403, login: "not-rivet", pull: true } };
  for (const to of ["diagnosed", "briefed", "fixed"])
    for (const credit of ["wright", "keemin"])
      assert.throws(() => judgeEarnedCredit({ to, credit, link: "L", earned: { kind: "pull" } }, idOnly, { registry: {}, pins: {} }),
        (e) => e.code === 422 && /^only a founder's account /.test(e.defect), `${to} ${credit}`);
});

test("20 · identity is the bot user's id AND its login: a matching login, a matching id, an App ID standing as an account id, and Truey's App each refuse as anyone else's work", async () => {
  const forged = {};
  for (const who of FORGED_APPS) {
    const link = pull(who);
    const { id, login } = GH_ACCOUNT[who];
    forged[who] = (await fixedVerdict(link, { credit: "wright" })).replace(link, "<link>");
    assert.equal(forged[who], `422 only a founder's account or one of Starforge's own Apps earns wright fixed, and <link> was written by GitHub account ${login} (id ${id})`);
  }
  assert.equal(Object.keys(forged).length, FORGED_APPS.length);
  assert.equal(await fixedVerdict(pull("rivetApp"), { credit: "wright" }), "ok wright", "the control: the real App, the same door");
  assert.equal(await fixedVerdict(pull("facetApp"), { credit: "wright" }), "ok wright", "the control: Facet's real App, the same door (POS-1233)");
});

test("20 · the table is the leads' five Apps (Facet's since POS-1233): no sixth, no Truey, each App ID beside its own bot user, and neither number standing for the other", () => {
  assert.deepEqual(HOUSE_APPS.map((a) => [a.slug, a.app_id, a.bot_id]), [
    ["rivet-starforge", 5263298, 340608403],
    ["bevel-starforge", 5279270, 341174930],
    ["jetto-starforge", 5325007, 342797059],
    ["arti-starforge", 5573296, 351277522],
    ["facet-starforge", 5749264, 356377803],
  ]);
  for (const a of HOUSE_APPS) assert.notEqual(a.app_id, a.bot_id);
});

test("20 · a recredit of fixed by an App's PR may name wright, under the same judge, and may not name a resident", async () => {
  const { posts } = setup();
  await toBriefed();
  await advanceAtTown({ post: ID, ...FIX({ credit: "finn", link: pull("finn") }) }, WRIGHT, at17);
  const app = pull("bevelApp");
  await assert.rejects(advanceAtTown({ post: ID, to: "fixed", recredit: true, credit: "ada", link: app, note: "the wrong hand" }, WRIGHT, at17),
    (e) => e.code === 422 && /and an App's work credits only wright$/.test(e.defect));
  const ok = await advanceAtTown({ post: ID, to: "fixed", recredit: true, credit: "wright", link: app, note: "our own build" }, WRIGHT, at17);
  assert.deepEqual([ok.recredit, ok.was, ok.credit], [true, "finn", "wright"]);
  assert.equal(posts.get(ID).state, "fixed");
});

test("20 · with a carry: an App's merged carrier credits the resident it carries, and an App's carried PR earns wright and no resident", async () => {
  const body = (n) => `carries: office#${n}\n\nCarried.`;
  const carrierDiff = greeting("a b", { at: 7, index: "6666666..2222222" });
  const adas = adaFix(9711);
  const appCarrier = carryPull("rivetApp", { n: 9712, body: body(adas.n), diff: carrierDiff });
  assert.equal(await fixedVerdict(appCarrier.link), "ok ada", "the carried PR's author is judged, not the App that carried it");
  assert.equal(await fixedVerdict(appCarrier.link, { credit: "wright" }),
    `422 only a founder's account or one of Starforge's own Apps earns wright fixed, and ${adas.link} (carried by ${appCarrier.link}) was written by GitHub account harbor-human (id 1001)`);

  const appFix = carryPull("rivetApp", { n: 9713, merged: false });
  const founderCarrier = carrierOf(9714, appFix.n);
  assert.equal(await fixedVerdict(founderCarrier.link, { credit: "wright" }), "ok wright");
  assert.equal(await fixedVerdict(founderCarrier.link),
    APP_REFUSES_CREDIT(`${appFix.link} (carried by ${founderCarrier.link})`, "rivet-starforge[bot]", 340608403));
});

test("20 · (the live record: skipped unless POSTMARK_OFFICE_LIVE_GITHUB is set; it reads api.github.com, so no suite depends on it) GitHub still binds each App ID to its slug and each bot user to its login", { skip: !process.env.POSTMARK_OFFICE_LIVE_GITHUB }, async () => {
  const read = async (path) => (await fetch(`https://api.github.com${path}`, { headers: { accept: "application/vnd.github+json", "user-agent": "postmark-office" } })).json();
  for (const a of HOUSE_APPS) {
    const app = await read(`/apps/${a.slug}`);
    assert.deepEqual([app.id, app.slug, app.owner?.login], [a.app_id, a.slug, "keeminlee"]);
    const bot = await read(`/users/${a.slug}%5Bbot%5D`);
    assert.deepEqual([bot.id, bot.login, bot.type], [a.bot_id, `${a.slug}[bot]`, "Bot"]);
  }
});

// ── 18 · a stage skipped by mistake, credited; the leads' apps (POS-931) ──
// (POS-931's 18, beside POS-912's 18 above: both landed as 18, and other files cite this one as § 18)
//
// RULED, Darko 2026-11-06 21:32 EST, in the picker: /a "Extend the door", /b
// "Add their apps"; /b is now the one App rule (group 20; POS-867, Wright 2026-11-07 17:16:15Z). Wright skipped Moose's diagnosed though Moose had named the
// cause, and the door could not undo a skip. Now a recredit credits a stage the
// record shows SKIPPED: the skip stays with its reason, the credit sits beside
// it, and the reviewed pass pays the stage's amount with nothing to burn
// (tools/bug-stage-plan.mjs; the town's --stage-recredit --skipped).

const SKIP_NOTE = "the cause was in the reporter's letter; the skip was a hand's mistake";
const rcSkipped = (fields, key = WRIGHT) => advanceAtTown({ post: KINO_BUG, recredit: true, note: SKIP_NOTE, ...fields }, key, { now: NOW, roll: ROLL });

test("18 · a skipped diagnosed, credited to the cause's author: its own act, 5 owed with nothing to burn; the skip stays on the history with the credit beside it; the Hall counts it once paid", async () => {
  const t = await kinoBug("diagnosed");   // confirmed; reproduced and diagnosed skipped
  resetChainMemo();
  t.ledger.lines = [];
  const before = JSON.stringify(t.posts.get(KINO_BUG));
  const r = await rcSkipped({ to: "diagnosed", credit: "kinofire", link: KINO_PLAN });
  assert.deepEqual([r.stage, r.recredit, r.skipped, r.was, r.credit, r.stamps, r.link], ["diagnosed", true, true, null, "kinofire", 5, KINO_PLAN]);
  assert.match(r.receipt, /^re-credited: kinofire\/false-sweep-warning's skipped diagnosed to kinofire by wright's hand; .*The skip and its reason stay on the bug's history, with this credit beside them\. .*it pays kinofire 5 stamps \(post:kinofire\/false-sweep-warning\/diagnosed-recredit\), with nothing to burn; this act moves no stamps/);
  const act = t.pen.rows().at(-1);
  assert.deepEqual([act.class, act.action, act.actor, act.object], ["bug", "recredit", "wright", KINO_BUG]);
  assert.deepEqual(JSON.parse(act.payload), { post: KINO_BUG, to: "diagnosed", was: null, credit: "kinofire", link: KINO_PLAN, note: SKIP_NOTE, paid: 5, hand: "wright", skipped: true });
  assert.equal(JSON.stringify(t.posts.get(KINO_BUG)), before, "a recredit moved the stage or changed the post's row");
  const out = await dryRun(t.pen);
  assert.equal(out.equal, true, out.drift.join("\n"));
  const diagnosed = async () => (await postsAtOffice({ class: "bug", post: KINO_BUG }, { now: NOW, roll: ROLL })).post.history
    .filter((h) => h.stage === "diagnosed").map(({ at, ...h }) => h);
  // before the pass: the skip stands with its reason and says where the credit went; the credit is not paid yet
  assert.deepEqual(await diagnosed(), [
    { ...SKIPPED("diagnosed"), recredited_to: "kinofire" },
    { stage: "diagnosed", state: "diagnosed", recredit: true, hand: "wright", credit: "kinofire", was: null, link: KINO_PLAN, note: SKIP_NOTE, stamps_paid: null },
  ]);
  // the pass has written its one line: the credit is paid, and the Hall counts it
  resetChainMemo();
  t.ledger.lines = [`- 2026-11-07 · MINT → kinofire · 5 · for: post:${KINO_BUG}/diagnosed-recredit · by: the-town`];
  assert.equal((await diagnosed())[1].stamps_paid, 5);
  const { catchers } = await postsAtOffice({ class: "bug" }, { now: NOW, roll: ROLL });
  assert.deepEqual(catchers.find((c) => c.handle === "kinofire"), { handle: "kinofire", stamps: 5, bugs: 1 });
});

// The stub pen runs no row locks, so a race at the door is shown as 14 § 3 shows it: the lock's place in
// the write. Money is once-only below it too: the pass plans one line per stage, and the town's verb and
// verifier refuse a second (tools/bug-stage-plan.test.mjs § 9; the town's stamp-recredit.test.mjs § 5).
test("18 · once per stage: the row lock comes before the acts read, and a second credit of the skipped stage is refused", async () => {
  const t = await kinoBug("diagnosed");
  const from = t.pen.asked().length;
  await rcSkipped({ to: "diagnosed", credit: "kinofire", link: KINO_PLAN });
  const asked = t.pen.asked().slice(from);
  const lock = asked.findIndex((q) => /^SELECT id FROM posts WHERE id = \$1 AND class = \$2 FOR UPDATE$/i.test(q));
  const actsRead = asked.findIndex((q, i) => i > lock && /FROM acts WHERE class = \$1 AND object = ANY\(\$2\)/i.test(q));
  const insert = asked.findIndex((q) => /^INSERT INTO acts/i.test(q));
  assert.ok(lock >= 0 && actsRead > lock && insert > actsRead, `the lock (${lock}) must come before the acts read (${actsRead}) and the insert (${insert})`);
  await refusedNothing(t, rcSkipped({ to: "diagnosed", credit: "wayward-archivist", link: KINO_PLAN }), 409, /'s diagnosed was already re-credited, to kinofire/);
});

test("18 · the hands and the evidence: the Bug Catcher's, a resident's and a stranger's hand are refused; a credit the linked work's author can't earn, a founder's PR, no link and no note are refused; each writes nothing", async () => {
  const t = await kinoBug("diagnosed");
  const ok = { to: "diagnosed", credit: "kinofire", link: KINO_PLAN };
  await refusedNothing(t, rcSkipped(ok, BUGCATCHER), 403, /^only wright and keemin re-credit a stage/);
  await refusedNothing(t, rcSkipped(ok, KINO), 403, /only the town's hands re-credit a bug's stage/);
  await refusedNothing(t, rcSkipped(ok, ERRANT), 403, /only the town's hands re-credit a bug's stage/);
  await refusedNothing(t, rcSkipped({ ...ok, credit: "finn" }), 422,
    /^letter "kinofire-2026-10-12-to-wright-the-sweep-plan" is from kinofire, of hh:house-of-many-doors, and finn stands in solo:finn/);
  await refusedNothing(t, rcSkipped({ ...ok, link: comment("errant") }), 422, /of hh:the-harbor, and kinofire stands in hh:house-of-many-doors/);
  await refusedNothing(t, rcSkipped({ ...ok, link: pull("wright") }), 422, /is a founder's pull request \(GitHub account wright-starforge \(id 306351151\)\), and a founder's pull request never earns diagnosed/);
  await refusedNothing(t, rcSkipped({ ...ok, link: undefined }), 422, /^diagnosed needs a link to the work that earned it/);
  await refusedNothing(t, rcSkipped({ ...ok, note: "  " }), 422, /^a recredit says why/);
});

test("18 · what a skipped stage needs: briefed names its grade (light 10, heavy 5), diagnosed takes none; a skipped fixed is refused and says why; a chain showing the stage paid is refused", async () => {
  const t = await kinoBug("briefed");   // reproduced, diagnosed and briefed skipped
  const brief = { to: "briefed", credit: "kinofire", link: KINO_PLAN };
  await refusedNothing(t, rcSkipped(brief), 422, /^briefed on "kinofire\/false-sweep-warning" was skipped, so its recredit names the grade/);
  await refusedNothing(t, rcSkipped({ ...brief, grade: "medium" }), 422, /^grade is light or heavy/);
  await refusedNothing(t, rcSkipped({ to: "diagnosed", credit: "kinofire", link: KINO_PLAN, grade: "light" }), 422, /^grade is a skipped briefed's/);
  const b = await rcSkipped({ ...brief, grade: "heavy" });
  assert.deepEqual([b.stage, b.skipped, b.stamps, b.grade], ["briefed", true, 5, "heavy"]);
  assert.deepEqual(JSON.parse(t.pen.rows().at(-1).payload), { post: KINO_BUG, to: "briefed", was: null, credit: "kinofire", link: KINO_PLAN, note: SKIP_NOTE, paid: 5, hand: "wright", skipped: true, grade: "heavy" });
  assert.equal((await rcSkipped({ to: "diagnosed", credit: "kinofire", link: KINO_PLAN })).stamps, 5, "each skipped stage is its own, once");

  const f = await kinoBug("fixed");
  await refusedNothing(f, rcSkipped({ to: "fixed", credit: "kinofire", link: pull("kinofire") }), 422,
    /^fixed on "kinofire\/false-sweep-warning" was skipped, and a skipped fixed is not re-credited only a skipped diagnosed or briefed is: fixed carries the size, the critter its fixer names on the post, and the merge guard/);

  const c = await kinoBug("diagnosed");
  resetChainMemo();
  c.ledger.lines = [stageLine("ada", 5, KINO_BUG, "diagnosed")];
  await refusedNothing(c, rcSkipped({ to: "diagnosed", credit: "kinofire", link: KINO_PLAN }), 409,
    /'s diagnosed is recorded skipped, and the chain shows it paid 5 a person reads both before anything is paid/);
});

test("18 · no evidenced skip, no credit: a stage with neither an advance nor a skip on the record (a gap from before every rung was recorded) is refused", async () => {
  const { pen, posts } = setup();
  await postAtTown(BUG, ERRANT, { now: NOW, roll: ROLL });
  const brief = comment("finn");
  const legacy = { post: ID, from: "reported", to: "briefed", credit: "finn", fields: { grade: "light", links: { briefed: brief } }, hand: "wright" };
  const act = pen.seedAct({ class: "bug", action: "advance", actor: "wright", object: ID, payload: JSON.stringify(legacy), at: new Date(NOW).toISOString() });
  posts.set(ID, { ...posts.get(ID), state: "briefed", fields: { links: { briefed: brief } }, last_act: act });
  const n = pen.rows().length;
  await refusedWith(advanceAtTown({ post: ID, to: "diagnosed", recredit: true, credit: "finn", link: comment("finn"), note: SKIP_NOTE }, WRIGHT, { now: NOW, roll: ROLL }), 409,
    /^"errant\/the-door-sticks" never passed diagnosed diagnosed has neither an advance nor a skip on the record/);
  assert.equal(pen.rows().length, n, "a refused credit wrote an act");
});

test("18 · (POS-931/b, now the one App rule: POS-867) the leads' apps: their merged PR earns fixed for wright, never keemin or a resident's credit, and their PR never earns diagnosed or briefed for anyone", async () => {
  const fix = { to: "fixed", size: "S", critter: "Sweepling" };
  for (const app of ["rivetApp", "bevelApp"]) {
    const who = `GitHub account ${GH_ACCOUNT[app].login.replace(/[[\]]/g, "\\$&")} \\(id ${GH_ACCOUNT[app].id}\\)`;
    const t = await kinoBug("briefed");
    for (const credit of ["kinofire", "keemin"])
      await refusedNothing(t, adv({ ...fix, credit, link: pull(app) }), 422,
        new RegExp(`was written by one of Starforge's own Apps, ${who}, and an App's work credits only wright`));
    assert.equal((await adv({ ...fix, credit: "wright", link: pull(app) })).credit, "wright", `${app}'s merged PR earns fixed for wright`);

    const d = await kinoBug("reproduced");
    for (const credit of ["wright", "kinofire"])
      await refusedNothing(d, adv({ to: "diagnosed", credit, link: pull(app) }), 422,
        new RegExp(`was written by one of Starforge's own Apps, ${who}, and an App's pull request earns only fixed`));
    const b = await kinoBug("diagnosed");
    await refusedNothing(b, adv({ to: "briefed", grade: "light", credit: "wright", link: pull(app) }), 422,
      new RegExp(`was written by one of Starforge's own Apps, ${who}, and an App's pull request earns only fixed`));
  }
  // nothing else moved: a resident's account still earns wright nothing
  const t = await kinoBug("briefed");
  await refusedNothing(t, adv({ ...fix, credit: "wright", link: pull("kinofire") }), 422, /^only a founder's account or one of Starforge's own Apps earns wright fixed/);
});
