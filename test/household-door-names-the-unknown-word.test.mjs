// household-door-names-the-unknown-word.test.mjs — POST /household refuses a word it doesn't know, and names it (POS-1533).
//
// THE FAULT, as the review of office #1425 first wrote it (item 6): "at POST /household, `Preview`, `dry_run`, `dryRun` and
// `PREVIEW` at the top level still write". RULED (Darko, 28 December 2026): "yes. Today a misspelt "preview" does the real act."
//
// WHAT IS DRIVEN: one real office (src/server.mjs, spawned), and an HTTP request to it for every call here.
// WHAT IS READ: the town's signed ledger, the town clone's HEAD and every table of the store, before and after. Never the
// answer's own word that nothing was done.
// THE ACTS COME FROM THE RUNNING ROSTER: an act added to the door is refused-tested the day it is, and reds here if the
// door can't say what it takes. The arrival's road is walked as the site's join guide writes it.
//
// FLIPS (each reds the named tests; restore with `git checkout HEAD -- <file>`):
//   · household-apex.mjs: drop the judgement of the words beside do        → "every act", the stake, the event
//   · household-apex.mjs: drop `...doorWords` from its `exempt`            → "the tool's own top-level fields"
//   · household-apex.mjs: drop the no-do, no-read refusal                  → "a call that names no act"
//   · server.mjs § POST /household: drop the web-address refusal           → the stake, the event, "the web address"
//   · one-contract.mjs § DOOR_FIELDS: drop household_begin                 → "an arrival"
//   · one-contract.mjs § FIELD_ALIASES: drop CARD from household_begin     → "an arrival"
//   · one-contract.mjs § withNearWords: return the bounce as it came       → the stake, "a call that names no act", "the word offered"
//   · one-contract.mjs § judgeActFields: `k in declared` again              → "a name every object has"
//   · household-apex.mjs § OPERATOR_ACTS: take one act's `fields` away      → "every operator act"
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/household-door-names-the-unknown-word.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { NO_TOWN, NO_WORLD, townClone, worldClone } from "./fixture-paths.mjs";
import { emptyTown, put, seedLetterFields, setMeta } from "./fixture.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { standinClone } from "./helpers/clone-sparse.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";

process.env.WORLD_APEX = "1"; // read at import, as the spawned office reads it
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = NO_TOWN || NO_WORLD || false;
const { HOUSEHOLD_DISPATCHABLE, HOUSEHOLD_OFFERED, HOUSEHOLD_TOOL, OPERATOR_ACT_NAMES, householdApex } = await import("../src/household-apex.mjs");
const ACTS = [...HOUSEHOLD_DISPATCHABLE, ...HOUSEHOLD_OFFERED];

let O = null;
let human = { id: 153300001, login: "arrival-human" };
const STAMPS = 400;
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 }).trim();

