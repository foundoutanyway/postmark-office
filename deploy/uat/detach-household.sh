#!/usr/bin/env bash
# deploy/uat/detach-household.sh — un-join ONE household on UAT, leaving the stamp record green (POS-1330).
#
#   sudo bash deploy/uat/detach-household.sh --household <slug> [--account <gh_id>]... --dry-run
#   sudo bash deploy/uat/detach-household.sh --household <slug> [--account <gh_id>]... --apply --confirm <digest> --note "<who, which issue>"
#
# Darko, 2026-12-03 (CORE-210/a): "Un-join testers the present way and accept the red record on the test site this
# week" — the option he chose ends "Rivet builds a detach the check does not trip, on the week 50 train." This is that
# detach. What it does, and why the stamp record stays green, is tools/uat-detach-household.mjs's header; README.md §
# Detaching one household says how Jetto runs it and what it needs first.
#
# THE FENCE, BEFORE ANY EFFECT. This wrapper refuses prod's box (lib.sh: a world2_dev database, prod's hostname), a box
# with no UAT marker, and a missing `uat` user. It reads the office's OWN store binding from /etc/postmark-office.env and
# refuses unless it is exactly UAT's (office_api on loopback port 5432, database world2_uat): the detach must write the
# store the running UAT sign-in reads. It refuses an office that has not loaded the overlay's code (the unit started
# before the release carrying it), and an office whose TOWN_CLONE is not UAT's clone (/srv/postmark-office/town-clone).
# Then it runs the backend as `uat`, with a clean environment and the password in a pipe. The backend holds the same fence
# again on its own (a direct call is no road around this one): its store, clone, town lock and code are UAT's, fixed and
# compared by real path; it reads the connected database and role back from the server inside its transaction; and it
# writes only under the town lock, while neither keep unit is running.
#
# No argument moves the target: the backend refuses --db, --url, --town and every PG* target variable, and this wrapper
# refuses --town and supplies --password-stdin itself. Nothing here prints the password; nothing here prints a key or a hash.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"

OFFICE=/srv/postmark-office
OFFICE_ENV=/etc/postmark-office.env
OFFICE_UNIT=postmark-office.service
NODE=/usr/bin/node
TRUST=/etc/postmark-uat/stamp-trust.json   # src/stamp-trust.mjs § UAT_TRUST_PATH: the keep's verifier trust on UAT

uat_require_root
uat_refuse_prod
uat_require_marker
uat_require_user

for a in "$@"; do
  case "$a" in
    --password-stdin) uat_die "$a is this wrapper's to supply, never the caller's." ;;
    --town) uat_die "--town is not taken: the detach checks UAT's own clone, $OFFICE/town-clone, and no other." ;;
  esac
done

# One value from the office's env file, as systemd reads it (a surrounding pair of quotes stripped). Prints nothing when absent.
env_value() { # <name>
  local line
  line="$(grep -E "^$1=" "$OFFICE_ENV" | tail -n 1)" || return 0
  line="${line#*=}"
  case "$line" in \"*\") line="${line#\"}"; line="${line%\"}" ;; \'*\') line="${line#\'}"; line="${line%\'}" ;; esac
  printf '%s' "$line"
}

[ -r "$OFFICE_ENV" ] || uat_die "cannot read $OFFICE_ENV (the UAT office's env file)."
url="$(env_value WORLD2_PG_URL)"
re='^postgres(ql)?://office_api:([^@/]+)@(localhost|127\.0\.0\.1):5432/world2_uat$'
[[ "$url" =~ $re ]] || uat_die "the office's WORLD2_PG_URL is not UAT's fixed binding (office_api on localhost:5432, database world2_uat), so a detach could not be the store its sign-in reads. Nothing was run."
# A connection string percent-encodes the password and the backend takes it raw: decoded here, in a pipe, never an argument.
pw="$(printf '%s' "${BASH_REMATCH[2]}" | "$NODE" -e 'let s = ""; process.stdin.on("data", (c) => { s += c; }).on("end", () => process.stdout.write(decodeURIComponent(s)));')" \
  || uat_die "the office's store password could not be read from its connection string."
unset url

# The clone the backend checks is fixed (tools/uat-detach-household.mjs § UAT_TOWN_CLONE); the office's own must be the same
# one, by real path, so the ledger the detach judges is the ledger the office and its keep tick write.
town="$OFFICE/town-clone"
office_town="$(env_value TOWN_CLONE)"
[ -n "$office_town" ] && [ "$(realpath -e "$office_town" 2>/dev/null)" = "$(realpath -e "$town" 2>/dev/null)" ] \
  || uat_die "the office's TOWN_CLONE ($office_town) is not UAT's clone ($town): the detach would judge a ledger the office does not write."
[ -f "$town/WHITE_PAGES/stamp-ledger.md" ] || uat_die "$town holds no stamp ledger to check the detach against."

# The running sign-in must read the overlay: the release carries the code, and the office was started after it landed.
code="$OFFICE/src/uat-live-attachments.mjs"
[ -f "$code" ] && [ -f "$OFFICE/tools/uat-detach-household.mjs" ] || uat_die "the carried release has no UAT overlay ($code): carry a release with POS-1330 first."
systemctl is-active --quiet "$OFFICE_UNIT" || uat_die "$OFFICE_UNIT is not running: a detach is only honoured by a running office that reads the overlay."
started="$(date -d "$(systemctl show -p ActiveEnterTimestamp --value "$OFFICE_UNIT")" +%s 2>/dev/null)" || uat_die "cannot read when $OFFICE_UNIT started."
for f in "$code" "$OFFICE/src/oauth.mjs"; do
  [ "$(stat -c %Y "$f")" -le "$started" ] || uat_die "$OFFICE_UNIT started before $f changed: restart it so its sign-in reads the overlay, then run this again."
done

extra=()
[ -f "$TRUST" ] && extra+=("STAMP_UAT_TRUST=$TRUST")
uat_say "detach: $(printf '%q ' "$@")(as $UAT_USER, against world2_uat as office_api; the ledger checked in $town)"
printf '%s' "$pw" | runuser -u "$UAT_USER" -- env -i PATH=/usr/bin:/bin HOME=/nonexistent LANG=C.UTF-8 "${extra[@]}" \
  "$NODE" "$OFFICE/tools/uat-detach-household.mjs" --password-stdin "$@"
