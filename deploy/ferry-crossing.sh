#!/bin/sh
# ferry-crossing.sh — the crossing, run by deploy/postmark-ferry.service at the two published crossings (POS-1320).
#
# ── THE TOWN LOCK IS HELD TO MOVE THE SHARED CLONE, NEVER ACROSS A WHOLE-LEDGER VERIFY (POS-1320) ──
# POS-1166's ask, Wright, 21 November 2026: "A resident's write never waits on a whole-ledger verify." Its repair moved the keep
# tick's checks off town.lock and left the ferry behind: the unit ran its whole chain under one `flock -w 300 town.lock`, and
# measured on the box (Jetto, 2026-12-08 02:18Z, ten crossings 3–8 December) it held the lock 231–354 s, 75–86% of it in the two
# whole-ledger verifies, while every resident write waits 30 s for that lock. Wright's ruling, on Darko's word of 7 December:
# "at the two daily crossings the ferry checks the whole stamp record on a snapshot with the town's lock released, and lands only
# on a record that has not moved, the shape POS-1166 used for the keeping tick." So the crossing is now three kinds of step:
#
#   · UNDER THE LOCK, SHORT (the delivery): the reset/clean pair, the town-log drain, the ferry itself, each committing and
#     pushing as before. Then, still holding it, THE SNAPSHOT (below) is cut from the commit that stands, and named.
#   · OFF THE LOCK (the plan): a working clone of exactly that commit, in SNAP, never the shared clone. The ingest (store mode,
#     its own lock and clone), the mint (the store's --prepare, or the town's --append), the ballot plan (each stake judged,
#     signed and receipted there; tools/ballot-pass-run.mjs --plan) run THERE, and EVERY WHOLE-LEDGER VERIFY OF THE PLAN (the
#     two after the mint and the ballots, and each planned stake's own) runs in the keyless sandbox on the snapshot with the
#     plan's ledger laid over it. Nothing in progress is ever in the shared clone, and another writer takes the lock meanwhile.
#   · UNDER THE LOCK, SHORT (the landing): only onto the commit the snapshot names (the same clean HEAD), the plan's exact
#     verified bytes land: the mint (the store's --land behind its chain-head fence, or the commit and push), then each planned
#     ballot behind its own fences (--land). A moved record lands nothing and is VERIFIED AGAIN: still holding the lock, the
#     crossing cuts a new snapshot from the commit that now stands and plans again from it (at most three times; then the mint is
#     the keep tick's to pay within a quarter hour, the ballots are read again at the next crossing, and the crossing's witness
#     stage is `overtaken`, not `done`). A record that moved before the mint was even planned takes the same road, within the same
#     three (POS-1912); a line the store holds and the town lost still stops the crossing. A signed line is never
#     moved onto another tail. Then, each under its own short hold, a deferred ballot round (a second ballot on a topic, planned
#     after the first landed, from a snapshot cut at that landing), the quests and the seal, as before.
#
# THE SNAPSHOT AND THE SANDBOX (Wright's settlement on POS-1320, 2026-12-08 03:25Z, on POS-994's sandbox: "may the keyless crossing
# sandbox take a bounded, read-only snapshot as its input, so the ferry's verifies run with the town's lock released? Yes … A
# direct runner outside the sandbox is not approved."). tools/ferry-snapshot.mjs cuts it, under the lock, from the committed record
# only (`git archive <commit>`): the pinned verifier's measured inputs and its pinned closure, nothing else from the clone, and no
# committed symlink, at SNAPROOT/tree, and names the commit in SNAPROOT/commit. The sandbox's SNAPSHOT PROFILE
# (deploy/postmark-town-verify-snapshot@.service, its own socket) binds it read-only IN PLACE OF the clone, which that profile does
# not see at all (#1363 F1), and runs its pinned verifier there (tools/town-tool-sandbox.mjs verify-snapshot), with everything else
# about the sandbox as installed. The clone profile (postmark-town-tool@.service) keeps the ferry and the quests, unchanged.
# Before each verify the crossing lays the plan's ledger over the snapshot: the one verify input a mint or a ballot changes. After a
# skipped store mint (POS-341) the owed tolerance reads the sandbox's answer with the office's pure classifier (--owed): the
# verifier still runs in the sandbox, and a pin stop is never an owed pass.
#
# This is the tick's protocol (deploy/office-keep.sh § THE TOWN LOCK IS HELD TO MOVE OR READ THE SHARED CLONE), not its driver: the
# same view (the same clean commit, nothing tracked or staged changed), the same store --prepare/--land. What lands is a commit, so
# an untracked file is in no commit, is never read by the plan, and neither blocks it nor is touched by it.
#
# WHOLE OR NOTHING (POS-295) holds per hold: each hold that writes the shared clone arms its own undo, which runs inside that same
# hold, so a refused step's rows are put back before the lock is let go, and committed work, pushed or not, stays. Off the lock
# nothing is ever written to the shared clone, so a refusal there needs no undo of it; the working clone is discarded on every exit,
# and so is the snapshot.
#
# THE WITNESS RECORD (POS-907) rides the EXIT trap as before, and publishes under the lock, so the settlement's publisher and this
# one never write the clone at once. It reads only committed work.
#
# THE STORE IS THE RECORD FOR STAMPS (POS-1309/b and /c, Darko 2026-12-08 and 2026-12-09), and with STAMP_LINES=store every writer of
# stamp lines lands through the store and its signed export together, INSIDE THE SHORT HOLD THAT LANDS THOSE LINES, after that
# hold's unchanged-record check and before it is let go (Rivet on POS-1309, 2026-12-10, the spec for week 52 taking this script):
#   · the drain: its own store-backed landings (src/town-bridge.mjs § stampedCommit), in the delivery hold, before the snapshot is
#     cut, so the snapshot names their clean HEAD;
#   · the mint: the prepared plan's store transaction (stamp-mint-run.mjs --land), after the "$base_head clean" check. A store-mode
#     crossing with no plan never commits mint lines raw (as the keep tick refuses one, office-keep.sh);
#   · the ballots: each planned stake through landPlannedStake (ballot-pass-run.mjs --land), before the catch-all receipt commit.
# The Git check compares HEAD and the tracked/index view with the commit the snapshot names, before the hold's own writes; the store's
# landing separately locks and compares its chain's sequence and signature (and a stake its post and votes), and the hold's own
# successful landings advance those heads for the next. A ledger that still differs from HEAD where a hold has finished landing is a
# suffix no landing carried: a coverage defect, so the hold refuses (ledger_landed, below) and its undo puts the clone back. It is
# never plain-committed, and never handed to tools/stamp-land.mjs, whose whole-ledger verify would put the locked scan back under the
# lock. LANDED AND NOT RECORDED (exit 5, stamp-lines.mjs § landedNotRecorded) is B: the landed commit stays, it says so, and it is
# never landed or paid again; the next stamped write or stamp-lines --sync records its lines. With the switch off, Git is the record,
# and every step runs exactly as before.
#
# Every hold prints one line, `[ferry] town lock held <ms> ms (<hold>)`, measured on the kernel's monotonic clock: the week's
# witness (no 30-second lock refusal in the crossing minutes) reads these beside the doors' refusals.
#
# The unit's environment (/etc/postmark-office.env, the credential, the sandbox) is unchanged; see deploy/postmark-ferry.service.

