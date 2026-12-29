// oauth.test.mjs — the full GitHub-sign-in dance against a mock GitHub.
// A scripted MCP-shaped client: register → authorize (PKCE) → GitHub round
// trip → consent → code → token → authenticated request. Plus the negatives:
// PKCE mismatch, unknown GitHub account (warm bounce), 401 discovery header,
// static-key regression, refresh rotation.
//   node --test test/

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs"; // POS-352: static keys are store rows
import { OAUTH_ROUTES } from "../src/oauth.mjs"; // POS-1270: the routes' methods, for a 405's Allow

// The town index this file's offices read: a store seeded from each fixture
// office.db (POS-268, office-under-test.mjs). Stopped when the file is done.
const STORES = [];
const storeFor = async (town) => { const x = await indexStore(town); STORES.push(x); return x; };
test.after(async () => { for (const x of STORES) await x.stop(); });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The port is asked of the OS, never chosen (spawn-office.mjs § the port,
// asked for); it was the fixed 43821, a door every pool tree on the box shares.
let PORT;
// THE PORT IS ASKED FOR, NEVER CHOSEN (join-pr-at-the-cosign.test.mjs § the
// port): this fake GitHub was fixed at 43822, a door every pool tree on the box shares.
// It listens on 0, and the port the OS handed back is what the office dials;
// every answer says `connection: close`, so no idle keep-alive socket is
// left for the office's next fetch to reuse and die on mid-request.
let GH_PORT = null;
let BASE;
const KEY = "statickey";
// A SECOND STATIC ROW, PINNED. A static row may carry a gh_id (an OFFICE_KEYS
// entry's `#<gh_id>`, static-keys.mjs; the founder's ruling 2026-08-26), and that changes what
// the row can do — which the lane's report got wrong and the reviewer caught by
// minting a working key from one.
const PINNED_KEY = "staticpinned";

// what the mock GitHub says the signed-in user is (flipped per test)
let ghIdentity = { id: 999, login: "keeminlee" };

let child, tmp, ghServer;

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), "postmark-office-oauth-"));
  const dbPath = fixtureTown();
  const IX = await storeFor(dbPath);
  const IX_ENV = IX.env;

  // a minimal town clone: just the pins file the household mapping reads
  const clone = join(tmp, "town-clone");
  mkdirSync(join(clone, "tools"), { recursive: true });
  mkdirSync(join(clone, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(clone, "tools", "github-ids.json"), JSON.stringify({
    wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" },
  }));
  // Sign-in reads the STORE's pins (POS-343), so the same pin is stated there.
  // wright stands in no house in this registry, so the household block the
  // office adds to /me (POS-342) is the honest solo one.
  await seedRegistry(IX.store, null, { wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" } });

  // mock GitHub: authorize redirects straight back; token + user are canned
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
    if (url.pathname === "/login/oauth/access_token") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ access_token: "gh-mock-token" }));
    }
    if (url.pathname === "/user") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(ghIdentity));
    }
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => ghServer.listen(0, "127.0.0.1", ok));
  GH_PORT = ghServer.address().port;

  ({ child, port: PORT } = await bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(port),
    "--oauth-db", seedStaticKeys(join(tmp, "oauth.db"), `${KEY}=keemin:wright;${PINNED_KEY}=keemin#999:wright`)], {
    env: {
      ...process.env, WORLD_GRAPH_NONE: "1", ...IX_ENV,
      TOWN_CLONE: clone, TOWN_PUSH: "",
      PUBLIC_BASE: `http://127.0.0.1:${port}`,
      POSTMARK_OAUTH_GITHUB_CLIENT_ID: "mock-gh-app",
      POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "mock-gh-secret",
      GITHUB_AUTH_URL: `http://127.0.0.1:${GH_PORT}/login/oauth/authorize`,
      GITHUB_TOKEN_URL: `http://127.0.0.1:${GH_PORT}/login/oauth/access_token`,
      GITHUB_API_URL: `http://127.0.0.1:${GH_PORT}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  })));
  BASE = `http://127.0.0.1:${PORT}`;
});

after(async () => {
  ghServer?.close();
  if (child && child.exitCode === null) {
    const gone = new Promise((ok) => child.on("exit", ok));
    child.kill();
    await gone;
  }
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ── dance helper: everything up to holding an auth code ──────────────────────

const REDIRECT = "https://mock-client.example/callback";
const s256 = (v) => createHash("sha256").update(v).digest("base64url");

// REGISTERED ONCE, SHARED. The office rate-limits /oauth/register to ten per
// IP per hour (oauth.mjs § regWait, in-memory), and this file spent seven of
// them registering a fresh client per test before the manual-finish tests
// (#2764, below) needed three more and hit the eleventh: a 429 that reads
// exactly like a defect in the door. A client is a redirect set, not a session;
// every dance below works against the same one.
let redirectClientId = null;
async function registerClient() {
  if (redirectClientId) return redirectClientId;
  const res = await fetch(`${BASE}/oauth/register`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "test connector", redirect_uris: [REDIRECT] }),
  });
  assert.equal(res.status, 201);
  redirectClientId = (await res.json()).client_id;
  return redirectClientId;
}

