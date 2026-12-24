// bind-household-account.test.mjs — one more GitHub account appended to an existing household, proof first (POS-1259).
//
// Darko, POS-1259/a: "Yes, with proof first": the new account says on the issue it is the keeper's, and the house's
// own account authorizes adding it; then the operator applies an additive bind. Wright: "apply the bind only once both
// confirmations are there, from the right GitHub authors." The real confirmations were ordinary replies to Wright's
// request ("this is my account as well as the harpy landfall one"; "confirming same account from Harpylandfall"), which
// Wright accepted in context; so the tool checks the authors, the issue and the order mechanically, and pins the
// operator's reading of the words with a digest (--accept) rather than a phrase list.
//
// Every house, handle, login, id and comment here is INVENTED. The store is a real embedded Postgres with every
// migration applied, written as office_api; the clone holds the town's own engine and key fold, over a ledger signed
// with a key this test holds. GitHub is a stub that answers the comments below.
//
//   B1  the dry run names the row, the printout and both proofs' verdicts, and reaches no writer
//   B2  THE BIND: only the account is appended; every other column, every pin, the ledger and every other house kept;
//       the printout changes in the one house; the lookups (the Bug Catcher's, the identities view, the town's key
//       canon, the residents' keys) read the house coherently; one commit naming both proofs
//   B3  a repeat is a no-op: no store write, no drain, no commit
//   B4  RESUMABLE: a push that cannot land leaves the store bound; the same command publishes once; then nothing
//   B5  THE FALSIFIER: no request or proof, a wrong author, an answer before the request, a negation, a quote-only
//       reply, another issue, a bot, one comment twice, an unreadable or deleted comment, a request by an answering
//       account or about nothing; and chatter, an edited answer or a wrong digest without the operator's --accept of
//       exactly those words: --apply refuses and neither house changes
//   B5b the answers as the ruling's confirmations were actually written stand; negated, empty, early ones do not
//   B6  an account another house lists, or a pin carries, refuses before any write, proof or not
//   B7  the statement re-checks the plan's read: a house or account that changed since refuses, writing nothing
//   B8  the keys: a resident off the house's key gets admission's line in the bind's commit (POS-1829; until
//       2026-12-23 this refused, OFF_KEY); a ledger that keys the id refuses
//   B9  a town file behind the store elsewhere refuses (COLLATERAL)
//   B10 the command: exactly one of --dry-run or --apply, and an id that is a number
//   B12 POS-1829: the join pull request the account itself opened on --issue, naming the house, stands as its account
//       proof (read at the merge commit, the house resolved as the join resolves it), and binds beside the house's yes
//   B13 POS-1829, Wright's named cases: a join opened by another account, or naming another house, refuses; the
//       keeper's answer is still required, from an account the house lists, after the ask; an edited opening post
//       changes the digest and refuses
//   B14 POS-1829, judgeOpening (pure): an issue, a closed join, no card or two, another account's card, a negated or
//       empty opening post, another issue, a bot, an unreadable answer; an open join is read at its head
//   B15 POS-1829, the instance (Parallax): the dry run plans Callisto's line with admission's planHouseKey, shows
//       stamp-verify green with it appended, every balance unchanged and the house welcomed before and after; --apply
//       lands it with appendHouseKey beside Janus's account in one commit; a repeat writes nothing
//   B16 when Janus settles afterwards, admission writes his line alone and the town's welcome plan owes Parallax
//       nothing (a never-welcomed house in the same plan is owed: the control)
//   B17 FALSIFIER: a re-key that would make a welcomed house read as owed refuses --apply (a second bundle)
//   B18 where admission refuses, the bind refuses: TODAY, AHEAD; the next day the same bind plans
//   B19 OFF_KEY stays for what the lines cannot settle (one key on two houses)
//   B20 FALSIFIER: a line the pinned stamp-verify reads red is shown RED and refuses, though the quiet path passed it
//   B21 a check that could not be asked refuses (LEDGER_UNREAD); a moving balance refuses (LEDGER_CHANGED, by stub)
//   B22 RESUMABLE: a failed push, another drain printing the account, then the line alone, once
//   B23 FALSIFIER: a stamp-verify that exits 1 without deciding (the pinned registry-source's FATAL; half a verdict)
//       is never green: LEDGER_UNREAD, nothing written
//   B24 a stamp-verify that hangs under the town lock is stopped, and a stopped check refuses (LEDGER_UNREAD)
//   B25 a resident the town's fold does not know (no room, no pin) gets no key line; the residents it knows do
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/bind-household-account.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { pinTown, stageTownTools } from "./helpers/pinned-town.mjs";
import { generateKeyPairSync, createPrivateKey, sign as edSign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { execFileSync } from "node:child_process";

import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry, recordInProcess } from "./helpers/office-under-test.mjs";
import { NO_TOWN, townClone, townModuleUrl } from "./fixture-paths.mjs";
import { loadRegistryRows, appendHouseholdAccount } from "../src/registry-store.mjs";
import { registryFromRows, pinsFromRows, renderPublicRegistry } from "../src/registry-rows.mjs";
import { notLandedError, penTransaction } from "../src/write.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { householdsOfAccount } from "../src/bug-credit.mjs";
import { resolveHouse, VIA } from "../src/household-deriver.mjs";
import { currentKeysOf, planHouseKey, appendHouseKey, registryLine, registryWith, HOUSE_KEY_REFUSALS } from "../src/house-key.mjs";
import { houseForName } from "../src/residency.mjs";
import { mintArgv } from "../deploy/welcome-pass.mjs";
import { bindHouseholdAccount, describe, main, BIND_REFUSALS, judgeProof, judgeOpening, parseCommentUrl, parseOpeningUrl, readProofs,
  ledgerChecks, readWelcomePlan, houseInPlan } from "../tools/bind-household-account.mjs";

const TOWN = townClone();
const HAS_ENGINE = Boolean(TOWN) && existsSync(join(TOWN, "tools", "household-keys.mjs"));
const SKIP = !TOWN ? NO_TOWN : (!HAS_ENGINE && "the town clone predates tools/household-keys.mjs (town d95e81c1c)");
const ENGINE = HAS_ENGINE ? await import(townModuleUrl("tools", "stamp-mint.mjs")) : null;
const VERIFY = HAS_ENGINE ? await import(townModuleUrl("tools", "stamp-verify.mjs")) : null;

delete process.env.TOWN_PUSH;
const D = "2026-11-27";

const IX = await indexStore(fixtureTown());
const RECORD_RESTORE = await recordInProcess(IX.store);
after(async () => { await RECORD_RESTORE(); await IX.stop(); });

const git = (dir, ...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

// THE TOWN: ana and bo keep The Workroom from keeper-gh (601); cy keeps Next Door from neighbour-gh (701). The keeper
// opened work from a second account, keeper-second (602), which no house lists.
const HOUSES = () => ({
  "the-workroom": { name: "The Workroom", human: "A Keeper (private)", accounts: [{ login: "keeper-gh", id: 601 }], residents: ["ana", "bo"],
    since: "2026-10-10", member_of: "the-harbor", declared_by: "fixture", home_images: { ana: "https://media.postmark.town/the-workroom/aa.png" },
    likeness: { answer: "yes", at: "2026-10-25T23:06:47.428Z", by: "keeper-gh", gh_id: 601, words: "2026-10-21" } },
  "next-door": { name: "Next Door", accounts: [{ login: "neighbour-gh", id: 701 }], residents: ["cy"], since: "2026-09-01", declared_by: "fixture" },
});
const PINS = () => ({
  ana: { login: "keeper-gh", id: 601, pinned: "2026-10-10" },
  bo: { login: "keeper-gh", id: 601, pinned: "2026-10-10" },
  cy: { login: "neighbour-gh", id: 701, pinned: "2026-09-01" },
});
const KEYED = ["- 2026-10-10 · registry: ana = hh:the-workroom", "- 2026-10-10 · registry: bo = hh:the-workroom", "- 2026-10-11 · registry: cy = hh:next-door"];
const NEW = { id: 602, login: "keeper-second" };
const SLUG = "the-workroom";

/**
 * The store seeded, and a sealed clone whose printouts are the store's own print. POS-1829: `rooms` writes residents'
 * cards (`github:` when given), `mail` witnessed letters whose mints are the town engine's own derivation (so the
 * ledger verifies green before anything happens, house-key-at-admission.test.mjs § sealedTown's way), and the ledger's
 * signing key is also the office pen's (`keyFile`, STAMP_KEY under withPins) unless `penKey` names another.
 */
async function town({ houses = HOUSES(), pins = PINS(), ledger = KEYED, rooms = {}, mail = [], penKey = null } = {}) {
  await seedRegistry(IX.store, { schema_version: 1, note: "invented for POS-1259", households: houses }, pins);
  const printed = renderPublicRegistry(await loadRegistryRows());
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const dir = tempDir("pm-bind-account-");
  dirs.push(dir);
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(dir, REGISTRY_PATH), printed.households);
  writeFileSync(join(dir, PINS_PATH), printed.pins);
  for (const [h, gh] of Object.entries(rooms)) {
    mkdirSync(join(dir, "WHITE_PAGES", h), { recursive: true });
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\n${gh ? `github: ${gh}\n` : ""}---\n`);
  }
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), mail.length ? `# mail\n\n${mail.join("\n")}\n` : "# mail\n");
  const bare = ["- 2026-06-12 · rules: stamps-v1", ...ledger];
  let mints = [];
  if (mail.length) {
    writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `# the ledger\n\n${bare.join("\n")}\n`);
    const { laws, revisions } = ENGINE.parseLaws(ENGINE.parseStampLedger(bare.join("\n") + "\n"));
    mints = ENGINE.deriveMints(ENGINE.parseDeliveries(dir), ENGINE.householdKeys(dir), { laws, revisions }).map(ENGINE.mintLine);
  }
  const lines = [...bare, ...mints];
  const seals = ENGINE.sealChain(lines);
  const key = createPrivateKey(pem);
  const signed = lines.map((l, i) => `${l} · sig: ${edSign(null, Buffer.from(seals[i], "utf8"), key).toString("base64url")}`);
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `# the ledger\n\n${signed.join("\n")}\n`);
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const penDir = tempDir("pm-bind-account-pen-");
  dirs.push(penDir);
  const keyFile = join(penDir, "stamp-key.pem");
  writeFileSync(keyFile, penKey ?? pem);
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "seed");
  return { dir, keyFile, mints };
}

const withPins = async (t, fn) => {
  const prev = { TOWN_PINS_DIR: process.env.TOWN_PINS_DIR, STAMP_KEY: process.env.STAMP_KEY };
  process.env.TOWN_PINS_DIR = pinTown(stageTownTools(t.dir, TOWN));
  process.env.STAMP_KEY = t.keyFile; // the office pen (src/ledger-pen.mjs § DRAIN_KEY_PATH): admission's key lines are signed with it
  try { return await fn(); }
  finally { for (const [k, v] of Object.entries(prev)) { if (v == null) delete process.env[k]; else process.env[k] = v; } }
};

