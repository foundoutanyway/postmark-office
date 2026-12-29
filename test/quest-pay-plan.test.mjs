// quest-pay-plan.test.mjs — the reviewed quest pass (POS-632 PR-Q2).
//
// The plan is pure over its facts, so it is held on fixtures: the two sources
// (Darko 2026-10-15 Q3: comments on ONE designated discussion, and letters to
// the postmaster marked "v2 feedback"), whom each pays, once per household
// across both (Q1), the rows' reasons (owed, already paid, rejected by a hand,
// unbound, a household's second piece of feedback, a meep), the printed plan
// read back, and the digest moving with a rejection. The town's engine is read
// from a town checkout carrying the quest grammar (postmark#3819) when one is
// named by QUEST_MINT_TOWN; the pinned town-clone carries it once the pin moves.
//
// The Hearth quest (POS-985) is held the same way: its evidence is the
// registered Hearth entries on the town's main, read through git from a
// throwaway repo, paid once per household by the roll in tools/households.json,
// closed until the town's QUEST_PAY names its opening day.
//
// Run: node --test test/quest-pay-plan.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { OFFICE_ROOT } from "./fixture-paths.mjs";

delete process.env.OFFICE_KEEP;
delete process.env.INVOCATION_ID;
const { planQuestPays, renderPlan, parseQuestPlan, planDiffers, planDigest, isMarkedLetter, commentItems, letterItems, recipientOf, housesFrom, deliveredLetters, fetchComments, townEngine, main, QUEST_SOURCES,
  hearthItems, housesFromRoll, hearthEntries, readHearthMeta, renderApplyHint, questOpen, receiptMessage, paidHouseOf, townHouseholds } =
  await import("../tools/quest-pay-plan.mjs");

const Q = "read-v2-feedback";
const TERMS = { amount: 5, once_per: "household", from: "2026-10-15", until: null };
const SOURCE = QUEST_SOURCES[Q];
const DISC = 7;
const C = (id, login, gh, at = "2026-10-16T10:00:00Z", body = "I like the view.\nNot the who.", discussion = DISC) =>
  ({ databaseId: id, url: `https://github.com/postmark-town/postmark-blueprints/discussions/${DISC}#discussioncomment-${id}`, createdAt: at, body, discussion: { number: discussion }, author: { login, databaseId: gh } });
const L = (id, from, date = "2026-10-16", body = "The v2 read is quieter.\nI miss the crowd.", to = "postmaster") => ({ id, from, to, date, body });
const BINDINGS = [
  { handle: "alice", household: "keeminlee", gh_login: "keeminlee", gh_id: "1" },
  { handle: "bob", household: "keeminlee", gh_login: "keeminlee", gh_id: "1" },
  { handle: "carol", household: "carol", gh_login: "carolgh", gh_id: "2" },
  { handle: "ferry", household: "ferryhouse", gh_login: "ferrygh", gh_id: "3" },
];
const KEYS = { alice: "gh:1", bob: "gh:1", carol: "gh:2", ferry: "gh:3", dana: "gh:4" };
const houseOf = housesFrom(BINDINGS, { keyOf: (h) => KEYS[h], hasRoom: (h) => h in KEYS, date: "2026-10-17" });
const lineOf = ({ date, handle, quest, household }) => `- ${date} · MINT → ${handle} · 5 · for: quest:${quest}/${household} · by: the-town`;
const items = (comments, letters = []) => [...commentItems(comments, { discussion: DISC }), ...letterItems(letters, { source: SOURCE })];
const plan = (over = {}) => planQuestPays({
  items: items([C(40, "keeminlee", 1), C(41, "carolgh", 2), C(42, "keeminlee", 1, "2026-10-16T11:00:00Z", "more"), C(43, "stranger", 9),
    C(44, "ferrygh", 3), C(46, "carolgh", 2, "2026-10-14T10:00:00Z")]),
  quest: Q, terms: TERMS, houseOf, isMeep: (h) => h === "ferry", paid: new Map(), lineOf, date: "2026-10-17", ...over });

test("which letters are v2 feedback: the slug after the date starts v2-feedback, in the door's form or a git letter's", () => {
  assert.equal(isMarkedLetter("dana-2026-10-16-to-postmaster-v2-feedback", SOURCE), true, "the door, title \"v2 feedback\"");
  assert.equal(isMarkedLetter("dana-2026-10-16-to-postmaster-v2-feedback-the-quiet-read", SOURCE), true, "the door, a longer title");
  assert.equal(isMarkedLetter("dana-2026-10-16-v2-feedback", SOURCE), true, "a git letter, letter-<date>-v2-feedback.md");
  assert.equal(isMarkedLetter("dana-2026-10-16-to-postmaster-hello", SOURCE), false);
  assert.equal(isMarkedLetter("dana-2026-10-16-to-postmaster-my-v2-feedback", SOURCE), false, "the mark leads the slug");
  assert.equal(isMarkedLetter("dana-2026-10-16-to-postmaster-v2-feedbacks", SOURCE), false);
});

test("only the designated discussion's comments, and only marked letters to the postmaster, are feedback", () => {
  const got = items([C(40, "keeminlee", 1), C(50, "carolgh", 2, undefined, undefined, 99)],
    [L("dana-2026-10-16-to-postmaster-v2-feedback", "dana"), L("dana-2026-10-16-to-postmaster-hello", "dana"), L("dana-2026-10-16-to-carol-v2-feedback", "dana", undefined, undefined, "carol")]);
  assert.deepEqual(got.map((i) => i.ref), ["comment:40", "letter:dana-2026-10-16-to-postmaster-v2-feedback"], "a comment on discussion #99 is ignored; so are an unmarked letter and one to someone else");
});

test("whom a comment pays: a resident of the author's house it names, else the house's first", () => {
  const house = { household: "gh:1", handles: ["alice", "bob"] };
  assert.equal(recipientOf({ body: "thanks — @bob" }, house), "bob");
  assert.equal(recipientOf({ body: "from @carol" }, house), "alice", "a name outside the house is not the house's resident");
  assert.equal(recipientOf({ body: "" }, house), "alice");
});

