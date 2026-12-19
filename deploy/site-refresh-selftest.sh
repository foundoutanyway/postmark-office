#!/usr/bin/env bash
# site-refresh-selftest.sh — the falsifiers for deploy/site-refresh.sh.
#
#   bash deploy/site-refresh-selftest.sh
#
# WHY A SHELL HARNESS AND NOT A test/*.test.mjs. The three things that have to be
# true about the refresh script are things only a real POSIX environment can
# demonstrate: that `flock` actually excludes a second process, that a symlink
# swap is a rename and not a gap, and that a run whose inputs have not moved
# genuinely does nothing. A node test that re-implemented any of those would be
# asserting about its own re-implementation. So this drives the REAL script.
#
# It is deliberately NOT wired into `npm test`: this box's dev machine is
# Windows, and a falsifier that skips itself is not a falsifier. It runs by hand,
# and INSTALL step 4 in site-refresh.sh's header is where it earns its keep.
#
# THE SANDBOX. Three local git repos stand in for the town, the site and the
# world; `npm` is shimmed onto PATH so no network and no astro are involved. What
# is real: git, flock, rsync, the symlink swap, the state file, the snapshot key,
# the convergence loop — every decision the script makes.
#
# THE LAW THESE ASSERT, from EPICS/POSTMARK/freshness-architecture.md:
#
#   "a 30-minute timer, phase-aligned ~:10 after the ferry crossings (the known
#    moments mail actually moves), lockfile single-flight, atomic
#    temp-build-then-symlink-swap (zero downtime; no stale-over-fresh ordering
#    race)."
#
# Each clause is one test below, and the defect each closes is named in it.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/site-refresh.sh"
SANDBOX="$(mktemp -d)"
PASS=0; FAIL=0

ok()   { PASS=$((PASS+1)); echo "  ok   $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  FAIL $1"; }
check(){ if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 — expected [$3], got [$2]"; fi; }
head_() { echo; echo "── $1"; }

cleanup() { rm -rf "$SANDBOX"; }
trap cleanup EXIT

# ── the sandbox ─────────────────────────────────────────────────────────────

mkgit() { # dir
  mkdir -p "$1"; git -C "$1" init -q -b main
  git -C "$1" config user.name t; git -C "$1" config user.email t@t
}

TOWN_SRC="$SANDBOX/remote-town"
SITE_SRC="$SANDBOX/remote-site"
WORLD_SRC="$SANDBOX/remote-world"
ROOT="$SANDBOX/srv"
WEBROOT="$SANDBOX/www/postmark-town-site"
REPORT="$SANDBOX/report.json"
mkdir -p "$SANDBOX/www" "$SANDBOX/bin"

mkgit "$TOWN_SRC"
mkdir -p "$TOWN_SRC/WHITE_PAGES"
echo "crossing 1" > "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" add -A && git -C "$TOWN_SRC" commit -qm "the town, at rest"

mkgit "$WORLD_SRC"
echo world > "$WORLD_SRC/w"; git -C "$WORLD_SRC" add -A; git -C "$WORLD_SRC" commit -qm w
git -C "$WORLD_SRC" tag settlement/S45
# THE RELEASE FLOOR, as a sha the fake site's lockfile can name. Without a world
# in the lockfile there is no floor to hold AT, and § 7 would be asserting about
# an empty string.
WORLD_FLOOR="$(git -C "$WORLD_SRC" rev-parse settlement/S45)"

mkgit "$SITE_SRC"
mkdir -p "$SITE_SRC/tools/lib" "$SITE_SRC/public/atelier/postmark" "$SITE_SRC/src/data/postmark" "$SITE_SRC/public/renditions"
# git stores no empty directories, and the real site repo has committed files in
# all three of these — so without placeholders the sandbox would test a tree the
# extractors could not write into. (It caught itself on the first run: the very
# first pass died on ENOENT writing a doorstep bundle.)
echo "placeholder" > "$SITE_SRC/public/atelier/postmark/.keep"
echo "placeholder" > "$SITE_SRC/src/data/postmark/.keep"
echo "placeholder" > "$SITE_SRC/public/renditions/.keep"
# The site's package.json ASKS for the floor, as the real one does (POS-601): the
# extract tree's pin reads this spec, so world_pin and world_spec are the floor F.
cat > "$SITE_SRC/package.json" <<EOF
{ "name": "fake-site", "version": "0.0.0", "private": true, "scripts": { "build": "true" },
  "dependencies": { "postmark-world": "github:postmark-town/postmark-world#$WORLD_FLOOR" } }
EOF
cat > "$SITE_SRC/package-lock.json" <<EOF
{ "name": "fake-site", "version": "0.0.0", "lockfileVersion": 3, "requires": true, "packages": {
  "node_modules/postmark-world": { "resolved": "git+ssh://git@github.com/postmark-town/postmark-world.git#$WORLD_FLOOR" } } }
EOF
# The site's own recipe, stubbed to the smallest thing that proves it RAN and
# proves what it was handed. extract-town writes the crossing it was given, so
# the crossing-threading assertion below is reading the real env plumbing.
cat > "$SITE_SRC/tools/extract-town.mjs" <<'EOF'
import { writeFileSync } from "node:fs";
const town = process.argv[process.argv.indexOf("--town") + 1];
writeFileSync("public/atelier/postmark/doorstep.md",
  `town=${town}\ncrossing=${process.env.POSTMARK_CROSSING ?? ""}\nstate=${process.env.DOORSTEP_STATE_DIR ?? ""}\n`);
console.log("stub extract-town ran");
EOF
cat > "$SITE_SRC/tools/fetch-town.mjs" <<'EOF'
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
writeFileSync("src/data/postmark/stats.json", JSON.stringify({ api: process.env.POSTMARK_API ?? null }));
// The site's pin writer (tools/lib/world-pin-publish.mjs), reduced to its two reads: the floor from
// THIS tree's package.json and "installed" from THIS tree's package-lock.json. In the extract tree
// both are site main's floor, which is the defect POS-601 closes. SELFTEST_NO_PIN=1 writes none.
// (POS-601's own fixture, under the selftest's temp fake site, from fixed literals.)
if (!process.env.SELFTEST_NO_PIN) {
  const sha = (x) => /#([0-9a-f]{7,40})$/i.exec(String(x ?? ""))?.[1]?.toLowerCase() ?? null;
  const spec = JSON.parse(readFileSync("package.json", "utf8")).dependencies?.["postmark-world"] ?? null;
  let resolved = null;
  try { resolved = JSON.parse(readFileSync("package-lock.json", "utf8")).packages?.["node_modules/postmark-world"]?.resolved ?? null; } catch {}
  mkdirSync("public/atelier/postmark/data", { recursive: true });
  writeFileSync("public/atelier/postmark/data/pin.json", JSON.stringify({
    what: "stub pin", world_pin: sha(spec), world_installed: sha(resolved), world_installed_from: "package-lock.json",
    world_spec: spec, channel: process.env.PUBLIC_CHANNEL ?? null, code_ref: process.env.BUILD_CODE_REF ?? null,
    built_at: "2026-01-01T00:00:00.000Z",
    notes: ["stub extract note about the installed copy in package-lock.json", "stub extract note kept: code_ref comes from the lane"],
  }, null, 1) + "\n");
}
EOF
# sync-hearths.mjs (the extract's fifth step, mirrored from sync-atlas.yml): stubbed to the smallest thing that proves it RAN. The selftest predates the step, and every
# pass died at "sync-hearths.mjs tripped" without this (POS-1034 found the harness stale on main and repaired it; this stub is the only thing it adds to the fake site).
cat > "$SITE_SRC/tools/sync-hearths.mjs" <<'EOF'
console.log("stub sync-hearths ran");
EOF
cat > "$SITE_SRC/tools/sync-renditions.mjs" <<'EOF'
import { writeFileSync } from "node:fs";
writeFileSync("public/renditions/a.html", "<p>a rendition merged after the tag</p>");
EOF
# The resolver, stubbed and DRIVEABLE. The real one asks a remote and applies the
# founder's hold; what the script downstream can be falsified about is the two
# answers it gives, so the sandbox hands them over by env. Defaults to hold, which
# is what every test above this line was written against.
cat > "$SITE_SRC/tools/resolve-world-pin.mjs" <<'EOF'
const sha = process.env.SELFTEST_PIN_SHA ?? "";
const settlement = process.env.SELFTEST_PIN_SETTLEMENT ?? "";
console.log(JSON.stringify({
  decision: process.env.SELFTEST_PIN_DECISION || "hold",
  sha,
  settlement: settlement === "" ? null : Number(settlement),
  reason: "stub",
}));
EOF
cat > "$SITE_SRC/tools/build-stamp.mjs" <<'EOF'
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
mkdirSync("dist-town", { recursive: true });
let worldSha = null; // like build-stamp.mjs: this tree's package-lock.json, never the extract tree's floor
try { worldSha = /#([0-9a-f]{7,40})$/i.exec(String(JSON.parse(readFileSync("package-lock.json", "utf8")).packages?.["node_modules/postmark-world"]?.resolved ?? ""))?.[1]?.toLowerCase() ?? null; } catch {}
writeFileSync("dist-town/build.json", JSON.stringify({
  world_sha: worldSha,
  code_ref: process.env.BUILD_CODE_REF ?? null,
  town_data_sha: process.env.BUILD_TOWN_DATA_SHA ?? null,
  town_sha: process.env.BUILD_TOWN_SHA ?? null,
  crossing: process.env.BUILD_CROSSING === "" ? null : Number(process.env.BUILD_CROSSING),
  // POS-1034: the office index version the pass sampled, as the real stamper reads it (BUILD_TOWN_INDEX_AS_OF; unset or blank is null, never a stand-in)
  town_index_as_of: (process.env.BUILD_TOWN_INDEX_AS_OF ?? "") === "" ? null : process.env.BUILD_TOWN_INDEX_AS_OF,
}, null, 1));
EOF
git -C "$SITE_SRC" add -A && git -C "$SITE_SRC" commit -qm "the site"
git -C "$SITE_SRC" tag -a release/2026-w35 -m "cut"

# `npm`, shimmed. No network, no astro — the recipe's shape is what is under
# test here, not npm's behaviour. `run build` produces the dist the publish step
# then has to carry, so the swap below is swapping real bytes.
cat > "$SANDBOX/bin/npm" <<'EOF'
#!/usr/bin/env bash
# The one npm behaviour the world-pin falsifiers turn on: WHAT ENDS UP INSTALLED,
# recorded where npm actually records it — node_modules/.package-lock.json. `ci`
# installs what package-lock.json names; `install pkg@github:...#sha` installs that
# sha AND rewrites package-lock.json, which is exactly how one tick's advance
# outlives the tick that made it. Everything else stays the no-op it was.
case "${1:-}" in
  ci)
    mkdir -p node_modules
    node -e 'const{readFileSync,writeFileSync}=require("node:fs");let r="";try{r=JSON.parse(readFileSync("package-lock.json","utf8")).packages?.["node_modules/postmark-world"]?.resolved??""}catch{};writeFileSync("node_modules/.package-lock.json",JSON.stringify({packages:{"node_modules/postmark-world":{resolved:r}}},null,1))'
    exit 0;;
  install)
    mkdir -p node_modules
    for a in "$@"; do
      case "$a" in
        postmark-world@github:*)
          node -e 'const{writeFileSync}=require("node:fs");const spec="git+ssh://git@github.com/postmark-town/postmark-world.git#"+process.argv[1];writeFileSync("node_modules/.package-lock.json",JSON.stringify({packages:{"node_modules/postmark-world":{resolved:spec}}},null,1));writeFileSync("package-lock.json",JSON.stringify({name:"fake-site",version:"0.0.0",lockfileVersion:3,requires:true,packages:{"node_modules/postmark-world":{resolved:spec}}},null,1))' "${a##*#}"
          ;;
      esac
    done
    exit 0;;
  run) if [ "${2:-}" = "build" ]; then mkdir -p dist-town; date -u +%s%N > dist-town/index.html; echo "build_crossing=${BUILD_CROSSING+set}:${BUILD_CROSSING-}" > dist-town/build-env.txt; fi; exit 0;;
