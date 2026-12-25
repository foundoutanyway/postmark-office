// event-sparks-as-it-stands.test.mjs — a free event's draft spark, handed back as it stands (the host's half of POS-1035's
// invitation). The invitation told the host to send "the draft as it stands" with a rewritten recounting, through a leave that
// had no `amend: true` (a reused slug bounces 409) and with no read anywhere that shows a draft's frame or properties, while an
// amendment replaces the whole mark (POS-1284). Pure: no store, no clone — the rows are the shape EVENT_DRAFTS_SQL returns.

import test from "node:test";
import assert from "node:assert/strict";

const S = await import("../src/event-sparks.mjs");

// The spark class's own properties as the law names them (World tools/spark.mjs § SPARK_FIELDS).
const OWN = ["recounting", "experienced_at", "experienced_until", "rooms", "circle", "circle_path", "event", "picture",
  "image_prompt", "acts", "present", "parent_spark"];

const PRESENT = ["hh:bramblewick-s-house", "hh:castle-solange", "hh:hartfield", "hh:sunspot-comet", "hh:the-keep"];
const INVITATION = "Come eat with us at Hartfield: a stone soup supper.";

/** A draft claim row as the completion's mark road wrote it: geometry and body in their columns, the rest in `data`. */
const draftRow = (over = {}) => ({
  slug: "pica/stone-soup", claimant: "pica", event: "pica/stone-soup", recounting: INVITATION,
  body: "Stone Soup at the Long Table",
  geometry: { at: { x: 927, y: 5641 }, extent: { w: 38, h: 68 } },
  data: {
    kind: "spark", by: "pica", household: "pica-house", date: "2026-11-22T10:41:15.961Z", stamps: 0,
    recounting: INVITATION, event: "pica/stone-soup", experienced_at: "2026-11-21T22:00:00.000Z",
    experienced_until: "2026-11-22T00:00:00.000Z", rooms: ["t1795222919000-pica"], present: PRESENT,
    _journal_seq: 4512, _deferred_act: { action: "leave-mark", _seq: 4512 },
  },
  ...over,
});

const EVENT = { id: "pica/stone-soup", title: "Stone Soup at the Long Table", host: "pica", household: "pica-house",
  completed_at: "2026-11-22T10:40:53.698Z", recounting: INVITATION };

test("REGRESSION: the free event's invitation names amend: true — the leave it described bounced 409 on the host's own slug", () => {
  const inv = S.recountingInvitation({ ...EVENT, drafts: ["pica/stone-soup"] });
  assert.match(inv.act, /^world \{ do: "leave-mark", args: \{ slug: "stone-soup", amend: true, … \} \}/);
  assert.match(inv.act, /an amendment replaces the whole draft, so a field left out is deleted/);
  assert.match(inv.act, /stamps: 1 publishes it/);
  assert.equal("as_it_stands" in inv, false, "no row read back: nothing claimed about the draft's fields");
});

test("the draft as it stands: the exact leave-mark arguments that rebuild it — its frozen frame, headline and every property, the bookkeeping left behind", () => {
  const stands = S.draftAsItStands(draftRow(), { own: OWN });
  assert.deepEqual(stands, {
    slug: "stone-soup", kind: "spark", amend: true, body: "Stone Soup at the Long Table",
    at: { x: 927, y: 5641 }, extent: { w: 38, h: 68 },
    properties: {
      recounting: INVITATION, event: "pica/stone-soup", experienced_at: "2026-11-21T22:00:00.000Z",
      experienced_until: "2026-11-22T00:00:00.000Z", rooms: ["t1795222919000-pica"], present: PRESENT,
    },
  });
  assert.doesNotMatch(JSON.stringify(stands), /_journal_seq|_deferred_act|pica-house|"stamps"|"date"|"by"/,
    "no bookkeeping, no core field the door would refuse inside properties");
});

test("what is handed back is what the door takes: carriedProperties accepts every property, and each reads back whole", () => {
  const stands = S.draftAsItStands(draftRow(), { own: OWN });
  const c = S.carriedProperties("spark", stands.properties, OWN, { spark: true });
  assert.equal(c.refused, undefined, JSON.stringify(c.refused));
  assert.deepEqual(c.fields, stands.properties, "carried as sent: nothing dropped on the way in");
});

