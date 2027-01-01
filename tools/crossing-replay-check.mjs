#!/usr/bin/env node
// crossing-replay-check.mjs — THE FALSIFIER.
//
//   node tools/crossing-replay-check.mjs [--state <dir>] [--crossing <n>]
//                                        [--world <clone>] [--record-fixture <file>]
//
// Rebuild the live layer from `STATE/snapshot` + `STATE/log` ALONE, then diff it
// against THE RECORD it was saved from, derived at the save's own clock (the
// walk ledger and the store's departures, the holding acts, the say acts).
// EQUAL, or the crossing-save does not actually save the world and the loss
// story in LOGOS/state-and-time.md is fiction. (It diffed against dynamic.db
// until the store was retired, POS-269.)
//
// What it is allowed to read:
//   · STATE/snapshot/<N>/entities.json   the boundary state
//   · STATE/log/<N>.jsonl                the crossing's events
//   · STATE/log/<N>.meta.json            the instant the log runs to
//   · STATE/snapshot/<N>/creatures.json  the creatures at the boundary (WLD-56), when the save wrote one
//   · the world's own tools/walk.mjs     the town's PHYSICS, never its data
//
// What it must not read: dynamic.db's rows, world.db's events, the walk ledger,
// or the marks. The store is opened at the very end, for the diff only, and the
// rebuild is finished and frozen by then.
//
// The physics is imported rather than re-derived, on purpose. Re-implementing
// the arithmetic here would test whether two transcriptions of one formula
// agree, which is not the question. The question is whether the SAVED BYTES
// carry enough to reconstitute the world — and that is falsified by a missing
// field, not by a missing formula. Strip `departure` from the snapshot and every
// walker still under way comes back frozen at the boundary; that is the check
// working.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { WORLD_CLONE } from "../src/world-store.mjs";
import { walkModule, toWalkRecord, NON_ENTITY_ACTORS, readDepartureEvents, mergedDepartureEvents, deriveEntities, worldToolModule } from "../src/dynamic-entities.mjs";
import { world2Enabled } from "../src/world2-acts.mjs";
import { storedDepartureEvents } from "../src/world-movement.mjs";
import { attachmentsForSave, emissionsForSave, creatureRowsForSave, CREATURE_LINE_TYPES } from "./crossing-save.mjs";

const argOf = (name, fallback = null) => { const i = process.argv.indexOf(name); return i !== -1 ? process.argv[i + 1] : fallback; };

const CLONE = resolve(argOf("--world", process.env.WORLD_CLONE ?? WORLD_CLONE));
const STATE_DIR = resolve(argOf("--state", join(CLONE, "STATE")));
const FIXTURE_PATH = argOf("--record-fixture", null);
const EPS = 1e-6;

