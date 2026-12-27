// pos-1630-spark-image-alias.test.mjs — A SPARK'S PICTURE IS ITS IMAGE (POS-1630; Darko 2026-12-14 on POS-1607: "yes for now let's make both
// image and picture display the same, with picture overriding image, and add it to Sparks and Flares project as something we need to fix so
// picture is made old name and image becomes the main field").
//
// Every write here is REAL: the leave door (world.mjs § leaveMarkViaOffice) on the journal road with prod's flags and the claim docket on, an
// embedded store, the pinned world clone's spark class; each answer is asserted a success before its record is read back from the store's own
// draft claim (`claims.data`, and the declaration the deferred act carries), then through the site's read (event-sparks.mjs § sparkView).
//   P1  THE CANONICAL WRITE: a held legacy `properties.picture` is written as the mark's own `image`, with no `picture`; a sent image too
//   P2  BOTH NAMES: the picture overrides an image sent beside it, and that image is still judged first (an off-host or unheld one refused)
//   P3  THE SPARK VERB: world { do: "spark" } takes `image` (the main field) and `picture` (the older name), and both land as `image`
//   P4  THE NAMED FALLBACK (legacy-picture compatibility): an off-host and a ledger-unheld picture, each already accepted, are written
//       exactly as they were, in `picture`, and read back whole; an amend's fallback picture replaces the old one in `picture` too; a
//       structured one is refused by the World's own spark law as it always was (at this pin a spark's picture is text), never promoted
//   P5  THE MIGRATION (POS-1631's form): picture A, then image B with clear: ["picture"] → no legacy picture, the read shows B; the
//       omission control keeps A; a promotable legacy update shows its new value with no legacy field; both sent and cleared is refused
//   P6  AN AMEND THAT SENDS NO PICTURE keeps the picture, the image and the prompt it had
//   P7  THE IMAGE WALL STANDS: an explicit off-host or unheld image is refused on a spark as on any mark
//   P8  COMPLETION (world.mjs § planSparkLeave): no picture, no image; a held picture planned as image; an unheld one kept as picture
//   P9  OLD RECORDS READ AS THEY DID: picture over image, a structured picture as it stands, the prompt untouched
// THE FALSIFIER: restore picture-only persistence (world.mjs § sparkPictureAsImage answering `asItWas` always) and P1, P3 and P5's promotable
// update go red on the canonical-write assertions. Every house, handle, picture and mark here is invented.
//   node --import ./test/helpers/sparse-guard.mjs --test --test-concurrency=1 test/pos-1630-spark-image-alias.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startStore } from "./helpers/embedded-store.mjs";
import { holdMedia } from "./helpers/media-ledger.mjs";

const CLONE = join(process.cwd(), "world-clone");
const SKIP = !existsSync(join(CLONE, "tools", "spark.mjs")) && "no pinned world clone with the spark class (World #391) in this tree";
const store = await startStore({ db: "pos1630_spark_image" });
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE", "WORLD_SINGLE_LOG", "WORLD2_CANDLE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));
// THE JOURNAL ROAD (prod's flags, as test/spark-verb-door.test.mjs runs it), with the claim docket on so a draft is the store's own claim
Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "mark", W2_GUARDS: "1", WORLD_CLONE: CLONE, WORLD_SINGLE_LOG: "1", WORLD2_CANDLE: "1" });
const { reloadLawSnapshot, resetLawSnapshot, LAW_REFRESH_SQLS } = await import("../src/law-snapshot.mjs");
const { useMediaLedger } = await import("../src/media.mjs");
const { sparkView, draftAsItStands } = await import("../src/event-sparks.mjs");
after(async () => {
  resetLawSnapshot(); useMediaLedger(null);
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  await store.stop();
});

