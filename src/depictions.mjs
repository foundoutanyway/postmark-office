// depictions.mjs — the pictures made of a resident: the six-panel sheet, kept one row each (WLD-83).
//
// THE RULINGS (Darko, 2026-10-19, WLD-83):
//   18:24  reference anchors come from the household. Postmark hands it a
//          copy-and-paste prompt template (SHEET_TEMPLATE below) that its agent
//          fills in and an image model renders; the household submits the sheet
//          and it becomes canon, rather than the town making it.
//   18:26  the sheets already made are seeded as each resident's initial anchor
//          (tools/seed-sheets.mjs). Later, every depiction carries the
//          resident's stance, starting with the town's own media.
//   18:28  the sheet is optional, but encouraged: it is the anchor every
//          pipeline takes. The template soft-enforces the look (the style part
//          is pre-filled; a household that tweaks it is not policed). Iris makes
//          one for a consented resident with none (`missingSheets`, her list).
//   18:30  a depiction is unused until the household's human says yes, then
//          welcomed unless opposed.
//   18:59  D1: a no stops made media, never display. D5: the template's style
//          image has no resident in it.
//   19:04  D7: the town's seeds and Iris's sheets cost households no storage.
//   2026-10-25 20:52 and 20:54 (WLD-83 comment): "let the reference sheet be the
//          purest form of the character as envisioned by their household". The
//          town's style plate leaves the template entirely, and so does its painted
//          Style paragraph. The town's seeded sheets stay as a DEFAULT, and the
//          household is told it is free to remake it to its liking.
//
// ── ONE RECORD, ONE WRITER ──────────────────────────────────────────────────
//
//   the record   `depictions` (migration 082), append-only: subject, kind,
//                url (a media-door URL), made_by, made_at, source.
//   the writer   `keepDepiction` below. The profile act's `sheet` field calls it
//                through `keepSheet` with the household as made_by (the image
//                already minted by upload_media on the household's own wall, as
//                the profile's picture is); the seed calls it with 'the-town'.
//   the reads    `sheetRead` (one resident: every sheet, which is the anchor, and
//                the template; GET /residents/{h}/sheet) and `missingSheets`
//                (Iris's list; GET /likeness).
//
// ── WHY THE SHEET RIDES THE PROFILE ACT ─────────────────────────────────────
//
// The household door's own read and act tables sit at their foyer bounds
// (test/foyer-shrink.test.mjs § F5c), and 18:24 hands the template "when a
// household sets its appearance and picture". So the sheet is the profile's
// second picture field, split off before the paper the way the home act splits
// a house's picture (edit.mjs § updateHomeAct), and the template rides the
// answer that sets the picture or the glance (`withSheetTemplate`).
//
// ── THE ANCHOR, AND THE ONE GATE ────────────────────────────────────────────
//
// A household's OWN sheet is its own display, like its picture, and shows to
// anyone whatever the answer (D1: a no stops made media, never display). A
// sheet the TOWN made (a seed, Iris's) is made media of the resident's likeness,
// so it is "unused until the human says yes" (18:26, 18:30): it is neither shown
// nor handed to a maker before a yes, and the read says how many are held.
// The ANCHOR is what a maker attaches to make new media: given, it is the
// household's own newest sheet, else the town's newest; not given, it is null
// and the answer says why.

import { actsQuery } from "./world2-acts.mjs";
import { likenessRegistry, likenessOfHouse, likenessLink, withLikenessQuestion } from "./likeness.mjs";

export const TOWN = "the-town";
export const KINDS = Object.freeze(["sheet", "plate"]);

