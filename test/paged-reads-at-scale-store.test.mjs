// paged-reads-at-scale-store.test.mjs — the size-at-scale test (POS-732, test 2) for the paged reads whose rows only the office's
// store can hand back. The law, the budget, the scale labels and the walk are paged-reads-at-scale.test.mjs's; this file is the
// same test over an embedded store, seeded the way each read's own suite seeds it, and each read is performed by the function
// its door calls.
//
//   node --test test/paged-reads-at-scale-store.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { PAGE_BYTES, textBytes } from "../src/household-read-page.mjs";
import { startStore } from "./helpers/embedded-store.mjs";

const store = await startStore({ db: "paged_reads_at_scale" });
after(() => store.stop?.());
const skip = store.skip ?? false;
const ENV = { ...process.env, WORLD2_PG: "1", WORLD2_PG_URL: skip ? "" : store.url("office_api"), WORLD2_PG_IDLE_TX_MS: "2000" };
const asOwner = async (sql, params = []) => {
  const c = await store.connect("world2_owner");
  try { return (await c.query(sql, params)).rows; } finally { await c.end(); }
};

const FIVE = ["total", "shown", "limit", "offset", "complete"];
/** paged-reads-at-scale.test.mjs § walk, over one read; asserts every page and answers what the walk saw. */
async function walk(name, read, rowsOf, idOf) {
  const seen = [];
  const sizes = [];
  let page = await read({});
  const total = page.total;
  for (let n = 0; ; n++) {
    assert.ok(n < 10_000, `${name}: the walk ended`);
    const bytes = textBytes(page);
    sizes.push(bytes);
    assert.ok(bytes <= PAGE_BYTES, `${name}: page ${n} is ${bytes} bytes, over the page budget of ${PAGE_BYTES}`);
    for (const f of FIVE) assert.ok(f in page, `${name}: page ${n} carries \`${f}\``);
    assert.equal(page.total, total, `${name}: total is the same on every page`);
    const rows = rowsOf(page);
    assert.equal(rows.length, page.shown, `${name}: shown is the rows on the page`);
    seen.push(...rows.map(idOf));
    if (page.complete) break;
    assert.ok(Number.isInteger(page.next_offset) && page.next_offset > page.offset, `${name}: an incomplete page names where the rest starts`);
    assert.match(page.more_note, new RegExp(`offset: ${page.next_offset}`), `${name}: and its more_note says so`);
    page = await read({ offset: page.next_offset });
  }
  assert.equal(seen.length, total, `${name}: the walk saw every row`);
  assert.equal(new Set(seen).size, total, `${name}: …once each`);
  return { sizes, total };
}

// ── household { read: "blocks" } · mail-blocks.mjs § blocksAtOffice, on the store ──────────────────────────────────────────
// ESTIMATED: 12 standing blocks for one house at Starforge's scale, 120 at 10×. Seeded as mail-blocks.test.mjs seeds its houses.
let blocksAtOffice, earpieceAtOffice;
if (!skip) {
  process.env.WORLD2_PG = "1";
  process.env.WORLD2_PG_URL = store.url("office_api");
  ({ blocksAtOffice } = await import("../src/mail-blocks.mjs"));
  ({ earpieceAtOffice } = await import("../src/earpiece-store.mjs"));
  await asOwner("TRUNCATE households, household_pins CASCADE");
  await asOwner(`INSERT INTO households (slug, ord, name, residents, since, declared_by) VALUES ('hearth', 0, 'The Hearth', ARRAY['alpha','aleph'], '2026-08-01', 'alpha')`);
}
const hearth = { household: "hearth", handles: new Set(["alpha", "aleph"]) };

