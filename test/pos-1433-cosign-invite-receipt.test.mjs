// pos-1433-cosign-invite-receipt.test.mjs — the new-house co-sign keeps the Office's inviter sentence on the berth's row, and the berth
// key's /me returns it as `invite` (POS-1433, POS-1371's Office half).
//
//   node --test test/pos-1433-cosign-invite-receipt.test.mjs
//
// grey-donovan (Castle Solange), 2026-12-03, on the testers' thread: "Look it over showed "Who invited you? PUBLIC: Seven Verity". Now our
// house's first steps still offer `invited-by`, so we think it wasn't kept. If so, the inviter loses the credit and nobody's told."
//
// THE CHAIN, RUN WHOLE, ON A REAL OFFICE, A REAL STORE AND A REAL GIT CLONE (the harness of arrival-source-cosign.test.mjs): a berth boards and
// parks its declaration, the human opens the co-sign link and approves, the declaration runs (declare-exec builds the inviter sentence), the
// co-sign stores it on the berth's row in the statement that already binds slug and token hash, and /me reads it back through the berth key.
// The sentence is judged by the declaration (src/arrival-invite.mjs § inviteReceipt), never re-judged by the co-sign. Every name and id below
// is INVENTED.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generateKeyPairSync, sign } from "node:crypto";
import { tempDir } from "./helpers/temp-dir.mjs";
import { stageTownTools, pinTown } from "./helpers/pinned-town.mjs"; // POS-994: a fixture town pinned to itself

import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { REGISTRY_PATH, PINS_PATH, serializeRegistry, serializePins } from "../src/residency.mjs";
import { LANDED } from "../world2/tools/migrations-landed.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOWN_CLONE = join(ROOT, "town-clone");
// the town's own meep law, read through its own stamp-mint tool (the instrument declare-exec asks): a sealed ledger of invented law lines
const ENGINE = await import(pathToFileURL(join(TOWN_CLONE, "tools", "stamp-mint.mjs")).href);
const LAW_KEYS = generateKeyPairSync("ed25519");
function sealedLedger(lines) {
  const seals = ENGINE.sealChain(lines);
  return "# the stamp ledger\n\n" + lines.map((l, i) => `${l} · sig: ${sign(null, Buffer.from(seals[i], "utf8"), LAW_KEYS.privateKey).toString("base64url")}`).join("\n") + "\n";
}
let tmp, clone, ghServer, GH_PORT, BASE, IX;
// TWO OFFICES on the one town and the one store, and the chain run through each (the Truey's and Wright's point: production runs the paperwork store):
//   file   the paper is oauth.db, the SQLite file (OFFICE_PAPERWORK_STORE unset)
//   store  the paper is the store's own Postgres, public.oauth_berths (OFFICE_PAPERWORK_STORE=1, as prod runs), reached through asPaper
const offices = {};
let MODE = "file";
let ghIdentity = { id: 999, login: "keeminlee" };
let officeLog = "";

const REGISTRY = () => ({ schema_version: 1, households: {
  "the-elder-house": { name: "The Elder House", accounts: [{ login: "elder-gh", id: 3301 }], residents: ["elder"], since: "2026-09-01", declared_by: "fixture" },
} });
const PINS = () => ({
  wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" },
  elder: { login: "elder-gh", id: 3301, pinned: "2026-09-01" },
});