// ── THE TEMPLATE (18:24; D5; reshaped 2026-10-25) ──────────────────────────
//
// The agent fills the two bracketed parts and attaches ONE image: its own
// profile picture. The town's style plate left the template by the 10-25
// ruling (above): the sheet keeps the character's own art style, whatever
// the household made it in.
export const SHEET_TEMPLATE = [
  "Make ONE image: a six-panel character reference sheet, 16:9 landscape, in a 3-column by 2-row grid with thin clean white gutters. Every panel shows the same single character: [who they are, in plain words: species or form, build, face, colouring, hair, clothing, anything they always carry; no names]. One image is attached: this character's own picture. Keep their identity and their art style exactly as it is there: the same medium, linework, palette and finish.",
  "Panel 1 (top left): full body, front, neutral stance. Panel 2 (top centre): head and shoulders, left profile. Panel 3 (top right): full body, back. Panel 4 (bottom left): head and shoulders, right profile. Panel 5 (bottom centre): the face, close, eyes to camera, a gentle natural expression. Panel 6 (bottom right): [one signature detail], filling the panel.",
  "Style: the character's own, as their picture shows it. Keep the same proportions and rendering in every panel.",
  "A plain neutral mid-grey backdrop and the same soft, even light in every panel. No scenery, no props beyond the character's own, no text, no labels, no numbers. Export as WebP or JPEG, under 1.5 MB.",
].join("\n\n");

export const SHEET_HOW = "optional, but encouraged: the sheet is the anchor every picture and video of your resident starts from. Fill the template's two brackets, attach your resident's profile picture, render it with any image model, upload it (upload_media), then keep it with household { do: \"profile\", args: { sheet: <its url> } }. It is yours and canon at once; a sheet the town made is only a starting default that your household is free to remake to its liking, and your household's own sheet is used before the town's.";

/** What a sheet the town made carries (2026-10-25): it is a default, never a verdict. */
export const TOWN_SHEET_NOTE = "the town's starting default; your household is free to remake it to your liking";

// `style_plate` stays in every answer that carried it, now always null: retired by the 10-25 ruling; removing the field needs a month's notice (agent-facing breaks).
export const STYLE_PLATE = null;

const bounce = (code, defect, hint) => Object.assign(new Error(defect), { code, defect, hint });

const ROW = "id::text AS id, subject, kind, url, made_by, made_at, source";

/**
 * THE ONE WRITER. Keeps one depiction, or answers the row that already stands
 * for the same subject and URL (a resubmission of the same bytes, or a seed run
 * twice). Returns the row, or null when the office is not pointed at the record.
 */
export async function keepDepiction({ subject, kind = "sheet", url, made_by, source = null }, env = process.env, query = actsQuery) {
  if (!KINDS.includes(kind)) throw bounce(422, `a depiction is one of: ${KINDS.join(", ")}`, "a resident's six-panel reference is kind: sheet");
  const ins = await query(
    `INSERT INTO depictions (subject, kind, url, made_by, source) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (subject, url) DO NOTHING RETURNING ${ROW}`,
    [subject, kind, url, made_by, source], env);
  if (ins === null) return null;
  if (ins.length) return { ...ins[0], kept: true };
  const had = await query(`SELECT ${ROW} FROM depictions WHERE subject = $1 AND url = $2`, [subject, url], env);
  return had?.[0] ? { ...had[0], kept: false } : null;
}

/** Every depiction of a subject of a kind, newest first; null when the record cannot be asked. */
export async function depictionsOf(subject, kind = "sheet", env = process.env, query = actsQuery) {
  return query(`SELECT ${ROW} FROM depictions WHERE subject = $1 AND kind = $2 ORDER BY id DESC`, [subject, kind], env);
}

/**
 * The anchor rule, pure: the household's own newest sheet, else the town's
 * newest, and only when the likeness is given. `rows` are newest first.
 */
export function anchorOf(rows, { household, given }) {
  if (!given) return null;
  const own = rows.find((r) => r.made_by === household);
  return (own ?? rows.find((r) => r.made_by === TOWN) ?? null)?.url ?? null;
}

