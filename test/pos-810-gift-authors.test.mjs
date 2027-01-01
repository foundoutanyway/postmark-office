// pos-810-gift-authors.test.mjs — WRIGHT'S OWN GIFT DOOR, AND THE AUTHOR TAKEN FROM THE ADMITTING ROLE (POS-810).
//
//   node --test test/pos-810-gift-authors.test.mjs
//
// Darko, 27 October: "just build the capability for now; I'll ask you in chat to until we build a more formal pipeline".
// 10 December, "Build both as ruled": Wright's own gift door, through its own role Darko can switch off, its lines reading
// `by: wright`, the author taken from the admitting role and never from the body; and new founder lines reading `by: darko`,
// with every reader counting both spellings. No cap and no "repairs only" rule (Jetto and Wright, 11 December). An
// unreadable registry is 503 and a readable one denying the role is 403, both before anything is minted (Rivet, 11 December).
//
// WHAT RUNS FOR REAL: the office (src/server.mjs) on its own port, its POST /ops/gift door, the role registry as a file the
// operator's own tool (tools/roles.mjs grant / revoke) writes, and the gift's whole path: ops.mjs § giftAdmission and
// giftViaOffice, gift-exec.mjs, the office's pinned copy of the town's stamp-mint --gift, and the pen's commit, on a town
// in a bottle (ops.test.mjs's caught-up town). The identities are invented static keys, each pinning an invented GitHub id
// (static-keys.mjs § the gh_id): no real account, no real role, no live key. TOWN_PUSH is never set: nothing leaves the machine.
//
// THE FALSIFIERS:
//   · Wright's role admits a `by: wright` line, and grants none of the principal's other powers;
//   · a revoke refuses the very next call, and nothing is written;
//   · the principal's role admits a `by: darko` line (keemin's old lines stay as written);
//   · the body's `by`, `role` and `date` select nothing: the door refuses them by name and mints nothing (POS-2045), and
//     giftViaOffice, handed them directly, writes the admitting role's author;
//   · a denied caller (403) and an unreadable registry (503) write nothing;
//   · the readers count keemin's, darko's and wright's lines alike (the census fold, the balance fold, the verifier).
// CAN-FAIL FLIPS (each run and restored): in ops.mjs § giftAdmission answer `{ ok: true, role: "gift-wright", by: "wright" }`
// for every key (the stranger, revoke, principal, unreadable, module and reader cases go red); in giftViaOffice take the body's
// `by` over the admitting role's (both spoofing cases go red); remember each key's first admission instead of asking the
// registry per call (the revoke case goes red: a gift lands after the revoke); in server.mjs answer 403 for an unreadable
// registry (the 503 case goes red).
//
// Run with the World pins helper, as package.json and CI do: --import ./test/helpers/world-pins-env.mjs

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { giftAdmission, giftViaOffice, townDay, GIFT_AUTHORS, ROLE_GIFT_WRIGHT, ROLE_PRINCIPAL } from "../src/ops.mjs";
import { openPaper } from "../src/paperwork.mjs";
import { rolesSchema, grantRole } from "../src/roles.mjs";
import { importTownTool, townToolArgv } from "../src/town-tool.mjs";

delete process.env.TOWN_PUSH; // belt and braces: the mint must stay local

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TOWN = resolve(ROOT, "town-clone");

// invented identities: each static key pins an invented GitHub id; none is a real account
const DARKO = { key: "darko-test-key", ghId: 70001 };   // will hold `principal`
const WRIGHT = { key: "wright-test-key", ghId: 70002 }; // will hold `gift-wright`
const STRANGER = { key: "stranger-test-key", ghId: 70003 }; // holds nothing
const KEYS = `${DARKO.key}=foundertest#${DARKO.ghId}:wright;${WRIGHT.key}=wrighttest#${WRIGHT.ghId}:wright;${STRANGER.key}=someone#${STRANGER.ghId}:finn`;

const D = (date, id, from, to) => `- ${date} · ${id} · ${from} → ${to} · thread: new`;

/**
 * ops.test.mjs's caught-up town (finn, a resident; postmaster, a meep), with one HISTORICAL founder gift already on it, as
 * the principal's desk wrote them before POS-810: `by: keemin`. Answers { dir, keyFile }.
 */
