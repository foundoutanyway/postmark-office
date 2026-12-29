// web-doors-name-the-word-in-the-address.test.mjs — every web door that changes something refuses a word in its address, and names it (POS-1989).
//
// THE FAULT: a door that reads its call from the body dropped whatever stood in the web address, so `POST /world/apex?preview=true`
// did the real act and said nothing of the word. RULED for the household's door on 28 December 2026 (POS-1533) and for the
// others on 29 December (Darko: "yes").
//
// WHAT IS DRIVEN: one real office (src/server.mjs, spawned), and an HTTP request to it for every call here.
// WHAT IS READ: the town's signed ledger, the town clone's HEAD, every table of the store and every table of the office's own
// paperwork (its keys, berths and town log), before and after.
// THE DOORS COME FROM THE SERVER'S OWN SOURCE: every path it names is asked by every method that can change something. A door
// added to src/server.mjs, in the write tier or above it, reds here the day it takes a word in silence.
//
// FLIPS (each reds the named tests; restore with `git checkout HEAD -- <file>`):
//   · server.mjs § write tier: drop the one check                         → "each door", "every path"
//   · server.mjs § POST /world/apex, POST /town/apex: drop its check      → "each door", "every path"
//   · server.mjs § POST /berth, POST /keys/claim: drop its check          → "the two keyless desks", "every path"
//   · server.mjs: add a door above the tier that answers a POST           → "every path"
//   · one-contract.mjs § unknownNames: `k in declared`                    → "a name every object has"
//   · world-apex.mjs: either own check back to `k in declared`            → "a name every object has"
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/web-doors-name-the-word-in-the-address.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
const { PATCH_PAPER_DOORS, unknownNames } = await import("../src/one-contract.mjs");

let O = null;
const STAMPS = 400;
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 }).trim();

