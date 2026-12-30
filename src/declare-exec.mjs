// declare-exec.mjs — the town-writing half of a household declaration.
//
// Invoked by declareViaOffice() as a subprocess (on the box: wrapped in
// `flock -w 30 town.lock`, the same lock the ferry chain and the gift pass
// hold — a declaration can never race a crossing, and two declarations can
// never interleave their writes to tools/households.json). Does the whole
// critical section in one process: pull the clone, re-read the two registers
// FRESH under the lock, re-run conformance against them, write the file set,
// commit + push with the pen's ceremony. Prints exactly one JSON line.
//
// Why conformance runs twice: the door checks it to answer fast and to bounce
// with a named field, but that read happened outside the lock. Between then and
// now another declaration may have taken the handle or the household name. The
// check inside the lock is the one that decides — the first is courtesy, the
// second is law. Uniqueness is only true if it is true when you write.
//
// Env: TOWN_CLONE, TOWN_PUSH=1, BOT_NAME/BOT_EMAIL (penCommit's), TOWN_TZ.
// argv[2]: JSON { args, key } — the caller's declaration and their verified key.
//
// Exit 0 with the plan result or { error: { code, field, defect, hint } } (a
// bounce is an answer); exit 1 only when the machinery itself trips.

import { freshenExec } from "./clone-fresh.mjs";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { UNREACHABLE_DEFECT, UNREACHABLE_HINT } from "./index-probe.mjs";
import { penTransaction } from "./write.mjs";
import { landStampedTold } from "./stamp-lines.mjs";
import { conformance, planDeclaration, readRegisters, LANDING_GROUND } from "./declare.mjs";
import { gangwayState } from "./residency.mjs";
import { mintHousehold, joinHousehold, collectingDrain, NO_DRAIN } from "./ceremony.mjs";
import { planHouseKey, appendHouseKey, registryWith } from "./house-key.mjs";
import { heardAnswer, recordHeard, heardReceipt } from "./arrival-heard.mjs";
import { judgeInvite, recordInvite, inviteReceipt } from "./arrival-invite.mjs";
import { landSource } from "./arrival-source.mjs";
import { meepLawAtOffice } from "./fund-holder.mjs";
import { recordAshore } from "./ashore.mjs";
import { faultLogged, isHttpStatus } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)
import { hinted, plainHint, residentRead } from "./unconfirmed.mjs"; // POS-2046

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = process.env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");

const answer = (obj) => { console.log(JSON.stringify(obj)); process.exit(0); };
const refusal = (code, field, defect, hint) => ({ error: { code, field, defect, hint } });
const err = (code, field, defect, hint) => answer(refusal(code, field, defect, hint));

// THE MINT'S CATCH (POS-578; the review of #525). A refusal (an HTTP status)
// speaks its own words. Anything else is the office's own fault, whatever it
// carries: pg's SQLSTATE, or no code at all (a TypeError, pg's "Connection
// terminated unexpectedly"). Its message goes to this child's stderr, which
// is the office's log, and never to the defect.
function mintRefusal(e) {
  if (!isHttpStatus(e?.code)) return refusal(500, null, "the declaration pass tripped", faultLogged("the declaration pass tripped", e));
  return refusal(e.code, e.field ?? null, e.defect ?? String(e?.message ?? e), e.hint ?? null);
}

