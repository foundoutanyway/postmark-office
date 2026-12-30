#!/usr/bin/env bash
# site-refresh.sh — the town's data layer rebakes on the BOX, on the town's clock.
#
# WHY THIS EXISTS. postmark.town's mushy middle — every doorstep bundle, the mail
# pages, Ferry's Daily, the atlas mirrors — is rebaked today by two GitHub
# SCHEDULED workflows in postmark-site (.github/workflows/sync-atlas.yml extracts
# the town into main every */30; .github/workflows/deploy.yml rebuilds prod at the
# standing release tag every */30). GitHub's cron is best-effort and documents
# itself as such. On 2026-08-26 the delivery ran 97 minutes past a ferry crossing
# and 48 residents' doorstep pages served yesterday's mail while the ledger
# already carried today's.
#
# The freshness architecture (EPICS/POSTMARK/freshness-architecture.md, founder
# ruled 2026-08-26/27) moves the middle onto a box timer, verbatim:
#
#   "a 30-minute timer, phase-aligned ~:10 after the ferry crossings (the known
#    moments mail actually moves), lockfile single-flight, atomic
#    temp-build-then-symlink-swap (zero downtime; no stale-over-fresh ordering
#    race). GitHub Actions keeps only code releases."
#
# This file is that timer's hand. Its unit pair is postmark-site-refresh.service
# and .timer; the INSTALL block at the bottom of this header names every box-side
# step, assumption, and rollback.
#
# ── ONE RECIPE, TWO TRIGGERS ────────────────────────────────────────────────
#
# This script REIMPLEMENTS NOTHING. Every step below invokes the site's own
# script, with the site's own arguments, in deploy.yml/sync-atlas.yml's own
# order, and the step comments name the workflow step each one mirrors. If the
# site changes how it builds itself, this file inherits the change; if it grows a
# step, this file has to grow the same line, and the mirrored step names are what
# make that drift greppable. The recipe is the site's; only the trigger is ours.
#
#   sync-atlas.yml                        this script
#   ──────────────────────────────────    ─────────────────────────────────────
#   checkout postmark-site @ main         the extract tree ($ROOT/site @ main)
#   checkout postmark-town/postmark       $ROOT/town, pinned to origin/main's sha
#   npm install sharp                     ensure_deps, extract tree
#   extract-town.mjs --town               same
#   fetch-town.mjs --town                 same
#   sync-renditions.mjs --town            same
#   sync-hearths.mjs --town               same
#   commit + push to main                 NOT DONE — see "no commit" below
#
#   deploy.yml (release lane)             this script
#   ──────────────────────────────────    ─────────────────────────────────────
#   checkout, pin to newest release/*     the build tree ($ROOT/build, detached)
#   overlay town data from main           rsync the extract tree's output in
#   take world-pin resolver from main     same three files, same `git checkout`
#   npm ci                                ensure_deps, build tree
#   resolve-world-pin.mjs                 same, plus the same install+verify
#   fetch-town.mjs                        already done in the extract tree
#   npm run build                         same
#   build-stamp.mjs --out dist-town/      same, plus BUILD_TOWN_SHA/BUILD_CROSSING
#   rsync --delete to the webroot         publish to a release dir + swap a link
#
# NO COMMIT. sync-atlas's output is committed to site main so that a later
# Actions run can find it; a box that builds and publishes in one pass has no
# such gap to bridge, so the extractor output stays ephemeral in the extract
# tree. That is the single biggest simplification here: no deploy key, no push
# race, no rebase-and-retry loop, and no half-hourly commit churn on main.
#
# ── THE TWO TREES, AND WHY IT IS NOT ONE ────────────────────────────────────
#
# The site has two tenses and they are not negotiable: CODE comes from the newest
# release/* tag (a human approved it), DATA comes from main's extractors (they
# move at the town's pace). deploy.yml reconciles them with an overlay.
#
# The tempting simplification is one tree at the tag with main's tools/ checked
# in over it. It is wrong: src/lib/pm.mjs line 149 does
# `export { threadTitle } from "../../tools/lib/ids.mjs"` — the SITE CODE imports
# out of tools/, so `git checkout origin/main -- tools/` would silently change
# what the tag's pages compile against. Two trees keeps the seam where deploy.yml
# already put it: main's extractors produce data, the tag's code renders it, and
# the only files that cross are the three deploy.yml already names by hand.
#
# ── WHAT THE SNAPSHOT KEY COVERS, AND WHY IT IS NOT JUST THE TOWN ───────────
#
# The quiet path is the whole point: on a tick where nothing moved this exits in
# seconds having done five fetches. But "nothing moved" cannot mean "the town did
# not move", because the box is now the ONLY thing that publishes prod content —
# so a newly cut release tag and a newly blessed settlement must wake it too, or
# they would sit unpublished until the town happened to change. The key is:
#
#   town origin/main · site origin/main · newest release/* tag · settlement tags
#   · the office's town-index version (POS-1034)
#   · the office's baked-store version (POS-1522)
#   · the events' change marker (POS-1654)
#
# THE EVENTS' CHANGE MARKER IS A SEVENTH (POS-1654). The site builds the calendar and
# each event's page from the office's GET /calendar, and an event's amendment,
# cancellation, RSVP or announcement lives only in the office's store: it moves none
# of the first five inputs above, so a reschedule sat unpublished for hours while every
# tick said quiet (testers, week 52 K5). (The baked-store token, the sixth, may move
# with it where the box keys the store; this marker stands on its own, with the store
# key on or off.) So the key carries the calendar door's
# `x-postmark-events-as-of` (`<event acts>:<newest event act id>`, moved by every
# such change), asked and kept by the index's own rules below: unknown keeps what
# the key last carried, never an empty marker and never a rebuild of its own. It is
# the key's last term, after `store:` and `index:`.
#
# THE OFFICE INDEX IS A FIFTH INPUT (POS-1034). The site builds its resident and
# household lists from the office's API (tools/fetch-town.mjs walks GET
# /api/residents), and the office answers from its own town index, which a timer
# refreshes on its own clock (:05, :20, :35, :50). The index can therefore CATCH
# UP while the town, site main, the tag and the world stand still: a resident who
# joined just after a refresh was in the town repo but not yet in the index the
# 20:10 tick read (Meddy, 2026-11-13), and with a key that ignored the index the
# next tick said "nothing moved" until the town's next commit, hours away on a
# quiet night. So the key carries the local API's `x-postmark-town-index-as-of`
# header, asked the way crossing_now() asks for the crossing (the box door,
# bounded, keyless). UNKNOWN (unreachable, no header, an unreadable value) is not a
# moved input: it keeps whatever the key last carried (nothing, for an office that
# has never answered it: the old key byte for byte), so a blip is never a refresh
# storm, and it is never stamped as a version (the stamp says unknown). The version a pass SURVEYED is the one it hands the
# stamper (BUILD_TOWN_INDEX_AS_OF -> build.json's town_index_as_of), not a later
# look; an index that advances during a build is one more moved input for the
# convergence loop below, inside its same pass and time budgets.
#
# THE INDEX CAN BE BROUGHT LEVEL FIRST (POS-1522, off by default). With
# SITE_REFRESH_LEVEL_INDEX=1 a survey that finds the index behind the town runs
# the town-index ingest itself, bounded, before it makes the key (level_index()),
# so one commit is one pass and no pass bakes new town files beside old office
# rows. The `index:` term stays in the key: level, it is the town's sha; when the
# ingest cannot run or fails, it is what it was before. The switch alone is not
# enough on the box: the ingest needs the law pen's password, which this unit
# does not carry (postmark-site-refresh.service loads no credential and its env
# file holds none). Without it the ingest exits 2, level_index() says so in one
# line, and every pass is the old one. (The ingest also writes that refusal into
# its own state file, $WORLD2_STATE_DIR/town-index.json, over the timer's last
# "ok", until the timer's next run: a person reading that file should know.)
#
# THE OFFICE'S STORE IS A SIXTH INPUT (POS-1522). Much of what the site bakes is
# read from the office's own record and is in no git repo: the calendar and each
# event, the quest and idea posts, the Spark register, the households, the words
# that take a mark out of the baked World. The five inputs above see none of it,
# so an amended event or a new idea reached its page only when some unrelated
# commit next moved the key. The office now states ONE token for those rows
# (src/baked-store-as-of.mjs says which rows, and why a say or a walk is not
# among them), on the box door only, and store_as_of() asks for it exactly as
# index_as_of() asks for the index's version. It is optional in the same way:
# UNKNOWN (an office without the read, a restart, a 503, a value that is not a
# plain token) keeps whatever the key last carried, and nothing at all for an
# office that has never answered it, which is the old key byte for byte. So a
# script installed ahead of its office changes nothing until that office is
# deployed, and the first answer after that is one build. It is not stamped:
# the site's stamper names its fields, and this is not one of them. Its off is
# SITE_REFRESH_STORE_KEY=0: the read is never asked and the key is the five.
#
# THE LIST OF WORDS TO HIDE IS AN INPUT WHERE THIS BOX HAS ONE (POS-2084). The
# build covers, on the replay, a word in a spoken line that a household asks us
# to hide, and reads the office's own list for it (COVERED_WORDS_FILE). No repo
# and no answer of the office's says when that list changes, so its hash is a
# term of the key: a new entry starts the next tick's build by itself. A list
# that is named and can't be read is the term `unreadable`: the build is tried,
# stops, and rings, instead of a quiet tick over a broken list. With no variable
# there is no term, and the key is what it was byte for byte. Neither the list
# nor its path is ever printed.
#
# ── THE TRIGGER: "SURVEY NOW", BESIDE THE TIMER (POS-1522, slice 1e) ───────
#
# The timer is the floor and stays exactly as it is. Beside it, the things on
# this box that move a key input can say so the moment they do: the office's pen
# when a town commit lands, the office when an act in a baked class commits, the
# town-index ingest when the index's head moves, the keeping tick when it writes
# a settlement's row. Each leaves an empty file (a POKE) in one directory,
# SITE_REFRESH_POKE_DIR, and a path unit (deploy/postmark-site-refresh.path, a
# proposal, installed by nothing) starts this same service while the directory
# is not empty.
#
# A POKE CARRIES NOTHING. Every signal is already a key input, so a poke means
# only "survey now": the survey reads the same six inputs it always read and
# decides from them alone. A dropped poke loses nothing (the next tick surveys);
# a doubled or a mistaken one costs a quiet survey. The rules that make that so:
#
#  * THE POKES ARE REMOVED FIRST, THEN THE INPUTS ARE READ (take_pokes, at the
#    top of survey(), every survey). A poke left before the removal is covered
#    by the reads that follow it; one left after survives the run and starts one
#    more. An emitter pokes only after its change is where a survey can read it.
#  * THIS SCRIPT NEVER CREATES A POKE. It only removes them. So there is no path
#    from a run back to a run: every start is the timer's, or a poke an emitter
#    left for a change of its own. A run that ends with its key still moved says
#    "the next tick takes it", as it always has, and leaves nothing behind. (The
#    levelling ingest this script runs is handed no poke directory, so it cannot
#    poke either.)
#  * A START THE PATH UNIT MADE TOO SOON AFTER A PASS IS HELD. A pass costs ten
#    minutes and more of this box, so a start the trigger made within
#    SITE_REFRESH_TRIGGER_MIN_GAP_SECS (default 1800) of the last pass's start
#    or end removes the pokes, says so in one line, and exits: no survey, no
#    report, nothing built. The next tick takes whatever moved, which is what
#    happened before there was a trigger. At the default the trigger can only
#    act after a tick that built nothing, so the runs that build in a day never
#    outnumber the ticks; lowering it is the founder's.
#  * A TIMED START IS NEVER HELD, and a run by hand is not either: the gap is the
#    trigger's alone. Which is which comes from systemd's $TRIGGER_UNIT alone
#    (since 252): a start that names no path unit is the timer's or a hand's.
#    An older systemd names no trigger, so there the path unit's start could not
#    be told from the timer's, and a stray file would start quiet surveys back
#    to back. So systemd 252 or later is a precondition of installing the path
#    unit, checked in its INSTALL step 0 (deploy/postmark-site-refresh.path).
#  * A START THAT STANDS DOWN BEHIND THE LOCK REMOVES THE POKES TOO, or the path
#    unit would start it again at once, for as long as the other run lasted.
#  * A TICK THE NETWORK COULD NOT SURVEY SPENDS ITS POKES (POS-1717). They were
#    taken before the reads, as always, and are not put back: put back, the path
#    unit would start the service again at once, into the same weather, in a
#    loop. What they stood for waits for the next timer tick (the floor) or the
#    next poke, and the WARN line names them.
#
# With SITE_REFRESH_POKE_DIR unset, or naming no directory, none of this runs:
# no poke is looked for, no stamp is written, and the script is what it was.
#
# Site main is in the key for the transition: while sync-atlas.yml is still
# enabled it commits every 30 minutes, so main moves every tick and the quiet
# path will rarely fire. That is correct — it means this timer keeps pace with
# the workflow it replaces — and it goes quiet on its own the moment sync-atlas
# is retired (INSTALL step 7).
#
# ── FAILURE POSTURE ─────────────────────────────────────────────────────────
#
# A failed build publishes NOTHING. The symlink still points at the last good
# release, so the floor keeps serving (freshness-architecture: "the floor may lag,
# but it must never lie about being current" — and the page's own generated-at
# disclosure is what keeps the lag honest). Exit 1 loudly; systemd records it;
# site-sentinel's crossing probe is what turns a run of failures into a Discord
# message. This script alarms nobody itself, by the same rule harbor-watch and
# site-sentinel follow: detection is mechanical, repair stays a hand.
#
# A NETWORK BLIP IS A SKIPPED TICK, NOT A FAILED UNIT (POS-1717). The survey's
# three reads that cross the network (the town's fetch, the site's fetch, the
# World's settlement tags by ls-remote) are each tried once more after a short
# wait (SITE_REFRESH_NET_WAIT_SECS, 10), and each try is bounded the way the
# office bounds its own git calls (src/git-net.mjs, POS-1720): git's low-speed
# rule ends a stalled transfer, and coreutils `timeout` ends the whole try at
# SITE_REFRESH_NET_SECS (60), TERM first and KILL 5 s later. On 18 December 2026
# four one-off GitHub failures ("Failed to connect to github.com port 443",
# "error: 503") each failed this unit and barked DOWN. Now:
#  * BEFORE ANY BUILD, a read that still fails is one WARN line naming it, and
#    exit 0. Nothing is built and NO REPORT IS WRITTEN: the board keeps the last
#    real survey's stamp, as the trigger's held start does, so a failure that
#    lasts turns STALE on the sentinel's own age check (three cadences) and is
#    never reported as `quiet` for a survey that did not happen.
#  * AFTER A PUBLISH, a re-survey that cannot read still reports `published`,
#    says which read it could not make, and exits 0. The next tick takes the rest.
#  * A read that fails is never made into a key: the inputs are changed only once
#    all three reads have answered.
#  * A failure that is NOT the network's (a broken clone, a remote path that is
#    not a repository, a missing ref) still fails the unit as before. Only a try
#    the bound ended, or a first fatal/error line in git's own words for a
#    remote it could not reach (net_blip), counts as the network's; a warning
#    never decides, and anything else is local.
#
# ── BOX FACTS THIS IS DESIGNED AROUND ───────────────────────────────────────
#
#  * /tmp on this box refuses hardlinks: a `git clone --local` there dies with
#    "failed to create link ... Operation not permitted" (diagnosed 2026-08-26).
#    So: no --local clones anywhere here, and TMPDIR is forced under $ROOT so
#    that node's mkdtempSync (resolve-world-pin.mjs clones the world repo into
#    one) never lands in /tmp either.
#  * nginx serves prod straight off /var/www/postmark-town-site
#    (deploy/nginx-postmark-town.conf line 68, and deploy.yml's rsync target).
#    INSTALL converts that path from a directory into a SYMLINK; nginx follows
#    symlinks by default and its config does not change, which keeps the
#    box-config drift surface at zero.
#
# Env (unit): SITE_REFRESH_ROOT, SITE_WEBROOT, SITE_REMOTE, TOWN_REMOTE,
#             WORLD_REMOTE, WORLD_PACKAGE, POSTMARK_API, SITE_REFRESH_REPORT,
#             SITE_REFRESH_KEEP, SITE_REFRESH_MAX_PASSES,
#             SITE_REFRESH_MAX_MINUTES, GH_TOKEN (optional),
#             SITE_REFRESH_LEVEL_INDEX (off unless 1), SITE_REFRESH_LEVEL_INDEX_SECS,
#             SITE_REFRESH_STORE_KEY (on unless 0),
#             COVERED_WORDS_FILE (the list of words to hide on the replay; unset is no list),
#             SITE_REFRESH_POKE_DIR (the trigger; off unless it names a directory),
#             SITE_REFRESH_TRIGGER_MIN_GAP_SECS (default 1800; 0 is no gap),
#             SITE_REFRESH_NET_SECS (default 60), SITE_REFRESH_NET_WAIT_SECS (default 10).
# Cwd: irrelevant — every path is absolute.
# Exit: 0 published / quiet / stood down behind the lock / a tick the network
#       could not survey (one WARN line, no report) · 1 the build failed
#       · 143 stopped by the unit's TERM (the board says so first).
#
# ── INSTALL (Wright's hand; this script never touches the box itself) ────────
#
# Read the live copies before installing over them (the box-config drift law:
# the box's file is the truth, the repo's is the intent).
#
#   # 0. THE OFFICE GOES FIRST. This branch also teaches GET /api/ to serve the
#   #    town's crossing number, and both the page's disclosure and
#   #    site-sentinel's crossing probe read it from there. Until the office
#   #    carrying that change is deployed, every crossing is honestly null: the
#   #    doorstep omits the claim, /build.json stamps null, and the sentinel says
#   #    UNKNOWN rather than green. Nothing breaks — the feature is simply
#   #    absent — but there is no reason to install the timer and then wonder.
#   #    The falsifiable check, which only the new code can pass. Run against
#   #    both sides before trusting it: it prints a number on the new office and
#   #    says ABSENT on the standing one, which is what makes it a probe rather
#   #    than a formality (verified both ways 2026-08-27 — 152 on the branch,
#   #    ABSENT on prod). The manifest is pretty-printed, so a line-wise grep for
#   #    "crossing" is NOT a substitute; it comes back empty either way.
#   curl -sS https://postmark.town/api/ | node -e \
#     'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).crossing?.number ?? "ABSENT — the office has not shipped it yet"))'
#
#   # 1. the service's own root, owned by the office user
#   sudo mkdir -p /srv/postmark-site-refresh /srv/postmark-harbor
#   sudo chown meepo /srv/postmark-site-refresh /srv/postmark-harbor
#
#   # 2. the script itself, AND its helper beside it: the script runs
#   #    "$SELF_DIR/site-refresh-pin.mjs" (POS-601) from its own directory, and
#   #    without it every publish stops at "the world pin could not be written"
#   #    (the standing release keeps serving). The office deploy carries both.
#   sudo install -o meepo -m 755 deploy/site-refresh.sh /srv/postmark-office/deploy/site-refresh.sh
#   sudo install -o meepo -m 644 deploy/site-refresh-pin.mjs /srv/postmark-office/deploy/site-refresh-pin.mjs
#
#   # 3. meepo must be able to swap the link in /var/www (it owns nothing there today)
#   sudo chown meepo /var/www           # or: setfacl -m u:meepo:rwx /var/www
#
#   # 3b. the falsifiers, against a throwaway sandbox — they touch nothing real
#   #     and take about a minute. They are how the three bugs in this script's
#   #     first draft were found; run them before trusting a new copy of it.
#   bash /srv/postmark-office/deploy/site-refresh-selftest.sh
#
#   # 4. FIRST RUN BY HAND, publishing nowhere — proves the build works before
#   #    anything the public reads is touched. This writes a release dir and a
#   #    report and swaps a link inside the sandbox root, not the real webroot.
#   #
#   #    EXPECT THIS ONE TO BE SLOW: it clones the town (large — images) and the
#   #    site, runs two npm ci's, and builds every page. Ten to twenty minutes is
#   #    normal for the FIRST run and says nothing about the steady state, which
#   #    is a few fetches on a quiet tick. Watch it rather than backgrounding it.
#   sudo -u meepo env SITE_WEBROOT=/srv/postmark-site-refresh/sandbox-webroot \
#     /srv/postmark-office/deploy/site-refresh.sh
#   ls -l /srv/postmark-site-refresh/sandbox-webroot   # -> a symlink into releases/
#   cat /srv/postmark-harbor/site-refresh.json
#   # sanity: the built bytes carry the freshness stamp
#   cat "$(readlink -f /srv/postmark-site-refresh/sandbox-webroot)/build.json"
#
#   # 5. THE CUTOVER — directory becomes symlink. Keep the old bytes as the
#   #    rollback; do it in one rename so no request ever sees a missing root.
#   REL="$(readlink -f /srv/postmark-site-refresh/sandbox-webroot)"
#   sudo mv /var/www/postmark-town-site /var/www/postmark-town-site.pre-box
#   sudo -u meepo ln -sfn "$REL" /var/www/.postmark-town-site.next
#   sudo -u meepo mv -Tf /var/www/.postmark-town-site.next /var/www/postmark-town-site
#   curl -sS -o /dev/null -w '%{http_code}\n' https://postmark.town/
#   curl -sS https://postmark.town/build.json
#
#   # 6. the timer
#   sudo cp deploy/postmark-site-refresh.{service,timer} /etc/systemd/system/
#   sudo systemctl daemon-reload
#   sudo systemctl enable --now postmark-site-refresh.timer
#   systemctl list-timers postmark-site-refresh --no-pager     # expect :10 and :40
#
#   #    EXPECT THE FIRST TIMER TICK TO SAY "quiet", AND THAT IS CORRECT: step 4
#   #    already built this exact snapshot and wrote it into state.json, and step
#   #    5 pointed prod at it. The first tick that does real work is the one
#   #    after the town next moves — within thirty minutes, or at the next ferry.
#   #    If you would rather watch a real build now, `sudo -u meepo systemctl
#   #    start postmark-site-refresh` after any town commit lands.
#
#   # 7. ONLY AFTER a full ferry crossing has landed on the box timer and the
#   #    site's own crossing disclosure agrees with the office: retire GitHub's
#   #    two content schedules, so one writer owns prod content.
#   #      postmark-site .github/workflows/sync-atlas.yml   — drop `schedule:`
#   #      postmark-site .github/workflows/deploy.yml       — drop `schedule:`
#   #    Both keep workflow_dispatch and their push/tag triggers: code releases
#   #    stay on Actions, which is exactly what the architecture memo says. Doing
#   #    this BEFORE step 5 verifies would leave the site with no refresh at all.
#
#   # ROLLBACK, at any point, in one rename — the old directory is still there:
#   sudo systemctl disable --now postmark-site-refresh.timer
#   sudo rm -f /var/www/postmark-town-site        # removes the SYMLINK, not the bytes
#   sudo mv /var/www/postmark-town-site.pre-box /var/www/postmark-town-site
#   # then re-enable the two `schedule:` blocks if step 7 had been taken.
#
# ASSUMPTIONS, stated so they can be checked rather than hoped:
#   * user `meepo` may write /var/www (step 3) — it does not today.
#   * node >= 22.12 on PATH for meepo (the site's engines field).
#   * `rsync` and `flock` exist on the box (rsync is deploy.yml's own transport;
#     flock ships in util-linux).
#   * disk: a second full town clone plus two site trees plus KEEP release dirs.
#     The town clone is the big one (images). Budget ~2-3 GB and watch it once.
#   * the box can reach github.com over https unauthenticated (both repos are
#     public). GH_TOKEN is optional and only raises extract-town's PR-state
#     budget; without it those fields go null, exactly as they do in Actions.
#
# Repo copy of record: postmark-office deploy/site-refresh.sh