LOCK="${TOWN_LOCK:-/srv/postmark-office/town.lock}"
LEDGER=WHITE_PAGES/stamp-ledger.md
# the snapshot lives beside the town clone, where the sandbox unit binds it (/srv/postmark-office/crossing-snapshot on the box)
SNAPROOT="$(dirname "$TOWN_CLONE")/crossing-snapshot"
VTREE="$SNAPROOT/tree"
SNAP="$(mktemp -d /tmp/postmark-ferry.XXXXXX)" || { echo "[ferry] no scratch directory for the crossing's plan: nothing ran" >&2; exit 1; }
WORK="$SNAP/work"
MINT_PLAN="$SNAP/mint-plan.json"
ROUNDS_MAX=4
ATTEMPTS_MAX=3

wreport=/tmp/witness-ferry-report.json; : > "$wreport"
wattempt="ferry-$INVOCATION_ID"
[ -n "$INVOCATION_ID" ] || wattempt="ferry-$(date -u -Iseconds)"
# The stage a refusal stopped at, kept in a file: the holds are subshells, and the witness reads it at the end.
stage() { echo "$1" > "$SNAP/stage"; }
stage start

# The instrument for hold durations (office-keep.sh § keep_now_ms): the kernel's monotonic uptime in ms, or x when unreadable.
ferry_now_ms() {
  if read -r fn_up _ </proc/uptime 2>/dev/null; then
    case "$fn_up" in
      *[!0-9.]*|.*|*.|*.*.*) ;;
      [0-9]*.[0-9][0-9]*)
        fn_int="${fn_up%%.*}"; fn_frac="${fn_up#*.}"
        fn_frac="${fn_frac%"${fn_frac#??}"}"
        fn_frac="${fn_frac#0}"; fn_frac="${fn_frac:-0}"
        echo "$(( (fn_int * 100 + fn_frac) * 10 ))"; return 0 ;;
    esac
  fi
  echo x
}
ferry_held() {
  fh_now="$(ferry_now_ms)"
  case "$fh_now$2" in *[!0-9]*) echo "[ferry] town lock held ? ms ($1)" >&2 ;; *) echo "[ferry] town lock held $((fh_now - $2)) ms ($1)" >&2 ;; esac
}

