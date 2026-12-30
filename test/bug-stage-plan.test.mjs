// bug-stage-plan.test.mjs — the stage stamps the town owes, and the reviewed pass that pays them.
//
//   node --test test/bug-stage-plan.test.mjs
//   STAGE_MINT_TOWN=<town tree carrying --stage-mint> node --test test/bug-stage-plan.test.mjs
//
// The gate, in its order (the brief, 2026-09-29):
//
//   1. the plan lists 2 stamps for a confirmed bug, owed to its reporter;
//   2. the fourth confirmed report by one household in a week pays 0 and says
//      "capped"; two residents of one house share the cap, and the store's
//      resolver decides the house;
//   3. credit to a meep pays 0 and says "meep"; (Wright's review of #257) a
//      resident no household holds pays 0 and says "unresolved", and two of
//      them share no cap;
//   4. the pass is bound to its own plan: a count the rows do not match refuses;
//   5. after --apply, the ledger holds exactly one signed `post:<id>/confirmed`
//      line, and a second --apply writes nothing.
//   6. (POS-298) the critter the fixer names on the advance to fixed changes
//      no amount: the plan is the same with the name and without it.
//   8. (POS-649) a recredit owes the town its correction: #3757 planned from
//      the real wrong mint, held on any doubt (short liquid stamps, a meep, no
//      line, a ledger that paid someone else, a town without the grammar),
//      bound to its own plan, and end to end through the town's
//      --stage-recredit (skips on a town without it, and says so).
//   9. (POS-713) a skipped stage mints nothing: the plan has no row for it,
//      the earned stages around it plan exactly as they would, and a bug whose
//      every rung after its report was skipped owes nothing at all.
//
// 5 runs the TOWN'S OWN verb, so it needs a town whose stamp-mint.mjs carries
// --stage-mint. The office's pinned town-clone gains it when the town branch
// posts/bug-stage-mint lands; until then 5 SKIPS, and says why in its own
// name, rather than proving nothing green. Point STAGE_MINT_TOWN at a town tree
// that carries the verb to run it.
//
// ⚑ THE STORE IS A JS STUB (`acts-pen-stub.mjs`): the acts are written by the
// real door and read back by the plan's own store query.
//
// THE FLIPS (NOTES.md in the lane folder holds their red lines): drop the cap
// and 2 goes red; drop the meep check and 3 goes red.

import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { installActsPen, uninstallActsPen, RECORD_ON } from "./acts-pen-stub.mjs";
import { OFFICE_ROOT } from "./fixture-paths.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { pinnedPath, pinnedTown, pinTown } from "./helpers/pinned-town.mjs";
// POS-994: the argv builders check the town against the office's pins, so the
// pure argv tests name a town that holds exactly the pinned files (removed at exit).
const PT = pinnedTown();

Object.assign(process.env, RECORD_ON);
const { postAtTown, advanceAtTown } = await import("../src/events-store.mjs");
const { planStages, renderPlan, parseStagePlan, storeFacts, weekOf, main } = await import("../tools/bug-stage-plan.mjs");

const NOW = Date.now();
const WRIGHT = { household: "starforge", handles: new Set(["wright"]) };
const key = (h) => ({ household: h, handles: new Set([h]) });

// ada and bram keep one house; carol keeps her own. dan and eve are residents no house holds.
const HOUSES = [{ slug: "the-harbor", ord: 1, residents: ["ada", "bram"], accounts: [{ login: "harbor-human", id: 1001 }] }, { slug: "carols", ord: 2, residents: ["carol"] }];
const ROLL = new Set(["wright", "ada", "bram", "carol", "dan", "eve", "bugcatcher"]);

function bugTables() {
  const posts = new Map();
  const PC = ["id", "class", "title", "body", "author", "household", "place_mark", "place_x", "place_y",
    "starts", "ends", "state", "fields", "revised", "posted_act", "last_act"];
  const asJson = (v) => (typeof v === "string" ? JSON.parse(v) : v);
  return [
    [/^INSERT INTO posts/i, (q, p) => { const r = Object.fromEntries(PC.map((k, i) => [k, p[i]])); r.fields = asJson(r.fields); posts.set(p[0], r); return { rows: [], rowCount: 1 }; }],
    [/^UPDATE posts SET/i, (q, p) => { Object.assign(posts.get(p[0]), { state: p[8], fields: asJson(p[9]), revised: p[10], last_act: p[11] }); return { rows: [], rowCount: 1 }; }],
    [/FROM posts WHERE id = \$1 AND class = \$2$/i, (q, p) => { const r = posts.get(p[0]); const hit = r && r.class === p[1]; return { rows: hit ? [{ ...r, fields: { ...r.fields } }] : [], rowCount: hit ? 1 : 0 }; }],
    // the bug's row lock at the advance and the skip (POS-1873), as at the recredit: the bug's row, FOR UPDATE
    [/^SELECT id FROM posts WHERE id = \$1 AND class = \$2 FOR UPDATE$/i, (q, p) => { const r = posts.get(p[0]); const hit = r && r.class === p[1]; return { rows: hit ? [{ id: r.id }] : [], rowCount: hit ? 1 : 0 }; }],
    // POS-649: an earned stage's letter, as the store's town index holds it
    [/^SELECT json FROM town_letters WHERE id = \$1$/i, (q, p) => (p[0] === ADA_LETTER ? { rows: [{ json: JSON.stringify({ id: ADA_LETTER, from: "ada", to: "wright" }) }], rowCount: 1 } : { rows: [], rowCount: 0 })],
    [/^SELECT id, state, ends FROM posts WHERE id LIKE \$1$/i, (q, p) => { const pre = p[0].replace(/%$/, ""); const rows = [...posts.values()].filter((r) => r.id.startsWith(pre)); return { rows, rowCount: rows.length }; }],
  ];
}
function setup() { return installActsPen({ households: HOUSES, also: bugTables() }); }

// POS-649: diagnosed, briefed and fixed each link their work, by the credited
// resident's household: ada's letter for the first two, a PR by the harbor's
// account for the fix, served by a GitHub stub.
const ADA_LETTER = "ada-2026-10-15-to-wright-the-bell";
const ADA_PR = "https://github.com/postmark-town/postmark-office/pull/77";
const github = createServer((req, res) => {
  const hit = req.url === "/repos/postmark-town/postmark-office/pulls/77";
  res.writeHead(hit ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(hit ? { number: 77, user: { id: 1001, login: "harbor-human" }, state: "closed", merged: true, merge_commit_sha: "c".repeat(40) } : { message: "Not Found" }));
});
await new Promise((ok) => github.listen(0, "127.0.0.1", ok));
process.env.GITHUB_API_URL = `http://127.0.0.1:${github.address().port}`;
github.unref();   // never holds the run open; closing it in an after hook ran early under --test-name-pattern
test.afterEach(() => uninstallActsPen());

/** Post a bug by `who` and confirm it by a hand; returns its id. */
async function confirmed(who, title) {
  const r = await postAtTown({ class: "bug", title, body: "It broke." }, key(who), { now: NOW, roll: ROLL });
  await advanceAtTown({ post: r.post.id, to: "confirmed" }, WRIGHT, { now: NOW, roll: ROLL });
  return r.post.id;
}
const noMeeps = () => false;
async function plan({ isMeep = noMeeps, paid = new Set() } = {}) {
  const facts = await storeFacts();
  return planStages({ acts: facts.acts, houseOf: (h) => facts.houses.get(h) ?? null, isMeep, paid });
}

// ── 1 ───────────────────────────────────────────────────────────────────────