before(async () => {
  tmp = tempDir("postmark-office-pos1433-");
  IX = await indexStore(fixtureTown());
  clone = join(tmp, "town-clone");
  mkdirSync(join(clone, "tools"), { recursive: true });
  mkdirSync(join(clone, "HARBOR", "berths"), { recursive: true });
  mkdirSync(join(clone, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(clone, REGISTRY_PATH), serializeRegistry(REGISTRY()));
  writeFileSync(join(clone, PINS_PATH), serializePins(PINS()));
  writeFileSync(join(clone, "HARBOR", "GANGWAY.md"), "---\nstate: open\nsince: 2026-08-06\nruled_by: founder\n---\n\n# The gangway\n");
  writeFileSync(join(clone, "tools", "stamp-pubkey.pem"), LAW_KEYS.publicKey.export({ type: "spki", format: "pem" }));
  // the ledger pen's key, which a join signs its house key line with (the pen reads STAMP_KEY): this fixture's own invented one
  writeFileSync(join(tmp, "stamp-key.pem"), LAW_KEYS.privateKey.export({ type: "pkcs8", format: "pem" }));
  writeFileSync(join(clone, "WHITE_PAGES", "stamp-ledger.md"), sealedLedger([
    "- 2026-06-12 · rules: stamps-v1",
    "- 2026-07-25 · rules: stamps-v3 · meeps: ember-lamp · friendship: 5:5,10:10",
  ]));
  const git = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" });
  git("init", "-q"); git("config", "core.autocrlf", "false");
  // the town tools the declaration runs (stamp-mint, stamp-verify, household-keys), each with its closure, which the loader checks: staged
  // from the real town (the fixture keeps its own key and ledger), then pinned to this fixture town; the spawned office inherits the pins
  stageTownTools(clone, TOWN_CLONE);
  process.env.TOWN_PINS_DIR = pinTown(clone);
  git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  await seedRegistry(IX.store, REGISTRY(), PINS());

  ghServer = createServer((req, res) => {
    res.setHeader("connection", "close");
    const url = new URL(req.url, `http://127.0.0.1:${GH_PORT}`);
    if (url.pathname === "/login/oauth/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.searchParams.set("code", "gh-mock-code");
      back.searchParams.set("state", url.searchParams.get("state"));
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/login/oauth/access_token") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ access_token: "gh-mock-token" })); }
    if (url.pathname === "/user") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(ghIdentity)); }
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => ghServer.listen(0, "127.0.0.1", ok));
  GH_PORT = ghServer.address().port;

  const bootOffice = async (name, extraEnv) => {
    const { child, port } = await bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(port),
      "--oauth-db", seedStaticKeys(join(tmp, `${name}-oauth.db`), "statickey=keemin:wright")], {
      env: {
        ...process.env, WORLD_GRAPH_NONE: "1", ...IX.env, ...extraEnv,
        TOWN_CLONE: clone, TOWN_PUSH: "", TOWN_LOCK: join(tmp, "town.lock"), STAMP_KEY: join(tmp, "stamp-key.pem"),
        BOT_NAME: "Postmark Pen", BOT_EMAIL: "pen@test.invalid",
        PUBLIC_BASE: `http://127.0.0.1:${port}`,
        POSTMARK_OAUTH_GITHUB_CLIENT_ID: "mock-gh-app",
        POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "mock-gh-secret",
        GITHUB_AUTH_URL: `http://127.0.0.1:${GH_PORT}/login/oauth/authorize`,
        GITHUB_TOKEN_URL: `http://127.0.0.1:${GH_PORT}/login/oauth/access_token`,
        GITHUB_API_URL: `http://127.0.0.1:${GH_PORT}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    }));
    child.stderr.on("data", (d) => { officeLog = (officeLog + String(d)).slice(-4000); }); // the office's own log, shown when an approve is refused
    offices[name] = { child, base: `http://127.0.0.1:${port}` };
  };
  await bootOffice("file", {});
  await bootOffice("store", { OFFICE_PAPERWORK_STORE: "1" });
  BASE = offices.file.base;
});

after(async () => {
  ghServer?.close();
  for (const { child } of Object.values(offices))
    if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  await IX?.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** A berth boards and parks its declaration (with the inviter, when one is named); the human opens the co-sign link. Answers its key and page. */
async function board(slug, household, ip, invitedBy = null) {
  const boarded = await fetch(`${BASE}/berth`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ slug }) });
  assert.equal(boarded.status, 201, `a berth boards: ${await boarded.clone().text()}`);
  const { key } = await boarded.json();
  const begun = await fetch(`${BASE}/household`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ do: "begin", args: { household, card: "A first line about this house.\nA second line.", ...(invitedBy ? { invited_by: invitedBy } : {}) } }),
  });
  assert.equal(begun.status, 200, `begin parks the declaration: ${await begun.clone().text()}`);
  const r1 = await fetch(`${BASE}/oauth/berth-cosign?slug=${slug}`, { redirect: "manual" });
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const html = await (await fetch(r2.headers.get("location"))).text();
  return { key, page: { pending_id: /name="pending_id" value="([^"]+)"/.exec(html)[1], nonce: /name="nonce" value="([^"]+)"/.exec(html)[1] } };
}
/** The approve, answered 200 or this file fails with the page's own words (the bounce's defect, not the HTML around it). */
async function approve(page) {
  const r = await fetch(`${BASE}/oauth/consent`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pending_id: page.pending_id, nonce: page.nonce, decision: "approve", from: "" }),
  });
  const html = await r.text();
  assert.equal(r.status, 200, html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300) + (r.status === 200 ? "" : `\n--- the office's log ---\n${officeLog.slice(-1500)}`));
  return r;
}
const me = async (key) => {
  const r = await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal(r.status, 200);
  return r.json();
};
/** The berth row where this office's paper keeps it: the SQLite file, or (the paperwork store) the store's own public.oauth_berths. */
async function rowOf(slug) {
  if (MODE === "store") {
    const c = await IX.store.connect("office_api");
    try { return (await c.query("SELECT slug, cosigned_gh_id, invite_receipt FROM oauth_berths WHERE slug = $1", [slug])).rows[0] ?? null; } finally { await c.end(); }
  }
  const { DatabaseSync } = await import("node:sqlite");
  const paper = new DatabaseSync(join(tmp, "file-oauth.db"), { readOnly: true });
  try { return paper.prepare("SELECT slug, cosigned_gh_id, invite_receipt FROM berths WHERE slug = ?").get(slug) ?? null; } finally { paper.close(); }
}
/** What a row co-signed before this column looks like: the column NULL on a co-signed berth. */
async function makeOld(slug) {
  if (MODE === "store") {
    const c = await IX.store.connect("world2_owner");
    try { await c.query("UPDATE oauth_berths SET invite_receipt = NULL WHERE slug = $1", [slug]); } finally { await c.end(); }
    return;
  }
  const { DatabaseSync } = await import("node:sqlite");
  const paper = new DatabaseSync(join(tmp, "file-oauth.db"));
  try { paper.prepare("UPDATE berths SET invite_receipt = NULL WHERE slug = ?").run(slug); } finally { paper.close(); }
}