test("with the class's names in hand, a key the class does not declare is never offered (the door would refuse it by name)", () => {
  const row = draftRow({ data: { ...draftRow().data, via: "api", put_forward: false, legacy_note: "x" } });
  const withLaw = S.draftAsItStands(row, { own: OWN });
  assert.equal("via" in withLaw.properties, false);
  assert.equal("legacy_note" in withLaw.properties, false);
  assert.equal("put_forward" in withLaw.properties, false, "a core field is never a property");
  // law unreadable: the bookkeeping and core-field filter alone, never a refusal of the whole draft
  const without = S.draftAsItStands(row);
  assert.equal(without.properties.legacy_note, "x");
  assert.equal("put_forward" in without.properties, false);
});

test("a row that cannot say where the draft stands is not half-copied: null, and the invitation still names the draft", async () => {
  assert.equal(S.draftAsItStands(draftRow({ geometry: null })), null);
  assert.equal(S.draftAsItStands(draftRow({ geometry: { at: { x: 1, y: 2 } } })), null, "no extent: no frame");
  assert.equal(S.draftAsItStands(draftRow({ geometry: { at: { x: "nope", y: 2 }, extent: { w: 1, h: 1 } } })), null);
  assert.equal(S.draftAsItStands(null), null);
  const out = await S.draftRecountingsVia([EVENT], async () => [draftRow({ geometry: null })], { own: OWN });
  assert.deepEqual(out.map((e) => e.drafts), [["pica/stone-soup"]], "still asked: the ask never depended on the copy");
  assert.equal("as_it_stands" in out[0], false);
});

test("jsonb read back as text (a driver without a jsonb parser) gives the same answer", () => {
  const row = draftRow();
  const asText = { ...row, geometry: JSON.stringify(row.geometry), data: JSON.stringify(row.data) };
  assert.deepEqual(S.draftAsItStands(asText, { own: OWN }), S.draftAsItStands(row, { own: OWN }));
});

test("frames are kept exactly: halves and zeros (the frozen room frame has no rounding or minimum)", () => {
  const stands = S.draftAsItStands(draftRow({ geometry: { at: { x: 25.5, y: 20 }, extent: { w: 31, h: 0 } } }), { own: OWN });
  assert.deepEqual([stands.at, stands.extent], [{ x: 25.5, y: 20 }, { w: 31, h: 0 }]);
});

test("end to end, pure: the waiting drafts ride the invitation as they stand, in order, and only the host's own still-unwritten ones", async () => {
  const rows = [
    draftRow(),
    draftRow({ slug: "pica/stone-soup-2", geometry: { at: { x: 10, y: 10 }, extent: { w: 120, h: 120 } }, data: { ...draftRow().data, rooms: [] } }),
    draftRow({ slug: "pica/stone-soup-3", recounting: "we sang", data: { ...draftRow().data, recounting: "we sang" } }), // rewritten: answered
    draftRow({ slug: "noe/stone-soup", claimant: "noe" }),                                                              // not the host's
  ];
  const [one] = await S.draftRecountingsVia([EVENT], async () => rows, { own: OWN });
  assert.deepEqual(one.drafts, ["pica/stone-soup", "pica/stone-soup-2"]);
  assert.deepEqual(one.as_it_stands.map((s) => s.slug), ["stone-soup", "stone-soup-2"], "the same drafts, the same order");
  assert.equal("rooms" in one.as_it_stands[1].properties, true, "an empty list is still a value the draft holds");
  const inv = S.recountingInvitation(one);
  assert.deepEqual(inv.as_it_stands, one.as_it_stands);
  assert.match(inv.act, /as_it_stands below: every field it holds, sent back whole/);
  assert.equal(inv.as_it_stands[0].amend, true, "each copy is itself an amend: it can be sent as it is with the recounting changed");
});

test("the staked event's invitation, with nothing read back, is as it was (amend: true was already there)", () => {
  const inv = S.recountingInvitation({ id: "hosty/tea", title: "Tea", host: "hosty", completed_at: "x", sparks: ["hosty/tea"] });
  assert.match(inv.act, /^world \{ do: "leave-mark", args: \{ slug: "tea", amend: true, … \} \} — the spark as it stands, with properties: \{ recounting: "<what happened>" \}$/);
  assert.equal("as_it_stands" in inv, false);
});

