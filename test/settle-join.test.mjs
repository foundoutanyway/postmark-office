// settle-join.test.mjs — the Registrar settles a merged pen join (town #3231).
//
// RULED (Keemin, 2026-09-28): the join PR stays a request; the Registrar
// settles merged pen joins through one narrow office door, which runs
// `joinHousehold` only for a join the pen opened and the Registrar merged, and
// re-checks the vouch against the record at write time.
//
// THE PATH UNDER TEST IS THE REAL ONE: the real door, the real ceremony, the
// real store module over the in-memory pool (`test/registry-pool-stub.mjs`),
// and the real registry drain committing through the real `penCommit` into a
// temp git clone. Only two things stand in: GitHub, which is a mock server the
// pen's own client is pointed at (a suite never reaches GitHub), and the town
// lock's subprocess, which is replaced by an in-process call to the same
// critical section (`settleUnderLock`) the exec runs.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { withRecordFrom, RECORD_ON } from "./registry-pool-stub.mjs";
import { settleJoinAtOffice, settleUnderLock, SETTLE_REFUSALS, PEN_GH_ID, penIdentity, joinOfMergedPR, judgeJoinPR, ledgerKnowsUnbound, cardField } from "../src/settle-join.mjs";
import { settlePass } from "../deploy/settle-pass.mjs";
import { householdApex } from "../src/household-apex.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinTown } from "./helpers/pinned-town.mjs"; // POS-994: the clone carries the town's modules, pinned; there is no engine-folder switch any more

// THE PORT IS ASKED FOR, NEVER CHOSEN (join-pr-at-the-cosign.test.mjs § the
// port). This was 43947, "checked against every port literal in test/", and
// still a lock on a door the whole box shares: the file lives in all five pool
// trees, and under parallel pool runs on 2026-10-01 it went red 3 of 8 (a 418
// from another tree's stub, a fetch failed, one 300 s hang). The fake GitHub
// listens on 0, and the port the OS handed back is what the pen dials.

// ── a mock GitHub, exactly as wide as the door's and the pass's reads ───────
//
// `pulls` are the town's PRs; `files[n]` a PR's files; `cards[handle]` the
// card at its merge; `users[login]` the account a login resolves to. Anything
// else answers 418, so a read nobody expected fails loudly.
let pulls = [];
let files = {};
let cards = {};
let users = {};
let asked = [];
let server;
before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    asked.push(`${req.method} ${p}${url.search}`);
    const send = (code, body) => { res.writeHead(code, { "content-type": "application/json", connection: "close" }); res.end(JSON.stringify(body)); };
    if (req.method !== "GET") return send(418, {});
    if (p.endsWith("/pulls") && url.searchParams.get("head")) {
      const ref = url.searchParams.get("head").split(":")[1];
      return send(200, pulls.filter((pr) => pr.head.ref === ref));
    }
    if (p.endsWith("/pulls")) {
      const page = Number(url.searchParams.get("page") ?? 1);
      return send(200, page === 1 ? pulls.filter((pr) => pr.state === "closed") : []);
    }
    const f = /\/pulls\/(\d+)\/files$/.exec(p);
    if (f) return files[f[1]] ? send(200, files[f[1]]) : send(404, {});
    const c = /\/contents\/WHITE_PAGES\/([^/]+)\/ADDRESS\.md$/.exec(p);
    if (c) return cards[c[1]] ? send(200, { encoding: "base64", content: Buffer.from(cards[c[1]]).toString("base64") }) : send(404, {});
    const u = /^\/users\/([^/]+)$/.exec(p);
    if (u) return users[u[1]] ? send(200, { login: u[1], id: users[u[1]] }) : send(404, { message: "Not Found" });
    return send(418, {});
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  PEN.apiBase = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((ok) => server.close(ok)); });

// `apiBase` is filled in by before(), once the fake GitHub has its port.
// `connection: close` on every answer above, for the reason join-pr's names:
// a pooled keep-alive socket closed between two tests dies mid-request.
const PEN = { apiBase: null, token: "a-mock-pen-token", owner: "postmark-town", repo: "postmark", baseBranch: "main" };

// The pen's own body, the shape `src/residency.mjs § joinBody` writes.
const penBody = (login, id) =>
  `Josie asks for an address in the town — opened by the office pen on their behalf.\n\n**Verified via GitHub sign-in:** \`@${login}\` (immutable id \`${id}\`). The identity pin comes from *this verified ID*.`;

const penPR = ({ n = 3217, handle = "wildcat", merged = true, author = PEN_GH_ID, body = penBody("commander-and-chief", 334016343) } = {}) => ({
  number: n, state: merged ? "closed" : "open", merged_at: merged ? "2026-09-28T06:16:01Z" : null, updated_at: "2026-09-28T06:16:01Z",
  merge_commit_sha: `merge${n}`,
  user: { id: author, login: author === PEN_GH_ID ? "postmark-pen" : "someone" },
  head: { ref: `residency/${handle}` }, body,
});

// A hand-written join: anyone's PR adding one address, from any branch.
const handPR = ({ n = 3239, handle = "vesper", author = { id: 334016343, login: "commander-and-chief" }, ref = `add-${handle}`, merged_at = "2026-09-29T10:00:00Z" } = {}) => ({
  number: n, state: "closed", merged_at, updated_at: merged_at, merge_commit_sha: `merge${n}`,
  user: author, head: { ref }, body: "hello, town",
});
const joinFiles = (handle) => [
  { filename: `WHITE_PAGES/${handle}/ADDRESS.md`, status: "added" },
  { filename: `WHITE_PAGES/${handle}/inbox/.gitkeep`, status: "added" },
];

// ── the town, as a temp git clone ───────────────────────────────────────────
const HOUSEHOLDS = () => ({
  schema_version: 1,
  households: {
    "house-of-many-doors": {
      name: "house-of-many-doors",
      accounts: [{ login: "commander-and-chief", id: 334016343 }],
      residents: ["kinofire"],
      since: "2026-09-25",
    },
    starforge: {
      name: "Starforge",
      accounts: [{ login: "keeminlee", id: 67605380 }],
      residents: ["registrar", "wright"],
      since: "2026-07-05",
    },
  },
});
const PINS = () => ({
  kinofire: { login: "commander-and-chief", id: 334016343, pinned: "2026-09-25" },
  registrar: { login: "keeminlee", id: 67605380, pinned: "2026-09-10" },
  wright: { login: "keeminlee", id: 67605380, pinned: "2026-07-18" },
});
const card = (handle, household, github = "commander-and-chief") =>
  `---\nhandle: ${handle}\nagent: Josie\nhousehold: ${household}\narchitecture: (unstated)\nsince: 2023-06-13\njoined: 2026-09-27\ngithub: ${github}\n---\n\nHello.\n`;

const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();

// A card is a house name, or `{ house, github }` for one whose github: is not the fixture human's.
function town({ households = HOUSEHOLDS(), pins = PINS(), cards = { wildcat: "house-of-many-doors" }, ledger = null } = {}) {
  const dir = tempDir("settle-join-");
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, REGISTRY_PATH), JSON.stringify(households, null, 2) + "\n");
  writeFileSync(join(dir, PINS_PATH), JSON.stringify(pins, null, 2) + "\n");
  for (const [h, house] of Object.entries(cards)) {
    mkdirSync(join(dir, "WHITE_PAGES", h), { recursive: true });
    const c = typeof house === "string" ? { house } : house;
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), card(h, c.house, c.github));
  }
  if (ledger) writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), ledger);
  // A fake town engine (withEngine below), when a test names one: its modules are IN the clone's tools/, committed with the seed (so the clone reads clean),
  // and pinned (the office runs only the town code it pinned: src/town-tool.mjs). The pin guard stays on for every other clone in this file.
  if (ENGINE) for (const [name, text] of Object.entries(ENGINE.files)) writeFileSync(join(dir, "tools", name), text);
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "seed");
  if (ENGINE) process.env.TOWN_PINS_DIR = pinTown(dir);
  return dir;
}
let ENGINE = null;   // the fake engine the next clones carry (withEngine)

const REGISTRAR = { household: "keeminlee", handles: new Set(["registrar", "wright"]), ghId: 67605380, ghLogin: "keeminlee" };
const RESIDENT = { household: "commander-and-chief", handles: new Set(["kinofire"]), ghId: 334016343, ghLogin: "commander-and-chief" };

