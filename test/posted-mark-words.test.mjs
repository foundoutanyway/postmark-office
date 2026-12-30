// posted-mark-words.test.mjs: a mark on the docket for the first time is shown with its name and its words.
//
// The World's reads show a mark whole wherever they name one (Darko, 2026-10-14 22:33). A new mark is in no settlement
// yet, so the maker's own "what happened to you" said it under its id with an empty body.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startStore } from "./helpers/embedded-store.mjs";

const store = await startStore({ db: "posted_mark_words_test" });
process.env.WORLD2_PG = "1";
process.env.WORLD2_PG_URL = store.url("office_api");
const { markRows } = await import("../src/world.mjs");
const { postedMarks, __setPoolForTest } = await import("../src/world2-claims.mjs");
const { default: pg } = await import("pg");
const pool = new pg.Pool({ connectionString: store.url("office_api") });
__setPoolForTest(pool);
after(async () => { __setPoolForTest(null); await pool.end(); await store.stop(); setTimeout(() => process.exit(), 200).unref(); });

const c = await store.connect("world2_owner");
await c.query("TRUNCATE claims, windows CASCADE");
await c.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (300,now()-interval '1 day',now()+interval '1 day','open')");
for (const [slug, status, body] of [["ana/a-posted-bench", "pending", "A bench with a stamp behind it."], ["ana/a-private-note", "draft", "Not for anyone yet."], ["ana/a-standing-lamp", "pending", "New words for the lamp."]])
  await c.query("INSERT INTO claims (window_id,class,claimant,household,status,body,stake,data,slug) VALUES (300,'sited','ana','hh:ana-house',$1,$2,1,'{}',$3)", [status, body, slug]);
await c.end();

const world = () => ({ marks: [{ id: "ana/a-standing-lamp", by: "ana", kind: "sited", body: "The lamp as it stands." }] });

test("a newly posted mark has its name and its words", async () => {
  assert.deepEqual(await markRows(["ana/a-posted-bench"], world()), [{ id: "ana/a-posted-bench", name: "A Posted Bench", body: "A bench with a stamp behind it." }]);
});

test("a mark the World holds keeps the words the World holds, while a change to it waits", async () => {
  assert.deepEqual((await markRows(["ana/a-standing-lamp"], world())).map((r) => r.body), ["The lamp as it stands."]);
});

test("nobody's draft is answered, and an id the town never had answers nothing", async () => {
  assert.deepEqual(await markRows(["ana/a-private-note", "ana/no-such-mark"], world()), []);
  assert.deepEqual([...await postedMarks(["ana/a-private-note"])], []);
});