# -E (errtrace) is load-bearing, not decoration: without it bash does NOT inherit
# the ERR trap into shell functions, so a failure inside build_once() would exit
# with git's own status and write no board at all. The selftest caught it —
# ten reported failures against a report file three runs stale.
set -Eeuo pipefail

ROOT="${SITE_REFRESH_ROOT:-/srv/postmark-site-refresh}"
WEBROOT="${SITE_WEBROOT:-/var/www/postmark-town-site}"
SITE_REMOTE="${SITE_REMOTE:-https://github.com/postmark-town/postmark-site.git}"
TOWN_REMOTE="${TOWN_REMOTE:-https://github.com/postmark-town/postmark.git}"
WORLD_REMOTE="${WORLD_REMOTE:-https://github.com/postmark-town/postmark-world.git}"
# Where npm installs the world package from: an npm spec without its #sha. Prod's is GitHub's shorthand, which
# npm fetches as a codeload tarball, so no git setting redirects it (CORE-165, 2026-11-28). A box whose WORLD_REMOTE
# is another repo sets this to the same repo (UAT: git+file:///srv/uat-stubs/postmark-world.git), or the pin it
# resolves there names a commit GitHub doesn't have and the install refuses (CORE-205).
WORLD_PACKAGE="${WORLD_PACKAGE:-github:postmark-town/postmark-world}"
# The office's box door, never the public URL (Darko 2026-10-13): through
# nginx every read of a pass spent the box's own keyless bucket, and a day of
# refreshes drew 17,531 429s. 127.0.0.1:4390 is the office's second listener,
# bound to loopback and named by no nginx location; a keyless GET that arrives
# there is not charged (src/bouncer.mjs boxLocal).
API="${POSTMARK_API:-http://127.0.0.1:4390}"
OUT="${SITE_REFRESH_REPORT:-/srv/postmark-harbor/site-refresh.json}"
# A HAND BUILD FOR DEV (POS-986; Darko, 2026-11-09 16:13 EST: dev's site built on the box by hand, one run per
# carry, against dev's office and the walk's branches). SITE_REFRESH_CODE_REF builds that site BRANCH instead of
# the newest release/* tag, and SITE_REFRESH_SITE_BRANCH extracts the data from that branch instead of main.
# Prod's unit sets neither, so prod builds exactly as before.
CODE_BRANCH="${SITE_REFRESH_CODE_REF:-}"
DATA_BRANCH="${SITE_REFRESH_SITE_BRANCH:-main}"
KEEP="${SITE_REFRESH_KEEP:-5}"
MAX_PASSES="${SITE_REFRESH_MAX_PASSES:-3}"
# THE TIME BUDGET (STAR-135), beside the pass budget and under the unit's
# TimeoutStartSec=45min. A busy evening's pass takes 12-20 min, so three passes
# can outrun the unit, and on 2026-11-05 one did: systemd killed the run at 45:00
# and no report was written. Another pass starts only when the run's elapsed time
# plus the last pass's duration still fits inside this many minutes.
MAX_MINUTES="${SITE_REFRESH_MAX_MINUTES:-40}"
# THE INCREMENTAL BUILD (POS-1191: site #451's tools/incremental-build.mjs, keyed on the season since site #484).
# On by default whenever the release carries the tool. SITE_REFRESH_INCREMENTAL=0 builds every page the old way;
# SITE_REFRESH_FULL=1 asks the tool for a full build (the build on demand) and still writes the next manifest.
INCREMENTAL="${SITE_REFRESH_INCREMENTAL:-1}"
FULL_BUILD="${SITE_REFRESH_FULL:-0}"

