#!/bin/sh
# office-keep.sh — the office's keeping tick: the clones, the ledger, the
# settlements row, the world hydration and the panes. Split out of the old
# office tick (POS-268, 2026-09-27) so the rehydrate unit held only the two
# hydrates and could be retired on its own. It was (POS-268 part 5b,
# 2026-10-08): office.db is no longer built anywhere, and the world hydration,
# the one rehydrate step something still reads, runs here
# (deploy/office-world-hydrate.sh, § the world hydration below). Nothing here
# reads or writes office.db.
#
# Snapshot-under-lock / derive-outside, the same shape office-tick.sh had since
# 2026-07-30: the lock covers only the pulls, the mint pass and a
# `git clone --local` snapshot (seconds); the panes publish runs against the
# frozen snapshot, so the hold never grows with the town's history (pulse
# wright-2026-07-30-office-tick-lock-starves-write-paths).
#
# Runs on postmark-office-keep.timer at :07/:22/:37/:52 — the clock the whole
# tick ran on before the split, so the pulls, the mint, the settlements row and
# the panes are exactly as fresh as they were. The world hydration, which the
# rehydrate ran two minutes after this tick, now runs inside it, after the
# settlements row: the same order, from the same fetch.
#
# Env (from /etc/postmark-office.env via the unit): TOWN_CLONE, WORLD_CLONE.
# And PG_LAW_INGESTER_PASSWORD (from /etc/postmark-world2-dev.env, read by
# systemd and handed in, optional): the world graph's store write takes the law
# pen. That file carries four store passwords, the OWNER's among them, so this
# script takes the one it needs into a shell variable and unsets all four
# before any child runs (§ the store's passwords, below).
# Cwd: /srv/postmark-office (the unit's WorkingDirectory).

set -eu

# ── THE STORE'S PASSWORDS NEVER REACH THE TICK'S CHILDREN (review-593 a) ─────
# The keep units read /etc/postmark-world2-dev.env for the law pen, and systemd
# hands every key in it to this script: four PG_*_PASSWORD values, the store
# owner's included. The tick runs town-repo code (tools/stamp-verify.mjs,
# tools/stamp-mint.mjs, tools/household-keys.mjs; since POS-994 the office's
# pinned copies of them, through src/town-tool.mjs) that has no business holding
# any of them. So the law pen's is kept in a shell variable, never exported, and
# all four leave the environment here, before the first child; the world step
# alone is handed the one it needs (§ the world hydration).
KEEP_LAW_PW="${PG_LAW_INGESTER_PASSWORD:-}"
unset PG_WORLD2_OWNER_PASSWORD PG_OFFICE_API_PASSWORD PG_LAW_INGESTER_PASSWORD PG_SNAPSHOT_READER_PASSWORD

# The tick says it is the tick: a tool that must never run here (the reviewed
# award pass, tools/post-award-plan.mjs, POS-290) refuses while this is set.
export OFFICE_KEEP=1

LOCK="${TOWN_LOCK:-/srv/postmark-office/town.lock}"
SNAP="$(mktemp -d /tmp/postmark-tick.XXXXXX)"

# ── THE RUN'S RECEIPT (POS-524) ──────────────────────────────────────────────
# Most steps below are NON-FATAL by design: each prints a line and the tick goes
# on. That let a step fail on every tick forever while the unit read green. So
# every step records its status (ok / refused / skip / notrun, with a reason
# from deploy/keep-history.mjs's fixed vocabulary — never tool output) with
# `keep_step`, into a file in SNAP (an absolute path, so it survives the
# subshells and the mint pass's `cd`), and the EXIT trap writes ONE receipt line
# per run to $KEEP_LOG, then cleans SNAP as before. The roll-call judges each
# step's scheduled streak from that log (postmark-office-keep.timer's outcome).
# The receipt is the tick's bookkeeping, never its work: a receipt that cannot
# be written says so loudly and changes nothing about the tick's exit.
#
# Provenance (Wright 2026-10-13): this unit is the scheduled one by contract;
# postmark-office-keep-by-hand.service runs the same script with
# POSTMARK_KEEP_SOURCE=by-hand, and a hand run never extends or clears a
# scheduled streak. Starting THIS unit by hand records "scheduled": an accepted
# limitation (deploy/DEPLOY.md § the keeping tick's receipt).
#
# The path is a proposal for the owner's box review (POS-524): the directory
# must exist and be writable by the unit's user, or every run says so here and
# the roll-call reads the log as missing.
KEEP_LOG="${OFFICE_KEEP_LOG:-/srv/postmark-harbor/office-keep.jsonl}"
KEEP_SOURCE="${POSTMARK_KEEP_SOURCE:-scheduled}"
KEEP_RUN="${INVOCATION_ID:-$(date -u +%Y%m%dT%H%M%SZ)-$$}"
KEEP_STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
KEEP_STEPS="$SNAP/keep-steps"
KEEP_SIGNAL=""
keep_step() { printf '%s\t%s\t%s\n' "$1" "$2" "${3:-}" >> "$KEEP_STEPS" 2>/dev/null || true; }
# Exactly once, from the top shell's EXIT only (a subshell never inherits the
# trap). The log's own lock serializes this read-modify-replace against any
# other finisher (a hand run beside the timer's); it is NOT the town lock, so a
# finisher never waits on, or holds, the work.
keep_finish() {
  keep_rc="$1"
  set +e
  if [ -z "${KEEP_DONE:-}" ]; then
    KEEP_DONE=1
    if ! (
      flock -w 20 8 || { echo "[office-keep] RECEIPT NOT WRITTEN — the receipt log's lock was not free within 20 s; the roll-call will read this run as missing" >&2; exit 0; }
      node /srv/postmark-office/deploy/keep-history.mjs write --log "$KEEP_LOG" --steps "$KEEP_STEPS" \
          --source "$KEEP_SOURCE" --run "$KEEP_RUN" --started "$KEEP_STARTED" --exit "$keep_rc" ${KEEP_SIGNAL:+--signal "$KEEP_SIGNAL"} \
        || echo "[office-keep] RECEIPT NOT WRITTEN to $KEEP_LOG (the line above names why) — the tick's work is unaffected; the roll-call will read this run as missing" >&2
    ) 8>>"$KEEP_LOG.lock"; then
      echo "[office-keep] RECEIPT NOT WRITTEN — $KEEP_LOG.lock could not be opened; the roll-call will read this run as missing" >&2
    fi
  fi
  rm -rf "$SNAP"
}
trap 'keep_finish $?' EXIT
# A stopped unit signals the tick: these turn the signals into exits so the
# EXIT trap above writes the receipt (the mint pass keeps its own traps below).
# Only SIGKILL and power loss escape, and the roll-call's staleness catches them.
trap 'KEEP_SIGNAL=TERM; exit 143' TERM
trap 'KEEP_SIGNAL=INT; exit 130' INT
trap 'KEEP_SIGNAL=HUP; exit 129' HUP
# THE STORE'S REGISTRY for the town's tools this tick runs (POS-345): they read
# `--registry "$REGISTRY_FILE"`, never the printed tools/households.json and
# tools/github-ids.json. Written inside the flock below; when the store cannot be
# read nothing is written, and each tool handed the path refuses by name.
REGISTRY_FILE="$SNAP/registry.json"

# ── THE TICK'S OWN UNLANDED COMMIT (POS-1030) ────────────────────────────────
# 2026-11-13 15:24Z: the mint pass committed two owed bug-stage payments, its
# push lost a race to the Bug Catcher, and the commit stayed in the town clone
# ahead of main. Every later tick's `pull --ff-only` refused, and the clone
# stayed wedged until a hand reset it at 16:02Z. A commit is not a push, and a
# push that answers no is not proof that nothing landed: the remote may have
# taken it and the answer been lost. So THE REMOTE TIP IS THE RECEIPT, as it is
# for the pen's own ceremony (src/write.mjs § landCommit):
#   · the mint pass records its commit and that commit's parent in the clone's
#     git directory BEFORE it pushes, so a tick stopped between the two leaves
#     the record for the next one;
#   · a push that answers no is settled at once, from a fresh fetch:
#       landed       the commit is on the town's main: the push is done,
#                    whatever it answered, and nothing is minted again;
#       unmade       it is not, and the clone's HEAD is still exactly that
#                    commit on its recorded parent: it is unmade, `reset --keep`
#                    to the parent, which moves only the commit's own change
#                    and refuses rather than touch other dirt. Every row in it
#                    is derived, so the next tick mints them once, on main's
#                    new tail. A signed line is never rebased;
#       unconfirmed  the fetch or a read failed: nothing is discarded, the
#                    record stays, and the next tick asks again;
#       moved        another writer has committed on top of it in the clone:
#                    that work is never taken away, so nothing is reset and the
#                    record stays;
#       gone         it is in neither the clone nor the town's main (a hand
#                    reset it away): nothing of the tick's is left to settle;
#   · the next tick settles any record BEFORE its pull, and signs no new line
#     while one is still unsettled.
# Only the commit the record names is ever unmade. Nothing earlier (a drain's
# commit, the store runner's landed mint) is touched. Always answers 0, with
# one word on stdout; what it did goes to the journal from its callers.
KEEP_UNLANDED_NAME=office-keep-unlanded
keep_settle_unlanded() {
  # no git directory holds no record: whatever is wrong with the clone, its pull says so
  ku_dir="$(git -C "$TOWN_CLONE" rev-parse --absolute-git-dir 2>/dev/null)" || { echo none; return 0; }
  ku_rec="$ku_dir/$KEEP_UNLANDED_NAME"
  [ -s "$ku_rec" ] || { echo none; return 0; }
  ku_own="" ku_base=""
  read -r ku_own ku_base < "$ku_rec" || true
  if [ -z "$ku_own" ] || [ -z "$ku_base" ]; then echo unconfirmed; return 0; fi
  git -C "$TOWN_CLONE" fetch -q origin || { echo unconfirmed; return 0; }
  # merge-base --is-ancestor: 0 is yes, 1 is no, anything else is a read that failed
  if git -C "$TOWN_CLONE" merge-base --is-ancestor "$ku_own" "@{upstream}" 2>/dev/null; then
    rm -f -- "$ku_rec"; echo landed; return 0
  else ku_rc=$?; fi
  [ "$ku_rc" = 1 ] || { echo unconfirmed; return 0; }
  ku_head="$(git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null)" || { echo unconfirmed; return 0; }
  if [ "$ku_head" = "$ku_own" ]; then
    ku_parent="$(git -C "$TOWN_CLONE" rev-parse "$ku_own^" 2>/dev/null)" || { echo unconfirmed; return 0; }
    [ "$ku_parent" = "$ku_base" ] || { echo unconfirmed; return 0; }
    if git -C "$TOWN_CLONE" reset -q --keep "$ku_base"; then rm -f -- "$ku_rec"; echo unmade; else echo rollback-failed; fi
    return 0
  fi
  if git -C "$TOWN_CLONE" merge-base --is-ancestor "$ku_own" HEAD 2>/dev/null; then echo moved; return 0
  else ku_rc=$?; fi
  [ "$ku_rc" = 1 ] || { echo unconfirmed; return 0; }
  rm -f -- "$ku_rec"; echo gone
}

