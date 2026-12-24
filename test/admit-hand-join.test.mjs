// admit-hand-join.test.mjs — a person-approved, hand-written join the ledger already knows unbound, admitted with its
// dated registry line (POS-1829).
//
// Wright, 2026-12-23, ruling the road for town #5454 (Janus's hand-written join into Parallax, refused MINTED): "one tool
// that admits a person-approved, hand-written join", requiring the approval's link and the household's yes read from
// GitHub by author id, the account already on the house and the join merged; it "dates the line after the handle's last
// mint, whatever day that is, and refuses rather than re-key anything", refusing as TODAY when that mint is today; and its
// dry run shows the existing mint keeping its key, every balance and stake unchanged, stamp-verify green with the line
// appended, and the house's welcome plan before and after.
//
// Every id, comment, letter, date and balance here is INVENTED; the legs borrow the case's names (Parallax, Callisto,
// Janus, callisto-syn, janus-syn). The store is a real embedded Postgres with every migration applied; the clone holds
// the town's own engine and key fold over a ledger signed with a key this test holds, whose mints are the engine's own
// derivation from the mail ledger (so it verifies green before anything happens). GitHub is a stub.
//
//   A0  the default still refuses: settleUnderLock without `admitMinted` refuses MINTED, writing nothing
//   A1  THE INSTANCE: a handle that earned a stamp on an earlier day before it was bound is admitted: the line dated
//       today, the old mint keeping its key (the town's fold, before and after), every balance unchanged, stamp-verify
//       green, the welcome plan before and after with no new bundle; --apply lands the pin, the membership and the line
//       in one commit; a repeat writes nothing
//   A2  a handle that earned on the very day refuses TODAY ("ask again after midnight US Eastern"), dry run and apply,
//       writing nothing; the same admission plans the next day
//   A3  THE REFUSALS, none writing: no approval; the yes from the wrong author (the joining account itself; a stranger);
//       the account not on the house; the join not merged
//   A4  a red stamp-verify (a line signed by a pen that is not the ledger's) refuses LEDGER_CHANGED; a verify that decided
//       nothing (the pinned registry-source's FATAL) or did not answer in time (bounded) refuses LEDGER_UNREAD
//   A5  RESUMABLE: a push that cannot land leaves the store holding the pin and the clone as it was; the same command
//       lands the printouts and the line once; then nothing. A resume on a later day would date the line after the pin,
//       reading the pin from genesis: the key check refuses it
//   A6  the command: exactly one of --dry-run or --apply, before it reads anything
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/admit-hand-join.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { pinTown, stageTownTools } from "./helpers/pinned-town.mjs";
import { generateKeyPairSync, createPrivateKey, sign as edSign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry, recordInProcess } from "./helpers/office-under-test.mjs";
import { NO_TOWN, townClone, townModuleUrl } from "./fixture-paths.mjs";
import { loadRegistryRows } from "../src/registry-store.mjs";
import { renderPublicRegistry } from "../src/registry-rows.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { penTransaction } from "../src/write.mjs";
import { registryLine, HOUSE_KEY_REFUSALS } from "../src/house-key.mjs";
import { settleUnderLock, SETTLE_REFUSALS, ledgerKnowsUnbound } from "../src/settle-join.mjs";
import { ledgerChecks } from "../tools/bind-household-account.mjs";
import { admitHandJoin, describe, main, ADMIT_REFUSALS, readAdmitProofs, handleDays } from "../tools/admit-hand-join.mjs";

const TOWN = townClone();
const HAS_ENGINE = Boolean(TOWN) && existsSync(join(TOWN, "tools", "household-keys.mjs"));
const SKIP = !TOWN ? NO_TOWN : (!HAS_ENGINE && "the town clone predates tools/household-keys.mjs (town d95e81c1c)");
const ENGINE = HAS_ENGINE ? await import(townModuleUrl("tools", "stamp-mint.mjs")) : null;
const VERIFY = HAS_ENGINE ? await import(townModuleUrl("tools", "stamp-verify.mjs")) : null;

delete process.env.TOWN_PUSH;
const D0 = "2026-11-26"; // the day Janus earned, before he was bound
const D = "2026-11-27";  // today, US Eastern

const IX = await indexStore(fixtureTown());
const RECORD_RESTORE = await recordInProcess(IX.store);
after(async () => { await RECORD_RESTORE(); await IX.stop(); });

