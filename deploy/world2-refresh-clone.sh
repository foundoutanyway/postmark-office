#!/bin/bash
# world2-refresh-clone.sh — put a repo checkout at origin's tip, cheaply.
#
#   world2-refresh-clone.sh world|town|world-blessed
#   world2-refresh-clone.sh world-blessed --sha-only   (the blessed commit; no checkout touched)
#
# `world-blessed` (POS-270, 2026-09-27) puts the world checkout at the NEWEST
# BLESSING instead of main: the highest-numbered `settlement/S<n>` tag on
# origin, peeled to its commit — the same tag `src/world-branches.mjs § blessed`
# serves the fold from and world.db was hydrated at. The office's class reads
# answer from law_projection at that sha ("the bless overrides the tick",
# Keemin 2026-09-18, postmark#2934), so the law pen ingests it too. Its own
# directory, so the main checkout never moves off main.
#
# ── THE MEASUREMENT THAT SHAPED THIS ────────────────────────────────────────
# world2/tools/README.md § Running them shows the pens' intended call:
#
#     # a fresh shallow clone per run, discarded after — the stateless contract
#     git clone --depth 1 --branch world-2 …/postmark-world.git /tmp/law
#     node world2/tools/law-ingest.mjs --law-repo /tmp/law --sha "$(…)"
#     rm -rf /tmp/law
#
# That is exactly right for a hand-run and exactly wrong for a 15-minute poll.
# Measured on the box, 2026-08-29:
#
#     world-2 clone  1.55s   19 MB
#     town clone     7.02s  306 MB
#
# At 96 runs a day that is ~31 GB of clone traffic and ~31 GB written to a disk
# with 11 GB free. The poll would have filled the box inside a week if the
# discard ever missed once.
#
# So the checkout PERSISTS and is re-derived from origin on every run that
# reads it (a `--sha-only` call, below, reads nothing and leaves it alone):
# fetch (town: --depth 1; world and world-blessed: whole history, POS-635 and
# POS-1875 below), hard reset to FETCH_HEAD, clean -fdx. What the stateless
# contract is protecting — that no run can inherit state from the last one, and
# that the sha a pen reports is origin's and not a local edit's — is preserved
# exactly, because reset+clean leaves nothing of the previous run behind. What
# is given up is only the re-download of bytes that did not change.
#
# The clean is not optional and it is not decoration: without it a file a pen
# wrote into the checkout would survive into the next run's derivation, and the
# sha would then describe a tree that is not the tree that was read.
#
# ── WHERE THE LAW LIVES, AND WHY THIS DEFAULT MOVED (2026-09-05) ────────────
# The world default was `world-2` from this file's first line, and `world-2` is
# where the law lived when it was written. It does not any more: the law moved
# to `main`, which today stands at a23a8d1 while `world-2` stands at cba817d —
# two different trees under one poll. The 09-05 re-ingest was run by hand as
# `W2_WORLD_BRANCH=main`, so the persisted checkout is on main's sha and its
# FETCH_HEAD names `branch 'main'`; nothing on the box pins the variable
# (`/etc/postmark-world2-dev.env` carries no W2_WORLD_BRANCH, the unit carries
# no inline Environment= and no drop-in), so the DEFAULT is the whole of the
# lane's branch policy. Leaving it at `world-2` meant the next automatic run
# would reset --hard the checkout back off the law, quietly, and the pens would
# go on reporting a sha — the wrong one. A default that disagrees with where
# the law lives is not a stale comment; it is the poll's actual behaviour.
#
# The env var still wins, unchanged, and that is deliberate: reading an OLD
# branch is a legitimate hand-run (a bisect, a comparison against the retired
# tree), and this line is a default, not a lock.
#
# ── THE DEFAULT IS THE LINE THE OFFICE'S OWN WORLD CLONE FOLLOWS ────────────
# The World may be live on a line of its own, apart from the `main` its work is
# merged into. Which one is said in ONE place, the office's World clone
# (deploy/world-line.sh sets it, src/clone-line.mjs reads it), and the `world`
# checkout asks there: it is read by the clearing, and every night the notary
# runs the World's own fold out of it, so it must never hold work that nobody
# shipped. A clone without the setting follows `main`, as before. A clone that
# can't be read, or says something this doesn't know, stops the refresh: a
# guess would be `main`, and that is the one wrong answer.

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/world2-lib.sh"