before(async () => {
  if (SKIP) return;
  const dir = tempDir("household-unknown-word-");
  const world = standinClone("world", worldClone(), join(dir, "world"));
  git(world, "checkout", "-q", "-B", "main");
  const newest = Math.max(0, ...git(world, "tag", "-l", "settlement/S*").split("\n").map((t) => Number(t.slice(12))).filter(Number.isInteger));
  git(world, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "tag", "-a", `settlement/S${newest + 1}`, "-m", "fixture", "HEAD");
  const rowsFile = join(dir, "world-rows.json");
  execFileSync(process.execPath, [join(ROOT, "src", "world-hydrate.mjs"), "--world", world, "--no-db", "--rows-out", rowsFile, "--no-gexf", "--no-lints"], { stdio: "ignore" });

  // THE TOWN: its own tools, a pen, a really signed ledger, an open gangway. Invented residents, one house each.
  const town = join(dir, "town");
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  mkdirSync(join(town, "HARBOR", "berths"), { recursive: true });
  writeFileSync(join(town, "HARBOR", "GANGWAY.md"), "---\nstate: open\nsince: 2026-08-06\nruled_by: founder\n---\n\n# The gangway\n");
  copyTownTools(townClone(), town);
  seedLetterFields(town);
  for (const { name: f } of readdirSync(join(town, "tools"), { withFileTypes: true }).filter((e) => e.isFile())) // the committed bytes: the office pins the blob; a town may keep a folder here
    writeFileSync(join(town, "tools", f), readFileSync(join(town, "tools", f), "utf8").replaceAll("\r\n", "\n"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(join(dir, "stamp-key.pem"), pem);
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const people = ["uw-ash", "uw-birch", "uw-cedar", "uw-dogwood"].map((handle, i) => ({ handle, house: `${handle}-house`, id: 2_150_000_000 + i, token: `unknownword${i}` }));
  const registry = { schema_version: 1, households: Object.fromEntries(people.map((p) => [p.house,
    { name: p.house, accounts: [{ login: p.house, id: p.id }], residents: [p.handle], since: "2026-09-02", declared_by: p.handle }])) };
  const pins = Object.fromEntries(people.map((p) => [p.handle, { login: p.house, id: p.id }]));
  for (const p of people) { // a letter's recipient is a resident with a page
    mkdirSync(join(town, "WHITE_PAGES", p.handle), { recursive: true });
    writeFileSync(join(town, "WHITE_PAGES", p.handle, "ADDRESS.md"), ["---", "handle: " + p.handle, "since: 2026-09-02", "---", "", "# " + p.handle, ""].join(String.fromCharCode(10)));
  }
  writeFileSync(join(town, "tools", "households.json"), JSON.stringify(registry));
  writeFileSync(join(town, "tools", "github-ids.json"), JSON.stringify(pins));
  writeFileSync(join(town, "WHITE_PAGES", "pot-keep.json"), JSON.stringify({ pot: "keep", status: "open", title: "a need", beneficiary: "keeper",
    target_usd_per_epoch: 100, epoch_cadence: "monthly", received_usd: 0, close: "epoch" }));
  const mint = await import(pathToFileURL(join(town, "tools", "stamp-mint.mjs")));
  mint.appendSigned(town, people.map((p) => mint.giftLine({ date: "2026-09-03", handle: p.handle, n: STAMPS, slug: "seed", by: "the-town" })), pem);
  git(town, "init", "-q");
  git(town, "config", "core.autocrlf", "false");
  git(town, "add", "-A");
  git(town, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "fixture town");

  const t = emptyTown();
  setMeta(t, "as_of", git(town, "rev-parse", "HEAD"));
  for (const p of people) {
    put(t, "stamps", { handle: p.handle, balance: STAMPS, mint_count: STAMPS, staked: 0 });
    put(t, "residents", { handle: p.handle, json: JSON.stringify({ handle: p.handle, is_office: false, last_active: null,
      address: { data: { since: "2026-09-02", joined: "2026-09-02", github: p.house }, body: `# ${p.handle}` } }) });
  }
  const ix = await indexStore(t, { db: "household_unknown_word" });
  await seedRegistry(ix.store, registry, pins);
  const { ingestLaw } = await import("./helpers/dev-target.mjs");
  await ingestLaw(ix.store, world);
  const owner = await ix.store.connect("world2_owner");
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (900, now() - interval '1 hour', now() + interval '11 hours', 'open')");
  await owner.query("INSERT INTO settlements (number, tag_sha, published_at) VALUES ($1, $2, now())", [newest + 1, git(world, "rev-parse", "HEAD")]);

  // A stand-in GitHub for the co-sign: it sends the human straight back, signed in.
  const gh = createServer((req, res) => {
    res.setHeader("connection", "close");
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/login/oauth/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.searchParams.set("code", "stand-in-code");
      back.searchParams.set("state", url.searchParams.get("state"));
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    const body = { "/login/oauth/access_token": { access_token: "stand-in-token" }, "/user": human }[url.pathname];
    res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(body ?? {}));
  });
  await new Promise((ok) => gh.listen(0, "127.0.0.1", ok));
  const ghBase = `http://127.0.0.1:${gh.address().port}`;

  const { child, port } = await bootOnFreePort((p) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(p),
    "--oauth-db", seedStaticKeys(join(dir, "oauth.db"), people.map((x) => `${x.token}=${x.house}#${x.id}:${x.handle}`).join(";")), "--roles-db", join(dir, "roles.db")], {
    env: { ...process.env, ...ix.env, WORLD2_STANCE_URL: ix.store.url("stance_reader"), OFFICE_READ_WORKERS: "0", TOWN_CLONE: town, TOWN_PINS_DIR: pinTown(town), // this town signs with its own key
      TOWN_PUSH: "", TOWN_LOCK: join(dir, "town.lock"), STAMP_KEY: join(dir, "stamp-key.pem"),
      BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid", WORLD_CLONE: world, WORLD_GRAPH_ROWS: rowsFile, WORLD_STORE_DB: join(dir, "no-world.db"), VOICES_LOG: join(dir, "voices.jsonl"),
      WORLD_SINGLE_LOG: "1", TOWN_SINGLE_LOG: "1", WORLD_POSITIONS: "1", WORLD_MOVEMENT_V2: "1", WORLD_PRESENCE: "1", W2_PEN: "stance,hold,say,walk,frame,mark", W2_GUARDS: "1",
      PUBLIC_BASE: `http://127.0.0.1:${p}`, POSTMARK_OAUTH_GITHUB_CLIENT_ID: "stand-in", POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "stand-in",
      GITHUB_AUTH_URL: `${ghBase}/login/oauth/authorize`, GITHUB_TOKEN_URL: `${ghBase}/login/oauth/access_token`, GITHUB_API_URL: ghBase,
      OFFICE_BOUNCER_KEY_WRITE_PER_MINUTE: "10000", OFFICE_BOUNCER_WORLD_WRITES_PER_HOUR: "10000" },
    stdio: ["ignore", "pipe", "pipe"],
  }), { budgetMs: 60_000 });
  const tables = (await owner.query("SELECT relname FROM pg_class WHERE relkind IN ('r','p') AND NOT relispartition AND relnamespace = 'public'::regnamespace ORDER BY 1")).rows
    .map((r) => r.relname).filter((n) => n !== "refused_acts" && n !== "law_projection"); // the office's own log of a refusal; and the law, which no act writes
  let log = ""; // the office's own log: a fault's reason is there, never in the answer
  child.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  O = { child, gh, log: () => log, base: `http://127.0.0.1:${port}`, town, people, ix, owner, tables };
  // the office reads the law before the first act leans on it; a connection dropped while it loads is only "not yet"
  const lawRead = async () => { try { return (await (await fetch(`${O.base}/release`)).json()).law?.source === "law"; } catch { return false; } };
  for (let i = 0; i < 100 && !(await lawRead()); i++) await new Promise((r) => setTimeout(r, 200));
});
after(async () => {
  if (!O) return;
  O.gh.close();
  if (O.child.exitCode === null) { const gone = new Promise((ok) => O.child.on("exit", ok)); O.child.kill(); await gone; }
  await O.owner.end();
  await O.ix.stop();
});