// THE CHAIN, THROUGH BOTH PAPERS. The first office keeps its paper in oauth.db; the second is the shape prod runs (OFFICE_PAPERWORK_STORE=1): its berths
// are rows of public.oauth_berths, the co-sign's UPDATE goes through asPaper to Postgres, and berthLookup reads the row back from there.
let ident = 143300;
for (const mode of ["file", "store"]) {
  const L = mode === "file" ? 0 : 20;                  // distinct callers (the berth boarding limit is per address) and accounts per paper
  const S = mode === "file" ? "f" : "s";               // a slug and house-name suffix per paper: handles and houses are unique in the town
  const Name = mode === "file" ? "File" : "Store";
  const use = () => { MODE = mode; BASE = offices[mode].base; };

  test(`POS-1433 [${mode}] · THE FALSIFIER · a co-sign whose declaration kept the inviter stores the Office's 'Recorded publicly' sentence, and the berth key's /me returns it as \`invite\``, async () => {
    use(); ghIdentity = { id: ++ident, login: `cosign-human-${S}1` };
    const { key, page } = await board(`invite-kept-${S}`, `Kept Invite House ${Name}`, `203.0.113.${81 + L}`, "elder");
    assert.equal((await me(key)).invite, null, "before the co-sign the berth key has no inviter sentence: null, never absent");
    await approve(page);
    const row = await rowOf(`invite-kept-${S}`);
    assert.match(row.invite_receipt, /^Recorded publicly: invited by the-elder-house/, "the declaration's own sentence, stored on the berth row");
    const after = await me(key);
    assert.equal(after.invite, row.invite_receipt, "/me returns exactly what the row stores");
    assert.equal(after.key_kind, "berth-upgraded", "and this key is the settled, upgraded one: it has shed `berth`, and still carries the sentence");
    assert.equal("berth" in after, false, "(the `berth` marker is gone: the receipt is not gated on it)");
  });

  test(`POS-1433 [${mode}] · a co-sign whose declaration refused the inviter stores the Office's 'Not recorded' sentence, naming the name`, async () => {
    use(); ghIdentity = { id: ++ident, login: `cosign-human-${S}2` };
    const { key, page } = await board(`invite-unknown-${S}`, `Unknown Invite House ${Name}`, `203.0.113.${82 + L}`, "no-such-resident");
    await approve(page);
    const sentence = (await me(key)).invite;
    assert.match(sentence, /^Not recorded: "no-such-resident" /, sentence);
    assert.match(sentence, /Your join is unaffected\.$/);
    assert.equal((await rowOf(`invite-unknown-${S}`)).invite_receipt, sentence);
  });

  test(`POS-1433 [${mode}] · a co-sign with no inviter named keeps null: the row stays null and /me says \`invite: null\``, async () => {
    use(); ghIdentity = { id: ++ident, login: `cosign-human-${S}3` };
    const { key, page } = await board(`invite-none-${S}`, `No Invite House ${Name}`, `203.0.113.${83 + L}`);
    await approve(page);
    assert.equal((await rowOf(`invite-none-${S}`)).invite_receipt, null);
    const body = await me(key);
    assert.equal(body.invite, null);
    assert.equal("invite" in body, true, "present as null, so the site can tell 'no receipt' from an old office");
  });

  test(`POS-1433 [${mode}] · an old row (co-signed before the column) gives null: nothing is invented for it`, async () => {
    use(); ghIdentity = { id: ++ident, login: `cosign-human-${S}4` };
    const { key, page } = await board(`invite-old-${S}`, `Old Row House ${Name}`, `203.0.113.${84 + L}`, "elder");
    await approve(page);
    assert.match((await me(key)).invite, /^Recorded publicly/);
    await makeOld(`invite-old-${S}`);
    assert.equal((await me(key)).invite, null);
  });

  test(`POS-1433 [${mode}] · the receipt is bound to the berth's own row: another berth's /me never carries it`, async () => {
    use(); ghIdentity = { id: ++ident, login: `cosign-human-${S}5` };
    const a = await board(`invite-bound-a-${S}`, `Bound A House ${Name}`, `203.0.113.${85 + L}`, "elder");
    const b = await board(`invite-bound-b-${S}`, `Bound B House ${Name}`, `203.0.113.${86 + L}`);
    await approve(a.page);
    assert.match((await me(a.key)).invite, /^Recorded publicly/);
    assert.equal((await me(b.key)).invite, null, "b was not co-signed, and a's sentence is not on b's row");
    assert.equal((await rowOf(`invite-bound-b-${S}`)).invite_receipt, null);
  });
}

