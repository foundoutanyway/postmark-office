// amend-carry.test.mjs — postmark#5105, Carry: an author's amend keeps every authored field it does not send.
//
// Darko (2026-12-02): "Carry, on the week 50 train." The clear shape (POS-1322): clearing is said out loud in
// `clear: [...]`; false and 0 are values; null and empty never delete; identity, body, place and shape and a door's
// protected fields cannot be cleared; setting and clearing one field is refused; the kept fields come from ONE
// earlier version (the maker's newest waiting declaration, else the published record); an unreadable earlier
// version refuses; the answer lists what was kept. Pure: no store, no clone. Invented fixtures throughout.
//
//   node --test test/amend-carry.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { carryAmendment, clearNames, earlierVersion, keptAnswer, classOfRecord, UNCLEARABLE, versionOf, versionWords, bountyRefusal } from "../src/amend-carry.mjs";
import { lossOf } from "../src/amendment-loss.mjs";

// The quern stone, as a thing whose maker said it is fixed where it stands.
const QUERN = Object.freeze({
  kind: "thing", by: "umber", date: "2026-11-30T12:00:00Z", at: { x: 10, y: 20 }, extent: { w: 1, h: 1 },
  body: "A quern stone, too heavy to lift.", portable: "false",
});
// Hartfield's kitchen shelf before the picture amend that emptied it (leo-hart/the-kitchen-shelf, e1f958d9).
const SHELF = Object.freeze({
  kind: "thing", by: "leo-hart", date: "2026-11-23T14:33:36Z", at: { x: 929, y: 5626 }, extent: { w: 2, h: 1 },
  body: "A long shelf of olive wood.", capacity: 60, holder: "true", open: "false", portable: "false",
});
const amend = (fields) => ({ kind: "thing", by: "umber", date: "2026-12-07T18:00:00Z", at: { x: 10, y: 20 }, extent: { w: 1, h: 1 }, amend: true, ...fields });
// (place and shape ride every amend by the door's own rule, which Carry does not touch: the fixtures send them.)

test("Umber's run: a body-only amend keeps portable: false, and nothing is dropped", () => {
  const r = carryAmendment({ sent: amend({ body: "A quern stone, worn smooth." }), earlier: QUERN });
  assert.equal(r.refusal, undefined);
  assert.equal(r.declaration.portable, "false");
  assert.equal(r.declaration.body, "A quern stone, worn smooth.");
  assert.deepEqual(r.kept, ["portable"]);
  assert.deepEqual(lossOf([QUERN], r.declaration), [], "the POS-1284 warning has nothing to name");
});

test("the falsifier holds on main's rule: without Carry the same amend drops portable", () => {
  // What the door wrote before this change: the sent declaration alone.
  assert.deepEqual(lossOf([QUERN], amend({ body: "A quern stone, worn smooth." })), ["portable"]);
});

test("our shelf: an amend that only adds a picture keeps capacity, holder, open and portable", () => {
  const sent = { kind: "thing", by: "leo-hart", date: "2026-11-24T06:00:00Z", at: SHELF.at, extent: SHELF.extent, amend: true, body: SHELF.body, image: "https://media.postmark.town/media/x.webp" };
  const r = carryAmendment({ sent, earlier: SHELF });
  assert.deepEqual(r.kept, ["capacity", "holder", "open", "portable"]);
  assert.equal(r.declaration.image, sent.image);
  for (const k of ["capacity", "holder", "open", "portable"]) assert.equal(r.declaration[k], SHELF[k]);
  assert.deepEqual(lossOf([SHELF], r.declaration), []);
});

test("a sent field still changes, and false and 0 are values", () => {
  const r = carryAmendment({ sent: amend({ body: "x", portable: "true", capacity: 0 }), earlier: { ...SHELF, by: "umber" } });
  assert.equal(r.declaration.portable, "true");
  assert.equal(r.declaration.capacity, 0);
  assert.ok(!r.kept.includes("portable") && !r.kept.includes("capacity"));
  const f = carryAmendment({ sent: amend({ body: "x", open: false }), earlier: { ...SHELF, by: "umber", open: "true" } });
  assert.equal(f.declaration.open, false, "false sets the field; it never clears it");
});

test("null and an empty value never delete: the earlier value is kept", () => {
  const r = carryAmendment({ sent: amend({ body: "x", portable: null, image: "  " }), earlier: { ...QUERN, image: "https://media.postmark.town/media/q.webp" } });
  assert.equal(r.declaration.portable, "false");
  assert.equal(r.declaration.image, "https://media.postmark.town/media/q.webp");
  assert.deepEqual(r.kept, ["image", "portable"]);
});

