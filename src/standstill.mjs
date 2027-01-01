// standstill.mjs — which read a read worker was on when it stood still, and what kind of standing still it was (POS-2195).
//
// WHY. loop-lag.mjs measures the main thread only, and on purpose. Since then most reads are answered by the read workers
// (read-workers.mjs), and on 1 January 2027 one of them stood still for half a minute or more: the store cut its connections,
// reads were slow for two minutes, and our record said that nothing had happened.
//
// HOW A WORKER KNOWS. While it stands still it can say nothing, so it says it afterwards. It notes when each read began and
// ended, and four times a second that it is moving (`beat`). When a beat comes more than LIMIT_MS after the last one, the worker
// stood still in between, and the reads it names are those that were open for at least OPEN_MS of that time. Not simply those
// that are open now: the one that blocked has often ended before the beat can run, and reads that only queued meanwhile have
// just begun. Several may have been open; it can't tell which of them blocked, so it names them all. None means that it was
// busy with something of its own.
//
// THREE KINDS, because they have different causes. Linux keeps for every thread how long it was on a processor and how long it
// waited for one (/proc/thread-self/schedstat, in nanoseconds):
//   computing_ms   on a processor
//   queued_ms      ready to run, but the machine had no processor free
//   waiting_ms     the rest: waiting for a lock, for git, for the disk. Which of them, it can't tell
// Where there is no such file (not Linux), all three are null.
//
// NO NAME, NO KEY, NO QUERY. A read is named by the fixed words of its path alone (`readName`); anything else reads {…}. The raw
// address never leaves the worker, and is looked at only once the worker has stood still.
//
// THE COST, in each worker: a beat every quarter of a second that reads one small file of the kernel's, and per read two
// readings of the clock and one entry in a map. No timer on the server and no alarm.
//
// This module imports nothing of the office's, so read-workers.mjs and loop-lag.mjs can both use it.

import { readFileSync } from "node:fs";

export const LIMIT_MS = 5000;     // as loop-lag.mjs § LAG_ALARM_MS: a caller who waits this long notices
export const BEAT_MS = 250;
export const OPEN_MS = 1000;
const READS_MAX = 12;             // named per standstill; the rest are counted
const STALLS_MAX = 20;            // kept, for a day at most
const KEEP_MINUTES = 60;
const DAY_MS = 24 * 60 * 60_000;
const GONE_MAX = 200;

// ── the name of a read ───────────────────────────────────────────────────────

/** The paths that are fixed from end to end. One the office grows later reads `/<its first word>/{…}` until it is added here. */
export const EXACT_PATHS = new Set([
  "/", "/atlas", "/berth", "/blessings", "/bulletin", "/calendar", "/crossings/receipts", "/doorsteps", "/household", "/households", "/join", "/letters", "/likeness", "/mcp", "/me",
  "/media", "/metrics/mail", "/posts", "/regions", "/release", "/repo/log", "/residency", "/residents", "/search", "/stamps", "/town", "/town/apex", "/town/docs",
  "/town/ledger", "/votes", "/ops/whoami", "/ops/loop-lag", "/ops/store-txn", "/ops/set-down-strands", "/ops/heard",
  "/world", "/world/apex", "/world/chests", "/world/conversations", "/world/conversations/version", "/world/dials", "/world/dynamic",
  "/world/enter-exit-ledger", "/world/eyes", "/world/find", "/world/graph", "/world/graph.gexf", "/world/holdings", "/world/investigate",
  "/world/lights", "/world/marks", "/world/my-marks", "/world/notes", "/world/orient", "/world/present", "/world/say/stream", "/world/settlements",
  "/world/skeleton", "/world/stake", "/world/state", "/world/store", "/world/threshold-ledger", "/world/walkers", "/world/walks",
  "/world2", "/world2/apex", "/world2/conversations", "/world2/docket", "/world2/investigate", "/world2/law", "/world2/mark", "/world2/marks",
  "/world2/my-drafts", "/world2/my-marks", "/world2/occupancy", "/world2/positions", "/world2/present", "/world2/settlements", "/world2/status",
  "/world2/viewer", "/world2/walks", "/world2/windows",
  "/box/baked-store-as-of", "/fund/intake", "/fund/verify", "/keys/claim", "/ops/berth-key-end", "/ops/gift", "/votes/stake", "/world/hold", "/world/say", "/world/unstake",
]);
const FIRST_WORDS = new Set([...EXACT_PATHS].map((p) => p.split("/")[1]).filter(Boolean).concat("doorstep", "home", "homes", "profile"));
/** The last word of a path that has somebody's name in the middle, by its first word. */
const LAST_WORDS = { households: ["settings", "human", "hearth"], residents: ["sheet"], profile: ["avatar"], home: ["image"] };
const APEX = { "/household": "household", "/world/apex": "world", "/town/apex": "town" };

