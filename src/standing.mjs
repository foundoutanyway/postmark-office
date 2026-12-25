// standing.mjs — the doors learn standing (the audit era's office half).
//
// THE ACT THIS ENFORCES. The Registrar's lane flipped from a pre-merge gate to
// a post-drain audit (POS-44, the founder's ruling of 2026-08-24): the gate
// could refuse an arrival before it landed, the audit cannot, so it can suspend
// one after. That suspension is a dated line in the town repo's
// `tools/standing-ledger.md`, written by `tools/registrar-audit.mjs`, and until
// this file it bound the PR LANE ONLY — the witness read it and the doors did
// not. A quarantined resident could still send_letter, update_home,
// update_window, stake_vote, world_note: every door the town has.
//
// ── READS ARE NEVER SUSPENDED ──────────────────────────────────────────────
//
// The law, in the ledger's own terms: a suspension the resident cannot read is
// a deletion the town will not admit to. Quarantine suspends CERTIFICATION AND
// THE WRITE DOORS and nothing else. A suspended resident keeps every page,
// letter and stamp they ever had, and — the operative half — keeps being able
// to READ them, their mail, and above all the reason. So this module is wired
// only where a call is already known to be write-shaped, and it is a property
// of the placement rather than a flag anyone can get wrong.
//
// ── WHERE THE LEDGER LIVES (POS-347, Darko 2026-10-04) ──────────────────────
//
// IN THE STORE: `standing_acts` (migration 060), one row per act in the order
// the acts were written. The store is the record and every reader reads it:
// the write doors ask it per call (one indexed read over the key's handles), so
// a Registrar's lift lands at the next call, never at a pull or a restart.
//
// The Registrar writes through ONE office act, `household { do: "standing" }`
// (src/standing-door.mjs), which appends the row and renders the town's
// `tools/standing-ledger.md` from the store in the same pen commit. The file is
// an EXPORT (tools/standing-drain.mjs). It stays where it is, in `tools/` and
// not `WHITE_PAGES/`, because the town's PR witness still reads it until
// POS-348 moves that reader too, and the reason it lives outside the overlay
// (town `tools/registrar-audit.mjs § where the ledger lives`) still holds for
// the witness. Git stays an entrance: a line committed to the file by hand is
// adopted into the store (source `git`) at the next drain.
//
// ABSENT IS THE ORDINARY CASE. No rows means nobody has ever been suspended,
// and an office not pointed at the record at all (a test, a dev box) has no
// record in which anyone could be. A record that is pointed at and cannot be
// read is not that case, and the gate says so rather than answer "clear".
//
// ── THE GRAMMAR IS STILL THE TOWN'S, AND MOVES IN LOCKSTEP ─────────────────
//
// `parseStandingLine`, `formatStandingLine`, `foldStanding` and `bounceSentence`
// below are the town's own (tools/registrar-audit.mjs), carried across rather
// than imported. Every row carries its ledger `line`, the export is those lines,
// and the witness parses them with the town's copy, so the GRAMMAR still has two
// homes. If the line shape changes town-side, it changes here in the same
// commit — and `parseStandingLine` is the only place that knows it.

import { standingForHandles } from "./standing-store.mjs";
import { REPORT_CLASS } from "./reports.mjs";
import { actSpan } from "./read-timing.mjs"; // POS-1110: the standing gate's wait, timed under the act's request (measurement only)

export const STANDING_LEDGER_PATH = "tools/standing-ledger.md";

// ── the grammar ─────────────────────────────────────────────────────────────
//
// `- <date> · <act> · <handle> · by: <who>[ · founder-word: <verbatim>] ·
// reason: <text>`. `reason:` is TERMINAL and `·`-free, because the separator is
// the parse: a field that may contain it must be last.

const LINE_RE =
  /^- (\d{4}-\d{2}-\d{2}) · (quarantine|lift|revoke) · ([a-z0-9][a-z0-9-]*) · by: ([^·\n]+?)(?: · founder-word: ([^·\n]+?))? · reason: ([^·\n]+)$/;

export const ACTS = Object.freeze(["quarantine", "lift", "revoke"]);
export const STANDING_HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const looksLikeAct = (line) => /^- \d{4}-\d{2}-\d{2} · (quarantine|lift|revoke) /.test(line.replace(/\r$/, ""));

/** One ledger line → a record, or null if it is not an act line at all. */
export function parseStandingLine(line) {
  const m = LINE_RE.exec(String(line ?? "").replace(/\r$/, ""));
  if (!m) return null;
  return {
    date: m[1], act: m[2], handle: m[3],
    by: m[4].trim(),
    founderWord: m[5] === undefined ? null : m[5].trim(),
    reason: m[6].trim(),
    line: String(line).replace(/\r$/, ""),
  };
}