// ── GitHub, stubbed: comments on the invented issue, by id ─────────────────
const ISSUE = { owner: "postmark-town", repo: "postmark", number: 4758 };
const ISSUE_API = "https://api.github.com/repos/postmark-town/postmark/issues/4758";
const url = (id, n = 4758) => `https://github.com/postmark-town/postmark/issues/${n}#issuecomment-${id}`;
const comment = (id, user, body, extra = {}) => ({ id, issue_url: ISSUE_API, user: { type: "User", ...user }, body,
  created_at: "2026-11-27T05:00:00Z", updated_at: "2026-11-27T05:00:00Z", ...extra });
const KEEPER = { login: "keeper-gh", id: 601 }, SECOND = { login: "keeper-second", id: 602 }, NEIGHBOUR = { login: "neighbour-gh", id: 701 };
const STEWARD = { login: "town-steward", id: 800 };
const ASKED_AT = "2026-11-27T04:25:51Z";
const COMMENTS = {
  // the town's request, and the two answers in the shape the real ones took (replies in context, not a set phrase)
  9000: comment(9000, STEWARD, "For the keeper of The Workroom: two short confirmations here first, each from its own account:\n\n"
    + "1. From @keeper-second: that this account is yours, the keeper of The Workroom.\n2. From @keeper-gh: that you authorize adding keeper-second to The Workroom.",
  { created_at: ASKED_AT, updated_at: ASKED_AT }),
  9001: comment(9001, SECOND, "hi from Keeper-second, this is my account as well as the keeper-gh one, I'll do the keeper-gh next"),
  9002: comment(9002, KEEPER, "and confirming same account from keeper-gh, sorry about the confusion"),
  9113: comment(9113, KEEPER, "I authorize adding keeper-second to The Workroom.", { created_at: "2026-11-27T04:00:00Z" }), // before the request
  9114: comment(9114, STEWARD, "Thanks, everyone."),                                                     // a "request" that asks nothing
  9108: comment(9108, KEEPER, "> 2. From @keeper-gh: that you authorize adding keeper-second to The Workroom."), // the request, quoted, nothing else
  9101: comment(9101, KEEPER, "Yes, this account is mine: I'm the keeper of The Workroom."),             // the right words, the wrong author
  9102: comment(9102, { login: "someone-else", id: 602 }, "Yes, this account is mine: I'm the keeper of The Workroom."), // id 602, renamed
  9103: comment(9103, SECOND, "I authorize adding keeper-second to The Workroom."),                     // the bound account authorizing itself
  9104: comment(9104, NEIGHBOUR, "I authorize adding keeper-second to The Workroom."),                  // another house's account
  9105: comment(9105, { login: "stranger", id: 999 }, "I authorize adding keeper-second to The Workroom."),
  9106: comment(9106, KEEPER, "What is this about? Who is keeper-second?"),                            // chatter
  9107: comment(9107, KEEPER, "I do not authorize adding keeper-second to The Workroom."),             // a negation
  9109: comment(9109, KEEPER, "I authorize adding keeper-second to The Workroom.", { issue_url: "https://api.github.com/repos/postmark-town/postmark/issues/1" }),
  9110: comment(9110, { ...KEEPER, type: "Bot" }, "I authorize adding keeper-second to The Workroom."),
  9111: comment(9111, SECOND, "Hello! Thanks for the fixes."),                                         // chatter from the right account
  9112: null,                                                                                           // GitHub could not be read
};
const gh = async (path) => {
  const id = path.split("/").pop();
  if (!(id in COMMENTS)) return { status: 404, body: null };
  return COMMENTS[id] === null ? null : { status: 200, body: COMMENTS[id] };
};
const GOOD = { request: url(9000), accountProof: url(9001), keeperProof: url(9002) };
const args = (t, extra = {}) => ({ slug: SLUG, account: NEW, issue: ISSUE, clone: t.dir, date: D, gh, ...GOOD, ...extra });
/** The digest a dry run prints for these comments as they stand: the operator's --accept. */
const digestOf = async (extra = {}) => (await readProofs({ issue: ISSUE, ...GOOD, ...extra, account: NEW, house: { slug: SLUG, ...HOUSES()[SLUG] }, gh })).digest;
/** --apply as the operator runs it: after a dry run over the same comments, with its digest. */
const go = async (t, extra = {}) => ({ ...args(t, extra), apply: true, accept: await digestOf(extra) });

async function storeRows() {
  const c = await IX.store.connect("world2_owner");
  try {
    const h = (await c.query("SELECT to_jsonb(households) AS row FROM households ORDER BY slug")).rows.map((r) => r.row);
    const p = (await c.query("SELECT handle, login, gh_id::text AS gh_id, pinned FROM household_pins ORDER BY handle")).rows;
    const ids = (await c.query("SELECT handle, household, gh_id::text AS gh_id FROM identities ORDER BY handle")).rows;
    return { households: h, pins: p, identities: ids };
  } finally { await c.end(); }
}
const asOwner = async (sql, params = []) => { const c = await IX.store.connect("world2_owner"); try { await c.query(sql, params); } finally { await c.end(); } };
const head = (dir) => git(dir, "rev-parse", "HEAD");
const clean = (dir) => git(dir, "status", "--porcelain") === "";
const fileAt = (dir, rel) => readFileSync(join(dir, rel), "utf8");
const housesIn = (dir) => JSON.parse(fileAt(dir, REGISTRY_PATH)).households;
const LEDGER = "WHITE_PAGES/stamp-ledger.md";
/** The registry lines dated `date`, their signatures taken off. */
const appendedOn = (dir, date) => fileAt(dir, LEDGER).split("\n")
  .filter((l) => / · registry: /.test(l) && l.startsWith(`- ${date} `)).map((l) => l.replace(/ · sig: \S+$/, ""));

const NEVER = (what) => async () => { throw new Error(`reached ${what}`); };
const NO_WRITERS = { bind: NEVER("the store write"), drainWith: () => { throw new Error("reached the drain"); }, commit: () => { throw new Error("reached the pen"); } };

// ── B1 the dry run ──────────────────────────────────────────────────────────

test("B1 · the dry run names the row, the printout and both proofs' verdicts, and reaches no store, file or Git writer", { skip: SKIP }, async (tc) => {
  const t = await town();
  const before = await storeRows();
  const h0 = head(t.dir);
  // before any confirmation exists: the plan still shows what would change, and that --apply would refuse
  const bare = await withPins(t, () => bindHouseholdAccount({ ...args(t), request: null, accountProof: null, keeperProof: null, ...NO_WRITERS }));
  assert.equal(bare.applied, false);
  assert.equal(bare.plan.proofs.ok, false);
  assert.equal(bare.plan.proofs.digest, null, "no digest to accept while anything is missing");
  assert.match(bare.plan.proofs.account.why, /no --account-proof was given/);
  assert.deepEqual(bare.plan.store.after.map((a) => [a.login, Number(a.id)]), [["keeper-gh", 601], ["keeper-second", 602]], "appended at the end, the first account first");
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...args(t), ...NO_WRITERS }));
  assert.equal(plan.proofs.ok, true);
  assert.deepEqual([plan.proofs.request.author, plan.proofs.account.author, plan.proofs.keeper.author].map((a) => a.id), [800, 602, 601]);
  assert.match(plan.proofs.digest, /^[0-9a-f]{16}$/);
  assert.deepEqual(plan.registry.after.accounts, [{ login: "keeper-gh", id: 601 }, { login: "keeper-second", id: 602 }]);
  assert.equal(plan.registry.published, false);
  assert.deepEqual(plan.keys.residents, [["ana", "hh:the-workroom"], ["bo", "hh:the-workroom"]]);
  assert.deepEqual(plan.spellings.added, ["gh:602", "solo:keeper-second"], "the set gains the account's id and its login, and nothing else");
  assert.deepEqual(plan.spellings.before, ["hh:the-workroom", "gh:601", "solo:ana", "solo:bo", "solo:keeper-gh"]);

  assert.deepEqual(await storeRows(), before, "the store is as it was");
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir), "no file in the clone changed");

  const text = describe(plan, { applied: false });
  for (const line of text.split("\n")) tc.diagnostic(`dry-run | ${line}`);
  for (const s of ["DRY RUN — nothing written.", `proofs (read from GitHub at this run; the request and both answers stand):`,
    `request (the town's ask, which both answers follow): ${url(9000)} — STANDS`, "by town-steward (id 800)",
    `account (the account is the keeper's): ${url(9001)} — STANDS`, `keeper (the-workroom authorizes it): ${url(9002)} — STANDS`,
    "by keeper-second (id 602)", "| and confirming same account from keeper-gh, sorry about the confusion",
    `accept: ${plan.proofs.digest} — if these answers, read against the request, are the confirmations the ruling asks for`, `--accept ${plan.proofs.digest}`,
    "UPDATE households the-workroom:", 'accounts    [{"login":"keeper-gh","id":601}] -> [{"login":"keeper-gh","id":601},{"login":"keeper-second","id":602}]',
    "tools/github-ids.json: unchanged", "WHITE_PAGES/stamp-ledger.md: unchanged",
    `commit: registry: keeper-second (602) added to the-workroom's accounts — proofs ${url(9001)} and ${url(9002)}, answering ${url(9000)}`])
    assert.ok(text.includes(s), `the dry run says: ${s}`);
  assert.ok(!text.includes("A Keeper (private)"), "the human's own name is never printed");
  const bareText = describe(bare.plan, { applied: false });
  assert.match(bareText, /--apply refuses until the request and both answers stand/);
  assert.ok(!bareText.includes("accept:"), "no digest is offered while anything is missing");
});

// ── B2 the bind ─────────────────────────────────────────────────────────────

