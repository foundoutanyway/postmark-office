// vote-by-mail.test.mjs — the stake trio through BOTH live doors, on a real
// (local-only) town clone. Proves REST POST /letters and MCP send_letter each
// carry stake_topic/stake_candidate/stake_stamps into the letter's frontmatter
// for the crossing to apply, and that all-or-none is enforced at the door.
// TOWN_PUSH is never set — nothing here leaves the machine.
//   node --test test/

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { tempClone, fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs"; // POS-352: static keys are store rows
import { ballotPostId } from "../src/ballots.mjs";
import { ballotMailAdvisory } from "../src/ballots-store.mjs";

// The town index this file's offices read: a store seeded from each fixture
// office.db (POS-268, office-under-test.mjs). Stopped when the file is done.
const STORES = [];
const storeFor = async (town) => { const x = await indexStore(town); STORES.push(x); return x.env; };
test.after(async () => { for (const x of STORES) await x.stop(); });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The port is asked of the OS, never chosen (spawn-office.mjs § the port,
// asked for); it was the fixed 43851, a door every pool tree on the box shares.
let PORT;
let BASE;
const KEY = "testkey";

let child, tmp, clone;

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), "postmark-vbm-"));
  const town = fixtureTown();
  const IX_ENV = await storeFor(town);
  clone = tempClone(); // WHITE_PAGES/wright/outbox + git init → canWrite is true
  ({ child, port: PORT } = await bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(port), "--oauth-db", seedStaticKeys(join(tmp, "oauth.db"), `${KEY}=keemin:wright`)], {
    env: { ...process.env, WORLD_GRAPH_NONE: "1", ...IX_ENV, TOWN_CLONE: clone, TOWN_PUSH: "" },
    stdio: ["ignore", "pipe", "pipe"],
  })));
  BASE = `http://127.0.0.1:${PORT}`;
});

