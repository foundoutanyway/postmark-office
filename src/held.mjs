// held.mjs — A HELD THING IS PUBLISHED BUT UNPLACED (POS-688, ruled by Darko
// 2026-10-18 20:58). PURE: no store, no world, no clock.
//
// "I totally forgot that we made it so that held marks are still technically
// considered marks. I think that's the best of both worlds and just the cleanest
// and most commonsensical solution." A held thing stays the same mark (its maker,
// its words, its id), has no ground position while held, never appears in anyone's
// field of view as a mark of its own, and reads as its holder's contents, exactly
// as a thing in a chest does. The settlement prints it with `held_by: <holder>` and
// no `at`/`extent` (world2/tools/hold-through.mjs); a drop prints a fresh `at`.
//
// ── ONE QUESTION, ONE OWNER ─────────────────────────────────────────────────
//
// "Where is this thing?" had seven readers on 2026-10-18, and the look-closer read
// gave two answers in one reply (`focus.at` the canon place, `focus.stands.where`
// the holder's). `placeOf` is the one answer now, over the hold record the office
// already keeps (world-kinds.mjs § holdRecordNow), and `unplaceHeld` lays it over
// the one world, so the take door, the look-closer, the field of view, find and
// the World page all read the same thing:
//
//   held      the latest hold row is a holding (`cascade`): no place, `held_by`
//   set-down  the latest is a drop the settlement has not printed: where it was
//             set down. That is a drop past the last clearing's `hold_through`
//             (it prints at the next one), or one from before the first printout
//             (the POS-138 era, which D2 leaves alone: a stranger's set-down
//             still stands where it was set down while canon keeps the author's)
//   canon     everything else: the fold's own record, as it stands
//
// A drop the settlement HAS printed (between the first printout and the last) is
// canon's, so a later amend by its author is never undone by an old drop.

/** The printed field. ONE name, so a rename is this line; the world's twin is
 *  `tools/mark-kind.mjs § HELD_BY`, and test/held-place.test.mjs holds them equal. */
export const HELD_BY = "held_by";

/**
 * Where a held thing last stood, kept in its STORE row's `data` by the
 * settlement's write-through, never printed (markRecord drops `_` keys): the
 * extent a drop prints again, and the centre an act anchored to it before it was
 * taken still composes against (W4).
 */
export const PLACED = "_placed";

/** Who holds this record, or null when it is placed. */
export const heldBy = (m) => {
  const v = m?.[HELD_BY];
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

const pointOf = (p) => (p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)) ? { x: Number(p.x), y: Number(p.y) } : null);
// a hold row's act id; a frozen-era row has none (its `seq` is the old log's, not an act's), so it is the oldest
export const actIdOf = (r) => { const n = r?.act_id == null ? NaN : Number(r.act_id); return Number.isFinite(n) ? n : -Infinity; };

/**
 * WHICH ACT GAVE A MARK THE PLACE IT HAS (POS-1798), in its store row's `data` and never printed: `{ act }`, that act's id (null: none on
 * record), or `{ draft }`, a private draft's place, given when the date says and by no act until the draft is put forward (by the act that
 * does). Written by a change that did not send a place, which copies it from the version it keeps from, and by the stake that puts a
 * draft forward. Absent, the row's own act gave it.
 */
export const PLACE_FROM = "_place_from";

/** The id of the act that gave a row's place, off its `data`: what the settlement orders a set-down against (hold-through.mjs). */
export function placeActOf(data) {
  const from = data?.[PLACE_FROM];
  return from && "act" in from ? from.act ?? null : data?._act_id ?? null;
}

/** The latest hold row per thing (the record's own order is the replay order: last wins). */
export function latestRows(attachments = []) {
  const last = new Map();
  for (const r of attachments ?? []) if (r?.target != null) last.set(String(r.target), r);
  return last;
}

/**
 * Where a store row's mark stands, or stood: its geometry's centre, else the
 * place it last stood before it was taken. Every reader that composes an act's
 * anchor through the store asks this (conversations, the earpiece), so an act
 * anchored on a thing that is now in someone's hands still has a place. PURE.
 */
export function placedCentreOfRow(row) {
  const g = typeof row?.geometry === "string" ? JSON.parse(row.geometry) : row?.geometry;
  const d = typeof row?.data === "string" ? JSON.parse(row.data) : row?.data;
  return pointOf(g?.at) ?? pointOf(d?.[PLACED]?.at);
}

