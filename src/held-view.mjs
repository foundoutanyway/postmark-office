// held-view.mjs — the store's half of `held.mjs` (POS-688): the kept hold record,
// the last clearing's `hold_through`, and the places held things last stood.
//
// Never throws. A store that is not configured or will not answer is `null`, and
// every reader then answers as it did before POS-688 (canon's record as it stands):
// an unread hold record is "could not look", never "nobody holds anything", and
// the one thing it must not do is take a read down with it.
//
// CHEAP BY CONSTRUCTION. The hold record is the keeper's (one full read per
// settlement, deltas between; world-kinds.mjs § keeper). The cutoff and the
// places are one small query each, kept for a minute or until the hold record
// moves, whichever comes first.

import { world2Enabled } from "./world2-acts.mjs";
import { viewOf, PLACED, latestRows, leftTheWorld } from "./held.mjs";

/** The printout cutoffs: the first clearing's and the newest's (the last hold act each wrote through; world2/tools/hold-through.mjs). */
export const HOLD_THROUGH_SQL = `SELECT min((receipts->>'hold_through')::bigint) AS "from", max((receipts->>'hold_through')::bigint) AS through
                                  FROM windows WHERE receipts ? 'hold_through'`;
/** Where each held thing last stood (kept in its row's data by the write-through; never printed). */
export const PLACED_SQL = `SELECT slug, data->'${PLACED}' AS placed FROM marks WHERE status = 'standing' AND data ? '${PLACED}'`;

const KEEP_MS = 60_000;
let kept = { key: null, at: 0, from: null, through: null, placed: new Map() };

async function keptFor(key) {
  if (kept.key === key && Date.now() - kept.at < KEEP_MS) return kept;
  const { actsQuery } = await import("./world2-acts.mjs");
  const [t, p] = await Promise.all([actsQuery(HOLD_THROUGH_SQL), actsQuery(PLACED_SQL)]);
  const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const placed = new Map((p ?? []).map((r) => [String(r.slug), typeof r.placed === "string" ? JSON.parse(r.placed) : r.placed]));
  kept = { key, at: Date.now(), from: num(t?.[0]?.from), through: num(t?.[0]?.through), placed };
  return kept;
}

/** The places held things last stood, `Map(slug → { at, extent })`, or an empty map when the store cannot say. Never reads the hold record. */
export async function placedNow() {
  if (!world2Enabled()) return new Map();
  try { return (await keptFor(kept.key ?? "placed")).placed; } catch { return new Map(); }
}

/** The view `held.mjs § placeOf` reads, or null when the store cannot say. */
export async function heldView() {
  if (!world2Enabled()) return null;
  try {
    const { holdRecordNow } = await import("./world-kinds.mjs");
    const record = await holdRecordNow();
    // the cutoffs and places are a second, small read: unread, no drop is laid over as printed
    // and no held anchor's last place is known, while who holds what (the record) still stands
    const k = await keptFor(`${record?.top ?? "-"}|${record?.epoch ?? "-"}`).catch(() => ({ from: null, through: null, placed: new Map() }));
    return viewOf({ record, from: k.from, through: k.through, placed: k.placed });
  } catch { return null; }
}

/**
 * The same view, read from ONE STORE the caller names (the store twin's pool,
 * world2-serve.mjs): its hold rows, its cutoffs and its places, never the
 * office's own store. The twin answers from the pool it is handed, and the
 * hold record is part of that answer. `null` when the store cannot say.
 */