witness_ready() {
  if [ -z "$WITNESS_KEY" ] || [ -z "$WITNESS_OWED" ]; then
    echo "[witness] not configured (WITNESS_KEY, WITNESS_OWED): this crossing owes no record" >&2; return 1; fi
  if [ ! -f "$TOWN_CLONE/tools/witness-chain.mjs" ]; then
    echo "[witness] the town clone has no tools/witness-chain.mjs yet: no record" >&2; return 1; fi
}
witness() {
  witness_ready 2>/dev/null || return 0
  wstage="$(cat "$SNAP/stage" 2>/dev/null)"; wstage="${wstage:-unknown}"
  wstop="$SNAP/witness-pin-stop"; : > "$wstop"
  /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" --stop-file "$wstop" -- owe-mail --repo "$TOWN_CLONE" --owed "$WITNESS_OWED" \
      --attempt "$wattempt" --exit "$1" --stage "$wstage" --ferry-report "$wreport" \
    || { if [ -s "$wstop" ]; then wwhy="town-pin-mismatch: $(cat "$wstop")"; else wwhy="owe-mail failed after stage $wstage, exit $1"; fi
         echo "[witness] the outcome of this crossing could not be composed ($wwhy): it is owed as incomplete" >&2
         /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" -- owe-incomplete --owed "$WITNESS_OWED" --kind mail-crossing \
             --attempt "$wattempt" --why "$wwhy" \
           || echo "[witness] not even that: the open entry stands, and the next publisher records it" >&2; }
  : > "$wstop"
  /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" --stop-file "$wstop" -- publish --repo "$TOWN_CLONE" --owed "$WITNESS_OWED" --key "$WITNESS_KEY" \
    || { if [ -s "$wstop" ]; then echo "[witness] the record is owed, not published (town-pin-mismatch: $(cat "$wstop")): the first publish after the re-pin pays it" >&2
         else echo "[witness] the record is owed, not published: the next crossing or settlement pays it" >&2; fi; }
}

# The undo every writing hold arms for itself (POS-295), exactly the reset/clean pair the delivery opens with, run inside that hold.
hold_undo() {
  hu_rc=$?
  [ "$hu_rc" -eq 0 ] || {
    git -C "$TOWN_CLONE" reset --hard -q HEAD
    git -C "$TOWN_CLONE" clean -fdxq -- WHITE_PAGES TOWN_BULLETIN
    if [ "$hu_rc" -eq 5 ]; then
      echo "[ferry] exit 5 is LANDED, NOT RECORDED (POS-1309): the landed commit stays (the clone is back at it), nothing is landed or paid again, and the store is behind its export until the next stamped write or stamp-lines --sync records it" >&2
    else
      echo "[ferry] a gate refused (exit $hu_rc): the town clone is back at its last commit, and the refused step re-runs at the next crossing" >&2
    fi; }
  ferry_held "$HOLD" "$held_from"
}