// the spark class and its own properties, read off the pinned clone's property marks (picture and image_prompt among them)
const SHA = "e".repeat(40);
const SPARK_DIR = join(CLONE, "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/postmark-node/mark/spark");
const classRow = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const propRow = (klass, name, dflt, tier, id) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property", key: `${klass}/${name}`, data: { class: klass, parent: null, name, tier, default: dflt, id } });
let lawReady = false;
async function setup() {
  if (lawReady) return;
  const fold = await import(pathToFileURL(join(CLONE, "tools", "marks-fold.mjs")));
  const props = readdirSync(SPARK_DIR).filter((d) => d.startsWith("spark-")).map((d) => {
    const rec = fold.parseRecord(readFileSync(join(SPARK_DIR, d, "mark.md"), "utf8"), `${d}/mark.md`);
    return propRow("spark", rec.name, rec.default ?? null, rec.tier, `the-town/${d}`);
  });
  assert.ok(props.some((p) => p.data.name === "picture") && props.some((p) => p.data.name === "image_prompt"), "the clone's spark class declares picture and image_prompt");
  const rows = [classRow("mark"), classRow("spark", { extends: "mark" }), ...props];
  await reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : rows }) });
  (await import("../src/world-classes.mjs")).resetClassRosterCache();
  const o = await store.connect("world2_owner");
  try { await o.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES ($1,now()-interval '1 day',now()+interval '1 day','open') ON CONFLICT DO NOTHING", [(await import("../src/world.mjs")).currentCrossing()]); }
  finally { await o.end(); }
  lawReady = true;
}

const KEY = { household: "pos1630-house", handles: new Set(["pos1630"]) };
const minted = (c) => `https://media.postmark.town/media/pos1630-house/${c.repeat(64)}.jpg`;
const A = minted("a"), B = minted("b"), C = minted("c"), UNHELD = minted("d");
const OFF_HOST = "https://example.invalid/sorbet.jpg";
const STRUCTURED = { src: "https://example.invalid/sorbet.jpg", credit: "a fixture painter", size: [640, 480] };
const PROMPT = "a sorbet counter at dusk, three lemons, one sour";
const holdAll = () => holdMedia(A, B, C);   // UNHELD is never held
const REQUIRED = { recounting: "The counter opened and the lemons ran out first.", experienced_at: "2026-11-20T10:00:00.000Z" };
let n = 0;
const spot = () => ({ x: 41000 + (++n) * 500, y: 41000 });
const leaveDoor = async (payload) => (await import("../src/world.mjs")).leaveMarkViaOffice(CLONE, payload, KEY);
/** A new spark draft through the leave door, asserted written. */
async function leaveSpark(slug, properties = {}, over = {}) {
  const out = await leaveDoor({ handle: "pos1630", kind: "spark", slug, body: `the ${slug}`, at: spot(), extent: { w: 120, h: 120 }, properties: { ...REQUIRED, ...properties }, ...over });
  assert.ok(out && !out.error && out.id === `pos1630/${slug}`, `the leave is written: ${JSON.stringify(out).slice(0, 300)}`);
  return out;
}
/** An amend of that draft (it sends the class's required fields, as the World's pre-check asks of every spark declaration), asserted written. */
async function amendSpark(slug, properties = {}, over = {}) {
  const at = (await claimOf(slug)).geometry.at;
  const out = await leaveDoor({ handle: "pos1630", kind: "spark", slug, body: `the ${slug}, amended`, at, extent: { w: 120, h: 120 }, amend: true, properties: { ...REQUIRED, ...properties }, ...over });
  assert.ok(out && !out.error && out.amended === true, `the amend succeeds: ${JSON.stringify(out).slice(0, 400)}`);
  return out;
}
const refusalOf = async (p) => { try { const r = await p; return r?.error ? r : null; } catch (e) { return e; } };
/** The draft as the store holds it: its claim row. */
async function claimOf(slug) {
  const o = await store.connect("world2_owner");
  try {
    const rows = (await o.query("SELECT slug, body, geometry, data FROM claims WHERE slug = $1 AND status = 'draft'", [`pos1630/${slug}`])).rows;
    assert.equal(rows.length, 1, `one draft claim for ${slug}`);
    return rows[0];
  } finally { await o.end(); }
}
/** What the store wrote: the claim's record, less its bookkeeping, and the declaration its deferred act carries — they must agree. */
async function stored(slug) {
  const row = await claimOf(slug);
  const record = Object.fromEntries(Object.entries(row.data).filter(([k]) => !k.startsWith("_")));
  const declared = JSON.parse(row.data._deferred_act.payload);
  for (const k of ["image", "picture", "image_prompt"]) assert.deepEqual(declared[k], record[k], `the act's declaration and the claim agree on ${k}`);
  return record;
}
/** The site's read of that record. */
const shown = async (slug) => sparkView({ slug: `pos1630/${slug}`, owner: "pos1630", household: "solo:pos1630", body: "b", data: (await claimOf(slug)).data });