test("1 · the plan lists 2 stamps for a confirmed bug, owed to its reporter, with the household the store resolves", async () => {
  setup();
  const id = await confirmed("carol", "The map drifts");
  const rows = await plan();
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].post, rows[0].stage, rows[0].handle, rows[0].household, rows[0].n, rows[0].why, rows[0].owed],
    [id, "confirmed", "carol", "hh:carols", 2, "owed", true]);
  const text = renderPlan(rows);
  assert.match(text, /^bug stage plan — 1 paid stage\(s\) recorded, 0 already paid, 0 pay nothing, 1 owed \(2 stamps\)$/m);
  assert.match(text, /^ {2}carol\/the-map-drifts\/confirmed · carol · hh:carols · 2 · owed · act \d+ on \d{4}-\d{2}-\d{2}$/m);
  // a stage already in the ledger is named, and not owed again
  const again = await plan({ paid: new Set([`${id}/confirmed`]) });
  assert.deepEqual([again[0].why, again[0].owed], ["already paid", false]);
});

// ── 2 ───────────────────────────────────────────────────────────────────────

test("2 · the fourth confirmed report by one household in a week pays 0 and says capped; two residents share the cap; the resolver decides the house", async () => {
  setup();
  // ada twice, bram twice: one house, four confirmed reports, one week. carol (her own house) once.
  await confirmed("ada", "One");
  await confirmed("bram", "Two");
  await confirmed("ada", "Three");
  await confirmed("carol", "Four");
  const fourth = await confirmed("bram", "Five");
  const rows = await plan();
  const byPost = new Map(rows.map((r) => [r.post, r]));
  assert.deepEqual(rows.filter((r) => r.household === "hh:the-harbor").map((r) => r.n), [2, 2, 2, 0]);
  const capped = byPost.get(fourth);
  assert.equal(capped.n, 0);
  assert.equal(capped.owed, false);
  assert.match(capped.why, /^capped: hh:the-harbor already has 3 paid confirmed reports the week of \d{4}-\d{2}-\d{2}$/);
  assert.equal(byPost.get("carol/four").n, 2, "another house's report is not capped by the harbor's");
  assert.match(renderPlan(rows), /PAYS NOTHING\n {2}bram\/five\/confirmed · bram · hh:the-harbor · 0 · capped/);
  // later stages are uncapped
  await advanceAtTown({ post: fourth, to: "reproduced", credit: "bram" }, WRIGHT, { now: NOW, roll: ROLL });
  const later = (await plan()).find((r) => r.post === fourth && r.stage === "reproduced");
  assert.deepEqual([later.n, later.owed], [3, true]);
});

test("2 · the week is Monday to Sunday in the town's time", () => {
  // Sunday 2026-10-04 23:30 EDT is 2026-10-05 03:30Z — still the week of Monday 09-28 in town
  assert.equal(weekOf("2026-10-05T03:30:00Z", "America/New_York"), "2026-09-28");
  assert.equal(weekOf("2026-10-05T04:30:00Z", "America/New_York"), "2026-10-05");
});

// ── 3 ───────────────────────────────────────────────────────────────────────

test("3 · credit to a meep pays 0 and says meep; the meep's report does not use its house's cap", async () => {
  setup();
  const id = await confirmed("carol", "Wires crossed");
  await advanceAtTown({ post: id, to: "reproduced", credit: "bugcatcher" }, WRIGHT, { now: NOW, roll: ROLL });
  const rows = await plan({ isMeep: (h) => h === "bugcatcher" });
  const r = rows.find((x) => x.stage === "reproduced");
  assert.deepEqual([r.handle, r.n, r.owed], ["bugcatcher", 0, false]);
  assert.match(r.why, /^meep: a meep never receives stamps$/);
  assert.equal(rows.find((x) => x.stage === "confirmed").n, 2);
});

test("3 · (POS-655) the boundary: a stage advanced BEFORE a rules line named its credit a meep, still unpaid when the line lands, pays nothing and says so; a paid one stays paid", async () => {
  setup();
  const id = await confirmed("carol", "The wharf bell");
  await advanceAtTown({ post: id, to: "reproduced", credit: "carol" }, WRIGHT, { now: NOW, roll: ROLL });
  const facts = await storeFacts();
  const advanced = planStages({ acts: facts.acts, houseOf: (h) => facts.houses.get(h) ?? null, isMeep: noMeeps }).find((x) => x.stage === "reproduced").date;
  // the rules line lands the day after the advance: carol is a meep from then on
  const lawDay = new Date(Date.parse(`${advanced}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const isMeep = (h, d) => h === "carol" && d >= lawDay;
  const at = (over) => planStages({ acts: facts.acts, houseOf: (h) => facts.houses.get(h) ?? null, isMeep, ...over });

  // THE FLIP (no payDate, today's code): the advance-day law says owed, and the town's verb would refuse it every tick
  assert.equal(at({}).find((x) => x.stage === "reproduced").owed, true);
  // judged at the pay day as the verb judges it: nothing owed, and the row says why
  const row = at({ payDate: lawDay }).find((x) => x.stage === "reproduced");
  assert.deepEqual([row.owed, row.n], [false, 0]);
  assert.equal(row.why, `meep: the meep law at ${lawDay} names carol, and a meep is never paid`);
  // a stage the ledger already paid stays "already paid", whatever the law says now
  const paid = at({ payDate: lawDay, paid: new Set([`${id}/reproduced`]) }).find((x) => x.stage === "reproduced");
  assert.equal(paid.why, "already paid");
});

test("3 · a resident no household holds pays 0 and says unresolved; two of them are neither paid nor capped together", async () => {
  setup();
  // four each: were they one bucket, the fourth would be "capped"; were they paid, they'd be owed
  for (const who of ["dan", "eve"]) for (const t of ["One", "Two", "Three", "Four"]) await confirmed(who, `${who} ${t}`);
  const rows = await plan();
  assert.equal(rows.length, 8);
  for (const r of rows) {
    assert.deepEqual([r.n, r.owed, r.household], [0, false, "(none)"], r.post);
    assert.match(r.why, new RegExp(`^unresolved: ${r.handle} has no household on record; a person binds them, then the plan pays$`));
  }
  assert.ok(!rows.some((r) => /capped/.test(r.why)), "unresolved residents were capped together");
  assert.match(renderPlan(rows), /0 owed \(0 stamps\)/);
});

// ── 4 ───────────────────────────────────────────────────────────────────────

test("4 · the pass is bound to its own plan: a header whose count the rows do not match refuses", () => {
  const rows = [{ post: "carol/x", stage: "confirmed", handle: "carol", household: "solo:carol", n: 2, why: "owed", owed: true, act: 7, date: "2026-09-29" }];
  const text = renderPlan(rows);
  assert.deepEqual(parseStagePlan(text).owed.map((r) => [r.post, r.stage, r.handle, r.n]), [["carol/x", "confirmed", "carol", 2]]);
  assert.throws(() => parseStagePlan(text.replace("1 owed (2 stamps)", "2 owed (4 stamps)")), /the plan says 2 owed and this pass parsed 1/);
  assert.throws(() => parseStagePlan(text.replace("bug stage plan —", "stage plan —")), /printed no header/);
  assert.throws(() => parseStagePlan(text.replace(" · owed · ", " · due · ")), /unreadable owed row/);
});

// ── 5 · the whole pass, through the town's own verb ─────────────────────────

const TOWN_SRC = process.env.STAGE_MINT_TOWN ?? join(OFFICE_ROOT, "town-clone");
const TOWN_HAS_VERB = existsSync(join(TOWN_SRC, "tools", "stamp-mint.mjs"))
  && readFileSync(join(TOWN_SRC, "tools", "stamp-mint.mjs"), "utf8").includes("'--stage-mint'");
// POS-649's correction verb: the town hotfix carries it; the pinned clone does not yet.
const TOWN_HAS_RECREDIT = TOWN_HAS_VERB && readFileSync(join(TOWN_SRC, "tools", "stamp-mint.mjs"), "utf8").includes("'--stage-recredit'");

/** A founded synthetic town carrying the town's own stamp-mint and stamp-verify. */
function syntheticTown({ rooms = [] } = {}) {
  const repo = tempDir("bug-stage-town-");
  mkdirSync(join(repo, "tools"), { recursive: true });
  mkdirSync(join(repo, "WHITE_PAGES"), { recursive: true });
  copyTownTools(TOWN_SRC, repo);
  writeFileSync(join(repo, "tools", "github-ids.json"), JSON.stringify({ carol: { id: 3 }, dan: { id: 4 } }));
  for (const h of ["carol", "dan", "ada", ...rooms]) {
    mkdirSync(join(repo, "WHITE_PAGES", h), { recursive: true });
    writeFileSync(join(repo, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\n---\n`);
  }
  writeFileSync(join(repo, "WHITE_PAGES", "mail-ledger.md"), "# ledger\n\n- 2026-06-12 · a-1 · carol → dan · thread: new\n");
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(repo, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const keyFile = join(repo, "stamp-key.pem");
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }));
  execFileSync(process.execPath, [join(repo, "tools", "stamp-mint.mjs"), "--append", "--key", keyFile, "--repo", repo], { encoding: "utf8" });
  return { repo, keyFile };
}
const stageLinesOf = (repo) => readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").split(/\r?\n/).filter((l) => l.includes("for: post:"));