# The crossing's end: the witness under the lock (it writes the clone), then the plan's clone and the snapshot go, whatever happened.
finish() {
  fin_rc=$?
  # a refusal inside a hold has said what its undo did; one off the lock wrote nothing to the shared clone, and says so
  [ "$fin_rc" -eq 0 ] || echo "[ferry] the crossing stopped (exit $fin_rc) at stage $(cat "$SNAP/stage" 2>/dev/null): the town clone holds only what landed under the lock, and the rest re-runs at the next crossing" >&2
  ( flock -w 300 9 || { echo "[witness] the town lock was not free within 300 s: the record of this crossing stays owed" >&2; exit 0; }
    witness "$fin_rc"
    rm -rf -- "$VTREE"; rm -f -- "$SNAPROOT/commit" ) 9>"$LOCK"
  case "$SNAP" in /tmp/postmark-ferry.?*) rm -rf -- "$SNAP" ;; esac
  exit "$fin_rc"
}
trap finish EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP

# The shared clone's view, one line: "<head> clean|dirty". Dirty is anything tracked or staged that differs from HEAD. Exit 1 when
# a read fails, which no caller ever takes for clean.
view() {
  v_head="$(git -C "$TOWN_CLONE" rev-parse HEAD 2>/dev/null)" || return 1
  v_dirty="$(git -C "$TOWN_CLONE" --no-optional-locks status --porcelain --untracked-files=no 2>/dev/null)" || return 1
  if [ -z "$v_dirty" ]; then printf '%s clean\n' "$v_head"; else printf '%s dirty\n' "$v_head"; fi
}

# UNDER THE LOCK ONLY (POS-1309, § THE STORE IS THE RECORD above): with STAMP_LINES=store, a step that has finished landing leaves the
# ledger at HEAD. A ledger that differs ($1 is the step) is a suffix no landing carried: refused, never committed raw and never landed
# here. A failed read is refused too (git diff exits 128), never taken for clean. With the switch off it checks nothing.
ledger_landed() {
  [ "$STAMP_LINES" = store ] || return 0
  git -C "$TOWN_CLONE" diff --quiet HEAD -- "$LEDGER" && return 0
  echo "[ferry] STAMP_LINES=store and the stamp ledger holds lines $1 did not land through the store: a writer outside the stamped seam (POS-1309). Nothing commits them raw and nothing lands them under the lock; this hold is undone and the crossing stops here" >&2
  return 1
}

# UNDER THE LOCK ONLY: the snapshot of the commit that stands, cut from the committed record and named (Wright's condition 1).
# Refuses (exit 1, nothing left) when the clone holds changes nobody committed: those are no commit's to verify.
take_snapshot() {
  ts_view="$(view)" || return 1
  case "$ts_view" in
    *" clean") /usr/bin/node /srv/postmark-office/tools/ferry-snapshot.mjs --clone "$TOWN_CLONE" --commit "${ts_view% clean}" --dest "$VTREE" ;;
    *) echo "[ferry] the town clone holds changes nobody committed (git -C $TOWN_CLONE status): no snapshot is cut from it" >&2; return 1 ;;
  esac
}