export async function heldViewFrom(p, { markRows = null } = {}) {
  if (!p) return null;
  try {
    const [port, { composeAnchor }, { placedCentreOfRow }, { foldMade }] = await Promise.all([
      import("../world2/tools/guard-reads.mjs"), import("./world-journal.mjs"), import("./held.mjs"), import("./named-making.mjs"),
    ]);
    const client = { query: (text, args) => p.query(text, args) };
    const [atts, holding, cut, rows] = await Promise.all([
      port.pgAttachmentsFor(client, {}), port.pgHoldingRows(client, {}),
      p.query(HOLD_THROUGH_SQL).then((r) => r.rows ?? r).catch(() => []),
      // the caller's own read of the rows when it has one: the twin reads `marks` once per answer
      markRows ?? p.query("SELECT slug, geometry, data FROM marks WHERE status = 'standing'").then((r) => r.rows ?? r),
    ]);
    const bySlug = new Map((rows ?? []).map((r) => [String(r.slug), r]));
    const drops = new Map();
    for (const r of holding) if (r.action === "drop" && r.object != null) drops.set(String(r.object), r);
    const places = new Map();
    for (const [id, r] of drops) {
      const at = composeAnchor(r.at ?? {}, (mid) => placedCentreOfRow(bySlug.get(String(mid)) ?? null));
      if (at) places.set(id, at);
    }
    const placed = new Map([...bySlug].map(([s, r]) => [s, (typeof r.data === "string" ? JSON.parse(r.data) : r.data)?.[PLACED]]).filter(([, v]) => v));
    const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    // the things made in hand (POS-766/d): the twin lays them in from its own store, as the office does
    return viewOf({ record: { attachments: atts.rows ?? [], drops, places, made: foldMade(holding) }, from: num(cut?.[0]?.from), through: num(cut?.[0]?.through), placed });
  } catch { return null; }
}

/**
 * Of these ids, the ones on their way into the World (`coming`: on the docket, held for review, or locked and not yet in a
 * settlement), and the ones their maker withdrew once they were published (`withdrawn`; held.mjs § leftTheWorld).
 */
export const ON_THE_WAY_SQL = `SELECT DISTINCT slug, 'coming' AS what FROM claims WHERE slug = ANY($1::text[]) AND (status IN ('pending', 'held_review')
                               OR (status = 'locked' AND window_id > coalesce((SELECT max(window_id) FROM settlements), -1)))
                               UNION ALL SELECT slug, 'withdrawn' FROM marks WHERE slug = ANY($1::text[]) AND status = 'retired' AND retired_cause = 'settlement-withdraw'`;

/**
 * WHICH HELD THINGS HAVE LEFT THE WORLD (town #5753; held.mjs § leftTheWorld): `(id, holder) => boolean`, or `null`
 * when canon, the docket, the hold record or the household map cannot be read. An unread record proves nothing gone, so on
 * `null` every caller counts and charges as it did before.
 */
export async function leftTheWorldNow() {
  if (!world2Enabled()) return null;
  try {
    const [world, { holdRecordNow }, { householdLookup }, { sameHousehold }] = await Promise.all([
      import("./world.mjs"), import("./world-kinds.mjs"), import("./households.mjs"), import("./world-hold.mjs")]);
    const [marks, record, householdOf] = await Promise.all([world.worldMarksAll(), holdRecordNow(), householdLookup()]);
    if (!marks?.length || !record?.made || !householdOf) return null;
    const standing = new Set(marks.map((m) => String(m.id)));
    // held, and in neither: only these are asked of the docket, which most reads therefore never ask
    const absent = [...latestRows(record.attachments)].filter(([id, r]) => r.policy === "cascade" && !standing.has(id) && !record.made.has(id)).map(([id]) => id);
    const withdrawn = new Set();
    if (absent.length) {
      const said = await (await import("./world2-acts.mjs")).actsQuery(ON_THE_WAY_SQL, [absent]);
      if (!said) return null;
      for (const r of said) (r.what === "withdrawn" ? withdrawn : standing).add(String(r.slug));
    }
    return (id, holder) => leftTheWorld(id, holder, { standing, made: record.made, withdrawn, sameHouse: (a, b) => sameHousehold(a, b, householdOf).same });
  } catch { return null; }
}

/** The last published version of marks that have left: the retired row, and the names its naming marks gave it as it left. */
export const GONE_ROWS_SQL = `SELECT m.slug, m.body, m.retired_cause,
    (SELECT array_agg(DISTINCT n.data->>'value') FROM marks n WHERE n.kind = 'naming' AND n.parent = m.id
       AND (n.status = 'standing' OR n.retired_window = m.retired_window)) AS names
  FROM marks m WHERE m.slug = ANY($1::text[]) AND m.status = 'retired'`;