esac
exit 0
EOF
chmod +x "$SANDBOX/bin/npm"
cp "$SANDBOX/bin/npm" "$SANDBOX/npm.default"   # § 11 puts the default shim back after §§ 9-10 swap it
export PATH="$SANDBOX/bin:$PATH"

# One field out of a JSON file, as text: "<null>" for null/absent, "<unreadable>" for a file that is not JSON.
jget() { node -e 'let j;try{j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))}catch{process.stdout.write("<unreadable>");process.exit(0)}const v=process.argv[2].split(".").reduce((o,k)=>o?.[k],j);process.stdout.write(v===null||v===undefined?"<null>":typeof v==="string"?v:JSON.stringify(v))' "$1" "$2"; }

run() { # extra env... -> stdout+stderr, exit code in $RC
  set +e
  OUT="$(env SITE_REFRESH_ROOT="$ROOT" SITE_WEBROOT="$WEBROOT" \
      SITE_REMOTE="$SITE_SRC" TOWN_REMOTE="$TOWN_SRC" WORLD_REMOTE="$WORLD_SRC" \
      SITE_REFRESH_REPORT="$REPORT" POSTMARK_API="http://127.0.0.1:9/api" \
      SITE_REFRESH_LIVE_LINE=0 \
      "$@" bash "$SCRIPT" 2>&1)"
  RC=$?
  set -e
}

echo "sandbox: $SANDBOX"

# ═══════════════════════════════════════════════════════════════════════════

head_ "1 · the first build publishes, and publishes through a SYMLINK"
run
check "exit 0" "$RC" "0"
if [ -L "$WEBROOT" ]; then ok "the webroot is a symlink, not a directory"; else bad "the webroot is not a symlink (got: $(ls -ld "$WEBROOT" 2>&1 | head -1))"; fi
TARGET1="$(readlink -f "$WEBROOT")"
case "$TARGET1" in "$ROOT/releases/"*) ok "it points into releases/";; *) bad "it points at $TARGET1";; esac
[ -s "$WEBROOT/index.html" ] && ok "and the built bytes are served through it" || bad "no index.html behind the link"

head_ "2 · THE ONE-RECIPE RULE: the site's own scripts ran, with what they were owed"
[ -f "$WEBROOT/../../$(basename "$TARGET1")/index.html" ] 2>/dev/null || true
DOOR="$ROOT/site/public/atelier/postmark/doorstep.md"
grep -q "town=$ROOT/town" "$DOOR" && ok "extract-town.mjs was handed the box's own town clone" || bad "extract-town.mjs did not see the town clone ($(cat "$DOOR" 2>&1 | head -2))"
# POS-1086: the doorstep state lives under $ROOT, outside the tree this script resets each pass
grep -q "^state=$ROOT/doorstep-state$" "$DOOR" && ok "extract-town.mjs was handed a doorstep state dir outside the reset tree" || bad "extract-town.mjs was not handed \$ROOT/doorstep-state ($(grep '^state=' "$DOOR" 2>&1))"
# THE HONEST NULL. The sandbox's office is a closed port, so the crossing could
# not be asked — and the whole design says that must arrive as ABSENCE, never as
# a guess. `Number("")` is 0, and crossing 0 is the town's first ferry in June:
# a build that could not ask must not claim it.
grep -q "^crossing=$" "$DOOR" && ok "an unreachable office threads through as EMPTY, never as a guessed number" || bad "crossing was not empty: $(grep '^crossing' "$DOOR")"
STAMP="$TARGET1/build.json"
grep -q '"code_ref": "release/2026-w35"' "$STAMP" && ok "the stamp names the release tag the code came from" || bad "no code_ref in $STAMP"
grep -q "\"town_sha\": \"$(git -C "$TOWN_SRC" rev-parse HEAD)\"" "$STAMP" && ok "the stamp names the TOWN commit that was read" || bad "town_sha wrong: $(cat "$STAMP")"
grep -q '"crossing": null' "$STAMP" && ok "and an unasked crossing is null in the stamp, not zero" || bad "crossing not null: $(cat "$STAMP")"
# THE BUILD IS HANDED THE SAME CROSSING: pages that key what they show to the
# crossing read BUILD_CROSSING at build time, so it must reach `npm run build` as
# well as the stamp: set, and here the honest empty (the office is a closed port).
grep -q "^build_crossing=set:$" "$TARGET1/build-env.txt" && ok "the build itself was handed BUILD_CROSSING (empty, as the stamp's null)" || bad "the build was not handed BUILD_CROSSING: $(cat "$TARGET1/build-env.txt" 2>&1)"
[ -f "$TARGET1/../../site/public/renditions/a.html" ] || [ -f "$ROOT/build/public/renditions/a.html" ] && ok "approved renditions were overlaid onto the tag build" || bad "renditions did not reach the build tree"

head_ "3 · THE NO-OP PATH: nothing moved, so nothing is done"
BEFORE="$TARGET1"
run
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "quiet: town, site main" && ok "it says out loud that it stood down" || bad "no quiet line: $OUT"
echo "$OUT" | grep -q "pass 1 —" && bad "IT BUILT ANYWAY — the snapshot key is not being honoured" || ok "no build pass was started"
check "the published release is untouched" "$(readlink -f "$WEBROOT")" "$BEFORE"
grep -q '"status": "quiet"' "$REPORT" && ok "and the status board says quiet" || bad "board: $(cat "$REPORT")"