export function pathName(path) {
  if (EXACT_PATHS.has(path)) return path;
  const [, first, ...rest] = String(path).split("/");
  if (!FIRST_WORDS.has(first)) return "/{…}";
  if (!rest.length) return `/${first}`;
  const last = rest.length > 1 && LAST_WORDS[first]?.includes(rest.at(-1)) ? `/${rest.at(-1)}` : "";
  return `/${first}/{…}${last}`;
}

/** An apex call's name: the tool, and its read when that is one of the office's own (call-shape.mjs says which; anything else reads "other"). */
async function callName(tool, args) {
  try {
    const { callShape } = await import("./call-shape.mjs"); // here, not above: it brings the whole office, which a worker has loaded long since
    const { read } = callShape(tool, args);
    return read ? `${tool} ${read}` : tool;
  } catch { return tool; }
}

/** What a worker had in hand, in the office's own words. `what`: { url, body, mcp } for a read, { call } or { news } for the rest. */
export async function readName(what) {
  if (what.call) return `call ${what.call}`;      // a name the office's own code gave (read-workers.mjs § onCall)
  if (what.news) return `news of ${what.news}`;   // likewise (§ announce)
  const [path, query = ""] = String(what.url ?? "").split("?");
  if (what.mcp) {
    let messages = [];
    try { const m = JSON.parse(String(what.body)); messages = Array.isArray(m) ? m : [m]; } catch { /* named by its door alone */ }
    const names = [];
    for (const m of messages.slice(0, 4)) names.push(await callName(MCP_READS.has(m?.params?.name) ? m.params.name : "other", m?.params?.arguments ?? {}));
    return ["/mcp", names.join(", ")].filter(Boolean).join(" ");
  }
  const tool = APEX[path];
  if (!tool) return pathName(path);
  const name = await callName(tool, Object.fromEntries(new URLSearchParams(query)));
  return name === tool ? path : `${path} ${name.slice(tool.length + 1)}`;
}
/** The tools a worker answers (read-workers.mjs § mcpWorkerTakes). */
const MCP_READS = new Set(["world", "world_orient", "world_open_your_eyes", "household", "doorstep"]);

// ── in a worker ──────────────────────────────────────────────────────────────

/** This thread's own two counters, in milliseconds, or null where the kernel keeps none. */
export function threadClock() {
  try {
    const [cpu, queued] = readFileSync("/proc/thread-self/schedstat", "utf8").split(" ").map(Number);
    return Number.isFinite(cpu) && Number.isFinite(queued) ? { cpu: cpu / 1e6, queued: queued / 1e6 } : null;
  } catch { return null; }
}

/** Keeps the times. `clock` and `thread` are injectable so a test can stand still without waiting. */
export function createStandstill({ clock = () => performance.now(), thread = threadClock, limitMs = LIMIT_MS } = {}) {
  const open = new Map(); // id -> { what, start }
  let ended = [];         // the long ones that ended since the last beat: { id, what, start, end }
  let last = clock(), lastThread = thread();

  return {
    begin(id, what) { open.set(id, { what, start: clock() }); },
    end(id) {
      const r = open.get(id);
      if (!r) return;
      open.delete(id);
      const end = clock();
      if (end - r.start >= OPEN_MS) ended.push({ id, ...r, end });
    },
    /** Null, or the standstill since the last beat: { at, ms, computing_ms, queued_ms, waiting_ms, reads: [{ id, what, open_ms, ended }] }. `at` is when it was over. */
    beat() {
      const now = clock(), t = thread(), from = last, before = lastThread, was = ended;
      last = now; lastThread = t; ended = [];
      const ms = now - from;
      if (ms <= limitMs) return null;
      const reads = [...was, ...[...open].map(([id, r]) => ({ id, ...r }))]
        .filter((r) => Math.min(r.end ?? now, now) - Math.max(r.start, from) >= OPEN_MS)
        .sort((a, b) => a.start - b.start)
        .map((r) => ({ id: r.id, what: r.what, open_ms: Math.round((r.end ?? now) - r.start), ended: r.end != null }));
      const split = t && before ? { c: t.cpu - before.cpu, q: t.queued - before.queued } : null;
      return {
        at: new Date().toISOString(), ms: Math.round(ms),
        computing_ms: split ? Math.round(split.c) : null,
        queued_ms: split ? Math.round(split.q) : null,
        waiting_ms: split ? Math.max(0, Math.round(ms - split.c - split.q)) : null,
        reads,
      };
    },
  };
}