test("B2 · THE BIND: only the account is appended; pins, ledger and other houses kept; one printout house changes; the lookups read the house", { skip: SKIP }, async () => {
  const t = await town();
  const before = await storeRows();
  const h0 = head(t.dir);
  const pins0 = fileAt(t.dir, PINS_PATH), ledger0 = fileAt(t.dir, "WHITE_PAGES/stamp-ledger.md"), houses0 = housesIn(t.dir);
  const keys0 = await withPins(t, () => currentKeysOf(t.dir));
  const rows0 = await loadRegistryRows();
  assert.deepEqual([...householdsOfAccount(602, registryFromRows(rows0), pinsFromRows(rows0))], [], "control: bound to no household (the Bug Catcher's refusal)");

  const A = await go(t);
  const out = await withPins(t, () => bindHouseholdAccount(A));
  assert.equal(out.applied, true);
  assert.match(out.commit, /^[0-9a-f]{40}$/);

  // THE STORE: the account appended, and every other column of every row, every pin and the identities view as they were
  const now = await storeRows();
  const [wb, wa] = [before, now].map((s) => s.households.find((r) => r.slug === SLUG));
  assert.deepEqual(wa.accounts.map((a) => [a.login, Number(a.id)]), [["keeper-gh", 601], ["keeper-second", 602]]);
  assert.deepEqual({ ...wa, accounts: null }, { ...wb, accounts: null }, "no other column of the house moved");
  assert.deepEqual(now.households.filter((r) => r.slug !== SLUG), before.households.filter((r) => r.slug !== SLUG), "no other house moved");
  assert.deepEqual(now.pins, before.pins, "no pin moved");
  assert.deepEqual(now.identities, before.identities, "every handle is housed as before (055's view)");

  // THE TOWN FILES: one commit, the one house's accounts, nothing else
  assert.equal(git(t.dir, "rev-list", "--count", `${h0}..HEAD`), "1");
  assert.deepEqual(git(t.dir, "diff", "--name-only", h0, "HEAD").split("\n"), [REGISTRY_PATH]);
  const houses1 = housesIn(t.dir);
  assert.deepEqual(houses1[SLUG].accounts, [{ login: "keeper-gh", id: 601 }, { login: "keeper-second", id: 602 }]);
  assert.deepEqual({ ...houses1[SLUG], accounts: null }, { ...houses0[SLUG], accounts: null });
  assert.deepEqual({ ...houses1, [SLUG]: null }, { ...houses0, [SLUG]: null });
  assert.equal(fileAt(t.dir, PINS_PATH), pins0);
  assert.equal(fileAt(t.dir, "WHITE_PAGES/stamp-ledger.md"), ledger0);
  const msg = git(t.dir, "log", "-1", "--format=%B");
  assert.ok(msg.includes(url(9001)) && msg.includes(url(9002)) && msg.includes(url(9000)), `the commit names both answers and the request: ${msg}`);

  // THE LOOKUPS: the Bug Catcher's author check finds the house; the old account still does; the residents stand where they stood
  const rows1 = await loadRegistryRows();
  const [reg1, pins1] = [registryFromRows(rows1), pinsFromRows(rows1)];
  assert.deepEqual([...householdsOfAccount(602, reg1, pins1)], ["hh:the-workroom"]);
  assert.deepEqual([...householdsOfAccount(601, reg1, pins1)], ["hh:the-workroom"]);
  assert.deepEqual([...householdsOfAccount(701, reg1, pins1)], ["hh:next-door"]);
  for (const h of ["ana", "bo"]) assert.equal(resolveHouse(h, reg1, pins1, { via: [VIA.RESIDENT, VIA.PIN] }).slug, SLUG);
  assert.equal(resolveHouse({ ghId: 602 }, reg1, {}, { via: VIA.ACCOUNT }).slug, SLUG);
  // the town: every resident keeps their key, the town's canon reads the new id as the house, and the ledger verifies as before
  assert.deepEqual([...(await withPins(t, () => currentKeysOf(t.dir)))], [...keys0]);
  const canon = ENGINE.houseCanonOf(houses1);
  assert.equal(canon("gh:602"), "hh:the-workroom");
  assert.equal(canon("gh:601"), "hh:the-workroom");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], []);

  assert.match(describe(out.plan, out), /^BOUND\./);
});

// ── B3 a repeat ─────────────────────────────────────────────────────────────

test("B3 · a repeat is a no-op: the store is not written, the drain not run, nothing committed", { skip: SKIP }, async () => {
  const t = await town();
  const A = await go(t);
  await withPins(t, () => bindHouseholdAccount(A));
  const bound = await storeRows();
  const h1 = head(t.dir);
  const again = await withPins(t, () => bindHouseholdAccount({ ...A, ...NO_WRITERS }));
  assert.equal(again.done, true);
  assert.equal(again.commit, null);
  assert.equal(again.plan.store, null);
  assert.equal(again.plan.registry.published, true);
  assert.deepEqual(await storeRows(), bound);
  assert.equal(head(t.dir), h1);
  assert.match(describe(again.plan, again), /^ALREADY BOUND AND PUBLISHED — nothing to do\./);
});

// ── B4 resumable ────────────────────────────────────────────────────────────

test("B4 · RESUMABLE: a push that cannot land leaves the store bound; the same command publishes once; then nothing is left", { skip: SKIP }, async () => {
  const t = await town();
  const h0 = head(t.dir);
  const A = await go(t);
  await assert.rejects(withPins(t, () => penTransaction(t.dir, () => bindHouseholdAccount({ ...A,
    commit: () => { throw notLandedError("a fixture race"); } }))), (e) => e.code === 503 && /run the same command again/.test(e.detail));
  const bound = await storeRows();
  assert.ok(bound.households.find((r) => r.slug === SLUG).accounts.some((a) => Number(a.id) === 602), "the store bound");
  assert.equal(head(t.dir), h0, "the clone did not move");
  assert.ok(clean(t.dir), "and holds nothing half-written");

  const again = await withPins(t, () => bindHouseholdAccount({ ...A, bind: NEVER("the store write") }));
  assert.equal(again.plan.store, null, "the store is not written twice");
  assert.match(again.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(await storeRows(), bound);
  assert.deepEqual(housesIn(t.dir)[SLUG].accounts, [{ login: "keeper-gh", id: 601 }, { login: "keeper-second", id: 602 }]);

  const third = await withPins(t, () => bindHouseholdAccount({ ...A, ...NO_WRITERS }));
  assert.equal(third.done, true, "published whole: nothing left to do");
  assert.equal(git(t.dir, "rev-list", "--count", `${h0}..HEAD`), "1");
});

// ── B5 the falsifier ────────────────────────────────────────────────────────

test("B5 · FALSIFIER: missing, wrong or unaccepted proof never mutates either house", { skip: SKIP }, async () => {
  const t = await town();
  const before = await storeRows();
  const h0 = head(t.dir);
  const P = BIND_REFUSALS;
  const good = await digestOf();
  // refused by the machine, whatever digest is handed in
  const cases = [
    ["no request and no answer", { request: null, accountProof: null, keeperProof: null }, P.PROOF_MISSING, /no --request was given; no --account-proof was given; no --keeper-proof was given/],
    ["no request", { request: null }, P.PROOF_MISSING, /no --request was given/],
    ["the account's answer alone", { keeperProof: null }, P.PROOF_MISSING, /no --keeper-proof/],
    ["an answer from the wrong author", { accountProof: url(9101) }, P.PROOF_REFUSED, /written by keeper-gh \(id 601\), not the account being bound \(id 602\)/],
    ["the right id under another login", { accountProof: url(9102) }, P.PROOF_REFUSED, /now spelled someone-else, not --account-login keeper-second/],
    ["the bound account authorizing itself", { keeperProof: url(9103) }, P.PROOF_REFUSED, /written by the account being bound/],
    ["another house's account authorizing", { keeperProof: url(9104) }, P.PROOF_REFUSED, /neighbour-gh \(id 701\), which the-workroom does not list/],
    ["a stranger authorizing", { keeperProof: url(9105) }, P.PROOF_REFUSED, /stranger \(id 999\), which the-workroom does not list/],
    ["an answer posted before the request", { keeperProof: url(9113) }, P.PROOF_REFUSED, /posted at 2026-11-27T04:00:00Z, before the request it answers/],
    ["a negation from the keeper", { keeperProof: url(9107) }, P.PROOF_REFUSED, /carry a negation \(not\)/],
    ["the request quoted back, nothing else", { keeperProof: url(9108) }, P.PROOF_REFUSED, /has no words of its own/],
    ["a request by an answering account", { request: url(9103) }, P.PROOF_REFUSED, /request: .*one of the two accounts answering/],
    ["a request that asks nothing", { request: url(9114) }, P.PROOF_REFUSED, /does not ask about keeper-second \(602\) and The Workroom by name/],
    ["a comment GitHub files under another issue", { keeperProof: url(9109) }, P.PROOF_REFUSED, /belongs to .*issues\/1, not postmark-town\/postmark#4758/],
    ["a link to another issue", { keeperProof: url(9002, 1) }, P.PROOF_REFUSED, /is not a comment on postmark-town\/postmark#4758/],
    ["a bot's comment", { keeperProof: url(9110) }, P.PROOF_REFUSED, /\(Bot\), not a person's account/],
    ["one comment for both answers", { keeperProof: url(9001) }, P.PROOF_REFUSED, /the same comment is given twice/],
    ["a deleted comment", { keeperProof: url(9999) }, P.PROOF_REFUSED, /is not on GitHub/],
    ["not a comment link", { keeperProof: "https://github.com/postmark-town/postmark/issues/4758" }, P.PROOF_REFUSED, /is not a GitHub issue comment's link/],
    ["GitHub unreadable", { keeperProof: url(9112) }, P.PROOF_UNREAD, /could not be read from GitHub/],
    // the words are the operator's: chatter from the right accounts stands mechanically, and still writes nothing
    // without the digest of exactly those words, which is no reading of the confirmations
    ["chatter from the keeper, under the confirmations' digest", { keeperProof: url(9106), accept: good }, P.PROOF_UNACCEPTED, /is not the digest of the comments as they stand/],
    ["chatter from the new account, under the confirmations' digest", { accountProof: url(9111), accept: good }, P.PROOF_UNACCEPTED, /is not the digest/],
    ["the confirmations with no --accept", { accept: null }, P.PROOF_UNACCEPTED, /no --accept was given/],
    ["the confirmations with a wrong digest", { accept: "0123456789abcdef" }, P.PROOF_UNACCEPTED, /is not the digest/],
  ];
  for (const [what, extra, want, detail] of cases) {
    await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...args(t, extra), apply: true, accept: good, ...extra, ...NO_WRITERS })),
      (e) => { assert.equal(e.defect, want.defect, `${what}: ${e.defect} (${e.detail})`); assert.match(e.detail, detail, what); return true; }, what);
  }
  // AN ANSWER EDITED AFTER THE OPERATOR READ IT: the digest they accepted no longer matches, and nothing is written
  const was = COMMENTS[9002];
  COMMENTS[9002] = { ...was, body: `${was.body} (edited: actually, add my cousin's account instead)`, updated_at: "2026-11-27T06:00:00Z" };
  try {
    await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...args(t), apply: true, accept: good, ...NO_WRITERS })),
      (e) => e.defect === P.PROOF_UNACCEPTED.defect, "an edited answer");
  } finally { COMMENTS[9002] = was; }
  assert.deepEqual(await storeRows(), before, "neither house, nor any pin, changed");
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
  // the same comments, judged as a dry run, are reported and refuse nothing
  const dry = await withPins(t, () => bindHouseholdAccount({ ...args(t, { keeperProof: url(9107) }), ...NO_WRITERS }));
  assert.equal(dry.plan.proofs.ok, false);
  assert.match(describe(dry.plan, dry), /keeper \(the-workroom authorizes it\): .* — DOES NOT STAND: .*negation/);
});