before(async () => {
  if (SKIP) return;
  const dir = tempDir("web-doors-address-word-");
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
  for (const f of readdirSync(join(town, "tools"))) // the committed bytes: the office pins the blob
    writeFileSync(join(town, "tools", f), readFileSync(join(town, "tools", f), "utf8").replaceAll("\r\n", "\n"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(join(dir, "stamp-key.pem"), pem);
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const people = ["wd-ash", "wd-birch", "wd-cedar", "wd-dogwood"].map((handle, i) => ({ handle, house: `${handle}-house`, id: 2_150_000_000 + i, token: `webdoors${i}` }));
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
  writeFileSync(join(town, "WHITE_PAGES", "ballot-colour.json"), JSON.stringify({ topic: "colour", title: "The colour vote", status: "staking", cap_per_household_per_candidate: 200, candidates: ["lumen", "vela"], notes: ["stakes are escrow"] }));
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
  const ix = await indexStore(t, { db: "web_doors_address_word" });
  await seedRegistry(ix.store, registry, pins);
  const { ingestLaw } = await import("./helpers/dev-target.mjs");
  await ingestLaw(ix.store, world);
  const owner = await ix.store.connect("world2_owner");
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (900, now() - interval '1 hour', now() + interval '11 hours', 'open')");
  await owner.query("INSERT INTO settlements (number, tag_sha, published_at) VALUES ($1, $2, now())", [newest + 1, git(world, "rev-parse", "HEAD")]);

  const { ingestBallotFiles } = await import("../src/ballots-store.mjs");
  await ingestBallotFiles(town, { hand: "keemin", env: { ...process.env, ...ix.env } });
  const { child, port } = await bootOnFreePort((p) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(p),
    "--oauth-db", seedStaticKeys(join(dir, "oauth.db"), people.map((x) => `${x.token}=${x.house}#${x.id}:${x.handle}`).join(";")), "--roles-db", join(dir, "roles.db")], {
    env: { ...process.env, ...ix.env, WORLD2_STANCE_URL: ix.store.url("stance_reader"), OFFICE_READ_WORKERS: "0", TOWN_CLONE: town, TOWN_PINS_DIR: pinTown(town), // this town signs with its own key
      TOWN_PUSH: "", TOWN_LOCK: join(dir, "town.lock"), STAMP_KEY: join(dir, "stamp-key.pem"),
      BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid", WORLD_CLONE: world, WORLD_GRAPH_ROWS: rowsFile, WORLD_STORE_DB: join(dir, "no-world.db"), VOICES_LOG: join(dir, "voices.jsonl"),
      WORLD_SINGLE_LOG: "1", TOWN_SINGLE_LOG: "1", WORLD_POSITIONS: "1", WORLD_MOVEMENT_V2: "1", WORLD_PRESENCE: "1", W2_PEN: "stance,hold,say,walk,frame,mark", W2_GUARDS: "1",
      PUBLIC_BASE: `http://127.0.0.1:${p}`, POSTMARK_OAUTH_GITHUB_CLIENT_ID: "stand-in", POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "stand-in",
      OFFICE_BOUNCER_KEY_WRITE_PER_MINUTE: "10000", OFFICE_BOUNCER_WORLD_WRITES_PER_HOUR: "10000" },
    stdio: ["ignore", "pipe", "pipe"],
  }), { budgetMs: 60_000 });
  const tables = (await owner.query("SELECT relname FROM pg_class WHERE relkind IN ('r','p') AND NOT relispartition AND relnamespace = 'public'::regnamespace ORDER BY 1")).rows
    .map((r) => r.relname).filter((n) => n !== "refused_acts" && n !== "law_projection"); // the office's own log of a refusal; and the law, which no act writes
  let log = ""; // the office's own log: a fault's reason is there, never in the answer
  child.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  O = { paper: join(dir, "oauth.db"), child, log: () => log, base: `http://127.0.0.1:${port}`, town, people, ix, owner, tables };
  // the office reads the law before the first act leans on it; a connection dropped while it loads is only "not yet"
  const lawRead = async () => { try { return (await (await fetch(`${O.base}/release`)).json()).law?.source === "law"; } catch { return false; } };
  for (let i = 0; i < 100 && !(await lawRead()); i++) await new Promise((r) => setTimeout(r, 200));
});
after(async () => {
  if (!O) return;
  if (O.child.exitCode === null) { const gone = new Promise((ok) => O.child.on("exit", ok)); O.child.kill(); await gone; }
  await O.owner.end();
  await O.ix.stop();
});