TOWN="$ROOT/town"         # our own town clone — never the office's, never locked
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # where this script and its helpers live (POS-601)
SITE="$ROOT/site"          # the extract tree: site @ origin/main, runs the extractors
BUILD="$ROOT/build"        # the build tree: a worktree of SITE, detached at the tag
RELEASES="$ROOT/releases"
STATE="$ROOT/state.json"
MANIFESTS="$ROOT/manifests" # one incremental-build manifest per release, named for it; never inside the served tree
LOCK="$ROOT/refresh.lock"
# THE INDEX BROUGHT LEVEL BEFORE THE KEY IS MADE (POS-1522; level_index() below says what for and what it must never do).
# OFF unless SITE_REFRESH_LEVEL_INDEX=1: unset, survey() never calls it, and the script and its key are what they were.
# The ingest is the office tree's own, beside this script, the one file the town-index timer and the ferry run; the
# path is a variable only so the falsifiers can stand a stub in its place. The bound is in seconds, and level_index()
# says why it is 120. A bound of 0 would be NO bound (that is what `timeout 0` means), so 0, an empty value and anything
# that is not a whole number are the default; the 10# reads "090" as ninety, where bash would otherwise read it as octal and stop.
LEVEL_INDEX="${SITE_REFRESH_LEVEL_INDEX:-0}"
LEVEL_INDEX_SECS="${SITE_REFRESH_LEVEL_INDEX_SECS:-120}"
case "$LEVEL_INDEX_SECS" in ''|*[!0-9]*) LEVEL_INDEX_SECS=120;; esac
LEVEL_INDEX_SECS=$((10#$LEVEL_INDEX_SECS)); [ "$LEVEL_INDEX_SECS" -gt 0 ] || LEVEL_INDEX_SECS=120
INDEX_INGEST="${SITE_REFRESH_INDEX_INGEST:-$SELF_DIR/town-index-ingest.sh}"
# THE NETWORK READS' BOUND AND WAIT (POS-1717; the header's FAILURE POSTURE says what they are for). NET_SECS bounds each try of
# a read; it is twice the office's own git bound (src/git-net.mjs, 30 s), because a tick's fetch carries up to half an hour of the
# town, and the low-speed rule (the office's numbers) still ends a stalled transfer at 20 s. NET_WAIT is the pause before the one
# retry. A bound of 0 would be NO bound (`timeout 0`), so 0, an empty value and anything not a whole number are the default; the
# wait may be 0.
NET_SECS="${SITE_REFRESH_NET_SECS:-60}"
case "$NET_SECS" in ''|*[!0-9]*) NET_SECS=60;; esac
NET_SECS=$((10#$NET_SECS)); [ "$NET_SECS" -gt 0 ] || NET_SECS=60
NET_WAIT="${SITE_REFRESH_NET_WAIT_SECS:-10}"
case "$NET_WAIT" in ''|*[!0-9]*) NET_WAIT=10;; esac
NET_WAIT=$((10#$NET_WAIT))

STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
RUN_START="$(date -u +%s)"   # the time budget's clock (STAR-135)
TOWN_SHA=""; SITE_MAIN=""; TAG=""; CODEREF=""; PUBLISHED=""; PASSES=0; INDEX_AS_OF=""; SURVEY_MISSED=""
# The index version the KEY last carried: what the last build's key held (state.json), kept while the version cannot be read (see survey()).
# (Each token is read wherever it stands in the key, ending at the next space or the closing quote: since POS-1654 the index token is
# no longer the key's last, and a pattern that wanted it last would lose it on every restart while the office could not be read.)
INDEX_KEYED="$( [ -f "$STATE" ] && sed -n 's/.*"key": "[^"]* index:\([^" ]*\).*/\1/p' "$STATE" | head -1 || true )"
# The store token the KEY last carried (POS-1522), kept the same way while it cannot be read. It sits before the index term in the key, and is read
# wherever it stands, ending at the next space or the closing quote.
STORE_KEYED="$( [ -f "$STATE" ] && sed -n 's/.*"key": ".* store:\([^" ]*\)[" ].*/\1/p' "$STATE" | head -1 || true )"
# ITS OFF (POS-1522): SITE_REFRESH_STORE_KEY=0 never asks the office for the token and carries none, whatever the last key held: the key without a store term, byte for byte.
# On unless it is 0, because an office that has no such read already leaves the key alone; this is for a box whose office HAS it and whose key should not.
STORE_KEY="${SITE_REFRESH_STORE_KEY:-1}"
[ "$STORE_KEY" != 0 ] || STORE_KEYED=""
# THE TRIGGER (POS-1522, slice 1e; the header says what a poke is and the rules it lives by). OFF unless SITE_REFRESH_POKE_DIR names a
# directory that exists: this script never makes it, so a box where nobody made it has no trigger whatever the variable says.
# The gap is in seconds between the last pass (its start or its end, whichever is later: PASS_STAMP, touched by build_once and only
# when the trigger is on) and a start the path unit made. 0 is no gap; an empty value or anything that is not a whole number is the default.
POKE_DIR="${SITE_REFRESH_POKE_DIR:-}"
[ -n "$POKE_DIR" ] && [ -d "$POKE_DIR" ] || POKE_DIR=""
TRIGGER_MIN_GAP="${SITE_REFRESH_TRIGGER_MIN_GAP_SECS:-1800}"
case "$TRIGGER_MIN_GAP" in ''|*[!0-9]*) TRIGGER_MIN_GAP=1800;; esac
TRIGGER_MIN_GAP=$((10#$TRIGGER_MIN_GAP))
PASS_STAMP="$ROOT/last-pass.stamp"
PRE_POKED=""
POKED=""
# The events' change marker the KEY last carried (POS-1654), kept the same way while the marker cannot be read.
EVENTS_AS_OF=""
EVENTS_KEYED="$( [ -f "$STATE" ] && sed -n 's/.*"key": "[^"]* events:\([^" ]*\).*/\1/p' "$STATE" | head -1 || true )"

mkdir -p "$ROOT" "$RELEASES" "$(dirname "$OUT")"

# TMPDIR under our own root, not /tmp. This box's /tmp refuses hardlinks, and
# resolve-world-pin.mjs clones the world repo into node's tmpdir(); a git clone
# that lands there is the exact failure diagnosed on 2026-08-26.
export TMPDIR="$ROOT/tmp" TMP="$ROOT/tmp" TEMP="$ROOT/tmp"
mkdir -p "$TMPDIR"
NET_ERR="$TMPDIR/site-refresh-net.err"   # what a network read last said on stderr (net_read); one run at a time holds the lock, so one writer

# ── the status board ────────────────────────────────────────────────────────
# Same shape and same place as settlement-auto.sh's: a small JSON a human or a
# dashboard can read without journalctl. Never allowed to fail the run.
report() { # status detail
  printf '{\n "at": "%s",\n "status": "%s",\n "town_sha": "%s",\n "site_main": "%s",\n "release_tag": "%s",\n "published": "%s",\n "passes": %s,\n "detail": "%s"\n}\n' \
    "$STARTED" "$1" "$TOWN_SHA" "$SITE_MAIN" "$TAG" "$PUBLISHED" "$PASSES" \
    "$(printf '%s' "$2" | tr -d '\n' | tr '"' "'")" > "$OUT" 2>/dev/null || true
}
say() { echo "[site-refresh] $*"; }

# WHICH INPUTS MOVED (POS-1522). The key is eight named terms (events joined with POS-1654, the list of words to hide with POS-2084), and until now a moved key was reported as "the town moved" whatever
# had moved, which was loose for the index and is wrong more often now that the office's store is a term. moved_terms prints
# the NAMES of the terms that differ between two keys (town, site, tag, world, store, index, events, list), and never a value: the journal
# already carries the town's and site's short shas on the pass line, and the store's token is nobody's to read there. A term
# one key has and the other lacks has moved. key_term <key> <name> leaves one term's value in KEY_TERM (empty when the key
# has no such term); moved_terms <old key> <new key> leaves the names in MOVED. Both answer in a variable and start no
# process, so asking costs nothing on a box that is building.
key_term() {
  local parts t
  KEY_TERM=""
  read -ra parts <<< "$1" || true
  for t in ${parts[@]+"${parts[@]}"}; do
    case "$t" in "$2":*) KEY_TERM="${t#"$2":}"; return 0;; esac
  done
  return 0
}
moved_terms() {
  local t was
  MOVED=""
  for t in town site tag world store index events list; do
    key_term "$1" "$t"; was="$KEY_TERM"
    key_term "$2" "$t"
    [ "$was" = "$KEY_TERM" ] || MOVED="${MOVED:+$MOVED, }$t"
  done
  return 0
}

# THE BUILD'S STDOUT, LESS ONE LINE PER PAGE (POS-557). Astro prints every page
# it writes ("13:10:01   ├─ /mail/<slug>/index.html (+3ms)"), about 5,300 a
# build, which put some 900 MB a week into syslog through
# the journal. Those lines are cut and counted; everything else on stdout (the
# route headers, the timings, "N page(s) built", "Complete!") passes through,
# and stderr, where Astro writes its warnings and errors, is never piped here
# at all. Astro has no log level between info and silent on its CLI, so this
# filter is the knife. Portable awk (the box's is mawk): no POSIX classes, the
# escape byte built with sprintf. A failed build still fails the run: pipefail
# hands the pipeline the build's own exit code.
quiet_build_log() {
  awk '
    BEGIN { ansi = sprintf("%c", 27) "\\[[0-9;]*m" }
    { line = $0; gsub(ansi, "", line) }
    line ~ /^[ \t0-9:.APMapm]*(├─|└─) / { cut++; next }
    { print; fflush() }
    END { if (cut) printf "[site-refresh] build: %d per-page lines left out of the log (POS-557)\n", cut }
  '
}
die() { report failed "$1"; echo "[site-refresh] FAILED: $1" >&2; exit 1; }

# ── the pokes (POS-1522, slice 1e) ──────────────────────────────────────────
# take_pokes removes every poke in the directory and leaves who left them in POKED, by name. It is called BEFORE the inputs are
# read, never after: that order is the whole of why a poke cannot be lost (the header). Only the four names the emitters write
# are removed and printed; anything else in the directory is left alone and never printed, so nothing a stranger could name a
# file reaches the journal, and nothing that is not a poke is removed. A poke that cannot be removed would have the path unit start this
# service again and again, so it is said loudly, and a path start that finds pokes left fails at once (§ A PATH START THAT COULD
# NEVER REST FAILS), so the start limit stops the path unit (never the timer).
#
# A POKE IS A FILE, NEVER A TREE (the review's M1). One typo in the setting (/srv/postmark-office, one component short) once
# meant `rm -rf` on the office's own tree. So only plain files and links are removed, with `rm -f`, and a directory that does
# not look like a poke directory is refused whole, with one line and nothing removed: one that is /, not absolute, not this
# user's, or holding anything but plain files and links. A refused directory keeps its pokes, which a path start then stops on.
take_pokes() {
  POKED="${PRE_POKED:-}"; PRE_POKED=""   # names a path start's own early take left for the next one to say
  [ -n "$POKE_DIR" ] || return 0
  local f name why=""
  case "$POKE_DIR" in /*) ;; *) why="it is not an absolute path";; esac
  [ -n "$why" ] || ! [ "$POKE_DIR" -ef / ] || why="it is /"
  [ -n "$why" ] || [ -O "$POKE_DIR" ] || why="it is not owned by the user this runs as"
  if [ -z "$why" ]; then
    for f in "$POKE_DIR"/*; do
      if [ -L "$f" ] || [ -f "$f" ] || ! [ -e "$f" ]; then continue; fi
      why="it holds something that is not a plain file or a link"; break
    done
  fi
  if [ -n "$why" ]; then
    say "trigger: nothing is removed from $POKE_DIR: $why, so it is not taken for a poke directory"
    return 0
  fi
  for f in "$POKE_DIR"/*; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    name="${f##*/}"
    # Only a name an emitter writes (the office's pen and act, the ingest's, the keeping tick's) is ever removed. Anything else is
    # left where it is, unsaid, so a typo naming a flat directory of someone's files empties nothing; left there, it stops a path start.
    case "$name" in pen|act|ingest|settlements) ;; *) continue;; esac
    rm -f -- "$f" 2>/dev/null || say "trigger: a poke in $POKE_DIR could not be removed ($name) — a path start fails on it until it is removed by hand"
    POKED="${POKED:+$POKED, }$name"
  done
  return 0
}
# Was this start the path unit's? systemd's TRIGGER_UNIT (since 252) alone says so. A start that names no .path trigger is the timer's
# or a hand's, whatever else its environment holds: INVOCATION_ID alone is never taken for the path unit's, because under an older
# systemd the timer's start looks exactly the same. So the path unit is installed only where systemd sets TRIGGER_UNIT (the path unit's
# INSTALL step 0 checks it), and the stop below (§ A PATH START THAT COULD NEVER REST FAILS) then covers every start it makes.
by_trigger() {
  [ -n "$POKE_DIR" ] || return 1
  case "${TRIGGER_UNIT:-}" in *.path) return 0;; esac
  return 1
}