# ── A PUSH THAT LOST A RACE IS TRIED ONCE MORE (POS-1112) ──
# Wright, 18 November 2026: "On 'fetch first', the publish step rebases once onto the new main and retries. A conflict (not just
# 'fetch first') still fails loudly, as now, so a real collision is never papered over." Twice on prod (crossings 318 and 351) a
# resident's or the Bug Catcher's push landed on the town's main mid-crossing, the leaderboard's push was refused, and the unit
# failed though nothing was lost; on the Testing site the gate's push after the drain was refused because the clone was behind.
# So `push_once_more <step> [<path>…]` pushes the shared clone, and when (and only when) the push is refused as "fetch first":
# fetches; refuses if what arrived touches any <path> (what the step read or wrote, so nothing computed from an older record
# lands over a newer one); rebases once onto the new main; pushes once more. A rebase conflict, a second refusal, a failed fetch
# and any other refusal fail as before: the hold's undo puts the clone back and the unit exits non-zero. Never a third push.
# It runs inside the hold that already holds the town lock. The mint's and the ballots' pushes do not use it: their landing
# already reads a moved record as `again` and plans afresh from a new snapshot, and a rebase there would land a plan verified
# against an older base (Rivet, POS-1112, 11 December 2026).
push_once_more() {
  pom_step="$1"; shift
  # LC_ALL=C: the refusal is matched by git's own words, so it is read in the words git ships
  pom_out="$(LC_ALL=C git -C "$TOWN_CLONE" push -q 2>&1)" && { [ -z "$pom_out" ] || printf '%s\n' "$pom_out" >&2; return 0; }
  printf '%s\n' "$pom_out" >&2
  case "$pom_out" in *"(fetch first)"*) ;; *) return 1 ;; esac
  echo "[ferry] $pom_step: the push was refused because another push landed on the town's main first (fetch first): fetching, rebasing once onto it, and pushing once more" >&2
  git -C "$TOWN_CLONE" fetch -q || { echo "[ferry] $pom_step: the fetch failed: nothing more is pushed" >&2; return 1; }
  # what arrived: the merge base to the new main (three dots); an unreadable answer is never taken for "untouched"
  if [ "$#" -gt 0 ] && ! git -C "$TOWN_CLONE" diff --quiet 'HEAD...@{upstream}' -- "$@"; then
    echo "[ferry] $pom_step: what landed first touches what this step read or wrote ($(git -C "$TOWN_CLONE" diff --name-only 'HEAD...@{upstream}' -- "$@" | tr '\n' ' ')): nothing is rebased or pushed" >&2
    return 1
  fi
  if ! git -C "$TOWN_CLONE" rebase -q '@{upstream}' >&2; then
    git -C "$TOWN_CLONE" rebase --abort >&2 2>&1 || echo "[ferry] $pom_step: the rebase could not be aborted (git -C $TOWN_CLONE status)" >&2
    echo "[ferry] $pom_step: the rebase onto the new main conflicts: a real collision, nothing more is pushed" >&2
    return 1
  fi
  LC_ALL=C git -C "$TOWN_CLONE" push -q || { echo "[ferry] $pom_step: refused again after the rebase: no third try" >&2; return 1; }
  echo "[ferry] $pom_step: rebased once and pushed" >&2
}

# The plan's own working clone, of exactly the commit the snapshot names (office code writes there; the sandbox never reads it).
# COPIED, NEVER HARD-LINKED (POS-1529): the unit's PrivateTmp puts $SNAP on another mount than the town clone, where a hard link
# dies ("Invalid cross-device link") and an explicit --local does not fall back. A copy also stands alone: nothing the town clone
# does off the lock (a landing, a repack, a gc) can take an object from under the plan. Never --shared, which borrows its store.
work_at() {
  case "$WORK" in "$SNAP"/?*) rm -rf -- "$WORK" ;; esac
  git clone --local --no-hardlinks --no-checkout --quiet "$TOWN_CLONE" "$WORK" && git -C "$WORK" checkout --quiet -B main "$1"
}

# The whole-ledger check, IN THE KEYLESS SANDBOX, on the snapshot with the plan's ledger laid over it; owed-tolerant after a
# skipped store mint (POS-341), the plain one otherwise.
verify_snapshot() {
  # never through a link: the snapshot refuses a committed one at its cut (tools/ferry-snapshot.mjs), and this belt holds the overlay
  if [ -L "$WORK/$LEDGER" ] || [ -L "$VTREE/$LEDGER" ]; then echo "[ferry] the ledger to verify is a symlink: nothing is laid over the snapshot" >&2; return 1; fi
  cp "$WORK/$LEDGER" "$VTREE/$LEDGER" || return 1
  if [ -e "$SNAP/owed" ]; then /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs verify-snapshot --snapshot "$VTREE" --owed
  else /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs verify-snapshot --snapshot "$VTREE"; fi
}