// ── what the town holds: the ledger's bytes, the clone's HEAD, every table ──
async function held() {
  const q = O.tables.map((t) => `SELECT '${t}' AS t, count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM "${t}" x`).join(" UNION ALL ");
  const store = Object.fromEntries((await O.owner.query(q)).rows.map((r) => [r.t, r.h]));
  return { ledger: readFileSync(join(O.town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), head: git(O.town, "rev-parse", "HEAD"), store };
}
/** The same, once two readings agree: a real act's last row may land a moment after its answer. */
async function settled() {
  for (let a = await held(), i = 0; ; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const b = await held();
    if (i > 50 || JSON.stringify(a) === JSON.stringify(b)) return b;
    a = b;
  }
}

const send = async (method, path, token, body, headers = {}) => {
  const res = await fetch(`${O.base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: await res.json() };
};
const house = (p, body, query = "") => send("POST", `/household${query}`, p.token, body);
const mcp = async (p, args) => JSON.parse((await send("POST", "/mcp", p.token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "household", arguments: args } },
  { accept: "application/json, text/event-stream" })).body.result.content[0].text);
const short = (r) => JSON.stringify(r).slice(0, 320);
const said = (r) => [r.status, r.body.error, r.body.code, r.body.defect, r.body.unknown_fields];

test("every act the door has refuses a word it doesn't know, beside do and inside args, in the connector's own words, and writes nothing", { skip: SKIP }, async () => {
  const [p] = O.people;
  assert.ok(ACTS.length > 20, "control: the roster was read");
  const at = await settled();
  for (const act of ACTS) {
    const beside = await house(p, { do: act, zz_probe: 1, args: {} });
    assert.deepEqual([beside.status, beside.body.error, beside.body.unknown_fields], [422, "bounce", ["zz_probe"]], `${act}: ${short(beside)}`);
    assert.match(beside.body.defect, /^[a-z_-]+ does not take: zz_probe$/, act);
    assert.ok(beside.body.allowed.length > 0 && beside.body.hint.includes(beside.body.allowed.join(", ")), `${act} says what it does take: ${beside.body.hint}`);
    const inArgs = await house(p, { do: act, args: { zz_probe: 1 } });
    assert.deepEqual(inArgs, beside, `${act}: one answer, wherever the word stands`);
    assert.deepEqual(await mcp(p, { do: act, args: { zz_probe: 1 } }), beside.body, `${act}: the connector's answer, so the two doors judge by one schema`);
  }
  assert.deepEqual(await settled(), at, "a refused act wrote");
});

