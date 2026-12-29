#!/bin/bash
# world2-restore-rehearse.sh — A BACKUP WITHOUT A REHEARSED RESTORE IS A HOPE.
#
# Restores the newest shipped dump into a scratch database, checks the restored
# store against the live one, and drops the scratch. Prints a receipt: commands,
# duration, and the row counts that matched.
#
#   world2-restore-rehearse.sh [--from-remote | --from-s3] [--keep]
#
#     --from-s3       copy the newest night down from the S3 bucket (the one
#                     off-box route since STAR-118) and restore from THAT,
#                     rather than from the box-local dump. This is the
#                     rehearsal that actually proves the off-box copy; the
#                     local one only proves pg_dump ran.
#     --from-remote   the same from the GitHub backup repo, which holds the
#                     nights up to the git ship's retirement (STAR-118).
#     --keep          leave the scratch database in place for poking at.
#
# ── WHAT "MATCHING" MEANS HERE, AND WHERE IT CANNOT ─────────────────────────
# The comparison is per-table row counts between the restored scratch and the
# live store, plus the store's own equality falsifier where it can run.
#
# Row counts on a LIVE database are expected to drift while the rehearsal runs:
# the office is up, the candle is open, and a claim submitted between the dump
# and the count is a difference that means the town is alive, not that the
# backup is wrong. So the receipt reports drift per table with its direction,
# and only counts a table WRONG if the restored side has MORE rows than live —
# which cannot be explained by the clock and can only mean the dump and the
# live store disagree about history.
#
# The equality falsifier (falsifier-projection-equality.mjs) is run against the
# restored database when its pinned checkouts are available, because it is the
# one check that reads meaning rather than volume: it re-derives law and stamps
# from the checkout at projection_heads' own sha and asserts the restored rows
# equal that derivation. Its exit codes are the store's, not this script's:
# 0 equal · 1 drift (RED) · 2 could not run. A 2 is reported as NOT-RUN and
# never as a pass — "There is no exit code for 'checked nothing and found
# nothing'."

set -uo pipefail
# A FIXED /tmp NAME IS A UID TRAP (2026-09-04): the 08-29 run left /tmp/w2-restore.err owned by
# root; the timer now runs as meepo, and the first --from-remote rehearsal since failed with
# "Permission denied" on the redirect, which starved pg_restore of its stdin ("end of file") and
# read as a broken dump. mktemp, so a stale file from another user can never be the failure.
ERRF="$(mktemp -t w2-restore.XXXXXX)"; trap 'rm -f "$ERRF"' EXIT
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/world2-lib.sh"

SCRATCH="${W2_SCRATCH_DB:-world2_restore_test}"
FROM_REMOTE=false; FROM_S3=false; KEEP=false
for a in "$@"; do
  case "$a" in --from-remote) FROM_REMOTE=true ;; --from-s3) FROM_S3=true ;; --keep) KEEP=true ;; esac
done

DB="$(w2_db)"
OWNER_PW="$(w2_secret PG_WORLD2_OWNER_PASSWORD)"
[ -n "$OWNER_PW" ] || { echo "PG_WORLD2_OWNER_PASSWORD unreadable" >&2; exit 2; }
export PGPASSWORD="$OWNER_PW"
PGH="${WORLD2_PGHOST:-localhost}"; PGP="${WORLD2_PGPORT:-5432}"
psql_owner() { psql --host "$PGH" --port "$PGP" --username world2_owner "$@"; }

say() { printf '%s\n' "$*"; }
t0=$(date +%s)

