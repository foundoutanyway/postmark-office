// event-sparks-pass.mjs — the keeping tick's step that turns a staked event that has ended into its spark (POS-1035; call 22).
//
//   node deploy/event-sparks-pass.mjs --town <clone> --key <pem> [--world <clone>] [--registry <file>] [--drafts-from <UTC instant>]
//   node deploy/event-sparks-pass.mjs --town <clone> --dry-run
//
// ── WHAT IT DOES ─────────────────────────────────────────────────────────────
//
// Every event that was posted with its 20-stamp stake, has ended, was not cancelled and is not yet complete is completed by
// src/event-sparks.mjs § completeEvent: one put-forward spark per room (at most 20; one on the locked circle if nobody spoke)
// through the mark road, its whole stake home and 1 of it backing each spark (one room: 19 home, 1 kept), in one signed batch and
// one store transaction — or not at all. This file decides nothing about money or sparks; it finds the due events and asks, once
// each. A free event's sparks are its host's private drafts: its line here names the event and that it completed, never a draft.
//
// ── WHERE IT RUNS ────────────────────────────────────────────────────────────
//
// In deploy/office-keep.sh, under the town lock, AFTER the mint step has committed, pushed and synced: a completion signs its own
// two ledger lines, lands them in its own store transaction and commits them itself, and when it cannot land, penTransaction puts
// its lines back — which is only true on a clean ledger. So a ledger with lines nobody committed is not touched: the pass says so
// (exit 3) and the next tick asks again. No new scheduler, unit or signing authority: the tick's own key, the tick's own lock.
//
// ── NEVER TWICE, AND NEVER A GUESS ───────────────────────────────────────────
//
// The event's receipt (fields.completed) is written in the same transaction as the spark and the ledger's landing, read FOR
// UPDATE, so a second tick finds it complete and does nothing. An event whose rooms cannot be told is HELD (unknown is never
// silence): named in the output, nothing moved, asked again next tick.
//
// ── NEVER ONTO A RED LEDGER ──────────────────────────────────────────────────
//
// Every completion first asks the mint's own arrival predicate (src/event-sparks.mjs § ledgerArrivalRed, the same
// tools/stamp-verify-owed.mjs call the mint makes: owed mints and settlements are not red), before anything is signed — at the
// completion's own boundary, so neither this pass nor any other caller of completeEvent can bypass it. A red ledger is the mint's
// refusal too: the pass stops at the first one (exit 4). With nothing due no completion runs, so a quiet tick costs no verify.
//
// ── THE KEEP TICK'S VERDICT (POS-1166) ───────────────────────────────────────
//
// Wright, POS-1166: "a resident's write never waits on a whole-ledger verify". The keep tick runs that predicate OFF the town lock,
// on a snapshot of one commit, and hands it here as --verified-head <sha> (green there) or --verified-head red. Each completion then
// asks, under the lock, whether the clone IS that clean commit: if so the verdict stands for it (the same whole town view), if not
// the completion waits (exit 5) rather than verify under the lock. A completion's own landing moves the head, so the staked ones
// after it wait; the pass still takes every free, held or refused row, and the keep tick then verifies the NEW head off the lock
// and runs the pass again with that verdict, until nothing waits (office-keep.sh § the sparks rounds): each staked completion
// signs onto a head verified whole, as the old per-completion arrival check did, and the due batch is taken in the same tick.
// Without --verified-head the pass asks the predicate itself, as before (a hand run).
//
// Exit: 0 every due event completed or held; 1 a completion was refused (non-fatal, the tick goes on); 2 usage; 3 a dirty ledger;
// 4 a red ledger; 5 a staked completion waits for a verdict on this head, or (with --plan) a completion waits for a preparation that
// stands (every other due row was still taken). --prepare: 0 every due event prepared or kept, 1 one could not be (it waits).

import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PEN_CALLERS } from "../src/pen-caller-labels.mjs"; // this pass's fixed pen caller name (POS-1697)

const HERE = dirname(fileURLToPath(import.meta.url));