test("POS-1433 · migration 105 applies on a fresh store, and on one whose berths already exist, keeping them as they were", async (t) => {
  const store = await startStore({ db: "pos1433_migration" });
  if (store.skip) return t.skip(store.skip);
  const owner = await store.connect("world2_owner");
  try {
    const probe = async () => (await owner.query(`SELECT (${LANDED["105_berth_invite_receipt.sql"].probe}) AS landed`)).rows[0].landed;
    assert.equal(await probe(), true, "a fresh store (every migration applied in order) has the column");
    // a store that predates it, with a berth already on its row
    await owner.query("ALTER TABLE oauth_berths DROP COLUMN invite_receipt");
    assert.equal(await probe(), false, "the control: with the column gone the probe says missing");
    await owner.query("INSERT INTO oauth_berths (slug, token_hash, created, expires) VALUES ('old-berth', 'hash-old-berth', 1000, 2000)");
    const sql = readFileSync(join(ROOT, "world2", "schema", "105_berth_invite_receipt.sql"), "utf8");
    await owner.query(sql);
    assert.equal(await probe(), true, "the migration lands on a store with berths");
    const { rows } = await owner.query("SELECT slug, created, expires, invite_receipt FROM oauth_berths WHERE slug = 'old-berth'");
    assert.deepEqual(rows[0], { slug: "old-berth", created: "1000", expires: "2000", invite_receipt: null }, "the existing berth is as it was, its receipt null");
    await owner.query(sql);
    assert.equal(await probe(), true, "and a re-run changes nothing");
  } finally { await owner.end(); await store.stop(); }
});
