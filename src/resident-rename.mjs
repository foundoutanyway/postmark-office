// resident-rename.mjs — ONE RESIDENT, TWO NAMES, ONE PERSON (POS-1908).
//
// A resident asked by letter on 25 December 2026 to be renamed ("Could you
// please rename the-flyleaf to sojourner? … we'd like to leave the name to
// Flyleaf"), and Jetto's go on POS-1894 set the shape: "Build for what that
// read finds, and refuse the rest." "A dry run comes first, every time. It
// prints what would change, and the real run accepts only that same plan."
//
// The operator's act is tools/rename-resident.mjs; the store's transaction is
// src/registry-store.mjs § renameResidentInStore. THIS FILE is what both of
// them, and every reader, share:
//
//   · THE LENS. A rename does not rewrite history. Acts, room lines, letters,
//     snapshots and sealed stamp lines keep the name they were made under, for
//     life. What the rename writes is the store's existing relationship: the
//     old pin stays, `retired` and `renamed_to` the new handle (019's columns,
//     the town's `tools/rename-handle.mjs` rule: "a handle is not a name. It is
//     a key into history"). The lens reads that relationship and answers, for
//     any handle, the resident it names NOW, and, for a resident, every name it
//     has held. A reader that folds current state (where someone stands, what
//     contains them, who spoke in a circle, whose mail this is) asks the lens at
//     its seam, and both spellings lead to one resident. Authored fields are
//     never canonicalised in place: the lens maps a copy at the read.
//
//     It is the rename relationship ONLY: never the household or the account.
//     A shared account carries several residents (the live case: nine pins on
//     one account), and those are nine people, not one.
//
//   · THE DATED-PAY CHECK. Some sealed lines are lawful only while their payee
//     is a live resident on the day the line was PAID (the town's
//     `liveResidentRefusal`: a pin retired on or before a line's date makes that
//     line unlawful). Retiring the old name on the day such a line was paid
//     would turn the sealed ledger red, so the plan refuses it, and names the
//     first day that is lawful.
//
//   · THE PLAN'S ID. The dry run prints a plan and its id; the real run
//     re-derives the plan from the record as it stands and proceeds only when
//     the id is the same. Any change to what the plan read (a new say, a new
//     letter, the day rolling over) is a different plan, and the run refuses
//     before it writes.
//
// No store import here: the readers that ask the lens (circles, voices, the
// folds) stay pure. `residentLens` reaches the store's pins through the house
// cache (household-deriver.mjs § houseRows), loaded on first use.

import { createHash } from "node:crypto";

// ── THE LENS ────────────────────────────────────────────────────────────────

/**
 * The lens over a pins object (`{ <handle>: { login, id, retired, renamed_to, … } }`,
 * the shape `pinsFromRows` and tools/github-ids.json share). Pure.
 *
 *   current(h)     the handle `h` names now: `h` itself unless its pin was renamed
 *                  away, followed to the end of the chain (a chain that loops
 *                  stops where it would repeat, and answers the last new name)
 *   spellingsOf(h) every handle that names the same resident as `h`, the current
 *                  one first, then the old ones in sorted order
 *   same(a, b)     do `a` and `b` name one resident?
 *   renamed(h)     was `h` renamed away?
 *   olds()         every handle that was renamed away
 *   size           how many renames the lens knows (0: it changes nothing)
 */
export function renameLensOf(pins) {
  const next = new Map();
  for (const [handle, pin] of Object.entries(pins ?? {})) {
    const to = pin && typeof pin === "object" ? pin.renamed_to : null;
    if (typeof to === "string" && to && to !== handle) next.set(handle, to);
  }
  const memo = new Map();
  const current = (h) => {
    if (typeof h !== "string" || !next.has(h)) return h;
    if (memo.has(h)) return memo.get(h);
    let x = h;
    const seen = new Set();
    while (next.has(x) && !seen.has(x)) { seen.add(x); x = next.get(x); }
    memo.set(h, x);
    return x;
  };
  const olds = new Map();   // current -> [old handles], sorted
  for (const h of next.keys()) {
    const c = current(h);
    if (!olds.has(c)) olds.set(c, []);
    olds.get(c).push(h);
  }
  for (const list of olds.values()) list.sort();
  return Object.freeze({
    size: next.size,
    current,
    spellingsOf: (h) => { const c = current(h); return [c, ...(olds.get(c) ?? [])]; },
    same: (a, b) => a === b || (typeof a === "string" && typeof b === "string" && current(a) === current(b)),
    renamed: (h) => next.has(h),
    olds: () => [...next.keys()],
  });
}

