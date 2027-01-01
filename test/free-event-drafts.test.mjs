// free-event-drafts.test.mjs — POS-2121: a free event that has ended gives its host one private draft per room, whatever ground it
// stood on and however long ago it ended.
//
// On ground that asks no stamp (the host's own parcel) such an event was held at every tick: its drafts were planned with an explicit
// 0 stamps, which that ground reads as "put it forward", and a completion refuses to publish a draft. So it runs here on the REAL mark
// road (world.mjs § planSparkLeave, World's own roomsPlace, the suite's pinned World and its law), as the keeping tick runs it
// (prepared off the lock, then completed from that preparation), on both grounds.
//
// THE FLIP: `stamps: 0` back in src/event-sparks.mjs § completeFreeEvent → the event on the host's own parcel is held, "its draft for
// room … would not stay a draft"; the one on the commons completes either way.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedRegistry } from "./helpers/office-under-test.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";

const store = await startStore({ db: "pos2121_free_event_drafts" });
const skip = store.skip ?? false;
const scratch = tempDir("pos2121-");
after(async () => { if (!skip) await store.stop(); rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); });
// the claim pen reads the process's own switches, as the office's does: the candle lit
if (!skip) Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), WORLD2_CANDLE: "1" });

const HOUR = 3_600_000, DAY = 24 * HOUR, ROOMS = 2;

test("a FREE event completes on ground whose minimum is 0 and on ground that asks a stamp, weeks after it ended: each room a private draft, no stamp and no ledger asked for", { skip }, async (t) => {
  const { completeEvent, prepareCompletion } = await import("../src/event-sparks.mjs");
  const { eventRowAtOffice } = await import("../src/events-store.mjs");
  const { claimHouseholdFor } = await import("../src/world2-claims.mjs");
  const world = await import("../src/world.mjs");
  const law = await import("../src/law-snapshot.mjs");
  const { deriveLaw, writeLaw } = await import("../world2/tools/law-ingest.mjs");
  const { materializeWorldAtSha } = await import("../src/world-store.mjs");
  const owner = await store.connect("world2_owner");
  t.after(() => owner.end());

  // the store holds the pinned World's law, as the office's does, so the spark class is the law's own
  const blessed = execFileSync("git", ["-C", world.WORLD_CLONE, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const { rows } = await deriveLaw({ lawRepo: materializeWorldAtSha(world.WORLD_CLONE, blessed, ["WORLD", "tools", "LOGOS"], scratch) });
  await owner.query("INSERT INTO settlements (number, tag_sha, published_at) VALUES (173, $1, now())", [blessed]);
  await writeLaw(owner, { lawSha: blessed, rows, blessed: true });
  await law.reloadLawSnapshot({ query: (sql, params) => owner.query(sql, params), force: true });
  t.after(() => law.resetLawSnapshot());
  await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (2121, now() - interval '1 day', now() + interval '1 day', 'open')");

  // the host is whoever holds a parcel in the pinned World; the parcel stands in the store too, wherever the ground rule reads it
  const canon = world.canonForGuards();
  const parcel = canon.marks.find((m) => m.kind === "parcel" && m.by && m.at && m.extent);
  assert.ok(parcel, "the pinned World holds a parcel");
  const by = parcel.by;
  await seedRegistry(store, { schema_version: 1, households: { "the-hosts-house": { since: "2026-11-01", declared_by: by, residents: [by], accounts: [{ login: "a-host", id: 2121 }] } } });
  const house = await claimHouseholdFor({ actor: by });
  const stands = (slug, kind, at, { w, h }) => owner.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, $1, $5, box(point($6, $7), point($8, $9)), 'standing', 2121, '{}')`,
    [slug, kind, by, house, JSON.stringify({ slug, at, extent: { w, h } }), at.x - w / 2, at.y - h / 2, at.x + w / 2, at.y + h / 2]);
  await stands(parcel.id, "parcel", parcel.at, parcel.extent);

  // it ended 39 days ago. A settlement before the doors, one between each room and the next (two hours after its last word, so the
  // talk after it is a new room), and two a day since
  const ends = Date.now() - 39 * DAY, starts = ends - ROOMS * 4 * HOUR;
  const edges = [starts - HOUR];
  for (let i = 0; i < ROOMS; i++) edges.push(starts + (i * 4 + 3) * HOUR);
  for (let e = ends + 12 * HOUR; e < Date.now(); e += 12 * HOUR) edges.push(e);

  for (const [ground, at, min] of [["own-parcel", parcel.at, 0], ["the-commons", { x: 640, y: 980 }, 1]]) {
    const slug = `evening-on-${ground}`, id = `${by}/${slug}`;
    const { own: _own, ...asks } = await world.__groundMinimumStakeForTest({ by, slug, kind: "spark", at, extent: { w: 1, h: 1 } }, canon);
    assert.equal(asks.min, min, `${ground}: the real ground rule asks ${min} here, and answered ${JSON.stringify(asks)}`);
    await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
      VALUES ($1, 'event', $2, 'by the fire', $3, $4, NULL, $5, $6, $7, $8, 'announced', $9, 0, 1, 1)`,
      [id, `An evening, ${ground}`, by, house, at.x, at.y, new Date(starts), new Date(ends), JSON.stringify({ doors_open: new Date(starts).toISOString() })]);
    for (let i = 0; i < ROOMS; i++) await owner.query(`INSERT INTO acts (at, crossing, actor, action, class, payload, at_anchor, at_dx, at_dy, household)
      VALUES ($1, 0, $2, 'say', 'voice', $3, 'world', $4, $5, $6)`,
      [new Date(starts + (i * 4 + 1) * HOUR), `guest-${i}`, JSON.stringify({ text: "here", place: "the hearth" }), at.x, at.y, `guest-${i}-house`]);
    // the event's own name was taken by another of the host's marks in the weeks since: its drafts take the next free ones
    await stands(id, "sited", { x: 5000, y: 5000 }, { w: 1, h: 1 });

    const row = await eventRowAtOffice(id);
    // as the tick's plan carries it: through JSON, and completed with no settlement read
    const preparation = JSON.parse(JSON.stringify(await prepareCompletion(row, { now: Date.now(), edges })));
    assert.equal(preparation.evidence.rooms.length, ROOMS, `${ground}: its rooms are told, weeks later`);
    const t0 = Date.now();
    const out = await completeEvent(row, { clone: null, keyPem: null, now: Date.now(), draftsFrom: starts, preparation });
    t.diagnostic(`${ground}: ${ROOMS} rooms, completed in ${Date.now() - t0} ms`);
    assert.equal(out.completed, true, `${ground}: ${JSON.stringify(out)}`);
    assert.deepEqual(out.drafts, [`${id}-2`, `${id}-3`], `${ground}: one draft per room, under free names`);
    const { rows: claims } = await owner.query("SELECT slug, class, status, stake FROM claims WHERE slug = ANY($1) ORDER BY slug", [out.drafts]);
    assert.deepEqual(claims.map((c) => [c.slug, c.class, c.status, Number(c.stake)]), out.drafts.map((d) => [d, "spark", "draft", 0]),
      `${ground}: the host's private drafts, never put forward, nothing behind them`);
    assert.equal((await eventRowAtOffice(id)).fields.completed?.free, true, `${ground}: complete, so no later tick asks again`);
  }
});