// THE FREE EVENTS' CUTOFF (Wright 04:58:48Z, reading the 04:17Z ruling prospectively): a free event (no stake) is due only when
// its OWN end is after the one configured instant (`--drafts-from`, from the keep's existing config) — never the tick's clock,
// so a late tick admits no history. With no cutoff configured, no free event is due. Its value is the deploy's (POS-1035/e).
export const DUE_EVENTS_SQL = `SELECT id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act
  FROM posts WHERE class = 'event' AND state <> 'cancelled' AND ends <= $1 AND NOT (fields ? 'completed')
   AND ((fields ? 'stake' AND NOT (fields->'stake' ? 'returned'))
        OR (NOT (fields ? 'stake') AND $2::timestamptz IS NOT NULL AND ends > $2::timestamptz))
   ORDER BY ends, id`;

/** The configured cutoff instant (ms), or null when none is configured; `{ invalid }` when it does not read as one instant. */
export function draftsCutoffOf(raw) {
  if (raw == null || String(raw).trim() === "") return null;
  const s = String(raw).trim();
  const t = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(s) ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : { invalid: s };
}

/**
 * THE SETTLEMENTS A COMPLETION READS ITS EVENT'S ROOMS WITH (POS-1203): every one world main published (`hearing.recorded()`), not the ear's newest sixty
 * (`settlements()`). A completion reads the event's WINDOW, a historical read; an event whose window opened before the sixtieth-newest settlement (CORE-163's
 * season runs 37 days) would otherwise answer "rooms unknown" and be held, waiting on the archive producer. Nothing about what is due, the ledger, the
 * backing, the return or the free-event cutoff reads these. Unreadable answers [] and the completion is held, as ever.
 */
export async function completionEdges(world, createHearingWindow) {
  try { const h = createHearingWindow({ repo: world }); await h.refresh(); return h.recorded() ?? []; } catch { return []; }
}

function arg(argv, name) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; }

/** `--progress <file>`: how many completions this pass made (staked and free), for the tick's rounds to tell progress from idling. */
function writeProgress(argv, n) {
  const file = arg(argv, "--progress");
  if (file) try { writeFileSync(file, `${n}\n`); } catch { /* the rounds read a missing count as none */ }
}

/**
 * The keep tick's verdict as completeEvent asks it, under the lock (POS-1166): "red" as handed; "verified" only while the clone's
 * HEAD is the handed commit and nothing tracked differs from it (the whole town view the verdict read); else "unverified".
 */