/** The lens that knows no rename: every reader's answer before this file. */
export const IDENTITY_LENS = renameLensOf({});

// The lens this process last read. Sync readers (circles, voices, the folds a
// door hands records to) take it from here; the async doors in front of them
// refresh it first (`residentLens`). It ages with the house cache it is drawn
// from (HOUSE_CACHE_TTL_MS), and `__clearHouseCache` clears both.
let lastLens = IDENTITY_LENS;
let lastPins = null;

/** The lens as this process last read it: IDENTITY_LENS until a door has asked the store. */
export const lensNow = () => lastLens;

/** For the suites: forget the lens this process holds. */
export function __forgetLens() { lastLens = IDENTITY_LENS; lastPins = null; }

/** Adopt a pins object as this process's lens (a reader that already holds the pins; the suites). Answers the lens. */
export function adoptLensFrom(pins) {
  if (pins !== lastPins) { lastPins = pins; lastLens = renameLensOf(pins); }
  return lastLens;
}

/**
 * The lens, from the store's pins through the house cache. A store that cannot
 * be asked keeps the lens already held (IDENTITY_LENS on a fresh process): an
 * unreadable record never invents an identity, and never takes one away that a
 * read a moment ago found.
 */
export async function residentLens(env = process.env) {
  try {
    const { houseRows } = await import("./household-deriver.mjs");
    const rows = await houseRows(env);
    return rows?.pins ? adoptLensFrom(rows.pins) : lastLens;
  } catch { return lastLens; }
}

/** The lens as THIS queryable holds the pins (a reader already holding a client or pool); IDENTITY_LENS when it holds no registry. */
export async function residentLensVia(q) {
  try {
    const { houseRowsVia } = await import("./household-deriver.mjs");
    return renameLensOf((await houseRowsVia(q))?.pins);
  } catch { return IDENTITY_LENS; }
}

/**
 * `records` with `field` (default `handle`) read through the lens: a COPY of
 * each record whose handle was renamed away, naming the resident it names now.
 * The same array when the lens knows no rename or touches none of them, so a
 * fold over a town without renames pays one pass and allocates nothing.
 */
export function actorsThrough(records, lens = lensNow(), field = "handle") {
  if (!lens?.size || !Array.isArray(records)) return records;
  if (!records.some((r) => r && lens.renamed(r[field]))) return records;
  return records.map((r) => (r && lens.renamed(r[field]) ? { ...r, [field]: lens.current(r[field]) } : r));
}

/** A Map keyed by handle, folded through the lens: an old name's entry joins its resident's (`merge(kept, moved)` decides a collision). */
export function keysThrough(map, lens = lensNow(), merge = (kept) => kept) {
  if (!lens?.size || !(map instanceof Map)) return map;
  let touched = false;
  for (const k of map.keys()) if (lens.renamed(k)) { touched = true; break; }
  if (!touched) return map;
  const out = new Map();
  for (const [k, v] of map) {
    const c = lens.current(k);
    out.set(c, out.has(c) ? merge(out.get(c), v) : v);
  }
  return out;
}

/** One participant list read through the lens: each resident once, named as now, in the order they first appear. */
export function participantsThrough(list, lens = lensNow()) {
  if (!lens?.size || !Array.isArray(list) || !list.some((h) => lens.renamed(h))) return list;
  const out = [];
  for (const h of list) { const c = lens.current(h); if (!out.includes(c)) out.push(c); }
  return out;
}

/**
 * A read's body with every `participants` list in it read through the lens (a room header, a thread, a page of them): a COPY where one
 * changed, the same value otherwise. A room's stored `participants` is its frozen record and is never rewritten; this is its reading.
 */
export function bodyParticipantsThrough(value, lens = lensNow(), depth = 0) {
  if (!lens?.size || value == null || typeof value !== "object" || depth > 8) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((v) => { const w = bodyParticipantsThrough(v, lens, depth + 1); if (w !== v) changed = true; return w; });
    return changed ? out : value;
  }
  let out = null;
  for (const [k, v] of Object.entries(value)) {
    const w = k === "participants" ? participantsThrough(v, lens) : bodyParticipantsThrough(v, lens, depth + 1);
    if (w !== v) (out ??= { ...value })[k] = w;
  }
  return out ?? value;
}