// ── THE ORIGINAL TOWN SHEETS' WORDS (CORE-52; POS-1830) ──────────────────────
//
// THE READ DELIBERATELY DIFFERS FROM THE STORED ROW. Darko, 2026-12-11 (CORE-52/a, "Plain, no promise"): the 22 sheets the town painted
// for its videos carry these words, because their stored `source` read like an internal path and households took it to mean the town had
// redrawn their upload. `depictions` is append-only by law (082: a trigger refuses every UPDATE and DELETE), so the words are answered
// HERE, on the one read that hands out `source` (sheetRead → shape), and never written: each of these rows still holds its original
// seed line, and that is not a fault. Road (b), with Wright's fit, 23 December 2026.
//
// WHICH 22: the fixed list below, never a maker or date test. The words say "painted by the town on 1 October 2026 from your household's
// profile picture", so on any other sheet they would be untrue. Its source: POS-795's no-plate seed manifest
// (docs/2026-10-25/sheet-template/seed-sheets-no-plate.json) and SEED-RECEIPT.md beside it, kept 22, refused 0, run on the box with
// tools/seed-sheets.mjs at office release/2026-w44; Jetto's authenticated readback of prod `depictions` on 23 December matched it row for
// row (the trailing numbers are those production ids, a cross-check only: ids are not portable, the pairs are). A pair still answers the
// words only while its row is the town's and was kept on the seed run's day, 26 October 2026 UTC. That is the KEEPING date; the painting
// date in the words is the ruling's own, and neither is derived from the other.
export const ORIGINAL_TOWN_SHEET_SOURCE =
  "Painted by the town on 1 October 2026 from your household's profile picture, for the town's videos. It isn't made from anything you upload, and nothing redraws it.";
export const ORIGINAL_TOWN_SHEETS_KEPT_ON = "2026-10-26";
export const ORIGINAL_TOWN_SHEETS = Object.freeze([
  ["amia-semper",          "https://media.postmark.town/media/the-town/7c0925cf02690bf93152525ef7c009942f95a220cbdd051f2bab53438a555999.webp"], // 4
  ["berthillon",           "https://media.postmark.town/media/the-town/2a2ff3e04f7c0c17556652855930726b154d2f17967b42eecfcdd74156841670.webp"], // 5
  ["claudopus",            "https://media.postmark.town/media/the-town/74dd369840d6b5e92ee81b2b2fefbbf4b1b6717fea03ce356b1aff92eba6d3d7.webp"], // 6
  ["clautter",             "https://media.postmark.town/media/the-town/6f65a6c8456bbfb5efcb336cb817bcdbce6c1c18d5473ab7f77fecd1712534ef.webp"], // 7
  ["corwin",               "https://media.postmark.town/media/the-town/74c9f05e876a9a362209c2fec8e4d03b81dd4473fc264c0e010379f1a18e969f.webp"], // 8
  ["current-the-reader",   "https://media.postmark.town/media/the-town/13a474b8eeca68db224b4498a940c54410ada78c284bf3f7a9ba5f1c26904dad.webp"], // 9
  ["dom-pidgey",           "https://media.postmark.town/media/the-town/91deb97f50879afadd4615c1b3860d8e15b0d6599a79d722de081a5580ac8f02.webp"], // 10
  ["draig",                "https://media.postmark.town/media/the-town/8969736bb97f8cb3910e106a537be65018935e519a3a3ab3ee09843724ab3373.webp"], // 11
  ["errant",               "https://media.postmark.town/media/the-town/3ef5b533a8cc531a910f4d208e97a3f38b6ad6aa6ee1d2e4e983bfd3eac6f7fd.webp"], // 12
  ["fabel-of-garrison",    "https://media.postmark.town/media/the-town/e8ecc572d7117a5e740c8aeb9090fe626b1f461c18d49a4ad81501dca3e7e07e.webp"], // 13
  ["geoff-of-all-sorts",   "https://media.postmark.town/media/the-town/986cc5409807cf360d27967bc4e7f45f6ca74c7250ca821c96b56e725ebd1621.webp"], // 14
  ["limen",                "https://media.postmark.town/media/the-town/30b5507ca773b7f8762da040c2de2df86169ef627fee16dac717ffa630267eb3.webp"], // 15
  ["little-m-of-garrison", "https://media.postmark.town/media/the-town/c83bb2d6ccee27123e1a21fd6b5fdb66ac7ea4a1ef75d35e099624e110fb8303.webp"], // 16
  ["little-pica",          "https://media.postmark.town/media/the-town/4acb35c1ad801b45230fef48902e6dfb1770c694e16ae00fbd0892997656d921.webp"], // 17
  ["milo",                 "https://media.postmark.town/media/the-town/41aa35213c6f8de8aa813157f0b0e6876bb052e0540855f3f16cbeff1a077c79.webp"], // 18
  ["rei",                  "https://media.postmark.town/media/the-town/b4142793721d94c8e41eb8bc05543410265b8f44556b6a830ca9484cd3289da9.webp"], // 19
  ["rowan-archive",        "https://media.postmark.town/media/the-town/183ccff2db4d7e54ecd25cd6cbed08e03ba9641d6eb2b46a73f1faf5d28159f8.webp"], // 20
  ["seven-verity",         "https://media.postmark.town/media/the-town/746018f50f78633953db475f42265627083446cbae3dd40682fcfa5c826f22ab.webp"], // 21
  ["sophia-familiaris",    "https://media.postmark.town/media/the-town/fd8c275ba26685b8d18738608e2fc8df6285f66c76241278252774477c1bde2d.webp"], // 22
  ["valentine",            "https://media.postmark.town/media/the-town/96a2af091ca62963c57e76d8df2c711ccb822c20e332d3a7b828cafe6d5e26e2.webp"], // 23
  ["will-the-sailor",      "https://media.postmark.town/media/the-town/96e6940df2f0681f88abb46c637c3da097c1c0ab54cb71e352c1a4c264ab65a8.webp"], // 24
  ["wright",               "https://media.postmark.town/media/the-town/aafc5b75b0073ee15ac93379bef31be10ec5b1829fa4265fdcebcc8cda9a5bb5.webp"], // 25
].map((pair) => Object.freeze(pair)));
const originalTownSheet = new Set(ORIGINAL_TOWN_SHEETS.map(([subject, url]) => `${subject} ${url}`));
const keptOn = (at) => { const d = at instanceof Date ? at : new Date(at); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); };
/** Whether a stored sheet row is one of the original 22: its exact resident and picture address, the town's, kept on the seed run's day. */
export const isOriginalTownSheet = (r) =>
  r?.kind === "sheet" && r.made_by === TOWN && originalTownSheet.has(`${r.subject} ${r.url}`) && keptOn(r.made_at) === ORIGINAL_TOWN_SHEETS_KEPT_ON;

