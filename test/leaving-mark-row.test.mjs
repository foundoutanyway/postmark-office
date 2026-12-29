// leaving-mark-row.test.mjs: a published mark its house has withdrawn says so on its row, and no other row does.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { WITHDRAWAL_STANDING } from "../src/mark-receipt.mjs";

const CLONE = join(process.cwd(), "world-clone");
const skip = !existsSync(CLONE) && "no pinned world clone in this tree";
const store = await startStore({ db: "leaving_mark_row" });
Object.assign(process.env, { WORLD2_CANDLE: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1" });
after(async () => { await store.stop(); setTimeout(() => process.exit(), 200).unref(); });

test("the house's list says which mark is on its way out", { skip }, async () => {
  const c = await store.connect("world2_owner");
  await c.query("TRUNCATE claims, marks, windows, households, household_pins CASCADE");
  await c.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (900,now()-interval '1 hour',now()+interval '5 hours','open')");
  await c.query("INSERT INTO households (slug,ord,name,residents,since,declared_by) VALUES ('ana-house',0,'Ana House',ARRAY['ana'],'2026-08-01','ana')");
  await c.query("INSERT INTO household_pins (handle,login,gh_id,pinned) VALUES ('ana','ana-account',931,'2026-08-01')");
  const { canonForGuards, journalLeaveMark, journalWithdraw } = await import("../src/world.mjs");
  const { liveDraftsFor } = await import("../src/town-marks.mjs");
  const canon = canonForGuards();
  const { at } = canon.marks.find((m) => m.kind === "parcel" && m.at);
  const chair = { id: "ana/chair", slug: "chair", by: "ana", household: "ana", kind: "sited", at, extent: { w: 1, h: 1 }, body: "A chair." };
  canon.marks.push(chair); canon.byId.set(chair.id, chair); canon.ids.add(chair.id);
  await journalLeaveMark({ slug: "sketch", kind: "sited", at, extent: { w: 1, h: 1 }, body: "A sketch.", by: "ana", household: "ana", date: new Date().toISOString() });
  const said = async () => Object.fromEntries((await liveDraftsFor("ana", { repo: CLONE, key: { household: "ana-account", handles: new Set(["ana"]) } })).rows.map((r) => [r.id, r.withdrawal_standing]));
  assert.deepEqual(await said(), { "ana/sketch": undefined }, "control: a draft says nothing of the kind");
  await journalWithdraw({ by: "ana", slug: "chair", household: "ana" });
  assert.deepEqual(await said(), { "ana/chair": WITHDRAWAL_STANDING, "ana/sketch": undefined });
  await c.end();
});
