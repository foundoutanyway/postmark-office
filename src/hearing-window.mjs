// hearing-window.mjs — where the ear's window opens (POS-226).
//
// Between settlements every say stays hearable; at a settlement the hearable
// set starts fresh (Keemin, 2026-09-25). The instant it starts is the newest
// settlement the BOX PUBLISHED (Wright's ruling, 2026-09-28): the crossing's
// own commit on world main, which `deploy/settlement-auto.sh` pushes at the
// 06:00/18:00Z heartbeat. It was titled `settlement: sweep …` until the printout
// (POS-1025) took over on 2026-12-13, and `settlement: S<n> printout …` since;
// both are read, because the record's oldest rooms need the old ones. Not the keeper's tag, which blesses
// that commit later and can lag it by hours (S86: published 06:00:51Z on
// 2026-09-28, still unblessed at noon); not the scheduled hour, because a
// refused crossing publishes nothing and resets nothing; and not the ferry's
// 00:00/12:00Z. The store's `settlements` table cannot answer this — a row there
// exists only once the tag does (world2/schema/018_settlements.sql).
//
// OFF THE SAY PATH. The say asks `hearingWindow()`, which answers from memory
// and never waits on git. The answer is re-asked in the background with an
// async `git log` at most once a minute (the tick's world fetch is what moves
// it, every 15 minutes), and a reader that trips leaves the last answer
// standing. When world main cannot answer, the newest `settlement/S<n>` tag's
// commit date stands in, and `disclosure` says so.
//
// ONE WINDOW, EVERY EAR (POS-693). The live ear (voices.mjs) and the store's
// say read (`/world2/say`) ask this one reader, and both decide with
// `hearable` below — never with a voice's stamped `ttl_expires_at`, which is
// the sound class's `hearing_ttl_min` (five minutes) and predates POS-226. A
// read asked at an earlier instant (`/world2/say?at=`) opens at the newest
// sweep published at or before it, out of the same git answer kept as a short
// history.

import { execFile } from "node:child_process";

/** The titles a published settlement's commit has carried, oldest first (git's own basic patterns; a commit matching either is one). */
export const SETTLEMENT_SUBJECTS = ["^settlement: sweep", "^settlement: S[0-9][0-9]* printout"];
const SETTLEMENT_GREPS = SETTLEMENT_SUBJECTS.map((s) => `--grep=${s}`);
export const HEARING_REFRESH_MS = 60_000;
/** How many published sweeps the reader keeps, so an earlier instant finds its own window: two a day, about a month. */
export const HEARING_HISTORY = 60;

/** Can an ear at `atMs` hear a voice born at `bornMs`, when its window opened at `since`? `since` null: the window is unknown, and nothing before `atMs` is cut. */
export function hearable(bornMs, atMs, since) {
  return bornMs <= atMs && (since == null || bornMs >= since);
}

// ── A ROOM ACROSS A SETTLEMENT (CORE-97; Darko 2026-11-14 10:09 EST: "allowing conversations to persist an hour after settlement and if anyone contributes during
// that time they can keep it going"; Wright's settlement, 15:54Z: ANY say that belongs to the existing room contributes, and there is no new idle timeout inside a
// settlement). This amends POS-226's hard split. A room (a cluster of says that chain by earshot or a shared deck) whose newest say came BEFORE a settlement stays open
// for ROOM_GRACE_MS after that settlement: a say belonging to it in that hour carries the SAME room through the settlement, and it then lives as rooms do (no idle
// timeout) until the next settlement, where the same test applies again; with no say in the hour it closes at the hour, and a later say cannot revive it.
// ONE POLICY, here, for every reader: the memory's clustering and hearing (voices.mjs), the stored record's clustering (world2/tools/conversations.mjs vendors the same
// two functions) and the stored say read (world2-serve.mjs). The instants are the settlements the box PUBLISHED (the list this module keeps), never scheduled clock times.
export const ROOM_GRACE_MS = 60 * 60 * 1000;

/** The first settlement strictly after `atMs`, or null. `marks`: settlement instants (ms), ascending. */
export function edgeAfter(atMs, marks) {
  let lo = 0, hi = marks.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (marks[mid] <= atMs) lo = mid + 1; else hi = mid; }
  return lo < marks.length ? marks[lo] : null;
}

/**
 * Is a room whose newest say is at `latestMs` still open at `atMs`? Open while no settlement has come between its newest say and `atMs`, and, once one has, for
 * `graceMs` after the FIRST settlement that came after its newest say (a say in that hour carries it, which moves its newest say past the edge). No settlement known:
 * open (the caller discloses it).
 */
export function roomOpen(latestMs, atMs, marks, graceMs = ROOM_GRACE_MS) {
  const edge = edgeAfter(latestMs, marks);
  return edge == null || edge > atMs || atMs - edge <= graceMs;
}

// Both mains, whichever the clone has: `--glob` implies a trailing `/*` unless
// the pattern holds a wildcard, so the bracket is what makes it match the ref
// itself — and a glob that matches nothing is not an error, as a missing ref is.
const MAIN_REFS = ["--glob=refs/heads/mai[n]", "--glob=refs/remotes/origin/mai[n]"];

const run = (repo, args) => new Promise((resolve, reject) => {
  execFile("git", ["-C", repo, ...args], { encoding: "utf8", timeout: 10_000, windowsHide: true },
    (err, out) => (err ? reject(err) : resolve(String(out).trim())));
});