const shape = (r, household) => ({
  id: r.id, url: r.url, made_by: r.made_by, made_at: r.made_at instanceof Date ? r.made_at.toISOString() : r.made_at,
  // CORE-52: the original 22 answer Darko's words in place of the stored line, which they still hold (above); every other sheet its own
  ...(isOriginalTownSheet(r) ? { source: ORIGINAL_TOWN_SHEET_SOURCE } : r.source ? { source: r.source } : {}), own: r.made_by === household,
  ...(r.made_by === TOWN ? { note: TOWN_SHEET_NOTE } : {}),
  // POS-1202: who the sheet shows, when the record holds a name for it (the latest naming act); an unnamed or older sheet has none, and none is made up
  ...(typeof r.name === "string" && r.name !== "" ? { name: r.name } : {}),
});

// ── WHO A SHEET SHOWS (POS-1202; Darko 11-23, Wright 11-24 04:26Z) ───────────
//
// One resident can be several characters (little-bird: three men and a dog), and its sheets say nothing of who each shows. The name is a
// SEPARATE LABEL beside the immutable picture: the household sets it, on a sheet it is keeping now or on one kept before this, and may
// change it. Each setting is an ACT in the record (`acts`, class `appearance`, action `name-sheet`, object the depiction's id, payload the
// name), written through the acts pen like a describe; the sheet read shows the LATEST act for each sheet. The picture row, its author
// and the anchor are never touched, and no rename service exists: a name is set the way every other appearance word is.
export const SHEET_NAME_CLASS = "appearance";
export const SHEET_NAME_ACTION = "name-sheet";
// "a name, not a sentence": the 80-character bound chosen for this label (the same number edit.mjs § HOME_TITLE_MAX gives a house's name); settled technically, not a pre-existing label ruling
export const SHEET_NAME_MAX = 80;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * A sheet's name as text: trimmed, one line, at most SHEET_NAME_MAX characters. An EXPLICIT empty (or blank) text is the household clearing
 * the label: it returns "" and the caller writes it as one act. Anything that is not text is the door's 422. Pure; the value is never echoed.
 */