# ── THE TOWN LOCK IS HELD TO MOVE OR READ THE SHARED CLONE, NEVER ACROSS A WHOLE-LEDGER VERIFY (POS-1166) ──
# Rei, 2026-11-21: "My supper-walk request timed out". Every resident write waits 30 s on town.lock, and this tick held it 57–70 s
# a run through the stamp ledger's whole verify, so a walk that met it bounced. Wright: "a resident's write never waits on a
# whole-ledger verify". Rivet's sketch (a), as built:
#   · UNDER THE LOCK, SHORT (the arrival): the settle, pull, fetch, registry and drains as before, then the view the verifier will
#     read is recorded: HEAD, whether the shared clone's view is clean, and whether an unlanded commit of the tick's stands.
#   · OFF THE LOCK (the plan): a snapshot clone of exactly that commit, in SNAP, never the shared clone. The arrival verify, the
#     mint (or the store mint's decision and signature), the welcome, invite, stage and ballot passes, and the strict verify over
#     any bytes they changed all run THERE. The shared clone is never written while a candidate is in progress.
#   · UNDER THE LOCK, SHORT (the landing): the candidate lands only on its unchanged baseline, the same clean head with no unlanded
#     record; anything else is stale and nothing lands (its rows re-derive on the next tick, which decides from the new head; a
#     signed line is never moved onto another tail). The landing is the protocol it always was: the commit, the unlanded record,
#     the push and its settling, or the store's own short transaction. Then the sparks, told the verified head, and the Hearth
#     joins, and the head the panes publish is recorded; the publication snapshot is cloned at that head after the lock.
# The verifier reads the whole town view, not the ledger alone (signatures, the witnessed mail, the keys, the ballots and pots, the
# dials), so the freshness is the whole view: the same commit and nothing tracked or staged changed. What lands is a commit, so the
# view verified is the commit's tree: an untracked file (a resident's stray draft, a room directory nobody committed) is in no
# commit, never lands and is never read by the plan's snapshot, so it neither blocks the plan nor is touched by it. (The old pass
# ran in the shared clone and could read such a room into the derivation; the snapshot cannot.)
KEEP_BASE="$SNAP/arrival"
KEEP_VERDICT="$SNAP/verdict"
KEEP_CANDIDATE="$SNAP/candidate.ledger"
KEEP_MINT_PLAN="$SNAP/mint-plan.json"
KEEP_WORK="$SNAP/work"
# A scratch checkout (about 540 MiB on the box's town) is let go the moment nothing reads it any more, off the lock: the plan's
# once its candidate and plan files are written, each sparks round's once its verdict is saved. So SNAP holds ONE checkout at a
# time (the plan's, then each round's, then the panes'), never one per round. Only paths under SNAP, as keep_finish's own.
keep_release() { case "$1" in "$SNAP"/?*) rm -rf -- "$1" ;; esac; }
# The instrument for HOLD DURATIONS is the kernel's monotonic uptime (/proc/uptime, read by the shell itself: no fork, no PATH, in
# hundredths of a second), never the calendar. A wall-clock step (NTP, a manual set) between a lock's grant and its release made
# `date` run backwards and the line print a negative figure (POS-1166). Calendar time stays on the receipts and the run stamps above.
# A read that fails prints x, and keep_held then says the hold was NOT MEASURED: unknown is never zero and never clamped.
keep_now_ms() {
  if read -r kn_up _ </proc/uptime 2>/dev/null; then
    case "$kn_up" in
      *[!0-9.]*|.*|*.|*.*.*) ;;
      [0-9]*.[0-9][0-9]*)
        kn_int="${kn_up%%.*}"; kn_frac="${kn_up#*.}"
        kn_frac="${kn_frac%"${kn_frac#??}"}"   # the first two decimals: hundredths
        kn_frac="${kn_frac#0}"; kn_frac="${kn_frac:-0}"   # no leading zero: dash reads 08 as a bad octal
        echo "$(( (kn_int * 100 + kn_frac) * 10 ))"; return 0 ;;
    esac
  fi
  echo x
}
# One journal line per hold, measured the same way each time: from the lock's grant to its release.
keep_held() {
  kh_now="$(keep_now_ms)"
  case "$kh_now$2" in *[!0-9]*) echo "[office-keep] town lock held ? ms ($1)" >&2 ;; *) echo "[office-keep] town lock held $((kh_now - $2)) ms ($1)" >&2 ;; esac
}
# POS-1327: one journal line per pass's PART, measured the same way: `pass <sparks|hearth_joins> <prepare|apply> N ms (<locked|unlocked>,
# <what it found>)`. The hold lines above stay the whole holds; these say what inside (or outside) them took the time. Counts and exits
# only, never a payload.
keep_pass() {
  kp_now="$(keep_now_ms)"
  case "$kp_now$3" in *[!0-9]*) echo "[office-keep] pass $1 $2 ? ms ($4)" >&2 ;; *) echo "[office-keep] pass $1 $2 $((kp_now - $3)) ms ($4)" >&2 ;; esac
}
# POS-1327: every read the tick makes OFF the lock to prepare is bounded: a git or a preparation that does not finish in time is killed
# (`timeout`; KILL 10 s after the TERM) and the step refuses by name, writing nothing; the next tick asks again. A write (a commit, a
# push, a roll-back, a signature) is never under such a deadline.
KEEP_PREPARE_TIMEOUT="${KEEP_PREPARE_TIMEOUT:-300}"
KEEP_GIT_READ_TIMEOUT="${KEEP_GIT_READ_TIMEOUT:-120}"
# The shared clone's view, one line: "<head> clean|dirty unlanded|none". Dirty is anything tracked or staged that differs from
# HEAD. Exit 1 when a read fails, which no caller ever takes for clean.
keep_view() {
  # bounded (POS-1327): the sparks rounds and the Hearth read this view off the lock; a read that does not answer is a failed read
  kv_head="$(timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null)" || return 1
  # --no-optional-locks: a plain status refreshes and saves the index under .git/index.lock, and the sparks rounds read this view
  # OFF the town lock, where that would bounce a resident's `git add` with "index.lock exists" (tools/clone-state.mjs, src/write.mjs)
  kv_dirty="$(timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git -C "$TOWN_CLONE" --no-optional-locks status --porcelain --untracked-files=no 2>/dev/null)" || return 1
  kv_dir="$(timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git -C "$TOWN_CLONE" rev-parse --absolute-git-dir 2>/dev/null)" || return 1
  kv_rec=none
  [ -s "$kv_dir/$KEEP_UNLANDED_NAME" ] && kv_rec=unlanded
  if [ -z "$kv_dirty" ]; then kv_clean=clean; else kv_clean=dirty; fi
  printf '%s %s %s\n' "$kv_head" "$kv_clean" "$kv_rec"
}