head_ "4 · THE FLIP: the town moves, and the SAME script builds"
# A no-op path that no-ops unconditionally would pass test 3 and be useless.
echo "crossing 2" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a ferry landed"
run
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "pass 1 —" && ok "a moved town DOES start a build" || bad "the town moved and nothing happened: $OUT"
TARGET2="$(readlink -f "$WEBROOT")"
[ "$TARGET2" != "$BEFORE" ] && ok "and the webroot swung to a new release dir" || bad "the link did not move off $BEFORE"
grep -q "\"town_sha\": \"$(git -C "$TOWN_SRC" rev-parse HEAD)\"" "$TARGET2/build.json" && ok "carrying the new town commit" || bad "stale town_sha after the move"
# POS-1087: the second release hard-links what is byte-identical to the one that was serving, and copies what changed.
# build-env.txt is the same bytes in both builds; index.html differs (it carries the build's nanosecond clock).
check "the unchanged file has two links, one per release" "$(stat -c %h "$TARGET1/build-env.txt")" "2"
[ "$(stat -c %i "$TARGET1/build-env.txt")" = "$(stat -c %i "$TARGET2/build-env.txt")" ] && ok "an unchanged file is one inode in both releases (hard-linked)" || bad "build-env.txt was copied, not linked"
[ "$(stat -c %i "$TARGET1/index.html")" != "$(stat -c %i "$TARGET2/index.html")" ] && ok "a changed file is its own inode in each release" || bad "index.html is shared though its bytes changed"
cmp -s "$TARGET1/index.html" "$TARGET2/index.html" && bad "the older release's index.html was changed under it" || ok "and the older release still holds its own bytes"

head_ "5 · A NEW RELEASE TAG WAKES IT TOO — the box is the only publisher now"
# If the key were the town alone, a tag cut on a quiet town would sit unpublished
# until the town happened to change. That is the failure this clause prevents.
git -C "$SITE_SRC" tag -a release/2026-w36 -m "cut"
run
echo "$OUT" | grep -q "code release/2026-w36" && ok "a fresh release tag starts a build on an unchanged town" || bad "the new tag did not wake it: $OUT"
grep -q '"code_ref": "release/2026-w36"' "$(readlink -f "$WEBROOT")/build.json" && ok "and prod now serves the new tag" || bad "the new tag did not reach the stamp"

head_ "6 · A BLESSED SETTLEMENT WAKES IT TOO"
git -C "$WORLD_SRC" tag settlement/S46
run
echo "$OUT" | grep -q "pass 1 —" && ok "a new settlement tag starts a build" || bad "a blessing did not wake it: $OUT"

head_ "7 · A HOLD IS AN INSTALL, NOT A NO-OP — node_modules does not remember for you"
# THE DEFECT, worn by prod for eight hours on 2026-09-10. `ensure_deps` keys on
# package-lock.json's sha1; the `checkout -qf --detach` at the top of build_once
# has just restored that lockfile to the TAG's copy; node_modules survives the
# tick. So a tick resolving HOLD skipped npm ci, installed nothing, and shipped
# whatever world the last ADVANCE had left on disk — while /build.json, which
# reads the restored package-lock.json, swore it was serving the floor. The
# founder's HOLD_AT_SETTLEMENT = 63 landed at 14:37Z and prod kept publishing
# S64's world, and S64's world page, through every tick after it.
#
# Driven end to end: advance to a settlement, then hold, then ask npm's OWN
# record of what is installed — never the ask — which world is really there.
echo "a settlement's worth of world" > "$WORLD_SRC/w2"
git -C "$WORLD_SRC" add -A && git -C "$WORLD_SRC" commit -qm "S47's world"
git -C "$WORLD_SRC" tag settlement/S47
WORLD_S47="$(git -C "$WORLD_SRC" rev-parse settlement/S47)"
INSTALLED="$ROOT/build/node_modules/.package-lock.json"

run SELFTEST_PIN_DECISION=advance SELFTEST_PIN_SHA="$WORLD_S47" SELFTEST_PIN_SETTLEMENT=47
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "advancing to settlement S47" && ok "the resolver's advance is taken" || bad "no advance line: $OUT"
grep -q "$WORLD_S47" "$INSTALLED" 2>/dev/null \
  && ok "and node_modules really holds S47 afterwards" \
  || bad "S47 was never installed: $(cat "$INSTALLED" 2>&1 | head -3)"

# THE STEADY STATE (reviewer, 2026-09-11). The box's ordinary tick is the SAME
# advance decision again — no new tag, no new floor — and build-stamp.mjs reads
# the build tree's package-lock.json first. A guard that installs only when
# node_modules disagrees would skip this tick and leave the lockfile naming the
# floor over a tree serving S47: the receipt lie on the path that was honest.
echo "crossing 4" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the next ordinary tick, same decision"
run SELFTEST_PIN_DECISION=advance SELFTEST_PIN_SHA="$WORLD_S47" SELFTEST_PIN_SETTLEMENT=47
check "exit 0" "$RC" "0"
grep -q "$WORLD_S47" "$ROOT/build/package-lock.json" 2>/dev/null   && ok "THE RECEIPT HOLDS: on the second advance tick the build tree's package-lock.json still names S47, which is what /build.json reads"   || bad "THE RECEIPT LIE: the build tree's package-lock.json does not name S47 after a repeated advance"

# THE FLIP. The founder's hold lands. Nothing else about the tree changes — the
# tag is the same tag, its lockfile is the same lockfile, and npm ci will be
# skipped exactly as it is on the box.
echo "crossing 5" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the tick after the hold landed"
run SELFTEST_PIN_DECISION=hold
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "holding at the release floor" && ok "the resolver's hold is taken" || bad "no hold line: $OUT"
grep -q "$WORLD_FLOOR" "$INSTALLED" 2>/dev/null \
  && ok "THE POINT: a hold REINSTALLS the floor, so node_modules carries $(echo "$WORLD_FLOOR" | cut -c1-8)" \
  || bad "THE 2026-09-10 DEFECT: the hold changed nothing on disk — $(cat "$INSTALLED" 2>&1 | head -3)"
grep -q "$WORLD_S47" "$INSTALLED" 2>/dev/null \
  && bad "the advanced world OUTLIVED the hold — prod would still be serving S47" \
  || ok "and the advanced world is gone from disk"

head_ "7b · THE PIN SAYS WHAT BUILD INSTALLED, NOT THE FLOOR (POS-601)"
# THE DEFECT. fetch-town runs in the EXTRACT tree (site main), so its pin.json says
# world_installed = the floor even when the BUILD tree's resolver advanced and the
# page compiled against another world. /build.json (the BUILD tree's lockfile) was
# right and pin.json was not. The stubs below DISCRIMINATE: the floor F and the
# advanced world B are different shas, the stub extract pin really says installed=F,
# the stub stamp really says world_sha=B, and only the publish step can make the
# published pin agree with the stamp while keeping the floor fields.
PIN="$WEBROOT/data/pin.json"
EXT="$ROOT/site/public/atelier/postmark/data/pin.json"
[ "$WORLD_FLOOR" != "$WORLD_S47" ] && ok "the instrument can tell them apart: floor F and advanced B are different shas" || bad "F and B are the same sha, so nothing below discriminates"

echo "crossing 6" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the pin tick, advance"
run SELFTEST_PIN_DECISION=advance SELFTEST_PIN_SHA="$WORLD_S47" SELFTEST_PIN_SETTLEMENT=47
check "exit 0" "$RC" "0"
check "the EXTRACT tree's own pin still says installed = the floor (the defect's source, reproduced by the stub)" "$(jget "$EXT" world_installed)" "$WORLD_FLOOR"
check "the stamp says the BUILD compiled B" "$(jget "$WEBROOT/build.json" world_sha)" "$WORLD_S47"
check "PUBLISHED world_pin is the floor F" "$(jget "$PIN" world_pin)" "$WORLD_FLOOR"
check "PUBLISHED world_installed is what BUILD installed, B" "$(jget "$PIN" world_installed)" "$WORLD_S47"
check "and it equals build.json's world_sha" "$(jget "$PIN" world_installed)" "$(jget "$WEBROOT/build.json" world_sha)"
check "the floor spec is preserved" "$(jget "$PIN" world_spec)" "github:postmark-town/postmark-world#$WORLD_FLOOR"
check "the lane is preserved" "$(jget "$PIN" channel)" "release"
check "and so is code_ref, which is the stamp's" "$(jget "$PIN" code_ref)" "$(jget "$WEBROOT/build.json" code_ref)"
check "the extract's built_at is kept" "$(jget "$PIN" built_at)" "2026-01-01T00:00:00.000Z"
jget "$PIN" notes | grep -q "stub extract note about the installed copy" && bad "a note about the extract tree's installed reading survived: it would describe the floor as installed" || ok "the extract's note about ITS installed copy is gone"
jget "$PIN" notes | grep -q "stub extract note kept" && ok "a note that is not about installed is kept" || bad "an unrelated note was dropped: $(jget "$PIN" notes)"
jget "$PIN" notes | grep -q "the build installed" && ok "and the pin says the floor and the installed world differ" || bad "no note that they differ: $(jget "$PIN" notes)"
jget "$PIN" notes | grep -q "BUILD tree's package-lock.json" && ok "and where world_installed came from" || bad "no provenance note: $(jget "$PIN" notes)"