# ── pick the dump ───────────────────────────────────────────────────────────
TMPCLONE=""
if [ "$FROM_REMOTE" = true ]; then
  TMPCLONE="$(mktemp -d /tmp/w2-restore-XXXXXX)"
  # The host key is PINNED to the lane's own known_hosts, verified against
  # GitHub's published SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU on
  # install. StrictHostKeyChecking=yes with the system known_hosts would pass
  # for meepo and fail for anyone else (it did, on the first rehearsal run as
  # root) — a lane whose security depends on which user happens to run it is
  # not pinned, it is lucky.
  export GIT_SSH_COMMAND="ssh -i $WORLD2_LAB/.ssh/w2-backups -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$WORLD2_LAB/.ssh/known_hosts"
  say "== clone the OFF-BOX copy"
  say "   git clone --depth 1 git@github.com:wright-starforge/postmark-world2-backups.git $TMPCLONE"
  git clone -q --depth 1 git@github.com:wright-starforge/postmark-world2-backups.git "$TMPCLONE" || {
    echo "clone failed — the off-box copy could not be retrieved, which IS the finding" >&2; exit 1; }
  # The newest NIGHT by its stamped name (a clone gives every file the same
  # mtime). Since 2026-11-04 (STAR-118) a night ships as parts under GitHub's
  # 100 MB limit with a sum of the whole: cat them back in order and check the
  # sum before pg_restore reads a byte. An older night shipped whole.
  NEWEST="$(ls -1 "$TMPCLONE"/dumps 2>/dev/null | grep -E '^world2-.*\.dump(\.sha256)?$' | sed -E 's/\.sha256$//' | sort -u | tail -n1)"
  if [ -n "$NEWEST" ] && [ -f "$TMPCLONE/dumps/$NEWEST.sha256" ]; then
    say "   reassembling $NEWEST from $(ls -1 "$TMPCLONE/dumps/$NEWEST".part-* | wc -l) part(s)"
    cat "$TMPCLONE/dumps/$NEWEST".part-* > "$TMPCLONE/$NEWEST" || { echo "could not reassemble $NEWEST from its parts" >&2; exit 1; }
    ( cd "$TMPCLONE" && sha256sum -c --quiet "dumps/$NEWEST.sha256" ) || {
      echo "the reassembled $NEWEST does not match its sum — the off-box copy is not whole, which IS the finding" >&2; exit 1; }
    DUMP="$TMPCLONE/$NEWEST"
  elif [ -n "$NEWEST" ]; then
    DUMP="$TMPCLONE/dumps/$NEWEST"
  fi
  say "   remote tip: $(git -C "$TMPCLONE" rev-parse HEAD)"
elif [ "$FROM_S3" = true ]; then
  # The S3 copy (STAR-118): the newest night's prefix by its stamped name, copied down whole, its dump checked against
  # the sum of the whole before pg_restore reads a byte. The instance's role reads the bucket; it holds no key.
  [ -n "${W2_S3_BUCKET:-}" ] || { echo "--from-s3 needs W2_S3_BUCKET" >&2; exit 2; }
  command -v aws >/dev/null 2>&1 || { echo "--from-s3 needs the aws CLI" >&2; exit 2; }
  TMPCLONE="$(mktemp -d /tmp/w2-restore-XXXXXX)"
  # The newest night is a plain string sort, which is time order only because world2-backup.sh's $STAMP is
  # fixed-width UTC (%Y%m%dT%H%M%SZ). So only prefixes of exactly that shape count: a stray prefix (a letter
  # sorts after every digit) can never be taken for the newest night (Wright's check, STAR-118, 11-05).
  NIGHT="$(aws s3 ls "s3://$W2_S3_BUCKET/world2/" 2>/dev/null | awk '$1 == "PRE" { sub("/$", "", $2); print $2 }' | grep -E '^[0-9]{8}T[0-9]{6}Z$' | sort | tail -n1)"
  [ -n "$NIGHT" ] || { echo "no night under s3://$W2_S3_BUCKET/world2/ — the S3 copy could not be found, which IS the finding" >&2; exit 1; }
  say "== copy the S3 night s3://$W2_S3_BUCKET/world2/$NIGHT/"
  aws s3 cp --recursive --only-show-errors --no-progress "s3://$W2_S3_BUCKET/world2/$NIGHT/" "$TMPCLONE/s3/" || {
    echo "the S3 copy could not be retrieved, which IS the finding" >&2; exit 1; }
  NEWEST="$(ls -1 "$TMPCLONE/s3" 2>/dev/null | grep -E '^world2-.*\.dump$' | sort | tail -n1)"
  [ -n "$NEWEST" ] && [ -f "$TMPCLONE/s3/$NEWEST.sha256" ] || { echo "the S3 night $NIGHT has no dump with its sum" >&2; exit 1; }
  ( cd "$TMPCLONE/s3" && sha256sum -c --quiet "$NEWEST.sha256" ) || {
    echo "the S3 $NEWEST does not match its sum — the S3 copy is not whole, which IS the finding" >&2; exit 1; }
  DUMP="$TMPCLONE/s3/$NEWEST"
else
  DUMP="$(ls -1t "$WORLD2_LAB"/private-dumps/world2-*.dump 2>/dev/null | head -n1)"