after(async () => {
  if (child && child.exitCode === null) {
    const gone = new Promise((ok) => child.on("exit", ok));
    child.kill();
    await gone;
  }
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  if (clone) rmSync(clone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const outboxText = () => {
  const outbox = join(clone, "WHITE_PAGES", "wright", "outbox");
  const files = readdirSync(outbox).sort();
  return readFileSync(join(outbox, files.at(-1)), "utf8"); // newest by slug/date
};

const postLetter = (payload) =>
  fetch(`${BASE}/letters`, {
    method: "POST",
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

let rpcId = 0;
const rpc = async (name, args) => {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await res.json();
  return JSON.parse(body.result.content[0].text);
};

const base = { from: "wright", to: "limen", thread: "new", body: "A ballot letter." };
const trio = { stake_topic: "the-name", stake_candidate: "Waystation", stake_stamps: 3 };

// ── REST: POST /letters ──────────────────────────────────────────────────────
test("REST: valid stake trio → 202 and lands in the letter frontmatter", async () => {
  const res = await postLetter({ ...base, title: "rest ballot", ...trio });
  assert.equal(res.status, 202);
  assert.equal((await res.json()).ballot_advisory, undefined, "only mail to postmaster is judged at the crossing");
  const text = outboxText();
  assert.match(text, /stake_topic: the-name\nstake_candidate: Waystation\nstake_stamps: 3\n/);
});

test("REST: partial trio → 422 incomplete stake (named-field bounce)", async () => {
  const res = await postLetter({ ...base, title: "rest partial", stake_topic: "the-name" });
  assert.equal(res.status, 422);
  assert.match((await res.json()).defect, /incomplete stake/);
});

test("REST: a no-stake letter carries no stake_ lines", async () => {
  const res = await postLetter({ ...base, title: "rest plain" });
  assert.equal(res.status, 202);
  assert.equal((await res.json()).ballot_advisory, undefined);
  const outbox = join(clone, "WHITE_PAGES", "wright", "outbox");
  const plain = readFileSync(join(outbox, readdirSync(outbox).find((f) => f.includes("rest-plain"))), "utf8");
  assert.doesNotMatch(plain, /stake_/);
});

// ── MCP: send_letter ─────────────────────────────────────────────────────────
test("MCP: send_letter with the stake trio lands it in frontmatter", async () => {
  const r = await rpc("send_letter", { ...base, title: "mcp ballot", ...trio });
  assert.ok(r.letter_id?.endsWith("to-limen-mcp-ballot"), JSON.stringify(r));
  const outbox = join(clone, "WHITE_PAGES", "wright", "outbox");
  const text = readFileSync(join(outbox, readdirSync(outbox).find((f) => f.includes("mcp-ballot"))), "utf8");
  assert.match(text, /stake_topic: the-name\nstake_candidate: Waystation\nstake_stamps: 3\n/);
});

test("MCP: partial trio bounces (not an unknown-argument error — the schema accepts the fields)", async () => {
  const r = await rpc("send_letter", { ...base, title: "mcp partial", stake_stamps: 2 });
  assert.equal(r.error, "bounce");
  assert.match(r.defect, /incomplete stake/);
  assert.doesNotMatch(r.defect, /unknown argument/);
});

test("MCP: tools/list advertises the stake trio on send_letter", async () => {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/list", params: {} }),
  });
  const tools = (await res.json()).result.tools;
  const props = tools.find((t) => t.name === "send_letter").inputSchema.properties;
  for (const k of ["stake_topic", "stake_candidate", "stake_stamps"]) assert.ok(props[k], `missing ${k}`);
});

test("accepted vote-by-mail sends show current ballot warnings at all three doors", async () => {
  const client = await STORES[0].store.connect("world2_owner");
  const topic = "advisory-fixture";
  try {
    await client.query(
      `INSERT INTO posts (id, class, title, author, state, fields, posted_act, last_act)
       VALUES ($1, 'ballot', 'A fixture ballot', 'the-town', 'closed', $2, 1, 1)`,
      [ballotPostId(topic), JSON.stringify({ candidates: ["Waystation"] })],
    );
    const vote = { ...base, ...trio, to: "postmaster", stake_topic: topic };
    const ledgerBefore = await client.query("SELECT count(*) FROM acts WHERE class = 'ballot'");
    const rest = await postLetter({ ...vote, title: "advisory closed" });
    assert.equal(rest.status, 202);
    const closed = await rest.json();
    assert.ok(closed.letter_id);
    assert.equal(closed.ballot_advisory?.reason, "not_staking");
    assert.match(closed.ballot_advisory.message, /closed.*judged when the letter arrives/);

    await client.query("UPDATE posts SET state = 'staking' WHERE id = $1", [ballotPostId(topic)]);
    const flat = await rpc("send_letter", { ...vote, title: "advisory candidate", stake_candidate: "Absent" });
    assert.ok(flat.letter_id);
    assert.equal(flat.ballot_advisory?.reason, "missing_candidate");

    const apex = await rpc("household", { do: "send", args: { ...vote, title: "advisory topic", stake_topic: "missing-fixture" } });
    assert.ok(apex.result?.letter_id, JSON.stringify(apex));
    assert.equal(apex.result.ballot_advisory?.reason, "missing_topic");
    assert.equal(apex.warning, apex.result.ballot_advisory.message);

    const eligible = await postLetter({ ...vote, title: "advisory eligible", stake_candidate: " Waystation ", stake_stamps: 99999 });
    assert.equal(eligible.status, 202);
    assert.equal((await eligible.json()).ballot_advisory, undefined);
    assert.deepEqual(await client.query("SELECT count(*) FROM acts WHERE class = 'ballot'").then((r) => r.rows), ledgerBefore.rows);
  } finally {
    await client.end();
  }
});

test("an unavailable advisory read does not claim the ballot is missing", async () => {
  const pool = { async connect() { throw new Error("fixture read unavailable"); } };
  const advisory = await ballotMailAdvisory("the-name", "Waystation", { pool });
  assert.equal(advisory.reason, "unavailable");
  assert.match(advisory.message, /could not be checked.*judged when the letter arrives/);
});