# THE LIVE LINE (POS-1412; Darko, 2026-12-12, POS-1412/a: "Yes, as a hotfix"). When a publish
# serves a code tag or a settlement the previous release did not, every fix in between is live,
# and each town bug those PRs name hears it (deploy/live-line.mjs, with the box's town pen
# credential; idempotent, so a repeat says nothing twice). The site's code is live at the
# release tag this build came from; the World's law and data at the settlement tag the World
# page now serves. Prod's own publishes only: a hand build for dev (SITE_REFRESH_CODE_REF) is
# not live, and SITE_REFRESH_LIVE_LINE=0 (the selftest's sandbox) says nothing. It never fails
# the run: the site is already serving, and the line it prints says how to finish by hand.
live_line() { # repo was-live now-live
  [ -z "$CODE_BRANCH" ] && [ "${SITE_REFRESH_LIVE_LINE:-1}" = 1 ] || return 0
  [ -n "$3" ] && [ "$2" != "$3" ] || return 0
  [ -f "$SELF_DIR/live-line.mjs" ] || { say "live line: $SELF_DIR/live-line.mjs is missing, so $1 $3 is live and unsaid"; return 0; }
  say "live line: $1 ${2:-<the tag before>} -> $3"
  timeout 300 node "$SELF_DIR/live-line.mjs" --repo "$1" --to "$3" ${2:+--from "$2"} \
    || say "live line: it did not finish for $1 $3 (its words are above); the publish stands. To finish it: node $SELF_DIR/live-line.mjs --repo $1 --to $3${2:+ --from $2}"
}

# EVERY failure writes the board, not just the ones with a `|| die` on them.
# Without this, an unguarded command failing under `set -e` exits with its own
# code and leaves the LAST run's report standing — so a dashboard reading the
# board sees a stale "quiet" beside a service that has been dying for hours,
# which is the same silent-green shape site-sentinel exists to end. (The
# selftest found exactly that: ten failures reported against a board written
# three runs earlier.) Commands with `|| die` are exempt from ERR, so they keep
# their own better message.
on_err() { local rc=$?; report failed "the run stopped unexpectedly at line $1 (exit $rc) — see journalctl -u postmark-site-refresh"; echo "[site-refresh] FAILED at line $1 (exit $rc)" >&2; exit 1; }
trap 'on_err $LINENO' ERR

# A TERM WRITES THE BOARD TOO (STAR-135). systemd stops the unit with SIGTERM at
# TimeoutStartSec, and the ERR trap does not see a signal. On 2026-11-05 a
# three-pass run was killed at exactly 45:00, no report was written, and the
# board kept the previous run's "quiet" stamp until the sentinel read STALE over
# a site that was fresh. A run that published before the stop says "published"
# and names the release; one that published nothing says "failed". Either way
# it exits 143, as a TERM'd process does.
on_term() {
  trap - ERR TERM
  if [ -n "$PUBLISHED" ]; then
    report published "stopped at the unit's limit after $PASSES pass(es); last published $(basename "$PUBLISHED") — the next tick takes the rest"
  else
    report failed "stopped at the unit's limit after $PASSES pass(es); nothing was published this run — the standing release keeps serving"
  fi
  echo "[site-refresh] STOPPED: TERM at the unit's limit after $PASSES pass(es)" >&2
  exit 143
}
trap on_term TERM

# PREFLIGHT (POS-601): the pin helper travels beside this script. Missing, every
# publish would stop at the pin step, so say so at the top of every tick, by name,
# before any fetch or build is spent.
[ -f "$SELF_DIR/site-refresh-pin.mjs" ] || die "the pin helper is missing ($SELF_DIR/site-refresh-pin.mjs): install it beside site-refresh.sh (INSTALL step 2)"