// ── THE DATED-PAY CHECK ─────────────────────────────────────────────────────
//
// The town judges these sealed lines by the registry as it stood on the line's
// own date (`liveResidentRefusal(handle, date)`: a pin `retired` on or before
// `date` refuses), so a line PAID on day D to the old name is lawful only while
// the old pin's `retired` is after D. The kinds:
//
//   first-idea  `- D · MINT → h · 5 · for: first-idea:… · by: the-town`
//   quest-pay   `- D · MINT → h · n · for: quest:<quest>/<key> · by: the-town`
//               (both live, read with the pinned town classifier the caller hands in)
//   greet       `- D · MINT → h · 1 · for: greet:<key>/<greeting-day>/say-<id> · by: the-town`
//               The Quay greeting (CORE-343/344), NOT LIVE: the office's pin does
//               not know the grammar, so it is read here, from the accepted town
//               rule (Town 0f55b885, tools/stamp-mint.mjs § judgeGreetLine and
//               liveResidentRefusal), and nothing here launches or pays it. Its
//               line names TWO days: the greeting's day inside the reason, and the
//               day it was paid in front. The town judges retirement against the
//               PAID day (Jetto, POS-1908, 2026-12-27: "a resident paid that way
//               can't be renamed on that same day"), so a greeting of the 24th paid
//               on the 26th refuses a retirement on the 26th, and the 27th is lawful.

export const GREET_LINE_RE = /^- (\d{4}-\d{2}-\d{2}) · MINT → (\S+) · ([1-9]\d*) · for: greet:([^\s/]+)\/(\d{4}-\d{2}-\d{2})\/say-([1-9]\d*) · by: the-town$/;

/** The kinds the dated-pay check reads. */
export const DATED_PAY_KINDS = Object.freeze(["first-idea", "quest-pay", "greet"]);

/** A signed ledger line's canonical part (the line without its ` · sig: …`), as the town's parser splits it. */
export const canonicalOf = (line) => String(line ?? "").replace(/ · sig: \S+\s*$/, "").trimEnd();

/** The day after a town day (`YYYY-MM-DD`), on the calendar. */
export function dayAfter(day) {
  const t = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(t)) return null;
  return new Date(t + 86_400_000).toISOString().slice(0, 10);
}

/**
 * The sealed lines that pay `handle` on a day a retirement on `date` would make
 * unlawful: `{ lines: [{ kind, date, day?, line }], earliest }`, where `earliest`
 * is the first lawful retirement day (null when no dated-pay line names the
 * handle at all). `classify(canonical)` is the pinned town classifier; a greet
 * line is read by GREET_LINE_RE whatever it answers. Pure.
 */
export function datedPayLines(ledgerText, handle, date, { classify = () => ({ kind: "unknown" }) } = {}) {
  const hits = [];
  let latest = null;
  const lines = String(ledgerText ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("- ")) continue;
    const canonical = canonicalOf(lines[i]);
    let paid = null;
    const g = GREET_LINE_RE.exec(canonical);
    if (g) {
      if (g[2] === handle) paid = { kind: "greet", date: g[1], day: g[5] };
    } else {
      let cls;
      try { cls = classify(canonical); } catch { cls = null; }
      if (cls && (cls.kind === "first-idea" || cls.kind === "quest-pay") && cls.handle === handle) paid = { kind: cls.kind, date: cls.date };
    }
    if (!paid) continue;
    if (!latest || paid.date > latest) latest = paid.date;
    if (String(paid.date) >= String(date)) hits.push({ ...paid, line: i + 1 });
  }
  return { lines: hits, earliest: latest ? dayAfter(latest) : null };
}

// ── THE PLAN'S ID ───────────────────────────────────────────────────────────

/** JSON with every object's keys sorted, so one plan has one spelling. */
export function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** A plan's id: sha256 over its canonical JSON, without the id itself. */
export function planIdOf(plan) {
  const { id: _id, ...body } = plan ?? {};
  return createHash("sha256").update(canonicalJson(body)).digest("hex");
}