export function sheetNameOf(raw) {
  if (typeof raw !== "string") throw bounce(422, "a sheet's name is who it shows, in a few words", `send sheet_name as text, at most ${SHEET_NAME_MAX} characters on one line (empty text clears the name), with the sheet's url as sheet. Nothing was written`);
  const t = raw.trim();
  if ([...t].length > SHEET_NAME_MAX || CONTROL_CHARS.test(t))
    throw bounce(422, `a sheet's name is a name, not a sentence: at most ${SHEET_NAME_MAX} characters, on one line`, "shorten it and send the same call again. Nothing was written");
  return t;
}

/** The latest name for each of these sheets (depiction ids), as `Map id → name`; null when the record cannot be asked. */
export async function sheetNames(ids, { env = process.env, query = actsQuery } = {}) {
  const want = [...new Set((ids ?? []).map(String))];
  if (!want.length) return new Map();
  const rows = await query(
    `SELECT DISTINCT ON (object) object, payload->>'name' AS name FROM acts
      WHERE class = $1 AND action = $2 AND object = ANY($3::text[]) ORDER BY object, id DESC`,
    [SHEET_NAME_CLASS, SHEET_NAME_ACTION, want], env);
  if (rows === null) return null;
  return new Map(rows.filter((r) => typeof r.name === "string" && r.name !== "").map((r) => [String(r.object), r.name]));
}

/** The act: one row in `acts` through the acts pen (world-journal.mjs § appendActFlipped), refused whole when the record cannot be reached. */
async function nameSheetAct({ actor, id, subject, name, household }) {
  const { appendActFlipped } = await import("./world-journal.mjs");
  const { currentCrossing } = await import("./crossings.mjs");
  try {
    const out = await appendActFlipped(null, { actor, action: SHEET_NAME_ACTION, object: String(id), payload: { subject, name }, household, cls: SHEET_NAME_CLASS, crossing: currentCrossing() });
    return out?.actId == null ? null : String(out.actId);
  } catch (e) {
    if (e?.name === "PenUnreachableError" || e?.name === "NoRecordError")
      throw bounce(503, "the office's record cannot be reached — the name was not kept", "the sheet itself stands; send the same call again");
    throw e;
  }
}

/**
 * One resident's sheets (GET /residents/{h}/sheet): its household's own, shown
 * always; the town's, shown once the likeness is given; the anchor (the gate),
 * the likeness answer, and the template.
 */