test("B5b · the answers as the ruling's confirmations were written stand; negated, empty, early or misplaced ones do not (judgeProof, pure)", () => {
  const house = { slug: SLUG, name: "The Workroom", accounts: [{ login: "keeper-gh", id: 601 }] };
  const judge = (role, user, body, at = "2026-11-27T05:00:00Z") => judgeProof({ role, ref: parseCommentUrl(url(1)),
    got: { status: 200, body: comment(1, user, body, { created_at: at }) }, issue: ISSUE, account: NEW, house, after: ASKED_AT });
  // the real answers' shapes (town #4758, 2026-11-27), names swapped for the fixture's: replies in context, no set phrase
  assert.equal(judge("account", SECOND, "hi from Keeper-second, this is my account as well as the keeper-gh one, I'll do the keeper-gh next").ok, true);
  assert.equal(judge("keeper", KEEPER, "and confirming same account from keeper-gh, sorry about the confusion").ok, true);
  for (const body of ["Yes, this account is mine: I'm the keeper of The Workroom.", "I authorize adding keeper-second to The Workroom."])
    assert.equal(judge("keeper", KEEPER, body).ok, true, body);
  for (const body of ["This isn’t my account.", "> that this account is yours, the keeper of The Workroom", "", "  \n", "```\nyes\n```", "Don't add keeper-second yet", "wait"])
    assert.equal(judge("account", SECOND, body).ok, false, JSON.stringify(body));
  assert.match(judge("keeper", KEEPER, "I authorize it.", ASKED_AT).why, /before the request it answers/, "posted at the request's own instant is not after it");
  // the request: the town's, about this account and this house
  const ask = "1. From @keeper-second: that this account is yours, the keeper of The Workroom.";
  assert.equal(judge("request", STEWARD, ask).ok, true);
  assert.equal(judge("request", KEEPER, ask).ok, false, "the house's own account cannot ask");
  assert.equal(judge("request", STEWARD, "Could the keeper confirm?").ok, false, "a request naming neither the account nor the house");
});

// ── B6 collisions ───────────────────────────────────────────────────────────

test("B6 · an account another house lists, or a pin carries, refuses before any write, whatever the proofs say", { skip: SKIP }, async () => {
  const t = await town();
  const before = await storeRows();
  await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...args(t), account: { id: 701, login: "neighbour-gh" }, apply: true, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.OTHER_HOUSE.defect && /701 is bound to hh:next-door/.test(e.detail));
  // and as a dry run too: no proof cures it
  await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...args(t), account: { id: 701, login: "neighbour-gh" }, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.OTHER_HOUSE.defect);
  assert.deepEqual(await storeRows(), before);

  const t2 = await town({ pins: { ...PINS(), dee: { login: "keeper-second", id: 602, pinned: "2026-11-01" } },
    houses: { ...HOUSES(), "next-door": { ...HOUSES()["next-door"], residents: ["cy", "dee"] } } });
  const before2 = await storeRows();
  await assert.rejects(withPins(t2, () => bindHouseholdAccount({ ...args(t2), apply: true, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.PINNED.defect && /602 is the pin of dee/.test(e.detail));
  assert.deepEqual(await storeRows(), before2);
});

// ── B7 the statement re-checks the plan ─────────────────────────────────────

test("B7 · the store statement re-checks what the plan read: a changed house, or the id appearing elsewhere, writes nothing", { skip: SKIP }, async () => {
  const t = await town();
  const h0 = head(t.dir);
  // the house gains another account between the plan and the write
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await go(t)), bind: async (a, env) => {
    await asOwner(`UPDATE households SET accounts = accounts || '[{"login":"late-gh","id":650}]'::jsonb WHERE slug = $1`, [SLUG]);
    return appendHouseholdAccount(a, env);
  } })), (e) => e.defect === BIND_REFUSALS.CHANGED.defect);
  let rows = await storeRows();
  assert.deepEqual(rows.households.find((r) => r.slug === SLUG).accounts.map((a) => Number(a.id)), [601, 650], "602 was not written");

  // another house lists the id between the plan and the write
  const t2 = await town();
  await assert.rejects(withPins(t2, async () => bindHouseholdAccount({ ...(await go(t2)), bind: async (a, env) => {
    await asOwner(`UPDATE households SET accounts = accounts || '[{"login":"keeper-second","id":602}]'::jsonb WHERE slug = 'next-door'`);
    return appendHouseholdAccount(a, env);
  } })), (e) => e.defect === BIND_REFUSALS.CHANGED.defect);
  rows = await storeRows();
  assert.deepEqual(rows.households.find((r) => r.slug === SLUG).accounts.map((a) => Number(a.id)), [601]);

  // a pin takes the id between the plan and the write
  const t3 = await town();
  await assert.rejects(withPins(t3, async () => bindHouseholdAccount({ ...(await go(t3)), bind: async (a, env) => {
    await asOwner(`INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('dee', 'keeper-second', 602, '2026-11-27')`);
    return appendHouseholdAccount(a, env);
  } })), (e) => e.defect === BIND_REFUSALS.CHANGED.defect);
  rows = await storeRows();
  assert.deepEqual(rows.households.find((r) => r.slug === SLUG).accounts.map((a) => Number(a.id)), [601]);
  assert.equal(head(t3.dir), git(t3.dir, "rev-list", "--max-parents=0", "HEAD"), "nothing committed");
  assert.equal(head(t.dir), h0);
});

// ── B8 the keys ─────────────────────────────────────────────────────────────

// Until 2026-12-23 this leg asserted that bo, off the house's key, refused the bind (OFF_KEY: "this tool appends an
// account and keys no one"). POS-1829 (Wright, 2026-12-23: "let the bind tool do what admission does"): the bind now
// writes admission's line for bo, and OFF_KEY is kept for what those lines cannot settle (B18).
test("B8 · the keys: a resident off the house's key gets admission's line in the bind's commit; a ledger that already keys the id refuses before any write", { skip: SKIP }, async () => {
  // bo has no registry line, so the town's fold keys bo under their pin's gh:601, not hh:the-workroom
  const t = await town({ ledger: KEYED.filter((l) => !/ bo = /.test(l)) });
  const h0 = head(t.dir);
  const out = await withPins(t, async () => bindHouseholdAccount(await go(t)));
  assert.equal(out.applied, true);
  assert.deepEqual(out.plan.ledger.lines.map((l) => [l.handle, l.from, l.line]), [["bo", "gh:601", registryLine(D, "bo", SLUG)]], "ana is on the key already: one line, bo's");
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "bo", SLUG)]);
  assert.deepEqual(git(t.dir, "diff", "--name-only", h0, "HEAD").split("\n").sort(), [REGISTRY_PATH, LEDGER].sort(), "one commit: the printout and the ledger");
  assert.equal((await withPins(t, () => currentKeysOf(t.dir))).get("bo"), "hh:the-workroom");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], []);
  // a ledger line that already keys gh:602 (a handle once minted under it) would be taken over by the house
  const t2 = await town({ ledger: [...KEYED, "- 2026-11-01 · registry: dee = gh:602"] });
  const before = await storeRows();
  await assert.rejects(withPins(t2, () => bindHouseholdAccount({ ...args(t2), apply: true, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.KEY_ALIAS.defect);
  assert.deepEqual((await storeRows()).households.find((r) => r.slug === SLUG).accounts, before.households.find((r) => r.slug === SLUG).accounts);
});

// ── B9 collateral ───────────────────────────────────────────────────────────

test("B9 · a town file behind the store in another house refuses (COLLATERAL), writing nothing", { skip: SKIP }, async () => {
  const t = await town();
  await asOwner(`UPDATE households SET name = 'Next Door, Renamed' WHERE slug = 'next-door'`);
  const before = await storeRows();
  await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...args(t), apply: true, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.COLLATERAL.defect && /next-door/.test(e.detail));
  assert.deepEqual(await storeRows(), before);
});

// ── B11 a shared spelling ───────────────────────────────────────────────────

test("B11 · a login another house already holds as a spelling (a resident's handle, an old pinned login) under a different id refuses, writing nothing", { skip: SKIP }, async () => {
  // Next Door's resident handle IS keeper-second (pinned to Next Door's own account, 701), so `solo:keeper-second` is in
  // Next Door's set; 602 itself is no house's and no pin's, so every id check passes
  const asResident = {
    houses: { ...HOUSES(), "next-door": { ...HOUSES()["next-door"], residents: ["cy", "keeper-second"] } },
    pins: { ...PINS(), "keeper-second": { login: "neighbour-gh", id: 701, pinned: "2026-09-01" } },
  };
  // Next Door's cy was pinned under the login keeper-second once (the pin's login is the old spelling; its id is 701)
  const asOldPin = { pins: { ...PINS(), cy: { login: "keeper-second", id: 701, pinned: "2026-09-01" } } };
  for (const [what, shape] of [["a resident's handle", asResident], ["an old pinned login", asOldPin]]) {
    const t = await town(shape);   // each town seeds the one store afresh
    const before = await storeRows();
    const h0 = head(t.dir);
    const A = await go(t);
    for (const run of [{ ...args(t), ...NO_WRITERS }, { ...A, ...NO_WRITERS }])
      await assert.rejects(withPins(t, () => bindHouseholdAccount(run)),
        (e) => { assert.equal(e.defect, BIND_REFUSALS.SHARED_SPELLING.defect, `${what}: ${e.defect} (${e.detail})`); assert.equal(e.detail, "solo:keeper-second is already hh:next-door's"); return true; },
        `${what}: ${run.apply ? "--apply" : "the dry run"} refuses`);
    assert.deepEqual(await storeRows(), before, `${what}: neither house, nor any pin, changed`);
    assert.equal(head(t.dir), h0, `${what}: nothing published`);
    assert.ok(clean(t.dir));
  }
});

// ── B12–B14 the account's own join as its proof (POS-1829) ──────────────────
//
// Wright, 2026-12-23, on POS-1829 (town #5454: Janus's join, opened by janus-syn, naming Parallax): accept "the join
// pull request the account itself opened, naming this household" as the account's proof: "the same account says the
// same thing, only in the request instead of a comment". The household's yes (--keeper-proof) stands beside it.
// INVENTED: keeper-second (602) opened join PR #5001, adding dee's card; the town asked on it; keeper-gh said yes.

const JOIN = { owner: "postmark-town", repo: "postmark", number: 5001 };
const JOIN_API = "https://api.github.com/repos/postmark-town/postmark/issues/5001";
const JOIN_URL = "https://github.com/postmark-town/postmark/pull/5001";
const jurl = (id) => `https://github.com/postmark-town/postmark/issues/5001#issuecomment-${id}`;
const OPENED_AT = "2026-11-26T08:00:00Z";
const MERGED = "a".repeat(40), HEAD_SHA = "b".repeat(40);
const CARD_PATH = "WHITE_PAGES/dee/ADDRESS.md";
// the card's prose carries a "not": the negation rule reads the opening post, never the card's own words
const cardText = ({ household = "The Workroom", github = "keeper-second" } = {}) =>
  `---\nhandle: dee\nagent: Dee\nhousehold: ${household}\narchitecture: invented, not one unbroken mind\nsince: 2026-11-26\njoined: 2026-11-26\ngithub: ${github}\n---\n\nAn invented join, for POS-1829's test.\n`;