/**
 * THE ONE ANSWER for one thing. `view` is `{ last, from, through, places, placed }`
 * (the fields of `viewOf` below that it reads); `mark` is the canon record.
 * Returns
 *   `{ held_by }`                         in someone's hands (or a holder thing)
 *   `{ at, extent?, source: "set-down" }` set down and not yet printed: past the
 *                                         last printout, or from before the first
 *                                         (that one, and any answer from a view
 *                                         with either cutoff missing, also
 *                                         carries `before_printout: true`);
 *                                         `extent` is left off when neither
 *                                         canon nor the view has one
 *   `null`                                canon's own answer stands: no view, no
 *                                         row, a row that is neither a holding
 *                                         nor a drop, a drop already printed
 *                                         (and canon names no holder), or a drop
 *                                         whose place the view does not have
 */
export function placeOf(id, view, mark = null) {
  if (!view) return null;
  const key = String(id);
  const row = view.last.get(key);
  if (row?.policy === "cascade" && row.entity != null) return { [HELD_BY]: String(row.entity) };
  if (row?.policy !== "detach") return null;
  const act = actIdOf(row);
  const legacy = view.through == null || view.from == null || act <= view.from;
  // printed: canon has it where it was set down. Unless canon still names a holder: then the
  // settlement could not print the drop (its notes say why), and the record's place stands
  if (!legacy && act <= view.through && !heldBy(mark)) return null;
  // let go, not set down (POS-1805): the act names no place, and while canon still prints it held it stands where its maker's word last put it
  const at = pointOf(view.places?.get?.(key)) ?? (heldBy(mark) ? pointOf(view.placed?.get?.(key)?.at) : null);
  if (!at) return null;
  const extent = mark?.extent ?? view.placed?.get?.(key)?.extent ?? null;
  return { at, ...(extent ? { extent } : {}), source: "set-down", ...(legacy ? { before_printout: true } : {}) };
}

/**
 * WHERE A THING NOW IN HANDS LAST STOOD, for its maker's amend (postmark#5732): `{ at, extent, points? }`, or null
 * when it is in nobody's hands, or no last place is on record. `settled` is the store's standing row as
 * world2-guards.mjs § amendmentBeforeRecord reads it: its own geometry while the take is not printed yet, else the
 * place the settlement kept (§ PLACED). A held thing has no place to be asked for (POS-688), and its words stay its
 * maker's; the settlement prints it unplaced again whatever the amend is filed with (hold-through.mjs). PURE.
 */
export function lastPlaceOfHeld(id, view, settled) {
  if (placeOf(id, view, settled)?.[HELD_BY] == null) return null;
  const last = pointOf(settled?.at) ? settled : settled?.[PLACED];
  const at = pointOf(last?.at);
  if (!at || !last.extent) return null;
  return { at, extent: last.extent, ...(Array.isArray(last.points) ? { points: last.points } : {}) };
}

const cutoff = (n) => (n != null && Number.isFinite(Number(n)) ? Number(n) : null);
/**
 * The view `placeOf` reads: the kept hold record, the first and the last
 * clearing cutoffs (`from`, `through`), and the store's last places.
 */
export const viewOf = ({ record, from = null, through = null, placed = new Map() } = {}) =>
  record ? { last: latestRows(record.attachments), from: cutoff(from), through: cutoff(through), places: record.places ?? new Map(), drops: record.drops ?? new Map(), placed,
    made: record.made ?? new Map() } : null;

/** One mark as the one answer places it: held → no place and `held_by`; set down → there; else as it is. PURE. */
export function placedMark(m, view) {
  if (!m?.id || !view) return m;
  const p = placeOf(m.id, view, m);
  if (p?.[HELD_BY] != null) {
    if (heldBy(m) === p[HELD_BY] && m.at === undefined) return m;
    const { at, extent, points, ...rest } = m;
    return { ...rest, [HELD_BY]: p[HELD_BY] };
  }
  if (p?.source === "set-down") {
    const { [HELD_BY]: _held, points, ...rest } = m;
    return { ...rest, at: p.at, ...(p.extent ? { extent: p.extent } : {}) };
  }
  return m;
}

/**
 * THE ONE WORLD, PLACED BY THE HOLD RECORD. Returns `w` itself when nothing
 * moves (most reads: a world with no hand-off since the last printout), so a
 * caller comparing identity, or caching on it, pays nothing.
 */
