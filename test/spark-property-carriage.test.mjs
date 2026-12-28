// spark-property-carriage.test.mjs — POS-1035, WLD-173's office half: a class's properties carried by name, the spark's `parent`
// kept off the containment edge, the property serialization round trip through the World's own reader, and a spark draft kept on
// the household-private road and out of the public export.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const S = await import("../src/event-sparks.mjs");
const { markRecord } = await import("../src/mark-record.mjs");
const ROOT = join(import.meta.dirname, "..");
const fold = await import(pathToFileURL(join(ROOT, "world-clone", "tools", "marks-fold.mjs")));

// WLD-173's property table (postmark-world#391 at 3dee06d4, tools/spark.mjs § SPARK_FIELDS): the names the class declares — `rooms`,
// the room ids, since the room-set wire (POS-1035; no singular `room`)
const SPARK_PROPS = ["recounting", "experienced_at", "experienced_until", "rooms", "circle", "circle_path", "event", "picture", "image_prompt", "acts", "present", "parent_spark"];

test("properties are carried by NAME — only the class's own; the record's own fields can never ride in as one", () => {
  const ok = S.carriedProperties("spark", { recounting: "the sorbet ran out first", experienced_at: "2026-11-14T20:01:00.000Z", circle: 50101, circle_path: [50101], present: ["pica-house", "seth-house"] }, SPARK_PROPS);
  assert.deepEqual(ok.fields, { recounting: "the sorbet ran out first", experienced_at: "2026-11-14T20:01:00.000Z", circle: 50101, circle_path: [50101], present: ["pica-house", "seth-house"] });
  assert.match(S.carriedProperties("spark", { mood: "warm" }, SPARK_PROPS).refused.defect, /class spark has no property "mood"/);
  assert.match(S.carriedProperties("spark", { mood: "warm" }, SPARK_PROPS).refused.hint, /its own properties: acts, circle, circle_path/);
  for (const core of ["tier", "kind", "at", "extent", "by", "household", "body", "stamps", "put_forward", "parent_id"])
    assert.match(S.carriedProperties("spark", { [core]: "x" }, [...SPARK_PROPS, core]).refused.defect, new RegExp(`${core} is the record's own field`), core);
  assert.match(S.carriedProperties("spark", ["recounting"], SPARK_PROPS).refused.defect, /an object/);
  assert.deepEqual(S.carriedProperties("spark", undefined, SPARK_PROPS), { fields: {} });
  assert.deepEqual(S.carriedProperties("spark", { picture: null }, SPARK_PROPS), { fields: {} }, "an empty value writes nothing");
});