# THE STEADY STATE: the same advance decision again (the box's ordinary tick). The
# re-lock keeps the BUILD lockfile naming B, so the pin must keep saying B.
echo "crossing 7" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the pin tick, the same advance"
run SELFTEST_PIN_DECISION=advance SELFTEST_PIN_SHA="$WORLD_S47" SELFTEST_PIN_SETTLEMENT=47
check "exit 0" "$RC" "0"
check "repeated advance to the same B: world_installed is still B" "$(jget "$PIN" world_installed)" "$WORLD_S47"
check "and world_pin is still the floor" "$(jget "$PIN" world_pin)" "$WORLD_FLOOR"

# HOLD: the installed world IS the floor, and the pin says so without claiming a difference.
echo "crossing 8" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the pin tick, hold"
run SELFTEST_PIN_DECISION=hold
check "exit 0" "$RC" "0"
check "hold: world_installed is the floor F" "$(jget "$PIN" world_installed)" "$WORLD_FLOOR"
check "hold: and equals build.json's world_sha" "$(jget "$PIN" world_installed)" "$(jget "$WEBROOT/build.json" world_sha)"
check "hold: world_pin is F too" "$(jget "$PIN" world_pin)" "$WORLD_FLOOR"
jget "$PIN" notes | grep -q "the build installed" && bad "a hold that installed the floor still claims a difference: $(jget "$PIN" notes)" || ok "and says nothing about a difference"

head_ "8 · SINGLE-FLIGHT: a second trigger mid-build STANDS DOWN, it does not queue"
# The defect: two 30-minute timers stacking behind one slow build is how a box
# eats itself, and a queued build starts against inputs the running one already
# passed. Held here with a real flock from a second process, exactly as a second
# systemd trigger would arrive.
echo "crossing 3" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "more mail"
( flock -x 9; sleep 6 ) 9>"$ROOT/refresh.lock" &
HOLDER=$!
sleep 1
run
check "exit 0 — a stood-down tick is not a failure" "$RC" "0"
echo "$OUT" | grep -q "a build is already running" && ok "it stood down and said so" || bad "it did NOT stand down: $OUT"
echo "$OUT" | grep -q "pass 1 —" && bad "IT BUILT ANYWAY — the lock excludes nothing" || ok "and started no competing build"
wait $HOLDER

head_ "9 · CONVERGENCE: a town that moves DURING a build is built again"
# The defect: publishing a snapshot that was already stale when it landed and
# then sleeping thirty minutes is the same failure this file exists to end, only
# faster. The seam is a slow `npm run build` that commits to the town mid-flight.
cat > "$SANDBOX/bin/npm" <<EOF
#!/usr/bin/env bash
case "\${1:-}" in
  ci|install) mkdir -p node_modules; exit 0;;
  run) if [ "\${2:-}" = "build" ]; then
         mkdir -p dist-town; date -u +%s%N > dist-town/index.html
         if [ ! -f "$SANDBOX/raced" ]; then
           touch "$SANDBOX/raced"
           echo "a letter arrived mid-build" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
           git -C "$TOWN_SRC" commit -qam "mid-build ferry"
         fi
       fi; exit 0;;
esac
exit 0
EOF
chmod +x "$SANDBOX/bin/npm"
run
FINAL_TOWN="$(git -C "$TOWN_SRC" rev-parse HEAD)"
echo "$OUT" | grep -q "the town moved during the build" && ok "it noticed the town move under it" || bad "no convergence line: $OUT"
echo "$OUT" | grep -q "pass 2 —" && ok "and ran a second pass" || bad "it did not build again"
grep -q "\"town_sha\": \"$FINAL_TOWN\"" "$(readlink -f "$WEBROOT")/build.json" \
  && ok "THE POINT: it ends at the NEWER town, not the one it started on" \
  || bad "converged on the wrong state: $(cat "$(readlink -f "$WEBROOT")/build.json")"

head_ "10 · A FAILED BUILD PUBLISHES NOTHING — the last good release keeps serving"
STANDING="$(readlink -f "$WEBROOT")"
[ -f "$STANDING/data/pin.json" ] && ok "a standing pin.json exists to compare against" || bad "no standing pin.json at $STANDING/data/pin.json, so the byte check below could pass vacuously"
PIN_STANDING_SUM="$(sha256sum < "$STANDING/data/pin.json" 2>/dev/null)"
echo "crossing 4" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "yet more"
cat > "$SANDBOX/bin/npm" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  ci|install) mkdir -p node_modules; exit 0;;
  run) exit 1;;
esac
exit 0
EOF
chmod +x "$SANDBOX/bin/npm"
run
check "exit 1, loudly" "$RC" "1"
check "the webroot still points at the last good build" "$(readlink -f "$WEBROOT")" "$STANDING"
[ -f "$STANDING/data/pin.json" ] && check "and the standing pin.json is byte-for-byte what it was" "$(sha256sum < "$STANDING/data/pin.json")" "$PIN_STANDING_SUM" || bad "the standing pin.json is gone after the failed build"
[ -s "$WEBROOT/index.html" ] && ok "which is still serving bytes" || bad "the floor stopped serving"
grep -q '"status": "failed"' "$REPORT" && ok "and the board says failed" || bad "board: $(cat "$REPORT")"
# and the state file was NOT advanced, so the next tick retries rather than
# believing it already built this town
grep -q "\"town_sha\": \"$FINAL_TOWN\"" "$ROOT/state.json" && ok "the state still names the last SUCCESSFUL build, so the next tick retries" || bad "state advanced past a failed build"

head_ "11 · AN UNKNOWN INSTALLED SOURCE NEVER CLAIMS THE FLOOR, AND A PIN FAILURE PUBLISHES NOTHING (POS-601)"
cp "$SANDBOX/npm.default" "$SANDBOX/bin/npm"
LOCK_WITH_FLOOR="$(cat "$SITE_SRC/package-lock.json")"
# A release whose lockfile holds no postmark-world entry, then main names the floor again: the
# EXTRACT tree still has F (so a floor fallback would be tempting), the BUILD tree cannot say.
printf '%s\n' '{ "name": "fake-site", "version": "0.0.0", "lockfileVersion": 3, "requires": true, "packages": {} }' > "$SITE_SRC/package-lock.json"
git -C "$SITE_SRC" commit -qam "a release whose lockfile names no world"
git -C "$SITE_SRC" tag -a release/2026-w37 -m "cut"
printf '%s\n' "$LOCK_WITH_FLOOR" > "$SITE_SRC/package-lock.json"
git -C "$SITE_SRC" commit -qam "main names the floor again"
run
check "exit 0 (the build is not stopped by a lockfile that cannot say)" "$RC" "0"
check "the extract's pin still says installed = F (the tempting wrong answer)" "$(jget "$EXT" world_installed)" "$WORLD_FLOOR"
check "PUBLISHED world_installed is null, not the floor" "$(jget "$PIN" world_installed)" "<null>"
[ "$(jget "$PIN" world_installed)" != "$WORLD_FLOOR" ] && ok "and in particular it is not F" || bad "THE FLOOR WAS CLAIMED AS INSTALLED"
check "world_pin is still the floor" "$(jget "$PIN" world_pin)" "$WORLD_FLOOR"
jget "$PIN" notes | grep -q "holds no postmark-world entry" && jget "$PIN" notes | grep -q "NOT substituted" && ok "and the pin says why, and that the floor was not substituted" || bad "no honest note: $(jget "$PIN" notes)"
check "build.json agrees that nothing is known" "$(jget "$WEBROOT/build.json" world_sha)" "<null>"

printf '%s\n' '{ this is not json' > "$SITE_SRC/package-lock.json"
git -C "$SITE_SRC" commit -qam "a release whose lockfile is unreadable"
git -C "$SITE_SRC" tag -a release/2026-w38 -m "cut"
printf '%s\n' "$LOCK_WITH_FLOOR" > "$SITE_SRC/package-lock.json"
git -C "$SITE_SRC" commit -qam "main names the floor again, again"
run
check "exit 0" "$RC" "0"
check "an UNREADABLE build lockfile: world_installed is null" "$(jget "$PIN" world_installed)" "<null>"
jget "$PIN" notes | grep -q "could not be read" && ok "and the pin says the lockfile could not be read" || bad "no unreadable note: $(jget "$PIN" notes)"

# A PIN THAT CANNOT NAME ITS FLOOR DOES NOT SHIP: the extract wrote none, the publish stops, the standing release serves on.
STANDING="$(readlink -f "$WEBROOT")"
[ -f "$PIN" ] && ok "a published pin.json exists before the failing tick" || bad "no published pin.json before the failing tick, so the byte check below could pass vacuously"
PIN_SUM_BEFORE="$(sha256sum < "$PIN" 2>/dev/null)"
echo "crossing 9" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a tick whose extract writes no pin"
run SELFTEST_NO_PIN=1
check "no pin from the extract: exit 1, loudly" "$RC" "1"
echo "$OUT" | grep -q "the world pin could not be written" && ok "and it says why" || bad "no pin failure line: $OUT"
check "the webroot still points at the standing release" "$(readlink -f "$WEBROOT")" "$STANDING"
[ -f "$PIN" ] && check "whose pin.json is byte-for-byte what it was" "$(sha256sum < "$PIN")" "$PIN_SUM_BEFORE" || bad "the published pin.json is gone after the failing tick"