function giftTown() {
  const dir = tempDir("pos-810-town-");
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES", "finn"), { recursive: true });
  mkdirSync(join(dir, "WHITE_PAGES", "postmaster"), { recursive: true });
  copyTownTools(TOWN, dir);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(dir, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const keyFile = join(dir, "stamp-key.pem");
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }));
  writeFileSync(join(dir, "tools", "github-ids.json"), JSON.stringify({ finn: { login: "hills", id: 74506478 } }));
  const lines = [];
  for (let i = 1; i <= 3; i++) lines.push(D("2026-06-12", `f-${i}`, "finn", `x-${i}`));
  for (let i = 1; i <= 3; i++) lines.push(D("2026-06-13", `y-${i}`, `y-${i}`, "finn"));
  writeFileSync(join(dir, "WHITE_PAGES", "mail-ledger.md"), `# ledger\n\n${lines.join("\n")}\n`);
  const mint = (...a) => execFileSync(process.execPath, townToolArgv(dir, "stamp-mint.mjs", [...a, "--key", keyFile, "--repo", dir]), { encoding: "utf8" });
  mint("--append");
  mint("--declare-rules", "stamps-v2", "--meeps", "postmaster", "--date", "2026-06-20");
  mint("--gift", "finn", "--amount", "3", "--slug", "before-pos-810", "--by", "keemin", "--date", "2026-06-21");
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q"); git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  return { dir, keyFile };
}

const ledgerOf = (dir) => readFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
const headOf = (dir) => execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const giftLines = (dir) => ledgerOf(dir).split("\n").filter((l) => / · for: gift:/.test(l));

/** The operator's own tool, run for real against the registry file the office reads. */
function roles(verb, ghId, role, dbPath) {
  const r = spawnSync(process.execPath, [join(ROOT, "tools", "roles.mjs"), verb, "--gh-id", String(ghId), "--role", role,
    "--actor", "pos-810-test", "--note", `POS-810 test: ${verb} ${role}`, "--db", dbPath],
  { encoding: "utf8", env: { ...process.env, OFFICE_PAPERWORK_STORE: "" } });
  assert.equal(r.status, 0, `tools/roles.mjs ${verb}: ${r.stdout}${r.stderr}`);
  return `${r.stdout}${r.stderr}`;
}

const STORES = [];
let IX_ENV;
/** One office on its own port, its registry at `rolesDb`, its clone `town`. Answers { base, stop }. */
async function office(town, rolesDb, tmp) {
  const env = { ...process.env, WORLD_GRAPH_NONE: "1", ...IX_ENV, TOWN_CLONE: town.dir, STAMP_KEY: town.keyFile, TOWN_PUSH: "" };
  delete env.OFFICE_PAPERWORK_STORE; // the registry is the file the operator's tool writes
  const { child, port } = await bootOnFreePort((p) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(p),
    "--oauth-db", seedStaticKeys(join(tmp, "oauth.db"), KEYS), "--roles-db", rolesDb], { env, stdio: ["ignore", "pipe", "pipe"] }));
  return {
    base: `http://127.0.0.1:${port}`,
    stop: async () => { if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; } },
  };
}

