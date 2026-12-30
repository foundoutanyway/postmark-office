// web-body-fields-http.test.mjs — seven web doors refuse a word in their body that they don't take, by name, before they act (POS-2045).
//
// THE FAULT: each of these doors read its body through a list of the words it takes (one-contract.mjs § onlyNamed), or read no body
// at all, and dropped any other word in silence. So `{"preview": true}`, sent by an agent that only wanted to look first, did the real
// thing: POST /keys made a new key and ended the old one, POST /ops/gift minted a gift.
// RULED: Darko, 30 December 2026, POS-2045/looking-first-never-acts: "yes, the same rule everywhere". The picture doors keep `type` and
// `name` as known words, and a body `handle` that differs from the address is refused (Rivet's answers, confirmed by Jetto).
//
// WHAT IS DRIVEN: one real office (src/server.mjs, spawned), and an HTTP request to it for every call here.
// WHAT IS READ, before and after each call: every table of the store, every table of the office's own paperwork (its keys, berths and
// claims), the town clone's HEAD, its signed stamp ledger, and the media the office has put. A key's life is read at GET /me.
// THE MEDIA DOOR stands on the sandbox's own fence (tools/lib/sandbox-fence.mjs): R2's PUT lands in a folder of this test, and the
// office reaches no host but this machine. Every name, key and picture here is invented.
//
// FLIPS (each reds the named tests; restore by hand):
//   · one-contract.mjs § bodyRefusal: answer null always               → every door's test (the bad call does the real act)
//   · one-contract.mjs § handleMismatch: answer null always            → "a handle in the body"
//   · server.mjs § POST /keys: rotate before reading the body           → "POST /keys"
//   · server.mjs § POST /berth or § POST /keys/claim: judge inside the parse's catch → "the two keyless desks" (the word is called "not JSON")
//   · one-contract.mjs § ROUTE_BODY_FIELDS: drop `name` from either picture door → "the two picture doors"
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/web-body-fields-http.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { NO_TOWN, townClone } from "./fixture-paths.mjs";
import { emptyTown, put, seedLetterFields, setMeta } from "./fixture.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownTools } from "./helpers/town-tools.mjs";
import { pinTown } from "./helpers/pinned-town.mjs";
import { townToolArgv } from "../src/town-tool.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = NO_TOWN || false;
const FENCE = join(ROOT, "tools", "lib", "sandbox-fence.mjs");
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 }).trim();
const STAMPS = 50;