# THE HELPER MISSING: a copy of the script with no site-refresh-pin.mjs beside it
# dies by NAME at the preflight, before any build, and publishes nothing.
mkdir -p "$SANDBOX/lonely"
cp "$SCRIPT" "$SANDBOX/lonely/site-refresh.sh"
SCRIPT_KEEP="$SCRIPT"; SCRIPT="$SANDBOX/lonely/site-refresh.sh"
STANDING="$(readlink -f "$WEBROOT")"
echo "crossing 10" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a tick on a box missing the helper"
run
SCRIPT="$SCRIPT_KEEP"
check "the helper missing: exit 1" "$RC" "1"
echo "$OUT" | grep -q "the pin helper is missing" && ok "and it names the helper, not the extract" || bad "no helper-missing line: $OUT"
echo "$OUT" | grep -q "pass 1 —" && bad "it started a build before saying the helper is missing" || ok "before any build was started"
check "the webroot still points at the standing release" "$(readlink -f "$WEBROOT")" "$STANDING"

# ══════════════════════════════════════════════════════════════════
# POS-1034 · THE OFFICE INDEX IS AN INPUT OF THE KEY, AND ITS VERSION REACHES THE STAMP
#
# The site builds its resident lists from the office's API, which reads the office's town index; the index can catch up while the town, site main, the tag and the
# world stand still (Meddy, 2026-11-13). THE MOCK OFFICE below is the box door's two answers the script asks for: `/` (the crossing) and `/residents?limit=1`, whose
# `x-postmark-town-index-as-of` header is whatever $SANDBOX/index-as-of holds (absent when the file is empty; a 503 while $SANDBOX/index-503 exists, the blip).

cat > "$SANDBOX/mock-office.mjs" <<'EOF'
import { createServer } from "node:http";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
const read = (f) => { try { return readFileSync(`${dir}/${f}`, "utf8").trim(); } catch { return ""; } };
createServer((req, res) => {
  if (req.url === "/" || req.url === "") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ crossing: { number: 244 } })); }
  if (req.url.startsWith("/residents")) {
    if (existsSync(`${dir}/index-503`)) { res.writeHead(503); return res.end("{}"); }
    const v = read("index-as-of");
    res.writeHead(200, { "content-type": "application/json", ...(v ? { "x-postmark-town-index-as-of": v } : {}) });
    return res.end("[]");
  }
  // POS-1522: the box door's baked-store read. A 404 while $SANDBOX/store-as-of is empty or absent (an office that has no such read), a 503 while store-503 exists.
  if (req.url.startsWith("/box/baked-store-as-of")) {
    if (existsSync(`${dir}/store-503`)) { res.writeHead(503); return res.end("{}"); }
    const v = read("store-as-of");
    if (!v) { res.writeHead(404); return res.end("{}"); }
    res.writeHead(200, { "content-type": "application/json", "x-postmark-baked-store-as-of": v });
    return res.end("{}");
  }
  res.writeHead(404); res.end();
}).listen(0, "127.0.0.1", function () { writeFileSync(`${dir}/mock-port`, String(this.address().port)); });
EOF
node "$SANDBOX/mock-office.mjs" "$SANDBOX" &
MOCK_PID=$!
trap 'kill "$MOCK_PID" 2>/dev/null; cleanup' EXIT
for _ in $(seq 1 50); do [ -s "$SANDBOX/mock-port" ] && break; sleep 0.1; done
OFFICE="http://127.0.0.1:$(cat "$SANDBOX/mock-port")"
setindex() { printf '%s' "$1" > "$SANDBOX/index-as-of"; }
stampv() { jget "$WEBROOT/build.json" town_index_as_of; }

head_ "12 · THE INDEX CATCHES UP ALONE: an index-only advance builds, and an unchanged one stays quiet (POS-1034)"
grep -q ' index:' "$ROOT/state.json" && bad "the state already carries an index token before any index was ever read" || ok "an office that never answered the index left the old key byte for byte (no index token in the last key)"
setindex "idxA0000000000000000000000000000000000000"
run POSTMARK_API="$OFFICE"
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "pass 1 —" && ok "the first read of an index version starts a build (it is an input now)" || bad "no build on the first index read: $OUT"
check "THE VERSION REACHED THE STAMP through the real invocation" "$(stampv)" "idxA0000000000000000000000000000000000000"
check "and the state names the version this pass surveyed" "$(jget "$ROOT/state.json" index_as_of)" "idxA0000000000000000000000000000000000000"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "quiet: town, site main" && ok "the same version again: quiet" || bad "no quiet line: $OUT"
echo "$OUT" | grep -q "pass 1 —" && bad "IT REBUILT with every input unchanged" || ok "no build pass started"
BEFORE_IDX="$(readlink -f "$WEBROOT")"
# ONLY THE INDEX MOVES. Every git input is held fixed (nothing is committed to the town, the site, the tag or the world between these two runs).
TOWN_FIXED="$(git -C "$TOWN_SRC" rev-parse HEAD)"; SITE_FIXED="$(git -C "$SITE_SRC" rev-parse HEAD)"; TAGS_FIXED="$(git -C "$SITE_SRC" tag -l 'release/*' | sort | tail -1)"
setindex "idxB0000000000000000000000000000000000000"
run POSTMARK_API="$OFFICE"
check "exit 0" "$RC" "0"
check "the git inputs really were held fixed (town)" "$(git -C "$TOWN_SRC" rev-parse HEAD)" "$TOWN_FIXED"
check "…(site)" "$(git -C "$SITE_SRC" rev-parse HEAD)" "$SITE_FIXED"
echo "$OUT" | grep -q "pass 1 —" && ok "THE POINT: an index that caught up, on a town that did not move, starts a build" || bad "the index advanced alone and nothing was built: $OUT"
[ "$(readlink -f "$WEBROOT")" != "$BEFORE_IDX" ] && ok "and the webroot swung to a new release dir" || bad "the link did not move"
check "carrying the NEW version on the stamp" "$(stampv)" "idxB0000000000000000000000000000000000000"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && bad "it built again with the new version already built" || ok "and the next tick, same version, is quiet"

head_ "13 · THE OLD KEY FAILS THE INDEX-ONLY CASE (the falsifier: the same script with the index token cut out of the key)"
mkdir -p "$SANDBOX/oldkey"
sed 's/\${INDEX_KEYED:+ index:\$INDEX_KEYED}//' "$SCRIPT" > "$SANDBOX/oldkey/site-refresh.sh"
cp "$HERE/site-refresh-pin.mjs" "$SANDBOX/oldkey/site-refresh-pin.mjs"
cmp -s "$SCRIPT" "$SANDBOX/oldkey/site-refresh.sh" && bad "the old-key copy is identical to the script: the cut did not land" || ok "the old-key copy differs from the script by the index token alone"
SCRIPT_KEEP="$SCRIPT"; SCRIPT="$SANDBOX/oldkey/site-refresh.sh"
run POSTMARK_API="$OFFICE"          # the old key differs from the last (indexed) one once: it rebuilds to its own key
setindex "idxC0000000000000000000000000000000000000"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "quiet: town, site main" && ok "the OLD key says nothing moved though the office index advanced (the defect, reproduced)" || bad "the old key did not stay quiet: $OUT"
echo "$OUT" | grep -q "pass 1 —" && bad "the old key built, so this is not the defect" || ok "and starts no build"
SCRIPT="$SCRIPT_KEEP"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "the same state, the real script: it builds" || bad "the real script stayed quiet on the index-only advance: $OUT"
check "stamped with the version the old key ignored" "$(stampv)" "idxC0000000000000000000000000000000000000"

head_ "14 · UNKNOWN STAYS HONESTLY UNKNOWN: a blip is not a moved input, and it is never stamped as a version"
touch "$SANDBOX/index-503"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "quiet: town, site main" && ok "the local API answering 503 for one tick: quiet (a blip builds nothing)" || bad "the blip was treated as a moved input: $OUT"
echo "$OUT" | grep -q "pass 1 —" && bad "a blip started a build" || ok "no build pass"
# a blip while ANOTHER input moves: the build runs, and the stamp says unknown, not the version the key carries
echo "crossing 11" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a ferry landed during the blip"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "another input moved during the blip: it builds as it always did" || bad "no build on a moved town: $OUT"
check "and the stamp says unknown: never the version it could not read" "$(stampv)" "<null>"
rm -f "$SANDBOX/index-503"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && bad "the version came back unchanged and it rebuilt (two builds for one blip)" || ok "the blip over, the same version: quiet, not a second rebuild"
setindex ""
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && bad "an office that stops stating the version caused a build" || ok "no header at all: the old behaviour, quiet when nothing else moved"
setindex "idxC0000000000000000000000000000000000000"

