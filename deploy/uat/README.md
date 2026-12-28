# UAT: the frozen release's week of testing, on the Beelink (CORE-160, CORE-165)

**Why it exists.** Darko, 2026-11-22:
- 21:59 EST: "maybe we just need a separate UAT environment. because I do think if dev is frozen, then we can't actually test things out flexibly on dev."
- 22:05 EST: "Yeah, I think a separate UAT makes a lot of sense, and ideally, I think we would try to leverage the UAT box as much as possible to keep the prod box under as little load possible from non-resident operations."

**Where it runs.** Darko, 2026-11-23 08:50 EST: "yeah beelink becomes UAT and heavy work runs, perfect. we paid a lot for the beelink; might as well make use of it". That's town-rig (Ubuntu 24.04.5, 16 cores, 27 GB), which also runs the town's meeps (Letta, as `meepo`). Prod stays on EC2. From w49's freeze (Friday 2026-11-27), the frozen release is tested here, and dev stays flexible (SHIPPING § 2.6).

## What UAT is

UAT is **prod-shaped on purpose**: the repo's own unit files, paths, ports and schedule, and the frozen release's code. What makes it UAT, and keeps it apart from the meeps it shares the box with:

| | prod (EC2) | UAT (town-rig) |
|---|---|---|
| who runs it | `meepo` | **`uat`**, its own system user: not in meepo's group, no right to meepo's home. On town-rig, `meepo` is the meeps' Letta user. |
| size | t3.xlarge, 4 vCPU, 16 GB | **`uat.slice`**: cores 12–15 only (`AllowedCPUs`), `CPUWeight=25` there (the live box has `letta-town` at 1000: CORE-72 step 1, 2026-11-24), 16 GB (`MemoryMax`), no swap. UAT can't use more than four cores. It doesn't own them: nothing keeps a meep or a system job off cores 12–15, and where they meet, the meeps win and UAT yields (see § Open). |
| Node | v22 | Node 22 at `/usr/bin/node`; each unit's PATH puts it first. The meeps' `/usr/local/bin/node` (v25) isn't touched. |
| the store | `world2_dev` (the live record) | `world2_uat`: last night's prod dump, restored and scrubbed (`store-restore-scrub.sh`, `scrub.sql`), read with UAT's own read-only AWS key |
| what it pushes to | GitHub's town, world and notary | local bare stubs in `/srv/uat-stubs` (`stubs.sh`); no GitHub token on it |
| what its ingest reads | GitHub's town and world | the same stubs: `stubs.sh` points the four `/srv/world2-lab/ingest-clones/*` at them, and each unit's `uat.conf` sets `W2_TOWN_URL` and `W2_WORLD_URL`, so a first clone and the blessed tag lookup read them too. On 11-28 the four still had prod's origin, and UAT's clearing ingested prod's live town (CORE-165). |
| what its site bakes | GitHub's town and world | UAT's town and settled world, from the stubs (`stubs.sh` repoints an existing `/srv/postmark-site-refresh/town`; a first clone takes `TOWN_REMOTE` from the site refresh's `uat.conf`). The world pin is resolved against `WORLD_REMOTE` and installed from `WORLD_PACKAGE`, both the world stub, so the map and mark pages show UAT's own settlements (CORE-205). **Still prod's:** the crossings list (postmark-site's `fetchCrossings` reads GitHub's world tags itself). The site's own data layer comes from the frozen train, by the second setting under "The order" below. CORE-165 lists every read. |
| how it's reached | its public address | **a Cloudflare tunnel** (`tunnel.sh`): uat.postmark.town to nginx on 127.0.0.1:8480, behind Access. No public port, DNS record or certificate on the box. |
| units | all | prod's set minus what reaches real people, money or the meeps: the payment watches, the earpiece, the media sweep, the backup, the shadow, the tmp janitor (it deletes *meepo's* `/tmp` files) |
| clock | crossings at 00:00 and 12:00 UTC | the same: the crossing is town law, and its clock is part of what's tested |

It's also where heavy work that shouldn't run on prod's box goes. The POS-1191 build compares ran on the seat house for that reason.

## Darko's steps (credentials and accounts: none of these are the kit's to take)