# ── WHERE EACH CHECKOUT'S ORIGIN IS (CORE-165, 2026-11-28) ──────────────────
# GitHub's, on prod: the defaults below are prod's origins, unchanged. The env
# var wins, the same way W2_*_BRANCH does, so a box that is not prod (UAT: its
# kit's uat.conf drop-in sets both) reads its own repos. Without it, UAT's
# clearing ingested prod's LIVE town and the blessed checkout chose prod's
# newest settlement tag. The URL feeds the first clone AND the blessed tag
# lookup; an existing checkout fetches its own origin, so a box repointing
# one also sets origin (deploy/uat/stubs.sh does both).
TOWN_URL="${W2_TOWN_URL:-https://github.com/postmark-town/postmark.git}"
WORLD_URL="${W2_WORLD_URL:-https://github.com/postmark-town/postmark-world.git}"

line_followed() {
  local clone="${WORLD_CLONE:-$WORLD2_OFFICE/world-clone}" set rc
  # its own .git, named: with a missing or damaged one `git -C` climbs up and answers from whatever repository the folder lies in.
  # A real clone has an origin; an empty config is no answer
  if ! git --git-dir="$clone/.git" config --get remote.origin.url >/dev/null; then
    echo "world2-refresh-clone: the office's World clone at $clone can't be read, so nobody can say which line is live; nothing was refreshed" >&2; return 2
  fi
  set="$(git --git-dir="$clone/.git" config --get-all remote.origin.push)"; rc=$?
  if [ "$rc" = 1 ]; then echo main; return 0; fi # 1: there is no such setting
  if [ "$rc" != 0 ] || ! [[ "$set" =~ ^refs/heads/main:refs/heads/([a-z][a-z0-9-]*)$ ]]; then
    echo "world2-refresh-clone: $clone follows something this doesn't know (${set:0:120}); nothing was refreshed" >&2; return 2
  fi
  echo "${BASH_REMATCH[1]}"
}

case "${1:-}" in
  world) URL="$WORLD_URL"; BRANCH="${W2_WORLD_BRANCH:-$(line_followed)}" || exit 2 ;;
  town)  URL="$TOWN_URL";  BRANCH="${W2_TOWN_BRANCH:-main}" ;;
  world-blessed)
    URL="$WORLD_URL"
    # The newest blessing by NUMBER, never by date: S10 sorts before S9 as text.
    # A peeled line (`^{}`) and its tag line name the same S<n>, so the sort -u
    # leaves one number per tag. No tag at all is a refusal, not a fall back to
    # main — a blessed read that is secretly main is the thing this mode exists
    # to prevent.
    TAGS="$(git ls-remote --tags "$URL" 'refs/tags/settlement/S*' 2>/dev/null)"
    N="$(printf '%s\n' "$TAGS" \
      | sed -n 's#^[0-9a-f]*[[:space:]]*refs/tags/settlement/S\([0-9][0-9]*\)\(^{}\)\{0,1\}$#\1#p' \
      | sort -un | tail -n1)"
    if [ -z "$N" ]; then echo "no settlement/S<n> tag on $URL — nothing is blessed" >&2; exit 2; fi
    BRANCH="settlement/S$N" ;;   # a tag NAME: clone --branch and fetch both take it, and reset peels it
  *) echo "usage: world2-refresh-clone.sh world|town|world-blessed" >&2; exit 2 ;;
esac

