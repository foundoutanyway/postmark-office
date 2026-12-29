#!/usr/bin/env bash
# deploy/uat/units.sh — UAT runs prod's own unit files, on prod's clock, as `uat`, inside uat.slice, minus what
# reaches real people or money, or the meeps (CORE-160, CORE-165).
#
#   sudo bash deploy/uat/units.sh            install, override, mask, enable (starts nothing that isn't already running,
#                                            but the crossing's snapshot socket: below)
#   sudo bash deploy/uat/units.sh --start    the same, then start the enabled set
#
# The unit files come from the office tree the frozen release was carried into (/srv/postmark-office/deploy), byte
# for byte, so a unit change rides the release like any code. What makes them UAT's is a drop-in per unit
# (`uat.conf`), never an edited copy:
#   · a service written `User=meepo` runs as `uat` (on town-rig, meepo is the meeps' Letta user). A service that
#     runs as a DynamicUser (the town seal's sandbox, a uid that owns nothing) keeps that; its isolation is the point;
#   · every service runs in uat.slice (4 cores, 16 GB: prod's size, and the meeps' protection);
#   · PATH puts /usr/bin first, so every bare `node` in prod's scripts is Node 22 (prod's), never the meeps'
#     /usr/local/bin/node (v25);
#   · a socket written for meepo belongs to uat;
#   · the stubs (/srv/uat-stubs) are writable to the units that already write /srv/postmark-office, since UAT's pushes
#     land there, not on GitHub; a sandboxed unit (the town seal and tool) gets nothing added.
# UAT keeps prod's schedule: the ferry's crossings at 00:00 and 12:00 UTC are town law (the crossing is named by its
# hour), and that clock is part of what UAT tests.

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/lib.sh"
uat_require_root
uat_refuse_prod
uat_require_marker
uat_require_user

SRC=/srv/postmark-office/deploy
[ -f "$SRC/postmark-office.service" ] || uat_die "$SRC has no unit files: carry the frozen release into /srv/postmark-office first (README § The order)."

# THE FERRY MOVES LAST (POS-1516). A box set up before POS-1516 holds the drop-in below, which keeps its ferry on the older
# single-hold chain. It is taken away only at the very end, when all the live town's crossing needs here is in place, so
# whatever stops this script before then leaves the ferry as it was. And a stop always says which chain the ferry is on.
OLD_FERRY=/etc/systemd/system/postmark-ferry.service.d/uat-single-hold.conf
OLD_FERRY_SAVED="$SRC/_archived/postmark-ferry-single-hold.conf"
TRUST=/etc/postmark-uat/stamp-trust.json   # src/stamp-trust.mjs § UAT_TRUST_PATH
ferry_on_exit() {
  [ "$?" != 0 ] || return 0
  if [ -f "$OLD_FERRY" ]; then
    echo "[uat] THE FERRY DID NOT MOVE: it still runs the older chain. This script stopped before its end: fix what it says above, if anything, then run it again." >&2
  elif [ -f /etc/systemd/system/postmark-ferry.service ]; then
    echo "[uat] THE FERRY RUNS deploy/ferry-crossing.sh, and this script stopped before its end: fix what it says above, if anything, and run it again before the next crossing (00:00 or 12:00 UTC)." >&2
  fi
}
# a signal (a dropped connection is HUP) becomes an exit, as in deploy/ferry-crossing.sh, so the line above is said then too
trap ferry_on_exit EXIT; trap "exit 143" TERM; trap "exit 130" INT; trap "exit 129" HUP

# Which units run, which are masked, which wait for a person, which are installed and left: units.lists.sh. The check
# below refuses a unit in the carried release that no list names, BEFORE the glob installs it (CORE-165, review note 4).
. "$HERE/units.lists.sh"
UNCLASSIFIED="$(uat_unclassified_units "$SRC")"
[ -z "$UNCLASSIFIED" ] || uat_die "these units in $SRC are in no list of units.lists.sh (read each, then put it in ONE list): $(echo $UNCLASSIFIED)"

uat_say "install the unit files from $SRC (the frozen release's)"
for f in "$SRC"/postmark-*.service "$SRC"/postmark-*.timer "$SRC"/postmark-*.socket; do
  install -m 0644 "$f" /etc/systemd/system/
done

