// ops-read-answers-less.test.mjs — an operations read answers less without a key (POS-429).
//
//   node --test test/ops-read-answers-less.test.mjs
//
// THE LAW: `GET /ops/store-txn` answers the fields named below and no others, in every minute it lists; the office's own file,
// telemetry/store-txn-<port>.json, holds the whole record, and the box's sentinel reads that.
//
// The office here is a real one over a real throwaway Postgres, asked over its real route. Its watch looks once a minute; a helper
// loaded beside the server lets the test ask for a look now. THE FLIP: answer `storeTxnWatch.read()` in server.mjs → the route's test is red.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

import { fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { stateFileFor, webAnswer } from "../src/store-txn-watch.mjs";
import { classifyStoreHealth } from "../tools/site-sentinel.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TMP = mkdtempSync(join(tmpdir(), "ops-read-"));
const CLEANUP = [() => rmSync(TMP, { recursive: true, force: true })];
after(async () => { for (const f of CLEANUP.reverse()) await f(); });

// ── what the web may be told, and nothing else ──────────────────────────────
const TOP = ["calm_at", "judged_on", "last_minute", "minutes", "started_at", "stuck_after_s", "worst_24h"];
const MINUTE = ["at", "looked", "sessions", "stuck", "stuck_sessions"];
const SESSION = ["idle_s", "state", "xact_s"];
const within = (row, allowed, where) => { for (const k of Object.keys(row)) assert.ok(allowed.includes(k), `${where} answers "${k}", which is not on the list`); };
function onlyTheList(body) {
  assert.deepEqual(Object.keys(body).sort(), TOP);
  for (const [where, m] of [["last_minute", body.last_minute], ["worst_24h", body.worst_24h], ...body.minutes.map((m, i) => [`minutes[${i}]`, m])]) {
    if (m == null) continue;
    within(m, MINUTE, where);
    for (const s of m.stuck_sessions ?? []) within(s, SESSION, `${where}.stuck_sessions`);
    for (const n of Object.values(m.sessions ?? {})) assert.equal(typeof n, "number", `${where}.sessions counts`);
  }
}

test("the route answers the list and no more; the file holds the whole record, and the sentinel reads it and says how long", async () => {
  const ix = await indexStore(fixtureTown(), { db: "ops_read_answers_less", own: true });
  CLEANUP.push(() => ix.stop());
  const helper = join(TMP, "look-now.mjs");
  writeFileSync(helper, `import { storeTxnWatch } from ${JSON.stringify(pathToFileURL(join(ROOT, "src", "store-txn-watch.mjs")).href)};
process.on("message", async () => { await storeTxnWatch.tick(); process.send("looked"); });\n`);
  const office = await bootOnFreePort((port) => spawn(process.execPath, ["--import", pathToFileURL(helper).href, join(ROOT, "src", "server.mjs"),
    "--port", String(port), "--oauth-db", join(TMP, "oauth.db"), "--roles-db", join(TMP, "roles.db")], {
    env: { ...process.env, ...ix.env, OFFICE_READ_WORKERS: "0", WORLD_GRAPH_NONE: "1", OFFICE_KEYS: "",
      TOWN_CLONE: join(TMP, "no-clone"), WORLD_CLONE: join(TMP, "no-world"), TOWN_PUSH: "" },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  }));
  const file = stateFileFor(office.port);
  CLEANUP.push(async () => {
    const gone = new Promise((ok) => office.child.once("exit", ok));
    office.child.kill(); await gone;
    rmSync(file, { force: true });
  });
  const look = () => new Promise((ok) => { office.child.once("message", ok); office.child.send("look"); });
  const ask = async () => { const r = await fetch(`http://127.0.0.1:${office.port}/ops/store-txn`); assert.equal(r.status, 200); return r.text(); };

  // one session left waiting, carrying two marks of this test's own
  const MARKS = ["mark-one-of-this-test", "mark-two-of-this-test"];
  const { default: pg } = await import("pg");
  const waiting = new pg.Client({ connectionString: ix.env.WORLD2_PG_URL, application_name: MARKS[0] });
  waiting.on("error", () => {});
  await waiting.connect();
  try {
    await waiting.query("BEGIN READ ONLY");
    await waiting.query(`SELECT '${MARKS[1]}' AS m`);
    await new Promise((ok) => setTimeout(ok, 6000));   // the watch counts a session from five seconds on
    await look();
    const text = await ask(), body = JSON.parse(text), whole = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(body.last_minute.stuck, 1); assert.equal(body.worst_24h.stuck, 1); assert.equal(body.minutes.length, 1);
    assert.ok(body.last_minute.stuck_sessions[0].idle_s >= 5, "how long, still said"); assert.equal(body.last_minute.stuck_sessions[0].state, "idle in transaction");
    assert.ok(body.last_minute.sessions["idle in transaction"] >= 1, "the counts by state, still said");
    onlyTheList(body);
    for (const m of MARKS) {
      assert.ok(!text.includes(m), "the answer carries nothing beyond its list");
      for (const at of [whole.last_minute, whole.worst_24h, whole.minutes[0]]) assert.ok(JSON.stringify(at).includes(m), "the file holds the whole record");
    }
    // the box's own reader, on the file this office wrote
    const says = classifyStoreHealth({ txnRaw: readFileSync(file, "utf8"), kills: [], answered500: [], nowMs: Date.now(), sinceMs: Date.now() - 25 * 60_000, path: file });
    assert.equal(says.verdict, "WARN"); assert.match(says.reason, /idle \d+ s/, "the sentinel says how long"); for (const m of MARKS) assert.ok(!JSON.stringify(says).includes(m), "and no longer which (POS-429)");
  } finally { await waiting.end().catch(() => {}); }

  // a minute the store could not be asked: said, and no more than that
  await ix.store.pause();
  try {
    await look();
    const body = JSON.parse(await ask()), whole = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(body.last_minute.looked, false); assert.deepEqual(Object.keys(body.last_minute).sort(), ["at", "looked"]);
    onlyTheList(body);
    assert.ok(whole.last_minute.error, "the file says why");
  } finally { await ix.store.resume(); }
});

test("a field nobody has put on the list stays in the file, wherever it turns up", () => {
  const session = { pid: 7, state: "idle in transaction", idle_s: 9, xact_s: 10, later: "x" };
  const minute = { at: "2026-12-31T00:00:00.000Z", looked: true, stuck: 1, stuck_sessions: [session], sessions: { idle: 2 }, later: "x" };
  const body = webAnswer({ stuck_after_s: 5, judged_on: "j", started_at: "s", calm_at: null, last_minute: minute, worst_24h: minute, minutes: [minute], later: "x" });
  const shown = { at: minute.at, looked: true, stuck: 1, stuck_sessions: [{ state: "idle in transaction", idle_s: 9, xact_s: 10 }], sessions: { idle: 2 } };
  assert.deepEqual(body, { stuck_after_s: 5, judged_on: "j", started_at: "s", calm_at: null, last_minute: shown, worst_24h: shown, minutes: [shown] });
  assert.deepEqual(webAnswer({ last_minute: null, worst_24h: null, minutes: [] }), { last_minute: null, worst_24h: null, minutes: [] }, "before the first minute");
});