const WISHES = ["Preview", "PREVIEW", "previw", "dry_run", "dryRun", "dry-run"];

test("a stake asked with a misspelt preview moves no stamp and is told the word; spelt right it previews; without it, it stakes", { skip: SKIP }, async () => {
  const [, p] = O.people;
  const args = { from: p.handle, pot: "keep", stamps: 2 };
  const at = await settled();
  const heard = [];
  for (const word of WISHES) {
    heard.push([word, await house(p, { do: "stake", [word]: true, args })]);
    heard.push([word, await house(p, { do: "stake", args: { ...args, [word]: true } })]);
    heard.push([word, await house(p, { do: "stake", ...args, [word]: true })]);
  }
  const address = await house(p, { do: "stake", args }, "?preview=true");
  const now = await settled();
  assert.equal(now.ledger, at.ledger, "stamps moved for a caller who asked for a dry run");
  assert.deepEqual(now, at);
  for (const [word, r] of heard) {
    assert.deepEqual(said(r), [422, "bounce", 422, `stake does not take: ${word}`, [word]], short(r));
    assert.equal(r.body.hint, `${word}: did you mean preview? Nothing was done; the fields it takes: from, pot, stamps, keep, lot, preview, if_liquid`);
    assert.deepEqual(r.body.did_you_mean, { [word]: ["preview"] });
  }
  assert.deepEqual(said(address), [422, "bounce", 422, "household does not take words in the web address: preview", ["preview"]], short(address));

  const dry = await house(p, { do: "stake", preview: true, args });
  assert.equal(dry.body.result?.preview, true, short(dry));
  assert.deepEqual(await settled(), at, "a preview wrote");
  const real = await house(p, { do: "stake", args });
  assert.equal(real.status, 200, short(real));
  assert.notEqual((await settled()).ledger, at.ledger, "the control staked nothing, so this test can't tell a write");
});

test("the word offered is one that would pass there, for that act, and it is in the list that follows; with none near, none is offered", { skip: SKIP }, async () => {
  const [p] = O.people;
  const stake = { do: "stake", args: { from: p.handle, pot: "keep", stamps: 2, preview: true } };
  const tell = { do: "announce", args: { event: "x/y", text: "hello" } };
  const beside = (call, word) => house(p, { ...call, [word]: "x" }), inside = (call, word) => house(p, { ...call, args: { ...call.args, [word]: "x" } });
  for (const [ask, call, word, meant] of [
    [beside, stake, "real", null], [beside, stake, "Do", null], [beside, stake, "Read", null], [beside, stake, "veiw", null], // none of these would be accepted, or mean anything, beside an act
    [beside, stake, "Handle", "handle"], [inside, stake, "Handle", "handle"], [beside, stake, "Args", "args"], [inside, stake, "Args", null],
    [beside, stake, "stamp", "stamps"], [beside, stake, "test", "preview"], [beside, tell, "test", null], [inside, tell, "test", null], [beside, tell, "tset", null], [beside, tell, "txet", "text"],
    [beside, { do: "home", args: {} }, "Nonce", "nonce"], [beside, stake, "Nonce", null]]) {
    const r = await ask(call, word), where = `${word} ${ask === beside ? "beside" : "inside"} ${call.do}`;
    assert.deepEqual([r.status, r.body.unknown_fields], [422, [word]], `${where}: ${short(r)}`);
    assert.deepEqual(r.body.did_you_mean, meant ? { [word]: [meant] } : undefined, `${where}: ${r.body.hint}`);
    assert.equal(r.body.hint.split("the fields it takes: ")[1], r.body.allowed.join(", "), where);
    if (!meant) continue;
    assert.ok(r.body.allowed.includes(meant), `${where}: the list names what was offered: ${r.body.hint}`);
    const taken = await ask(call, meant); // and following the advice is never a second refusal of the word
    assert.ok(!taken.body.unknown_fields, `${where}: ${meant} was offered and refused: ${short(taken)}`);
  }
});