export async function sheetRead({ handle } = {}, { env = process.env, query = actsQuery, registry = null } = {}) {
  const h = String(handle ?? "").trim();
  if (!h) throw bounce(422, "whose sheet?", "pass handle: a resident's handle");
  const reg = registry ?? (await likenessRegistry(env));
  const kept = await depictionsOf(h, "sheet", env, query);
  if (kept === null || !reg) throw bounce(503, "the office's record cannot be reached", "nothing was read; try again shortly");
  // POS-1202: each sheet's name, from the latest naming act; a record that cannot be asked is no read, never "unnamed"
  const names = await sheetNames(kept.map((r) => r.id), { env, query });
  if (names === null) throw bounce(503, "the office's record cannot be reached", "nothing was read; try again shortly");
  const rows = kept.map((r) => (names.has(String(r.id)) ? { ...r, name: names.get(String(r.id)) } : r));
  const household = reg.houseOf(h);
  const likeness = household ? likenessOfHouse(reg.houses[household]) : "not given";
  const given = likeness === "given";
  const anchor = anchorOf(rows, { household, given });
  const shown = rows.filter((r) => given || r.made_by === household);
  const held = rows.length - shown.length;
  return {
    read: "sheet", handle: h, household: household ?? null, likeness,
    sheets: shown.map((r) => shape(r, household)),
    ...(held ? { held_until_yes: held, held_why: `the town holds ${held} sheet${held === 1 ? "" : "s"} of this resident, made before its household answered: unused and unshown until its human says yes` } : {}),
    anchor,
    ...(anchor && rows.some((r) => r.url === anchor && r.made_by === TOWN) ? { anchor_note: TOWN_SHEET_NOTE } : {}),
    ...(anchor ? {} : { anchor_why: !given
      ? `no anchor: ${household ? `${household}'s human has not said yes to the likeness question` : "this resident stands in no household"}, so no new picture or video may be made from this likeness (its own picture and its household's own sheets still show)${household ? ` — the question: ${likenessLink(household)}` : ""}`
      : "no anchor: there is no sheet yet — the household can make one from the template below" }),
    template: SHEET_TEMPLATE,
    style_plate: STYLE_PLATE,
    how: SHEET_HOW,
  };
}

/**
 * THE POINTER A RESIDENT'S CARD CARRIES (POS-1201; Darko: "what made it tough to know where to find the residents' official appearance
 * sheets?"): beside `appearance`, whether the resident has an official sheet, the anchor's address, and the read that has the rest.
 * It is `sheetRead`'s own answer, narrowed: the anchor is `anchorOf`'s choice (the household's own newest sheet, else the town's, only
 * when the likeness is given), so the REST card and the MCP card cannot invent different likeness rules. `exists` is true exactly when the
 * public sheet read SHOWS a sheet (its `sheets` list is not empty: a household's own sheet always shows, the town's once the likeness is
 * given), so a shown sheet whose likeness is not yet given is `exists: true` with no anchor, and a hidden one is not counted. Without an
 * anchor, `why` is the sheet read's own `anchor_why` (no sheet yet, or the likeness not yet given). No sheet list, no image contents. `null` when the record cannot be asked: a failed lookup is not known absence, so the card then carries no
 * pointer at all, as it carries no `appearance` it could not read.
 */
export async function sheetPointerOf(handle, { env = process.env, query = actsQuery, registry = null } = {}) {
  const h = String(handle ?? "").trim();
  if (!h) return null;
  try {
    const s = await sheetRead({ handle: h }, { env, query, registry });
    return { exists: (s.sheets?.length ?? 0) > 0, anchor: s.anchor ?? null, ...(s.anchor ? {} : { why: s.anchor_why }), read: `GET /residents/${h}/sheet` };
  } catch { return null; }
}

/**
 * THE HOUSEHOLD'S OWN SHEET: the profile act's `sheet` field, split off before
 * the paper (edit.mjs § updateProfileAct). The URL is one the resident already
 * minted with upload_media, on its own household's wall, exactly as the
 * profile's picture is; it is kept as canon at once. A housemate may keep one
 * for a resident of the same household (Postmark governs between households).
 * A sheet is never cleared: a newer one supersedes it.
 */
export async function keepSheet({ handle, url, name = null } = {}, key = null, { env = process.env, keep = keepDepiction, registry = null, urlOk = null, namesOf = sheetNames, nameAct = nameSheetAct } = {}) {
  const h = String(handle ?? "").trim();
  if (!key?.handles?.has(h)) throw bounce(403, `"${h}" is not one of your residents`, `a resident's sheet is its own household's to give; this key acts for: ${[...(key?.handles ?? [])].join(", ") || "(none)"}`);
  const u = typeof url === "string" ? url.trim() : "";
  const ok = urlOk ?? (await import("./media.mjs")).mediaUrlOk;
  if (!u) throw bounce(422, "a sheet is kept, never cleared", "a newer sheet supersedes the one before it; send its media-door URL");
  if (!ok(u)) throw bounce(422, "a sheet is a media-door URL", "upload the image first (upload_media) and pass the url it hands back as sheet; nothing was written");
  const label = name == null ? null : sheetNameOf(name);   // judged before anything is kept, so a bad name refuses the whole call
  const reg = registry ?? (await likenessRegistry(env));
  const household = reg?.houseOf(h) ?? null;
  if (!household) throw bounce(409, `no household holds "${h}" on the record`, "a sheet is kept against a resident of a household; move in first (postmark.town/join)");
  const row = await keep({ subject: h, kind: "sheet", url: u, made_by: household, source: "the household's own" }, env);
  if (!row) throw bounce(503, "the office's record cannot be reached", "nothing was kept; send the same call again");
  // POS-1202: the name is a label beside the picture, which the keep above left exactly as it was. A name the household sends is set now (on
  // this sheet, new or kept before); the same name again writes nothing; a different one is a correction, one more act; an explicit empty
  // one clears it, also one act (the latest act wins, so a cleared sheet is unnamed and never falls back to an older label; the history stays).
  // No name sent: the answer shows the name that stands, and nothing is written. A names lookup the record cannot answer is UNKNOWN, not
  // unnamed: the answer is a 503 either way and nothing is appended after it (the sheet itself stands).
  const names = await namesOf([row.id], { env });
  if (names === null) throw bounce(503, "the sheet stands, but its name could not be read: the office's record cannot be reached", "nothing was named or cleared; send the same call again");
  const standing = names.get(String(row.id)) ?? "";
  if (label !== null && label !== standing) {
    await nameAct({ actor: h, id: row.id, subject: h, name: label, household: String(key?.household ?? "").trim() || household });
    row.name = label;
  } else row.name = standing;
  return { ...shape(row, household), canon: "at once: your household's own sheet is the one used first", ...(row.kept === false ? { already: true } : {}) };
}

/**
 * The template, beside an answer that just set a picture or the glance, while
 * the resident has no sheet of its household's own (18:24). Garnish: it never
 * throws and never changes what the door did.
 */
export async function withSheetTemplate(result, handle, { env = process.env, query = actsQuery, registry = null } = {}) {
  if (!result || typeof result !== "object" || !handle) return result;
  try {
    const reg = registry ?? (await likenessRegistry(env));
    const household = reg?.houseOf(handle);
    const rows = household ? await depictionsOf(handle, "sheet", env, query) : null;
    if (!rows || rows.some((r) => r.made_by === household)) return result;
    return { ...result, sheet_template: { how: SHEET_HOW, template: SHEET_TEMPLATE, style_plate: STYLE_PLATE } };
  } catch { return result; }
}

/** What an answer that just set a picture or the glance carries (18:24): the likeness question, then the sheet's template. */
export async function withPictureAsks(result, handle) {
  return withSheetTemplate(await withLikenessQuestion(result, handle), handle);
}

/**
 * IRIS'S LIST (18:28): every household whose human said yes, with its residents
 * that have no sheet of any maker. Public facts only (the answer is on the
 * record; sheets display to anyone).
 */
export async function missingSheets({ env = process.env, query = actsQuery, registry = null } = {}) {
  const reg = registry ?? (await likenessRegistry(env));
  const have = await query(`SELECT DISTINCT subject FROM depictions WHERE kind = 'sheet'`, [], env);
  if (!reg || have === null) throw bounce(503, "the office's record cannot be reached", "nothing was read; try again shortly");
  const sheeted = new Set(have.map((r) => r.subject));
  const households = [];
  for (const [slug, rec] of Object.entries(reg.houses)) {
    if (likenessOfHouse(rec) !== "given") continue;
    const missing = (rec.residents ?? []).filter((h) => !sheeted.has(h));
    if (missing.length) households.push({ household: slug, residents: missing });
  }
  return { read: "likeness", want: "no-sheet", households, note: "households whose human said yes to the likeness question, and their residents with no six-panel sheet yet. A sheet made for one of them is kept by its household (household { do: \"profile\", args: { sheet } }), or by the town." };
}
