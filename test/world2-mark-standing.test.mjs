// world2-mark-standing.test.mjs — the keyless read of one mark answers only for marks that stand (POS-2134).
//
// WHY: `/world2/mark?slug=` selected the row by slug alone, so a mark that had left the World (its row retired, kept in the
// store) was still answered in full to a reader with no key. The register (`/world2/marks`) has always read standing rows
// only. Now this read does too: a retired row is answered as a slug that was never there, the same 404 and the same words.
//
// HOW: the real door function (`world2Serve`) over the suite's real Postgres (helpers/embedded-store.mjs), read as
// `office_api`, the door's own role, so the query that decides is the one the office runs. The rows are synthetic and
// seeded by the owner; a retirement is the settlement's UPDATE of the row, which stays in the store. Only the interior
// sort is handed in (`eng`): it marks one standing row as inside, to show that exclusion still holds beside this one.

import test, { after } from "node:test";
import assert from "node:assert/strict";

const { startStore } = await import("./helpers/embedded-store.mjs");
const store = await startStore({ db: "pos2134_mark_standing_test" });
after(() => store.stop());
// the door is engaged as the office engages it; every query below runs on the `office_api` connection handed in
process.env.WORLD2_PG = "1";
process.env.WORLD2_PG_URL = store.url("office_api");
const owner = await store.connect("world2_owner");
after(() => owner.end());
const door = await store.connect("office_api");
after(() => door.end());
const { world2Serve } = await import("../src/world2-serve.mjs");

const STANDING = "maker-a/a-standing-thing", DEPARTED = "maker-b/a-departed-thing", INSIDE = "maker-c/a-room-inside",
  NEVER = "maker-d/never-made";
const WORDS = { [STANDING]: "words that still stand", [DEPARTED]: "words their maker took down", [INSIDE]: "words inside a room" };

// Two windows: the marks lock at the first, and the departed one retires at the second.
await owner.query(`INSERT INTO windows (id, opens_at, closes_at, status, cleared_at) VALUES
  (1, '2026-12-01T00:00Z', '2026-12-01T12:00Z', 'closed', '2026-12-01T12:00Z'),
  (2, '2026-12-01T12:00Z', '2026-12-02T00:00Z', 'closed', '2026-12-02T00:00Z')`);
let x = 0;
for (const slug of [STANDING, DEPARTED, INSIDE]) {
  const at = { x: (x += 100), y: 100 };
  await owner.query(`INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
    VALUES (gen_random_uuid(), $1, 'thing', $2, $3, $4, $5, $6::box, 'standing', 1, '{"tier":"home"}')`,
    [slug, slug.split("/")[0], `hh:${slug.split("/")[0]}`, WORDS[slug], JSON.stringify({ at, extent: { w: 2, h: 2 } }),
      `((${at.x},${at.y}),(${at.x + 2},${at.y + 2}))`]);
}
// The departed mark leaves the World as a settlement retires it: the row stays, with its words.
await owner.query("UPDATE marks SET status = 'retired', retired_window = 2 WHERE slug = $1", [DEPARTED]);

// The interior sort, handed in: every standing mark is seen from outside except the room.
const eng = { verbs: { standpointSight: ({ marks }) => ({ marks: marks.filter((m) => m.id !== INSIDE) }) } };
const read = (slug) => world2Serve("/world2/mark", new URLSearchParams({ slug }), { p: door, eng });
const neverThere = (slug) => ({ code: 404, body: { error: "bounce", defect: `no mark "${slug}"` } });

test("POS-2134 · a standing mark is answered whole, as before", async () => {
  const r = await read(STANDING);
  assert.equal(r.code, 200);
  assert.equal(r.body.slug, STANDING);
  assert.equal(r.body.body, WORDS[STANDING]);
  assert.equal(r.body.status, "standing");
});

test("POS-2134 · a mark that has left the World is answered as one that was never there, and its row stays in the store", async () => {
  const kept = (await owner.query("SELECT status, body FROM marks WHERE slug = $1", [DEPARTED])).rows;
  assert.deepEqual(kept, [{ status: "retired", body: WORDS[DEPARTED] }], "the retired row is still in the store, words and all");
  const r = await read(DEPARTED);
  assert.deepEqual(r, neverThere(DEPARTED), "the same 404, in the same words, as a slug that never was");
  assert.ok(!JSON.stringify(r).includes(WORDS[DEPARTED]), "no word of it reaches a reader with no key");
});

test("POS-2134 · a mark that never was is the same 404, unchanged", async () => {
  assert.deepEqual(await read(NEVER), neverThere(NEVER));
  assert.deepEqual(await world2Serve("/world2/mark", new URLSearchParams(), { p: door, eng }),
    { code: 422, body: { error: "bounce", defect: "which mark?", hint: "?slug=<owner>/<name>" } }, "and no slug still asks which");
});

test("POS-2134 · a standing mark inside a room is still answered 404, as before", async () => {
  const r = await read(INSIDE);
  assert.deepEqual(r, neverThere(INSIDE));
  assert.ok(!JSON.stringify(r).includes(WORDS[INSIDE]));
});