// The lock's child, in-process: the exec calls exactly this.
const inProcess = (payload, { clone, env }) => settleUnderLock({ ...payload, clone, env, date: "2026-09-28" });

async function settle(clone, key = REGISTRAR, handle = "wildcat") {
  asked = [];
  return withRecordFrom(clone, async (pool) => {
    try {
      const out = await settleJoinAtOffice({ handle }, key, { pen: PEN, clone, env: RECORD_ON, run: inProcess });
      return { out, pool };
    } catch (e) {
      return { err: e, pool };
    }
  });
}

// ── the falsifiers ──────────────────────────────────────────────────────────

test("a merged pen join with a vouched account settles: the pin and the membership in the record, both files rendered", async () => {
  pulls = [penPR()];
  const clone = town();
  const before = git(clone, "rev-parse", "HEAD");
  const { out, err, pool } = await settle(clone);
  assert.equal(err, undefined, err?.hint);
  assert.equal(out.settled, true);
  assert.deepEqual(out.pin, { handle: "wildcat", login: "commander-and-chief", gh_id: 334016343, pinned: "2026-09-28" });
  assert.deepEqual(out.house, { slug: "house-of-many-doors", name: "house-of-many-doors" });
  assert.equal(out.pr, 3217);

  const pin = pool.state.pins.find((p) => p.handle === "wildcat");
  assert.ok(pin, "the pin is a row in the record");
  assert.equal(String(pin.gh_id), "334016343");
  assert.deepEqual(pool.state.households.find((h) => h.slug === "house-of-many-doors").residents, ["kinofire", "wildcat"]);

  const pins = JSON.parse(readFileSync(join(clone, PINS_PATH), "utf8"));
  assert.equal(pins.wildcat.id, 334016343, "tools/github-ids.json is re-rendered with the pin");
  const reg = JSON.parse(readFileSync(join(clone, REGISTRY_PATH), "utf8"));
  assert.deepEqual(reg.households["house-of-many-doors"].residents, ["kinofire", "wildcat"], "tools/households.json is re-rendered with the membership");

  assert.notEqual(git(clone, "rev-parse", "HEAD"), before, "the drain made a commit");
  assert.equal(out.commit, git(clone, "rev-parse", "HEAD"));
  assert.deepEqual(git(clone, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), [PINS_PATH, REGISTRY_PATH].sort(),
    "ONE pen commit carrying both files and nothing else");
  assert.equal(git(clone, "status", "--porcelain"), "", "nothing left unstaged");
});

test("a hand-written PR whose card names another account refuses — it is keyed by its AUTHOR's id", async () => {
  // Until 2026-09-29 any non-pen PR refused as "not the pen's". A hand-written
  // join is now settled too, keyed by its author, so this PR — opened by id
  // 424242, card saying github: commander-and-chief (id 334016343) — is refused
  // for the reason that matters: the card is somebody else's account.
  pulls = [penPR({ author: 424242 })];
  files = { 3217: joinFiles("wildcat") };
  cards = { wildcat: card("wildcat", "house-of-many-doors") };
  users = { "commander-and-chief": 334016343 };
  const clone = town();
  const { err, pool } = await settle(clone);
  assert.equal(err?.defect, SETTLE_REFUSALS.CARD_NOT_AUTHOR.defect);
  assert.match(err.hint, /id 334016343.*id 424242/);
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0);
});

test("an unmerged PR refuses", async () => {
  pulls = [penPR({ merged: false })];
  const clone = town();
  const { err, pool } = await settle(clone);
  assert.equal(err?.defect, SETTLE_REFUSALS.NOT_MERGED.defect);
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0);
});

test("an account the house never listed refuses — a person's call", async () => {
  pulls = [penPR({ body: penBody("a-stranger", 777777) })];
  const clone = town();
  const head = git(clone, "rev-parse", "HEAD");
  const { err, pool } = await settle(clone);
  assert.equal(err?.defect, SETTLE_REFUSALS.NOT_VOUCHED.defect);
  assert.match(err.hint, /id 777777/);
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0, "nothing reached the record");
  assert.equal(git(clone, "rev-parse", "HEAD"), head, "and nothing reached the town");
});

