#!/usr/bin/env node
// marks-fold.mjs — canon is a fold over the marks register + the stake lines.
// Pure function: (WORLD/marks/**, WORLD/skeleton.json, stakes, prevState?) -> world-state.
// Anyone with a clone can recompute the world. See MARKS.md (the law this implements).
//
// Usage:
//   node tools/marks-fold.mjs                      # fold the repo, write WORLD/world-state.json + WORLD/INDEX.md
//   node tools/marks-fold.mjs --stakes f.json      # override stakes source (sims/tests)
//   node tools/marks-fold.mjs --allow-stampless    # write a zero-escrow world on purpose, saying what it drops
//   node tools/marks-fold.mjs --marks-dir d --prev prev.json --tick N --no-write --json
//
// Stakes source: a JSON file of open positions —
// [{ holder, mark, n, weight, tick }], negative n = withdrawal — passed with
// `--stakes`. `n` is raw escrow; `weight` is its town-derived read-side
// contribution (Σ escrow + k·unique-households across a mark). There is NO default
// source and no money or household-identity parser in this repo (write-release
// P3): the stamp ledger and identity pins live in the TOWN repo, which owns their
// grammar and derives this file for us —
//   (town clone)  node tools/world-stake.mjs --escrow --json > stakes.json
// so exactly one parser reads the money lines across the two repos. Without the
// file the world folds with zero escrow, which is honest for a world that holds
// none — and a silent deletion for one that does, so the WRITE refuses rather
// than the fold (see § the stamp gate).
// (The header used to document a `stake:mark:<id>` grammar the mint could never
// produce — a read-side orphan, flagged 2026-07-23, closed by this pass.)