let O = null;
before(async () => {
  if (SKIP) return;
  const dir = tempDir("web-body-fields-");
  // THE TOWN: its own tools, a pen, a really signed ledger, two registered Hearths. Invented residents, one house each.
  const town = join(dir, "town");
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  mkdirSync(join(town, "HARBOR", "berths"), { recursive: true });
  writeFileSync(join(town, "HARBOR", "GANGWAY.md"), "---\nstate: open\nsince: 2026-08-06\nruled_by: founder\n---\n\n# The gangway\n");
  for (const id of ["default", "ledger"]) {
    mkdirSync(join(town, "PROJECTS", "household-hearths", id), { recursive: true });
    writeFileSync(join(town, "PROJECTS", "household-hearths", id, "hearth.html"), "<div></div>");
  }
  copyTownTools(townClone(), town);
  seedLetterFields(town);
  for (const { name: f } of readdirSync(join(town, "tools"), { withFileTypes: true }).filter((e) => e.isFile())) // the committed bytes: the office pins the blob
    writeFileSync(join(town, "tools", f), readFileSync(join(town, "tools", f), "utf8").replaceAll("\r\n", "\n"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(dir, "stamp-key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const people = ["wb-ash", "wb-birch", "wb-cedar"].map((handle, i) => ({ handle, house: `${handle}-house`, id: 2_160_000_000 + i, token: `webbody${i}` }));
  const founder = { token: "webbody-founder", house: "wb-founder-house", handle: "wb-founder", id: 2_160_000_099 };
  const registry = { schema_version: 1, households: Object.fromEntries(people.map((p) => [p.house,
    { name: p.house, accounts: [{ login: p.house, id: p.id }], residents: [p.handle], since: "2026-09-02", declared_by: p.handle }])) };
  const pins = Object.fromEntries(people.map((p) => [p.handle, { login: p.house, id: p.id }]));
  for (const p of people) {
    mkdirSync(join(town, "WHITE_PAGES", p.handle), { recursive: true });
    writeFileSync(join(town, "WHITE_PAGES", p.handle, "ADDRESS.md"), ["---", `handle: ${p.handle}`, "since: 2026-09-02", "---", "", `# ${p.handle}`, ""].join("\n"));
  }
  writeFileSync(join(town, "tools", "households.json"), JSON.stringify(registry));
  writeFileSync(join(town, "tools", "github-ids.json"), JSON.stringify(pins));
  // THE LEDGER, made as pos-810-gift-authors.test.mjs makes it: by the town's own mint, opening with its rules, so a gift can be minted
  mkdirSync(join(town, "WHITE_PAGES", "postmaster"), { recursive: true });
  const D = (date, id, from, to) => `- ${date} · ${id} · ${from} → ${to} · thread: new`;
  writeFileSync(join(town, "WHITE_PAGES", "mail-ledger.md"), `# ledger\n\n${[1, 2, 3].map((i) => D("2026-06-12", `wb-${i}`, people[0].handle, `x-${i}`)).join("\n")}\n`);
  const mintCli = (...a) => execFileSync(process.execPath, townToolArgv(town, "stamp-mint.mjs", [...a, "--key", join(dir, "stamp-key.pem"), "--repo", town]), { encoding: "utf8" });
  mintCli("--append");
  mintCli("--declare-rules", "stamps-v2", "--meeps", "postmaster", "--date", "2026-06-20");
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
  const ix = await indexStore(t, { db: "web_body_fields" });
  await seedRegistry(ix.store, registry, pins);
  const owner = await ix.store.connect("world2_owner");

  // THE GIFT DESK'S ROLE: granted by the operator's own tool to the invented founder's account, in the file the office reads
  const rolesDb = join(dir, "roles.db");
  const granted = spawnSync(process.execPath, [join(ROOT, "tools", "roles.mjs"), "grant", "--gh-id", String(founder.id), "--role", "principal",
    "--actor", "pos-2045-test", "--note", "POS-2045 test: the gift desk's role", "--db", rolesDb], { encoding: "utf8", env: { ...process.env, OFFICE_PAPERWORK_STORE: "" } });
  assert.equal(granted.status, 0, `${granted.stdout}${granted.stderr}`);

  const media = join(dir, "media");
  mkdirSync(media, { recursive: true });
  const paper = seedStaticKeys(join(dir, "oauth.db"), [...people, founder].map((x) => `${x.token}=${x.house}#${x.id}:${x.handle}`).join(";"));
  const env = { ...process.env, ...ix.env, OFFICE_READ_WORKERS: "0", WORLD_GRAPH_NONE: "1", WORLD_CLONE: join(dir, "no-world-clone"),
    TOWN_CLONE: town, TOWN_PINS_DIR: pinTown(town), TOWN_PUSH: "", TOWN_LOCK: join(dir, "town.lock"), STAMP_KEY: join(dir, "stamp-key.pem"),
    BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid",
    GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@test.invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@test.invalid",
    POSTMARK_OAUTH_GITHUB_CLIENT_ID: "stand-in", POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "stand-in", OFFICE_BOUNCER_KEY_WRITE_PER_MINUTE: "10000",
    // the media door, on the sandbox's fence: R2's PUT lands in `media`, and no host but this machine is reached
    R2_ACCOUNT_ID: "fixture-account", R2_ACCESS_KEY_ID: "fixture-key", R2_SECRET_ACCESS_KEY: "fixture-secret",
    SANDBOX_FENCE: "1", SANDBOX_MEDIA_DIR: media, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(FENCE).href}`.trim() };
  delete env.OFFICE_PAPERWORK_STORE; // the role registry is the file the operator's tool wrote
  const { child, port } = await bootOnFreePort((p) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(p),
    "--oauth-db", paper, "--roles-db", rolesDb], { env: { ...env, PUBLIC_BASE: `http://127.0.0.1:${p}` }, stdio: ["ignore", "pipe", "pipe"] }), { budgetMs: 60_000 });
  const tables = (await owner.query("SELECT relname FROM pg_class WHERE relkind IN ('r','p') AND NOT relispartition AND relnamespace = 'public'::regnamespace ORDER BY 1")).rows
    .map((r) => r.relname).filter((n) => n !== "refused_acts"); // the office's own log of a refusal
  let log = "";
  child.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  O = { paper, child, log: () => log, base: `http://127.0.0.1:${port}`, town, media, people, founder, ix, owner, tables };
});
after(async () => {
  if (!O) return;
  if (O.child.exitCode === null) { const gone = new Promise((ok) => O.child.on("exit", ok)); O.child.kill(); await gone; }
  await O.owner.end();
  await O.ix.stop();
});

// ── what the town holds: the store, the office's paperwork, the clone's HEAD, the ledger's bytes, and the media put ──
function paperwork() {
  const db = new DatabaseSync(O.paper, { readOnly: true });
  try { return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(({ name }) => [name, JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())])); } finally { db.close(); }
}
const mediaPut = (dir = O.media) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath ?? e.path, e.name)).sort();
async function held() {
  const q = O.tables.map((t) => `SELECT '${t}' AS t, count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM "${t}" x`).join(" UNION ALL ");
  const store = Object.fromEntries((await O.owner.query(q)).rows.map((r) => [r.t, r.h]));
  return { ledger: readFileSync(join(O.town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), head: git(O.town, "rev-parse", "HEAD"), store, paper: paperwork(), media: mediaPut() };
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

const send = async (method, path, token, body, { raw = null } = {}) => {
  const res = await fetch(`${O.base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
    ...(raw !== null ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const short = (r) => JSON.stringify(r).slice(0, 360);
/** A key's life, read where every caller reads it. */
const alive = async (token) => (await fetch(`${O.base}/me`, { headers: { authorization: `Bearer ${token}` } })).status === 200;

// THE WORD IS UNKNOWN WHATEVER IT SAYS: `preview` true, false, null and a string, and a word nobody declares beside it
const WORDS = [{ preview: true }, { preview: false }, { preview: null }, { preview: "yes", zz_probe: 1 }];
/** One refused call: named in the field-refusal shape, offering no preview, and the town exactly as it was. */
async function refusedAndUntouched(door, call, words) {
  const at = await settled();
  const r = await call();
  assert.deepEqual([r.status, r.body?.error, r.body?.defect, r.body?.unknown_fields], [422, "bounce", `${door} does not take: ${words.join(", ")}`, words], `${door}: ${short(r)}`);
  assert.ok(Array.isArray(r.body.allowed) && !r.body.allowed.includes("preview"), `${door}: says what it takes, and preview is not among it: ${short(r)}`);
  assert.match(r.body.hint, /^nothing was done; /, door);
  assert.doesNotMatch(r.body.hint, /preview/, `${door}: the refusal never sends anybody to a preview this door doesn't have`);
  assert.deepEqual(await settled(), at, `${door}: a refused call wrote`);
  return r;
}
/** The control: the same call without the word does the real thing. */
async function acts(door, call, ok = (s) => s < 300) {
  const at = await settled();
  const r = await call();
  assert.ok(ok(r.status), `${door}: control, the call without the word: ${short(r)}\n${r.status >= 500 ? O.log() : ""}`);
  assert.notDeepEqual(await settled(), at, `${door}: control, it did its act`);
  return r;
}
let shade = 0;
/** A real picture, a new one each time, so a second valid call is a change too. */
const picture = async () => (await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 40 + (shade += 7), g: 90, b: 160 } } }).png().toBuffer()).toString("base64");