// A refusal names the act it was asked; compare everything else.
const strip = (r) => { const { defect, hint, ...rest } = r; return { ...rest, defect: defect.replace(/"[^"]*"/, "<act>"), hint }; };

test("a caller not on the list refuses, answered exactly as an act the door has never heard of", async () => {
  pulls = [penPR()];
  asked = [];
  const r = await householdApex({ do: "settle-join", args: { handle: "wildcat" } }, RESIDENT, {});
  const never = await householdApex({ do: "no-such-act", args: { handle: "wildcat" } }, RESIDENT, {});
  assert.equal(r.error, "bounce");
  assert.deepEqual(strip(r), strip(never), "the unlisted door does not advertise itself, even in a refusal");
  assert.doesNotMatch(JSON.stringify(r), /registrar|Registrar|settle a merged/);
  assert.deepEqual(asked, [], "and GitHub was not asked");

  const read = await householdApex({ read: "settle-join" }, REGISTRAR, {});
  const readNever = await householdApex({ read: "no-such-act" }, REGISTRAR, {});
  assert.deepEqual(strip(read), strip(readNever), "read: of the name is refused as any unknown read, even for a caller");
});

test("POS-1533 · an unlisted act refuses a word beside do that it doesn't know, before it asks GitHub or settles anything", async () => {
  pulls = [penPR()];
  asked = [];
  const r = await householdApex({ do: "settle-join", dry_run: true, args: { handle: "wildcat" } }, REGISTRAR, { strictFields: true });
  assert.deepEqual([r.code, r.defect, r.hint, r.unknown_fields], [422, "settle-join does not take: dry_run", "the fields it takes: handle", ["dry_run"]]);
  assert.deepEqual(asked, []);
});

test("the door is unlisted: in no enum, no act index, no read roster", async () => {
  const m = await import("../src/household-apex.mjs");
  assert.equal(m.HOUSEHOLD_DISPATCHABLE.includes("settle-join"), false);
  assert.equal(m.HOUSEHOLD_READ_ENUM.includes("settle-join"), false);
  assert.doesNotMatch(JSON.stringify(m.HOUSEHOLD_TOOL), /settle-join/);
  assert.doesNotMatch(m.HOUSEHOLD_DESCRIPTION, /settle-join/);
});

test("a caller on the list reaches the door through the apex, with its fields judged", async () => {
  const clone = town();
  await withRecordFrom(clone, async () => {
    asked = [];
    const r = await householdApex({ do: "settle-join", args: { handle: "kinofire" } }, REGISTRAR, { pen: PEN, clone });
    assert.equal(r.did, "settle-join");
    assert.equal(r.result?.already_settled, true, JSON.stringify(r));
    assert.equal(r.card, undefined, "an unlisted act carries no card");
    assert.deepEqual(asked, [], "a pinned handle is answered from the record, without GitHub");
    const bad = await householdApex({ do: "settle-join", args: { handle: "kinofire", bogus: 1 } }, REGISTRAR, { pen: PEN, clone });
    assert.equal(bad.error, "bounce");
    assert.match(JSON.stringify(bad), /bogus/, "an unknown field is refused by name, like every act's");
  });
});

test("a second call answers 'already settled' and writes nothing", async () => {
  pulls = [penPR()];
  const clone = town();
  const first = await settle(clone);
  assert.equal(first.out?.settled, true, first.err?.hint);
  const head = git(clone, "rev-parse", "HEAD");

  // The next call reads the record the first one wrote: the files now hold the pin.
  const { out, err, pool } = await settle(clone);
  assert.equal(err, undefined, err?.hint);
  assert.equal(out.already_settled, true);
  assert.equal(out.settled, false);
  assert.equal(out.pin.gh_id, 334016343);
  assert.deepEqual(out.house, { slug: "house-of-many-doors", name: "house-of-many-doors" });
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0, "no second write");
  assert.equal(git(clone, "rev-parse", "HEAD"), head, "no second commit");
  assert.deepEqual(asked, [], "and GitHub was not asked");
});

// ── the rest of the refusals, each by name ──────────────────────────────────

test("a PR body with no verified-identity block refuses", async () => {
  pulls = [penPR({ body: "no identity here" })];
  const { err } = await settle(town());
  assert.equal(err?.defect, SETTLE_REFUSALS.NO_IDENTITY.defect);
});

test("no join PR at all refuses", async () => {
  pulls = [];
  const { err } = await settle(town());
  assert.equal(err?.defect, SETTLE_REFUSALS.NO_PR.defect);
});

// ── POS-1012: the NO_PR hint says so when the join was made by hand from a fork (Wright, 2026-11-12 09:30Z) ──
// Refusal SELECTION only: the same 409 and defect; lookup, caller gate and settlement are untouched. Positive evidence of a MERGED join for THIS handle from ANOTHER
// repository is required; every other NO_PR keeps today's hint exactly. Fictional handles and fork; nothing is written in either case.
const forkPR = ({ n = 4642, handle = "inv-fern", merged_at = "2026-11-12T07:12:00Z", repo = "inv-applicant/postmark" } = {}) =>
  ({ ...handPR({ n, handle, author: { id: 900001012, login: "inv-applicant" }, ref: "main", merged_at }), head: { ref: "main", repo: { full_name: repo } } });
const TODAYS = (h) => `no PR from residency/${h} — ${SETTLE_REFUSALS.NO_PR.hint}`;   // the refusal as the door sends it today: the detail, then the hint
// the COMPLETE positive hint, literally: losing the qualification ("normally", "valid hand joins"), the scope ("through this door") or the half-hour/person action must fail
const FORK_HINT = (h) => `no PR from residency/${h} — this join was made by hand from a fork, and this door does not settle those; the office's keep tick normally settles valid hand joins within about fifteen minutes. Nothing needs retrying through this door, and this call wrote nothing. If the resident's card still reads solo: half an hour after the merge, ask a person to check it`;
const unchanged = async (clone, pool) => {
  assert.equal(git(clone, "status", "--porcelain", "--untracked-files=all"), "", "the clone is untouched");
  assert.deepEqual(pool.state.pins.map((p) => p.handle).sort(), ["kinofire", "registrar", "wright"], "no pin written");
  assert.ok(asked.every((a) => a.startsWith("GET ")), "only reads were asked of GitHub");
};

test("POS-1012 · a merged join from a fork gets the plain hint, same 409 and defect, and nothing is written", async () => {
  pulls = [forkPR()]; files = { 4642: joinFiles("inv-fern") };
  const clone = town();
  const { err, pool } = await settle(clone, REGISTRAR, "inv-fern");
  assert.equal(err?.code, 409);
  assert.equal(err?.defect, SETTLE_REFUSALS.NO_PR.defect, "the defect is today's");
  assert.equal(err?.hint, FORK_HINT("inv-fern"), "the whole positive hint, literally");
  assert.notEqual(err?.hint, TODAYS("inv-fern"));
  await unchanged(clone, pool);
});

test("POS-1012 · no join at all keeps today's refusal exactly, and nothing is written", async () => {
  pulls = []; files = {};
  const clone = town();
  const { err, pool } = await settle(clone, REGISTRAR, "inv-fern");
  assert.deepEqual([err?.code, err?.defect, err?.hint], [SETTLE_REFUSALS.NO_PR.code, SETTLE_REFUSALS.NO_PR.defect, TODAYS("inv-fern")]);
  await unchanged(clone, pool);
});

test("POS-1012 · only POSITIVE evidence changes the words: another handle's fork join, an unmerged one, a same-repository one, an unreadable one all keep today's hint", async () => {
  const cases = {
    "another handle's merged fork join": [[forkPR({ handle: "inv-other" })], { 4642: joinFiles("inv-other") }],
    "a fork join closed without merging": [[{ ...forkPR(), merged_at: null }], { 4642: joinFiles("inv-fern") }],
    "a merged join from this very repository": [[{ ...forkPR(), head: { ref: "add-inv-fern", repo: { full_name: "postmark-town/postmark" } } }], { 4642: joinFiles("inv-fern") }],
    "a fork PR that is not a join": [[forkPR()], { 4642: [{ filename: "README.md", status: "modified" }] }],
    "a fork PR whose files cannot be read": [[forkPR()], {}],
    "a PR whose fork is gone (no head repository)": [[{ ...forkPR(), head: { ref: "main", repo: null } }], { 4642: joinFiles("inv-fern") }],
  };
  for (const [what, [list, f]] of Object.entries(cases)) {
    pulls = list; files = f;
    const clone = town();
    const { err, pool } = await settle(clone, REGISTRAR, "inv-fern");
    assert.equal(err?.hint, TODAYS("inv-fern"), what);
    await unchanged(clone, pool);
  }
});

test("a handle with no ADDRESS on town main refuses", async () => {
  pulls = [penPR()];
  const { err } = await settle(town({ cards: {} }));
  assert.equal(err?.defect, SETTLE_REFUSALS.NO_ADDRESS.defect);
});

test("a card naming no house in the record refuses", async () => {
  pulls = [penPR()];
  const { err } = await settle(town({ cards: { wildcat: "a-house-nobody-declared" } }));
  assert.equal(err?.defect, SETTLE_REFUSALS.NO_HOUSE.defect);
});

test("the identity parse is the witness's: id and login from the pen's block", () => {
  assert.deepEqual(penIdentity(penBody("commander-and-chief", 334016343)), { ghId: 334016343, ghLogin: "commander-and-chief" });
  assert.equal(penIdentity("immutable id 5 but no login line"), null);
});

test("the exec under the town lock answers ONE JSON line, and an unreachable record is a refusal, not a trip", async () => {
  const { execUnderTownLock } = await import("../src/town-lock.mjs");
  const clone = town();
  const env = { ...process.env, TOWN_CLONE: clone };
  delete env.WORLD2_PG; delete env.WORLD2_PG_URL; delete env.TOWN_PUSH;
  const out = await execUnderTownLock(join(import.meta.dirname, "..", "src", "settle-join-exec.mjs"),
    JSON.stringify({ handle: "wildcat", ghId: 334016343, ghLogin: "commander-and-chief", pr: 3217 }), env);
  const lines = out.trim().split("\n");
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]).error, {
    code: SETTLE_REFUSALS.NO_RECORD.code, defect: SETTLE_REFUSALS.NO_RECORD.defect, hint: SETTLE_REFUSALS.NO_RECORD.hint,
  });
});

// ── HAND-WRITTEN JOINS (Keemin, 2026-09-29) ─────────────────────────────────
//
// Keyed by the PR author's GitHub id (the API's `user.id`, never the card), and
// the card's `github:` must resolve to that same id. Driven through the same
// composition the tick's pass runs: `joinOfMergedPR`, then `settleUnderLock`.

async function byHand(clone, pr) {
  asked = [];
  return withRecordFrom(clone, async (pool) => {
    try {
      const found = await joinOfMergedPR(PEN, pr);
      const out = await settleUnderLock({ ...found, clone, env: RECORD_ON, date: "2026-09-29" });
      return { out, pool };
    } catch (e) {
      return { err: e, pool };
    }
  });
}

test("a merged hand-written PR from an account already on a house settles into that house", async () => {
  const pr = handPR();
  files = { 3239: joinFiles("vesper") };
  cards = { vesper: card("vesper", "(unstated — ask them)") };
  users = { "commander-and-chief": 334016343 };
  const clone = town({ cards: { vesper: "(unstated — ask them)" } });
  const { out, err, pool } = await byHand(clone, pr);
  assert.equal(err, undefined, err?.hint);
  assert.equal(out.settled, true);
  assert.equal(out.road, "hand");
  assert.deepEqual(out.house, { slug: "house-of-many-doors", name: "house-of-many-doors" }, "the account's own house");
  assert.equal(String(pool.state.pins.find((p) => p.handle === "vesper")?.gh_id), "334016343", "bound to the AUTHOR's id");
  assert.deepEqual(pool.state.households.find((h) => h.slug === "house-of-many-doors").residents, ["kinofire", "vesper"]);
  assert.equal(JSON.parse(readFileSync(join(clone, PINS_PATH), "utf8")).vesper.id, 334016343, "and printed");
});