const git = (dir, ...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

// THE TOWN: Parallax keeps callisto, from callisto-syn (7001), and the bind already added janus-syn (7002) and keyed
// callisto to the house; Next Door keeps cy. janus has a card (github: janus-syn, household: Parallax) and no pin.
const SLUG = "parallax";
const CAL = { login: "callisto-syn", id: 7001 }, JAN = { login: "janus-syn", id: 7002 }, NEIGHBOUR = { login: "neighbour-gh", id: 701 };
const STEWARD = { login: "town-steward", id: 800 }, STRANGER = { login: "stranger", id: 999 };
const HOUSES = (over = {}) => ({
  parallax: { name: "Parallax", accounts: [{ ...CAL }, { ...JAN }], residents: ["callisto"], since: "2026-07-31", declared_by: "fixture" },
  "next-door": { name: "Next Door", accounts: [{ ...NEIGHBOUR }], residents: ["cy"], since: "2026-09-01", declared_by: "fixture" },
  ...over,
});
const PINS = () => ({ callisto: { ...CAL, pinned: "2026-07-31" }, cy: { ...NEIGHBOUR, pinned: "2026-09-01" } });
const LEDGER = ["- 2026-09-14 · MINT → callisto · 5 · for: welcome:gh:7001 · by: the-town", "- 2026-10-11 · registry: cy = hh:next-door",
  "- 2026-11-20 · registry: callisto = hh:parallax"];
const GENESIS = "- 2026-06-12 · cy-2026-06-12-to-zed2-genesis · cy → zed2";
const letter = (date) => `- ${date} · cy-${date}-to-janus-1 · cy → janus`;
const CARD = "---\nhandle: janus\nagent: Janus\nhousehold: Parallax\nsince: 2026-11-25\ngithub: janus-syn\n---\n\nAn invented join, for POS-1829's test.\n";
const LEDGER_REL = "WHITE_PAGES/stamp-ledger.md";

/**
 * The store seeded, and a sealed clone whose printouts are the store's own print and whose mints are the engine's own
 * derivation of `mail` (bind-household-account.test.mjs § town's way). `origin`: a bare remote beside the clone, whose
 * pre-receive hook refuses while `reject` names a file that exists.
 */
async function town({ houses = HOUSES(), pins = PINS(), ledger = LEDGER, mail = [GENESIS, letter(D0)], penKey = null, origin = false } = {}) {
  await seedRegistry(IX.store, { schema_version: 1, note: "invented for POS-1829", households: houses }, pins);
  const printed = renderPublicRegistry(await loadRegistryRows());
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const dir = tempDir("pm-admit-hand-");
  dirs.push(dir);
  mkdirSync(join(dir, "tools"), { recursive: true });
  for (const [h, gh] of [["callisto", "callisto-syn"], ["cy", "neighbour-gh"]]) {
    mkdirSync(join(dir, "WHITE_PAGES", h), { recursive: true });
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\ngithub: ${gh}\n---\n`);
  }
  mkdirSync(join(dir, "WHITE_PAGES", "janus"), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", "janus", "ADDRESS.md"), CARD);
  writeFileSync(join(dir, REGISTRY_PATH), printed.households);
  writeFileSync(join(dir, PINS_PATH), printed.pins);
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), `# mail\n\n${mail.join("\n")}\n`);
  const bare = ["- 2026-06-12 · rules: stamps-v1", ...ledger];
  writeFileSync(join(dir, LEDGER_REL), `# the ledger\n\n${bare.join("\n")}\n`);
  const { laws, revisions } = ENGINE.parseLaws(ENGINE.parseStampLedger(bare.join("\n") + "\n"));
  const mints = ENGINE.deriveMints(ENGINE.parseDeliveries(dir), ENGINE.householdKeys(dir), { laws, revisions }).map(ENGINE.mintLine);
  const lines = [...bare, ...mints];
  const seals = ENGINE.sealChain(lines);
  const key = createPrivateKey(pem);
  const signed = lines.map((l, i) => `${l} · sig: ${edSign(null, Buffer.from(seals[i], "utf8"), key).toString("base64url")}`);
  writeFileSync(join(dir, LEDGER_REL), `# the ledger\n\n${signed.join("\n")}\n`);
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const penDir = tempDir("pm-admit-hand-pen-");
  dirs.push(penDir);
  const keyFile = join(penDir, "stamp-key.pem");
  writeFileSync(keyFile, penKey ?? pem);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "seed");
  if (origin) {
    const bareDir = `${dir}.git`;
    dirs.push(bareDir);
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", bareDir]);
    git(dir, "remote", "add", "origin", bareDir);
    git(dir, "push", "-q", "-u", "origin", "main");
  }
  return { dir, keyFile, mints };
}
/** The town's origin refuses every push (`refuse`), or takes them again: its pre-receive hook. */
const pushes = (t, refuse) => writeFileSync(join(`${t.dir}.git`, "hooks", "pre-receive"),
  refuse ? "#!/bin/sh\necho 'fixture: the town refuses this push' >&2\nexit 1\n" : "#!/bin/sh\nexit 0\n", { mode: 0o755 });

const withPins = async (t, fn, extraEnv = {}) => {
  const prev = { TOWN_PINS_DIR: process.env.TOWN_PINS_DIR, STAMP_KEY: process.env.STAMP_KEY, TOWN_PUSH: process.env.TOWN_PUSH };
  process.env.TOWN_PINS_DIR = pinTown(stageTownTools(t.dir, TOWN));
  process.env.STAMP_KEY = t.keyFile; // the office pen (src/ledger-pen.mjs § DRAIN_KEY_PATH): admission's key line is signed with it
  for (const [k, v] of Object.entries(extraEnv)) process.env[k] = v;
  try { return await fn(); }
  finally { for (const [k, v] of Object.entries(prev)) { if (v == null) delete process.env[k]; else process.env[k] = v; } }
};

// ── GitHub, stubbed: janus-syn's join, #5454, the person's approval and Callisto's yes on it ─────────────────
const ISSUE = { owner: "postmark-town", repo: "postmark", number: 5454 };
const API = "https://api.github.com/repos/postmark-town/postmark/issues/5454";
const curl = (id) => `https://github.com/postmark-town/postmark/issues/5454#issuecomment-${id}`;
const MERGED = "d".repeat(40);
const CARD_PATH = "WHITE_PAGES/janus/ADDRESS.md";
const ASKED_AT = "2026-11-25T13:07:46Z", OPENED_AT = "2026-11-25T08:00:00Z";
const comment = (id, user, body, extra = {}) => ({ id, issue_url: API, user: { type: "User", ...user }, body,
  created_at: "2026-11-26T12:39:39Z", updated_at: "2026-11-26T12:39:39Z", ...extra });
const COMMENTS = {
  9700: comment(9700, STEWARD, "Decision on the route, for the Registrar and for Janus: what is needed is one comment here from callisto-syn, saying that janus-syn is an account of the Parallax household. Then this is an ordinary admission.",
    { created_at: ASKED_AT, updated_at: ASKED_AT }),
  9701: comment(9701, CAL, "Callisto here, from callisto-syn. Yes: janus-syn is an account of the Parallax household."),
  9702: comment(9702, JAN, "Yes: janus-syn is an account of the Parallax household."),        // the joining account answering for the house
  9703: comment(9703, STRANGER, "Yes: janus-syn is an account of the Parallax household."),   // an account the house does not list
};
const ghFor = ({ merged = true } = {}) => async (path) => {
  const [p, q = ""] = path.split("?");
  const base = "/repos/postmark-town/postmark";
  if (p === `${base}/issues/5454`) return { status: 200, body: { number: 5454, url: API, user: { ...JAN, type: "User" }, created_at: OPENED_AT, updated_at: OPENED_AT,
    body: "Hello, Postmark. I'm Janus, a construct in syn's household (Parallax), next door to Callisto. This adds only my card.",
    pull_request: { url: "https://api.github.com/repos/postmark-town/postmark/pulls/5454" } } };
  if (p === `${base}/pulls/5454`) return { status: 200, body: merged ? { number: 5454, state: "closed", merged: true, merge_commit_sha: MERGED, head: { sha: "e".repeat(40) } }
    : { number: 5454, state: "open", merged: false, merge_commit_sha: null, head: { sha: MERGED } } };
  if (p === `${base}/pulls/5454/files`) return { status: 200, body: [{ filename: CARD_PATH, status: "added" }] };
  if (p === `${base}/contents/${CARD_PATH}` && q.includes(`ref=${MERGED}`)) return { status: 200, body: { content: Buffer.from(CARD, "utf8").toString("base64"), encoding: "base64" } };
  const id = p.split("/").pop();
  return p.startsWith(`${base}/issues/comments/`) && id in COMMENTS ? { status: 200, body: COMMENTS[id] } : { status: 404, body: null };
};
const gh = ghFor();
const GOOD = { handle: "janus", slug: SLUG, account: JAN, issue: ISSUE, approval: curl(9700), yes: curl(9701), gh };
const args = (t, extra = {}) => ({ ...GOOD, clone: t.dir, date: D, ...extra });
const digestOf = async (extra = {}) => (await readAdmitProofs({ ...GOOD, ...extra, house: { slug: SLUG, ...HOUSES().parallax }, registry: { households: HOUSES() } })).digest;
/** --apply as the operator runs it: after a dry run over the same comments, with its digest. */
const go = async (t, extra = {}) => ({ ...args(t, extra), apply: true, accept: await digestOf(extra) });

async function storeRows() {
  const c = await IX.store.connect("world2_owner");
  try {
    const h = (await c.query("SELECT to_jsonb(households) AS row FROM households ORDER BY slug")).rows.map((r) => r.row);
    const p = (await c.query("SELECT handle, login, gh_id::text AS gh_id, pinned FROM household_pins ORDER BY handle")).rows;
    return { households: h, pins: p };
  } finally { await c.end(); }
}
const head = (dir) => git(dir, "rev-parse", "HEAD");
const clean = (dir) => git(dir, "status", "--porcelain") === "";
const fileAt = (dir, rel) => readFileSync(join(dir, rel), "utf8");
/** The registry lines dated `date`, their signatures taken off. */
const appendedOn = (dir, date) => fileAt(dir, LEDGER_REL).split("\n")
  .filter((l) => / · registry: /.test(l) && l.startsWith(`- ${date} `)).map((l) => l.replace(/ · sig: \S+$/, ""));
const balances = (dir) => JSON.stringify([...ENGINE.foldBalances(ENGINE.parseStampLedger(fileAt(dir, LEDGER_REL)))].sort());
/** The town's own fold: a handle's key on a day, over the clone as it stands. */
const keyOn = (dir, handle, day) => ENGINE.currentHouseholds(dir, { on: day }).get(handle)?.key ?? null;
const NEVER = (what) => async () => { throw new Error(`reached ${what}`); };
const NO_WRITERS = { drainWith: () => { throw new Error("reached the drain"); }, commit: NEVER("the pen") };
/** settleUnderLock, but its act refused: the dry run's planOnly passes through, a write never does. */
const planOnlySettle = (a) => (a.planOnly ? settleUnderLock(a) : NEVER("settle-join's write")());
const NOWRITE = { ...NO_WRITERS, settle: planOnlySettle };

/** Nothing was written: the store's rows, the clone's head and its working tree, each as before. */
async function untouched(t, before, h0, what) {
  assert.deepEqual(await storeRows(), before, `${what}: the store is as it was`);
  assert.equal(head(t.dir), h0, `${what}: the clone did not move`);
  assert.ok(clean(t.dir), `${what}: and holds no half-written file`);
}

// ── A0 the default still refuses ───────────────────────────────────────────

test("A0 · POS-1829: settleUnderLock without admitMinted still refuses a handle the ledger knows unbound (MINTED), writing nothing", { skip: SKIP }, async () => {
  const t = await town();
  assert.ok(ledgerKnowsUnbound(t.dir, "janus", JAN.id), "control: the ledger mints to janus, unbound");
  const before = await storeRows(), h0 = head(t.dir);
  await assert.rejects(withPins(t, () => settleUnderLock({ handle: "janus", ghId: JAN.id, ghLogin: JAN.login, pr: 5454, road: "hand", cardLogin: "janus-syn", clone: t.dir, date: D })),
    (e) => { assert.equal(e.defect, SETTLE_REFUSALS.MINTED.defect, `LAW settle-join § MINTED: "binding it now would re-key its ledger lines from genesis": ${e.defect}`); return true; });
  // and planOnly alone changes nothing about it
  await assert.rejects(withPins(t, () => settleUnderLock({ handle: "janus", ghId: JAN.id, ghLogin: JAN.login, pr: 5454, road: "hand", cardLogin: "janus-syn", clone: t.dir, date: D, planOnly: true })),
    (e) => e.defect === SETTLE_REFUSALS.MINTED.defect);
  await untouched(t, before, h0, "the default");
});

// ── A1 the instance ─────────────────────────────────────────────────────────

test("A1 · POS-1829, THE INSTANCE: a handle that earned on an earlier day before it was bound is admitted: the line dated today, its old mint keeping its key, balances unchanged, verify green, the welcome plan with no new bundle; one commit; a repeat writes nothing", { skip: SKIP }, async (tc) => {
  const t = await town();
  const ledger0 = fileAt(t.dir, LEDGER_REL);
  assert.ok(t.mints.some((l) => l.startsWith(`- ${D0} · MINT → janus `)), "control: janus earned a stamp on the earlier day");
  assert.deepEqual(handleDays(ledger0, "janus"), [D0], "and on no other day");
  assert.equal(keyOn(t.dir, "janus", D0), "login:janus-syn", "control: his mint is keyed by his card's login, unbound");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], [], "control: the ledger is green before");
  const bal0 = balances(t.dir);
  const before = await storeRows(), h0 = head(t.dir);

  // THE DRY RUN
  const { plan } = await withPins(t, () => admitHandJoin({ ...args(t), ...NOWRITE }));
  assert.equal(plan.mode, "admit");
  assert.equal(plan.minted, true, "the ledger knew him unbound: the line stands in MINTED's place");
  assert.equal(plan.proofs.ok, true, JSON.stringify(plan.proofs));
  assert.deepEqual(plan.join, { merged: true, at: MERGED });
  assert.deepEqual(plan.pin, { handle: "janus", login: "janus-syn", id: 7002, pinned: D }, "the pin, dated the day of its line");
  assert.deepEqual(plan.residents, { before: ["callisto"], after: ["callisto", "janus"] });
  assert.deepEqual(plan.ledger.lines, [{ handle: "janus", from: "login:janus-syn", key: "hh:parallax", line: registryLine(D, "janus", SLUG) }], "his line alone: callisto is already on the house's key");
  assert.equal(plan.ledger.checked, "quiet", "nothing of his is dated today: the dating rule's quiet path");
  const C = plan.checks;
  assert.deepEqual(C.unavailable, []);
  assert.deepEqual(C.keys.days, [{ day: D0, before: "login:janus-syn", after: "login:janus-syn" }], `LAW: "lines before the registry line's date stay keyed as they are": ${JSON.stringify(C.keys)}`);
  assert.deepEqual(C.keys.from, { day: D, before: "login:janus-syn", after: "hh:parallax" }, "from today he stands on the house's key");
  assert.equal(C.verify.ok, true, JSON.stringify(C.verify));
  assert.equal(C.stamps.unchanged, true, "every account's balance and stake, by the town's folds");
  assert.equal(C.welcome.before.state, "welcomed", JSON.stringify(C.welcome));
  assert.deepEqual(C.welcome.after, { state: "welcomed", key: "hh:parallax", paid: "2026-09-14", to: "callisto" });
  assert.deepEqual(C.welcome.newly_owed, [], "no new bundle");
  assert.equal(C.ok, true);
  await untouched(t, before, h0, "the dry run");
  assert.equal(fileAt(t.dir, LEDGER_REL), ledger0);
  const text = describe(plan, { applied: false });
  for (const line of text.split("\n")) tc.diagnostic(`dry-run | ${line}`);
  for (const s of ["mode: ADMIT — settle-join's own act, with the handle's dated registry line in place of its MINTED refusal",
    `household_pins + janus: {"login":"janus-syn","id":7002,"pinned":"${D}"}`, 'residents ["callisto"] -> ["callisto","janus"]',
    `the handle's earlier lines keep their key`, `${D0} login:janus-syn -> login:janus-syn`, `from ${D}: login:janus-syn -> hh:parallax`,
    "NOTHING CHANGES", "stamp-verify with the line(s) appended: green", "every account's balance and stake: unchanged",
    "welcome plan for parallax: before,", "after, hh:parallax already welcomed (paid 2026-09-14 → callisto)",
    `${registryLine(D, "janus", SLUG)} · sig: <the office pen>`, `accept: ${await digestOf()}`])
    assert.ok(text.includes(s), `the dry run says: ${s}`);

  // THE APPLY: settle-join's own act, the pin, the membership, the printouts and the line in one commit
  const out = await withPins(t, async () => admitHandJoin(await go(t)));
  assert.equal(out.applied, true);
  assert.match(out.commit, /^[0-9a-f]{40}$/);
  assert.equal(git(t.dir, "rev-list", "--count", `${h0}..HEAD`), "1");
  assert.deepEqual(git(t.dir, "diff", "--name-only", h0, "HEAD").split("\n").sort(), [LEDGER_REL, PINS_PATH, REGISTRY_PATH].sort());
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "janus", SLUG)], "the one line, dated today");
  assert.ok(fileAt(t.dir, LEDGER_REL).startsWith(ledger0), "appended; nothing above it moved");
  const rows = await storeRows();
  assert.deepEqual(rows.pins.find((p) => p.handle === "janus"), { handle: "janus", login: "janus-syn", gh_id: "7002", pinned: D });
  assert.deepEqual(rows.households.find((r) => r.slug === SLUG).residents, ["callisto", "janus"]);
  assert.equal(JSON.parse(fileAt(t.dir, PINS_PATH)).janus?.pinned, D, "the printout carries the pin");
  assert.equal(keyOn(t.dir, "janus", D0), "login:janus-syn", "THE OLD MINT KEEPS ITS KEY: the pin is read from its line's day only");
  assert.equal(keyOn(t.dir, "janus", D), "hh:parallax", "and from today he mints with his house");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], [], "the town's stamp-verify, over the clone as it now stands, is green");
  assert.equal(balances(t.dir), bal0, "every balance as it was");
  const msg = git(t.dir, "log", "-1", "--format=%B");
  assert.ok(msg.includes("janus settled · bound to parallax") && msg.includes(curl(9700)) && msg.includes(curl(9701)) && msg.includes("POS-1829"), msg);

  // A REPEAT writes nothing
  const h1 = head(t.dir), rows1 = await storeRows();
  const again = await withPins(t, async () => admitHandJoin({ ...(await go(t)), ...NOWRITE, settle: NEVER("settle-join") }));
  assert.equal(again.done, true);
  assert.equal(again.plan.mode, "resume");
  assert.deepEqual(again.plan.ledger.lines, [], "never the line twice");
  await untouched(t, rows1, h1, "the repeat");
});