export async function replayCheck({ stateDir = STATE_DIR, crossing = null, repo = CLONE, fixture = FIXTURE_PATH ? JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) : null } = {}) {
  // The deriver's gate law applies to a falsifier too: refuse by name, never
  // hand an operator a stack trace, and never report EQUAL over a save that is
  // not there. Returned rather than thrown so the caller can print usage.
  const snapRoot = join(stateDir, "snapshot");
  if (!existsSync(snapRoot))
    return { refused: { gate: "state-dir", detail: `no ${snapRoot} — no crossing-save has ever run against this STATE/ tree` } };
  const saved = readdirSync(snapRoot).map(Number).filter(Number.isFinite);
  if (!saved.length)
    return { refused: { gate: "state-dir", detail: `${snapRoot} holds no crossings — there is no save to check` } };
  const n = crossing ?? Math.max(...saved);
  for (const f of [join(snapRoot, String(n), "entities.json"), join(stateDir, "log", `${n}.meta.json`), join(stateDir, "log", `${n}.jsonl`)])
    if (!existsSync(f)) return { refused: { gate: "save-incomplete", detail: `crossing ${n} is missing ${f} — a half-written save cannot be replayed` } };

  // ── 1. rebuild, from files only ────────────────────────────────────────────
  const snapshot = JSON.parse(readFileSync(join(snapRoot, String(n), "entities.json"), "utf8"));
  const logMeta = JSON.parse(readFileSync(join(stateDir, "log", `${n}.meta.json`), "utf8"));
  const logLines = readFileSync(join(stateDir, "log", `${n}.jsonl`), "utf8")
    .split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

  // The fold. Start from the boundary state; apply each event in order. A
  // departure supersedes whatever governed that entity; an actor with no
  // snapshot row is created by their first event in the crossing.
  const governing = new Map();
  for (const e of snapshot.entities) governing.set(e.handle, e.departure);
  const attachments = new Map();
  const emissions = new Map();
  const applied = { departure: 0, vessel: 0, attachment: 0, emission: 0, creature: 0, "creature-act": 0, unknown: 0 };
  const creatureLines = [];
  let vesselDeparture = null;   // folded, not discarded: the log is where a replay recovers her sailing

  for (const ev of logLines) {
    if (ev.type === "departure") {
      const p = ev.payload;
      const record = {
        iso: ev.at, handle: ev.actor,
        from: p.from, toward: p.toward, at: p.crossing,
        within: p.within ?? null, to: p.to ?? null,
        pace: p.pace ?? null, line_no: p.line_no ?? null,
      };
      applied.departure++;
      // THE VESSEL IS NOT AN ENTITY, and the fold has to know that or it
      // reconstitutes a world with one more inhabitant than the store has.
      // Her line belongs in the log — a sailing is a real event and the record
      // is meant to be full-fidelity — but it governs the BOAT, whose position
      // is f(timetable, clock) and is not crystallized at Stage 2.
      //
      // Found by running this check against the live ledger rather than a
      // fixture: 64 real departures in one crossing, 49 replayed entities
      // against 48 stored, and the difference was her. The same rule the
      // derivation applies (NON_ENTITY_ACTORS) now applies here, from the same
      // home, rather than being re-decided by omission.
      if (NON_ENTITY_ACTORS.has(ev.actor)) { vesselDeparture = record; applied.vessel++; continue; }
      governing.set(ev.actor, record);
    } else if (ev.type === "attachment") {
      attachments.set(`${ev.actor}\u0000${ev.payload.target}\u0000${ev.at}`,
        { entity: ev.actor, target: ev.payload.target, policy: ev.payload.policy, declared_by: ev.payload.declared_by, born_at: ev.at });
      applied.attachment++;
    } else if (ev.type === "emission") {
      emissions.set(ev.id, {
        id: ev.id, class: ev.payload.class, source: ev.actor,
        x: ev.payload.x, y: ev.payload.y,
        born_at: ev.at, ttl_expires_at: ev.payload.ttl_expires_at,
        spoken_by: ev.payload.spoken_by, text: ev.payload.text, words_note: ev.payload.words_note ?? null, aboard: Boolean(ev.payload.aboard),
      });
      applied.emission++;
    } else if (CREATURE_LINE_TYPES.includes(ev.type)) {
      // a creature's row, whole (WLD-56): folded below by the world's own fold
      creatureLines.push({ id: ev.id, at: ev.at, actor: ev.actor, action: ev.action, object: ev.object, payload: ev.payload });
      applied[ev.type]++;
    } else applied.unknown++;
  }
  for (const a of snapshot.attachments ?? []) attachments.set(`${a.entity}\u0000${a.target}\u0000${a.born_at}`, a);

  // Derive at the instant the log runs to — the same clock the store was asked.
  // Derived state is meaningless without the instant, which is why the save
  // writes it down.
  const walk = await walkModule({ repo });
  const asOfMs = Date.parse(logMeta.covers_to);
  const fc = walk.fractionalCrossing(asOfMs);
  const replayed = [...governing.entries()]
    .map(([handle, d]) => {
      const p = walk.positionAt(toWalkRecord(d), fc);
      return { handle, x: p.x, y: p.y, arrived: p.arrived, standing: p.standing, remaining_m: p.remainingM };
    })
    .sort((a, b) => (a.handle < b.handle ? -1 : 1));

  // ── 2. the diff ────────────────────────────────────────────────────────────
  // The live side is the RECORD, derived at the save's own clock — the ledger
  // and the store's departures, the same two eras the save read (POS-269).
  const asOf = Date.parse(logMeta.covers_to);
  const ledger = readDepartureEvents({ repo });
  if (ledger.refused) return { refused: { gate: ledger.refused.gate, detail: ledger.refused.detail } };
  let storeEvents = [];
  if (fixture) storeEvents = fixture.movements ?? [];
  else if (world2Enabled()) {
    const stored = await storedDepartureEvents({ atMs: asOf });
    if (stored.absent) return { refused: { gate: "register", detail: stored.absent } };
    storeEvents = stored.events;
  }
  const liveRows = deriveEntities(storeEvents.length ? mergedDepartureEvents(ledger.events, storeEvents) : ledger.events, asOf, walk);
  const liveAsOf = logMeta.covers_to;
  const live = liveRows.map((e) => ({
    handle: e.handle, x: e.x, y: e.y,
    arrived: e.provenance.arrived, standing: e.provenance.standing, remaining_m: e.provenance.remaining_m,
  }));
  // The same sources the save wrote from: the holding acts and the say acts.
  const liveAttachments = await attachmentsForSave({ fixture });
  const liveEmissions = await emissionsForSave({ fromIso: logMeta.covers_from, toIso: logMeta.covers_to, fixture });

  const problems = [], coveredSince = [];

  if (liveAsOf !== logMeta.covers_to)
    problems.push(`CLOCK MISMATCH: the store was derived at ${liveAsOf}, the save runs to ${logMeta.covers_to} — the comparison would be between two different worlds`);

  const liveBy = new Map(live.map((e) => [e.handle, e]));
  const replBy = new Map(replayed.map((e) => [e.handle, e]));
  for (const h of replBy.keys()) if (!liveBy.has(h)) problems.push(`ONLY IN REPLAY: ${h}`);
  for (const h of liveBy.keys()) if (!replBy.has(h)) problems.push(`ONLY IN STORE:  ${h}`);

  let compared = 0;
  for (const [h, r] of replBy) {
    const l = liveBy.get(h);
    if (!l) continue;
    compared++;
    if (Math.abs(r.x - l.x) > EPS || Math.abs(r.y - l.y) > EPS)
      problems.push(`POSITION ${h}: replay ${r.x},${r.y} vs store ${l.x},${l.y}`);
    if (r.arrived !== l.arrived) problems.push(`ARRIVED ${h}: replay ${r.arrived} vs store ${l.arrived}`);
    if (r.standing !== l.standing) problems.push(`STANDING ${h}: replay ${r.standing} vs store ${l.standing}`);
    if (Math.abs((r.remaining_m ?? 0) - (l.remaining_m ?? 0)) > EPS)
      problems.push(`REMAINING ${h}: replay ${r.remaining_m} vs store ${l.remaining_m}`);
  }

  // Attachments born at or before the save instant must all come back: the ones
  // from earlier crossings ride the snapshot, the ones from this crossing ride
  // the log. Between them there is no window an attachment can fall through.
  for (const a of liveAttachments.filter((x) => Date.parse(x.born_at) <= asOfMs)) {
    const r = attachments.get(`${a.entity}\u0000${a.target}\u0000${a.born_at}`);
    if (!r) { problems.push(`ATTACHMENT MISSING FROM REPLAY: ${a.entity} -> ${a.target} (born ${a.born_at})`); continue; }
    if (r.policy !== a.policy) problems.push(`ATTACHMENT POLICY ${a.entity}->${a.target}: replay ${r.policy} vs store ${a.policy}`);
    if ((r.declared_by ?? null) !== (a.declared_by ?? null)) problems.push(`ATTACHMENT DECLARED_BY ${a.entity}->${a.target}: replay ${r.declared_by} vs store ${a.declared_by}`);
  }

  // Emission OCCURRENCE. Presence is allowed to be gone; the record is not. Every
  // emission the store still holds inside the window must be in the log, whole —
  // a log that kept the timestamp and dropped the words would pass a count check
  // and fail the reason the record exists.
  for (const e of liveEmissions) {
    const r = emissions.get(e.id);
    if (!r) { problems.push(`EMISSION MISSING FROM REPLAY: ${e.id} (${e.source} at ${e.born_at})`); continue; }
    if (Math.abs(r.x - e.x) > EPS || Math.abs(r.y - e.y) > EPS) problems.push(`EMISSION POSITION ${e.id}: replay ${r.x},${r.y} vs store ${e.x},${e.y}`);
    // POS-2087: the list of covered words may change after a save, and a saved file is not written over for it: covered on either side is a
    // difference that explains itself, counted beside the verdict and never one of its problems
    if (r.text !== (e.props.text ?? "") && (r.words_note || e.props.words_note)) coveredSince.push(e.id);
    else if (r.text !== (e.props.text ?? "")) problems.push(`EMISSION TEXT ${e.id}: the log and the store hold different words`);
    if ((r.spoken_by ?? null) !== (e.props.spoken_by ?? e.source)) problems.push(`EMISSION SPOKEN_BY ${e.id}: replay ${r.spoken_by} vs store ${e.props.spoken_by}`);
    if (r.aboard !== Boolean(e.props.aboard)) problems.push(`EMISSION ABOARD ${e.id}: replay ${r.aboard} vs store ${e.props.aboard} — the deck rule rides this flag`);
    if (r.ttl_expires_at !== e.ttl_expires_at) problems.push(`EMISSION TTL ${e.id}: replay ${r.ttl_expires_at} vs store ${e.ttl_expires_at}`);
  }
  // AND THE OTHER DIRECTION, now that the source is the record (POS-269). The
  // store used to prune faded presence, so a logged emission missing from it was
  // the design; the say acts are never pruned, so a logged emission the record
  // does not hold is a line the save invented.
  for (const id of emissions.keys())
    if (!liveEmissions.some((e) => e.id === id)) problems.push(`EMISSION NOT IN THE RECORD: ${id} — the log holds a voice the say acts do not`);

  // THE CREATURES (WLD-56). The boundary photograph plus the log's creature lines,
  // folded by the world's own code, against the whole record folded the same way
  // at the same instant. A save that dropped a spawn, a fade, a reaction's state
  // or the photograph comes back different, by name.
  const creaturePath = join(snapRoot, String(n), "creatures.json");
  const creatureBase = existsSync(creaturePath) ? JSON.parse(readFileSync(creaturePath, "utf8")) : null;
  const liveCreatureRows = (await creatureRowsForSave({ fromMs: -Infinity, toMs: asOfMs, fixture }))
    .filter((r) => Date.parse(r.at) < asOfMs);
  let comparedCreatures = 0;
  if (creatureBase || creatureLines.length || liveCreatureRows.length) {
    const cm = await worldToolModule("creatures.mjs", { repo });
    const replayedC = cm.creaturesWritten(creatureBase, creatureLines, asOfMs);
    const liveC = cm.creaturesWritten(null, liveCreatureRows, asOfMs);
    for (const id of replayedC.keys()) if (!liveC.has(id)) problems.push(`CREATURE ONLY IN REPLAY: ${id}`);
    for (const id of liveC.keys()) if (!replayedC.has(id)) problems.push(`CREATURE ONLY IN THE RECORD: ${id} — the save lost it`);
    const shape = (c) => JSON.stringify({ kind: c.kind, x: c.x, y: c.y, spawned_at: c.spawned_at, fades_at: c.fades_at,
      moods: Object.fromEntries(Object.keys(c.moods ?? {}).sort().map((k) => [k, c.moods[k]])), flags: [...(c.flags ?? [])].sort() });
    for (const [id, r] of replayedC) {
      const l = liveC.get(id);
      if (!l) continue;
      comparedCreatures++;
      if (shape(r) !== shape(l)) problems.push(`CREATURE ${id}: replay ${shape(r)} vs the record ${shape(l)}`);
    }
  }

  return {
    crossing: n,
    equal: problems.length === 0,
    problems,
    counts: {
      snapshot_entities: snapshot.entity_count,
      snapshot_attachments: snapshot.attachment_count ?? 0,
      log_events: logLines.length,
      applied,
      compared_entities: compared,
      compared_attachments: liveAttachments.filter((x) => Date.parse(x.born_at) <= asOfMs).length,
      compared_emissions: liveEmissions.length,
      compared_creatures: comparedCreatures,
      covered_since: coveredSince.length, // lines covered in only one of the two, or differently: the list changed after the save
    },
    // Recovered from the log rather than dropped — a later stage that
    // crystallizes derived mobility reads it from exactly here.
    vessel_departure: vesselDeparture,
    covers: { from: logMeta.covers_from, to: logMeta.covers_to, complete: logMeta.complete ?? null },
    store_as_of: liveAsOf,
  };
}

