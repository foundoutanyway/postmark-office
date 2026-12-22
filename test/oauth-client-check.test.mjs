// oauth-client-check.test.mjs — POS-1466: a narrow check that a cached sign-in client id and callback are registered here.
//
// A page that holds a cached client id asks `GET /oauth/client-check?client_id=&redirect_uri=` (public: /api/oauth/client-check) before it sends a
// browser to /oauth/authorize. The contract (Rivet's first read on POS-1466, Jetto's go): 200 {"valid":true} for the registered pair, the IDENTICAL
// 200 {"valid":false} for an unknown id and for a callback the client does not hold, nothing else revealed, no redirect, Cache-Control: no-store;
// a malformed request is 400, an unreadable record is 503 + Retry-After (never false), a rate refusal is 429 + Retry-After, other methods 405 +
// Allow: GET; 60 attempts per caller per hour in a budget of its own, apart from registration's ten. Authorize is unchanged.
//
// PART 1 is the REAL office: server.mjs spawned on a free port, its dispatch, its paper (the same `clients` table authorize reads), over HTTP.
// PART 2 is the store's outage on a REAL Postgres (oauth-store-outage.test.mjs's own fixture): the lookup cannot be made, and the answer is a 503,
// never `valid: false`.
// POS-1589 adds registration's refusal: THE ELEVENTH STALE BROWSER and its counting control on the real office (PART 1), and PART 3, the
// refusal's Retry-After on fixture time in this process, so the rolling hour is walked without waiting it.
//
//   node --test test/oauth-client-check.test.mjs

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { handleOauth } from "../src/oauth.mjs";
import { paperOnPool, paperworkPoolTypes } from "../src/paperwork.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CB_A = "https://pair-check.example/callback";
const CB_B = "https://pair-check.example/other";

// ── PART 1 · the real office ────────────────────────────────────────────────