# ── --sha-only: WHICH COMMIT IS BLESSED, AND NO CHECKOUT (POS-1522) ─────────
# The law pen asks this first (deploy/world2-ingest.sh § THE UNCHANGED LAW IS
# LEFT ALONE): when the store already holds the newest settlement's law there
# is no reason to fetch, reset and clean a checkout that nothing will read.
# The answer is the ls-remote above and nothing more: the tag's PEELED line
# (`^{}`, the commit an annotated tag blesses) when origin prints one, else the
# tag's own line (a lightweight tag is its commit). That is the commit the
# fetch and reset below would land on, because reset peels FETCH_HEAD the same
# way. world-blessed only: the other two read a branch tip.
if [ "${2:-}" = --sha-only ]; then
  [ "$1" = world-blessed ] || { echo "usage: world2-refresh-clone.sh world-blessed --sha-only" >&2; exit 2; }
  SHA="$(printf '%s\n' "$TAGS" | sed -n "s#^\([0-9a-f]\{40\}\)[[:space:]]*refs/tags/settlement/S${N}\^{}\$#\1#p" | head -n1)"
  [ -n "$SHA" ] || SHA="$(printf '%s\n' "$TAGS" | sed -n "s#^\([0-9a-f]\{40\}\)[[:space:]]*refs/tags/settlement/S${N}\$#\1#p" | head -n1)"
  [ "${#SHA}" -eq 40 ] || { echo "origin's settlement/S$N names no commit this script can read" >&2; exit 2; }
  echo "$SHA"
  exit 0
fi

DIR="$WORLD2_LAB/ingest-clones/$1"
mkdir -p "$(dirname "$DIR")"

# ── THE BLESSED CHECKOUT KEEPS ITS HISTORY (POS-635, 2026-10-14) ────────────
# The law pen moves the clearing's pin only to a DESCENDANT of where it stands
# (world2/tools/law-ingest.mjs § pinMove), and it asks that question with
# `git merge-base --is-ancestor` in THIS checkout. At --depth 1 the checkout
# holds one commit, so a pin one settlement back can never be placed: git exits
# 128, the pen holds the pin, and the run still exits 0. On the box the pin sat
# at b0db90f from 2026-10-11 15:04Z while S103..S109 were blessed on top of it
# (328 PIN HELD runs; seven snapshots sealed on the 10-11 law). So world-blessed
# fetches whole history: a shallow checkout is unshallowed once, then every
# fetch after it brings only the new commits.
#
# ── SO DOES THE CLEARING'S WORLD CHECKOUT (POS-1875, 2026-12-29) ───────────
# The clearing folds the World at the law in force, the previous settlement's
# commit, and reads it from `world` (world2-clearing.sh's --world-repo, then
# world-branches.mjs § materializeAtRef, which asks `rev-parse <law>^{commit}`).
# At --depth 1 the checkout held only main's tip when it was last refreshed. A
# morning settlement's commit got in, because the notary refreshes while it is
# still the tip. An evening one never did: nothing refreshed until the next
# morning's clearing, and by then the midnight crossing had saved on top. So
# every morning clearing from 20 to 25 December could not fold before its seal
# and fell back ("Command failed: git -C …/ingest-clones/world rev-parse
# 6ec6f64231ca…^{commit}"), leaving parcel limits, the commons rule and town
# returns unread. Whole history holds every law main ever carried, and it lets
# the World pins' ancestry question (world-tool.mjs § ancestorOfWorldPin) answer
# 0 or 1 here rather than 128. Town stays --depth 1, unchanged: the clearing
# refreshes it just before it pins the window's town sha (world2-clearing.sh),
# and world-settlement.mjs § townAtSha has its own route for a shallow town.
if [ "$1" = town ]; then DEPTH=(--depth 1); else DEPTH=(--single-branch); fi

if [ ! -d "$DIR/.git" ]; then
  echo "[refresh-clone] first clone of $1 ($URL @ $BRANCH)"
  rm -rf "$DIR"
  git clone --quiet "${DEPTH[@]}" --branch "$BRANCH" "$URL" "$DIR" || exit 2
else
  if [ "$1" != town ] && [ -f "$DIR/.git/shallow" ]; then
    git -C "$DIR" fetch --quiet --unshallow origin "$BRANCH" || exit 2
  elif [ "$1" != town ]; then
    git -C "$DIR" fetch --quiet origin "$BRANCH" || exit 2
  else
    git -C "$DIR" fetch --quiet --depth 1 origin "$BRANCH" || exit 2
  fi
  git -C "$DIR" reset --quiet --hard FETCH_HEAD || exit 2
  # -x reaches ignored files too, which is the point: an ignored artifact left
  # by a pen is still a file the next derivation would see.
  git -C "$DIR" clean -qfdx || exit 2
fi

git -C "$DIR" rev-parse HEAD