fi
[ -n "${DUMP:-}" ] && [ -f "$DUMP" ] || { echo "no dump found to rehearse" >&2; exit 2; }
say "== dump under test: $DUMP ($(numfmt --to=iec "$(stat -c %s "$DUMP")"))"

# ── the scratch database ────────────────────────────────────────────────────
say "== scratch: $SCRATCH"
psql_owner --dbname postgres -qc "DROP DATABASE IF EXISTS $SCRATCH" || exit 1
psql_owner --dbname postgres -qc "CREATE DATABASE $SCRATCH OWNER world2_owner" || exit 1

cleanup() {
  if [ "$KEEP" = false ]; then
    say "== drop scratch"
    psql_owner --dbname postgres -qc "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null 2>&1
  else
    say "== scratch KEPT at $SCRATCH (--keep)"
  fi
  [ -n "$TMPCLONE" ] && rm -rf "$TMPCLONE"
}
trap cleanup EXIT

# ── restore ─────────────────────────────────────────────────────────────────
# --no-owner because the dump was taken that way: the restoring owner owns. THE GRANTS ARE RESTORED (POS-1199): the dump
# carries them (world2-backup.sh § 1), and a restore that drops them comes back with every pen but the owner refused,
# which is exactly what a rescue box must not find out during an outage. The pen roles are cluster-wide, never in a
# dump, so they must exist first; a missing one stops the restore here, by name (DEPLOY.md § The S3 route). A dump
# taken before POS-1199 has no grants to restore, and the grants check below says so.
say "== pg_restore --no-owner -d $SCRATCH <dump>"
r0=$(date +%s)
pg_restore --host "$PGH" --port "$PGP" --username world2_owner --dbname "$SCRATCH" \
  --no-owner --exit-on-error "$DUMP" 2>"$ERRF"
rrc=$?
r1=$(date +%s)
if [ "$rrc" -ne 0 ]; then
  say "!! pg_restore exit $rrc"; sed -n '1,40p' "$ERRF"; exit 1
fi
say "   restored in $((r1 - r0))s"

# ── counts vs live ──────────────────────────────────────────────────────────
say "== row counts, restored vs live ($DB)"
TABLES=$(psql_owner --dbname "$SCRATCH" -tAc \
  "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
# THE TRANSIENT TABLES are the exception to the rule above, the ones whose rows the office deletes by design:
# 031_office_paperwork.sql says it ("none of this is the record"). A sign-in round trip is swept at 10 min, a code
# is spent on exchange or swept at 120 s, a token goes on rotation or the sweep, a key claim when it's spent. A
# row in the dump that's gone from live is the sweep working, so these may shrink. Every other table keeps the
# strict rule, and office_role_audit, the append-only one that matters, is not on this list. (STAR-118, 11-12:
# oauth_pending 2 restored vs 1 live, a pending sign-in completed or expired between the 08:10 dump and the count.)
TRANSIENT="oauth_pending oauth_codes oauth_tokens oauth_key_claims"
bad=0; rows_total=0; drift_lines=""; RS_AUDIT=""; RS_ROLES=""
NOTRUN=""   # the checks that reported NOT-RUN (POS-1121): a check that did not run proved nothing, so it can never end in PASS
printf '   %-26s %10s %10s  %s\n' table restored live verdict
for t in $TABLES; do
  a=$(psql_owner --dbname "$SCRATCH" -tAc "SELECT count(*) FROM \"$t\"" 2>/dev/null)
  b=$(psql_owner --dbname "$DB"      -tAc "SELECT count(*) FROM \"$t\"" 2>/dev/null)
  [ -n "$a" ] || a=0; [ -n "$b" ] || b=0
  rows_total=$((rows_total + a))
  if [ "$a" -eq "$b" ]; then v="match"
  elif [ "$a" -lt "$b" ]; then v="live +$((b - a)) (town moved since the dump — expected)"
  elif [[ " $TRANSIENT " == *" $t "* ]]; then v="live -$((a - b)) (swept or spent since the dump — a transient table, expected)"
  else v="RESTORED HAS MORE (+$((a - b))) — HISTORY DISAGREES"; bad=$((bad + 1)); fi
  printf '   %-26s %10s %10s  %s\n' "$t" "$a" "$b" "$v"
  [ "$a" -ne "$b" ] && drift_lines="$drift_lines$t:$a/$b "
  case "$t" in office_role_audit) RS_AUDIT="$a $b" ;; office_roles) RS_ROLES="$a $b" ;; esac