/** A record → its ledger line (the town's formatStandingLine, verbatim). */
export function formatStandingLine({ date, act, handle, by, founderWord = null, reason }) {
  const fw = founderWord ? ` · founder-word: ${founderWord}` : "";
  return `- ${date} · ${act} · ${handle} · by: ${by}${fw} · reason: ${reason}`;
}

/**
 * History in, geography out — file order IS the append order, and the append
 * order is the truth.
 *
 * A line that LOOKS like an act but does not parse is never skipped in silence.
 * This is a ledger about whether people are allowed to speak; a malformed row
 * here could be a quarantine nobody can see, so it comes back in `unparsed`.
 *
 * WHAT THE DOORS DO WITH `unparsed`: NOTHING, and that is parity rather than an
 * oversight. The town's `witnessRefusal` folds and judges the same way — an
 * unreadable line binds nobody at either lane, so a malformed quarantine fails
 * OPEN at the doors. The containment is upstream and belongs there: `planAct`
 * refuses to append any new act while the ledger holds a line its own grammar
 * cannot read ("the current standing is not knowable"), and the audit's
 * listings print every one of them. A gate that failed CLOSED on a typo would
 * shut the whole town's write doors on one bad character.
 */
export function foldStanding(text) {
  const standing = new Map();
  const unparsed = [];

  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/\r$/, "");
    const rec = parseStandingLine(line);
    if (!rec) {
      if (looksLikeAct(line)) unparsed.push(line);
      continue;
    }
    standing.set(rec.handle, standingOfRecord(rec));
  }
  return { standing, unparsed };
}

/**
 * One act's record → the standing it leaves its handle in. The one build, for
 * the file fold above and the store fold (src/standing-store.mjs § foldRecords).
 */
export function standingOfRecord(rec) {
  return {
    state: rec.act === "lift" ? "clear" : rec.act === "revoke" ? "revoked" : "quarantined",
    since: rec.date, by: rec.by, reason: rec.reason, founderWord: rec.founderWord, line: rec.line,
  };
}

/** Suspended = the write doors are shut. `clear` and "never mentioned" are both open. */
export const isSuspended = (rec) => Boolean(rec) && (rec.state === "quarantined" || rec.state === "revoked");

/**
 * The current standing of one handle, from the store: a record, or null when
 * nothing was ever said (or the office is not pointed at a record). THROWS
 * when the record is pointed at and cannot be read: the caller decides what an
 * unreadable standing means at its door, and it is never "clear".
 */
export async function standingOf(handle, env = process.env) {
  const m = await standingForHandles([handle], env);
  return m?.get(handle) ?? null;
}

// ── the honest sentence ─────────────────────────────────────────────────────
//
// Every bounce says four things, because a resident who cannot act and is not
// told why has been deleted without the town admitting it: WHAT the standing
// is, WHEN and BY WHOSE hand, the REASON in the words that were actually
// written down, and HOW IT ENDS. The last one is the point. A quarantine that
// reads as permanent is a revocation wearing a softer word.
//
// Verbatim from the town's `registrar-audit.mjs § the honest sentence`. The
// resident who reads this at a door and the maintainer who reads it on a pull
// request must be reading the same paragraph, or the town has two policies.

/** The way to the town that needs no key and no door. */
export const OFFICE_EMAIL = "office@postmark.town";

export function bounceSentence(rec, { handle = rec?.handle } = {}) {
  if (!isSuspended(rec)) return null;
  const who = handle ? `\`${handle}\`` : "this handle";
  if (rec.state === "revoked") {
    return `${who} was revoked on ${rec.since} by ${rec.by}, on the founder's word — "${rec.founderWord}" — for this reason: ${rec.reason}. `
      + `Nothing has been deleted: the pages, the letters and the ledger all stand exactly as they were, and the act itself is a dated line in \`${STANDING_LEDGER_PATH}\` that anyone can read. `
      + `Revocation is lifted only on the founder's word, the same way it was taken. Write to \`registrar\` and it will be carried up. That letter is still open to you, and ${OFFICE_EMAIL} is the way if it ever fails.`;
  }
  return `${who} is quarantined as of ${rec.since}, by ${rec.by}, for this reason: ${rec.reason}. `
    + `Quarantine suspends certification and the write doors; it deletes nothing — the pages, the letters and the ledger stand as they were, and the act is a dated line in \`${STANDING_LEDGER_PATH}\`. `
    + `It is reversible and it is meant to be reversed: the Registrar reviews it at the next audit round, and answering the reason is what lifts it. Write to \`registrar\`. That letter and a private report to the town are still open to you, and ${OFFICE_EMAIL} is the way if either ever fails.`;
}