head_ "15 · CONVERGENCE: an index that advances DURING a build is built again, inside the same pass budget"
cat > "$SANDBOX/bin/npm" <<EOF
#!/usr/bin/env bash
case "\${1:-}" in
  ci|install) mkdir -p node_modules; exit 0;;
  run) if [ "\${2:-}" = "build" ]; then
         mkdir -p dist-town; date -u +%s%N > dist-town/index.html
         if [ -f "$SANDBOX/advance-index" ]; then
           printf '%s' "\$(cat "$SANDBOX/advance-index")" > "$SANDBOX/index-as-of"
           rm -f "$SANDBOX/advance-index"
         fi
       fi; exit 0;;
esac
exit 0
EOF
chmod +x "$SANDBOX/bin/npm"
echo "crossing 12" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a ferry landed, and the index catches up mid-build"
printf '%s' "idxD0000000000000000000000000000000000000" > "$SANDBOX/advance-index"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "moved during the build: index" && ok "an index advance mid-build is one more moved input, and it is named (POS-1522)" || bad "no convergence line: $OUT"
echo "$OUT" | grep -q "the town moved during the build" && bad "the loop said the TOWN moved when only the index did" || ok "and nothing says the town moved when it did not"
echo "$OUT" | grep -q "pass 2 —" && ok "and the loop ran a second pass" || bad "no second pass: $OUT"
check "THE POINT: the published stamp names the version the SECOND pass surveyed" "$(stampv)" "idxD0000000000000000000000000000000000000"
# THE BUDGET IS UNCHANGED: with one pass allowed, the same advance is left to the next tick, and says so
echo "crossing 13" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "another ferry, one pass allowed"
printf '%s' "idxE0000000000000000000000000000000000000" > "$SANDBOX/advance-index"
run POSTMARK_API="$OFFICE" SITE_REFRESH_MAX_PASSES=1
echo "$OUT" | grep -q "pass 2 —" && bad "a second pass started past the budget of one" || ok "SITE_REFRESH_MAX_PASSES=1: no second pass"
echo "$OUT" | grep -q "pass budget is spent" && ok "and it says the budget is spent" || bad "no budget line: $OUT"
check "that pass's stamp is the version it surveyed, not the newer one the build raced past" "$(stampv)" "idxD0000000000000000000000000000000000000"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "and the next tick takes the remainder (the advance that was left over)" || bad "the leftover advance was lost: $OUT"
check "stamped with the newer version" "$(stampv)" "idxE0000000000000000000000000000000000000"

# ══════════════════════════════════════════════════════════════════
# POS-1522 · THE INDEX IS BROUGHT LEVEL BEFORE THE KEY IS MADE, BEHIND SITE_REFRESH_LEVEL_INDEX
#
# The index keeps its own clock, so a survey often finds the town a commit ahead of it: that pass bakes new town files beside the office's old rows, and when the index
# catches up the key moves again and the same commit is built twice (§ 17 reproduces it with the switch off). Switched on, the survey runs the town-index ingest itself
# first, bounded. THE STAND-IN INGEST below is what the real one is to this script: a file it runs, which leaves the office's index at the town's head. It counts its
# runs in $SANDBOX/ingest-calls, refuses while $SANDBOX/ingest-fails exists, hangs while $SANDBOX/ingest-hangs exists, and prints a line that must never reach the log.

cat > "$SANDBOX/stub-ingest.sh" <<EOF
#!/usr/bin/env bash
echo ran >> "$SANDBOX/ingest-calls"
echo "THE-INGEST-SAID-THIS"; echo "THE-INGEST-SAID-THIS" >&2
[ ! -f "$SANDBOX/ingest-fails" ] || exit 1
[ ! -f "$SANDBOX/ingest-hangs" ] || exec sleep 60
git -C "$TOWN_SRC" rev-parse HEAD | tr -d '\n' > "$SANDBOX/index-as-of"
EOF
ingests() { if [ -f "$SANDBOX/ingest-calls" ]; then wc -l < "$SANDBOX/ingest-calls" | tr -d ' '; else echo 0; fi; }
townhead() { git -C "$TOWN_SRC" rev-parse HEAD; }
# The key as the script made it before POS-1522, from the sandbox's own inputs: five terms, the last the index version named.
oldkey() { # index-version
  local tag; tag="$(git -C "$SITE_SRC" tag -l 'release/*' --sort=-creatordate | head -1)"
  printf 'town:%s site:%s tag:%s@%s world:%s index:%s' "$(townhead)" "$(git -C "$SITE_SRC" rev-parse main)" "$tag" \
    "$(git -C "$SITE_SRC" rev-parse "refs/tags/$tag^{commit}")" "$(git ls-remote "$WORLD_SRC" 'refs/tags/settlement/*' | sha1sum | cut -d' ' -f1)" "$1"
}
LEVEL=(SITE_REFRESH_LEVEL_INDEX=1 SITE_REFRESH_INDEX_INGEST="$SANDBOX/stub-ingest.sh")
STALE="idxE0000000000000000000000000000000000000"

head_ "16 · SWITCH OFF: the index behind the town, no ingest is run, and the key is the old key byte for byte"
echo "crossing 14" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the town moves and the index has not caught up"
run POSTMARK_API="$OFFICE" SITE_REFRESH_INDEX_INGEST="$SANDBOX/stub-ingest.sh"
check "exit 0" "$RC" "0"
check "the ingest was not run (the switch is unset)" "$(ingests)" "0"
check "THE KEY IS THE OLD KEY, byte for byte: the town's new sha beside the index's old version" "$(jget "$ROOT/state.json" key)" "$(oldkey "$STALE")"
echo "$OUT" | grep -q "\[site-refresh\] index:" && bad "the survey said something about levelling with the switch off: $OUT" || ok "and the survey says nothing new"
run POSTMARK_API="$OFFICE" SITE_REFRESH_LEVEL_INDEX=0 SITE_REFRESH_INDEX_INGEST="$SANDBOX/stub-ingest.sh"
check "SITE_REFRESH_LEVEL_INDEX=0 is off too: no ingest" "$(ingests)" "0"

head_ "17 · SWITCH ON, INDEX BEHIND: the ingest runs once, the key's index term is the town's sha, and one commit is one pass"
# THE DEFECT FIRST, with the switch off: one commit, two builds (the pass that surveyed ahead of the index, then the one the catch-up starts).
echo "crossing 15" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "one commit, switch off"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "switch off: the commit is built against the index's old version" || bad "no build: $OUT"
setindex "$(townhead)"                      # the index's own timer catches up, and nothing else moves
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "switch off: the SAME commit is built a second time when the index catches up (the defect, reproduced)" || bad "the catch-up did not rebuild, so this is not the defect: $OUT"
# THE POINT, with the switch on: the same shape, one build.
echo "crossing 16" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "one commit, switch on"
run POSTMARK_API="$OFFICE" "${LEVEL[@]}"
check "exit 0" "$RC" "0"
check "the ingest ran ONCE (the survey after the pass found the index level and ran none)" "$(ingests)" "1"
echo "$OUT" | grep -q "index: brought level with the town" && ok "one line says the index was brought level" || bad "no levelling line: $OUT"
echo "$OUT" | grep -q "pass 1 —" && ok "the commit is built" || bad "no build: $OUT"
echo "$OUT" | grep -q "pass 2 —" && bad "a second pass ran for one commit" || ok "in one pass"
echo "$OUT" | grep -q "converged: nothing moved during the build" && ok "and the run converged" || bad "no convergence line: $OUT"
check "THE KEY'S INDEX TERM IS THE TOWN'S SHA" "$(jget "$ROOT/state.json" key)" "$(oldkey "$(townhead)")"
check "and the stamp names the version the pass read after the ingest" "$(stampv)" "$(townhead)"
echo "$OUT" | grep -q "THE-INGEST-SAID-THIS" && bad "the ingest's own output reached the refresh's log: $OUT" || ok "the ingest's own output never reaches the log"
run POSTMARK_API="$OFFICE" "${LEVEL[@]}"
echo "$OUT" | grep -q "pass 1 —" && bad "the next tick rebuilt the same commit" || ok "and the next tick is quiet: one commit, one pass"