# ── the staked events that ended become sparks (POS-1035; call 22) ──────────
# Under the town lock, and AFTER the mint has committed, pushed and
# synced: each completion signs its own two lines, lands them in its own
# store transaction and commits them itself, and one that cannot land puts
# its lines back — true only on a clean ledger, so the pass refuses a dirty
# one (exit 3) and the next tick asks again. And no completion signs onto a
# ledger the mint would not: the pass is handed the tick's verdict (POS-1166),
# the commit verified whole OFF the lock (by the plan, the landing, or a sparks
# round), or `red`, and a completion signs only while the clone IS that
# clean commit; otherwise it waits (exit 5) for a sparks round to verify the
# new head, and nothing is verified under the lock. A red ledger is refused
# (exit 4). A quiet tick (nothing due) asks nothing. Non-fatal.
# A free event (posted before events were staked) makes its rooms' drafts only when it ends after EVENT_DRAFTS_FROM, one UTC
# instant in the unit's env file (/etc/postmark-office.env), set once at deploy (POS-1035/e; Wright 04:58:48Z). Unset: none.
# Run under the lock; leaves sparks_rc, and $SNAP/sparks.rc and $SNAP/sparks.progress (moved: a completion landed) for the rounds.
# POS-1327: it completes each due event from the tick's own PREPARATION (KEEP_SPARKS_PLAN, made off the lock by keep_sparks_prepare
# below), only while what it was read from still stands; an event with none, or a stale one, waits (exit 5) and a round prepares it
# again off the lock. No evidence is read, and no settlement asked, under the lock.
KEEP_SPARKS_PLAN="$SNAP/sparks-plan.json"
keep_sparks_prepare() {
  kp_t0="$(keep_now_ms)"
  kp_rc=0
  timeout -k 10 "$KEEP_PREPARE_TIMEOUT" node /srv/postmark-office/deploy/event-sparks-pass.mjs --prepare "$KEEP_SPARKS_PLAN" --world "$WORLD_CLONE" \
      ${EVENT_DRAFTS_FROM:+--drafts-from "$EVENT_DRAFTS_FROM"} || kp_rc=$?
  keep_pass sparks prepare "$kp_t0" "unlocked, rc $kp_rc"
  [ "$kp_rc" = 0 ] || echo "[office-keep] event sparks: the preparation did not finish whole (exit $kp_rc: the lines above name why, or its deadline of ${KEEP_PREPARE_TIMEOUT} s passed) — an event it could not prepare waits; nothing was written" >&2
  return 0
}
keep_sparks() {
  ks_before="$(git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null || echo none)"
  ks_t0="$(keep_now_ms)"
  sparks_rc=0
  : > "$SNAP/sparks.completed"
  node /srv/postmark-office/deploy/event-sparks-pass.mjs \
      --town "$TOWN_CLONE" --key /srv/postmark-office/stamp-key.pem --world "$WORLD_CLONE" --registry "$REGISTRY_FILE" \
      --verified-head "$(cat "$KEEP_VERDICT" 2>/dev/null || echo unverified)" \
      --plan "$KEEP_SPARKS_PLAN" --progress "$SNAP/sparks.completed" \
      ${EVENT_DRAFTS_FROM:+--drafts-from "$EVENT_DRAFTS_FROM"} || sparks_rc=$?
  echo "$sparks_rc" > "$SNAP/sparks.rc"
  ks_done="$(cat "$SNAP/sparks.completed" 2>/dev/null || true)"
  case "$ks_done" in ''|*[!0-9]*) ks_done=0 ;; esac
  # progress is a completion landed: a staked one moves the head; a free one (drafts and a receipt in the store) may not
  if [ "$(git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null || echo none)" != "$ks_before" ] || [ "$ks_done" -gt 0 ]; then echo moved > "$SNAP/sparks.progress"; else echo idle > "$SNAP/sparks.progress"; fi
  [ "$ks_done" -gt 0 ] && printf '%s\n' "$ks_done" >> "$SNAP/sparks.moves"
  keep_pass sparks apply "$ks_t0" "locked, rc $sparks_rc, completed $ks_done"
  case "$sparks_rc" in
    0) keep_step sparks ok ;;
    3) keep_step sparks skip prereq:clean_ledger ;;
    5) keep_step sparks skip prereq:verified_head
       echo "[office-keep] event sparks WAIT — a completion met a head this tick has not verified (one landed before it moves the clone), or a preparation that no longer stands; the tick verifies and prepares again off the lock and asks again" >&2 ;;
    4) keep_step sparks refused ledger-red
       echo "[office-keep] event sparks OFF — the ledger is red (stamp-verify above names the line), so no completion signs onto it; the next tick asks again" >&2 ;;
    *) keep_step sparks refused "exit:$sparks_rc"
       echo "[office-keep] event-sparks pass had refusals (non-fatal) — the next tick asks again" >&2 ;;
  esac
}
# ── a merged Hearth design joins the Hearth ballot, and its entry pay is queued (STAR-237) ──
# Darko, 2026-11-22: "for the ballot, why doesn't it automatically appear?" / "yes pleae". AFTER the mint, the sparks and every other
# write to the clone have landed: each merged design on the town's main (a folder of PROJECTS/household-hearths with a hearth.html, its
# author bound to a resident) that is not yet a candidate of the Hearth ballot joins it through the ballot's own amend act (the office's
# hand, in the act log), in one amend and one town commit, but only while the ballot's join window allows: the design's merge day (New
# York) on or before its join-through day AND the run day on or before join-through + 1 day (a day's grace for a merge late on the last
# day); after that nothing joins. Then the Hearth quest's pass is PLANNED, never run (POS-632: Wright reads every owed entry and applies
# by hand; tools/quest-pay-plan.mjs refuses the tick by design): what it finds owed is raised as ONE row for the operator, a file beside
# the receipt log with the entries, the households and the digest, and the receipt says `ok owed:hearth_entry`. Non-fatal: the next tick
# asks again. POS-1327: all of that is READ, and it grows with every design and the town's history, so it is PREPARED off the lock on a
# snapshot of one commit (§ THE HEARTH, below) and only APPLIED here, under the lock, while the clone is still that commit: exit 0
# nothing owed · 4 owed, row raised (still ok) · 6 stale (the tick prepares again) · anything else refused.
keep_hearth_apply() {
  hj_t1="$(keep_now_ms)"
  hj_rc=0
  node /srv/postmark-office/deploy/hearth-joins.mjs --apply "$1" --town "$TOWN_CLONE" --owed "$(dirname "$KEEP_LOG")/hearth-entry-owed.json" || hj_rc=$?
  keep_pass hearth_joins apply "$hj_t1" "locked, rc $hj_rc"
  case "$hj_rc" in
    0) keep_step hearth_joins ok ;;
    4) keep_step hearth_joins ok owed:hearth_entry
       echo "[office-keep] the Hearth entry pay is OWED — the row and its digest are in $(dirname "$KEEP_LOG")/hearth-entry-owed.json; Wright reads each entry and applies by hand (POS-632)" >&2 ;;
    6) keep_step hearth_joins refused moved ;;
    *) keep_step hearth_joins refused "exit:$hj_rc"
       echo "[office-keep] hearth joins had refusals (non-fatal) — the lines above name each one; the next tick asks again" >&2 ;;
  esac
  return 0
}