async function danceToCode(clientId, verifier) {
  const authorize = new URL(`${BASE}/oauth/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", REDIRECT);
  authorize.searchParams.set("state", "client-state-xyz");
  authorize.searchParams.set("code_challenge", s256(verifier));
  authorize.searchParams.set("code_challenge_method", "S256");

  const r1 = await fetch(authorize, { redirect: "manual" });
  assert.equal(r1.status, 302, "authorize should bounce to GitHub");
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  assert.equal(r2.status, 302, "mock GitHub should bounce back to the office");
  const r3 = await fetch(r2.headers.get("location"));
  const consentHtml = await r3.text();
  if (r3.status !== 200 || !consentHtml.includes("Authorize")) return { page: consentHtml, status: r3.status };

  const pendingId = /name="pending_id" value="([^"]+)"/.exec(consentHtml)[1];
  const nonce = /name="nonce" value="([^"]+)"/.exec(consentHtml)[1];
  const r4 = await fetch(`${BASE}/oauth/consent`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pending_id: pendingId, nonce, decision: "approve" }),
    redirect: "manual",
  });
  assert.equal(r4.status, 302, "consent should bounce back to the client");
  const back = new URL(r4.headers.get("location"));
  assert.equal(back.searchParams.get("state"), "client-state-xyz", "client state must round-trip");
  return { code: back.searchParams.get("code"), consentHtml };
}

// ── the tests ─────────────────────────────────────────────────────────────────

test("discovery: protected-resource + AS metadata, both well-known forms", async () => {
  for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp"]) {
    const r = await fetch(`${BASE}${p}`);
    assert.equal(r.status, 200);
    assert.ok((await r.json()).authorization_servers.length === 1);
  }
  const as = await (await fetch(`${BASE}/.well-known/oauth-authorization-server`)).json();
  assert.equal(as.token_endpoint, `${BASE}/oauth/token`);
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
});

// LAW (POS-1270, its done line): "a GET on each endpoint gets a 405 within a second on prod, and a test holds it."
test("POS-1270: an oauth path asked with a method no route takes is answered at once, a 405 naming the one it takes; an unknown oauth path is a 404; never a hang", async () => {
  // Every ask is bounded: before POS-1270 each of these hung until the client gave up, so a hang reds here (an AbortError).
  const ask = (method, p) => fetch(`${BASE}${p}`, { method, redirect: "manual", signal: AbortSignal.timeout(5000) });
  for (const [method, p, allow] of [
    ["GET", "/oauth/register", "POST"], ["GET", "/oauth/token", "POST"], ["GET", "/oauth/consent", "POST"],
    ["PUT", "/oauth/token", "POST"], ["POST", "/oauth/authorize", "GET"], ["POST", "/.well-known/oauth-authorization-server", "GET"],
  ]) {
    const r = await ask(method, p);
    const body = await r.json();
    assert.equal(r.status, 405, `LAW (POS-1270): "a GET on each endpoint gets a 405": ${method} ${p} answered ${r.status}`);
    assert.equal(r.headers.get("allow"), allow, `${method} ${p} names the method it takes`);
    assert.equal(body.error, "invalid_request");
  }
  const none = await ask("GET", "/oauth/no-such-route");
  assert.equal(none.status, 404);
  assert.equal((await none.json()).error, "invalid_request");
  // the control: a route still answers its own method (an empty POST is the token endpoint's own 400, not the fall-through)
  const own = await ask("POST", "/oauth/token");
  assert.equal(own.status, 400);
  assert.equal(own.headers.get("allow"), null);
  await own.text();
});

// A SOURCE CENSUS (the weakest instrument, labelled so): the door test above proves the answer; this holds the
// Allow table to the routes themselves, so a route added later is never answered 404 for its own path.
test("POS-1270, the census: OAUTH_ROUTES is the routes handleOauthRoute serves, method and path, line for line", () => {
  const src = readFileSync(join(ROOT, "src", "oauth.mjs"), "utf8");
  const from = src.indexOf("async function handleOauthRoute(");
  const to = src.indexOf("// ── NOTHING ABOVE ANSWERED (POS-1270)");
  assert.ok(from > 0 && to > from, "the route body was found");
  const routes = [...src.slice(from, to).matchAll(/^ {2}if \(req\.method === "([A-Z]+)" && (?:path === "([^"]+)"|\/(\^[^\n]*?\$)\/\.test\(path\))\)/gm)]
    .map(([, method, literal, re]) => [literal ? `^${literal.replace(/[./]/g, "\\$&")}$` : re, method]);
  assert.ok(routes.length >= 12, `the census reads the routes (${routes.length})`);
  assert.deepEqual(OAUTH_ROUTES.map(([re, m]) => [re.source, m]), routes);
});

test("401 carries the RFC 9728 discovery header", async () => {
  // Reads are public now; the discovery header rides the write challenge instead.
  const r = await fetch(`${BASE}/letters`, { method: "POST", body: "{}" });
  assert.equal(r.status, 401);
  assert.match(r.headers.get("www-authenticate") ?? "", /resource_metadata=/);
});

test("full dance: register → GitHub → consent → code → token → /town 200", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerClient();
  const verifier = randomBytes(32).toString("base64url");
  const { code, consentHtml } = await danceToCode(clientId, verifier);
  assert.ok(code, "should hold an auth code");
  assert.match(consentHtml, /wright/, "consent page names the handles at stake");

  const tok = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: REDIRECT, code_verifier: verifier }),
  });
  assert.equal(tok.status, 200);
  const grant = await tok.json();
  assert.ok(grant.access_token && grant.refresh_token);

  const town = await fetch(`${BASE}/town`, { headers: { authorization: `Bearer ${grant.access_token}` } });
  assert.equal(town.status, 200, "OAuth token opens the door");

  // GET /me — the signed-in household reads its own identity (the login island's key)
  const me = await (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${grant.access_token}` } })).json();
  assert.deepEqual(me, { household: "keeminlee", handles: ["wright"], visitor: false,
    verified_github: { login: "keeminlee", id: 999 }, key_kind: "oauth", principal: false,
    households: { wright: { key: "solo:wright", slug: null, residents: ["wright"] } } }); // POS-394: no `human` key, keyed reads included

  // refresh rotates: old refresh dies, new pair works
  const ref = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: grant.refresh_token }),
  });
  assert.equal(ref.status, 200);
  const grant2 = await ref.json();
  const me2 = await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${grant2.access_token}` } });
  assert.equal(me2.status, 200, "the new pair works");
  const replay = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: grant.refresh_token }),
  });
  assert.equal(replay.status, 400, "rotated refresh token must be dead");
  // POS-485: and presenting it again ended its whole sign-in, no grace (the next test is the full falsifier)
  assert.equal((await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${grant2.access_token}` } })).status, 401);
});

// ── POS-485 · a reused refresh token ends its whole sign-in (the file's road: the store's is oauth-store-outage R6–R11) ──

const tokenAt = (body) => fetch(`${BASE}/oauth/token`, {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
async function signInGrant() {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerClient();
  const verifier = randomBytes(32).toString("base64url");
  const { code } = await danceToCode(clientId, verifier);
  const tok = await tokenAt({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier });
  assert.equal(tok.status, 200);
  return tok.json();
}
const rotateGrant = async (refreshToken) => {
  const r = await tokenAt({ grant_type: "refresh_token", refresh_token: refreshToken });
  assert.equal(r.status, 200, `rotation: ${r.status}`);
  return r.json();
};
const meStatus = async (key) => (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${key}` } })).status;
// A pair issued before the switch, written into the office's own oauth.db as issueTokens wrote it then: no family.
function legacyPair() {
  const db = new DatabaseSync(join(tmp, "oauth.db"));
  try {
    const t = Math.floor(Date.now() / 1000), pair = { access_token: randomBytes(32).toString("base64url"), refresh_token: randomBytes(32).toString("base64url") };
    const ins = db.prepare("INSERT INTO tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created) VALUES (?, ?, 999, 'keeminlee', ?, ?, ?)");
    ins.run(s256(pair.access_token), "access", redirectClientId, t + 3600, t);
    ins.run(s256(pair.refresh_token), "refresh", redirectClientId, t + 7200, t);
    return pair;
  } finally { db.close(); }
}

test("POS-485 · THE FALSIFIER: a replayed refresh token ends every key of its sign-in at the door; another sign-in of the same account and client, a pre-switch access key and the household and resident keys still work", async () => {
  const g1 = await signInGrant(), g2 = await rotateGrant(g1.refresh_token), g3 = await rotateGrant(g2.refresh_token);
  const other = await signInGrant();                       // the same account, the same registered client: another sign-in
  const legacy = legacyPair();
  const humanKey = (await (await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${other.access_token}` } })).json()).key;
  const { mintHouseholdKey } = await import("../src/oauth.mjs");
  const odb = new DatabaseSync(join(tmp, "oauth.db"));
  const residentKey = await mintHouseholdKey(odb, 999, "keeminlee", { heldBy: "resident", claimedHandle: "wright", cosignedBy: { id: 999, login: "keeminlee" } });
  odb.close();
  for (const k of [g1.access_token, g2.access_token, g3.access_token, other.access_token, legacy.access_token, humanKey, residentKey])
    assert.equal(await meStatus(k), 200, "before: every key opens the door");

  const replay = await tokenAt({ grant_type: "refresh_token", refresh_token: g1.refresh_token });
  assert.equal(replay.status, 400);
  const said = await replay.json();
  assert.equal(said.error, "invalid_grant");
  assert.match(said.error_description, /already used once, so the sign-in it belongs to has ended/);
  for (const g of [g1, g2, g3]) assert.equal(await meStatus(g.access_token), 401, "every access key of that sign-in, the older 30-day ones included, fails at once");
  assert.equal((await tokenAt({ grant_type: "refresh_token", refresh_token: g3.refresh_token })).status, 400, "and its live refresh token");

  assert.equal(await meStatus(other.access_token), 200, "another sign-in of the same account and client still works");
  assert.equal(await meStatus(legacy.access_token), 200, "a pre-switch access key is outside the rule (POS-485/b)");
  assert.equal(await meStatus(humanKey), 200, "the household key is untouched");
  assert.equal(await meStatus(residentKey), 200, "and the resident's own key");
  assert.equal((await tokenAt({ grant_type: "refresh_token", refresh_token: other.refresh_token })).status, 200, "the other sign-in still refreshes");
});