head_ "18 · SWITCH ON AND THE INGEST FAILS, RUNS PAST ITS BOUND, OR IS MISSING: the old key, a line saying so, and the run goes on"
rm -f "$SANDBOX/ingest-calls"; STALE="$(townhead)"
echo "crossing 17" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the ingest refuses"
touch "$SANDBOX/ingest-fails"
run POSTMARK_API="$OFFICE" "${LEVEL[@]}"
check "a failed ingest: exit 0" "$RC" "0"
echo "$OUT" | grep -q "not brought level: the ingest exited 1" && ok "and it says the ingest failed, with its exit code" || bad "no failure line: $OUT"
echo "$OUT" | grep -q "pass 1 —" && ok "the pass runs as it always did" || bad "no build: $OUT"
check "on the OLD key: the town's new sha beside the index's old version" "$(jget "$ROOT/state.json" key)" "$(oldkey "$STALE")"
echo "$OUT" | grep -q "THE-INGEST-SAID-THIS" && bad "a failed ingest's output reached the log: $OUT" || ok "a failed ingest's output stays out of the log too"
rm -f "$SANDBOX/ingest-fails"; touch "$SANDBOX/ingest-hangs"
echo "crossing 18" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "the ingest hangs"
run POSTMARK_API="$OFFICE" "${LEVEL[@]}" SITE_REFRESH_LEVEL_INDEX_SECS=1
check "an ingest stopped at its bound: exit 0" "$RC" "0"
echo "$OUT" | grep -Eq "not brought level: the ingest exited (124|137)" && ok "and it says the ingest was stopped at the bound" || bad "no bound line: $OUT"
check "on the old key" "$(jget "$ROOT/state.json" key)" "$(oldkey "$STALE")"
rm -f "$SANDBOX/ingest-hangs"
# NEAR THE END OF THE RUN'S TIME BUDGET no ingest is started: the survey after the last pass is all that stands before the unit's kill.
# A budget of one minute is less than the bound (120 s) and the ten seconds to stop it, so every survey of this run declines.
rm -f "$SANDBOX/ingest-calls"
echo "crossing 18b" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a run with no time left for an ingest"
run POSTMARK_API="$OFFICE" "${LEVEL[@]}" SITE_REFRESH_MAX_MINUTES=1
check "no time for the ingest: exit 0" "$RC" "0"
check "and no ingest was started" "$(ingests)" "0"
echo "$OUT" | grep -q "budget are left, less than the ingest's bound" && ok "and it says why" || bad "no time-budget line: $OUT"
echo "$OUT" | grep -q "pass 1 —" && ok "the pass still runs" || bad "no build: $OUT"
check "on the old key" "$(jget "$ROOT/state.json" key)" "$(oldkey "$STALE")"
echo "crossing 19" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "no ingest on this box"
run POSTMARK_API="$OFFICE" SITE_REFRESH_LEVEL_INDEX=1 SITE_REFRESH_INDEX_INGEST="$SANDBOX/no-such-ingest.sh"
check "no ingest at that path: exit 0" "$RC" "0"
echo "$OUT" | grep -q "not brought level: no ingest at" && ok "and it names the missing ingest" || bad "no missing-ingest line: $OUT"
check "on the old key" "$(jget "$ROOT/state.json" key)" "$(oldkey "$STALE")"

head_ "19 · SWITCH ON, INDEX ALREADY LEVEL: no ingest is run"
rm -f "$SANDBOX/ingest-calls"
setindex "$(townhead)"
run POSTMARK_API="$OFFICE" "${LEVEL[@]}"       # the index term moved (it caught up), so this builds; what matters is that nothing was ingested
run POSTMARK_API="$OFFICE" "${LEVEL[@]}"
check "two ticks with the index level: the ingest was never run" "$(ingests)" "0"
echo "$OUT" | grep -q "quiet: town, site main" && ok "and the second is quiet" || bad "no quiet line: $OUT"

# ══════════════════════════════════════════════════════════════════
# POS-1522 · THE OFFICE'S STORE IS A SIXTH INPUT OF THE KEY, AND AN OPTIONAL ONE
#
# Much of what the site bakes is read from the office's own record and is in no git repo. The office states one token for those rows on its box door
# (src/baked-store-as-of.mjs), and the survey carries it by the index's own rule. The mock office answers GET /box/baked-store-as-of with whatever
# $SANDBOX/store-as-of holds: a 404 while it is empty or absent (an office that has no such read, which is every section above this line), a 503 while
# $SANDBOX/store-503 exists (the blip).
setstore() { printf '%s' "$1" > "$SANDBOX/store-as-of"; }
storekey() { oldkey "$2" | sed "s/ index:/ store:$1 index:/"; }   # store-token index-version: the key with the token in it, before the index term
STORE_A="aaaa000000000000000000000000000000000000"; STORE_B="bbbb000000000000000000000000000000000000"; STORE_C="cccc000000000000000000000000000000000000"
LEVELLED="$(townhead)"

head_ "20 · AN OFFICE WITHOUT THE READ: the key is the old key, byte for byte"
grep -q ' store:' "$ROOT/state.json" && bad "the state carries a store token though the office never stated one" || ok "nineteen sections against an office with no such read left no store token in the key"
check "the last key is the old key, to the byte" "$(jget "$ROOT/state.json" key)" "$(oldkey "$LEVELLED")"