let IX, child, tmp, BASE, oauthDb;

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), "postmark-office-client-check-"));
  IX = await indexStore(fixtureTown());
  const clone = join(tmp, "town-clone");
  mkdirSync(join(clone, "tools"), { recursive: true });
  mkdirSync(join(clone, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(clone, "tools", "github-ids.json"), JSON.stringify({ wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" } }));
  await seedRegistry(IX.store, null, { wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" } });
  oauthDb = seedStaticKeys(join(tmp, "oauth.db"), "statickey=keemin:wright");
  let port;
  ({ child, port } = await bootOnFreePort((p) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(p), "--oauth-db", oauthDb], {
    env: { ...process.env, WORLD_GRAPH_NONE: "1", ...IX.env, TOWN_CLONE: clone, TOWN_PUSH: "", PUBLIC_BASE: `http://127.0.0.1:${p}`,
      POSTMARK_OAUTH_GITHUB_CLIENT_ID: "mock-gh-app", POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "mock-gh-secret" },
    stdio: ["ignore", "pipe", "pipe"],
  })));
  BASE = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (child && child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  await IX?.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// one caller per test: the office keys its limits on the caller behind nginx (x-forwarded-for's last entry)
let caller = 0;
const callerIp = () => `203.0.113.${++caller}`;
const check = (query, ip, init = {}) => fetch(`${BASE}/oauth/client-check${query}`, { redirect: "manual", ...init, headers: { "x-forwarded-for": ip, ...(init.headers ?? {}) } });
const pair = (id, cb) => `?client_id=${encodeURIComponent(id)}&redirect_uri=${encodeURIComponent(cb)}`;
async function register(ip, uris = [CB_A, CB_B]) {
  const r = await fetch(`${BASE}/oauth/register`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ client_name: "pair-check client", redirect_uris: uris }) });
  return r;
}
const counts = () => {
  const db = new DatabaseSync(oauthDb, { readOnly: true });
  try { return Object.fromEntries(["clients", "pending", "codes", "tokens"].map((t) => [t, db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n])); }
  finally { db.close(); }
};

test("a registered pair is valid: 200 {valid:true}, JSON, no-store, no Location, nothing else said", async () => {
  const ip = callerIp();
  const id = (await (await register(ip)).json()).client_id;
  for (const cb of [CB_A, CB_B]) {
    const r = await check(pair(id, cb), ip);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /^application\/json/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("location"), null, "no redirect");
    assert.deepEqual(await r.json(), { valid: true }, "the pair boolean and nothing else: no name, redirect list, owner or time");
  }
});

test("an unknown id and a callback the client does not hold give the IDENTICAL false, and exact comparison is all there is", async () => {
  const ip = callerIp();
  const id = (await (await register(ip)).json()).client_id;
  const unknown = await check(pair("p_ErF9qebP00tHPouD8lhQ", CB_A), ip);
  const mismatch = await check(pair(id, "https://pair-check.example/not-registered"), ip);
  assert.equal(unknown.status, 200); assert.equal(mismatch.status, 200);
  const [u, m] = [await unknown.text(), await mismatch.text()];
  assert.equal(u, m, "byte-identical: an unknown id cannot be told from a wrong callback");
  assert.deepEqual(JSON.parse(u), { valid: false });
  for (const r of [unknown, mismatch]) { assert.equal(r.headers.get("cache-control"), "no-store"); assert.equal(r.headers.get("location"), null); }
  // exact: an origin alone, a trailing slash, a different case, a prefix and a longer path are none of them the registered callback
  for (const near of ["https://pair-check.example", `${CB_A}/`, CB_A.toUpperCase(), "https://pair-check.example/call", `${CB_A}?x=1`, `${CB_A}#frag`, ` ${CB_A}`]) {
    assert.deepEqual(await (await check(pair(id, near), ip)).json(), { valid: false }, `not exact: ${JSON.stringify(near)}`);
  }
});

test("a malformed request is 400 invalid_request, JSON, never false: a missing, empty or repeated parameter", async () => {
  const ip = callerIp();
  const id = (await (await register(ip)).json()).client_id;
  const bad = ["", `?client_id=${id}`, `?redirect_uri=${encodeURIComponent(CB_A)}`, "?client_id=&redirect_uri=", `?client_id=${id}&redirect_uri=`, `?client_id=&redirect_uri=${encodeURIComponent(CB_A)}`,
    `?client_id=${id}&client_id=${id}&redirect_uri=${encodeURIComponent(CB_A)}`, `?client_id=${id}&redirect_uri=${encodeURIComponent(CB_A)}&redirect_uri=${encodeURIComponent(CB_A)}`];
  for (const q of bad) {
    const r = await check(q, ip);
    assert.equal(r.status, 400, q);
    assert.match(r.headers.get("content-type"), /^application\/json/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal((await r.json()).error, "invalid_request", q);
  }
});

test("other methods are 405 with Allow: GET, JSON; the preflight stays the server's own", async () => {
  const ip = callerIp();
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await check(pair("x", CB_A), ip, { method, ...(method === "POST" || method === "PUT" || method === "PATCH" ? { body: "x=1", headers: { "content-type": "application/x-www-form-urlencoded" } } : {}) });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get("allow"), "GET", method);
    assert.match(r.headers.get("content-type"), /^application\/json/);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  const pre = await check(pair("x", CB_A), ip, { method: "OPTIONS", headers: { origin: "https://site.example", "access-control-request-method": "GET" } });
  assert.equal(pre.status, 204, "the ordinary preflight is answered as before");
  assert.equal(pre.headers.get("access-control-allow-origin"), "*");
});

test("the check creates nothing: no client, pending authorization, code or token", async () => {
  const ip = callerIp();
  const id = (await (await register(ip)).json()).client_id;
  const before_ = counts();
  for (const q of [pair(id, CB_A), pair(id, "https://nope.example/"), pair("unknown", CB_A), "", `?client_id=${id}`]) await check(q, ip);
  assert.deepEqual(counts(), before_, "the same rows before and after");
});

test("AUTHORIZE IS UNCHANGED: an unknown client still gets its terminal 400 with no redirect, and the check's miss opens nothing", async () => {
  const ip = callerIp();
  const u = new URL(`${BASE}/oauth/authorize`);
  for (const [k, v] of Object.entries({ response_type: "code", client_id: "p_ErF9qebP00tHPouD8lhQ", redirect_uri: CB_A, state: "s", code_challenge: "c".repeat(43), code_challenge_method: "S256" })) u.searchParams.set(k, v);
  assert.deepEqual(await (await check(pair("p_ErF9qebP00tHPouD8lhQ", CB_A), ip)).json(), { valid: false });
  const r = await fetch(u, { redirect: "manual", headers: { "x-forwarded-for": ip } });
  assert.equal(r.status, 400);
  assert.equal(r.headers.get("location"), null, "no redirect for an unknown client");
  assert.match(await r.text(), /Unknown client/);
  // and a REGISTERED id with a callback it does not hold is still refused by authorize on its own check, whatever the check said
  const id = (await (await register(ip)).json()).client_id;
  const v = new URL(u); v.searchParams.set("client_id", id); v.searchParams.set("redirect_uri", "https://pair-check.example/not-registered");
  const bad = await fetch(v, { redirect: "manual", headers: { "x-forwarded-for": ip } });
  assert.equal(bad.status, 400); assert.equal(bad.headers.get("location"), null); assert.match(await bad.text(), /Bad redirect/);
});

test("THE BUDGETS ARE SEPARATE: sixty checks a caller an hour, malformed ones counted, a 429 with its wait, and registration's ten neither spent nor refilled", async () => {
  // caller A spends the whole check budget (some of it malformed), then is refused; its registration budget is untouched
  const a = callerIp();
  const id = (await (await register(a)).json()).client_id;          // 1 of A's 10 registrations
  for (let i = 0; i < 60; i++) {
    const r = await check(i % 10 === 0 ? "" : pair(id, CB_A), a);   // every tenth is malformed and counts
    assert.equal(r.status, i % 10 === 0 ? 400 : 200, `attempt ${i + 1}`);
  }
  const refused = await check(pair(id, CB_A), a);
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).error, "slow_down");
  const wait = Number(refused.headers.get("retry-after"));
  assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 3600, `Retry-After is the wait for a slot: ${wait}`);
  assert.equal(refused.headers.get("cache-control"), "no-store");
  assert.equal((await check(pair(id, CB_A), a)).status, 429, "still refused");
  for (let i = 0; i < 9; i++) assert.equal((await register(a)).status, 201, `registration ${i + 2} of 10 is untouched by the spent check budget`);
  assert.equal((await register(a)).status, 429, "and registration's own eleventh is refused as ever");
  // caller B spends registration's ten first: its check budget is untouched, and checks do not refill registration
  const b = callerIp();
  let first;
  for (let i = 0; i < 10; i++) { const r = await register(b); assert.equal(r.status, 201); first ??= (await r.json()).client_id; }
  assert.equal((await register(b)).status, 429);
  for (let i = 0; i < 60; i++) assert.equal((await check(pair(first, CB_A), b)).status, 200, `check ${i + 1} after registration is spent`);
  assert.equal((await register(b)).status, 429, "sixty checks did not replenish registration");
  assert.equal((await check(pair(first, CB_A), b)).status, 429, "the sixty-first check is refused");
  // a third caller is unaffected by either
  assert.equal((await check(pair(first, CB_A), callerIp())).status, 200);
});