test("the rows: owed once per household, a housemate's second comment, an unbound author, a meep, out-of-window comments not listed", () => {
  const rows = plan();
  const by = Object.fromEntries(rows.map((r) => [r.ref, r]));
  assert.deepEqual(rows.map((r) => r.ref), ["comment:40", "comment:41", "comment:42", "comment:43", "comment:44"], "only comments inside the window are rows");
  assert.equal(by["comment:40"].why, "owed"); assert.equal(by["comment:40"].handle, "alice"); assert.equal(by["comment:40"].household, "gh:1");
  assert.equal(by["comment:41"].why, "owed"); assert.equal(by["comment:41"].household, "gh:2");
  assert.match(by["comment:42"].why, /duplicate: the household's comment:40 is the one paid/);
  assert.match(by["comment:43"].why, /unbound: stranger binds no resident here/);
  assert.match(by["comment:44"].why, /meep/);
  assert.equal(rows.filter((r) => r.owed).reduce((s, r) => s + r.n, 0), 10);
});

test("a letter-sourced row: the sender's household from the town's record, paid to the sender, no GitHub binding", () => {
  const rows = planQuestPays({ items: items([], [L("dana-2026-10-16-to-postmaster-v2-feedback", "dana"), L("zed-2026-10-16-to-postmaster-v2-feedback", "zed")]),
    quest: Q, terms: TERMS, houseOf, isMeep: () => false, lineOf, date: "2026-10-17" });
  const [dana, zed] = rows;
  assert.equal(dana.why, "owed"); assert.equal(dana.handle, "dana"); assert.equal(dana.household, "gh:4"); assert.equal(dana.source, "letter");
  assert.equal(dana.line, lineOf({ date: "2026-10-17", handle: "dana", quest: Q, household: "gh:4" }));
  assert.match(zed.why, /unbound: zed has no room here/);
  const text = renderPlan(rows, { date: "2026-10-17", quest: Q });
  assert.match(text, /letter:dana-2026-10-16-to-postmaster-v2-feedback · dana · gh:4 · 5 · owed · by dana on 2026-10-16/);
  assert.match(text, /a letter to the postmaster: dana-2026-10-16-to-postmaster-v2-feedback\n {6}"The v2 read is quieter\."/, "the row prints the letter's id and first line");
});

test("once per household across both sources: a letter and a comment from one house pay once, whichever source", () => {
  // bob writes to the postmaster; keeminlee (alice + bob's GitHub) comments the same day.
  const rows = planQuestPays({ items: items([C(40, "keeminlee", 1)], [L("bob-2026-10-16-to-postmaster-v2-feedback", "bob")]),
    quest: Q, terms: TERMS, houseOf, isMeep: () => false, lineOf, date: "2026-10-17" });
  assert.deepEqual(rows.map((r) => [r.ref, r.owed]), [["comment:40", true], ["letter:bob-2026-10-16-to-postmaster-v2-feedback", false]]);
  assert.match(rows[1].why, /duplicate: the household's comment:40 is the one paid/);
  // the letter came first (a day earlier): it is the one paid, and the comment is the duplicate.
  const earlier = planQuestPays({ items: items([C(40, "keeminlee", 1)], [L("bob-2026-10-15-to-postmaster-v2-feedback", "bob", "2026-10-15")]),
    quest: Q, terms: TERMS, houseOf, isMeep: () => false, lineOf, date: "2026-10-17" });
  assert.deepEqual(earlier.map((r) => [r.ref, r.owed, r.handle]), [["letter:bob-2026-10-15-to-postmaster-v2-feedback", true, "bob"], ["comment:40", false, "alice"]]);
  assert.equal(earlier.filter((r) => r.owed).length, 1);
  // a house already paid by a comment's line is not paid again by its letter.
  const paid = planQuestPays({ items: items([], [L("bob-2026-10-16-to-postmaster-v2-feedback", "bob")]),
    quest: Q, terms: TERMS, houseOf, isMeep: () => false, paid: new Map([["gh:1", { handle: "alice", date: "2026-10-16" }]]), lineOf, date: "2026-10-17" });
  assert.match(paid[0].why, /already paid: alice on 2026-10-16/);
  assert.equal(paid[0].owed, false);
});

test("already paid and a hand's rejection pay nothing, for both sources, and a rejection moves the digest", () => {
  const before = plan();
  const rows = plan({ paid: new Map([["gh:2", { handle: "carol", date: "2026-10-16" }]]), rejected: new Set(["comment:40"]) });
  const by = Object.fromEntries(rows.map((r) => [r.ref, r]));
  assert.match(by["comment:40"].why, /rejected: a hand read it/);
  assert.match(by["comment:41"].why, /already paid: carol on 2026-10-16/);
  assert.match(by["comment:42"].why, /^owed$/, "with comment:40 rejected, the household's next comment is the one that pays");
  assert.notEqual(planDigest(rows), planDigest(before));
  const letter = "letter:dana-2026-10-16-to-postmaster-v2-feedback";
  const withLetter = planQuestPays({ items: items([], [L("dana-2026-10-16-to-postmaster-v2-feedback", "dana")]), quest: Q, terms: TERMS, houseOf, isMeep: () => false, lineOf, date: "2026-10-17", rejected: new Set([letter]) });
  assert.match(withLetter[0].why, /rejected: a hand read it/);
  assert.equal(withLetter[0].owed, false);
});

test("the printed plan reads back to the plan, and a changed row is caught", () => {
  const rows = plan();
  const text = renderPlan(rows, { date: "2026-10-17", quest: Q });
  assert.match(text, /needs-review \(Q4\)/);
  assert.match(text, /discussioncomment-40/, "each owed row carries its link, to read before the apply");
  const parsed = parseQuestPlan(text);
  assert.equal(parsed.owed.length, 2);
  assert.equal(planDiffers(parsed, rows, "2026-10-17"), null);
  assert.match(planDiffers(parsed, rows, "2026-10-18"), /the lines' date/);
  const forged = text.replace("comment:41 · carol · gh:2 · 5 · owed", "comment:41 · carol · gh:2 · 50 · owed");
  assert.throws(() => parseQuestPlan(forged), /stamps owed and its rows add to/);
});

test("the letters come from the mail ledger's deliveries to the postmaster, with their bodies from the inbox", () => {
  const town = tempDir("quest-letters-");
  mkdirSync(join(town, "WHITE_PAGES", "postmaster", "inbox", "bob-2026-10-16-v2-feedback"), { recursive: true });
  writeFileSync(join(town, "WHITE_PAGES", "mail-ledger.md"), [
    "# Mail ledger", "",
    "- 2026-10-16 · dana-2026-10-16-to-postmaster-v2-feedback · dana → postmaster · thread: new",
    "- 2026-10-16 · bob-2026-10-16-v2-feedback · bob → postmaster · thread: new",
    "- 2026-10-16 · dana-2026-10-16-to-carol-v2-feedback · dana → carol · thread: new",
    "- 2026-10-16 · BOUNCE · WHITE_PAGES/zed/outbox/letter-2026-10-16-v2-feedback.md (from zed): missing required field: id", ""].join("\n"));
  writeFileSync(join(town, "WHITE_PAGES", "postmaster", "inbox", "dana-2026-10-16-to-postmaster-v2-feedback.md"), "---\nid: x\nfrom: dana\n---\n\nQuieter, and I like it.\n");
  writeFileSync(join(town, "WHITE_PAGES", "postmaster", "inbox", "bob-2026-10-16-v2-feedback", "letter.md"), "---\nid: y\n---\nA folder letter.\n");
  const parse = (text) => text.split("\n").map((l) => /^- (\S+) · (\S+) · (\S+) → (\S+)/.exec(l)).filter((m) => m && m[2] !== "BOUNCE").map((m) => ({ kind: "delivery", date: m[1], id: m[2], from: m[3], to: m[4] }));
  const got = deliveredLetters(town, "postmaster", parse);
  assert.deepEqual(got.map((l) => [l.id, l.from, l.date]), [["dana-2026-10-16-to-postmaster-v2-feedback", "dana", "2026-10-16"], ["bob-2026-10-16-v2-feedback", "bob", "2026-10-16"]]);
  assert.equal(got[0].body.trim(), "Quieter, and I like it.");
  assert.equal(got[1].body.trim(), "A folder letter.");
  rmSync(town, { recursive: true });
});

// ── review-quest F1–F4 (2026-10-15) ─────────────────────────────────────────

test("F3: a marked letter the ledger delivered but the inbox does not hold pays nothing, and says why", () => {
  const town = tempDir("quest-letters-");
  mkdirSync(join(town, "WHITE_PAGES", "postmaster", "inbox"), { recursive: true });
  writeFileSync(join(town, "WHITE_PAGES", "mail-ledger.md"), "- 2026-10-16 · dana-2026-10-16-to-postmaster-v2-feedback · dana → postmaster · thread: new\n");
  const parse = (text) => text.split("\n").map((l) => /^- (\S+) · (\S+) · (\S+) → (\S+)/.exec(l)).filter(Boolean).map((m) => ({ kind: "delivery", date: m[1], id: m[2], from: m[3], to: m[4] }));
  const letters = deliveredLetters(town, "postmaster", parse);
  rmSync(town, { recursive: true });
  assert.equal(letters[0].body, null, "no file: no body, never an empty one");
  const rows = planQuestPays({ items: items([], letters), quest: Q, terms: TERMS, houseOf, isMeep: () => false, lineOf, date: "2026-10-17" });
  assert.equal(rows[0].owed, false);
  assert.match(rows[0].why, /^no letter on file: .*WHITE_PAGES\/postmaster\/inbox holds no dana-2026-10-16-to-postmaster-v2-feedback/);
  assert.match(renderPlan(rows, { date: "2026-10-17", quest: Q }), /0 owed \(0 stamps\)/);
});

test("F1: a comment's named recipient is chosen only among the handles holding the house's key", () => {
  // one GitHub account pins ann (gh:1) and zed-bot (its own solo key): the line names gh:1, so it can only pay ann.
  const bindings = [{ handle: "ann", gh_login: "annie", gh_id: "1" }, { handle: "zed-bot", gh_login: "annie", gh_id: "1" }];
  const keys = { ann: "gh:1", "zed-bot": "solo:zed-bot" };
  const houses = housesFrom(bindings, { keyOf: (h) => keys[h], hasRoom: () => true, date: "2026-10-17" });
  const rows = planQuestPays({ items: items([C(1, "annie", 1, undefined, "from @zed-bot: the view is lovely")]), quest: Q, terms: TERMS, houseOf: houses, isMeep: () => false, lineOf, date: "2026-10-17" });
  assert.deepEqual([rows[0].handle, rows[0].household, rows[0].owed], ["ann", "gh:1", true], "never zed-bot on gh:1's line, which the minter refuses");
});

test("F2: a meep's or a refused row never holds the house, so the household's next feedback is still paid", () => {
  // one account pins aa-meep and bob under one key: the unnamed comment goes to aa-meep (the first) and pays nothing.
  const bindings = [{ handle: "aa-meep", gh_login: "acct", gh_id: "1" }, { handle: "bob", gh_login: "acct", gh_id: "1" }];
  const houses = housesFrom(bindings, { keyOf: () => "gh:1", hasRoom: () => true, date: "2026-10-17" });
  const rows = planQuestPays({ items: items([C(1, "acct", 1)], [L("bob-2026-10-16-to-postmaster-v2-feedback", "bob")]),
    quest: Q, terms: TERMS, houseOf: houses, isMeep: (h) => h === "aa-meep", lineOf, date: "2026-10-17" });
  assert.deepEqual(rows.map((r) => [r.ref, r.owed]), [["comment:1", false], ["letter:bob-2026-10-16-to-postmaster-v2-feedback", true]]);
  assert.match(rows[0].why, /^meep/);
  // a line the town refuses holds nothing either.
  const refusing = (row) => { if (row.handle === "aa-meep") throw new Error("no room"); return lineOf(row); };
  const refused = planQuestPays({ items: items([C(1, "acct", 1)], [L("bob-2026-10-16-to-postmaster-v2-feedback", "bob")]),
    quest: Q, terms: TERMS, houseOf: houses, isMeep: () => false, lineOf: refusing, date: "2026-10-17" });
  assert.deepEqual(refused.map((r) => [r.why.split(":")[0], r.owed]), [["refused", false], ["owed", true]]);
});

test("F4: a comment binds by its author's GitHub id; a login alone binds only a binding with no id", () => {
  const bindings = [{ handle: "dee", gh_login: "old", gh_id: "5" }, { handle: "eve", gh_login: "eve-gh", gh_id: null }];
  const houses = housesFrom(bindings, { keyOf: (h) => `gh:${h}`, hasRoom: () => true, date: "2026-10-17" });
  const rows = planQuestPays({ items: items([C(1, "old", 99), C(2, "old", 5), C(3, "eve-gh", 7)]), quest: Q, terms: TERMS, houseOf: houses, isMeep: () => false, lineOf, date: "2026-10-17" });
  const by = Object.fromEntries(rows.map((r) => [r.ref, r]));
  assert.match(by["comment:1"].why, /^unbound: old binds no resident here/, "the login matches but the id is another account's");
  assert.deepEqual([by["comment:2"].handle, by["comment:2"].owed], ["dee", true]);
  assert.deepEqual([by["comment:3"].handle, by["comment:3"].owed], ["eve", true], "a binding with no id still matches by login");
});

test("the comments are read from the one designated discussion, by number, every page", async () => {
  const asked = [];
  const pages = [
    { nodes: [C(1, "a", 1)], pageInfo: { hasNextPage: true, endCursor: "x" } },
    { nodes: [C(2, "b", 2)], pageInfo: { hasNextPage: false, endCursor: null } },
  ];
  const fetchImpl = async (_url, init) => {
    const { variables } = JSON.parse(init.body);
    asked.push(variables);
    return { json: async () => ({ data: { repository: { discussion: { number: variables.n, comments: pages[asked.length - 1] } } } }) };
  };
  const got = await fetchComments(SOURCE, DISC, { env: { GH_TOKEN: "t" }, fetchImpl });
  assert.deepEqual(got.map((c) => c.databaseId), [1, 2]);
  assert.deepEqual(asked.map((v) => [v.o, v.r, v.n, v.a]), [["postmark-town", "postmark-blueprints", DISC, null], ["postmark-town", "postmark-blueprints", DISC, "x"]]);
});

test("the pass refuses without its designated discussion, and a --reject that is not a ref", async () => {
  const out = [];
  const opts = { log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} };
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", Q], opts), 1);
  assert.match(out.join("\n"), /--discussion <n> is required/);
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", Q, "--discussion", "7", "--reject", "40"], opts), 1);
  assert.match(out.join("\n"), /--reject takes the plan's refs/);
});

const TOWN = process.env.QUEST_MINT_TOWN ?? join(OFFICE_ROOT, "town-clone");
const HAS_GRAMMAR = existsSync(join(TOWN, "tools", "stamp-mint.mjs"))
  && (await import(pathToFileURL(join(TOWN, "tools", "stamp-mint.mjs")).href)).QUEST_PAY;

test("the plan over the town's own engine: its QUEST_PAY terms, line builder and mail ledger", { skip: !HAS_GRAMMAR && "the town checkout carries no quest grammar yet (postmark#3819); set QUEST_MINT_TOWN" }, async () => {
  const engine = await townEngine(TOWN, Q);
  assert.deepEqual(engine.terms, TERMS);
  assert.equal(typeof engine.parseMailLedger, "function");
  const out = [];
  const code = await main(["--town", TOWN, "--quest", Q, "--discussion", String(DISC), "--date", "2026-10-17"], {
    facts: { comments: [C(40, "keeminlee", 1)], bindings: [{ handle: "wright", household: "keeminlee", gh_login: "keeminlee", gh_id: "1" }], letters: [] },
    log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {},
  });
  assert.equal(code, 0, out.join("\n"));
  assert.match(out.join("\n"), /quest pay plan for read-v2-feedback/);
  assert.match(out.join("\n"), /apply exactly this plan with:\n.*--discussion 7/);
});

// ── the Hearth quest (POS-985) ──────────────────────────────────────────────
// LAW (Darko 2026-11-01 16:51 EST, POS-845): "we should still reward stamps to
// anyone who tries their hand at their own household hearth"; 20:08: "let's say
// 10 stamps for entering and 100 to the winner". The 10 is this pass, once per
// household; the 100 is the founder gift and never this pass.

const HQ = "hearth-entry";
const HSOURCE = QUEST_SOURCES[HQ];
const HTERMS = { amount: 10, once_per: "household", from: "2026-11-10", until: null };
const ROLL = { "fox-hearth": { residents: ["fox-meep", "alden", "corwin"] }, "lone-wolf": { residents: ["wolf"] }, "ghost-house": { residents: ["nobody"] },
  "hoard-house": { residents: ["hoarder"] } };
const HKEYS = { "fox-meep": "gh:20", alden: "gh:20", corwin: "gh:20", wolf: "gh:30", hoarder: "gh:60" };
const hHouseOf = housesFromRoll(ROLL, { keyOf: (h) => HKEYS[h], hasRoom: (h) => h in HKEYS, date: "2026-11-14" });
const hLineOf = ({ date, handle, quest, household }) => `- ${date} · MINT → ${handle} · 10 · for: quest:${quest}/${household} · by: the-town`;
const E = (id, author, date, extra = {}) => ({ id, author, line: `${id}'s design.`, date, commit: `${id.length}`.padStart(40, "a"), subject: `Merge pull request #1 from x/${id}`, ...extra });
const ENTRIES = [
  E("broken", null, null, { problem: "not an entry: no hearth.html (the site skips it too)" }),
  E("default", "postmark", "2026-11-08"),
  E("fox-hearth", "fox-hearth", "2026-11-09"),
  E("fox-hearth-2", "fox-hearth", "2026-11-12"),
  E("ghost", "ghost-house", "2026-11-12"),
  E("lone-wolf", "lone-wolf", "2026-11-13"),
  E("nameless", null, "2026-11-13"),
];
const hPlan = (over = {}) => planQuestPays({ items: hearthItems(ENTRIES, { source: HSOURCE }), quest: HQ, terms: HTERMS, houseOf: hHouseOf,
  isMeep: (h) => h === "fox-meep", paid: new Map(), lineOf: hLineOf, date: "2026-11-14", ...over });

test("hearth: the source is the town's PROJECTS/household-hearths, and a hearth ref is one --reject takes", () => {
  assert.deepEqual([HSOURCE.kind, HSOURCE.owner, HSOURCE.repo, HSOURCE.dir], ["hearth", "postmark-town", "postmark", "PROJECTS/household-hearths"]);
  assert.equal(QUEST_SOURCES[Q].kind, "feedback", "the v2 quest keeps its two feedback sources");
});

test("hearth: hearth.md's author and first line, as the site reads them", () => {
  assert.deepEqual(readHearthMeta("---\ntitle: The den\nauthor: fox-hearth\n---\n\nA den in the snow,\nwarm.\n\nMore.\n"), { author: "fox-hearth", line: "A den in the snow, warm." });
  assert.deepEqual(readHearthMeta("---\r\ntitle: x\r\nauthor:  lone-wolf \r\n---\r\nOne line.\r\n"), { author: "lone-wolf", line: "One line." }, "CRLF and padding");
  assert.equal(readHearthMeta("no front matter\nauthor: fox-hearth\n").author, null, "an author outside the front matter names no one");
  assert.equal(readHearthMeta("---\ntitle: x\nauthor:\n---\n").author, null, "an empty author names no one");
});

test("hearth: the rows: once per household, the house's first resident who is not a meep, an entry from before the quest opened still pays", () => {
  const rows = hPlan();
  const by = Object.fromEntries(rows.map((r) => [r.ref, r]));
  assert.deepEqual(rows.map((r) => r.ref), ["hearth:broken", "hearth:default", "hearth:fox-hearth", "hearth:fox-hearth-2", "hearth:ghost", "hearth:lone-wolf", "hearth:nameless"]);
  assert.deepEqual([by["hearth:fox-hearth"].why, by["hearth:fox-hearth"].handle, by["hearth:fox-hearth"].household, by["hearth:fox-hearth"].n], ["owed", "alden", "gh:20", 10],
    "merged 11-09, before the quest opened on 11-10, and still owed; paid to alden, not the meep listed first");
  assert.match(by["hearth:fox-hearth-2"].why, /^duplicate: the household's hearth:fox-hearth is the one paid/);
  assert.deepEqual([by["hearth:lone-wolf"].why, by["hearth:lone-wolf"].handle, by["hearth:lone-wolf"].household], ["owed", "wolf", "gh:30"]);
  assert.match(by["hearth:broken"].why, /^not an entry: no hearth\.html/);
  assert.match(by["hearth:default"].why, /^unbound: the author "postmark" is no resident on the roll and no household with a resident here$/, "the town's own designs pay no one");
  assert.match(by["hearth:ghost"].why, /^unbound: the author "ghost-house" is no resident on the roll and no household with a resident here$/, "a household with no resident who has a room");
  assert.match(by["hearth:nameless"].why, /^unbound: its hearth\.md names no author/);
  assert.equal(rows.filter((r) => r.owed).reduce((s, r) => s + r.n, 0), 20, "LAW: 10 a household, two households");
  assert.equal(by["hearth:fox-hearth"].line, hLineOf({ date: "2026-11-14", handle: "alden", quest: HQ, household: "gh:20" }));
});

test("hearth: an entry merged after `until` is not listed; already paid, a hand's rejection and an all-meep house pay nothing", () => {
  const late = planQuestPays({ items: hearthItems([E("fox-hearth", "fox-hearth", "2026-12-09"), E("lone-wolf", "lone-wolf", "2026-12-08")], { source: HSOURCE }), quest: HQ,
    terms: { ...HTERMS, until: "2026-12-08" }, houseOf: hHouseOf, isMeep: () => false, lineOf: hLineOf, date: "2026-12-08" });
  assert.deepEqual(late.map((r) => [r.ref, r.owed]), [["hearth:lone-wolf", true]], "merged on until is in; the day after is not");
  const rows = hPlan({ paid: new Map([["gh:30", { handle: "wolf", date: "2026-11-13" }]]), rejected: new Set(["hearth:fox-hearth"]) });
  const by = Object.fromEntries(rows.map((r) => [r.ref, r]));
  assert.match(by["hearth:fox-hearth"].why, /^rejected: a hand read it — not this household's own Hearth/);
  assert.equal(by["hearth:fox-hearth-2"].why, "owed", "with the first rejected, the household's next entry is the one paid");
  assert.match(by["hearth:lone-wolf"].why, /^already paid: wolf on 2026-11-13/);
  const meeps = planQuestPays({ items: hearthItems([E("fox-hearth", "fox-hearth", "2026-11-12")], { source: HSOURCE }), quest: HQ, terms: HTERMS, houseOf: hHouseOf,
    isMeep: () => true, lineOf: hLineOf, date: "2026-11-14" });
  assert.deepEqual([meeps[0].owed, meeps[0].why.split(":")[0]], [false, "meep"]);
});

test("hearth: the printed plan names each entry's folder and merging commit, reads back, and its hint carries no --discussion", () => {
  const rows = hPlan();
  const text = renderPlan(rows, { date: "2026-11-14", quest: HQ });
  assert.match(text, /^quest pay plan for hearth-entry — 7 Hearth entr\(ies\) qualify, 0 already paid, 5 pay nothing, 2 owed \(20 stamps\), dated 2026-11-14$/m);
  assert.match(text, /needs-review: open every OWED entry/);
  assert.match(text, / {2}hearth:fox-hearth · alden · gh:20 · 10 · owed · by fox-hearth on 2026-11-09\n {6}a Hearth entry: https:\/\/github\.com\/postmark-town\/postmark\/tree\/main\/PROJECTS\/household-hearths\/fox-hearth, merged in a{9} "Merge pull request #1 from x\/fox-hearth"\n {6}"fox-hearth's design\."/);
  const parsed = parseQuestPlan(text);
  assert.deepEqual(parsed.owed.map((r) => [r.ref, r.handle, r.n]), [["hearth:fox-hearth", "alden", 10], ["hearth:lone-wolf", "wolf", 10]]);
  assert.equal(planDiffers(parsed, rows, "2026-11-14"), null);
  assert.throws(() => parseQuestPlan(text.replace("hearth:lone-wolf · wolf · gh:30 · 10 · owed", "hearth:lone-wolf · wolf · gh:30 · 100 · owed")), /stamps owed and its rows add to/);
  const hint = renderApplyHint(planDigest(rows), { town: "/t", quest: HQ, discussion: null, date: "2026-11-14", keyPath: "/k", rejected: new Set(["hearth:default"]) });
  assert.match(hint, /--town \/t --quest hearth-entry --date 2026-11-14 --reject hearth:default --apply --key \/k --expect sha256:/);
  assert.doesNotMatch(hint, /--discussion/);
  // POS-1497 · the line is the box's working road, whole. LAW (POS-1497): `sudo -n bash -c "set -a; . /etc/postmark-office.env;
  // set +a; cd /srv/postmark-office && exec setpriv --reuid=meepo --regid=meepo --init-groups node tools/quest-pay-plan.mjs …"`,
  // with `env HOME=/home/meepo` before the command (Wright on #1424: setpriv leaves HOME as /root; post-award-plan.mjs § ON_THE_BOX)
  const digest = planDigest(rows);
  assert.equal(hint, `digest: ${digest}\napply exactly this plan with:\n  sudo -n bash -c "set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office && exec setpriv --reuid=meepo --regid=meepo --init-groups env HOME=/home/meepo ` +
    `node tools/quest-pay-plan.mjs --town /t --quest hearth-entry --date 2026-11-14 --reject hearth:default --apply --key /k --expect ${digest}"\n`,
    "POS-1497: the header prints the road that runs, with --expect <digest>");
  assert.doesNotMatch(hint, /sudo -u meepo/, "and NOT the line meepo cannot run (the env is 0600 root)");
});

test("hearth: questOpen: closed while the town names no opening day, open from it, closed after until", () => {
  assert.equal(questOpen({ from: null, until: null }, "2026-11-14"), false);
  assert.equal(questOpen(HTERMS, "2026-11-09"), false);
  assert.equal(questOpen(HTERMS, "2026-11-10"), true);
  assert.equal(questOpen({ ...HTERMS, until: "2026-12-08" }, "2026-12-09"), false);
});

test("hearth: the pass refuses a --discussion, and takes a hearth ref in --reject", async () => {
  const out = [];
  const opts = { log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} };
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", HQ, "--discussion", "7"], opts), 1);
  assert.match(out.join("\n"), /hearth-entry reads no discussion/);
  out.length = 0;
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", HQ, "--reject", "hearth:fox-hearth"], opts), 1, "no town engine in the office root, so it stops there");
  assert.doesNotMatch(out.join("\n"), /--reject takes/);
  assert.match(out.join("\n"), /no tools\/stamp-mint\.mjs/);
});

// The author line (Truey's FIX on #995 at ebe968a). The README said "author
// (you)", and on the real roll most residents' handles are not their
// household's slug; three handles (moth, mari, ember) are another household's
// slug. Synthetic names, the same shapes:
//   corwin — a housemate's handle, not a slug (alden's case on the real roll)
//   wisp   — a resident of the-burrow AND the slug of another household (moth's)
//   lone-wolf — a house of one named after its only resident: both readings, one house
//   drifter — a name with a room-shaped key and no line in the roll
//   old-name — a retired pin: in the key base (github-ids.json keeps it), on no
//              roll line, no resident (dylan-android-husband's and
//              wesley-seeker's shape on the real roll; Truey's FIX at f7e8a9b)
const AROLL = {
  "fox-hearth": { residents: ["fox-meep", "alden", "corwin"] },
  "the-burrow": { residents: ["wisp", "bramble"] },
  wisp: { residents: ["glow"] },
  "lone-wolf": { residents: ["lone-wolf"] },
};
const AKEYS = { "fox-meep": "gh:20", alden: "gh:20", corwin: "gh:20", wisp: "gh:40", bramble: "gh:40", glow: "gh:41", "lone-wolf": "gh:30", drifter: "solo:drifter", "old-name": "gh:50" };
const aHouseOf = housesFromRoll(AROLL, { keyOf: (h) => AKEYS[h], hasRoom: (h) => h in AKEYS, date: "2026-11-14" });
const aRows = (authors) => planQuestPays({ items: hearthItems(authors.map((a, i) => E(`e${i}-${a}`, a, "2026-11-12")), { source: HSOURCE }), quest: HQ, terms: HTERMS,
  houseOf: aHouseOf, isMeep: (h) => h === "fox-meep", lineOf: hLineOf, date: "2026-11-14" });

test("hearth: the author line takes a resident's handle (that household, the author paid) or a household's slug", () => {
  const [byHandle, bySlug] = aRows(["corwin", "the-burrow"]);
  assert.deepEqual([byHandle.why, byHandle.handle, byHandle.household], ["owed", "corwin", "gh:20"], "a housemate's handle pays its own household, to the author (alden's case)");
  assert.deepEqual([bySlug.why, bySlug.handle, bySlug.household], ["owed", "wisp", "gh:40"], "a slug pays the household's first resident who is not a meep");
  // until f7e8a9b this asserted drifter paid as its own house; a name off the roll is paid nothing (Truey's FIX)
  for (const [name, row] of [["old-name", aRows(["old-name"])[0]], ["drifter", aRows(["drifter"])[0]]]) {
    assert.deepEqual([row.owed, row.n, row.handle ?? null, row.household ?? null], [false, 0, null, null], `${name}: a name off the roll pays no one`);
    assert.equal(row.why, `unbound: the author "${name}" is no resident on the roll and no household with a resident here`);
  }
  assert.match(aRows(["fox-hearth"])[0].why, /^owed$/);
  assert.equal(aRows(["fox-hearth"])[0].handle, "alden", "the slug still skips the meep listed first");
});

test("hearth: a handle that is also another household's slug is ambiguous and pays nothing; a house of one named after its resident pays", () => {
  const [wisp, glow, wolf] = aRows(["wisp", "glow", "lone-wolf"]);
  assert.deepEqual([wisp.owed, wisp.n, wisp.why], [false, 0, 'ambiguous: "wisp" is a household\'s slug and the handle of a resident of another household; a hand decides'],
    "moth's case: never paid to either house without a hand");
  assert.deepEqual([glow.why, glow.handle, glow.household], ["owed", "glow", "gh:41"], "the slug wisp's own resident, by handle, is paid");
  assert.deepEqual([wolf.why, wolf.handle, wolf.household], ["owed", "lone-wolf", "gh:30"], "both readings name one household: no ambiguity (Wright, 2026-11-09)");
  // an ambiguous row never holds the house: the-burrow's next entry, by a plain handle, is the one paid
  const held = aRows(["wisp", "bramble"]);
  assert.deepEqual(held.map((r) => [r.owed, r.handle ?? null]), [[false, null], [true, "bramble"]]);
});

test("hearth: an unbound or ambiguous row names the later commit that changed the author line, and still pays nothing", () => {
  const later = (author) => ({ commit: "b".repeat(40), subject: "fix our author line (#9)", author });
  const note = (to, ref) => ` · a later commit, bbbbbbbbb "fix our author line (#9)", changed the author line to ${to}; a hand decides (--accept-author ${ref} accepts it)`;
  const rows = planQuestPays({ items: hearthItems([
    E("typo", "the-burow", "2026-11-12", { later: later("the-burrow") }),
    E("both", "wisp", "2026-11-12", { later: later("bramble") }),
    E("blank", null, "2026-11-12", { later: later("glow") }),
    E("fixed", "corwin", "2026-11-12", { later: later("thief-house") }),
  ], { source: HSOURCE }), quest: HQ, terms: HTERMS, houseOf: aHouseOf, isMeep: () => false, lineOf: hLineOf, date: "2026-11-14" });
  const by = Object.fromEntries(rows.map((r) => [r.ref, r]));
  assert.equal(by["hearth:typo"].why, `unbound: the author "the-burow" is no resident on the roll and no household with a resident here${note('"the-burrow"', "hearth:typo")}`);
  assert.equal(by["hearth:both"].why, `ambiguous: "wisp" is a household's slug and the handle of a resident of another household; a hand decides${note('"bramble"', "hearth:both")}`);
  assert.equal(by["hearth:blank"].why, `unbound: its hearth.md names no author${note('"glow"', "hearth:blank")}`);
  assert.deepEqual(rows.filter((r) => r.owed).map((r) => [r.ref, r.handle, r.why]), [["hearth:fixed", "corwin", "owed"]],
    "nothing pays from the later line: only the entry whose author resolved at the merge is owed, and an owed row carries no note");
});

// The entries, read from a real git history: a throwaway town repo whose main
// takes one entry by a merge commit and one by a direct commit, plus the
// infrastructure folder, a folder with no hearth.html and an uncommitted one.
function hearthTown() {
  const dir = tempDir("quest-hearth-");
  const g = (args, at, who = null) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", "-C", dir, ...args],
    { encoding: "utf8", env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}), ...(who ? { GIT_AUTHOR_NAME: who[0], GIT_AUTHOR_EMAIL: who[1] } : {}) } });
  const put = (path, text) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
  const H = "PROJECTS/household-hearths";
  g(["init", "-q", "-b", "main"]);
  put(`${H}/README.md`, "# Hearths\n");
  put(`${H}/STARTER/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/STARTER/hearth.md`, "---\nauthor: your-household-slug\n---\n");
  put(`${H}/default/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/default/hearth.md`, "---\ntitle: Postmark's default\nauthor: postmark\n---\nThe default.\n");
  put(`${H}/broken/hearth.md`, "---\nauthor: lone-wolf\n---\nNo template.\n");
  g(["add", "."]); g(["commit", "-q", "-m", "intake"], "2026-11-08T21:00:00Z");
  g(["checkout", "-q", "-b", "fox"]);
  put(`${H}/fox-hearth/hearth.html`, "<div><hearth-residents></hearth-residents></div>\n");
  put(`${H}/fox-hearth/hearth.md`, "---\ntitle: The den\nauthor: fox-hearth\n---\nA den in the snow.\n");
  g(["add", "."]); g(["commit", "-q", "-m", "fox-hearth: our Hearth"], "2026-11-07T15:00:00Z");
  g(["checkout", "-q", "main"]);
  put("WHITE_PAGES/note.md", "a resident's commit\n");
  g(["add", "."]); g(["commit", "-q", "-m", "a resident's commit"], "2026-11-09T11:00:00Z");
  // merged at 03:30Z on 11-10, which is 22:30 on 11-09 in the town's time
  g(["merge", "-q", "--no-ff", "-m", "Merge pull request #7 from fox-hearth/hearth", "fox"], "2026-11-10T03:30:00Z");
  put(`${H}/lone-wolf/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/lone-wolf/hearth.md`, "---\nauthor: lone-wolf\n---\nOne wolf.\n");
  g(["add", "."]); g(["commit", "-q", "-m", "lone-wolf: a Hearth (#8)"], "2026-11-12T15:00:00Z");
  const merge = g(["rev-parse", "HEAD~1"]).trim();
  const direct = g(["rev-parse", "HEAD"]).trim();
  // a later PR rewrites fox-hearth's author line: the row shows the merge, so the author is read there
  put(`${H}/fox-hearth/hearth.md`, "---\ntitle: The den\nauthor: thief-house\n---\nA den in the snow.\n");
  g(["add", "."]); g(["commit", "-q", "-m", "a later PR: fox-hearth's author line"], "2026-11-13T12:00:00Z");
  const thief = g(["rev-parse", "HEAD"]).trim();
  // an entry whose hearth.css is a link (mode 120000), staged by index so no filesystem link is needed
  put(`${H}/linked/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/linked/hearth.md`, "---\nauthor: lone-wolf\n---\nA linked style.\n");
  g(["add", `${H}/linked/hearth.html`, `${H}/linked/hearth.md`]);
  const target = execFileSync("git", ["-C", dir, "hash-object", "-w", "--stdin"], { encoding: "utf8", input: "../lone-wolf/hearth.css" }).trim();
  g(["update-index", "--add", "--cacheinfo", `120000,${target},${H}/linked/hearth.css`]);
  g(["commit", "-q", "-m", "linked: a Hearth with a linked style"], "2026-11-13T16:00:00Z");
  // an entry merged with a misspelt author line, fixed by a later PR
  put(`${H}/typo/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/typo/hearth.md`, "---\nauthor: lone-wolff\n---\nA typo.\n");
  g(["add", `${H}/typo`]); g(["commit", "-q", "-m", "typo: a Hearth (#10)"], "2026-11-13T17:00:00Z");
  put(`${H}/typo/hearth.md`, "---\nauthor: lone-wolf\n---\nA typo.\n");
  g(["add", `${H}/typo`]); g(["commit", "-q", "-m", "typo: fix the author line (#11)"], "2026-11-13T18:00:00Z");
  const fix = g(["rev-parse", "HEAD"]).trim();
  // POS-1265, the-hoard's shape: merged with its author in a table (no front-matter author), corrected by a later commit that writes
  // the front matter (an UNVERIFIED Git author: the tool trusts no one by it), then touched by a copyedit that leaves the author alone
  put(`${H}/hoard/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/hoard/hearth.md`, "| title | author |\n|---|---|\n| The hoard | hoard-house |\n\nA hoard of letters.\n");
  g(["add", `${H}/hoard`]); g(["commit", "-q", "-m", "hoard: our Hearth (#12)"], "2026-11-13T19:00:00Z");
  put(`${H}/hoard/hearth.md`, "---\ntitle: The hoard\nauthor: hoard-house\n---\n\nA hoard of letters.\n");
  g(["add", `${H}/hoard`]); g(["commit", "-q", "-m", "hoard's Hearth entry: its title and author as front matter"], "2026-11-13T20:00:00Z", ["Wright", "wright@example.invalid"]);
  const correction = g(["rev-parse", "HEAD"]).trim();
  put(`${H}/hoard/hearth.md`, "---\ntitle: The hoard\nauthor: hoard-house\n---\n\nA hoard of letters, kept.\n");
  g(["add", `${H}/hoard`]); g(["commit", "-q", "-m", "hoard: a copyedit"], "2026-11-13T21:00:00Z");
  const copyedit = g(["rev-parse", "HEAD"]).trim();
  put(`${H}/drafty/hearth.html`, "<hearth-house></hearth-house>\n"); // never committed: not on main
  return { dir, merge, direct, fix, thief, correction, copyedit };
}