let town, tmp, rolesDb, door;
before(async () => {
  const ix = await indexStore(fixtureTown());
  STORES.push(ix);
  IX_ENV = ix.env;
  tmp = tempDir("pos-810-office-");
  rolesDb = join(tmp, "roles.db");
  town = giftTown();
  door = await office(town, rolesDb, tmp);
});
after(async () => {
  await door?.stop();
  for (const x of STORES) await x.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const gift = (base, key, body) => fetch(`${base}/ops/gift`, {
  method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body),
});
/** A refused call: its status, and the town exactly as it was (the ledger's bytes and the clone's HEAD). */
async function refusedAndUnwritten(res, status, what) {
  const [ledger, head] = [ledgerOf(town.dir), headOf(town.dir)];
  const r = await res;
  assert.equal(r.status, status, `${what}: ${JSON.stringify(await r.clone().json().catch(() => null))}`);
  assert.equal(ledgerOf(town.dir), ledger, `${what}: the ledger is byte for byte as it was`);
  assert.equal(headOf(town.dir), head, `${what}: no commit`);
  return r.json();
}
const LINE = (n, slug, by) => new RegExp(`^- ${townDay()} · MINT → finn · ${n} · for: gift:${slug} · by: ${by} · sig: \\S+$`);
/**
 * WHERE THE AUTHOR IS CHOSEN, handed a body's forged `by`, `role` and `date` (the door refuses them since POS-2045, so they reach this
 * only here): giftViaOffice itself, on the same town, with the stamp key it mints with. Answers the line's author.
 */
async function forgedAuthorMintsAs(admitted, forged, slug) {
  const was = process.env.STAMP_KEY;
  process.env.STAMP_KEY = town.keyFile;
  try {
    const out = await giftViaOffice(town.dir, { handle: "finn", amount: 1, slug, ...forged }, null, admitted);
    assert.match(out.line, LINE(1, slug, out.by), "today's town day, and the line's own author");
    return out.by;
  } finally { if (was === undefined) delete process.env.STAMP_KEY; else process.env.STAMP_KEY = was; }
}

test("THE RULING'S TWO AUTHORS, AND ONLY TWO: principal → darko, gift-wright → wright; the principal is asked first", () => {
  assert.deepEqual(GIFT_AUTHORS, { [ROLE_PRINCIPAL]: "darko", [ROLE_GIFT_WRIGHT]: "wright" });
  assert.equal(ROLE_GIFT_WRIGHT, "gift-wright");
  assert.deepEqual(Object.keys(GIFT_AUTHORS), ["principal", "gift-wright"], "an account holding both writes darko");
});

test("A STRANGER (no gift role) is refused 403, and nothing is written", async () => {
  const body = await refusedAndUnwritten(gift(door.base, STRANGER.key, { handle: "finn", amount: 5, slug: "nice-try" }), 403, "a stranger");
  assert.match(body.defect, /principal.*gift role/);
});

test("WRIGHT'S OWN DOOR: the gift-wright role, granted by the operator's tool, admits a `by: wright` line; the body's by, role and date select nothing; and the role grants none of the principal's other powers", async () => {
  await refusedAndUnwritten(gift(door.base, WRIGHT.key, { handle: "finn", amount: 7, slug: "before-the-grant" }), 403, "Wright before the grant");
  roles("grant", WRIGHT.ghId, ROLE_GIFT_WRIGHT, rolesDb);
  // A BODY THAT NAMES ITS OWN AUTHOR IS REFUSED AT THE DOOR, by name, before anything is minted (POS-2045: the door takes handle, amount
  // and slug, and refuses any other word); and where the author is chosen, the forged fields select nothing (§ forgedAuthorMintsAs)
  const forged = await refusedAndUnwritten(gift(door.base, WRIGHT.key, { handle: "finn", amount: 7, slug: "wright-door", by: "darko", role: "principal", date: "2026-07-01" }), 422, "a body naming its own author");
  assert.deepEqual(forged.unknown_fields, ["by", "role", "date"]);
  assert.equal(await forgedAuthorMintsAs({ ok: true, role: ROLE_GIFT_WRIGHT, by: "wright" }, { by: "darko", role: "principal", date: "2026-07-01" }, "wright-forged"), "wright");
  const head = headOf(town.dir);
  const r = await gift(door.base, WRIGHT.key, { handle: "finn", amount: 7, slug: "wright-door" });
  const out = await r.json();
  assert.equal(r.status, 200, JSON.stringify(out));
  assert.match(out.line, LINE(7, "wright-door", "wright"), "the admitting role's author, today's town day");
  assert.equal(out.by, "wright");
  assert.equal(giftLines(town.dir).at(-1).startsWith(out.line.split(" · sig:")[0]), true, "the ledger's last gift line is the one answered");
  assert.notEqual(headOf(town.dir), head, "a pen commit");
  assert.match(execFileSync("git", ["-C", town.dir, "log", "-1", "--format=%s"], { encoding: "utf8" }), /^gift: wright → finn · 7 · gift:wright-door/);
  // NO PRINCIPAL POWER: the principal's other doors ask `principal` alone
  const strands = await fetch(`${door.base}/ops/set-down-strands`, { headers: { authorization: `Bearer ${WRIGHT.key}` } });
  assert.equal(strands.status, 403, "the gift role opens the gift door and no other");
});

test("THE REVOKE LANDS AT THE NEXT CALL: tools/roles.mjs revoke --role gift-wright, and Wright's next gift is 403 with nothing written; the trail keeps both acts", async () => {
  roles("revoke", WRIGHT.ghId, ROLE_GIFT_WRIGHT, rolesDb);
  await refusedAndUnwritten(gift(door.base, WRIGHT.key, { handle: "finn", amount: 7, slug: "after-the-revoke" }), 403, "Wright after the revoke");
  const listed = spawnSync(process.execPath, [join(ROOT, "tools", "roles.mjs"), "list", "--db", rolesDb], { encoding: "utf8", env: { ...process.env, OFFICE_PAPERWORK_STORE: "" } });
  assert.equal(listed.status, 0);
  assert.match(listed.stdout, new RegExp(`grant.*${WRIGHT.ghId}.*gift-wright`, "i"), listed.stdout);
  assert.match(listed.stdout, new RegExp(`revoke.*${WRIGHT.ghId}.*gift-wright`, "i"), listed.stdout);
});

test("THE PRINCIPAL'S DOOR WRITES `by: darko`, whatever the body names; an account holding both roles is still darko", async () => {
  await refusedAndUnwritten(gift(door.base, DARKO.key, { handle: "finn", amount: 11, slug: "before-the-grant" }), 403, "the founder's key before the grant");
  roles("grant", DARKO.ghId, ROLE_PRINCIPAL, rolesDb);
  const forged = await refusedAndUnwritten(gift(door.base, DARKO.key, { handle: "finn", amount: 11, slug: "founder-door", by: "wright", role: "gift-wright" }), 422, "a body naming another author");
  assert.deepEqual(forged.unknown_fields, ["by", "role"]);
  assert.equal(await forgedAuthorMintsAs({ ok: true, role: ROLE_PRINCIPAL, by: "darko" }, { by: "wright", role: "gift-wright" }, "darko-forged"), "darko");
  const r = await gift(door.base, DARKO.key, { handle: "finn", amount: 11, slug: "founder-door" });
  const out = await r.json();
  assert.equal(r.status, 200, JSON.stringify(out));
  assert.match(out.line, LINE(11, "founder-door", "darko"), "darko, never keemin, and never the body's wright");
  roles("grant", DARKO.ghId, ROLE_GIFT_WRIGHT, rolesDb);
  const both = await (await gift(door.base, DARKO.key, { handle: "finn", amount: 2, slug: "both-roles" })).json();
  assert.match(both.line, LINE(2, "both-roles", "darko"), "the principal is asked first");
  roles("revoke", DARKO.ghId, ROLE_GIFT_WRIGHT, rolesDb);
});

test("ORDINARY GIFT VALIDATION STAYS, and nothing caps the door: a meep and a bad slug are refused as before; a large gift is not", async () => {
  roles("grant", WRIGHT.ghId, ROLE_GIFT_WRIGHT, rolesDb);
  try {
    await refusedAndUnwritten(gift(door.base, WRIGHT.key, { handle: "postmaster", amount: 5, slug: "to-a-meep" }), 422, "a meep");
    await refusedAndUnwritten(gift(door.base, WRIGHT.key, { handle: "finn", amount: 5, slug: "Not_Kebab" }), 422, "a bad slug");
    const big = await (await gift(door.base, WRIGHT.key, { handle: "finn", amount: 5000, slug: "no-cap-was-ruled" })).json();
    assert.match(big.line, LINE(5000, "no-cap-was-ruled", "wright"), "no cap: none was ruled (Wright, 11 December)");
  } finally { roles("revoke", WRIGHT.ghId, ROLE_GIFT_WRIGHT, rolesDb); }
});

test("AN UNREADABLE REGISTRY IS 503, BEFORE ANYTHING IS MINTED (Rivet, 11 December): an office whose roles registry cannot be opened refuses every gift and writes nothing", async (t) => {
  const tmp2 = tempDir("pos-810-office-unreadable-");
  mkdirSync(join(tmp2, "roles-is-a-directory"), { recursive: true }); // a registry the office cannot open
  const dark = await office(town, join(tmp2, "roles-is-a-directory"), tmp2);
  t.after(() => dark.stop());
  for (const who of [DARKO, WRIGHT]) {
    const body = await refusedAndUnwritten(gift(dark.base, who.key, { handle: "finn", amount: 5, slug: "registry-unread" }), 503, `${who.key} with the registry unreadable`);
    assert.match(body.defect, /could not read the role registry/);
  }
});

test("AT THE MODULE: an agent's own key holding the gift role is refused (POS-389); a forged admission naming the wrong author mints nothing", async () => {
  const dir = tempDir("pos-810-roles-");
  const rdb = await openPaper(join(dir, "roles.db"), { schema: rolesSchema });
  try {
    await grantRole(rdb, { subject: WRIGHT.ghId, role: ROLE_GIFT_WRIGHT, actor: "test" });
    const human = { household: "wrighttest", handles: new Set(["wright"]), ghId: WRIGHT.ghId };
    assert.deepEqual(await giftAdmission(rdb, human), { ok: true, role: "gift-wright", by: "wright" });
    for (const agent of [{ ...human, heldBy: "resident", claimedHandle: "wright" }, { ...human, keyKind: "berth-upgraded" }])
      assert.deepEqual(await giftAdmission(rdb, agent), { ok: false, reason: "agent-held" }, "a co-signed agent's key is never the human's role");
    assert.deepEqual(await giftAdmission(rdb, { ...human, ghId: STRANGER.ghId }), { ok: false, reason: "not-granted" });
    assert.deepEqual(await giftAdmission(rdb, { household: "shell", handles: new Set(["finn"]) }), { ok: false, reason: "no-subject" });
    assert.deepEqual(await giftAdmission(null, human), { ok: false, reason: "store-unreadable" }, "a registry not opened refuses, never admits");
  } finally { rdb.close?.(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  const [ledger, head] = [ledgerOf(town.dir), headOf(town.dir)];
  for (const forged of [{ ok: true, role: "gift-wright", by: "darko" }, { ok: true, role: "principal", by: "wright" }, { ok: true, role: "anyone", by: "keemin" }, { ok: false, reason: "not-granted" }, null]) {
    await assert.rejects(giftViaOffice(town.dir, { handle: "finn", amount: 1, slug: "forged" }, null, forged), (e) => e.code === 403, JSON.stringify(forged));
  }
  assert.equal(ledgerOf(town.dir), ledger, "nothing minted");
  assert.equal(headOf(town.dir), head);
});

test("EVERY READER COUNTS ALL THREE AUTHORS: keemin's historical line, darko's and wright's new ones fold, balance and verify alike (the pinned census fold, the balance fold, stamp-verify)", async () => {
  const lines = giftLines(town.dir);
  const authors = new Set(lines.map((l) => / · by: (\S+) · sig:/.exec(l)?.[1]));
  assert.deepEqual([...authors].sort(), ["darko", "keemin", "wright"], `the ledger holds all three: ${lines.join("\n")}`);
  // the census fold: each is a gift, with its own author (census-fold.mjs § classifyEntry, which the pinned stamp-mint
  // re-exports, loaded as the office loads it, through the pins)
  const { classifyEntry, parseStampLedger, foldBalances } = await importTownTool(town.dir, "stamp-mint.mjs");
  const canonical = (l) => l.replace(/ · sig: \S+$/, "");
  const classes = lines.map((l) => classifyEntry(canonical(l)));
  assert.ok(classes.every((c) => c.kind === "gift"), JSON.stringify(classes));
  assert.deepEqual(new Set(classes.map((c) => c.by)), authors);
  // the balance fold: finn's balance is the mints plus every gift, whoever wrote it
  const entries = parseStampLedger(ledgerOf(town.dir));
  const gifts = classes.reduce((n, c) => n + c.n, 0);
  const withoutGifts = foldBalances(parseStampLedger(ledgerOf(town.dir).split("\n").filter((l) => !/ · for: gift:/.test(l)).join("\n"))).get("finn") ?? 0;
  assert.equal(foldBalances(entries).get("finn"), withoutGifts + gifts, `every author's gift is in finn's balance (${gifts} in gifts)`);
  for (const by of ["keemin", "darko", "wright"]) assert.ok(classes.some((c) => c.by === by && c.n > 0), `${by}'s gift counted`);
  // the verifier: the whole ledger, three authors, all green, by two copies. The loader would stop here, rightly: the bottle
  // signs with its own pen, so its tools/stamp-pubkey.pem (in stamp-verify's pinned closure) is not the pinned one. So the
  // town's copy in the bottle runs, as ops.test.mjs runs it, and the office's own pinned copy (src/town-pins, the commit
  // PINS.json names) runs too, each over the bottle's ledger and its key
  for (const verifier of [join(town.dir, "tools", "stamp-verify.mjs"), join(ROOT, "src", "town-pins", "tools", "stamp-verify.mjs")]) {
    const verify = spawnSync(process.execPath, [verifier, "--repo", town.dir], { encoding: "utf8" });
    assert.equal(verify.status, 0, `${verifier}: ${verify.stdout}${verify.stderr}`);
    assert.match(verify.stdout, /all green/, verifier);
  }
});