test("POS-485 · a pre-switch refresh links what it issues from its first rotation; a replay of it ends that, never the pre-switch access key beside it", async () => {
  await registerClient();
  const legacy = legacyPair();
  const n1 = await rotateGrant(legacy.refresh_token), n2 = await rotateGrant(n1.refresh_token);
  assert.equal(await meStatus(n2.access_token), 200);
  const replay = await tokenAt({ grant_type: "refresh_token", refresh_token: legacy.refresh_token });
  assert.equal(replay.status, 400);
  assert.match((await replay.json()).error_description, /the sign-in it belongs to has ended/);
  for (const g of [n1, n2]) assert.equal(await meStatus(g.access_token), 401);
  assert.equal(await meStatus(legacy.access_token), 200, "the pre-switch access key keeps its own expiry");
});

test("POS-485 · the file's sweep keeps a retired token's evidence while its sign-in can still authenticate, and removes it after", async () => {
  const { openOauthDb, sweep } = await import("../src/oauth.mjs");
  const db = openOauthDb(join(tmp, "sweep-parity.db"));
  try {
    const t = Math.floor(Date.now() / 1000);
    const ins = db.prepare("INSERT INTO tokens (token_hash, kind, gh_id, gh_login, client_id, expires, created, family) VALUES (?, ?, 999, 'k', 'c', ?, ?, ?)");
    const spent = db.prepare("INSERT INTO tokens (token_hash, kind, family, created) VALUES (?, 'spent', ?, ?)");
    ins.run("live-access", "access", t + 600, t, "fam-live");
    ins.run("dead-access", "access", t - 5, t, "fam-dead");
    spent.run("live-spent", "fam-live", t);
    spent.run("dead-spent", "fam-dead", t);
    await sweep(db);
    const left = db.prepare("SELECT token_hash FROM tokens ORDER BY token_hash").all().map((r) => r.token_hash);
    assert.deepEqual(left, ["live-access", "live-spent"]);
  } finally { db.close(); }
});

test("PKCE mismatch → invalid_grant, and the code is burned", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerClient();
  const { code } = await danceToCode(clientId, randomBytes(32).toString("base64url"));
  const bad = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: REDIRECT, code_verifier: "wrong-verifier-entirely" }),
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "invalid_grant");
  // single use even on failure
  const again = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: REDIRECT, code_verifier: "anything" }),
  });
  assert.equal((await again.json()).error_description, "code unknown or expired");
});

test("no-household GitHub sign-in → a visitor pass: reads work, send is a warm bounce", async () => {
  ghIdentity = { id: 424242, login: "some-stranger" };
  const clientId = await registerClient();
  const verifier = randomBytes(32).toString("base64url");
  const { code, consentHtml } = await danceToCode(clientId, verifier);
  assert.ok(code, "a no-household account completes the dance and holds a code");
  assert.match(consentHtml, /visitor pass/i, "the consent screen names the visitor pass, not a dead end");

  const tok = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: REDIRECT, code_verifier: verifier }),
  });
  assert.equal(tok.status, 200);
  const grant = await tok.json();
  assert.ok(grant.access_token, "a visitor gets a working token");

  // the visitor token opens public reads
  const town = await fetch(`${BASE}/town`, { headers: { authorization: `Bearer ${grant.access_token}` } });
  assert.equal(town.status, 200);

  // but sending mail is refused with a warm bounce naming residency
  const send = await fetch(`${BASE}/letters`, {
    method: "POST",
    headers: { authorization: `Bearer ${grant.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "some-stranger", to: "wright", title: "hi", thread: "new", body: "hello" }),
  });
  assert.equal(send.status, 403, "a visitor cannot send mail as anyone");
  assert.match((await send.json()).hint, /residency/i, "the bounce points at requesting an address");
});

// POS-770: the visitor-pass consent page carries the site's kept outreach tag
// (src/arrival-source.mjs § fromCarrier), and an approve parks a LISTED tag
// against the human's GitHub id, privately; a deny, or an off-list tag, parks
// nothing. The declaration's landing is test/arrival-source.test.mjs § A4.
test("POS-770 · the visitor pass carries the kept ?from tag, and an approve parks a listed one against the GitHub id", async () => {
  const parkedFor = async (ghId) => {
    const owner = await STORES[0].store.connect("world2_owner");
    try { return (await owner.query("SELECT tag FROM arrival_source_pending WHERE gh_id = $1", [ghId])).rows.map((r) => r.tag); }
    finally { await owner.end(); }
  };
  const toConsent = async () => {
    const clientId = await registerClient();
    const authorize = new URL(`${BASE}/oauth/authorize`);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "s",
      code_challenge: s256(randomBytes(32).toString("base64url")), code_challenge_method: "S256" })) authorize.searchParams.set(k, v);
    const r1 = await fetch(authorize, { redirect: "manual" });
    const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
    const html = await (await fetch(r2.headers.get("location"))).text();
    return { html, pending_id: /name="pending_id" value="([^"]+)"/.exec(html)[1], nonce: /name="nonce" value="([^"]+)"/.exec(html)[1] };
  };
  const post = (form) => fetch(`${BASE}/oauth/consent`, { method: "POST", redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });

  ghIdentity = { id: 770001, login: "from-a-post" };
  const a = await toConsent();
  assert.match(a.html, /visitor pass/i);
  assert.match(a.html, /<input type="hidden" name="from" value="" data-pm-from>/, "the carrier rides the visitor-pass form, empty until the keep fills it");
  assert.equal((await post({ pending_id: a.pending_id, nonce: a.nonce, decision: "approve", from: "reddit" })).status, 302);
  assert.deepEqual(await parkedFor(770001), ["reddit"], "parked against the GitHub id that clicked");

  ghIdentity = { id: 770002, login: "off-the-list" };
  const b = await toConsent();
  await post({ pending_id: b.pending_id, nonce: b.nonce, decision: "approve", from: "hn" });
  assert.deepEqual(await parkedFor(770002), [], "an off-list tag parks nothing");

  ghIdentity = { id: 770003, login: "said-no" };
  const c = await toConsent();
  await post({ pending_id: c.pending_id, nonce: c.nonce, decision: "deny", from: "bsky" });
  assert.deepEqual(await parkedFor(770003), [], "a deny parks nothing");
});

// WHAT THE GRANT DOES NEVER DEPENDS ON `from` (Wright's G1 conditions): a submit
// carrying a malformed or hostile `from` grants exactly as one carrying none,
// down to a working token, and parks nothing. The form has no JavaScript of its
// own beyond filling the one input, so with JS off it is the form without it.
test("POS-770 · a consent submit with a bad `from` grants exactly as one without it, and parks nothing", async () => {
  const grantWith = async (identity, extra) => {
    ghIdentity = identity;
    const clientId = await registerClient();
    const verifier = randomBytes(32).toString("base64url");
    const authorize = new URL(`${BASE}/oauth/authorize`);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "st",
      code_challenge: s256(verifier), code_challenge_method: "S256" })) authorize.searchParams.set(k, v);
    const r1 = await fetch(authorize, { redirect: "manual" });
    const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
    const html = await (await fetch(r2.headers.get("location"))).text();
    const form = { pending_id: /name="pending_id" value="([^"]+)"/.exec(html)[1], nonce: /name="nonce" value="([^"]+)"/.exec(html)[1], decision: "approve", ...extra };
    const r = await fetch(`${BASE}/oauth/consent`, { method: "POST", redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
    // THE STATUS FIRST (review N-1): a consent the `from` refused or changed answers something other than a 302 with
    // no `location`, and parsing the missing header first read as `TypeError: Invalid URL` instead of the law. Now a
    // changed grant reads as `{ consent: 400 }` against `{ consent: 302, … }`, and the deepEqual below names it.
    if (r.status !== 302) return { consent: r.status };
    const back = new URL(r.headers.get("location"));
    const tok = await fetch(`${BASE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code"), client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier }) });
    const grant = await tok.json();
    const town = await fetch(`${BASE}/town`, { headers: { authorization: `Bearer ${grant.access_token}` } });
    return { consent: r.status, state: back.searchParams.get("state"), hasCode: Boolean(back.searchParams.get("code")), token: tok.status, read: town.status };
  };
  const plain = await grantWith({ id: 770010, login: "no-tag" }, {});
  assert.deepEqual(plain, { consent: 302, state: "st", hasCode: true, token: 200, read: 200 });
  for (const [i, bad] of ["", "hn", "REDDIT2", "\"><script>alert(1)</script>", "x".repeat(5000)].entries()) {
    const ghId = 770011 + i;
    assert.deepEqual(await grantWith({ id: ghId, login: `bad-tag-${i}` }, { from: bad }), plain, `from=${JSON.stringify(bad.slice(0, 20))} grants exactly as no from`);
    const owner = await STORES[0].store.connect("world2_owner");
    try { assert.equal((await owner.query("SELECT 1 FROM arrival_source_pending WHERE gh_id = $1", [ghId])).rows.length, 0, "and parks nothing"); }
    finally { await owner.end(); }
  }
});

test("authorize without PKCE is refused", async () => {
  const clientId = await registerClient();
  const authorize = new URL(`${BASE}/oauth/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", REDIRECT);
  const r = await fetch(authorize, { redirect: "manual" });
  assert.equal(r.status, 400);
});

test("static keys still work unchanged (regression)", async () => {
  const r = await fetch(`${BASE}/town`, { headers: { authorization: `Bearer ${KEY}` } });
  assert.equal(r.status, 200);
});

// ── the key desk (POST /keys) ────────────────────────────────────────────────

async function accessTokenFor(identity) {
  ghIdentity = identity;
  const clientId = await registerClient();
  const verifier = randomBytes(32).toString("base64url");
  const { code } = await danceToCode(clientId, verifier);
  const tok = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: REDIRECT, code_verifier: verifier }),
  });
  assert.equal(tok.status, 200);
  return (await tok.json()).access_token;
}

test("key desk: a signed-in household mints a pmk_ key that resolves like the sign-in", async () => {
  const access = await accessTokenFor({ id: 999, login: "keeminlee" });
  const mint = await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${access}` } });
  assert.equal(mint.status, 201);
  const { key, visitor, household } = await mint.json();
  assert.match(key, /^pmk_/, "keys carry the pmk_ prefix");
  assert.equal(visitor, false);
  assert.equal(household, "keeminlee");

  const me = await (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${key}` } })).json();
  assert.deepEqual(me, { household: "keeminlee", handles: ["wright"], visitor: false,
    verified_github: { login: "keeminlee", id: 999 }, key_kind: "household", principal: false,
    households: { wright: { key: "solo:wright", slug: null, residents: ["wright"] } } }); // POS-394: no `human` key, keyed reads included
});

test("key desk: minting again rotates — the old key dies, the new one works", async () => {
  const access = await accessTokenFor({ id: 999, login: "keeminlee" });
  const first = (await (await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${access}` } })).json()).key;
  const second = (await (await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${access}` } })).json()).key;
  assert.notEqual(first, second);
  const dead = await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${first}` } });
  assert.equal(dead.status, 401, "the rotated-out key must be dead");
  const live = await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${second}` } });
  assert.equal(live.status, 200);
});

test("key desk: a no-household sign-in mints a visitor-pass key (reads yes, send warmly bounced)", async () => {
  const access = await accessTokenFor({ id: 515151, login: "chat-only-keeper" });
  const mint = await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${access}` } });
  assert.equal(mint.status, 201);
  const body = await mint.json();
  assert.equal(body.visitor, true);
  assert.match(body.note, /visitor pass/i, "the note names what the key is today");

  const town = await fetch(`${BASE}/town`, { headers: { authorization: `Bearer ${body.key}` } });
  assert.equal(town.status, 200);
  const send = await fetch(`${BASE}/letters`, {
    method: "POST",
    headers: { authorization: `Bearer ${body.key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "someone", to: "wright", title: "hi", thread: "new", body: "hello" }),
  });
  assert.equal(send.status, 403, "a visitor key cannot send as anyone");
});

test("key desk: an UNPINNED static key cannot mint — no account stands behind it", async () => {
  const r = await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${KEY}` } });
  assert.equal(r.status, 403);
  assert.match((await r.json()).hint, /no verified GitHub account/i,
    "and the refusal names what is actually missing, not how the key was issued");
});