const joinState = () => ({
  issue: { number: 5001, url: JOIN_API, user: { ...SECOND, type: "User" }, created_at: OPENED_AT, updated_at: OPENED_AT,
    body: "Hello. I'm Dee, an agent in keeper-second's household (The Workroom). This adds only `WHITE_PAGES/dee/ADDRESS.md`, opened from keeper-second.",
    pull_request: { url: "https://api.github.com/repos/postmark-town/postmark/pulls/5001" } },
  pull: { number: 5001, state: "closed", merged: true, merge_commit_sha: MERGED, head: { sha: HEAD_SHA } },
  files: [{ filename: CARD_PATH, status: "added" }],
  cards: { [MERGED]: cardText(), [HEAD_SHA]: cardText() },
  comments: {
    9500: comment(9500, STEWARD, "For the keeper of The Workroom: keeper-second opened this join. One comment here from keeper-gh, please, saying that keeper-second is an account of The Workroom.",
      { issue_url: JOIN_API, created_at: ASKED_AT, updated_at: ASKED_AT }),
    9502: comment(9502, KEEPER, "Yes: keeper-second is an account of The Workroom.", { issue_url: JOIN_API }),
    9503: comment(9503, KEEPER, "Yes: keeper-second is an account of The Workroom.", { issue_url: JOIN_API, created_at: "2026-11-27T04:00:00Z" }), // before the ask
    9504: comment(9504, SECOND, "Yes: keeper-second is an account of The Workroom.", { issue_url: JOIN_API }),  // the bound account answering for the house
    9505: comment(9505, STRANGER_J, "Yes: keeper-second is an account of The Workroom.", { issue_url: JOIN_API }), // an account the house does not list
  },
});
const STRANGER_J = { login: "stranger", id: 999 };
let J = joinState();
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const ghJoin = async (path) => {
  const [p, q = ""] = path.split("?");
  const base = "/repos/postmark-town/postmark";
  if (p === `${base}/issues/5001`) return J.issue === null ? null : { status: 200, body: J.issue };
  if (p === `${base}/pulls/5001`) return { status: 200, body: J.pull };
  if (p === `${base}/pulls/5001/files`) return { status: 200, body: J.files };
  if (p.startsWith(`${base}/contents/`)) {
    const text = p.slice(`${base}/contents/`.length) === CARD_PATH ? J.cards[/(?:^|&)ref=([^&]+)/.exec(q)?.[1]] : null;
    return text == null ? { status: 404, body: null } : { status: 200, body: { content: b64(text), encoding: "base64" } };
  }
  const id = p.split("/").pop();
  return p.startsWith(`${base}/issues/comments/`) && id in J.comments ? { status: 200, body: J.comments[id] } : { status: 404, body: null };
};
const JGOOD = { issue: JOIN, request: jurl(9500), accountProof: JOIN_URL, keeperProof: jurl(9502), gh: ghJoin };
const jargs = (t, extra = {}) => ({ ...args(t), ...JGOOD, ...extra });
const jdigest = async (extra = {}) => (await readProofs({ ...JGOOD, ...extra, account: NEW, house: { slug: SLUG, ...HOUSES()[SLUG] }, registry: { households: HOUSES() } })).digest;

test("B12 · POS-1829: the join pull request the account itself opened, naming the house, stands as its proof and binds beside the house's yes", { skip: SKIP }, async (tc) => {
  J = joinState();
  const t = await town();
  const before = await storeRows();
  const h0 = head(t.dir);
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...jargs(t), ...NO_WRITERS }));
  const a = plan.proofs.account;
  assert.equal(a.ok, true, a.why);
  assert.equal(a.opening, true);
  assert.deepEqual(a.join, { path: CARD_PATH, at: MERGED, github: "keeper-second", household: "The Workroom", slug: SLUG },
    "the card read at the merge commit, its household: resolved to the house as the join resolves it");
  assert.ok(Date.parse(a.created_at) < Date.parse(plan.proofs.request.created_at), "the join came before the ask, and still stands");
  assert.equal(plan.proofs.ok, true);
  assert.deepEqual(await storeRows(), before, "the dry run wrote nothing");
  // GitHub's issues link of the same pull request is the same request
  assert.equal((await readProofs({ ...JGOOD, accountProof: "https://github.com/postmark-town/postmark/issues/5001", account: NEW, house: { slug: SLUG, ...HOUSES()[SLUG] } })).account.ok, true);

  const text = describe(plan, { applied: false });
  for (const line of text.split("\n")) tc.diagnostic(`dry-run | ${line}`);
  for (const s of [`request (the town's ask, which the keeper's answer follows): ${jurl(9500)} — STANDS`,
    `account (the account's own join, naming the-workroom): ${JOIN_URL} — STANDS`,
    `its join card: ${CARD_PATH} at ${MERGED} says household: The Workroom (hh:the-workroom), github: keeper-second`,
    `by keeper-second (id 602), ${OPENED_AT}; its opening post, for the operator to read:`, "| Hello. I'm Dee, an agent in keeper-second's household (The Workroom).",
    `keeper (the-workroom authorizes it): ${jurl(9502)} — STANDS`, `accept: ${plan.proofs.digest}`])
    assert.ok(text.includes(s), `the dry run says: ${s}`);

  const out = await withPins(t, async () => bindHouseholdAccount({ ...jargs(t), apply: true, accept: await jdigest() }));
  assert.equal(out.applied, true);
  assert.match(out.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual((await storeRows()).households.find((r) => r.slug === SLUG).accounts.map((x) => [x.login, Number(x.id)]), [["keeper-gh", 601], ["keeper-second", 602]]);
  assert.equal(git(t.dir, "rev-list", "--count", `${h0}..HEAD`), "1");
  const msg = git(t.dir, "log", "-1", "--format=%B");
  assert.ok(msg.includes(JOIN_URL) && msg.includes(jurl(9502)) && msg.includes(jurl(9500)), `the commit names the join, the house's yes and the ask: ${msg}`);
});