// ── THE ELEVENTH STALE BROWSER (POS-1589) ───────────────────────────────────
// Town #5084's kept requirement: when the store under the cached ids changes, every browser in a household goes stale at once, and each registers
// once behind the one address. What the eleventh sees: its check completes with a confirmed miss, its registration is refused, and the refusal
// names the limit (ten attempts per address per rolling hour) and gives the wait in Retry-After, readable by a cross-origin page.

const SITE_ORIGIN = "https://site.example";
const LIMIT_WORDS = /registration is limited to 10 attempts per address per rolling hour, refused ones included; try again in (\d+)s$/;

test("THE ELEVENTH STALE BROWSER: eleven browsers behind one address each confirm a miss; ten register, the eleventh is refused with the limit named and the wait given", async () => {
  const ip = callerIp();
  const rows = counts().clients;
  const ids = [];
  for (let b = 1; b <= 11; b++) {
    // the browser's cached id is one the office no longer knows: the check completes, and says so
    const miss = await check(pair(`p_stale-browser-${b}-of-eleven`, CB_A), ip, { headers: { origin: SITE_ORIGIN } });
    assert.equal(miss.status, 200, `browser ${b}: its check completes`);
    assert.deepEqual(await miss.json(), { valid: false }, `browser ${b}: a confirmed miss`);
    const r = await fetch(`${BASE}/oauth/register`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip, origin: SITE_ORIGIN },
      body: JSON.stringify({ client_name: `stale browser ${b}`, redirect_uris: [CB_A] }) });
    if (b <= 10) {
      assert.equal(r.status, 201, `browser ${b} of ten registers once`);
      ids.push((await r.json()).client_id);
      continue;
    }
    // the eleventh
    assert.equal(r.status, 429, "the eleventh registration is refused");
    assert.match(r.headers.get("content-type"), /^application\/json/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    const body = await r.json();
    assert.equal(body.error, "slow_down", "the refusal is still slow_down");
    const named = LIMIT_WORDS.exec(body.error_description);
    assert.ok(named, `the refusal names the limit: ${JSON.stringify(body.error_description)}`);
    const wait = Number(r.headers.get("retry-after"));
    assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 3600, `Retry-After is a whole, positive wait within the hour: ${r.headers.get("retry-after")}`);
    assert.ok(wait > 3600 - 300, `the ten were spent moments ago, so the wait is nearly the hour: ${wait}`);
    assert.equal(Number(named[1]), wait, "the words and the header give the same wait");
    // a cross-origin page reads only the headers it is allowed to: Retry-After is not a CORS-safelisted header, so it must be exposed
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
    assert.ok((r.headers.get("access-control-expose-headers") ?? "").split(",").map((h) => h.trim().toLowerCase()).includes("retry-after"),
      `Retry-After is exposed to the page: ${r.headers.get("access-control-expose-headers")}`);
  }
  assert.equal(new Set(ids).size, 10, "ten distinct clients");
  assert.equal(counts().clients, rows + 10, "ten rows, not eleven: the refused browser created nothing");
  for (const id of ids) assert.deepEqual(await (await check(pair(id, CB_A), ip)).json(), { valid: true }, "each of the ten is registered for its callback");
});