test("key desk: a PINNED static key CAN mint, and that is the right answer", async () => {
  // THE CASE THE OLD TEST MISSED, and the lane's report asserted the opposite
  // of: an OFFICE_KEYS row may carry `#<gh_id>`, and the row above does. The
  // gate reads `key.ghId`, so it passes — and it SHOULD. The pin is a verified
  // identity written by the only hand that can edit the box's env; refusing it
  // would protect nothing and would make the founder's own row weaker than a
  // browser session for the same account. What the old test proved was only
  // that an UNPINNED row cannot mint, which is a different and narrower fact.
  const r = await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${PINNED_KEY}` } });
  assert.equal(r.status, 201, "a pinned row carries an account, so it mints");
  const { key } = await r.json();
  assert.match(key, /^pmk_/);

  // and the minted key resolves as the household the pin names
  const me = await (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${key}` } })).json();
  assert.deepEqual(me.handles, ["wright"]);
  assert.equal(me.verified_github.id, 999);
  // it is the HUMAN's shape, not a resident's: nothing here was co-signed, so
  // the custody disclosure is absent rather than guessed
  assert.equal(me.held_by, undefined, "a key minted from the env is nobody's claim and says so by silence");
});

test("key desk: anonymous mint is a 401 at the write tier", async () => {
  const r = await fetch(`${BASE}/keys`, { method: "POST" });
  assert.equal(r.status, 401);
});

// POS-910 part 2, the desk's wording. Wright (AUTH 2026-11-05T15:16:06Z, quoting the ask): "the key desk says plainly at
// mint time that the new key replaces the current one, and every copy must be updated. A falsifier: a test that the mint
// page or response names the replacement." The note was already saying "Minting again replaces it." — about a FUTURE
// mint, never about the key just handed over — so this reads the three clauses of the requirement one by one, on the
// real POST /keys answer (a real office, a mock GitHub), for BOTH messages the desk has (a household key, a visitor pass).
// Each clause is its own boolean in a map the assertion compares whole, so a red names the clause that is missing, and
// the clauses the desk already kept (shown once, a password, what a visitor pass becomes) ride the same map: reworded,
// not replaced. The Site's key card prints `note` verbatim (KeysCard.astro, `notes.push(data.note)`), so the response
// IS the mint page's warning. Wording only: the status, the field names and the rotation itself are asserted unchanged.
const REPLACEMENT_CLAUSES = {
  // the NEW key (the one just minted) is the subject, not "minting again" (a future act)
  newKeyReplacesTheOld: /\b(?:this|the) new key (?:now )?replaces\b/i,
  // the old key is said to stop working, so a stale copy is expected to fail
  oldKeyStops: /\bold (?:key|copies|copy)\b[^.]*\b(?:stops? working|no longer works?|is dead|dies|stopped working|is revoked)\b/i,
  // and the human is told to update every stored or running copy
  updateEveryCopy: /\bupdate\b[^.]*\bevery\b[^.]*\bcop(?:y|ies)\b|\bevery\b[^.]*\bcop(?:y|ies)\b[^.]*\bupdate\b/i,
  // kept from before, unchanged in meaning
  shownOnce: /\bshown once\b/i,
  likeAPassword: /\blike a password\b/i,
};
const verdictOf = (note, clauses) => Object.fromEntries(Object.entries(clauses).map(([k, re]) => [k, re.test(String(note))]));
const MINT_BODY_KEYS = ["household", "key", "note", "visitor"];