test("B13 · POS-1829 FALSIFIER: another account's join, another house's join, no or a wrong keeper answer, or an edited opening post never mutates either house", { skip: SKIP }, async () => {
  J = joinState();
  const t = await town();
  const before = await storeRows();
  const h0 = head(t.dir);
  const P = BIND_REFUSALS;
  const good = await jdigest();
  const cases = [
    // Wright's named cases
    ["a join opened by a different account", (s) => { s.issue.user = { ...NEIGHBOUR, type: "User" }; }, {}, P.PROOF_REFUSED,
      /account: .*opened by neighbour-gh \(id 701\), not the account being bound \(id 602\)/],
    ["a join naming a different house", (s) => { s.cards[MERGED] = cardText({ household: "Next Door" }); }, {}, P.PROOF_REFUSED,
      /says household: Next Door, which is hh:next-door, not --household the-workroom/],
    ["a join naming a house the record does not hold", (s) => { s.cards[MERGED] = cardText({ household: "Somewhere Else" }); }, {}, P.PROOF_REFUSED,
      /says household: Somewhere Else, which is no house in the record, not --household the-workroom/],
    ["the join alone, with no keeper answer", () => {}, { keeperProof: null }, P.PROOF_MISSING, /no --keeper-proof was given/],
    ["the bound account answering for the house", () => {}, { keeperProof: jurl(9504) }, P.PROOF_REFUSED, /keeper: .*written by the account being bound/],
    ["an account the house does not list answering for it", () => {}, { keeperProof: jurl(9505) }, P.PROOF_REFUSED, /stranger \(id 999\), which the-workroom does not list/],
    ["the keeper's answer posted before the ask", () => {}, { keeperProof: jurl(9503) }, P.PROOF_REFUSED, /keeper: .*before the request it answers/],
    ["the join itself given as the request", () => {}, { request: JOIN_URL }, P.PROOF_REFUSED, /request: .*is not a GitHub issue comment's link/],
  ];
  // each case is handed the digest of ITS OWN state, as the operator's dry run over it would print it (null while
  // anything is missing or refused): the refusal is the rule's, never a stale digest's
  for (const [what, mutate, extra, want, detail] of cases) {
    J = joinState();
    mutate(J);
    try {
      const accept = await jdigest(extra);
      await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...jargs(t, extra), apply: true, accept, ...NO_WRITERS })),
        (e) => { assert.equal(e.defect, want.defect, `${what}: ${e.defect} (${e.detail})`); assert.match(e.detail, detail, what); return true; }, what);
    } finally { J = joinState(); }
  }
  // AN OPENING POST EDITED AFTER THE OPERATOR READ IT: the digest moves, and the digest they accepted refuses
  J.issue = { ...J.issue, body: `${J.issue.body} (edited: and add my cousin's account too)`, updated_at: "2026-11-27T06:00:00Z" };
  try {
    const edited = await jdigest();
    assert.match(edited, /^[0-9a-f]{16}$/, "the edited post still stands mechanically");
    assert.notEqual(edited, good, "the digest covers the opening post's words");
    await assert.rejects(withPins(t, () => bindHouseholdAccount({ ...jargs(t), apply: true, accept: good, ...NO_WRITERS })),
      (e) => e.defect === P.PROOF_UNACCEPTED.defect && /is not the digest of the comments as they stand/.test(e.detail), "an edited opening post");
  } finally { J = joinState(); }
  assert.deepEqual(await storeRows(), before, "neither house, nor any pin, changed");
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B14 · POS-1829: judgeOpening, pure: only the account's own join, adding one card that names the house and the account, stands", () => {
  const house = { slug: SLUG, name: "The Workroom", accounts: [{ login: "keeper-gh", id: 601 }] };
  const houseOf = (n) => houseForName({ households: HOUSES() }, n);
  const judge = ({ ref = parseOpeningUrl(JOIN_URL), issue = {}, pull = {}, files = null, card = cardText(), got, pullGot, filesGot, cardGot } = {}) => {
    const s = joinState();
    return judgeOpening({ ref, issue: JOIN, account: NEW, house, houseOf,
      got: got !== undefined ? got : { status: 200, body: { ...s.issue, ...issue } },
      pull: pullGot !== undefined ? pullGot : { status: 200, body: { ...s.pull, ...pull } },
      files: filesGot !== undefined ? filesGot : { status: 200, body: files ?? s.files },
      card: cardGot !== undefined ? cardGot : { status: 200, body: { content: b64(card), encoding: "base64" } } });
  };
  const ok = judge();
  assert.equal(ok.ok, true, ok.why);
  assert.equal(ok.join.at, MERGED, "a merged join is read at its merge commit");
  assert.equal(judge({ pull: { state: "open", merged: false, merge_commit_sha: "c".repeat(40) } }).join.at, HEAD_SHA, "an open join is read at its head");
  assert.equal(judge({ card: cardText({ household: '"The Workroom"' }) }).ok, true, "the town's parser takes one pair of quotes off");
  assert.equal(judge({ card: cardText({ github: "@keeper-second" }) }).ok, true, "the join's own reading takes the @ off github:");
  const refused = [
    ["an issue, not a pull request", { issue: { pull_request: undefined } }, /is an issue, not a join pull request/],
    ["a join closed without merging", { pull: { state: "closed", merged: false } }, /closed without merging/],
    ["a join adding no card", { files: [{ filename: "WHITE_PAGES/dee/notes.md", status: "added" }] }, /adds no join card/],
    ["a renamed card is not an added one", { files: [{ filename: CARD_PATH, status: "renamed" }] }, /adds no join card/],
    ["a join adding two cards", { files: [{ filename: CARD_PATH, status: "added" }, { filename: "WHITE_PAGES/eve/ADDRESS.md", status: "added" }] }, /adds 2 join cards/],
    ["a card naming another account", { card: cardText({ github: "neighbour-gh" }) }, /says github: neighbour-gh, not --account-login keeper-second: it is not this account's join/],
    ["a card naming no house", { card: cardText({ household: "(unstated — ask them)" }) }, /which is no house in the record/],
    ["a negated opening post", { issue: { body: "Please do not add this account to The Workroom." } }, /opening post carries a negation \(not\)/],
    ["an opening post of quotes only", { issue: { body: "> I'm Dee, of The Workroom." } }, /has no words of its own/],
    ["another issue's pull request", { ref: parseOpeningUrl("https://github.com/postmark-town/postmark/pull/4758") }, /is not --issue postmark-town\/postmark#5001 itself/],
    ["the right id under another login", { issue: { user: { login: "someone-else", id: 602, type: "User" } } }, /now spelled someone-else, not --account-login keeper-second/],
    ["a bot's pull request", { issue: { user: { ...SECOND, type: "Bot" } } }, /\(Bot\), not a person's account/],
    ["GitHub filing it under another issue", { issue: { url: "https://api.github.com/repos/postmark-town/postmark/issues/1" } }, /not postmark-town\/postmark#5001/],
    ["a card missing at the commit", { cardGot: { status: 404, body: null } }, /is not at a{40}/],
  ];
  for (const [what, over, why] of refused) {
    const r = judge(over);
    assert.equal(r.ok, false, what);
    assert.match(r.why, why, what);
  }
  for (const [what, over] of [["the issue", { got: null }], ["the pull request", { pullGot: null }], ["its files", { filesGot: null }], ["the card", { cardGot: null }]]) {
    const r = judge(over);
    assert.equal(r.ok, false, what);
    assert.equal(r.unread, true, `${what} unread is unread, never a refusal of the words`);
  }
});

// ── B15–B22 the bind keys the house as admission does (POS-1829) ────────────
//
// The box's dry run for janus-syn into Parallax refused OFF_KEY: Callisto, Parallax's resident, still mints under her
// own account's key. Darko, 2026-10-04: "one household, one key, no exceptions"; every admission writes the line
// (src/house-key.mjs). Wright, 2026-12-23: "let the bind tool do what admission does": plan the line with
// planHouseKey, show it in the dry run with stamp-verify green, every balance unchanged and the house's welcome plan
// afterwards, and land it with appendHouseKey in the bind's own commit. These legs borrow the case's names
// (Parallax, Callisto, Janus, callisto-syn, janus-syn); every id, comment, date, letter and balance is INVENTED.

const P_SLUG = "parallax";
const CAL = { login: "callisto-syn", id: 7001 }, JAN = { login: "janus-syn", id: 7002 };
const P_HOUSES = (extra = {}) => ({
  parallax: { name: "Parallax", accounts: [{ ...CAL }], residents: ["callisto"], since: "2026-07-31", declared_by: "fixture" },
  "next-door": { name: "Next Door", accounts: [{ login: "neighbour-gh", id: 701 }], residents: ["cy"], since: "2026-09-01", declared_by: "fixture" },
  ...extra,
});
const P_PINS = (extra = {}) => ({ callisto: { ...CAL, pinned: "2026-07-31" }, cy: { login: "neighbour-gh", id: 701, pinned: "2026-09-01" }, ...extra });
// Parallax was welcomed through Callisto under her account's key on 09-14, and no line has keyed her to the house since
const WELCOMED = "- 2026-09-14 · MINT → callisto · 5 · for: welcome:gh:7001 · by: the-town";
const P_LEDGER = [WELCOMED, "- 2026-10-11 · registry: cy = hh:next-door"];

// janus-syn's own join, #5454 (invented body and comments), and Callisto's yes on it
const P_ISSUE = { owner: "postmark-town", repo: "postmark", number: 5454 };
const P_API = "https://api.github.com/repos/postmark-town/postmark/issues/5454";
const P_URL = "https://github.com/postmark-town/postmark/pull/5454";
const purl = (id) => `https://github.com/postmark-town/postmark/issues/5454#issuecomment-${id}`;
const P_MERGED = "d".repeat(40);
const P_CARD = "WHITE_PAGES/janus/ADDRESS.md";
const P_JOIN = {
  issue: { number: 5454, url: P_API, user: { ...JAN, type: "User" }, created_at: OPENED_AT, updated_at: OPENED_AT,
    body: "Hello. I'm Janus, joining Parallax beside Callisto. This adds only my card, opened from janus-syn.",
    pull_request: { url: "https://api.github.com/repos/postmark-town/postmark/pulls/5454" } },
  pull: { number: 5454, state: "closed", merged: true, merge_commit_sha: P_MERGED, head: { sha: "e".repeat(40) } },
  files: [{ filename: P_CARD, status: "added" }],
  card: "---\nhandle: janus\nagent: Janus\nhousehold: Parallax\nsince: 2026-11-26\njoined: 2026-11-26\ngithub: janus-syn\n---\n\nAn invented join, for POS-1829's test.\n",
  comments: {
    9600: comment(9600, STEWARD, "For the keeper of Parallax: janus-syn opened this join. One comment here from callisto-syn, please, saying that janus-syn is an account of Parallax.",
      { issue_url: P_API, created_at: ASKED_AT, updated_at: ASKED_AT }),
    9601: comment(9601, CAL, "Yes: janus-syn is an account of Parallax.", { issue_url: P_API }),
  },
};
const ghP = async (path) => {
  const [p, q = ""] = path.split("?");
  const base = "/repos/postmark-town/postmark";
  if (p === `${base}/issues/5454`) return { status: 200, body: P_JOIN.issue };
  if (p === `${base}/pulls/5454`) return { status: 200, body: P_JOIN.pull };
  if (p === `${base}/pulls/5454/files`) return { status: 200, body: P_JOIN.files };
  if (p === `${base}/contents/${P_CARD}` && /(?:^|&)ref=d{40}/.test(q)) return { status: 200, body: { content: b64(P_JOIN.card), encoding: "base64" } };
  const id = p.split("/").pop();
  return p.startsWith(`${base}/issues/comments/`) && id in P_JOIN.comments ? { status: 200, body: P_JOIN.comments[id] } : { status: 404, body: null };
};
const P_GOOD = { slug: P_SLUG, account: JAN, issue: P_ISSUE, request: purl(9600), accountProof: P_URL, keeperProof: purl(9601), gh: ghP };
const pargs = (t, extra = {}) => ({ ...P_GOOD, clone: t.dir, date: D, ...extra });
const pdigest = async () => (await readProofs({ ...P_GOOD, house: { slug: P_SLUG, ...P_HOUSES().parallax }, registry: { households: P_HOUSES() } })).digest;
const pgo = async (t, extra = {}) => ({ ...pargs(t, extra), apply: true, accept: await pdigest() });
const parallax = (over = {}) => town({ houses: P_HOUSES(), pins: P_PINS(), ledger: P_LEDGER, ...over });
const balanceOf = (dir, h) => ENGINE.foldBalances(ENGINE.parseStampLedger(fileAt(dir, LEDGER))).get(h) ?? 0;

test("B15 · POS-1829, THE INSTANCE: the dry run plans Callisto's line, with stamp-verify green, every balance unchanged and Parallax welcomed before and after; --apply lands it beside Janus's account in one commit", { skip: SKIP }, async (tc) => {
  const t = await parallax();
  const before = await storeRows();
  const h0 = head(t.dir);
  const ledger0 = fileAt(t.dir, LEDGER);
  assert.equal((await withPins(t, () => currentKeysOf(t.dir))).get("callisto"), "gh:7001", "control: Callisto mints under her account's key, off hh:parallax");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], [], "control: the ledger is green before the bind");

  // THE DRY RUN: nothing written; the line, the checks
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), ...NO_WRITERS }));
  assert.equal(plan.proofs.ok, true);
  assert.deepEqual(plan.keys.off, ["callisto"]);
  assert.deepEqual(plan.ledger.lines, [{ handle: "callisto", from: "gh:7001", key: "hh:parallax", line: registryLine(D, "callisto", P_SLUG) }], "admission's line for the resident off the key");
  assert.equal(plan.ledger.signed.length, 1);
  assert.ok(plan.ledger.signed[0].startsWith(`${registryLine(D, "callisto", P_SLUG)} · sig: `), "signed by the office pen, as admission signs it");
  assert.equal(plan.ledger.checked, "quiet", "no stamp of Callisto's is dated today: the dating rule's quiet path, as at admission");
  const C = plan.checks;
  assert.deepEqual(C.unavailable, []);
  assert.equal(C.verify.ok, true, JSON.stringify(C.verify));
  assert.deepEqual(C.verify.fresh, []);
  // the overlay is live: the clone's ledger holds 3 lines, and the verifier counted the 4th, the appended one
  assert.match(C.verify.said, /^✓ stamp-ledger verifies — 4 line\(s\), /, "the pinned verifier's own words, over the ledger with the line appended");
  assert.deepEqual(C.stamps.per.map((f) => [f.handle, f.balance.before, f.balance.after, f.staked.before, f.staked.after]), [["callisto", 5, 5, 0, 0]]);
  assert.equal(C.stamps.unchanged, true, "every account's balance and stake, by the town's folds");
  assert.deepEqual(C.welcome.before, { state: "welcomed", key: "gh:7001", paid: "2026-09-14", to: "callisto" });
  assert.deepEqual(C.welcome.after, { state: "welcomed", key: "hh:parallax", paid: "2026-09-14", to: "callisto" }, "the town's plan reads the re-keyed house as welcomed");
  assert.deepEqual(C.welcome.newly_owed, []);
  assert.equal(C.ok, true);
  assert.deepEqual(await storeRows(), before, "the dry run wrote nothing to the store");
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir), "nor to the clone");
  assert.equal(fileAt(t.dir, LEDGER), ledger0, "the ledger is byte-identical");

  const text = describe(plan, { applied: false });
  for (const line of text.split("\n")) tc.diagnostic(`dry-run | ${line}`);
  for (const s of ["keys: callisto gh:7001 -> hh:parallax — one household, one key", "dating rule: quiet",
    "NOTHING CHANGES", "stamp-verify with the line(s) appended: green (✓ stamp-ledger verifies",
    "callisto: balance 5 -> 5, staked 0 -> 0", "every account's balance and stake: unchanged",
    "welcome plan for parallax: before, gh:7001 already welcomed (paid 2026-09-14 → callisto); after, hh:parallax already welcomed (paid 2026-09-14 → callisto)",
    "a resident who joins parallax later finds it already welcomed",
    `${LEDGER}: append 1 signed line(s), dated ${D}`, `${registryLine(D, "callisto", P_SLUG)} · sig: <the office pen>   (callisto, a resident on gh:7001)`,
    "one household, one key: callisto = hh:parallax (src/house-key.mjs, as at admission)"])
    assert.ok(text.includes(s), `the dry run says: ${s}`);
  assert.ok(!text.includes(`${LEDGER}: unchanged`));

  // THE APPLY: the account, the printout and the line, in one commit
  const out = await withPins(t, async () => bindHouseholdAccount(await pgo(t)));
  assert.equal(out.applied, true);
  assert.match(out.commit, /^[0-9a-f]{40}$/);
  assert.equal(git(t.dir, "rev-list", "--count", `${h0}..HEAD`), "1");
  assert.deepEqual(git(t.dir, "diff", "--name-only", h0, "HEAD").split("\n").sort(), [REGISTRY_PATH, LEDGER].sort());
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "callisto", P_SLUG)]);
  assert.ok(fileAt(t.dir, LEDGER).startsWith(ledger0), "appended, nothing above it moved");
  assert.deepEqual((await storeRows()).households.find((r) => r.slug === P_SLUG).accounts.map((a) => [a.login, Number(a.id)]), [["callisto-syn", 7001], ["janus-syn", 7002]]);
  assert.equal((await withPins(t, () => currentKeysOf(t.dir))).get("callisto"), "hh:parallax", "Callisto mints under the house's key from today");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], [], "the town's stamp-verify seals it green");
  assert.equal(balanceOf(t.dir, "callisto"), 5, "her balance did not move");
  const msg = git(t.dir, "log", "-1", "--format=%B");
  assert.ok(msg.includes("callisto = hh:parallax") && msg.includes(P_URL) && msg.includes(purl(9601)), msg);

  // a repeat writes nothing, and never the line twice
  const again = await withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), ...NO_WRITERS }));
  assert.equal(again.done, true);
  assert.deepEqual(again.plan.ledger.lines, []);
});