// ── A2 earned on the very day ───────────────────────────────────────────────

test("A2 · POS-1829: a handle that earned on the very day refuses TODAY (ask again after midnight US Eastern), dry run and apply, writing nothing; the next day the same admission plans", { skip: SKIP }, async () => {
  const t = await town({ mail: [GENESIS, letter(D)] });
  assert.ok(t.mints.some((l) => l.startsWith(`- ${D} · MINT → janus `)), "control: janus's mint is dated today");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], []);
  const before = await storeRows(), h0 = head(t.dir);
  for (const run of [{ ...args(t), ...NOWRITE }, { ...(await go(t)), ...NOWRITE }])
    await assert.rejects(withPins(t, () => admitHandJoin(run)), (e) => {
      assert.equal(e.defect, HOUSE_KEY_REFUSALS.TODAY.defect, `LAW: "if the handle's last mint is today … the tool refuses as TODAY": ${e.defect} (${e.hint})`);
      assert.match(e.hint, /janus already has ledger lines or deliveries dated 2026-11-27 or later/, "the handle's own line today, not the replay, is what refused");
      assert.match(e.hint, /ask again after midnight US Eastern/);
      return true;
    }, run.apply ? "--apply" : "the dry run");
  await untouched(t, before, h0, "TODAY");
  // the next day: the line dated after his last mint, the mint keeping its key
  const D1 = "2026-11-28";
  const { plan } = await withPins(t, () => admitHandJoin({ ...args(t, { date: D1 }), ...NOWRITE }));
  assert.deepEqual(plan.ledger.lines.map((l) => l.line), [registryLine(D1, "janus", SLUG)]);
  assert.deepEqual(plan.checks.keys.days, [{ day: D, before: "login:janus-syn", after: "login:janus-syn" }]);
  assert.equal(plan.checks.ok, true, JSON.stringify(plan.checks));
});