uat_say "the world2 ops scripts the store's units run (/srv/world2-lab/ops), from the same tree"
for f in "$SRC"/world2-*.sh; do install -o "$UAT_USER" -g "$UAT_USER" -m 0755 "$f" /srv/world2-lab/ops/; done

uat_say "a uat.conf drop-in for every unit: user, slice, PATH"
for f in "$SRC"/postmark-*.service "$SRC"/postmark-*.socket; do
  u="$(basename "$f")"; d="/etc/systemd/system/$u.d"; install -d "$d"
  case "$u" in
    *.socket)
      if grep -q '^SocketUser=meepo' "$f"; then printf '[Socket]\nSocketUser=%s\nSocketGroup=%s\n' "$UAT_USER" "$UAT_USER" > "$d/uat.conf"; else rm -f "$d/uat.conf"; fi ;;
    *.service)
      {
        echo "[Service]"
        echo "Slice=$UAT_SLICE"
        echo "Environment=PATH=/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/sbin"
        # The store's ingest (world2-refresh-clone.sh, town-index-ingest.sh) reads UAT's stubs, never prod's live
        # repos: its first clone and the blessed tag lookup take these (CORE-165, 2026-11-28: without them UAT's
        # clearing ingested prod's live town). Every unit gets them; a unit that runs no ingest ignores them.
        echo "Environment=W2_TOWN_URL=/srv/uat-stubs/postmark.git"
        echo "Environment=W2_WORLD_URL=/srv/uat-stubs/postmark-world.git"
        # The site refresh bakes UAT's town and settled world from their stubs (CORE-165, 2026-11-28; CORE-205): the
        # world pin is resolved against WORLD_REMOTE and npm installs it from WORLD_PACKAGE, the same repo, so a
        # settlement only UAT has installs. Its code is the frozen release's, from GitHub's postmark-site.
        if [ "$u" = postmark-site-refresh.service ]; then
          echo "Environment=TOWN_REMOTE=/srv/uat-stubs/postmark.git"
          echo "Environment=WORLD_REMOTE=/srv/uat-stubs/postmark-world.git"
          echo "Environment=WORLD_PACKAGE=git+file:///srv/uat-stubs/postmark-world.git"
        fi
        # prod pushes to GitHub over the network; UAT pushes to its local stubs, which a ProtectSystem=strict
        # unit can't write unless they are named (crossing-save, 2026-11-24 00:00Z: "unable to create
        # temporary object directory"). The leading - ignores the path on a box without stubs.
        # Only the units whose own file already opens /srv/postmark-office for writing get it: those are the ones
        # that write the town clone and push it (the office, the ferry, crossing-save). A sandbox whose isolation
        # is the point (the town seal, the town tool) is left exactly as prod's file has it (CORE-165, finding 10).
        if grep -q '^ReadWritePaths=/srv/postmark-office' "$f"; then echo "ReadWritePaths=-/srv/uat-stubs"; fi
        # Under memory pressure UAT is stopped, never the meeps beside it (CORE-72, Darko 2026-11-24 08:33 EST).
        echo "OOMScoreAdjust=500"
        if grep -q '^User=meepo' "$f"; then echo "User=$UAT_USER"; echo "Group=$UAT_USER"; fi
      } > "$d/uat.conf" ;;
  esac
done
# The ferry's unit file runs deploy/ferry-crossing.sh, whose verifies run in the snapshot profile (POS-1320). UAT's ledger
# holds lines signed with UAT's own key, so that profile gets UAT's stamp trust (POS-1516; the file's header). The loop above
# made its drop-in directory.
install -m 0644 "$HERE/postmark-town-verify-snapshot-stamp-trust.conf" "/etc/systemd/system/postmark-town-verify-snapshot@.service.d/uat-stamp-trust.conf"
systemctl daemon-reload

# The last guard: no unit this kit installed may still resolve to meepo.
bad=""
for f in "$SRC"/postmark-*.service; do
  u="$(basename "$f")"; case "$u" in *@.service) continue ;; esac
  [ "$(systemctl show -p User --value "$u")" = meepo ] && bad="$bad $u"
done
[ -z "$bad" ] || uat_die "these units still run as meepo:$bad"