# ── the delivery, under the lock ─────────────────────────────────────────────
# The holder is this crossing's own shell ($$, which the hold's subshell keeps), not the hold that opens it and ends at
# once: a publisher reads a gone holder as a crossing that died deciding (POS-1035).
if witness_ready; then
  ( flock -w 300 9 || exit 0
    /usr/bin/node /srv/postmark-office/src/town-tool.mjs run witness-chain.mjs --clone "$TOWN_CLONE" -- owe-open --owed "$WITNESS_OWED" --kind mail-crossing --attempt "$wattempt" --pid "$$" \
      || echo "[witness] this crossing could not be opened: its outcome is still owed when it decides" >&2 ) 9>"$LOCK"
fi
(
  flock -w 300 9 || { rc=$?; echo "[ferry] the town lock was not free within 300 s: nothing ran" >&2; exit "$rc"; }
  HOLD=delivery; held_from="$(ferry_now_ms)"
  trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
  git -C "$TOWN_CLONE" reset --hard -q HEAD &&
  git -C "$TOWN_CLONE" clean -fdxq -- WHITE_PAGES TOWN_BULLETIN &&
  stage drain && /usr/bin/node /srv/postmark-office/tools/town-drain-run.mjs &&
  push_once_more "the gate's push after the drain" &&
  # POS-1309: the drain's landings went through the store; the ferry's own `git add -A -- WHITE_PAGES` must never sweep a ledger line
  ledger_landed "the drain" &&
  stage ferry && cd "$TOWN_CLONE" && /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs ferry --clone "$TOWN_CLONE" --report "$wreport" &&
  stage mint && take_snapshot
) 9>"$LOCK" || exit $?

# ── the plan, off the lock, then the landing under it, again from a fresh snapshot if the record moved ──
stage mint
if [ "$STAMP_LINES" = store ] && ! (cd "$TOWN_CLONE" && /bin/bash /srv/postmark-office/deploy/town-index-ingest.sh); then
  : > "$SNAP/owed"
  echo "[ferry] the town-index ingest failed: the store mint is skipped this crossing, and the keep tick pays what is owed" >&2
fi

# The ballot plan, in the working clone after the mint's lines; a plan or a verify that refuses does not stop the mint from landing
# (before, the mint committed before the ballot pass ran), but it stops the crossing at the ballot stage after the landing.
plan_ballots() {
  pb_plan="$SNAP/ballot-$1.json"
  rm -f -- "$pb_plan" "$pb_plan.more"
  # each stake's own verify runs in the snapshot profile too (--snapshot: the plan's ledger laid over $VTREE, #1363), never directly
  (cd "$WORK" && /usr/bin/node /srv/postmark-office/tools/ballot-pass-run.mjs --plan "$pb_plan" --key /srv/postmark-office/stamp-key.pem --town "$WORK" --snapshot "$VTREE") || return $?
  # THE STRICT VERIFY OVER WHAT THE PLAN WROTE, in the sandbox: the ledger is the one verify input a ballot changes
  cmp -s "$WORK/$LEDGER" "$2" || verify_snapshot
}