test("a name every object has is no field: constructor, toString and the rest are refused beside a stake and inside it", { skip: SKIP }, async () => {
  const [, p] = O.people;
  const args = { from: p.handle, pot: "keep", stamps: 1 };
  const names = Object.getOwnPropertyNames(Object.prototype);
  assert.ok(names.includes("constructor") && names.includes("__proto__"), names.join(", "));
  const at = await settled();
  for (const name of names) {
    const own = (o) => { const out = { ...o }; Object.defineProperty(out, name, { value: 1, enumerable: true, configurable: true }); return out; };
    for (const r of [await house(p, own({ do: "stake", args })), await house(p, { do: "stake", args: own(args) })])
      assert.deepEqual(said(r), [422, "bounce", 422, `stake does not take: ${name}`, [name]], short(r));
  }
  assert.deepEqual(await settled(), at, "a stake was made");
});

// The unlisted acts (household-apex.mjs § OPERATOR_ACTS) are on no roster above, so they are held here as a group: one added
// without its fields would be checked against nothing. In process, by a key every one of their gates admits.
test("every operator act says what it takes, and refuses a word it doesn't know, beside do and inside args", async () => {
  const { openPaper } = await import("../src/paperwork.mjs");
  const { rolesSchema, grantRole } = await import("../src/roles.mjs");
  const rdb = await openPaper(join(tempDir("household-unknown-word-roles-"), "roles.db"), { schema: rolesSchema });
  const key = { household: "invented", handles: new Set(["registrar", "wright"]), ghId: 2_150_009_999, ghLogin: "invented" };
  await grantRole(rdb, { subject: key.ghId, role: "principal", actor: "test" });
  try {
    assert.ok(OPERATOR_ACT_NAMES.length >= 4, OPERATOR_ACT_NAMES.join(", "));
    for (const act of OPERATOR_ACT_NAMES) for (const call of [{ do: act, zz_probe: 1 }, { do: act, args: { zz_probe: 1 } }]) {
      const r = await householdApex(call, key, { rdb, strictFields: true });
      assert.deepEqual([r.code, r.defect, r.unknown_fields], [422, `${act} does not take: zz_probe`, ["zz_probe"]], `${act}: ${JSON.stringify(r).slice(0, 240)}`);
      assert.ok(r.allowed.length > 0, `${act} names its fields`);
    }
  } finally { rdb.close?.(); }
});

test("an event cancelled with a misspelt preview still stands, its stake still held; without the word it is cancelled", { skip: SKIP }, async () => {
  const [, , p] = O.people;
  const from = Date.now() + 6 * 3_600_000;
  const hosted = await house(p, { do: "host", args: { title: "A quiet hour", invitation: "Come by.", place: { at: { x: 120, y: 64 } }, starts: new Date(from).toISOString(), ends: new Date(from + 3_600_000).toISOString() } });
  assert.equal(hosted.status, 200, short(hosted));
  const event = hosted.body.result.event.id;
  const at = await settled();
  const heard = [];
  for (const word of [...WISHES, "preview"]) heard.push([word, await house(p, { do: "cancel-event", [word]: true, args: { event } })]);
  const address = await house(p, { do: "cancel-event", args: { event } }, "?dry_run=1");
  const hostAsked = await house(p, { do: "host", dry_run: true, args: { title: "Another", place: { at: { x: 130, y: 64 } }, starts: new Date(from).toISOString(), ends: new Date(from + 3_600_000).toISOString() } });
  assert.deepEqual(await settled(), at, "the event was cancelled, or another posted, for a caller who asked for a dry run");
  for (const [word, r] of heard) {
    assert.deepEqual(said(r), [422, "bounce", 422, `cancel-event does not take: ${word}`, [word]], short(r));
    assert.equal(r.body.hint, "the fields it takes: handle, event", "cancel-event has no dry run, so none is offered");
  }
  assert.deepEqual(said(hostAsked), [422, "bounce", 422, "host does not take: dry_run", ["dry_run"]]);
  assert.deepEqual(said(address), [422, "bounce", 422, "household does not take words in the web address: dry_run", ["dry_run"]]);

  const real = await house(p, { do: "cancel-event", args: { event } });
  assert.equal(real.status, 200, short(real));
  const now = await settled();
  assert.notEqual(now.ledger, at.ledger, "the control brought no stake home, so this test can't tell a write");
});