head_ "21 · THE STORE MOVES ALONE: a change that lives only in the store builds, and an unchanged one stays quiet"
setstore "$STORE_A"
run POSTMARK_API="$OFFICE"
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "pass 1 —" && ok "the first token an office states starts one build (it is an input now)" || bad "no build on the first token: $OUT"
check "THE KEY CARRIES THE TOKEN, after the world tags and before the index term" "$(jget "$ROOT/state.json" key)" "$(storekey "$STORE_A" "$LEVELLED")"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "quiet: town, site main" && ok "the same token again: quiet" || bad "no quiet line: $OUT"
echo "$OUT" | grep -q "where the last build left them; so is the office's baked store$" && ok "and the quiet line names the store, read and unmoved" || bad "the quiet line does not name the store: $OUT"
BEFORE_STORE="$(readlink -f "$WEBROOT")"
TOWN_FIXED="$(townhead)"; SITE_FIXED="$(git -C "$SITE_SRC" rev-parse HEAD)"
setstore "$STORE_B"                          # ONLY THE STORE MOVES: nothing is committed anywhere, and the index stands
run POSTMARK_API="$OFFICE"
check "the git inputs really were held fixed (town)" "$(townhead)" "$TOWN_FIXED"
check "…(site)" "$(git -C "$SITE_SRC" rev-parse HEAD)" "$SITE_FIXED"
echo "$OUT" | grep -q "pass 1 —" && ok "THE POINT: a store that moved, on a town that did not, starts a build" || bad "the store moved alone and nothing was built: $OUT"
echo "$OUT" | grep -q "moved since the last build: store$" && ok "and the survey names what moved: the store, alone" || bad "no line naming the moved input: $OUT"
echo "$OUT" | grep -q "$STORE_B" && bad "the store's token was printed in the log: $OUT" || ok "by name only: the token is not in the log"
[ "$(readlink -f "$WEBROOT")" != "$BEFORE_STORE" ] && ok "and the webroot swung to a new release dir" || bad "the link did not move"
check "the key carries the NEW token" "$(jget "$ROOT/state.json" key)" "$(storekey "$STORE_B" "$LEVELLED")"
check "and the index's version is still read back out of the key, behind the token" "$(sed -n 's/.*"key": ".* index:\([^" ]*\)".*/\1/p' "$ROOT/state.json")" "$LEVELLED"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && bad "it built again with the new token already built" || ok "and the next tick, same token, is quiet"
# THE FALSIFIER: the same script with the store token cut out of the key says nothing moved.
mkdir -p "$SANDBOX/nostore"
sed 's/\${STORE_KEYED:+ store:\$STORE_KEYED}//' "$SCRIPT" > "$SANDBOX/nostore/site-refresh.sh"
cp "$HERE/site-refresh-pin.mjs" "$SANDBOX/nostore/site-refresh-pin.mjs"
cmp -s "$SCRIPT" "$SANDBOX/nostore/site-refresh.sh" && bad "the no-store copy is identical to the script: the cut did not land" || ok "the no-store copy differs from the script by the store token alone"
SCRIPT_KEEP="$SCRIPT"; SCRIPT="$SANDBOX/nostore/site-refresh.sh"
run POSTMARK_API="$OFFICE"                    # its key differs from the last (stored) one once: it rebuilds to its own key
setstore "$STORE_C"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "quiet: town, site main" && ok "WITHOUT the token the key says nothing moved though the store did (the defect, reproduced)" || bad "the no-store key did not stay quiet: $OUT"
SCRIPT="$SCRIPT_KEEP"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "the same state, the real script: it builds" || bad "the real script stayed quiet on the store-only move: $OUT"

head_ "22 · THE READ FLAPS: a blip of the box door is not a moved input, and an office rolled back to one without the read is not either"
touch "$SANDBOX/store-503"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "quiet: town, site main" && ok "the read answering 503 for one tick: quiet" || bad "the blip was treated as a moved input: $OUT"
echo "$OUT" | grep -q "the office's baked store could not be read this tick and is taken as unmoved$" && ok "and the quiet line says the store was not read, never that it was found unmoved" || bad "the quiet line claims a read it did not make: $OUT"
# a blip while ANOTHER input moves: the build runs, and the key keeps the token it last carried
echo "crossing 20" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a commit lands during the blip"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "another input moved during the blip: it builds as it always did" || bad "no build on a moved town: $OUT"
check "and the key keeps the token it last carried" "$(jget "$ROOT/state.json" key)" "$(storekey "$STORE_C" "$LEVELLED")"
rm -f "$SANDBOX/store-503"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && bad "the token came back unchanged and it rebuilt (two builds for one blip)" || ok "the blip over, the same token: quiet, not a second rebuild"
setstore ""
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && bad "an office that stops answering the read caused a build" || ok "the read gone (a 404): quiet, the key keeps its token"

head_ "23 · ITS OFF: SITE_REFRESH_STORE_KEY=0 never asks for the token and carries none"
setstore "$STORE_C"
run POSTMARK_API="$OFFICE" SITE_REFRESH_STORE_KEY=0   # the key loses its token once: one build to the five-input key
check "exit 0" "$RC" "0"
check "SWITCHED OFF, the key is the five-input key, byte for byte, though the office states a token" "$(jget "$ROOT/state.json" key)" "$(oldkey "$LEVELLED")"
setstore "$STORE_A"
run POSTMARK_API="$OFFICE" SITE_REFRESH_STORE_KEY=0
echo "$OUT" | grep -q "quiet: town, site main" && ok "and a store that moves while it is off moves nothing" || bad "the store moved the key with the switch off: $OUT"
echo "$OUT" | grep -q "the office index are all where the last build left them$" && ok "and the quiet line is the old line: it says nothing of a store it did not ask about" || bad "the quiet line names the store with the switch off: $OUT"
run POSTMARK_API="$OFFICE"
echo "$OUT" | grep -q "pass 1 —" && ok "switched back on, the token is read and built once" || bad "no build when the token came back: $OUT"
check "and it is in the key again" "$(jget "$ROOT/state.json" key)" "$(storekey "$STORE_A" "$LEVELLED")"

# ══════════════════════════════════════════════════════════════════
# POS-1522, slice 1e · THE TRIGGER: "SURVEY NOW", BESIDE THE TIMER
#
# The things on the box that move a key input may leave an empty file, a poke, in SITE_REFRESH_POKE_DIR, and a path unit starts this same
# service while the directory is not empty. A poke carries nothing: the survey decides from its six inputs. What is held here, on the whole
# script: the pokes are taken at the survey; a run never leaves one behind (quiet, built, or out of passes); a start the path unit made
# inside the gap is held and surveys nothing; the timer's start is never held. The path unit itself is systemd's and is not run here:
# TRIGGER_UNIT and INVOCATION_ID below are what it and the timer put in the service's environment.
POKES="$SANDBOX/refresh-poke"; mkdir -p "$POKES"
TRIG=(SITE_REFRESH_POKE_DIR="$POKES")
BYPATH=(TRIGGER_UNIT=postmark-site-refresh.path INVOCATION_ID=selftest)
BYTIMER=(TRIGGER_UNIT=postmark-site-refresh.timer INVOCATION_ID=selftest)
pokes() { ls -A "$POKES" | wc -l | tr -d ' '; }
cp "$SANDBOX/npm.default" "$SANDBOX/bin/npm"   # the plain shim back: nothing advances mid-build until § 26 asks for it

head_ "24 · THE POKES ARE TAKEN AT THE SURVEY: off they are nobody's; on, one survey takes them and a run leaves none behind"
: > "$POKES/pen"
run POSTMARK_API="$OFFICE"
check "no poke directory named: a file lying in one is not removed" "$(pokes)" "1"
echo "$OUT" | grep -q "poked by\|trigger:" && bad "the script spoke of pokes with the trigger off: $OUT" || ok "and nothing is said of it"
[ -e "$ROOT/last-pass.stamp" ] && bad "a pass stamp was written with the trigger off" || ok "and no pass stamp exists: with the setting unset the script is what it was"
run POSTMARK_API="$OFFICE" "${TRIG[@]}"
check "exit 0" "$RC" "0"
echo "$OUT" | grep -q "poked by: pen$" && ok "the survey says who poked it, by name" || bad "no poked-by line: $OUT"
echo "$OUT" | grep -q "quiet: town, site main" && ok "A POKE WITH NOTHING CHANGED ends in a quiet survey" || bad "a poke alone caused something other than a quiet survey: $OUT"
check "and the directory is empty: the script left no poke, so the path unit rests" "$(pokes)" "0"
echo "crossing 21" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a commit lands, and the pen pokes"
: > "$POKES/pen"; : > "$POKES/ingest"
run POSTMARK_API="$OFFICE" "${TRIG[@]}" "${BYPATH[@]}"
echo "$OUT" | grep -q "poked by: ingest, pen$" && ok "two pokes, one survey, both named" || bad "the two pokes were not taken together: $OUT"
echo "$OUT" | grep -q "pass 1 —" && ok "the change is built on the trigger's start (no pass had run with the trigger on: nothing to be too soon after)" || bad "no build: $OUT"
check "a run that built leaves no poke behind" "$(pokes)" "0"
[ -f "$ROOT/last-pass.stamp" ] && ok "and the pass left its stamp, which the gap is counted from" || bad "no pass stamp after a pass with the trigger on"

head_ "25 · THE GAP: a start the path unit made just after a pass is held; the timer's is not; at gap 0 the trigger's builds"
echo "crossing 22" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "another commit, seconds after a pass"
: > "$POKES/act"
AT_BEFORE="$(jget "$REPORT" at)"; LINK_BEFORE="$(readlink -f "$WEBROOT")"
run POSTMARK_API="$OFFICE" "${TRIG[@]}" "${BYPATH[@]}"
check "a held start: exit 0" "$RC" "0"
echo "$OUT" | grep -q "trigger: held (poked by: act)" && ok "it says it is held, and who poked" || bad "no held line: $OUT"
echo "$OUT" | grep -q "inside the 1800s gap" && ok "by the default gap of 1800 s" || bad "the held line names no gap: $OUT"
echo "$OUT" | grep -q "pass 1 —\|quiet:" && bad "a held start surveyed or built: $OUT" || ok "NOTHING is surveyed and nothing built, though the town moved"
check "the webroot stands" "$(readlink -f "$WEBROOT")" "$LINK_BEFORE"
check "the board keeps the last real survey's stamp (a held start writes no report)" "$(jget "$REPORT" at)" "$AT_BEFORE"
check "and the poke is gone, so the path unit does not start it again" "$(pokes)" "0"
run POSTMARK_API="$OFFICE" "${TRIG[@]}" "${BYTIMER[@]}"
echo "$OUT" | grep -q "pass 1 —" && ok "THE TICK THAT FOLLOWS builds it: the timer's start is never held, however soon after a pass" || bad "the timer's start was held: $OUT"
echo "crossing 23" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a commit with the gap at 0"
: > "$POKES/pen"
run POSTMARK_API="$OFFICE" "${TRIG[@]}" "${BYPATH[@]}" SITE_REFRESH_TRIGGER_MIN_GAP_SECS=0
echo "$OUT" | grep -q "pass 1 —" && ok "SITE_REFRESH_TRIGGER_MIN_GAP_SECS=0: the trigger's start builds at once" || bad "gap 0 was held: $OUT"
: > "$POKES/pen"
run POSTMARK_API="$OFFICE" "${TRIG[@]}"
echo "$OUT" | grep -q "trigger: held" && bad "a run by hand was held: $OUT" || ok "a run by hand (no INVOCATION_ID) is never held"

head_ "26 · A RUN THAT ENDS WITH ITS KEY STILL MOVED LEAVES NO POKE FOR ITSELF: the next tick takes it, as it always has"
cat > "$SANDBOX/bin/npm" <<EOF
#!/usr/bin/env bash
case "\${1:-}" in
  ci|install) mkdir -p node_modules; exit 0;;
  run) if [ "\${2:-}" = "build" ]; then
         mkdir -p dist-town; date -u +%s%N > dist-town/index.html
         if [ -f "$SANDBOX/advance-index" ]; then
           printf '%s' "\$(cat "$SANDBOX/advance-index")" > "$SANDBOX/index-as-of"
           rm -f "$SANDBOX/advance-index"
         fi
       fi; exit 0;;
esac
exit 0
EOF
chmod +x "$SANDBOX/bin/npm"
echo "crossing 24" >> "$TOWN_SRC/WHITE_PAGES/mail-ledger.md"
git -C "$TOWN_SRC" commit -qam "a commit, and the index moves under the one pass allowed"
printf '%s' "idxF0000000000000000000000000000000000000" > "$SANDBOX/advance-index"
: > "$POKES/pen"
run POSTMARK_API="$OFFICE" "${TRIG[@]}" "${BYTIMER[@]}" SITE_REFRESH_MAX_PASSES=1
echo "$OUT" | grep -q "pass budget is spent" && ok "the run ends with its key still moved and its passes spent" || bad "the run converged, so this is not the case: $OUT"
check "AND IT LEAVES NO POKE: nothing starts it again but the timer or a change of someone's" "$(pokes)" "0"
run POSTMARK_API="$OFFICE" "${TRIG[@]}" "${BYTIMER[@]}"
echo "$OUT" | grep -q "pass 1 —" && ok "and the next tick takes the remainder" || bad "the remainder was lost: $OUT"
kill "$MOCK_PID" 2>/dev/null || true

# ═══════════════════════════════════════════════════════════════════════════

echo
echo "───────────────────────────────────────────"
echo "site-refresh selftest: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