# ── under the lock: mutate + snapshot (seconds) ──────────────────────────────
# The world clone gets FETCH, never pull: its checkout is the write pen's
# (ensureDraftCheckout reseats it per-write), and a pen branch diverged from a
# Worldkeeper rewrite is a NORMAL between-writes state — a pull there killed
# the tick with "Not possible to fast-forward" the first time S5's rewrite met
# an unpushed pen commit. Reads only need origin refs freshened. The town
# clone keeps --ff-only pull loud on purpose: its main diverging IS a fault.
(
  # Fatal as before (set -e): each records its refusal and exits with its own code.
  flock -w 300 9 || { keep_rc=$?; keep_step lock refused "exit:$keep_rc"; exit "$keep_rc"; }
  keep_step lock ok
  held_from="$(keep_now_ms)"
  # An earlier tick's mint commit whose landing it could not confirm is settled
  # first (§ the tick's own unlanded commit), so this pull meets a clone that
  # holds nothing of the tick's that the town's main does not.
  ku_settled="$(keep_settle_unlanded)"
  case "$ku_settled" in
    none) ;;
    landed) echo "[office-keep] an earlier tick's mint commit, whose push answered no, is on the town's main after all: it landed, and nothing is minted again" >&2 ;;
    unmade) echo "[office-keep] an earlier tick's mint commit never landed: it is UNMADE to its parent so this pull can move; its rows are derived, and this tick mints them on main's tail" >&2 ;;
    gone) echo "[office-keep] an earlier tick's unlanded mint commit is no longer in the clone (reset away by hand); its record is cleared" >&2 ;;
    *) echo "[office-keep] an earlier tick's mint commit could not be settled ($ku_settled): it is KEPT, and no new line is signed onto it (git -C $TOWN_CLONE log -1; the record is $KEEP_UNLANDED_NAME in its git directory)" >&2 ;;
  esac
  git -C "$TOWN_CLONE" pull --ff-only -q || {
    keep_rc=$?
    case "$ku_settled" in unconfirmed|moved|rollback-failed) keep_step pull refused "$ku_settled" ;; *) keep_step pull refused "exit:$keep_rc" ;; esac
    exit "$keep_rc"
  }
  case "$ku_settled" in
    landed) keep_step pull ok landed-unacked ;;
    unmade|gone) keep_step pull ok "$ku_settled" ;;
    *) keep_step pull ok ;;
  esac
  git -C "$WORLD_CLONE" fetch --prune -q origin || { keep_rc=$?; keep_step fetch refused "exit:$keep_rc"; exit "$keep_rc"; }
  keep_step fetch ok
  if node /srv/postmark-office/deploy/registry-file.mjs "$REGISTRY_FILE"; then keep_step registry ok
  else keep_step registry refused "exit:$?"
    echo "[office-keep] the store's registry could not be read — every town check below that needs it refuses this tick, by name" >&2
  fi
  # settle-on-tick (Keemin, 2026-09-29; overturns #3231's "no timer"): every
  # join merged since the last tick is bound here — the pen's residency/* and
  # hand-written single-address joins — BEFORE the mint catch-up and the
  # welcome pass below. A handle bound first is paid its bundle under its
  # GitHub id; one bound after is paid under its card username, and binding it
  # then puts two welcome lines in one house (Wildcat, 2026-09-28). Inside this
  # flock, so the pass calls settle-join's critical section directly. NON-FATAL
  # like the mint: a join that cannot settle now is logged and asked again.
  if node /srv/postmark-office/deploy/settle-pass.mjs \
      --town "$TOWN_CLONE" --cursor /srv/postmark-office/settle-pass.cursor; then keep_step settle ok
  else keep_step settle refused "exit:$?"
    echo "[office-keep] settle pass FAILED (non-fatal) — the lines above name why; the next tick asks again from the same cursor" >&2
  fi
  # standing-on-tick (POS-347, 2026-10-04): the standing ledger is a store
  # table now (standing_acts, 060) and tools/standing-ledger.md its export. The
  # drain adopts any line committed to the file by hand (the store reads git),
  # then renders the file from the store and commits it only when it differs.
  # The Registrar's door renders in its own act; this catches a hand line, and
  # a door act whose push was lost. NON-FATAL: the doors read the store, not the
  # file, so a drain that cannot run leaves only the export (the witness's copy)
  # one tick behind, and the next tick asks again.
  if node /srv/postmark-office/tools/standing-drain.mjs --apply --clone "$TOWN_CLONE"; then keep_step standing ok
  else keep_step standing refused "exit:$?"
    echo "[office-keep] standing drain FAILED (non-fatal) — the line above names why; the doors read the store and are unaffected" >&2
  fi
  # gangway-on-tick (POS-353): the same shape for HARBOR/GANGWAY.md — a
  # founder commit to the file is adopted, then the file is rendered from the
  # store. Non-fatal: every arrival road reads the store, not the file.
  if node /srv/postmark-office/tools/gangway-drain.mjs --apply --clone "$TOWN_CLONE"; then keep_step gangway ok
  else keep_step gangway refused "exit:$?"
    echo "[office-keep] gangway drain FAILED (non-fatal) — the line above names why; the arrival roads read the store and are unaffected" >&2
  fi
  # THE ARRIVAL, RECORDED (POS-1166): the view the plan will verify. A read that fails records nothing, and the plan refuses by name.
  keep_view > "$KEEP_BASE" 2>/dev/null || : > "$KEEP_BASE"
  keep_held arrival "$held_from"
) 9>>"$LOCK"

  # mint-on-tick (2026-08-06): a MANUAL crossing delivers without minting (the
  # key is box custody), opening an owed-window that used to last until the
  # next automated crossing — and a settlement landing inside it refuses
  # (S18, 06:00Z, correctly). This closes any such window within one tick.
  # Idempotent (--append skips recorded lines; no-op is the normal case);
  # non-fatal — the tick's real job is never held hostage by the mint, and a
  # red ledger stays the keeper's gate's finding. Same key the crossing signs
  # with, same flock we are already holding.
  # welcome-on-tick (2026-09-17): the welcome bundle (founder-ruled 09-14) is
  # ✦5 to every household once, at its first resident. It is NOT derived from
  # the mail, so `--append` above does not and cannot write it — the town's own
  # registry row, its grammar note and its `--welcome` header all say "the
  # office writes the bundle at a crossing", and until this line nothing did.
  # Measured on the train tip: 6 households admitted after the 09-14 by-hand
  # pass held no bundle and no scheduled thing would ever have paid them.
  #
  # ORDER IS LOAD-BEARING, and it is the town's refusals that fix it: `--welcome`
  # declines onto an unsettled tail ("run --append first") and declines a date
  # before the ledger's last. So it runs AFTER the mint pass and BEFORE verify,
  # inside this same flock, with the same key — its rows are verified and pushed
  # by the commit already below rather than sitting unsealed until the next tick.
  #
  # It mints only households the town's own `--welcome-plan` names, and the
  # town's once-per-household law refuses a second bundle on its own.
  #
  # ⚑ ITS EXIT IS SWALLOWED ON PURPOSE, and the first draft of this line got it
  # wrong. Chained with `&&`, one refused bundle would have stopped `stamp-verify`
  # and the commit below — stranding the `--append` rows that DID land, unsealed
  # and unpushed, until a later tick. A refusal means one household waits one
  # crossing; it must never hold the mint pass hostage. Bad rows are still caught:
  # anything this writes goes through the verify below it.
  #
  # ⚑ WHOLE OR NOTHING (POS-295, 2026-09-28). On 09-28 the verify failed on an
  # OLDER committed line (red since 13:59Z), the `&&` chain skipped the commit,
  # and nothing restored the file: Corey's appended welcome sat uncommitted in
  # the town clone from 18:37Z to 23:31Z, and every office write that pulls it
  # refused. Two rules now, both below:
  #   · CHECK BEFORE WRITING. A ledger that arrives red appends nothing, and the
  #     journal says the catch-up is off and why. A green arrival is the only
  #     state a new row is signed onto.
  #   · A FAILED CHECK AFTER WRITING PUTS THE CLONE BACK: the ledger's arrival
  #     bytes and no path the pass created, from an EXIT trap, so a tick killed
  #     mid-pass restores too (TERM/INT/HUP become exits so the trap runs; only
  #     SIGKILL escapes it). Discarding is safe because every row this pass
  #     writes is re-derivable: `--append` recomputes from the mail and the
  #     welcome plan re-reads the ledger, so the household waits one tick.
  # A pass that changed nothing skips the second verify: the arrival check
  # already read these exact bytes, so the quiet tick costs one verify, as before.
  # The trap disarms the moment the commit is made: from there the commit is
  # what is owed back, and a push that then fails is settled by
  # keep_settle_unlanded (POS-1030), never left ahead of main.
  #
  # ⚑ OFF THE TOWN LOCK (POS-1166): all of the above now happens in the PLAN, on the tick's own snapshot clone of the arrival
  # commit ($KEEP_WORK), with no lock held. The shared clone is not touched until the landing below, so the old roll-back of its
  # ledger is owed only there, from the moment the candidate's bytes are put into it. A plan that refuses leaves nothing behind
  # but its snapshot, which SNAP's cleanup takes.
  ( # nothing to roll back unless the landing arms; it says so there
    keep_step rollback ok not-needed
    LEDGER=WHITE_PAGES/stamp-ledger.md
    base_head="" base_view="" base_rec=""
    read -r base_head base_view base_rec < "$KEEP_BASE" || true
    if [ -z "$base_head" ]; then
      echo "[office-keep] mint catch-up OFF — the town clone's arrival could not be read, so this tick appended nothing; the next tick asks again" >&2
      keep_step mint refused prep-failed
      exit 0
    fi
    # An earlier tick's mint commit still unsettled after the pull (unconfirmed,
    # or another writer on top of it): no new line is signed onto a tail the
    # town's main may never hold.
    if [ "$base_rec" = unlanded ]; then
      echo "[office-keep] mint catch-up OFF — the clone holds an earlier tick's mint commit that is not known to have landed (the line above names it), so this tick appended nothing; the catch-up resumes on the first tick that settles it" >&2
      keep_step mint refused prereq:unlanded
      exit 0
    fi
    # A view the plan cannot copy is not planned against (POS-1166): changes nobody committed are not the commit's to verify.
    if [ "$base_view" != clean ]; then
      echo "[office-keep] mint catch-up OFF — the town clone held changes nobody committed at arrival (git -C $TOWN_CLONE status), so its view is not a commit this tick can verify apart from it; nothing was appended and the next tick asks again" >&2
      keep_step mint refused prereq:clean_clone
      exit 0
    fi
    # The plan's own clone, at exactly the arrival commit. Its objects are shared with the shared clone's and a commit never
    # changes, so building it needs no lock.
    git clone --local --no-checkout --quiet "$TOWN_CLONE" "$KEEP_WORK" \
      && git -C "$KEEP_WORK" checkout --quiet -B main "$base_head" \
      || { keep_step mint refused prep-failed; exit 1; }
    cd "$KEEP_WORK" || { keep_step mint refused prep-failed; exit 1; }
    cp "$LEDGER" "$SNAP/ledger.arrived" || { keep_step mint refused prep-failed; exit 1; }
    # The arrival check reads "mints owed" and "settlement owed" as not red
    # (POS-341, Darko 2026-10-20 15:38): they are exactly what this pass pays.
    # A crossing whose ingest failed skips its store mint and leaves them for
    # this tick, and a plain verify here would refuse the catch-up that pays them.
    # Anything else the town verifier finds is still red, and every verify after
    # a write below stays the plain one (tools/stamp-verify-owed.mjs).
    arrived_rc=0
    node /srv/postmark-office/tools/stamp-verify-owed.mjs --registry "$REGISTRY_FILE" || arrived_rc=$?
    if [ "$arrived_rc" -eq 3 ]; then
      # POS-994: the pin stopped the arrival check (the town's verifier is not the office's pinned copy). Not a red ledger.
      echo "[office-keep] mint catch-up OFF — the town's code is not the office's pinned copy (the line above names the file), so this tick appended nothing; it resumes once the pin and the town agree" >&2
      keep_step mint refused town-pin-mismatch
      exit 0
    elif [ "$arrived_rc" -eq 2 ]; then
      # POS-994: the office could not prepare the check (no pins, or pins without
      # the public key): its own defect, not a red ledger
      echo "[office-keep] mint catch-up OFF — the office could not prepare the arrival check (the line above says why), so this tick appended nothing; it is the office's to tend, not the ledger's" >&2
      keep_step mint refused prep-failed
      exit 0
    elif [ "$arrived_rc" -ne 0 ]; then
      echo "[office-keep] mint catch-up OFF — the ledger arrived red (stamp-verify above names the line), so this tick appended nothing; the catch-up resumes on the first tick that finds it green" >&2
      # exit 0 keeps the tick's flow as it was; the receipt says what it is: the mint REFUSED
      keep_step mint refused ledger-red
      # the sparks hear it: no completion signs onto a red ledger (POS-1035), and none asks the verifier again under the lock
      echo red > "$KEEP_VERDICT" 2>/dev/null || true
      exit 0
    fi
    # GREEN AT THE ARRIVAL COMMIT (POS-1166): the verdict the sparks may use, under the lock, only while the shared clone is that
    # same clean commit (deploy/event-sparks-pass.mjs § arrivalOf)
    echo "$base_head" > "$KEEP_VERDICT" || true
    # the bytes the last full verify read: the arrival's now, the store plan's once it has signed and verified its own lines
    cp "$LEDGER" "$SNAP/ledger.verified" || { keep_step mint refused prep-failed; exit 1; }
    # POS-341, BEHIND ITS SWITCH. With STAMP_LINES=store (set once the box has
    # 066/067, one ingest, one --sync and a green parity), the mint decides from
    # the store (world2/tools/stamp-mint-run.mjs). POS-1166: here it only PLANS, on the snapshot: it decides, signs and runs the
    # town's full verify there, and writes the plan; the store's short transaction and the push happen at the landing, under the
    # lock, against the head the plan decided from. Unset, the town's own --append runs, on the snapshot, and unsetting it is the
    # rollback.
    if [ "${STAMP_LINES:-}" = store ]; then
      node /srv/postmark-office/world2/tools/stamp-mint-run.mjs --prepare "$KEEP_MINT_PLAN" --key /srv/postmark-office/stamp-key.pem \
          --clone "$KEEP_WORK" || { keep_step mint refused mint-failed; exit 1; }
      cp "$LEDGER" "$SNAP/ledger.verified" || { keep_step mint refused prep-failed; exit 1; }
    else
      # POS-994: the office's pinned copy of the town's mint, checked against the
      # clone (exit 3 and its words on stderr when they differ: nothing runs).
      # A pin stop (the door's exit 3) is named as one, never as a failed mint (Truey's review of #1065, finding 4).
      node /srv/postmark-office/src/town-tool.mjs run stamp-mint.mjs --clone "$KEEP_WORK" -- --append --key /srv/postmark-office/stamp-key.pem || { rc=$?; if [ "$rc" -eq 3 ]; then keep_step mint refused town-pin-mismatch; else keep_step mint refused mint-failed; fi; exit 1; }
    fi
    keep_step mint ok
    if node /srv/postmark-office/deploy/welcome-pass.mjs \
        --town "$KEEP_WORK" --key /srv/postmark-office/stamp-key.pem; then keep_step welcome ok
    else keep_step welcome refused "exit:$?"
      echo "[office-keep] welcome pass had refusals (non-fatal) — the lines above name each one; the household keeps its claim and the next crossing asks again" >&2
    fi
    # Bring a neighbour (POS-816, Darko 2026-10-28: the invite mint is
    # deterministic). AFTER the welcome pass, because an invited household's 5
    # more follows its welcome on the ledger and the town refuses it otherwise;
    # BEFORE the verify and the commit below, with the same key and the store's
    # registry, so its lines are verified and pushed with the rest. Its exit is
    # swallowed like the welcome pass's: a refusal is an invitation waiting a tick.
    if node /srv/postmark-office/deploy/invite-pass.mjs \
        --town "$KEEP_WORK" --key /srv/postmark-office/stamp-key.pem; then keep_step invite ok
    else keep_step invite refused "exit:$?"
      echo "[office-keep] invite pass had refusals (non-fatal) — the lines above name each one; each invitation keeps its claim and the next tick asks again" >&2
    fi
    # The bug ladder's stage pass (Darko, 2026-10-07: payment "rides on the
    # acceptance"). Every stage an advance recorded and the ledger has not paid
    # is minted through the town's own --stage-mint verb, one line per post and
    # stage, ever; the cap and the meep law are the town's. The resident hears
    # what was paid and why from the Bug Catcher's next round, which reads these
    # post:<id>/<stage> lines (MEEPS/SKILLS/bugcatcher-round.md).
    if node /srv/postmark-office/tools/bug-stage-plan.mjs \
        --town "$KEEP_WORK" --apply --quiet --key /srv/postmark-office/stamp-key.pem; then keep_step bugstage ok
    else keep_step bugstage refused "exit:$?"
      echo "[office-keep] bug stage pass had refusals (non-fatal) — the lines above name each one; the stage stays owed and the next tick pays it" >&2
    fi
    # The ballots (POS-349: ballots are posts). The founder's ballot files are
    # the input: this takes each one in as the town's post, or moves its post to
    # what the file now says, and records every ledger stake no vote carries, in
    # the post's own transaction. Store only (nothing here touches the ledger),
    # and idempotent, so the first tick after the deploy takes the town's ballots
    # in whole and every later tick writes nothing unless something moved. A
    # stake reads the post and refuses while the two disagree, so a status the
    # founder moved stands within one tick of reaching this clone.
    if node /srv/postmark-office/tools/ballots-backfill.mjs --town "$KEEP_WORK" --hand keemin --apply --quiet; then keep_step ballots ok
    else keep_step ballots refused "exit:$?"
      echo "[office-keep] ballot ingest had refusals (non-fatal) — the lines above name each one; the post stands as it was and the next tick asks again" >&2
    fi
    # THE STRICT VERIFY OVER WHAT THE PLAN WROTE, still on the snapshot and off the lock: every byte the passes changed since
    # the last full verify (the arrival's, or the store plan's own) is read by the town's plain verifier before it may land.
    if ! cmp -s "$LEDGER" "$SNAP/ledger.verified"; then
      # A pin stop is not a red ledger (the tamper word): it is named as itself.
      node /srv/postmark-office/src/town-tool.mjs run stamp-verify.mjs --clone "$KEEP_WORK" -- --registry "$REGISTRY_FILE" || { rc=$?; if [ "$rc" -eq 3 ]; then keep_step verify refused town-pin-mismatch; else keep_step verify refused verify-red; fi; exit 1; }
      keep_step verify ok
    else
      keep_step verify ok no-change
    fi
    # THE CANDIDATE: the snapshot's exact verified ledger, when it differs from the arrival's. Nothing else the passes may have
    # left in the snapshot is ever carried (only the ledger is committed, as before).
    if ! cmp -s "$LEDGER" "$SNAP/ledger.arrived"; then
      cp "$LEDGER" "$KEEP_CANDIDATE" || { keep_step mint refused prep-failed; exit 1; }
    else
      keep_step commit ok no-change
      keep_step push ok no-change
      keep_step sync ok no-change
    fi
  ) || echo "[office-keep] mint catch-up FAILED (non-fatal) — the plan's lines above name why; nothing reached the town clone" >&2