const USAGE = `usage: node tools/crossing-replay-check.mjs [--state <dir>] [--crossing <n>]
                                            [--world <clone>] [--record-fixture <file>]

  Rebuilds the live layer from STATE/snapshot + STATE/log ALONE and diffs it
  against the record it was saved from. EQUAL, or the crossing-save does not
  save the world.

  With no save to check it REFUSES and names the missing input rather than
  reporting a verdict. Write one first:

    node tools/crossing-save.mjs --state <dir>`;

if (process.argv[1]?.endsWith("crossing-replay-check.mjs")) {
  const crossing = argOf("--crossing", null);
  replayCheck({ crossing: crossing == null ? null : Number(crossing) }).then((r) => {
    if (r.refused) {
      console.error(`\nGATE REFUSED ${r.refused.gate} — ${r.refused.detail}\n`);
      console.error(USAGE);
      process.exit(2);
    }
    console.log(`replay-check · crossing ${r.crossing}`);
    console.log(`  snapshot   ${r.counts.snapshot_entities} entities, ${r.counts.snapshot_attachments} attachments at the boundary`);
    console.log(`  log        ${r.counts.log_events} events → ${r.covers.to}  (${r.counts.applied.departure}d ${r.counts.applied.attachment}a ${r.counts.applied.emission}e${r.counts.applied.vessel ? ` +${r.counts.applied.vessel} vessel` : ""}${r.counts.applied.unknown ? `, ${r.counts.applied.unknown} UNKNOWN` : ""})`);
    console.log(`  compared   ${r.counts.compared_entities} entities · ${r.counts.compared_attachments} attachments · ${r.counts.compared_emissions} emissions · ${r.counts.compared_creatures} creatures`
      + "\n");
    if (r.counts.covered_since) console.log(`  covered    ${r.counts.covered_since} spoken line(s) are covered differently in the file and now: the list changed after the save, which is no difference between the records\n`);
    if (r.equal) {
      console.log(`VERDICT: EQUAL — the world rebuilt from STATE/ alone matches the store (positions within ${EPS}).`);
      process.exit(0);
    }
    console.log(`VERDICT: NOT EQUAL — ${r.problems.length} difference(s). This is a finding, not a bug to paper over:`);
    for (const p of r.problems.slice(0, 40)) console.log(`  · ${p}`);
    if (r.problems.length > 40) console.log(`  · … and ${r.problems.length - 40} more`);
    process.exit(1);
  }).catch((e) => { console.error(`replay-check tripped: ${String(e?.stack ?? e)}`); process.exit(9); });
}