attempt=0; round=1
while :; do
  rm -f -- "$SNAP/again"
  read -r base_head < "$SNAPROOT/commit" || exit 1
  work_at "$base_head" || { echo "[ferry] the crossing's working clone could not be made: nothing was minted or balloted" >&2; exit 1; }
  cp "$WORK/$LEDGER" "$SNAP/ledger.arrived" || exit 1
  overtook=
  if [ ! -e "$SNAP/minted" ]; then
    stage mint
    mint_rc=0
    rm -f -- "$MINT_PLAN"
    if [ "$STAMP_LINES" = store ]; then
      [ -e "$SNAP/owed" ] || (cd "$WORK" && node /srv/postmark-office/world2/tools/stamp-mint-run.mjs --prepare "$MINT_PLAN" --key /srv/postmark-office/stamp-key.pem --clone "$WORK" --shared "$TOWN_CLONE") || mint_rc=$?
      # POS-1912: exit 4 is a stake or a gift that landed after the snapshot was cut (stamp-mint-run.mjs § recordMovedPast): nothing
      # was planned, so there is nothing to verify or ballot, and the hold below takes the moved record's own road (again). A line
      # the store holds and the town does not is exit 1, and ends the crossing here as it always did.
      if [ "$mint_rc" -eq 4 ]; then overtook=1; mint_rc=0; fi
    else
      (cd "$WORK" && /usr/bin/node /srv/postmark-office/src/town-tool.mjs run stamp-mint.mjs --clone "$WORK" -- --append --key /srv/postmark-office/stamp-key.pem) || mint_rc=$?
    fi
    [ "$mint_rc" -eq 0 ] || exit "$mint_rc"
    [ -n "$overtook" ] || { stage verify; verify_snapshot; } || exit $?
  fi
  ballot_rc=0
  if [ -z "$overtook" ]; then
    cp "$WORK/$LEDGER" "$SNAP/ledger.minted" || exit 1
    stage ballot
    plan_ballots "$round" "$SNAP/ledger.minted" || ballot_rc=$?
  fi

  (
    flock -w 300 9 || { rc=$?; echo "[ferry] the town lock was not free within 300 s to land: nothing landed, the keep tick pays the mints and the next crossing reads the ballots" >&2; exit "$rc"; }
    HOLD="landing $round.$attempt"; held_from="$(ferry_now_ms)"
    trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
    cd "$TOWN_CLONE" || exit 1
    # THE RECORD HAS NOT MOVED, OR NOTHING LANDS AND IT IS VERIFIED AGAIN (Wright's condition 4)
    again() {
      if [ "$attempt" -lt "$ATTEMPTS_MAX" ] && take_snapshot; then
        echo "[ferry] $1: nothing landed; verifying again from a snapshot of the commit that now stands" >&2
        echo moved > "$SNAP/again"
      else
        echo "[ferry] $1: nothing landed, and the crossing does not verify again (attempt $attempt of $ATTEMPTS_MAX); the keep tick pays the mints from the new head, and the next crossing reads the ballots again" >&2
        : > "$SNAP/overtaken"
      fi
      exit 0
    }
    [ -z "$overtook" ] || again "stamp lines landed on the town while the crossing prepared its mint (another writer; planned on $base_head)"
    now_view="$(view)" || exit 1
    [ "$now_view" = "$base_head clean" ] || again "the town clone moved while the crossing verified (another writer landed: $now_view, planned on $base_head)"
    if [ ! -e "$SNAP/minted" ]; then
      stage mint
      if ! cmp -s "$SNAP/ledger.minted" "$SNAP/ledger.arrived"; then
        cp "$SNAP/ledger.minted" "$TOWN_CLONE/$LEDGER" || exit 1
        if [ -s "$MINT_PLAN" ]; then
          land_rc=0
          node /srv/postmark-office/world2/tools/stamp-mint-run.mjs --land "$MINT_PLAN" --clone "$TOWN_CLONE" --message "mint: crossing pass" || land_rc=$?
          if [ "$land_rc" -eq 4 ]; then
            git -C "$TOWN_CLONE" checkout -q -- "$LEDGER"
            again "the store's stamp chain moved while the crossing verified"
          fi
          # POS-1309's B: the mint's commit landed and the store did not record it. It is never landed or paid again (the next
          # stamped write or stamp-lines --sync records its lines); the crossing stops here, as week 52's single-hold unit stopped on it
          if [ "$land_rc" -eq 5 ]; then
            echo "[ferry] the crossing's mint LANDED, NOT RECORDED: its commit is the town's and stays; nothing is minted again, and the ballots, quests and seal wait for the next crossing" >&2
            exit 5
          fi
          [ "$land_rc" -eq 0 ] || exit "$land_rc"
        elif [ "$STAMP_LINES" = store ]; then
          # POS-1309: with the switch on, mint lines land only through the store's plan, never committed raw (office-keep.sh refuses the same)
          echo "[ferry] mint NOT LANDED: STAMP_LINES=store and the crossing has no store plan for its lines, so they are not committed raw (POS-1309); the keep tick pays the mints" >&2
          exit 1
        else
          git add "$LEDGER" && git commit -qm "mint: crossing pass" && git push -q || exit $?
        fi
      fi
      : > "$SNAP/minted"
    fi
    stage ballot
    [ "$ballot_rc" -eq 0 ] || exit "$ballot_rc"
    [ ! -s "$SNAP/ballot-$round.json" ] || /usr/bin/node /srv/postmark-office/tools/ballot-pass-run.mjs --land "$SNAP/ballot-$round.json" --town "$TOWN_CLONE" || exit $?
    # POS-1309: each planned stake landed its ledger through landPlannedStake, so the catch-all below never plain-commits a ledger suffix
    ledger_landed "the ballot landing" || exit 1
    # the belt for anything the pass left uncommitted (receipts are NEW files), as before
    { git add -A -- WHITE_PAGES && { git diff --quiet --cached || { git commit -qm "ballot: crossing pass" && git push -q; }; }; } || exit $?
    { [ "$STAMP_LINES" != store ] || node /srv/postmark-office/world2/tools/stamp-lines.mjs --sync --clone "$TOWN_CLONE"; } || exit $?
    # A SECOND BALLOT ON A TOPIC this round deferred: planned next from a snapshot of the commit this landing leaves
    if [ -e "$SNAP/ballot-$round.json.more" ]; then
      if [ "$round" -lt "$ROUNDS_MAX" ] && take_snapshot; then echo round > "$SNAP/again"
      else echo "[ferry] ballots on one topic remain after $round round(s): they are read again at the next crossing" >&2; fi
    fi
  ) 9>"$LOCK" || exit $?

  case "$(cat "$SNAP/again" 2>/dev/null)" in
    moved) attempt=$((attempt + 1)) ;;
    round) round=$((round + 1)); attempt=0 ;;
    *) break ;;
  esac