# the plan's checkout is read by nothing after this (the landing takes $KEEP_CANDIDATE and $KEEP_MINT_PLAN): let it go, off the lock
keep_release "$KEEP_WORK"
# the due events' evidence, prepared off the lock for the landing's sparks to complete from (POS-1327)
keep_sparks_prepare

# ── THE LANDING, UNDER THE LOCK AGAIN, SHORT (POS-1166) ──────────────────────
# Only the candidate's exact verified bytes, only onto the shared clone's unchanged arrival view; then the sparks and the Hearth
# joins, as before, and the head the panes publish. Fatal like the first hold: a lock not granted within 300 s ends the tick.
(
  flock -w 300 9 || { keep_rc=$?; keep_step lock refused "exit:$keep_rc"; exit "$keep_rc"; }
  held_from="$(keep_now_ms)"
  if [ -s "$KEEP_CANDIDATE" ]; then
  ( cd "$TOWN_CLONE" || { keep_step commit refused prep-failed; exit 1; }
    LEDGER=WHITE_PAGES/stamp-ledger.md
    base_head="" base_view="" base_rec=""
    read -r base_head base_view base_rec < "$KEEP_BASE" || true
    now_view="$(keep_view)" || now_view=""
    # STALE IS NEVER LANDED: another commit, a change nobody committed, or an unlanded record since the arrival means the
    # verdict was not about this view. Nothing is written; every row in the candidate re-derives on the next tick, which decides
    # from the new head (a signed line is never moved onto another tail).
    if [ -z "$base_head" ] || [ "$now_view" != "$base_head clean none" ]; then
      echo "[office-keep] mint catch-up NOT LANDED — the town clone moved since this tick's arrival (another writer's commit, or a change nobody committed), so the plan verified against it is stale; nothing was written and the next tick decides from the new head" >&2
      keep_step commit refused moved
      exit 0
    fi
    armed=0
    # The candidate's bytes go back off the shared clone only over the head they were put on (POS-447): a landing that lost its
    # push race has been unmade to the remote's tip already, whose ledger holds the other writer's lines, so then nothing is put
    # back over it.
    restore() {
      if [ "$armed" = 1 ]; then
        armed=0
        if [ "$(git rev-parse HEAD 2>/dev/null)" != "$base_head" ] || { git reset -q -- "$LEDGER" && git checkout -q HEAD -- "$LEDGER"; }; then
          echo "[office-keep] mint catch-up ROLLED BACK — the town clone's ledger is back to its arrival bytes (or to the remote's tip after a lost push race); the rows re-derive on the next tick" >&2
          keep_step rollback ok rolled-back
        else
          echo "[office-keep] mint catch-up ROLL-BACK FAILED — the town clone may hold uncommitted rows; git -C $TOWN_CLONE status" >&2
          keep_step rollback refused rollback-failed
        fi
      fi
    }
    trap restore EXIT
    trap 'exit 143' TERM
    trap 'exit 130' INT
    trap 'exit 129' HUP
    armed=1
    # armed: the rollback is owed until restore() or a disarm below says what
    # became of it. A stopped unit can write the receipt before this subshell's
    # trap has finished, and then the receipt reads "notrun", never "not needed".
    keep_step rollback notrun
    cp "$KEEP_CANDIDATE" "$LEDGER" && cmp -s "$KEEP_CANDIDATE" "$LEDGER" || { keep_step commit refused prep-failed; exit 1; }
    # The store plan's lines land in the store's own short transaction (stamp-mint-run.mjs § landPlannedMint): the chain's head
    # re-read, the rows inserted, the commit landed, the store committing last. The tick's own later lines ride the same commit
    # and are recorded with them. POS-1309: EVERY store-mode candidate lands this way, a plan that owed no mint included (its
    # head is in the plan, its signatures none): the welcome, invite and bug-stage lines are never committed raw and recorded
    # after the push. A store-mode candidate with no plan is refused, never committed raw.
    if [ "${STAMP_LINES:-}" = store ] && [ ! -s "$KEEP_MINT_PLAN" ]; then
      echo "[office-keep] mint catch-up NOT LANDED — STAMP_LINES=store and this tick has no store plan, so its lines are not committed raw (POS-1309); the rows re-derive on the next tick" >&2
      keep_step commit refused prep-failed
      exit 1
    fi
    if [ "${STAMP_LINES:-}" = store ]; then
      land_msg="mint: tick catch-up pass"
      if grep -q '"appended":0' "$KEEP_MINT_PLAN"; then land_msg="mint: tick pass (welcome, bug stages)"; fi
      land_rc=0
      node /srv/postmark-office/world2/tools/stamp-mint-run.mjs --land "$KEEP_MINT_PLAN" --clone "$TOWN_CLONE" --message "$land_msg" || land_rc=$?
      if [ "$land_rc" -eq 0 ]; then
        armed=0
        keep_step rollback ok not-needed
        keep_step commit ok
        keep_step push ok
        node /srv/postmark-office/world2/tools/stamp-lines.mjs --sync --clone "$TOWN_CLONE" || { keep_step sync refused sync-failed; exit 1; }
        keep_step sync ok
        git rev-parse HEAD > "$KEEP_VERDICT" || true
        exit 0
      fi
      # POS-1309: 5 is LANDED and NOT RECORDED. The tick's lines are on the town (never re-planned or paid again), and the store
      # is behind its export: said as its own step, then the recovery sync records the existing signed suffix from git.
      # The receipt keeps `sync refused unconfirmed` even when the recovery sync then records the lines, and this landing's
      # subshell ends 5, which the handler below names as landed (never "the town clone holds nothing of it"). The mint pass is
      # non-fatal as it always was: the receipt is the record of the failed recording.
      if [ "$land_rc" -eq 5 ]; then
        armed=0
        keep_step rollback ok not-needed
        keep_step commit ok
        keep_step push ok
        echo "[office-keep] mint catch-up LANDED, NOT RECORDED — the store is behind its export; the recovery sync records the landed lines (nothing is paid again)" >&2
        if node /srv/postmark-office/world2/tools/stamp-lines.mjs --sync --clone "$TOWN_CLONE"; then
          keep_step sync refused unconfirmed
          echo "[office-keep] the recovery sync recorded the landed lines: the store is at its export again; this tick's own recording still failed" >&2
        else
          keep_step sync refused sync-failed
        fi
        git rev-parse HEAD > "$KEEP_VERDICT" || true
        exit 5
      fi
      if [ "$land_rc" -eq 4 ]; then keep_step commit refused moved; else keep_step commit refused mint-failed; fi
      exit 1
    fi
    if ! git diff --quiet -- "$LEDGER"; then
      git add "$LEDGER" && git commit -qm "mint: tick pass (welcome, bug stages)" || { keep_step commit refused commit-failed; exit 1; }
      keep_step commit ok
      armed=0
      keep_step rollback ok not-needed
      # A COMMIT IS NOT A PUSH (POS-1030, § the tick's own unlanded commit): the
      # commit and its parent are recorded before the push. A record that cannot
      # be written unmakes the commit now, before anything could land it.
      KU_REC="$(git rev-parse --absolute-git-dir)/$KEEP_UNLANDED_NAME"
      if ! printf '%s %s\n' "$(git rev-parse HEAD)" "$(git rev-parse HEAD^)" > "$KU_REC"; then
        if git reset -q --keep HEAD^; then keep_step rollback ok unmade; else keep_step rollback refused rollback-failed; fi
        echo "[office-keep] mint catch-up NOT PUSHED — its commit could not be recorded before the push, so it was unmade (the rows re-derive on the next tick)" >&2
        keep_step push refused prep-failed
        exit 1
      fi
      if git push -q; then
        rm -f -- "$KU_REC"
        keep_step push ok
        # the landed head is the candidate's exact tree, verified whole off the lock: the sparks may sign on it (POS-1166)
        git rev-parse HEAD > "$KEEP_VERDICT" || true
      else
        ku_settled="$(keep_settle_unlanded)"
        case "$ku_settled" in
          landed)
            echo "[office-keep] the mint commit's push answered no, but the town's main holds it: it landed, and nothing is minted again" >&2
            keep_step push ok landed-unacked
            git rev-parse HEAD > "$KEEP_VERDICT" || true ;;
          unmade)
            echo "[office-keep] mint catch-up PUSH LOST — the town's main does not hold the commit, so it is UNMADE to the head it was made on and the clone can follow main again; its rows re-derive on the next tick's tail" >&2
            keep_step push refused push-failed
            keep_step rollback ok unmade
            exit 1 ;;
          gone)
            keep_step push refused push-failed
            keep_step rollback ok gone
            exit 1 ;;
          *)
            echo "[office-keep] mint catch-up PUSH NOT CONFIRMED ($ku_settled) — the commit is KEPT, recorded as $KEEP_UNLANDED_NAME in the clone's git directory, and the next tick settles it before its pull; git -C $TOWN_CLONE log -1" >&2
            keep_step push refused push-failed
            case "$ku_settled" in moved|rollback-failed) keep_step rollback refused "$ku_settled" ;; *) keep_step rollback refused unconfirmed ;; esac
            exit 1 ;;
        esac
      fi
      # This raw commit is the switch-off road only (POS-1309): with STAMP_LINES=store every candidate landed above, through
      # the store, so there is nothing for a --sync after the push to catch up.
      keep_step sync ok switch-off
    else
      keep_step commit ok no-change
      keep_step push ok no-change
      keep_step sync ok no-change
    fi
    armed=0
    keep_step rollback ok not-needed
  ) || {
    # POS-1309: 5 is the landing that LANDED and was not recorded by the store (above): the lines are on the town
    if [ "$?" -eq 5 ]; then echo "[office-keep] mint catch-up LANDED, NOT RECORDED (non-fatal) — its lines are on the town and the store is behind its export until a sync records them; never re-run for them" >&2
    else echo "[office-keep] mint catch-up FAILED (non-fatal) — the lines above name why; the town clone holds nothing of it (git -C $TOWN_CLONE status)" >&2; fi
  }
  fi
  keep_sparks
  # a staked completion that waits is asked again in the sparks rounds below; the Hearth joins and the published head close the
  # tick in their own hold after those (§ THE HEARTH)
  keep_held landing "$held_from"
) 9>>"$LOCK"

