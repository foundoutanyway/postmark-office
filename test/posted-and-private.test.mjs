// posted-and-private.test.mjs: a posted mark with a newer private change shows both, wherever the store keeps the rows.
//
// The live marks were ordered by name alone, so which of two versions a reader kept was down to the rows' places on disk.
// With the posted one last, the private change was on no list. The door already reads the maker's newest (amend-carry.mjs).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";

const CLONE = join(process.cwd(), "world-clone");
const skip = !existsSync(CLONE) && "no pinned world clone in this tree";
const store = await startStore({ db: "posted_and_private" });
Object.assign(process.env, { WORLD2_CANDLE: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1" });
after(async () => { await store.stop(); setTimeout(() => process.exit(), 200).unref(); });

test("the private change is under drafts and the posted mark is pending, in either order on disk", { skip }, async () => {
  const c = await store.connect("world2_owner");
  await c.query("TRUNCATE claims, marks, windows, households, household_pins CASCADE");
  await c.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (900,now()-interval '1 hour',now()+interval '5 hours','open')");
  await c.query("INSERT INTO households (slug,ord,name,residents,since,declared_by) VALUES ('ana-house',0,'Ana House',ARRAY['ana'],'2026-08-01','ana')");
  await c.query("INSERT INTO household_pins (handle,login,gh_id,pinned) VALUES ('ana','ana-account',931,'2026-08-01')");
  const { canonForGuards, journalLeaveMark } = await import("../src/world.mjs");
  const { liveDraftsFor, liveDocketFor } = await import("../src/town-marks.mjs");
  const { at } = canonForGuards().marks.find((m) => m.kind === "parcel" && m.at);
  const leave = (over) => journalLeaveMark({ slug: "bench", kind: "sited", at, extent: { w: 1, h: 1 }, by: "ana", household: "ana", date: new Date().toISOString(), ...over });
  await leave({ body: "Posted.", stamps: 1 });
  assert.equal((await leave({ body: "Private.", amend: true })).put_forward, false, "control: a private change");
  const listed = async () => {
    const d = await liveDraftsFor("ana", { repo: CLONE, key: { household: "ana-account", handles: new Set(["ana"]) } });
    return [d.rows.map((r) => r.body), (await liveDocketFor("ana")).rows.map((r) => r.mark)];
  };
  const both = [["Private."], ["ana/bench"]];
  assert.deepEqual(await listed(), both);
  const last = async () => (await c.query("SELECT status FROM claims ORDER BY ctid DESC LIMIT 1")).rows[0].status;
  assert.equal(await last(), "draft");
  await c.query("ALTER TABLE claims DISABLE TRIGGER USER; CREATE TEMP TABLE kept AS SELECT * FROM claims WHERE status = 'pending'; DELETE FROM claims WHERE status = 'pending'; INSERT INTO claims SELECT * FROM kept; ALTER TABLE claims ENABLE TRIGGER USER");
  assert.equal(await last(), "pending", "control: the rows really changed places");
  assert.deepEqual(await listed(), both);
  await c.end();
});