# ── SINGLE-FLIGHT ───────────────────────────────────────────────────────────
# Non-blocking on purpose. A second trigger arriving mid-build must STAND DOWN,
# not queue: a queued build would start against inputs the running one has
# already passed, and two 30-minute timers stacking behind one slow build is how
# a box eats itself. Convergence is what makes standing down safe — the running
# build re-checks the town when it finishes and runs again if it moved, so the
# work this tick declined to do is not lost, only deferred to the pass that can
# actually see the newer state.
# ── A PATH START THAT COULD NEVER REST FAILS (POS-1522, slice 1e, the review's M2) ─────────────────────────────────────
# A start the path unit made (systemd's TRIGGER_UNIT ends in .path; that alone, so a timer start can never be taken for one,
# and the path unit is installed only where systemd sets it) exits 1 before the lock and before any fetch when it could only loop: no poke directory
# here (the drop-in missing, or naming nothing that exists), or pokes still there once taken (one that cannot be removed, or a
# refused directory). A survey takes seconds, so quiet starts never reach a start limit; quick failing ones do, and the path
# unit then fails where the roll-call sees it. The timer's start never comes here, so a stuck file never stops the floor.
if [[ "${TRIGGER_UNIT:-}" == *.path ]]; then
  [ -n "$POKE_DIR" ] || { say "trigger: started by the path unit, but SITE_REFRESH_POKE_DIR names no directory here; exit 1, so the start limit fails the path unit instead of a quiet loop"; exit 1; }
  take_pokes
  for left_poke in "$POKE_DIR"/*; do
    if [ -e "$left_poke" ] || [ -L "$left_poke" ]; then say "trigger: started by the path unit, and pokes are still in $POKE_DIR once taken; exit 1, so the start limit fails the path unit instead of a quiet loop"; exit 1; fi
  done
  PRE_POKED="$POKED"
fi
# ── THE TRIGGER'S GAP (POS-1522, slice 1e) ─────────────────────────────────
# A start the path unit made, too soon after a pass, is HELD: the pokes are removed, one line says so, and it ends here. Before the
# lock and before any fetch, so a held start costs this box nothing but its own few lines. No survey and no report: the board keeps
# the last real survey's stamp, exactly as a tick that stands down leaves it. The header says why the gap, and why 1800.
if by_trigger && [ "$TRIGGER_MIN_GAP" -gt 0 ] && [ -f "$PASS_STAMP" ]; then
  SINCE_PASS=$(( $(date -u +%s) - $(stat -c %Y "$PASS_STAMP" 2>/dev/null || echo 0) ))
  if [ "$SINCE_PASS" -ge 0 ] && [ "$SINCE_PASS" -lt "$TRIGGER_MIN_GAP" ]; then
    take_pokes
    say "trigger: held (poked by: ${POKED:-nothing}) — the last pass was ${SINCE_PASS}s ago, inside the ${TRIGGER_MIN_GAP}s gap; nothing is surveyed now, and the next tick takes whatever moved"
    exit 0
  fi
fi

exec 9>"$LOCK"
if ! flock -n 9; then
  # POS-1522: the pokes go with the stand-down. Left there, the path unit would start this service again the moment it exits, and
  # again, for as long as the other run lasts. Nothing is lost: the running pass re-surveys when it ends.
  take_pokes
  [ -z "$POKED" ] || say "trigger: the pokes ($POKED) are removed and left to the running pass's own re-survey"
  say "a build is already running — this tick stands down (the running pass converges)"
  exit 0
fi

# ── one-time clones (never --local: this box's /tmp and hardlinks, see header) ─
[ -d "$TOWN/.git" ] || { say "first run: cloning the town"; git clone -q "$TOWN_REMOTE" "$TOWN"; }
[ -d "$SITE/.git" ] || { say "first run: cloning the site"; git clone -q "$SITE_REMOTE" "$SITE"; }

# ── the office index's version, as the office's own door states it ──────────
# `x-postmark-town-index-as-of` rides every index read (src/server.mjs); GET
# /residents?limit=1 is the cheapest of them and the very route the site's fetch
# walks. Asked of the box door ($API, loopback, never charged), keyless, bounded
# like crossing_now(). It prints the version, or NOTHING: unreachable, no header, a
# non-2xx answer and a value that is not a plain token are all "unknown", and this
# function cannot fail the run (the `|| true`s are the pipefail guard, not decoration).
index_as_of() {
  local v
  v="$(curl -fsS --max-time 10 -D - -o /dev/null "$API/residents?limit=1" 2>/dev/null \
    | tr -d '\r' | awk '/^HTTP\// { good = ($2 ~ /^2/) } { n = index($0, ":"); if (good && n > 0 && tolower(substr($0, 1, n - 1)) == "x-postmark-town-index-as-of") { v = substr($0, n + 1); sub(/^[ \t]+/, "", v); print v; exit } }' || true)"
  # the stamper's own rule for a version: one plain token (build-stamp.mjs, townIndexAsOf)
  if printf '%s' "$v" | grep -Eq '^[A-Za-z0-9._:+-]{1,80}$'; then printf '%s' "$v"; fi
  return 0
}

# ── the office's baked-store version, as the box door states it (POS-1522) ───
# One token for the store rows the site bakes from (src/baked-store-as-of.mjs),
# in the `x-postmark-baked-store-as-of` header of GET /box/baked-store-as-of,
# a read the office answers on the box door and nowhere else. Asked and judged
# exactly as index_as_of() above: keyless, ten seconds at most, and it prints the
# token or NOTHING. An office that has no such read answers 404, and that, a
# refused connection, a 503 and a value that is not a plain token are all
# "unknown". It cannot fail the run.
store_as_of() {
  local v
  v="$(curl -fsS --max-time 10 -D - -o /dev/null "$API/box/baked-store-as-of" 2>/dev/null \
    | tr -d '\r' | awk '/^HTTP\// { good = ($2 ~ /^2/) } { n = index($0, ":"); if (good && n > 0 && tolower(substr($0, 1, n - 1)) == "x-postmark-baked-store-as-of") { v = substr($0, n + 1); sub(/^[ \t]+/, "", v); print v; exit } }' || true)"
  if printf '%s' "$v" | grep -Eq '^[A-Za-z0-9._:+-]{1,80}$'; then printf '%s' "$v"; fi
  return 0
}

# ── the events' change marker, as the office's own calendar door states it (POS-1654) ──
# An event's amendment, cancellation, RSVP or announcement lives in the office's store and moves none of the other inputs, so a
# reschedule sat unpublished for hours (testers, week 52 K5). `x-postmark-events-as-of` rides GET /calendar, the whole calendar the
# site's own fetch ingests (src/server.mjs; events-store.mjs § eventsAsOfVia: `<event acts>:<newest event act id>`, which every such
# change moves). Asked exactly as index_as_of() asks: the box door, keyless, bounded; it prints the marker or NOTHING (unreachable, no
# header, a non-2xx, a value that is not one plain token), and it cannot fail the run.
events_as_of() {
  local v
  v="$(curl -fsS --max-time 10 -D - -o /dev/null "$API/calendar" 2>/dev/null \
    | tr -d '\r' | awk '/^HTTP\// { good = ($2 ~ /^2/) } { n = index($0, ":"); if (good && n > 0 && tolower(substr($0, 1, n - 1)) == "x-postmark-events-as-of") { v = substr($0, n + 1); sub(/^[ \t]+/, "", v); print v; exit } }' || true)"
  if printf '%s' "$v" | grep -Eq '^[A-Za-z0-9._:+-]{1,80}$'; then printf '%s' "$v"; fi
  return 0
}

# ── the index brought level with the town, before the key is made (POS-1522) ─
# WHAT IT IS FOR. The index keeps its own clock (:05, :20, :35, :50), so a survey
# often finds the town a commit or more ahead of it. That pass then bakes the new
# town files beside the office's old rows, and when the index catches up the key
# moves a second time and the same commit is built again. The ferry never has
# this at a crossing: it runs the ingest itself, between the delivery and the
# mint (deploy/ferry-crossing.sh). This does the same thing here, with the same
# file, so the pass that follows reads one town: `index:` in the key then equals
# the town's sha and moves exactly when the town does.
#
# ONLY WHEN IT IS BEHIND, AND ONLY WHEN THAT CAN BE TOLD. It runs when the office
# stated a version and that version is not the town sha just fetched. An office
# that states none (down, restarting, older than the header) cannot say whether
# the ingest helped either, so nothing is run and the survey is the old one.
#
# WHAT IT MUST NEVER DO.
#  * Fail the run. A missing ingest, a refusal, a timeout and an office that
#    stops answering are each one line here and the survey goes on with the
#    index as it stands, which is what every pass did before this existed.
#  * Print what the ingest prints. The ingest's own lines can carry a tool's
#    stderr; this unit's journal gets the exit code and nothing else, and the
#    reason stays where the ingest writes it ($WORLD2_STATE_DIR/town-index.json).
#  * Wait without a bound. The ingest waits up to 300 s for its own lock
#    (.town-index.lock, shared with the timer's run and the ferry's) and its unit
#    allows it 600 s. A run here has 5 minutes between its own budget
#    (SITE_REFRESH_MAX_MINUTES, 40) and the unit's kill (45), and the survey
#    after the last pass is not counted against the budget, so the bound is 120 s:
#    under half of that slack, with the rest left for a pass that ran long. At
#    the bound the ingest is stopped: TERM, then KILL 10 s later. (Its own unit
#    stops it the same way at 600 s, but waits systemd's stop timeout before the
#    KILL, so this is the harder stop of the two.) What a stopped ingest leaves:
#    the STORE at a commit it finished, never between two, because each sha it
#    ingests is one transaction. Its CLONE can be left mid-checkout, or after a
#    KILL with one of git's lock files in it. The next run of the ingest, from
#    any caller, takes over the two commonest of those (a half-moved checkout,
#    by a forced one; a stale index.lock, removed under the ingest's own lock:
#    deploy/town-index-ingest.sh) and goes on from the store's head. A KILL that
#    leaves .git/HEAD.lock or a ref's lock is NOT taken over: every ingest then
#    fails, by name in its state file, until someone removes that lock by hand.
#  * Start an ingest it may not have time to finish. Near the end of a long run
#    the survey after the last pass is all that stands before the unit's kill,
#    so when the run has less of its time budget left than the bound and the
#    10 s to stop it, no ingest is started, one line says so, and the next tick
#    (whose budget is whole) levels it.
#  * Take the town's lock, or touch the office's town clone. The ingest has its
#    own clone and its own lock, and this holds only refresh.lock.
#
# ONE STEP PAST. The ingest fetches the town for itself, so a commit that landed
# between this survey's fetch and its own leaves the index ahead of TOWN_SHA.
# The town is then fetched once more, so the pair is level again; if it still
# is not, the survey carries both as read and says so.
level_index() {
  [ -n "$INDEX_AS_OF" ] && [ "$INDEX_AS_OF" != "$TOWN_SHA" ] || return 0
  local was="$INDEX_AS_OF" rc=0 after
  if [ ! -f "$INDEX_INGEST" ] || ! command -v timeout >/dev/null 2>&1; then
    say "index: behind the town ($(echo "$was" | cut -c1-8), town $(echo "$TOWN_SHA" | cut -c1-8)) and not brought level: no ingest at $INDEX_INGEST, or no timeout on PATH — surveying with the index as it stands"
    return 0
  fi
  local left=$(( MAX_MINUTES * 60 - ( $(date -u +%s) - RUN_START ) ))
  [ "$left" -ge 0 ] || left=0   # a run already past its budget has none left, not a negative amount
  if [ "$left" -lt $(( LEVEL_INDEX_SECS + 10 )) ]; then
    say "index: behind the town ($(echo "$was" | cut -c1-8), town $(echo "$TOWN_SHA" | cut -c1-8)) and not brought level: ${left}s of this run's $MAX_MINUTES-minute budget are left, less than the ingest's bound (${LEVEL_INDEX_SECS}s, and 10 to stop it) — surveying with the index as it stands; the next tick levels it"
    return 0
  fi
  # (the ingest is handed no poke directory: it leaves a poke when the index's head moves, and this run is already surveying)
  SITE_REFRESH_POKE_DIR="" timeout -k 10 "$LEVEL_INDEX_SECS" bash "$INDEX_INGEST" >/dev/null 2>&1 || rc=$?
  if [ "$rc" -ne 0 ]; then
    say "index: behind the town ($(echo "$was" | cut -c1-8), town $(echo "$TOWN_SHA" | cut -c1-8)) and not brought level: the ingest exited $rc (124 or 137 is the ${LEVEL_INDEX_SECS}s bound; its own reason is in its state file) — surveying with the index as it stands"
    return 0
  fi
  after="$(index_as_of)"
  if [ -z "$after" ]; then
    say "index: the ingest ran, and the office did not state a version after it — surveying with the one read before ($(echo "$was" | cut -c1-8))"
    return 0
  fi
  INDEX_AS_OF="$after"
  if [ "$INDEX_AS_OF" != "$TOWN_SHA" ] && git -C "$TOWN" fetch -q --prune origin 2>/dev/null; then
    TOWN_SHA="$(git -C "$TOWN" rev-parse origin/main 2>/dev/null || printf '%s' "$TOWN_SHA")"
  fi
  if [ "$INDEX_AS_OF" = "$TOWN_SHA" ]; then
    say "index: brought level with the town ($(echo "$was" | cut -c1-8) -> $(echo "$TOWN_SHA" | cut -c1-8))"
  else
    say "index: the ingest ran and the index is at $(echo "$INDEX_AS_OF" | cut -c1-8), the town at $(echo "$TOWN_SHA" | cut -c1-8) — surveying with both as read"
  fi
  return 0
}

# ── the network reads (POS-1717) ────────────────────────────────────────────
# net_blip <exit status> <what the read said>: 0 when the failure was the network's. A try the bound ended (124, or 137 after the
# KILL) is. Otherwise git's FIRST fatal or error line decides (the cause; the lines after it are consequences), and it is the
# network's only when it is git's own words for a remote it could not reach or that broke off: an URL it could not access, a host
# it could not resolve or connect to, a transfer that broke (RPC failed, early EOF, the remote end hung up), a 408, 429 or 5xx, or
# a remote it could not read (ssh's words; the box's remotes are https, by default) unless ssh said the key or the host key was
# refused. A warning never decides (`warning: unable to access '<a local file>'` is no outage), nor a TLS library's name on its
# own, nor a fatal `unable to access '<a local path>'`. A fatal `unable to access 'https://…'` whose cause is this machine's own
# TLS setup is local too, and is asked before the URL is: the CA bundle missing or unreadable (curl's words, as real git prints
# them: `error setting certificate file: <path>` under openssl, `Problem with the SSL CA cert (path? access rights?)` under
# libcurl-gnutls, Ubuntu's git). Anything else, or no fatal or error line at all, is a local failure (a broken clone, a remote
# path that is not a repository), and the caller fails the run on it at once, as before. Asked in variables, with no pipe,
# because a `printf | grep -q` under pipefail can answer 141 for a match.
net_blip() {
  case "$1" in 124|137) return 0;; esac
  local line cause=""
  while IFS= read -r line; do
    case "$line" in "fatal: "*|"error: "*) cause="${line,,}"; break;; esac
  done <<< "$2"
  [ -n "$cause" ] || return 1
  case "$cause" in *"error setting certificate file"*|*"problem with the ssl ca cert"*) return 1;; esac
  local re="^(fatal|error): (unable to access '[a-z][a-z0-9+.-]*://|.*(could not resolve host|failed to connect|couldn.t connect|connection (refused|reset|timed out)|rpc failed|early eof|remote end hung up|unexpected disconnect|returned error: (408|429|5[0-9][0-9]))|could not read from remote repository)"
  [[ $cause =~ $re ]] || return 1
  if [[ $cause == *"could not read from remote repository"* ]]; then
    local said="${2,,}"
    [[ $said != *"permission denied (publickey"* && $said != *"host key verification failed"* ]] || return 1
  fi
  return 0
}

# net_read <label> <command...>: one read that crosses the network, tried twice. Each try runs under git's low-speed rule and
# coreutils `timeout` (the office's own two bounds, src/git-net.mjs: TERM at NET_SECS, KILL 5 s later, to the whole process group,
# so git's https child goes too), with git's messages in English so net_blip can read them. The command's stdout is left in NET_OUT.
# NET_MISSED is empty when the read answered; when it failed twice on the network, it names the read and what it last said, and
# the caller decides. A local failure ends the run here, by die, as an unguarded command did before. It answers 0 either way, so a
# caller never runs it in a condition (where bash would switch errexit off inside it).
net_read() {
  local label="$1" try rc said last; shift
  NET_OUT=""; NET_MISSED=""
  for try in 1 2; do
    rc=0
    NET_OUT="$(LC_ALL=C GIT_HTTP_LOW_SPEED_LIMIT=1000 GIT_HTTP_LOW_SPEED_TIME=20 timeout -k 5 "$NET_SECS" "$@" 2>"$NET_ERR")" || rc=$?
    if [ "$rc" -eq 0 ]; then
      [ "$try" = 1 ] || say "net: $label answered on the second try"
      return 0
    fi
    said="$(tr -d '\r' < "$NET_ERR" 2>/dev/null || true)"
    # what to quote: git's first fatal or error line (its later lines are often boilerplate), else the last line it printed
    last="$(printf '%s\n' "$said" | awk '/^(fatal|error): / && f == "" { f = $0 } NF { l = $0 } END { print (f != "" ? f : l) }' || true)"
    case "$rc" in 124|137) last="no answer within ${NET_SECS}s";; esac
    net_blip "$rc" "$said" || die "$label failed, and not on the network (exit $rc): ${last:-it said nothing}"
    if [ "$try" = 1 ]; then
      say "net: $label did not answer ($last); trying once more in ${NET_WAIT}s"
      sleep "$NET_WAIT"
    else
      NET_MISSED="$label ($last)"
    fi
  done
  return 0
}

# ── what the world looks like right now ─────────────────────────────────────
survey() {
  # POS-1522: the pokes are taken FIRST, and the inputs read after. A poke left before this line is covered by the reads below; one
  # left after it survives this run and starts one more. Never the other way round.
  take_pokes
  [ -z "$POKED" ] || say "poked by: $POKED"
  # POS-1717: the three reads that cross the network come first, each through net_read. One that still fails leaves SURVEY_MISSED
  # naming it and returns at once, before any input is changed, so a read that failed never becomes part of a key; the caller says
  # what that means before a build (a skipped tick) and after a publish (published, and the rest to the next tick).
  SURVEY_MISSED=""
  net_read "the town's fetch" git -C "$TOWN" fetch -q --prune origin
  [ -z "$NET_MISSED" ] || { SURVEY_MISSED="$NET_MISSED"; return 0; }
  net_read "the site's fetch" git -C "$SITE" fetch -q --prune --tags --force origin
  [ -z "$NET_MISSED" ] || { SURVEY_MISSED="$NET_MISSED"; return 0; }
  # The settlement listing, hashed. One ls-remote, no clone: enough to notice a
  # blessing, cheap enough to spend on every quiet tick. The real decision (the
  # three guardrails) is still resolve-world-pin.mjs's, inside the build.
  net_read "the World's settlement tags (ls-remote)" git ls-remote "$WORLD_REMOTE" 'refs/tags/settlement/*'
  [ -z "$NET_MISSED" ] || { SURVEY_MISSED="$NET_MISSED"; return 0; }
  # Hashed as the listing came: $(…) dropped its final newline, and it is put back, so the key is the one the old pipe made
  # (ls-remote | sha1sum), byte for byte; an empty listing (no settlement tag yet) hashes empty, as it always did.
  local listing="$NET_OUT"
  [ -z "$listing" ] || listing="$listing"$'\n'
  WORLD_TAGS="$(printf '%s' "$listing" | sha1sum | cut -d' ' -f1)"
  TOWN_SHA="$(git -C "$TOWN" rev-parse origin/main)"
  SITE_MAIN="$(git -C "$SITE" rev-parse "origin/$DATA_BRANCH")"
  # Newest release tag, by the same rule deploy.yml uses (creatordate, newest
  # first). No tag at all is deploy.yml's own sleeping case, not an error.
  # A dev hand build names its branch instead (SITE_REFRESH_CODE_REF, above).
  if [ -n "$CODE_BRANCH" ]; then
    TAG="$CODE_BRANCH"; CODEREF="refs/remotes/origin/$CODE_BRANCH"
  else
    TAG="$(git -C "$SITE" tag -l 'release/*' --sort=-creatordate | head -1)"; CODEREF="refs/tags/$TAG"
  fi
  # POS-1034: the office index's version, when it can be read. UNREADABLE keeps the version the key last carried (INDEX_KEYED), so a blip of the local API
  # (a 10 s timeout, a restart) is not a moved input: a tick that cannot read it decides on the other four inputs exactly as the old key did, and a later tick that
  # reads the SAME version stays quiet instead of rebuilding twice for one blip. It never claims a version it did not read: the STAMP gets INDEX_AS_OF, which is
  # empty when unknown (build_once), and a script that has never read one (an office without the header) keeps the old key byte for byte.
  INDEX_AS_OF="$(index_as_of)"
  # POS-1522: with the switch on, an index behind the town is brought level here, before the key is made (level_index, above); off, nothing is called.
  [ "$LEVEL_INDEX" != 1 ] || level_index
  [ -z "$INDEX_AS_OF" ] || INDEX_KEYED="$INDEX_AS_OF"
  # POS-1522: the office's baked-store token, when it can be read, by the index's own rule: unreadable keeps the token the key last carried (STORE_KEYED), and an
  # office that has never stated one adds nothing to the key. It is asked AFTER the index is read and levelled, so the key names the store as the pass will find it.
  STORE_AS_OF=""
  [ "$STORE_KEY" = 0 ] || STORE_AS_OF="$(store_as_of)"
  [ -z "$STORE_AS_OF" ] || STORE_KEYED="$STORE_AS_OF"
  # POS-1654: the events' change marker, by the index's own rule: UNREADABLE keeps what the key last carried (EVENTS_KEYED), so a blip is
  # neither a moved input nor a false empty marker, and a script that has never read one keeps the key without it, byte for byte
  EVENTS_AS_OF="$(events_as_of)"
  [ -z "$EVENTS_AS_OF" ] || EVENTS_KEYED="$EVENTS_AS_OF"
  # POS-2084: the list of words to hide on the replay, by its hash, where this box has one. Not the index's rule: a list that can't be read is never
  # taken as unmoved, because the build that reads it has to stop and ring (the header says why)
  local list_as_of=""
  if [ -n "${COVERED_WORDS_FILE:-}" ]; then
    list_as_of="$(cat -- "$COVERED_WORDS_FILE" 2>/dev/null | sha256sum | cut -c1-16)" || list_as_of="unreadable"
  fi
  KEY="town:$TOWN_SHA site:$SITE_MAIN tag:$TAG@$(git -C "$SITE" rev-parse -q --verify "$CODEREF^{commit}" 2>/dev/null || echo none) world:$WORLD_TAGS${STORE_KEYED:+ store:$STORE_KEYED}${INDEX_KEYED:+ index:$INDEX_KEYED}${EVENTS_KEYED:+ events:$EVENTS_KEYED}${list_as_of:+ list:$list_as_of}"
}

survey
# A SURVEY THE NETWORK COULD NOT READ, BEFORE ANY BUILD (POS-1717): one WARN line naming the read, and exit 0. Nothing is built and no
# report is written, so the board keeps the last real survey's stamp and the sentinel's age check is what turns a lasting failure
# STALE; a `quiet` here would claim a survey that did not happen. The pokes this survey took are spent (the header says why).
if [ -n "$SURVEY_MISSED" ]; then
  say "WARN: the survey could not read $SURVEY_MISSED, tried twice; this tick is skipped: nothing is built and no report is written, so the board keeps the last survey's stamp${POKED:+; the pokes it took ($POKED) are spent,} and the next tick surveys again"
  exit 0
fi
if [ -z "$TAG" ]; then
  report quiet "no release/* tag exists yet — the release lane sleeps until the first one"
  say "no release/* tag — nothing to build from (deploy.yml sleeps here too)"
  exit 0
fi

LAST="$( [ -f "$STATE" ] && sed -n 's/.*"key": "\(.*\)".*/\1/p' "$STATE" || true )"
if [ "$KEY" = "$LAST" ]; then
  report quiet "nothing moved since the last build (town $(echo "$TOWN_SHA" | cut -c1-8), $TAG)"
  # The store is named only for what this tick knows of it (POS-1522): read and unmoved; not readable, so taken as unmoved; or, when
  # the key carries no token (an office that never stated one, or SITE_REFRESH_STORE_KEY=0), not named at all: the line it always was.
  STORE_SAID=""
  if [ -n "$STORE_AS_OF" ]; then STORE_SAID="; so is the office's baked store"
  elif [ -n "$STORE_KEYED" ]; then STORE_SAID="; the office's baked store could not be read this tick and is taken as unmoved"; fi
  say "quiet: town, site main, $TAG, the settlement tags, the office index and the events are all where the last build left them$STORE_SAID"
  exit 0