import { readFileSync, writeFileSync, readdirSync, lstatSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { markStanding } from "./mark-standing.mjs";   // the ONE standing rule (see § what the rank is READ FROM)
import { instanceClassOf, isPredicate, kindIndexOf, isSitedIn, isGroundIn, isSparkIn, HELD_BY, OWNED_BY, ownedBy } from "./mark-kind.mjs"; // what a record is and how it stands, in either form (LOGOS v2 part 2, W2)

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const has = (name) => args.includes(name);
const MARKS_DIR = opt("--marks-dir", join(ROOT, "WORLD/marks"));
const TERRAIN_PATH = opt("--terrain", join(ROOT, "WORLD/skeleton.json"));
const STAKES_PATH = opt("--stakes", null);
const PREV_PATH = opt("--prev", null);
const TICK = Number(opt("--tick", 0));
const DIALS = {
  determine_pct: 0.50, release_pct: 0.40,      // hysteresis band (MARKS.md)
  parcel_w: 25, parcel_h: 25,
  ...(opt("--dials", null) ? JSON.parse(readFileSync(opt("--dials"), "utf8")) : {}),
};
// `overlap_site_frac: 0.30` used to live here — the fraction of the smaller mark
// two claims had to share to land in one "site slot". It was never ruled, and the
// clustering it drove CHAINED, so one slot could swallow a whole nesting tree and
// score a peak against its own porch. Deleted, not layered over: the contest is
// now geometric and intersection-only (tools/determination.mjs, ECONOMY.md §9.2).

// A mark's date is day-precision (YYYY-MM-DD) OR a full ISO 8601 datetime — the
// world-write path server-stamps a mark to the second at accept, while the seeded
// marks stay day-precise. Shared by the lint (format check) and the office (write
// stamp), so both agree on what a valid mark date is.
export const MARK_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;
export const isValidMarkDate = (s) => MARK_DATE_RE.test(String(s ?? ""));

// ---------- a quoted text, read whole (WLD-281; decided by Platform, Jetto with Bevel, 2026-12-18) ----------
// A text one bare line cannot carry is written as one JSON string, and read
// back whole:
//   recounting: "First paragraph.\n\nSecond, see https://example.org/x#y"
// It is decoded ONLY when its decoded text needs it, which is either:
//   1. it holds a line break (CR, LF, or U+2028/U+2029, which the bare line
//      matcher below does not read across), a `#` or spaces at an edge; or
//   2. it would itself be decoded if written bare: it is, whole, a quoted
//      JSON string this rule decodes. So the six characters "a\nb" (quotes and
//      a real backslash) are written wrapped once more, "\"a\\nb\"", and read
//      back exactly.
// Every other value reads exactly as it always did, a quoted one with its
// quotes and escapes kept (the town already holds whole JSON strings that read
// that way, in `derived_from:` lines). So two values that look alike in a file
// can read differently, by what is inside the quotes: that is the cost of
// adding no marker. The writer's side chooses a TEXT's encoding in one line:
// write JSON.stringify(text) when needsQuoting(text), else the text bare. That
// is all it promises: a bare text still meets the rules below (a number-shaped
// text reads as a number, a `{`/`[`-led one as a structure), and the writer's
// own refusals for those, and for numbers, booleans and structures, still
// apply. It is not a codec for every value. A `#` after the closing quote is
// the grammar's comment, as anywhere else. Returns undefined when the value is
// not such a text, and the line reads by the rules below.
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
export const needsQuoting = (s) => /[\r\n#]/.test(s) || s.includes(LS) || s.includes(PS) || s !== s.trim() || quotedText(s) !== undefined;
function quotedText(valRaw) {
  const v = valRaw.trim();
  if (!v.startsWith('"')) return undefined;
  let end = -1;
  for (let i = 1; i < v.length; i++) {
    if (v[i] === "\\") { i++; continue; }
    if (v[i] === '"') { end = i + 1; break; }
  }
  if (end < 0 || !/^\s*(#.*)?$/.test(v.slice(end))) return undefined; // unclosed, or text after it: not one string
  let s;
  try { s = JSON.parse(v.slice(0, end)); } catch { return undefined; } // not a valid JSON string (a bad escape)
  return needsQuoting(s) ? s : undefined; // clause 2 recurses on a shorter text, so it ends
}

// ---------- tiny frontmatter parser (records are simple; keep it dependency-free) ----------
export function parseRecord(text, file) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: no frontmatter block`);
  const fm = {}; const body = m[2].trim();
  for (const raw of m[1].split(/\r?\n/)) {
    const quoted = raw.match(/^([A-Za-z_][\w-]*):\s*(".*)$/s); // `s`: U+2028/U+2029 are text inside a JSON string
    const text = quoted ? quotedText(quoted[2]) : undefined;
    if (text !== undefined) { fm[quoted[1]] = text; continue; } // a quoted text, whole and as written: never trimmed or made a number
    const line = raw.replace(/#.*$/, "").trimEnd();
    if (!line.trim()) continue;
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const [, key, valRaw] = kv; let val = valRaw.trim();
    if (val.startsWith("{")) { // inline object {x: 1, y: 2} — or a JSON record
      // Strict JSON first (quoted keys, nested arrays/objects): the shape a
      // structured field like `timetable:` needs. The bare {x: 1, y: 2} spelling
      // every at/extent uses is NOT valid JSON, so it falls through to the
      // number-pair scan below exactly as before — this branch is additive.
      let json = null;
      try { json = JSON.parse(val); } catch { /* not JSON — the bare spelling */ }
      if (json !== null && typeof json === "object") val = json;
      else {
        const obj = {};
        for (const pair of val.replace(/[{}]/g, "").split(",")) {
          const p = pair.match(/([\w]+)\s*:\s*(-?[\d.]+)/);
          if (p) obj[p[1]] = Number(p[2]);
        }
        val = obj;
      }
    } else if (val.startsWith("[")) { // a points ring, JSON-ish: [[x,y],…] or [{x,y},…]
      try { val = JSON.parse(val); } catch { /* leave as string; a non-array points ring is simply not honored */ }
    } else if (/^-?\d+(\.\d+)?$/.test(val)) val = Number(val);
    else if (key === "points" && /^-?[\d.]+\s*,\s*-?[\d.]+(\s+-?[\d.]+\s*,\s*-?[\d.]+)+/.test(val)) {
      // SVG points-attribute style ("x1,y1 x2,y2 …") — the way SVGs define polygons
      const ring = val.trim().split(/\s+/).map((t) => t.split(",").map(Number));
      if (ring.length >= 3 && ring.every((a) => a.length === 2 && a.every(Number.isFinite))) val = ring;
    }
    fm[key] = val;
  }
  // The file it was read from rides along, unlisted (non-enumerable, so no
  // spread, key walk or JSON of the record ever sees it): a reader handed bare
  // records read file by file (the office's creature law at a sha) can still
  // tell which property node stands under which class by the path.
  return Object.defineProperty({ ...fm, body }, "_file", { value: file, enumerable: false });
}

// ---------- what parseRecord would silently lose (WLD-41, Darko 2026-10-13) ----------
// parseRecord never throws on a value it cannot read whole; it keeps what it can.
// Two spellings lose words that way, and both read back as if nothing happened:
//   - a `{…}` that is not strict JSON goes to the number scan, which keeps only
//     `word: number` pairs: `dials: { stolen: true, clue: "…" }` reads as {}.
//   - a `#` cuts the line as a comment, even inside a quoted value (unless
//     the value is a quoted text read whole, § a quoted text: then nothing is
//     lost, and this names nothing).
// This names each one from the raw text, for the lint. It is a guard, not a
// grammar change: parseRecord reads exactly as it did, and every caller of it
// is untouched. The rule reads the raw file because the parsed record has
// already lost the words.
//
// A `{…}` value is whole when it is strict JSON or when every comma piece is
// one `word: number` the scan reads whole (so `{x: 1, y}` and `{x: 1.2.3}` are
// lossy too). A `#` counts only inside a quoted span; a bare `#` mid-value is
// the grammar's comment, unchanged. A quote opens a span only at the value's
// start or after a space or `{[,:`, so an apostrophe in prose is not a quote.
//
// A `[…]` value, one that starts with `[` and ends with `]`, is whole only when
// it is strict JSON (POS-619, Wright 2026-10-14 G6, tightened 00:4x).
// parseRecord keeps any other `[`-led value as the string it was, so a list
// written with a bare key or word reads as no list at all.
const PIECE_RE = /^(\w+)\s*:\s*(-?[\d.]+)$/;
function quotedHashAt(val) {
  let q = null;
  for (let i = 0; i < val.length; i++) {
    const c = val[i];
    if (q) {
      if (c === "\\") { i++; continue; }
      if (c === q) q = null;
      else if (c === "#") return i;
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s{[,:]/.test(val[i - 1]))) q = c;
    else if (c === "#") return -1; // a comment outside any quote: the grammar's
  }
  return -1;
}
export function lossyValues(text) {
  const m = String(text ?? "").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return [];
  const out = [];
  for (const raw of m[1].split(/\r?\n/)) {
    const kv = raw.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const [, key, valRaw] = kv;
    if (quotedText(valRaw) !== undefined) continue; // parseRecord reads it whole (WLD-281)
    const value = valRaw.trim();
    const hashAt = quotedHashAt(value);
    if (hashAt >= 0) { out.push({ key, value, why: "hash", kept: value.slice(0, hashAt).trimEnd() }); continue; }
    const val = valRaw.replace(/#.*$/, "").trim(); // what parseRecord reads
    if (val.startsWith("[")) {
      // Only a value that is a list in shape (`[` … `]`): `title: [draft] my
      // house` is a plain string, kept whole, and loses nothing (Wright 00:4x).
      if (val.endsWith("]")) try { JSON.parse(val); } catch { out.push({ key, value: val, why: "bracket" }); }
      continue;
    }
    if (!val.startsWith("{")) continue;
    let json = null;
    try { json = JSON.parse(val); } catch { /* not JSON: the scan reads it */ }
    if (json !== null && typeof json === "object") continue;
    const pieces = val.replace(/[{}]/g, "").split(",").map((p) => p.trim()).filter(Boolean);
    const lost = pieces.filter((p) => { const n = p.match(PIECE_RE); return !n || !Number.isFinite(Number(n[2])); });
    if (!lost.length) continue;
    const readsAs = {};
    for (const p of pieces) { const n = p.match(/([\w]+)\s*:\s*(-?[\d.]+)/); if (n) readsAs[n[1]] = Number(n[2]); }
    let strict = null; // the same value with its bare keys quoted, when that is JSON
    const quoted = val.replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":');
    try { if (typeof JSON.parse(quoted) === "object") strict = quoted; } catch { /* no suggestion */ }
    out.push({ key, value: val, why: "brace", dropped: lost.map((p) => p.split(":")[0].trim() || p), readsAs, strict });
  }
  return out;
}

// The words for each loss, one sentence and one owner (POS-619, Wright
// 2026-10-14 G4). mark-lint errs with them on a tree (the PR lane), and the
// office's two ingests hold or refuse with them, read from the same checkout.
export function lossyMessage(l) {
  if (l.why === "hash") return `${l.key}: a '#' inside a quoted value starts a comment, so the record keeps only what comes before it (${l.key}: ${l.kept}) — rephrase without '#'`;
  if (l.why === "bracket") return `${l.key}: ${l.value} is not strict JSON, so the record keeps it as the string ${l.value}, not a list — write it as strict JSON`;
  const pairs = Object.entries(l.readsAs);
  const readsAs = pairs.length ? `{ ${pairs.map(([k, n]) => `${k}: ${n}`).join(", ")} }` : "{}";
  return `${l.key}: ${l.value} is not strict JSON, so the record keeps only its number pairs and silently drops ${l.dropped.join(", ")} (it reads as ${readsAs}) — write it as strict JSON, every key quoted${l.strict ? `: ${l.key}: ${l.strict}` : ""}`;
}

// ---------- the frame (SCHEMA v3 § The frame, 2026-08-09) ----------
// A mark's `at:` is written in ITS OWN FRAME — as an offset from the centre of
// the mark it sits inside. The world root IS the frame and keeps world numbers;
// everything nested carries its parent's centre implicitly, so moving a
// container carries its contents with it. The directory tree already says what
// contains what; under v3 the coordinates say it too, and the two cannot drift.
//
// The frame is a property of the TREE, not of the tools: the world root declares
// it on its own record (`coords: relative`, written beside the extent it
// governs), so a clone, a sketchbook, or a temp fixture carries its own frame
// with it. A tree that declares nothing is v2 absolute and loads exactly as it
// always did — the composition below is skipped entirely and `at`/`points` keep
// the very objects the parser built.
//
// Composition happens HERE, once, at load. Everything downstream — the fold, the
// lint, the vessel, the walk engine, the verbs — reads `at` in world coordinates
// and cannot tell which frame the files were written in. That is the whole
// point: exactly one function knows, and it is this one.
// ---------- the tier binding (founder ruling, 2026-08-11 evening) ----------
// A PARENT BINDS A CHILD ONLY IF ITS TIER IS EQUAL OR HIGHER. That one sentence
// governs the frame, and it is the difference between a world where the town's
// own river can be dragged by whoever files a meadow around it and one where it
// cannot.
//
// A BOUND child (parent rank >= child rank) is framed by its parent: its `at:`
// is an offset from that parent's centre, and moving the parent carries it —
// the v3 frame, unchanged.
//
// An OUTRANKING child is framed by the WORLD. Nothing its parent does moves it.
// The directory still says what contains what — a constitution reach may well
// sit inside a resident's canopy, and the tree should say so — but containment
// is no longer authority: the paper says where it stands, not who may move it.
// When geometry drifts so the edge stops naming the tightest container, the
// machinery RE-POINTS the edge (mark-lint's REHOME, applied by the settlement
// sweep). Re-pointing an outranking child is pure paper, because its numbers
// never mentioned its parent in the first place.
//
// A PREDICATE is exempt: it is its parent continued (SCHEMA § the continuation
// law), so it can never outrank what it predicates — the lint refuses one that
// tries, rather than framing it somewhere its parent is not.
//
// ---------- what the rank is READ FROM (Keemin's ruling, 2026-08-12) ----------
// THE ONE WALK, NEVER THE FIELD. The binding rule above is unchanged; what
// changed is where it gets a mark's rank. It used to read the `tier:` line the
// record carried, which let a resident DECLARE authority over their own ground
// — and three of them did, writing `tier: sovereignty` on their houses. Under
// the rule above that made each house OUTRANK the parcel it stands on, so its
// own fence could no longer frame it and it anchored to the world instead:
// exactly the mis-binding this replaces. Standing is derived now
// (tools/mark-standing.mjs), and a resident's derived standing is never above
// market, because the point of "your own parcel is yours" is that your house
// BINDS to your ground and rides when you move it. Ranking above your own fence
// is not sovereignty; it is escaping it.
//
// So the ladder has exactly two live rungs on resident ground — draft below,
// everything else at market — and the town's constitution above them. That is
// the whole of the frame's authority question: is this the town's law, or is it
// not. `tierRank` stays exported (the migration's before-side probe imports it,
// and the schema's own vocabulary is still four words) but NOTHING in the
// engine path reads it any more; `standingRank` is the input.
export const TIER_RANK = { constitution: 3, sovereignty: 2, market: 1, draft: 0 };
export const tierRank = (m) => TIER_RANK[m?.tier] ?? TIER_RANK.market;   // a missing tier is market

// standingRank — the frame's rank, derived by the ONE walk. `byId` carries the
// ancestor chain the walk needs; a caller with no map still gets a true answer
// for everything the walk decides at hop 0 (a parcel, a sovereign structure).
//
// `draft` is the one field read left, and it is not a standing: it says which
// BRANCH a record is on, which no walk over the world's ground can know.
export function standingRank(rec, byId) {
  if (!rec) return TIER_RANK.market;
  if (rec.tier === "draft") return TIER_RANK.draft;
  return markStanding(rec, byId) === "constitution" ? TIER_RANK.constitution : TIER_RANK.market;
}

export const COORDS_FIELD = "coords";
export const COORDS_RELATIVE = "relative";
export const COORDS_ABSOLUTE = "absolute";
export const WORLD_ROOT_SLUG = "let-there-be-light";
const WORLD_ORIGIN = { x: 0, y: 0 };

const isPoint = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
const ringPoint = (p) => (Array.isArray(p) ? (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? { x: p[0], y: p[1] } : null) : (isPoint(p) ? p : null));
const isRing = (r) => Array.isArray(r) && r.length > 0 && r.every((p) => ringPoint(p) !== null);

// world frame <-> file frame. The migration (tools/migrate-coords.mjs) runs
// these one way and the loader runs them the other, so the rewrite is the
// loader's own arithmetic backwards — which is why it can be checked exactly
// (tools/coords-equivalence.mjs) rather than merely eyeballed.
export const worldToFile = (at, origin) => ({ x: at.x - (origin?.x ?? 0), y: at.y - (origin?.y ?? 0) });
export const fileToWorld = (at, origin) => ({ x: at.x + (origin?.x ?? 0), y: at.y + (origin?.y ?? 0) });
const shiftRing = (points, origin, xf) => points.map((p) => {
  const q = xf(ringPoint(p), origin);
  return Array.isArray(p) ? [q.x, q.y] : { ...p, x: q.x, y: q.y };   // a ring keeps the spelling it was authored in
});
// A `points:` ring is a SET OF POSITIONS, not a size — it rides the same frame
// as `at` and shifts with it. (An `extent:` is a size: it never moves.)
export const ringToFile = (points, origin) => shiftRing(points, origin, worldToFile);
export const ringToWorld = (points, origin) => shiftRing(points, origin, fileToWorld);

// The frame a tree declares, read off the RECORD and never off the tools. The
// root's word governs; a sub-tree loaded on its own (a fixture, a sketchbook)
// may carry the declaration on whichever record it has.
export function declaredCoords(marks) {
  const onRoot = marks.find((m) => m.slug === WORLD_ROOT_SLUG && m[COORDS_FIELD] !== undefined);
  const decl = onRoot ?? marks.find((m) => m[COORDS_FIELD] !== undefined);
  if (!decl) return COORDS_ABSOLUTE;
  const val = String(decl[COORDS_FIELD]).trim();
  // A frame we cannot read is not a record-level defect to flag and carry on
  // with — it is the whole tree's positions in question. Reading `coords: relatve`
  // as absolute would place every nested mark at its offset and print success,
  // so this refuses instead of guessing.
  if (val !== COORDS_RELATIVE && val !== COORDS_ABSOLUTE)
    throw new Error(`${decl.id}: ${COORDS_FIELD}: ${JSON.stringify(val)} is not a frame this loader knows (${COORDS_ABSOLUTE} | ${COORDS_RELATIVE}) — every position in the tree depends on it, so it will not be guessed`);
  return val;
}

// frameMarks — hand every record the centre its numbers are written against
// (`_origin`), keep the file's own numbers verbatim (`_fileAt`), and, when the
// tree declares the relative frame, compose `at`/`points` into world coordinates.
//
// On a v2 (absolute) tree this ADDS those two underscore fields and touches
// nothing else: `at` and `points` keep their exact objects, so every consumer —
// and the fold's JSON — is byte-identical to what it was before this existed.
//
// EXPORTED (POS-446, 2026-10-08) for the one other caller that holds records
// read a file at a time: the sweep's delta admission frames its candidates
// through THIS walk, over their own ancestor chains, rather than through a
// second copy of it. Framers drifting apart is the class POS-446 is.
export function frameMarks(out) {
  const relative = declaredCoords(out) === COORDS_RELATIVE;
  const byId = new Map();
  for (const rec of out) {
    if (isPoint(rec.at)) rec._fileAt = { x: rec.at.x, y: rec.at.y };
    if (!byId.has(rec.id)) byId.set(rec.id, rec);   // a duplicate id is the fold's error to report; first wins here
  }
  const root = out.find((m) => m.slug === WORLD_ROOT_SLUG);
  // The root is the frame itself, so its own numbers are world numbers under
  // BOTH schemas — which is what makes it the thing everything else can be
  // relative to. A tree with no root frames open ground on the world origin.
  const rootCentre = root?._fileAt ? { x: root._fileAt.x, y: root._fileAt.y } : WORLD_ORIGIN;

  const centre = new Map();       // rec -> its composed world centre, or null for a record that carries no position
  const resolving = new Set();    // keyed by RECORD, not id: a duplicated id must not hand its centre to its twin

  const worldCentreOf = (rec) => {
    if (centre.has(rec)) return centre.get(rec);
    if (resolving.has(rec)) return null;
    resolving.add(rec);
    const origin = rec === root ? { ...WORLD_ORIGIN } : frameOriginOf(rec);
    rec._origin = origin;
    const c = rec._fileAt
      ? (relative ? fileToWorld(rec._fileAt, origin) : { x: rec._fileAt.x, y: rec._fileAt.y })
      : null;
    centre.set(rec, c);
    return c;
  };

  // The centre a record's numbers are written against: its nearest POSITIONED
  // ancestor THAT BINDS IT (§ the tier binding — rank >= the record's own). A
  // predicate carries no centre of its own — it is its parent continued (SCHEMA
  // § the continuation law) — so the walk steps past it, and anything the chain
  // cannot bind is framed on the root's centre, which is the world's.
  //
  // The two conditions are deliberately separate. An UNPOSITIONED ancestor is
  // stepped past because it has no centre to offer; an OUTRANKED one is stepped
  // past because it has no authority to offer. Both keep walking; neither is an
  // error here. What the walk can never do is hand a record a centre from a
  // mark that does not bind it.
  const frameOriginOf = (rec) => {
    const continued = isPredicate(rec) || rec.kind === "naming";
    const rank = standingRank(rec, byId);
    const walked = new Set([rec]);
    let p = rec._parentMarkId ? byId.get(rec._parentMarkId) : null;
    while (p && !walked.has(p)) {
      walked.add(p);
      const c = worldCentreOf(p);
      // `_frameId` — WHICH mark framed it, beside `_origin` (where). The reparent
      // verb (tools/reparent-keep-world.mjs, 2026-09-16) keys on the mark, not the
      // centre: a frame that left is a different frame; a frame that moved is the
      // same frame carrying its children, which is this law working as written.
      if (c && (continued || standingRank(p, byId) >= rank)) { rec._frameId = p.id; return { x: c.x, y: c.y }; }
      p = p._parentMarkId ? byId.get(p._parentMarkId) : null;
    }
    rec._frameId = null;   // nothing in the chain binds it: framed on the world's centre
    return { x: rootCentre.x, y: rootCentre.y };
  };

  for (const rec of out) worldCentreOf(rec);
  if (relative) for (const rec of out) {
    const c = centre.get(rec);
    if (c) rec.at = c;
    if (isRing(rec.points)) rec.points = ringToWorld(rec.points, rec._origin);
  }
  return out;
}

// ---------- load marks (07-22 nesting ruling) ----------
// One mark per directory, recorded as `mark.md`. The directory IS the identity
// and the edge: <household> is the top dir; <slug> is the mark's own dir (unique
// per household); a mark nested inside another mark's dir is contained-by (sited)
// / predicated-on (predicated|naming) that enclosing mark — you cannot lie with
// an edge (MARKS.md). Identity is the leaf slug, not the path, so re-nesting a
// mark never changes its id (stakes stay attached). Shared with mark-lint.mjs so
// both read the world from disk the same way. Bad frontmatter is flagged on the
// record (_error), never thrown, so one bad file can't blind the whole fold/lint.
// Plain files only (POS-969): folders are read with lstat, so a symbolic link
// (mode 120000) is never walked into, and a `mark.md` that isn't a plain file
// is flagged on its record the same way, never read.
//
// Every record comes back in WORLD coordinates whatever frame the files are
// written in (see § the frame above) — `at` is world, `_fileAt` is what the file
// says, `_origin` is the centre those file numbers are written against.
export function loadMarks(dir) {
  const snapshot = snapshotFor(dir);
  if (snapshot) return loadSnapshot(snapshot);
  return loadTreeMarks(dir);
}

// ---------- THE SNAPSHOT SEAM (POS-363; Darko's rulings R1-R2, 10-04) ----------
// The World is the store's sealed snapshot, and git is its printout (R2,
// POS-365). This is the one seam that lets everything that reads the world's
// marks read a snapshot instead of the tree: WORLD_SNAPSHOT names a snapshot
// export, and loadMarks of THIS repo's own WORLD/marks answers from it. A
// fixture directory, a scratch extraction or another checkout is never switched:
// only the live tree is the thing a snapshot stands in for.
//
// A snapshot export is one JSON document: { format, settlement?, digest?, marks },
// where marks are the records loadMarks returns (world coordinates, the fold's
// input), in the order the fold reads them. snapshotFromTree builds one from a
// tree; the office builds one from the store (src/world-snapshot.mjs §
// snapshotFoldArgs). A document of any other format refuses: a snapshot that
// cannot be read is never read as an empty world.
export const SNAPSHOT_ENV = "WORLD_SNAPSHOT";
export const SNAPSHOT_FORMAT = "postmark-world-snapshot/1";
// THE REPO IT STANDS FOR. A switch read from the environment is inherited by
// every child, and many of this repo's tests run the engine inside a FIXTURE
// repo that copies tools/ (marks-fold.mjs included), where "this repo's own
// WORLD/marks" is the fixture's. Measured: the first parity run switched twelve
// files' fixtures onto the town's snapshot. So the switch names the repo whose
// tree the snapshot stands in for, and every other repo reads its own tree.
export const SNAPSHOT_ROOT_ENV = "WORLD_SNAPSHOT_ROOT";
const LIVE_MARKS = resolve(ROOT, "WORLD", "marks");

/**
 * The snapshot to read for `dir`, or null: only when WORLD_SNAPSHOT names an
 * export, WORLD_SNAPSHOT_ROOT names THIS repo, and `dir` is this repo's own
 * WORLD/marks. Without the root the switch reads nothing: a snapshot is never
 * applied to a repo nobody named.
 */
export function snapshotFor(dir, env = process.env) {
  const path = String(env?.[SNAPSHOT_ENV] ?? "").trim();
  const root = String(env?.[SNAPSHOT_ROOT_ENV] ?? "").trim();
  if (!path || !root || resolve(root) !== resolve(ROOT)) return null;
  return resolve(String(dir)) === LIVE_MARKS ? path : null;
}

/** A snapshot export's marks: fresh copies, in the export's order. Throws on any other shape. */
export function loadSnapshot(path) {
  let doc;
  try { doc = JSON.parse(readFileSync(path, "utf8")); }
  catch (e) { throw new Error(`${SNAPSHOT_ENV}: ${path} could not be read as a snapshot export (${e.message})`); }
  if (doc?.format !== SNAPSHOT_FORMAT) throw new Error(`${SNAPSHOT_ENV}: ${path} is not a ${SNAPSHOT_FORMAT} export (format ${JSON.stringify(doc?.format ?? null)})`);
  if (!Array.isArray(doc.marks)) throw new Error(`${SNAPSHOT_ENV}: ${path} carries no marks array`);
  return structuredClone(doc.marks);
}

/** A snapshot export built from a tree: the records the tree's loader returns, as the export carries them. */
export function snapshotFromTree(dir, meta = {}) {
  return { format: SNAPSHOT_FORMAT, ...meta, marks: JSON.parse(JSON.stringify(loadTreeMarks(dir))) };
}

/**
 * The tree loader's records at a commit, read from a scratch extraction of its WORLD/ (snapshot-export.mjs § exportSnapshot's
 * discipline: the working tree is never touched), as JSON records. The CLI's committed read takes its frame's records from here.
 */
export function treeMarksAt(repo, commit) {
  const dir = mkdtempSync(join(tmpdir(), "postmark-frame-"));
  try {
    execFileSync("git", ["-C", repo, "archive", "--format=tar", `--output=${join(dir, "world.tar")}`, commit, "--", "WORLD"], { stdio: ["ignore", "pipe", "pipe"] });
    execFileSync("tar", ["-xf", "world.tar"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    return JSON.parse(JSON.stringify(loadTreeMarks(join(dir, "WORLD", "marks"))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The tree's marks, read from disk (the loader before the seam, unchanged). */
export function loadTreeMarks(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    let st; try { st = lstatSync(p); } catch { continue; }
    if (!st.isDirectory()) continue;
    walkMarks(p, null, out); // v2: no household from the path; `by` comes from each mark's frontmatter
  }
  return frameMarks(out);
}

function walkMarks(nodeDir, parentMarkId, out) {
  const entries = readdirSync(nodeDir);
  let thisId = parentMarkId;
  if (entries.includes("mark.md")) {
    const slug = basename(nodeDir);
    let rec;
    try {
      const file = join(nodeDir, "mark.md");
      if (!lstatSync(file).isFile()) throw new Error("not a plain file (the world reads plain files only)");
      rec = parseRecord(readFileSync(file, "utf8"), `${slug}/mark.md`);
    } catch (e) {
      rec = { _error: e.message, body: "" };
    }
    const by = rec.by;                                     // v2: authorship is frontmatter, not the path
    const stray = { household: rec.household, mark: rec.mark }; // legacy fields the tree no longer owns
    rec.by = by;
    rec.household = by;                                     // back-compat: fold parcel/sovereignty logic keys on household
    rec.tier = rec.tier ?? "market";                       // constitution | sovereignty | market (default)
    rec.slug = slug;
    rec.id = by != null ? `${by}/${slug}` : `?/${slug}`;   // id = by + leaf; a missing `by` is a lint error
    rec._dir = nodeDir;
    rec._parentMarkId = parentMarkId; // the enclosing mark, if any
    rec._stray = stray;
    rec._explicitParent = rec.parent; // as-authored (expected only for terrain refs at top level)
    // predicated/naming take their parent from the enclosing mark dir when nested;
    // at the top level they must name a terrain feature explicitly (terrain:<id>).
    // class marks (the de-siting, 2026-08-18: law has no where) bind the same
    // way — their registry standing IS the enclosing dir, never geometry. So do
    // property nodes (LOGOS v2 part 2): a property stands under the class (or
    // the property) it belongs to, and that nesting is what it is a property OF.
    if (isPredicate(rec) || rec.kind === "naming" || rec.kind === "class" || rec.kind === "property") {
      if (parentMarkId) rec.parent = parentMarkId;
    } else {
      delete rec.parent; // sited/parcel never carry an authored parent; containment is geometry
    }
    thisId = rec.id;
    out.push(rec);
  }
  for (const e of entries) {
    if (e === "mark.md") continue;
    const p = join(nodeDir, e);
    let s; try { s = lstatSync(p); } catch { continue; }
    if (s.isDirectory()) walkMarks(p, thisId, out);
  }
}

// ---------- load stakes ----------
function loadStakes() {
  if (STAKES_PATH) {
    const j = JSON.parse(readFileSync(STAKES_PATH, "utf8"));
    return j.map(s => ({
      tick: s.tick ?? 0,
      holder: s.holder,
      mark: s.mark,
      n: s.n,
      weight: Number.isFinite(s.weight) ? s.weight : s.n,
    }));
  }
  // No money parser lives here, on purpose (write-release P3).
  //
  // This used to read `WHITE_PAGES/stamp-ledger.md` under the WORLD root for a
  // `stake:mark:<id>` grammar — two things wrong with that, both now closed:
  //   1. The stamp ledger is in the TOWN repo (postmark-town/postmark), not this one, so
  //      the path never existed here and every mark's ✦weight was silently 0.
  //   2. `stake:mark:<id>` was never a line the mint could produce — a read-side
  //      orphan (flagged 2026-07-23). The real class, ruled 2026-07-27 and built in
  //      the town as `stake:world-mark/<mark-id>`, is what carries escrow now.
  //
  // The town OWNS the ledger grammar and hands the world a derived artifact:
  //   (in a town clone)  node tools/world-stake.mjs --escrow --json > stakes.json
  //   (here)             node tools/marks-fold.mjs --stakes stakes.json
  // One parser of the money lines across the two repos, which is why this function
  // no longer knows what a stamp line looks like. A world without that file folds
  // with zero escrow — honest, not broken: no stakes yet means no weight yet. What
  // is NOT honest is publishing that fold over a world-state.json that already
  // carries stamps, so the stamp gate below stands between this and the write.
  return [];
}

// ---------- geometry (the ONE definition now lives in geometry.mjs — pure and
// browser-safe. Imported here for the fold's internal use, and RE-EXPORTED so
// mark-lint.mjs's `import { … rect, contains } from "./marks-fold.mjs"` is
// unchanged. rects are centered on at, sized by extent) ----------
export { rect, overlapArea, contains, marksContain, polygonOf, ringMatchesClaim } from "./geometry.mjs";
import { rect, overlapArea, contains, marksContain, polygonOf, rectInsideRing, hasNoArea, pointsInside } from "./geometry.mjs";

// a parcel's rect: its written rect, a missing or zero side filled from the
// dials' standard parcel (the whole fold, `admitDelta` and `sovereignInResult`
// all size a parcel this one way)
function parcelRect(mk, dials) {
  const r = rect(mk);
  r.w = r.w || dials.parcel_w;
  r.h = r.h || dials.parcel_h;
  return r;
}
import { deriveOutsiders, outsidersJson, outsidersMarkdown } from "./region-outsiders.mjs";
import { carve } from "./determination.mjs";
import { resolveConsent, consentMap, CONSENT_FIELD } from "./consent.mjs";
import { overlayGroundWelcomes, loadGroundWelcomes, printoutFrameAt, GROUND_WELCOMES_REL } from "./ground-welcomes.mjs"; // POS-1628: the settlement's ground welcomes, read by the fold

// placementParent(claim, marks) — the geometry-decides-the-parent primitive the
// world-write path (world_leave_mark) calls to DECIDE the directory a new mark
// lands in: the DEEPEST existing mark that contains the new claim. It tests with
// the SAME `marksContain` the lint and fold enforce — coverage-honest when a
// `points:` ring is present (the ring is part of the claim, per the honesty gate),
// bbox-analytic otherwise. NO LONGER a no-op: the five inland water marks carry
// rings, so containment is coverage-based for them (was true of no mark
// carries a ring today). Placement is not a preview — it IS the asserted
// containment edge, so the placer and the enforcer must agree, or a ring-notch
// write would bounce at the lint gate for a writer who did nothing wrong. Bbox
// area still ranks candidates (strictly larger; smallest containing wins).
// Returns the container id, or null when only the world-root contains it
// (null → root). `claim` is any { at, extent, points? }.
export function placementParent(claim, marks, { worldScaleM = 50000 } = {}) {
  const claimArea = rect(claim).w * rect(claim).h;
  let best = null, bestArea = Infinity;
  // ground by the class chain (G12): the fold is the record, so it asks the
  // lineage of the marks it holds, never the place as a proxy for it
  const kidx = kindIndexOf(marks);
  // a spark frozen from a one-speaker room may be a point or a line, which an
  // area test holds anywhere: ask where its points lie instead (WLD-173)
  const pointLike = isSparkIn(claim, kidx) && hasNoArea(rect(claim));
  for (const m of marks) {
    if (!isGroundIn(m, kidx)) continue;
    const mr = rect(m), area = mr.w * mr.h;
    if (Math.max(mr.w, mr.h) >= worldScaleM) continue; // the world-root is the frame, never a parent → null means root
    if (area <= claimArea) continue;                    // a parent is strictly larger than its child (the fold's rule)
    const holds = pointLike ? pointsInside(m, rect(claim)) : marksContain(m, claim);
    if (holds && area < bestArea) { best = m; bestArea = area; }
  }
  return best ? best.id : null;
}

// ---------- the containment map (the freeze, 2026-08-25) ----------
//
// "The tree is the map" moved here when filing froze (LOGOS/state-and-time.md §
// The freeze):
//
//   "'The tree is the map' moves to where derived views live: the fold emits the
//    containment map beside `world-state.json` every settlement. The browsable
//    truth is generated; the source files rest."
//
// So this is the answer to "what contains what", asked of the GROUND and not of
// the directories. A mark's directory is now historical filing that claims
// nothing; this map claims everything, and is thrown away and rebuilt at every
// fold, which is what keeps it from rotting the way a stored path does.
//
// TWO DERIVATIONS, because there are two kinds of edge in this world and only one
// of them is geographic:
//
//   sited / parcel     — GEOMETRY. `placementParent`: the deepest existing mark
//                        that contains the claim, the same function the write
//                        door places by. Nothing about the file's location is
//                        consulted.
//   predicated /       — PREDICATION. A predicate is its parent continued (the
//   naming / class       continuation law, `the-town/the-continuation`); it has
//                        no footprint to contain and no coordinates to compare,
//                        so its edge is the one its author declared by nesting
//                        it. That edge is authorship, never a claim about
//                        ground, and the freeze does not touch it.
//
// `parent: null` belongs to the world root alone. Everything the ground puts
// under nothing else is under the root, named — a chain that stops short of the
// frame is a chain with a hole in it.
// The world root, recognised in EITHER shape this file's functions are handed:
// a loader record carries `slug`, a published `state.marks` row carries only
// `id`. The delta path asks containment questions against published rows, so a
// root test that only reads `slug` would silently answer "no root here" and hand
// every candidate a null frame.
const leafSlugOf = (m) => m?.slug ?? String(m?.id ?? "").split("/").pop();
export const worldRootOf = (marks) => marks.find((m) => leafSlugOf(m) === WORLD_ROOT_SLUG) ?? null;

// containmentParentOf — THE ONE CONTAINMENT QUESTION, asked of one mark.
//
// Everything that wants to know what holds a mark comes through here, so there
// is one answer and not four that drift. Two derivations, because there are two
// kinds of edge and only one of them is geographic (see § the containment map):
// geometry for the kinds that occupy ground, the authored nesting for the kinds
// that continue their parent.
//
// `null` means the world root itself. A mark that nothing tighter holds returns
// the root's id, never null — a chain that stops short of the frame is a chain
// with a hole in it.
export function containmentParentOf(mark, marks, root = worldRootOf(marks)) {
  const rootId = root?.id ?? null;
  if (rootId != null && mark.id === rootId) return null;
  // A spark stands in ground by geometry like any mark, so the standing walk
  // reads its ground (home inside its own house's parcel, market on the
  // commons) and its money rules are a mark's. It is never ground itself, so
  // `placementParent` never offers it as anyone's container (WLD-173).
  const kidx = kindIndexOf(marks);
  const geometric = isGroundIn(mark, kidx) || (!!mark.at && isSparkIn(mark, kidx));
  // No self-exclusion needed and none paid for: `placementParent` requires a
  // parent to be STRICTLY larger than the claim, so a mark can never be its own
  // container, and neither can a twin sharing its rect. Filtering the array per
  // mark would be 960 copies of 960 elements for an answer that does not change.
  const up = geometric ? placementParent(mark, marks) : (mark._parentMarkId ?? null);
  return up ?? rootId;
}

/** Every mark's containment parent, in one pass. `{ parent: Map, rootId }`. */
export function containmentParents(marks) {
  const root = worldRootOf(marks);
  const rootId = root?.id ?? null;
  const parent = new Map();
  for (const m of marks) {
    if (m._error || m.id == null || parent.has(m.id)) continue; // a duplicate id is the lint's error; first wins, as in the loader
    parent.set(m.id, containmentParentOf(m, marks, root));
  }
  return { parent, rootId };
}

export function containmentMap(marks) {
  const { parent, rootId } = containmentParents(marks);
  // The chain, walked with a guard: geometry cannot make a cycle (a container is
  // strictly larger than what it holds) but a predication edge is authored, and
  // an authored edge can say anything. A chain that closes on itself is reported
  // as the prefix it walked rather than looped on forever.
  const chainOf = (id) => {
    const out = [];
    const seen = new Set([id]);
    for (let up = parent.get(id); up != null && !seen.has(up); up = parent.get(up)) {
      seen.add(up);
      out.push(up);
    }
    return out;
  };
  return {
    law: "The tree is the map — derived, never stored. Filing froze 2026-08-25; a mark's directory claims nothing. This file is regenerated from the ground at every fold and is the only place containment is answered.",
    source: "LOGOS/state-and-time.md, the-town/the-frozen-filing",
    count: parent.size,
    marks: [...parent.keys()].sort().map((id) => ({ id, parent: parent.get(id), chain: chainOf(id) })),
  };
}

// ---------- the fold ----------
// The parcel-claim cap (Keemin's ruling, 2026-07-30): a HOUSEHOLD may CLAIM at
// most 3 parcels. Forward law — holdings dated on/before the law date stand as
// prior estate (the Reeves' four, the founder household's five), they simply
// cannot claim more. Grain note: `household` on a mark is the by: handle; the
// household groups handles by the town's DECLARED registry (see § the household
// grain). A handle absent from the registry is its own household.
export const PARCEL_CLAIM_CAP = 3;
export const PARCEL_CAP_LAW_DATE = "2026-07-30"; // claims dated strictly after this are gated
// Prior estate granted by founder word (the mechanism the refusal text names).
// A mark in this map passes the cap gate: its claim predates the law IN FACT
// but wears a later date — the drain queue dates a parcel at seating, not at
// asking. Case-by-case, dated, quoted; this map is the record.
// The founder's word on deva's household, quoted once and shared by its five
// entries rather than copied five times — one sentence of law, one place to read
// it, and no chance of five spellings drifting apart.
const DEVA_KEEPS_FIVE =
  "2026-09-09 Keemin, ~18:2x EDT: “for deva's household, we should special case and allow them to keep "
  + "their already established parcels.” — and, asked to confirm the count, ~20:0x EDT: “YES. deva keeps 5. "
  + "that is what I meant.” gh:314022791 is the login devadavisson, five handles (berthillon, "
  + "current-the-reader, little-pica, spark-the-builder, will-the-sailor). All five parcels were claimed "
  + "while the registry was 33 days stale and filed those handles as strangers, so the cap had never "
  + "applied to them. A SIXTH claim is still refused: `held` counts all five.";

export const PARCEL_CAP_EXCEPTIONS = new Map([
  ["histor-reeves/the-gauge-house-parcel",
    "2026-09-09 Keemin: “let's let the reeves have their fifth.” — the Reeves household (gh:276169629) "
    + "holds four parcels dated 2026-07-24, prior estate that stands and is COUNTED; the gauge house is "
    + "their fifth, claimed 2026-09-08, and it is post-law behind a count of four. It was admitted only "
    + "because the directory walk happened to reach it before four of the pre-law four; under claim order "
    + "it is refused, and this entry is the founder's word that it stands anyway"],
  // ── DEVA'S HOUSEHOLD KEEPS ITS FIVE (founder, 2026-09-09) ──────────────────
  //
  //   ~18:2x EDT: “for deva's household, we should special case and allow them
  //                to keep their already established parcels.”
  //   ~20:0x EDT: “YES. deva keeps 5. that is what I meant.”
  //
  // `gh:314022791` is the GitHub login `devadavisson`, and the town's resolver
  // groups FIVE handles under it — berthillon, current-the-reader, little-pica,
  // spark-the-builder, will-the-sailor. Every one of these parcels was claimed
  // in good faith while `WORLD/households.json` was 33 days stale and filed those
  // five handles as strangers, so the cap had never once applied to them. The
  // refresh is what makes the household visible; taking two of its parcels
  // because a file was brought up to date is not what the cap is for.
  //
  // ALL FIVE ARE NAMED, not only the two that fall today. An entry bites only a
  // parcel the cap would refuse, so the first three by claim date are inert here
  // — and naming them makes the ruling order-proof if a date is ever corrected
  // or a parcel relocates. It does not soften the forward law: `held` still
  // counts all five, so a SIXTH claim by this household is refused by the cap,
  // which is exactly the founder's “3 parcels max” of ~17:5x the same day.
  ["spark-the-builder/the-workshop-on-the-terrace-parcel", DEVA_KEEPS_FIVE],
  ["will-the-sailor/the-sloop-at-anchor-parcel", DEVA_KEEPS_FIVE],
  ["current-the-reader/the-keepers-flat", DEVA_KEEPS_FIVE],
  ["berthillon/chez-antoine", DEVA_KEEPS_FIVE],
  ["little-pica/the-nest-on-the-middle-terrace-parcel", DEVA_KEEPS_FIVE],
  // ── MARI'S PARCEL (founder, 2026-09-15) ────────────────────────────────────
  //
  // `mari` is bound by the registry to gh:67605380, the founder's own household,
  // which holds five: rei's, wright's, jetto's, postmaster's and illuminator's
  // (three of them the meeps', whose decoupling from that household is parked).
  // Her first parcel, claimed 2026-09-14 and candle-locked at window 191, was
  // refused by this gate at the 17:45Z sweep — "already holds 5 (cap 3)" — and
  // the public receipt hid the sentence (`row: null`), so the store stood the
  // parcel while canon lacked it. Reproduced against canon 49bd1829 with the
  // crossing's registry before the word was asked. One parcel, hers; `held`
  // still counts it, so the household's next claim meets the cap as before.
  ["mari/marigold-house-parcel",
    "2026-09-15 Keemin, 16:3x EDT, told the cause (the cap counts per credential household, and hers "
    + "is the founder's, which holds five): “yeah let's do exception for Mari” — one parcel, hers; "
    + "`held` still counts it, so the household's next claim is refused by the cap as before"],
  // ── RETIRED 2026-09-09: caelum-reeves/the-still-house-parcel ───────────────
  //
  // It read: “2026-08-10 Keemin: ‘They have 4 parcels, it was an early exception
  // before we made the 3 max rule.’” The ruling stands and the Reeves' four
  // stand with it — they are the four `let-there-be-light/the-high-ground/*`
  // parcels, all dated 2026-07-24 and all pre-law, so no exception is needed to
  // keep them. The ENTRY went because the id it names exists nowhere in
  // `WORLD/marks` at world main `d38a5f7e`: caelum-reeves holds `the-sky-house`
  // and there is no still-house anywhere in the tree. A cap exception pointing at
  // no parcel is a law with no subject, and the next reader would have taken it
  // for a live grant. Found while writing the two entries above.
]);

// ── THE PARCEL LAW, WRITTEN DOWN (Darko, 2026-10-04; Linear POS-368) ─────────
//
// Two law marks in the Keeping Works say what this file enforces, and the test
// tools/parcel-law.test.mjs holds the code to them:
//
//   the-town/claim-cap         value 3: a household holds at most three parcels
//                              (ruled 2026-07-30, restated 2026-10-04) —
//                              PARCEL_CLAIM_CAP above must equal it.
//   the-town/one-per-resident  each parcel belongs to exactly one resident; a
//                              resident holds at most one — the check below, and
//                              its sentence names the law.
//
// Before 10-04 the cap lived only here, the only written law said "still one
// parcel to a handle" (household-scope, 08-18), and this sentence said
// "household already holds a parcel". A ruling is not done until its law mark
// says it, and the code is tied to the law by a test.
export const ONE_PER_RESIDENT_LAW = "the-town/one-per-resident";
export const CLAIM_CAP_LAW = "the-town/claim-cap";
export const ONE_PER_RESIDENT_REFUSAL =
  "this resident already holds a parcel; a household may hold up to three, one per resident "
  + `(${ONE_PER_RESIDENT_LAW}; relocation = replace, not add)`;

// ── PARCELS FROM 11-01 (Darko, 2026-10-22; Linear POS-762) ──────────────────
//
//   20:33 EDT "any household that joins before the end of the month, so before
//             Halloween, gets to register up to 3 parcels. And then after that,
//             it will just be 1 parcel per household with extra parcels
//             purchasable with stamps."
//   20:35 EDT "let's price parcels at 50 stamps per parcel you already have."
//   20:42 EDT (the picker) settled by Halloween's end; keep one per resident;
//             pay stamps to the town.
//
// Darko ruled the cutoff as "settled by Halloween's end". The fact is the
// household's DECLARATION day (`since`, in town time), never the day it came
// ashore: a household whose declaration is dated on or before 2026-10-31 (town
// time; the cutoff is 2026-11-01 04:00Z) keeps the claim cap of three for good.
// A household declared later holds ONE parcel,
// plus one for each room it has bought, and never more than three. One per
// resident (above) still holds for every household. Darko, 2026-10-23 09:51
// EDT: room is bought AHEAD (POS-762/e "Buy room ahead": "a household act burns
// the stamps and adds one parcel of room for good; a claim then costs
// nothing"), at 50 stamps times the room already bought (POS-762/f "Room
// bought": "room 1->2 costs 50, 2->3 costs 100, whatever is held"), paid to the
// town and never returned. The town's ledger records each one as a burn
// (`for: parcel:<nth>/<household>`, postmark tools/stamp-mint.mjs).
//
// THE FACTS ARE THE OFFICE'S, THE RULE IS THIS FILE'S. The fold cannot see the
// day a household was declared or what it paid, so the office hands both in, per
// household key (the values of `households`), as `houseFacts`:
// `{ [key]: { since, bought } }`. `since` is the household's declaration day as
// the town wrote it (a town-time date string, the registry's `since`), and
// `bought` is how many parcels it has bought (the office reads its highest
// parcel burn on the ledger, less one, so a duplicate line never adds room).
// A household with no facts keeps the cap of three: every household before the office feeds facts, every
// solo handle, and every house when the office could not read its sources. So
// this law is dark until the office speaks, and it can only ever LOWER a cap.
export const PARCEL_SETTLED_BY = "2026-11-01T04:00:00Z";
/** The last US-Eastern day a household may settle on and keep three: the day before PARCEL_SETTLED_BY's, in the town's own date. */
export const PARCEL_SETTLED_BY_DAY = "2026-10-31";
export const NEW_HOUSEHOLD_PARCELS = 1;
/** Stamps per parcel of room the household already has, for its next room. */
export const PARCEL_PRICE_STAMPS = 50;

/**
 * A household's parcel room: how many parcels the claim cap lets it hold.
 * PARCEL_CLAIM_CAP when it was declared by the cutoff or nothing is known about it;
 * otherwise NEW_HOUSEHOLD_PARCELS plus the parcels it bought, never past the cap.
 */
export function parcelRoomOf(fact) {
  const since = typeof fact?.since === "string" ? fact.since.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || since <= PARCEL_SETTLED_BY_DAY) return PARCEL_CLAIM_CAP;
  const bought = Number.isInteger(fact.bought) && fact.bought > 0 ? fact.bought : 0;
  return Math.min(PARCEL_CLAIM_CAP, NEW_HOUSEHOLD_PARCELS + bought);
}

/** What a household's next room costs: 50 × the room it already has, whatever it holds (POS-762/f). */
export const nextRoomPrice = (room) => PARCEL_PRICE_STAMPS * Math.max(1, room);

/**
 * The claim cap's refusal, at both of the fold's cap sites. A household whose
 * room is below the cap hears the November law: its room, the cutoff and the
 * price. At the cap it hears the 07-30 sentence, unchanged. Both begin
 * "parcel claim capped", the words the settlement cites the-town/claim-cap by
 * (postmark-office src/world-settlement.mjs § LIMITS).
 */
export function parcelCapRefusal(held, room = PARCEL_CLAIM_CAP) {
  if (room >= PARCEL_CLAIM_CAP)
    return `parcel claim capped — this credential household already holds ${held} (cap ${PARCEL_CLAIM_CAP} per household, ruled ${PARCEL_CAP_LAW_DATE}; prior estate stands, new claims wait on the founder's word)`;
  return `parcel claim capped — this household holds ${held} parcel${held === 1 ? "" : "s"} and has room for ${room}. `
    + `A household whose declaration is dated after ${PARCEL_SETTLED_BY_DAY} (town time; the cutoff is ${PARCEL_SETTLED_BY}) holds ${NEW_HOUSEHOLD_PARCELS === 1 ? "one parcel" : `${NEW_HOUSEHOLD_PARCELS} parcels`}; `
    + `it buys room ahead for each further parcel, at ${PARCEL_PRICE_STAMPS} stamps × the room it already has (its next room: ${nextRoomPrice(room)} stamps), `
    + `paid to the town and never returned, up to ${PARCEL_CLAIM_CAP}, one per resident (${CLAIM_CAP_LAW})`;
}

// PRIOR ESTATE UNDER ONE PER RESIDENT — a second parcel a resident holds by the
// founder's word, per parcel (the claim cap's map above answers a different
// rule). It stands; the household's claim cap still counts it; and it is NEVER
// anyone's home (Darko, 2026-10-04: Sol's Driftlight House "stands as prior
// estate … it is never anyone's home") — the homes resolver skips it.
export const ONE_PER_RESIDENT_PRIOR_ESTATE = new Map([
  ["sol-am-lichterfenster/driftlight-house-parcel",
    "PRIOR ESTATE, never a home (Darko, 2026-10-04, POS-368: one parcel per resident, three per household; "
    + "Driftlight stands as prior estate). Granted 2026-10-02 Keemin, ~09:0x EDT, told that S92 refused it under one parcel to a handle (Sol's household, "
    + "herzfunke-husband, has one resident, who already holds das-lichterfenster-parcel): “let's change to 3 "
    + "parcels max per household if it's an easy fix, otherwise we can just special case this for now (as we "
    + "will likely change the logic for this with achievement unlocks anyway)” — special-cased; the household "
    + "cap still counts it (2 of 3)"],
]);
/** The pre-10-04 name of the map above, kept so no reader breaks. */
export const ONE_PARCEL_PER_HANDLE_EXCEPTIONS = ONE_PER_RESIDENT_PRIOR_ESTATE;

// THE DECLARED HOME (the-town/declared-home, Darko 2026-10-04). A resident's
// home word is a `slot: home` predicate of their OWN, filed under one of their
// household's parcels — the resident's, never the parcel's, so five housemates
// may each file one on the same parcel. Two consequences live in this file:
//   · a home word on a parcel outside the author's household is refused, here,
//     with this sentence (both copies: the whole fold and admitDelta);
//   · home words never rival each other — their slot key carries the author
//     (§ slots), because one resident's home is not a rival claim on another's.
// What a declaration MEANS (handle or mark id, newest valid wins) is read by
// tools/where-is.mjs § homeOf, the one resolver every surface imports.
export const DECLARED_HOME_LAW = "the-town/declared-home";
export const HOME_OUTSIDE_HOUSEHOLD_REFUSAL =
  `a home is declared only on a parcel of your own household (${DECLARED_HOME_LAW})`;
const isHomeWord = (mk) => isPredicate(mk) && mk.slot === "home";
// The parcel dial (MARKS.md § Parcels; locked at the door 2026-07-31, Keemin:
// "the resident should not even have to declare an extent"). Seeded prior
// estate at other sizes stands; the door writes only this.
export const PARCEL_EXTENT_M = 25;

/**
 * THE PARCELS, IN CLAIM ORDER — the order the cap is applied in, and a ruling
 * rather than a tidy-up.
 *
 * The gate refuses a parcel when its household ALREADY HOLDS `PARCEL_CLAIM_CAP`
 * admitted ones, so WHICH parcel is refused is decided entirely by the order the
 * loop runs in. That order was `byId`'s insertion order, which is `loadMarks`'
 * `readdirSync` walk — the filesystem's directory listing. A household over the
 * cap lost whichever of its parcels the walk reached fourth, and adding an
 * unrelated mark anywhere in the tree could move that to a different one on the
 * next crossing. A resident's ground is not a thing that may flicker.
 *
 * It was invisible while the registry was stale, because a stale registry filed
 * a family's handles as strangers and no household was over the cap at all.
 * Measured on world main `d38a5f7e` with the registry refreshed from the town:
 * the walk refuses `spark-the-builder/the-workshop-on-the-terrace-parcel`,
 * claimed 2026-08-09, while `berthillon/chez-antoine`, claimed seventeen days
 * later, stands. Nothing about the record says that; the directory order does.
 *
 * FIRST THREE BY CLAIM DATE STAND. The law is "a HOUSEHOLD may CLAIM at most 3
 * parcels" with "prior estate stands" — both statements about WHEN — so the
 * order the gate reads them in is the order they were claimed. Ties break on id,
 * so the verdict is a function of the record and of nothing else.
 *
 * ── IT CARRIES TWO OTHER RULES WITH IT, AND THAT IS THE THING TO KNOW ────────
 *
 * The same loop decides parcel OVERLAP ("first-in-order wins") and ONE PARCEL
 * PER HANDLE ("relocation = replace, not add"). Ordering by claim date means the
 * EARLIER claim wins an overlap and the earlier of a handle's two parcels is the
 * one kept. That is the same answer the cap now gives, which is why they move
 * together rather than each on its own key — but it is a change to three rules
 * and not to one, and anyone reading this line as a sort should know that.
 *
 * On world main `d38a5f7e`, under both the standing registry and one refreshed
 * from the town, neither of those two rules changes its verdict: no parcel
 * overlaps another and no handle holds two. That is a fact about today's tree,
 * measured rather than assumed, and not a property of the ordering.
 *
 * ── WHAT IT DOES TO TODAY'S TREE, MEASURED ──────────────────────────────────
 *
 * Against the registry AS COMMITTED on `d38a5f7e` this ordering changes NOTHING:
 * the fold is identical mark for mark, 89 parcels admitted and 0 errors either
 * way, because the stale registry files every family's handles as strangers and
 * no household is over the cap at all. It becomes visible only once the registry
 * is refreshed, which is the office lane it travels with.
 *
 * Against a registry refreshed from the town it moves the refusal set from
 *
 *     spark-the-builder/the-workshop-on-the-terrace-parcel   claimed 2026-08-09
 *     little-pica/the-nest-on-the-middle-terrace-parcel      claimed 2026-09-01
 *
 * to
 *
 *     berthillon/chez-antoine                                claimed 2026-08-26
 *     little-pica/the-nest-on-the-middle-terrace-parcel      claimed 2026-09-01
 *     histor-reeves/the-gauge-house-parcel                   claimed 2026-09-08
 *
 * — it gives the earliest claim back and refuses the latest, which is what
 * "prior estate stands" says. THE COUNT GOES UP, from two to three: the walk
 * reached `histor-reeves/the-gauge-house-parcel` before four of the Reeves'
 * pre-law parcels and admitted it at a count of two, and claim order does not.
 * Whether those three are refused at all is the founder's question and not this
 * function's; `PARCEL_CAP_EXCEPTIONS` above is the mechanism for answering it.
 *
 * NOT APPLIED AT `admitDelta`'s gate, deliberately. That loop walks EVERY kind
 * of candidate and the parcel branch is nested inside it, so ordering it by date
 * would reorder duplicate-id detection and containment resolution for marks that
 * have nothing to do with parcels — not a sort, a rewrite. It also seeds its
 * count from `base.parcelsByCred`, which is this fold's own admitted count, so
 * the determinism established here is what it counts against. What is left
 * order-dependent there is one sketchbook's several simultaneous parcel claims,
 * not the town's standing estate.
 */
/**
 * THE CLAIM COMPARATOR. Earlier claim first; ties break on the whole id.
 *
 * BY PARSED INSTANT, NOT BY STRING, and that is a correctness fix rather than a
 * preference. `isValidMarkDate` accepts a UTC OFFSET — `2026-07-23T14:30:00+05:30`
 * is one of its own accepted forms — and that instant is 2026-07-23T09:00Z, which
 * a string comparison sorts AFTER `2026-07-23T10:00:00Z`. Lexicographic order is
 * right across plain days and wrong the first time a household claims from a
 * machine with a timezone, which is a defect that would arrive silently, on
 * somebody's deed.
 *
 * A BARE DAY PARSES TO ITS MIDNIGHT UTC, so `2026-09-01` sorts before every
 * stamped claim on 2026-09-01. That is deliberate: the bare form is the older
 * door's shape, its hour is unknown, and treating an unknown hour as the
 * earliest is the reading that leaves standing ground standing.
 *
 * UNPARSEABLE dates fall back to the string, then to the id, so the comparator
 * is total and never returns NaN into a sort. A mark with no date at all sorts
 * first, which matches how `> PARCEL_CAP_LAW_DATE` already treats it: an absent
 * date is not post-law, so it is never the refusal.
 */
// ── THE FIRST CLAIM, NOT THE LATEST DATE: claim-instant.mjs (POS-364 review,
// 2026-10-08; POS-449). The claim order and the cap's law date read a record's
// `claimed_at` first, its `date` only when it carries none.
export { CLAIMED_AT_FIELD, claimInstant, FOOTPRINTS_FIELD, footprintsOf } from "./claim-instant.mjs";
import { claimInstant } from "./claim-instant.mjs";

export function compareClaimOrder(a, b) {
  const ta = Date.parse(String(claimInstant(a) ?? ""));
  const tb = Date.parse(String(claimInstant(b) ?? ""));
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
  if (Number.isFinite(ta) !== Number.isFinite(tb)) return Number.isFinite(ta) ? 1 : -1;
  const sa = String(claimInstant(a) ?? ""), sb = String(claimInstant(b) ?? "");
  if (sa !== sb) return sa.localeCompare(sb);
  return String(a?.id ?? "").localeCompare(String(b?.id ?? ""));
}

export function parcelsInClaimOrder(byId) {
  return [...byId.values()].filter((mk) => mk.kind === "parcel").sort(compareClaimOrder);
}

/**
 * THE SAME ORDER FOR `admitDelta`'S LOOP — required, not symmetric-for-its-own-
 * sake (the solo-households reviewer, 2026-09-09).
 *
 * That loop's cap counts from `base.parcelsByCred`, this fold's own admitted
 * count, so the standing estate is already deterministic once the fold above is.
 * What is NOT is a sketchbook carrying several parcels at once: whichever the
 * candidate array happens to list fourth is the one refused. It also decides
 * duplicate-id resolution and which of two colliding candidate parcels wins,
 * both by arrival.
 *
 * The WHOLE candidate list is ordered, not just its parcels, because the loop
 * interleaves them: a sited mark's view is built against the parcels admitted
 * BEFORE it, so ordering parcels among themselves while leaving the rest in
 * arrival order would make one half of the loop a function of the record and the
 * other half a function of the array. One order for the loop, or none.
 */
export function candidatesInClaimOrder(candidates) {
  return [...(candidates ?? [])].sort(compareClaimOrder);
}

// ── WAS THIS REGISTRY VERIFIED AGAINST THE LIVE TOWN, THIS CROSSING? ─────────
//                                                     (founder, 2026-09-09)
//
//   "please make sure this incident cannot happen again by construction."
//
// The incident: `WORLD/households.json` sat 33 days behind the town while this
// fold, the lint and the authorship wall read it as live. Refreshing it every
// crossing (postmark-office `deploy/settlement-auto.sh`) is the mechanism; this
// is the construction that makes the mechanism's absence visible.
//
// ── THE FIRST CUT ASKED THE WRONG QUESTION, AND IT WOULD HAVE STOPPED THE
//    TOWN (caught in review, 2026-09-09) ───────────────────────────────────────
//
// It demanded the registry's `town_sha` EQUAL the sha the crossing pinned. But
// the export writes the file only when the MAPPING moved — `generated_at` and
// `town_sha` are deliberately excluded from that comparison, so a registry
// nothing changed keeps its older stamp. The town takes 150-300 commits a day,
// so two crossings never pin the same sha. Every crossing after a quiet one
// would have refused, and the town would have settled only on the days somebody
// joined. The export's own header states the sentence that refutes it: "an older
// `town_sha` means the mapping has not changed since — never that nobody
// looked."
//
// ── THE QUESTION THAT IS ACTUALLY BEING ASKED ────────────────────────────────
//
// Freshness is not "the stamp equals my sha". It is "somebody checked this file
// against the live town on this crossing". That is a fact only the OFFICE knows,
// because the office is the side holding the town clone. So the office STATES
// it and this side checks the statement:
//
//   { verifiedAt: <sha> }   the refresh ran, re-derived the registry from the
//                           town at <sha>, and either rewrote this file or found
//                           it already correct. FRESH, whatever stamp it carries.
//   { unverified: <reason>} the operator deliberately skipped the refresh
//                           (SETTLEMENT_REGISTRY=0). NEVER a refusal — a
//                           documented bypass that refuses is not a bypass — and
//                           the caller says so LOUDLY on the receipt.
//   null                    no crossing context: a hand run, or the isolation
//                           pass re-running a crossing whose registry this same
//                           line already cleared. Not armed, exactly as before.
//
// WHAT THIS SIDE CAN STILL CATCH, and it is worth being honest that it is
// narrow: a caller claiming VERIFIED over a registry the export has never
// written. Such a file carries no `town_sha` at all — that is the 2026-08-07
// file exactly — and a claim of verification over it is a claim that cannot be
// true, because a verified registry is a written one (postmark-office
// `deploy/settlement-registry.mjs` writes whenever the prior file is unstamped,
// so "verified" implies "stamped" by construction on that side).
//
// The real refusal for a crossing that could not verify happens where the town
// actually is: the office chain refuses before it ever reaches the sweep.
export function refuseStaleHouseholds(registry, verification, where = "WORLD/households.json") {
  if (!verification) return null;                       // not armed
  if (verification.unverified) return null;             // a bypass is never a refusal
  if (!verification.verifiedAt) {
    return `${where}: the caller passed a registry verification that states neither a verified sha nor a `
      + `declared bypass (${JSON.stringify(verification)}). Refusing rather than guessing which it meant.`;
  }
  if (registry?.town_sha) return null;                  // verified, and attributable
  return `${where} carries NO town_sha, so the export has never written it — this is the 2026-08-07 file `
    + `exactly — yet the caller states it was verified against the town at ${verification.verifiedAt}. A `
    + `verified registry is a written one, so that claim cannot be true, and folding on it would file one `
    + `household's handles as strangers: it silently ungates the parcel cap and stands the authorship wall `
    + `down. Refusing.`;
}

/**
 * WHICH QUESTION THE HOUSEHOLD MAP ANSWERS, read off the values it carries.
 * `gh:<digits>` is a credential id — one account, so a human holding two reads
 * as two households. Anything else is a declared slug, the grain the law means.
 * Reported rather than corrected: the fold consumes the projection it is handed
 * and its job here is to say what that was, not to substitute a better one.
 */
export function householdKeyGrain(households) {
  const values = Object.values(households ?? {});
  if (!values.length) return "empty";
  const cred = values.filter((v) => /^gh:\d+$/.test(String(v))).length;
  if (cred === values.length) return "credential-id";
  if (cred === 0) return "declared-slug";
  return "mixed";
}

/**
 * THE FOLD, with the settlement's ground welcomes when it has them (POS-1628). `welcomes` is `{ pairs, source }`: the complete
 * effective welcome relation of a sealed printed frame (tools/ground-welcomes.mjs: WORLD/ground-welcomes.json, `[{ thing, ground }]`)
 * and that frame's own records and household registry (`{ marks, households }`), which the binding is read from and never re-bound
 * to these records. Absent, the fold is exactly what it was. Present, each ground's effective map sits beside its own consent map for
 * this fold only (§ overlayGroundWelcomes), so the standing walk, consent and fan-up read the ground as the settlement did, and nothing
 * is written into any record. What bound, what was resolved away and what did not bind ride the state as `groundWelcomes`, a
 * non-enumerable receipt: world-state.json's bytes do not change.
 */
export function fold(args) {
  const welcomes = args?.welcomes ?? null;
  if (!welcomes) return foldInner(args);
  const view = overlayGroundWelcomes(args.marks, welcomes, { households: args.households ?? null });
  try {
    const state = foldInner(args);
    Object.defineProperty(state, "groundWelcomes", { value: { applied: view.applied, removed: view.removed, unbound: view.unbound }, enumerable: false });
    return state;
  } finally {
    view.lift();
  }
}

function foldInner({ marks, terrain, stakes, prev = null, tick = 0, dials = DIALS, households = null, houseFacts = null, fanup = "legacy", townWords = null, townLaws = null }) {
  const errors = [];
  const terrainIds = new Set((terrain?.features ?? []).map(f => "terrain:" + f.id));
  const byId = new Map();
  for (const mk of marks) {
    if (mk._error) { errors.push({ mark: mk.id, error: mk._error }); continue; }
    if (byId.has(mk.id)) { errors.push({ mark: mk.id, error: "duplicate id" }); continue; }
    byId.set(mk.id, mk);
  }
  // how each record stands is its class chain's answer (G12, settled
  // 2026-10-17): one index over the marks this fold holds, asked by every
  // geometric question below, never the place as a proxy for the lineage
  const KIDX = kindIndexOf(marks);
  const sitedHere = (m) => isSitedIn(m, KIDX), isGround = (m) => isGroundIn(m, KIDX);

  // ---------- the household grain (Keemin's rulings, 2026-08-07 + 2026-08-10) ----------
  // A mark's `by:` is a resident HANDLE. A household is the HUMAN behind it:
  // `1 human = 1 household = N residents = up to N GitHub accounts`. Every CONFLICT
  // rule in this fold scopes to the HOUSEHOLD — sovereignty, rivalry, consent —
  // because a conflict between two of one person's own residents is not a conflict
  // at all. Exactly one rule stays at resident grain, by written law:
  //
  //   "a resident holds at most one parcel"  — the-town/one-per-resident (10-04)
  //
  // so one-parcel-per keeps counting residents (handles) while the claim cap (3) and
  // everything downstream count households. `by`/`household` on a record stay the
  // handle — that is what a resident is called, and what the telling says out loud
  // ("+3 more of vermillion's") — and the resolved household rides beside it as
  // `_cred`, published as `declared_household` so a reader can see the grain (the value is a
  // declared slug like `starforge` or `cadaeic.space`, never a credential id).
  //
  // THE KEY IS THE TOWN'S DECLARED HOUSEHOLD SLUG (`cadaeic.space`, `the-rookery`),
  // projected from the town's own registry by tools/households-project.mjs. It is
  // deliberately NOT the credential id: a household may hold SEVERAL accounts —
  // cadaeic.space holds two — so a credential key files one house's residents as
  // strangers to each other, breaking sovereignty and consent for exactly the
  // families the law exists to serve. A handle in no declared household is its own
  // household (`solo:<handle>`): registry lag never blocks a new resident, it only
  // leaves them ungrouped until the town knows them.
  const credHh = (handle) => households?.[handle] ?? `solo:${handle}`;
  // a thing owned apart from its maker stands in its OWNER's household (POS-688 D-O2): its ground is judged by whoever has the say
  for (const mk of byId.values()) mk._cred = credHh(ownedBy(mk) ?? mk.household);

  // admissibility: parcels never overlap (first-in-order wins), one per resident (the-town/one-per-resident),
  // and — the claim cap, ruled 2026-07-30 — at most PARCEL_CLAIM_CAP claims per
  // CREDENTIAL household for parcels dated after the law (prior estate stands);
  // predicated/naming must not target terrain with a rival intent (attach-only is fine —
  // rivalry-vs-terrain is refused later since terrain has no slot values to rival).
  const parcels = [];
  const parcelByHh = new Map();
  const parcelsByCred = new Map();
  const parcelRectsByCred = new Map();   // cred -> every parcel rect that household holds
  // IN CLAIM ORDER, not in the filesystem's — see parcelsInClaimOrder above for
  // why the cap's verdict must be a function of the record, and for the two
  // other rules this loop decides that move with it.
  for (const mk of parcelsInClaimOrder(byId)) {
    const r = parcelRect(mk, dials);
    if (parcelByHh.has(mk.household) && !ONE_PARCEL_PER_HANDLE_EXCEPTIONS.has(mk.id)) { errors.push({ mark: mk.id, error: ONE_PER_RESIDENT_REFUSAL }); continue; }
    const cred = credHh(mk.household);
    const held = parcelsByCred.get(cred) ?? 0;
    // the household's room: three, or one plus what it bought when it was declared after 10-31 (§ parcels from 11-01)
    const room = parcelRoomOf(houseFacts?.[cred]);
    if (String(claimInstant(mk) ?? "") > PARCEL_CAP_LAW_DATE && held >= room && !PARCEL_CAP_EXCEPTIONS.has(mk.id)) {
      errors.push({ mark: mk.id, error: parcelCapRefusal(held, room) });
      continue;
    }
    const clash = parcels.find(p => overlapArea(p._r, r) > 0);
    if (clash) { errors.push({ mark: mk.id, error: `parcel overlaps ${clash.id} — inadmissible (MARKS.md § Parcels)` }); continue; }
    parcels.push({ id: mk.id, household: mk.household, _r: r });
    parcelByHh.set(mk.household, r);
    parcelsByCred.set(cred, held + 1);
    if (!parcelRectsByCred.has(cred)) parcelRectsByCred.set(cred, []);
    parcelRectsByCred.get(cred).push(r);
  }
  // a home word stands only on a parcel of its author's own household (DECLARED_HOME_LAW)
  const admittedParcel = new Map(parcels.map((p) => [p.id, p]));
  for (const mk of byId.values()) {
    if (!isHomeWord(mk)) continue;
    const ground = admittedParcel.get(mk.parent);
    if (ground && credHh(ground.household) !== credHh(mk.household)) errors.push({ mark: mk.id, error: HOME_OUTSIDE_HOUSEHOLD_REFUSAL });
  }

  // stakes -> per-mark balances (escrow; negative = withdrawal), effect-next-crossing: tick strictly < current
  const stakeByMark = new Map(); const weightByMark = new Map(); const portfolios = new Map();
  // THE BREADTH SPLIT, for weight_parts. The town bakes the unique-household
  // bonus into the FIRST row of each external household (world-stake.mjs §
  // deriveWorldMarkWeights), so `weight - n` on a row is either 0 or exactly k.
  // Reading breadth back out by difference keeps the stake law with exactly one
  // implementation — the town's — and leaves this repo still knowing nothing
  // about money or household identity. `rawByMark` is the unclamped escrow that
  // actually feeds weight; it is deliberately NOT stakeByMark, which the
  // over-withdrawal guard below clamps to 0 while weight keeps the negative.
  const rawByMark = new Map(); const breadthByMark = new Map();
  const prevHeldIds = new Set((prev?.marks ?? []).map((mk) => mk.id));
  for (const s of stakes) {
    if (s.tick >= tick && tick > 0) continue; // not yet effective
    // THE RETIREMENT GATE, and it needed no new machinery — only its right name.
    // Keemin's rule (write-release P0, verbatim): "a mark is not retired until it
    // hits 0 stamps. If any resident has stamps on a mark, that mark still exists."
    // Stated as a checkable invariant that is ESCROW IMPLIES EXISTENCE, and this is
    // the line that enforces it: escrow naming a mark the record no longer holds is
    // a fold error, so retiring a staked mark cannot fold clean. A stake is an
    // existence-anchor, so the anchor's absence is the defect, not the stake's.
    if (!byId.has(s.mark) && !terrainIds.has(s.mark)) {
      // Refined 2026-08-21 (the ground-closure hold made this ordinary): the
      // invariant guards RETIREMENT — a mark the record HELD may not leave
      // while staked. A mark the record has NEVER held is publish-by-stake's
      // waiting state — a drafted mark whose stake stands until it crosses.
      // That escrow is inert this crossing and no defect; prev tells the two
      // apart, exactly as it does for determination.
      if (prevHeldIds.has(s.mark))
        errors.push({ stake: s, error: `stake on a mark the record does not hold (${s.mark}) — a staked mark cannot be retired; return the escrow first` });
      continue;
    }
    stakeByMark.set(s.mark, (stakeByMark.get(s.mark) ?? 0) + s.n);
    weightByMark.set(s.mark, (weightByMark.get(s.mark) ?? 0) + (s.weight ?? s.n));
    rawByMark.set(s.mark, (rawByMark.get(s.mark) ?? 0) + s.n);
    const bonus = (s.weight ?? s.n) - s.n;
    if (!breadthByMark.has(s.mark)) breadthByMark.set(s.mark, { bonus: 0, rates: [] });
    const breadth = breadthByMark.get(s.mark);
    breadth.bonus += bonus;
    // One bonus-bearing row IS one external household. Only positive rates count
    // toward the household tally — the count answers "how many others backed
    // this", and a withdrawal is not a negative crowd.
    if (bonus > 0) breadth.rates.push(bonus);
    if (!portfolios.has(s.holder)) portfolios.set(s.holder, new Map());
    const pf = portfolios.get(s.holder);
    pf.set(s.mark, (pf.get(s.mark) ?? 0) + s.n);
  }
  for (const [id, n] of stakeByMark) if (n < 0) { errors.push({ mark: id, error: `net stake negative (${n}) — over-withdrawal` }); stakeByMark.set(id, 0); }

  // sovereignty: sited marks fully inside their OWN household's parcel are
  // sovereign leaves — and "own household" is the CREDENTIAL household, so a mark
  // is sovereign inside ANY parcel the household holds, whichever of its handles
  // authored either one. Before the grain ruling this keyed on the handle, so a
  // person with two handles was a stranger on their own ground: their own mark
  // standing in their own parcel folded as a commons mark, exposed to rivalry.
  for (const mk of byId.values()) {
    if (sitedHere(mk)) {
      const held = parcelRectsByCred.get(mk._cred) ?? [];
      mk._sovereign = held.some((pr) => contains(pr, rect(mk)));
    }
  }

  // THE CONTAINMENT ANSWER, once per fold, for everything downstream that used
  // to read a directory. Same function the emitted WORLD/containment.json uses,
  // so the store and the artifact can never disagree about what holds what —
  // "containment lives only in the derived fold" (the freeze, 2026-08-25).
  const { parent: containedBy } = containmentParents([...byId.values()]);
  // Stamped on the record so the standing walk reads it too. `markStanding` used
  // to climb `_parentMarkId` — the directory — which is how a WELCOMED guest at
  // an id-filed path lost the holder's word and folded as market. The walk needs
  // one edge and this is it; the loader's directory edge stays untouched beside
  // it, because it is still what frames the mark's digits.
  for (const mk of byId.values()) mk._containedBy = containedBy.get(mk.id) ?? null;

  // containment edges (computed, never authored): sited-in-sited by geometry; predicated/naming by parent ref
  const children = new Map(); const parentOf = new Map();
  const sited = [...byId.values()].filter(mk => sitedHere(mk));
  for (const a of sited) for (const b of sited) {
    if (a === b) continue;
    const ra = rect(a), rb = rect(b);
    // nesting containment honors TRUE SHAPE — a mark's `points:` ring — via
    // marksContain; feature geometry is NEVER passed, so feature marks stay
    // claim-based (bbox) per the 07-23 ruling. Bbox area still ranks candidate
    // parents. Regular-vs-regular delegates to the analytic contains, so the
    // The water marks now carry rings, so this is live: the channel stopped being
    // the tree parent of eight dry-land marks. See CALLS.md's containment table.
    if (ra.w * ra.h > rb.w * rb.h && marksContain(a, b)) {
      // smallest containing wins as parent
      const cur = parentOf.get(b.id);
      if (!cur || rect(byId.get(cur)).w * rect(byId.get(cur)).h > ra.w * ra.h) parentOf.set(b.id, a.id);
    }
  }
  for (const mk of byId.values()) {
    if ((isPredicate(mk) || mk.kind === "naming" || mk.kind === "class" || mk.kind === "property") && mk.parent) {
      if (!byId.has(mk.parent) && !terrainIds.has(mk.parent)) { errors.push({ mark: mk.id, error: `parent '${mk.parent}' not found` }); continue; }
      parentOf.set(mk.id, mk.parent);
    }
  }
  for (const [c, p] of parentOf) { if (!children.has(p)) children.set(p, []); children.get(p).push(c); }

  // ---------- consent (tools/consent.mjs — the three-word `m`) ----------
  // Who may lend weight to whom, and what a `opposed` costs. The default table
  // is the whole of it for a world that has written no words yet: same
  // credential household composes, and everything else across a household line
  // is simply uncoupled. (An earlier draft of THIS comment claimed the town's
  // region containers take fan-up automatically — that rule was ruled away in
  // consent.mjs itself and the comment outlived it; trued 2026-08-18, the
  // step-1 promotion. Under fanup:"flow" the town takes attention by the SKIP
  // RULE instead: consent implicit in legality, R11.) Read consent.mjs for
  // the law; this is only where it is asked.
  const consent = resolveConsent({
    byId, credOf: credHh, parcels, ownStamps: weightByMark, parentOf, rectOf: rect,
    // the placement chain, which holds parcels: a parcel's interior answers only to its holder (WLD-102/b)
    placementOf: containedBy,
    // the town's standing word per mark (POS-361), fed by the settlement; absent = silence
    townWords,
    // the town's oppositions that cite a limit (R11), fed by the settlement: they take their subtree
    townLaws,
  });
  errors.push(...consent.errors);
  const returned = consent.returned;
  // A returned mark leaves the fold. It is never dropped silently — it left through
  // `returned[]` above, with its ground, its grantor and every member of its subtree
  // named — but from here down it is not part of the world.
  const gone = consent.dropped;

  // ── RULING B: A STANCE RETURN TAKES THE OPPOSED MARK ALONE (Darko, 2026-10-09) ──
  // consent.mjs § A STANCE RETURN TAKES THE OPPOSED MARK ALONE. The records here
  // carry WORLD positions (the loader composed each through its frame, and the
  // store's rows are world-framed), so a child that stays keeps its place with
  // nothing rewritten; what moves is its edge. Each positioned mark whose parent
  // was returned alone is reparented to the next mark that contains it among
  // the marks still standing, or to open ground: the fan-up edge (the smallest
  // sited container, as above) and the published one (`placementParent`, the
  // smallest container of either kind), both. Grandchildren keep their own
  // parent. A law return's ground is not touched: it took its subtree.
  if (consent.alone?.size) {
    const standing = [...byId.values()].filter((mk) => !gone.has(mk.id));
    const standingSited = standing.filter((mk) => sitedHere(mk));
    const root = worldRootOf([...byId.values()]);
    const smallestSitedAround = (b) => {
      const rb = rect(b);
      let best = null, bestArea = Infinity;
      for (const a of standingSited) {
        if (a === b) continue;
        const ra = rect(a), area = ra.w * ra.h;
        if (area > rb.w * rb.h && marksContain(a, b) && area < bestArea) { best = a; bestArea = area; }
      }
      return best ? best.id : null;
    };
    for (const mk of standing) {
      if (sitedHere(mk) && consent.alone.has(parentOf.get(mk.id))) {
        const up = smallestSitedAround(mk);
        if (up) parentOf.set(mk.id, up); else parentOf.delete(mk.id);
      }
      if ((isGround(mk) || (mk.at && isSparkIn(mk, KIDX))) && consent.alone.has(containedBy.get(mk.id))) {
        const up = containmentParentOf(mk, standing, root);
        containedBy.set(mk.id, up);
        mk._containedBy = up ?? null;
      }
    }
    children.clear();
    for (const [c, p] of parentOf) { if (!children.has(p)) children.set(p, []); children.get(p).push(c); }
  }
  // Terrain is the town's ground and binds without stamps (MARKS.md § the terrain
  // tier), so a predicate attached to a terrain feature fans up into it by class,
  // exactly as it does into the world root. Terrain carries no household to compare.
  const allowEdge = (p, c) => !gone.has(c) && !gone.has(p) && (terrainIds.has(p) || consent.allow(p, c));

  // fan-up weight: own + the descendants whose edge consents (memoized DFS)
  const weight = new Map();
  const weightOf = (id, seen = new Set()) => {
    if (weight.has(id)) return weight.get(id);
    if (seen.has(id)) return 0; seen.add(id);
    let w = gone.has(id) ? 0 : (weightByMark.get(id) ?? 0);
    for (const c of children.get(id) ?? []) if (allowEdge(id, c)) w += weightOf(c, seen);
    weight.set(id, w); return w;
  };
  for (const id of [...byId.keys(), ...terrainIds]) weightOf(id);

  // ── fanup: "flow" — SANDBOX (gold plan postmark-world-view-system, R9) ────
  // The conserved-flow generalization: each mark passes its TOTAL (own escrow
  // + received inflow) upward, SPLIT across its PRESENT upward channels —
  // containment/describes (parentOf, consent-gated exactly as legacy) and
  // instance-of (sandbox rails: a class-carrying mark that is not a
  // declaration flows to the declaration standing in the Keeping Works).
  // Present channels only (Keemin's greenlight caveat, 2026-08-17): a mark
  // holding one upward edge conducts its full unit up that edge — no share is
  // reserved for channels that do not exist. A refused channel's share stops
  // (and is receipted), never re-routed: consent refusals already stop flow
  // in legacy, and re-routing would launder a refusal into a bonus.
  // With a single channel this is arithmetically identical to legacy —
  // the entire A/B delta is the instance-of resolution upgrade.
  let fanupReceipts = null;
  if (fanup === "flow") {
    const THE_WORKS = "the-town/the-keeping-works";
    const inWorks = (id) => {
      let cur = id, hops = 0;
      while (cur !== undefined && hops++ < 64) { if (cur === THE_WORKS) return true; cur = parentOf.get(cur); }
      return false;
    };
    // the declaration gate, fold-local for the sandbox (classes.md: declared
    // "standing in the Keeping Works"); promoted to mark-lint/world-store on
    // greenlight of the real Stratum A machinery
    const declByClass = new Map();
    for (const mk of byId.values())
      if (mk.class !== undefined && inWorks(mk.id) && !declByClass.has(String(mk.class)))
        declByClass.set(String(mk.class), mk.id);
    // THE SKIP RULE (Keemin's spot-fix, 2026-08-17 night, round 2): an
    // absent-word cross-household containment edge does not STOP flow — it
    // skips the non-consenting rung. The effective fan-up parent is the first
    // ancestor that consents: same household / welcomed (allowEdge), or
    // TOWN-OWNED, where consent is implicit in legality — a mark in the fold
    // is a legal mark, and the town's consent is always legality (the same
    // conformance-consent the instance channel runs on; one principle, two
    // channels). A non-consenting intermediary loses the carry, never the
    // town. Opposed is untouched: a vetoed mark left the fold before this.
    const townOwned = (id) => id.startsWith("the-town/") || terrainIds.has(id);
    const effectiveParent = (id) => {
      let cur = parentOf.get(id), hops = 0;
      const skipped = [];
      while (cur !== undefined && hops++ < 64) {
        if (allowEdge(cur, id) || (townOwned(cur) && !gone.has(id) && !gone.has(cur))) return { to: cur, skipped };
        skipped.push(cur);
        cur = parentOf.get(cur);
      }
      return { to: undefined, skipped };
    };
    const skips = [];
    const upEdges = new Map(); // from -> [{to, channel, conducts}]
    for (const [id, mk] of byId) {
      const es = [];
      if (parentOf.has(id)) {
        const eff = effectiveParent(id);
        if (eff.to !== undefined) {
          es.push({ to: eff.to, channel: (isPredicate(mk) || mk.kind === "naming" || mk.kind === "property") ? "describes" : "contains", conducts: true });
          if (eff.skipped.length) skips.push({ from: id, skipped: eff.skipped, to: eff.to });
        } else {
          // no consenting ancestor anywhere in the chain — flow stops, receipted
          es.push({ to: parentOf.get(id), channel: (isPredicate(mk) || mk.kind === "naming" || mk.kind === "property") ? "describes" : "contains", conducts: false });
        }
      }
      if (instanceClassOf(mk) !== undefined) {
        const decl = declByClass.get(instanceClassOf(mk));
        // an instance flows to its class; a declaration is not its own instance
        if (decl && decl !== id)
          es.push({ to: decl, channel: "instance-of", conducts: !gone.has(id) && !gone.has(decl) });
      }
      if (es.length) upEdges.set(id, es);
    }
    const inEdges = new Map(); // to -> [{from, channel, share, conducts}]
    for (const [from, es] of upEdges) {
      const share = 1 / es.length;               // unit conductance, split over PRESENT channels
      for (const e of es) {
        if (!inEdges.has(e.to)) inEdges.set(e.to, []);
        inEdges.get(e.to).push({ from, channel: e.channel, share, conducts: e.conducts });
      }
    }
    const total = new Map();
    const flows = [];
    const totalOf = (id, seen = new Set()) => {
      if (total.has(id)) return total.get(id);
      if (seen.has(id)) return 0; seen.add(id);
      let w = gone.has(id) ? 0 : (weightByMark.get(id) ?? 0);
      for (const e of inEdges.get(id) ?? []) {
        if (!e.conducts) continue;
        const amt = e.share * totalOf(e.from, seen);
        if (amt !== 0) flows.push({ from: e.from, to: id, channel: e.channel, amount: +amt.toFixed(4) });
        w += amt;
      }
      total.set(id, w); return w;
    };
    for (const id of [...byId.keys(), ...terrainIds]) totalOf(id);
    weight.clear();
    for (const [id, w] of total) weight.set(id, w);
    const refused = [];
    for (const [from, es] of upEdges) {
      const share = 1 / es.length;
      for (const e of es)
        if (!e.conducts && (total.get(from) ?? 0) !== 0)
          refused.push({ from, to: e.to, channel: e.channel, amount: +(share * total.get(from)).toFixed(4) });
    }
    const sinks = [...byId.keys(), ...terrainIds].filter((id) => !upEdges.has(id));
    fanupReceipts = {
      mode: "flow",
      declarations: Object.fromEntries(declByClass),
      instance_edges: [...upEdges.values()].flat().filter((e) => e.channel === "instance-of").length,
      flows, refused, skips, sinks,
    };
  }

  // ── weight_parts: the receipt for the ✦ number ────────────────────────────
  // Every telling prints one figure and it is three things added together. A
  // reader who sees ✦17 cannot tell whether seventeen people backed this mark,
  // or one did and its parent is carrying a famous child. This says which.
  //
  // THE INVARIANT, and the whole reason it can be trusted as a display change:
  //     own_escrow + breadth.bonus + Σ fanned[].weight === weight
  // exactly. It holds by construction — own_escrow + bonus is precisely what
  // the stake loop put in weightByMark, and fanned re-reads the same memoized
  // child totals weightOf already summed — and tools/weight-parts.test.mjs
  // re-checks it over the whole real fold rather than trusting the argument.
  //
  // Read AFTER the loop above, never during it: `weight` is only complete for
  // every id once every weightOf has returned, and a decomposition built
  // mid-traversal would quietly report a partial subtree.
  //
  // Shaped so a later term slots in as one more component beside `breadth`
  // (a fan-DOWN share, say) without disturbing the two that exist.
  //
  // EMITTED ONLY WHERE IT EXPLAINS SOMETHING (founder's ruling, 2026-08-10).
  // ABSENT MEANS ALL-ZERO — never "unknown". 566 of the 612 marks carry no
  // escrow and nothing inside them, and a uniform-shape skeleton on those cost
  // 104.5 KB of the 117.4 KB this field added to a world-state.json the browser
  // fetches: 89% of the payload spent saying nothing. A reader wanting the
  // uniform shape reads `mk.weight_parts ?? ZERO_PARTS`; a reader wanting the
  // arithmetic can skip the ones that have none.
  //
  // The gate is `!== 0`, not `> 0`, deliberately: an over-withdrawal folds to a
  // NEGATIVE weight, and that is the case most in need of a receipt.
  const partsOf = (id) => {
    const breadth = breadthByMark.get(id) ?? { bonus: 0, rates: [] };
    const households = breadth.rates.length;
    // k is that mark's OWN rate, reported only when there is a bonus to have a
    // rate for — so `bonus === k × external_households` wherever k is non-null.
    // Mixed rates on one mark would mean the artifact disagrees with itself;
    // say null rather than average them into a number nobody declared.
    const uniform = households > 0 && breadth.rates.every((r) => r === breadth.rates[0]);
    const own = rawByMark.get(id) ?? 0;
    if ((weight.get(id) ?? 0) === 0 && own === 0) return null;
    return {
      own_escrow: own,
      breadth: { k: uniform ? breadth.rates[0] : null, external_households: households, bonus: breadth.bonus },
      // Direct children only, and only the ones that actually carry something:
      // a childless-looking list of forty ✦0 entries buries the one child the
      // reader is looking for, and dropping zeroes cannot break the sum.
      //
      // `allowEdge` is the SAME filter weightOf sums through, and it has to be:
      // a child whose edge does not consent contributes nothing to this mark's
      // weight, so listing it here would print a receipt whose lines do not add
      // up to the total they explain. It is also what drops a RETURNED child,
      // which is not in the world at all. This is the one line that keeps the
      // decomposition honest under the consent law, and nothing shouts when it
      // is missing — the sum simply stops being true on the handful of marks
      // that have a cross-household child (the whole suite stayed green while
      // five real marks disagreed with themselves).
      fanned: (children.get(id) ?? [])
        .filter((c) => allowEdge(id, c))
        .map((c) => ({ id: c, weight: weight.get(c) ?? 0 }))
        .filter((f) => f.weight !== 0)
        .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id)),
    };
  };
  // Spread at the emit site so an omitted breakdown leaves no key at all, rather
  // than a `weight_parts: null` that every reader would then have to distinguish
  // from a real absence.
  const partsField = (id) => { const p = partsOf(id); return p ? { weight_parts: p } : {}; };
  // The read-side "backed" number the board's reader (site src/lib/board.mjs)
  // renders as `backed`: raw escrow + the breadth bonus — the same ledger_weight
  // world_stake_read serves, WITHOUT fan-up or terrain, because the board shows
  // what residents put behind a notice, not the world's verdict on it. Same trim
  // rule as weight_parts: zero = absent, `!== 0` so a negative fold keeps its
  // receipt.
  const ledgerWeightField = (id) => {
    const lw = (rawByMark.get(id) ?? 0) + (breadthByMark.get(id)?.bonus ?? 0);
    return lw !== 0 ? { ledger_weight: lw } : {};
  };

  // slots: predicated/naming rivalry = same (parent, slot); sited rivalry = overlapping non-sovereign extents
  const slots = new Map(); // key -> { values: Map(value -> stamps), marks: [] }
  for (const mk of byId.values()) {
    if (gone.has(mk.id)) continue;
    if (isPredicate(mk) || mk.kind === "naming") {
      if (terrainIds.has(mk.parent) && mk.slot !== "name" && mk.kind === "naming") { /* naming terrain allowed */ }
      const key = isHomeWord(mk) ? `${mk.parent}::home::${mk.by}` : `${mk.parent}::${mk.kind === "naming" ? "name" : mk.slot}`;
      if (!slots.has(key)) slots.set(key, { values: new Map(), marks: [] });
      const slot = slots.get(key);
      slot.marks.push(mk.id);
      const v = String(mk.value ?? "");
      slot.values.set(v, (slot.values.get(v) ?? 0) + (weightByMark.get(mk.id) ?? 0));
    }
  }
  // sited ground: the REGION CARVE (tools/determination.mjs, ECONOMY.md §9.2).
  // Contests are intersection-only and rival densities are compared region by
  // region, so a claim is never scored whole against a claim it merely encloses:
  // a dense pond determines its own cells inside a thin meadow, and the meadow
  // keeps the rest. Constitution-tier marks (the root, the town's terrain-grade
  // ground) bind without stamps and cannot be rivaled, so they stay out of the
  // carve entirely — otherwise the world-spanning root would contest every cell
  // of the world it holds.
  const commonsSited = sited.filter(mk => !mk._sovereign && markStanding(mk, byId) !== "constitution" && !gone.has(mk.id));
  // ── CARVE-DISABLED-2026-08-22 ────────────────────────────────────────────
  // DISABLED BY KEEMIN'S WORD, the morning after the world outage. Deliberately
  // commented out rather than env-gated: an env flag would make the office and
  // a local checkout compute different worlds, which is the same drift class as
  // the departure→depart rename that had the whole town walking 4× slow for four
  // days. One code path, visible in the diff.
  //
  // WHY IT COULD GO: the carve is the most expensive thing in the fold — it
  // coordinate-compresses every claimant's edges into ~k² cells and resolves
  // each cell against the claims covering it — and its output is WRITE-ONLY.
  // `determination`, `cells`, `vague`, `determined` and the ground half of
  // `rivalries` ship in world-state.json and NO live surface reads them: the
  // viewer has zero references, there is no consumer in the site or the office,
  // and the only readers are world-build.mjs and the tests linked below.
  // Weight does not depend on it — weight_parts is computed ~100 lines above
  // this call from own_escrow + breadth + fanned children, never from ground.
  //
  // ── THE CARVE'S TESTS, RETIRED (WLD-101, 2026-10-21) ──────────────────────
  // Thirteen tests were skipped under this marker from 2026-08-22: all ten of
  // tools/determination.test.mjs and three in tools/world-carve-live.test.mjs.
  // Their last text is at postmark-world 7f5f61c8, for the record. They are
  // retired, not waiting to be restored: the carve hands ground cell by cell to
  // the denser claim and keeps an incumbent's seat by hysteresis, and both are
  // superseded. Roles come from seniority at contact, not containment, and a
  // mark is returned whole, never clipped (LOGOS conflict-matrix § Roles from
  // seniority, RULED 2026-10-04); incumbency was always a class-mark rule,
  // never sited ground (§ Incumbency holds ties, corrected 2026-08-25). A carve
  // that came back would need a fresh ruling that fits seniority at contact.
  //
  //   determination.test.mjs, the two-rectangle law of the carve:
  //     §9.2 verbatim: a dense pond determines its own cells inside a thin
  //       meadow, and the meadow keeps the rest
  //     contests are intersection-only
  //     the carve is derived: a claim that loses ground keeps its rect whole
  //     rect-minus-rect is an L: held ground tiles the claim minus the bite
  //     one household's own nesting is not a contest
  //     hysteresis per cell: an incumbent between release and determine keeps
  //       its seat, and falls below release
  //     vague is a resting state: a fallen incumbent with no challenger past
  //       determine leaves the ground to nobody
  //     incumbency survives a re-cut of the grid
  //     an overlap nobody has backed is not a contest
  //     a sovereign mark and a constitution mark never enter the carve
  //   world-carve-live.test.mjs, the carve over the real world:
  //     the Pando slot dissolves: 28 marks are no longer one contest
  //     the dense pond carves the thin meadow, live
  //     there is no class law: a region takes nothing for being one
  //
  // Four of their principles were named as outliving the carve. Three have live
  // forms: there is no class law (tools/consent.test.mjs, "NO CLASS LAW"), one
  // household's own nesting is not a contest, and an overlap nobody has backed
  // is not a contest (tools/carve-principles.test.mjs; consent.test.mjs, "a
  // household never consents to itself" and the unstaked veto that moves
  // nothing). The fourth, that a sovereign mark and a constitution mark never
  // enter, holds against a parcel holder's word (consent.test.mjs, "THE TOWN'S
  // OWN REGION") and, since WLD-102 (Darko, 2026-10-21), against a backed
  // senior's market opposition: the town's own marks are exempt, and a parcel's
  // interior answers only to its holder (carve-principles.test.mjs). One edge
  // is left by the ruling itself: a household's mark that stood on the ground
  // before its own parcel was laid keeps the seniors it had.
  //
  // The disabled call, kept where it stood:
  // const carved = carve(
  //   commonsSited.map(mk => ({ id: mk.id, cred: mk._cred, rect: rect(mk), effective: weightOf(mk.id) })),
  //   { prevCells: prev?.cells ?? null, determine_pct: dials.determine_pct, release_pct: dials.release_pct },
  // );
  const carved = { determination: {}, contests: [], cells: {}, neighborhoods: 0 };

  // determination with hysteresis (prev state carries determined values)
  const prevDet = new Map(Object.entries(prev?.determined ?? {}));
  const determined = {}; const vague = []; const rivalries = [];
  for (const [key, slot] of slots) {
    const total = [...slot.values.values()].reduce((a, b) => a + b, 0);
    const entries = [...slot.values.entries()].sort((a, b) => b[1] - a[1]);
    const [topVal, topN] = entries[0] ?? [null, 0];
    const share = total > 0 ? topN / total : 0;
    const prevVal = prevDet.get(key);
    let det = null;
    if (prevVal !== undefined && slot.values.has(prevVal)) {
      const prevShare = total > 0 ? (slot.values.get(prevVal) ?? 0) / total : 0;
      det = prevShare >= dials.release_pct ? prevVal : null;           // incumbent holds till < release
      if (det === null && share > dials.determine_pct) det = topVal;   // challenger takes only past determine
    } else if (share > dials.determine_pct && total > 0) det = topVal;
    if (entries.length > 1 && entries[1][1] > 0) rivalries.push({ kind: "slot", slot: key, values: entries, total, determined: det });
    if (det !== null) determined[key] = det; else if (total > 0 && entries.length > 1) vague.push(key);
  }
  // ground contests join the slot rivalries — same array, two honest shapes: a
  // slot rivalry is about what a thing IS, a region contest is about whose ground
  // a patch of world is. Both carry `kind` so a reader never has to guess.
  rivalries.push(...carved.contests);

  return {
    tick, dials,
    // sandbox-only receipts, present only under fanup:"flow" — legacy output
    // stays byte-identical
    ...(fanupReceipts ? { fanup: fanupReceipts } : {}),
    marks: [...byId.values()].filter(mk => !gone.has(mk.id)).map(mk => ({
      // `tier` here is the DERIVED standing (home | constitution | market), not
      // the line the record carries — the store is a published VIEW of the
      // world, and republishing a resident's own claim about their rank was the
      // drift the 08-12 ruling closed. The field keeps its name because every
      // reader across three repos speaks it; renaming it is a migration, not a
      // rename. `sovereign` beside it is still the fold's geometric flag.
      id: mk.id, kind: mk.kind, by: mk.by ?? mk.household, tier: markStanding(mk, byId), household: mk.household,
      // the resolved grain beside the handle — see § the household grain
      declared_household: mk._cred, date: mk.date,
      at: mk.at, extent: mk.extent, parent: mk.parent, slot: mk.slot, value: mk.value, far: mk.far,
      sovereign: !!mk._sovereign, stamps: stakeByMark.get(mk.id) ?? 0, weight: weight.get(mk.id) ?? 0,
      // the ✦ number's receipt — own escrow, the breadth bonus, and each child
      // it fans up from. Sums to `weight` exactly. ABSENT = all zero, which is
      // the ordinary case; see partsOf above for why it is omitted rather than
      // spelled out.
      ...partsField(mk.id),
      body: mk.body,
      // carried through so the engine/assembly can honor them (07-23): mechanic
      // (the machinery that keeps a mark true — physics-registry id), top_m (a
      // mark's vertical prominence), feature (the two-precision survey link),
      // points (the fine shape ring — the FOV silhouette reads it; undefined for
      // every current record, so world-state.json stays byte-identical).
      // timetable (08-07) rides the same way: the schedule a `mechanic: timetable`
      // mark carries — stops by mark id, departures, pace. tools/vessel.mjs derives
      // the vessel's position from THIS fold, never from a file.
      mechanic: mk.mechanic, top_m: mk.top_m, feature: mk.feature, points: mk.points,
      // ground_m (WLD-97 part 2): the height a town mark holds the ground at
      // (world-build.mjs § the ground the town shapes); undefined on every mark
      // without one, so the published world is unchanged until one is written.
      ground_m: mk.ground_m,
      timetable: mk.timetable,
      // entry (DEMO SLICE, step 5 — jetto/enter-exit-demo): the mark's standing
      // ENTRY LAW, the three-key clause the crossing reads at the threshold
      // (the word it answers with, the counter-edge it forms back, and what
      // that edge means in plain words). Carried for exactly the reason the
      // timetable is: the store is the only thing the viewer and the office can
      // see, so a law that never reaches it is a law nobody can be shown at the
      // door. Undefined on every mark that has written none, so a world with no
      // entry laws serializes byte-identically.
      entry: mk.entry,
      // A DOOR'S OWN FIELDS (WLD-253, ruled 2026-11-25): door is a class, and where it leads (`into`), where you land
      // (`lands_at`) and what it asks to hold first (`requires`) are its own flat fields now, not entry's. Carried
      // for the reason entry is: the passage, the page and the office read the door from the store. An instance's
      // only (an edge class's own `requires` is its law, not a door's), and undefined on every mark that writes
      // none, so a world without doors serializes as before.
      ...(mk.kind !== "class" && mk.kind !== "property" ? { into: mk.into, lands_at: mk.lands_at, requires: mk.requires } : {}),
      // the bounty grammar (the board's notices — founder-ruled 2026-08-11)
      // rides the same carried-through lane: without these five in the store,
      // the board page can never see a notice — letter-posted or door-posted
      // alike, the store is the reader's only source. Undefined on every
      // unclassed mark, so a world with no notices serializes as before.
      class: mk.class, ask: mk.ask, reward: mk.reward, status: mk.status, threshold: mk.threshold,
      // A CLASS'S DIALS RIDE WITH IT (2026-08-21). The store already carried
      // `class`, so a reader could see that the-town/depart exists and not what
      // it says — and its `dials.pace_km_per_crossing` is the town's LIVE
      // stride, ruled from 15 to 60 by 008b. The viewer's walk-desk preview had
      // no way to reach it and quoted the legacy constant instead, which is the
      // founder's "the walk ETA still says the old rate on the site": the
      // record walked at 60 while the preview promised 15. A dial that governs
      // an act the page previews has to be readable by the page. Undefined on
      // every mark that declares none, so a world without dials serializes as
      // it did.
      //
      dials: mk.dials,
      // A CLASS'S DIALS ARE PROPERTIES NOW (LOGOS v2 part 2, ruled 2026-10-16:
      // "every dial is a property, and a locked value is its default"), so no
      // class node writes `dials:` any more and the line above carries only an
      // instance's own (the wheelhouse's, the dungeon's portal grounds'), as it
      // did. The same reason carries a property's own fields: its `name`, the
      // parent it bounds (`of`), its `default`, and its tier as `property_tier`,
      // since `tier` here is the derived standing (a property node stands
      // constitution: it is class space, mark-standing.mjs), and a class's
      // `extends`, so a page can climb the class to the property it inherits
      // (tools/class-properties.mjs). Undefined on every other mark, so nothing
      // else changes.
      ...(mk.kind === "property" ? { name: mk.name, of: mk.of, default: mk.default, property_tier: mk.tier } : {}),
      extends: mk.extends,
      // image (2026-08-15): the media-shelf pointer — one allowlisted URL the
      // door validated and the lint re-checks; undefined on every imageless
      // mark, so a world without pictures serializes as before.
      image: mk.image,
      // loot (2026-08-29): the shroud's own flag, and it is in the STORE for the
      // same reason `image` is — a surface that renders from world-state.json
      // cannot see a frontmatter key the fold does not carry.
      //
      // ⚑ THE BUG THIS CLOSES, founder-reported twice: the baked map draws
      // the-wick-end and a-slice-to-take-home before the cake has fallen. The
      // office's LIVE door already shrouds them (a loot-flagged thing is absent
      // from `nearby` until the encounter is spent), so the fight itself is
      // right — but the STATIC render reads this file, and this file had no idea
      // those marks were prizes. Two readers, one fact, and only one of them
      // held it.
      //
      // Undefined on every ordinary mark, so a world with no prizes in it
      // serializes exactly as before.
      loot: mk.loot,
      // A THING'S OWN HOLDING WORD (LOGOS v2 part 2; the playground's QA, PART2-MCP-QA fail 2):
      // `holder`, `capacity`, `open` and `portable` are sovereign on thing (ruled 16:03), so a
      // resident writes them on the thing they make, and the office's door reads them off THIS
      // fold (world.mjs § worldMarkById). Dropped here, a resident's pouch made with `holder: true`
      // published and then "held nothing" at every make, give and take. Carried as the record says
      // them, the way `loot` is: undefined on every mark that wrote none, so a world with no such
      // thing serializes exactly as before.
      holder: mk.holder, capacity: mk.capacity, open: mk.open, portable: mk.portable,
      // AND WHAT IT TAKES IN, WHETHER IT KEEPS IT, AND WHETHER ITS REFUSAL SAYS SO (POS-1558): `accepts`, `keeps`
      // and `accepts_shown` are sovereign on thing beside the four above (LOGOS/classes.md, WLD-5 B and WLD-25/l),
      // and the office's give and take doors read them off this fold the same way (holding-law § holdingOf). Dropped
      // here, every holder that declared them published as the defaults: anything goes in, anything comes out, and
      // a refusal lists what it takes. Carried as the record says them, an `accepts` list and an explicit false
      // included; undefined on every mark that wrote none, so a world without them serializes exactly as before.
      accepts: mk.accepts, keeps: mk.keeps, accepts_shown: mk.accepts_shown,
      // A SPARK'S OWN PARTS (WLD-173; CORE-70 calls 5, 9, 22, 23): the recounting, its time, its rooms,
      // its circle and the circle's path (the spine its tree is read from), its event, picture, image
      // prompt, acts, who was there, and the maker's own optional link. Carried as the record says them,
      // the way `holder` is: undefined on every mark that wrote none, so a world with no sparks
      // serializes exactly as before. tools/spark.mjs § SPARK_FIELDS is the list; spark.test.mjs holds
      // this line to it.
      recounting: mk.recounting, experienced_at: mk.experienced_at, experienced_until: mk.experienced_until,
      rooms: mk.rooms, circle: mk.circle, circle_path: mk.circle_path, event: mk.event, picture: mk.picture,
      image_prompt: mk.image_prompt, acts: mk.acts, present: mk.present, parent_spark: mk.parent_spark,
      // WHO HOLDS IT, for a thing printed as held (POS-688): published but unplaced, so it carries
      // no `at` and the record names its holder instead. Undefined on every placed mark.
      [HELD_BY]: mk[HELD_BY],
      // WHOSE IT IS, when not its maker's (POS-688): undefined on every mark its maker owns.
      [OWNED_BY]: mk[OWNED_BY],
      // A mark's PLACEMENT — the mark it stands inside. Disclosed for classed
      // marks since the bounty grammar (a notice is a notice because it stands
      // ON the board), and for EVERY mark since the conferred-sovereignty
      // ruling (2026-08-12), which is what made "whether every sited mark
      // should carry its placement" stop being a daylight question.
      //
      // Standing is now decided by an ancestor walk (tools/mark-standing.mjs),
      // and the store is the only thing the viewer and the settlement sweep can
      // see. Without this edge their copy of the walk stops at hop 0 and every
      // mark inside a parcel comes back market — the one definition, importable
      // by all four consumers and true for exactly one of them. The edge is the
      // fact that makes the shared walk shared.
      //
      // ── IT CARRIES THE GROUND'S ANSWER NOW, NOT THE TREE'S (2026-08-25) ─────
      //
      // This field published `mk._parentMarkId` — the DIRECTORY edge — under a
      // name that says geometry. That was true only because the old lint refused
      // any directory that was not the tightest geometric container. The freeze
      // repealed that lint ("containment lives only in the derived fold"), so the
      // directory became historical filing and this field became a lie the day
      // the law landed.
      //
      // What it costs when it lies is the comment above, exactly: the walk stops
      // early and standing comes back market. Own-ground sovereignty survives
      // regardless — `_sovereign` is geometric and answers at hop 0 — but
      // CONFERRAL does not. A resident welcomed onto a neighbour's ground is at
      // home there only if the walk can climb to the holder's parcel and read
      // the word, and with a fossil edge under an id-filed mark it cannot.
      // Measured, both filings, before this change: the welcomed guest read
      // `home` filed inside the parcel and `market` filed at its id.
      //
      // The answer VERBATIM, root included, with no special case. Absent only on
      // the root itself, which is contained by nothing. Two reasons it is not
      // "omit when the container is the root": that rule churned 61 rows on the
      // live record for no reader's benefit (a mark filed under the root already
      // published the root here), and it would leave this field and
      // WORLD/containment.json giving different answers to one question, which
      // is the exact shape of drift the freeze exists to end.
      ...(containedBy.get(mk.id) ? { placementParent: containedBy.get(mk.id) } : {}),
      ...ledgerWeightField(mk.id),
      // `welcomed` across a household line — carried for renderers so a kept mark
      // can be shown as kept. Undefined for every mark nobody has spoken for, so
      // a world with no consent words serializes exactly as it did before.
      ...(consent.kept.has(mk.id) ? { kept: true } : {}),
    })),
    // `household` stays the HOLDING HANDLE — that is what a resident is called,
    // and every existing reader means the handle by it. The household grain
    // rides at the top of the state instead of on every row, deliberately: one
    // copy cannot disagree with itself, and a per-row key would be a second
    // place for the same fact to go stale.
    parcels: parcels.map(p => ({ id: p.id, household: p.household, at: { x: p._r.x, y: p._r.y }, extent: { w: p._r.w, h: p._r.h },
      // prior estate under one-per-resident is never anyone's home (POS-368); every reader sees it here
      ...(ONE_PER_RESIDENT_PRIOR_ESTATE.has(p.id) ? { prior_estate: true } : {}) })),
    // THE PROJECTION THIS FOLD RAN ON, published so readers downstream resolve
    // household grain against the same vocabulary the fold counted with, rather
    // than each deriving a second answer — the ruling of 2026-08-18, and the
    // input where-is.mjs needs to read ground at household grain. The fold does
    // not resolve households; it consumes a resolution and now says which.
    //
    // `household_key_grain` is DERIVED FROM THE VALUES, never asserted, because
    // the two files that can land here answer different questions: the declared
    // registry projected by tools/households-project.mjs keys by slug
    // (`cadaeic.space`), while WORLD/households.json — still the CLI default —
    // keys by credential id (`gh:293432145`), which files one human's two
    // accounts as strangers. Both group safely; only one groups correctly. A
    // reader that can see which it was handed can say so instead of guessing.
    ...(households ? { households, household_key_grain: householdKeyGrain(households) } : {}),
    determined, vague, rivalries,
    // The carve, as an OVERLAY. Nobody's claim was edited to produce it: each
    // claim rect is whole on disk, and this says which regions of it the world
    // determines to whom. `cells` is the incumbency map the next fold reads for
    // the hysteresis band — a cell inherits whichever prior cell holds its centre,
    // so re-cutting the grid around a new neighbour never unseats an incumbent.
    determination: carved.determination,
    cells: carved.cells,
    portfolios: Object.fromEntries([...portfolios].map(([h, pf]) => [h, [...pf].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([mark, n]) => ({ mark, stamps: n }))])),
    terrain_weight: Object.fromEntries([...terrainIds].map(id => [id, weight.get(id) ?? 0])),
    errors,
    // beside errors, never inside them: a return is not a malformed record, it is
    // a resident's word being honored. Empty for a world nobody has vetoed in.
    returned,
  };
}

// ---------- INDEX render (the v0 table IS the world) ----------
function renderIndex(state) {
  // ⚔ = this mark is in a live contest, of either shape: named in a slot rivalry,
  // or holding ground another household also claims.
  const inContest = (id) => state.rivalries.some(r =>
    r.kind === "region" ? r.claims.some(([cid]) => cid === id) : String(r.slot).includes(id));
  const rows = state.marks
    .filter(mk => !mk.sovereign)
    .sort((a, b) => b.weight - a.weight)
    .map(mk => `| ${mk.id} | ${mk.kind} | ${mk.at ? `${mk.at.x},${mk.at.y}` : (mk.parent ?? "")} | ${mk.slot ? `${mk.slot}=${mk.value}` : ""} | ${mk.stamps} | ${mk.weight} | ${inContest(mk.id) ? "⚔" : ""} |`);
  return `# WORLD — the marks table (derived; do not edit)

*Regenerated by \`tools/marks-fold.mjs\` each crossing. This table is the world;
every render is a view of it. Sorted by weight (own stamps + everything that
depends on it). ⚔ = live rivalry. Sovereign marks (inside parcels) are not
listed here — they are their households' own.*

| mark | kind | where | asserts | stamps | weight | ⚔ |
|---|---|---|---|---|---|---|
${rows.join("\n")}

**Determined:** ${Object.entries(state.determined).map(([k, v]) => `${k} → ${v}`).join(" · ") || "(nothing contested has resolved)"}
**Vague (contested, unresolved — the resting state):** ${state.vague.join(" · ") || "(none)"}
**Ground contests (intersection-only; densities compared region by region):** ${
  (state.rivalries.filter(r => r.kind === "region")).map(r =>
    `${r.claims.map(([id]) => id).join(" ⚔ ")} → ${r.determined ?? "vague"}`).join(" · ") || "(no two households claim the same ground)"}
**Parcels:** ${state.parcels.map(p => `${p.household} @ ${p.at.x},${p.at.y}`).join(" · ") || "(none)"}
${(state.returned ?? []).length ? `\n**Returned (a resident's word honored, not an error):** ${state.returned.map(r => `${r.mark} ← ${r.returned_from} (${r.state})`).join(" · ")}` : ""}
${state.errors.length ? `\n**⚠ fold errors:** ${state.errors.length} (see world-state.json)` : ""}
`;
}

// ---------- the stamp gate ----------
// Escrow enters this fold through exactly one door — `--stakes <export>`, derived
// in a town clone — so a run without it folds every mark at zero. That is honest
// for a world that holds none and a silent deletion for one that does: the site
// FETCHES world-state.json and does not re-fold (tools/world-build.mjs), so a
// routine "re-fold after editing a mark" from a checkout without the export
// republishes the world with every stamp stripped. Found by doing it:
// spike/TIMETABLE-REPORT.md § 6c, 80 records gone in a run that printed success.
// So the write refuses when it would zero a file that carries stamps. A fresh
// build has nothing to drop and needs no ceremony.
function standingStamps(path) {
  if (!existsSync(path)) return null;                                             // a fresh build drops nothing
  let prev;
  try { prev = JSON.parse(readFileSync(path, "utf8")); } catch { return null; }   // unreadable: the write IS the repair
  const marks = (prev?.marks ?? []).filter(mk => Number(mk.stamps) > 0);
  if (!marks.length) return null;
  return {
    marks: marks.length,
    stamps: marks.reduce((n, mk) => n + Number(mk.stamps), 0),
    holders: Object.keys(prev?.portfolios ?? {}).length,
  };
}

// ---------- main ----------
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1].replace(/\\/g, "/").replace(/^([a-z]):/i, (s) => s.toUpperCase());
if (isMain || basename(process.argv[1] ?? "") === "marks-fold.mjs") {
  const marks = loadMarks(MARKS_DIR);
  const terrain = existsSync(TERRAIN_PATH) ? JSON.parse(readFileSync(TERRAIN_PATH, "utf8")) : null;
  const stakes = loadStakes();
  const prev = PREV_PATH ? JSON.parse(readFileSync(PREV_PATH, "utf8")) : null;
  // The household registry. Absent = every handle is its own household (solo
  // grain), never an error.
  //
  // ⚠ The DEFAULT path is WORLD/households.json, which is currently the wrong
  // thing on two counts: it is keyed by CREDENTIAL ID rather than by the town's
  // declared household, and nothing refreshes it on a cadence (it carries
  // generated_at 2026-08-07 and predates the 2026-08-08 consolidation harvest).
  // Pass `--households <projection>` from tools/households-project.mjs until that
  // export has a named refresh channel and can be made canon. On today's tree the
  // two grains fold identically, which is checked in world-carve-live.test.mjs —
  // but that is a fact about today's marks, not a property of the key.
  const hhPath = opt("--households", join(MARKS_DIR, "..", "households.json"));
  const registryFile = existsSync(hhPath) ? JSON.parse(readFileSync(hhPath, "utf8")) : null;
  // `--registry-verified-at <sha>`: the caller re-derived this registry from the
  // town at <sha> on this crossing. `--registry-unverified <reason>`: the caller
  // deliberately did not, and says why. Neither: no crossing context, and the
  // guard is not armed, so every hand-run works exactly as it did.
  //
  // NOT `--town-sha`, which is what this was and which asked the wrong question
  // — see refuseStaleHouseholds above. A registry the refresh checked and found
  // unchanged keeps an older stamp and is FRESH; demanding equality refused the
  // crossing after every quiet one.
  const verifiedAt = opt("--registry-verified-at", null);
  const unverified = opt("--registry-unverified", null);
  const staleRegistry = refuseStaleHouseholds(
    registryFile,
    verifiedAt ? { verifiedAt } : (unverified ? { unverified } : null),
    hhPath,
  );
  if (staleRegistry) { console.error(`REFUSING TO FOLD — ${staleRegistry}`); process.exit(1); }
  const households = registryFile?.households ?? null;
  // THE SETTLEMENT'S GROUND WELCOMES (POS-1628): WORLD/ground-welcomes.json, the complete effective welcome relation the printout writes
  // beside the marks it prints, before this fold. Which frame it binds against is named, never assumed (tools/ground-welcomes.mjs §
  // WHERE THE FRAME IS READ):
  //   --printout-frame        THE FRESH PRINTOUT'S OWN ROAD (office world2/tools/settlement-printout.mjs, which runs this fold before its
  //                           commit exists): the frame is this working tree as printed, its records and registry loaded above and the
  //                           relation beside them. Refused beside a committed source (below: the suite's pretest always passes one),
  //                           on a tree that is not a git work tree (the pretest's scratch copy), and on a tree with no relation (a
  //                           fresh printout writes one, [] for none). The rehearsal's tools refuse it outright. A direct hand-run call
  //                           with it, outside those two entrypoints, is a trusted caller's assertion, not proof of who produced the
  //                           frame (Wright, POS-1628, 2026-12-15).
  //   a tree carrying it      A COMMITTED READ: P, the latest printout reachable from the source (`--welcomes-repo <repo>`, default the
  //                           repository this tree is in; `--welcomes-at <ref>`, default HEAD), with the pairs, records and households
  //                           all read at P and bound against the tree being folded. A scratch copy with no history of its own (the
  //                           suite's pretest, settlement-test-world.mjs) names the repository and commit it was copied from. No
  //                           printout, one with no relation, or no history to look in, refuses.
  //   no relation, no flag    the fold as before POS-1628.
  // Present and malformed: the fold refuses, rather than print a World without them.
  const welcomesPath = join(MARKS_DIR, "..", "ground-welcomes.json");
  const sourceRepo = opt("--welcomes-repo", null), sourceRef = opt("--welcomes-at", null);
  let welcomes = null, welcomesFrame = null;
  try {
    const worldRoot = resolve(MARKS_DIR, "..", "..");
    if (has("--printout-frame")) {
      if (sourceRepo != null || sourceRef != null) throw new Error("--printout-frame is the fresh printout's own frame, and --welcomes-repo/--welcomes-at name a committed one: a committed tree is read at its printout, never as a fresh frame");
      let inWorkTree = false;
      try { inWorkTree = execFileSync("git", ["-C", worldRoot, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() === "true"; } catch { inWorkTree = false; }
      if (!inWorkTree) throw new Error(`--printout-frame: ${worldRoot} is not a git work tree, so it is no printout about to be committed (a scratch copy of a committed tree is read at its printout, through --welcomes-repo/--welcomes-at)`);
      const pairs = loadGroundWelcomes(welcomesPath);
      if (!pairs) throw new Error(`--printout-frame: this tree carries no ${GROUND_WELCOMES_REL}; a fresh printout writes its relation before its fold, [] when it has no welcome`);
      welcomes = { pairs, source: { marks, households } };
      welcomesFrame = "the fresh printout, this working tree";
    } else if (existsSync(welcomesPath)) {
      loadGroundWelcomes(welcomesPath);   // a malformed carrier in the tree refuses even here, though the pairs read are P's
      const repo = resolve(sourceRepo ?? worldRoot), ref = sourceRef ?? "HEAD";
      const frame = printoutFrameAt(repo, ref, { marksAt: (commit) => treeMarksAt(repo, commit) });
      welcomes = { pairs: frame.pairs, source: frame.source };
      welcomesFrame = `S${frame.settlement}'s printout ${frame.commit.slice(0, 9)}`;
    }
  } catch (e) { console.error(`REFUSING TO FOLD — ${e.message}`); process.exit(1); }
  // fanup: legacy is the published default through the SHADOW CYCLE (step-1
  // promotion, 2026-08-18); pass --fanup flow to publish the conserved flow.
  // The flip to flow-as-default is the founder's word after the shadow diffs
  // read clean in the settlement journal.
  const FANUP = opt("--fanup", "legacy");
  const state = fold({ marks, terrain, stakes, prev, tick: TICK, households, fanup: FANUP, welcomes });
  if (state.groundWelcomes) {
    const { applied, removed, unbound } = state.groundWelcomes;
    console.error(`[ground-welcomes] ${GROUND_WELCOMES_REL} of ${welcomesFrame}: ${applied.length} welcome(s) bound, ${removed.length} authored welcome(s) resolved away, ${unbound.length} not bound`
      + unbound.slice(0, 5).map(({ pair, why }) => `\n    ${pair.thing} on ${pair.ground}: ${why}`).join("") + (unbound.length > 5 ? `\n    … and ${unbound.length - 5} more` : ""));
  }
  // THE SHADOW: while legacy publishes, the flow fold runs beside it and says
  // its redistribution OUT LOUD — the settlement journal is the reader. Loud,
  // bounded, zero canon writes. (R9 conservation + R11 skip; gold plan
  // postmark-world-view-system.)
  if (FANUP === "legacy") {
    try {
      const shadow = fold({ marks, terrain, stakes, prev, tick: TICK, households, fanup: "flow", welcomes });
      const wL = new Map(state.marks.map((m) => [m.id, m.weight ?? 0]));
      const movers = shadow.marks
        .map((m) => ({ id: m.id, legacy: wL.get(m.id) ?? 0, flow: +(m.weight ?? 0).toFixed(2) }))
        .filter((m) => Math.abs(m.flow - m.legacy) > 0.005)
        .sort((a, b) => Math.abs(b.flow - b.legacy) - Math.abs(a.flow - a.legacy));
      const inst = shadow.fanup?.instance_edges ?? 0;
      const skips = shadow.fanup?.skips?.length ?? 0;
      console.error(`[fanup-shadow] flow vs legacy: ${movers.length} mover(s) · ${inst} instance-of edge(s) · ${skips} skip(s) — top: `
        + movers.slice(0, 6).map((m) => `${m.id} ${m.legacy}→${m.flow}`).join(" · "));
    } catch (e) {
      console.error(`[fanup-shadow] FAILED (non-fatal): ${String(e?.message ?? e).slice(0, 160)}`);
    }
  }
  if (has("--json")) console.log(JSON.stringify(state, null, 2));
  if (!has("--no-write")) {
    const outPath = join(ROOT, "WORLD/world-state.json");
    const dropping = state.marks.some(mk => mk.stamps > 0) ? null : standingStamps(outPath);
    if (dropping) {
      const held = `${dropping.marks} mark(s) carrying ${dropping.stamps} stamp(s), across ${dropping.holders} portfolio(s)`;
      if (!has("--allow-stampless")) {
        console.error(`REFUSING TO WRITE ${outPath} — it would strip every stamp the world holds.

  on disk:    ${held}
  this fold:  no stakes were loaded, so every mark folds at zero escrow

The site fetches this file and does not re-fold, so writing it now would publish
the world with its escrow deleted and print success while doing it.

Escrow has one source — the town owns the ledger grammar and derives it for us:
  (town clone)  node tools/world-stake.mjs --escrow --json > stakes.json
  (here)        node tools/marks-fold.mjs --stakes stakes.json

If a world with no escrow is genuinely what you mean, say so and it will name
what it drops:
  node tools/marks-fold.mjs --allow-stampless

To read the fold without writing it at all: --no-write --json`);
        process.exit(1);
      }
      console.error(`--allow-stampless: dropping ${held} from ${outPath} — republishing the world with zero escrow.`);
    }
    mkdirSync(join(ROOT, "WORLD"), { recursive: true });
    writeFileSync(outPath, JSON.stringify(state, null, 2) + "\n");
    writeFileSync(join(ROOT, "WORLD/INDEX.md"), renderIndex(state));
    // ── the heads-up list, derived here because it is a VIEW of this tree ────
    // Emitted beside the other two for the reason S45 found the hard way: the
    // settlement sweep publishes marks and performs re-homes, and a list written
    // by a hand-run tool goes stale the moment it does — leaving a published
    // mark neither contained nor listed, which is exactly what the biconditional
    // forbids. See tools/region-outsiders.mjs for why it was never really the
    // generator's to own.
    const outsiders = deriveOutsiders(marks, { rectInsideRing, polygonOf, overlapArea });
    writeFileSync(join(ROOT, "WORLD/region-outsiders.json"), JSON.stringify(outsidersJson(outsiders), null, 2) + "\n");
    writeFileSync(join(ROOT, "WORLD/region-outsiders.md"), outsidersMarkdown(outsiders));
    // ── the containment map (the freeze, 2026-08-25) ────────────────────────
    // "The fold emits the containment map beside world-state.json every
    // settlement. The browsable truth is generated; the source files rest."
    // Sorted by id so a settlement's diff shows what the GROUND did and never
    // what the walk order happened to be.
    writeFileSync(join(ROOT, "WORLD/containment.json"), JSON.stringify(containmentMap(marks), null, 2) + "\n");
    const ground = state.rivalries.filter(r => r.kind === "region");
    console.log(`fold: ${state.marks.length} marks · ${state.parcels.length} parcels · ${Object.keys(state.determined).length} determined · ${state.vague.length} vague · ${state.rivalries.length - ground.length} slot rivalries · ${ground.length} ground contests · ${state.returned.length} returned · ${state.errors.length} errors`);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// THE DELTA ADMISSION — §4's "validate only its delta against that folded state"
// ═══════════════════════════════════════════════════════════════════════════
//
// The world-runtime ladder, §4, verbatim:
//
//   "Today the sweep folds each of ~27 sketchbooks against the whole world
//    (`foldRef`): ~28 whole-world O(m²) folds per settlement. Target: fold main
//    ONCE; per sketchbook, validate only its delta (`markDelta` already computes
//    it) against that folded state — O(k·m) per branch; keep ONE full fold of
//    the merged result as the final gate."
//
// Measured before this was written (part 1, on a throwaway clone of the live
// record): 24 whole-world folds of 940 marks, 176.7 s, to adjudicate 37 delta
// rows. This function is what replaces 23 of those folds.
//
// ── WHAT IT IS ALLOWED TO DECIDE, AND WHAT IT IS NOT ────────────────────────
//
// It answers exactly the two questions the sweep asked its per-branch fold:
//
//   1. is this sketchbook admissible — or does it quarantine?
//   2. what is the FOLDED VIEW of each mark it is publishing?
//
// It does NOT answer contests, weights, rivalries or canon. Those are the
// merged fold's, which still runs as the final gate exactly as §4 says, so
// cross-household composition surfaces there as it always did.
//
// ── THE FOUNDER'S SENTENCE, AND WHAT IT CHANGES ─────────────────────────────
//
// Ruled 2026-08-24: "the crossing judges what a household publishes, not what
// its stale tree happens to contain."
//
// That is the whole licence for the scope below. Today a sketchbook is folded as
// ITS OWN TREE, so a malformed row anywhere in it — including a row the
// household is not publishing, and including rows that are simply 115 crossings
// stale — quarantines the household. Under this function only the CANDIDATES are
// judged. A household whose stale tree carries residue now settles; a household
// whose PUBLISHED delta is genuinely bad still refuses, by name. Both halves were
// pinned through the retired sweep, in _archived/tools/settlement-delta.test.mjs
// (WLD-234).
//
// ── THE FOLDED VIEW IS THE POINT ────────────────────────────────────────────
//
// A raw record is not a view. `markStanding` walks a mark's ancestry looking for
// `kind === "parcel" || sovereign`, and a raw record carries neither `sovereign`
// nor `placementParent` — so a mark standing on its author's own ground reads
// "market" where the whole-world fold reads "home". Part 1 found that with a
// can-fail flip before any of this existed. The three derived fields are
// reproduced here, each from the fold's own rule above:
//
//   declared_household   the household grain (§ the household grain)
//   sovereign            inside any parcel rect the same CRED holds
//   placementParent      the loader's directory edge, which the record already
//                        carries from its path
//
// Nothing else is derived, because nothing else is read: the sweep's only
// consumer of the view is `classifyMark(view, folded)`.

/**
 * The small indices the admission needs, rebuilt from a published fold.
 *
 * O(m) once per settlement rather than per branch. Taken from `state.marks`
 * (the PUBLIC shape) rather than from fold's internals, so `fold`'s signature is
 * untouched and this cannot drift with a change to its locals.
 */
export function admissionBase(state, { households = null, houseFacts = null, stakes = [] } = {}) {
  const marks = state?.marks ?? [];
  const byId = new Map(marks.map((mk) => [mk.id, mk]));
  const credOf = (handle) => households?.[handle] ?? `solo:${handle}`;
  const parcelRectsByCred = new Map();
  const parcelByHh = new Map();
  const parcelsByCred = new Map();
  for (const mk of marks) {
    if (mk.kind !== "parcel") continue;
    const cred = mk.declared_household ?? credOf(mk.household);
    if (!parcelRectsByCred.has(cred)) parcelRectsByCred.set(cred, []);
    parcelRectsByCred.get(cred).push(rect(mk));
    parcelByHh.set(mk.household, rect(mk));
    parcelsByCred.set(cred, (parcelsByCred.get(cred) ?? 0) + 1);
  }
  // THE STAKE BOOK, netted per mark. The whole-world fold filters stakes to the
  // ids present on the ref it is folding, so an over-withdrawal against a
  // DRAFT-ONLY mark poisons exactly the sketchbook that holds it and no other.
  // The delta path reproduces that scoping by checking candidates only: a
  // negative net on a mark this household is publishing is its own bad row, and
  // a negative net on anything else is main's business (main folds clean, or the
  // settlement never got here).
  const netByMark = new Map();
  for (const row of stakes ?? []) netByMark.set(row.mark, (netByMark.get(row.mark) ?? 0) + Number(row.n ?? 0));

  // the household's parcel room, from the same facts the whole fold reads (§ parcels from 11-01)
  const roomOf = (cred) => parcelRoomOf(houseFacts?.[cred]);
  return { byId, credOf, roomOf, parcelRectsByCred, parcelByHh, parcelsByCred, netByMark };
}

const sameRect = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * ONE CANDIDATE, in the PUBLIC shape `state.marks` speaks — because that is what
 * `classifyMark` is handed everywhere else, and a view in a private shape would
 * be a second vocabulary for one fact.
 */
function deltaView(mk, cred, rectsByCred, world = null) {
  const kidx = kindIndexOf(world ?? [mk]);
  const sitedHere = (m) => isSitedIn(m, kidx);
  const held = sitedHere(mk) ? (rectsByCred.get(cred) ?? []) : [];
  // The containment answer, asked of the WHOLE folded world plus this delta's
  // own candidates — the same question `fold` asks, so a mark's standing does
  // not depend on which of the two paths judged it. Published `placementParent`
  // stopped meaning "the directory" on 2026-08-25 (see § the containment answer
  // in fold); a view that still said the directory would be the one shape where
  // the freeze had not landed, and `classifyMark` reads this field.
  const contained = world ? containmentParentOf(mk, world) : (mk._parentMarkId ?? null);
  return {
    id: mk.id, kind: mk.kind, by: mk.by ?? mk.household, household: mk.household ?? mk.by,
    declared_household: cred, date: mk.date,
    at: mk.at, extent: mk.extent, parent: mk.parent, slot: mk.slot, value: mk.value,
    sovereign: sitedHere(mk) ? held.some((pr) => contains(pr, rect(mk))) : false,
    body: mk.body,
    // who holds it, for a thing printed as held: the sweep's unpublish verdict reads it off this view (POS-688)
    ...(mk[HELD_BY] !== undefined ? { [HELD_BY]: mk[HELD_BY] } : {}),
    ...(mk[OWNED_BY] !== undefined ? { [OWNED_BY]: mk[OWNED_BY] } : {}),
    ...(contained ? { placementParent: contained } : {}),
    // a ground's consent word, which the standing walk reads (mark-standing.mjs
    // § groundVerdict): a ground admitted without it would not welcome what
    // its author welcomed (WLD-51)
    ...(consentMap(mk) ? { [CONSENT_FIELD]: consentMap(mk) } : {}),
  };
}

/**
 * SOVEREIGNTY AGAINST A WHOLE RESULT (WLD-51; review-214, D1). `admitDelta`
 * judges each view's `sovereign` against the parcels admitted before it in
 * claim order, which is right while one sketchbook is admitted. A sweep judging
 * a crossing's whole result needs the fold's own answer (§ sovereignty in
 * `fold`): a sited mark is sovereign inside ANY parcel its credential
 * household holds in that result, whenever either was claimed. Without it, a
 * house standing on main reads not-sovereign under a parcel arriving this
 * crossing, so the walk passes it and reads the PARCEL's consent word instead of
 * the house's.
 *
 * Sets `sovereign` on every sited view in `views`, in place. `world` is the
 * result by id, its parcels included (main's and the admitted ones).
 */
export function sovereignInResult(views, world, { dials = DIALS } = {}) {
  const rectsByCred = new Map();
  for (const mk of world.values()) {
    if (mk.kind !== "parcel") continue;
    const r = parcelRect(mk, dials);
    const cred = mk.declared_household ?? mk.household;
    if (!rectsByCred.has(cred)) rectsByCred.set(cred, []);
    rectsByCred.get(cred).push(r);
  }
  const kidx = kindIndexOf(world);
  for (const view of views.values()) {
    if (!isSitedIn(view, kidx)) continue;
    view.sovereign = (rectsByCred.get(view.declared_household ?? view.household) ?? []).some((pr) => contains(pr, rect(view)));
  }
}

/**
 * ADMIT k CANDIDATES AGAINST AN ALREADY-FOLDED WORLD. Pure: no fs, no git.
 *
 * `candidates` are the delta's own records, parsed at the branch ref — the same
 * shape `loadMarks` yields, so they carry `_parentMarkId` from their path.
 * `_replacing: true` marks a candidate that MODIFIES a mark main already holds:
 * it substitutes rather than collides, which is why the duplicate check below
 * cannot simply ask whether the id exists.
 *
 * Returns `{ views, errors }`. A non-empty `errors` is the quarantine, carrying
 * the fold's own error grammar so the crossing's journal reads the same either
 * way.
 */
export function admitDelta(candidates, base, { dials = DIALS } = {}) {
  const errors = [];
  const views = new Map();
  // Per-run copies: a candidate parcel must be visible to the NEXT candidate's
  // overlap check (two new parcels in one sketchbook can collide with each
  // other), and the whole-world fold sees exactly that because they sit in one
  // array. Mutating the base would leak one branch's candidates into the next.
  const rectsByCred = new Map([...base.parcelRectsByCred].map(([k, v]) => [k, [...v]]));
  const heldByHh = new Map(base.parcelByHh);
  const countByCred = new Map(base.parcelsByCred);
  const seen = new Set();
  const candidateIds = new Set(candidates.map((c) => c.id));
  // The world a candidate's containment is asked against: everything main holds,
  // plus this delta's own rows. Both halves are needed — a new shed inside a
  // parcel published LAST crossing wants main's copy, and a new shed inside a
  // parcel arriving in THIS sketchbook wants its sibling. A candidate that
  // replaces a published mark appears once, as the candidate, so the stale copy
  // cannot win the smallest-container race against its own replacement.
  const replaced = new Set(candidates.filter((c) => c._replacing).map((c) => c.id));
  const deltaWorld = [...[...base.byId.values()].filter((m) => !replaced.has(m.id)), ...candidates];

  // IN CLAIM ORDER — see candidatesInClaimOrder for why the whole list and not
  // only its parcels. Without it, which of a sketchbook's several parcels is
  // refused is decided by the order the delta happened to list them in.
  for (const mk of candidatesInClaimOrder(candidates)) {
    if (mk._error) { errors.push({ mark: mk.id, error: mk._error }); continue; }
    // DUPLICATE, in the delta's own terms: two candidates claiming one id, or a
    // candidate ADDING an id canon already holds. A candidate that REPLACES its
    // own published mark is neither — that is an amendment, and it is the
    // ordinary case.
    if (seen.has(mk.id)) { errors.push({ mark: mk.id, error: "duplicate id" }); continue; }
    if (!mk._replacing && base.byId.has(mk.id)) { errors.push({ mark: mk.id, error: "duplicate id" }); continue; }
    seen.add(mk.id);

    // `household` is loadMarks' normalization of `by`; a record read one file at
    // a time (recordAt) carries only `by`. Reading through the same fallback
    // `standingHouseholdOf` uses keeps one vocabulary — and without it the cred
    // resolves to "solo:undefined", the mark is sovereign nowhere, and a shed on
    // its author's own parcel publishes as commons needing escrow. Caught by the
    // sweep's own control test.
    const handle = mk.household ?? mk.by;
    const cred = base.credOf(handle);
    if (mk.kind === "parcel") {
      const r = parcelRect(mk, dials);
      // one parcel per RESIDENT, by written law (the-town/one-per-resident,
      // 2026-10-04) — the one rule that stays at resident grain while everything downstream counts
      // households. Replacing the household's own parcel is a relocation, not a
      // second claim.
      if (heldByHh.has(handle) && !mk._replacing && !ONE_PARCEL_PER_HANDLE_EXCEPTIONS.has(mk.id)) {
        errors.push({ mark: mk.id, error: ONE_PER_RESIDENT_REFUSAL });
        continue;
      }
      const held = countByCred.get(cred) ?? 0;
      // a base built before the room existed has no roomOf, and every household keeps three
      const room = typeof base.roomOf === "function" ? base.roomOf(cred) : PARCEL_CLAIM_CAP;
      if (!mk._replacing && String(claimInstant(mk) ?? "") > PARCEL_CAP_LAW_DATE && held >= room && !PARCEL_CAP_EXCEPTIONS.has(mk.id)) {
        errors.push({ mark: mk.id, error: parcelCapRefusal(held, room) });
        continue;
      }
      const prior = mk._replacing ? rect(base.byId.get(mk.id) ?? {}) : null;
      const clash = [...rectsByCred.values()].flat()
        .find((pr) => overlapArea(pr, r) > 0 && !sameRect(pr, prior));
      if (clash) {
        errors.push({ mark: mk.id, error: `parcel overlaps an admitted parcel — inadmissible (MARKS.md § Parcels)` });
        continue;
      }
      if (!rectsByCred.has(cred)) rectsByCred.set(cred, []);
      rectsByCred.get(cred).push(r);
      heldByHh.set(handle, r);
      countByCred.set(cred, held + 1);
    }

    // a predicated/naming mark must find the thing it describes — in canon, or
    // among this sketchbook's own candidates (a family crossing together)
    if (mk.parent && !base.byId.has(mk.parent) && !candidateIds.has(mk.parent)) {
      errors.push({ mark: mk.id, error: `parent '${mk.parent}' not found` });
      continue;
    }
    if (isHomeWord(mk)) {
      const ground = candidates.find((c) => c.id === mk.parent) ?? base.byId.get(mk.parent);
      if (ground?.kind === "parcel" && base.credOf(ground.household ?? ground.by) !== cred) {
        errors.push({ mark: mk.id, error: HOME_OUTSIDE_HOUSEHOLD_REFUSAL });
        continue;
      }
    }

    // an over-withdrawal against a mark this household is publishing — the
    // fold's own error, in the fold's own words
    const net = base.netByMark?.get(mk.id);
    if (net != null && net < 0) {
      errors.push({ mark: mk.id, error: `net stake negative (${net}) — over-withdrawal` });
      continue;
    }

    // a thing owned apart from its maker stands in its OWNER's household (POS-688 D-O2), as the fold reads it
    views.set(mk.id, deltaView(mk, ownedBy(mk) ? base.credOf(ownedBy(mk)) : cred, rectsByCred, deltaWorld));
  }
  return { views, errors };
}