/**
 * WHAT A HOLDER KEEPS (POS-1805): of these things in `holder`'s hands, the ones that are not in the World, as
 * `Map(id → left-the-world.mjs § goneRow)`. The words are its last PUBLISHED ones, off the store's retired row, never a
 * draft's, which is its house's own. THEY GO TO THE HOLDER'S HOUSEHOLD ALONE (Jetto, 2026-12-27): `key` is the reader's,
 * and anybody else, a reader with no key and one whose household can't be read included, gets § goneToOthers. An empty map when none has left, or
 * when that can't be told (§ leftTheWorldNow). Hands holding only what stands in canon or was made in hand, nearly all
 * hands on most reads, cost no store query here.
 */
export async function goneInHands(ids = [], holder = null, key = null) {
  if (!ids.length || holder == null || !world2Enabled()) return new Map();
  try {
    const [marks, record] = await Promise.all([import("./world.mjs").then((w) => w.worldMarksAll()), import("./world-kinds.mjs").then((k) => k.holdRecordNow())]);
    const canon = new Set(marks.map((m) => String(m.id)));
    const absent = ids.map(String).filter((id) => !canon.has(id) && !record?.made?.has(id));
    const left = absent.length ? await leftTheWorldNow() : null;
    const gone = left ? absent.filter((id) => left(id, String(holder))) : [];
    if (!gone.length) return new Map();
    const [{ actsQuery }, { goneRow, goneToOthers }, { prettyName }] = await Promise.all([import("./world2-acts.mjs"), import("./left-the-world.mjs"), import("./world-find.mjs")]);
    const rows = await actsQuery(GONE_ROWS_SQL, [gone]).catch(() => null);
    const byId = rows ? new Map(rows.map((r) => [String(r.slug), r])) : null;
    const theirs = await readsForHolder(key, String(holder));
    return new Map(gone.map((id) => { const r = goneRow(id, byId ? byId.get(id) ?? null : undefined, prettyName); return [id, theirs ? r : goneToOthers(r)]; }));
  } catch { return new Map(); }
}

/** Does this key read for `holder`: the holder's own, or a housemate's by the town's household record? Unread, no. */
async function readsForHolder(key, holder) {
  const handles = [...(key?.handles ?? [])].map(String);
  if (!handles.length || handles.includes(holder)) return handles.length > 0;
  const [{ householdLookup }, { sameHousehold }] = await Promise.all([import("./households.mjs"), import("./world-hold.mjs")]);
  const householdOf = await householdLookup().catch(() => null);
  return handles.some((h) => sameHousehold(h, holder, householdOf).same);
}

/** One thing in somebody's hands that is not in the World: `{ holder, ...goneRow }`, its words as § goneInHands gives them to `key`; null when it isn't one, nobody holds it, or it can't be told. */
export async function goneThing(id, key = null) {
  if (!world2Enabled()) return null;
  try {
    const { holdRecordNow } = await import("./world-kinds.mjs");
    const row = latestRows((await holdRecordNow())?.attachments).get(String(id));
    if (row?.policy !== "cascade" || row.entity == null) return null;
    const gone = (await goneInHands([id], row.entity, key)).get(String(id));
    return gone ? { holder: String(row.entity), ...gone } : null;
  } catch { return null; }
}

/**
 * "CARRYING N THINGS" ON THE HOLDER'S ROW (POS-688 D5, ruled by Darko 2026-10-19
 * 09:21). A held thing never appears as a mark of its own; it reads as its
 * holder's contents, so the holder's row in anyone's view says how many: the
 * things in their hands in all, a carried holder counting 1 plus everything in it
 * (world-units.mjs § heldLoadOf, the hands read's "things in all"). Never which:
 * looking closer at the holder lists them (investigate). A resident carrying
 * nothing gets no field; an unread hold record changes nothing.
 */
export async function withCarrying(present) {
  if (!Array.isArray(present?.residents) || !present.residents.length || !world2Enabled()) return present;
  try {
    const [{ holdRecordNow }, { heldLoadOf }] = await Promise.all([import("./world-kinds.mjs"), import("./world-units.mjs")]);
    const { fold, attachments } = await holdRecordNow();
    let changed = false;
    const residents = present.residents.map((r) => {
      const n = r?.handle ? heldLoadOf(attachments, fold, String(r.handle)) : 0;
      if (!(n > 0)) return r;
      changed = true;
      return { ...r, carrying: n };
    });
    return changed ? { ...present, residents } : present;
  } catch { return present; }
}