/** The instant (ms) world main's newest settlement commit was published, or null. */
export async function publishedSettlementAt(repo) {
  const iso = await run(repo, ["log", "-1", "--format=%cI", ...SETTLEMENT_GREPS, ...MAIN_REFS]);
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** The instants (ms) of world main's newest `count` settlement commits, newest first. `count: null` is every one world main holds. */
export async function publishedSettlementsAt(repo, { count = HEARING_HISTORY } = {}) {
  const out = await run(repo, ["log", ...(count == null ? [] : [`-${count}`]), "--format=%cI", ...SETTLEMENT_GREPS, ...MAIN_REFS]);
  return out.split("\n").map((l) => Date.parse(l)).filter(Number.isFinite);
}

/**
 * EVERY published sweep, for the RECORD's reads (POS-1185; Darko 2026-11-22: "everything to be readable and findable (no orphans)").
 * The ear needs about a month of settlements (HEARING_HISTORY, unchanged: hearing never reaches further). The conversations RECORD
 * needs all of them: a say older than the oldest settlement a read knows sits in an epoch whose start is unknown and is not grouped,
 * so with only the newest 60 every room older than a month opened nothing. World main keeps every sweep commit, so this asks for
 * them all, once, and the minute's ask for the newest 60 keeps the list current after that.
 */
export const everyPublishedSettlementAt = (repo) => publishedSettlementsAt(repo, { count: null });

/** The newest settlement tag's commit date (ms), or null — the fallback. */
export async function blessedSettlementAt(repo) {
  const out = await run(repo, ["for-each-ref", "--sort=-*committerdate", "--count=1",
    "--format=%(*committerdate:iso-strict)%(committerdate:iso-strict)", "refs/tags/settlement/"]);
  const ms = Date.parse(out);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * One window reader per clone. `read()` answers from memory at once; it wakes a
 * background refresh when the answer is older than `refreshMs`. `refresh()` is
 * awaitable, for the boot and for tests.
 */
export function createHearingWindow({ repo, refreshMs = HEARING_REFRESH_MS, clock = () => Date.now(),
  published = publishedSettlementAt, blessed = blessedSettlementAt, history = publishedSettlementsAt, everything = everyPublishedSettlementAt } = {}) {
  let known = null;       // { since, source, disclosure }
  let past = [];          // the published sweeps before it, newest first (ms)
  let every = null;       // every published sweep world main holds (ms), for the record's reads; null until the one whole ask has answered
  let askedAt = -Infinity;
  let inFlight = null;

  async function refresh() {
    if (inFlight) return inFlight;
    askedAt = clock();
    inFlight = (async () => {
      try { past = await history(repo); } catch { /* the last history stands */ }
      await openWindow();
      // POS-1185: the record's whole list is asked LAST, after the ear has its window and its 60 (hearing never waits on it), and
      // once (again at the next refresh while it has not answered); `past` keeps it current after
      if (every == null) { try { every = await everything(repo); } catch { /* the newest sweeps stand in until it answers */ } }
      return known;
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  /** Where the ear's window opens: world main's newest sweep, else the newest blessed tag, else the last answer stands. */
  async function openWindow() {
    try {
      const at = await published(repo);
      if (at != null) { known = { since: at, source: "world main's newest settlement commit", disclosure: null }; return; }
    } catch { /* fall through to the tag */ }
    try {
      const at = await blessed(repo);
      if (at != null) {
        known = { since: at, source: "the newest settlement tag",
          disclosure: "world main's newest settlement could not be read, so the ear's window opens at the newest BLESSED settlement, which can be one or more crossings older" };
      }
    } catch { /* the last answer stands */ }
  }

  /**
   * The window from memory. `at` omitted (the live ear), the newest; `at`
   * before the newest window opened, the newest sweep published at or before
   * `at` — or, older than the history this reader keeps, `since: null` and a
   * sentence that says the window is unknown.
   */
  function read(at = null) {
    if (clock() - askedAt >= refreshMs) refresh().catch(() => {});
    if (at == null || known == null || known.since == null || at >= known.since) return known;
    const since = past.find((ms) => ms <= at) ?? null;
    if (since != null) return { since, source: "world main's settlement commit at or before the asked instant", disclosure: null };
    return { since: null, source: null,
      disclosure: `the asked instant is older than the ${past.length} settlements this office keeps in memory, so its window could not be read` };
  }

  /**
   * Every settlement this reader knows, as instants (ms) ascending: the history
   * and the newest window's edge. Where a conversation splits (POS-779) — the
   * record's one edge, the same one hearing has. Memory only, like `read`.
   */
  function settlements() {
    if (clock() - askedAt >= refreshMs) refresh().catch(() => {});
    const all = new Set(past);
    if (known?.since != null) all.add(known.since);
    return [...all].filter(Number.isFinite).sort((a, b) => a - b);
  }

  /**
   * Every published settlement world main holds (ms, ascending), for the RECORD's reads only (POS-1185): where a conversation in
   * the record splits, however old. Hearing keeps `settlements()` above. Until the whole ask has answered this is the same list
   * hearing has, so a record read then groups what it can and says what it could not. Memory only, like `read`.
   */
  function recorded() {
    if (clock() - askedAt >= refreshMs) refresh().catch(() => {});
    const all = new Set([...(every ?? []), ...past]);
    if (known?.since != null) all.add(known.since);
    return [...all].filter(Number.isFinite).sort((a, b) => a - b);
  }

  return { read, refresh, settlements, recorded };
}