1. ~~**AWS:** an IAM user that may only list and read the backup bucket.~~ **Done 2026-11-23 09:27 EST** (the key in Darko's vault file; it goes to `/etc/postmark-uat-aws.env`).
2. **Cloudflare:** ~~install `cloudflared` on town-rig~~ (**done 09:30 EST**). Then make the tunnel, with public hostname `uat.postmark.town` → `http://127.0.0.1:8480`, and its **Access application** (who may sign in, like dev's). The tunnel's token goes to Jetto as a file, never pasted.
3. **GitHub:** an OAuth app for `https://uat.postmark.town` (its client id and secret go in `office.env`). **Its callback URL is `https://uat.postmark.town/api/oauth/github/callback`**, with `/api`: the office sends `${PUBLIC_BASE}/oauth/github/callback` and `PUBLIC_BASE` carries `/api` as on prod. It is a GitHub-side setting no script here can check; a wrong one fails sign-in with "redirect_uri not associated with the app".
4. **UAT's own keys,** never copies of prod's: a witness key, the creature seed key, the store role passwords. No Bluesky, PayPal, Stripe or USDC credential, ever.
5. ~~**The scrub review.**~~ **Done 2026-11-27** ("yes to all", on CORE-165's fifteen-line list): every delete and scrub in `scrub.sql` is ruled and its `REVIEWED:` line carries both rulings. `store-restore-scrub.sh` still refuses if an `AWAITING:` line is ever added back. `household_pins.note` and `renamed` stay as they are (he gave no word on them).
6. **Agents reach UAT (Darko, 2026-11-28: "unblock agent access").** In Cloudflare Zero Trust → Access → Applications, a second self-hosted application on `uat.postmark.town`, with exactly these twelve paths (no wildcards) and one policy, Action **Bypass**, Include **Everyone**: `api/mcp`, `api/oauth/register`, `api/oauth/token`, `.well-known/oauth-protected-resource`, `.well-known/oauth-protected-resource/api/mcp`, `.well-known/oauth-authorization-server`, `.well-known/oauth-authorization-server/api`, `.well-known/openid-configuration`, `.well-known/openid-configuration/api`, `api/.well-known/oauth-protected-resource`, `api/.well-known/oauth-authorization-server`, `api/.well-known/openid-configuration`. The more specific path wins over the main UAT application, which keeps gating everything else. `uat-gate-map.conf` lets the same twelve paths, exactly, past the box's own JWT check, and refuses any path with a backslash first (the box is the second lock whatever Cloudflare does with a backslash). The match is exact, so a machine path with a trailing slash (`/api/mcp/`) is refused (403) without a JWT: a connector uses the paths as written. The browser half of the sign-in (`api/oauth/authorize`, `api/oauth/github/callback`, `api/oauth/consent`) stays behind Access, so a tester's agent signs in through the tester's browser, past Access, and only a uat-tester can mint its token. **For testers:** add the connector at `https://uat.postmark.town/api/mcp`; its sign-in opens a browser, which asks for the Access login (GitHub) first, then the town's.

## The order (on town-rig, as root)

```
sudo bash deploy/uat/provision.sh                      # the slice, Node 22, Postgres 16, nginx, the uat user, the marker
sudo bash deploy/uat/stubs.sh main settlement/S<N>     # bare stubs for town, world, notary; the clones point at them
#   the env files from env/*.template (root:root 0600), and /etc/postmark-uat-aws.env from Darko's key
#   the frozen release into /srv/postmark-office, as uat. The FIRST time:
#     sudo -u uat sh -c 'curl -sL https://github.com/postmark-town/postmark-office/archive/<sha>.tar.gz | tar -xz --strip-components=1 -C /srv/postmark-office && cd /srv/postmark-office && PATH=/usr/bin:/bin npm ci'
#   after that: the carry below ("Carrying a release after the first time"), never dev-office-carry.sh's own deploy step
#   then /srv/postmark-office/release.json (as uat), naming the tag and sha carried: /release reads it, and the hydrate
#   takes as_of_office from it (the tree has no .git), without which the world graph is never written to the store:
#     {"tag":"release/<…>","sha":"<full sha>","deployed_at":"<now>","run":null}
#   UAT's own ed25519 keys: /srv/postmark-office/witness-key.pem and stamp-key.pem (openssl genpkey -algorithm
#   ed25519; uat:uat 0600), never prod's
sudo bash deploy/uat/witness-anchor.sh                # UAT's own witness chain: anchor = UAT's witness key, prod's copied chain archived (POS-1215)
sudo bash deploy/uat/store-restore-scrub.sh            # last night's dump -> world2_uat: owners, grants, the release's missing migrations, scrubbed (needs REVIEWED, and no AWAITING)
#   UAT's stamp trust, once UAT has a stamp key of its own: the file and the by-hand drop-ins, DEPLOY.md § "UAT only: the
#   stamp trust binding". The crossing's snapshot verify needs the trust file, so without it units.sh ends red
sudo bash deploy/uat/units.sh --start                  # prod's units as uat in uat.slice, minus the masked set
sudo bash deploy/uat/nginx-uat.sh                      # the vhost, generated from prod's, on 127.0.0.1:8480 behind the gate
sudo bash deploy/uat/tunnel.sh <the tunnel-token file> # the connector; the token never reaches a command line
```

At each freeze: carry the frozen release, run `store-restore-scrub.sh` (a fresh scrubbed copy), and rerun `units.sh` (the unit files ride the release).

**The site follows the same train, in two settings.** `/etc/systemd/system/postmark-site-refresh.service.d/uat-frozen-site.conf` names it twice: `SITE_REFRESH_CODE_REF=train/<week>` for the pages, and `SITE_REFRESH_SITE_BRANCH=train/<week>` for the tools that make their data files. Move both at each freeze, then `systemctl daemon-reload` and start `postmark-site-refresh.service`. With only the first, the data files come from site `main`'s tools, and a page that needs a file only the train makes stops the build (week 54's `meep-law.json`, 26 December 2026). Prod sets neither: its train is in `main` before the tag.

### Carrying a release after the first time

`deploy/dev-office-carry.sh` stages a release well, but its deploy step can't finish here, and that's by design. It deploys as `meepo` and refuses a tree it can't write. `DEPLOY.md` § The one-hand rule then says chown, never sudo, but UAT's tree is `uat`'s (every UAT unit runs as `uat`, and `units.sh` refuses otherwise), so that chown would break UAT. Carry it in four steps instead, from a workstation with the office clone:

1. **Stage:** run the script with `BOX=town-rig DEV_ROOT=/srv/postmark-office DEV_SERVICE=postmark-office DEV_PORT=4380` and the release's ref. It archives the commit to a stage in `/tmp` on the box and writes the stage's `release.json`. Its deploy step then refuses, which is expected. The script writes `"target":"dev"` and a short sha, so rewrite the stage's `release.json` in UAT's shape before step 2: `"tag"`, the full `"sha"`, `"target":"uat"`, `"frozen":true`, and a `"run"` naming the issue. `/release` reads it, and the hydrate takes `as_of_office` from it.
2. **Back up, then sync as `uat`:** tar the tree without `node_modules` into `/root/uat-carry/pre-<sha>/`, with the old `release.json` beside it. Then copy the stage in as `uat` the way the script would: the top-level files without delete, then each top-level directory with delete, skipping `telemetry`, `.github` and `.omc`:
   ```
   sudo -u uat rsync -a --exclude='/*/' <stage>/ /srv/postmark-office/
   for d in <each top-level directory of the stage, less those three>; do sudo -u uat rsync -a --delete <stage>/$d/ /srv/postmark-office/$d/; done
   ```
   If `package-lock.json` changed since the last carry, run `npm ci --omit=dev` as `uat`, with `PATH=/usr/bin:/bin`.
3. **Units:** rerun `sudo bash deploy/uat/units.sh` (without `--start`) whenever the release changed a file under `deploy/`. On the first carry that brings POS-1516, § Switching the ferry over comes first: this step moves the ferry. Read its last line, which says which chain the ferry is on.

   On an existing Testing box, add or update `POSTMARK_SITE_BASE=https://uat.postmark.town` in its `/etc/postmark-office.env` before restarting. Syncing the template does not update that file. Keep `PUBLIC_BASE=https://uat.postmark.town/api` for the OAuth callback and API. After restart, an authorized tester can verify that a successful co-sign links to the Testing resident page, then open the page after the indicated Site rebuild.
4. **Restart and read back:** `sudo systemctl restart postmark-office`, then confirm that `/release` names the tag and the full sha with target `uat`, that the service's start time moved, that `/town` answers 200, that the journal has no warnings, and that the next keep tick succeeds.

A migration the release brings that UAT's store lacks goes in before step 4, by hand as its file's header says. `world2/tools/migrations-landed.mjs` reads it back.

**On a box set up before CORE-165's ingest fix (2026-11-28), run `stubs.sh` once before `units.sh`.** `units.sh` alone points the blessed tag lookup at the stub while an existing ingest checkout still fetches its GitHub origin, and nothing refuses that pair; `stubs.sh` repoints the checkouts first.

**The notary is masked on UAT, on purpose.** Its job is to push a certified snapshot off-box, and nothing from UAT pushes off-box (Wright, CORE-165, 2026-11-24). Its first runs failed only because UAT had no notary checkout, and the fix is not to give it one. Leave it masked.

## Switching the ferry over, once (POS-1516)

**What changes.** Until POS-1516 this box's ferry ran an older chain, held there by a drop-in (`uat-single-hold.conf`), because the crossing's snapshot verify (POS-1320) could not read UAT's stamp trust. It can now, so the box can run the live town's ferry script, `deploy/ferry-crossing.sh`.

**What it doesn't change.** UAT still writes stamps the older way. Its `/etc/postmark-office.env` has no `STAMP_LINES=store`, so the script takes its other branch: the town's own mint, no town-index ingest, and the sandboxed quests. The store's half of a crossing isn't tested here until POS-1972.

**`units.sh` moves the ferry, and does it last.** It first checks that the snapshot unit is right for this box, that its socket is listening and that the trust file is usable. If anything stops it, the ferry stays on the older chain, the script says so, and it ends red. When it moves the ferry, it says that too. So a carry made without reading this is safe. Steps 1 to 3 prove more: a real verify, before the ferry moves.

**When.** After a release carrying POS-1516 is on the box (§ Carrying a release after the first time, steps 1 and 2) and before that carry's `units.sh`. Away from a crossing: not 23:50–00:40 or 11:50–12:40 UTC.

**1. Check the start.** Stop on anything else.
```sh
ls /srv/postmark-office/deploy/uat/postmark-town-verify-snapshot-stamp-trust.conf      # the release carries POS-1516
systemctl is-active postmark-ferry.service postmark-office-keep.service                 # inactive, inactive
sudo -u uat test -r /etc/postmark-uat/stamp-trust.json && echo readable                 # readable
grep STAMP_UAT_TRUST /etc/systemd/system/postmark-ferry.service.d/uat-stamp-trust.conf  # the ferry's own (its mint and ballots): it stays
ls /etc/systemd/system/postmark-town-verify-snapshot.socket.d/uat.conf /etc/systemd/system/postmark-town-verify-snapshot@.service.d/uat.conf
```

**2. The snapshot profile, with its trust.** The ferry isn't touched yet.
```sh
sudo install -m 0644 /srv/postmark-office/deploy/uat/postmark-town-verify-snapshot-stamp-trust.conf /etc/systemd/system/postmark-town-verify-snapshot@.service.d/uat-stamp-trust.conf
sudo systemctl daemon-reload
sudo systemctl start postmark-town-verify-snapshot.socket
systemctl is-active postmark-town-verify-snapshot.socket                 # active
stat -c '%U %a' /run/postmark-town-verify-snapshot.sock                  # uat 600
```

**3. A real verify through it,** on a snapshot of the clean head cut under the lock, as the crossing cuts it. Nothing is written in the town clone.
```sh
sudo -u uat env PATH=/usr/bin:/bin flock -w 300 /srv/postmark-office/town.lock sh -c '
  c=/srv/postmark-office/town-clone
  [ -z "$(git -C "$c" status --porcelain --untracked-files=no)" ] || { echo "the clone is not clean: stop"; exit 1; }
  node /srv/postmark-office/tools/ferry-snapshot.mjs --clone "$c" --commit "$(git -C "$c" rev-parse HEAD)" --dest /srv/postmark-office/crossing-snapshot/tree'
sudo -u uat env PATH=/usr/bin:/bin node /srv/postmark-office/tools/town-tool-sandbox.mjs verify-snapshot --snapshot /srv/postmark-office/crossing-snapshot/tree; echo "exit $?"
```
It must say `✓ stamp-ledger verifies`, then `! handoff: lines 1–… verified under the base key …, lines …–… under the handoff key`, and `exit 0`. If its only complaint is `mints owed … (not a tamper)`, the ledger is behind the mail: let the next keep tick pay it, and do this step again. On anything else, stop and take the first way back. Then clear the snapshot, by name:
```sh
sudo -u uat rm -r /srv/postmark-office/crossing-snapshot/tree
sudo -u uat rm /srv/postmark-office/crossing-snapshot/commit
```

**4. The ferry.**
```sh
sudo bash /srv/postmark-office/deploy/uat/units.sh                       # ends with "THE FERRY MOVED"
systemctl show postmark-ferry.service -p ExecStart -p DropInPaths        # ferry-crossing.sh; no uat-single-hold.conf
systemctl is-enabled postmark-town-verify-snapshot.socket                # enabled
```

**5. A letter that earns a stamp, waiting for the next crossing. This step is required.** A crossing that mints nothing proves nothing about a stamp signed with UAT's key.
- **It earns one** (the town's `STAMPS.md` § From letters) when the sender isn't a meep, it goes to another resident, it's the sender's first to them that day, and the sender's household has earned fewer than 5 stamps from sending that day.
- **Check that it's waiting,** before the crossing: the sender's own `household { read: "mail", view: "pending" }` lists it. A letter put in the town clone as a file shows in `ls /srv/postmark-office/town-clone/WHITE_PAGES/<sender>/outbox/`.

**6. That crossing is the proof.** Afterwards:
- `systemctl show postmark-ferry.service -p Result` says `success`;
- `journalctl -u postmark-ferry` has the letter delivered, and a `[ferry] town lock held … ms` line for `delivery`, for `landing 1.0` and for `quests-seal`;
- its `✓ stamp-ledger verifies` is followed by the `handoff:` line, whose handoff key's range ends later than it did in step 3: that is the new stamp;
- `journalctl -u 'postmark-town-verify-snapshot@*'` says `[town-tool] verify-snapshot: exit 0`;
- the next keep tick is green.

**The way back, before step 4.** The ferry never moved.
```sh
sudo systemctl stop postmark-town-verify-snapshot.socket
sudo rm /etc/systemd/system/postmark-town-verify-snapshot@.service.d/uat-stamp-trust.conf
sudo systemctl daemon-reload
```

**The way back, once the ferry has moved.** It needs nothing kept beforehand: the old drop-in is in the release. The older chain verifies in the clone profile, whose own trust was never touched, and the snapshot socket can stay.
```sh
sudo install -m 0644 /srv/postmark-office/deploy/_archived/postmark-ferry-single-hold.conf /etc/systemd/system/postmark-ferry.service.d/uat-single-hold.conf
sudo systemctl daemon-reload
systemctl show postmark-ferry.service -p ExecStart                       # /usr/bin/flock -w 300 … again
```
`units.sh` moves the ferry again each time it runs to its end, so do this again after any carry until the fault is fixed. A crossing that stopped at its verify has already delivered its mail; the keep tick pays its mints, and the next crossing reads its ballots.

## Detaching one household (POS-1330)

**Why.** Darko, 2026-12-03 (CORE-210/a): "Un-join testers the present way and accept the red record on the test site this week". The option he chose ends: "Rivet builds a detach the check does not trip, on the week 50 train." The present way negates the tester's pins. The pins are also the stamp ledger's identity, so the tester's old welcome lines then fail LAWFUL and UAT's tick mints nothing. `detach-household.sh` un-joins a household and leaves every pin, date, retirement, resident, signed line and the verifier alone. It records the un-join in UAT's own live-attachment overlay (`world2/schema/104_uat_live_attachments.sql`), which UAT's sign-in reads (`src/uat-live-attachments.mjs`) and prod's never does.

**Before it can be used, once (Jetto).** The wrapper checks each of these, and refuses until all hold:
1. **The code.** A release carrying POS-1330 is carried to `/srv/postmark-office`, and `postmark-office.service` has been restarted since. The running sign-in must read the overlay, or a detach would not be honoured.
2. **The schema.** `world2_uat` has migration 104. `store-restore-scrub.sh` applies it to every fresh copy (its probe is in `world2/tools/migrations-landed.mjs`). On the copy UAT holds now, apply it once by hand, as the file's header says, as `world2_owner`. On a database not named `world2_dev`, `office_api` gets SELECT and INSERT on the table and nothing more. On prod's `world2_dev` it gets nothing.
3. **The binding.** The office's `WORLD2_PG_URL` in `/etc/postmark-office.env` is exactly `postgres://office_api:<UAT password>@localhost:5432/world2_uat` (the template's line). The detach writes as that same role, to that same database, and nothing else. The backend's fixed target is `127.0.0.1:5432/world2_uat` as `office_api`. Inside its transaction it reads back from the server that the database is `world2_uat`, that the role is `office_api`, and that the server holds no `world2_dev`.
   - **The clone, lock and code are fixed the same way.** The office's `TOWN_CLONE` must resolve to `/srv/postmark-office/town-clone` (the template's line); the wrapper refuses otherwise. The backend judges that clone, takes `/srv/postmark-office/town.lock`, and runs only as `/srv/postmark-office/tools/uat-detach-household.mjs`. All three are compared by real path, so a symlinked release resolves and a copied tool or another clone is refused. There is no `--town` argument and no lock-path override.
   - **The keep units are readable.** `uat` must be able to ask the local system manager (`/usr/bin/systemctl show`) for `postmark-office-keep.service` and `postmark-office-keep-by-hand.service`. If their state can't be read, every apply refuses.
4. **The box.** The marker (`/etc/postmark-uat/marker`), the `uat` user, and a hostname that is not prod's (`lib.sh`). If `/etc/postmark-uat/stamp-trust.json` is present, `uat` must be able to read it: the ledger check verifies with UAT's trust, as the keep does.

**The order, per household:**
```
sudo bash deploy/uat/detach-household.sh --household <slug> --dry-run
#   names each account (login, id), the residents whose attachment ends, what it would retire (counts only),
#   the ledger check (lines, problems now, none added), and the digest
sudo bash deploy/uat/detach-household.sh --household <slug> --apply --confirm <digest> --note "jetto, CORE-210"
```
`--account <gh_id>` (repeatable) detaches only those accounts of a house that holds several. Without it, every account the house lists is detached. Running it a second time answers `already detached` and changes nothing. Each tester then signs out of UAT and in again, arrives as a newcomer, and can start at J1. When they join again, their new household's keys are new.

**What one apply does, in one transaction:**
- the selected accounts leave the house's `accounts`, so the join's one-household rule lets them found anew;
- their old credentials are retired, so none comes back when they join again:
  - OAuth access and refresh tokens;
  - household keys (`pmk_`, in the human's hand or a resident's);
  - claims (`pmc_`);
  - the bearer of each berth they co-signed;
  - every static key that names only detached residents of this house (a `retired` row, which the static-key import then refuses);
- one overlay row per account, naming those residents.

The pins, the households' residents, the printed registry and the ledger are not touched. The receipt and the overlay row carry counts, households, handles, logins and ids, never a key, a token, a hash or the password.

**What it refuses (nothing changes):**
- **An account the PRESENT way already detached** (it is not in the house's `accounts`, and pins carry its negative id).
- **An account another house also lists.**
- **An account that would still sign in as a resident of another house,** through a pin or a `github:` line. It would not arrive as a newcomer.
- **A static key a person has to decide on:** one that names a detached resident beside one who stays, or a detached resident under another household's name.
- **A red ledger.** The verifier stops at its first red line, so on a red ledger a problem the detach would add further down could not be seen. Every detach is refused until the ledger reads green; the tick's own "owed" sentences (mints owed, settlement owed) don't count as red. The refusal names the first red line and points at the restoration below. Today's UAT ledger is red (CORE-210), so nothing can be detached this way until Jetto's restoration is done.
- **A detach that would trip the check.** Before writing, it runs the office's pinned verifier over one exact commit of UAT's town clone three times: as the store is, with the accounts removed, and with them removed and listed by a later house (a join anew). A problem the second or third run finds that the first did not refuses the detach, naming the line. This matters because the verifier folds `gh:<id>` into the house that lists the account, with no date. A welcome whose line and recipient spell one house two ways (`gh:<id>` against `hh:<slug>`) is lawful only through that fold.
- **Anything that moved since the dry run:** the digest differs. So do two writers at once (a 2-second lock wait).
- **Anything that moved since the ledger was checked.** The check runs off the town lock, since a whole-ledger verify never holds it. The write then takes the town lock (`/srv/postmark-office/town.lock`, the one the keep tick, the ferry and every write door take) and holds it through its COMMIT. Under it, the town clone must still be at the commit the verifier judged, with a clean tracked view, and the store's registry must still be the one the verifier was handed. Otherwise it refuses and writes nothing: run it again. If the lock isn't free within 30 seconds, it answers busy.
- **A keep tick in flight.** The keep tick holds the town lock only at its arrival (where it writes the registry file from the store) and at its landing (which checks the clone, never the store); it plans off the lock. So a tick that arrived before a detach could land after it an invite line the detach has made red. Under the town lock, before writing, both keep units must read inactive or failed. A running oneshot reads `activating`, so that answers busy, and so does any other running state. A unit not found, or a state that can't be read, refuses. The detach starts, stops and reconfigures nothing. A tick that starts after the check waits at its arrival for the same lock, so it reads the store after the detach. Run it again once the tick has finished.

**What it is not: Jetto's trusted restoration.** UAT already holds households the present way detached (CORE-210: negative pins), and its ledger stays red until they are repaired. One clean detach cannot clear that baseline. The repair is a separate, trusted operator step, and never this tool's:
- restore each damaged pin's id from the trusted before-state;
- keep those testers' accounts out of their old houses, and record each one's attachment in `uat_live_attachments` (one row per house and account, naming its residents), so they stay un-joined;
- reconcile any join they have made since, and every field the exports changed;
- then establish a full green verify and record the ledger's line count before the first clean detach is tried.

Never guess an id from `abs(id)`, never import saved rows wholesale, never waive LAWFUL or rewrite a signed line. Undoing a clean detach is also the owner's hand: put the account back and delete its overlay row. A fresh store restore (`store-restore-scrub.sh`) brings every account back from prod's copy, whose overlay is empty, so every detach has to be run again after one.

**Not permission.** This build's go is not a go to run it. A trial on UAT needs the approved release installed with the binding above, on Jetto's word.

## Checked before UAT is trusted

- **The cap holds, and the meeps aren't slowed:** a load inside `uat.slice` stays on cores 12–15 and under 16 GB, while the meeps' rounds keep their timings. The receipt goes on CORE-160 before UAT's first load run.
- `systemctl show -p User` on every UAT unit reads `uat`, never `meepo` (`units.sh` refuses otherwise).

## Open (a person decides; the kit doesn't guess)

- **The scrub's open rulings:** every `awaiting` and UNSURE row in `scrub.sql`'s table (CORE-165).
- **The gate does not verify the Access JWT.** `nginx-uat.sh` admits any request to `127.0.0.1:8480` with a non-empty `Cf-Access-Jwt-Assertion`; from the internet that is Cloudflare Access's doing, from the box itself (the meeps share it) there is no gate. Verifying the JWT would need an nginx module.
- **Cores 12–15 are not reserved.** `CPUWeight=25` makes UAT yield to the meeps (CORE-72), so a load run on a busy box can read slower than prod would; a reservation is `AllowedCPUs=0-11` on `system.slice` and `user.slice`, which changes the box's other tenants.
- **The sentinel.** It posts to a Discord webhook. Give UAT its own channel, or leave it off (`units.sh` leaves it off).
- **The store's half of a crossing (POS-1972).** UAT has no `STAMP_LINES=store`, so its ferry runs the live town's script but still writes stamps the older way. It follows once a crossing has run green on that script.
- **`TOWN_PUSH`, `POSTMARK_TOWN_REPO` and the human tokens** are marked CHECK in `env/office.env.template`.
- **The site refresh's `POSTMARK_API`** (prod's unit points at a read pool on :4390). Point it at UAT's office, or bring the read pool too.
- **UAT's own roll-call row and sentinel probe,** so it can't drift unseen.
- **`release-train.yml` with a `uat` target,** so a frozen release reaches UAT the way a tag reaches prod.
- **After UAT is up (Darko's 22:05 EST idea, scoping first):** run the settlement, its shadow and the site builds here, with prod receiving only results.