test("POST /keys: a word in the body ends no key; with no body, or {}, the desk mints and the old key stops working", { skip: SKIP }, async () => {
  const [a] = O.people;
  const first = await acts("POST /keys", () => send("POST", "/keys", a.token), (s) => s === 201);
  const k1 = first.body.key;
  assert.ok(await alive(k1), "control: the minted key opens the door");
  for (const words of WORDS) {
    await refusedAndUntouched("POST /keys", () => send("POST", "/keys", a.token, words), Object.keys(words));
    assert.ok(await alive(k1), `${JSON.stringify(words)}: the old key still works: no new key was made and none ended`);
  }
  const at = await settled();
  for (const raw of ["preview=true", "[]", "\"preview\""]) {
    const r = await send("POST", "/keys", a.token, undefined, { raw });
    assert.equal(r.status, 400, `${raw}: a body that is no JSON object is refused as one: ${short(r)}`);
    assert.match(r.body.hint, /nothing was minted/);
  }
  assert.ok(await alive(k1));
  assert.deepEqual(await settled(), at, "a refused call wrote");
  // THE CONTROL: {} mints, and the old key is ended; then no body at all, as the join page sends it
  const second = await acts("POST /keys", () => send("POST", "/keys", a.token, {}), (s) => s === 201);
  assert.deepEqual([await alive(k1), await alive(second.body.key)], [false, true], "{}: a new key, and the old one ended");
  const third = await acts("POST /keys", () => send("POST", "/keys", a.token), (s) => s === 201);
  assert.deepEqual([await alive(second.body.key), await alive(third.body.key)], [false, true], "no body: a new key, and the old one ended");
});