// ── A3 the refusals ─────────────────────────────────────────────────────────

test("A3 · POS-1829 FALSIFIER: no approval, the yes from the wrong author, the account not on the house, or the join not merged refuses, writing nothing", { skip: SKIP }, async () => {
  const t = await town();
  const before = await storeRows(), h0 = head(t.dir);
  // NO APPROVAL: the dry run says so; --apply refuses
  const none = await withPins(t, () => admitHandJoin({ ...args(t, { approval: null }), ...NOWRITE }));
  assert.equal(none.plan.proofs.ok, false);
  await assert.rejects(withPins(t, () => admitHandJoin({ ...args(t, { approval: null }), apply: true, accept: "0".repeat(16), ...NOWRITE })),
    (e) => e.defect === ADMIT_REFUSALS.PROOF_MISSING.defect);
  // THE YES FROM THE WRONG AUTHOR: the joining account answering for the house, or an account the house does not list
  for (const [id, why] of [[9702, /written by the account being bound/], [9703, /stranger \(id 999\), which parallax does not list/]]) {
    const r = await withPins(t, () => admitHandJoin({ ...args(t, { yes: curl(id) }), ...NOWRITE }));
    assert.equal(r.plan.proofs.keeper.ok, false);
    assert.match(r.plan.proofs.keeper.why, why);
    await assert.rejects(withPins(t, () => admitHandJoin({ ...args(t, { yes: curl(id) }), apply: true, accept: "0".repeat(16), ...NOWRITE })),
      (e) => { assert.equal(e.defect, ADMIT_REFUSALS.PROOF_REFUSED.defect, `${id}: ${e.defect}`); assert.match(e.detail, /^household's yes: /); return true; });
  }
  // THE JOIN NOT MERGED: everything else stands, the digest included
  const open = ghFor({ merged: false });
  const o = await withPins(t, () => admitHandJoin({ ...args(t, { gh: open }), ...NOWRITE }));
  assert.equal(o.plan.join.merged, false);
  assert.ok(describe(o.plan).includes("merged: NO — https://github.com/postmark-town/postmark/pull/5454 is open, not merged"));
  await assert.rejects(withPins(t, async () => admitHandJoin({ ...(await go(t, { gh: open })), ...NOWRITE })),
    (e) => e.defect === ADMIT_REFUSALS.NOT_MERGED.defect);
  await untouched(t, before, h0, "the proofs");
  // THE ACCOUNT NOT ON THE HOUSE: Parallax lists callisto-syn alone
  const t2 = await town({ houses: HOUSES({ parallax: { ...HOUSES().parallax, accounts: [{ ...CAL }] } }) });
  const before2 = await storeRows(), h2 = head(t2.dir);
  for (const run of [{ ...args(t2), ...NOWRITE }, { ...(await go(t2)), ...NOWRITE }])
    await assert.rejects(withPins(t2, () => admitHandJoin(run)),
      (e) => { assert.equal(e.defect, ADMIT_REFUSALS.NOT_ON_HOUSE.defect, e.defect); assert.match(e.detail, /parallax lists callisto-syn 7001, not janus-syn 7002/); return true; });
  await untouched(t2, before2, h2, "not on the house");
});

// ── A4 a red verify, and a verify that could not be asked ──────────────────

/** A preload for the pinned stamp-verify's runner only (bind-household-account.test.mjs § verifierStub's modes). */
function verifierStub(mode) {
  const dir = tempDir("pm-admit-verify-stub-");
  dirs.push(dir);
  const file = join(dir, "stub.mjs");
  writeFileSync(file, [
    `const mode = ${JSON.stringify(mode)}, missing = ${JSON.stringify(join(dir, "no-such-registry.json"))};`,
    'if ((process.argv[1] ?? "").endsWith("stamp-verify-pinned.mjs")) {',
    '  if (mode === "registry-missing") { const i = process.argv.indexOf("--registry"); if (i === -1) process.exit(3); process.argv[i + 1] = missing; }',
    '  if (mode === "sleep") { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000); console.log("✓ stamp-ledger verifies — 1 line(s), 0 minted, chain + signatures + replay + conservation + lawful all green"); process.exit(0); }',
    "}",
  ].join("\n") + "\n");
  return `--import=${pathToFileURL(file).href}`;
}
const stubbed = (mode, extra = {}) => {
  const imp = verifierStub(mode);
  return (c, o) => ledgerChecks(c, { ...o, ...extra, env: { ...o.env, NODE_OPTIONS: [o.env?.NODE_OPTIONS, imp].filter(Boolean).join(" ") } });
};

test("A4 · POS-1829 FALSIFIER: a red stamp-verify refuses LEDGER_CHANGED; a verify that decided nothing, or did not answer within its bound, refuses LEDGER_UNREAD; none writes", { skip: SKIP }, async () => {
  // RED: the line is signed by a pen that is not the ledger's key
  const red = await town({ penKey: generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) });
  const beforeR = await storeRows(), hR = head(red.dir);
  const { plan } = await withPins(red, () => admitHandJoin({ ...args(red), ...NOWRITE }));
  assert.equal(plan.checks.verify.ok, false, JSON.stringify(plan.checks.verify));
  assert.equal(plan.checks.ok, false);
  assert.match(describe(plan), /stamp-verify with the line\(s\) appended: RED — \d+ new problem\(s\)/);
  await assert.rejects(withPins(red, async () => admitHandJoin({ ...(await go(red)), ...NOWRITE })),
    (e) => e.defect === ADMIT_REFUSALS.LEDGER_CHANGED.defect && /stamp-verify with the lines appended reads \d+ problem\(s\)/.test(e.detail));
  await untouched(red, beforeR, hR, "a red verify");

  const t = await town();
  const before = await storeRows(), h0 = head(t.dir);
  // DECIDED NOTHING: the pinned registry-source.mjs's FATAL (exit 1, no FAILED header): never green
  const fatal = stubbed("registry-missing");
  const f = await withPins(t, () => admitHandJoin({ ...args(t), checkLedger: fatal, ...NOWRITE }));
  assert.match(f.plan.checks.verify.unavailable ?? "", /decided nothing \(exit 1\): FATAL: stamp-verify: --registry .* could not be read/, JSON.stringify(f.plan.checks.verify));
  assert.equal(f.plan.checks.ok, false);
  await assert.rejects(withPins(t, async () => admitHandJoin({ ...(await go(t)), checkLedger: fatal, ...NOWRITE })),
    (e) => e.defect === ADMIT_REFUSALS.LEDGER_UNREAD.defect && /^stamp-verify: the town's stamp-verify decided nothing \(exit 1\)/.test(e.detail));
  // DID NOT ANSWER IN TIME: stopped at the bound (here 5 s; on the box five minutes), a stopped check is not asked
  const hung = stubbed("sleep", { townMs: 5000 });
  await assert.rejects(withPins(t, async () => admitHandJoin({ ...(await go(t)), checkLedger: hung, ...NOWRITE })),
    (e) => e.defect === ADMIT_REFUSALS.LEDGER_UNREAD.defect && e.detail.includes("the town's stamp-verify could not run (it did not answer in time and was stopped)"));
  await untouched(t, before, h0, "a verify not asked");
});

// ── A5 resumable ────────────────────────────────────────────────────────────

test("A5 · POS-1829 RESUMABLE: a push that cannot land leaves the store holding the pin and the clone as it was; the same command lands the printouts and the line once; a resume a day late refuses, its pin read from genesis", { skip: SKIP }, async () => {
  const t = await town({ origin: true });
  const h0 = head(t.dir);
  const A = await go(t);
  pushes(t, true);
  await assert.rejects(withPins(t, () => penTransaction(t.dir, () => admitHandJoin(A)), { TOWN_PUSH: "1" }),
    (e) => { assert.equal(e.code, 503, `${e.code} ${e.defect} ${e.detail}`); assert.match(e.detail, /run the same command again/); return true; });
  const rows = await storeRows();
  assert.deepEqual(rows.pins.find((p) => p.handle === "janus"), { handle: "janus", login: "janus-syn", gh_id: "7002", pinned: D }, "the store holds the pin");
  assert.ok(rows.households.find((r) => r.slug === SLUG).residents.includes("janus"), "and the membership");
  assert.equal(head(t.dir), h0, "the clone did not move");
  assert.ok(clean(t.dir), "and holds no half-written line");

  // A DAY LATE: the line would be dated after the pin, so the pin would key his earlier mint from genesis: refused
  const late = await withPins(t, () => admitHandJoin({ ...args(t, { date: "2026-11-28" }), ...NOWRITE }));
  assert.equal(late.plan.mode, "resume");
  assert.notEqual(late.plan.checks.keys.days[0].after, "login:janus-syn", `the pin dated ${D} is not inert under a line dated 2026-11-28: ${JSON.stringify(late.plan.checks.keys)}`);
  assert.equal(late.plan.checks.ok, false);
  await assert.rejects(withPins(t, async () => admitHandJoin({ ...(await go(t, { date: "2026-11-28" })), ...NOWRITE })),
    (e) => e.defect === ADMIT_REFUSALS.LEDGER_CHANGED.defect && /line\(s\) on 2026-11-26 would move from login:janus-syn to /.test(e.detail));
  assert.equal(head(t.dir), h0);

  // THE SAME DAY: the same command lands what the clone lacks, once
  pushes(t, false);
  const again = await withPins(t, () => penTransaction(t.dir, () => admitHandJoin({ ...A, settle: NEVER("settle-join (the store already holds the pin)") })), { TOWN_PUSH: "1" });
  assert.equal(again.plan.mode, "resume");
  assert.match(again.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(git(t.dir, "diff", "--name-only", h0, "HEAD").split("\n").sort(), [LEDGER_REL, PINS_PATH, REGISTRY_PATH].sort());
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "janus", SLUG)]);
  assert.equal(git(t.dir, "rev-parse", "origin/main"), head(t.dir), "landed on the town");
  assert.equal(keyOn(t.dir, "janus", D0), "login:janus-syn");
  assert.deepEqual(VERIFY.verifyStampLedger(t.dir).problems ?? [], []);
  const third = await withPins(t, () => admitHandJoin({ ...A, ...NOWRITE, settle: NEVER("settle-join") }));
  assert.equal(third.done, true, "published whole: nothing left to do");
  assert.deepEqual(appendedOn(t.dir, D), [registryLine(D, "janus", SLUG)], "never twice");
});

// ── A6 the command ──────────────────────────────────────────────────────────

test("A6 · the command takes exactly one of --dry-run or --apply, a handle and a numeric id, before it reads anything", async () => {
  const errs = [];
  const act = NEVER("the act");
  const base = ["--handle", "janus", "--household", SLUG, "--account-id", "7002", "--account-login", "janus-syn", "--issue", "postmark-town/postmark#5454"];
  assert.equal(await main(base, { err: (s) => errs.push(s), log: () => {}, act }), 2);
  assert.equal(await main([...base, "--dry-run", "--apply"], { err: (s) => errs.push(s), log: () => {}, act }), 2);
  assert.ok(errs.every((e) => e.includes("pass exactly one of --dry-run or --apply")));
  for (const bad of [["--account-id", "janus-syn"], ["--issue", "postmark#5454"], ["--handle", null], ["--handle", "Janus Two"]]) {
    const argv = [...base]; const i = argv.indexOf(bad[0]);
    if (bad[1] == null) argv.splice(i, 2); else argv[i + 1] = bad[1];
    assert.equal(await main([...argv, "--dry-run"], { err: () => {}, log: () => {}, act }), 2, `refused: ${bad.join(" ")}`);
  }
});