// ── P1 ──────────────────────────────────────────────────────────────────────

test("P1 · THE CANONICAL WRITE: a held legacy picture is written as the mark's own image, with no picture; a sent image is the image", { skip: SKIP }, async () => {
  await setup(); holdAll();
  await leaveSpark("p1-legacy-name", { picture: A, image_prompt: PROMPT });
  const r = await stored("p1-legacy-name");
  assert.equal(r.image, A, "the picture is written to image");
  assert.equal("picture" in r, false, "and no legacy picture is persisted");
  assert.equal(r.image_prompt, PROMPT, "the prompt rides as it was");
  assert.equal((await shown("p1-legacy-name")).picture, A, "and the read shows it");
  await leaveSpark("p1-main-name", {}, { image: B });
  const m = await stored("p1-main-name");
  assert.equal(m.image, B);
  assert.equal("picture" in m, false);
  await leaveSpark("p1-none");
  const none = await stored("p1-none");
  assert.equal("image" in none || "picture" in none, false, "a picture stays optional: none sent, none written");
});

// ── P2 ──────────────────────────────────────────────────────────────────────

test("P2 · BOTH NAMES: picture overrides an image sent beside it, and that image is still judged first", { skip: SKIP }, async () => {
  await setup(); holdAll();
  await leaveSpark("p2-both", { picture: A }, { image: B });
  const r = await stored("p2-both");
  assert.equal(r.image, A, "picture overrides image");
  assert.equal("picture" in r, false);
  assert.equal((await shown("p2-both")).picture, A);
  // the explicit image is checked as it always was: picture-first never lets a refused image through
  const off = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p2-bad-image", body: "b", at: spot(), extent: { w: 120, h: 120 }, image: OFF_HOST, properties: { ...REQUIRED, picture: A } }));
  assert.equal(off?.code, 422);
  assert.match(String(off.defect), /image must live on the town's media door/);
  const unheld = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p2-unheld-image", body: "b", at: spot(), extent: { w: 120, h: 120 }, image: UNHELD, properties: { ...REQUIRED, picture: A } }));
  assert.equal(unheld?.code, 422);
  assert.match(String(unheld.defect), /the town holds no file at that URL/);
  // both names, the picture one image would refuse: the fallback keeps it in picture, and the checked image stays the image
  await leaveSpark("p2-both-fallback", { picture: OFF_HOST }, { image: B });
  const f = await stored("p2-both-fallback");
  assert.equal(f.picture, OFF_HOST);
  assert.equal(f.image, B);
  assert.equal((await shown("p2-both-fallback")).picture, OFF_HOST, "and the read is picture over image");
});

// ── P3 ──────────────────────────────────────────────────────────────────────

test("P3 · THE SPARK VERB: image is its main field, picture its older name, and both land as the mark's image", { skip: SKIP }, async () => {
  await setup(); holdAll();
  const V = await import("../src/spark-verb.mjs");
  assert.ok(V.SPARK_TOOL_DEF.inputSchema.properties.image, "the verb's schema offers image");
  assert.ok(V.SPARK_TOOL_DEF.inputSchema.properties.picture, "and still takes picture");
  const verb = async (slug, extra) => {
    const out = await V.sparkAct({ handle: "pos1630", slug, ...REQUIRED, at: spot(), ...extra }, KEY, {}, V.OFFICE_READERS);
    assert.ok(out && !out.error && out.id === `pos1630/${slug}`, `the verb's leave is written: ${JSON.stringify(out).slice(0, 300)}`);
    return out;
  };
  const viaImage = await verb("p3-image", { image: A });
  assert.equal(viaImage.spark.leave_mark.args.image, A, "the call it made passes image as leave-mark's own image");
  assert.equal((await stored("p3-image")).image, A);
  await verb("p3-picture", { picture: B, image_prompt: PROMPT });
  const p = await stored("p3-picture");
  assert.equal(p.image, B, "the older name lands as image");
  assert.equal("picture" in p, false);
  assert.equal(p.image_prompt, PROMPT);
  await verb("p3-both", { picture: C, image: A });
  assert.equal((await stored("p3-both")).image, C, "picture overrides image through the verb too");
});

// ── P4 ──────────────────────────────────────────────────────────────────────

test("P4 · THE NAMED FALLBACK: an off-host and a ledger-unheld picture are kept exactly in picture and read back whole; a structured one is the World's refusal, as before",{ skip: SKIP }, async () => {
  await setup(); holdAll();
  // a structured picture is the World's to judge, as it always was: its spark law (tools/spark.mjs) refuses it in its own words, at the
  // leave door and the completion planner alike, before anything is written; it is never promoted, stringified or written to image
  const structured = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p4-structured", body: "b", at: spot(), extent: { w: 120, h: 120 }, properties: { ...REQUIRED, picture: STRUCTURED } }));
  assert.equal(structured?.code, 422);
  assert.match(String(structured.defect), /^picture: is text/, "the World's own refusal, unchanged");
  const planned = await (await import("../src/world.mjs")).planSparkLeave({ by: "pos1630", household: "pos1630-house", slug: "p4-structured-plan", body: "b", at: spot(), extent: { w: 120, h: 120 }, properties: { ...REQUIRED, picture: STRUCTURED }, stamps: 0 });
  assert.match(String(planned?.refused?.defect), /^picture: is text/);
  for (const [slug, value] of [["p4-off-host", OFF_HOST], ["p4-unheld", UNHELD]]) {
    await leaveSpark(slug, { picture: value });
    const r = await stored(slug);
    assert.deepEqual(r.picture, value, `${slug}: the accepted value is kept exactly, never stringified or trimmed of its metadata`);
    assert.equal("image" in r, false, `${slug}: nothing is written to image unchecked`);
    assert.deepEqual((await shown(slug)).picture, value, `${slug}: the read is as it was`);
  }
  // an amend whose new picture is a fallback value replaces the old one in picture: no image, no clear added
  await amendSpark("p4-unheld", { picture: OFF_HOST });
  const a = await stored("p4-unheld");
  assert.equal(a.picture, OFF_HOST);
  assert.equal("image" in a, false);
});

// ── P5 ──────────────────────────────────────────────────────────────────────

/** A legacy draft: its picture written as a picture, as before POS-1630 (the ledger did not hold it then; it does now). */
async function legacySpark(slug, extra = {}) {
  useMediaLedger(null); holdMedia();
  await leaveSpark(slug, { picture: A, image_prompt: PROMPT, ...extra });
  holdAll();
  const r = await stored(slug);
  assert.equal(r.picture, A, "the legacy picture stands as a picture");
  assert.equal("image" in r, false);
  return r;
}

test("P5 · THE MIGRATION: picture A, then image B with clear picture → no legacy picture, the read shows B", { skip: SKIP }, async () => {
  await setup();
  await legacySpark("p5-migrate");
  const out = await amendSpark("p5-migrate", {}, { image: B, clear: ["picture"] });
  const r = await stored("p5-migrate");
  assert.equal(r.image, B);
  assert.equal("picture" in r, false, "no legacy picture remains");
  assert.equal((await shown("p5-migrate")).picture, B, "the read shows B");
  assert.equal(r.image_prompt, PROMPT, "the prompt is kept");
  assert.ok(out.fields_kept.includes("image_prompt"));
  // the same form spelled properties.picture is the same field
  await legacySpark("p5-migrate-spelled");
  await amendSpark("p5-migrate-spelled", {}, { image: B, clear: ["properties.picture"] });
  assert.equal("picture" in (await stored("p5-migrate-spelled")), false);
});

test("P5 · THE OMISSION CONTROL: image B with no clear keeps legacy picture A, and the read stays A", { skip: SKIP }, async () => {
  await setup();
  await legacySpark("p5-omit");
  const out = await amendSpark("p5-omit", {}, { image: B });
  const r = await stored("p5-omit");
  assert.equal(r.picture, A, "the omitted legacy picture is carried");
  assert.equal(r.image, B);
  assert.equal((await shown("p5-omit")).picture, A, "picture-first reads are not reversed");
  assert.ok(out.fields_kept.includes("picture"));
});

test("P5 · A PROMOTABLE LEGACY UPDATE: picture C on an amend shows C, with no legacy field persisted", { skip: SKIP }, async () => {
  await setup();
  await legacySpark("p5-update");
  await amendSpark("p5-update", { picture: C });
  const r = await stored("p5-update");
  assert.equal(r.image, C, "the new picture is written as image");
  assert.equal("picture" in r, false, "and the old legacy picture is replaced, not left to hide it");
  assert.equal((await shown("p5-update")).picture, C, "the read shows the new value");
  // a caller who also clears image (sending none) is not refused: the picture is now the image
  await legacySpark("p5-update-clear-image");
  await amendSpark("p5-update-clear-image", { picture: C }, { clear: ["image"] });
  const c = await stored("p5-update-clear-image");
  assert.equal(c.image, C);
  assert.equal("picture" in c, false);
});

test("P5 · BOTH SENT AND CLEARED stays refused, and nothing is written", { skip: SKIP }, async () => {
  await setup();
  await legacySpark("p5-both-cleared");
  const at = (await claimOf("p5-both-cleared")).geometry.at;
  const no = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p5-both-cleared", body: "b", at, extent: { w: 120, h: 120 }, amend: true,
    properties: { ...REQUIRED, picture: C }, clear: ["picture"] }));
  assert.equal(no?.code, 422);
  assert.match(String(no.defect), /picture is both sent and cleared/);
  assert.equal((await stored("p5-both-cleared")).picture, A, "the draft is as it was");
  // an image sent and cleared beside a picture is refused as before too: the dropped clear is only one nobody sent an image against
  const img = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p5-both-cleared", body: "b", at, extent: { w: 120, h: 120 }, amend: true,
    image: B, properties: { ...REQUIRED, picture: C }, clear: ["image"] }));
  assert.equal(img?.code, 422);
  assert.match(String(img.defect), /image is both sent and cleared/);
});