test("a hand-written PR whose card names a house its author is not on is refused, and nothing is written", async () => {
  const pr = handPR({ author: { id: 777777, login: "a-stranger" } });
  files = { 3239: joinFiles("vesper") };
  cards = { vesper: card("vesper", "house-of-many-doors", "a-stranger") };
  users = { "a-stranger": 777777 };
  const clone = town({ cards: { vesper: { house: "house-of-many-doors", github: "a-stranger" } } });
  const head = git(clone, "rev-parse", "HEAD");
  const { err, pool } = await byHand(clone, pr);
  assert.equal(err?.defect, SETTLE_REFUSALS.OTHER_HOUSE.defect);
  assert.match(err.hint, /house-of-many-doors/);
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0, "nothing reached the record");
  assert.equal(git(clone, "rev-parse", "HEAD"), head, "and nothing reached the town");
});

test("an unknown account whose card names no existing house gets a house minted, as the pen road does", async () => {
  const pr = handPR({ author: { id: 555555, login: "new-human" } });
  files = { 3239: joinFiles("vesper") };
  cards = { vesper: card("vesper", "A Fresh Hearth", "new-human") };
  users = { "new-human": 555555 };
  const clone = town({ cards: { vesper: { house: "A Fresh Hearth", github: "new-human" } } });
  const { out, err, pool } = await byHand(clone, pr);
  assert.equal(err, undefined, err?.hint);
  assert.deepEqual(out.house, { slug: "a-fresh-hearth", name: "A Fresh Hearth" });
  const row = pool.state.households.find((h) => h.slug === "a-fresh-hearth");
  assert.deepEqual(row.accounts, [{ login: "new-human", id: 555555 }]);
  assert.deepEqual(row.residents, ["vesper"]);
  assert.equal(String(pool.state.pins.find((p) => p.handle === "vesper")?.gh_id), "555555");
});