done
say "   $rows_total rows restored across $(echo "$TABLES" | wc -w) tables"

# ── the grants, restored vs live (POS-1199) ─────────────────────────────────
# The counts above are the owner's, and the owner reads everything, so a restore with no grants passes them. This is
# the check that cannot: every privilege on the store's public tables, columns, sequences, functions and schema, and its
# default privileges, read from the catalog of each side and compared line by line. A NULL ACL is read as the default it
# means (acldefault), so a lost REVOKE shows as a privilege the restore GAINED, never as silence. Any line on one side
# only is a finding: a grant the restore lost refuses a pen, and one it gained widens one. Grantors are not compared (the
# restoring owner grants everything on a --no-owner restore). The CI rehearsal runs this block as it stands
# (.github/scripts/restore-grants-rehearsal.mjs): keep the two markers.
# >>> grants
GRANTS_SQL="SELECT kind || ' ' || name || ' ' || CASE WHEN grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(grantee) END || ' ' || priv FROM (
  SELECT 'relation' AS kind, c.relname AS name, a.grantee, a.privilege_type AS priv
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::\"char\", c.relowner))) a
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  UNION ALL SELECT 'column', c.relname || '.' || att.attname, a.grantee, a.privilege_type
    FROM pg_attribute att JOIN pg_class c ON c.oid = att.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(att.attacl) a
   WHERE n.nspname = 'public' AND att.attacl IS NOT NULL
  UNION ALL SELECT 'function', p.oid::regprocedure::text, a.grantee, a.privilege_type
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f'::\"char\", p.proowner))) a
   WHERE n.nspname = 'public'
  UNION ALL SELECT 'schema', n.nspname, a.grantee, a.privilege_type
    FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl, acldefault('n'::\"char\", n.nspowner))) a
   WHERE n.nspname = 'public'
  UNION ALL SELECT 'default:' || d.defaclobjtype::text, coalesce(pg_get_userbyid(d.defaclrole), ''), a.grantee, a.privilege_type
    FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
) g ORDER BY 1"
say "== grants, restored vs live ($DB)"
GRANTS_DIR="$(mktemp -d -t w2-grants.XXXXXX)"
# each side sorted the one way comm reads (byte order), whatever the database's collation
if psql_owner --dbname "$SCRATCH" -tAc "$GRANTS_SQL" > "$GRANTS_DIR/restored.raw" 2>"$GRANTS_DIR/err" \
   && psql_owner --dbname "$DB" -tAc "$GRANTS_SQL" > "$GRANTS_DIR/live.raw" 2>>"$GRANTS_DIR/err" \
   && LC_ALL=C sort -u "$GRANTS_DIR/restored.raw" > "$GRANTS_DIR/restored" && LC_ALL=C sort -u "$GRANTS_DIR/live.raw" > "$GRANTS_DIR/live"; then
  G_LOST=$(comm -13 "$GRANTS_DIR/restored" "$GRANTS_DIR/live" | grep -c .)
  G_GAINED=$(comm -23 "$GRANTS_DIR/restored" "$GRANTS_DIR/live" | grep -c .)
  if [ "$G_LOST" -eq 0 ] && [ "$G_GAINED" -eq 0 ]; then
    say "   match: $(grep -c . "$GRANTS_DIR/live") privileges, every one restored and none gained"
  else
    say "   GRANTS DIFFER: $G_LOST lost by the restore, $G_GAINED gained by it"
    comm -13 "$GRANTS_DIR/restored" "$GRANTS_DIR/live" | head -n 10 | sed 's/^/   lost:   /'
    comm -23 "$GRANTS_DIR/restored" "$GRANTS_DIR/live" | head -n 10 | sed 's/^/   gained: /'
    bad=$((bad + 1))
  fi
else
  say "   NOT-RUN: the catalog could not be read — $(head -c 300 "$GRANTS_DIR/err")"
  NOTRUN="$NOTRUN grants"
fi
rm -rf "$GRANTS_DIR"
# <<< grants