// A STAKED event's sparks are public, yet no read hands back their properties either (the world's focus answers body and frame).
const stakedRow = (sparks) => ({ id: "hosty/tea", title: "Tea", host: "hosty", completed_at: "x", sparks });
const published = (slug, over = {}) => ({ slug, body: "Tea", geometry: { slug, at: { x: 10, y: 20 }, extent: { w: 30, h: 4 } },
  data: { kind: "spark", by: "hosty", recounting: "tea and talk", event: "hosty/tea", experienced_at: "2026-11-21T22:00:00.000Z", rooms: [`t1-${slug}`], present: ["hh:a"], _act_id: "9" }, ...over });

test("a staked event's sparks ride the invitation as they stand, in the collection's order, read once for every row", async () => {
  const asked = [];
  const rows = [stakedRow(["hosty/tea", "hosty/tea-2"]), { ...stakedRow(["hosty/brunch"]), id: "hosty/brunch" }];
  const out = await S.withStakedCopies(rows, async (ids, hosts) => { asked.push([ids, hosts]); return [published("hosty/tea-2"), published("hosty/tea"), published("hosty/brunch")]; }, { own: OWN });
  assert.deepEqual(asked, [[["hosty/tea", "hosty/tea-2", "hosty/brunch"], ["hosty"]]], "one read for all");
  assert.deepEqual(out[0].as_it_stands.map((c) => c.slug), ["tea", "tea-2"], "the row's own order, not the read's");
  assert.deepEqual(out[0].as_it_stands[0].properties.present, ["hh:a"]);
  assert.equal("_act_id" in out[0].as_it_stands[0].properties, false);
  const inv = S.recountingInvitation(out[0]);
  assert.match(inv.act, /as_it_stands below: every field it holds, sent back whole.*an amendment replaces the whole mark/);
  assert.deepEqual(inv.as_it_stands, out[0].as_it_stands);
});

test("a staked copy that cannot be read costs only the copy: a missing spark, a frameless one, or a failed read leaves the ask as it was", async () => {
  const rows = [stakedRow(["hosty/tea", "hosty/gone"])];
  const partial = await S.withStakedCopies(rows, async () => [published("hosty/tea", { geometry: {} })], { own: OWN });
  assert.deepEqual(partial, rows, "no frame, no copy; a spark the read did not find, no copy");
  const failed = await S.withStakedCopies(rows, async () => { throw new Error("the store is down"); }, { own: OWN });
  assert.deepEqual(failed, rows, "a failed read never takes the ask with it");
  assert.deepEqual(await S.withStakedCopies([], async () => { throw new Error("never asked"); }), []);
});

test("the staked copies' read prefers the host's own waiting declaration, then the published mark", () => {
  const sql = S.STAKED_SPARK_COPIES_SQL;
  assert.match(sql, /FROM claims c WHERE c\.slug = ANY\(\$1\) AND c\.claimant = ANY\(\$2\) AND c\.status IN \('pending', 'held_review'\)/);
  assert.match(sql, /FROM marks m WHERE m\.slug = ANY\(\$1\) AND m\.status = 'standing'/);
  assert.match(sql, /ORDER BY x\.slug, x\.pri, x\.t DESC NULLS LAST/, "waiting (pri 0) before published (pri 1), the newest waiting first");
});

// Rivet's review of office #1310 (non-blocking): the needs-you `part` field's description named every pageable part but the host's ask.
// It now names each NEEDS_PARTS key, so the card can't drift from the parts a page can walk. Fails at 33015740.
test("needs-you's part field names every part a page can walk, recountings_awaiting included", async () => {
  const { HOUSEHOLD_READ_FIELDS } = await import("../src/household-apex.mjs");
  const { NEEDS_PARTS } = await import("../src/household-read-page.mjs");
  const said = HOUSEHOLD_READ_FIELDS["needs-you"].part.description;
  for (const part of Object.keys(NEEDS_PARTS)) assert.ok(said.split(/[\s:|]+/).includes(part), `the part field doesn't name ${part}`);
});
