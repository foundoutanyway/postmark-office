// event-sparks-as-it-stands.test.mjs — a free event's draft spark, handed back as it stands (the host's half of POS-1035's
// invitation). The invitation told the host to send "the draft as it stands" with a rewritten recounting, through a leave that
// had no `amend: true` (a reused slug bounces 409) and with no read anywhere that shows a draft's frame or properties, while an
// amendment replaced the whole mark (POS-1284; Carry now keeps what it does not send, and the invitation says so, POS-1630). Pure: no
// store, no clone — the rows are the shape EVENT_DRAFTS_SQL returns.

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
  // Carry (POS-1630 corrected the stale words): a field left out is kept, and one is removed only when clear names it
  assert.match(inv.act, /an amendment keeps every field it does not send, so a field left out stays as it is, and one is removed only when clear names it \(clear: \["properties\.present"\]\)/);
  assert.doesNotMatch(inv.act, /deleted|replaces the whole/, "the invitation no longer says an omitted field is deleted");
  assert.match(inv.act, /properties: \{ recounting: "<what happened>" \}/, "the recounting guidance stays");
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
  assert.match(inv.act, /as_it_stands below: every field it holds, sent back whole.*an amendment keeps every field it does not send.*clear names it/);
  assert.doesNotMatch(inv.act, /deleted|replaces the whole/);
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

// AN EMPTY ROOM (Grey Donovan and Erin, Castle Solange, Discussion #100, 17 Dec 2026; Hartfield's own walk the night before): a
// host whose event nobody attended, hosts included, was handed the invitation's words and asked to "write what actually happened",
// with nothing to say the room had been empty. The sparks already record who was there (`present`, left off when nobody was); when
// every spark the ask names was read back and none names anyone, the ask now says so. Unknown is never empty.
const EMPTY = /, as (it stands|they stand), names? no one present, not even you: if nobody came, that is what happened, and a true recounting says so$/;
const nobody = (slug) => published(slug, { data: { ...published(slug).data, present: undefined } });

test("AN EMPTY ROOM: a staked event's one spark, read back and naming no one present, gets the gentle line", async () => {
  const [row] = await S.withStakedCopies([stakedRow(["hosty/tea"])], async () => [nobody("hosty/tea")], { own: OWN });
  assert.equal("present" in row.as_it_stands[0].properties, false, "the fixture is an empty room: no present at all");
  const inv = S.recountingInvitation(row);
  assert.match(inv.cause, /— write what actually happened\. The spark, as it stands, names no one present/);
  assert.match(inv.cause, EMPTY);
});

test("AN EMPTY ROOM: every spark of a many-room event names no one, so the line speaks of them all", async () => {
  const [row] = await S.withStakedCopies([stakedRow(["hosty/tea", "hosty/tea-2"])], async () => [nobody("hosty/tea"), nobody("hosty/tea-2")], { own: OWN });
  assert.match(S.recountingInvitation(row).cause, /\. The sparks, as they stand, name no one present/);
});

test("AN EMPTY ROOM: anyone present, in any spark, and the ask is exactly as it was", async () => {
  const [one] = await S.withStakedCopies([stakedRow(["hosty/tea"])], async () => [published("hosty/tea")], { own: OWN });
  assert.match(S.recountingInvitation(one).cause, /— write what actually happened$/, "someone was there: no line");
  const [mixed] = await S.withStakedCopies([stakedRow(["hosty/tea", "hosty/tea-2"])], async () => [nobody("hosty/tea"), published("hosty/tea-2")], { own: OWN });
  assert.match(S.recountingInvitation(mixed).cause, /— write what actually happened$/, "one room had someone: not an empty event");
});

test("AN EMPTY ROOM: unknown is never empty — nothing read back, or only part of it, and no line is added", async () => {
  assert.match(S.recountingInvitation(stakedRow(["hosty/tea"])).cause, /— write what actually happened$/, "no copies at all");
  const [partial] = await S.withStakedCopies([stakedRow(["hosty/tea", "hosty/gone"])], async () => [nobody("hosty/tea")], { own: OWN });
  assert.equal(partial.as_it_stands.length, 1, "one of two read back");
  assert.match(S.recountingInvitation(partial).cause, /— write what actually happened$/, "the unread spark might name someone");
  assert.equal(S.emptyRoomLine([], []), "", "no sparks named, nothing to say");
  assert.equal(S.emptyRoomLine(["a/b"], null), "", "no copies handed in");
});