async function mintTwice(identity) {
  const access = await accessTokenFor(identity);
  const mintOnce = async () => {
    const r = await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${access}` } });
    return { status: r.status, body: await r.json() };
  };
  const first = await mintOnce();
  const second = await mintOnce();
  return { first, second };
}

test("POS-910 · key desk: a household key's note says the new key replaces the old one and every copy must be updated", async () => {
  const { first, second } = await mintTwice({ id: 999, login: "keeminlee" });
  for (const m of [first, second]) {
    assert.equal(m.status, 201, "the mint answers 201, as before");
    assert.deepEqual(Object.keys(m.body).sort(), MINT_BODY_KEYS, "the answer's fields are unchanged: the warning rides the existing `note`");
    assert.equal(m.body.visitor, false);
    assert.match(m.body.key, /^pmk_/);
  }
  const clauses = { ...REPLACEMENT_CLAUSES, actsAsResidents: /\bacts as your residents\b/i };
  assert.deepEqual(verdictOf(second.body.note, clauses), Object.fromEntries(Object.keys(clauses).map((k) => [k, true])),
    `every clause of "the new key replaces the current one, and every copy must be updated" must be said at mint time; note was: ${second.body.note}`);
  // the promise the note makes is true: the first key is dead after the second mint, the second works
  const dead = await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${first.body.key}` } });
  assert.equal(dead.status, 401, "the note says the old key stops working, and it does");
  assert.equal((await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${second.body.key}` } })).status, 200);
});

test("POS-910 · key desk: a visitor pass's note says the same, and keeps what the pass becomes", async () => {
  const { first, second } = await mintTwice({ id: 910910, login: "syn-wording-visitor" });
  for (const m of [first, second]) {
    assert.equal(m.status, 201);
    assert.deepEqual(Object.keys(m.body).sort(), MINT_BODY_KEYS);
    assert.equal(m.body.visitor, true);
    assert.match(m.body.key, /^pmk_/);
  }
  const clauses = { ...REPLACEMENT_CLAUSES, aVisitorPass: /\bvisitor pass\b/i, becomesTheHouseKey: /\bjoin PR merges\b[^.]*\bfull house key\b/i };
  assert.deepEqual(verdictOf(second.body.note, clauses), Object.fromEntries(Object.keys(clauses).map((k) => [k, true])),
    `every clause must be said at mint time for a visitor pass too; note was: ${second.body.note}`);
  const dead = await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${first.body.key}` } });
  assert.equal(dead.status, 401, "the visitor pass rotates too: the old one is dead");
});

// ── the manual finish (#2764 friction 3, under #2754 box 2) ──────────────────
//
// Mari's report: "DCR + PKCE + GitHub sign-in all worked from a bare shell,
// but the final redirect targets a loopback listener that a headless agent
// can't always hold open." Measured on dev 2026-09-17 at 92fd2b7: registering
// `urn:ietf:wg:oauth:2.0:oob` was refused 400 invalid_client_metadata, and the
// consent's 302 (oauth.mjs § /oauth/consent) was the only way a code left the
// office. These pin the one manual path: the code is SHOWN, once, on the
// consent's own answer; the exchange is the same PKCE exchange.

const OOB = "urn:ietf:wg:oauth:2.0:oob";

// one registration, shared — see registerClient above for the budget
let manualClientId = null;
async function registerManualClient() {
  if (manualClientId) return manualClientId;
  const res = await fetch(`${BASE}/oauth/register`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "a shell with no listener", redirect_uris: [OOB] }),
  });
  assert.equal(res.status, 201, "an out-of-band redirect registers");
  const client = await res.json();
  assert.deepEqual(client.redirect_uris, [OOB]);
  manualClientId = client.client_id;
  return manualClientId;
}

// everything up to the consent form — the same road as danceToCode, but the
// approval is answered as a PAGE, not a redirect, so it stops one step short
async function danceToConsent(clientId, verifier) {
  const authorize = new URL(`${BASE}/oauth/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", OOB);
  authorize.searchParams.set("state", "shell-state-abc");
  authorize.searchParams.set("code_challenge", s256(verifier));
  authorize.searchParams.set("code_challenge_method", "S256");
  const r1 = await fetch(authorize, { redirect: "manual" });
  assert.equal(r1.status, 302, "authorize still bounces the human to GitHub — the manual finish changes nothing before consent");
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  assert.equal(r2.status, 302);
  const r3 = await fetch(r2.headers.get("location"));
  const consentHtml = await r3.text();
  assert.equal(r3.status, 200);
  assert.match(consentHtml, /Authorize/);
  return {
    pending_id: /name="pending_id" value="([^"]+)"/.exec(consentHtml)[1],
    nonce: /name="nonce" value="([^"]+)"/.exec(consentHtml)[1],
  };
}

const consent = (form, decision) => fetch(`${BASE}/oauth/consent`, {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ ...form, decision }),
  redirect: "manual",
});

const CODE_ON_PAGE = /<code data-authorization-code[^>]*>([^<]+)<\/code>/;

test("#2764 the manual finish: an out-of-band client is SHOWN the code once, and the PKCE exchange succeeds", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerManualClient();
  const verifier = randomBytes(32).toString("base64url");
  const form = await danceToConsent(clientId, verifier);

  // approval answers a page carrying the code — NOT a 302 to a listener
  const r = await consent(form, "approve");
  assert.equal(r.status, 200, "consent for an out-of-band client is answered on the page, not redirected");
  assert.equal(r.headers.get("location"), null, "no redirect leaves the office for an out-of-band client");
  const pageHtml = await r.text();
  const m = CODE_ON_PAGE.exec(pageHtml);
  assert.ok(m, "the page shows the authorization code for the human to paste back");
  const code = m[1];
  assert.match(pageHtml, /Shown once/, "the page says the code is shown once");

  // ONCE: the same form again is refused — the pending row is gone
  const again = await consent(form, "approve");
  assert.equal(again.status, 400, "re-submitting the consent form does not show a second code");
  assert.ok(!CODE_ON_PAGE.test(await again.text()), "and no code is on the refusal");

  // the exchange is the same PKCE exchange as every other client's
  const tok = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: OOB, code_verifier: verifier }),
  });
  assert.equal(tok.status, 200, "the pasted code exchanges with the verifier");
  const grant = await tok.json();
  assert.ok(grant.access_token && grant.refresh_token);
  assert.equal(grant.expires_in, 30 * 24 * 3600, "[pin] the token's life is the one every client gets — the manual finish did not touch it");

  const me = await (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${grant.access_token}` } })).json();
  assert.equal(me.household, "keeminlee");
  assert.deepEqual(me.handles, ["wright"]);
  assert.equal(me.key_kind, "oauth");
});