test("5 · after --apply the ledger holds exactly one signed post:<id>/confirmed line, it verifies, and a second --apply writes nothing",
  { skip: TOWN_HAS_VERB ? false : `the town at ${TOWN_SRC} has no --stage-mint yet (the town branch posts/bug-stage-mint); set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    setup();
    const id = await confirmed("carol", "The map drifts");
    const { repo, keyFile } = syntheticTown();
    try {
      const out = [];
      const facts = await storeFacts();
      const argv = ["--town", repo, "--apply", "--key", keyFile, "--date", "2026-09-29"];
      const first = await main(argv, { facts, log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) });
      assert.equal(first, 0, out.join("\n"));
      const lines = stageLinesOf(repo);
      assert.equal(lines.length, 1, lines.join("\n"));
      assert.match(lines[0], new RegExp(`^- 2026-09-29 · MINT → carol · 2 · for: post:${id.replace("/", "\\/")}/confirmed · by: the-town · sig: \\S+$`));
      const verify = spawnSync(process.execPath, [join(repo, "tools", "stamp-verify.mjs"), "--repo", repo], { encoding: "utf8" });
      assert.equal(verify.status, 0, verify.stdout + verify.stderr);

      const second = [];
      const again = await main(argv, { facts: await storeFacts(), log: (s) => second.push(s), err: (s) => second.push(`ERR ${s}`) });
      assert.equal(again, 0, second.join("\n"));
      assert.match(second.join("\n"), /0 owed \(0 stamps\)/);
      assert.match(second.join("\n"), /ALREADY PAID\n {2}carol\/the-map-drifts\/confirmed · carol · hh:carols · 2 · already paid/);
      assert.equal(stageLinesOf(repo).length, 1, "a second --apply wrote a line");
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });

test("7 · --quiet (the tick's): a run that pays prints the header and the owed rows only; a run with nothing owed prints nothing",
  { skip: TOWN_HAS_VERB ? false : `the town at ${TOWN_SRC} has no --stage-mint yet; set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    setup();
    await confirmed("carol", "The map drifts");
    const { repo, keyFile } = syntheticTown();
    try {
      const argv = ["--town", repo, "--apply", "--quiet", "--key", keyFile, "--date", "2026-09-29"];
      const first = [];
      assert.equal(await main(argv, { facts: await storeFacts(), log: (s) => first.push(s), err: (s) => first.push(`ERR ${s}`) }), 0, first.join("\n"));
      const said = first.join("\n");
      assert.match(said, /1 owed \(2 stamps\)/);
      assert.match(said, /OWED\n {2}carol\/the-map-drifts\/confirmed/);
      assert.match(said, /minted 2 → carol/);
      assert.doesNotMatch(said, /ALREADY PAID|PAYS NOTHING/);
      const second = [];
      assert.equal(await main(argv, { facts: await storeFacts(), log: (s) => second.push(s), err: (s) => second.push(`ERR ${s}`) }), 0, second.join("\n"));
      assert.deepEqual(second, [], "a quiet tick with nothing owed says nothing");
      assert.equal(stageLinesOf(repo).length, 1);
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });

test("5 · the pass refuses a town whose stamp-mint has no stage grammar, before reading anything", async () => {
  const repo = tempDir("bug-stage-old-");
  mkdirSync(join(repo, "tools"), { recursive: true });
  writeFileSync(join(repo, "tools", "stamp-mint.mjs"), "export const classifyEntry = () => ({ kind: 'unknown' });\n");
  // POS-994: an old town's mint is not the office's pinned copy, so on the box
  // the pin stops it first. This test is about the plan's own grammar check, so
  // the old mint gets pins of its own and is what runs.
  const pinsBefore = process.env.TOWN_PINS_DIR;
  const oldPins = pinTown(repo);
  process.env.TOWN_PINS_DIR = oldPins;
  const errs = [];
  let code;
  try { code = await main(["--town", repo], { facts: { acts: [], houses: new Map() }, log: () => {}, err: (s) => errs.push(s) }); }
  finally { if (pinsBefore === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pinsBefore; rmSync(oldPins, { recursive: true, force: true }); }
  assert.equal(code, 1);
  assert.match(errs.join("\n"), /has no stage grammar/);
  rmSync(repo, { recursive: true, force: true });
});

// ── 6 ───────────────────────────────────────────────────────────────────────

test("6 · (POS-298) the critter changes no amount: the plan for a fixed bug is the same with and without its name", async () => {
  setup();
  const r = await postAtTown({ class: "bug", title: "The bell rings twice", body: "It broke." }, key("carol"), { now: NOW, roll: ROLL });
  for (const stage of ["confirmed", "reproduced"])   // POS-713: an advance moves one rung; these are skipped on the record
    await advanceAtTown({ post: r.post.id, skip: stage, reason: "the test starts at the cause" }, WRIGHT, { now: NOW, roll: ROLL });
  for (const [to, more] of [["diagnosed", { link: ADA_LETTER }], ["briefed", { grade: "heavy", link: ADA_LETTER }], ["fixed", { size: "L", critter: "Double Dinger", link: ADA_PR }]])
    await advanceAtTown({ post: r.post.id, to, credit: "ada", ...more }, WRIGHT, { now: NOW, roll: ROLL });
  const facts = await storeFacts();
  const fixedAct = facts.acts.find((a) => (typeof a.payload === "string" ? JSON.parse(a.payload) : a.payload).to === "fixed");
  assert.ok(fixedAct, "the fixed advance is in the store's acts");
  const nameless = facts.acts.map((a) => {
    const p = typeof a.payload === "string" ? JSON.parse(a.payload) : a.payload;
    if (!p.fields?.critter) return a;
    const { critter, named_by, ...rest } = p.fields;
    assert.deepEqual([critter, named_by], ["Double Dinger", "ada"]);
    return { ...a, payload: JSON.stringify({ ...p, fields: rest }) };
  });
  const houseOf = (h) => facts.houses.get(h) ?? null;
  const withName = planStages({ acts: facts.acts, houseOf, isMeep: noMeeps });
  const without = planStages({ acts: nameless, houseOf, isMeep: noMeeps });
  assert.deepEqual(withName, without);
  assert.deepEqual(withName.map((x) => [x.stage, x.n]), [["diagnosed", 5], ["briefed", 5], ["fixed", 50]]);
});

test("6 · (POS-1810) a bug that leaves as not-a-bug from diagnosed: what is paid stays paid, the earned stages are still owed, and the exit is no row", async () => {
  setup();
  const id = await confirmed("carol", "The lamp goes dark at dusk");
  await advanceAtTown({ post: id, to: "reproduced", credit: "ada" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: id, to: "diagnosed", credit: "ada", link: ADA_LETTER }, WRIGHT, { now: NOW, roll: ROLL });
  const earned = (await plan({ paid: new Set([`${id}/confirmed`]) })).map((r) => [r.stage, r.handle, r.n, r.why]);
  await advanceAtTown({ post: id, to: "not-a-bug" }, WRIGHT, { now: NOW, roll: ROLL });   // the cause showed the town worked as designed
  const rows = await plan({ paid: new Set([`${id}/confirmed`]) });
  assert.deepEqual(rows.map((r) => [r.stage, r.handle, r.n, r.why]), earned, "the exit changed nothing the pass plans");
  assert.deepEqual(earned, [["confirmed", "carol", 2, "already paid"], ["reproduced", "ada", 3, "owed"], ["diagnosed", "ada", 5, "owed"]]);
  assert.match(renderPlan(rows), /^bug stage plan — 3 paid stage\(s\) recorded, 1 already paid, 0 pay nothing, 2 owed \(8 stamps\)$/m);
  // once the pass has paid them, a later plan owes nothing more: nothing is replayed and nothing is refunded
  const settled = await plan({ paid: new Set([`${id}/confirmed`, `${id}/reproduced`, `${id}/diagnosed`]) });
  assert.deepEqual(settled.map((r) => [r.stage, r.why, r.owed]), [["confirmed", "already paid", false], ["reproduced", "already paid", false], ["diagnosed", "already paid", false]]);
});

// ── 8 · the corrections (POS-649, Darko 2026-10-15 12:51) ───────────────────
//
// A `recredit` act owes the town two lines, written together by its
// --stage-recredit verb: the stage's amount to the new credit and the wrong
// mint burned, named by its full signature. #3757 is the case: briefed paid
// wright 10 (ledger line 21426, sig nGVqSBCX…), and the brief was Kino's.

const { planRecredits, renderRecredits, parseRecreditPlan, stageRecreditArgv } = await import("../tools/bug-stage-plan.mjs");
const KINO_POST = "kinofire/false-sweep-warning-for-fireplace-and-firepit-from-stale-reg";
const WRONG_SIG = "nGVqSBCX4YL70cPPh1GQ-Sg7OgUJl2mG5moxLHONi12DwJ101fAjNoileCO0Vt_7edKYCoIGCI1vaDyDZfxqDg";
const KINO_LETTER = "kinofire-2026-10-12-to-wright-the-sweep-plan";
const rcAct = (id, over = {}) => ({ id, actor: "wright", action: "recredit", object: over.post ?? KINO_POST, at: "2026-10-15T17:00:00Z",
  payload: { post: KINO_POST, to: "briefed", was: "wright", credit: "kinofire", link: KINO_LETTER, note: "the brief was Kino's", paid: 10, hand: "wright", ...over } });
const KINO_LINES = () => new Map([[`${KINO_POST}/briefed`, { handle: "wright", n: 10, sig: WRONG_SIG }]]);
const HOUSE = (h) => ({ kinofire: "hh:house-of-many-doors", ada: "hh:the-harbor", carol: "hh:carols" })[h] ?? null;
const rcPlan = (over = {}) => planRecredits({ acts: [rcAct(21600)], houseOf: HOUSE, isMeep: () => false, stageLines: KINO_LINES(),
  corrected: new Set(), liquid: new Map([["wright", 25]]), ...over });

test("8 · #3757: the pass plans the correction from the real wrong mint, prints it, reads it back, and hands the town its verb with the binds", async () => {
  const rows = rcPlan();
  assert.deepEqual(rows, [{ post: KINO_POST, stage: "briefed", from: "wright", to: "kinofire", household: "hh:house-of-many-doors", n: 10,
    sig: WRONG_SIG, hand: "wright", act: 21600, date: "2026-10-15", why: "owed", owed: true }]);
  const text = renderRecredits(rows);
  assert.match(text, /^bug recredit plan — 1 recredit\(s\) recorded, 0 already corrected, 0 held, 1 owed \(10 stamps\)$/m);
  assert.match(text, new RegExp(`^RECREDIT OWED\\n {2}${KINO_POST.replace("/", "\\/")}\\/briefed · wright → kinofire · hh:house-of-many-doors · 10 · owed · by wright · burns ${WRONG_SIG} · act 21600 on 2026-10-15$`, "m"));
  const [r] = parseRecreditPlan(text, { recorded: true }).owed;
  assert.deepEqual(r, { post: KINO_POST, stage: "briefed", from: "wright", to: "kinofire", household: "hh:house-of-many-doors", n: 10, hand: "wright", sig: WRONG_SIG, act: 21600, date: "2026-10-15" });
  assert.deepEqual(stageRecreditArgv(PT, r, { date: "2026-10-15", keyPath: "/k.pem" }), [pinnedPath("stamp-mint.mjs"),
    "--stage-recredit", "kinofire", "--post", KINO_POST, "--stage", "briefed", "--by", "wright", "--amount", "10", "--from", "wright",
    "--date", "2026-10-15", "--key", "/k.pem", "--repo", PT]);
});

test("8 · #3757's two lines, as the town's own builder writes them from the planned row",
  { skip: TOWN_HAS_RECREDIT ? false : `the town at ${TOWN_SRC} has no --stage-recredit yet (postmark hotfix/pos649-correction-burn); set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    const { stageRecreditLines } = await import(pathToFileURL(join(TOWN_SRC, "tools", "stamp-mint.mjs")).href);
    const [r] = rcPlan();
    assert.deepEqual(stageRecreditLines({ date: "2026-10-15", handle: r.to, wrong: { post: r.post, stage: r.stage, n: r.n, handle: r.from, sig: r.sig }, by: r.hand }), [
      `- 2026-10-15 · MINT → kinofire · 10 · for: post:${KINO_POST}/briefed-recredit · by: the-town`,
      `- 2026-10-15 · wright → BURN · 10 · for: correction:${WRONG_SIG} · by: wright`,
    ]);
  });

test("8 · nothing burns on doubt: short liquid stamps (counting this pass's other burns), a meep, an unresolved resident, no stage line, a ledger that paid someone else, a town without the grammar; a corrected stage is done", () => {
  const why = (over, acts) => planRecredits({ acts: acts ?? [rcAct(21600)], houseOf: HOUSE, isMeep: () => false, stageLines: KINO_LINES(),
    corrected: new Set(), liquid: new Map([["wright", 25]]), ...over }).map((r) => [r.owed, r.why]);
  assert.deepEqual(why({ liquid: new Map([["wright", 9]]) }), [[false, "held: wright holds 9 liquid stamp(s) and the burn is 10; a correction burns liquid stamps only, never escrow"]]);
  // two corrections from one holder: the second sees what the first will burn
  const two = new Map([...KINO_LINES(), ["ada/other/fixed", { handle: "wright", n: 25, sig: "B".repeat(86) }]]);
  assert.deepEqual(why({ stageLines: two }, [rcAct(21600), rcAct(21601, { post: "ada/other", to: "fixed", credit: "ada", paid: 25 })]),
    [[true, "owed"], [false, "held: wright holds 15 liquid stamp(s) and the burn is 25; a correction burns liquid stamps only, never escrow"]]);
  assert.deepEqual(why({ isMeep: (h) => h === "kinofire" }), [[false, "meep: a meep never receives stamps, so nothing is paid and nothing is burned"]]);
  assert.deepEqual(why({ houseOf: () => null }), [[false, "unresolved: kinofire has no household on record; a person binds them, then the pass corrects"]]);
  assert.deepEqual(why({ stageLines: new Map() }), [[false, `held: the ledger holds no stage line for post:${KINO_POST}/briefed, so there is no mint to correct`]]);
  assert.deepEqual(why({}, [rcAct(21600, { was: "keemin" })]), [[false, "held: the act corrects keemin, and the ledger paid wright; a person reads both before anything burns"]]);
  assert.deepEqual(why({ canRecredit: false }), [[false, "held: this town's stamp-mint carries no correction grammar (--stage-recredit); nothing is burned or paid until it does"]]);
  assert.deepEqual(why({ corrected: new Set([`${KINO_POST}/briefed`]) }), [[false, "already corrected"]]);
  assert.equal(renderRecredits([]), "", "no recredit recorded prints nothing");
});

test("8 · (Darko 2026-10-15 19:02) a founder may be a correction's new credit: the plan owes it like any resident's, and the town's builder writes it", async () => {
  const founderAct = rcAct(21602, { post: "ada/other", to: "fixed", was: "ada", credit: "wright", link: "https://github.com/postmark-town/postmark-office/pull/601", paid: 25 });
  const rows = planRecredits({ acts: [founderAct], houseOf: (h) => ({ wright: "hh:starforge", ada: "hh:the-harbor" })[h] ?? null, isMeep: () => false,
    stageLines: new Map([["ada/other/fixed", { handle: "ada", n: 25, sig: "C".repeat(86) }]]), corrected: new Set(), liquid: new Map([["ada", 25]]) });
  assert.deepEqual(rows.map((r) => [r.from, r.to, r.household, r.n, r.owed, r.why]), [["ada", "wright", "hh:starforge", 25, true, "owed"]]);
  const [r] = parseRecreditPlan(renderRecredits(rows), { recorded: true }).owed;
  assert.deepEqual([r.from, r.to, r.n], ["ada", "wright", 25]);
  if (!TOWN_HAS_RECREDIT) return;
  const { stageRecreditLines } = await import(pathToFileURL(join(TOWN_SRC, "tools", "stamp-mint.mjs")).href);
  assert.deepEqual(stageRecreditLines({ date: "2026-10-15", handle: r.to, wrong: { post: r.post, stage: r.stage, n: r.n, handle: r.from, sig: "C".repeat(86) }, by: r.hand }), [
    "- 2026-10-15 · MINT → wright · 25 · for: post:ada/other/fixed-recredit · by: the-town",
    `- 2026-10-15 · ada → BURN · 25 · for: correction:${"C".repeat(86)} · by: wright`,
  ]);
});

test("8 · (POS-655) a recredit whose new credit the meep law names at the pay day is held, though the law did not name them on the recredit's day", () => {
  const rc = rcAct(21610, { credit: "kinofire" });
  const plan = (payDate) => planRecredits({ acts: [rc], houseOf: HOUSE, isMeep: (h, d) => h === "kinofire" && d >= "2026-10-16", stageLines: KINO_LINES(),
    corrected: new Set(), liquid: new Map([["wright", 25]]), payDate });
  assert.deepEqual(plan(null).map((r) => r.owed), [true], "THE FLIP: judged at the recredit's day alone, it is owed");
  assert.deepEqual(plan("2026-10-17").map((r) => [r.owed, r.why]), [[false, "meep: a meep never receives stamps, so nothing is paid and nothing is burned"]]);
});

test("8 · the corrections are bound to their own plan: a count the rows don't match, a header it can't read, or an unreadable row refuses", () => {
  const text = renderRecredits(rcPlan());
  assert.throws(() => parseRecreditPlan(text.replace("1 owed (10 stamps)", "2 owed (20 stamps)"), { recorded: true }), /the recredit plan says 2 owed and this pass parsed 1/);
  assert.throws(() => parseRecreditPlan(text.replace("bug recredit plan —", "recredit plan —"), { recorded: true }), /recorded recredits and printed no recredit header/);
  assert.throws(() => parseRecreditPlan(text.replace(" · owed · ", " · due · "), { recorded: true }), /unreadable recredit row/);
  assert.deepEqual(parseRecreditPlan("", { recorded: false }), { owed: [], claimed: 0 });
});

/** A recredit act, as the door writes it, added to the store's facts (the door's own tests are bug-post § 14). */
const withRecredit = (facts, post, over = {}) => ({ ...facts, acts: [...facts.acts, { id: 9999, actor: "wright", action: "recredit", object: post, at: new Date(NOW).toISOString(),
  payload: JSON.stringify({ post, to: "diagnosed", was: "ada", credit: "carol", link: "carol-2026-10-15-to-wright-the-cause", note: "carol named the cause", paid: 5, hand: "wright", ...over }) }],
  houses: new Map([...facts.houses, ["carol", "hh:carols"]]) });

test("8 · end to end: the pass pays a stage, then corrects it — both lines in one call, the verifier green, and a second pass writes nothing",
  { skip: TOWN_HAS_RECREDIT ? false : `the town at ${TOWN_SRC} has no --stage-recredit yet (postmark hotfix/pos649-correction-burn); set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    setup();
    const id = await confirmed("carol", "The bell rings twice");
    await advanceAtTown({ post: id, skip: "reproduced", reason: "the cause came with the report" }, WRIGHT, { now: NOW, roll: ROLL });
    await advanceAtTown({ post: id, to: "diagnosed", credit: "ada", link: ADA_LETTER }, WRIGHT, { now: NOW, roll: ROLL });
    const { repo, keyFile } = syntheticTown();
    try {
      const argv = ["--town", repo, "--apply", "--key", keyFile, "--date", "2026-10-15"];
      const out = [];
      assert.equal(await main(argv, { facts: await storeFacts(), log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) }), 0, out.join("\n"));
      const paid = stageLinesOf(repo).find((l) => l.includes(`post:${id}/diagnosed `));
      assert.ok(paid, out.join("\n"));
      const sig = / · sig: (\S+)$/.exec(paid)[1];

      const second = [];
      assert.equal(await main(argv, { facts: withRecredit(await storeFacts(), id), log: (s) => second.push(s), err: (s) => second.push(`ERR ${s}`) }), 0, second.join("\n"));
      assert.match(second.join("\n"), /re-credited 5 → carol · post:carol\/the-bell-rings-twice\/diagnosed-recredit, and burned ada's 5/);
      const tail = readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").trimEnd().split(/\r?\n/).slice(-2).map((l) => l.replace(/ · sig: \S+$/, ""));
      assert.deepEqual(tail, [
        `- 2026-10-15 · MINT → carol · 5 · for: post:${id}/diagnosed-recredit · by: the-town`,
        `- 2026-10-15 · ada → BURN · 5 · for: correction:${sig} · by: wright`,
      ]);
      const verify = spawnSync(process.execPath, [join(repo, "tools", "stamp-verify.mjs"), "--repo", repo], { encoding: "utf8" });
      assert.equal(verify.status, 0, verify.stdout + verify.stderr);

      const third = [];
      assert.equal(await main(argv, { facts: withRecredit(await storeFacts(), id), log: (s) => third.push(s), err: (s) => third.push(`ERR ${s}`) }), 0, third.join("\n"));
      assert.match(third.join("\n"), /1 already corrected, 0 held, 0 owed/);
      assert.equal(readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").trimEnd().split(/\r?\n/).slice(-2).map((l) => l.replace(/ · sig: \S+$/, ""))[1], tail[1], "a second pass wrote a line");
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });

test("8 · end to end (Darko 2026-10-15 19:02): a stage re-credited to a FOUNDER — both lines in one call, and the town's verifier green",
  { skip: TOWN_HAS_RECREDIT ? false : `the town at ${TOWN_SRC} has no --stage-recredit yet; set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    setup();
    const id = await confirmed("carol", "The bell rings twice");
    // POS-713: an advance moves one rung, so the unearned rung is recorded as skipped first, as the sibling cases above do
    // (until the town carried --stage-recredit this case was skipped, and nobody saw it still went confirmed → diagnosed)
    await advanceAtTown({ post: id, skip: "reproduced", reason: "the cause came with the report" }, WRIGHT, { now: NOW, roll: ROLL });
    await advanceAtTown({ post: id, to: "diagnosed", credit: "ada", link: ADA_LETTER }, WRIGHT, { now: NOW, roll: ROLL });
    const { repo, keyFile } = syntheticTown({ rooms: ["wright"] });
    try {
      const argv = ["--town", repo, "--apply", "--key", keyFile, "--date", "2026-10-15"];
      const out = [];
      assert.equal(await main(argv, { facts: await storeFacts(), log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) }), 0, out.join("\n"));
      const paid = stageLinesOf(repo).find((l) => l.includes(`post:${id}/diagnosed `));
      assert.ok(paid, out.join("\n"));
      const sig = / · sig: (\S+)$/.exec(paid)[1];
      const facts = withRecredit(await storeFacts(), id, { credit: "wright", link: "wright-2026-10-15-to-carol-the-cause", note: "the cause was wright's" });
      facts.houses.set("wright", "hh:starforge");
      const second = [];
      assert.equal(await main(argv, { facts, log: (s) => second.push(s), err: (s) => second.push(`ERR ${s}`) }), 0, second.join("\n"));
      assert.match(second.join("\n"), /re-credited 5 → wright · post:carol\/the-bell-rings-twice\/diagnosed-recredit, and burned ada's 5/);
      const tail = readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").trimEnd().split(/\r?\n/).slice(-2).map((l) => l.replace(/ · sig: \S+$/, ""));
      assert.deepEqual(tail, [
        `- 2026-10-15 · MINT → wright · 5 · for: post:${id}/diagnosed-recredit · by: the-town`,
        `- 2026-10-15 · ada → BURN · 5 · for: correction:${sig} · by: wright`,
      ]);
      const verify = spawnSync(process.execPath, [join(repo, "tools", "stamp-verify.mjs"), "--repo", repo], { encoding: "utf8" });
      assert.equal(verify.status, 0, verify.stdout + verify.stderr);
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });

test("8 · a town without the correction grammar holds the recredit, says why, and the pass still pays stages",
  { skip: TOWN_HAS_VERB && !TOWN_HAS_RECREDIT ? false : "needs a town with --stage-mint and without --stage-recredit (the pinned clone before the town hotfix)" },
  async () => {
    setup();
    const id = await confirmed("carol", "The bell rings twice");
    await advanceAtTown({ post: id, skip: "reproduced", reason: "the cause came with the report" }, WRIGHT, { now: NOW, roll: ROLL });
    await advanceAtTown({ post: id, to: "diagnosed", credit: "ada", link: ADA_LETTER }, WRIGHT, { now: NOW, roll: ROLL });
    const { repo, keyFile } = syntheticTown();
    try {
      const out = [];
      const code = await main(["--town", repo, "--apply", "--key", keyFile, "--date", "2026-10-15"],
        { facts: withRecredit(await storeFacts(), id), log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) });
      assert.equal(code, 0, out.join("\n"));
      assert.match(out.join("\n"), /RECREDIT HELD\n {2}carol\/the-bell-rings-twice\/diagnosed · ada → carol · hh:carols · 5 · held: this town's stamp-mint carries no correction grammar/);
      assert.ok(stageLinesOf(repo).some((l) => l.includes(`post:${id}/diagnosed `)), "the stage itself was not paid");
      assert.ok(!stageLinesOf(repo).some((l) => l.includes("recredit")), "a town without the grammar was handed a correction");
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });

// ── 9 · a skipped stage mints nothing (POS-713, Darko 2026-10-20 08:58) ─────
//
// A skip is its own act (`skip`, src/events.mjs § ACT_SKIP), crediting no one,
// and the plan reads advances only. THE FLIP: write the skip as an `advance`
// act (events-store.mjs § skipBug) and the plan grows a row for each skipped
// paid stage, so both tests here go red.

test("9 · (POS-713) a skipped stage mints nothing: no row for it, and the earned stages around it plan as they would", async () => {
  setup();
  const r = await postAtTown({ class: "bug", title: "The bell rings twice", body: "It broke." }, key("carol"), { now: NOW, roll: ROLL });
  const id = r.post.id;
  const skip = (stage) => advanceAtTown({ post: id, skip: stage, reason: "no one earned it" }, WRIGHT, { now: NOW, roll: ROLL });
  const s1 = await skip("confirmed");
  assert.deepEqual([s1.stage, s1.skipped, s1.stamps], ["confirmed", true, 0]);
  await skip("reproduced");
  await advanceAtTown({ post: id, to: "diagnosed", credit: "ada", link: ADA_LETTER }, WRIGHT, { now: NOW, roll: ROLL });
  await skip("briefed");
  await advanceAtTown({ post: id, to: "fixed", credit: "ada", size: "M", critter: "Double Dinger", link: ADA_PR }, WRIGHT, { now: NOW, roll: ROLL });
  const facts = await storeFacts();
  assert.deepEqual(facts.acts.map((a) => a.action), ["post", "skip", "skip", "advance", "skip", "advance"], "the store holds each skip as its own act");
  const rows = planStages({ acts: facts.acts, houseOf: (h) => facts.houses.get(h) ?? null, isMeep: noMeeps });
  assert.deepEqual(rows.map((x) => [x.stage, x.handle, x.n, x.why]), [["diagnosed", "ada", 5, "owed"], ["fixed", "ada", 25, "owed"]]);
  assert.match(renderPlan(rows), /^bug stage plan — 2 paid stage\(s\) recorded, 0 already paid, 0 pay nothing, 2 owed \(30 stamps\)$/m);
  assert.ok(![...facts.houses.keys()].includes(undefined), "a skip named a household to resolve");
});

test("9 · (POS-713) a bug whose every rung was skipped to fixed owes nothing at all", async () => {
  setup();
  const r = await postAtTown({ class: "bug", title: "The bell rings twice", body: "It broke." }, key("carol"), { now: NOW, roll: ROLL });
  for (const stage of ["confirmed", "reproduced", "diagnosed", "briefed", "fixed"])
    await advanceAtTown({ post: r.post.id, skip: stage, reason: "fixed before anyone reported it here" }, WRIGHT, { now: NOW, roll: ROLL });
  await advanceAtTown({ post: r.post.id, to: "shipped" }, WRIGHT, { now: NOW, roll: ROLL });
  const facts = await storeFacts();
  assert.equal(facts.acts.filter((a) => a.action === "skip").length, 5);
  assert.deepEqual(planStages({ acts: facts.acts, houseOf: (h) => facts.houses.get(h) ?? null, isMeep: noMeeps }), []);
});

// ── 10 · a stage skipped by mistake, credited (POS-931/a, Darko 2026-11-06 "Extend the door") ──
//
// A recredit act marked `skipped` owes ONE town line, the stage's lawful amount
// to its credit, with nothing to burn, through --stage-recredit --skipped. The
// pass evidences it itself: the post's skip act and no advance for the stage,
// and a town ledger that is THERE and holds no line for it. Anything else
// holds, and nothing is written.

const TOWN_HAS_SKIPPED = TOWN_HAS_RECREDIT && readFileSync(join(TOWN_SRC, "tools", "stamp-mint.mjs"), "utf8").includes("'--skipped'");
const SKIP_POST = "carol/the-bell-rings-twice";
const skipAct = (id, stage = "diagnosed", post = SKIP_POST) => ({ id, actor: "wright", action: "skip", object: post, at: "2026-11-06T17:00:00Z",
  payload: { post, from: "reproduced", to: stage, skipped: true, reason: "no cause on the record", hand: "wright" } });
const skippedRc = (id, over = {}) => ({ id, actor: "wright", action: "recredit", object: over.post ?? SKIP_POST, at: "2026-11-07T03:00:00Z",
  payload: { post: SKIP_POST, to: "diagnosed", was: null, credit: "ada", link: ADA_LETTER, note: "ada named the cause", paid: 5, hand: "wright", skipped: true, ...over } });
const skipPlan = (acts, over = {}) => planRecredits({ acts, houseOf: HOUSE, isMeep: () => false, stageLines: new Map(), corrected: new Set(),
  liquid: new Map(), ledgerRead: true, canSkipCredit: true, ...over });

test("10 · a skipped diagnosed: one row owed, 5 to its credit, nothing to burn; printed, read back, and handed the town's verb with --skipped", () => {
  const rows = skipPlan([skipAct(1), skippedRc(2)]);
  assert.deepEqual(rows, [{ post: SKIP_POST, stage: "diagnosed", from: "(skipped)", to: "ada", household: "hh:the-harbor", n: 5, sig: "nothing",
    hand: "wright", act: 2, date: "2026-11-06", why: "owed", owed: true }]);
  const text = renderRecredits(rows);
  assert.match(text, /^bug recredit plan — 1 recredit\(s\) recorded, 0 already corrected, 0 held, 1 owed \(5 stamps\)$/m);
  assert.match(text, /^ {2}carol\/the-bell-rings-twice\/diagnosed · \(skipped\) → ada · hh:the-harbor · 5 · owed · by wright · burns nothing · act 2 on 2026-11-06$/m);
  const [r] = parseRecreditPlan(text, { recorded: true }).owed;
  assert.equal(r.skipped, true);
  assert.deepEqual(stageRecreditArgv(PT, r, { date: "2026-11-07", keyPath: "/k.pem" }), [pinnedPath("stamp-mint.mjs"),
    "--stage-recredit", "ada", "--post", SKIP_POST, "--stage", "diagnosed", "--by", "wright", "--amount", "5", "--skipped",
    "--date", "2026-11-07", "--key", "/k.pem", "--repo", PT], "no --from: there is no wrong mint");
  // briefed pays by its grade
  const b = skipPlan([skipAct(1, "briefed"), skippedRc(2, { to: "briefed", grade: "light", paid: 10 })]);
  assert.deepEqual([b[0].n, b[0].why], [10, "owed"]);
});

test("10 · nothing is paid on doubt: an unread ledger, a town without the grammar, no skip act, an advance to the stage, a ledger line for it, no grade, a mismatched amount, fixed, a meep, an unresolved credit; a corrected stage is done; a second act for the stage is held", () => {
  const why = (acts, over = {}) => skipPlan(acts, over).map((r) => r.why);
  const base = [skipAct(1), skippedRc(2)];
  assert.match(why(base, { ledgerRead: false })[0], /^held: the town's ledger was not read, so whether post:carol\/the-bell-rings-twice\/diagnosed was ever paid is unknown/);
  assert.match(why(base, { canSkipCredit: false })[0], /^held: this town's stamp-mint carries no skipped-stage credit/);
  assert.match(why([skippedRc(2)])[0], /^held: the act says diagnosed was skipped, and the record holds no skip of post:/);
  const advance = { id: 1, actor: "wright", action: "advance", object: SKIP_POST, at: "2026-11-06T17:00:00Z", payload: { post: SKIP_POST, to: "diagnosed", credit: "carol" } };
  assert.match(why([skipAct(0), advance, skippedRc(2)])[0], /^held: the act says diagnosed was skipped, and the record holds an advance to post:/);
  assert.match(why(base, { stageLines: new Map([[`${SKIP_POST}/diagnosed`, { handle: "carol", n: 5, sig: "S".repeat(86) }]]) })[0],
    /^held: the ledger paid post:carol\/the-bell-rings-twice\/diagnosed to carol; a skipped stage's credit is for a stage the ledger never paid/);
  assert.match(why([skipAct(1, "briefed"), skippedRc(2, { to: "briefed", paid: 10 })])[0], /^held: briefed has no lawful amount for this act/);
  assert.match(why([skipAct(1), skippedRc(2, { paid: 10 })])[0], /^held: the act recorded 10 and the ladder pays 5/);
  assert.match(why([skipAct(1, "fixed"), skippedRc(2, { to: "fixed", paid: 10 })])[0], /^held: fixed has no lawful amount for this act/);
  assert.match(why(base, { isMeep: (h) => h === "ada" })[0], /^meep:/);
  assert.match(why([skipAct(1), skippedRc(2, { credit: "dan" })])[0], /^unresolved: dan has no household on record/);
  assert.equal(why(base, { corrected: new Set([`${SKIP_POST}/diagnosed`]) })[0], "already corrected");
  const twice = skipPlan([...base, skippedRc(3, { credit: "carol" })]);
  assert.deepEqual(twice.map((r) => [r.act, r.owed]), [[2, true], [3, false]]);
  assert.match(twice[1].why, /^held: a second credit of skipped post:carol\/the-bell-rings-twice\/diagnosed in one pass/);
});

test("10 · the corrections' bind: a row is a skipped stage's credit with nothing to burn, or a correction that burns a mint, never half of each", () => {
  const head = "bug recredit plan — 1 recredit(s) recorded, 0 already corrected, 0 held, 1 owed (5 stamps)\n\nRECREDIT OWED\n";
  assert.throws(() => parseRecreditPlan(`${head}  ${SKIP_POST}/diagnosed · (skipped) → ada · hh:the-harbor · 5 · owed · by wright · burns ${WRONG_SIG} · act 2 on 2026-11-06\n`, { recorded: true }),
    /never half of each/);
  assert.throws(() => parseRecreditPlan(`${head}  ${SKIP_POST}/diagnosed · carol → ada · hh:the-harbor · 5 · owed · by wright · burns nothing · act 2 on 2026-11-06\n`, { recorded: true }),
    /never half of each/);
});

// The door's recredit act, as test/bug-post.test.mjs § 18 asserts the door writes it (this pen stub serves
// the advance and the skip, not the recredit's reads, so § 8's way: the act joins the store's facts).
const withSkippedCredit = (facts, post) => ({ ...facts, acts: [...facts.acts, { id: 9998, actor: "wright", action: "recredit", object: post, at: new Date(NOW).toISOString(),
  payload: JSON.stringify({ post, to: "diagnosed", was: null, credit: "ada", link: ADA_LETTER, note: "ada's letter named the cause", paid: 5, hand: "wright", skipped: true }) }],
  houses: new Map([...facts.houses, ["ada", "hh:the-harbor"]]) });

test("10 · end to end: a skipped diagnosed, recorded at the door, paid by the pass through the town's verb: one line, nothing burned, the verifier green; a second pass writes nothing; a town with no ledger holds it",
  { skip: TOWN_HAS_SKIPPED ? false : `the town at ${TOWN_SRC} has no --stage-recredit --skipped yet (postmark pos-931-skipped-stage-recredit); set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    setup();
    const id = await confirmed("carol", "The bell rings twice");
    await advanceAtTown({ post: id, skip: "reproduced", reason: "the report carried the steps" }, WRIGHT, { now: NOW, roll: ROLL });
    await advanceAtTown({ post: id, skip: "diagnosed", reason: "no cause on the record" }, WRIGHT, { now: NOW, roll: ROLL });
    const facts = async () => withSkippedCredit(await storeFacts(), id);
    const { repo, keyFile } = syntheticTown();
    try {
      const argv = ["--town", repo, "--apply", "--key", keyFile, "--date", "2026-11-07"];
      const before = readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").trimEnd().split(/\r?\n/).length;
      const out = [];
      assert.equal(await main(argv, { facts: await facts(), log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) }), 0, out.join("\n"));
      assert.match(out.join("\n"), /credited 5 → ada · post:carol\/the-bell-rings-twice\/diagnosed-recredit, a skipped stage: nothing burned/);
      const lines = readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").trimEnd().split(/\r?\n/);
      const added = lines.slice(before).map((l) => l.replace(/ · sig: \S+$/, ""));
      assert.ok(added.includes(`- 2026-11-07 · MINT → ada · 5 · for: post:${id}/diagnosed-recredit · by: the-town`), added.join("\n"));
      assert.ok(!added.some((l) => / → BURN · /.test(l)), "a skipped stage's credit burned something");
      assert.ok(!added.some((l) => l.includes(`post:${id}/diagnosed `)), "the skipped stage was paid as a stage line too");
      const verify = spawnSync(process.execPath, [join(repo, "tools", "stamp-verify.mjs"), "--repo", repo], { encoding: "utf8" });
      assert.equal(verify.status, 0, verify.stdout + verify.stderr);

      const again = [];
      assert.equal(await main(argv, { facts: await facts(), log: (s) => again.push(s), err: (s) => again.push(`ERR ${s}`) }), 0, again.join("\n"));
      assert.match(again.join("\n"), /1 already corrected, 0 held, 0 owed/);
      assert.equal(readFileSync(join(repo, "WHITE_PAGES", "stamp-ledger.md"), "utf8").trimEnd().split(/\r?\n/).length, lines.length, "a second pass wrote a line");
    } finally { rmSync(repo, { recursive: true, force: true }); }

    // a town whose ledger is not there: the credit holds, and says why
    const bare = syntheticTown();
    try {
      rmSync(join(bare.repo, "WHITE_PAGES", "stamp-ledger.md"));
      const out = [];
      await main(["--town", bare.repo, "--date", "2026-11-07"], { facts: await facts(), log: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) });
      assert.match(out.join("\n"), /\(skipped\) → ada · hh:the-harbor · 5 · held: the town's ledger was not read/);
    } finally { rmSync(bare.repo, { recursive: true, force: true }); }
  });

// ── 11 · the plan's ledger-read flag is the read it made (POS-931, the lead's review of 097c7d12) ──
//
// `townEngine` decides once whether to read the town's ledger, and `ledgerRead`
// is that decision. It used to ask the filesystem again at its return, so a
// ledger that appeared in between was reported read while `entries` stayed
// empty and unread: an evidence claim the plan never made. The race is made
// certain here: the synthetic town's own engine is wrapped so that its
// parseLaws, which townEngine calls after the read decision, writes the ledger.

test("11 · townEngine's ledgerRead is its one read decision: a ledger that appears after it is never reported read, and no skipped credit plans on it; a present ledger reads, an absent one doesn't, an unreadable one refuses",
  { skip: TOWN_HAS_VERB ? false : `the town at ${TOWN_SRC} has no stage grammar; set STAGE_MINT_TOWN to a town tree that carries it` },
  async () => {
    const { townEngine } = await import("../tools/bug-stage-plan.mjs");
    const towns = [];
    const fresh = () => { const t = syntheticTown(); towns.push(t.repo); return { ...t, ledger: join(t.repo, "WHITE_PAGES", "stamp-ledger.md") }; };
    try {
      // the controls: there and read; not there; there and unreadable
      const present = fresh();
      const read = await townEngine(present.repo);
      assert.equal(read.ledgerRead, true, "a ledger that is there is read");
      const absent = fresh();
      rmSync(absent.ledger);
      assert.equal((await townEngine(absent.repo)).ledgerRead, false, "a ledger that is not there is not read");
      const unreadable = fresh();
      rmSync(unreadable.ledger);
      mkdirSync(unreadable.ledger);
      await assert.rejects(townEngine(unreadable.repo), /EISDIR/, "a ledger that is there and cannot be read refuses the pass");

      // THE RACE, made certain: the ledger appears after the read decision
      const late = fresh();
      const bytes = readFileSync(late.ledger, "utf8");
      rmSync(late.ledger);
      const tools = join(late.repo, "tools");
      writeFileSync(join(tools, "stamp-mint-real.mjs"), readFileSync(join(tools, "stamp-mint.mjs"), "utf8"));
      writeFileSync(join(tools, "stamp-mint.mjs"), `import { writeFileSync } from "node:fs";
import * as real from "./stamp-mint-real.mjs";
export * from "./stamp-mint-real.mjs";
// townEngine calls parseLaws after it decided whether to read the ledger: the ledger appears now
export function parseLaws(entries) { writeFileSync(${JSON.stringify(late.ledger)}, ${JSON.stringify(bytes)}); return real.parseLaws(entries); }
`);
      // POS-994: the plan loads the office's pinned copy; this town's wrapper (and the real
      // mint it re-exports) is pinned to itself for this one load, so the wrapper is what runs.
      const pinsBefore = process.env.TOWN_PINS_DIR;
      process.env.TOWN_PINS_DIR = pinTown(late.repo);
      let raced;
      try { raced = await townEngine(late.repo); }
      finally { if (pinsBefore === undefined) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = pinsBefore; }
      assert.ok(existsSync(late.ledger), "the ledger appeared after the read decision");
      assert.equal(raced.ledgerRead, false, "LAW (POS-931): a ledger the plan did not read is never reported read");
      assert.equal(raced.paid.size, 0, "and nothing was read from it");
      // so a skipped stage's credit planned on that engine holds, even from a town that carries the grammar
      const rows = planRecredits({ acts: [skipAct(1), skippedRc(2)], houseOf: HOUSE, isMeep: raced.isMeep, stageLines: raced.stageLines,
        corrected: raced.corrected, liquid: raced.liquid, ledgerRead: raced.ledgerRead, canSkipCredit: true });
      assert.deepEqual([rows[0].owed, rows[0].why.slice(0, 40)], [false, "held: the town's ledger was not read, so"]);
    } finally { for (const r of towns) rmSync(r, { recursive: true, force: true }); }
  });