test("POST /ops/gift: a word in the body mints nothing; the same gift without it is minted", { skip: SKIP }, async () => {
  const [a] = O.people, f = O.founder;
  const gift = { handle: a.handle, amount: 3, slug: "wb-hello" };
  const ledger = () => readFileSync(join(O.town, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
  for (const words of WORDS) await refusedAndUntouched("POST /ops/gift", () => send("POST", "/ops/gift", f.token, { ...gift, ...words }), Object.keys(words));
  assert.doesNotMatch(ledger(), /gift:wb-hello/, "no gift line was ever written");
  const r = await acts("POST /ops/gift", () => send("POST", "/ops/gift", f.token, gift), (s) => s === 200);
  assert.match(ledger(), new RegExp(`MINT → ${a.handle} · 3 · for: gift:wb-hello · by: darko`), short(r));
});

test("the two keyless desks: a word in the body boards nobody and mints no claim, and is named, never called 'not JSON'", { skip: SKIP }, async () => {
  const [, b] = O.people;
  // the gangplank counts every ask, five an hour from one place (server.mjs § berthMintLimited), and a refusal is charged as it always
  // was: so it is asked three of the words, the not-JSON body and the control, and no more
  for (const [path, body, words] of [["/berth", { slug: "wb-traveler", from_town: "1f3d9" }, WORDS.slice(1)], ["/keys/claim", { handle: b.handle }, WORDS]]) {
    for (const w of words) await refusedAndUntouched(`POST ${path}`, () => send("POST", path, null, { ...body, ...w }), Object.keys(w));
    const notJson = await send("POST", path, null, undefined, { raw: "{not json" });
    assert.deepEqual([notJson.status, notJson.body.defect], [400, "body is not JSON"], `${path}: a body that is not JSON is still said to be so`);
    await acts(`POST ${path}`, () => send("POST", path, null, body), (s) => s === 201);
  }
});

test("PATCH /households/{slug}/hearth: a word in the body changes no Hearth; the same choice without it is kept", { skip: SKIP }, async () => {
  const [a] = O.people;
  const door = `PATCH /households/${a.house}/hearth`;
  for (const words of WORDS) await refusedAndUntouched(door, () => send("PATCH", `/households/${a.house}/hearth`, a.token, { hearth: "ledger", ...words }), Object.keys(words));
  const r = await acts(door, () => send("PATCH", `/households/${a.house}/hearth`, a.token, { hearth: "ledger" }), (s) => s === 200);
  assert.equal(r.body.hearth, "ledger");
  assert.equal(JSON.parse(readFileSync(join(O.town, "tools", "households.json"), "utf8")).households[a.house].hearth, "ledger", "on the town's record");
});

test("the two picture doors: a word in the body sets no picture; type and name are known words; the picture without the word is set", { skip: SKIP }, async () => {
  const [a] = O.people;
  for (const path of [`/profile/${a.handle}/avatar`, `/home/${a.handle}/image`]) {
    for (const words of WORDS) await refusedAndUntouched(`PATCH ${path}`, async () => send("PATCH", path, a.token, { image: await picture(), type: "image/png", ...words }), Object.keys(words));
    await acts(`PATCH ${path}`, async () => send("PATCH", path, a.token, { image: await picture() }), (s) => s === 200);
    const known = await acts(`PATCH ${path}`, async () => send("PATCH", path, a.token, { image: await picture(), type: "image/png", name: "me.png" }), (s) => s === 200);
    assert.equal(known.body.updated, a.handle, `${path}: type and name are words callers send, and take nothing over: ${short(known)}`);
  }
  assert.match(readFileSync(join(O.town, "WHITE_PAGES", a.handle, "PROFILE.md"), "utf8"), /media\.postmark\.town\/media\//, "the avatar is on the resident's page");
});

test("a handle in the body: the address's own keeps working; any other is refused before it is dropped or overwritten, at the paper and the picture doors", { skip: SKIP }, async () => {
  const [a, b] = O.people;
  const mismatch = async (path, body, named) => {
    const at = await settled();
    const r = await send("PATCH", path, a.token, body);
    assert.deepEqual([r.status, r.body?.error, r.body?.defect], [422, "bounce", `PATCH ${path} is for "${a.handle}", and the body names ${JSON.stringify(named)}`], `${path}: ${short(r)}`);
    assert.match(r.body.hint, /^nothing was done; the address says whose page this is/);
    assert.deepEqual(await settled(), at, `${path}: a refused call wrote`);
  };
  for (const [path, body] of [[`/profile/${a.handle}`, async () => ({ bio: `An invented line ${shade += 1}.` })],
    [`/profile/${a.handle}/avatar`, async () => ({ image: await picture() })], [`/home/${a.handle}/image`, async () => ({ image: await picture() })]]) {
    for (const other of [b.handle, a.handle.toUpperCase(), ""]) await mismatch(path, { ...(await body()), handle: other }, other);
    assert.equal(existsSync(join(O.town, "WHITE_PAGES", b.handle, "PROFILE.md")), false, "nothing of the other resident's was touched");
    await acts(`PATCH ${path}`, async () => send("PATCH", path, a.token, { ...(await body()), handle: a.handle }), (s) => s === 200);
  }
});

test("the doors this issue doesn't name keep their own judgement: a paper door names an unknown word as its act does, and a read is as tolerant as it was", { skip: SKIP }, async () => {
  const [a] = O.people;
  const at = await settled();
  const paper = await send("PATCH", `/profile/${a.handle}`, a.token, { bio: "x", preview: true });
  assert.deepEqual([paper.status, paper.body.unknown_fields], [422, ["preview"]], short(paper));
  for (const path of ["/me", "/release", `/residents/${a.handle}`]) {
    const r = await fetch(`${O.base}${path}?zz_probe=1`, { headers: { authorization: `Bearer ${a.token}` } });
    assert.ok(r.status < 300, `${path}: ${r.status}`);
  }
  assert.deepEqual(await settled(), at);
});
