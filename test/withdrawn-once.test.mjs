// withdrawn-once.test.mjs: a mark taken back and then left again isn't still withdrawn.
//
// The settlement asks for the maker's latest act on a mark (fold-delta.mjs § WITHDRAWN_OWED_SELECT, WLD-88). The drafts
// overlay asked whether there had ever been a withdrawal, so a published mark whose name was once taken back was listed
// among its house's private drafts for good, and its receipt said its removal was coming.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";

const CLONE = join(process.cwd(), "world-clone");
const skip = !existsSync(CLONE) && "no pinned world clone in this tree";
const store = await startStore({ db: "withdrawn_once" });
Object.assign(process.env, { WORLD2_CANDLE: "1", WORLD_POOL: "0", WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1" });
after(async () => { await store.stop(); setTimeout(() => process.exit(), 200).unref(); });

test("only a withdrawal nothing has answered is listed, and said on the receipt", { skip }, async () => {
  const c = await store.connect("world2_owner");
  await c.query("TRUNCATE claims, marks, windows, households, household_pins CASCADE");
  await c.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (900,now()-interval '1 hour',now()+interval '5 hours','open')");
  await c.query("INSERT INTO households (slug,ord,name,residents,since,declared_by) VALUES ('ana-house',0,'Ana House',ARRAY['ana'],'2026-08-01','ana')");
  await c.query("INSERT INTO household_pins (handle,login,gh_id,pinned) VALUES ('ana','ana-account',931,'2026-08-01')");
  const { canonForGuards, journalLeaveMark, journalWithdraw } = await import("../src/world.mjs");
  const { liveDraftsFor } = await import("../src/town-marks.mjs");
  const { readMarkReceipt } = await import("../src/mark-receipt.mjs");
  const canon = canonForGuards();
  const at = { ...canon.marks.find((m) => m.kind === "parcel" && m.at).at };
  const key = { household: "ana-account", handles: new Set(["ana"]) };
  const leave = (slug, over = {}) => journalLeaveMark({ slug, kind: "sited", at, extent: { w: 1, h: 1 }, body: `Ana's ${slug}.`, by: "ana", household: "ana", date: new Date().toISOString(), stamps: 1, ...over });
  const takeBack = (slug) => journalWithdraw({ by: "ana", slug, household: "ana" });
  // the settlement, by hand: the docket empties and the mark is in canon
  const settle = async (slug) => {
    await c.query("DELETE FROM claims WHERE status = 'draft'");
    await c.query("ALTER TABLE claims DISABLE TRIGGER USER; UPDATE claims SET status = 'retracted'; ALTER TABLE claims ENABLE TRIGGER USER");
    const mark = { id: `ana/${slug}`, slug, by: "ana", household: "ana", kind: "sited", at, extent: { w: 1, h: 1 }, body: `Ana's ${slug}.` };
    if (!canon.ids.has(mark.id)) { canon.marks.push(mark); canon.byId.set(mark.id, mark); canon.ids.add(mark.id); }
  };
  const listed = async () => (await liveDraftsFor("ana", { repo: CLONE, key })).rows.map((r) => r.id);
  const leaving = async (slug) => (await readMarkReceipt(`ana/${slug}`, { repo: CLONE, key })).withdrawal_standing;

  await leave("tin"); await takeBack("tin"); await leave("tin"); await settle("tin");
  assert.deepEqual(await listed(), [], "posted, taken back, posted again and published: no draft");
  assert.equal(await leaving("tin"), undefined);

  await takeBack("tin");
  assert.deepEqual(await listed(), ["ana/tin"], "control: a published mark that is on its way out");
  assert.match(await leaving("tin"), /declared this mark withdrawn/);

  await leave("tin", { amend: true }); await settle("tin");
  assert.deepEqual(await listed(), [], "and one whose maker thought better of it");
  assert.equal(await leaving("tin"), undefined);
  await c.end();
});