test("AN EMPTY ROOM: a free event's drafts get the same line, called what they are", async () => {
  const empty = draftRow({ data: { ...draftRow().data, present: undefined } });
  const [one] = await S.draftRecountingsVia([EVENT], async () => [empty], { own: OWN });
  const inv = S.recountingInvitation(one);
  assert.match(inv.cause, /until you publish it with 1 stamp, like any mark\. The spark draft, as it stands, names no one present/);
  assert.match(inv.cause, EMPTY);
  const [full] = await S.draftRecountingsVia([EVENT], async () => [draftRow()], { own: OWN });
  assert.match(S.recountingInvitation(full).cause, /like any mark$/, "five households were at Stone Soup: no line");
});

// POS-1808: a host who chooses is handed their sparks as an offer, never as the recounting ask, so the offer carries the same line under
// the same conditions. FLIP: drop emptyRoomLine from event-sparks.mjs § sparksOffer → the first assertion reds.
test("AN EMPTY ROOM: the offer to a host who chooses carries the same line, and only when every draft was read back and none names anyone", () => {
  const stand = (slug, present) => ({ slug, properties: { recounting: "Tea at the pier", ...(present ? { present } : {}) } });
  const offer = (drafts, as_it_stands) => S.sparksOffer({ id: "hosty/tea", title: "Tea", host: "hosty", completed_at: 1, drafts, as_it_stands }).cause;
  const two = ["hosty/tea", "hosty/tea-2"], invitation = `. Until you write what happened, each one carries your invitation's words (or its title). Send yours as properties: { recounting: "…" }`, asItWas = /Send yours as properties: \{ recounting: "…" \}$/;
  assert.ok(offer(two, [stand("tea"), stand("tea-2")]).endsWith("is fine too" + invitation + S.emptyRoomLine(two, [stand("tea"), stand("tea-2")], "draft")), "nobody named: the line, as the ask says it");
  assert.match(offer(two, [stand("tea"), stand("tea-2")]), /The drafts, as they stand, name no one present, not even you: if nobody came, that is what happened, and a true recounting says so$/);
  assert.match(offer(["hosty/tea"], [stand("tea")]), /The draft, as it stands, names no one present/);
  assert.match(offer(two, [stand("tea"), stand("tea-2", ["hh:hartfield"])]), asItWas, "one draft names somebody: no line");
  assert.match(offer(two, [stand("tea")]), asItWas, "one draft could not be read back, and it might name someone: no line");
  assert.match(offer(two, undefined), asItWas, "none read back: no line");
});

test("AN EMPTY ROOM: an empty present list reads as nobody, the same as none", () => {
  const stand = (present) => ({ slug: "tea", properties: { recounting: "x", ...(present ? { present } : {}) } });
  assert.notEqual(S.emptyRoomLine(["hosty/tea"], [stand([])]), "");
  assert.notEqual(S.emptyRoomLine(["hosty/tea"], [stand(null)]), "");
  assert.equal(S.emptyRoomLine(["hosty/tea"], [stand(["hh:hartfield"])]), "", "the host's own house acting there counts: the host was there");
});

// Rivet's lead read of office #1530 (18 Dec 2026): `present` is editable, and the ask itself says it may be cleared. A host who
// clears it and leaves the recounting as it was has a copy that names no one, though people were there. The line may only say
// what the copy records now, with its "if": never that nobody acted there, nor that the host was absent. Fails at 1854fbd6.
test("AN EMPTY ROOM: a copy whose present was cleared is described as it stands, never as proof that nobody came", async () => {
  const cleared = published("hosty/tea", { data: { ...published("hosty/tea").data, present: undefined } });
  const [row] = await S.withStakedCopies([stakedRow(["hosty/tea"])], async () => [cleared], { own: OWN });
  const line = S.emptyRoomLine(row.sparks, row.as_it_stands);
  assert.match(line, /as it stands/, "it speaks of the copy as it now stands");
  assert.match(line, /: if nobody came,/, "the claim stays conditional");
  assert.doesNotMatch(line, /public act|while it ran|was at your event|within \d+ m/, "nothing inferred about who acted there or when");
  const draft = S.emptyRoomLine(["hosty/tea"], [{ slug: "tea", properties: { recounting: "Tea" } }], "spark draft");
  assert.doesNotMatch(draft, /public act|while it ran|was at your event/);
});