# ── THE SPARKS ROUNDS, THE DUE BATCH IN ONE TICK (POS-1166 FIX, Rivet 16:35Z) ──
# A staked completion lands its own commit, so the next staked one meets a head the tick's verdict was not about, and waits
# (the pass's exit 5) while the pass still takes every free, held or refused row. Each round verifies the clone's NEW head as
# the old per-completion arrival check did (tools/stamp-verify-owed.mjs, the same predicate as src/event-sparks.mjs §
# ledgerArrivalRed), but OFF the lock, on a snapshot of exactly that commit, then retakes the lock and runs the pass with that
# verdict: so every staked completion signs onto a head verified whole, and no full verify runs under the lock. The rounds end
# when nothing waits; when the clone is not a clean commit with no unlanded record (no verdict could stand for it); when the
# verify did not give a verdict (a pin stop, a check the office could not prepare); or after two rounds in a row in which no
# completion landed (another writer kept moving the clone): what still waits is asked on the next tick. The Hearth's own hold
# closes the tick after them (§ THE HEARTH).
ks_round=0
ks_idle=0
while [ "$(cat "$SNAP/sparks.rc" 2>/dev/null || echo none)" = 5 ] && [ ! -e "$SNAP/sparks.done" ]; do
  ks_round=$((ks_round + 1))
  ks_final="" ks_head="" ks_clean="" ks_rec=""
  keep_view > "$SNAP/sparks.view" 2>/dev/null || : > "$SNAP/sparks.view"
  read -r ks_head ks_clean ks_rec < "$SNAP/sparks.view" || true
  if [ -z "$ks_head" ] || [ "$ks_clean $ks_rec" != "clean none" ]; then
    ks_final="the town clone is not a clean commit with no unlanded record, so no verdict could stand for it"
  elif [ "$ks_idle" -ge 2 ]; then
    ks_final="two rounds landed no completion (another writer keeps moving the clone)"
  elif [ "$(cat "$KEEP_VERDICT" 2>/dev/null)" = "$ks_head" ]; then
    # the head is the one this tick already verified whole (what waited was a preparation, not a verdict): no verify again,
    # only the preparation, off the lock (POS-1327)
    keep_sparks_prepare
  else
    keep_sparks_prepare
    ks_dir="$SNAP/sparks-$ks_round"
    ks_rc=0
    if timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git clone --local --no-checkout --quiet "$TOWN_CLONE" "$ks_dir" \
        && timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git -C "$ks_dir" checkout --quiet -B main "$ks_head"; then
      ( cd "$ks_dir" && node /srv/postmark-office/tools/stamp-verify-owed.mjs --registry "$REGISTRY_FILE" ) || ks_rc=$?
    else
      ks_rc=prep
    fi
    # the round's checkout is done the moment its verify returns: only the verdict below is used after this
    keep_release "$ks_dir"
    case "$ks_rc" in
      0) echo "$ks_head" > "$KEEP_VERDICT" ;;
      1) echo red > "$KEEP_VERDICT" ;;
      *) ks_final="the verify of the new head gave no verdict (exit $ks_rc: a pin stop, or a check the office could not prepare)" ;;
    esac
  fi
  if [ -n "$ks_final" ]; then
    # nothing to ask under the lock: the waits are said, and the Hearth's hold closes the tick
    echo "[office-keep] event sparks WAIT — $ks_final; the staked completions left wait for the next tick" >&2
    : > "$SNAP/sparks.done"
    break
  fi
  (
    flock -w 300 9 || { keep_rc=$?; keep_step lock refused "exit:$keep_rc"; exit "$keep_rc"; }
    held_from="$(keep_now_ms)"
    keep_sparks
    # the second round in a row that landed nothing is the last; so is any round in which nothing waits any more
    if [ "$sparks_rc" != 5 ] || { [ "$(cat "$SNAP/sparks.progress")" = idle ] && [ "$ks_idle" -ge 1 ]; }; then
      : > "$SNAP/sparks.done"
    fi
    keep_held "sparks round $ks_round" "$held_from"
  ) 9>>"$LOCK"
  if [ "$(cat "$SNAP/sparks.progress" 2>/dev/null)" = moved ]; then ks_idle=0; else ks_idle=$((ks_idle + 1)); fi
  : > "$SNAP/sparks.progress"
