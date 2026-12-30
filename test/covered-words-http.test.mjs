// covered-words-http.test.mjs — a word in a spoken line that a household asks us to hide, over the office's own server: acts in a real Postgres, a voices log,
// the list written by the real tool, and every keyless read of the line searched whole. Every line, name and act is invented.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { openOauthDb } from "../src/oauth.mjs";
import { currentCrossing } from "../src/crossings.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), ".."), tmp = tempDir("covered-words-http-"), LIST = join(tmp, "covered.json"), LOG = join(tmp, "voices.jsonl"), WORLD = join(tmp, "world");
const iso = (ms) => new Date(ms).toISOString(), H = 3600_000, NOW = Math.floor(Date.now() / 1000) * 1000, EDGES = [NOW - 30 * H, NOW - 18 * H, NOW - 6 * H];
const WORD = "Quillonia", LINE = `Olé 🎉 ${WORD}, the kettle is on`, SHOWN = "Olé 🎉 [a name], the kettle is on";
let store, api, office, base, old, fresh;

async function say(at, actor, text) {
  const { rows } = await api.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy)
    VALUES ($1::timestamptz, $4, $2, 'say', 'voice', $3::jsonb, 'world', 40000, 0) RETURNING id`, [iso(at), actor, JSON.stringify({ text, place: "the green", aboard: false }), currentCrossing(at)]);
  return String(rows[0].id);
}
/** The real tool, while an open page goes on asking the office, as pages do: the office reads the list, and copies it, when it is asked. */
const tool = async (...args) => {
  const child = spawn(process.execPath, [join(ROOT, "tools", "cover-word.mjs"), ...args], { env: { ...process.env, WORLD2_PG_URL: store.url("office_api"), COVERED_WORDS_FILE: LIST } }), out = { stdout: "", stderr: "", status: null };
  for (const k of ["stdout", "stderr"]) child[k].on("data", (d) => { out[k] += d; });
  child.on("close", (c) => { out.status = c; });
  while (out.status === null) { await get("/world/conversations/version"); await new Promise((ok) => setTimeout(ok, 200)); }
  return out;
};
const get = async (path) => { const r = await fetch(base + path), text = await r.text(); return { status: r.status, text, body: JSON.parse(text) }; };
const until = async (ask, good) => { let r; for (let i = 0; i < 80; i++) { r = await ask(); if (good(r)) return r; await new Promise((ok) => setTimeout(ok, 150)); } return r; };

before(async () => {
  store = await startStore({ db: "covered_words_http" }); api = await store.connect("office_api");
  old = await say(EDGES[0] + H, "ann", LINE); await say(EDGES[0] + H + 60_000, "ben", "Coming!");
  const at = NOW - 20 * 60_000; fresh = await say(at, "ann", LINE);
  writeFileSync(LOG, `${JSON.stringify({ at: iso(at), handle: "ann", text: LINE, x: 40000, y: 0, place: "the green", aboard: false, id: Number(fresh) })}\n`);
  mkdirSync(WORLD, { recursive: true }); const git = (env, ...a) => execFileSync("git", ["-C", WORLD, ...a], { stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", ...env } });
  git({}, "init", "-q", "-b", "main");
  for (const [i, t] of EDGES.entries()) { writeFileSync(join(WORLD, "f.txt"), String(i)); git({}, "add", "f.txt"); git({ GIT_AUTHOR_DATE: iso(t), GIT_COMMITTER_DATE: iso(t) }, "commit", "-q", "-m", `settlement: sweep S${i + 1}`); }
  writeFileSync(LIST, "[]");
  openOauthDb(join(tmp, "oauth.db")).close();
  office = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0", "--oauth-db", join(tmp, "oauth.db"), "--roles-db", join(tmp, "roles.db")], { stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WORLD_GRAPH_NONE: "1", WORLD_CLONE: WORLD, TOWN_CLONE: join(tmp, "no-town"), VOICES_LOG: LOG, TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no.db"), WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), COVERED_WORDS_FILE: LIST } });
  office.stderr.resume();
  base = await new Promise((ok, no) => { office.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) ok(`http://127.0.0.1:${m[1]}`); }); office.on("exit", (c) => no(new Error(`the office exited (${c})`))); });
});
after(async () => {
  if (office?.exitCode === null) { const gone = new Promise((ok) => office.on("exit", ok)); office.kill(); await gone; }
  await api?.end().catch(() => {}); await store?.stop?.();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test("every keyless read of the line, from the memory and from the record, shows it covered while the list says so, and as it was before and after", async () => {
  const first = await until(() => get("/world/conversations"), (r) => r.body.settlement_since === iso(EDGES[2]));
  assert.ok(first.text.includes(WORD), "before: the page has the word");
  const room = first.body.live[0].id, reads = ["/world/conversations", `/world/conversations?room=${room}`, `/world/conversations?room=${room}&room_voices=1`, `/world/conversations?circle=${old}`, `/world/conversations?circle=${fresh}`,
    `/world/conversations?before=${encodeURIComponent(iso(EDGES[2]))}`, "/world2/conversations", "/world2/say", `/world2/say?at=${encodeURIComponent(iso(EDGES[0] + 2 * H))}`];
  const v0 = (await get("/world/conversations/version")).body.v, had = [];
  for (const path of reads) { const r = await get(path); assert.equal(r.status, 200, `${path}: ${r.text.slice(0, 200)}`); if (r.text.includes(WORD)) had.push(path); }
  assert.deepEqual(had, reads, "each of these reads shows the word when nothing is covered, so each can fail below");

  for (const act of [old, fresh]) {
    const out = await tool("--act", act, "--word", "2", "--instead", "a name", "--write");
    assert.equal(out.status, 0, out.stderr); assert.match(out.stdout, /last good copy: same/, "the running office has copied the new list"); assert.ok(!`${out.stdout}${out.stderr}`.includes(WORD));
  }
  assert.ok(!readFileSync(LIST, "utf8").includes(WORD));
  await until(() => get("/world/conversations"), (r) => !r.text.includes(WORD));
  for (const path of reads) { const r = await until(() => get(path), (x) => !x.text.includes(WORD)); assert.ok(!r.text.includes(WORD), path); assert.ok(r.text.includes(SHOWN), path); assert.match(r.text, /"words_note": ?"part of this line is covered"/, path); }
  assert.notEqual((await until(() => get("/world/conversations/version"), (r) => r.body.v !== v0)).body.v, v0, "the page's version moved");

  for (const act of [old, fresh]) assert.equal((await tool("--act", act, "--remove", "--write")).status, 0);
  for (const path of reads) { const r = await until(() => get(path), (x) => x.text.includes(LINE)); assert.ok(r.text.includes(LINE), path); assert.doesNotMatch(r.text, /"words_note": ?"part of this line is covered"/, path); }
  const { rows } = await api.query("SELECT payload->>'text' AS text FROM acts WHERE id = $1", [old]);
  assert.equal(rows[0].text, LINE, "the store was never touched");
  assert.ok(readFileSync(LOG, "utf8").includes(LINE), "nor the log");
});