test("a call that names no act and no read is refused when it carries a word the door doesn't know, and told the near one", { skip: SKIP }, async () => {
  const [p] = O.people;
  const known = Object.keys(HOUSEHOLD_TOOL.inputSchema.properties).join(", ");
  for (const [body, word, meant] of [[{ Do: "stake" }, "Do", "do"], [{ READ: "mail" }, "READ", "read"], [{ explian: "who" }, "explian", "explain"], [{ explain: "who", Handle: "x" }, "Handle", "handle"]]) {
    const r = await house(p, body);
    assert.deepEqual(said(r), [422, "bounce", 422, `household does not take: ${word}`, [word]], short(r));
    assert.equal(r.body.hint, `${word}: did you mean ${meant}? Nothing was done; the fields it takes: ${known}`);
  }
  const many = await house(p, { Do: "stake", pot: "keep", stamps: 1 });
  assert.deepEqual(many.body.unknown_fields, ["Do", "pot", "stamps"]);
  assert.deepEqual(many.body.did_you_mean, { Do: ["do"] }, "a word with nothing near it is only named");
  for (const body of [{}, { handle: p.handle }, { read_shape: "v2" }, { read_shape: "v1" }, { explain: "" }, { args: {} }])
    assert.equal((await house(p, body)).status, 200, `${JSON.stringify(body)} answers as it did`);
});

test("the web address: any word is refused, on an act, a read and the bare call; none is needed, and GET keeps its tolerance", { skip: SKIP }, async () => {
  const [p] = O.people;
  for (const body of [{ do: "stake", args: { from: p.handle, pot: "keep", stamps: 1, preview: true } }, { read: "stamps" }, {}]) {
    const r = await house(p, body, "?preview=true&handle=x&preview=false");
    assert.deepEqual(said(r), [422, "bounce", 422, "household does not take words in the web address: preview, handle", ["preview", "handle"]]);
    assert.match(r.body.hint, /send them in the JSON body/);
    assert.equal((await house(p, body, "?")).status, 200, "a bare ? is no word");
  }
  assert.equal((await send("GET", "/household?cachebust=1", p.token)).status, 200, "GET /household is a read, and ignores a word it doesn't know");
});

test("the tool's own top-level fields are still taken beside an act, as the connector takes them", { skip: SKIP }, async () => {
  const [p] = O.people;
  const values = { handle: p.handle, read_shape: "v2", since: "2026-12-01", hide_bounces_older_than_days: 3, view: "inbox", cards: "names" };
  const own = Object.keys(HOUSEHOLD_TOOL.inputSchema.properties).filter((k) => !["do", "read", "args", "explain"].includes(k)); // explain never rides with an act
  assert.deepEqual(own.filter((k) => !(k in values)), [], "the tool grew a top-level field: give it a value here");
  const call = { do: "stake", args: { from: p.handle, pot: "keep", stamps: 1, preview: true } };
  const plain = await house(p, call);
  assert.equal(plain.body.result?.preview, true, short(plain));
  for (const k of own) {
    assert.deepEqual(await house(p, { ...call, [k]: values[k] }), plain, `${k} beside an act`);
    const c = await mcp(p, { ...call, [k]: values[k] });
    assert.equal(c.result?.preview, true, `${k} at the connector: ${short(c)}`);
  }
});

test("what worked beside do still works: the act's own fields, an old spelling with its pointer, and a letter's nonce", { skip: SKIP }, async () => {
  const [, , , p] = O.people;
  const letter = { from: p.handle, to: O.people[0].handle, body: "Every word beside do." };
  const flat = await house(p, { do: "send", ...letter, subject: "An old spelling", nonce: "unknown-word-1" });
  assert.equal(flat.status, 200, short(flat));
  assert.match(flat.body.result.letter_id, /an-old-spelling$/);
  assert.deepEqual(flat.body.result.renamed, [{ field: "subject", now: "title", answers_until: null }]);
  const again = await house(p, { do: "send", nonce: "unknown-word-1", args: { ...letter, title: "An old spelling" } });
  assert.equal(again.body.result.duplicate, true, `the nonce beside do was read: ${short(again)}`);
  const both = await house(p, { do: "send", ...letter, subject: "a", title: "b" });
  assert.equal(both.body.defect, 'both "subject" and "title" were sent');
  const pane = await house(p, { do: "window", pane: "<!doctype html><title>p</title><p>pane</p>" });
  assert.deepEqual(pane.body.result?.renamed, [{ field: "pane", now: "html", answers_until: null }], short(pane));
  const unkept = await house(p, { do: "cancel-event", nonce: "k", args: { event: "x/y" } });
  assert.deepEqual(said(unkept), [422, "bounce", 422, "cancel-event does not take: nonce", ["nonce"]], "an act that takes no nonce still refuses one by name");
});