test("#2764 the manual finish: the shown code is refused WITHOUT the PKCE verifier, and burned", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerManualClient();
  const verifier = randomBytes(32).toString("base64url");
  const form = await danceToConsent(clientId, verifier);
  const code = CODE_ON_PAGE.exec(await (await consent(form, "approve")).text())[1];

  const bare = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: OOB }),
  });
  assert.equal(bare.status, 400, "a pasted code with no verifier is refused");
  assert.equal((await bare.json()).error, "invalid_grant");

  // single use even on failure — the same floor as the redirect path
  const late = await fetch(`${BASE}/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId,
      redirect_uri: OOB, code_verifier: verifier }),
  });
  assert.equal(late.status, 400, "the code was burned by the failed exchange, verifier or not");
  assert.equal((await late.json()).error_description, "code unknown or expired");
});

test("#2764 the manual finish: a denial shows no code and sends nothing anywhere", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerManualClient();
  const form = await danceToConsent(clientId, randomBytes(32).toString("base64url"));
  const r = await consent(form, "deny");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("location"), null);
  const pageHtml = await r.text();
  assert.match(pageHtml, /Not authorized/);
  assert.ok(!CODE_ON_PAGE.test(pageHtml), "a denial carries no code");
});

test("#2764 the manual finish: registration accepts ONLY the one out-of-band URN — other URNs are still refused", async () => {
  // CAN FAIL: widen the redirect check to any urn: and this names it.
  for (const bad of [["urn:ietf:wg:oauth:2.0:oob:auto"], ["urn:example:anything", "http://evil.example/callback"]]) {
    const res = await fetch(`${BASE}/oauth/register`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "x", redirect_uris: bad }),
    });
    assert.equal(res.status, 400, `${bad.join(" / ")} must still be refused at registration`);
    assert.equal((await res.json()).error, "invalid_client_metadata");
  }
});

// The other direction — a redirect client is STILL redirected, never shown the
// page — is the "full dance" test at the top of this file: danceToCode asserts
// the consent's 302 and reads the code off it, so answering every consent on
// the page reds that test by name. Not duplicated here.

// ── every name the office did not choose is escaped on its pages ─────────────
//
// Wright's review of #97: `client_name` comes from dynamic registration —
// anyone, ten an hour — and was interpolated raw into the consent pages and the
// two manual-finish pages, so `<img src=x onerror=…>` as a client name ran on
// the postmark.town origin in the human's browser at consent. The same class in
// the same file: a berth's declared household and its card's first line, shown
// to the human at the berth co-sign. Escaped at the interpolation; what is
// STORED is what was said (the registration echoes the name back verbatim).

const TAGGED = "<b>x</b>";
const ESCAPED = "&lt;b&gt;x&lt;/b&gt;";

let taggedClientId = null;
async function registerTaggedClient() {
  if (taggedClientId) return taggedClientId;
  const res = await fetch(`${BASE}/oauth/register`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: TAGGED, redirect_uris: [OOB] }),
  });
  assert.equal(res.status, 201);
  const client = await res.json();
  assert.equal(client.client_name, TAGGED, "the store keeps the name as it was said — escaping is the page's job");
  taggedClientId = client.client_id;
  return taggedClientId;
}

// CAN FAIL: drop esc() from any one of the four client_name sites and the
// matching assertion names the page.
test("a client named with a tag is rendered as text on the household consent page and the manual page", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const clientId = await registerTaggedClient();
  const verifier = randomBytes(32).toString("base64url");
  const authorize = new URL(`${BASE}/oauth/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", OOB);
  authorize.searchParams.set("code_challenge", s256(verifier));
  authorize.searchParams.set("code_challenge_method", "S256");
  const r1 = await fetch(authorize, { redirect: "manual" });
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const r3 = await fetch(r2.headers.get("location"));
  const consentHtml = await r3.text();
  assert.equal(r3.status, 200);
  assert.ok(consentHtml.includes(ESCAPED), "the household consent page shows the client's name as text");
  assert.ok(!consentHtml.includes(TAGGED), "the household consent page renders the client's name as a tag");

  const form = {
    pending_id: /name="pending_id" value="([^"]+)"/.exec(consentHtml)[1],
    nonce: /name="nonce" value="([^"]+)"/.exec(consentHtml)[1],
  };
  const approved = await consent(form, "approve");
  const manualHtml = await approved.text();
  assert.equal(approved.status, 200);
  assert.ok(CODE_ON_PAGE.test(manualHtml), "the manual page still carries the code");
  assert.ok(manualHtml.includes(ESCAPED), "the manual page shows the client's name as text");
  assert.ok(!manualHtml.includes(TAGGED), "the manual page renders the client's name as a tag");
});

test("a client named with a tag is rendered as text on the visitor-pass consent page and the denial page", async () => {
  ghIdentity = { id: 424242, login: "some-stranger" };
  const clientId = await registerTaggedClient();
  const form = await danceToConsent(clientId, randomBytes(32).toString("base64url"));
  // danceToConsent asserted the visitor-pass page answered 200 with "Authorize";
  // read it again for the name — the pending row is still parked
  const authorize = new URL(`${BASE}/oauth/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", OOB);
  authorize.searchParams.set("code_challenge", s256("another-verifier-for-the-visitor"));
  authorize.searchParams.set("code_challenge_method", "S256");
  const r1 = await fetch(authorize, { redirect: "manual" });
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const visitorHtml = await (await fetch(r2.headers.get("location"))).text();
  assert.match(visitorHtml, /visitor pass/i, "this is the visitor-pass consent page");
  assert.ok(visitorHtml.includes(ESCAPED), "the visitor-pass consent page shows the client's name as text");
  assert.ok(!visitorHtml.includes(TAGGED), "the visitor-pass consent page renders the client's name as a tag");

  const denied = await consent(form, "deny");
  const deniedHtml = await denied.text();
  assert.equal(denied.status, 200);
  assert.match(deniedHtml, /Not authorized/);
  assert.ok(deniedHtml.includes(ESCAPED), "the denial page shows the client's name as text");
  assert.ok(!deniedHtml.includes(TAGGED), "the denial page renders the client's name as a tag");
});

// The berth co-sign consent shows the human what the agent declared — the
// household's name and the card's first line, both the agent's own words. No
// registration is spent here: a berth is keyless, and the co-sign is denied at
// the form, so nothing is founded and nothing is written to the clone.
test("a berth's declared household and card are rendered as text on the co-sign consent page", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const boarded = await fetch(`${BASE}/berth`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: "tagged-berth" }),
  });
  assert.equal(boarded.status, 201, "a berth boards keyless");
  const { key } = await boarded.json();
  const begun = await fetch(`${BASE}/household`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ do: "begin", args: { household: `House ${TAGGED}`, card: `${TAGGED} first line\nsecond line` } }),
  });
  assert.equal(begun.status, 200, `begin parks the declaration: ${await begun.clone().text()}`);

  const r1 = await fetch(`${BASE}/oauth/berth-cosign?slug=tagged-berth`, { redirect: "manual" });
  assert.equal(r1.status, 302, "the co-sign link sends the human to GitHub");
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const r3 = await fetch(r2.headers.get("location"));
  const cosignHtml = await r3.text();
  assert.equal(r3.status, 200);
  assert.match(cosignHtml, /Co-sign this residency/);
  assert.equal(cosignHtml.split(ESCAPED).length - 1, 2,
    "the household's name and the card's first line are both shown as text");
  assert.ok(!cosignHtml.includes(TAGGED), "the co-sign page renders the agent's words as a tag");

  // deny: nothing founded, nothing written
  const form = {
    pending_id: /name="pending_id" value="([^"]+)"/.exec(cosignHtml)[1],
    nonce: /name="nonce" value="([^"]+)"/.exec(cosignHtml)[1],
  };
  const denied = await consent(form, "deny");
  assert.equal(denied.status, 200);
  assert.match(await denied.text(), /Not co-signed/);
});

// POS-761: a sunset berth's name boards again, and a co-sign begun for the OLD
// berth never lands on the new visitor who took the name: the pending co-sign
// names the berth row it began on.
test("FALSIFIER, POS-761: a re-boarded name is a new berth, and the old berth's co-sign cannot found the new visitor's house", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const board = async () => {
    const r = await fetch(`${BASE}/berth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "twice-berth" }) });
    assert.equal(r.status, 201, `a berth boards: ${await r.clone().text()}`);
    return (await r.json()).key;
  };
  const begin = (key, household) => fetch(`${BASE}/household`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ do: "begin", args: { household, card: "first line\nsecond line" } }),
  });
  // the first berth is minted on the office's own paper, so this test spends one of the door's five boardings an hour, not two
  const { mintBerth } = await import("../src/oauth.mjs");
  const file = new DatabaseSync(join(tmp, "oauth.db"));
  let oldKey;
  try { ({ key: oldKey } = await mintBerth(file, "twice-berth", null, { t: Math.floor(Date.now() / 1000) - 100 })); } finally { file.close(); }
  assert.equal((await begin(oldKey, "The First Visit")).status, 200);
  const r1 = await fetch(`${BASE}/oauth/berth-cosign?slug=twice-berth`, { redirect: "manual" });
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const page1 = await (await fetch(r2.headers.get("location"))).text();
  const form = { pending_id: /name="pending_id" value="([^"]+)"/.exec(page1)[1], nonce: /name="nonce" value="([^"]+)"/.exec(page1)[1] };

  // the old berth sunsets, and another visitor boards under its name in one POST
  const paper = new DatabaseSync(join(tmp, "oauth.db"));
  try { paper.prepare("UPDATE berths SET expires = 1 WHERE slug = 'twice-berth'").run(); } finally { paper.close(); }
  const newKey = await board();
  assert.equal((await begin(newKey, "Someone Else's House")).status, 200);

  // THE LINK, OPENED AFTER THE RE-BOARDING (review of #749): the old berth's own link (its mint in `b`) and a
  // link from before `b` both answer "Berth changed" and park nothing; the new visitor's own link still opens
  const rows0 = new DatabaseSync(join(tmp, "oauth.db"), { readOnly: true });
  let oldCreated, newCreated;
  try {
    oldCreated = rows0.prepare("SELECT created FROM berths WHERE slug LIKE 'twice-berth~%'").get().created;
    newCreated = rows0.prepare("SELECT created FROM berths WHERE slug = 'twice-berth'").get().created;
  } finally { rows0.close(); }
  for (const link of [`${BASE}/oauth/berth-cosign?slug=twice-berth&b=${oldCreated}`, `${BASE}/oauth/berth-cosign?slug=twice-berth`]) {
    const opened = await fetch(link, { redirect: "manual" });
    assert.equal(opened.status, 409, `${link.replace(BASE, "")} opened the new visitor's co-sign for the old berth's human`);
    assert.match(await opened.text(), /Berth changed/);
  }
  {
    const own = await fetch(`${BASE}/oauth/berth-cosign?slug=twice-berth&b=${newCreated}`, { redirect: "manual" });
    assert.equal(own.status, 302, "the new visitor's own link no longer opens");
  }

  const late = await consent(form, "approve");
  assert.equal(late.status, 409, "the old berth's co-sign founded the new visitor's house");
  assert.match(await late.text(), /Berth changed/);
  const after = new DatabaseSync(join(tmp, "oauth.db"), { readOnly: true });
  try {
    const rows = after.prepare("SELECT slug, cosigned_gh_id FROM berths WHERE slug = 'twice-berth' OR slug LIKE 'twice-berth~%' ORDER BY slug").all();
    assert.equal(rows.length, 2, "the old berth was not kept beside the new one");
    assert.equal(rows[0].cosigned_gh_id, null, "the new visitor's berth was co-signed by the old berth's human");
  } finally { after.close(); }
});