export function arrivalOf(verifiedHead, { gitBin = "git" } = {}) {
  return (clone) => {
    if (verifiedHead === "red") return "red";
    if (!/^[0-9a-f]{40}$/.test(String(verifiedHead))) return "unverified";
    try {
      const head = execFileSync(gitBin, ["-C", clone, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      const dirty = execFileSync(gitBin, ["-C", clone, "status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim();
      return head === verifiedHead && !dirty ? "verified" : "unverified";
    } catch { return "unverified"; }
  };
}

// ── PREPARED OFF THE LOCK, APPLIED UNDER IT (POS-1327; Darko 2026-12-03, "Week 50 train, Rivet sizes it today"; Rivet 15:43Z) ──
//
// The keeping tick runs `--prepare <plan>` OFF the town lock: the due events, the World's settlements (all recorded, as above) and,
// for each due event, its whole evidence and declarations (src/event-sparks.mjs § prepareCompletion), fenced in the snapshot they were
// read in; a plan already in the file whose event row and fenced reads still stand is kept as it is, not read again. No key, no write.
// Then, under the lock, the ordinary pass with `--plan <plan>`: the World's identity is checked once (its settlement refs, the blessed
// provider's, by digest: src/keep-preparation.mjs § worldIdentity), and each due event is completed from its own preparation only
// while that still stands (§ preparedStale). An event with no preparation, or one that went stale, WAITS (exit 5), nothing written,
// and the tick prepares again off the lock; nothing is ever prepared under the lock, and no settlement is read there.
export const PLAN_KIND = "event-sparks-plan";

/** The due events at `now`: the store's rows, as every caller reads them. */
async function dueRows(now, draftsFrom, env) {
  const { officeRead } = (await import("../src/world2-pen.mjs")).penFor(PEN_CALLERS.eventSparksPass);
  const { rowOf } = await import("../src/events-store.mjs");
  return (await officeRead((q) => q.query(DUE_EVENTS_SQL, [new Date(now).toISOString(), draftsFrom == null ? null : new Date(draftsFrom).toISOString()]), { env })).rows.map(rowOf);
}

/** The cutoff the configured --drafts-from names, saying so when it is unset or does not read: `{ draftsFrom, misconfigured }`. */
function cutoffFrom(argv) {
  let draftsFrom = draftsCutoffOf(arg(argv, "--drafts-from"));
  let misconfigured = false;
  if (draftsFrom?.invalid !== undefined) {
    console.error(`[event-sparks] --drafts-from ${JSON.stringify(draftsFrom.invalid)} is not one UTC instant (YYYY-MM-DDTHH:MM[:SS]Z) — no free event is due until it is`);
    draftsFrom = null; misconfigured = true;
  }
  // unset is UNCONFIGURED, not "no free event qualifies": say so every run, so a quiet log is never read as an empty cohort
  if (draftsFrom == null && !misconfigured)
    console.error("[event-sparks] free events' drafts are UNCONFIGURED (no --drafts-from / EVENT_DRAFTS_FROM): every free event is held, not found ineligible — the cutoff is set once at deploy (POS-1035/e)");
  return { draftsFrom, misconfigured };
}

/** `--prepare <plan>`: read-only, no key. Exit 0 every due event prepared (or none due); 1 one could not be (named; it waits). */
export async function prepareMain(argv = process.argv.slice(2), env = process.env) {
  const file = arg(argv, "--prepare");
  const world = arg(argv, "--world") ?? env.WORLD_CLONE ?? resolve(HERE, "..", "world-clone");
  const prep = await import("../src/keep-preparation.mjs");
  const { prepareCompletion, preparedStale } = await import("../src/event-sparks.mjs");
  const { draftsFrom } = cutoffFrom(argv);
  const now = Date.now();
  const due = await dueRows(now, draftsFrom, env);
  const worldId = prep.worldIdentity(world);
  let was = null;
  try { was = prep.readPlanFile(file, PLAN_KIND); } catch { /* no plan yet, or one that does not read: everything is prepared */ }
  if (was?.world !== worldId) was = null;   // another World since: nothing it read stands
  const entries = {};
  const count = { due: due.length, prepared: 0, kept: 0, failed: 0 };
  const done = () => {
    prep.writePlanFile(file, { v: 1, kind: PLAN_KIND, at: new Date(now).toISOString(), world: worldId, entries });
    console.log(JSON.stringify({ prepared: count.prepared, kept: count.kept, failed: count.failed, due: count.due }));
    return count.failed ? 1 : 0;
  };
  if (!due.length) return done();   // a quiet tick reads no settlement
  const { createHearingWindow } = await import("../src/hearing-window.mjs");
  const edges = await completionEdges(world, createHearingWindow);
  for (const row of due) {
    const old = was?.entries?.[row.id];
    try {
      if (old && !(await preparedStale(row, old, { env }))) { entries[row.id] = old; count.kept += 1; continue; }
      entries[row.id] = await prepareCompletion(row, { now, edges, env });
      count.prepared += 1;
    } catch (e) {
      count.failed += 1;
      console.error(`[event-sparks] ${row.id} could not be prepared (${String(e?.defect ?? e?.message ?? e).split("\n")[0]}): it waits, nothing written`);
    }
  }
  return done();
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  if (arg(argv, "--prepare") != null) return prepareMain(argv, env);
  const town = arg(argv, "--town");
  const keyPath = arg(argv, "--key");
  const dry = argv.includes("--dry-run");
  if (!town || (!keyPath && !dry)) {
    console.error("usage: node deploy/event-sparks-pass.mjs --town <clone> --key <pem> [--world <clone>] [--registry <file>] [--drafts-from <UTC instant>] [--plan <plan>] [--progress <file>] | --town <clone> --dry-run [--drafts-from <UTC instant>]\n"
      + "       node deploy/event-sparks-pass.mjs --prepare <plan> [--world <clone>] [--drafts-from <UTC instant>]   (the keeping tick, off the lock: reads, writes only the plan)");
    return 2;
  }
  if (!existsSync(join(town, "WHITE_PAGES", "stamp-ledger.md"))) { console.error(`no stamp ledger under ${town}`); return 2; }
  const dirty = execFileSync("git", ["-C", town, "status", "--porcelain", "--", "WHITE_PAGES/stamp-ledger.md"], { encoding: "utf8" }).trim();
  if (dirty) {
    console.error("[event-sparks] the stamp ledger holds lines nobody committed — no completion runs on a ledger it could not put back; the next tick asks again");
    return 3;
  }
  // a cutoff that does not read as one UTC instant admits no free event, and the pass says so (exit 1); staked events go on
  const { draftsFrom, misconfigured } = cutoffFrom(argv);
  const now = Date.now();
  const due = await dueRows(now, draftsFrom, env);
  if (dry) { for (const r of due) console.log(JSON.stringify({ event: r.id, due: true, ends: r.ends, ...(r.fields?.stake ? {} : { free: true }) })); return misconfigured ? 1 : 0; }
  if (!due.length) return misconfigured ? 1 : 0;
  const registry = arg(argv, "--registry");

  const { completeEvent } = await import("../src/event-sparks.mjs");
  const { penTransaction } = await import("../src/write.mjs");
  const { townDay } = await import("../src/votes.mjs");
  const world = arg(argv, "--world") ?? env.WORLD_CLONE ?? resolve(HERE, "..", "world-clone");
  // POS-1327: the keeping tick hands its plan; then no settlement is read here, and an event the plan does not stand for waits
  const planFile = arg(argv, "--plan");
  let plan = null;
  if (planFile != null) {
    const prep = await import("../src/keep-preparation.mjs");
    try {
      plan = prep.readPlanFile(planFile, PLAN_KIND);
      if (plan.world !== prep.worldIdentity(world)) { console.error("[event-sparks] the World's settlements or blessed provider moved since the plan was prepared: every due event waits for a new one"); plan = null; }
    } catch (e) { console.error(`[event-sparks] the plan does not read (${String(e?.message ?? e).split("\n")[0]}): every due event waits for a new one`); plan = null; }
  }
  const edges = planFile == null ? await completionEdges(world, (await import("../src/hearing-window.mjs")).createHearingWindow) : [];
  const keyPem = readFileSync(keyPath, "utf8");
  const verifiedHead = arg(argv, "--verified-head");
  const arrival = verifiedHead == null ? null : arrivalOf(verifiedHead);
  // POS-1561: a completion's spark is a stamped mark (event-sparks.mjs § planSparkLeave), and its witnesses read the town roll
  // this process holds (world.mjs § witnessStampAt). This pass is its own process, so it loads that roll here, before any
  // write transaction, through the same producer the office's poll uses. A store that refuses leaves it unloaded, and the
  // stamp then says its witnesses are unread, with the reason: the completion goes on, and no empty town is invented.
  await (await import("../src/town-index-store.mjs")).refreshStoreRoll({ env }).catch(() => {});
  let refused = 0;
  let waited = 0;
  let unprepared = 0;
  let completed = 0;
  for (const row of due) {
    const preparation = planFile == null ? undefined : (plan?.entries?.[row.id] ?? null);
    const out = await penTransaction(town, () => completeEvent(row, { clone: town, keyPem, env, now, date: townDay(), edges, registry, draftsFrom, arrival, preparation }));
    // a free event's drafts are its host's private ones: the tick's log names none of them
    console.log(JSON.stringify(out?.free ? { event: out.event, completed: out.completed, free: true, act_id: out.act_id } : out));
    if (out?.completed) completed += 1;
    if (out?.error?.reason === "ledger-red") {
      console.error(`[event-sparks] the stamp ledger is red — ${due.length} due event(s) wait; no completion signs onto it`);
      writeProgress(argv, completed);
      return 4;
    }
    // POS-1166: a staked completion that meets a head nobody verified waits, and the pass goes on: every free event, every
    // held or refused row is still taken this pass. The keep tick verifies the new head off the lock and asks again (exit 5).
    if (out?.error?.reason === "unverified-head") { waited += 1; continue; }
    // POS-1327: an event with no preparation, or one that went stale, waits the same way, and the tick prepares it again off the lock
    if (out?.error?.reason === "stale-preparation") { unprepared += 1; continue; }
    if (out?.error) refused += 1;
  }
  writeProgress(argv, completed);
  if (waited || unprepared) {
    if (waited) console.error(`[event-sparks] ${waited} staked completion(s) wait for a verified head — the town clone is no longer the commit the keep tick verified (a completion this pass landed moves it); the tick verifies the new head off the lock and asks again`);
    if (unprepared) console.error(`[event-sparks] ${unprepared} completion(s) wait for a preparation that stands — none was made, or what it was read from moved; the tick prepares again off the lock and asks again`);
    return 5;
  }
  return refused || misconfigured ? 1 : 0;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
})();
if (isMain) main().then((code) => process.exit(code), (e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