done
# ── THE HEARTH: PREPARED OFF THE LOCK, APPLIED UNDER IT, AND THE PUBLISHED HEAD (POS-1327) ──
# Darko, 2026-12-03: "Week 50 train, Rivet sizes it today". The Hearth joins pass READ every design's history, the roll and the ledger
# under the lock, every tick, and that read grows with the town (the landing's longest hold, 33.2 s on 3 December, ended in it). Now:
#   · its PREPARATION runs off the lock, on the tick's own snapshot of exactly the clone's current commit (taken after every mint and
#     spark landing above), into a plan in SNAP: no key, no act, nothing written but the plan (deploy/hearth-joins.mjs § 3);
#   · its APPLY runs under the lock, and only while the clone is still that clean commit with no unlanded record, on the same town day:
#     the joins through the ballot's own amend act, the owed row; then the head the panes publish is recorded in the same hold. A clone
#     that moved in between makes the plan stale: nothing is written, and the tick prepares once more from the new head; moved again,
#     the step is refused (moved) and asks next tick. A preparation that failed or timed out writes nothing and never clears the row.
# Its hold is labelled `hearth`. Exit 1 of the preparation, or its deadline, is prep-failed; a clone that is not a clean commit with no
# unlanded record is prereq:clean_clone. The published head is recorded in the last hold whatever the step's outcome.
hj_try=0
while :; do
  hj_try=$((hj_try + 1))
  hj_plan="$SNAP/hearth-plan-$hj_try.json" hj_dir="$SNAP/hearth-$hj_try" hj_base="" hj_clean="" hj_rec="" hj_prep=""
  keep_view > "$SNAP/hearth.view" 2>/dev/null || : > "$SNAP/hearth.view"
  read -r hj_base hj_clean hj_rec < "$SNAP/hearth.view" || true
  if [ -z "$hj_base" ] || [ "$hj_clean $hj_rec" != "clean none" ]; then
    hj_prep=prereq:clean_clone
    echo "[office-keep] hearth joins NOT PREPARED — the town clone is not a clean commit with no unlanded record, so no plan could stand for it; the next tick asks again" >&2
  else
    hj_t0="$(keep_now_ms)"
    hj_prc=0
    if timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git clone --local --no-checkout --quiet "$TOWN_CLONE" "$hj_dir" \
        && timeout -k 10 "$KEEP_GIT_READ_TIMEOUT" git -C "$hj_dir" checkout --quiet -B main "$hj_base"; then
      timeout -k 10 "$KEEP_PREPARE_TIMEOUT" node /srv/postmark-office/deploy/hearth-joins.mjs --prepare "$hj_plan" --town "$hj_dir" --live-town "$TOWN_CLONE" || hj_prc=$?
    else
      hj_prc=snapshot
    fi
    # the snapshot is read by nothing after its plan is written: let it go, off the lock
    keep_release "$hj_dir"
    keep_pass hearth_joins prepare "$hj_t0" "unlocked, try $hj_try, rc $hj_prc"
    if [ "$hj_prc" != 0 ]; then
      hj_prep=prep-failed
      echo "[office-keep] hearth joins NOT PREPARED (exit $hj_prc: the lines above name why, or its deadline of ${KEEP_PREPARE_TIMEOUT} s passed) — nothing was written, and the owed row is as it was; the next tick asks again" >&2
    fi
  fi
  (
    flock -w 300 9 || { keep_rc=$?; keep_step lock refused "exit:$keep_rc"; exit "$keep_rc"; }
    held_from="$(keep_now_ms)"
    hj_last=1
    if [ -n "$hj_prep" ]; then
      keep_step hearth_joins refused "$hj_prep"
    elif [ "$(keep_view)" = "$hj_base clean none" ]; then
      keep_hearth_apply "$hj_plan"
      [ "$(git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null)" != "$hj_base" ] && : > "$SNAP/hearth.amended"
      # stale all the same (the town day turned, or the head moved inside the apply): once more, from the new head
      if [ "$hj_rc" = 6 ] && [ "$hj_try" -lt 2 ]; then hj_last=0; fi
    elif [ "$hj_try" -lt 2 ]; then
      echo "[office-keep] hearth joins: the town clone moved since its plan was read — nothing applied; preparing again from the new head" >&2
      hj_last=0
    else
      echo "[office-keep] hearth joins NOT APPLIED — the town clone moved under both of this tick's plans; nothing was written and the next tick asks again" >&2
      keep_step hearth_joins refused moved
    fi
    if [ "$hj_last" = 1 ]; then
      # The head the panes publish: after every landing above (POS-1166), never the pre-mint view. A commit does not change, so the
      # snapshot itself is cloned at it after the lock is let go.
      git -C "$TOWN_CLONE" rev-parse HEAD > "$SNAP/published.head" || { keep_rc=$?; keep_step snapshot refused "exit:$keep_rc"; exit "$keep_rc"; }
      : > "$SNAP/hearth.done"
    fi
    keep_held hearth "$held_from"
  ) 9>>"$LOCK"
  [ -e "$SNAP/hearth.done" ] && break
done
# What this tick WROTE, for the day's read (POS-1327): a quiet tick is one with no mint, no spark and no join landed, which the hold
# lines alone cannot say. From the receipt's own steps and the heads each part saw move.
kw_mint=none
# landed is a push the town's main took (ok, or ok landed-unacked): a commit whose push was lost was unmade, and no-change is no mint
case "$(grep "^push	" "$KEEP_STEPS" 2>/dev/null | tail -1)" in "push	ok	"|"push	ok	landed-unacked") kw_mint=landed ;; esac
kw_sparks=0
if [ -s "$SNAP/sparks.moves" ]; then while read -r kw_n; do case "$kw_n" in ''|*[!0-9]*) ;; *) kw_sparks=$((kw_sparks + kw_n)) ;; esac; done < "$SNAP/sparks.moves"; fi
kw_hearth=none; [ -e "$SNAP/hearth.amended" ] && kw_hearth=amended
echo "[office-keep] tick writes: mint ${kw_mint} · sparks ${kw_sparks:-0} landed · hearth ${kw_hearth}" >&2
# THE PUBLICATION SNAPSHOT, OFF THE LOCK (POS-1166): seconds of checkout that no resident's write waits on any more
git clone --local --no-checkout --quiet "$TOWN_CLONE" "$SNAP/town" \
  && git -C "$SNAP/town" checkout --quiet -B main "$(cat "$SNAP/published.head")" \
  || { keep_rc=$?; keep_step snapshot refused "exit:$keep_rc"; exit "$keep_rc"; }
keep_step snapshot ok

# ── settlements-on-tick (postmark#2897, Wright-ruled 2026-09-17) ─────────────
# The store's `settlements` row FOLLOWS the keeper's tag, and the world fetch
# under the lock above is what carries the tag in: measured 2026-09-17, a plain
# `git fetch --prune origin` re-follows an annotated tag whose commit is already
# local (S71 deleted locally, back as a `tag` object on the next plain fetch).
# So the office learns of a blessing within one tick of it, which is exactly
# the freshness 1.0's own tag read has had all along ("tags ride the tick's
# existing fetch", src/settlements.mjs). Outside the lock, because the tool
# reads refs and a Postgres, never the clone's working tree, and the lock's
# hold is what the write path waits on. Idempotent: a present row is skipped,
# a moved tag is REFUSED with its number and nothing partial lands. NON-FATAL
# like the mint and the world hydrate — the tick's real work never waits on
# the store — and its one receipt line lands in this journal either way.
# The same run then records which settlement carried each newly published mark
# (049, `mark_carried`) and adds a `carried:` line; a refusal there exits 1 with
# the settlement rows already committed, so the failure line names both tables.
if settled="$(node world2/tools/settlements-backfill.mjs --apply --prod --quiet --world-repo "$WORLD_CLONE" 2>&1)"; then
  keep_step settlements ok; echo "[office-keep] settlements: $settled"
else
  keep_step settlements refused "exit:$?"; echo "[office-keep] settlements or carried rows NOT written (non-fatal) — $settled — the next tick tries again; world2/tools/settlements-backfill.mjs --verify and mark-carried-backfill.mjs --verify say where the tables stand" >&2
fi
# A POKE FOR THE SITE REFRESH, WHEN A SETTLEMENT'S ROW WAS WRITTEN (POS-1522, slice 1e). The baked site's World is the
# newest settlement's, and the site refresh keys on the store's settlements (src/baked-store-as-of.mjs): until now it
# learned of a new row at its next half-hour tick. When the step above says it wrote one ("wrote N row(s)", N above
# zero), an empty file named `settlements` is left in SITE_REFRESH_POKE_DIR, which a path unit watches, and the refresh
# surveys now. The file says nothing; the survey reads the store for itself. OFF unless the variable (from
# /etc/postmark-office.env, with this tick's other settings) names a directory that exists; this never makes it. It can
# neither fail nor slow the tick: one touch, its failure one line, and under `set -e` the `||` is what keeps a touch
# that cannot from ending the run. A poke that is not left costs nothing: the refresh's own timer surveys.
case "$settled" in
  "wrote "[1-9]*" row(s)"*)
    if [ -n "${SITE_REFRESH_POKE_DIR:-}" ] && [ -d "$SITE_REFRESH_POKE_DIR" ]; then
      touch "$SITE_REFRESH_POKE_DIR/settlements" 2>/dev/null || echo "[office-keep] no poke could be left in $SITE_REFRESH_POKE_DIR for the site refresh (its next tick surveys anyway)"
    fi ;;