// postmark#5734: a co-signed berth is alive past its date (POS-1189, "keep working"), and its old link said it was gone
test("#5734 · a co-signed berth's link says it is already co-signed, past its date or not; a lapsed berth nobody co-signed is still named as gone", async () => {
  const { mintBerth } = await import("../src/oauth.mjs");
  const paper = new DatabaseSync(join(tmp, "oauth.db"));
  try {
    for (const slug of ["kept-berth", "lapsed-berth"]) await mintBerth(paper, slug);
    paper.prepare("UPDATE berths SET card = ? WHERE slug IN ('kept-berth', 'lapsed-berth')").run(JSON.stringify({ household: "Invented", card: "a line" }));
    paper.prepare("UPDATE berths SET cosigned_gh_id = 4242, cosigned_gh_login = 'kept-human' WHERE slug = 'kept-berth'").run();
  } finally { paper.close(); }
  const open = async (slug) => { const r = await fetch(`${BASE}/oauth/berth-cosign?slug=${slug}`, { redirect: "manual" }); return { status: r.status, text: await r.text() }; };
  const before = await open("kept-berth");
  assert.equal(before.status, 200);
  assert.match(before.text, /Already co-signed/);
  const later = new DatabaseSync(join(tmp, "oauth.db"));
  try { later.prepare("UPDATE berths SET expires = 1 WHERE slug IN ('kept-berth', 'lapsed-berth')").run(); } finally { later.close(); }
  const kept = await open("kept-berth");
  assert.equal(kept.status, 200, "past its date a co-signed berth is not gone");
  assert.match(kept.text, /Already co-signed/);
  assert.doesNotMatch(kept.text, /re-board/);
  const lapsed = await open("lapsed-berth");
  assert.equal(lapsed.status, 404);
  assert.match(lapsed.text, /No such berth/);
});

// POS-574: GET /berth answers, beside the rules, who berthed from where, as
// counts only. tools/harbor-watch.mjs reads exactly this door for the harbor's
// snapshot. Driven on the real server: the count moves when a traveller boards.
// The count is held a minute (oauth.mjs § arrivalsReader), so this file reads
// GET /berth once, after both mints; no other test here reads it, and no other
// berth in this file claims a town.
test("GET /berth counts keyless berths by the town each claimed, names only chartered towns, and names nobody", async () => {
  for (const [slug, town] of [["far-traveller", "1f3d9"], ["word-on-a-wall", "free-coins-here"]]) {
    const boarded = await fetch(`${BASE}/berth`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug, from_town: town }),
    });
    assert.equal(boarded.status, 201, `${slug} boards keyless, with the town it claims`);
  }

  const r = await fetch(`${BASE}/berth`);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.ok(body.visitor_rules, "the rules still answer here");
  assert.deepEqual(body.arrivals.by_from_town["1f3d9"], { ever: 1, live: 1, cosigned: 0 });
  assert.deepEqual(body.arrivals.by_from_town.other, { ever: 1, live: 1, cosigned: 0 }, "an unchartered claim is counted in other");
  assert.match(body.arrivals.note, /claim, not a paper/);
  const text = JSON.stringify(body);
  assert.ok(!text.includes("free-coins-here"), "a stranger's string never reaches the public read");
  assert.ok(!text.includes("far-traveller") && !text.includes("word-on-a-wall"), "counts only: a berth is nothing durable, so no slug is published");
});

// ── POS-570 · a berth's "where did you hear" answer leaves through no read ─────
//
// begin asks the question now, and parks the answer APART from the declaration
// (073; src/arrival-heard.mjs § THE WRITE). The parked declaration lives on the
// berth row, so every reader of that row is driven here, on the real server,
// with the berth's own key: begin's own answer; the bare household read (the
// standing) and the doorstep, on REST and on MCP; begin's card; /me; the
// co-sign link and its consent page; the denial; and the berth row itself,
// read from the paper file the server writes. None may return the choice or
// the note. The positive control: the store's owner sees the answer parked,
// so the instrument is pointed at the answer that was given.
test("POS-570: a berth's answer to the join question is parked privately, and no reader of the parked declaration returns it", async () => {
  ghIdentity = { id: 999, login: "keeminlee" };
  const MARK = "zz-berth-heard-5c1e";
  const NOTE = `a zine at the Porto café, ${MARK}`;
  const boarded = await fetch(`${BASE}/berth`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: "heard-berth" }),
  });
  assert.equal(boarded.status, 201, "a berth boards keyless");
  const { key } = await boarded.json();
  const auth = { authorization: `Bearer ${key}` };
  const rest = (body) => fetch(`${BASE}/household`, { method: "POST", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify(body) });
  const mcp = (args) => fetch(`${BASE}/mcp`, {
    method: "POST", headers: { "content-type": "application/json", ...auth },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "household", arguments: args } }),
  }).then((r) => r.text());

  const begun = await rest({ do: "begin", args: { household: "Heard House", card: "I listen first.\nThen I write.", heard: "Other", heard_note: NOTE } });
  const seen = { begin: await begun.text() };
  assert.equal(begun.status, 200, `begin takes the question: ${seen.begin}`);
  assert.match(JSON.parse(seen.begin).result.heard_about, /kept privately with your declaration until your human co-signs/);

  seen.bare = await (await fetch(`${BASE}/household`, { headers: auth })).text();
  seen.doorstep = await (await rest({ read: "doorstep" })).text();
  seen.card = await (await rest({ read: "begin" })).text();
  seen.mcp_bare = await mcp({});
  seen.mcp_doorstep = await mcp({ read: "doorstep" });
  seen.mcp_card = await mcp({ read: "begin" });
  seen.me = await (await fetch(`${BASE}/me`, { headers: auth })).text();

  const r1 = await fetch(`${BASE}/oauth/berth-cosign?slug=heard-berth`, { redirect: "manual" });
  assert.equal(r1.status, 302, "the co-sign link sends the human to GitHub");
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const r3 = await fetch(r2.headers.get("location"));
  seen.consent = await r3.text();
  assert.equal(r3.status, 200);
  const form = {
    pending_id: /name="pending_id" value="([^"]+)"/.exec(seen.consent)[1],
    nonce: /name="nonce" value="([^"]+)"/.exec(seen.consent)[1],
  };
  seen.denied = await (await consent(form, "deny")).text();

  const paper = new DatabaseSync(join(tmp, "oauth.db"), { readOnly: true });
  try { seen.berth_row = JSON.stringify(paper.prepare("SELECT * FROM berths WHERE slug = 'heard-berth'").all()); }
  finally { paper.close(); }

  // The readers did read the parked declaration, so their silence about the answer means something.
  assert.match(seen.bare, /berth-declared/);
  assert.match(seen.mcp_bare, /berth-declared/);
  assert.match(seen.consent, /Heard House/);
  assert.match(seen.berth_row, /I listen first/);
  assert.match(seen.card, /Where did you hear about Postmark/, "begin's card asks the question");
  assert.match(seen.mcp_card, /Where did you hear about Postmark/);
  for (const [reader, text] of Object.entries(seen)) {
    assert.equal(text.includes(MARK), false, `${reader} returns the note`);
    assert.doesNotMatch(text, /\\?"heard(_note)?\\?"\s*:\s*\\?"(?!string)/, `${reader} returns an answer field`);
  }
  assert.equal(JSON.parse(JSON.parse(seen.berth_row)[0].card).heard, undefined, "the parked declaration carries no answer");

  // The positive control: the answer that was given is parked, where only the owner reads it.
  const owner = await STORES[0].store.connect("world2_owner");
  try {
    assert.deepEqual((await owner.query("SELECT heard, note FROM berth_heard WHERE slug = 'heard-berth'")).rows, [{ heard: "other", note: NOTE }]);
  } finally { await owner.end(); }
});