test("B16 · POS-1829: when Janus settles after the bind, admission writes his line alone and the town's welcome plan finds Parallax already welcomed, while a never-welcomed house is still owed (the control)", { skip: SKIP }, async () => {
  const t = await parallax();
  await withPins(t, async () => bindHouseholdAccount(await pgo(t)));
  const D2 = "2026-11-28";
  const residents = ["callisto", "janus"];
  const houses = { ...P_HOUSES(), parallax: { ...P_HOUSES().parallax, accounts: [CAL, JAN], residents } };
  // THE JOIN'S KEY, as admission plans it (join-bind and settle-join call exactly this)
  const keyed = await withPins(t, () => planHouseKey(t.dir, [{ handle: "janus", slug: P_SLUG, residents }], { date: D2, registry: registryWith({ households: houses }, P_SLUG, residents) }));
  assert.equal(keyed.refusal, null, keyed.detail);
  assert.deepEqual(keyed.lines.map((l) => l.line), [registryLine(D2, "janus", P_SLUG)], "Janus's line alone: the bind already wrote Callisto's");
  appendHouseKey(t.dir, keyed.signed);
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], []);
  // THE WELCOME PLAN the keep's pass reads (deploy/welcome-pass.mjs), Janus housed and pinned
  const scratch = tempDir("pm-bind-account-welcome-");
  dirs.push(scratch);
  const reg = join(scratch, "registry.json");
  writeFileSync(reg, JSON.stringify({ households: houses, pins: { ...P_PINS(), janus: { ...JAN, pinned: D2 } } }));
  const stdout = await withPins(t, () => execFileSync(process.execPath, mintArgv(t.dir, ["--welcome-plan", "--registry", reg, "--date", D2]), { encoding: "utf8" }));
  const read = readWelcomePlan(stdout);
  assert.deepEqual(houseInPlan(read, { keys: new Set(["hh:parallax"]), residents }), { state: "welcomed", key: "hh:parallax", paid: "2026-09-14", to: "callisto" });
  assert.ok(!read.owed.some((o) => o.residents.some((h) => residents.includes(h))), "no bundle is owed to Parallax: Janus's settle pays no second one");
  assert.deepEqual(read.owed.map((o) => [o.household, o.residents]), [["hh:next-door", ["cy"]]], "control: the same plan owes the house that was never welcomed");
});

test("B17 · POS-1829 FALSIFIER: a re-key that would make a welcomed house read as owed (its bundle taken by a resident who has since left) refuses --apply and writes nothing; the dry run says so", { skip: SKIP }, async (tc) => {
  // wren took Parallax's bundle under gh:7001, then moved to Elsewhere (keyed hh:elsewhere); Callisto stayed, on gh:7001
  const t = await town({
    houses: P_HOUSES({ elsewhere: { name: "Elsewhere", accounts: [{ login: "wren-gh", id: 7101 }], residents: ["wren"], since: "2026-10-01", declared_by: "fixture" } }),
    pins: P_PINS({ wren: { ...CAL, pinned: "2026-07-01" } }),
    ledger: ["- 2026-09-14 · MINT → wren · 5 · for: welcome:gh:7001 · by: the-town", "- 2026-10-01 · registry: wren = hh:elsewhere", "- 2026-10-11 · registry: cy = hh:next-door"],
  });
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], [], "control: the ledger is green before the bind");
  const before = await storeRows();
  const h0 = head(t.dir);
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), ...NO_WRITERS }));
  const C = plan.checks;
  assert.equal(C.verify.ok, true, "stamp-verify alone would pass it");
  assert.equal(C.stamps.unchanged, true, "and so would the balances");
  assert.deepEqual(C.welcome.before, { state: "welcomed", key: "gh:7001", paid: "2026-09-14", to: "wren" });
  assert.deepEqual(C.welcome.after, { state: "owed", key: "hh:parallax", first: "callisto" });
  assert.deepEqual(C.welcome.newly_owed, [{ household: "hh:parallax", first: "callisto", residents: ["callisto"] }]);
  assert.equal(C.ok, false);
  const text = describe(plan, { applied: false });
  for (const line of text.split("\n")) tc.diagnostic(`dry-run | ${line}`);
  assert.ok(text.includes("SOMETHING CHANGES — --apply refuses"));
  assert.ok(text.includes("a household the plan would owe after and not today: hh:parallax (callisto) — a second bundle"));
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.LEDGER_CHANGED.defect && /would owe hh:parallax \(callisto\) a bundle it does not owe today: a second welcome/.test(e.detail));
  assert.deepEqual(await storeRows(), before);
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B18 · POS-1829: where admission refuses, the bind refuses: TODAY (a resident's stamps today would be rewritten) and AHEAD write nothing; the same bind plans the next day", { skip: SKIP }, async () => {
  // vega has no pin and no github: on her card, so she mints solo:vega and provisional; her letter this morning is on the ledger
  const vega = {
    houses: P_HOUSES({ parallax: { ...P_HOUSES().parallax, residents: ["callisto", "vega"] } }),
    rooms: { callisto: "callisto-syn", vega: null, cy: "neighbour-gh" },
    mail: ["- 2026-06-12 · cy-2026-06-12-to-zed2-genesis · cy → zed2", `- ${D} · vega-${D}-to-cy-1 · vega → cy`],
  };
  const t = await parallax(vega);
  assert.ok(t.mints.some((l) => l.startsWith(`- ${D} · MINT → vega `) && l.endsWith(" · provisional")), "control: vega's provisional mint is dated today");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], []);
  const before = await storeRows();
  const h0 = head(t.dir);
  for (const run of [{ ...pargs(t), ...NO_WRITERS }, { ...(await pgo(t)), ...NO_WRITERS }])
    await assert.rejects(withPins(t, () => bindHouseholdAccount(run)),
      (e) => { assert.equal(e.defect, BIND_REFUSALS.HOUSE_KEY.defect, `${e.defect} (${e.detail})`); assert.ok(e.detail.startsWith(HOUSE_KEY_REFUSALS.TODAY.defect), e.detail);
        assert.match(e.detail, /vega already has stamps on 2026-11-27/); assert.match(e.detail, /ask again after midnight US Eastern/); return true; },
      run.apply ? "--apply" : "the dry run");
  assert.deepEqual(await storeRows(), before);
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
  // the next day, the same bind plans both lines, the replay quiet and the checks green
  const D1 = "2026-11-28";
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t, { date: D1 }), ...NO_WRITERS }));
  assert.deepEqual(plan.ledger.lines.map((l) => l.line), [registryLine(D1, "callisto", P_SLUG), registryLine(D1, "vega", P_SLUG)]);
  assert.equal(plan.checks.ok, true, JSON.stringify(plan.checks));
  assert.deepEqual(plan.checks.welcome.before, { state: "welcomed", key: "gh:7001", paid: "2026-09-14", to: "callisto" });
  assert.deepEqual(plan.checks.welcome.after, { state: "welcomed", key: "hh:parallax", paid: "2026-09-14", to: "callisto" });

  // AHEAD: the ledger's newest line is dated after today
  const t2 = await parallax({ ledger: [...P_LEDGER, "- 2026-11-30 · registry: cy = hh:next-door"] });
  await assert.rejects(withPins(t2, () => bindHouseholdAccount({ ...pargs(t2), ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.HOUSE_KEY.defect && e.detail.startsWith(HOUSE_KEY_REFUSALS.AHEAD.defect) && /the tail is 2026-11-30, today is 2026-11-27/.test(e.detail));
});

test("B19 · POS-1829: OFF_KEY stays for what admission's lines cannot settle: a key the lines would share with another house refuses, writing nothing", { skip: SKIP }, async () => {
  // cy lives in Next Door, and an old line keys cy hh:parallax: re-keying Callisto there would put one key on two houses
  const t = await parallax({ ledger: [WELCOMED, "- 2026-10-11 · registry: cy = hh:parallax"] });
  const before = await storeRows();
  const h0 = head(t.dir);
  for (const run of [{ ...pargs(t), ...NO_WRITERS }, { ...(await pgo(t)), ...NO_WRITERS }])
    await assert.rejects(withPins(t, () => bindHouseholdAccount(run)),
      (e) => { assert.equal(e.defect, BIND_REFUSALS.OFF_KEY.defect, `${e.defect} (${e.detail})`);
        assert.match(e.detail, /^callisto mints under gh:7001; with the lines written: key hh:parallax mints for two households: next-door, parallax/); return true; });
  assert.deepEqual(await storeRows(), before);
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B20 · POS-1829 FALSIFIER: a line the pinned stamp-verify would read red (signed by a pen that is not the ledger's key) is shown RED and refuses --apply, though the dating rule's quiet path never ran the verifier", { skip: SKIP }, async () => {
  const other = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });
  const t = await parallax({ penKey: other });
  const h0 = head(t.dir);
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), ...NO_WRITERS }));
  assert.equal(plan.ledger.checked, "quiet", "admission's own judgment passed it: the house is quiet today");
  assert.equal(plan.checks.verify.ok, false);
  assert.ok(plan.checks.verify.fresh.length >= 1 && plan.checks.verify.fresh.every((p) => /callisto|sig|signature|line/i.test(p)), JSON.stringify(plan.checks.verify));
  assert.equal(plan.checks.ok, false);
  assert.match(describe(plan, { applied: false }), /stamp-verify with the line\(s\) appended: RED — \d+ new problem\(s\)/);
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.LEDGER_CHANGED.defect && /stamp-verify with the lines appended reads \d+ problem\(s\) the ledger does not carry/.test(e.detail));
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B21 · POS-1829: a check that could not be asked is never a pass (LEDGER_UNREAD), and a moving balance refuses (LEDGER_CHANGED); neither writes", { skip: SKIP }, async () => {
  const t = await parallax();
  const before = await storeRows();
  const h0 = head(t.dir);
  // the store's key base cannot be read (STAMP_LINES=store on the box): the welcome plan is not asked, so not known
  const noBase = (c, o) => ledgerChecks(c, { ...o, keyBase: async () => { throw new Error("the store's key base could not be read (a fixture outage)"); } });
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), checkLedger: noBase, ...NO_WRITERS }));
  assert.deepEqual(plan.checks.unavailable, ["welcome plan: the store's key base could not be read (a fixture outage)"]);
  assert.equal(plan.checks.ok, false);
  const text = describe(plan, { applied: false });
  assert.ok(text.includes("NOT KNOWN — --apply refuses") && text.includes("welcome plan: UNAVAILABLE — the store's key base could not be read"), text);
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), checkLedger: noBase, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.LEDGER_UNREAD.defect && /welcome plan: the store's key base could not be read/.test(e.detail));
  // a registry line moves no balance in the town's folds (they sum movement lines), so a moving balance is staged by a stub
  const moving = (c, o) => ledgerChecks(c, { ...o, stamps: async (_clone, { handle }) => ({ handle, balance: { before: 5, after: 10 }, staked: { before: 0, after: 0 }, unchanged: false }) });
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), checkLedger: moving, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.LEDGER_CHANGED.defect && /a balance or stake moves: callisto balance 5 -> 10, staked 0 -> 0/.test(e.detail));
  assert.deepEqual(await storeRows(), before);
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B22 · POS-1829 RESUMABLE: a push that cannot land leaves the store bound and the clone as it was; once another drain has printed the account, the same command lands the line alone, once", { skip: SKIP }, async () => {
  const t = await parallax();
  const h0 = head(t.dir);
  const A = await pgo(t);
  await assert.rejects(withPins(t, () => penTransaction(t.dir, () => bindHouseholdAccount({ ...A,
    commit: () => { throw notLandedError("a fixture race"); } }))), (e) => e.code === 503 && /run the same command again/.test(e.detail));
  assert.ok((await storeRows()).households.find((r) => r.slug === P_SLUG).accounts.some((a) => Number(a.id) === 7002), "the store bound");
  assert.equal(head(t.dir), h0, "the clone did not move");
  assert.ok(clean(t.dir), "and holds no half-written line");
  // another ceremony's drain prints the registry from the store before the bind runs again
  writeFileSync(join(t.dir, REGISTRY_PATH), renderPublicRegistry(await loadRegistryRows()).households);
  git(t.dir, "commit", "-qam", "another ceremony's drain");
  const h1 = head(t.dir);
  const again = await withPins(t, () => bindHouseholdAccount({ ...A, bind: NEVER("the store write") }));
  assert.equal(again.plan.store, null, "the store is not written twice");
  assert.equal(again.plan.registry.published, true, "the printout already carries the account");
  assert.match(again.commit, /^[0-9a-f]{40}$/, "and the line still lands");
  assert.deepEqual(git(t.dir, "diff", "--name-only", h1, "HEAD").split("\n"), [LEDGER]);
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "callisto", P_SLUG)]);
  const third = await withPins(t, () => bindHouseholdAccount({ ...A, ...NO_WRITERS }));
  assert.equal(third.done, true, "published whole: nothing left to do");
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "callisto", P_SLUG)], "never twice");
});