esac
# The same run's four soft steps get their OWN keep steps (POS-612 and POS-627,
# review-612): each is non-fatal, so its failure leaves the run's exit 0 and
# `settlements ok` above, and would otherwise reach no alarm. Read from the
# run's own lines (`carried: …`, `chests: …`, `amends: …`, `drops: …`;
# settlements-backfill.mjs § softStepStatus, which names each step's rules):
# done → ok; failed, or a prerequisite missing → refused; no line → notrun.
# box-rollcall alarms on three scheduled ticks that are not ok (keep-history.mjs).
# shellcheck disable=SC2046 # the status and its reason are two words on purpose
keep_step carried $(printf '%s\n' "$settled" | node world2/tools/settlements-backfill.mjs --soft-step carried 2>/dev/null || echo notrun)
# shellcheck disable=SC2046
keep_step chests $(printf '%s\n' "$settled" | node world2/tools/settlements-backfill.mjs --soft-step chests 2>/dev/null || echo notrun)
# shellcheck disable=SC2046
keep_step amends $(printf '%s\n' "$settled" | node world2/tools/settlements-backfill.mjs --soft-step amends 2>/dev/null || echo notrun)
# shellcheck disable=SC2046
keep_step drops $(printf '%s\n' "$settled" | node world2/tools/settlements-backfill.mjs --soft-step drops 2>/dev/null || echo notrun)
# a named creature's ending at the settlement (WLD-25): a failed ending fails every tick, so it alarms
# shellcheck disable=SC2046
keep_step endings $(printf '%s\n' "$settled" | node world2/tools/settlements-backfill.mjs --soft-step endings 2>/dev/null || echo notrun)

# ── the positions snapshot, once per clearing (POS-302, 053) ─────────────────
# The newest closed window's snapshot of each resident's governing departure,
# written if that window has none, so the office's positions rebuild replays
# only the acts since. NON-FATAL and outside the clearing (Wright 2026-10-02): a
# failed snapshot never blocks a clearing or this tick, and the office reads the
# whole record until one exists. Same connection as the settlements rows above.
if snapped="$(node world2/tools/position-snapshot.mjs --apply --prod --quiet --world-repo "$WORLD_CLONE" 2>&1)"; then
  keep_step positions ok; echo "[office-keep] $snapped"
else
  keep_step positions refused "exit:$?"; echo "[office-keep] positions snapshot NOT written (non-fatal) — $snapped — the next tick tries again; world2/tools/position-snapshot.mjs --verify says where it stands" >&2
fi

# ── the durable rooms (POS-1203, CORE-170; migration 103) ────────────────────
# Rooms, galleries and conversations are durable (Darko, 2026-11-23): a room that has truly closed and an event that has ended are FIXED as records by
# the office's own recurring work, in THIS tick, no timer or service of its own. After the settlements rows above (it reads the World's published
# settlements), after the sparks pass (a spark's production and a stake's return never wait on it), outside the town lock (it reads the store and
# the World's refs, and writes insert-only rows as the pen). New only: what is already stored is never read back into a write. NON-FATAL like the
# steps around it, and a failed write is asked again by the next tick (deploy/durable-rooms-pass.mjs says what it found, counts and ids only).
# 0 ok; 3 skip (migration 103 not landed here, or no published settlement yet); anything else refused.
durable_rc=0
node deploy/durable-rooms-pass.mjs --world "$WORLD_CLONE" || durable_rc=$?
case "$durable_rc" in
  0) keep_step rooms ok ;;
  3) keep_step rooms skip prereq:no_migration ;;
  *) keep_step rooms refused "exit:$durable_rc"
     echo "[office-keep] durable rooms pass had a refusal (non-fatal) — the next tick asks again" >&2 ;;
esac

# ── one household, one mint key: the alarm's log line (Darko, 2026-10-04) ────
# The town's own predicate (tools/household-keys.mjs) over the frozen snapshot:
# every declared household mints under ONE key and no key spans two houses.
# One JSON line per tick, appended to the log the roll-call reads (the
# postmark-office-keep.timer row's outcome block: alarm_on_nonempty
# split_households / shared_keys, alarm_on_false checked). NON-FATAL: a split
# is the alarm's to raise, never this tick's to stop on. A run that produced no
# JSON (the tool absent or crashed) still writes a line, `checked: false`, so
# "did not run" never reads like "found nothing".
HK_LOG="${HOUSEHOLD_KEYS_LOG:-/srv/postmark-harbor/household-keys.jsonl}"
# The predicate is the office's pinned copy (POS-994), checked against the
# snapshot's copy: a mismatch runs nothing, says so on stderr ([town-tool] …),
# and leaves no JSON, so the line below is `checked: false` with those words.
hk_rc=0
hk_out="$(node /srv/postmark-office/src/town-tool.mjs run household-keys.mjs --clone "$SNAP/town" -- --json --repo "$SNAP/town" --registry "$REGISTRY_FILE" 2>&1)" || hk_rc=$?
if node -e '
  const text = process.argv[1] ?? "";
  let j = null;
  try { j = JSON.parse(text.trim().split("\n").pop()); } catch {}
  const line = j && Array.isArray(j.split_households)
    ? { ...j, checked: true }
    : { at: new Date().toISOString(), checked: false, split_households: [], shared_keys: [], error: text.slice(0, 400) };
  process.stdout.write(JSON.stringify(line) + "\n");
' "$hk_out" >> "$HK_LOG"; then
  keep_step hhkeys_log ok
  echo "[office-keep] household keys: $(printf '%s' "$hk_out" | tail -n 1 | cut -c1-300)"
else
  keep_step hhkeys_log refused write-failed
  echo "[office-keep] household keys line NOT written to $HK_LOG (non-fatal) — the roll-call will read the log as stale" >&2
fi
# The predicate RAN only if it left its JSON: a `checked: false` line is a step
# that did not run, whatever the append above returned (POS-524).
if node -e '
  let j = null;
  try { j = JSON.parse(String(process.argv[1] ?? "").trim().split("\n").pop()); } catch {}
  process.exit(j && Array.isArray(j.split_households) ? 0 : 3);
' "$hk_out"; then keep_step hhkeys ok
elif [ "$hk_rc" -eq 3 ]; then keep_step hhkeys refused town-pin-mismatch   # the door's exit 3 is a pin stop, and only that
else keep_step hhkeys refused unchecked
fi

# ── the world hydration (moved from the retired rehydrate, POS-268 5b) ───────
# the store's world graph snapshot (world.db is retired, POS-270 3b), at the
# newest blessing, from the world clone fetched under the lock above. After the settlements row, as
# it ran before (two minutes after this tick), and before the panes, whose
# publish fails the tick loudly and must never take this step down with it.
# It never takes the lock (it reads refs, not the pen's checkout) and it never
# fails the tick, but it is a receipt step (review-593 c): a snapshot that stops
# being written reads on the roll-call, not only in the journal. It is the only
# child handed the law pen's password (§ the store's passwords, above).
if PG_LAW_INGESTER_PASSWORD="$KEEP_LAW_PW" sh deploy/office-world-hydrate.sh; then keep_step world ok
else keep_step world refused "exit:$?"
fi

# ── the town's day on Bluesky (POS-904; Darko's go 2026-11-19 09:18 EST) ─────
# Both kinds every tick, after the world fetch above brought the keeper's tags in
# (DEPLOY.md § the town's day on Bluesky). THE CREDENTIAL IS SCOPED to the
# publisher's own subshell: /etc/postmark-bsky.env (meepo, 0600; BSKY_IDENTIFIER
# and BSKY_APP_PASSWORD) is read there and nowhere else, so no other child of this
# tick ever holds it. The state (the floor and each event's file) is
# /var/lib/postmark-bsky, outside every checkout. It never fails the tick: exit 0
# (posted, already, busy, skipped) is ok; 3 (waiting, held, unconfigured, or
# unstarted until the operator names the first event) is skip; 1 or 2 is refused.
# No env file means it was never installed: one skip line, nothing run.
BSKY_ENV_FILE="${BSKY_ENV_FILE:-/etc/postmark-bsky.env}"
BSKY_STATE="${BSKY_STATE:-/var/lib/postmark-bsky}"
if [ -r "$BSKY_ENV_FILE" ]; then
  bsky_rc=0
  for bsky_kind in crossing settlement; do
    if [ "$bsky_kind" = crossing ]; then bsky_src="--town $TOWN_CLONE"; else bsky_src="--world $WORLD_CLONE"; fi
    bsky_r=0
    ( set -a; . "$BSKY_ENV_FILE"; set +a
      exec node tools/bluesky-publish.mjs "$bsky_kind" $bsky_src --state "$BSKY_STATE" ) || bsky_r=$?
    # the most urgent of the two calls: 1 failed, then any other refusal (2 usage, or a crash), then 3 waiting, then 0
    case "$bsky_r" in
      0) ;;
      1) bsky_rc=1 ;;
      3) if [ "$bsky_rc" -eq 0 ]; then bsky_rc=3; fi ;;
      *) if [ "$bsky_rc" -ne 1 ]; then bsky_rc=$bsky_r; fi ;;
    esac
  done
  case "$bsky_rc" in
    0) keep_step bluesky ok ;;
    3) keep_step bluesky skip "exit:3" ;;
    *) keep_step bluesky refused "exit:$bsky_rc" ;;
  esac
else keep_step bluesky skip switch-off
fi

# ── outside the lock: the panes, from the frozen snapshot ────────────────────
# publish-windows keeps its stage-and-swap: a failed publish leaves the live
# webroot untouched and fails the tick loudly.
if node deploy/publish-windows.mjs --town "$SNAP/town" --out /var/www/postmark-panes/live; then keep_step publish ok
else keep_rc=$?; keep_step publish refused "exit:$keep_rc"; exit "$keep_rc"
fi