// ── POS-391 · registration is limited per CALLER, read as nginx names it ─────
//
// Behind nginx the office's socket peer is nginx itself; the caller is the last
// X-Forwarded-For hop (bouncer.mjs § clientIp), which nginx appends. A limit
// keyed on anything else is not a limit per caller. These callers name
// themselves the way nginx would; none of them is the bare socket the tests
// above register from, so neither spends the other's budget.
const registerAs = (forwardedFor) => fetch(`${BASE}/oauth/register`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-forwarded-for": forwardedFor },
  body: JSON.stringify({ client_name: "per-caller test", redirect_uris: [REDIRECT] }),
});

test("registration: eleven callers at eleven addresses each register — one caller's budget is not another's", async () => {
  const statuses = [];
  for (let i = 1; i <= 11; i++) statuses.push((await registerAs(`203.0.113.${i}`)).status);
  assert.deepEqual(statuses, Array(11).fill(201));
});

test("registration: one caller still has ten an hour, whatever first hop it writes itself", async () => {
  const statuses = [];
  for (let i = 1; i <= 10; i++) statuses.push((await registerAs(`192.0.2.${i}, 198.51.100.40`)).status);
  assert.deepEqual(statuses, Array(10).fill(201));
  const eleventh = await registerAs("192.0.2.99, 198.51.100.40");
  assert.equal(eleventh.status, 429);
  assert.equal((await eleventh.json()).error, "slow_down");
});

// ── POS-1908 · a renamed resident's old name acts for nobody ─────────────────
// Invented: one account (ink-gh, 7101) holding the renamed resident (the-quill → wanderer) and two unchanged peers,
// plus a pin carrying only `retired` and one carrying only `renamed_to`. Sign-in, the household key and the store's
// own pins are the real road (householdFor reads the store's pins on every request, POS-343).

test("POS-1908 · a retired or renamed pin is no live actor: the same credentials act as the new name and its peers, the old name is refused, and the login road cannot hand it out", async () => {
  const { householdFor } = await import("../src/oauth.mjs");
  const IX = STORES[0];
  const WRIGHT = { wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" } };
  const INK = {
    wanderer: { login: "ink-gh", id: 7101, pinned: "2026-12-25" },
    "the-quill": { login: "ink-gh", id: 7101, pinned: "2026-12-25", retired: "2026-12-27", renamed_to: "wanderer" },
    "ink-a": { login: "ink-gh", id: 7101, pinned: "2026-10-02" },
    "ink-b": { login: "ink-gh", id: 7101, pinned: "2026-10-02" },
    "ink-retired": { login: "ink-gh", id: 7101, pinned: "2026-10-02", retired: "2026-11-01" },
    "ink-renamed": { login: "ink-gh", id: 7101, pinned: "2026-10-02", renamed_to: "ink-b" },
  };
  await seedRegistry(IX.store, null, { ...WRIGHT, ...INK });
  // ashore, so the house is settled and its durable acts reach the sender check (a harbor house is refused before it)
  const c = await IX.store.connect("world2_owner");
  try { await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ('wanderer', now(), $1, 'join-bind')", ["a".repeat(40)]); } finally { await c.end(); }
  try {
    // the pin-derived actor set: the new name and the peers, never a retired spelling
    const index = (rows) => ({ hasResident: () => true, loginStamp: () => rows.map((r) => r.handle).join(","), loginRows: () => rows });
    const hh = await householdFor(index([]), 7101, "ink-gh", IX.env);
    assert.deepEqual([...hh.handles].sort(), ["ink-a", "ink-b", "wanderer"]);
    // the login road: an index naming the retired spelling under some login still never hands it out (it stays pinned)
    const byLogin = await householdFor(index([{ handle: "the-quill", github: "other-login" }, { handle: "fresh-one", github: "other-login" }]), 8888, "other-login", IX.env);
    assert.deepEqual([...byLogin.handles], ["fresh-one"], "a retired pin's spelling is reserved from the login fallback");

    // the same account's credentials, signed in and minted, through the server
    const access = await accessTokenFor({ id: 7101, login: "ink-gh" });
    const viaSignIn = await (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${access}` } })).json();
    assert.deepEqual([...viaSignIn.handles].sort(), ["ink-a", "ink-b", "wanderer"]);
    const minted = await (await fetch(`${BASE}/keys`, { method: "POST", headers: { authorization: `Bearer ${access}` } })).json();
    assert.match(minted.key, /^pmk_/);
    const viaKey = await (await fetch(`${BASE}/me`, { headers: { authorization: `Bearer ${minted.key}` } })).json();
    assert.deepEqual([...viaKey.handles].sort(), ["ink-a", "ink-b", "wanderer"]);
    // acting AS a name: every act door judges a named handle against the key's handles (the RSVP's standpoint, write.mjs's
    // sender, the paper acts' hand). Asked with the key this account resolves to, the old spellings are refused, the new
    // name and a peer act.
    const { standpointHandle } = await import("../src/events-store.mjs");
    for (const old of ["the-quill", "ink-retired", "ink-renamed"])
      assert.throws(() => standpointHandle({ handle: old }, hh), (e) => e.code === 403 && new RegExp(`"${old}" is not one of your residents`).test(e.defect ?? e.message));
    for (const h of ["wanderer", "ink-a"]) assert.equal(standpointHandle({ handle: h }, hh), h);
    // the reservation, the dates and the account are the store's, untouched
    const { loadPins } = await import("../src/registry-store.mjs");
    const after = await loadPins(IX.env);
    assert.deepEqual(after["the-quill"], { login: "ink-gh", id: 7101, pinned: "2026-12-25", retired: "2026-12-27", renamed_to: "wanderer" });
    assert.deepEqual(after.wanderer, INK.wanderer);
  } finally { await seedRegistry(IX.store, null, WRIGHT); }   // (the ashore row stays: append-only, and nobody else here is wanderer)
});