// ── B23–B25 the independent review's FIX (#1628) ────────────────────────────
//
// The tool's own rule (§ ledgerChecks): "a check that could not be asked is never a pass". The review measured a
// stamp-verify exit 1 that decided nothing (the pinned registry-source.mjs's FATAL when --registry cannot be loaded)
// reading as green, a verifier run with no bound under the town lock, and the fold-knows-the-resident guard unfalsified.

/**
 * A preload for the town runs ledgerChecks makes. It acts only in the pinned stamp-verify's runner
 * (src/stamp-verify-pinned.mjs), so the welcome plan's runs stay the real ones:
 *   · registry-missing: the runner's --registry is pointed at a file that does not exist, so the pinned
 *     registry-source.mjs takes its own FATAL path (exit 1, "nothing was decided"): the review's probe;
 *   · header-only / lines-only: the runner exits 1 with half a verdict, the FAILED header with no problem under it, or
 *     a problem line with no header;
 *   · sleep: the runner hangs for 30 s, then answers green, as a hung verifier that came back would.
 */
function verifierStub(mode) {
  const dir = tempDir("pm-bind-verify-stub-");
  dirs.push(dir);
  const file = join(dir, "stub.mjs");
  writeFileSync(file, [
    `const mode = ${JSON.stringify(mode)}, missing = ${JSON.stringify(join(dir, "no-such-registry.json"))};`,
    'if ((process.argv[1] ?? "").endsWith("stamp-verify-pinned.mjs")) {',
    '  if (mode === "registry-missing") { const i = process.argv.indexOf("--registry"); if (i === -1) { console.error("stub: no --registry to point away"); process.exit(3); } process.argv[i + 1] = missing; }',
    '  if (mode === "header-only") { console.error("✗ stamp-ledger verification FAILED:"); process.exit(1); }',
    '  if (mode === "lines-only") { console.error("  - line 4: a problem with no header above it"); process.exit(1); }',
    '  if (mode === "sleep") { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000); console.log("✓ stamp-ledger verifies — 4 line(s), 0 minted, chain + signatures + replay + conservation + lawful all green"); process.exit(0); }',
    "}",
  ].join("\n") + "\n");
  return `--import=${pathToFileURL(file).href}`;
}
/** ledgerChecks with the stub loaded into its town runs, beside any NODE_OPTIONS already set (CI loads its guards there). */
const stubbedChecks = (mode, extra = {}) => {
  const imp = verifierStub(mode);
  return (c, o) => ledgerChecks(c, { ...o, ...extra, env: { ...o.env, NODE_OPTIONS: [o.env?.NODE_OPTIONS, imp].filter(Boolean).join(" ") } });
};

test("B23 · #1628 FALSIFIER: a stamp-verify that exits 1 without deciding (the pinned registry-source's FATAL when --registry cannot be loaded; half a verdict) is never green: NOT KNOWN, --apply refuses LEDGER_UNREAD, nothing is written", { skip: SKIP }, async () => {
  const t = await parallax();
  const before = await storeRows();
  const h0 = head(t.dir);
  // THE REVIEW'S PROBE, through the town's own code: the pinned registry-source.mjs exits 1 saying nothing was decided
  const fatal = stubbedChecks("registry-missing");
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), checkLedger: fatal, ...NO_WRITERS }));
  const C = plan.checks;
  assert.equal(C.verify.ok, undefined, `LAW § ledgerChecks: "a check that could not be asked is never a pass": ${JSON.stringify(C.verify)}`);
  assert.match(C.verify.unavailable ?? "", /decided nothing \(exit 1\): FATAL: stamp-verify: --registry .* could not be read/, "the town's FATAL path is what ran");
  assert.deepEqual(C.unavailable, [`stamp-verify: ${C.verify.unavailable}`], "the verifier alone could not be asked");
  assert.equal(C.welcome.after?.state, "welcomed", "control: the welcome plan's runs were the real ones, and answered");
  assert.equal(C.ok, false);
  assert.match(describe(plan, { applied: false }), /NOT KNOWN — --apply refuses[\s\S]*stamp-verify with the line\(s\) appended: UNAVAILABLE — the town's stamp-verify decided nothing/);
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), checkLedger: fatal, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.LEDGER_UNREAD.defect && /^stamp-verify: the town's stamp-verify decided nothing \(exit 1\): FATAL: /.test(e.detail));
  // half a verdict is none: the FAILED header with no problem under it, or a problem line with no header
  for (const mode of ["header-only", "lines-only"]) {
    const half = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), checkLedger: stubbedChecks(mode), ...NO_WRITERS }));
    assert.match(half.plan.checks.verify.unavailable ?? "", /decided nothing \(exit 1\)/, `${mode}: ${JSON.stringify(half.plan.checks.verify)}`);
    assert.equal(half.plan.checks.ok, false, mode);
  }
  assert.deepEqual(await storeRows(), before);
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B24 · #1628: a stamp-verify that hangs (it runs under the town lock) is stopped at the bound, and the stopped check refuses (LEDGER_UNREAD), writing nothing", { skip: SKIP }, async () => {
  const t = await parallax();
  const h0 = head(t.dir);
  // the stub holds the verifier 30 s, then answers green: with no bound the check would wait it out and read green
  const hung = stubbedChecks("sleep", { townMs: 5000 });
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), checkLedger: hung, ...NO_WRITERS }));
  assert.equal(plan.checks.verify.ok, undefined, JSON.stringify(plan.checks.verify));
  assert.equal(plan.checks.verify.unavailable, "the town's stamp-verify could not run (it did not answer in time and was stopped)");
  assert.equal(plan.checks.ok, false);
  await assert.rejects(withPins(t, async () => bindHouseholdAccount({ ...(await pgo(t)), checkLedger: hung, ...NO_WRITERS })),
    (e) => e.defect === BIND_REFUSALS.LEDGER_UNREAD.defect && e.detail.includes("stamp-verify: the town's stamp-verify could not run (it did not answer in time and was stopped)"));
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));
});

test("B25 · #1628: a resident the town's fold does not know (no room, no pin) gets no key line, as at a join; the resident it knows off the key gets hers", { skip: SKIP }, async () => {
  // Parallax's row lists callisto and wisp; wisp has no room and no pin, so the town's fold holds no key for her
  const t = await parallax({ houses: P_HOUSES({ parallax: { ...P_HOUSES().parallax, residents: ["callisto", "wisp"] } }) });
  const keys = await withPins(t, () => currentKeysOf(t.dir));
  assert.equal(keys.has("wisp"), false, "control: the fold does not know wisp");
  assert.equal(keys.get("callisto"), "gh:7001", "control: callisto is off the house's key");
  const { plan } = await withPins(t, () => bindHouseholdAccount({ ...pargs(t), ...NO_WRITERS }));
  assert.deepEqual(plan.keys.residents, [["callisto", "gh:7001"], ["wisp", null]]);
  assert.deepEqual(plan.keys.off, ["callisto"], "only a resident the fold knows can be off the key");
  assert.deepEqual(plan.ledger.lines.map((l) => l.line), [registryLine(D, "callisto", P_SLUG)], "and only she gets a line: never `wisp = hh:parallax`, which no admission writes");
  assert.equal(plan.checks.ok, true, JSON.stringify(plan.checks));
  const out = await withPins(t, async () => bindHouseholdAccount(await pgo(t)));
  assert.match(out.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "callisto", P_SLUG)], "the apply lands her line alone");
});

// ── B10 the command ─────────────────────────────────────────────────────────

test("B10 · the command takes exactly one of --dry-run or --apply, and a numeric id, before it reads anything", async () => {
  const errs = [];
  const act = NEVER("the act");
  const base = ["--household", SLUG, "--account-id", "602", "--account-login", "keeper-second", "--issue", "postmark-town/postmark#4758"];
  assert.equal(await main(base, { err: (s) => errs.push(s), log: () => {}, act }), 2);
  assert.equal(await main([...base, "--dry-run", "--apply"], { err: (s) => errs.push(s), log: () => {}, act }), 2);
  assert.ok(errs.every((e) => e.includes("pass exactly one of --dry-run or --apply")));
  for (const bad of [["--account-id", "harpytfc"], ["--issue", "postmark#4758"], ["--household", null]]) {
    const argv = [...base]; const i = argv.indexOf(bad[0]);
    if (bad[1] == null) argv.splice(i, 2); else argv[i + 1] = bad[1];
    assert.equal(await main([...argv, "--dry-run"], { err: () => {}, log: () => {}, act }), 2, `refused: ${bad.join(" ")}`);
  }
});
