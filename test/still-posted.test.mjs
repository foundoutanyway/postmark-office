// still-posted.test.mjs: a private change to a posted mark says that the posted version is still waiting.
//
// "A private draft replaces nothing: it is not on the docket" (POS-241, Office #299). A mark posted free on its house's
// own ground and then moved to common ground with no stamp is that case: the move is a draft, the old place still
// publishes, and the change's answer, the receipt and the withdraw all read as if nothing were on the docket.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { receiptFrom, STILL_POSTED } from "../src/mark-receipt.mjs";

const CLONE = join(process.cwd(), "world-clone");
const skip = !existsSync(CLONE) && "no pinned world clone in this tree";
const store = await startStore({ db: "still_posted" });
Object.assign(process.env, { WORLD2_CANDLE: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1" });
after(async () => { await store.stop(); setTimeout(() => process.exit(), 200).unref(); });

test("posted at home, moved to the commons with no stamp: the answer, the preview and the withdraw each say the posted one is still there", { skip }, async () => {
  const c = await store.connect("world2_owner");
  await c.query("TRUNCATE claims, marks, windows, households, household_pins CASCADE");
  await c.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (899,now()-interval '13 hours',now()-interval '1 hour','closed'), (900,now()-interval '1 hour',now()+interval '5 hours','open')");
  await c.query("INSERT INTO households (slug,ord,name,residents,since,declared_by) VALUES ('ana-house',0,'Ana House',ARRAY['ana'],'2026-08-01','ana')");
  await c.query("INSERT INTO household_pins (handle,login,gh_id,pinned) VALUES ('ana','ana-account',931,'2026-08-01')");
  const { canonForGuards, journalLeaveMark, journalWithdraw } = await import("../src/world.mjs");
  const home = canonForGuards().marks.find((m) => m.kind === "parcel" && m.at);
  Object.assign(home, { by: "ana", household: "ana" });
  const [{ x, y }, half] = [home.at, 12.5]; // the parcel in the store too, where the settlement's walk reads whose ground it is
  await c.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
    VALUES (gen_random_uuid(), $1, 'parcel', 'ana', 'hh:ana-house', 'Home.', $2, box(point($3,$4), point($5,$6)), 'standing', 899, '{"by":"ana","kind":"parcel","date":"2026-08-01"}')`,
  [home.id, JSON.stringify({ slug: home.id, at: home.at, extent: { w: 25, h: 25 } }), x - half, y - half, x + half, y + half]);
  const bench = (over) => ({ slug: "a-bench", kind: "sited", extent: { w: 1, h: 1 }, body: "A bench.", by: "ana", household: "ana", date: new Date().toISOString(), ...over });
  const away = { x: home.at.x + 400, y: home.at.y + 400 };
  const posted = await journalLeaveMark(bench({ at: { ...home.at }, stamps: 0 }));
  assert.deepEqual([posted.put_forward, posted.still_posted], [true, undefined], "control: posted, with nothing to add");
  assert.match((await journalLeaveMark(bench({ at: away, amend: true, preview: true }))).still_posted ?? "", /still on the docket/);
  const moved = await journalLeaveMark(bench({ at: away, amend: true }));
  assert.equal(moved.put_forward, false, "control: a private change");
  assert.equal(moved.still_posted, `${STILL_POSTED}. Put this change forward and it replaces the posted one.`);
  assert.doesNotMatch(moved.superseded, /canon shows the latest/, "no settlement shows a private change");
  const first = await journalWithdraw({ by: "ana", slug: "a-bench", household: "ana" });
  assert.equal(first.still_posted, `${STILL_POSTED}. Withdraw again to take it off.`);
  assert.deepEqual((await c.query("SELECT status FROM claims")).rows.map((r) => r.status), ["pending"], "and it is");
  assert.equal((await journalWithdraw({ by: "ana", slug: "a-bench", household: "ana" })).still_posted, undefined);
  assert.deepEqual((await c.query("SELECT status FROM claims")).rows.map((r) => r.status), ["retracted"]);
  await journalLeaveMark(bench({ at: { ...home.at }, stamps: 0 }));
  assert.match((await journalLeaveMark(bench({ at: { ...home.at }, stamps: 0, amend: true, body: "A bench, oiled." }))).superseded, /canon shows the latest/, "control: a change put forward");
  await c.end();
});

test("the receipt of a private change says the posted version is still on the docket", () => {
  const row = (status, at) => ({ id: status, slug: "ana/a-bench", claimant: "ana", window_id: 900, status, submitted_at: at });
  const both = receiptFrom({ id: "ana/a-bench", claims: [row("draft", "2026-12-28T02:00:00Z"), row("pending", "2026-12-28T01:00:00Z")] });
  assert.deepEqual([both.status, both.still_posted], ["draft", { window: 900 }]);
  assert.ok(both.says.includes(STILL_POSTED), both.says);
  const alone = receiptFrom({ id: "ana/a-bench", claims: [row("draft", "2026-12-28T02:00:00Z")] });
  assert.equal(alone.still_posted, undefined, "a draft alone reads as it did");
  assert.match(alone.says, /it stands on no docket/);
});
