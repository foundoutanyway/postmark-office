// depictions.test.mjs — the six-panel sheets: one record, the door, the gated anchor, Iris's list, the seed (WLD-83).
//
// Darko, 2026-10-19: the household submits its own sheet from the town's
// template and it is canon (18:24); the existing sheets are seeded (18:26, D6);
// a sheet is unused until the household's human says yes, then welcomed
// (18:30); a no stops made media, never display (D1); the template's style
// image has no resident in it (D5); the town's seeds cost no household storage
// (D7). Every house, handle and URL here is invented or the fixture's.
//
//   node --test test/depictions.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  keepDepiction, depictionsOf, sheetRead, keepSheet, withSheetTemplate, missingSheets, anchorOf, STYLE_PLATE, SHEET_HOW, TOWN_SHEET_NOTE,
  SHEET_TEMPLATE, TOWN, ORIGINAL_TOWN_SHEETS, ORIGINAL_TOWN_SHEET_SOURCE, ORIGINAL_TOWN_SHEETS_KEPT_ON,
} from "../src/depictions.mjs";
import { seedSheets, toWebp } from "../tools/seed-sheets.mjs";
import { startStore } from "./helpers/embedded-store.mjs";

const M = "https://media.postmark.town/media";
// The registry as likenessRegistry hands it: houses by slug, and a resolver.
const registry = (answers = {}) => {
  const houses = {
    "lantern-row": { residents: ["wick", "postmaster"], likeness: answers["lantern-row"] ?? null },
    "moss-cottage": { residents: ["fennel", "sorrel"], likeness: answers["moss-cottage"] ?? null },
  };
  return { houses, houseOf: (h) => Object.entries(houses).find(([, r]) => r.residents.includes(h))?.[0] ?? null };
};
const yes = { answer: "yes" }, no = { answer: "no" };

async function withStore(name, fn) {
  const s = await startStore({ db: name });
  const api = await s.connect("office_api");
  const query = async (t, p) => (await api.query(t, p)).rows;
  try { await fn({ s, api, query }); } finally { await api.end(); await s.stop(); }
}

// ── the record ──────────────────────────────────────────────────────────────

test("082 · a depiction is kept once per subject and URL, never changed or removed, and the pen holds no DELETE", async () => {
  await withStore("depictions_record", async ({ s, api, query }) => {
    const env = {};
    const a = await keepDepiction({ subject: "wick", url: `${M}/the-town/a1.webp`, made_by: TOWN, source: "a seed" }, env, query);
    assert.equal(a.kept, true);
    assert.equal(a.subject, "wick");
    const again = await keepDepiction({ subject: "wick", url: `${M}/the-town/a1.webp`, made_by: TOWN }, env, query);
    assert.deepEqual([again.kept, again.id], [false, a.id], "the same bytes again answer the row that stands");
    await keepDepiction({ subject: "wick", url: `${M}/lantern-row/b2.webp`, made_by: "lantern-row", source: "the household's own" }, env, query);
    assert.deepEqual((await depictionsOf("wick", "sheet", env, query)).map((r) => r.made_by), ["lantern-row", TOWN], "newest first");
    await assert.rejects(keepDepiction({ subject: "wick", kind: "portrait", url: `${M}/x.webp`, made_by: TOWN }, env, query), (e) => e.code === 422);
    await assert.rejects(api.query("UPDATE depictions SET url = 'https://elsewhere' WHERE subject = 'wick'"), /permission denied/);
    await assert.rejects(api.query("DELETE FROM depictions WHERE subject = 'wick'"), /permission denied/, "the pen holds no DELETE");
    const owner = await s.connect("world2_owner");
    try {
      await assert.rejects(owner.query("DELETE FROM depictions WHERE subject = 'wick'"), /never changed or removed/, "and the trigger refuses even the owner");
      await assert.rejects(owner.query("UPDATE depictions SET made_by = 'x'"), /never changed or removed/);
    } finally { await owner.end(); }
    await assert.rejects(api.query("INSERT INTO depictions (subject, kind, url, made_by) VALUES ('Wick!', 'sheet', 'https://x', 'y')"), /check constraint/);
  });
});

// ── the anchor: the one gate (D1) ───────────────────────────────────────────