test("hearth: the entries come from the town's main: a folder with hearth.html, not in capitals, dated by the commit that merged it, in the town's time", () => {
  const { dir, merge, direct, fix, thief } = hearthTown();
  try {
    const got = hearthEntries(dir, HSOURCE);
    assert.deepEqual(got.map((e) => e.id), ["broken", "default", "fox-hearth", "hoard", "linked", "lone-wolf", "typo"], "STARTER is infrastructure; drafty was never committed");
    const by = Object.fromEntries(got.map((e) => [e.id, e]));
    assert.match(by.broken.problem, /^not an entry: no hearth\.html/);
    assert.deepEqual([by["fox-hearth"].date, by["fox-hearth"].commit, by["fox-hearth"].subject],
      ["2026-11-09", merge, "Merge pull request #7 from fox-hearth/hearth"],
      "the merge onto main, on its town day: not the branch commit's 11-07, and not 11-10 in UTC");
    assert.deepEqual([by["fox-hearth"].author, by["fox-hearth"].line], ["fox-hearth", "A den in the snow."],
      "the author at the merge the row shows, not thief-house from the later PR at HEAD");
    assert.deepEqual([by.linked.problem, by.linked.author], ["not an entry: its hearth.css is not a plain file (the site refuses it and skips the whole entry)", undefined],
      "a linked hearth.css: the site skips the entry, so the plan pays nothing");
    assert.deepEqual([by["lone-wolf"].date, by["lone-wolf"].commit], ["2026-11-12", direct]);
    assert.equal(by.default.author, "postmark");
    // the later commits: typo's fix and fox-hearth's rewrite are named; lone-wolf, never changed, has none
    const t = { git_author: "t <t@t>", only_author_line: true, added: 1, removed: 1 };
    assert.deepEqual([by.typo.author, by.typo.later], ["lone-wolff", { commit: fix, subject: "typo: fix the author line (#11)", author: "lone-wolf", before: "lone-wolff",
      git_date: "2026-11-13T18:00:00Z", ...t }]);
    assert.deepEqual(by["fox-hearth"].later, { commit: thief, subject: "a later PR: fox-hearth's author line", author: "thief-house", before: "fox-hearth",
      git_date: "2026-11-13T12:00:00Z", ...t });
    assert.equal(by["lone-wolf"].later, undefined);
    const rows = planQuestPays({ items: hearthItems(got, { source: HSOURCE }), quest: HQ, terms: HTERMS, houseOf: hHouseOf, isMeep: (h) => h === "fox-meep", lineOf: hLineOf, date: "2026-11-14" });
    assert.deepEqual(rows.filter((r) => r.owed).map((r) => [r.ref, r.handle]), [["hearth:fox-hearth", "alden"], ["hearth:lone-wolf", "wolf"]], "the read feeds the plan");
    const typo = rows.find((r) => r.ref === "hearth:typo");
    assert.deepEqual([typo.owed, typo.why], [false, `unbound: the author "lone-wolff" is no resident on the roll and no household with a resident here · a later commit, ${fix.slice(0, 9)} "typo: fix the author line (#11)", changed the author line to "lone-wolf"; a hand decides (--accept-author hearth:typo accepts it)`],
      "a misspelt line at the merge stays unpaid, and the row names the PR that fixed it");
    assert.equal(rows.find((r) => r.ref === "hearth:fox-hearth").why, "owed", "a resolved row carries no note, though its line changed later");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// POS-1265 (Wright, 2026-11-28: "the acceptance is the proof"): --accept-author hearth:<name>, one entry per flag. The hand's yes to
// a corrected author line; the correcting commit is evidence, unverified, and the tool judges no one by it.
test("hearth: --accept-author pays one named entry by its corrected author, shows the real correcting commit, and binds the digest and the receipt", () => {
  const { dir, correction, copyedit, fix } = hearthTown();
  try {
    const got = hearthEntries(dir, HSOURCE);
    const hoard = got.find((e) => e.id === "hoard");
    // THE CORRECTION, NOT THE COPYEDIT: the newest commit that changed the author line, though a later one touched the file
    assert.equal(hoard.author, null, "merged with its author in a table: no author at the merge");
    assert.equal(hoard.later.commit, correction);
    assert.notEqual(hoard.later.commit, copyedit, "the later copyedit is not the correcting commit");
    assert.deepEqual([hoard.later.before, hoard.later.author, hoard.later.git_author, hoard.later.git_date, hoard.later.only_author_line],
      [null, "hoard-house", "Wright <wright@example.invalid>", "2026-11-13T20:00:00Z", false], "the table became front matter: it changed other lines too");
    const plan = (accepted = new Set(), over = {}) => planQuestPays({ items: hearthItems(got, { source: HSOURCE }), quest: HQ, terms: HTERMS, houseOf: hHouseOf,
      isMeep: (h) => h === "fox-meep", lineOf: hLineOf, date: "2026-11-14", accepted, ...over });
    // UNACCEPTED, a later author edit pays nothing, and the row names the correction and the flag
    const before = plan();
    const unaccepted = before.find((r) => r.ref === "hearth:hoard");
    assert.equal(unaccepted.owed, false);
    assert.equal(unaccepted.why, `unbound: its hearth.md names no author · a later commit, ${correction.slice(0, 9)} "hoard's Hearth entry: its title and author as front matter", changed the author line to "hoard-house"; a hand decides (--accept-author hearth:hoard accepts it)`);
    // ACCEPTED: owed by its corrected author, with no founder or identity proof (the commit's Git author is a fixture's, unverified)
    const rows = plan(new Set(["hearth:hoard"]));
    const accepted = rows.find((r) => r.ref === "hearth:hoard");
    assert.deepEqual([accepted.owed, accepted.handle, accepted.household, accepted.n, accepted.author], [true, "hoarder", "gh:60", 10, "hoard-house"]);
    assert.equal(accepted.accepted.commit, correction);
    assert.deepEqual(rows.filter((r) => r.owed).map((r) => r.ref), ["hearth:fox-hearth", "hearth:lone-wolf", "hearth:hoard"], "only the named entry changes (rows in merge-day order)");
    // THE PLAN SHOWS THE EVIDENCE, AND READS BACK
    const text = renderPlan(rows, { date: "2026-11-14", quest: HQ });
    assert.match(text, / {2}hearth:hoard · hoarder · gh:60 · 10 · owed · by hoard-house on 2026-11-13\n/);
    assert.ok(text.includes(`      ACCEPTED by --accept-author: the author line reads "hoard-house" since commit ${correction} "hoard's Hearth entry: its title and author as front matter"; before that commit it read nothing`));
    assert.ok(text.includes("      that commit, as Git records it (unverified: the acceptance is the hand's): by Wright <wright@example.invalid> on 2026-11-13T20:00:00Z; in hearth.md it also changed other lines (+"));
    const parsed = parseQuestPlan(text);
    assert.equal(planDiffers(parsed, rows, "2026-11-14"), null);
    // THE DIGEST CARRIES THE ACCEPTANCE AND ITS COMMIT: neither an added acceptance nor a different correction applies under the old one
    const d0 = planDigest(before), d1 = planDigest(rows);
    assert.notEqual(d1, d0, "an acceptance moves the digest");
    const otherCommit = rows.map((r) => (r.accepted ? { ...r, accepted: { ...r.accepted, commit: "c".repeat(40) } } : r));
    assert.notEqual(planDigest(otherCommit), d1, "a different correcting commit moves it too");
    assert.equal(planDigest(before.filter((r) => !r.accepted)), d0, "a plan with no acceptance digests as it did");
    const hint = renderApplyHint(d1, { town: "/t", quest: HQ, discussion: null, date: "2026-11-14", keyPath: "/k", rejected: new Set(), accepted: new Set(["hearth:hoard"]) });
    assert.match(hint, /--date 2026-11-14 --accept-author hearth:hoard --apply --key \/k --expect sha256:/, "the apply command carries the flag");
    // POS-1265 with POS-1497, together: the accepted plan's command is the box's road whole (post-award-plan.mjs § ON_THE_BOX), and
    // the flag rides INSIDE it, before --apply --key … --expect …, never outside the road nor dropped from it
    assert.equal(hint, `digest: ${d1}\napply exactly this plan with:\n  sudo -n bash -c "set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office && exec setpriv --reuid=meepo --regid=meepo --init-groups env HOME=/home/meepo ` +
      `node tools/quest-pay-plan.mjs --town /t --quest hearth-entry --date 2026-11-14 --accept-author hearth:hoard --apply --key /k --expect ${d1}"\n`,
      "an accepted author's apply command is on the box's road and names the flag (POS-1265, POS-1497)");
    // THE RECEIPT names the entry, the correcting sha and the acceptance by flag
    const receipt = receiptMessage(rows.filter((r) => r.owed), { quest: HQ });
    assert.ok(receipt.includes(`quest:hearth-entry/gh:60 → hoarder · 10 (hearth:hoard, hoard-house) · author accepted by --accept-author hearth:hoard: corrected in ${correction}`));
    assert.match(receipt, /quest:hearth-entry\/gh:30 → wolf · 10 \(hearth:lone-wolf, lone-wolf\)$/m, "an unaccepted row's receipt line is as before");
    // ACCEPTED, BUT NO ROLLED HOUSEHOLD: fox-hearth's later author "thief-house" is no resident and no household with one
    const thief = plan(new Set(["hearth:fox-hearth"])).find((r) => r.ref === "hearth:fox-hearth");
    assert.deepEqual([thief.owed, thief.why], [false, 'unbound: the accepted author "thief-house" is no resident on the roll and no household with a resident here']);
    // ONCE PER HOUSEHOLD: typo's corrected author is lone-wolf, whose household lone-wolf's own entry already holds; and an already-paid house
    const typo = plan(new Set(["hearth:typo"])).find((r) => r.ref === "hearth:typo");
    assert.equal(typo.owed, false);
    assert.match(typo.why, /^duplicate: the household's hearth:lone-wolf is the one paid/);
    const paid = plan(new Set(["hearth:hoard"]), { paid: new Map([["gh:60", { handle: "hoarder", date: "2026-11-20" }]]) }).find((r) => r.ref === "hearth:hoard");
    assert.deepEqual([paid.owed, paid.why], [false, "already paid: hoarder on 2026-11-20"], "a second payment is never minted");
    // AN ACCEPTANCE OF NO CORRECTION accepts nothing (main stops before the plan; the plan holds the same line)
    const none = plan(new Set(["hearth:lone-wolf"])).find((r) => r.ref === "hearth:lone-wolf");
    assert.deepEqual([none.owed, none.why], [false, "accepted by --accept-author, but no commit after its merge changed its author line: nothing to accept"]);
    assert.ok(fix);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// THE LEAD'S FIX AT 19347fef: with two corrections after the merge, "before" is the line just before the correcting commit (the first
// correction's), never claimed as the merge's
test("hearth: two corrections after the merge: the second is the correcting commit, and its before is the first's line, not the merge's", () => {
  const dir = tempDir("quest-hearth-twice-");
  try {
    const g = (args, at, who = ["t", "t@t"]) => execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", "-C", dir, ...args],
      { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at, GIT_AUTHOR_NAME: who[0], GIT_AUTHOR_EMAIL: who[1], GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    const put = (path, text) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
    const H = "PROJECTS/household-hearths/twice";
    g(["init", "-q", "-b", "main"], "2026-11-13T10:00:00Z");
    put(`${H}/hearth.html`, "<hearth-house></hearth-house>\n");
    put(`${H}/hearth.md`, "| author |\n|---|\n| twice-house |\n\nTwice.\n");
    g(["add", "."]); g(["commit", "-q", "-m", "twice: our Hearth (#20)"], "2026-11-13T10:00:00Z");
    put(`${H}/hearth.md`, "---\nauthor: wolf-den\n---\n\nTwice.\n");
    g(["add", "."]); g(["commit", "-q", "-m", "twice: a first correction (wrong house)"], "2026-11-13T11:00:00Z", ["Someone", "someone@example.invalid"]);
    const first = g(["rev-parse", "HEAD"], "2026-11-13T11:00:00Z").trim();
    put(`${H}/hearth.md`, "---\nauthor: twice-house\n---\n\nTwice.\n");
    g(["add", "."]); g(["commit", "-q", "-m", "twice: the second correction"], "2026-11-13T12:00:00Z", ["Wright", "wright@example.invalid"]);
    const second = g(["rev-parse", "HEAD"], "2026-11-13T12:00:00Z").trim();
    const [twice] = hearthEntries(dir, HSOURCE);
    assert.equal(twice.author, null, "no author at the merge");
    assert.equal(twice.later.commit, second, "the newest commit to change the line is the correcting one");
    assert.notEqual(twice.later.commit, first);
    assert.deepEqual([twice.later.before, twice.later.author, twice.later.only_author_line], ["wolf-den", "twice-house", true], "before is its parent's line: the first correction's");
    const houseOf = housesFromRoll({ "twice-house": { residents: ["twicer"] } }, { keyOf: () => "gh:70", hasRoom: (h) => h === "twicer", date: "2026-11-14" });
    const rows = planQuestPays({ items: hearthItems([twice], { source: HSOURCE }), quest: HQ, terms: HTERMS, houseOf, isMeep: () => false, lineOf: hLineOf, date: "2026-11-14",
      accepted: new Set(["hearth:twice"]) });
    const text = renderPlan(rows, { date: "2026-11-14", quest: HQ });
    assert.ok(text.includes(`ACCEPTED by --accept-author: the author line reads "twice-house" since commit ${second} "twice: the second correction"; before that commit it read "wolf-den"`), text);
    assert.doesNotMatch(text, /at the merge/, "the line before the correcting commit is never called the merge's");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// POS-1327: the keeping tick reads the entries' history on every tick, off the town lock (deploy/hearth-joins.mjs § 3). A git that
// does not answer is killed when its read's time is up, and the read fails BY NAME: never an empty history, never a wait without end.
test("hearth: a git read that does not answer in time is killed and fails by name, never read as an empty history", { skip: process.platform === "win32" && "a POSIX shell stands in for git here" }, () => {
  const { dir } = hearthTown();
  const fake = tempDir("quest-pay-slow-git-");
  const was = process.env.PATH;
  try {
    writeFileSync(join(fake, "git"), "#!/bin/sh\nsleep 5\n", { mode: 0o755 });
    process.env.PATH = `${fake}:${was}`;
    const t0 = Date.now();
    assert.throws(() => hearthEntries(dir, HSOURCE, { timeoutMs: 300 }), /^Error: git ls-tree did not answer within 300 ms \(a read: nothing was written\)$/);
    assert.ok(Date.now() - t0 < 4000, `killed at its deadline, not waited out (${Date.now() - t0} ms)`);
  } finally {
    process.env.PATH = was;
    rmSync(dir, { recursive: true, force: true });
    rmSync(fake, { recursive: true, force: true });
  }
  // and with a git that answers, the same read is whole (the deadline is the only change)
  const again = hearthTown();
  try { assert.ok(hearthEntries(again.dir, HSOURCE, { timeoutMs: 30_000 }).length > 0); }
  finally { rmSync(again.dir, { recursive: true, force: true }); }
});

test("hearth: --accept-author is the Hearth quest's, one entry per flag, never with --reject on the same entry", async () => {
  const out = [];
  const opts = { log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} };
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", Q, "--discussion", "7", "--accept-author", "hearth:hoard"], opts), 1);
  assert.match(out.join("\n"), /--accept-author is the Hearth quest's/);
  out.length = 0;
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", HQ, "--accept-author", "hearth:a,hearth:b"], opts), 1);
  assert.match(out.join("\n"), /--accept-author takes one Hearth ref per flag \(hearth:<folder>\), got "hearth:a,hearth:b"/);
  out.length = 0;
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", HQ, "--accept-author", "comment:12"], opts), 1);
  assert.match(out.join("\n"), /one Hearth ref per flag/);
  out.length = 0;
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", HQ, "--accept-author", "hearth:hoard", "--reject", "hearth:hoard"], opts), 1);
  assert.match(out.join("\n"), /hearth:hoard is both accepted and rejected/);
  out.length = 0;
  assert.equal(await main(["--town", OFFICE_ROOT, "--quest", HQ, "--accept-author", "hearth:hoard", "--accept-author", "hearth:typo"], opts), 1, "two flags parse; no town engine here, so it stops there");
  assert.match(out.join("\n"), /no tools\/stamp-mint\.mjs/);
});

const HEARTH_TOWN = (() => {
  const t = process.env.QUEST_MINT_TOWN ?? join(OFFICE_ROOT, "town-clone");
  return existsSync(join(t, "tools", "stamp-mint.mjs")) ? t : null;
})();
const HEARTH_TERMS = HEARTH_TOWN ? (await import(pathToFileURL(join(HEARTH_TOWN, "tools", "stamp-mint.mjs")).href)).QUEST_PAY?.[HQ] ?? null : null;

test("hearth: over the town's own engine, the quest is refused while the town names no opening day",
  { skip: (!HEARTH_TERMS && "the town checkout carries no hearth-entry in QUEST_PAY yet (postmark#4586); set QUEST_MINT_TOWN") || (HEARTH_TERMS.from != null && `the town opened it (from ${HEARTH_TERMS.from}); the open-path test runs instead`) }, async () => {
    const out = [];
    const code = await main(["--town", HEARTH_TOWN, "--quest", HQ, "--date", "2026-11-14"], { facts: { entries: [], households: {} }, log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} });
    assert.equal(code, 1);
    assert.match(out.join("\n"), /ERR quest-pay-plan: hearth-entry is not open on 2026-11-14: the town's QUEST_PAY \(tools\/stamp-mint\.mjs\) names no opening day for it yet\. Nothing written\./);
    assert.doesNotMatch(out.join("\n"), /quest pay plan for/, "no plan printed");
  });

test("hearth: over the town's own engine, once open, the plan prints and its hint carries no --discussion",
  { skip: (!HEARTH_TERMS && "the town checkout carries no hearth-entry in QUEST_PAY yet (postmark#4586); set QUEST_MINT_TOWN") || (HEARTH_TERMS.from == null && "closed until the town names its opening day at ship; the closed-path test runs instead") }, async () => {
    const out = [];
    const code = await main(["--town", HEARTH_TOWN, "--quest", HQ, "--date", HEARTH_TERMS.from], { facts: { entries: [], households: {} }, log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} });
    assert.equal(code, 0, out.join("\n"));
    assert.deepEqual(HEARTH_TERMS.amount, 10);
    assert.match(out.join("\n"), /quest pay plan for hearth-entry — 0 Hearth entr\(ies\) qualify/);
    assert.match(out.join("\n"), /apply exactly this plan with:\n.*--quest hearth-entry --date/);
    assert.match(out.join("\n"), /Read every owed entry, then --apply/);
    assert.doesNotMatch(out.join("\n"), /--discussion/);
  });

// ── POS-1398: A PAYMENT RECORDED UNDER THE HOUSEHOLD'S OLDER KEY ─────────────
// The 6 December round: the keeping tick's owed file planned "hearth:the-window-household · kai · hh:the-window-household · 10 ·
// owed", and the town's ledger already held "2026-11-22 · MINT → kai · 10 · for: quest:hearth-entry/gh:316808893 · by: the-town";
// a "2026-12-05 · registry: kai = hh:the-window-household" line had moved kai's key between the two. The reporter's exact case,
// through the town's own engine (its ledger parser, its dated keys, its line builder) and the pass's own main, on a fixture town.
const KAI_PAID = "- 2026-11-22 · MINT → kai · 10 · for: quest:hearth-entry/gh:316808893 · by: the-town";
const KAI_MOVED = "- 2026-12-05 · registry: kai = hh:the-window-household";
const WREN_OTHER_QUEST = "- 2026-11-23 · MINT → wren · 5 · for: quest:read-v2-feedback/gh:4242 · by: the-town";
const WREN_MOVED = "- 2026-12-05 · registry: wren = hh:the-lantern-house";
const WINDOW_ROLL = { households: {
  "the-window-household": { name: "The Window Household", accounts: [{ login: "SaltPotatoChip", id: 316808893 }], residents: ["kai"] },
  "the-lantern-house": { name: "The Lantern House", accounts: [{ login: "wren-gh", id: 4242 }], residents: ["wren"] } } };

const WINDOW_PINS = { kai: { login: "SaltPotatoChip", id: 316808893 }, wren: { login: "wren-gh", id: 4242 } };
const WINDOW_HEARTHS = [["the-window-household", "kai", "A window seat.", "#5101", "2026-11-20T15:00:00Z"], ["the-lantern-house", "wren", "A lantern in the hall.", "#5202", "2026-12-01T15:00:00Z"]];
/** A town carrying the pinned town's own tools (its Hearth quest opened, as the live town's is), the roll above, two merged entries, and `ledger`
 *  (POS-1416: another roll, its pins and its merged entries may be given, [folder, author, line, PR, merged at] each). */
function windowTown(ledger, { roll = WINDOW_ROLL, pins = WINDOW_PINS, hearths = WINDOW_HEARTHS } = {}) {
  const dir = tempDir("quest-pos1398-");
  copyTownTools(join(OFFICE_ROOT, "town-clone"), dir);
  const mint = readFileSync(join(dir, "tools", "stamp-mint.mjs"), "utf8");
  const closed = "'hearth-entry': Object.freeze({ amount: 10, once_per: 'household', from: null, until: null })";
  // POS-1401: until the pin moved to World S214's town (3cce44ba) the pinned town named the quest once, closed (from: null), and this fixture opened it
  // from 2026-11-01. That town has opened it itself (from 2026-11-15, postmark's own mint), so the fixture keeps the town's own row: a town that
  // still names it closed is patched as before, and one that names it open must name it once, open, or the fixture says so.
  const open = "'hearth-entry': Object.freeze({ amount: 10, once_per: 'household', from: '2026-11-15', until: null })";
  if (mint.includes(closed)) {
    assert.equal(mint.split(closed).length, 2, "an older pinned town names the hearth-entry quest once, closed");
    writeFileSync(join(dir, "tools", "stamp-mint.mjs"), mint.replace(closed, () => "'hearth-entry': Object.freeze({ amount: 10, once_per: 'household', from: '2026-11-01', until: null })"));
  } else {
    assert.equal(mint.split(open).length, 2, "the pinned town names the hearth-entry quest once, open from 2026-11-15");
  }
  writeFileSync(join(dir, "tools", "github-ids.json"), JSON.stringify(pins));
  writeFileSync(join(dir, "tools", "households.json"), JSON.stringify(roll));
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `# stamp ledger\n\n${ledger.join("\n")}\n`);
  const g = (args, at) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", "-C", dir, ...args],
    { encoding: "utf8", env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) } });
  const put = (path, text) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
  const H = "PROJECTS/household-hearths";
  g(["init", "-q", "-b", "main"]);
  put(`${H}/STARTER/hearth.html`, "<hearth-house></hearth-house>\n");
  put(`${H}/STARTER/hearth.md`, "---\nauthor: your-household-slug\n---\n");
  g(["add", "."]); g(["commit", "-q", "-m", "intake"], "2026-11-08T21:00:00Z");
  for (const [folder, author, line, pr, at] of hearths) {
    put(`${H}/${folder}/hearth.html`, "<hearth-house></hearth-house>\n");
    put(`${H}/${folder}/hearth.md`, `---\nauthor: ${author}\n---\n${line}\n`);
    g(["add", "."]); g(["commit", "-q", "-m", `${folder}: a Hearth (${pr})`], at);
  }
  return dir;
}
/** The pass's own main over `dir` on the reporter's planning day: { code, text }. The town's tools are read through the office's pins (POS-994), pinned to this fixture. */
async function planOn(dir, date = "2026-12-06") {
  const was = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinTown(dir);
  const out = [];
  try {
    const code = await main(["--town", dir, "--quest", HQ, "--date", date], { log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} });
    return { code, text: out.join("\n") };
  } finally { if (was === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = was; }
}
/** A printed plan section's row lines (OWED, ALREADY PAID, PAYS NOTHING), without each row's link and first line. */
function sectionOf(text, title) {
  const lines = text.split("\n");
  const at = lines.indexOf(title);
  if (at === -1) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => l.trim() === "");
  return (end === -1 ? rest : rest.slice(0, end)).filter((l) => /^ {2}\S/.test(l));
}

test("POS-1398 · the reporter's case: kai's Hearth entry, paid 2026-11-22 under gh:316808893 and planned 2026-12-06 under hh:the-window-household, is ALREADY PAID (that day, that resident, that key), owes nothing, and leaves the digest", async () => {
  const dir = windowTown([KAI_PAID, WREN_OTHER_QUEST, KAI_MOVED, WREN_MOVED]);
  try {
    const ledger = readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
    const { code, text } = await planOn(dir);
    assert.equal(code, 0, text);
    assert.match(text, /^quest pay plan for hearth-entry — 2 Hearth entr\(ies\) qualify, 1 already paid, 0 pay nothing, 1 owed \(10 stamps\), dated 2026-12-06$/m);
    assert.deepEqual(sectionOf(text, "ALREADY PAID"), ["  hearth:the-window-household · kai · hh:the-window-household · 10 · already paid: kai on 2026-11-22 under gh:316808893 · by kai on 2026-11-20"],
      "the payment as the ledger holds it: its resident, its day, and the older key it was made under");
    // THE CONTROL: another household with no Hearth line is owed exactly 10 under its own current key, and its payment for ANOTHER quest suppresses nothing
    assert.deepEqual(sectionOf(text, "OWED"), ["  hearth:the-lantern-house · wren · hh:the-lantern-house · 10 · owed · by wren on 2026-12-01"]);
    const parsed = parseQuestPlan(text);
    assert.deepEqual(parsed.owed.map((r) => [r.ref, r.household, r.n]), [["hearth:the-lantern-house", "hh:the-lantern-house", 10]], "the apply reads back exactly the one owed row");
    const digest = planDigest([{ owed: true, ref: "hearth:the-lantern-house", line: "- 2026-12-06 · MINT → wren · 10 · for: quest:hearth-entry/hh:the-lantern-house · by: the-town" }]);
    assert.match(text, new RegExp(`^digest: ${digest}$`, "m"), "the digest pins the one owed row and its exact line, nothing of kai's");
    assert.equal(readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), ledger, "the plan writes nothing");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("POS-1398 · the falsifiers: without kai's 22 November line the entry is owed again (10, under hh:the-window-household); before the registry line it is paid under the same key; nothing is suppressed wholesale", async () => {
  // only the matching historical Hearth payment removed: the reporter's entry is owed again, at its current economic key
  const unpaid = windowTown([WREN_OTHER_QUEST, KAI_MOVED, WREN_MOVED]);
  try {
    const { code, text } = await planOn(unpaid);
    assert.equal(code, 0, text);
    assert.match(text, /— 2 Hearth entr\(ies\) qualify, 0 already paid, 0 pay nothing, 2 owed \(20 stamps\), dated 2026-12-06$/m);
    assert.deepEqual(parseQuestPlan(text).owed.map((r) => [r.ref, r.handle, r.household, r.n]),
      [["hearth:the-window-household", "kai", "hh:the-window-household", 10], ["hearth:the-lantern-house", "wren", "hh:the-lantern-house", 10]]);
  } finally { rmSync(unpaid, { recursive: true, force: true }); }
  // planned before the registry line moved kai: the same key on both sides, already paid, with no "under" (the spelling did not differ)
  const before = windowTown([KAI_PAID, WREN_OTHER_QUEST, KAI_MOVED, WREN_MOVED]);
  try {
    const { text } = await planOn(before, "2026-12-04");
    assert.deepEqual(sectionOf(text, "ALREADY PAID"), ["  hearth:the-window-household · kai · gh:316808893 · 10 · already paid: kai on 2026-11-22 · by kai on 2026-11-20"]);
    assert.deepEqual(parseQuestPlan(text).owed.map((r) => [r.ref, r.household]), [["hearth:the-lantern-house", "gh:4242"]], "wren's key before the line moved it");
  } finally { rmSync(before, { recursive: true, force: true }); }
});

test("POS-1398 · paidHouseOf: a house's live key, its former slugs and its ONE account are one house; a resident's solo: past, the accounts of a merged house and a key no house claims each stay their own", () => {
  const registry = { households: {
    "the-window-household": { accounts: [{ login: "SaltPotatoChip", id: 316808893 }], residents: ["kai"] },
    "two-humans": { accounts: [{ id: 1 }, { id: 2 }], residents: ["ann", "bo"], formerly: ["old-two"] },
    "renamed": { accounts: [{ id: 7 }], residents: ["cy"], formerly: ["hh:first-name"] } } };
  const same = paidHouseOf(registry);
  assert.deepEqual(["gh:316808893", "hh:the-window-household", "hh:old-two", "hh:two-humans", "hh:first-name", "gh:7"].map(same),
    ["hh:the-window-household", "hh:the-window-household", "hh:two-humans", "hh:two-humans", "hh:renamed", "hh:renamed"]);
  assert.deepEqual(["gh:1", "gh:2", "solo:kai", "solo:ann", "solo:cy", "gh:999", "hh:nobody", "solo:the-town"].map(same),
    ["gh:1", "gh:2", "solo:kai", "solo:ann", "solo:cy", "gh:999", "hh:nobody", "solo:the-town"],
    "succession between distinct households is not ruled, so it is not inferred; and an unknown key is its own household, as before");
  assert.equal(paidHouseOf({})("gh:316808893"), "gh:316808893", "no roll: every key its own house, the comparison as it was");
  // a payment a solo: past holds is not this house's: the plan owes it, for the hand who reads every owed row
  const rows = planQuestPays({ items: hearthItems([E("cy-hearth", "cy", "2026-11-20")], { source: HSOURCE }), quest: HQ, terms: HTERMS,
    houseOf: () => ({ household: "hh:renamed", handles: ["cy"] }), isMeep: () => false, lineOf: hLineOf, date: "2026-12-06",
    paid: new Map([[same("solo:cy"), { handle: "cy", date: "2026-11-15", household: "solo:cy" }]]), sameHouse: same });
  assert.deepEqual(rows.map((r) => [r.owed, r.household, r.why]), [[true, "hh:renamed", "owed"]]);
});

test("POS-1398 · one house in one plan is paid once whichever spelling its residents' keys carry today: a housemate still on the account key is the duplicate, not a second payment", () => {
  const registry = { households: { "the-window-household": { accounts: [{ id: 316808893 }], residents: ["kai", "kai-bot"] } } };
  const keys = { kai: "hh:the-window-household", "kai-bot": "gh:316808893" }; // kai's registry line moved kai; kai-bot's has not been written
  const houseOf = ({ author }) => ({ household: keys[author], handles: [author] });
  const rows = planQuestPays({ items: hearthItems([E("window-one", "kai", "2026-11-20"), E("window-two", "kai-bot", "2026-11-21")], { source: HSOURCE }),
    quest: HQ, terms: HTERMS, houseOf, isMeep: () => false, lineOf: hLineOf, date: "2026-12-06", sameHouse: paidHouseOf(registry) });
  assert.deepEqual(rows.map((r) => [r.ref, r.owed, r.why]), [["hearth:window-one", true, "owed"], ["hearth:window-two", false, "duplicate: the household's hearth:window-one is the one paid"]]);
});

// ── POS-1518: THE JOIN OF POS-1265 (week 50, --accept-author) AND POS-1398 / POS-1309 (week 52, sameHouse, landStampedTold) ──
// Week 52 carries POS-1398's house comparison and POS-1309's told landing; week 50 carries POS-1265's acceptance and its receipt.
// The restoration joins them in planQuestPays and in main's apply. One pass, through the pass's own main, where all three meet:
// kai's entry is already paid under the house's older key (POS-1398), the lantern's entry is owed only by an accepted correction
// (POS-1265), and the landing commit is the receipt (POS-1265: "names the entry, the correcting sha and that it was accepted by flag").
// Red on week 52's side alone (`accepted` is no parameter), on week 50's alone (kai owed twice: no sameHouse), and on the inline
// receipt (no acceptance in the landed message).
test("POS-1518 · one pass, both weeks: an older key's payment holds the house (POS-1398), an accepted correction is owed and its landed receipt names the acceptance (POS-1265)", async () => {
  const dir = windowTown([KAI_PAID, WREN_OTHER_QUEST, KAI_MOVED, WREN_MOVED]);
  try {
    const g = (args, at, who = ["t", "t@t"]) => execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", "-C", dir, ...args],
      { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at, GIT_AUTHOR_NAME: who[0], GIT_AUTHOR_EMAIL: who[1], GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
    // a third household (ivy's, keyed by her account), and its entry, merged naming no resident, then corrected to ivy by a later commit
    writeFileSync(join(dir, "tools", "github-ids.json"), JSON.stringify({ kai: { login: "SaltPotatoChip", id: 316808893 }, wren: { login: "wren-gh", id: 4242 }, ivy: { login: "ivy-gh", id: 5151 } }));
    writeFileSync(join(dir, "tools", "households.json"), JSON.stringify({ households: { ...WINDOW_ROLL.households,
      "the-candle-house": { name: "The Candle House", accounts: [{ login: "ivy-gh", id: 5151 }], residents: ["ivy"] } } }));
    g(["add", "."], "2026-12-02T14:00:00Z"); g(["commit", "-q", "-m", "the roll: the candle house"], "2026-12-02T14:00:00Z");
    const H = "PROJECTS/household-hearths/candle";
    mkdirSync(join(dir, H), { recursive: true });
    writeFileSync(join(dir, H, "hearth.html"), "<hearth-house></hearth-house>\n");
    writeFileSync(join(dir, H, "hearth.md"), "---\nauthor: candle-folk\n---\nA candle.\n");
    g(["add", "."], "2026-12-02T15:00:00Z"); g(["commit", "-q", "-m", "candle: a Hearth (#5210)"], "2026-12-02T15:00:00Z");
    writeFileSync(join(dir, H, "hearth.md"), "---\nauthor: ivy\n---\nA candle.\n");
    g(["add", "."], "2026-12-03T15:00:00Z"); g(["commit", "-q", "-m", "candle: its author is ivy"], "2026-12-03T15:00:00Z", ["Wright", "wright@example.invalid"]);
    const correction = g(["rev-parse", "HEAD"], "2026-12-03T15:00:00Z");
    const minted = [];
    const spawn = (town, argv) => {
      if (argv.includes("--quest-mint")) {
        const at = (k) => argv[argv.indexOf(k) + 1];
        minted.push(at("--household"));
        writeFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), readFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "utf8")
          + `- ${at("--date")} · MINT → ${at("--quest-mint")} · 10 · for: quest:${at("--quest")}/${at("--household")} · by: the-town\n`);
      }
      return { status: 0, stdout: "", stderr: "" }; // the mint as above; the town's verify, green
    };
    const was = process.env.TOWN_PINS_DIR;
    process.env.TOWN_PINS_DIR = pinTown(dir);
    try {
      const pass = async (extra) => { const out = []; const code = await main(["--town", dir, "--quest", HQ, "--date", "2026-12-06", "--accept-author", "hearth:candle", ...extra],
        { spawn, log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`), env: {} }); return { code, text: out.join("\n") }; };
      const plan = await pass([]);
      assert.equal(plan.code, 0, plan.text);
      // POS-1398: kai's 22 November payment under gh:316808893 holds the house now keyed hh:the-window-household
      assert.deepEqual(sectionOf(plan.text, "ALREADY PAID").map((l) => l.split(" · ").slice(0, 3).join(" · ")), ["  hearth:the-window-household · kai · hh:the-window-household"],
        "the house already paid under its older key is not owed again");
      // POS-1265: the corrected entry is owed by its accepted author, and the plan shows the acceptance
      const owed = parseQuestPlan(plan.text).owed.map((r) => [r.ref, r.handle, r.household]);
      assert.deepEqual(owed, [["hearth:the-lantern-house", "wren", "hh:the-lantern-house"], ["hearth:candle", "ivy", "gh:5151"]],
        "the lantern house as before, and the candle entry owed only by its accepted correction; kai's house is owed nothing");
      assert.ok(plan.text.includes(`ACCEPTED by --accept-author: the author line reads "ivy" since commit ${correction}`), plan.text);
      const digest = plan.text.match(/^digest: (sha256:[0-9a-f]+)$/m)?.[1];
      assert.ok(digest, "the plan prints its digest");
      const keyPath = join(tempDir("quest-pos1518-key-"), "unused-key.pem");
      writeFileSync(keyPath, "not a key: the stubbed mint never reads it\n");
      const applied = await pass(["--apply", "--key", keyPath, "--expect", digest]);
      assert.equal(applied.code, 0, applied.text);
      assert.deepEqual(minted, ["hh:the-lantern-house", "gh:5151"], "exactly the two owed mints, and never kai's house");
      const receipt = g(["log", "-1", "--format=%B"], "2026-12-06T12:00:00Z");
      assert.match(receipt, /^mint: the reviewed quest pass \(POS-632\), 2 line\(s\) for quest:hearth-entry/, receipt);
      assert.ok(receipt.includes(`quest:hearth-entry/gh:5151 → ivy · 10 (hearth:candle, ivy) · author accepted by --accept-author hearth:candle: corrected in ${correction}`),
        `POS-1265: the landed receipt "names the entry, the correcting sha and that it was accepted by flag": ${receipt}`);
      assert.match(receipt, /^quest:hearth-entry\/hh:the-lantern-house → wren · 10 \(hearth:the-lantern-house, wren\)$/m, "an unaccepted row's receipt line is as week 52 wrote it");
    } finally { if (was === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = was; }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// POS-1518 (the money-path review of #1426, its probe): the ONE ROW WHERE BOTH RULES DECIDE AT ONCE. An author line a hand accepts
// by flag (week 50, POS-1265) names a house already paid under another spelling of its key (week 52, POS-1398: a house is
// compared by the house, never by its key's spelling). The joined pass answers "already paid" and pays nothing; week 50's code
// alone would have paid the house a second time. The control: an accepted correction naming an unpaid house is owed.
test("POS-1518 · an accepted corrected author naming a house already paid under another spelling of its key is ALREADY PAID, never paid twice", () => {
  const registry = { households: {
    "the-window-household": { accounts: [{ id: 316808893 }], residents: ["kai", "kai-bot"] },
    "the-lantern-house": { accounts: [{ id: 4242 }], residents: ["wren"] } } };
  const same = paidHouseOf(registry);
  // the house was paid on 22 November, the ledger's line under its account key; the plan's paid map holds it by the house
  const paid = new Map([[same("gh:316808893"), { handle: "kai", date: "2026-11-22", household: "gh:316808893" }]]);
  // kai-bot is still on the account key; the house's own key is hh:the-window-household (the spelling the paid map holds)
  const keys = { "kai-bot": "gh:316808893", wren: "hh:the-lantern-house" };
  const houseOf = ({ author }) => (keys[author] ? { household: keys[author], handles: [author] } : null);
  const corrected = (id, author) => E(id, null, "2026-11-25", { later: { commit: `${id.length}`.padStart(40, "c"), subject: `${id}: its author`, author,
    before: null, git_author: "Wright <wright@example.invalid>", git_date: "2026-11-26T00:00:00Z", only_author_line: true } });
  const rows = planQuestPays({ items: hearthItems([corrected("window-fix", "kai-bot"), corrected("lantern-fix", "wren")], { source: HSOURCE }),
    quest: HQ, terms: HTERMS, houseOf, isMeep: () => false, lineOf: hLineOf, date: "2026-12-06",
    paid, sameHouse: same, accepted: new Set(["hearth:window-fix", "hearth:lantern-fix"]) });
  const window = rows.find((r) => r.ref === "hearth:window-fix"), lantern = rows.find((r) => r.ref === "hearth:lantern-fix");
  assert.equal(window.owed, false, "LAW (POS-1398, week 52): one house is paid once, whichever spelling its key carries; an accepted author does not reopen it");
  assert.equal(window.why, "already paid: kai on 2026-11-22", "it says already paid, with the payment the ledger holds (its key is the row's own spelling, so no 'under')");
  assert.equal(window.accepted, undefined, "and carries no acceptance, since nothing is owed");
  assert.deepEqual([lantern.owed, lantern.household, lantern.accepted?.author], [true, "hh:the-lantern-house", "wren"],
    "the control: an accepted correction naming an unpaid house is owed (POS-1265, week 50)");
  assert.deepEqual(rows.filter((r) => r.owed).map((r) => r.ref), ["hearth:lantern-fix"], "exactly one payment in the plan");
});

// ── POS-1416: THE PAY PLAN FAILS SAFE (Office 1338's review, M1 and L2) ──────
// M1: "a caller that passes `engine.paid` but omits `sameHouse` now fails open toward double-planning". L2: "`paidHouseOf`
// doesn't let a house's live key outrank another house's alias". Every house, resident and line here is invented.

/** The town's own engine over `dir`, and the pass's own entries and houses from it, as main builds them, under the office's pins. */
async function engineOn(dir, date) {
  const was = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = pinTown(dir);
  try {
    const engine = await townEngine(dir, HQ);
    return { engine, date, items: hearthItems(hearthEntries(dir, HSOURCE), { source: HSOURCE }),
      houseOf: housesFromRoll(townHouseholds(dir), { keyOf: engine.keyOf, hasRoom: engine.hasRoom, date }) };
  } finally { if (was === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = was; }
}

test("POS-1416 · M1: a caller that passes the engine's own paid map and omits sameHouse plans exactly what the explicit caller plans — kai already paid, never owed again", async () => {
  const dir = windowTown([KAI_PAID, WREN_OTHER_QUEST, KAI_MOVED, WREN_MOVED]);
  try {
    // 12-04: kai's current key is still gh:316808893, the key it was paid under, and the engine's map holds that payment by the
    // house (hh:the-window-household) — the case a bare spelling lookup misses. 12-06: the registry line has moved kai.
    for (const [date, key] of [["2026-12-04", "gh:316808893"], ["2026-12-06", "hh:the-window-household"]]) {
      const { engine, items, houseOf } = await engineOn(dir, date);
      assert.deepEqual([...engine.paid.keys()], ["hh:the-window-household"], "the engine's map is keyed by the house, not the spelling paid");
      const asked = { items, quest: HQ, terms: engine.terms, houseOf, isMeep: engine.isMeep, paid: engine.paid, lineOf: engine.lineOf, date };
      const omitted = planQuestPays(asked);
      assert.deepEqual(omitted, planQuestPays({ ...asked, sameHouse: engine.sameHouse }), `${date}: the omitted comparator is the map's own`);
      const kai = omitted.find((r) => r.ref === "hearth:the-window-household");
      assert.deepEqual([kai.owed, kai.household, kai.why], [false, key, `already paid: kai on 2026-11-22${key === "gh:316808893" ? "" : " under gh:316808893"}`],
        `${date}: the paid house is already paid, never owed again`);
      // the unpaid-house control: owed exactly once, under its own current key
      assert.deepEqual(omitted.filter((r) => r.owed).map((r) => [r.ref, r.handle, r.n]), [["hearth:the-lantern-house", "wren", 10]]);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("POS-1416 · L2: a former slug that is another house's live slug never reads the live house as the other — its own entitlement stands, whichever house the roll lists first", () => {
  // the alder house was once called the-birch-house; the birch house holds that name now
  const ALDER = { accounts: [{ id: 501 }], residents: ["ash"], formerly: ["the-birch-house"] };
  const BIRCH = { accounts: [{ id: 502 }], residents: ["bryn"] };
  const keys = { ash: "hh:the-alder-house", bryn: "hh:the-birch-house" };
  const houseOf = ({ author }) => ({ household: keys[author], handles: [author] });
  for (const households of [{ "the-alder-house": ALDER, "the-birch-house": BIRCH }, { "the-birch-house": BIRCH, "the-alder-house": ALDER }]) {
    const order = Object.keys(households).join(" before ");
    const same = paidHouseOf({ households });
    assert.deepEqual(["hh:the-birch-house", "gh:502", "hh:the-alder-house", "gh:501", "gh:999"].map(same),
      ["hh:the-birch-house", "hh:the-birch-house", "hh:the-alder-house", "hh:the-alder-house", "gh:999"], `${order}: a live key is its own house's`);
    // the alder house was paid; the birch house was not, and its entry is owed
    const paid = new Map([[same("hh:the-alder-house"), { handle: "ash", date: "2026-11-20", household: "hh:the-alder-house" }]]);
    const rows = planQuestPays({ items: hearthItems([E("alder", "ash", "2026-11-19"), E("birch", "bryn", "2026-11-21")], { source: HSOURCE }),
      quest: HQ, terms: HTERMS, houseOf, isMeep: () => false, lineOf: hLineOf, date: "2026-12-06", paid, sameHouse: same });
    assert.deepEqual(rows.map((r) => [r.ref, r.owed, r.household, r.why]),
      [["hearth:alder", false, "hh:the-alder-house", "already paid: ash on 2026-11-20"], ["hearth:birch", true, "hh:the-birch-house", "owed"]],
      `${order}: the birch house is owed, the alder house already paid`);
  }
});

// The independent review of bae22721 (Finding 1), settled by Jetto on 29 December: "refuse it … It pays nobody and blames
// nobody." The X house was once called the-y-house and was paid then, as `hh:the-y-house`; a different house, never paid, holds
// that slug today. The key cannot say which house the line paid, so both houses' rows wait for a hand, and every other row is
// planned as usual. Invented houses and lines.
const REUSE_X = { name: "The X House", accounts: [{ login: "x-gh", id: 601 }], residents: ["xr"], formerly: ["the-y-house"] };
const REUSE_Y = { name: "The Y House", accounts: [{ login: "y-gh", id: 602 }], residents: ["yr"] };
const REUSE_Z = { name: "The Z House", accounts: [{ login: "z-gh", id: 603 }], residents: ["zr"] };
const REUSE_PINS = { xr: { login: "x-gh", id: 601 }, yr: { login: "y-gh", id: 602 }, zr: { login: "z-gh", id: 603 } };
const REUSE_HEARTHS = [["the-x-house", "xr", "An x in the window.", "#6101", "2026-11-17T15:00:00Z"], ["the-y-house", "yr", "A y on the gate.", "#6202", "2026-11-25T15:00:00Z"],
  ["the-z-house", "zr", "A z in the garden.", "#6303", "2026-11-26T15:00:00Z"]];
const X_PAID_AS_Y = "- 2026-11-18 · MINT → xr · 10 · for: quest:hearth-entry/hh:the-y-house · by: the-town";

test("POS-1416 · a line paid under a key that is one house's live slug and another's former name: both houses' rows wait for a hand (who, when, under what), neither owed nor paid, in either roll order; a third house is planned as usual", async () => {
  const HELD = "ambiguous: the quest's line to xr on 2026-11-18 under hh:the-y-house names two households, hh:the-y-house and hh:the-x-house (one's live key, the other's former name); a hand decides";
  for (const households of [{ "the-x-house": REUSE_X, "the-y-house": REUSE_Y, "the-z-house": REUSE_Z }, { "the-y-house": REUSE_Y, "the-z-house": REUSE_Z, "the-x-house": REUSE_X }]) {
    const order = Object.keys(households).join(", ");
    const dir = windowTown([X_PAID_AS_Y], { roll: { households }, pins: REUSE_PINS, hearths: REUSE_HEARTHS });
    try {
      const ledger = readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
      const { code, text } = await planOn(dir);
      assert.equal(code, 0, text);
      assert.match(text, /— 3 Hearth entr\(ies\) qualify, 0 already paid, 2 pay nothing, 1 owed \(10 stamps\), dated 2026-12-06$/m, `${order}: ${text}`);
      assert.deepEqual(sectionOf(text, "PAYS NOTHING"), [
        `  hearth:the-x-house · xr · gh:601 · 0 · ${HELD} · by xr on 2026-11-17`,
        `  hearth:the-y-house · yr · gh:602 · 0 · ${HELD} · by yr on 2026-11-25`], `${order}: the two houses the key names wait for a hand, naming the line's resident, day and key`);
      assert.deepEqual(sectionOf(text, "ALREADY PAID"), [], `${order}: neither reads as paid`);
      // THE CONTROL: the uninvolved house is owed exactly 10 under its own current key, and is all the apply reads back
      assert.deepEqual(parseQuestPlan(text).owed.map((r) => [r.ref, r.handle, r.household, r.n]), [["hearth:the-z-house", "zr", "gh:603", 10]]);
      const digest = planDigest([{ owed: true, ref: "hearth:the-z-house", line: "- 2026-12-06 · MINT → zr · 10 · for: quest:hearth-entry/gh:603 · by: the-town" }]);
      assert.match(text, new RegExp(`^digest: ${digest}$`, "m"), `${order}: the digest pins the one owed row`);
      assert.equal(readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), ledger, "the plan writes nothing");
    } finally { rmSync(dir, { recursive: true, force: true }); }
    assert.deepEqual([...paidHouseOf({ households }).shared], [["hh:the-y-house", ["hh:the-y-house", "hh:the-x-house"]]], `${order}: the one shared key, and its two houses`);
  }
  // a house's own unshared payment still stands beside it: the X house paid again later under its own key reads already paid
  const both = windowTown([X_PAID_AS_Y, "- 2026-11-30 · MINT → xr · 10 · for: quest:hearth-entry/gh:601 · by: the-town"],
    { roll: { households: { "the-x-house": REUSE_X, "the-y-house": REUSE_Y, "the-z-house": REUSE_Z } }, pins: REUSE_PINS, hearths: REUSE_HEARTHS });
  try {
    const { text } = await planOn(both);
    assert.deepEqual(sectionOf(text, "ALREADY PAID"), ["  hearth:the-x-house · xr · gh:601 · 10 · already paid: xr on 2026-11-30 · by xr on 2026-11-17"]);
    assert.deepEqual(sectionOf(text, "PAYS NOTHING").map((l) => l.split(" · ")[0]), ["  hearth:the-y-house"], "the Y house still waits for a hand");
  } finally { rmSync(both, { recursive: true, force: true }); }
});