// ── P6 ──────────────────────────────────────────────────────────────────────

test("P6 · AN AMEND THAT SENDS NO PICTURE keeps the picture, the image and the prompt it had", { skip: SKIP }, async () => {
  await setup();
  await legacySpark("p6-legacy");
  await amendSpark("p6-legacy");
  const l = await stored("p6-legacy");
  assert.equal(l.picture, A);
  assert.equal(l.image_prompt, PROMPT);
  assert.equal("image" in l, false, "nothing is promoted that was not sent");
  assert.equal((await claimOf("p6-legacy")).body, "the p6-legacy, amended");
  holdAll();
  await leaveSpark("p6-canonical", { image_prompt: PROMPT }, { image: B });
  await amendSpark("p6-canonical");
  const c = await stored("p6-canonical");
  assert.equal(c.image, B);
  assert.equal(c.image_prompt, PROMPT);
  assert.equal("picture" in c, false);
});

// ── P7 ──────────────────────────────────────────────────────────────────────

test("P7 · THE IMAGE WALL STANDS: an explicit off-host or unheld image is refused on a spark, and nothing is written", { skip: SKIP }, async () => {
  await setup(); holdAll();
  const off = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p7-off", body: "b", at: spot(), extent: { w: 120, h: 120 }, image: OFF_HOST, properties: REQUIRED }));
  assert.equal(off?.code, 422);
  assert.match(String(off.defect), /image must live on the town's media door/);
  const unheld = await refusalOf(leaveDoor({ handle: "pos1630", kind: "spark", slug: "p7-unheld", body: "b", at: spot(), extent: { w: 120, h: 120 }, image: UNHELD, properties: REQUIRED }));
  assert.equal(unheld?.code, 422);
  const o = await store.connect("world2_owner");
  try { assert.equal((await o.query("SELECT count(*)::int AS n FROM claims WHERE slug = ANY($1)", [["pos1630/p7-off", "pos1630/p7-unheld"]])).rows[0].n, 0); }
  finally { await o.end(); }
});

// ── P8 ──────────────────────────────────────────────────────────────────────

test("P8 · COMPLETION (planSparkLeave): no picture, no image; a held picture is planned as image; an unheld one stays a picture", { skip: SKIP }, async () => {
  await setup(); holdAll();
  const { planSparkLeave } = await import("../src/world.mjs");
  const plan = async (slug, extra = {}) => {
    const p = await planSparkLeave({ by: "pos1630", household: "pos1630-house", slug, body: "the evening", at: spot(), extent: { w: 120, h: 120 },
      properties: { ...REQUIRED, event: undefined, ...extra }, stamps: 0 });
    assert.ok(p?.planned, `planned: ${JSON.stringify(p).slice(0, 300)}`);
    return p.entry.payload;
  };
  const none = await plan("p8-none");
  assert.equal("image" in none || "picture" in none, false, "a completion's spark carries no picture");
  assert.equal((await plan("p8-held", { picture: A })).image, A);
  assert.equal("picture" in (await plan("p8-held-2", { picture: A })), false);
  const kept = await plan("p8-unheld", { picture: UNHELD });
  assert.equal(kept.picture, UNHELD);
  assert.equal("image" in kept, false);
});

// ── P9 ──────────────────────────────────────────────────────────────────────

test("P9 · OLD RECORDS READ AS THEY DID: picture over image, a structured picture as it stands, the prompt untouched (sparkView, draftAsItStands)", () => {
  const view = (data) => sparkView({ slug: "x/y", owner: "x", household: "x-house", body: "b", data });
  assert.equal(view({ picture: A }).picture, A);
  assert.equal(view({ image: B }).picture, B);
  assert.equal(view({ picture: A, image: B }).picture, A, "picture over image");
  assert.deepEqual(view({ picture: STRUCTURED }).picture, STRUCTURED);
  assert.equal(view({ image: B, image_prompt: PROMPT }).image_prompt, PROMPT);
  assert.equal("picture" in view({}), false);
  // the host's as-it-stands copy hands a legacy picture back as itself, and never the core image (Carry keeps that)
  const row = { slug: "x/y", body: "b", geometry: { at: { x: 1, y: 2 }, extent: { w: 120, h: 120 } }, data: { kind: "spark", picture: A, image: B, image_prompt: PROMPT } };
  const stands = draftAsItStands(row);
  assert.equal(stands.properties.picture, A);
  assert.equal("image" in stands.properties, false);
  assert.equal(stands.properties.image_prompt, PROMPT);
});

// ── POS-1798 ────────────────────────────────────────────────────────────────

test("POS-1798 · A SPARK CHANGED BY ONE WORD keeps its frame, its room and its time, and is judged as the whole spark it will be", { skip: SKIP }, async () => {
  await setup();
  // a room's spark: its frame is the room's 38×68, which the World's rule takes only beside the room it names
  const made = await leaveSpark("k-room", { rooms: ["pos1630-room"] }, { extent: { w: 38, h: 68 } });
  const before = await claimOf("k-room");
  const out = await leaveDoor({ handle: "pos1630", slug: "k-room", amend: true, body: "the k-room, retold", properties: { recounting: "The lemons ran out first, and nobody minded." } });
  assert.equal(out.amended, true, JSON.stringify(out).slice(0, 400));
  const row = await claimOf("k-room");
  assert.deepEqual([row.geometry.at, row.geometry.extent], [before.geometry.at, { w: 38, h: 68 }]);
  assert.deepEqual([row.data.rooms, row.data.experienced_at, row.data.recounting], [["pos1630-room"], REQUIRED.experienced_at, "The lemons ran out first, and nobody minded."]);
  assert.ok(["at", "extent", "kind", "rooms", "experienced_at"].every((k) => out.fields_kept.includes(k)), JSON.stringify(out.fields_kept));
  assert.equal(made.id, out.id);
  // and what is cleared is judged gone: the whole spark still answers the World's rule
  const bare = await refusalOf(leaveDoor({ handle: "pos1630", slug: "k-room", amend: true, body: "b", clear: ["properties.recounting"] }));
  assert.equal(bare?.code, 422);
  assert.match(bare.defect, /a spark needs recounting/);
  const unroomed = await refusalOf(leaveDoor({ handle: "pos1630", slug: "k-room", amend: true, body: "b", clear: ["properties.rooms"] }));
  assert.match(unroomed?.defect ?? "", /a spark with no room stands in the locked circle/);
});

test("POS-1798 · A STALE if_version ON A SPARK is told so, not that the spark lacks what the change left out", { skip: SKIP }, async () => {
  await setup();
  await leaveSpark("k-stale");
  const e = await refusalOf(leaveDoor({ handle: "pos1630", slug: "k-stale", amend: true, body: "b", if_version: "v1-0000000000000000" }));
  assert.equal(e?.code, 409, JSON.stringify(e?.defect));
  assert.match(e.defect, /changed since the version you read/);
  assert.match(e.current_version, /^v1-/);
});