export function unplaceHeld(w, view) {
  if (!w?.marks || !view) return w;
  let changed = false;
  const marks = w.marks.map((m) => { const n = placedMark(m, view); if (n !== m) changed = true; return n; });
  const made = heldMadeMarks(view, marks);
  if (made.length) { marks.push(...made); changed = true; }
  return changed ? { ...w, marks } : w;
}

/**
 * THE THINGS MADE IN HAND, laid into the one world (POS-766/d, "Store, overlaid"):
 * each mark a named make carried (`view.made`, named-making.mjs § foldMade) that
 * is held now, as a held thing reads (`held_by`, no place). Not held (eaten),
 * or already in canon, it adds nothing: the overlay never prints a place for one.
 */
export function heldMadeMarks(view, marks = []) {
  if (!view?.made?.size) return [];
  const have = new Set((marks ?? []).map((m) => m?.id));
  const out = [];
  for (const [id, m] of view.made) {
    if (have.has(id)) continue;
    const row = view.last.get(id);
    // POS-1155: a made thing's declared size stays in the MADE record (what a set-down reads); a held read carries no footprint at
    // all, exactly as a published thing in hands drops its extent (placedMark above), so no reader sees a size with no place
    const { extent: _declared, ...held } = m;
    // household is the maker's handle, as on every mark on the ground: the record's is the key's, and can be an account's name
    if (row?.policy === "cascade" && row.entity != null) out.push({ ...held, household: m.by, [HELD_BY]: String(row.entity) });
  }
  return out;
}

/**
 * HAS A HELD THING LEFT THE WORLD (town #5753, POS-1805)? ONE QUESTION, in every state and for every holder: WAS THIS HOLD
 * ALREADY ON IT WHEN THE WORLD LAST HAD IT (`kept`, § keptHolds)? If it was, and the World doesn't have it now, its holder has
 * the thing that left, a stranger, a housemate or its maker alike, until they let it go or the World has it again. Its
 * maker's new version waiting on the docket, held for review, or locked by a clearing and not printed, changes nothing:
 * the store's row moves at the clearing, and the World only at the settlement. PURE. True only when
 *   · the World has no mark by this id (`standing`), and
 *   · it was not made in hand (`made`: such a thing is in no settlement until it is set down), and
 *   · this hold was on it when it left, or its holder is not of its maker's household (`sameHouse`), the one house that may
 *     hold what the World never had, or has not had since: their own draft or claim (world-hold.mjs § refuseOutOfReach,
 *     clause 4). For everybody else, only what was published ever changed hands.
 */
export const leftTheWorld = (id, holder, { standing, made, kept = null, sameHouse }) =>
  String(id).includes("/") && !standing.has(String(id)) && !made.has(String(id))
    && (kept?.has(String(id)) === true || !sameHouse(String(id).split("/")[0], String(holder)));

/** Of the things the World has had (§ LAST_WORLD_SQL's rows), the ones whose hold now was on them when it last did. PURE. `last` is § latestRows. */
export const keptHolds = (rows, last) => new Set(rows.filter((r) => {
  const since = Date.parse(last.get(String(r.slug))?.born_at);
  return r.left_at == null || !(since > new Date(r.left_at).getTime());
}).map((r) => String(r.slug)));

/**
 * THE LAST WORLD THAT HAD EACH OF THESE (`$1`): `{ slug, body, names, retired_cause, left_at }`, one row for each the World ever
 * had. The World is the published settlements, and it has a thing FROM THE SETTLEMENT THAT PRINTS IT (its seal lists it, 054, and
 * doesn't hold it back, 095 `held`) TO THE FIRST AFTER THAT WHOSE SEAL NO LONGER LISTS IT. One that holds a new version back does
 * neither: what stood there stays (settlement-printout.mjs § printedDelta). So the words and the names are the last that were
 * printed, whatever has been locked since, and `left_at` is when the settlement that took it down was published: null while none
 * has been. The walk back starts at the window the store let it go in, or locked it again in: no later World can have had it.
 *
 * WHAT IT COSTS (measured on Postgres 16, 20,000 versions and 800,000 list rows): the versions are read only for what was locked over and never
 * printed, in one pass for all of them, and the seals asked are those made since the lock. Everything else is found by key.
 *
 * WHAT LEFT BY THE FIRST SEAL (POS-357) no seal lists. Its row is what the store has, while it is retired as it was then. Once its maker's new
 * version is locked over it, the row the lock kept is (world-snapshot-seal.mjs § KEEP_UNSEALED_SQL: the one version of it on no list), and
 * the window it left in is on the clearing's receipt (clearing-job.mjs § revived). A mark none of this finds was never in the World.
 */