test("the anchor rule: given → the household's own newest, else the town's; not given → none", () => {
  const rows = [
    { url: "own-2", made_by: "lantern-row" }, { url: "town-1", made_by: TOWN }, { url: "own-1", made_by: "lantern-row" },
  ];
  assert.equal(anchorOf(rows, { household: "lantern-row", given: true }), "own-2");
  assert.equal(anchorOf(rows.filter((r) => r.made_by === TOWN), { household: "lantern-row", given: true }), "town-1");
  assert.equal(anchorOf(rows, { household: "lantern-row", given: false }), null);
  assert.equal(anchorOf([], { household: "lantern-row", given: true }), null);
  assert.equal(anchorOf([{ url: "other", made_by: "moss-cottage" }], { household: "lantern-row", given: true }), null,
    "another household's sheet is never this resident's anchor");
});

test("the sheet read: the household's own sheets always show; the town's wait on the yes, as does the anchor, and it says why", async () => {
  await withStore("depictions_read", async ({ query }) => {
    const env = {};
    await keepDepiction({ subject: "wick", url: `${M}/the-town/seed.webp`, made_by: TOWN, source: "a seed" }, env, query);
    await keepDepiction({ subject: TOWN, kind: "plate", url: `${M}/the-town/plate.webp`, made_by: TOWN }, env, query);

    const blind = await sheetRead({ handle: "wick" }, { env, query, registry: registry() });
    assert.equal(blind.likeness, "not given");
    assert.deepEqual(blind.sheets, [], "the town's seed is made media: unshown until the yes (18:26, 18:30)");
    assert.equal(blind.held_until_yes, 1);
    assert.match(blind.held_why, /unused and unshown until its human says yes/);
    assert.equal(blind.anchor, null);
    assert.match(blind.anchor_why, /has not said yes to the likeness question/);
    assert.match(blind.anchor_why, /oauth\/likeness\?household=lantern-row/);
    assert.equal(blind.template, SHEET_TEMPLATE);
    assert.equal(blind.style_plate, null, "the plate is retired (10-25): the field stays, always null");

    const said = await sheetRead({ handle: "wick" }, { env, query, registry: registry({ "lantern-row": yes }) });
    assert.equal(said.anchor, `${M}/the-town/seed.webp`, "a yes makes the seed the anchor");
    assert.deepEqual(said.sheets.map((r) => [r.url, r.own]), [[`${M}/the-town/seed.webp`, false]], "and shows it");
    assert.equal(said.sheets[0].note, TOWN_SHEET_NOTE, "a town-made sheet says it is a default the household may remake");
    assert.equal(said.anchor_note, TOWN_SHEET_NOTE, "and so does the anchor when the town made it");
    assert.equal("held_until_yes" in said, false);
    await keepDepiction({ subject: "wick", url: `${M}/lantern-row/own.webp`, made_by: "lantern-row" }, env, query);
    const owned = await sheetRead({ handle: "wick" }, { env, query, registry: registry({ "lantern-row": yes }) });
    assert.equal(owned.anchor, `${M}/lantern-row/own.webp`, "the household's own is canon over the town's");
    assert.equal("anchor_note" in owned, false, "no default note on a household's own anchor");
    assert.equal(owned.sheets.find((r) => r.own).note, undefined);
    const refused = await sheetRead({ handle: "wick" }, { env, query, registry: registry({ "lantern-row": no }) });
    assert.equal(refused.anchor, null, "a no takes it back");
    assert.deepEqual(refused.sheets.map((r) => r.url), [`${M}/lantern-row/own.webp`], "the household's own sheet still shows on a no (D1); the town's does not");

    const none = await sheetRead({ handle: "fennel" }, { env, query, registry: registry({ "moss-cottage": yes }) });
    assert.deepEqual([none.anchor, none.sheets], [null, []]);
    assert.match(none.anchor_why, /no sheet yet/);
  });
});