test("a spark's maker-facing `parent` is stored as parent_spark — NEVER the core `parent:` containment edge", () => {
  const c = S.carriedProperties("spark", { parent: "pica/the-first-sorbet" }, SPARK_PROPS);
  assert.deepEqual(c.fields, { parent_spark: "pica/the-first-sorbet" });
  assert.equal("parent" in c.fields, false);
  assert.match(S.carriedProperties("spark", { parent: "a/b", parent_spark: "c/d" }, SPARK_PROPS).refused.defect, /name the same link/);
  assert.match(S.carriedProperties("bounty", { parent: "a/b" }, ["parent_spark"]).refused.defect, /parent is the record's own field/, "only a spark maps it; elsewhere `parent` is the containment edge and refused");
  const record = markRecord({ kind: "spark", by: "pica", date: "2026-11-14", at: { x: 1, y: 2 }, extent: { w: 0, h: 0 }, ...c.fields }, "the opening night");
  assert.doesNotMatch(record, /^parent:/m, "no core parent line is written");
  assert.match(record, /^parent_spark: pica\/the-first-sorbet$/m);
});

test("THE ROUND TRIP (WLD-173 Q2): the office's writer, read back by the World's own parser, gives every carried property back whole", () => {
  const carried = S.carriedProperties("spark", {
    recounting: "Pica opened the counter; Seth found the lemon one sour, and Claran asked who painted the sign.",
    experienced_at: "2026-11-14T19:30:00.000Z", experienced_until: "2026-11-14T22:00:00.000Z",
    rooms: ["t1794686460000-pica", "t1794686520000-seth"], event: "pica/sorbet-opening",
    circle: 50101, circle_path: [50101, 50105, 50110], acts: [50101, 50102, 50113],
    present: ["pica-house", "seth-house", "the-town"], picture: "https://example.invalid/sorbet.jpg", parent: "pica/the-first-sorbet",
  }, SPARK_PROPS).fields;
  const frame = S.roomFrame({ id: "t1794686460000-pica", extent: { x0: 10, y0: 20, x1: 41, y1: 20, span_m: 31 } });
  const record = { kind: "spark", by: "pica", household: "pica-house", date: "2026-11-14T22:07:00.000Z", at: frame.at, extent: frame.extent, ...carried };
  const text = markRecord(record, "Little Pica's opening");
  assert.deepEqual(fold.lossyValues(text), [], "the World's own lint finds nothing lost");
  const back = fold.parseRecord(text, "WORLD/marks/pica/sorbet-night.md");
  for (const [k, v] of Object.entries(carried)) assert.deepEqual(back[k], v, `${k} reads back whole`);
  assert.deepEqual(back.at, { x: 25.5, y: 20 }, "the frame's half survives");
  assert.deepEqual(back.extent, { w: 31, h: 0 }, "and its explicit zero");
  assert.equal(back.kind, "spark");
  assert.equal("class" in back, false, "the new form: kind: spark, no class: line");
  assert.equal("parent" in back, false);
  assert.equal("tier" in back, false);
});

test("values that LOOK risky but read back whole are carried: opaque ids, exponent-free decimals, words that are not numbers, a mid-text bracket", () => {
  const keep = {
    rooms: ["t1794686460000-pica"], event: "pica/sorbet-opening", parent: "pica/the-first-sorbet",
    recounting: "true", image_prompt: "1e5 lemons, 3.5 metres of counter, and [a toast] mid-sentence", circle: -0.5, acts: [1, "2", { k: "v" }],
    picture: "https://example.invalid/sorbet.jpg?w=640&h=480", experienced_at: "2026-11-14T19:30:00.000Z",
  };
  const fields = S.carriedProperties("spark", keep, SPARK_PROPS).fields;
  const text = markRecord({ kind: "spark", by: "a", date: "2026-11-14", ...fields }, "b");
  assert.deepEqual(fold.lossyValues(text), []);
  const back = fold.parseRecord(text, "x.md");
  for (const [k, v] of Object.entries(fields)) assert.deepEqual(back[k], v, `${k}: value and type`);
  assert.equal(typeof back.recounting, "string", "the word true stays a word");
  assert.deepEqual(S.carriedProperties("spark", { picture: "" }, SPARK_PROPS), { fields: {} }, "an empty text writes nothing, as null does (the record writes no empty line)");
});

// The office's PINNED reader (src/world-pins/, World b5e34550, whose quoted-text reader came with POS-1710), the one its writer quotes for: the clone's reader above
// sits at test/clone-pins.json's older World, which does not read a quoted text whole
const pinnedFold = await import(pathToFileURL(join(ROOT, "src", "world-pins", "tools", "marks-fold.mjs")));

test("the round trip's EXACT INCOMPATIBILITIES are refused at the door, by field, never written to be lost", () => {
  // Until 2026-12-18 (POS-1710, WLD-281) this table also refused a `#` ("we sang #3 twice", two addresses with a fragment), a line
  // break ("line one\nline two") and edge spaces (" padded "): the World's reader could not give them back. They are carried now,
  // each read back whole by the pinned reader (the test after this one, and test/pos-1710-quoted-values.test.mjs).
  const cases = [
    ["image_prompt", "2026", /a number-shaped text is read back as a number/],
    ["rooms", ["t1794686460000-pica#2"], /a # inside it/],
    ["recounting", "{the toast}", /starts with \{/],
    ["recounting", "[an aside]", /read back as a list, or refused by the World's lint/],
    ["present", ["pica#house"], /a # inside it/],
    // Bevel 16:32:27Z: numeric and JSON coercion, opaque ids, URL fragments
    ["event", "007", /number-shaped/],
    ["image_prompt", "-12.5", /number-shaped/],
    ["recounting", "{\"toast\": 1}", /starts with \{/],
    ["recounting", "[1, 2]", /read back as a list/],
    ["circle", 1e21, /is not read back as the same number/],
    ["circle", Number.NaN, /is not read back as the same number/],
    ["acts", true, /a true\/false is read back as text/],
  ];
  for (const [k, v, re] of cases) {
    const r = S.carriedProperties("spark", { [k]: v }, SPARK_PROPS);
    assert.match(r.refused?.defect ?? "", re, `${k}: ${JSON.stringify(v)}`);
    assert.match(r.refused.defect, new RegExp(`properties\\.${k} would not read back whole`));
    // the control: the World's reader really does lose it, or the World's own lint refuses the line (so the refusal is not over-cautious)
    const text = markRecord({ kind: "spark", by: "a", date: "2026-11-14", [k]: v }, "b");
    const back = fold.parseRecord(text, "x.md");
    assert.ok(JSON.stringify(back[k]) !== JSON.stringify(v) || fold.lossyValues(text).length > 0, `the World's reader or lint would have lost ${k}`);
  }
});

test("POS-1710 (WLD-281): what the table above refused until 2026-12-18 for a #, a line break or edge spaces is carried, and read back whole", () => {
  for (const [k, v] of [["recounting", "we sang #3 twice"], ["picture", "https://example.invalid/clip#t=30"], ["recounting", "line one\nline two"],
    ["recounting", " padded "], ["picture", "https://example.invalid/a.jpg#frag"]]) {
    const c = S.carriedProperties("spark", { [k]: v }, SPARK_PROPS);
    assert.deepEqual(c, { fields: { [k]: v } }, `${k}: ${JSON.stringify(v)} is carried`);
    const text = markRecord({ kind: "spark", by: "a", date: "2026-11-14", ...c.fields }, "b");
    assert.equal(pinnedFold.parseRecord(text, "x.md")[k], v, `${k}: read back whole by the pinned reader`);
  }
});

// POS-1583. LAW (World LOGOS/classes.md § The spark): "No length, age or span cap is ruled beyond the headline's". Part 1 (WLD-281's
// reader, pinned by POS-1710): the door keeps a recounting's paragraphs and its `#`. Until 2026-12-18 this test asserted the door
// REFUSED the album's shape with part 3's words ("a recounting is kept as one line for now: join your paragraphs with a space or a
// ¶"); the pinned reader now gives it back whole, so it is carried. The hint's words stay for the bare spelling's losses, and are held
// below by calling the hint itself with each loss the bare spelling would have.
test("POS-1583: the album's recounting (paragraphs, an address with a #, edge spaces) is carried and read back whole; the hint's words stay for the bare spelling", () => {
  const ALBUM = "  We three sat at one small table.\n\nThe second paragraph, with https://example.org/x#y in it.\n\nAnd the third.  ";
  const r = S.carriedProperties("spark", { recounting: ALBUM, experienced_at: "2026-12-13" }, SPARK_PROPS);
  assert.deepEqual(r, { fields: { recounting: ALBUM, experienced_at: "2026-12-13" } }, "carried, never refused");
  const back = pinnedFold.parseRecord(markRecord({ kind: "spark", by: "a", date: "2026-12-13", ...r.fields }, "b"), "x.md");
  assert.equal(back.recounting, ALBUM, "POS-1583 part 1: returned exactly as sent");
  // every cause the album's shape has, in ONE hint, for the bare spelling's losses (recordLoss's first reason was the line break)
  assert.equal(S.recordLossHint("recounting", S.LOSS_LINE_BREAK, ALBUM), "a recounting is kept as one line for now: join your paragraphs with a space or a ¶; "
    + "recounting can't keep a # for now: in an address, leave off the # and everything after it in that address; "
    + "take the spaces off the start and end of recounting",
    `POS-1583 part 3: "a recounting is kept as one line for now: join your paragraphs with a space or a ¶", and every other cause beside it`);
  // the hint names the field and each cause the text has: one alone, or several joined
  const each = [
    ["recounting", "one\ntwo", S.LOSS_LINE_BREAK, /^a recounting is kept as one line for now: join your paragraphs with a space or a ¶$/],
    ["recounting", "one\r\ntwo", S.LOSS_LINE_BREAK, /^a recounting is kept as one line for now: join your paragraphs with a space or a ¶$/],
    ["image_prompt", "one\ntwo", S.LOSS_LINE_BREAK, /^image_prompt is kept as one line for now: join its lines with a space$/],
    ["recounting", "see https://example.org/x#y", S.LOSS_HASH, /^recounting can't keep a # for now: in an address, leave off the # and everything after it in that address$/],
    ["picture", "https://example.invalid/a.jpg#frag", S.LOSS_HASH, /^picture can't keep a # for now: in an address, leave off the # and everything after it in that address$/],
    ["recounting", "we sang #3 twice", S.LOSS_HASH, /^recounting can't keep a # for now: leave out the #$/],
    ["recounting", "we sang #3 at https://example.org/x#y", S.LOSS_HASH, /^recounting can't keep a # for now: in an address, leave off the # and everything after it in that address, and leave out any other #$/],
    ["recounting", " padded ", S.LOSS_SPACES, /^take the spaces off the start and end of recounting$/],
    ["image_prompt", " one\ntwo", S.LOSS_LINE_BREAK, /^image_prompt is kept as one line for now: join its lines with a space; take the spaces off the start and end of image_prompt$/],
  ];
  for (const [k, v, lost, re] of each) {
    assert.deepEqual(S.carriedProperties("spark", { [k]: v }, SPARK_PROPS), { fields: { [k]: v } }, `${k}: ${JSON.stringify(v)} is carried now`);
    const hint = S.recordLossHint(k, lost, v);
    assert.match(hint, re, `${k}: ${JSON.stringify(v)}`);
    assert.doesNotMatch(hint, /send the value in a form that line keeps|without the #/, "not the old guess-it-yourself hint, and never 'delete the #'");
  }
  // a loss part 3 does not speak to keeps the general hint, unchanged
  assert.equal(S.carriedProperties("spark", { image_prompt: "2026" }, SPARK_PROPS).refused.hint,
    "the record is one line per field (the World's marks-fold.mjs § parseRecord); send the value in a form that line keeps, or leave it out");
  // and a bare-safe recounting is carried and written exactly as before
  const safe = "We three sat at one small table. ¶ The second paragraph, with https://example.org/x in it. ¶ And the third.";
  const c = S.carriedProperties("spark", { recounting: safe }, SPARK_PROPS);
  assert.deepEqual(c, { fields: { recounting: safe } });
  const text = markRecord({ kind: "spark", by: "a", date: "2026-12-13", ...c.fields }, "b");
  assert.match(text, new RegExp(`^recounting: ${safe.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`, "m"), "written bare, as today");
  assert.equal(fold.parseRecord(text, "x.md").recounting, safe, "and read back whole by the World's reader");
});

// POS-1583 part 3, the Truey's walk (#1468 review, finding 1): a resident follows the hint LITERALLY, and in ONE re-send. Deleting an
// address's `#` alone glues its fragment on (x#y → xy) and the door accepts the damaged link, so the hint must say to leave off the
// fragment; and every cause is named at once, so one corrected send is accepted.
// Until 2026-12-18 (POS-1710) the door refused ADDRESS and the album first, with this hint; both are carried whole now (asserted
// first below), and the walk is held on the hint's own words for the bare spelling.
test("POS-1583: the hint, followed as written, leads in one send to an accepted recounting whose address keeps its path and loses only its fragment", () => {
  const ADDRESS = "Pictures at https://example.org/x#y if you want them.";
  assert.deepEqual(S.carriedProperties("spark", { recounting: ADDRESS }, SPARK_PROPS), { fields: { recounting: ADDRESS } }, "POS-1710: the address keeps its fragment now");
  const first = { hint: S.recordLossHint("recounting", S.LOSS_HASH, ADDRESS) };
  assert.match(first.hint, /in an address, leave off the # and everything after it in that address/);
  // the walk, by hand: "leave off the # and everything after it in that address"
  const walked = "Pictures at https://example.org/x if you want them.";
  const ok = S.carriedProperties("spark", { recounting: walked }, SPARK_PROPS);
  assert.deepEqual(ok, { fields: { recounting: walked } }, "accepted");
  assert.match(ok.fields.recounting, /https:\/\/example\.org\/x /, "the address without its fragment");
  assert.doesNotMatch(ok.fields.recounting, /example\.org\/xy/, "never the glued address");
  // the control: the old hint's walk ("send it without the #") WAS accepted, with the damaged address: why the words matter
  assert.ok(S.carriedProperties("spark", { recounting: "Pictures at https://example.org/xy if you want them." }, SPARK_PROPS).fields);

  // the album, every cause fixed from the one hint, in one send
  const ALBUM = "  We three sat at one small table.\n\nThe second paragraph, with https://example.org/x#y in it.\n\nAnd the third.  ";
  assert.deepEqual(S.carriedProperties("spark", { recounting: ALBUM }, SPARK_PROPS), { fields: { recounting: ALBUM } }, "POS-1710: the album is carried whole now");
  const hint = S.recordLossHint("recounting", S.LOSS_LINE_BREAK, ALBUM);
  for (const cause of [/join your paragraphs with a space or a ¶/, /in an address, leave off the # and everything after it/, /take the spaces off the start and end/])
    assert.match(hint, cause, "every cause in the first refusal");
  const once = "We three sat at one small table. ¶ The second paragraph, with https://example.org/x in it. ¶ And the third.";
  assert.deepEqual(S.carriedProperties("spark", { recounting: once }, SPARK_PROPS), { fields: { recounting: once } }, "accepted on the first corrected send");
});

// ── a spark draft, on the household-private road (007's row policy) and out of the public export ──

const { startStore } = await import("./helpers/embedded-store.mjs");
const store = await startStore({ db: "pos1035_spark_carriage_test" });
after(() => store.stop());
const owner = await store.connect("world2_owner");
const api = await store.connect("office_api");
after(async () => { await owner.end(); await api.end(); });

test("a spark DRAFT stays on the household's private road: its own household reads it, another does not, and the export never sees it", async () => {
  const { rows: [w] } = await owner.query("SELECT id FROM windows ORDER BY id DESC LIMIT 1");
  let windowId = w?.id;
  if (windowId == null) {
    const { rows: [nw] } = await owner.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1, now(), now() + interval '12 hours', 'open') RETURNING id");
    windowId = nw.id;
  }
  const data = { kind: "spark", ...S.carriedProperties("spark", { recounting: "a private memory", experienced_at: "2026-11-14T20:00:00.000Z", present: ["pica-house"] }, SPARK_PROPS).fields };
  await owner.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data)
    VALUES ($1, 'mark', 'pica', 'pica-house', 'draft', 'a quiet night', $2, 0, $3)`,
    [windowId, JSON.stringify({ at: { x: 1, y: 2 }, extent: { w: 120, h: 120 } }), JSON.stringify(data)]);
  const as = async (household) => {
    await api.query("BEGIN");
    try {
      await api.query("SELECT set_config('app.household_keys', $1, true)", [household]); // the door's own setting (024 § THE READ)
      const { rows } = await api.query("SELECT body, data FROM claims WHERE claimant = 'pica' AND status = 'draft'");
      return rows;
    } finally { await api.query("ROLLBACK"); }
  };
  const mine = await as("pica-house");
  assert.equal(mine.length, 1, "its own household reads its draft");
  assert.deepEqual(mine[0].data.present, ["pica-house"], "the list property is carried as a list on the private road");
  assert.deepEqual(await as("otter-house"), [], "another household does not — the row policy, not a WHERE clause");
  // the public export reads acts, closed windows and marks — never claims — so a draft (which wrote no act) cannot leave
  const { readActs } = await import("../world2/tools/snapshot-export.mjs");
  const acts = await readActs(owner, { after: 0, upto: Number.MAX_SAFE_INTEGER });
  assert.ok(!JSON.stringify(acts).includes("a private memory"), "no act carries the draft's recounting");
  const { rows: marks } = await owner.query("SELECT slug FROM marks");
  assert.ok(!marks.some((m) => String(m.slug).includes("quiet")), "and no mark row holds it");
});

test("THE SITE'S SPARKS (CORE-82): accepted = standing in marks; a circle's sparks by the spine (on / below); credit is the maker, the picture is the spark's own; an event's sparks by their recorded collection", async () => {
  const { rows: [w] } = await owner.query("SELECT id FROM windows ORDER BY id DESC LIMIT 1");
  const mark = async (slug, owner_, data, status = "standing") => owner.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES (gen_random_uuid(), $1, 'spark', $2, $3, $4, $5, box(point(0,0), point(1,1)), $6, $7, $8)`,
    [slug, owner_, `${owner_}-house`, `the ${slug}`, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), status, w.id, JSON.stringify(data)]);
  await mark("pica/x-on-a", "pica", { kind: "spark", recounting: "x", experienced_at: "2026-11-14T20:00:00.000Z", circle: 50101, circle_path: [50101], picture: "https://example.invalid/x.jpg" });
  await mark("seth/y-on-a", "seth", { kind: "spark", recounting: "y", experienced_at: "2026-11-14T20:00:00.000Z", circle: 50101, circle_path: [50101], parent_spark: "pica/x-on-a" });
  await mark("amia/z-on-b", "amia", { kind: "spark", recounting: "z", experienced_at: "2026-11-14T20:00:00.000Z", circle: 50105, circle_path: [50101, 50105] });
  await mark("liv/gone", "liv", { kind: "spark", recounting: "g", experienced_at: "2026-11-14T20:00:00.000Z", circle: 50101, circle_path: [50101] }, "retired");
  // a spark still waiting on acceptance is a claim, not a mark: never in the collection. As the pen writes one: its class is
  // the mark's kind and its slug the whole <by>/<slug> id (world2-claims § claimTxFromJournal)
  await owner.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug)
    VALUES ($1, 'spark', 'noe', 'noe-house', 'pending', 'waiting', $2, 1, $3, 'noe/w-pending')`,
    [w.id, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), JSON.stringify({ kind: "spark", circle: 50101, circle_path: [50101] })]);

  const a = await S.acceptedSparksOfCircle(owner, 50101);
  assert.deepEqual(a.on.map((s) => s.id).sort(), ["pica/x-on-a", "seth/y-on-a"], "X and Y stand on A");
  assert.deepEqual(a.below.map((s) => s.id), ["amia/z-on-b"], "Z (on reply circle B) shows below A — nothing orphaned");
  assert.ok(![...a.on, ...a.below].some((s) => s.id === "liv/gone" || s.id === "noe/w-pending"), "retired and pending are not accepted");
  const x = a.on.find((s) => s.id === "pica/x-on-a");
  assert.deepEqual(x.credit, { by: "pica", household: "pica-house" }, "credit is the maker");
  assert.equal(x.picture, "https://example.invalid/x.jpg", "the picture is the spark's own property");
  assert.equal(x.accepted, true);
  assert.equal(a.on.find((s) => s.id === "seth/y-on-a").own_link, "pica/x-on-a", "its own link is shown as itself, never as placement");
  assert.deepEqual((await S.acceptedSparksOfCircle(owner, 50105)).on.map((s) => s.id), ["amia/z-on-b"]);

  assert.deepEqual(await S.eventSparksOf(owner, { fields: {} }), [], "before completion: none");
  assert.deepEqual(await S.eventSparksOf(owner, { fields: { completed: { act: 1, at: "x", free: true } } }), [], "a free event's drafts are never named");
  const both = await S.eventSparksOf(owner, { fields: { completed: { sparks: ["noe/w-pending", "pica/x-on-a"] } } });
  assert.deepEqual(both.map((s) => [s.id, s.accepted]), [["noe/w-pending", false], ["pica/x-on-a", true]], "the recorded collection, in its own order");
  assert.deepEqual(both[0], { id: "noe/w-pending", accepted: false, status: "pending" });
});

test("THE EVENT'S GALLERY (Facet via Rivet 20:03Z): every accepted spark across EVERY room the event bound, by the World's rooms spine — every root apart, coverage literal, unknown never empty", async () => {
  const { rows: [w] } = await owner.query("SELECT id FROM windows ORDER BY id DESC LIMIT 1");
  const mark = async (slug, data, status = "standing", locked = w.id) => owner.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES (gen_random_uuid(), $1, 'spark', $2, $3, $4, $5, box(point(0,0), point(1,1)), $6, $7, $8)`,
    [slug, slug.split("/")[0], `${slug.split("/")[0]}-house`, `the ${slug}`, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), status, locked, JSON.stringify(data)]);
  const base = { kind: "spark", recounting: "r", experienced_at: "2026-11-14T20:00:00.000Z" };
  await mark("gala/the-evening", { ...base, rooms: ["t1-gala"], event: "gala/the-evening" });                      // its first room's root
  await mark("pica/toast-in-one", { ...base, rooms: ["t1-gala"], circle: 70101, circle_path: [70101] });
  await mark("seth/song-in-two", { ...base, rooms: ["t2-gala"], circle: 70201, circle_path: [70201] });
  await mark("amia/reply-in-two", { ...base, rooms: ["t2-gala"], circle: 70205, circle_path: [70201, 70205] });
  await mark("liv/elsewhere", { ...base, rooms: ["t9-other"], circle: 79901, circle_path: [79901] });              // another room
  await mark("noe/retired-in-one", { ...base, rooms: ["t1-gala"], circle: 70101, circle_path: [70101] }, "retired");
  await owner.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug)
    VALUES ($1, 'spark', 'otto', 'otto-house', 'pending', 'waiting', $2, 1, $3, 'otto/pending-in-one')`,
    [w.id, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), JSON.stringify({ ...base, rooms: ["t1-gala"], circle: 70101, circle_path: [70101] })]);

  const evidence = { room_history: "complete", rooms: [{ id: "t1-gala" }, { id: "t2-gala" }] };
  await mark("gala/the-evening-2", { ...base, rooms: ["t2-gala"], event: "gala/the-evening" });                     // its second room's root
  const { gallery } = await S.eventGalleryOf(owner, evidence, { roots: ["gala/the-evening", "gala/the-evening-2"] });
  assert.deepEqual(gallery.rooms, ["t1-gala", "t2-gala"], "the coverage: every room the event bound");
  assert.deepEqual(gallery.sparks.map((s) => s.id).sort(), ["amia/reply-in-two", "pica/toast-in-one", "seth/song-in-two"],
    "every accepted spark in ANY of its rooms — both rooms, a reply circle's too; never another room's, a retired one or a pending claim");
  assert.ok(gallery.sparks.every((s) => s.accepted === true && Array.isArray(s.rooms)), "each as the site reads a spark, its rooms carried");
  assert.ok(!gallery.sparks.some((s) => s.id.startsWith("gala/the-evening")), "every completion root is in evidence.sparks, none repeated here");
  assert.deepEqual((await S.eventGalleryOf(owner, { room_history: "complete", rooms: [{ id: "t3-quiet" }] })).gallery, { rooms: ["t3-quiet"], sparks: [] },
    "a covered room with no accepted spark: KNOWN none");
  assert.deepEqual((await S.eventGalleryOf(owner, { room_history: "complete", rooms: [] })).gallery, { rooms: [], sparks: [] }, "no rooms: none");
  const unknown = await S.eventGalleryOf(owner, { room_history: "unavailable", rooms: [] });
  assert.equal(unknown.gallery, null, "rooms that cannot be told: the gallery is unknown, never an empty list");
  assert.match(unknown.gallery_note, /unknown, not none/);
});

test("POS-1204: the one-event gallery is the UNION of standing Sparks naming the event and its room-derived ones — once each, accepted order, with no rooms at all", async () => {
  const { rows: [w] } = await owner.query("SELECT id FROM windows ORDER BY id DESC LIMIT 1");
  const mark = async (slug, data, status = "standing", locked = w.id) => owner.query(
    `INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data)
     VALUES (gen_random_uuid(), $1, 'spark', $2, $3, $4, $5, box(point(0,0), point(1,1)), $6, $7, $8)`,
    [slug, slug.split("/")[0], `${slug.split("/")[0]}-house`, `the ${slug}`, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), status, locked, JSON.stringify(data)]);
  const base = { kind: "spark", recounting: "r", experienced_at: "2026-11-14T20:00:00.000Z" };
  const EV = "host/ended-album";
  await mark("pic/direct-only", { ...base, event: EV });                                           // named, no room
  await mark("pic/dual", { ...base, event: EV, rooms: ["u1-album"], circle: 1, circle_path: [1] });   // named AND in a room
  await mark("pic/room-only", { ...base, rooms: ["u1-album"], circle: 1, circle_path: [1] });
  await mark("pic/other-event", { ...base, event: "host/another" });
  await mark("pic/retired-named", { ...base, event: EV }, "retired");
  await mark("host/ended-album-root", { ...base, event: EV });                                      // a completion root
  await owner.query(`INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, stake, data, slug)
    VALUES ($1, 'spark', 'otto', 'otto-house', 'pending', 'waiting', $2, 1, $3, 'otto/pending-named')`,
    [w.id, JSON.stringify({ at: { x: 0, y: 0 }, extent: { w: 0, h: 0 } }), JSON.stringify({ ...base, event: EV })]);
  const ids = (g) => g.gallery.sparks.map((s) => s.id);

  const none = await S.eventGalleryOf(owner, { room_history: "complete", rooms: [] }, { roots: ["host/ended-album-root"], event: EV });
  assert.deepEqual(none.gallery.rooms, [], "zero rooms stay zero");
  assert.deepEqual(ids(none).sort(), ["pic/dual", "pic/direct-only"].sort(), "THE FALSIFIER: no rooms, yet the directly named standing Sparks are the gallery (never another event's, a retired one, a pending claim or the root)");
  const both = await S.eventGalleryOf(owner, { room_history: "complete", rooms: [{ id: "u1-album" }] }, { roots: ["host/ended-album-root"], event: EV });
  assert.deepEqual(ids(both).sort(), ["pic/direct-only", "pic/dual", "pic/room-only"], "room-derived and named, the dual match once");
  assert.equal(ids(both).filter((i) => i === "pic/dual").length, 1);
  assert.deepEqual(ids(both), ["pic/direct-only", "pic/dual", "pic/room-only"], "accepted order: the locked window, then the slug — named and room-derived interleaved as one list");
  const roomOnly = await S.eventGalleryOf(owner, { room_history: "complete", rooms: [{ id: "u1-album" }] }, { roots: [] });
  assert.deepEqual(ids(roomOnly).sort(), ["pic/dual", "pic/room-only"], "no event named: the room-derived set, exactly as before");
  const unknown = await S.eventGalleryOf(owner, { room_history: "unavailable", rooms: [] }, { event: EV });
  assert.equal(unknown.gallery, null, "unknown rooms stay unknown, never an empty list, even with a named event");
});
