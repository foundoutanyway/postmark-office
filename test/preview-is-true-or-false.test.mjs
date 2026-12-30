// preview-is-true-or-false.test.mjs — a declared `preview` that isn't a boolean is refused, and nothing is written (POS-1532).
// suite-file-timeout: 600000
//
// THE FAULT, as the review of office #1425 first wrote it (finding C): "`preview: "true"` inside `args` passes both checks
// before it: the field judge looks only at names, and `validateArgs` checks only top-level types. So the call goes on to stake,
// buy room or unstake." Reproduced through every door on release/2026-w52.12, and on the world's stake, unstake, leave-mark
// and spark besides: a resident who asked for a preview had stamps staked, or burned on a parcel room.
//
// WHAT IS DRIVEN: one real office (src/server.mjs, spawned), and an HTTP request to it for every call here. Nothing is called
// in process, since a test one layer below the doors proves only the layer (the same review, finding B).
//
// WHAT IS READ: the town's signed ledger, the town clone's HEAD and every table of the store, before and after. Never the
// answer's own word that nothing was written.
//
// THE ACTS COME FROM THE RUNNING SCHEMAS (DECLARING below), never from a list here: an act that grows a `preview` is
// refused-tested the day it does, and "every act that declares preview has a real call here" reds until CALLS says how to
// make one, so its dry run and its real act are tested too.
//
// FLIPS (each reds the named tests; restore with `git checkout HEAD -- <file>`):
//   · one-contract.mjs § judgeActFields: drop the previewRefusal lines  → the household and town acts, and the plain routes, red
//   · world-apex.mjs § Stage ②: drop the previewRefusal lines           → the world acts red at the world door's two skins, and only there
//   · one-contract.mjs § previewRefusal: let null through               → every act's test reds on null
//   · one-contract.mjs § JUDGES_ITS_OWN_PREVIEW: empty the set          → "the two acts that refused it already" reds
//   · household-apex.mjs: drop the two lines that compare the two previews → every "two previews" row reds, and nothing else
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --import ./test/helpers/world-pins-env.mjs --test test/preview-is-true-or-false.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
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

process.env.WORLD_APEX = "1"; // read at import, as the spawned office reads it
process.env.IDEA_POSTS = "1";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = NO_TOWN || NO_WORLD || false;
const { TOOLS } = await import("../src/mcp.mjs");
const { APEX_ONLY_FIELDS, HOUSEHOLD_DISPATCHABLE, HOUSEHOLD_OFFERED, householdDispatchToolFor } = await import("../src/household-apex.mjs");
const { TOWN_DISPATCHABLE, townDispatchToolFor } = await import("../src/town-apex.mjs");
const { DISPATCHABLE, dispatchToolFor } = await import("../src/world-apex.mjs");
const { ROUTE_ACTS } = await import("../src/one-contract.mjs");

// ── the acts that declare `preview`, from the schemas the doors judge by ────
const flat = Object.fromEntries(TOOLS.map((t) => [t.name, t.inputSchema?.properties ?? {}]));
const fieldsOf = { household: (act) => APEX_ONLY_FIELDS[act]?.properties ?? flat[householdDispatchToolFor(act)],
  town: (act) => flat[townDispatchToolFor(act)], world: (act) => flat[dispatchToolFor(act)] };
const toolOf = { household: householdDispatchToolFor, town: townDispatchToolFor, world: dispatchToolFor };
const DECLARING = Object.entries({ household: [...HOUSEHOLD_DISPATCHABLE, ...HOUSEHOLD_OFFERED], town: TOWN_DISPATCHABLE, world: DISPATCHABLE })
  .flatMap(([door, acts]) => acts.filter((act) => fieldsOf[door](act)?.preview).map((act) => ({ door, act, tool: toolOf[door](act) })));

/** Values that were sent and are not a boolean: all of them at the connector, one of each kind at an act's other doors (a call
 *  at the world door reads the whole World, about a second each, and this file must stay well inside its time cap). */
const WRONG = ["true", "false", "yes", "", 1, 0, null, {}, []];
const WRONG_ELSEWHERE = ["true", "", 1, null];
const REFUSED = "preview is true or false";

// ── the office, and the town behind it ──────────────────────────────────────
const HOUSES = 40;
const STAMPS = 400;
let O = null;
const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 }).trim();

