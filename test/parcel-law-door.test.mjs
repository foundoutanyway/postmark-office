// parcel-law-door.test.mjs — THE OFFICE SPEAKS THE WORLD'S PARCEL LAW (Darko, 2026-10-04; Linear POS-368).
//
// "One parcel per resident, three per household. Yes." The law marks live in
// the world (the-town/claim-cap, the-town/one-per-resident) and so does the
// sentence (postmark-world tools/marks-fold.mjs § ONE_PER_RESIDENT_REFUSAL).
// The office's doors refuse the same claim one step earlier, with the same
// words: src/parcel-law.mjs hands back the fold's own constant when the clone
// carries it, and its copy only when it does not. This file holds the copy
// byte-equal to the world's, so the two cannot drift silently.
//
// The world constant ships with postmark-world #143. Until the pinned clone
// carries it, the equality skips BY NAME; point WORLD_LAW_CLONE at a world tree
// that has it (e.g. a pool tree on pos-368/parcel-law) to run it now.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  ONE_PER_RESIDENT_SENTENCE, ONE_PER_RESIDENT_LAW, CLAIM_CAP_LAW,
  onePerResidentDefect, onePerResidentHint, capHint, residentParcels, isPriorEstate,
} from "../src/parcel-law.mjs";
import { parcelRoomNoteOf } from "../src/parcel-room.mjs";

const LAW_CLONE = process.env.WORLD_LAW_CLONE || process.env.WORLD_CLONE || "";
const foldPath = LAW_CLONE ? join(LAW_CLONE, "tools", "marks-fold.mjs") : "";
const fold = foldPath && existsSync(foldPath) ? await import(pathToFileURL(foldPath).href).catch(() => null) : null;
const hasLaw = typeof fold?.ONE_PER_RESIDENT_REFUSAL === "string";

test(`the office's copy of the one-per-resident sentence IS the world's${hasLaw ? "" : " (SKIPPED: the world clone predates postmark-world #143 — set WORLD_LAW_CLONE)"}`,
  { skip: !hasLaw }, () => {
    assert.equal(ONE_PER_RESIDENT_SENTENCE, fold.ONE_PER_RESIDENT_REFUSAL, "byte for byte");
    assert.equal(ONE_PER_RESIDENT_LAW, fold.ONE_PER_RESIDENT_LAW);
    assert.equal(CLAIM_CAP_LAW, fold.CLAIM_CAP_LAW);
    assert.equal(onePerResidentDefect(fold), fold.ONE_PER_RESIDENT_REFUSAL, "and the door hands back the fold's own");
    assert.equal(isPriorEstate(fold, "sol-am-lichterfenster/driftlight-house-parcel"), true, "Driftlight is prior estate, by the fold's own map");
  });

test("the sentence is Darko's and names its law; an old clone falls back to the copy", () => {
  assert.ok(ONE_PER_RESIDENT_SENTENCE.startsWith("this resident already holds a parcel; a household may hold up to three, one per resident"));
  assert.ok(ONE_PER_RESIDENT_SENTENCE.includes("the-town/one-per-resident"));
  assert.equal(onePerResidentDefect({}), ONE_PER_RESIDENT_SENTENCE, "a clone with no constant");
  assert.equal(onePerResidentDefect(null), ONE_PER_RESIDENT_SENTENCE);
  assert.doesNotMatch(ONE_PER_RESIDENT_SENTENCE, /—/, "no em dash: the receipt groups a refusal by the text before one");
});

test("the hints: the cap names both laws and keeps the phrase the door's falsifiers read; the per-resident hint names the parcel held", () => {
  assert.match(capHint(3, "2026-07-30"), /capped at 3 per household, one per resident \(the-town\/claim-cap, ruled 2026-07-30/);
  assert.match(onePerResidentHint("ash/the-roost-parcel"), /^you hold ash\/the-roost-parcel — to move your ground, amend that parcel/);
  // POS-1355: the housemate clause is conditional on room, never "within the household's three"
  assert.match(onePerResidentHint("a/b", { held: 1, room: 1 }), /A housemate may claim their own when the household has room: it has no room now \(it holds 1 and has room for 1\)$/);
  assert.match(onePerResidentHint("a/b", { held: 1, room: 3 }), /when the household has room: it has room now \(it holds 1 and has room for 3\)$/);
  assert.match(onePerResidentHint("a/b"), /when the household has room: whether it has room now could not be read here$/, "unread: no number");
  assert.doesNotMatch(onePerResidentHint("a/b"), /three|\d/, "an unread room is never guessed");
});

test("a resident's parcels are their own, never a housemate's, and never the one being written", () => {
  const marks = [
    { id: "ash/one", kind: "parcel", by: "ash" },
    { id: "birch/two", kind: "parcel", by: "birch" },
    { id: "ash/a-shed", kind: "sited", by: "ash" },
    { id: "ash/no-by-field", kind: "parcel" },
  ];
  assert.deepEqual(residentParcels(marks, "ash").map((m) => m.id), ["ash/one", "ash/no-by-field"]);
  assert.deepEqual(residentParcels(marks, "ash", "ash/one").map((m) => m.id), ["ash/no-by-field"]);
  assert.deepEqual(residentParcels(marks, "elm"), []);
});

test("[pin] neither door refuses a parcel on a limit: the cap and one-per-resident are the settlement's (POS-364, R11)", () => {
  // R11, Darko 2026-10-04: the office accepts every physically legal act; the settlement applies limits in act order (POS-364).
  const world = readFileSync(new URL("../src/world.mjs", import.meta.url), "utf8");
  const exec = readFileSync(new URL("../src/leave-exec.mjs", import.meta.url), "utf8");
  for (const [name, src] of [["world.mjs", world], ["leave-exec.mjs", exec]]) {
    assert.ok(!src.includes("capHint("), `${name} no longer refuses at the household cap`);
  }
  // One-per-resident is ADVICE at the door since POS-1355 (the sentence is said, the claim is written), so the old source pin
  // (no `onePerResidentDefect(` call at all) is replaced by the behavior it stood for: the sentence is only ever handed back
  // as the courtesy's note, which names a held parcel and carries no refusal, never thrown from either door.
  assert.ok(!exec.includes("onePerResidentDefect("), "leave-exec.mjs says nothing about it");
  assert.doesNotMatch(world, /bounce\([^)]*onePerResident/, "world.mjs never bounces on it");
  assert.doesNotMatch(world, /throw[^;\n]*onePerResident/, "nor throws it");
  const note = parcelRoomNoteOf({ kind: "parcel", held: 1, fact: undefined, engine: {}, by: "ash", own: ["ash/one"] });
  assert.equal(typeof note.note, "string", "a second claim is answered with words");
  assert.match(note.note, /Your claim is written/, "and the write stands");
  assert.equal("error" in note, false, "no refusal rides on it");
  assert.ok(!world.includes("refuseHeldParcel("), "nor the placement made on a resident's behalf");
});

test("[pin] the home block answers per resident: via, parcel_id, home_mark ride beside the four keys", () => {
  const world = readFileSync(new URL("../src/world.mjs", import.meta.url), "utf8");
  for (const field of ["via: home.via", "parcel_id: home.parcel_id", "home_mark: home.home_mark", "declaration: home.declaration"])
    assert.ok(world.includes(field), `worldBlockForHandle carries ${field}`);
  assert.match(world, /return \{ mark_id: home\.mark_id, x: home\.x, y: home\.y, sited: true,/, "the four keys are unchanged");
});