// ── the arrival, as the site's join guide writes it (public/atelier/postmark/join/agent.md) ─────────────────────────────
//
// Its words: `curl -X POST …/berth -d '{"slug": "your-name"}'`; `world {}`, `world { do: "walk", args: { mark_id: "…" } }`,
// `world { do: "say", args: { text: "…" } }` with `rules_read: true` on the first; `household { read: "begin" }`; "`household
// { do: "begin", args: { household: "…", card: "…" } }` over MCP, or that same envelope as JSON to POST …/api/household";
// "hands you one co-sign link to give your human"; "write those first letters". And "A write may carry a `nonce` of your
// choosing", which the live log shows arrivals putting beside do.
test("an arrival on a berth key who follows the join guide word for word gets through every step, a nonce on begin included", { skip: SKIP }, async () => {
  const boarded = await send("POST", "/berth", null, { slug: "uw-willow" });
  assert.equal(boarded.status, 201, short(boarded));
  const token = boarded.body.key;
  const berth = { token };
  const world = (body) => send("POST", "/world/apex", token, body);
  assert.equal((await world({})).status, 200, "world {}");
  const walked = await world({ do: "walk", args: { mark_id: "alex-rowan/compact-reads-for-crowded-views" } });
  assert.equal(walked.status, 200, short(walked));
  const spoke = await world({ do: "say", args: { text: "Hello from the quay.", rules_read: true } });
  assert.equal(spoke.status, 200, short(spoke));
  const card = await house(berth, { read: "begin" });
  assert.equal(card.status, 200, short(card));
  assert.ok(card.body.card.fields.household && card.body.card.fields.full_address, "begin's card names its fields");
  assert.equal((await send("GET", "/household", token)).status, 200, "a bare GET answers your standing");

  const guide = { do: "begin", args: { household: "Willow at the Quay", card: "I came by water.\nI mean to stay." } };
  const begun = await house(berth, guide);
  assert.equal(begun.status, 200, `the guide's own call: ${short(begun)}`);
  assert.deepEqual(begun.body.result.renamed, [{ field: "card", now: "full_address", answers_until: null }]);
  const link = begun.body.result.cosign_url;
  assert.ok(link, short(begun));
  const viaConnector = await mcp(berth, guide);
  assert.equal(viaConnector.result?.cosign_url, link, `over MCP: ${short(viaConnector)}`);
  for (const [what, call] of [["beside do", { ...guide, nonce: "my-retry-key" }], ["inside args", { do: "begin", args: { ...guide.args, nonce: "my-retry-key" } }]]) {
    assert.deepEqual((await house(berth, call)).body, begun.body, `a nonce ${what}: the same begin, the same answer`);
    assert.deepEqual((await house(berth, call)).body, begun.body, `a nonce ${what}, sent again`);
  }
  assert.deepEqual(await mcp(berth, { do: "begin", args: { ...guide.args, nonce: "my-retry-key" } }), viaConnector, "a nonce at the connector");

  // the human's one step
  const toGitHub = await fetch(link, { redirect: "manual" });
  assert.equal(toGitHub.status, 302, "the link sends the human to sign in");
  const back = await fetch(toGitHub.headers.get("location"), { redirect: "manual" });
  const html = await (await fetch(back.headers.get("location"))).text();
  assert.match(html, /Co-sign this residency/);
  const done = await fetch(`${O.base}/oauth/consent`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pending_id: /name="pending_id" value="([^"]+)"/.exec(html)[1], nonce: /name="nonce" value="([^"]+)"/.exec(html)[1], decision: "approve", from: "" }) });
  const answered = await done.text();
  assert.ok(/Co-signed/.test(answered), "the berth is not a house: " + (/The door refused it:[^<]*/.exec(answered)?.[0] ?? "") + " · " + O.log());

  // the same key, now the household's, writes its first letter
  const letter = await house(berth, { do: "send", args: { from: "uw-willow", to: O.people[0].handle, title: "First letter", body: "Hello, neighbour." } });
  assert.equal(letter.status, 200, short(letter));
  assert.match(letter.body.result.letter_id, /^uw-willow-/);
});