# ── the office answers from the RESTORED store, as its own pen (POS-1199) ───
# Wright: "rehearse a restore that ends with the office answering". The office's own read (last-active.mjs § stampRows,
# through world2-pen.mjs § officeRead, the office's pool) asks the restored store, as office_api, for the newest
# actor's last act. Answered with a time is the pass. The office's own disclosure (it could not read the store) is a
# finding: on a restore without grants this is the line that says so. No office_api credential, or no act to ask about,
# is NOT-RUN, which never reads as a pass. The CI rehearsal runs this block as it stands: keep the two markers.
# >>> office-answers
say "== the office answers from the restored store, as office_api"
OA_PW="$(w2_secret PG_OFFICE_API_PASSWORD)"
OA_HANDLE="$(psql_owner --dbname "$SCRATCH" -tAc "SELECT actor FROM acts ORDER BY at DESC, id DESC LIMIT 1" 2>/dev/null)"
if [ -z "$OA_PW" ]; then say "   NOT-RUN: PG_OFFICE_API_PASSWORD unreadable from $WORLD2_ENV_FILE"; NOTRUN="$NOTRUN office"
elif [ -z "$OA_HANDLE" ]; then say "   NOT-RUN: the restored store holds no act to ask the office about"; NOTRUN="$NOTRUN office"
else
  OA_OUT="$(cd "$WORLD2_OFFICE" && WORLD2_PG=1 WORLD2_PG_URL="postgres://office_api:$OA_PW@$PGH:$PGP/$SCRATCH" \
    node --no-warnings --input-type=module -e '
      const { stampRows } = await import(process.cwd() + "/src/last-active.mjs");
      const row = { handle: process.argv[1] };
      const disclosed = await stampRows([row]);
      process.stdout.write(JSON.stringify({ handle: row.handle, last_active: row.last_active, disclosed }));
      process.exit(disclosed ? 1 : row.last_active ? 0 : 3);
      ' "$OA_HANDLE" 2>&1)"
  case $? in
    0) say "   answered: $OA_OUT" ;;
    1) say "   THE OFFICE COULD NOT READ THE RESTORED STORE: $OA_OUT"; bad=$((bad + 1)) ;;
    *) say "   THE OFFICE GAVE NO ANSWER: $(printf '%s' "$OA_OUT" | head -c 400)"; bad=$((bad + 1)) ;;
  esac
fi
# <<< office-answers


# ── roles.db, restored and counted ──────────────────────────────────────────
# POS-185. The dump above is the world store; this is the office's registry of
# WHO PAID, which rides the same night (world2-backup.sh § 1b) because a grant
# exists nowhere else — no repo holds it and no fold recomputes it.
#
# "Restoring" it is a file copy, not a pg_restore: it is a whole SQLite database
# in one file, so the rehearsal opens the shipped copy READ-ONLY and counts it
# against the live registry. That is the entire restore path, and the rehearsal
# proving it is therefore the rehearsal proving the restore.
#
# THE DRIFT RULE IS THE SAME ONE, and for the same reason: role_audit is
# append-only (src/roles.mjs § THE STATE AND THE RECEIPT), so the live side may
# legitimately have gained rows since the copy was taken — the town kept
# selling. The copy having MORE rows than live cannot be explained by the clock
# and means the two disagree about history, which is the finding.
say "== roles.db, shipped copy vs live registry"
ROLES_LIVE="${W2_ROLES_DB:-$WORLD2_OFFICE/roles.db}"
if [ "$FROM_REMOTE" = true ]; then ROLES_DIR="$TMPCLONE/roles"; elif [ "$FROM_S3" = true ]; then ROLES_DIR="$TMPCLONE/s3"; else ROLES_DIR="$WORLD2_LAB/private-dumps"; fi
# the newest night by its stamped name, not its mtime: in a fresh clone every file has one mtime, and the pick was
# arbitrary (STAR-118, 11-04: 11-01's copy on one run, 11-02's on the next)
ROLES_COPY="$(ls -1 "$ROLES_DIR"/roles-*.db 2>/dev/null | sort | tail -n1)"
if [ -z "${ROLES_COPY:-}" ] && [ -n "${RS_AUDIT:-}" ]; then
  # IN THE STORE (POS-271; the backup reports the roles in-store since 2026-11-11): the registry is office_roles and
  # office_role_audit, restored with the dump and already compared in the table above under the strict rule, so a
  # restored audit with more rows than live has already counted as a finding there. This names them as the roles
  # check and carries the audit count into the receipt; it adds no second count of the same finding.
  RA_COPY="${RS_AUDIT% *}"; RA_LIVE="${RS_AUDIT#* }"
  say "   in the store: office_role_audit $RA_COPY restored / $RA_LIVE live, office_roles ${RS_ROLES% *} / ${RS_ROLES#* } (compared in the table above; no roles-*.db is shipped since the move)"