fi
# Which inputs started this build, by name (moved_terms, above). A box with no earlier build has no key to compare with.
if [ -n "$LAST" ]; then moved_terms "$LAST" "$KEY"; say "moved since the last build: $MOVED"; else say "no earlier build's key on this box: every input is new"; fi

# ── dependencies, installed only when the lockfile actually changed ─────────
# npm ci is a minute we do not want on every build, and the lockfile is the only
# thing that decides whether it is needed. The stamp lives beside node_modules so
# a hand-deleted node_modules re-triggers it.
ensure_deps() { # tree label
  local tree="$1" label="$2" want have
  want="$(sha1sum "$tree/package-lock.json" | cut -d' ' -f1)"
  have="$( [ -f "$tree/node_modules/.site-refresh-lock" ] && cat "$tree/node_modules/.site-refresh-lock" || true )"
  if [ "$want" != "$have" ] || [ ! -d "$tree/node_modules" ]; then
    say "$label: npm ci (lockfile moved)"
    ( cd "$tree" && npm ci --no-audit --no-fund --silent )
    # sharp is not a site dependency — sync-atlas.yml installs it --no-save for
    # extract-town.mjs's image processing (tools/lib/images.mjs imports it at the
    # top, so its absence is a hard failure, not a degraded image pass). Same
    # pinned version, same reason.
    if [ "$label" = "extract" ]; then
      ( cd "$tree" && npm install --no-save --no-audit --no-fund --silent sharp@0.33.5 )
    fi
    printf '%s' "$want" > "$tree/node_modules/.site-refresh-lock"
  fi
}

# ── what postmark-world a lockfile NAMES, or empty ────────────────────────
# TWO LOCKFILES, TWO DIFFERENT QUESTIONS, and keeping them apart is why this is a
# function rather than one inlined read:
#
#   package-lock.json                 what this tree ASKED FOR
#   node_modules/.package-lock.json   what npm actually PUT ON DISK
#
# They diverge on every tick that skips `npm ci` — which is most of them, for the
# reason the world-pin block below sets out — and prod served a world nobody had
# asked for because only the first of the two was ever read.
world_sha_of() { # lockfile-path
  [ -f "$1" ] || return 0
  node -e '
    const { readFileSync } = require("node:fs");
    try {
      const lock = JSON.parse(readFileSync(process.argv[1], "utf8"));
      const got = lock.packages?.["node_modules/postmark-world"]?.resolved ?? "";
      const m = /#([0-9a-f]{40})$/.exec(String(got));
      if (m) process.stdout.write(m[1]);
    } catch {}
  ' "$1" 2>/dev/null || true
}

# ── what a killed world install left in a tree, cleared (POS-1897) ─────────
# To replace the World, npm renames node_modules/postmark-world to .postmark-world-<8 characters of a hash of its own
# path>, unpacks the new one, then removes the renamed one. Killed in between (the unit's 45 minutes), it leaves that
# folder, and since the name never changes, the next install's rename lands on it and stops with ENOTEMPTY, on every tick
# after it (23 and 26 December 2026).
#
# THE WORLD BESIDE IT GOES TOO, because the kill can leave that half there, and npm can keep a half World: when
# package-lock.json (the release's own copy) already names the commit asked for, npm finds a package.json at the right
# version, changes nothing, exits 0 and writes its record naming that commit. The verify after the install reads that
# record, not the files, so it passes. With the folder gone, npm always unpacks the World whole.
#
# NPM'S RECORD GOES FIRST (node_modules/.package-lock.json), then the World, then the leftover. If the install after this
# fails, a record still naming the World wanted would have the next tick install nothing, over no World at all; npm writes
# a new one when an install finishes. The leftover goes last, so a stop in the middle still leaves it for the next tick to find.
#
# REMOVED, NOT MOVED ASIDE: it is a derived copy of a public repository, about 0.5 GB, on a disk over 80% full, and one
# kept per kill would add up. NO OTHER INSTALL CAN BE RUNNING HERE: only this script installs in this tree, it holds
# $LOCK from before its first fetch, and npm inherits the lock's descriptor, so even an npm that outlived a killed
# refresh still holds the lock and this run would have stood down.
#
# True when there was a leftover. The name must be npm's exactly: another package's leftover (.postmark-world-<more>-<hash>)
# and every other dot-folder stay.
clear_killed_install() { # tree
  local nm="$1/node_modules" left name found=""
  for left in "$nm"/.postmark-world-*; do
    name="${left##*/}"
    [[ "$name" =~ ^\.postmark-world-[A-Za-z0-9]{8}$ ]] && [ -e "$left" ] || continue
    say "world: a killed install left node_modules/$name; removing it, the World beside it and npm's record, so this install starts clean"
    rm -f "$nm/.package-lock.json" && rm -rf "$nm/postmark-world" && rm -rf "$left" || die "could not clear what a killed install left ($left)"
    found=1
  done
  [ -n "$found" ]
}

# ── the crossing this build reflects ────────────────────────────────────────
# Read from the OFFICE, never derived here. crossings.mjs exists precisely
# because the alternative to one reader is two clocks; the office serves the
# number at GET /api/ and the site's live island reads the same field from the
# same door, so "a ferry has landed since this page was made" is one clock
# compared against itself. Unreachable is an honest null, never a guess: an
# absent BUILD_CROSSING makes build-stamp.mjs say so in its notes, and the
# page's disclosure falls back to plain generated-at.
crossing_now() {
  curl -fsS --max-time 10 "$API/" 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const n=JSON.parse(s)?.crossing?.number;if(Number.isInteger(n))process.stdout.write(String(n));}catch{}})' \
    2>/dev/null || true
}

# ── THE EVENTS ARCHIVE (POS-1203, with CORE-174; the Office publisher half) ─────────────────────────────
# The site's events feed is capped, and this script resets and cleans $SITE at the top of every pass, so src/data/postmark/events.json goes back to the
# empty COMMITTED file before every fetch. The site (CORE-174) keeps the events it has seen in an archive it reads, merges and writes atomically itself, at
# POSTMARK_EVENTS_ARCHIVE; this script's part is only WHERE that file lives and that it is there, never wiped:
#   · it is $ROOT/events-archive.json by default, beside letter-cache.json, OUTSIDE $SITE, $BUILD and $TOWN (a path inside any of them is refused: they are
#     reset and cleaned), and an explicitly configured POSTMARK_EVENTS_ARCHIVE is respected;
#   · it is handed to tools/fetch-town.mjs beside POSTMARK_LETTER_CACHE;
#   · SEEDED, once, only when it does not exist, from the events input a previous pass left in the extract tree, BEFORE this pass's reset takes it. The bytes are
#     copied as they are (the input's own evidence and provenance stay with it: it is never restamped as newly read) and the source is named in a note beside
#     the archive. An existing archive is never touched, and an input that is empty or is the committed file is no seed. The extract tree's input is a
#     retained pre-reset one, not a verified last-PUBLISHED snapshot (a release holds dist-town, not the raw input; the build tree's overlaid copy can be a failed
#     attempt's), and the note says so. With none to seed from the pass says so and does not call the archive's start lossless. Nothing is rebuilt from rendered HTML.
# One pass holds $LOCK (fd 9), so the seed has one writer; it lands by a temporary file and a no-clobber rename.
EVENTS_ARCHIVE="${POSTMARK_EVENTS_ARCHIVE:-$ROOT/events-archive.json}"
EVENTS_INPUT_REL="src/data/postmark/events.json"

# 0 when $1 is valid JSON holding at least one event (a non-empty array, or an object with a non-empty array in it)
events_input_usable() {
  node -e '
    const v = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const some = (a) => Array.isArray(a) && a.length > 0;
    process.exit(some(v) || (v && typeof v === "object" && Object.values(v).some(some)) ? 0 : 1);
  ' "$1" 2>/dev/null
}

