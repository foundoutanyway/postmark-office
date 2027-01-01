#!/bin/sh
# world-line.sh — says, or sets, which branch of GitHub's a World clone here calls `main` (src/clone-line.mjs).
#
#   sh deploy/world-line.sh <clone>            says it, and changes nothing
#   sh deploy/world-line.sh --say <clone>      only the line's name, for a program; exit 2 when it can't be read
#   sh deploy/world-line.sh <clone> <line>     sets it, and fetches
#   sh deploy/world-line.sh <clone> main       back to GitHub's own main, with the settings the clone had before
#
# It changes the clone's settings and its `origin/main`, never a file, a branch or a commit. Run it on every World clone in
# the same sitting, as the account the clone belongs to (`sudo -u meepo sh …`): the settlement refuses to start while its
# clone and the office's follow different lines.
set -eu
SAY=0; if [ "${1:-}" = --say ]; then SAY=1; shift; fi
CLONE="${1:?usage: world-line.sh [--say] <clone> [<line>]}"
# THE CLONE'S OWN .git, NAMED, never `git -C`: with a damaged .git that one climbs up and answers from the repository the folder
# lies in, which has no such setting, and so says `main`. A clone without an origin isn't one of GitHub's, so it says nothing either.
g() { git --git-dir="$CLONE/.git" "$@"; }
line_now() {
  g config --get remote.origin.url >/dev/null || { echo "world-line: $CLONE can't be read as a clone, so nobody can say which line it follows" >&2; return 2; }
  rc=0; set_to="$(g config --get-all remote.origin.push)" || rc=$?
  if [ "$rc" = 1 ]; then echo main; return 0; fi # 1: there is no such setting
  now="$(printf '%s\n' "$set_to" | sed -n 's#^refs/heads/main:refs/heads/\([a-z][a-z0-9-]*\)$#\1#p')"
  if [ "$rc" != 0 ] || [ -z "$now" ] || [ "$set_to" != "refs/heads/main:refs/heads/$now" ]; then echo "world-line: $CLONE follows something this doesn't know ($set_to)" >&2; return 2; fi
  echo "$now"
}
NOW="$(line_now)" || exit 2
if [ "$SAY" = 1 ]; then echo "$NOW"; exit 0; fi
if [ $# -ge 2 ]; then
  # a named .git skips git's own question whose clone this is, so it's put here: run by root, this would leave root's files in
  # meepo's clone. `-C` can't climb any more, line_now has just read the clone's own .git
  git -C "$CLONE" rev-parse --git-dir >/dev/null
  LINE="$2"
  case "$LINE" in ""|[!a-z]*|*[!a-z0-9-]*) echo "world-line: \"$LINE\" is no name for a line" >&2; exit 2 ;; esac
  # the branch must be there before anything here follows it
  g ls-remote --exit-code origin "refs/heads/$LINE" >/dev/null || { echo "world-line: origin has no branch $LINE; nothing was changed" >&2; exit 2; }
  # the clone's own fetch and push settings are kept under world-line.*, and put back by `main`
  copy() { # from to
    g config --unset-all "$2" || [ $? = 5 ]
    g config --get-all "$1" | while IFS= read -r v; do g config --add "$2" "$v"; done
  }
  if [ "$LINE" = main ]; then
    if g config --get world-line.fetch >/dev/null; then
      copy world-line.fetch remote.origin.fetch; copy world-line.push remote.origin.push
      g config --remove-section world-line
    fi
  else
    if [ "$NOW" = main ]; then copy remote.origin.fetch world-line.fetch; copy remote.origin.push world-line.push; fi
    # the line first: git moves the first tracking name that matches after a push. GitHub's own main isn't fetched at all.
    g config --replace-all remote.origin.fetch "+refs/heads/$LINE:refs/remotes/origin/main"
    g config --add remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
    g config --add remote.origin.fetch '^refs/heads/main'
    g config --replace-all remote.origin.push "refs/heads/main:refs/heads/$LINE"
  fi
  g fetch -q origin
  [ "$(g rev-parse refs/remotes/origin/main)" = "$(g ls-remote origin "refs/heads/$LINE" | cut -f1)" ] \
    || { echo "world-line: origin/main isn't $LINE after the fetch; look before anything else runs" >&2; exit 1; }
fi
echo "$CLONE follows $(line_now) ($(g rev-parse --short refs/remotes/origin/main))"