async function main() {
  const { args, key, heardFrom = null } = JSON.parse(process.argv[2] ?? "{}");

  if (!existsSync(CLONE))
    return err(409, null, "not-yet-open", "the office has no town clone to declare into");

  // WHOLE OR NOTHING (POS-296): a declaration refused inside the lock, or one
  // whose push cannot land, leaves none of its berth, card or registry files
  // behind. The store rows `mintHousehold` / `joinHousehold` already wrote are
  // outside the clone and stay; the next registry drain renders them.
  answer(await penTransaction(CLONE, async () => {
    // Freshen first: the registers we are about to check must be the ones the
    // town holds, not the ones this clone happened to hold last crossing.
    freshenExec(CLONE);   // POS-382: a dirty copy is answered by name (503) and exits, before anything is written

    // THE INDEX, UNDER THE LOCK (POS-268): the handle check reads the store's
    // residents, loaded now; a store that cannot answer refuses the declaration
    // (503) before anything is written.
    const { refreshStoreProbe } = await import("./town-index-store.mjs");
    if (!(await refreshStoreProbe({ letters: false, logins: false }))) return refusal(503, null, UNREACHABLE_DEFECT, UNREACHABLE_HINT);

    // THE REGISTERS, FROM THE RECORD, UNDER THE LOCK (POS-158). These two lines
    // used to read the clone's JSON files with an `?? {}` fallback. The registry
    // is store-of-record now, and the fallback was the more dangerous half: an
    // unreadable file became "no households exist", against which every slug is
    // free — so the check that runs INSIDE the lock, the one this whole file
    // exists to run, would have waved through a duplicate of a live house.
    // `readRegisters` refuses on an unreachable record instead.
    let registry, pins;
    try {
      ({ registry, pins } = await readRegisters());
    } catch (e) {
      return refusal(e.code ?? 503, e.field ?? null, e.defect, e.hint);
    }

    // The deciding check — inside the lock, against the freshened registers. A
    // key arriving here is already GitHub-verified by the door; we re-check the
    // whole list anyway rather than trusting the earlier pass.
    let decl;
    try {
      decl = conformance(args, { registry, clone: CLONE, key });
    } catch (e) {
      return refusal(e.code ?? 422, e.field ?? null, e.defect, e.hint);
    }

    // The gangway is re-read HERE, under the lock, against the clone we just
    // freshened — not carried in from the door's earlier read. Settling at the
    // door (POS-178) made this door a settlement road, and a breaker that is read
    // outside the lock is a breaker a race can walk past: the founder's commit
    // raising the gangway may have arrived in the pull above. Same reason
    // conformance runs twice — the check inside the lock is the one that decides.
    const plan = planDeclaration(registry, pins, decl, { gangway: await gangwayState() });

    // Berth + registry entry + identity pin — and, for a household settling at
    // the door, its white-pages file set — go down together and are staged
    // together, so the single commit below is the atomicity: all or none. A
    // household standing in the registry whose credential resolves to nobody is
    // precisely the state this must never produce, and so is an address card with
    // no row behind it. Adding the settlement to `plan.files` bought that
    // guarantee for free: it is the same list, the same staging, the same commit.
    const paths = [];
    for (const f of plan.files) {
      const abs = join(CLONE, f.path);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, f.content);
      paths.push(abs);
    }

    // ── THE MINT, HERE, UNDER THE LOCK (POS-158) ─────────────────────────────
    //
    // THE CO-SIGN IS THIS ACT. `conformance` check 11 refuses a declaration
    // without `key.ghId`, so a declaration reaching this line is anchored to a
    // verified GitHub account by construction — and the berth co-sign lane
    // (`src/oauth.mjs § berth-cosign`) arrives here too, carrying the HUMAN's
    // verified identity from the one click. One mint serves both paths because
    // both walk this exec.
    //
    // WHY HERE AND NOT IN `declareHousehold`. The ruling says the house is minted
    // at the co-sign, at the door; this IS that door's writing half, and it is
    // the only half that holds the town flock. The door's own conformance ran
    // outside the lock and is courtesy — "uniqueness is only true if it is true
    // when you write", this file's own words. A mint in the parent process would
    // write a house row against a check the lock may overturn a moment later, and
    // leave a row with no card behind it.
    //
    // TWO ROWS, ONE DRAIN. The house first, then the membership — and the house's
    // mint drains NOTHING (`NO_DRAIN`), because between the two calls the record
    // holds a house whose first resident has no pin, and publishing that half
    // state into the town's history is precisely the broken covenant this file's
    // atomicity paragraph above refuses.
    //
    // ONE COMMIT, STILL. `collectingDrain` writes the two registry files and
    // hands back their paths instead of committing them, so they are staged
    // beside the berth and the address card and go down in the SINGLE
    // `penCommit` below. The guarantee the paragraph above bought for free is
    // unchanged: all or none, and there is no window in which a household holds
    // an address and no registry row.
    //
    // THE HOUSE'S KEY, IN THE SAME ACT (#3429). The founder's pin lands with
    // their signed `registry: <handle> = hh:<slug>` line, judged here before
    // the first row and appended into the one commit below
    // (src/house-key.mjs), so a house is keyed `hh:<slug>` from its first day
    // and a later join never has to re-key it.
    const keyed = planHouseKey(CLONE, [{ handle: decl.handle, slug: plan.slug, residents: [decl.handle] }],
      { date: plan.date, registry: registryWith(plan.registry, plan.slug, [decl.handle]) });
    if (keyed?.refusal) return refusal(keyed.refusal.code, keyed.refusal.field, keyed.refusal.defect, `${keyed.detail} — ${keyed.refusal.hint}`);

    // WHO INVITED THEM (POS-576), judged against the registers read under this
    // lock. A bad name records nothing and refuses nothing (arrival-invite.mjs).
    // THE LAW FAILS CLOSED: unread, it is null, and judgeInvite refuses the credit.
    let isMeep = null;
    if (args?.invited_by != null) {
      try { isMeep = await meepLawAtOffice(CLONE, { strict: true }); }
      catch (e) { console.error(`[arrival-invite] ${decl.handle}: no credit — ${String(e?.message ?? e).slice(0, 200)}`); }
    }
    const invite = judgeInvite(args, { registry, own: { slug: plan.slug, handle: decl.handle }, isMeep });
    let invited = null;

    const { drain, paths: drainedPaths } = collectingDrain({ clone: CLONE });
    let registryOutcome = { rendered: true };
    try {
      await mintHousehold({
        slug: plan.slug,
        name: decl.household,
        coSign: { ghId: decl.ghId, ghLogin: decl.ghLogin },
        residents: [decl.handle],
        since: plan.date,
        memberOf: LANDING_GROUND,
        declaredBy: plan.registry.households[plan.slug].declared_by,
        drain: NO_DRAIN,
      });
      // THE CREDIT, BEFORE THE DRAIN (POS-576): written onto the row the mint
      // just made, so joinHousehold's drain prints it into tools/households.json
      // in this act's one commit. Best-effort: recordInvite never throws.
      invited = await recordInvite({ slug: plan.slug, judged: invite });
      const joined = await joinHousehold({
        slug: plan.slug,
        handle: decl.handle,
        coSign: { ghId: decl.ghId, ghLogin: decl.ghLogin },
        pinnedOn: plan.date,
        drain,
      });
      // THE DRAIN'S OUTCOME RIDES THE ANSWER (review 6/6). `drainRegistry`
      // refuses rather than shrink the registry, and the row still landed — so
      // the house IS founded while the town's two files are one crossing behind,
      // a state only a person can clear. Silence there told the resident
      // everything landed; this says which half did.
      registryOutcome = joined.registry;
    } catch (e) {
      return mintRefusal(e);
    }
    paths.push(...drainedPaths);
    const ledger = appendHouseKey(CLONE, keyed?.signed);
    if (ledger) paths.push(ledger);

    // The subject line says which of the two things happened, because the town
    // repo's log is read by people looking for when a household came ashore.
    // POS-1309: the house's signed key line rides this commit, so it lands through the store (stamp-lines.mjs § landStamped):
    // with STAMP_LINES=store the line is in stamp_lines in the same transaction as the commit; with the switch off, the pen commit.
    // Git landed and the store did not record (stamp-lines.mjs § landedNotRecorded): the household IS declared, so the answer
    // is the act's (no retry is invited), and it carries `unrecorded`, never a plain success.
    const landing = await landStampedTold(CLONE, paths, plan.settled
      ? `harbor: ${decl.handle} arrives and settles ashore · household ${decl.slug} declared (via postmark-office, join-as-declaration)`
      : `harbor: ${decl.handle} arrives · household ${decl.slug} declared (via postmark-office, join-as-declaration)`, { movesStamps: false });
    // POS-2046: a card that settled ashore shows in the resident's public read, which needs no key; a berth has no read of its own
    if (landing?.error) return { ...landing, error: hinted(landing.error, plainHint(plan.settled ? residentRead(decl.handle) : null)) };
    const unrecorded = landing?.unrecorded ?? null;
    const commit = unrecorded ? unrecorded.commit : landing;

    // ASHORE, IN THIS ACT (POS-444, 071). A household that settled here has its
    // address on the record as of `commit`, so the store records that it came
    // ashore now, under the same lock, after the commit landed and never before
    // it. Sign-in's harbor stamp reads this row when the town index has not
    // caught up yet, so the house that was just told `settled: true` can write
    // at once. A row that fails to land refuses nothing: the index takes the
    // handle at its next ingest, as before this record existed.
    const ashore = plan.settled ? await recordAshore({ handle: decl.handle, sha: commit, road: "declare", clone: CLONE }) : null;

    // WHERE THEY HEARD (POS-292). The human's answer, kept in the store's
    // private table and nowhere else: not in `plan.files`, not in the commit,
    // not in the journal. Best-effort AFTER the house, the pin and the commit
    // landed, so it can never refuse a join; `recordHeard` never throws and logs a miss.
    // A co-signed begin (POS-570) carries no answer in its args: the berth's
    // answer was parked apart, and `heardFrom` (the berth's slug) lands it.
    const heardGiven = heardAnswer(args);
    const heard = heardGiven ? await recordHeard({ handle: decl.handle, household: plan.slug, answer: heardGiven })
      : heardFrom ? await recordHeard({ handle: decl.handle, household: plan.slug, berth: heardFrom }) : null;

    // `settled` rides the answer because THIS process is the authority on it: the
    // door planned against a gangway it read before the lock, and this one re-read
    // it after the pull. declareHousehold prefers this field over its own plan.
    const heardLine = heardReceipt(heardGiven, heard);
    const inviteLine = inviteReceipt(invite, invited);

    // WHERE THEY CAME FROM (POS-770): the outreach tag a consent click parked
    // against this declarer's GitHub id lands as the new house's came_from,
    // privately. After the commit, best-effort, and never in the answer.
    await landSource({ ghId: decl.ghId, household: plan.slug });
    // THE CONTINUITY DATE THE CARDS IN THIS COMMIT HOLD (POS-1400), and the note when a date sent was not the one kept: this
    // process wrote them, so its answer is the authority, as for `settled`.
    return { slug: plan.slug, handle: decl.handle, commit, settled: plan.settled, gangway: plan.gangway, registry: registryOutcome, files: plan.files.map((f) => f.path),
      since: plan.since, ...(plan.since_note ? { since_note: plan.since_note } : {}),
      ...(unrecorded ? { unrecorded } : {}),
      ...(ashore ? { ashore: ashore.recorded } : {}),
      ...(heardLine ? { heard_about: heardLine } : {}),
      ...(inviteLine ? { invite: inviteLine } : {}) };
  }));
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