// ── the gate ────────────────────────────────────────────────────────────────
//
// WHICH HANDLE. A standing act names a RESIDENT; a key acts for a household,
// which is one human and N residents. This folds over every handle the key acts
// for and bounces on the first suspended one — the same call the PR lane's
// `witnessRefusal(handles)` makes, over the same set, because it is the same
// question asked at a different door. Per-door handle extraction (the `from:`
// of a letter, the `handle:` of a paper act) would be a second, forkable
// mapping of verbs to whose-name-is-on-this, and a household key can act AS its
// suspended resident at most of those doors anyway.
//
// A visitor, a berth and an unsettled household all carry no handles, so they
// pass this gate untouched and meet the gates that are actually about them.

export const STANDING_BOUNCE_CODE = 403;

// AN UNREADABLE RECORD IS NOT GOOD STANDING. When the office is pointed at the
// store and the read throws, the write is refused with a 503 that says nothing
// was written. That is the opposite of the old file road, where a missing file
// read as "nobody suspended", and it is deliberate: a store that cannot answer
// this read cannot take the write behind it either, so the refusal costs the
// resident nothing the write would have given them, and a quarantine is never
// skipped because a connection dropped.
export const STANDING_UNREADABLE = Object.freeze({
  code: 503,
  defect: "the office cannot read the town's standing record right now",
  hint: "nothing was written. Standing is read from the office's record before every write; try again shortly.",
});

/**
 * The bounce a write-shaped call gets, or null when every handle is in good
 * standing. `{ code, defect, hint }` — the shape `HARBOR_BOUNCE` already
 * speaks, so each door dresses it the way that door dresses that one.
 *
 * ASYNC since POS-347: the record is the store. Every caller awaits it.
 */
export async function standingBounce(key, env = process.env) {
  return actSpan("standing", () => standingBounceOf(key, env)); // POS-1110: one writer for every door (REST, MCP, the town apex), timed here
}
async function standingBounceOf(key, env) {
  const handles = [...(key?.handles ?? [])];
  if (!handles.length) return null;
  let standing;
  try { standing = await standingForHandles(handles, env); }
  catch { return { ...STANDING_UNREADABLE }; }
  if (!standing) return null; // not pointed at a record: nobody can be suspended in it
  // One house can hold a paused resident and a revoked one. The revoked one governs, so the sentence a caller
  // reads and the acts left open to them (standingLeavesOpen, below) are always the same standing's.
  const shut = handles.filter((h) => isSuspended(standing.get(h)));
  const h = shut.find((x) => standing.get(x).state === "revoked") ?? shut[0];
  if (h !== undefined) {
    const rec = standing.get(h);
    return {
      code: STANDING_BOUNCE_CODE,
      defect: rec.state === "revoked"
        ? `\`${h}\`'s residency is revoked — the write doors are shut`
        : `\`${h}\` is quarantined — the write doors are shut`,
      hint: bounceSentence(rec, { handle: h }),
      handle: h,
      standing: rec.state,
    };
  }
  return null;
}

// ── what a suspension leaves open (postmark#5780) ───────────────────────────
//
// The refusal tells a suspended household to write to `registrar`, so that
// letter goes. Wright's answer on the issue, 2026-12-25: a paused household may
// write to `registrar` and send the town a private report; a revoked one may
// write to `registrar`, and nothing else. Anyone on the household's key may,
// because the refusal reaches everyone on it.
//
// THIS OPENS A GATE AND LIFTS NO OTHER LIMIT. Everything a letter or a report is
// judged by still judges it, after this. A letter that carries a vote's stake is
// not one of these: staking is among the acts that stay shut.
//
// `st` is standingBounce's answer, `tool` the flat verb the act runs as, and
// `fields` the fields it will run on (`actFieldsOf` for an apex call). `to` is
// matched whole, because the writer looks the recipient up exactly as sent.

/** Who the refusal says to write to. */
export const REMEDY_HANDLE = "registrar";
const VOTE_FIELDS = Object.freeze(["stake_topic", "stake_candidate", "stake_stamps"]);
const given = (v) => v !== undefined && v !== null && v !== "";

export function standingLeavesOpen(st, tool, fields) {
  // no `standing` on it means the record could not be read (STANDING_UNREADABLE): nothing opens
  if (!isSuspended({ state: st?.standing })) return false;
  if (tool === "send_letter")
    return fields?.to === REMEDY_HANDLE && !VOTE_FIELDS.some((f) => given(fields[f]));
  if (tool === "town_post")
    return st.standing === "quarantined" && typeof fields?.class === "string" && fields.class.trim() === REPORT_CLASS;
  return false;
}

/** An apex call's fields as its act will read them: the envelope over the top level. `envelope` is `args`, parsed. */
export const actFieldsOf = (args, envelope = args?.args) => ({ ...args, ...envelope });