elif [ -z "${ROLES_COPY:-}" ]; then
  # Absent is legal and is NOT a pass: it is reported in the operator's words so
  # a reader cannot mistake "nothing to check" for "checked and fine".
  say "   NOT-RUN: no roles-*.db in $ROLES_DIR and no office_role_audit in the restore — either no role has ever been granted on this box (OFFICE_ROLE_GATES is unset on every office today) or the lane has not shipped one yet"
  NOTRUN="$NOTRUN roles"
else
  # One node, both files, read-only on each. A missing live registry counts as
  # zero rather than as an error: the copy having rows the live side lost is the
  # interesting direction, and it is exactly the direction the rule below flags.
  ROLES_COUNTS="$(node - "$ROLES_COPY" "$ROLES_LIVE" <<'NODE' 2>/dev/null
const { DatabaseSync } = require("node:sqlite");
const { existsSync } = require("node:fs");
const count = (p) => {
  if (!existsSync(p)) return -1;
  const db = new DatabaseSync(p, { readOnly: true });
  try { return db.prepare("SELECT count(*) AS c FROM role_audit").get().c; }
  finally { db.close(); }
};
const [copy, live] = process.argv.slice(2);
process.stdout.write(`${count(copy)} ${count(live)}`);
NODE
)"
  RA_COPY="${ROLES_COUNTS% *}"; RA_LIVE="${ROLES_COUNTS#* }"
  if [ -z "$ROLES_COUNTS" ] || [ "${RA_COPY:--1}" -lt 0 ]; then
    say "   !! the shipped roles copy could not be opened: $(basename "$ROLES_COPY")"
    bad=$((bad + 1))
  else
    printf '   %-26s %10s %10s  %s\n' table restored live verdict
    if [ "${RA_LIVE:--1}" -lt 0 ]; then v="live registry absent — nothing to compare against (since POS-271 the registry is the store's office_roles and office_role_audit, compared with the dump's other tables above)"
    elif [ "$RA_COPY" -eq "$RA_LIVE" ]; then v="match"
    elif [ "$RA_COPY" -lt "$RA_LIVE" ]; then v="live +$((RA_LIVE - RA_COPY)) (grants since the copy — expected)"
    else v="COPY HAS MORE (+$((RA_COPY - RA_LIVE))) — THE REGISTRY LOST ROWS IT ONCE HAD"; bad=$((bad + 1)); fi
    printf '   %-26s %10s %10s  %s\n' role_audit "$RA_COPY" "${RA_LIVE}" "$v"
    say "   copy under test: $(basename "$ROLES_COPY") (from $( [ "$FROM_REMOTE" = true ] && echo off-box || { [ "$FROM_S3" = true ] && echo s3 || echo on-box; } ))"
    drift_lines="$drift_lines$( [ "$RA_COPY" -ne "${RA_LIVE:-0}" ] && echo "role_audit:$RA_COPY/$RA_LIVE " )"
  fi
fi