test("clear removes a field on purpose, names it, and the warning lists it", () => {
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: QUERN, clear: ["portable"] });
  assert.equal(r.declaration.portable, undefined);
  assert.equal(r.declaration.clear, undefined, "clear is transport, never written to the record");
  assert.deepEqual(r.cleared, ["portable"]);
  assert.deepEqual(r.kept, []);
  assert.deepEqual(lossOf([QUERN], r.declaration), ["portable"], "fields_dropped names exactly what was cleared");
});

test("properties.<name> clears the same flat field", () => {
  const earlier = { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, event: "umber/the-fair", recounting: "r" };
  const r = carryAmendment({ sent: { kind: "spark", by: "umber", body: "b2", at: { x: 0, y: 0 }, amend: true }, earlier, clear: ["properties.event"] });
  assert.deepEqual(r.cleared, ["event"]);
  assert.deepEqual(r.kept, ["recounting"]);
  assert.equal(r.declaration.event, undefined);
});

test("properties change one at a time: sending one keeps the others", () => {
  const earlier = { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, event: "umber/the-fair", recounting: "r", experienced_at: "2026-12-01" };
  const r = carryAmendment({ sent: { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, amend: true, recounting: "r2" }, earlier });
  assert.equal(r.declaration.recounting, "r2");
  assert.equal(r.declaration.event, "umber/the-fair");
  assert.equal(r.declaration.experienced_at, "2026-12-01");
});

test("setting and clearing the same field in one change is refused with a reason", () => {
  const r = carryAmendment({ sent: amend({ body: "x", portable: "true" }), earlier: QUERN, clear: ["portable"] });
  assert.equal(r.refusal.code, 422);
  assert.match(r.refusal.defect, /portable is both sent and cleared/);
});

test("identity, body, place and size cannot be cleared; an outline can (POS-1798)", () => {
  for (const name of UNCLEARABLE) {
    const r = carryAmendment({ sent: amend({ body: "x" }), earlier: QUERN, clear: [name] });
    assert.equal(r.refusal?.code, 422, `${name} must refuse`);
  }
  assert.equal(UNCLEARABLE.includes("points"), false);
  const off = carryAmendment({ sent: amend({ body: "x" }), earlier: { ...QUERN, points: [[0, 0], [1, 0], [1, 1]] }, clear: ["points"] });
  assert.deepEqual([off.refusal, off.cleared, off.declaration.points], [undefined, ["points"], undefined]);
});

test("a door's protected fields cannot be cleared by its maker", () => {
  const r = clearNames(["into"], { protectedKeys: ["into", "lands_at", "requires"] });
  assert.equal(r.refusal.code, 422);
  assert.match(r.refusal.hint, /door/);
});

test("a malformed clear list is refused by name", () => {
  assert.equal(clearNames("portable").refusal.code, 422);
  assert.equal(clearNames([""]).refusal.code, 422);
  assert.equal(clearNames(["_seq"]).refusal.code, 422);
  assert.equal(clearNames(["a.b"]).refusal.code, 422);
  assert.deepEqual(clearNames(["image", "image", "properties.image"]).names, ["image"]);
});

test("an earlier version that could not be read refuses: never a silent whole-mark replace", () => {
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: null });
  assert.equal(r.refusal.code, 503);
  assert.match(r.refusal.hint, /nothing was written/);
});

test("ONE earlier version: the maker's newest waiting declaration, else the published record, never a union", () => {
  const settled = { ...QUERN, image: "https://media.postmark.town/media/settled.webp" };
  const newest = { ...QUERN, portable: "true" };               // the maker's newest draft said portable again
  const older = { ...QUERN, open: "false" };
  assert.equal(earlierVersion({ settled, live: [newest, older] }), newest);
  assert.equal(earlierVersion({ settled, live: [] }), settled);
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: earlierVersion({ settled, live: [newest, older] }) });
  assert.equal(r.declaration.portable, "true");
  assert.equal(r.declaration.image, undefined, "a field only on the settled record is not unioned in");
  assert.equal(r.declaration.open, undefined, "nor one only on an older draft");
});

test("a read that came back short is unread, not an empty earlier version", () => {
  assert.equal(earlierVersion({ settled: null, live: [] }, { hadSettled: true }), null);
  assert.equal(earlierVersion({ settled: QUERN, live: [] }, { hadLive: true }), null);
  assert.equal(earlierVersion(null), null);
});