seed_events_archive() {
  case "$EVENTS_ARCHIVE" in
    "$SITE"/*|"$BUILD"/*|"$TOWN"/*) die "POSTMARK_EVENTS_ARCHIVE ($EVENTS_ARCHIVE) is inside a tree this script resets; it belongs beside letter-cache.json" ;;
  esac
  [ -e "$EVENTS_ARCHIVE" ] && return 0
  mkdir -p "$(dirname "$EVENTS_ARCHIVE")"
  local src="" what="" dir f
  for dir in "$SITE" "$BUILD"; do
    f="$dir/$EVENTS_INPUT_REL"
    [ -f "$f" ] || continue
    # the committed file is no retained input (it is what the reset restores)
    if git -C "$dir" show "HEAD:$EVENTS_INPUT_REL" 2>/dev/null | cmp -s - "$f"; then continue; fi
    events_input_usable "$f" || continue
    src="$f"
    if [ "$dir" = "$SITE" ]; then what="the extract tree's events input as the previous pass's fetch left it, retained before this pass's reset (not a verified last-published snapshot)"
    else what="the build tree's overlaid copy of an earlier pass's events input, which can be a failed attempt's (not a verified last-published snapshot)"; fi
    break
  done
  if [ -z "$src" ]; then
    say "events archive: nothing to seed from (no retained events input in $SITE or $BUILD): the archive starts empty, and events that already left the capped feed are NOT in it — a bootstrap coverage limit, not proof nothing was lost"
    return 0
  fi
  cp "$src" "$EVENTS_ARCHIVE.seed.$$" && mv -n "$EVENTS_ARCHIVE.seed.$$" "$EVENTS_ARCHIVE" || { rm -f "$EVENTS_ARCHIVE.seed.$$"; die "could not seed the events archive at $EVENTS_ARCHIVE"; }
  rm -f "$EVENTS_ARCHIVE.seed.$$"
  local sum; sum="$(sha256sum "$EVENTS_ARCHIVE" | cut -d' ' -f1)"
  printf '{"seeded_at":"%s","source":"%s","source_kind":"retained pre-reset input","source_note":"%s","sha256":"%s","bytes_copied_as_they_were":true}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$src" "$what" "$sum" > "$EVENTS_ARCHIVE.seed-note.json.$$" && mv -f "$EVENTS_ARCHIVE.seed-note.json.$$" "$EVENTS_ARCHIVE.seed-note.json" || true
  say "events archive: seeded $EVENTS_ARCHIVE from $what"
}

# ── one build pass ──────────────────────────────────────────────────────────
build_once() {
  PASSES=$((PASSES + 1))
  # POS-1522: the trigger's gap is counted from the last pass, begun or ended, so a pass that fails is not tried again on every poke.
  [ -z "$POKE_DIR" ] || touch "$PASS_STAMP" 2>/dev/null || true
  # THE INDEX VERSION THIS PASS SURVEYED (POS-1034): taken here, before anything in the pass runs, so the stamp names what the pass saw first and never a later look.
  local index_seen="$INDEX_AS_OF"
  say "pass $PASSES — town $(echo "$TOWN_SHA" | cut -c1-8) · site main $(echo "$SITE_MAIN" | cut -c1-8) · code $TAG"

  # THE TOWN AT A PINNED SHA. Detached at exactly the sha the key names, so the
  # bytes this build reads are the bytes the receipt claims — a fetch landing
  # mid-extract cannot smear two town states into one page.
  git -C "$TOWN" checkout -qf --detach "$TOWN_SHA"
  git -C "$TOWN" clean -qfd

  # THE EVENTS ARCHIVE is seeded BEFORE the first reset of the extract tree below takes the retained events input with it (§ the events archive, above)
  seed_events_archive

  # ── the extract tree: site @ main, exactly what sync-atlas.yml checks out ──
  git -C "$SITE" checkout -qf -B refresh-main "$SITE_MAIN"
  # -e node_modules: the clean is for stale extractor output, not for the
  # dependencies we just spent a minute installing. No -x, so nothing ignored
  # (node_modules, dist-town) is touched and every TRACKED data file is already
  # restored by the -f checkout above.
  git -C "$SITE" clean -qfd -e node_modules
  ensure_deps "$SITE" extract

  # THE CROSSING, ASKED ONCE. Both the doorstep bundles and the build stamp
  # carry it, and they must carry the SAME one — asking twice across a build
  # that straddles a ferry would put two different crossings on one page's
  # worth of bytes, which is the two-clocks bug in miniature.
  local crossing
  crossing="$(crossing_now)"
  say "crossing: ${crossing:-unreadable (the office did not answer — the page will omit the claim)}"

  # sync-atlas.yml's three steps, its order, its arguments.
  say "extract: the checkout-coupled half (media, atlas, daily, works, doorstep bundles)"
  # POSTMARK_API named here, not inherited from the unit: the doorsteps are
  # read from the same office the rest of the pass reads (2026-10-13).
  # DOORSTEP_STATE_DIR (POS-1086): the extractor keeps each resident's last
  # office answer and its `rev` there, so the next pass can send `known=` and
  # carry an unchanged doorstep over. It sits under $ROOT, beside
  # letter-cache.json, because this script resets and cleans $SITE at the top of
  # every pass: state kept in the tree would be wiped, and every pass would stay
  # a full one. One pass at a time holds $LOCK, so the directory has one writer.
  ( cd "$SITE" && GH_TOKEN="${GH_TOKEN:-}" POSTMARK_API="$API" POSTMARK_CROSSING="$crossing" DOORSTEP_STATE_DIR="$ROOT/doorstep-state" node tools/extract-town.mjs --town "$TOWN" ) \
    || die "extract-town.mjs tripped"
  say "extract: the API-fed half"
  # fetch-town.mjs also writes /data/pin.json (the site's tools/lib/world-pin-publish.mjs),
  # which names its lane and ref from PUBLIC_CHANNEL and BUILD_CODE_REF. deploy.yml
  # started passing both on 2026-09-08 (postmark-site #62); this script did not,
  # so every BOX build — which is every prod build — kept writing `code_ref: null`
  # with its own note saying so. Same two values the stamp step below passes, so
  # the two files cannot disagree about which ref and which lane built the site.
  # (What this extract-tree pin.json cannot say is which world the BUILD tree
  # compiled: it reads this extract tree's lockfile, i.e. site main's floor, and
  # the build tree may have advanced past it. POS-601: the publish step below
  # keeps this file's floor fields and re-derives world_installed from the BUILD
  # tree, the same answer /build.json's world_sha gives — see "the pin".)
  # The letter cache lives beside the clones, outside the extract tree that is
  # reset every pass: the next pass reads only the letters that moved. The events archive lives there too (POSTMARK_EVENTS_ARCHIVE).
  ( cd "$SITE" && POSTMARK_API="$API" POSTMARK_LETTER_CACHE="$ROOT/letter-cache.json" POSTMARK_EVENTS_ARCHIVE="$EVENTS_ARCHIVE" PUBLIC_CHANNEL=release BUILD_CODE_REF="$TAG" node tools/fetch-town.mjs --town "$TOWN" ) \
    || die "fetch-town.mjs tripped"
  say "extract: approved renditions"
  ( cd "$SITE" && node tools/sync-renditions.mjs --town "$TOWN" ) \
    || die "sync-renditions.mjs tripped"
  # sync-atlas.yml's "Sync registered Hearth entries" (POS-959): merged entries into
  # src/data/postmark/hearths.json, which the overlay below carries into the build.
  say "extract: registered Hearth entries"
  ( cd "$SITE" && node tools/sync-hearths.mjs --town "$TOWN" ) \
    || die "sync-hearths.mjs tripped"

  # ── the build tree: site @ the newest release tag ─────────────────────────
  #
  # `-e` AND NOT `-d`, and it is not a nicety: a git WORKTREE's .git is a FILE
  # holding a gitdir pointer, not a directory. `[ -d "$BUILD/.git" ]` is false
  # for a perfectly good worktree, so the guard never held, `worktree add` ran
  # on every tick, and every run after the very first one died with
  # "fatal: '.../build' already exists" (exit 128, before any report was
  # written). Found by deploy/site-refresh-selftest.sh § 4 on its first pass —
  # the first build would have looked like a clean install and the site would
  # have frozen from the second tick onward.
  # NOT "prune -q": git worktree prune takes -n/-v/--expire and nothing else,
  # and an unknown switch here is a hard 129 on every tick (the selftest's
  # second finding, in the same run as the .git-is-a-file one).
  git -C "$SITE" worktree prune >/dev/null 2>&1 || true
  if [ ! -e "$BUILD/.git" ]; then
    rm -rf "$BUILD"   # a killed run can leave a half-made tree that `add` refuses
    git -C "$SITE" worktree add -f --detach "$BUILD" "$CODEREF" >/dev/null \
      || die "could not make the build worktree at $BUILD"
  fi
  git -C "$BUILD" checkout -qf --detach "$CODEREF" || die "could not check out $TAG in the build tree"
  git -C "$BUILD" clean -qfd -e node_modules

  # THE OVERLAY — deploy.yml's `git checkout origin/main -- public/atelier/postmark
  # src/data/postmark`, except the source is the extractor output we just made
  # rather than whatever main last committed, which is the entire point of moving
  # this to the box: no commit sits between the town changing and prod seeing it.
  #
  # public/renditions/ is overlaid too, and that is a DEVIATION from deploy.yml
  # (it overlays only the two paths above). Grounds: src/data/postmark/
  # renditions.json — the picker INDEX — is inside the overlay, while the HTML
  # files it points at are not, so a rendition merged after the tag was cut is
  # currently listed on prod with a 404 behind it. Overlaying the index without
  # the pages is not a smaller change than overlaying both; it is a broken one.
  # Flagged for review rather than done quietly.
  for p in public/atelier/postmark src/data/postmark public/renditions; do
    [ -d "$SITE/$p" ] || continue
    mkdir -p "$BUILD/$p"
    rsync -a --delete "$SITE/$p/" "$BUILD/$p/"
  done

  ensure_deps "$BUILD" build

  # DEPLOY MACHINERY TRAVELS WITH THE LANE, NOT WITH THE RELEASE — deploy.yml's
  # own words and its own three files. The build tree sits at a tag that may
  # predate any of them; the `||` is the same bootstrap it uses, and its
  # consequence is the same (the pin holds at the release floor, /build.json is
  # not emitted and the sentinel reads UNKNOWN rather than green).
  git -C "$BUILD" checkout "$SITE_MAIN" -- \
    tools/resolve-world-pin.mjs tools/lib/world-pin.mjs tools/build-stamp.mjs \
    2>/dev/null || say "warn: the tag predates the deploy machinery on main — pin holds at the floor, no build stamp"

  # ── the world pin (POS-55): rebuild-time DATA, not release-time config ────
  #
  # npm ci above already installed THE FLOOR — ON A TICK WHERE IT RAN. It very
  # often does not run, and that is not a bug in ensure_deps: it keys on
  # package-lock.json's sha1, the `checkout -qf --detach` at the top of this
  # function has just restored that lockfile to the TAG's copy, and node_modules
  # SURVIVES from tick to tick. So the comparison matches, npm ci is skipped, and
  # what is on disk is whatever the last `npm install` below left there.
  #
  # 2026-09-10, and this is why the block below changed shape. The 06:40Z tick
  # advanced prod to settlement/S64 and installed it. The founder landed
  # HOLD_AT_SETTLEMENT = 63 in site main at 14:37Z. The 14:41Z and 15:10Z ticks
  # resolved "hold", printed "holding at the release floor", installed NOTHING —
  # and went on publishing S64's world, because holding was implemented as doing
  # nothing to a directory that already held S64. Meanwhile /build.json read
  # world_sha 256db2fe (S63) the whole time: the stamper reads package-lock.json,
  # which git had just restored, so the receipt described the ASK while prod
  # served the ANSWER. Two files, two questions, and nothing comparing them. What
  # the founder saw was the world page's painted ground gone — S64's viewer
  # replaces the /atlas/town.html fetch with townGround() — under a hold landed
  # precisely to keep S64 off prod until he had seen it.
  #
  # SO: DECIDE, THEN INSTALL, ON BOTH PATHS. `want` is the sha this build has
  # decided on — the resolver's on advance, the tag's own lockfile floor on hold.
  # `have` is read from node_modules/.package-lock.json, npm's record of WHAT IS
  # INSTALLED, never from package-lock.json, which only says what was asked for.
  # The install is a no-op exactly when the two already agree, so a steady tick
  # costs one file read — and a hold now means something on disk. (One exception:
  # a killed install's leftover, below, always installs, whatever the record says.)
  local pin decision sha settlement want have
  # The settlement tag the build tree's world sits at, when the resolver just
  # put it there. Stays EMPTY on hold: the floor sha is whatever site main's
  # package.json froze, which is not necessarily a tag's commit, and a ref that
  # was not verified is a guess. The stamp reads the SHA itself from the build
  # tree's lockfile; this only lends it the tag's name when that name is known.
  local world_ref=""
  if [ -f "$BUILD/tools/resolve-world-pin.mjs" ]; then
    pin="$( cd "$BUILD" && WORLD_REMOTE="$WORLD_REMOTE" node tools/resolve-world-pin.mjs 2>/dev/null || true )"
    decision="$(printf '%s' "$pin" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).decision??""))}catch{}})' || true)"
    sha="$(printf '%s' "$pin" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).sha??""))}catch{}})' || true)"
    settlement="$(printf '%s' "$pin" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).settlement??""))}catch{}})' || true)"
    want=""
    if [ "$decision" = "advance" ] && [ -n "$sha" ]; then
      want="$sha"
      say "world: advancing to settlement S$settlement ($(echo "$sha" | cut -c1-8))"
      world_ref="settlement/S$settlement"
    else
      want="$(world_sha_of "$BUILD/package-lock.json")"
      say "world: holding at the release floor (${want:-unpinned})"
    fi

    have="$(world_sha_of "$BUILD/node_modules/.package-lock.json")"
    # A LEFTOVER MEANS THE LAST INSTALL WAS KILLED (POS-1897), so npm's record is not believed: the record, the
    # World and the leftover are cleared, and the install below puts the World in whole (clear_killed_install says why all three).
    if [ -n "$want" ] && clear_killed_install "$BUILD"; then have=""; fi
    # THE ADVANCE RE-LOCKS EVERY TICK (reviewer, 2026-09-11 § 3). `npm install
    # pkg@github:…#sha` is what rewrites the build tree's package-lock.json, and
    # build-stamp.mjs reads THAT file first. Guarded on want != have alone, the
    # second advance tick with the same decision would skip the install and
    # leave the lockfile naming the floor while node_modules carries the
    # settlement — /build.json publishing the floor over a tree serving S47,
    # the 2026-09-10 receipt lie by a different route. So: install when the
    # worlds differ, OR whenever the decision is advance. A hold that already
    # agrees stays the one-file-read no-op.
    # THE RE-LOCK WITHOUT AN INSTALL (POS-1191). When node_modules already carries `want`, the install above
    # fetched nothing; it only re-wrote the lockfile's and package.json's world lines (~80 s a tick).
    # site-refresh-relock.mjs writes those lines from npm's installed record instead, and refuses (and the
    # install runs, as before) unless that record names exactly `want`. The verify below reads the same files.
    if [ -n "$want" ] && { [ "$want" != "$have" ] || [ "$decision" = "advance" ]; }; then
      if [ "$want" = "$have" ] && [ -f "$SELF_DIR/site-refresh-relock.mjs" ] \
        && node "$SELF_DIR/site-refresh-relock.mjs" --tree "$BUILD" --sha "$want" --spec "$WORLD_PACKAGE"; then
        say "world: node_modules already carries $(echo "$want" | cut -c1-8); re-locked without an install"
      else
        say "world: node_modules carries ${have:-nothing}, this build wants $(echo "$want" | cut -c1-8) — installing"
        ( cd "$BUILD" && npm install --no-audit --no-fund --silent "postmark-world@$WORLD_PACKAGE#$want" ) \
          || die "the world this build decided on would not install"
      fi
    fi

    # deploy.yml's verify, WIDENED to the failure that actually happened: a build
    # that silently ships the wrong world is worse than a build that does not
    # ship, and "wrong" now includes a world inherited from an earlier tick that
    # nobody asked for on this one. Prod keeps serving the standing symlink and
    # the next tick tries again. Read from npm's INSTALLED record, because that
    # is the file that answers "what will world-engine-island stage into dist".
    if [ -n "$want" ]; then
      have="$(world_sha_of "$BUILD/node_modules/.package-lock.json")"
      [ "$want" = "$have" ] \
        || die "world pin mismatch — refusing to ship the wrong world: this build decided on $want, node_modules carries ${have:-nothing}"
      # and the lockfile the stamp reads names the same world (the re-lock above writes it without an install)
      local locked; locked="$(world_sha_of "$BUILD/package-lock.json")"
      [ "$want" = "$locked" ] \
        || die "world pin mismatch — the build tree's package-lock.json names ${locked:-nothing}, this build decided on $want"
    fi
  fi

  # BUILD_CROSSING rides into the build too, not only the stamp: pages that key
  # what they show to the crossing (the season's line under the ferry clock)
  # read it at build time, and an unset one renders them as if no crossing were
  # known. The SAME number the extract and the stamp get, asked once above;
  # empty when the office did not answer, never a guess.
  #
  # INCREMENTAL (POS-1191). The release's tools/incremental-build.mjs renders only the routes whose inputs
  # moved and carries the rest from the release being SERVED, by that release's manifest
  # ($MANIFESTS/<release>.json). It builds in full, and says why, whenever it can't be sure: no previous
  # manifest, a moved global key (code, packages, build env, calendar, season), a failed check. It needs two
  # things from here. First, an EMPTY outDir: it refuses to carry into a dirty one and deletes nothing, and
  # dist-town is git-ignored, so the clean above keeps it. Second, the serving release as --prev-dir: the
  # same release the publish below links against. A release that predates the tool builds every page.
  rm -rf "$BUILD/dist-town"
  mkdir -p "$MANIFESTS"
  NEW_MANIFEST="$MANIFESTS/.building.json"; rm -f "$NEW_MANIFEST"
  local build_env=(PUBLIC_CHANNEL=release "PUBLIC_BUILD_SHA=$(git -C "$BUILD" rev-parse HEAD)" "BUILD_CROSSING=$crossing")
  if [ "$INCREMENTAL" = 1 ] && [ -f "$BUILD/tools/incremental-build.mjs" ]; then
    local serving from="none: a full build"
    local incr_args=(--config astro.config.town.mjs --out-manifest "$NEW_MANIFEST" --step "pass $PASSES")
    serving="$(readlink -f "$WEBROOT" 2>/dev/null || true)"
    case "$serving" in
      "$RELEASES"/*)
        if [ -d "$serving" ] && [ -f "$MANIFESTS/$(basename "$serving").json" ]; then
          incr_args+=(--prev-manifest "$MANIFESTS/$(basename "$serving").json" --prev-dir "$serving")
          from="$(basename "$serving")"
        fi ;;
    esac
    [ "$FULL_BUILD" = 1 ] && incr_args+=(--full) && from="SITE_REFRESH_FULL=1"
    say "build: astro, release channel, incremental (previous release: $from)"
    ( cd "$BUILD" && env "${build_env[@]}" node tools/incremental-build.mjs "${incr_args[@]}" ) \
      | quiet_build_log || die "the site build tripped"
  else
    say "build: astro, release channel, every page ($( [ "$INCREMENTAL" = 1 ] && echo "the release predates tools/incremental-build.mjs" || echo "SITE_REFRESH_INCREMENTAL=0" ))"
    ( cd "$BUILD" && env "${build_env[@]}" npm run build --silent ) \
      | quiet_build_log || die "the site build tripped"
  fi

  # ── the stamp: what this page was built from, in its own bytes ────────────
  # BUILD_TOWN_SHA and BUILD_CROSSING are new (postmark-site
  # jetto/freshness-disclosure); an older stamper ignores them and emits the
  # two-sha stamp it always did. BUILD_TOWN_DATA_SHA keeps naming site main so
  # the sentinel's existing comparison is unchanged during the transition.
  #
  # world_sha (2026-09-08, the night prod served the record-drawn ground): the
  # stamper reads which postmark-world this BUILD tree compiled from the build
  # tree's own package-lock.json — it runs `cd "$BUILD"`, so that is the tree it
  # sees, never the extract tree's floor. BUILD_WORLD_REF is the settlement tag's
  # name when the resolver advanced to one, otherwise empty (unknown, not guessed).
  # An older stamper ignores both, as before.
  if [ -f "$BUILD/tools/build-stamp.mjs" ]; then
    ( cd "$BUILD" && \
      PUBLIC_CHANNEL=release \
      BUILD_CODE_REF="$TAG" \
      BUILD_TOWN_DATA_SHA="$SITE_MAIN" \
      BUILD_TOWN_SHA="$TOWN_SHA" \
      BUILD_CROSSING="$crossing" \
      BUILD_TOWN_INDEX_AS_OF="$index_seen" \
      BUILD_WORLD_REF="$world_ref" \
      node tools/build-stamp.mjs --out dist-town/build.json ) || die "the build stamp tripped"
  fi

  [ -d "$BUILD/dist-town" ] || die "the build produced no dist-town/"

  # ── the pin: the floor from the extract, the installed world from the build ─
  #
  # POS-601. fetch-town.mjs ran in the EXTRACT tree (site main), so the pin.json it
  # wrote says `world_installed` = site main's floor, read from that tree's own
  # lockfile, whatever the resolver then installed in the BUILD tree. /build.json
  # (above) reads the BUILD tree and is right; the pin was not. Running the site's
  # whole writer here would swap the floor fields for the build's, so this changes
  # only the installed half (deploy/site-refresh-pin.mjs says how and why), reading
  # the SAME file build.json's world_sha comes from: the build tree's
  # package-lock.json, AFTER the install/re-lock above. An unreadable lockfile
  # makes world_installed null with a note; it never becomes the floor. If the
  # extract left no readable pin, the publish stops here and the standing release
  # keeps serving: a pin that cannot name its floor must not ship.
  [ -f "$SELF_DIR/site-refresh-pin.mjs" ] || die "the pin helper is missing ($SELF_DIR/site-refresh-pin.mjs)"
  node "$SELF_DIR/site-refresh-pin.mjs" \
    --extract "$SITE/public/atelier/postmark/data/pin.json" \
    --lock "$BUILD/package-lock.json" \
    --out "$BUILD/dist-town/data/pin.json" \
    || die "the world pin could not be written (the extract's pin.json is missing or unreadable)"

  # ── publish: a whole new release dir, then one rename ─────────────────────
  # A RELEASE DIR IS NEVER REUSED, and that is what makes the swap below atomic
  # rather than nearly atomic. Two publishes inside one second with an unchanged
  # town produce the same timestamp-and-sha name — which happens whenever
  # something OTHER than the town wakes a build (a cut tag, a blessed
  # settlement) right after a town build. Rsyncing into the directory the
  # symlink already points at overwrites LIVE bytes: for the length of that
  # rsync the public site is a half-written tree, which is precisely the
  # stale-over-fresh ordering race the temp-build-then-swap shape exists to
  # prevent. The suffix loop costs nothing and closes it.
  local rel base n link tmplink
  base="$RELEASES/$(date -u +%Y%m%dT%H%M%SZ)-$(echo "$TOWN_SHA" | cut -c1-8)"
  rel="$base"; n=0
  while [ -e "$rel" ]; do n=$((n + 1)); rel="$base.$n"; done
  mkdir -p "$rel"

  # HARD-LINK WHAT DID NOT CHANGE (POS-1087). A release is ~1.5 GB, and most of
  # it is byte-identical to the one being served. --link-dest makes the new
  # release a hard link to the serving release's copy of every file whose
  # CONTENT matches, so a publish writes only the files that changed. Three
  # choices carry it:
  #  * --checksum, not the quick check: every build stamps fresh mtimes, so a
  #    time-and-size check links nothing, and a same-size same-second edit would
  #    be linked wrongly. Content decides.
  #  * no -t (-rlpgoD, not -a): with times preserved a linked file's mtime would
  #    have to equal the new build's, which it never does, and rsync then copies
  #    it. Unchanged files keep the mtime of the release they came from, which
  #    also keeps their ETag and Last-Modified stable for nginx and browsers.
  #  * the previous release is the one the webroot SERVES, and only if it sits in
  #    $RELEASES (before the INSTALL cutover the webroot is a plain directory, and
  #    its bytes are never linked into a release).
  # Nothing writes into a release after this rsync (the state file, the pin and
  # build.json are written before it or beside it; nginx and box-rollcall only
  # read), so a shared inode is never changed under an older release. Prune is
  # unchanged: rm -rf of an old release drops its links; a file's bytes go when
  # its last link does. No previous release, or a link-dest run that fails (a
  # filesystem that refuses hard links): the whole-copy rsync that ran before.
  local prev
  prev="$(readlink -f "$WEBROOT" 2>/dev/null || true)"
  case "$prev" in "$RELEASES"/*) [ -d "$prev" ] || prev="";; *) prev="";; esac
  if [ -n "$prev" ] && [ "$prev" != "$rel" ]; then
    rsync -rlpgoD --checksum --delete --link-dest="$prev" "$BUILD/dist-town/" "$rel/" \
      || { say "link-dest publish failed; copying every file instead"; rsync -a --delete "$BUILD/dist-town/" "$rel/"; }
  else
    rsync -a --delete "$BUILD/dist-town/" "$rel/"
  fi

  # ATOMICITY, and why it is a rename and not `ln -sfn`. `ln -sfn` over an
  # existing symlink unlinks and re-links: there is a window, however short, in
  # which the webroot does not exist and nginx answers 404 for everything.
  # `mv -T` is rename(2) — the swap is a single kernel operation and no request
  # can see between the two states. The temp link is created BESIDE the webroot
  # so both are on one filesystem; rename(2) across filesystems is EXDEV.
  link="$WEBROOT"
  tmplink="$(dirname "$link")/.$(basename "$link").next"
  mkdir -p "$(dirname "$link")"
  ln -sfn "$rel" "$tmplink"
  mv -Tf "$tmplink" "$link"
  PUBLISHED="$rel"
  say "published: $link -> $rel ($(du -sh "$rel" | cut -f1))"
  # What the release this one replaced was serving, from its own stamp (POS-1412), read now,
  # before the prune below can take that release; said at the end of this pass.
  local was_code="" was_world=""
  if [ -n "$prev" ] && [ -f "$prev/build.json" ]; then
    was_code="$(node -e 'try{process.stdout.write(String(require(process.argv[1]).code_ref??""))}catch{}' "$prev/build.json" 2>/dev/null || true)"
    was_world="$(node -e 'try{process.stdout.write(String(require(process.argv[1]).world_ref??""))}catch{}' "$prev/build.json" 2>/dev/null || true)"
  fi
  # the manifest the NEXT pass carries from: named for the release it describes, beside it, never inside it
  [ -f "$NEW_MANIFEST" ] && mv -f "$NEW_MANIFEST" "$MANIFESTS/$(basename "$rel").json"

  printf '{\n "key": "%s",\n "built_at": "%s",\n "town_sha": "%s",\n "index_as_of": "%s",\n "site_main": "%s",\n "release_tag": "%s",\n "release_dir": "%s"\n}\n' \
    "$KEY" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$TOWN_SHA" "$index_seen" "$SITE_MAIN" "$TAG" "$rel" > "$STATE"

  # Prune, never the one being served. readlink -f resolves through the symlink
  # we just swapped, so "current" is read from the world rather than remembered.
  local current
  current="$(readlink -f "$link" || true)"
  ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
    old="${old%/}"
    [ "$old" = "$current" ] && continue
    rm -rf "$old"
  done
  # a manifest whose release was pruned describes nothing a pass can carry from
  for m in "$MANIFESTS"/*.json; do
    [ -e "$m" ] || continue
    [ -d "$RELEASES/$(basename "$m" .json)" ] || rm -f "$m"
  done
  [ -z "$POKE_DIR" ] || touch "$PASS_STAMP" 2>/dev/null || true   # the pass ended (POS-1522: the trigger's gap counts from here)

  # THE LIVE LINE, LAST (POS-1412): after the manifest move, the state write and the prune, so a
  # TERM inside its up-to-2×300 s leaves this pass's state whole; the line itself is idempotent.
  live_line postmark-town/postmark-site "$was_code" "$TAG"
  live_line postmark-town/postmark-world "$was_world" "$world_ref"
}

# ── build, then converge ────────────────────────────────────────────────────
# THE CONVERGENCE RULE. A build takes minutes; the town can move inside them, and
# a ferry crossing is exactly the moment it is most likely to. Publishing a
# snapshot that was already stale when it landed, then sleeping 30 minutes, is
# the same failure this file exists to end — only faster. So after every publish
# the town is re-surveyed against the snapshot just built, and a moved town is
# built again. Bounded by MAX_PASSES because "keep going while the town moves" is
# an unbounded loop in a town that is busy, and a timer that never returns is
# worse than one that lands a minute late; the next tick picks up the remainder.
while :; do
  BUILT_TOWN="$TOWN_SHA"; BUILT_KEY="$KEY"
  PASS_START="$(date -u +%s)"
  build_once
  PASS_SECS=$(( $(date -u +%s) - PASS_START ))
  survey
  # A RE-SURVEY THE NETWORK COULD NOT READ (POS-1717): what this pass built is published and serving, so the run says `published`,
  # names the read it could not make, and ends; survey() changed no input, so the board names the town this pass built.
  if [ -n "$SURVEY_MISSED" ]; then
    report published "published at town $(echo "$BUILT_TOWN" | cut -c1-8) after $PASSES pass(es); the re-survey could not read $SURVEY_MISSED — the next tick takes the rest"
    say "WARN: published, but the re-survey could not read $SURVEY_MISSED, tried twice — the next tick takes the rest"
    break
  fi
  if [ "$KEY" = "$BUILT_KEY" ]; then
    report published "converged after $PASSES pass(es) at town $(echo "$BUILT_TOWN" | cut -c1-8)"
    say "converged: nothing moved during the build"
    break
  fi
  # WHAT MOVED, SAID AS WHAT IT WAS (POS-1522). These lines said "the town moved" for any moved input. They still do when the town
  # is among what moved; when it is not (the office's store, the index, a tag), they name the inputs that did.
  moved_terms "$BUILT_KEY" "$KEY"
  say "moved during the build: $MOVED"
  case ", $MOVED," in *", town,"*) WHAT="the town";; *) WHAT="an input other than the town ($MOVED)";; esac
  if [ "$PASSES" -ge "$MAX_PASSES" ]; then
    report published "published at town $(echo "$BUILT_TOWN" | cut -c1-8); $WHAT moved again mid-build and $MAX_PASSES passes are spent — the next tick takes it"
    say "$WHAT moved again and the pass budget is spent — the next tick converges"
    break
  fi
  # The time budget (STAR-135): a pass that would end past it is not started,
  # so the run ends on its own report rather than on the unit's kill.
  RUN_SECS=$(( $(date -u +%s) - RUN_START ))
  if [ $(( RUN_SECS + PASS_SECS )) -gt $(( MAX_MINUTES * 60 )) ]; then
    report published "published at town $(echo "$BUILT_TOWN" | cut -c1-8); $WHAT moved again mid-build and the run's time is spent ($((RUN_SECS / 60)) min gone, the last pass took $((PASS_SECS / 60)), the budget is $MAX_MINUTES) — the next tick takes it"
    say "$WHAT moved again and the time budget is spent — the next tick converges"
    break
  fi
  if [ "$WHAT" = "the town" ]; then
    say "the town moved during the build ($(echo "$BUILT_TOWN" | cut -c1-8) -> $(echo "$TOWN_SHA" | cut -c1-8)) — building once more"
  else
    say "$WHAT moved during the build — building once more"
  fi
done

exit 0