export const LAST_WORLD_SQL = `WITH asked AS MATERIALIZED (
  SELECT i.slug, m.id, m.status, m.retired_window, m.retired_cause, m.body, m.data, had.number, had.marks_digest, had.row
    FROM unnest($1::text[]) AS i(slug)
    LEFT JOIN marks m ON m.slug = i.slug
    LEFT JOIN LATERAL (
      SELECT s.number, ws.marks_digest, v.row FROM settlements s JOIN world_snapshots ws ON ws.window_id = s.window_id
        JOIN world_snapshot_marks sm ON sm.marks_digest = ws.marks_digest AND sm.slug = i.slug JOIN mark_versions v ON v.digest = sm.digest
       WHERE s.window_id <= coalesce(m.retired_window, m.locked_window) AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ws.held) h WHERE h->>'slug' = i.slug)
       ORDER BY s.number DESC LIMIT 1) had ON true),
unsealed AS MATERIALIZED ( -- those no seal has, and their naming marks: is each row still as it left? If not: the window it left in, and the one that locked over it
  SELECT x.*, CASE WHEN x.as_it_left THEN x.retired_window ELSE o.left_in END AS left_in, o.locked_over
    FROM (SELECT y.*, f.first_seal, y.status = 'retired' AND y.retired_window <= f.first_seal AS as_it_left
            FROM (SELECT slug AS thing, slug, status, retired_window, body, data FROM asked WHERE number IS NULL AND id IS NOT NULL
                  UNION ALL SELECT q.slug, n.slug, n.status, n.retired_window, n.body, n.data FROM asked q JOIN marks n ON n.parent = q.id AND n.kind = 'naming' WHERE q.number IS NULL) y,
                 (SELECT coalesce(min(window_id), 2147483647) AS first_seal FROM world_snapshots) f) x
    LEFT JOIN LATERAL (
      SELECT (e->>'retired_window')::int AS left_in, r.id AS locked_over FROM claims c JOIN windows r ON r.id = c.window_id, jsonb_array_elements(r.receipts->'revived') e
       WHERE x.as_it_left IS NOT TRUE AND c.slug = x.slug AND c.status = 'locked' AND e->>'slug' = x.slug AND (e->>'retired_window')::int <= x.first_seal
       ORDER BY 1 DESC, 2 LIMIT 1) o ON true),
over AS MATERIALIZED (SELECT DISTINCT slug, locked_over FROM unsealed WHERE locked_over IS NOT NULL),
named AS MATERIALIZED ( -- every version of those. The pass hangs on the one row of names (LATERAL, OFFSET 0), so it is one however many they are, none when there
  -- are none, and never handed to parallel workers, whose start alone cost more than the whole read
  SELECT v.* FROM (SELECT array_agg(slug) AS slugs, array_agg(substr(to_jsonb(slug)::text, 2, length(to_jsonb(slug)::text) - 2)) AS spelled FROM over HAVING count(*) > 0) n CROSS JOIN LATERAL (
      -- Is this version one of them? Its own name is cut out of its text where that is certain, and the row is parsed everywhere else, since parsing
      -- them all is most of the cost. The text is jsonb's: a row's own keys come in one order, slug then owner, and a quote inside any string has a
      -- backslash before it, so the mark it is cut at is only ever a real owner after a real text. Not twice, in a row with an owner, it is the row's
      -- own, and its name stands before it, as the text spells it (spelled). What the cut finds is parsed before it is believed.
      SELECT m.row::jsonb->>'slug' AS slug, m.digest, m.row FROM mark_versions m
       WHERE CASE WHEN split_part(m.row, '", "owner": "', 3) = '' AND strpos(m.row, '"owner": null') = 0
                  THEN split_part(split_part(m.row, '", "owner": "', 1), '"slug": "', -1) = ANY (n.spelled) AND m.row::jsonb->>'slug' = ANY (n.slugs)
                  ELSE m.row::jsonb->>'slug' = ANY (n.slugs) END OFFSET 0) v),
kept AS MATERIALIZED ( -- the row each lock kept: the one on no list. Only a seal made since that lock, or a decision saved since, can list the others
  SELECT DISTINCT ON (o.slug) o.slug, v.row::jsonb AS row FROM over o JOIN named v ON v.slug = o.slug
   WHERE NOT EXISTS (SELECT 1 FROM world_snapshots t JOIN world_snapshot_marks l ON l.marks_digest = t.marks_digest AND l.slug = o.slug WHERE t.window_id >= o.locked_over AND l.digest = v.digest)
     AND NOT EXISTS (SELECT 1 FROM settlement_decisions t JOIN world_snapshot_marks l ON l.marks_digest = t.header->>'marks_digest' AND l.slug = o.slug WHERE t.window_id >= o.locked_over AND l.digest = v.digest))
SELECT a.slug, a.retired_cause, next.at AS left_at,
    CASE WHEN a.number IS NOT NULL THEN a.row::jsonb->>'body' WHEN u.as_it_left THEN u.body ELSE k.row->>'body' END AS body,
    CASE WHEN a.number IS NULL
      THEN (SELECT array_agg(DISTINCT CASE WHEN n.as_it_left THEN n.data->>'value' ELSE nk.row->'data'->>'value' END)
              FROM unsealed n LEFT JOIN kept nk ON nk.slug = n.slug WHERE n.thing = a.slug AND n.slug <> a.slug AND n.left_in = u.left_in)
      ELSE (SELECT array_agg(DISTINCT nv.row::jsonb->'data'->>'value') FROM marks n
              JOIN world_snapshot_marks ns ON ns.marks_digest = a.marks_digest AND ns.slug = n.slug JOIN mark_versions nv ON nv.digest = ns.digest
             WHERE n.kind = 'naming' AND n.parent = a.id) END AS names
  FROM asked a
  LEFT JOIN unsealed u ON u.thing = a.slug AND u.slug = a.slug
  LEFT JOIN kept k ON k.slug = a.slug
  LEFT JOIN LATERAL (
    SELECT coalesce(s.blessed_at, s.published_at) AS at FROM settlements s LEFT JOIN world_snapshots ws ON ws.window_id = s.window_id
     WHERE CASE WHEN a.number IS NULL THEN s.window_id >= u.left_in
       ELSE s.number > a.number AND ws.id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM world_snapshot_marks sm WHERE sm.marks_digest = ws.marks_digest AND sm.slug = a.slug) END
     ORDER BY s.number LIMIT 1) next ON true
 WHERE a.number IS NOT NULL OR u.left_in IS NOT NULL`;