before(async () => {
  if (SKIP) return;
  const dir = tempDir("preview-true-or-false-");
  // THE WORLD: the pinned clone's commit, blessed here, so the newest blessing the doors find is the one its pins are read at
  const world = standinClone("world", worldClone(), join(dir, "world"));
  git(world, "checkout", "-q", "-B", "main"); // CI's pinned clone has no local branch, so a clone of it has no main to read
  const newest = Math.max(0, ...git(world, "tag", "-l", "settlement/S*").split("\n").map((t) => Number(t.slice(12))).filter(Number.isInteger));
  git(world, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "tag", "-a", `settlement/S${newest + 1}`, "-m", "fixture", "HEAD");
  const rowsFile = join(dir, "world-rows.json");
  execFileSync(process.execPath, [join(ROOT, "src", "world-hydrate.mjs"), "--world", world, "--no-db", "--rows-out", rowsFile, "--no-gexf", "--no-lints"], { stdio: "ignore" });
  // The live World's resident affords `spark`; the pinned one is older and does not. The affordance is added as the World
  // declares the rest, so the act is reached through its door. A pin that affords it already is left alone.
  const rows = JSON.parse(readFileSync(rowsFile, "utf8"));
  const resident = rows.nodes.find((n) => n.id === "the-town/resident");
  const props = JSON.parse(resident.props);
  if (!props.actions.some((a) => a.action === "spark")) props.actions.push({ action: "spark", residue: "the-town/spark" });
  resident.props = JSON.stringify(props);
  writeFileSync(rowsFile, JSON.stringify(rows));

  // THE TOWN: the town's own tools, a pen of its own, a really signed ledger. Invented residents, one house each; "wright" is a
  // handle the town's word (declare-stance-on, as: "town") is spoken by.
  const town = join(dir, "town");
  mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
  copyTownTools(townClone(), town);
  seedLetterFields(town);
  for (const { name: f } of readdirSync(join(town, "tools"), { withFileTypes: true }).filter((e) => e.isFile())) // the committed bytes: a Windows checkout may hold CRLF, and the office pins the blob; a town may keep a folder here
    writeFileSync(join(town, "tools", f), readFileSync(join(town, "tools", f), "utf8").replaceAll("\r\n", "\n"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(join(dir, "stamp-key.pem"), pem);
  writeFileSync(join(town, "tools", "stamp-pubkey.pem"), publicKey.export({ type: "spki", format: "pem" }));
  const people = Array.from({ length: HOUSES }, (_, i) => ({ handle: i ? `pv-${i}` : "wright", house: `pv-house-${i}`, id: 2_100_000_000 + i, token: `previewkey${i}` }));
  const registry = { schema_version: 1, households: Object.fromEntries(people.map((p) => [p.house,
    { name: p.house, accounts: [{ login: p.house, id: p.id }], residents: [p.handle], since: "2026-11-02", declared_by: p.handle }])) };
  const pins = Object.fromEntries(people.map((p) => [p.handle, { login: p.house, id: p.id }]));
  writeFileSync(join(town, "tools", "households.json"), JSON.stringify(registry));
  writeFileSync(join(town, "tools", "github-ids.json"), JSON.stringify(pins));
  writeFileSync(join(town, "WHITE_PAGES", "pot-keep.json"), JSON.stringify({ pot: "keep", status: "open", title: "a need", beneficiary: "keeper",
    target_usd_per_epoch: 100, epoch_cadence: "monthly", received_usd: 0, close: "epoch" }));
  writeFileSync(join(town, "WHITE_PAGES", "ballot-colour.json"), JSON.stringify({ topic: "colour", title: "The colour vote", status: "staking",
    cap_per_household_per_candidate: 200, candidates: ["lumen", "vela"], notes: ["stakes are escrow"] }));
  const mint = await import(pathToFileURL(join(town, "tools", "stamp-mint.mjs")));
  mint.appendSigned(town, people.map((p) => mint.giftLine({ date: "2026-11-03", handle: p.handle, n: STAMPS, slug: "seed", by: "the-town" })), pem);
  git(town, "init", "-q");
  git(town, "config", "core.autocrlf", "false");
  git(town, "add", "-A");
  git(town, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", "fixture town");

  // THE STORE: the town's index, its registry, the open window, the World's law, and the ballot from its file
  const t = emptyTown();
  setMeta(t, "as_of", git(town, "rev-parse", "HEAD"));
  for (const p of people) {
    put(t, "stamps", { handle: p.handle, balance: STAMPS, mint_count: STAMPS, staked: 0 });
    put(t, "residents", { handle: p.handle, json: JSON.stringify({ handle: p.handle, is_office: false, last_active: null,
      address: { data: { since: "2026-11-02", joined: "2026-11-02", github: p.house }, body: `# ${p.handle}` } }) });
  }
  const ix = await indexStore(t, { db: "preview_true_or_false" });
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
    env: { ...process.env, ...ix.env, WORLD2_STANCE_URL: ix.store.url("stance_reader"), OFFICE_READ_WORKERS: "0", TOWN_CLONE: town, TOWN_PUSH: "", TOWN_LOCK: join(dir, "town.lock"), STAMP_KEY: join(dir, "stamp-key.pem"),
      BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid", WORLD_CLONE: world, WORLD_GRAPH_ROWS: rowsFile, WORLD_STORE_DB: join(dir, "no-world.db"), VOICES_LOG: join(dir, "voices.jsonl"),
      WORLD_SINGLE_LOG: "1", TOWN_SINGLE_LOG: "1", WORLD_POSITIONS: "1", WORLD_MOVEMENT_V2: "1", WORLD_PRESENCE: "1", W2_PEN: "stance,hold,say,walk,frame,mark", W2_GUARDS: "1",
      OFFICE_BOUNCER_KEY_WRITE_PER_MINUTE: "10000", OFFICE_BOUNCER_WORLD_WRITES_PER_HOUR: "10000" },
    stdio: ["ignore", "pipe", "pipe"],
  }), { budgetMs: 60_000 });
  const tables = (await owner.query("SELECT relname FROM pg_class WHERE relkind IN ('r','p') AND NOT relispartition AND relnamespace = 'public'::regnamespace ORDER BY 1")).rows
    .map((r) => r.relname).filter((n) => n !== "refused_acts" && n !== "law_projection"); // the office's own log of a refusal; and the law, which no act writes
  O = { child, base: `http://127.0.0.1:${port}`, town, people, ix, owner, tables };
  // the office reads the law it was given before the first act leans on it
  for (let i = 0; i < 100 && (await (await fetch(`${O.base}/release`)).json()).law?.source !== "law"; i++) await new Promise((r) => setTimeout(r, 200));
});
after(async () => {
  if (!O) return;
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

// ── the doors, each an HTTP request to the running office ───────────────────
const post = async (p, path, body, headers = {}) => {
  const res = await fetch(`${O.base}${path}`, { method: "POST", headers: { authorization: `Bearer ${p.token}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return res.json();
};
const mcp = async (p, name, args) => {
  const r = await post(p, "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, { accept: "application/json, text/event-stream" });
  return JSON.parse(r.result.content[0].text);
};
const APEX_PATH = { household: "/household", town: "/town/apex", world: "/world/apex" };
/** Every door an act is reached by. `flatTool`: the delisted flat verb, whose own validator speaks first, in its own words. */
function doorsOf({ door, act, tool }) {
  const routes = Object.entries(ROUTE_ACTS).filter(([r, s]) => s.tool === tool && r.startsWith("POST ") && !r.includes("{")).map(([r]) => r.slice(5));
  return [
    { name: `connector, ${door}`, send: (p, a) => mcp(p, door, { do: act, args: a }) },
    { name: `POST ${APEX_PATH[door]}`, send: (p, a) => post(p, APEX_PATH[door], { do: act, args: a }) },
    ...(door === "household" ? [{ name: "POST /household, preview beside do", send: (p, { preview, ...a }) => post(p, "/household", { do: act, args: a, ...(preview === undefined ? {} : { preview }) }) }] : []),
    ...routes.map((path) => ({ name: `POST ${path}`, send: (p, a) => post(p, path, a) })),
    ...(tool && TOOLS.some((t) => t.name === tool) && door !== "household" ? [{ name: `connector, flat ${tool}`, flatTool: true, send: (p, a) => mcp(p, tool, a) }] : []),
  ];
}

// ── one real call of each act: what makes it an act and not a refusal ───────
let n = 0;
let house = 1;
const next = () => { const p = O.people[house++]; assert.ok(p, "out of invented houses: raise HOUSES"); return p; };
const MARK = "alex-rowan/compact-reads-for-crowded-views"; // a published idea mark in the pinned World: something to stake on, never written to
const staked = async (p) => { const r = await mcp(p, "town", { do: "stake", args: { mark: MARK, stamps: 50 } }); assert.equal(r.error, undefined, JSON.stringify(r).slice(0, 300)); return p; };
const spend = () => ({ mark: MARK, stamps: 2 });
/** `<door> <act>` → who calls it (`who`, else the next house; `each`: a new house at every door, for an act a house does once) and with what.
 *  `also`: another form of the same act, written by another road. */
const CALLS = {
  "household stake": { args: (p) => ({ from: p.handle, pot: "keep", stamps: 2 }) },
  "household buy-parcel-room": { each: true, args: (p) => ({ from: p.handle }) },
  "household stake-vote": { args: (p) => ({ from: p.handle, topic: "colour", candidate: "lumen", stamps: 1 }) },
  "household declare-stance-on": { who: () => O.people[0], args: () => ({ on: MARK, stance: "neutral", as: "town" }) },
  "town stake": { args: spend },
  "town unstake": { who: () => staked(next()), args: spend },
  "world stake": { args: spend },
  "world unstake": { who: () => staked(next()), args: spend },
  "world leave-mark": { args: () => ({ slug: `lamp-${++n}`, kind: "sited", at: { x: 41000 + 10 * n, y: 41000 }, extent: { w: 2, h: 2 }, body: `lamp ${n}`, stamps: 1 }),
    also: { form: "made into hands, to:", args: (p) => ({ slug: `cup-${++n}`, kind: "thing", body: `cup ${n}`, to: p.handle }) } },
  "world spark": { args: () => ({ recounting: `A walk by the water, the ${++n}th`, experienced_at: "2026-11-20T10:00:00.000Z", at: { x: 42000 + 300 * n, y: 52000 }, put_forward: 1 }) },
};
const inner = (r) => r?.result ?? r;
const short = (r) => JSON.stringify({ error: r?.error, code: r?.code, defect: r?.defect, hint: r?.hint, preview: inner(r)?.preview });

test("every act that declares preview has a real call here, so none is tested by its refusal alone", () => {
  // the acts were found by walking the doors' menus: every schema that declares a preview is reached by one of them
  const schemas = [...Object.keys(APEX_ONLY_FIELDS).filter((a) => APEX_ONLY_FIELDS[a].properties?.preview), ...Object.keys(flat).filter((t) => flat[t].preview)];
  assert.ok(schemas.length > 0, "control: some schema declares preview");
  assert.deepEqual(schemas.filter((s) => !DECLARING.some((d) => d.act === s || d.tool === s)), [], "a schema declares preview and no act here was found for it");
  assert.deepEqual(DECLARING.map((d) => `${d.door} ${d.act}`).filter((k) => !CALLS[k]), [], "an act grew a preview: say in CALLS how its real act is made");
  for (const d of DECLARING) assert.equal(fieldsOf[d.door](d.act).preview.type, "boolean", `${d.door} ${d.act}'s card says true or false`);
});

const forms = (d) => { const call = CALLS[`${d.door} ${d.act}`]; return [[d, call], ...(call?.also ? [[d, call.also]] : [])]; };
for (const [d, call] of DECLARING.flatMap(forms)) {
  test(`${d.door} { do: "${d.act}" }${call?.form ? ` (${call.form})` : ""} · at every door a preview that isn't true or false is refused and writes nothing; true writes nothing; the act writes`, { skip: SKIP }, async () => {
    let p = await (call?.who ?? next)();
    const args = () => call?.args(p) ?? {};
    let at = await settled();
    for (const [i, door] of doorsOf(d).entries()) {
      if (i && call?.each) p = next();
      // the behaviour first, so a red names the write; the refusal's words after
      const heard = [];
      for (const v of i || call?.form ? WRONG_ELSEWHERE : WRONG) heard.push([v, await door.send(p, { ...args(), preview: v })]);
      const now = await settled();
      const moved = [...(now.ledger !== at.ledger ? [`the ledger (${now.ledger.slice(at.ledger.length).trim().split("\n").length} lines)`] : []), ...(now.head !== at.head ? ["the town's HEAD"] : []),
        ...O.tables.filter((t) => now.store[t] !== at.store[t])];
      assert.deepEqual(moved, [], `${door.name}: a preview that was not a boolean ran the real act: ${heard.filter(([, r]) => !r.error).map(([v]) => JSON.stringify(v)).join(", ")}`);
      for (const [v, r] of heard) {
        assert.equal(r.error, "bounce", `${door.name}, preview: ${JSON.stringify(v)}: ${short(r)}`);
        assert.match(r.defect, door.flatTool ? /^argument "preview" should be a boolean/ : new RegExp(`^${REFUSED}$`), `${door.name}, preview: ${JSON.stringify(v)}`);
      }
      if (!call) continue; // a new act: the test above names it
      const dry = await door.send(p, { ...args(), preview: true });
      assert.equal(inner(dry).preview, true, `${door.name}, preview: true: ${short(dry)}`);
      assert.deepEqual(await settled(), now, `${door.name}: preview: true wrote`);
      // CONTROL: the same call without preview is the act, and what is watched above sees it land
      const real = await door.send(p, args());
      assert.equal(real.error, undefined, `${door.name}: the control did not act: ${short(real)}`);
      at = await settled();
      assert.notDeepEqual(at, now, `${door.name}: the control wrote nothing, so this test can't tell a write`);
    }
  });
}

// ── two previews in one call (the review of office #1723, finding 1) ─────────
//
// POST /household takes `preview` beside do and inside `args`, and the one in `args` won in silence: `true` beside do with
// `false` in args staked, voted, and burned the price of a parcel room. Every other door refuses a `preview` beside do. The
// two acts that judge their own preview saw only the one in `args`, so `"true"` beside do got past them too.
// The purse is the ledger's own fold, so a ledger with the same bytes is the same purse.
for (const d of DECLARING.filter((x) => x.door === "household")) {
  const own = ["stake_vote", "world_declare_stance"].includes(d.tool); // on the rest a wrong value beside do is refused before args is read
  for (const [beside, inArgs] of [[true, false], [false, true], ...(own ? [["true", false], ["true", true]] : [])]) {
    test(`two previews · POST /household { do: "${d.act}" }, ${JSON.stringify(beside)} beside do and ${JSON.stringify(inArgs)} in args: refused, naming both, and nothing is written`, { skip: SKIP }, async () => {
      const call = CALLS[`household ${d.act}`];
      const p = await (call.who ?? next)();
      const at = await settled();
      const r = await post(p, "/household", { do: d.act, preview: beside, args: { ...call.args(p), preview: inArgs } });
      assert.deepEqual(await settled(), at, `a call that asked for a preview acted: ${short(r)}`);
      assert.deepEqual([r.error, r.code, r.defect, r.hint], ["bounce", 422, REFUSED, `got ${JSON.stringify(beside)} beside do and ${JSON.stringify(inArgs)} in args — nothing was written`]);
    });
  }
}

test("two previews that agree are one: true twice previews and writes nothing", { skip: SKIP }, async () => {
  const p = next();
  const at = await settled();
  const r = await post(p, "/household", { do: "stake", preview: true, args: { from: p.handle, pot: "keep", stamps: 2, preview: true } });
  assert.equal(inner(r).preview, true, short(r));
  assert.deepEqual(await settled(), at);
});

test("preview: false is the act, as an absent one is", { skip: SKIP }, async () => {
  const p = next();
  const at = await settled();
  const r = await mcp(p, "household", { do: "stake", args: { from: p.handle, pot: "keep", stamps: 2, preview: false } });
  assert.equal(r.error, undefined, short(r));
  assert.notEqual((await settled()).ledger, at.ledger);
});

test("args sent as a JSON string is judged the same", { skip: SKIP }, async () => {
  const p = next();
  const at = await settled();
  for (const [door, act, args] of [["household", "stake", { from: p.handle, pot: "keep", stamps: 2, preview: "true" }], ["world", "stake", { ...spend(), preview: "true" }]]) {
    const r = await mcp(p, door, { do: act, args: JSON.stringify(args) });
    assert.equal(r.defect, REFUSED, `${door}: ${short(r)}`);
  }
  assert.deepEqual(await settled(), at);
});

test("the two acts that refused it already answer in their own words, with their card, as before", { skip: SKIP }, async () => {
  const [T, p] = [O.people[0], next()];
  const vote = await mcp(p, "household", { do: "stake-vote", args: { ...CALLS["household stake-vote"].args(p), preview: "true" } });
  assert.deepEqual([vote.code, vote.defect, vote.hint, vote.did], [422, REFUSED, "preview: true asks what the stake would do and writes nothing", "stake-vote"]);
  const word = await mcp(T, "household", { do: "declare-stance-on", args: { ...CALLS["household declare-stance-on"].args(), preview: "true" } });
  assert.deepEqual([word.code, word.defect, word.hint, word.did], [422, REFUSED, 'got "true" — nothing was written', "declare-stance-on"]);
  // and their own order: a vote from someone else's resident is refused for that first, whatever its preview says
  const other = await mcp(p, "household", { do: "stake-vote", args: { ...CALLS["household stake-vote"].args(T), preview: "true" } });
  assert.match(other.defect, /is not one of your residents/);
});