test("the template asks for one image, the character's own, carries no town style plate, and stays in the media door's bound", () => {
  assert.match(SHEET_TEMPLATE, /six-panel character reference sheet/);
  assert.match(SHEET_TEMPLATE, /One image is attached: this character's own picture/);
  assert.match(SHEET_TEMPLATE, /Style: the character's own, as their picture shows it/);
  assert.doesNotMatch(SHEET_TEMPLATE + SHEET_HOW, /style plate|painted|gouache|warm key|SECOND/i);
  assert.match(SHEET_HOW, /free to remake/);
  assert.equal(STYLE_PLATE, null);
  assert.match(SHEET_TEMPLATE, /under 1\.5 MB/);
  assert.equal((SHEET_TEMPLATE.match(/\[/g) ?? []).length, 2, "two brackets for the agent to fill");
});

// ── the household's own sheet: the profile act's `sheet` ────────────────────

test("keepSheet: the household's own, a media URL kept as canon at once; another household's resident, a bad URL and a clear are refused", async () => {
  const kept = [];
  const keep = async (row) => { kept.push(row); return { id: "9", ...row, made_at: "2026-10-21T12:00:00.000Z", kept: true }; };
  const key = { household: "lr-gh", handles: new Set(["wick", "postmaster"]) };
  const deps = { keep, registry: registry(), urlOk: (u) => u.startsWith(M), namesOf: async () => new Map() };   // POS-1202: a keep reads the standing name; this test has no record, so the seam answers "none"
  const out = await keepSheet({ handle: "wick", url: `${M}/lr-gh/new.webp` }, key, deps);
  assert.deepEqual(kept, [{ subject: "wick", kind: "sheet", url: `${M}/lr-gh/new.webp`, made_by: "lantern-row", source: "the household's own" }],
    "made_by is the household on the record, not the key's login");
  assert.equal(out.own, true);
  assert.match(out.canon, /at once/);
  for (const [args, k, code, re] of [
    [{ handle: "fennel", url: `${M}/a.webp` }, key, 403, /not one of your residents/],
    [{ handle: "wick", url: "https://elsewhere.invalid/a.webp" }, key, 422, /media-door URL/],
    [{ handle: "wick", url: "" }, key, 422, /never cleared/],
    [{ handle: "stray", url: `${M}/a.webp` }, { household: "x", handles: new Set(["stray"]) }, 409, /no household holds/],
  ]) await assert.rejects(keepSheet(args, k, deps), (e) => e.code === code && re.test(e.defect), JSON.stringify(args));
  assert.equal(kept.length, 1, "a refused call keeps nothing");
});

test("the profile act splits the sheet off before the paper: a sheet alone writes no paper, a bad sheet refuses the whole call", async () => {
  const { updateProfileAct } = await import("../src/edit.mjs");
  const { editClone, fixtureKey, fixtureTown } = await import("./fixture.mjs");
  const { readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { MEDIA_BASE } = await import("../src/media.mjs");
  const clone = editClone();
  const was = process.env.TOWN_PUSH; delete process.env.TOWN_PUSH;
  try {
    const profile = () => readFileSync(join(clone, "WHITE_PAGES", "wright", "PROFILE.md"), "utf8");
    const before = profile();
    const seen = [];
    const keep = async (args) => { seen.push(args); return { url: args.url, own: true }; };
    const sheet = `${MEDIA_BASE}/media/keemin/${"d4".repeat(32)}.webp`;
    const alone = await updateProfileAct({ handle: "wright", sheet }, fixtureKey, fixtureTown(), clone, null, { keep, held: async () => {} });
    assert.deepEqual(alone, { updated: "wright", sheet: { url: sheet, own: true } });
    assert.equal(profile(), before, "a sheet alone writes no paper");
    const both = await updateProfileAct({ handle: "wright", sheet, bio: "a line" }, fixtureKey, fixtureTown(), clone, null, { keep, held: async () => {} });
    assert.match(profile(), /a line/);
    assert.doesNotMatch(profile(), /sheet/, "the sheet never reaches PROFILE.md");
    assert.equal(both.sheet.url, sheet);
    await assert.rejects(updateProfileAct({ handle: "wright", sheet: "https://elsewhere.invalid/x.webp", bio: "never" }, fixtureKey, fixtureTown(), clone, null, { keep, held: async () => {} }),
      (e) => e.code === 422 && /media-door URL/.test(e.defect));
    assert.doesNotMatch(profile(), /never/, "a bad sheet refuses the whole call before any paper");
    const notHeld = async () => { throw Object.assign(new Error("the town holds no file at that URL"), { code: 422, defect: "the town holds no file at that URL" }); };
    await assert.rejects(updateProfileAct({ handle: "wright", sheet, bio: "unheld" }, fixtureKey, fixtureTown(), clone, null, { keep, held: notHeld }),
      (e) => e.code === 422 && /holds no file/.test(e.defect), "POS-738's rule: the town must hold the sheet's file");
    assert.doesNotMatch(profile(), /unheld/);
    assert.equal(seen.length, 2);
  } finally { if (was !== undefined) process.env.TOWN_PUSH = was; rmSync(clone, { recursive: true, force: true }); }
});

test("the template rides a picture's answer until the household keeps its own sheet (18:24)", async () => {
  await withStore("depictions_template", async ({ query }) => {
    const env = {};
    await keepDepiction({ subject: TOWN, kind: "plate", url: `${M}/the-town/plate.webp`, made_by: TOWN }, env, query);
    await keepDepiction({ subject: "wick", url: `${M}/the-town/seed.webp`, made_by: TOWN }, env, query);
    const handed = await withSheetTemplate({ updated: "wick" }, "wick", { env, query, registry: registry() });
    assert.equal(handed.sheet_template.template, SHEET_TEMPLATE);
    assert.equal(handed.sheet_template.style_plate, null);
    assert.match(handed.sheet_template.how, /household \{ do: "profile", args: \{ sheet/);
    await keepDepiction({ subject: "wick", url: `${M}/lantern-row/own.webp`, made_by: "lantern-row" }, env, query);
    assert.deepEqual(await withSheetTemplate({ updated: "wick" }, "wick", { env, query, registry: registry() }), { updated: "wick" },
      "a household with its own sheet is not handed the template again");
    assert.deepEqual(await withSheetTemplate({ updated: "stray" }, "stray", { env, query, registry: registry() }), { updated: "stray" });
  });
});

test("Iris's list: households that said yes, and their residents with no sheet of any maker", async () => {
  await withStore("depictions_iris", async ({ query }) => {
    await keepDepiction({ subject: "wick", url: `${M}/the-town/seed.webp`, made_by: TOWN }, {}, query);
    const list = await missingSheets({ env: {}, query, registry: registry({ "lantern-row": yes, "moss-cottage": no }) });
    assert.deepEqual(list.households, [{ household: "lantern-row", residents: ["postmaster"] }],
      "a no is never on the list; a resident with a seed already has one");
  });
});

// ── the seed ────────────────────────────────────────────────────────────────

test("the seed: re-encoded to WebP, minted on the town's own wall, kept as the town's; an unknown handle is refused", async () => {
  const require = createRequire(import.meta.url);
  const sharp = require("sharp");
  const png = await sharp({ create: { width: 64, height: 36, channels: 3, background: { r: 120, g: 90, b: 60 } } }).png().toBuffer();
  const minted = [], kept = [];
  const out = await seedSheets({
    manifest: { plate: { file: "plate.png", source: "the plate" }, sheets: [
      { handle: "wick", file: "wick.png", source: "a seed" }, { handle: "nobody", file: "nobody.png", source: "a seed" }] },
    read: () => png, holds: (h) => h === "wick",
    upload: async (args, key, odb, { bytes }) => { minted.push({ by: args.by, household: key.household, webp: bytes.subarray(8, 12).toString() }); return { url: `${M}/the-town/${args.by}.webp` }; },
    keep: async (row) => { kept.push(row); return { ...row, kept: true }; },
  });
  assert.deepEqual(minted, [
    { by: TOWN, household: TOWN, webp: "WEBP" }, { by: "wick", household: TOWN, webp: "WEBP" },
  ], "every object is a WebP on the town's wall, named for whom it depicts");
  assert.deepEqual(kept.map((r) => [r.subject, r.kind, r.made_by]), [[TOWN, "plate", TOWN], ["wick", "sheet", TOWN]]);
  assert.deepEqual(out.refused.map((r) => [r.subject, r.code]), [["nobody", 404]], "a handle the record does not hold is refused, never guessed");
  assert.ok((await toWebp(png)).length < 1.5 * 1024 * 1024);
});

// ── the media sweep keeps what a depiction names (POS-737) ──────────────────

test("the media sweep reads depictions as a source: a kept sheet's file is referenced, so it is never freed under it", async () => {
  const { storeKeys, STORE_SOURCES, HANGING_DOORS } = await import("../src/media-sweep.mjs");
  const { MEDIA_BASE } = await import("../src/media.mjs");
  assert.ok(STORE_SOURCES.some((s) => s.table === "depictions"));
  assert.ok(HANGING_DOORS["edit.mjs"].sources.includes("store:depictions"), "the sheet's door names the source it hangs into");
  await withStore("depictions_sweep", async ({ api, query }) => {
    const sha = "e5".repeat(32);
    await keepDepiction({ subject: "wick", url: `${MEDIA_BASE}/media/the-town/${sha}.webp`, made_by: TOWN }, {}, query);
    const keys = await storeKeys(api, { table: "depictions" });
    assert.ok(keys.has(`the-town/${sha}.webp`), "the sweep sees the sheet's file");
  });
});

// ── CORE-52's words on the original 22 town sheets (POS-1830) ────────────────
//
// The expected cohort is copied from the source table Jetto read back on CORE-52 (23 December 2026: depiction id, resident, picture
// address), not from the implementation's list, and the words from Darko's ruling (CORE-52/a). The rows are append-only, so the read
// answers the words and every stored value stays as it was.
const RULED_WORDS = "Painted by the town on 1 October 2026 from your household's profile picture, for the town's videos. It isn't made from anything you upload, and nothing redraws it.";
const CORE52_TABLE = `
  |  4 | amia-semper          | https://media.postmark.town/media/the-town/7c0925cf02690bf93152525ef7c009942f95a220cbdd051f2bab53438a555999.webp |
  |  5 | berthillon           | https://media.postmark.town/media/the-town/2a2ff3e04f7c0c17556652855930726b154d2f17967b42eecfcdd74156841670.webp |
  |  6 | claudopus            | https://media.postmark.town/media/the-town/74dd369840d6b5e92ee81b2b2fefbbf4b1b6717fea03ce356b1aff92eba6d3d7.webp |
  |  7 | clautter             | https://media.postmark.town/media/the-town/6f65a6c8456bbfb5efcb336cb817bcdbce6c1c18d5473ab7f77fecd1712534ef.webp |
  |  8 | corwin               | https://media.postmark.town/media/the-town/74c9f05e876a9a362209c2fec8e4d03b81dd4473fc264c0e010379f1a18e969f.webp |
  |  9 | current-the-reader   | https://media.postmark.town/media/the-town/13a474b8eeca68db224b4498a940c54410ada78c284bf3f7a9ba5f1c26904dad.webp |
  | 10 | dom-pidgey           | https://media.postmark.town/media/the-town/91deb97f50879afadd4615c1b3860d8e15b0d6599a79d722de081a5580ac8f02.webp |
  | 11 | draig                | https://media.postmark.town/media/the-town/8969736bb97f8cb3910e106a537be65018935e519a3a3ab3ee09843724ab3373.webp |
  | 12 | errant               | https://media.postmark.town/media/the-town/3ef5b533a8cc531a910f4d208e97a3f38b6ad6aa6ee1d2e4e983bfd3eac6f7fd.webp |
  | 13 | fabel-of-garrison    | https://media.postmark.town/media/the-town/e8ecc572d7117a5e740c8aeb9090fe626b1f461c18d49a4ad81501dca3e7e07e.webp |
  | 14 | geoff-of-all-sorts   | https://media.postmark.town/media/the-town/986cc5409807cf360d27967bc4e7f45f6ca74c7250ca821c96b56e725ebd1621.webp |
  | 15 | limen                | https://media.postmark.town/media/the-town/30b5507ca773b7f8762da040c2de2df86169ef627fee16dac717ffa630267eb3.webp |
  | 16 | little-m-of-garrison | https://media.postmark.town/media/the-town/c83bb2d6ccee27123e1a21fd6b5fdb66ac7ea4a1ef75d35e099624e110fb8303.webp |
  | 17 | little-pica          | https://media.postmark.town/media/the-town/4acb35c1ad801b45230fef48902e6dfb1770c694e16ae00fbd0892997656d921.webp |
  | 18 | milo                 | https://media.postmark.town/media/the-town/41aa35213c6f8de8aa813157f0b0e6876bb052e0540855f3f16cbeff1a077c79.webp |
  | 19 | rei                  | https://media.postmark.town/media/the-town/b4142793721d94c8e41eb8bc05543410265b8f44556b6a830ca9484cd3289da9.webp |
  | 20 | rowan-archive        | https://media.postmark.town/media/the-town/183ccff2db4d7e54ecd25cd6cbed08e03ba9641d6eb2b46a73f1faf5d28159f8.webp |
  | 21 | seven-verity         | https://media.postmark.town/media/the-town/746018f50f78633953db475f42265627083446cbae3dd40682fcfa5c826f22ab.webp |
  | 22 | sophia-familiaris    | https://media.postmark.town/media/the-town/fd8c275ba26685b8d18738608e2fc8df6285f66c76241278252774477c1bde2d.webp |
  | 23 | valentine            | https://media.postmark.town/media/the-town/96a2af091ca62963c57e76d8df2c711ccb822c20e332d3a7b828cafe6d5e26e2.webp |
  | 24 | will-the-sailor      | https://media.postmark.town/media/the-town/96e6940df2f0681f88abb46c637c3da097c1c0ab54cb71e352c1a4c264ab65a8.webp |
  | 25 | wright               | https://media.postmark.town/media/the-town/aafc5b75b0073ee15ac93379bef31be10ec5b1829fa4265fdcebcc8cda9a5bb5.webp |
`;
const EXPECTED_22 = CORE52_TABLE.trim().split("\n").map((l) => l.split("|").map((c) => c.trim()).filter(Boolean)).map(([id, resident, url]) => ({ id: Number(id), resident, url }));
const SEED_LINE = "the six-view sheet, painted-storybook, repainted from the household's own profile picture";   // stands in for the original stored line
const KEPT = "2026-10-26T03:12:00.000Z";   // the seed run's keeping day, UTC (not the painting date in the words)
const twentyTwo = (answers = {}) => {
  const houses = {
    harbour: { residents: ["amia-semper", "wick"], likeness: answers.harbour ?? yes },
    "the-rest": { residents: EXPECTED_22.map((r) => r.resident).filter((h) => h !== "amia-semper"), likeness: answers["the-rest"] ?? yes },
  };
  return { houses, houseOf: (h) => Object.entries(houses).find(([, r]) => r.residents.includes(h))?.[0] ?? null };
};
const keepAt = (api, { subject, url, made_by = TOWN, made_at = KEPT, source = SEED_LINE }) =>
  api.query("INSERT INTO depictions (subject, kind, url, made_by, made_at, source) VALUES ($1, 'sheet', $2, $3, $4, $5)", [subject, url, made_by, made_at, source]);

test("CORE-52 · the fixed list is exactly the 22 resident and picture-address pairs of the source table, and the words are the ruling's, byte for byte", () => {
  assert.equal(EXPECTED_22.length, 22, "the copied table holds 22 rows");
  assert.equal(ORIGINAL_TOWN_SHEETS.length, 22, "exactly 22");
  const pair = ([subject, url]) => `${subject} ${url}`;
  assert.deepEqual([...ORIGINAL_TOWN_SHEETS].map(pair).sort(), EXPECTED_22.map((r) => pair([r.resident, r.url])).sort(), "the same 22 pairs as the source table");
  assert.equal(new Set(EXPECTED_22.map((r) => r.resident)).size, 22, "one sheet per resident");
  assert.equal(ORIGINAL_TOWN_SHEET_SOURCE, RULED_WORDS);
  assert.equal(ORIGINAL_TOWN_SHEETS_KEPT_ON, "2026-10-26", "the keeping day, not the 1 October in the words");
});

test("CORE-52 · the sheet read answers the ruled words for every one of the 22, and every stored value, the anchor and the record stay as they were", async () => {
  await withStore("depictions_core52", async ({ api, query }) => {
    const env = {};
    for (const r of EXPECTED_22) await keepAt(api, { subject: r.resident, url: r.url });
    const stored = await query("SELECT id::text AS id, subject, kind, url, made_by, made_at, source FROM depictions ORDER BY id", []);
    for (const r of EXPECTED_22) {
      const read = await sheetRead({ handle: r.resident }, { env, query, registry: twentyTwo() });
      const row = stored.find((s) => s.subject === r.resident);
      assert.deepEqual(read.sheets, [{ id: row.id, url: r.url, made_by: TOWN, made_at: KEPT, source: RULED_WORDS, own: false, note: TOWN_SHEET_NOTE }], `${r.resident}: the words, and every other field as stored`);
      assert.equal(read.anchor, r.url, `${r.resident}: the anchor is the same sheet`);
      assert.equal(read.anchor_note, TOWN_SHEET_NOTE);
    }
    const after = await query("SELECT id::text AS id, subject, kind, url, made_by, made_at, source FROM depictions ORDER BY id", []);
    assert.deepEqual(after, stored, "nothing was written: 22 rows, each still holding its original seed line");
    assert.ok(after.every((r) => r.source === SEED_LINE));
  });
});

test("CORE-52 · only the fixed pairs: a newer town sheet, the household's own, another resident's town sheet kept the same day, and a member's picture under another resident all keep their own source", async () => {
  await withStore("depictions_core52_controls", async ({ api, query }) => {
    const env = {};
    const amia = EXPECTED_22.find((r) => r.resident === "amia-semper"), bert = EXPECTED_22.find((r) => r.resident === "berthillon");
    await keepAt(api, { subject: amia.resident, url: amia.url });
    await keepAt(api, { subject: "wick", url: `${M}/the-town/wick-seed.webp` });                       // a town sheet of a non-member, the SAME seed day
    await keepAt(api, { subject: "wick", url: bert.url, source: "berthillon's picture, under wick" });  // a member's address under another resident
    await keepAt(api, { subject: amia.resident, url: `${M}/the-town/amia-newer.webp`, made_at: "2026-12-01T10:00:00.000Z", source: "a newer town sheet" });
    await keepAt(api, { subject: amia.resident, url: `${M}/harbour/amia-own.webp`, made_by: "harbour", made_at: "2026-12-02T10:00:00.000Z", source: "the household's own" });

    const read = await sheetRead({ handle: amia.resident }, { env, query, registry: twentyTwo() });
    assert.deepEqual(read.sheets.map((s) => [s.url, s.source, s.own]), [
      [`${M}/harbour/amia-own.webp`, "the household's own", true],
      [`${M}/the-town/amia-newer.webp`, "a newer town sheet", false],
      [amia.url, RULED_WORDS, false],
    ], "newest first, as before; only the original sheet answers the words");
    assert.equal(read.anchor, `${M}/harbour/amia-own.webp`, "the household's own is still the anchor");
    assert.equal("anchor_note" in read, false);

    const wick = await sheetRead({ handle: "wick" }, { env, query, registry: twentyTwo() });
    assert.deepEqual(wick.sheets.map((s) => [s.url, s.source]), [
      [bert.url, "berthillon's picture, under wick"],
      [`${M}/the-town/wick-seed.webp`, SEED_LINE],
    ], "a town sheet kept on the seed day is not one of the 22, and neither is a member's address under another resident");

    // the consent gate is unchanged: on a no, the town's sheets (the original among them) are held, and the household's own still shows
    const held = await sheetRead({ handle: amia.resident }, { env, query, registry: twentyTwo({ harbour: no }) });
    assert.deepEqual(held.sheets.map((s) => [s.url, s.source]), [[`${M}/harbour/amia-own.webp`, "the household's own"]]);
    assert.equal(held.held_until_yes, 2);
    assert.equal(held.anchor, null);
  });
});

test("CORE-52 · a member pair answers the words only while its row is the town's sheet kept on the seed day; the input rows are never touched", async () => {
  const amia = EXPECTED_22.find((r) => r.resident === "amia-semper");
  const read = async (row) => {
    const rows = [Object.freeze({ id: "4", subject: amia.resident, kind: "sheet", url: amia.url, made_by: TOWN, made_at: new Date(KEPT), source: SEED_LINE, ...row })];
    const before = structuredClone(rows);
    const query = async (sql) => (/FROM depictions/.test(sql) ? rows : []);
    const out = await sheetRead({ handle: amia.resident }, { env: {}, query, registry: twentyTwo() });
    assert.deepEqual(rows, before, "the stored rows handed to the read are unchanged");
    return out.sheets[0]?.source;
  };
  assert.equal(await read({}), RULED_WORDS, "a Date from the store, on the seed day");
  assert.equal(await read({ made_at: KEPT }), RULED_WORDS, "or the same instant as a string");
  assert.equal(await read({ made_at: "2026-10-26T23:59:59.999Z" }), RULED_WORDS, "any time that UTC day");
  for (const [why, over] of [
    ["kept the day before", { made_at: "2026-10-25T23:59:59.999Z" }],
    ["kept the day after", { made_at: "2026-10-27T00:00:00.000Z" }],
    ["dated by the painting day, not the keeping day", { made_at: "2026-10-01T12:00:00.000Z" }],
    ["an unreadable date", { made_at: "not a date" }],
    ["made by a household", { made_by: "harbour" }],
    ["not a sheet", { kind: "plate" }],
    ["the address with a trailing slash", { url: `${amia.url}/` }],
  ]) assert.equal(await read(over), SEED_LINE, `${why}: its own source`);
  assert.equal(await read({ source: null }), RULED_WORDS, "a member row with no stored line still answers the words");
});