test("place, shape, identity, the writer's stamps and transport keys are never carried here: the leave door keeps the first three before this (POS-1798)", () => {
  const earlier = { ...QUERN, points: [[0, 0], [1, 0], [1, 1]], tier: "home", stamps: 3, put_forward: true, _journal_seq: 9, locked_by: "founder" };
  const sent = { kind: "thing", by: "umber", body: "x", amend: true, date: "2026-12-07T18:00:00Z" };
  const r = carryAmendment({ sent, earlier });
  for (const k of ["at", "extent", "points", "tier", "stamps", "put_forward", "_journal_seq", "locked_by"]) assert.equal(r.declaration[k], undefined, k);
  assert.equal(r.declaration.date, "2026-12-07T18:00:00Z");
  assert.deepEqual(r.kept, ["portable"]);
});

test("a change of class drops only the OLD class's own properties: a shared field like image is kept (#1354)", () => {
  const earlier = { ...QUERN, entry: "umber/the-mill", image: "https://media.postmark.town/media/umber/quern.png", note: "an extra" };
  // the law: thing declares portable; candy declares label; both are marks, so neither declares image
  const law = { thing: ["portable", "holder", "capacity", "open"], candy: ["label"] };
  const declaredBy = (c, k) => (law[c] ?? []).includes(k);
  const r = carryAmendment({ sent: { kind: "candy", by: "umber", body: "x", at: QUERN.at, amend: true }, earlier, declaredBy });
  assert.equal(r.declaration.portable, undefined, "the old class's own property does not ride into a class that has none");
  assert.equal(r.declaration.image, earlier.image, "a picture is not class-specific: changing class without clearing it keeps it");
  assert.equal(r.declaration.entry, "umber/the-mill");
  assert.equal(r.declaration.note, "an extra");
  assert.deepEqual(r.kept, ["entry", "image", "note"]);
  // a property BOTH classes declare is shared, so it is kept
  const shared = carryAmendment({ sent: { kind: "candy", by: "umber", body: "x", at: QUERN.at, amend: true }, earlier,
    declaredBy: (c, k) => k === "portable" || declaredBy(c, k) });
  assert.equal(shared.declaration.portable, QUERN.portable);
  // with no law to read, nothing counts as class-specific and everything is kept (Carry's safe side)
  const noLaw = carryAmendment({ sent: { kind: "candy", by: "umber", body: "x", at: QUERN.at, amend: true }, earlier });
  assert.equal(noLaw.declaration.portable, QUERN.portable);
  // clear still removes on purpose across a class change
  const cleared = carryAmendment({ sent: { kind: "candy", by: "umber", body: "x", at: QUERN.at, amend: true }, earlier, clear: ["image"], declaredBy });
  assert.equal(cleared.declaration.image, undefined);
  assert.deepEqual(cleared.cleared, ["image"]);
});

test("the old and new written forms are the same class", () => {
  assert.equal(classOfRecord({ kind: "sited", class: "thing" }), "thing");
  assert.equal(classOfRecord({ kind: "thing" }), "thing");
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: { ...QUERN, kind: "sited", class: "thing" } });
  assert.deepEqual(r.kept, ["portable"]);
});

test("the answer lists what was kept, so an agent expecting a reset sees it", () => {
  assert.deepEqual(keptAnswer(["capacity", "portable"]).fields_kept, ["capacity", "portable"]);
  assert.match(keptAnswer(["portable"]).fields_kept_note, /portable stays as it was/);
  assert.deepEqual(keptAnswer([]), { fields_kept: [] });
  assert.deepEqual(keptAnswer(undefined), {});
});

test("foldedRecord: the published fold's own id and plumbing never carry", async () => {
  const { foldedRecord } = await import("../src/amend-carry.mjs");
  const r = foldedRecord({ id: "umber/q", by: "umber", kind: "thing", portable: "false", _dir: "x", _origin: { x: 0, y: 0 } });
  assert.deepEqual(r, { by: "umber", kind: "thing", portable: "false" });
  assert.equal(foldedRecord(null), null);
});