// ── what the town holds: the ledger's bytes, the clone's HEAD, every table of the store and of the office's paperwork ──
function paperwork() {
  const db = new DatabaseSync(O.paper, { readOnly: true });
  try { return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(({ name }) => [name, JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())])); } finally { db.close(); }
}
async function held() {
  const q = O.tables.map((t) => `SELECT '${t}' AS t, count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM "${t}" x`).join(" UNION ALL ");
  const store = Object.fromEntries((await O.owner.query(q)).rows.map((r) => [r.t, r.h]));
  return { ledger: readFileSync(join(O.town, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), head: git(O.town, "rev-parse", "HEAD"), store, paper: paperwork() };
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
const short = (r) => JSON.stringify(r).slice(0, 320);
const refused = (r, door, words) => assert.deepEqual([r.status, r.body.error, r.body.code, r.body.defect, r.body.unknown_fields],
  [422, "bounce", 422, `${door} does not take words in the web address: ${words.join(", ")}`, words], `${door}: ${short(r)}`);
const MARK = "alex-rowan/compact-reads-for-crowded-views";

test("each door: the word is refused by name with the body to use, nothing is written; the same call without it does its act", { skip: SKIP }, async () => {
  const [a, b, c, d] = O.people;
  const rows = [ // [the name its refusal says, method, path, whose key, a body that really acts]
    ["world", "POST", "/world/apex", a, { do: "stake", args: { mark: MARK, stamps: 2 } }],
    ["town", "POST", "/town/apex", b, { do: "stake", args: { mark: MARK, stamps: 2 } }],
    ["household", "POST", "/household", d, { do: "stake", args: { from: d.handle, pot: "keep", stamps: 1 } }],
    ["POST /world/stake", "POST", "/world/stake", c, { mark: MARK, stamps: 2 }],
    ["POST /world/unstake", "POST", "/world/unstake", c, { mark: MARK, stamps: 1 }],
    ["POST /world/marks", "POST", "/world/marks", c, { slug: "a-post", kind: "sited", at: { x: 41500, y: 41000 }, extent: { w: 2, h: 2 }, body: "An invented post.", stamps: 1 }],
    ["POST /votes/stake", "POST", "/votes/stake", d, { from: d.handle, topic: "colour", candidate: "lumen", stamps: 1 }],
    ["POST /letters", "POST", "/letters", a, { from: a.handle, to: b.handle, title: "An invented letter", body: "Hello." }],
    [`PATCH /profile/${a.handle}`, "PATCH", `/profile/${a.handle}`, a, { bio: "An invented line." }],
    ["POST /world/walks", "POST", "/world/walks", a, { mark_id: MARK }],
    ["POST /world/notes", "POST", "/world/notes", b, { body: "An invented note." }],
    ["POST /world/say", "POST", "/world/say", b, { text: "An invented line." }],
  ];
  for (const [door, method, path, p, body] of rows) {
    const at = await settled();
    const r = await send(method, `${path}?preview=true&handle=x&preview=false`, p.token, body);
    refused(r, door, ["preview", "handle"]);
    assert.match(r.body.hint, /^nothing was done; send them in the JSON body instead/, door);
    assert.deepEqual(await settled(), at, `${door}: a refused call wrote`);
    const real = await send(method, path, p.token, body);
    assert.ok(real.status < 300, `${door}: control, the same call without the word: ${short(real)}`);
    assert.notDeepEqual(await settled(), at, `${door}: control, it did its act`);
  }
});

test("the two keyless desks refuse it too: no berth and no key is minted", { skip: SKIP }, async () => {
  const [a] = O.people;
  for (const [path, body] of [["/berth", { slug: "wd-traveler" }], ["/keys/claim", { handle: a.handle }]]) {
    const at = await settled();
    refused(await send("POST", `${path}?preview=true`, null, body), `POST ${path}`, ["preview"]);
    assert.deepEqual(await settled(), at, `${path}: a refused call wrote`);
    const real = await send("POST", path, null, body);
    assert.equal(real.status, 201, `${path}: control: ${short(real)}`);
    assert.notDeepEqual(await settled(), at, `${path}: control, it minted`);
  }
});

/** Every path src/server.mjs names, in a literal or a pattern, with an invented name where a pattern takes one. */
function pathsOfTheServer(handle, house) {
  const src = readFileSync(join(ROOT, "src", "server.mjs"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const literal = [...src.matchAll(/path === "(\/[^"]*)"/g)].map((m) => m[1]);
  const pattern = [...src.matchAll(/\/\^((?:\\\/|[^/\n])+?)\$\/\.(?:exec|test)\(path\)/g)].map((m) => m[1].replaceAll("\\/", "/"));
  const named = pattern.map((p) => p.replace(/\(?\[[^\]]+\]\+\)?|\(\.\+\)/g, p.startsWith("/households/") ? house : handle).replace(/[()]/g, ""));
  return { paths: [...new Set([...literal, ...named, ...PATCH_PAPER_DOORS.map((d) => `/${d}/${handle}`)])], patterns: pattern.length };
}
test("every path the server names, by every method that can change something: a word in the address is refused, or there is no such act; never done", { skip: SKIP }, async () => {
  const [p] = O.people;
  const { paths, patterns } = pathsOfTheServer(p.handle, p.house);
  for (const known of ["/letters", "/world/hold", "/residency", "/households", "/fund/verify", "/media", "/keys", "/ops/gift", "/berth", `/profile/${p.handle}/avatar`, `/home/${p.handle}/image`, `/window/${p.handle}`, `/address-fields/${p.handle}`, `/households/${p.house}/settings`, `/households/${p.house}/hearth`])
    assert.ok(paths.includes(known), `control: the source was read, and ${known} is in it`);
  assert.ok(paths.length > 60 && patterns > 10, `${paths.length} paths, ${patterns} patterns`);
  const at = await settled();
  const silent = [];
  for (const path of paths) for (const method of ["POST", "PATCH", "PUT", "DELETE"]) for (const token of [p.token, null]) {
    if (path === "/mcp") continue; // the connector: JSON-RPC, whose words ride its own body (server.mjs § wordsInAddress)
    const r = await send(method, `${path}?zz_probe=1`, token, {});
    const named = r.status === 422 && r.body.unknown_fields?.[0] === "zz_probe" && /does not take words in the web address: zz_probe$/.test(r.body.defect);
    if (!(named || r.status === 405 || (token === null && r.status === 401))) silent.push(`${method} ${path} ${token ? "with a key" : "with none"}: ${r.status} ${r.body.defect ?? short(r)}`);
  }
  assert.deepEqual(silent, [], "a door took a word in its web address and did not name it: ask § wordsInAddress there");
  assert.deepEqual(await settled(), at, "one of them wrote");
});

test("a picture sent as its own body keeps by in the address, and only by; sent as JSON, by belongs in the body", { skip: SKIP }, async () => {
  const [p] = O.people;
  const raw = async (query) => { const res = await fetch(`${O.base}/media${query}`, { method: "POST", headers: { authorization: `Bearer ${p.token}`, "content-type": "image/png" }, body: Buffer.from("not a picture") }); return { status: res.status, body: await res.json() }; };
  const at = await settled();
  const other = await raw(`?by=${p.handle}&preview=true`);
  assert.deepEqual([other.status, other.body.defect], [422, "this upload does not take: preview"], "the door's own words, as before");
  const by = await raw(`?by=${p.handle}`);
  assert.doesNotMatch(String(by.body.defect), /web address|does not take/, `by is taken: what it says is about the picture: ${short(by)}`);
  refused(await send("POST", `/media?by=${p.handle}`, p.token, { image_url: "https://pictures.test/a.png" }), "POST /media", ["by"]);
  assert.deepEqual(await settled(), at);
});

test("a name every object has is a word like any other: in the address, inside a world act, and in the one check both use", { skip: SKIP }, async () => {
  const [p] = O.people;
  assert.deepEqual(unknownNames({ constructor: 1, toString: 1, mark: 1, nonce: 1 }, { mark: {} }, ["nonce"]), ["constructor", "toString"]);
  const at = await settled();
  refused(await send("POST", "/letters?constructor=1&__proto__=1", p.token, {}), "POST /letters", ["constructor", "__proto__"]);
  for (const word of ["constructor", "toString", "hasOwnProperty"]) {
    const act = await send("POST", "/world/apex", p.token, { do: "stake", args: { mark: MARK, stamps: 1, [word]: "x" } });
    assert.deepEqual([act.status, act.body.unknown_fields], [422, [word]], `${word}: ${short(act)}`);
    const { dispatchCreatureVerb } = await import("../src/world-apex.mjs");
    const creature = await dispatchCreatureVerb("offer", { args: { creature: "x/y", [word]: "x" } }, null, { door: () => { throw new Error("the creature's door was reached"); } });
    assert.ok(creature.code === 422 && creature.defect.endsWith(`does not take: ${word}`), `${word}: ${short(creature)}`);
  }
  assert.deepEqual(await settled(), at, "a refused act wrote");
});

test("a read is as tolerant as it was: a GET with a word it doesn't know answers", { skip: SKIP }, async () => {
  const [p] = O.people;
  for (const path of ["/world/apex", "/town/apex", "/household", "/votes", `/residents/${p.handle}`, "/release"]) {
    const res = await fetch(`${O.base}${path}?zz_probe=1`, { headers: { authorization: `Bearer ${p.token}` } });
    assert.equal(res.status, 200, `GET ${path}: ${(await res.text()).slice(0, 200)}`);
  }
});