/** A standstill as it may leave the worker: its reads named, the raw addresses left behind. */
export async function namedStall(stall) {
  const reads = [];
  for (const { what, ...r } of stall.reads.slice(0, READS_MAX)) reads.push({ id: what.url == null ? null : r.id, read: await readName(what), open_ms: r.open_ms, ended: r.ended }); // an id only where somebody waits at a door
  return { ...stall, reads, ...(stall.reads.length > READS_MAX ? { more_reads: stall.reads.length - READS_MAX } : {}) };
}

// ── on the main thread ───────────────────────────────────────────────────────

/** Which reads' askers had gone before the answer came: the ids only, the newest GONE_MAX. */
export function createGone() {
  const ids = new Set();
  return {
    add(id) { ids.add(id); if (ids.size > GONE_MAX) ids.delete(ids.values().next().value); },
    has: (id) => ids.has(id),
  };
}

/**
 * The workers' part of the loop-lag record, by slot. Beside the main thread's own numbers and never among them: the roll call
 * watches `calm_at`, and no worker may move it. `previous` is the part the last process wrote: its standstills and worst minutes
 * stand until they are a day old, its minutes don't, as with the main thread's.
 */
export function createWorkerRecord({ now = Date.now, previous = null } = {}) {
  const young = (at) => { const t = Date.parse(at); return Number.isFinite(t) && now() - t < DAY_MS; };
  const slots = new Map();
  const slotOf = (n) => { if (!slots.has(n)) slots.set(n, { last_minute: null, worst_24h: null, minutes: [] }); return slots.get(n); };
  for (const w of Array.isArray(previous?.workers) ? previous.workers : []) if (Number.isInteger(w?.worker) && young(w.worst_24h?.at)) slotOf(w.worker).worst_24h = w.worst_24h;
  let stalls = (Array.isArray(previous?.stalls) ? previous.stalls : []).filter((s) => young(s?.at)).slice(-STALLS_MAX);

  return {
    minute(slot, row) {
      const s = slotOf(slot);
      s.last_minute = row;
      s.minutes.push(row);
      if (s.minutes.length > KEEP_MINUTES) s.minutes.shift();
      if (s.worst_24h && !young(s.worst_24h.at)) s.worst_24h = null;
      if (row.max_ms != null && (!s.worst_24h || row.max_ms > s.worst_24h.max_ms)) s.worst_24h = { at: row.at, max_ms: row.max_ms, blocked_ms: row.blocked_ms };
    },
    /** `askerGone(id)`: had the one who asked for it left by then? Null for what has no asker at a door (an act's own look, news). */
    stall(slot, stall, askerGone = () => false) {
      const reads = (stall.reads ?? []).map(({ id, ...r }) => ({ ...r, asker_gone: id == null ? null : askerGone(id) }));
      stalls = [...stalls.filter((s) => young(s.at)), { worker: slot, ...stall, reads }].slice(-STALLS_MAX);
    },
    /** Null until a worker has said something: an office without workers answers exactly what it always did. */
    read() {
      if (!slots.size && !stalls.length) return null;
      return {
        what: "each read worker, measured as the main thread is; `stalls`: when one stood still for more than 5 s, how, and the reads it had open for at least 1 s of it",
        stalls: stalls.filter((s) => young(s.at)),
        workers: [...slots].sort(([a], [b]) => a - b).map(([worker, s]) => ({ worker, ...s, minutes: [...s.minutes] })),
      };
    },
  };
}