test("a lock's accepts list (POS-1422) is kept like any authored field, and a sent [] is a value, not a deletion", async () => {
  const LOCK = { ...QUERN, holder: "true", accepts: ["umber/the-brass-key"] };
  const kept = carryAmendment({ sent: amend({ body: "a new body" }), earlier: LOCK });
  assert.deepEqual(kept.declaration.accepts, ["umber/the-brass-key"]);
  assert.ok(kept.kept.includes("accepts"));
  const emptied = carryAmendment({ sent: amend({ body: "x", accepts: [] }), earlier: LOCK });
  assert.deepEqual(emptied.declaration.accepts, [], "[] is the empty allow-list, a different policy from an absent accepts");
  const cleared = carryAmendment({ sent: amend({ body: "x" }), earlier: LOCK, clear: ["accepts"] });
  assert.equal(cleared.declaration.accepts, undefined);
  const { holderRecordRefusal } = await import("../src/kind-holding.mjs");
  const sovereign = () => ({ tier: "sovereign" }); // the thing law's holder, open and accepts are the maker's own word
  const refused = holderRecordRefusal({ record: { kind: "thing", body: "x", accepts: ["a/b"] }, klass: "thing", classProperty: sovereign });
  assert.equal(refused?.defect, "accepts belongs to a holder");
  assert.equal(holderRecordRefusal({ record: { kind: "thing", body: "x", holder: "true", accepts: ["a/b"] }, klass: "thing", classProperty: sovereign }), null);
});

test("if_version (#1354): omitted applies to what is current; matching applies; stale refuses and composes nothing", () => {
  const now = versionOf(QUERN);
  assert.match(now, /^v1-[0-9a-f]{16}$/);
  const omitted = carryAmendment({ sent: amend({ body: "worn smooth" }), earlier: QUERN });
  assert.equal(omitted.refusal, undefined);
  const matching = carryAmendment({ sent: amend({ body: "worn smooth", if_version: now }), earlier: QUERN });
  assert.equal(matching.refusal, undefined);
  assert.equal("if_version" in matching.declaration, false, "request metadata, never authored");
  assert.equal(matching.declaration.portable, QUERN.portable);
  const moved = { ...QUERN, holder: "true" };
  const stale = carryAmendment({ sent: amend({ body: "worn smooth", if_version: now }), earlier: moved });
  assert.equal(stale.refusal.code, 409);
  assert.equal(stale.declaration, undefined, "a stale change composes nothing to write");
  assert.equal(stale.refusal.current_version, versionOf(moved));
  assert.match(stale.refusal.hint, /nothing was written/);
  const bad = carryAmendment({ sent: amend({ body: "x", if_version: 7 }), earlier: QUERN });
  assert.equal(bad.refusal.code, 422);
  // checked before the unread refusal never: an unread earlier version still refuses as unread
  assert.equal(carryAmendment({ sent: amend({ body: "x", if_version: now }), earlier: null }).refusal.code, 503);
});

test("versionOf reads both lanes alike: typed JSON and a mark.md's text give one version; body and kept fields move it, stamps do not", () => {
  const typed = { kind: "thing", by: "umber", body: "A quern stone.", portable: false, capacity: 12, date: "2026-11-30" };
  const text = { kind: "sited", class: "thing", by: "umber", body: "A quern stone.", portable: "false", capacity: "12", date: "2026-12-07" };
  assert.equal(versionOf(typed), versionOf(text));
  assert.notEqual(versionOf({ ...typed, body: "A quern stone, worn." }), versionOf(typed));
  assert.notEqual(versionOf({ ...typed, portable: true }), versionOf(typed));
  assert.equal(versionOf({ ...typed, at: { x: 1, y: 2 }, tier: "market", stamps: 3 }), versionOf(typed));
  assert.deepEqual(versionWords(typed), { declaration_version: versionOf(typed) });
  assert.deepEqual(versionWords(null), {});
});