done
case "$WORK" in "$SNAP"/?*) rm -rf -- "$WORK" ;; esac

# ── the quests and the seal, under the lock, as before ───────────────────────
(
  flock -w 300 9 || exit $?
  HOLD=quests-seal; held_from="$(ferry_now_ms)"
  trap hold_undo EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP
  cd "$TOWN_CLONE" || exit 1
  stage quests && if [ "$STAMP_LINES" = store ]; then
    node /srv/postmark-office/world2/tools/quest-snapshot-run.mjs --clone "$TOWN_CLONE"
  else
    /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs quests --clone "$TOWN_CLONE"
  fi &&
  { git diff --quiet -- TOWN_BULLETIN/quests.md || {
      git add TOWN_BULLETIN/quests.md &&
      git commit -qm "quests: crossing leaderboard" &&
      # what the leaderboard is computed from (the town's quest-progress.mjs § renderSnapshot, on the store's key base) and its output
      push_once_more "the quests leaderboard" TOWN_BULLETIN/quests.md WHITE_PAGES/mail-ledger.md WHITE_PAGES/stamp-ledger.md \
        quest-registry.json tools/households.json; }; } &&
  stage seal && /usr/bin/node /srv/postmark-office/tools/town-seal-sandbox.mjs --clone "$TOWN_CLONE" &&
  { git diff --quiet -- PROJECTS/the-town-seal || {
      git add PROJECTS/the-town-seal/seal.json PROJECTS/the-town-seal/the-town-seal.html &&
      git commit -qm "seal: re-seal at the crossing" &&
      # the seal's inputs and outputs (tools/town-seal-sandbox.mjs § INPUTS, OUTPUTS): the project's folder and the mail ledger
      push_once_more "the seal" PROJECTS/the-town-seal WHITE_PAGES/mail-ledger.md; }; } &&
  # AN OVERTAKEN CROSSING IS NOT A LANDED ONE (#1363 L1): its delivery, quests and seal stand, but its mint and ballots did not land
  # (the keep tick pays the mints, the next crossing reads the ballots), so its witness stage says so, not `done`. Exit 0 as before.
  if [ -e "$SNAP/overtaken" ]; then stage overtaken; else stage done; fi
) 9>"$LOCK" || exit $?
exit 0