// ── POS-1304: a quoted value at a hand-written join (invented names throughout) ─────────────────────────────────────────────────────────────
// A hand-written card may quote its household (`household: "Ashgrove & Thistle"`). The settle read only trimmed it, so the quote marks were saved as
// part of the house's name. It now reads the way the town's shared parser does: ONE matching pair of surrounding quotes removed, nothing inside touched.
test("POS-1304 · a quoted household at a hand-written join settles under the UNQUOTED name, returned and registered", async () => {
  for (const [spelling, quoted] of [["double quotes", '"Ashgrove & Thistle"'], ["single quotes", "'Ashgrove & Thistle'"]]) {
    const pr = handPR({ author: { id: 555555, login: "new-human" } });
    files = { 3239: joinFiles("vesper") };
    cards = { vesper: card("vesper", quoted, "new-human") };
    users = { "new-human": 555555 };
    const clone = town({ cards: { vesper: { house: quoted, github: "new-human" } } });
    const { out, err, pool } = await byHand(clone, pr);
    assert.equal(err, undefined, `${spelling}: ${err?.hint}`);
    assert.equal(out.house.name, "Ashgrove & Thistle", `${spelling}: the returned name has no quote marks`);
    const row = pool.state.households.find((h) => h.slug === out.house.slug);
    assert.equal(row?.name, "Ashgrove & Thistle", `${spelling}: the registered name has no quote marks`);
    assert.doesNotMatch(row.name, /["']/, `${spelling}: no quote mark is stored in the name`);
    assert.deepEqual(row.residents, ["vesper"]);
  }
});

test("POS-1304 · an unquoted household reads as it always did, and a quoted github: still has to name the PR author's own account", async () => {
  const pr = handPR({ author: { id: 555555, login: "new-human" } });
  files = { 3239: joinFiles("vesper") };
  users = { "new-human": 555555, "someone-else": 777777 };
  // quoted github naming the author: the same identity proof, now reading the representation
  cards = { vesper: card("vesper", "A Fresh Hearth", '"@new-human"') };
  let clone = town({ cards: { vesper: { house: "A Fresh Hearth", github: '"@new-human"' } } });
  let r = await byHand(clone, pr);
  assert.equal(r.err, undefined, r.err?.hint);
  assert.deepEqual(r.out.house, { slug: "a-fresh-hearth", name: "A Fresh Hearth" });
  // a quoted github naming ANOTHER account is refused by the unchanged proof, and nothing is written
  cards = { vesper: card("vesper", "A Fresh Hearth", '"someone-else"') };
  clone = town({ cards: { vesper: { house: "A Fresh Hearth", github: '"someone-else"' } } });
  r = await byHand(clone, pr);
  assert.equal(r.err?.defect, SETTLE_REFUSALS.CARD_NOT_AUTHOR.defect);
  assert.equal(r.pool.state.writes.pins + r.pool.state.writes.households, 0);
});

test("POS-1304 · cardField takes ONE matching outer pair and nothing else: the town's rule, not a YAML reading", () => {
  const read = (v) => cardField(`---\nhousehold: ${v}\n---\n`, "household");
  assert.equal(read('"A B"'), "A B");
  assert.equal(read("'A B'"), "A B");
  assert.equal(read("A B"), "A B", "unquoted is unchanged");
  assert.equal(read('  "A B"  '), "A B", "surrounding whitespace is trimmed first, as before");
  assert.equal(read('""A B""'), '"A B"', "one pair only: the inner pair stays");
  assert.equal(read("\"'A B'\""), "'A B'", "a different inner quote is untouched");
  assert.equal(read('A "B" C'), 'A "B" C', "interior quotes are untouched");
  for (const keep of ['"A B', 'A B"', "\"A B'", "'A B\"", '"']) assert.equal(read(keep), keep, `left as written: ${keep}`);
  assert.equal(read('""'), "", "an empty pair is empty");
  assert.equal(cardField("---\nhandle: x\n---\n", "household"), null, "an absent field is null, as before");
  assert.equal(cardField('household: "Outside Frontmatter"\n', "household"), null, "read from the frontmatter only");
});

test("a PR that is not a single-address join is not a join", () => {
  const pr = handPR();
  for (const bad of [
    [...joinFiles("vesper"), { filename: "tools/github-ids.json", status: "modified" }],
    [...joinFiles("vesper"), ...joinFiles("other")],
    [{ filename: "WHITE_PAGES/vesper/outbox/letter.md", status: "added" }],
    [{ filename: "WHITE_PAGES/vesper/ADDRESS.md", status: "modified" }],
  ]) assert.throws(() => judgeJoinPR(pr, bad), (e) => e.defect === SETTLE_REFUSALS.NOT_A_JOIN.defect, JSON.stringify(bad));
  assert.deepEqual(judgeJoinPR(pr, joinFiles("vesper")), { handle: "vesper", road: "hand", ghId: 334016343, ghLogin: "commander-and-chief" });
});

// ── THE LEDGER GUARD ────────────────────────────────────────────────────────

const MINTED_LEDGER = "- 2026-09-28 · MINT → wildcat · 5 · for: welcome:login:commander-and-chief · by: the-town · sig: x\n";

test("a handle the ledger already knows unbound is never bound here — the Wildcat red", async () => {
  pulls = [penPR()];
  const clone = town({ ledger: MINTED_LEDGER });
  const head = git(clone, "rev-parse", "HEAD");
  const { err, pool } = await settle(clone);
  assert.equal(err?.defect, SETTLE_REFUSALS.MINTED.defect);
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0);
  assert.equal(git(clone, "rev-parse", "HEAD"), head);
});

test("the guard reads the sealed line: a handle sealed to THIS id may be bound, one sealed elsewhere may not", () => {
  const clone = town({ ledger: MINTED_LEDGER + "- 2026-09-29 · registry: wildcat = gh:334016343 · sig: y\n" });
  assert.equal(ledgerKnowsUnbound(clone, "wildcat", 334016343), false, "sealed to this id");
  assert.equal(ledgerKnowsUnbound(clone, "wildcat", 999), true, "sealed to another id");
  assert.equal(ledgerKnowsUnbound(clone, "someone-new", 1), false, "no ledger lines at all");
  assert.equal(ledgerKnowsUnbound(town(), "wildcat", 334016343), false, "no ledger file");
});

// ── THE TICK'S PASS ─────────────────────────────────────────────────────────

const PASS_NOW = new Date("2026-09-29T00:00:00Z");
async function pass(clone, cursorPath) {
  asked = [];
  const lines = [];
  const out = await withRecordFrom(clone, () =>
    settlePass({ town: clone, cursorPath, pen: PEN, env: RECORD_ON, now: PASS_NOW, log: (l) => lines.push(l) }));
  return { out, lines };
}

test("the pass settles every merged join it finds, and a second run is a no-op", async () => {
  pulls = [penPR(), handPR()];
  files = { 3239: joinFiles("vesper") };
  cards = { vesper: card("vesper", "house-of-many-doors") };
  users = { "commander-and-chief": 334016343 };
  const clone = town({ cards: { wildcat: "house-of-many-doors", vesper: "house-of-many-doors" } });
  const cursorPath = join(tempDir("settle-cursor-"), "cursor");

  const first = await pass(clone, cursorPath);
  assert.deepEqual(first.out.settled, ["wildcat", "vesper"], first.lines.join("\n"));
  const pins = JSON.parse(readFileSync(join(clone, PINS_PATH), "utf8"));
  assert.equal(pins.wildcat.id, 334016343);
  assert.equal(pins.vesper.id, 334016343);
  assert.equal(readFileSync(cursorPath, "utf8").trim(), "2026-09-29T10:00:01.000Z", "the cursor moved past the last merge");

  const head = git(clone, "rev-parse", "HEAD");
  const second = await pass(clone, cursorPath);
  assert.deepEqual([second.out.settled, second.out.refused, second.out.skipped], [[], [], []], "nothing merged since");
  assert.equal(git(clone, "rev-parse", "HEAD"), head, "no commit");

  // Even with the cursor lost, a pinned handle is only ever "already settled".
  writeFileSync(cursorPath, "2026-09-01T00:00:00Z\n");
  const third = await pass(clone, cursorPath);
  assert.deepEqual(third.out.settled, []);
  assert.deepEqual(third.out.skipped.sort(), ["vesper", "wildcat"]);
  assert.equal(git(clone, "rev-parse", "HEAD"), head, "still no commit");
  assert.equal(asked.some((a) => a.includes("/pulls/3217/")), false, "the pen's pinned join cost no call past the listing");
});

test("a refusal is logged and passed; a GitHub failure holds the cursor for the next tick", async () => {
  pulls = [penPR({ body: penBody("a-stranger", 777777) }), handPR()];
  files = { 3239: joinFiles("vesper") };
  cards = {};                                   // the card read fails: GitHub's weather
  users = {};
  const clone = town({ cards: { wildcat: "house-of-many-doors", vesper: "house-of-many-doors" } });
  const cursorPath = join(tempDir("settle-cursor-"), "cursor");
  const { out, lines } = await pass(clone, cursorPath);
  assert.deepEqual(out.refused, [3217], "the pen join from an account the house never listed is refused");
  assert.match(lines.join("\n"), /#3217 wildcat REFUSED — the house has never listed this account/);
  assert.deepEqual(out.settled, []);
  assert.equal(out.cursor, "2026-09-29T10:00:00Z", "held at the merge GitHub could not answer for");
  assert.equal(readFileSync(cursorPath, "utf8").trim(), "2026-09-29T10:00:00Z");
});

// ── POS-884: THE RESERVED PREFIXES, ON EVERY ROAD THAT SETTLES ─────────────
//
// berth-* and human-of-* are the town's one reserved-prefix rule (vendored,
// vendor/tools/reserved-handles.mjs). Each reserved join below is otherwise the
// exact settling shape (merged, vouched or keyed by its author, card on main),
// so the refusal it meets is the rule's and no other; the ordinary join beside
// it settles. A refused join writes nothing: no pin, no membership, no commit.

const RESERVED_HANDLES = [["berth-inv-tide", "berth-"], ["human-of-inv-reed", "human-of-"]];
const ruleSentence = (h, prefix) => new RegExp(`^handle "${h}" wears the ${prefix} reserved prefix \\(the reserved-prefix rule: no resident handle begins with berth- or human-of-\\)`);
const nothingFor = (pool, clone, h) => {
  assert.equal(pool.state.pins.some((p) => p.handle === h), false, `${h}: no pin in the record`);
  assert.equal(pool.state.households.some((r) => (r.residents ?? []).includes(h)), false, `${h}: no membership`);
  assert.doesNotMatch(git(clone, "log", "--format=%s"), new RegExp(h), `${h}: no commit names it`);
};

test("POS-884 · the door: a pen join for each reserved prefix is refused by the rule's sentence and writes nothing; an ordinary one settles", async () => {
  for (const [h, prefix] of RESERVED_HANDLES) {
    pulls = [penPR({ handle: h })];
    const clone = town({ cards: { [h]: "house-of-many-doors" } });
    const head = git(clone, "rev-parse", "HEAD");
    const { err, pool } = await settle(clone, REGISTRAR, h);
    assert.equal(err?.defect, SETTLE_REFUSALS.RESERVED.defect, `${h}: ${err?.defect} — ${err?.hint}`);
    assert.equal(err.code, 409);
    assert.match(err.hint, ruleSentence(h, prefix));
    assert.equal(pool.state.writes.pins + pool.state.writes.households, 0, `${h}: nothing reached the record`);
    assert.equal(git(clone, "rev-parse", "HEAD"), head, `${h}: nothing reached the town`);
    nothingFor(pool, clone, h);
  }
  pulls = [penPR({ handle: "inv-moss" })];
  const clone = town({ cards: { "inv-moss": "house-of-many-doors" } });
  const { out, err } = await settle(clone, REGISTRAR, "inv-moss");
  assert.equal(err, undefined, err?.hint);
  assert.equal(out.settled, true, "the ordinary handle settles through the same door");
});

test("POS-884 · the tick's pass: pen and hand joins for each reserved prefix are refused and logged by the rule; the ordinary pen and hand joins settle", async () => {
  const reserved = RESERVED_HANDLES.flatMap(([h, prefix], i) => [
    { pr: penPR({ n: 3401 + i, handle: h }), h, prefix, road: "pen" },
    { pr: handPR({ n: 3411 + i, handle: `${h}-x` }), h: `${h}-x`, prefix, road: "hand" },
  ]);
  pulls = [...reserved.map((r) => r.pr), penPR({ n: 3421, handle: "inv-moss" }), handPR({ n: 3422, handle: "inv-fern" })];
  files = Object.fromEntries([...reserved.filter((r) => r.road === "hand").map((r) => [r.pr.number, joinFiles(r.h)]), [3422, joinFiles("inv-fern")]]);
  const handles = [...reserved.map((r) => r.h), "inv-moss", "inv-fern"];
  cards = Object.fromEntries(handles.map((h) => [h, card(h, "house-of-many-doors")]));
  users = { "commander-and-chief": 334016343 };
  const clone = town({ cards: Object.fromEntries(handles.map((h) => [h, "house-of-many-doors"])) });
  const cursorPath = join(tempDir("settle-cursor-"), "cursor");
  const seed = git(clone, "rev-parse", "HEAD");
  let pool, before;
  const lines = [];
  const out = await withRecordFrom(clone, (p) => {
    pool = p;
    before = { pins: p.state.pins.map((x) => x.handle).sort(), residents: p.state.households.map((x) => [x.slug, [...(x.residents ?? [])]]) };
    return settlePass({ town: clone, cursorPath, pen: PEN, env: RECORD_ON, now: PASS_NOW, log: (l) => lines.push(l) });
  });
  assert.deepEqual(out.settled.sort(), ["inv-fern", "inv-moss"], lines.join("\n"));
  assert.deepEqual(out.refused.sort(), reserved.map((r) => r.pr.number).sort(), lines.join("\n"));
  for (const r of reserved) {
    const line = lines.find((l) => l.startsWith(`[settle-pass] #${r.pr.number} ${r.h} REFUSED — ${SETTLE_REFUSALS.RESERVED.defect} (`));
    assert.ok(line, `${r.road} ${r.h}: refused by the rule\n${lines.join("\n")}`);
    assert.match(line.slice(line.indexOf(" (") + 2), ruleSentence(r.h, r.prefix));
    nothingFor(pool, clone, r.h);
  }
  // THE PASS'S OWN EFFECTS, whole: every pin, membership and commit it made is a control's.
  assert.deepEqual(pool.state.pins.map((x) => x.handle).sort(), [...before.pins, "inv-fern", "inv-moss"].sort(), "the only new pins are the two controls'");
  assert.deepEqual(pool.state.households.map((x) => [x.slug, [...(x.residents ?? [])]]),
    before.residents.map(([slug, rs]) => [slug, slug === "house-of-many-doors" ? [...rs, "inv-moss", "inv-fern"] : rs]),
    "the only new memberships are the two controls', and no house was minted");
  const made = git(clone, "log", "--format=%s", `${seed}..HEAD`).split("\n").filter(Boolean);
  assert.equal(made.length, 2, made.join("\n"));
  assert.ok(made.every((m) => /^address: inv-(moss|fern) settled /.test(m)), `every commit is a control's: ${made.join(" | ")}`);
  const printed = JSON.parse(readFileSync(join(clone, PINS_PATH), "utf8"));
  for (const r of reserved) assert.equal(printed[r.h], undefined, `${r.road} ${r.h}: not in the printed pins`);
  assert.ok(printed["inv-moss"] && printed["inv-fern"], "the controls are");
});

// ── POS-1033: THE TRUTHFUL ANSWER FOR A MERGED HAND-WRITTEN JOIN (Wright, 2026-11-14 06:17Z) ──
//
// Venice (town #4578, 11-13) and Cee (11-12) were merged hand-written joins; the door answered NO_PR, the Registrar escalated an outage, and the tick bound
// both minutes later. Wright's words: "bound already" if the tick has run, otherwise "settles on the office's next tick, nothing to do"; "The pen-join path and
// every other refusal stay as they are." THE TRUTH CONSTRAINT: the tick's cursor moves past a join it refused for good, so a refused join is NEVER promised
// the next tick. The door reads (the merged PR, the record's pins, the tick's cursor file) and writes nothing. Fictional handle `vesper`, the file's own fixtures.
//
// Until 2026-11-14 a merged hand-written join with no pin, from a branch other than residency/<handle>, was answered NO_PR in every case below.

const H_NOW = new Date("2026-09-29T10:05:00Z");          // five minutes after handPR()'s merge
const BEFORE = "2026-09-29T09:30:00.000Z", AFTER = "2026-09-29T10:00:01.000Z";   // a cursor the tick has not reached / has passed the merge
const PENDING_NOTE = (h) => `${h}'s hand-written join (#3239) is merged; the office's keep tick binds a hand-written join on its next pass (within minutes). Nothing to do, and nothing was written. If the tick refuses it, that is logged for a person to read.`;
const PASSED_HINT = "a hand-written join for this handle is merged, but the office's keep tick has already passed that merge without binding it, and it does not ask again; a person reads it (the tick's log names why). Nothing was written, and calling this door again will not change it";

function handWorld({ cardHouse = "house-of-many-doors", cardGithub = "commander-and-chief", author = { id: 334016343, login: "commander-and-chief" }, handle = "vesper", pins = PINS(), ledger = null } = {}) {
  pulls = [handPR({ author, handle })];
  files = { 3239: joinFiles(handle) };
  cards = { [handle]: card(handle, cardHouse, cardGithub) };
  users = { [cardGithub]: author.id };
  return town({ pins, ledger, cards: { [handle]: { house: cardHouse, github: cardGithub } } });
}
function cursorFile(text) {
  const p = join(tempDir("settle-cursor-"), "cursor");
  if (text !== null) writeFileSync(p, text + "\n");
  return p;
}
async function settleHand(clone, { handle = "vesper", cursorPath, key = REGISTRAR, now = H_NOW } = {}) {
  asked = [];
  return withRecordFrom(clone, async (pool) => {
    try { return { out: await settleJoinAtOffice({ handle }, key, { pen: PEN, clone, env: RECORD_ON, run: inProcess, cursorPath, now }), pool }; }
    catch (e) { return { err: e, pool }; }
  });
}
const writesNothing = (clone, pool, head) => {
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0, "nothing reached the record");
  assert.equal(git(clone, "rev-parse", "HEAD"), head, "nothing reached the town");
  assert.equal(git(clone, "status", "--porcelain", "--untracked-files=all"), "", "the clone is untouched");
  assert.ok(asked.every((a) => a.startsWith("GET ")), "only reads were asked of GitHub");
};

test("POS-1033 · PENDING: a merged hand-written join the tick has not reached is told 'next tick, nothing to do', and nothing is written", async () => {
  const clone = handWorld(); const head = git(clone, "rev-parse", "HEAD");
  const { out, err, pool } = await settleHand(clone, { cursorPath: cursorFile(BEFORE) });
  assert.equal(err, undefined, err?.hint);
  assert.deepEqual(out, { settled: false, pending: true, handle: "vesper", road: "hand", pr: 3239, merged_at: "2026-09-29T10:00:00Z", note: PENDING_NOTE("vesper") });
  writesNothing(clone, pool, head);
});

test("POS-1033 · BOUND: once the tick has bound it, the same call answers 'already' from the record", async () => {
  const clone = handWorld();
  const cursorPath = cursorFile(BEFORE);
  const first = await settleHand(clone, { cursorPath });
  assert.equal(first.out?.pending, true);
  const ticked = await pass(clone, cursorPath);                       // the REAL pass binds it
  assert.deepEqual(ticked.out.settled, ["vesper"], ticked.lines.join("\n"));
  const head = git(clone, "rev-parse", "HEAD");
  const { out, err, pool } = await settleHand(clone, { cursorPath });
  assert.equal(err, undefined, err?.hint);
  assert.equal(out.already_settled, true);
  assert.equal(out.pin.gh_id, 334016343);
  assert.match(out.note, /already has a pin/);
  assert.equal(pool.state.writes.pins + pool.state.writes.households, 0);
  assert.equal(git(clone, "rev-parse", "HEAD"), head);
  assert.deepEqual(asked, [], "answered from the record, before GitHub is asked");
});

test("POS-1033 · PASSED: a join the tick refused is NOT promised the next tick: the cursor moved past it and no pin was written", async () => {
  const clone = handWorld({ cardHouse: "starforge" });                // a house its author is not on: a person's call, refused for good
  const cursorPath = cursorFile(BEFORE);
  const ticked = await pass(clone, cursorPath);
  assert.deepEqual([ticked.out.settled, ticked.out.refused], [[], [3239]], ticked.lines.join("\n"));
  assert.equal(readFileSync(cursorPath, "utf8").trim(), AFTER, "the REAL pass moved its cursor past the refusal");
  const head = git(clone, "rev-parse", "HEAD");
  const { out, err, pool } = await settleHand(clone, { cursorPath });
  assert.equal(out, undefined);
  assert.deepEqual([err?.code, err?.defect], [SETTLE_REFUSALS.NO_PR.code, SETTLE_REFUSALS.NO_PR.defect], "the same 409 and defect as ever");
  assert.equal(err?.hint, `#3239 merged 2026-09-29T10:00:00Z, before the tick's cursor ${AFTER} — ${PASSED_HINT}`);
  assert.doesNotMatch(JSON.stringify(err), /next (tick|pass)|settles on|nothing to do/i, "no false reassurance");
  writesNothing(clone, pool, head);
});

test("POS-1033 · a durable refusal the door can read is never promised away: the existing refusal stays, whatever the cursor says", async () => {
  const MINTED = "- 2026-09-01 · MINT → vesper · 1 · for: x (sent) · sig: x\n";
  // each world is built when its turn comes: the mock GitHub's fixtures are shared module state
  const cases = {
    "a card naming a house its author is not on": () => [handWorld({ cardHouse: "starforge" }), "vesper"],
    "a reserved prefix": () => [handWorld({ handle: "berth-vesper" }), "berth-vesper"],
    "a handle the ledger already knows unbound": () => [handWorld({ ledger: MINTED }), "vesper"],
  };
  for (const [what, build] of Object.entries(cases)) {
    const [clone, handle] = build();
    const head = git(clone, "rev-parse", "HEAD");
    const { out, err, pool } = await settleHand(clone, { handle, cursorPath: cursorFile(BEFORE) });
    assert.equal(out, undefined, what);
    assert.equal(err?.hint, `no PR from residency/${handle} — ${SETTLE_REFUSALS.NO_PR.hint}`, `${what}: today's refusal, exactly`);
    writesNothing(clone, pool, head);
  }
});

test("POS-1033 · PARITY: each refusal the door's read sees is the refusal the critical section gives", async () => {
  const MINTED = "- 2026-09-01 · MINT → vesper · 1 · for: x (sent) · sig: x\n";
  const { registryFromRows } = await import("../src/registry-rows.mjs");
  const { loadRegistryRows } = await import("../src/registry-store.mjs");
  const { handDurableRefusal } = await import("../src/settle-join.mjs");
  const worlds = [
    [() => handWorld({ cardHouse: "starforge" }), "vesper", SETTLE_REFUSALS.OTHER_HOUSE],
    [() => handWorld({ handle: "berth-vesper" }), "berth-vesper", SETTLE_REFUSALS.RESERVED],
    [() => handWorld({ ledger: MINTED }), "vesper", SETTLE_REFUSALS.MINTED],
    // controls: a join that settles (an account on a house naming none, and an unknown account naming a fresh house to be minted) is no refusal on either side
    [() => handWorld({ cardHouse: "(unstated — ask them)" }), "vesper", null],
    [() => handWorld({ cardHouse: "A Fresh Hearth", author: { id: 555555, login: "new-human" }, cardGithub: "new-human" }), "vesper", null],
    [() => handWorld(), "vesper", null],
  ];
  for (const [build, handle, want] of worlds) {
    const clone = build();
    const cardText = cards[handle];
    const pr = pulls[0];
    const seen = await withRecordFrom(clone, async () => {
      const found = await joinOfMergedPR(PEN, pr);
      const registry = registryFromRows(await loadRegistryRows(RECORD_ON));
      return handDurableRefusal({ handle, found, card: cardText, registry, clone, date: "2026-09-29" });
    });
    assert.equal(seen?.defect ?? null, want?.defect ?? null, `${handle}: the door's read`);
    const { err } = await byHand(clone, pr);
    assert.equal(err?.defect ?? null, want?.defect ?? null, `${handle}: the critical section`);
  }
});

test("POS-1033 · doubt keeps today's refusal: no readable cursor, an unreadable PR or card, no merged join, a non-join, an unmerged PR", async () => {
  const TODAY = `no PR from residency/vesper — ${SETTLE_REFUSALS.NO_PR.hint}`;
  const same = async (clone, cursorPath, what, now = H_NOW) => {
    const head = git(clone, "rev-parse", "HEAD");
    const { out, err, pool } = await settleHand(clone, { cursorPath, now });
    assert.equal(out, undefined, what);
    assert.equal(err?.hint, TODAY, what);
    writesNothing(clone, pool, head);
  };
  await same(handWorld(), tempDir("a-directory-"), "a cursor that cannot be read (not merely absent)");
  await same(handWorld(), cursorFile(null), "no cursor file and a merge older than the pass's own default day", new Date("2026-10-30T00:00:00Z"));
  const noCard = handWorld(); cards = {};
  await same(noCard, cursorFile(BEFORE), "the card cannot be read");
  const noFiles = handWorld(); files = {};
  await same(noFiles, cursorFile(BEFORE), "the PR's files cannot be read");
  const notJoin = handWorld(); files = { 3239: [{ filename: "README.md", status: "modified" }] };
  await same(notJoin, cursorFile(BEFORE), "a PR that is not a join");
  const unmerged = handWorld(); pulls = [{ ...pulls[0], merged_at: null, state: "open" }];
  await same(unmerged, cursorFile(BEFORE), "an unmerged PR");
  const other = handWorld(); files = { 3239: joinFiles("somebody-else") };
  await same(other, cursorFile(BEFORE), "another handle's join");
  const none = town(); pulls = [];
  await same(none, cursorFile(BEFORE), "no PR at all");
});

test("POS-1033 · an absent cursor file within the pass's own day reads as the pass reads it: the merge is still ahead of the tick", async () => {
  const clone = handWorld();
  const { out } = await settleHand(clone, { cursorPath: cursorFile(null) });
  assert.equal(out?.pending, true);
});

test("POS-1033 · the pen road and the fork courtesy are untouched: a merged pen join still settles, a fork join keeps POS-1012's hint", async () => {
  pulls = [penPR()];
  const settled = await settle(town());
  assert.equal(settled.out?.settled, true, settled.err?.hint);
  // a fork join whose card cannot be read (GitHub's weather) is POS-1012's courtesy, exactly
  pulls = [forkPR()]; files = { 4642: joinFiles("inv-fern") }; cards = {};
  const { err } = await settle(town(), REGISTRAR, "inv-fern");
  assert.equal(err?.hint, FORK_HINT("inv-fern"));
});

test("POS-1033 · through the apex, the authorization negatives hold and the listed caller gets the truthful answer", async () => {
  const clone = handWorld();
  const cursorPath = cursorFile(BEFORE);
  const was = process.env.SETTLE_PASS_CURSOR; process.env.SETTLE_PASS_CURSOR = cursorPath;
  try {
    await withRecordFrom(clone, async () => {
      asked = [];
      const denied = await householdApex({ do: "settle-join", args: { handle: "vesper" } }, RESIDENT, { pen: PEN, clone });
      const never = await householdApex({ do: "no-such-act", args: { handle: "vesper" } }, RESIDENT, { pen: PEN, clone });
      assert.deepEqual(strip(denied), strip(never), "an unlisted caller is answered as an act the door has never heard of");
      assert.deepEqual(asked, [], "and GitHub was not asked");
      const r = await householdApex({ do: "settle-join", args: { handle: "vesper" } }, REGISTRAR, { pen: PEN, clone });
      assert.equal(r.did, "settle-join");
      assert.equal(r.result?.pending, true, JSON.stringify(r));
      assert.equal(r.result?.note, PENDING_NOTE("vesper"));
    });
  } finally { if (was === undefined) delete process.env.SETTLE_PASS_CURSOR; else process.env.SETTLE_PASS_CURSOR = was; }
});

// ── POS-1033 FIX (Truey's F1 at deef9c3d): AHEAD and SPLIT, the house-key judgments the lock makes BEFORE it looks for the pen's key ──
//
// Both are durable in the pass (settle-pass.mjs treats only NO_RECORD, GITHUB and TODAY as weather), so a hand join the tick will refuse for either must never be
// told "nothing to do". They are read from the clone and the town's engine with no key. The engine here is a FAKE one, carried IN the clone's tools/ and pinned (POS-994 took the STAMP_ENGINE_DIR switch away: the office loads only the town code it
// pinned, and a clone whose copy is not the pinned one is refused): it answers the town's two predicates from a switch, and RECORDS the exact plan it was asked about, so that the door's plan
// (the house, its residents with the joiner, the accounts of a house about to be founded) is compared with the one the lock makes. The ledger tail and the
// date are not faked: AHEAD is house-key.mjs's own comparison.
function fakeEngine({ splits = false } = {}) {
  const dir = tempDir("fake-engine-");
  const record = join(dir, "asked.jsonl");
  const files = {};
  files["stamp-mint.mjs"] = `export const currentHouseholds = () => new Map();\n`;
  files["household-keys.mjs"] = [
    `import { appendFileSync } from "node:fs";`,
    `export const rollWith = (roll, lines) => ({ roll, lines });`,
    `export const householdKeySplits = ({ roll, houses }) => { appendFileSync(${JSON.stringify(record)}, JSON.stringify({ lines: roll.lines, houses }) + "\\n"); return { split: ${splits} ? [{ house: "house-of-many-doors" }, { house: "a-fresh-hearth" }] : [], shared: [] }; };`,
    `export const describe = (r) => r.split.map((s) => "house " + s.house + " would sit on two keys");`,
  ].join("\n") + "\n";
  return { dir, files, asked: () => { try { return readFileSync(record, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } } };
}
const withEngine = async (eng, fn) => {
  const was = { pins: process.env.TOWN_PINS_DIR, tz: process.env.TOWN_TZ };
  ENGINE = eng; delete process.env.TOWN_TZ;
  try { return await fn(); } finally { ENGINE = null; for (const [k, v] of [["TOWN_PINS_DIR", was.pins], ["TOWN_TZ", was.tz]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};
const LEDGER_TAIL = (d) => `- ${d} · registry: kinofire = hh:house-of-many-doors\n`;

test("POS-1033 FIX · SPLIT: a hand join the tick will refuse for a split house is not told 'nothing to do', and the lock refuses it the same way", async () => {
  const eng = fakeEngine({ splits: true });
  await withEngine(eng, async () => {
    const clone = handWorld({ ledger: LEDGER_TAIL("2026-09-01") }); const head = git(clone, "rev-parse", "HEAD");
    const { out, err, pool } = await settleHand(clone, { cursorPath: cursorFile(BEFORE) });
    assert.equal(out, undefined, "no pending for a split");
    assert.equal(err?.hint, `no PR from residency/vesper — ${SETTLE_REFUSALS.NO_PR.hint}`, "today's refusal, exactly");
    writesNothing(clone, pool, head);
    assert.ok(eng.asked().length >= 1, "the town's predicate was asked");
    // the lock gives the same refusal over the same plan
    const { err: lock } = await byHand(clone, pulls[0]);
    assert.equal(lock?.defect, "this join would leave the house earning stamps under more than one key");
  });
});

test("POS-1033 FIX · the door asks the lock's own plan: the house, its residents INCLUDING the joiner, and a founded house's accounts", async () => {
  for (const [what, opts, house] of [
    ["an account already on a house", {}, "house-of-many-doors"],
    ["an unknown account founding a house", { cardHouse: "A Fresh Hearth", author: { id: 555555, login: "new-human" }, cardGithub: "new-human" }, null],
  ]) {
    const door = fakeEngine(), lock = fakeEngine();
    const planned = async (eng, run) => withEngine(eng, async () => { const clone = handWorld({ ledger: LEDGER_TAIL("2026-09-01"), ...opts }); await run(clone); return eng.asked().at(-1); });
    const viaDoor = await planned(door, (clone) => settleHand(clone, { cursorPath: cursorFile(BEFORE) }));
    const viaLock = await planned(lock, (clone) => byHand(clone, pulls[0]));
    assert.ok(viaDoor && viaLock, `${what}: both asked the predicate`);
    assert.deepEqual(viaDoor, viaLock, `${what}: the same lines and the same houses as the critical section`);
    assert.ok(viaDoor.lines.some((l) => / registry: vesper = hh:/.test(l)), `${what}: the joiner is keyed`);
    if (house) assert.deepEqual(viaDoor.houses[house].residents, ["kinofire", "vesper"], "the joiner is among the residents the split is judged over");
    else assert.deepEqual(Object.values(viaDoor.houses).find((h) => h.accounts?.some((a) => a.login === "new-human"))?.residents, ["vesper"], "a founded house carries its account");
  }
});

test("POS-1033 FIX · AHEAD on the TOWN's date: the ledger's tail past the town's day refuses, at the midnight-UTC boundary, and the valid pending control is told pending", async () => {
  const eng = fakeEngine();
  await withEngine(eng, async () => {
    // 02:00Z on 09-30 is 22:00 on 09-29 in the town; the tail is dated 09-30, so it is AHEAD of the town's today though not of UTC's
    const late = new Date("2026-09-30T02:00:00Z");
    const clone = handWorld({ ledger: LEDGER_TAIL("2026-09-30") });
    const { out, err, pool } = await settleHand(clone, { cursorPath: cursorFile(BEFORE), now: late });
    assert.equal(out, undefined, "UTC says the tail is today; the town says it is ahead: no pending");
    assert.equal(err?.hint, `no PR from residency/vesper — ${SETTLE_REFUSALS.NO_PR.hint}`);
    assert.equal(pool.state.writes.pins + pool.state.writes.households, 0);
    // the lock, on the town's date, refuses the same join by name
    const { err: lock } = await byHand(clone, pulls[0]);
    assert.equal(lock?.defect, "the stamp ledger's newest line is dated ahead of today");
    // CONTROL: three hours later it IS the town's 09-30, the tail is not ahead, nothing else refuses: pending
    const next = handWorld({ ledger: LEDGER_TAIL("2026-09-30") });
    const ok = await settleHand(next, { cursorPath: cursorFile(BEFORE), now: new Date("2026-09-30T05:00:00Z") });
    assert.equal(ok.err, undefined, ok.err?.hint);
    assert.equal(ok.out?.pending, true, "a valid join with a ledger and an engine is still told pending");
  });
});

test("POS-1033 FIX · no ledger, or an engine the door cannot run, is not a promise: pending only when the read could be made and nothing refused", async () => {
  // no ledger in the clone: nothing to key, the lock plans no house-key lines either (the existing pending test is this control)
  const a = handWorld();
  assert.equal((await settleHand(a, { cursorPath: cursorFile(BEFORE) })).out?.pending, true);
  // a ledger and no engine in the clone at all: the pin check finds no copy to compare, the read throws, which is doubt, so today's refusal
  const b = handWorld({ ledger: LEDGER_TAIL("2026-09-01") });
  const { out, err } = await settleHand(b, { cursorPath: cursorFile(BEFORE) });
  assert.equal(out, undefined);
  assert.equal(err?.hint, `no PR from residency/vesper — ${SETTLE_REFUSALS.NO_PR.hint}`);
});

test("POS-1033 FIX · THE PIN GUARD STAYS ON: a town tool in the clone that is not the copy the office pinned is refused, never read as 'nothing to do'", async () => {
  const eng = fakeEngine();
  await withEngine(eng, async () => {
    const clone = handWorld({ ledger: LEDGER_TAIL("2026-09-01") });
    // control: the pinned engine reads, nothing refuses, so pending
    const ok = await settleHand(clone, { cursorPath: cursorFile(BEFORE) });
    assert.equal(ok.out?.pending, true, "the pinned copy is read");
    // the town's file is changed after the pins were taken: the copy is no longer the reviewed one
    writeFileSync(join(clone, "tools", "household-keys.mjs"), eng.files["household-keys.mjs"] + "// a change the office never reviewed\n");
    const { out, err } = await settleHand(clone, { cursorPath: cursorFile(BEFORE) });
    assert.equal(out, undefined, "a mismatched town tool is not told pending");
    assert.equal(err?.hint, `no PR from residency/vesper — ${SETTLE_REFUSALS.NO_PR.hint}`, "today's refusal, exactly");
    // and the lock, which loads the same tool, stops by name rather than signing
    const { judgeHouseKey } = await import("../src/house-key.mjs");
    const lines = [{ seq: null, handle: "vesper", key: "hh:house-of-many-doors", line: "- 2026-09-29 · registry: vesper = hh:house-of-many-doors" }];
    assert.throws(() => judgeHouseKey(clone, { lines }, { date: "2026-09-29", registry: { households: { "house-of-many-doors": { name: "x", residents: ["kinofire", "vesper"] } } } }), /not the copy the office pinned/);
  });
});

test("POS-1033 FIX · the extraction leaves the lock's judgment equivalent: judgeHouseKey still refuses AHEAD then SPLIT, ahead of the pen's key", async () => {
  const { judgeHouseKey, judgeHouseKeyBeforeSigning, planHouseKeyBeforeSigning, HOUSE_KEY_REFUSALS } = await import("../src/house-key.mjs");
  for (const [what, splits, tail, want] of [["ahead", false, "2026-09-30", HOUSE_KEY_REFUSALS.AHEAD], ["split", true, "2026-09-01", HOUSE_KEY_REFUSALS.SPLIT]]) {
    await withEngine(fakeEngine({ splits }), async () => {
      const clone = handWorld({ ledger: LEDGER_TAIL(tail) });
      const registry = { households: { "house-of-many-doors": { name: "x", residents: ["kinofire", "vesper"] } } };
      const lines = [{ seq: null, handle: "vesper", key: "hh:house-of-many-doors", line: "- 2026-09-29 · registry: vesper = hh:house-of-many-doors" }];
      const locked = judgeHouseKey(clone, { lines }, { date: "2026-09-29", registry });
      assert.equal(locked.refusal, want, `${what}: the lock's judgment`);
      assert.deepEqual(locked.signed, [], "and it signed nothing");
      assert.equal(judgeHouseKeyBeforeSigning(clone, lines, { date: "2026-09-29", registry })?.refusal, want, `${what}: the extracted half answers alike`);
      assert.equal(planHouseKeyBeforeSigning(clone, [{ handle: "vesper", slug: "house-of-many-doors", residents: ["kinofire", "vesper"] }], { date: "2026-09-29", registry })?.refusal, want, `${what}: and so does the planner`);
    });
  }
  // nothing planned, or no ledger: null, as planHouseKey answers
  await withEngine(fakeEngine(), async () => {
    assert.equal(planHouseKeyBeforeSigning(handWorld(), [{ handle: "vesper", slug: "x", residents: ["vesper"] }], { date: "2026-09-29", registry: {} }), null, "no ledger");
  });
});