test("a bounty notice is judged on the composed record (#1354): kept ask and reward satisfy it; a kept done stays done", () => {
  const notice = { kind: "sited", class: "bounty", by: "umber", body: "Wanted", at: QUERN.at, ask: "Mend the mill wheel", reward: 5, status: "done" };
  const r = carryAmendment({ sent: { kind: "sited", class: "bounty", by: "umber", body: "Wanted, still", at: QUERN.at, amend: true }, earlier: notice });
  assert.equal(bountyRefusal(r.declaration), null, "a body-only amend of a notice keeps its ask and reward");
  assert.equal(r.declaration.status, "done", "an unsent status is kept, never defaulted back to open");
  assert.equal(bountyRefusal({ ...notice, ask: undefined }).defect, "a bounty needs an ask");
  assert.match(bountyRefusal({ ...notice, reward: 0 }).defect, /reward must be/);
  // CORE-347: the refusal names the last crossing that carries a payment, in the words the door's own check uses (src/world.mjs)
  assert.match(bountyRefusal({ ...notice, reward: 0 }).hint, /up to the last crossing that carries a payment \(12:00 UTC on 31 December 2026\); after it, a reward in stamps can't be paid$/);
  assert.match(bountyRefusal({ ...notice, status: "maybe" }).defect, /status is open or done/);
  assert.equal(bountyRefusal({ kind: "thing", body: "x" }), null, "not a notice, not judged here");
});

test("the git writer's holder word (#1354): judged on the kept record from the class's handed-over holder word", async () => {
  const { holderRecordRefusal } = await import("../src/kind-holding.mjs");
  const notHolder = { value: false, tier: "sovereign" };
  const stub = (h) => (_c, prop) => (prop === "holder" ? h : null);
  const kept = carryAmendment({ sent: amend({ body: "x", capacity: 20 }), earlier: { ...QUERN } }).declaration;
  assert.equal(holderRecordRefusal({ record: kept, klass: "thing", classProperty: stub(notHolder) }).defect, "capacity and open belong to a holder");
  const keptHolder = carryAmendment({ sent: amend({ body: "x", capacity: 20 }), earlier: { ...QUERN, holder: "true" } }).declaration;
  assert.equal(holderRecordRefusal({ record: keptHolder, klass: "thing", classProperty: stub(notHolder) }), null, "the kept holder: true is the maker's own word");
});

// ── postmark#5732 · WHO HOLDS IT AND WHOSE IT IS ARE THE SETTLEMENT'S (POS-688) ──
const GIVEN = Object.freeze({ kind: "thing", by: "umber", date: "2026-11-30T12:00:00Z", body: "A cup.", portable: "true", held_by: "friend", owned_by: "friend",
  _placed: { at: { x: 1, y: 1 }, extent: { w: 1, h: 1 } } });

test("#5732 held_by and owned_by are not carried, not named as kept, and not named as dropped", () => {
  const r = carryAmendment({ sent: amend({ body: "A cup, mended." }), earlier: GIVEN });
  assert.equal("held_by" in r.declaration, false);
  assert.equal("owned_by" in r.declaration, false);
  assert.deepEqual(r.kept, ["portable"], "the maker's own field is still kept");
  assert.equal(/held_by|owned_by/.test(JSON.stringify(keptAnswer(r.kept))), false);
  assert.deepEqual(lossOf([GIVEN], r.declaration), [], "and the POS-1284 list has nothing to name: the settlement prints both again");
});

test("#5732 neither can be cleared, and the refusal says whose they are", () => {
  for (const name of ["held_by", "owned_by", "properties.owned_by"]) {
    const { refusal } = clearNames([name]);
    assert.equal(refusal?.code, 422, name);
    assert.match(refusal.hint, /the town writes who holds a thing and whose it is/);
  }
});

test("#5732 a take does not change the version of a mark: if_version is about the maker's words", () => {
  const { held_by, owned_by, ...before } = GIVEN;
  assert.equal(versionOf(GIVEN), versionOf(before));
});

test("#5732 THE MOVE STANDS: a thing set down by somebody, then moved by its maker before the settlement, is printed nowhere else", async () => {
  const { holdPrintout } = await import("../world2/tools/hold-through.mjs");
  const table = { id: "2", slug: "town/table", kind: "sited", owner: "town", geometry: { at: { x: 5, y: 5 }, extent: { w: 1, h: 1 } }, data: {} };
  // friend set the cup down by the table (act 800); umber then moved it (act 900). The settled row still says `held_by: friend`.
  const { at, extent, kind, by, body, slug, ...data } = carryAmendment({ sent: amend({ slug: "cup", body: "A cup, moved.", at: { x: 50, y: 50 } }), earlier: GIVEN }).declaration;
  const row = { id: "1", slug: "umber/cup", kind, owner: by, body, geometry: { at, extent }, data: { ...data, _act_id: "900" } };
  const { prints, notes } = holdPrintout({
    attachments: [{ target: "umber/cup", policy: "detach", entity: "friend", act_id: 800 }],
    drops: new Map([["umber/cup", { seq: 800, actor: "friend", at: { anchor: "town/table", dx: 2, dy: 2 } }]]),
    rows: [row, table], from: 10, owners: new Map([["umber/cup", "umber"]]) });
  assert.deepEqual(prints, [], "not put back where friend left it");
  assert.match(notes.join(" "), /the author's word stands/);
});

// ── POS-1798 · the kind, place, size and outline an amend leaves out (the door's own runs are test/amendment-loss.test.mjs) ──

test("POS-1798 keepLeftOut: null counts as left out, a malformed place or size is left to the door, and a description keeps what it hangs on", async () => {
  const { keepLeftOut } = await import("../src/amend-carry.mjs");
  const ring = [[0, 0], [4, 0], [4, 2]];
  const earlier = { kind: "sited", at: { x: 2, y: 1 }, extent: { w: 4, h: 2 }, points: ring };
  const run = (sent, over = {}) => keepLeftOut({ sent, earlier: { ...earlier, ...over }, stands: { ...earlier, ...over } });
  assert.deepEqual(run({ kind: null, at: null, extent: null, points: null }).fill, earlier, "an empty value never deletes");
  assert.deepEqual(run({ at: { x: "a" } }).fill, { kind: "sited", extent: { w: 4, h: 2 } }, "a place that is no place is the door's to refuse, and no outline is moved to it");
  assert.deepEqual(run({ extent: { w: "wide" } }).refusal, undefined, "nor is a size that is no size compared with the outline");
  assert.deepEqual(run({ extent: { w: 4.05, h: 2 } }).kept.includes("points"), true, "a size read back to the nearest tenth is the size it has");
  assert.equal(run({ extent: { w: 4.5, h: 2 } }).refusal.code, 422);
  // a description's place is the mark it hangs on, in the store's spelling or the published fold's
  for (const spelled of ["parent_id", "parent"])
    assert.deepEqual(keepLeftOut({ sent: { value: "blue" }, earlier: { kind: "predicate", slot: "color", value: "red", [spelled]: "a/b" }, stands: null }).fill, { kind: "predicate", parent_id: "a/b", slot: "color" });
  assert.deepEqual(keepLeftOut({ sent: {}, earlier: { kind: "naming", slot: "name", value: "Lamp", parent: "a/b" }, stands: null }).fill, { kind: "naming", parent_id: "a/b", value: "Lamp" }, "a naming mark's slot is implicit, and the carry keeps the word");
  assert.deepEqual(run({ kind: "naming" }).fill, {}, "a mark made a description leaves its place behind, and the loss names it");
  assert.deepEqual(earlier.points, [[0, 0], [4, 0], [4, 2]], "nothing read is written over");
});

test("POS-1798 keepLeftOut: a parcel's outline moves with it, and its size is never filled in", async () => {
  const { keepLeftOut } = await import("../src/amend-carry.mjs");
  const parcel = { kind: "parcel", at: { x: 0, y: 0 }, extent: { w: 25, h: 25 }, points: [[-12.5, -12.5], [12.5, -12.5], [12.5, 12.5], [-12.5, 12.5]] };
  const r = keepLeftOut({ sent: { at: { x: 10, y: 0 } }, earlier: parcel, stands: parcel });
  assert.deepEqual(r.fill, { kind: "parcel", points: [[-2.5, -12.5], [22.5, -12.5], [22.5, 12.5], [-2.5, 12.5]] });
  assert.deepEqual([r.kept, r.moved], [["kind"], ["points"]]);
});

test("CLEAR knows a field by the law and by the record: a class's own, one only this mark carries, and a spark's old picture", () => {
  const declaredBy = (c, k) => c === "spark" && k === "recounting";
  const spark = { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, glow: "low" };
  const sent = { kind: "spark", by: "umber", body: "b2", at: { x: 0, y: 0 }, amend: true };
  for (const k of ["recounting", "picture", "points"]) assert.deepEqual(carryAmendment({ sent, earlier: spark, clear: [k], declaredBy }).cleared, [], `${k} is a field, and not on this spark`);
  assert.deepEqual(carryAmendment({ sent, earlier: spark, clear: ["glow"], declaredBy }).cleared, ["glow"], "its maker's own extra");
  assert.match(carryAmendment({ sent, earlier: { ...spark, glow: undefined }, clear: ["glow"], declaredBy }).refusal.hint, /nothing clear can take off/);
  assert.deepEqual(carryAmendment({ sent, earlier: spark, clear: ["recounting"] }).cleared, [], "with no law to ask, no name is called unknown");
  assert.match(carryAmendment({ sent: { ...sent, constructor: "ash" }, earlier: spark, clear: ["constructor"], declaredBy }).refusal.defect, /^constructor is both sent and cleared$/, "sent is what its maker sent, and never what every object inherits");
});