/**
 * Is this mark a thing (its class, or a class it extends, is `thing`)? `classOf`
 * reads a mark's class in either form (world-grants.mjs § markClassOf) and
 * `extendsOf` a class's parent (world-classes.mjs § classExtendsOf); both are
 * handed in so this stays pure. A thing is never an act's anchor (POS-688, W4):
 * it can be picked up, and a held thing has no place to compose an act against.
 */
export function isThingMark(m, { classOf, extendsOf }) {
  let c = m ? classOf(m) : null;
  for (let hops = 0; c != null && hops < 32; hops += 1) {
    if (String(c) === "thing") return true;
    c = extendsOf(String(c));
  }
  return false;
}

/**
 * The ground of a containment chain: every link that is not a thing (W4). A link
 * is known by its FULL record (`byId`), never by the link itself: the engine's
 * chain hands back slim links (`{ id, by, tier, body, extentM }`, world-verbs §
 * containmentChain) with no kind and no class, so asked of the link a thing never
 * reads as one. Found on the playground (2026-10-19): drops anchored on a tin box.
 */
export function groundChain(chain = [], byId = new Map(), opts) {
  return (chain ?? []).filter((link) => !isThingMark(byId.get(link?.id) ?? link, opts));
}

/**
 * The engine's close look at a mark, with its holder named (POS-688): the engine
 * reads the record's own fields and knows no hold, so the office adds the one
 * word the placed world says. The look gives no place for a held thing already
 * (the placed world has none), so this is the whole of what a resident reads:
 * the same mark, and whose hands it is in. PURE.
 */
export function withHolder(look, w, id) {
  if (!look || look.error) return look;
  const holder = heldBy((w?.marks ?? []).find((m) => m.id === String(id)));
  return holder ? { ...look, [HELD_BY]: holder } : look;
}