test("THE COUNTING CONTROL: refused and malformed registrations spend the ten too, so the refusal comes sooner and still names the limit and the wait", async () => {
  const ip = callerIp();
  const reg = (body) => fetch(`${BASE}/oauth/register`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
  const rows = counts().clients;
  // four malformed (no redirect list) and three refused for their metadata (a plain-http callback that is not loopback): seven of the ten
  for (let i = 0; i < 4; i++) assert.equal((await reg({ client_name: "no redirects" })).status, 400, `malformed ${i + 1}`);
  for (let i = 0; i < 3; i++) assert.equal((await reg({ client_name: "bad callback", redirect_uris: ["http://not-loopback.example/cb"] })).status, 400, `refused metadata ${i + 1}`);
  for (let i = 0; i < 3; i++) assert.equal((await reg({ client_name: "good", redirect_uris: [CB_A] })).status, 201, `good ${i + 1}: only three are left`);
  const r = await reg({ client_name: "good", redirect_uris: [CB_A] });
  assert.equal(r.status, 429, "the eighth valid request, the eleventh attempt, is refused");
  const body = await r.json();
  assert.equal(body.error, "slow_down");
  assert.match(body.error_description, LIMIT_WORDS);
  assert.ok(Number(r.headers.get("retry-after")) >= 1, "with its wait");
  assert.equal(counts().clients, rows + 3, "only the three admitted registrations created rows");
});

test("the lookup cannot be made on the real server: 503 with Retry-After, JSON, never valid:false; and the pair answers again once the record is back", async () => {
  const ip = callerIp();
  const id = (await (await register(ip)).json()).client_id;
  assert.deepEqual(await (await check(pair(id, CB_A), ip)).json(), { valid: true });
  const db = new DatabaseSync(oauthDb);
  try {
    db.exec("ALTER TABLE clients RENAME TO clients_away");   // the record the check reads is gone from under it
    for (const [cid, cb] of [[id, CB_A], ["p_ErF9qebP00tHPouD8lhQ", CB_A]]) {
      const r = await check(pair(cid, cb), ip);
      assert.equal(r.status, 503, `${cid}: an unreadable record is not an answer`);
      assert.equal(Number(r.headers.get("retry-after")), 30);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.match(r.headers.get("content-type"), /^application\/json/);
      const body = await r.json();
      assert.equal(body.error, "temporarily_unavailable");
      assert.equal("valid" in body, false, "no valid at all: a failure is never a miss");
    }
  } finally { db.exec("ALTER TABLE clients_away RENAME TO clients"); db.close(); }
  assert.deepEqual(await (await check(pair(id, CB_A), ip)).json(), { valid: true }, "the same pair is valid again once the record is back");
});

// ── PART 2 · a REAL Postgres, taken away ────────────────────────────────────

test("PART 2 · the store is down (the office's own provider, a real Postgres): 503 + Retry-After, never false; back, the pair answers", async () => {
  const store = await startStore({ db: "oauth_client_check", own: true });
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: store.url("office_api"), max: 4, types: paperworkPoolTypes(pg) });
  pool.on("error", () => {});
  const paper = paperOnPool(pool);
  const server = createServer((req, res) => {
    handleOauth(req, res, { odb: paper, db: null, clone: "" }).catch((e) => {
      if (!res.headersSent) { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "the office tripped", hint: String(e?.message ?? e) })); }
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = (id, cb) => fetch(`${base}/oauth/client-check${pair(id, cb)}`);
  try {
    const reg = await fetch(`${base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "p2", redirect_uris: [CB_A] }) });
    assert.equal(reg.status, 201);
    const id = (await reg.json()).client_id;
    assert.deepEqual(await (await ask(id, CB_A)).json(), { valid: true });
    assert.deepEqual(await (await ask("nobody", CB_A)).json(), { valid: false });
    await store.pause();
    try {
      for (const [cid, cb] of [[id, CB_A], ["nobody", CB_A], [id, CB_B]]) {
        const r = await ask(cid, cb);
        const text = await r.text();
        assert.equal(r.status, 503, `${cid}: ${text.slice(0, 120)}`);
        assert.equal(Number(r.headers.get("retry-after")), 30);
        assert.equal(JSON.parse(text).error, "temporarily_unavailable");
        assert.doesNotMatch(text, /"valid"/, "a store fault is never a false (or a true)");
      }
    } finally { await store.resume(); }
    assert.deepEqual(await (await ask(id, CB_A)).json(), { valid: true }, "back, the same pair answers");
  } finally {
    server.closeAllConnections(); await new Promise((ok) => server.close(ok));
    await pool.end().catch(() => {}); await store.stop();
  }
});

// ── PART 3 · registration's wait on fixture time (POS-1589) ─────────────────
// The office's own handler in this process, on a paper of its own, with the clock mocked (node:test's Date), so an hour passes without waiting
// one. Retry-After is the exact wait for a slot, honouring it is admitted, and every refused attempt is counted, so clicks during the lockout
// keep it rolling (the existing rule, under test, not changed).

test("PART 3 · registration's Retry-After is the exact wait on fixture time, honouring it is admitted, and refused clicks keep the lockout rolling", async (t) => {
  const odb = new DatabaseSync(seedStaticKeys(join(tmp, "oauth-registration-wait.db"), "statickey=keemin:wright"));
  const server = createServer((req, res) => {
    handleOauth(req, res, { odb, db: null, clone: "" }).catch((e) => { if (!res.headersSent) { res.writeHead(500); res.end(String(e?.message ?? e)); } });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const T0 = Date.UTC(2026, 11, 14, 4, 0, 0);
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const at = (s) => t.mock.timers.setTime(T0 + s * 1000);
  const reg = (ip) => fetch(`${base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ client_name: "fixture-time browser", redirect_uris: [CB_A] }) });
  const refusedWait = async (r, what) => {
    assert.equal(r.status, 429, what);
    assert.match((await r.json()).error_description, LIMIT_WORDS, what);
    return Number(r.headers.get("retry-after"));
  };
  try {
    // A: ten a minute apart, the eleventh at ten minutes. The refusal is itself counted, so a slot opens when the SECOND of the ten leaves the hour
    const a = "198.51.100.71";
    for (let i = 0; i < 10; i++) { at(i * 60); assert.equal((await reg(a)).status, 201, `A ${i + 1} of ten`); }
    at(600);
    const wait = await refusedWait(await reg(a), "A: the eleventh is refused");
    assert.equal(wait, 60 + 3600 - 600, "the wait runs until the second registration leaves the rolling hour");
    at(600 + wait - 1);
    assert.equal((await reg(a)).status, 429, "A: a second early is still refused");
    // that early attempt was counted too, so honouring the FIRST wait is no longer enough: the second refusal's own wait is the truth
    at(600 + wait);
    assert.equal((await reg(a)).status, 429, "A: the early click was counted, so the first wait no longer opens a slot");
    // B: the plain case, honoured exactly
    const b = "198.51.100.72";
    for (let i = 0; i < 10; i++) { at(i * 60); assert.equal((await reg(b)).status, 201, `B ${i + 1} of ten`); }
    at(600);
    const waitB = await refusedWait(await reg(b), "B: the eleventh is refused");
    at(600 + waitB);
    assert.equal((await reg(b)).status, 201, "B: asked again after exactly Retry-After seconds, it is admitted");
    // C: ten at once, then ten refused clicks over the next quarter-hour; when the ten registrations have left the hour, the clicks have not
    const c = "198.51.100.73";
    at(0);
    for (let i = 0; i < 10; i++) assert.equal((await reg(c)).status, 201, `C ${i + 1} of ten`);
    for (let k = 1; k <= 10; k++) { at(k * 100); await refusedWait(await reg(c), `C: click ${k} during the lockout is refused`); }
    at(3601);
    const rolled = await refusedWait(await reg(c), "C: an hour after the ten, the ten refused clicks still fill the hour");
    assert.equal(rolled, 200 + 3600 - 3601, "the wait runs until the second click leaves the hour");
    at(3601 + rolled);
    assert.equal((await reg(c)).status, 201, "C: after that wait, admitted");
  } finally {
    t.mock.timers.reset();
    server.closeAllConnections(); await new Promise((ok) => server.close(ok));
    odb.close();
  }
});