# ── the store's own check, on the restored store ────────────────────────────
say "== falsifier-projection-equality against the RESTORED database"
FRC=2
LAWDIR="$WORLD2_LAB/ingest-clones/world"; TOWNDIR="$WORLD2_LAB/ingest-clones/town"
if [ -d "$LAWDIR/.git" ] && [ -d "$TOWNDIR/.git" ]; then
  # It must run against the checkouts at the sha the RESTORED projection_heads
  # records, not at origin's tip — a falsifier that compared against a moving
  # target would be measuring the clock.
  LSHA=$(psql_owner --dbname "$SCRATCH" -tAc "SELECT sha FROM projection_heads WHERE repo='world-law'")
  TSHA=$(psql_owner --dbname "$SCRATCH" -tAc "SELECT sha FROM projection_heads WHERE repo='town'")
  say "   restored heads: world-law $LSHA / town $TSHA"
  # A copy at each pinned sha in the rehearsal's own temp dir, never the ingest clones themselves (STAR-118, 11-04):
  # the town clone is shallow at the timers' newest fetch, so a restored head behind it was missing ("NOT-RUN: the
  # shallow checkouts do not contain the pinned shas"; the world clone keeps whole history since POS-1875), and
  # checking either out in place would move the ingest timers' own trees (as root, when this runs under sudo). Each copy is one depth-1 fetch of that sha from the clone's own remote
  # (public HTTPS repos, no credential).
  at_sha() { # <ingest clone> <sha> <dest>
    local url; url=$(git -C "$1" remote get-url origin) || return 1
    git init -q "$3" && git -C "$3" fetch -q --depth 1 "$url" "$2" 2>/dev/null && git -C "$3" -c advice.detachedHead=false checkout -q FETCH_HEAD
  }
  FTMP="$(mktemp -d /tmp/w2-falsifier-XXXXXX)"
  if [ -n "$LSHA" ] && [ -n "$TSHA" ] && at_sha "$LAWDIR" "$LSHA" "$FTMP/law" && at_sha "$TOWNDIR" "$TSHA" "$FTMP/town"; then
    LAWDIR="$FTMP/law"; TOWNDIR="$FTMP/town"
    # falsifier-projection-equality.mjs:195 is `new pg.Client()` with no
    # argument, so it takes PG* and ignores any URL handed to it. Passing
    # WORLD2_PG_URL here made it connect as the OS user instead — "password
    # authentication failed for user root" — and the rehearsal reported
    # NOT-RUN, which is the design working: an unrunnable check reported itself
    # as unrun rather than as a pass. PGDATABASE is the SCRATCH, which is the
    # whole point — the falsifier must read the RESTORED store, not the live one.
    (cd "$WORLD2_OFFICE" && \
      PGHOST="$PGH" PGPORT="$PGP" PGUSER=world2_owner PGPASSWORD="$OWNER_PW" PGDATABASE="$SCRATCH" \
      node world2/tools/falsifier-projection-equality.mjs --law-repo "$LAWDIR" --town-repo "$TOWNDIR")
    FRC=$?
  else
    say "   NOT-RUN: the pinned shas could not be fetched from the ingest clones' remotes"
  fi
  rm -rf "$FTMP"
else
  say "   NOT-RUN: no ingest checkouts on this box"
fi
# ── the verdict (POS-1121) ──────────────────────────────────────────────────
# A check that did not run is not a pass. On 11-18 the falsifier printed "NOT-RUN (exit 2) — never as a pass" and the
# line under it said "PASS". Now a NOT-RUN check ends the rehearsal FAIL and the exit is non-zero: 1 for a real finding
# (as before), 2 when nothing was found but something was not run ("could not prove it", the falsifier's own code).
# The test drives this region (test/rehearsal-not-run-is-not-a-pass.test.mjs): keep the two markers.
# >>> verdict
case "$FRC" in
  0) say "   falsifier: EQUAL (exit 0)" ;;
  1) say "   falsifier: RED — drift (exit 1)"; bad=$((bad + 1)) ;;
  *) say "   falsifier: NOT-RUN (exit 2) — reported as not-run, never as a pass"; NOTRUN="$NOTRUN falsifier" ;;
esac
NOTRUN="${NOTRUN# }"
t1=$(date +%s)
if [ "$bad" -ne 0 ] && [ -n "$NOTRUN" ]; then VERDICT="FAIL ($bad finding(s); not run: $NOTRUN)"; VRC=1
elif [ "$bad" -ne 0 ]; then VERDICT="FAIL ($bad finding(s))"; VRC=1
elif [ -n "$NOTRUN" ]; then VERDICT="FAIL ($NOTRUN not run)"; VRC=2
else VERDICT="PASS"; VRC=0; fi
say "== rehearsal finished in $((t1 - t0))s · $VERDICT"
# <<< verdict
w2_state restore-rehearsal.json "$(printf '"status":"%s","source":"%s","dump":"%s","seconds":%d,"restore_seconds":%d,"rows_restored":%d,"tables":%d,"roles_audit_copy":%s,"roles_audit_live":%s,"falsifier_exit":%d,"drift":"%s"' \
  "$([ "$VRC" -eq 0 ] && echo pass || echo fail)" \
  "$([ "$FROM_REMOTE" = true ] && echo off-box || { [ "$FROM_S3" = true ] && echo s3 || echo on-box; })" \
  "$(basename "$DUMP")" "$((t1 - t0))" "$((r1 - r0))" "$rows_total" "$(echo "$TABLES" | wc -w)" \
  "${RA_COPY:-null}" "${RA_LIVE:-null}" "$FRC" "$drift_lines")"
exit "$VRC"