for (const [label, n] of [["Starforge's scale", 12], ["10×", 120]]) {
  test(`household { read: "blocks" } at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its pages ends complete`, { skip }, async (t) => {
    await asOwner("TRUNCATE mail_blocks");
    for (let i = 0; i < n; i++)
      await asOwner("INSERT INTO mail_blocks (household, blocked, placed_at, placed_by) VALUES ('hh:hearth', $1, $2, 'alpha')",
        [`hh:a-household-with-a-long-slug-${String(i).padStart(4, "0")}`, new Date(Date.UTC(2026, 10, 1, 0, i))]);
    const read = (asked) => blocksAtOffice(hearth, { env: ENV, page: asked });
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total}`);
    assert.equal(first.total, n);
    assert.equal(first.count, n, "count stays every standing block");
    const { sizes } = await walk('household { read: "blocks" }', read, (p) => p.blocks, (b) => b.household);
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}

// ── household { read: "earpiece" } · earpiece-store.mjs § earpieceAtOffice, on the store ─────────────────────────────────────
// ESTIMATED: 40 wakes for one RSVP at Starforge's scale (a long event, its announcements and a retry each), 400 at 10×, each
// with a detail line. Seeded as rsvp-withdraw-office-api.test.mjs seeds its event and RSVP; the wakes are earpiece_wakes rows
// in the shape logWake writes.
const GUEST = { household: "beetle-house", handles: new Set(["beetle"]) };
const H = 3_600_000;
const NOW = Date.now();

for (const [label, n] of [["Starforge's scale", 40], ["10×", 400]]) {
  test(`household { read: "earpiece" } at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its pages ends complete`, { skip }, async (t) => {
    const { rsvpAtOffice } = await import("../src/events-store.mjs");
    const id = `host/the-long-evening-${n}`;
    await asOwner(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
      VALUES ($1, 'event', $2, '', 'host', 'host-house', NULL, 100, 200, $3, $4, 'announced', $5, 0, 1, 1)`,
      [id, `the ${id}`, new Date(NOW + H), new Date(NOW + 3 * H), JSON.stringify({ doors_open: new Date(NOW + H).toISOString() })]);
    await rsvpAtOffice({ event: id }, GUEST, { now: NOW, env: ENV });
    for (let i = 0; i < n; i++)
      await asOwner(`INSERT INTO earpiece_wakes (event, handle, household, harness, wake_n, sent_at, status, detail, budget_left, kind, announcement)
        VALUES ($1, 'beetle', 'solo:beetle', 'webhook', $2, $3, $4, $5, $6, 'news', NULL)`,
        [id, i + 1, new Date(NOW - (n - i) * 60_000), i % 7 ? "delivered" : "fell_back",
         i % 7 ? null : "the webhook answered 502 after 10 seconds, so the wake went by mail to the resident's inbox instead", Math.max(0, 50 - i)]);
    const read = (asked) => earpieceAtOffice({ event: id, handle: "beetle", ...asked }, GUEST, { env: ENV });
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total}`);
    assert.equal(first.total, n);
    const { sizes } = await walk('household { read: "earpiece" }', read, (p) => p.wakes, (w) => w.wake_n);
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}

// ── town { read: "posts" } and { read: "quest" } · town-posts.mjs § postsAtOffice, on the store, as the agent's doors call it ──────
// ESTIMATED: 300 bug posts at Starforge's scale (the class that grows most: every report the town's hands advance), 3,000 at 10×; and
// the quest class's posts, 17 (the registry's offered quests, MEASURED) and 170. Rows in the posts table's shape, as the earpiece
// test above writes its event; each with a body of a report's length. `read: "quest"` is read_posts with class "quest".
for (const [cls, scales] of [["bug", [["Starforge's scale", 300], ["10×", 3000]]], ["quest", [["Starforge's scale", 17], ["10×", 170]]]]) {
  for (const [label, n] of scales) {
    test(`town { read: "${cls === "quest" ? "quest" : "posts"}" } (class ${cls}) at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its pages ends complete`, { skip }, async (t) => {
      const { postsAtOffice } = await import("../src/town-posts.mjs");
      await asOwner("DELETE FROM posts WHERE class = $1", [cls]);
      await asOwner(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
        SELECT 'a-resident-with-a-long-handle-' || lpad((i % 400)::text, 4, '0') || '/the-' || $1 || '-number-' || lpad(i::text, 5, '0'), $1,
          'The ' || i || 'th ' || $1 || ': the map forgets the terrace steps when the fog comes in', repeat('it broke when the fog came in over the terrace steps. ', 10),
          'a-resident-with-a-long-handle-' || lpad((i % 400)::text, 4, '0'), 'hh:house-' || (i % 40), NULL, NULL, NULL, NULL, NULL,
          CASE WHEN $1 = 'bug' THEN 'confirmed' ELSE 'open' END, CASE WHEN $1 = 'quest' THEN jsonb_build_object('quest', 'the-quest-' || i) ELSE '{}'::jsonb END, 0, i, i
        FROM generate_series(1, $2::int) AS i`, [cls, n]);
      const read = (asked) => postsAtOffice({ class: cls, ...asked }, { env: ENV });
      const first = await read({});
      t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total}`);
      assert.equal(first.total, n);
      const { sizes } = await walk(`town posts (${cls})`, read, (p) => p.posts, (p) => p.id);
      t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
    });
  }
}

// ── household { read: "refusals" } · refusal-log.mjs § readOwnRefusals, on the store ───────────────────────────────────────────
// ESTIMATED: 150 refused acts kept for one house over the 90 days kept at Starforge's scale, 1,500 at 10×, each with a defect and a
// hint of the length the doors write. Rows are refused_acts rows in the shape noteRefusal writes (refusal-log.test.mjs records them).
for (const [label, n] of [["Starforge's scale", 150], ["10×", 1500]]) {
  test(`household { read: "refusals" } at ${label} (${n}): the default page fits ${PAGE_BYTES} bytes, and walking its pages ends complete`, { skip }, async (t) => {
    const { readOwnRefusals } = await import("../src/refusal-log.mjs");
    await asOwner("TRUNCATE refused_acts");
    await asOwner(`INSERT INTO refused_acts (household, handle, held, door, act, target, code, defect, hint, at)
      SELECT 'hh:hearth', CASE WHEN i % 2 = 0 THEN 'alpha' ELSE 'aleph' END, ARRAY['alpha','aleph'], 'mcp', 'household:letter-note',
        jsonb_build_object('letter', 'alpha-2026-12-0' || (i % 9 + 1) || '-to-a-resident-with-a-long-handle-' || lpad(i::text, 4, '0') || '-on-the-lamps'),
        422, 'the letter "alpha-2026-12-01-to-a-resident-with-a-long-handle" is not one of yours to note: it was written to another house',
        'household { read: "mail", view: "inbox" } lists the letters written to your residents; a note rides one of those, by its id', now() - make_interval(mins => i)
      FROM generate_series(1, $1::int) AS i`, [n]);
    const read = (asked) => readOwnRefusals(hearth, asked, { env: ENV });
    const first = await read({});
    t.diagnostic(`first page: ${textBytes(first)} bytes, ${first.shown} of ${first.total}`);
    assert.equal(first.total, n);
    const { sizes } = await walk('household { read: "refusals" }', read, (p) => p.refusals, (r) => r.target.letter);
    t.diagnostic(`${sizes.length} page(s), largest ${Math.max(...sizes)} bytes`);
  });
}