uat_say "mask what never runs here"
# A unit installed as a real file in /etc/systemd/system cannot be masked (systemctl refuses to replace it), so the
# installed copy goes first; its source stays in $SRC. Every mask is then CHECKED: a silent failure here left the
# payment watchers merely disabled on the first bring-up (CORE-165, 2026-11-24).
for u in "${MASK[@]}"; do
  systemctl disable --now --quiet "$u" 2>/dev/null || true
  [ -f "/etc/systemd/system/$u" ] && [ ! -L "/etc/systemd/system/$u" ] && rm -f "/etc/systemd/system/$u"
  systemctl mask --quiet "$u"
  [ "$(systemctl is-enabled "$u" 2>/dev/null)" = masked ] || uat_die "$u is not masked"
done
systemctl daemon-reload

uat_say "enable the UAT set"
systemctl enable --quiet "${ENABLE[@]}"
# Enabled is not listening, and the crossing stops at its first verify when nothing listens here, so this one socket is
# started now. A socket runs nothing until the crossing connects to it.
systemctl start postmark-town-verify-snapshot.socket
for u in "${ASK[@]}"; do uat_say "left off for a person to decide: $u"; done

if [ "${1:-}" = "--start" ]; then
  [ -f /srv/postmark-office/uat-store.json ] || uat_die "the store is not restored yet (store-restore-scrub.sh writes /srv/postmark-office/uat-store.json)."
  systemctl start "${ENABLE[@]}"
  uat_say "started. systemctl list-timers 'postmark-*' shows the clock; systemctl status uat.slice shows the cap."
fi

# What the live town's crossing needs here, each checked and none assumed. A refusal leaves the ferry as it is.
SNAP=postmark-town-verify-snapshot
[ "$(systemctl show -p User --value "$SNAP@check.service")" = "$UAT_USER" ] || uat_die "the snapshot unit does not run as $UAT_USER on this box."
case " $(systemctl show -p Environment --value "$SNAP@check.service") " in
  *" STAMP_UAT_TRUST=$TRUST "*) ;;
  *) uat_die "systemd has not read the snapshot unit's trust drop-in (uat-stamp-trust.conf)." ;;
esac
[ "$(systemctl is-active "$SNAP.socket" || true)" = active ] || uat_die "$SNAP.socket is not listening."
sudo -n -u "$UAT_USER" test -w "/run/$SNAP.sock" || uat_die "$UAT_USER can't connect to /run/$SNAP.sock."
# the trust file, read by the office's one policy, as the user the crossing runs as
WHY="$(sudo -n -u "$UAT_USER" env PATH=/usr/bin:/bin "STAMP_UAT_TRUST=$TRUST" node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { resolve } from "node:path";
  import { pathToFileURL } from "node:url";
  const at = (p) => resolve(process.argv[1], p);
  try {
    const { uatHandoff } = await import(pathToFileURL(at("src/stamp-trust.mjs")).href);
    if (!uatHandoff({ clone: at("town-clone"), base: readFileSync(at("src/town-pins/tools/stamp-pubkey.pem"), "utf8") })) throw new Error("no trust was asked for");
  } catch (e) { console.log(e.message); process.exitCode = 1; }' "${SRC%/deploy}" 2>&1)" || uat_die "UAT's stamp trust is not usable: $WHY"

if [ -f "$OLD_FERRY" ]; then
  [ -f "$OLD_FERRY_SAVED" ] || uat_die "$OLD_FERRY_SAVED is missing, so there would be no way back."
  rm -f "$OLD_FERRY"
  RUNS=""
  if systemctl daemon-reload; then RUNS="$(systemctl show -p ExecStart --value postmark-ferry.service)" || true; fi
  case "$RUNS" in
    */srv/postmark-office/deploy/ferry-crossing.sh*) ;;
    *) install -m 0644 "$OLD_FERRY_SAVED" "$OLD_FERRY"; systemctl daemon-reload || true
       uat_die "systemd did not take the ferry's move, so the older chain's drop-in is back." ;;
  esac
  uat_say "THE FERRY MOVED: from the next crossing it runs deploy/ferry-crossing.sh, not the older chain. Read that crossing: deploy/uat/README.md § Switching the ferry over, which has the way back too."
else
  uat_say "the ferry runs deploy/ferry-crossing.sh, as it did before this run."
fi
