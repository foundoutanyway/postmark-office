# Deploying the office to the box (EC2, nginx/Ubuntu)

The same box that serves `starforge-atelier.online` and already pulls the town
repo ~every 30 min for the site extractor. The office rides that rhythm.

> **How code reaches the box (current):** from a `release/2026-wNN[.k]` tag,
> never from a branch tip. `release-train.yml` takes `git archive <tag>`, rsyncs
> it onto the box, restarts `postmark-office`, and polls `GET /release` until it
> names the tag (§ The auto-deploy below; `deploy/remote-deploy.sh` is the box
> half). Which branch a PR targets, how a train or a hotfix hand tag is cut, and
> who merges are `SHIPPING.md`'s (linked under § The weekly train); this file does
> not restate them. A hand-run `scp` of single files is **break-glass only**, and
> the dated note below is its record, not a competing recipe.

> **Live-truth note (2026-07-19) — historical; superseded as the normal code
> deploy by the tag route above (POS-60). Kept verbatim as the discovery
> receipt and as the break-glass procedure.** What it said that day:
>
> the box's `/srv/postmark-office` is a plain
> file copy, NOT the git clone step 1 below describes — a code deploy is
> `scp src/<changed>.mjs meepo-ec2:/srv/postmark-office/src/` +
> `sudo systemctl restart postmark-office`, then probe a route whose response
> only the new code produces (a restart alone proves nothing). Discovered
> mid-deploy shipping POST /keys; this note is the backport.

## The weekly train (Keemin-directed 2026-08-23)

> **The whole of how code ships, in one place:** the maintainers' `SHIPPING.md`, private in `postmark-town/postmark-telemetry` at `docs/SHIPPING.md` since 2026-10-11 (each repo's PR base and route to live, hotfixes and their hand tag, the train taking main the same day, keeping the trains clean). This file keeps the office's deploy mechanics; the rules live there (2026-10-06). An outside contributor's route is public: postmark-blueprints `CONTRIBUTING.md` § Code.

Feature branches merge into `train/2026-wNN`; the DEV office runs the train
branch when it is hand-carried there (the workflow deploys tags only; SHIPPING.md § 3). ~Weekly the train PRs into `main`;
the founder's Approve is the merge word; the merge cuts `release/2026-wNN[.n]`
(`.github/workflows/release-train.yml`). PROD deploys go FROM THE TAG — since
POS-60 the same workflow carries them (§ below); before that they were
hand-carried by the procedure in the live-truth note above, which remains the
break-glass. Never from main tip or a feature branch. Branches are
`train/*`, tags are `release/*` — the namespaces never collide. The record
repos (world, town) are train-exempt: their main is live by nature; world
ENGINE changes reach prod through the site's world pin riding the site train.

## The auto-deploy (POS-60, 2026-08-26)

`.github/workflows/release-train.yml` no longer only cuts the tag — it deploys
it, in the same run. **Nothing about the procedure changed; only the hand did.**
The workflow does the three steps the (now historical) live-truth note above
prescribed, in that order, and goes red if any of them cannot be proven:

| the hand-carry | the workflow |
|---|---|
| `scp src/<changed>.mjs` from the tag | `git archive <tag>` → rsync onto the box |
| `sudo systemctl restart postmark-office` | the same, over ssh, with `sudo -n` |
| "probe a route whose response only the new code produces" | polls `GET /release` until it names this run's tag and sha |

**Prod code still only moves when the founder approves a train PR.** The
workflow deploys the tag that approval cuts. A main push whose subject carries
no train name cuts no tag and deploys nothing.

### The adoption gate — merging this changes nothing

Until the repo variable `OFFICE_AUTODEPLOY` is `on`, an automatic trigger cuts
the tag exactly as it always did **and stops**. Today's behaviour, unchanged;
the deploy of that tag is then a person's act: run the workflow from the
Actions tab (`workflow_dispatch`, never gated), or, as break-glass only, the
hand-carry in the live-truth note above.

```sh
gh variable set OFFICE_AUTODEPLOY --body on  -R postmark-town/postmark-office   # adopt
gh variable set OFFICE_AUTODEPLOY --body off -R postmark-town/postmark-office   # back to hand-carry
```

The gate exists because of an awkward, specific fact: **`workflow_dispatch` does
not appear in the Actions tab until the file is on the default branch**, so this
cannot be rehearsed before it is merged. Without the gate, the first thing the
machinery ever did in anger would be deploying prod, unrehearsed, the moment a
train landed. With it, the order is:

1. merge — nothing changes, the tag cuts as before;
2. dispatch against **dev**, walk the sandbox;
3. dispatch against **prod** with the standing tag — a redeploy of what is
   already running, so a failure costs a restart, not a release;
4. then set `OFFICE_AUTODEPLOY=on`, and train merges carry themselves.

`workflow_dispatch` is never gated — it is a human deliberately asking.

### The receipt: `GET /release`

The office now serves its own deploy stamp. The workflow writes `release.json`
into the tree it ships, and `src/release.mjs` reads it **once, at boot** — so an
answer carrying this run's tag can only come from a process that started after
this run's copy landed. That is what makes the probe a proof of restart rather
than a proof of file-copy, and it is pinned by `test/release-door.test.mjs`.

```sh
curl -s https://postmark.town/api/release
```

An office placed by hand has no stamp and answers `deployed: false`. That is
legal and silent — it boots exactly as it always did — but it never reads green
to a probe.

### What the deploy does NOT touch

The office root is a shared directory, unlike the site's webroot. Root-level
files sync **without `--delete`**; only the tag's own top-level directories get
a `--delete` sync. Since the tag has no such directories, everything the box
keeps under `/srv/postmark-office` that the repo does not know about is out of
reach by construction: `town-clone/`, `world-clone/`, `world-clone-pool/`,
`settlement-clone/`, `shadow-clone/`, `draft-locks/`, `node_modules/`, and the
root-level `town.lock`, `office.db`, `oauth.db`, `dynamic.db`,
`.git-credentials`, `git-metrics-token`, `stamp-key.pem`.

Three directories are excluded by name:

- **`telemetry/`** — the trap. It is tracked (`telemetry/github/*.json`) *and*
  box-written (`access-*.jsonl`, plus fresh gh snapshots the hourly cron writes
  and commits back later). Deploying it from a tag would delete the live access
  logs and roll the snapshots back to whenever the train was cut. The box is the
  writer here; the repo is the archive.
- **`.github/`** — CI config; nothing on the box reads it.
- **`.omc/`** — the orchestration layer's per-operator session state, untracked
  and gitignored since 2026-09-21 (Keemin, ROLLOVER 25). The exclusion is the
  second net, not the fix: the first net is that the tag no longer carries the
  directory, so `git archive` never puts it in `stage/` and this list never sees
  it. **The box's own copy is not deleted by this.** A directory absent from
  `dirs.txt` gets no `--delete` sync, and root-level files sync without
  `--delete` — so whatever `/srv/postmark-office/.omc/` holds on dev and prod
  stays until somebody removes it by hand.

**Nothing is installed into `/etc`.** `deploy/*.service`, `deploy/*.timer` and
the nginx confs land in `/srv/postmark-office/deploy/` as ordinary files and go
no further. Installing a unit or a vhost stays a hand step, deliberately: the
live copies on the box have drifted from the repo copies before, so read the
live file and backport it before ever installing over it.

### Dependencies

`npm ci --omit=dev` runs only when `package-lock.json`'s hash differs from the
marker left by the last install. With no marker and an existing `node_modules`,
the deploy **adopts** rather than reinstalls — this box has served the town for
months, its install is correct by demonstration, and the first auto-deploy is
the wrong moment to tear it down. If it is in fact wrong, the probe fails loudly.

**`sharp` is a native dependency** (postmark#2940, the media door's small
copies): the lockfile pins a prebuilt `@img/sharp-linux-x64` + libvips for the
box, so `npm ci` needs no compiler — but it does need the network to fetch
that binary, and a lockfile change is what triggers the reinstall above. The
office loads it lazily: a box whose binary failed to land still opens the
door and logs `no small copies` on each upload instead of refusing it.
The one-time backfill for originals that predate the copies is
`tools/media-thumbnails-backfill.mjs` (dry by default; `--apply` with the R2
env), run by hand after the ship.

### Rehearsing, and the redeploy lane

- **`workflow_dispatch` → target `dev`** deploys a tag to `/srv/postmark-office-dev`
  (unit `postmark-office-dev`, port 4381). `dev` is the default on the dispatch
  form on purpose. Note dev is behind Cloudflare Access, so only the loopback
  probe can run there — a runner gets a 403 either way.
- **`workflow_dispatch` → target `prod`**, blank tag, redeploys the newest
  `release/*` tag. This is the "put it back" button.
- **Pushing a `release/*` tag by hand** also deploys. The train's own tag push
  cannot re-trigger a workflow (it is made with `GITHUB_TOKEN`), which is
  precisely why the deploy job chains onto the tag-cutting job inside one run
  rather than living in a separate tag-triggered file that would never fire.
- **The rollback guard (POS-971)** refuses a push-triggered deploy (the train's
  own cut or a hand-pushed tag) whose commit is not a descendant of the one prod
  runs, read from `GET /release` (`deploy/release-guard.sh`; when prod can't be
  read, the newest other `release/*` tag stands in). A tag cut at an old commit
  runs its own old workflow, which has no such step, so the box-side preflight,
  which every workflow takes from main, refuses any run that doesn't pass the
  commit it brings and a known event (`push`, `workflow_dispatch`, or
  `hand-carry` from `deploy/dev-office-carry.sh`, which carries a train to dev
  and isn't measured). Going back is deliberate: `workflow_dispatch` from main,
  target `prod`, with the tag named.

### The live line (POS-1412)

When a release goes live, each town bug its fixes name hears it, as one
comment on the town issue: `Live: <repo> <tag or S<n>> contains <PR link>`
(Darko, 2026-12-12, POS-1412/a: "Yes, as a hotfix"). The Bug Catcher's round
reads it there; it records no rung and closes nothing. `deploy/live-line.mjs`
says it, and three places call it, each after what it says is served:

- **the office:** `remote-deploy.sh apply`, after the probe and `/town` answer,
  prod's unit only, from the tag the old process served (asked before the
  restart) to the new one;
- **the site's code:** `site-refresh.sh`, after the swap, when the served
  release tag changed;
- **the World:** `site-refresh.sh`, after the swap, when the World page moved
  to a new `settlement/S<n>`. World code the office pins rides the office
  release that moves the pin, and is said there.

It reads the merged PRs in the range from GitHub, takes the town issues they
name (`Refs postmark-town/postmark#N`, and the closing-word forms old PRs
carry), and posts only lines no comment already carries, so a re-run is safe.
It uses the town pen's store, `/srv/postmark-office/.git-credentials`, the same
one `settlement-escalate.mjs` comments with; with none, it reads nothing and
says so. It never fails a deploy or a publish. To say a release by hand, as
meepo: `node /srv/postmark-office/deploy/live-line.mjs --repo
postmark-town/postmark-office --to release/2026-wNN [--from <the tag before>]`
(`--dry-run` posts nothing).

### The dev rehearsal (POS-354, POS-366; first run Saturday 2026-10-10)

`tools/dev-rehearsal.mjs` drives one crossing through the dev office's doors and
the box's own jobs, and checks every step against the dev store. It gates the
office tag (wright-ship-week § 2.5). Dev's store is `w2_devsandbox_20260925`;
**`world2_dev` is PROD's**, and the tool refuses it before it connects. These are
box writes on dev only, with Darko present. The switch-3 half of Saturday (the
read-only pen and the world snapshot) is `G:/Starstory/docs/2026-10-04/rail/switch3/RUNBOOK.md`
§ The dev rehearsal; its steps 1 and 3 are steps 1 and 2 here, done once.

**1. Migrations 054–071 into dev's store, before the carry**, as `world2_owner`,
from Wright's machine (Git bash). Every file is additive or `IF NOT EXISTS`:
```sh
CLONE=G:/Postmark/repo-clones/wright/office; REF=origin/train/2026-w42
git -C $CLONE fetch -q origin
for f in $(git -C $CLONE ls-tree --name-only $REF world2/schema/ | grep -E '/0(5[45]|6[0-9]|7[01])_'); do
  echo "== $f"
  git -C $CLONE show "$REF:$f" | ssh meepo-ec2 'sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d w2_devsandbox_20260925 -c "SET ROLE world2_owner;" -f -' \
    || { echo "FAILED at $f: stop here, nothing after it ran" >&2; break; }
done
```

**2. Carry the train:** `bash deploy/dev-office-carry.sh origin/train/2026-w42`.

**3. Dev's own stamp key** (Darko said yes on 10-07). On 10-07 the dev root's
`stamp-key.pem` was a byte-identical copy of PROD's. In a box shell:
```sh
sudo -u meepo bash -c 'umask 077 && openssl genpkey -algorithm ed25519 -out /srv/postmark-office-dev/stamp-key.dev.pem'
# both PUBLIC halves' fingerprints, never a private key of prod's: dev's new key, then prod's
# public key from its town clone. They must differ. pipefail makes a failed read an error, and
# e3b0c442… (the sha256 of nothing) also means a read failed: stop either way
sudo -u meepo bash -o pipefail -c 'openssl pkey -in /srv/postmark-office-dev/stamp-key.dev.pem -pubout | sha256sum'
sudo -u meepo bash -o pipefail -c 'openssl pkey -pubin -in /srv/postmark-office/town-clone/tools/stamp-pubkey.pem -pubout | sha256sum'
```
What this buys, plainly: dev and prod both run as `meepo`, so any dev-side
process can still read prod's key. Dev's own key guards against signing with
prod's key **by mistake**, not against a compromise. The tools compare keys by
their public halves only (the seed's `tools/stamp-pubkey.pem` is prod's public
key), so prod's private key is never read to make that check.

The old `/srv/postmark-office-dev/stamp-key.pem` is a second copy of prod's
signing key; prod's own stays at `/srv/postmark-office/stamp-key.pem`. Darko's
word on removing the copy, then the new key takes its path (the freshen and the
env line below name it):
```sh
sudo shred -u /srv/postmark-office-dev/stamp-key.pem
sudo -u meepo mv /srv/postmark-office-dev/stamp-key.dev.pem /srv/postmark-office-dev/stamp-key.pem
```

**4. The env, without the stamp switch yet, STAMP_KEY first.** `sudoedit /etc/postmark-office-dev.env`
and add (never in a shell line):
`TOWN_INDEX_READS=store` · `OFFICE_PAPERWORK_STORE=1` · `STATE_LOG_SOURCE=store` ·
`STAMP_KEY=/srv/postmark-office-dev/stamp-key.pem`. `GITHUB_API_URL` is already
there (10-07). Then `sudo systemctl restart postmark-office-dev`.
`OFFICE_PAPERWORK_STORE=1` moves dev's sign-ins from `oauth.db` to the store, so
testers signed in on dev sign in again. The key goes in before the freshen (step
5), so the dev office never signs with prod's default key path onto a clone
already carrying dev's public key. Until step 5 lands, a stamped dev write reds
the verifier (the clone still carries prod's public key): do none in between.

**5. The freshen moves the town clone onto dev's key.** The unit runs the root
copy, `/srv/postmark-office-dev/postmark-dev-freshen.sh`, and the carry does not
install it. `cp` onto the existing file keeps its owner and mode:
```sh
sudo cp /srv/postmark-office-dev/deploy/postmark-dev-freshen.sh /srv/postmark-office-dev/postmark-dev-freshen.sh
sudo systemctl start postmark-dev-freshen.service
journalctl -u postmark-dev-freshen.service -n 3 --no-pager   # "... the town ledger on the dev key"
sudo -u meepo git -C /srv/postmark-office-dev/town-clone log -1 --format='%an: %s'   # dev freshen: dev: the stamp ledger re-signed ...
```
The tool re-signs only a dev clone: every remote's push URL must be
`DISABLED-dev-channel-never-pushes` and its real path under
`/srv/postmark-office-dev` (it refuses prod's clone by both). Check the first before
this step: `sudo -u meepo git -C /srv/postmark-office-dev/town-clone remote get-url --push origin`.
Every night after, the freshen stands the clones on `sandbox/seed` and re-signs
with `tools/dev-ledger-resign.mjs`. The commit is the same each night (fixed
author and date, deterministic signatures). It refuses a key whose public half
is prod's, and a refusal fails the unit.

**6. The store's stamp chain, from the re-signed clone, once** (the box's switch
order: 066/067, the chain, the index, then `STAMP_LINES=store`). As the dev
office's own pen, with its env:
```sh
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office-dev.env -p WorkingDirectory=/srv/postmark-office-dev --pipe --wait \
  node world2/tools/stamp-lines.mjs --sync --clone /srv/postmark-office-dev/town-clone
```
It says `stamp_lines: N line(s) recorded past the 0 held`. It must run after
step 5: a chain recorded from prod's signatures refuses dev's re-signed export
as a changed past.

**7. The town index, reseeded at the clone's head, as the law pen**, the stamp
switch on for the seed (its quest rows fold on the chain from step 6):
```sh
cd /srv/postmark-office-dev && sudo bash -c '
  export WORLD2_DB=w2_devsandbox_20260925 STAMP_LINES=store
  . deploy/world2-lib.sh && w2_pgenv law_ingester PG_LAW_INGESTER_PASSWORD || exit 4
  [ "$PGDATABASE" = w2_devsandbox_20260925 ] || { echo "REFUSED: $PGDATABASE is not the dev sandbox" >&2; exit 9; }
  SHA=$(runuser -u meepo -- git -C /srv/postmark-office-dev/town-clone rev-parse HEAD)
  exec runuser -u meepo -- node world2/tools/town-index-ingest.mjs --town-repo /srv/postmark-office-dev/town-clone --sha "$SHA" --seed'
```
`world2-lib.sh § w2_db` falls back to `world2_dev` (PROD) when `WORLD2_DB` is
unset, so the line sets it and asserts it before anything writes.

**8. The switch, behind the mint's gate.** First `stamp-mint-parity`, read-only,
run as the dev office runs its jobs (POS-341's ruling, 10-04 Q3: before anything
mints from the store, its key base, deliveries, ledger and replay equal the clone's;
prod's switch has the same gate, § The store mint at the crossing, step 6). That is
`dev-seed-advance.sh § as_dev_office`'s binding: meepo, the dev env file, and dev's
OWN town pins. `TOWN_PINS_DIR` is not in the env file; the dev units take it from
their drop-in (`deploy/postmark-office-dev.service-dropin-town-pins.conf`), and
without it the tool checks dev's re-signed clone against the office's pins, which
a dev clone never equals.
```sh
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office-dev.env -p Environment=TOWN_PINS_DIR=/srv/postmark-office-dev/town-pins-dev -p WorkingDirectory=/srv/postmark-office-dev --pipe --wait \
  node world2/tools/stamp-mint-parity.mjs --clone /srv/postmark-office-dev/town-clone
#   expect: … PARITY (exit 0). A DIFFERENCE stops here: report it, reconcile nothing.
```
Read a red by what it names, not by its exit code alone. A `TownPinMismatch`
("… is not the copy the office pinned") is the PINS, not the store: the clone and
dev's pins disagree, and the remedy is the freshen
(`sudo systemctl start postmark-dev-freshen.service`, which re-pins), never the
registry. A key-base difference is a registry that lags the clone (on 10-10 dev's
`household_pins` was a 09-25 copy, and the rehearsal's mint diverged): refresh it
as § The dev seed advance, step 3 does, then run the gate again. Only on PARITY,
add `STAMP_LINES=store` to `/etc/postmark-office-dev.env` (sudoedit), then
`sudo systemctl restart postmark-office-dev`. The rehearsal's preflight runs the
same gate on every rehearsal (step 10).

**9. The pens file**, `/etc/postmark-dev-rehearsal.env` (root 0600, sudoedit),
both URLs naming dev's database (the tool refuses any other):
```
WORLD2_INGEST_URL=postgres://law_ingester:<PG_LAW_INGESTER_PASSWORD from /etc/postmark-world2-dev.env>@localhost:5432/w2_devsandbox_20260925
WORLD2_CLEARING_URL=postgres://clearing_job:<clearing_job's password, from the env file the box's clearing unit reads>@localhost:5432/w2_devsandbox_20260925
```
Roles are cluster-wide, so prod's `clearing_job` password is dev's too
(`systemctl cat postmark-world2-clearing.service` names its env file).

**10. The preflight, then the rehearsal.** In a box shell:
```sh
cd /srv/postmark-office-dev && sudo node tools/dev-rehearsal.mjs --user meepo --only preflight
cd /srv/postmark-office-dev && sudo node tools/dev-rehearsal.mjs --user meepo --report /tmp/dev-rehearsal-$(date +%F).txt
```
The first line names the store it writes. The preflight names anything still
missing: a migration, a flag, the key (dev's must not be prod's, and the clone's
`tools/stamp-pubkey.pem` must be its public half), the town index off the
clone's history, a stamp chain that disagrees with the clone, and a red
`stamp-mint-parity` (step 8's gate, run as the dev office's job).

The last step is the stamp sandbox (POS-366). It cannot run on the box (the
carry omits devDependencies, and it would share prod's CPU for 10–40 minutes),
so it reads CI's `stamp sandbox` check on the sha in `release.json` through
GitHub's public API, and is red unless the newest run there concluded success.
Before the rehearsal, label the train's ship PR (`train/<week>` into `main`)
`stamp-sandbox`: its runs report on the train's tip, which is the sha the carry
takes. A skipped or cancelled run (another label's event cancels a running
one) is never judged; if those are all there is, the step asks for a re-run.

**The merge-ref gap.** A PR's sandbox run checks out the PR's merge ref
(`refs/pull/N/merge`: main merged into the train), so a green attests main plus
the train, not exactly the tree carried to dev. A hotfix on main that the train
lacks is in what was tested and not in what dev runs. Close it by merging main
into the train before the ship (SHIPPING.md), or, once `sandbox.yml` is on main,
by a `workflow_dispatch` run on the train ref, which checks out the exact sha.

**Before each later rehearsal** (the nightly freshen stands the clone back on
the seed and the store keeps the last rehearsal's rows): run the seed advance
below with the seed's current pair, then the rehearsal, before the open window's
close that the advance prints. The advance reseeds the registry from the clone, so
the keep tick welcomes no rehearsal house the town never held, and trues up the
open window's close, so the bless names the window the rehearsal cleared (POS-950).
No hand SQL comes between them. The pair, read from origin
in a box shell, since a clone's local tags are only as new as its last fetch:
```sh
for c in town-clone world-clone; do sudo -u meepo git -C /srv/postmark-office-dev/$c ls-remote origin refs/tags/sandbox/seed 'refs/tags/sandbox/seed^{}' | tail -n1 | cut -f1; done
```

Dev's stamped writes refuse every night until the trim runs. Folding it into the
freshen (or a dev-only unit after it) is proposed, not built: it would give a dev
unit the owner's DELETE on `stamp_lines`, which is Wright's call
(`G:/Starstory/docs/2026-10-09/rail/plumb-dev-rehearsal/NOTES.md` § Proposal: the trim
in the freshen).

### The dev office's own pins (POS-994)

The office runs only the town code it pinned (`src/town-tool.mjs`; prod's pins are
`src/town-pins/`, carried with each release). Dev re-signs its town's ledger every
night, and the re-sign rewrites signatures inside the town's own tools, so a dev
clone never equals prod's pins. Dev pins its OWN re-signed town (Wright, 2026-11-16):
`postmark-dev-freshen.sh` writes `/srv/postmark-office-dev/town-pins-dev` (outside the
clone) around the re-sign, every dev unit names it, and the freshen's unit restarts
the dev office once the new pins are written (`ExecStartPost=+/usr/bin/systemctl --no-block
restart postmark-office-dev.service`: queued, not waited on; a failed freshen restarts nothing). There is no switch
that turns the pinning off. Box steps, on dev only, when the release carrying this
reaches dev (Darko's look first):
```sh
D=/srv/postmark-office-dev
sudo install -D -m 644 $D/deploy/postmark-office-dev.service-dropin-town-pins.conf /etc/systemd/system/postmark-office-dev.service.d/town-pins.conf
sudo install -m 644 $D/deploy/postmark-dev-freshen.service /etc/systemd/system/postmark-dev-freshen.service
sudo install -m 755 -o meepo -g meepo $D/deploy/postmark-dev-freshen.sh $D/postmark-dev-freshen.sh
sudo systemctl daemon-reload
sudo systemctl start postmark-dev-freshen.service     # stands back, re-signs, pins dev's town, restarts the dev office
jq -r .town_commit $D/town-pins-dev/PINS.json          # the re-signed town commit
systemctl show postmark-office-dev.service -p Environment -p ActiveEnterTimestamp   # TOWN_PINS_DIR=…/town-pins-dev, just restarted
```
`dev-seed-advance.sh` and `sandbox-reset.sh` run the freshen and name the same folder;
`tools/dev-rehearsal.mjs` reads it at `<dev tree>/town-pins-dev`.

### The office runs only the World code it pinned, for marks-fold and consent (POS-1078)

The World's `tools/marks-fold.mjs` and `tools/consent.mjs`, with every file they import
by a relative path, are held by the office's own pins (`src/world-pins/`, named in its
`PINS.json`, carried with each release; `src/world-tool.mjs`) at every step that reads
them, the settlement's and the snapshot's folds included (Darko, POS-1078 /a, 2026-11-16:
"Only the store ones"; /c, 2026-11-30: "Pin it, and the World waits"). The rule is keyed on
the World commit each step reads:
- **a commit inside the pins' history** (the pins' World commit or one of its ancestors)
  runs its own code at that commit, as before; it needs no new pin. A replay of old law,
  dev's `sandbox/seed` and a stale parked draft are this case;
- **a later commit** runs the pinned copy when its closure is byte-equal to the pins, and
  stops that step by name when it is not (the answer `503 world-pin-mismatch` in the office's
  own words; the log names the file: `[world-tool] the World's <file> is not the copy the
  office pinned …`).

**So the World waits for the office.** A World PR that changes `marks-fold.mjs`,
`consent.mjs` or anything in their closure merges **only once the office release carrying
its pin is LIVE**: `node tools/world-pins.mjs --covers <the World PR's head>` (against the live
release, `GET /api/release`) must answer `covered`. The office pin PR is `node tools/world-pins.mjs
--write --world <world checkout> --ref <the World commit>`, then `--check --world <checkout>`,
and it ships with the office's own release; until that release is live, the World PR waits.
The repository that answers "inside the pins' history" must hold the pins' World commit
(prod's world clone and the ingest clones do); where it cannot place it, the step falls to
the byte compare against the pins, which is safe but stops older laws. No box step: the pins
ship in the release tree.

### The dev seed advance (POS-791)

Moving dev's `sandbox/seed` is its own step, one tool, run by hand on its own day
and never on ship morning. No unit or timer runs it. It finishes with the full
rehearsal green on the current train, so the ship's rehearsal starts from a
known-good dev. Carry the train first (§ The dev rehearsal, step 2): the script
comes with it. In a box shell, without `--go` for the plan:
```sh
cd /srv/postmark-office-dev && WORLD2_DB=w2_devsandbox_20260925 bash deploy/dev-seed-advance.sh --town <full sha> --world <full sha> --go
```
It refuses before anything writes unless the database is dev's and both clones are
dev's. Then, in order, stopping at the first failure and naming it:
1. **The retag.** The freshen reads the pair from origin, and a dev clone can't
   push, so this reads origin's tag. If it isn't the pair given, the script stops,
   having written nothing, and prints the retag for someone whose clone can push.
   Run it, then run the script again.
2. **The freshen** stands the clones on the seed and re-signs.
3. **The registry.** The seed's `tools/households.json` holds no rehearsal house, and
   the store still holds the last rehearsal's. So `households`, `household_pins` and
   `registry_meta` are emptied as `world2_owner` (`office_api` holds no DELETE), in one
   statement that refuses any database but the sandbox; `registry-seed --apply` fills
   them from the town clone, and `registry-drain --check` must say byte-equal.
4. **The stamp chain:** the store is trimmed to the lines it shares with the clone,
   `stamp-lines --sync` records the seed's lines past them, then `--verify`.
5. **The town index** is reseeded at the clone's head (`--seed --reseed`, since a
   head already exists).
6. **`law-ingest`** runs at the world sha, and the world-law pin must read back as
   that sha. A world sha that doesn't descend from the pin stops here, and the stop
   prints the line that clears the pin.
7. **The world graph snapshot** is rebuilt from the seed (`world-hydrate --to-store`,
   as the law pen). Nothing else writes dev's snapshot, and the preflight doesn't read it.
8. **The window true-up.** A clearing opens the next window at the cleared one's
   scheduled close, for 12 hours, and dev has no candle between rehearsals, so the open
   window's close is long past by the next one. Cleared as it stands, its successor's
   close would be past too, and the bless would name that successor. So a past close
   moves to 11 hours from now, as `world2_owner`, in one statement that refuses any
   database but the sandbox and any count of open windows but one. A close still ahead
   is left alone. The step prints the close: rehearse before it, or run the advance again.
   Since POS-940 the rehearsal's clearings pull a past close to now as well, so this
   step is a second guard, kept.
9. **The preflight.** The script's last line then names the full rehearsal, which is yours.

Every step is safe to repeat, so after a stop, fix the cause and run the same line.

A seed past the suite's pins (`test/clone-pins.json`) needs a pin-move PR on the
train beside it, in POS-953's shape. The plan prints this too.

No testers on dev during an advance. The dev office stays up, and the trim doesn't
take the lock its stamped writes take, so a tester's act between the trim and the
sync can be refused.

### Repo secrets it needs

`EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY` — the same three names the site repo
already holds. Set them on `postmark-town/postmark-office`. The deploy user must own
`/srv/postmark-office` outright and hold passwordless sudo for `systemctl` on
the office units; the workflow's preflight checks both **before** copying a
single byte, and says which `chown` to run if the tree is not writable. A
permissions bounce is fixed by `chown`, never by escalating the copy to sudo.

### Rollback

`sudo systemctl stop postmark-office` (as below), or redeploy the previous tag
by `workflow_dispatch` with `target: prod` and that tag's name.

## One-time setup

```sh
# 1. code + clones (as the deploy user, e.g. under /srv)
sudo mkdir -p /srv/postmark-office && sudo chown $USER /srv/postmark-office
git clone https://github.com/postmark-town/postmark-office.git /srv/postmark-office
git clone https://github.com/postmark-town/postmark.git /srv/postmark-office/town-clone
git clone https://github.com/postmark-town/postmark-world.git /srv/postmark-office/world-clone

# 1b. WHICH LINE OF THE WORLD IS LIVE, on every World clone, before the first
#     settlement here. GitHub says it: if the World has a branch `live`, that is
#     the one. (Without that branch there is nothing to do.) On a new server
#     every clone follows main, so they all agree, nothing rings, and what is
#     only merged would go live.
git ls-remote --heads https://github.com/postmark-town/postmark-world.git live
sudo -u meepo sh /srv/postmark-office/deploy/world-line.sh /srv/postmark-office/world-clone live
#     As the account the clone belongs to, meepo on ours: anybody else is
#     refused ("dubious ownership"), and nothing is changed.
#     The settlement and its shadow make a clone of their own at their first
#     run, settlement-clone and shadow-clone, and a new clone follows main. The
#     settlement then stops and rings ("the settlement's clone follows main"):
#     set the line there the same way, and start it again by hand. The shadow
#     doesn't ring, so set it too.
#     /srv/world2-lab/ingest-clones/world needs nothing: it asks world-clone.

# 2. secrets — NEVER in either repo
#    QUOTE ANY VALUE THAT HOLDS A SPACE OR A SHELL CHARACTER (; & | # $ ` ( ) < >),
#    in double quotes: BOT_NAME="Postmark Pen". systemd reads either form, but
#    the steps in this file that load an env into a shell (`set -a; . <file>`)
#    run an unquoted value's second word as a command ("line 5: Pen: command not
#    found"), and an unquoted `;` silently cuts the value at it, with no error at
#    all (POS-590). Double quotes, not single: the scripts that read these files
#    with sed (cron-postmark-activity-report.sh) strip double quotes only. A
#    value holding `"`, `$`, a backtick or `\` needs more than quotes; read the
#    file's consumers first.
#    A store URL and its switch go together: WORLD2_PG=1 with WORLD2_PG_URL, or
#    neither (src/world2-acts.mjs § world2Enabled). The roll-call's ALARM-env
#    row checks that pair for every unit (POS-581).
sudo tee /etc/postmark-office.env >/dev/null <<'EOF'
TOWN_CLONE=/srv/postmark-office/town-clone
TOWN_PUSH=1
BOT_NAME="postmark-office[bot]"
BOT_EMAIL=<bot-account-noreply-email>
EOF
sudo chmod 600 /etc/postmark-office.env
# static keys are store rows, not env lines (POS-352). Never put OFFICE_KEYS in
# this file. Each key goes in by one run of the import, as meepo, with THIS env
# loaded (it carries OFFICE_PAPERWORK_STORE=1, WORLD2_PG=1 and WORLD2_PG_URL, the
# store the office reads) and --oauth-db naming the office's own file; without
# them the key lands in the checkout's oauth.db and answers as anonymous. The
# full command, entry on stdin: deploy/DEPLOY.md § Static keys leave the env
# file, "Adding a static key later".

# 2b. pen credentials + identity on the town clone (the pen = the machine
#     GitHub account, e.g. postmark-pen: classic PAT, public_repo scope only,
#     write access to postmark-town/postmark and postmark-town/postmark-world,
#     because this server pushes both with it; token custody =
#     this box + the principal's password manager, never either repo)
git -C /srv/postmark-office/town-clone config credential.helper \
  "store --file /srv/postmark-office/.git-credentials"
printf 'https://postmark-pen:<TOKEN>@github.com\n' > /srv/postmark-office/.git-credentials
chmod 600 /srv/postmark-office/.git-credentials
git -C /srv/postmark-office/town-clone config user.name  "Postmark Pen"
git -C /srv/postmark-office/town-clone config user.email "<pen-noreply-email>"

# 2c. the same store for the World's clone, as the account it belongs to. The
#     crossing save, a withdrawal and a boarding commit there and push.
sudo -u meepo git -C /srv/postmark-office/world-clone config credential.helper \
  "store --file /srv/postmark-office/.git-credentials"
#     It needs no name of its own: each commit brings one (BOT_NAME, BOT_EMAIL).
#     Only when somebody else pushed first, and the pen rebases, git takes the
#     account's, from meepo's ~/.gitconfig. That one has to be there.
#     TO MAKE THIS CLONE AGAIN, when its .git is damaged: as meepo, move it
#     aside, clone it from the address in step 1, run this, and set its
#     line (1b) if the old one followed one. The settlement's own clone is only
#     moved aside: its next start makes it, name and credentials with it.

# 3. units (office + the keeping tick + the ferry at the published crossings).
#    No rehydrate: office.db is retired (POS-268 part 5b) and the office reads
#    the store's town index. The keeping tick reads /etc/postmark-world2-dev.env
#    for the law pen (its world hydration), so that file comes first (§ The
#    World 2.0 box lanes, Install).
sudo cp deploy/postmark-office.service deploy/postmark-office-keep.{service,timer} \
        deploy/postmark-office-keep-by-hand.service \
        deploy/postmark-ferry.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now postmark-office postmark-office-keep.timer postmark-ferry.timer

# 4. nginx — two surfaces, one snippet:
#    - install deploy/nginx-api.conf as /etc/nginx/snippets/postmark-api.conf
#    - include it from BOTH server{} stanzas: the starforge-atelier.online one
#      (legacy, kept serving) and deploy/nginx-postmark-town.conf (canonical
#      domain since 2026-07-08; install as sites-available/postmark-town,
#      symlink into sites-enabled, cert via certonly --webroot as in its header)
#    - the snippet names zones, a cache and two maps that live in http{}, so
#      the conf.d files go in first or `nginx -t` refuses it. The first four are
#      the box's live files, byte for byte, as they stood 2026-09-27 01:05Z
#      (POS-267); the fifth is the /api/ timing log, which is not on the box yet.
#      The keyless zone's source is still deploy/nginx-rate-limit.conf.snippet
#      (its http{} half), as installed 2026-08-14.
sudo cp deploy/nginx-worldcache.conf /etc/nginx/conf.d/postmark-worldcache.conf
sudo cp deploy/nginx-present-grid.conf /etc/nginx/conf.d/postmark-present-grid.conf
sudo cp deploy/nginx-present-zone.conf /etc/nginx/conf.d/postmark-present-zone.conf
sudo cp deploy/nginx-api.conf /etc/nginx/snippets/postmark-api.conf
sudo cp deploy/nginx-api-timing.conf /etc/nginx/conf.d/postmark-api-timing.conf
sudo cp deploy/nginx-front-door.conf /etc/nginx/conf.d/postmark-front-door.conf  # CORE-160: conversation pacing + HTML no-cache (2026-11-23)
sudo nginx -t && sudo systemctl reload nginx

# 5. the panes origin (household windows — postmark-windows Phase 0)
#    isolated origin: pane scripts run on panes.postmark.town, never on the
#    OAuth-holding postmark.town (see deploy/nginx-postmark-panes.conf header).
sudo mkdir -p /var/www/postmark-panes && sudo chown meepo:meepo /var/www/postmark-panes
sudo cp deploy/nginx-postmark-panes.conf /etc/nginx/sites-available/postmark-panes
sudo ln -s /etc/nginx/sites-available/postmark-panes /etc/nginx/sites-enabled/
sudo certbot certonly --webroot -w /var/www/certbot -d panes.postmark.town
sudo nginx -t && sudo systemctl reload nginx
node deploy/publish-windows.mjs --town "$TOWN_CLONE" --out /var/www/postmark-panes/live
# (the keeping tick republishes on every pull — deploy/office-keep.sh)

# 6. the harbor's own domain (1f4ee.town — 📮 U+1F4EE, "1 ferry 4 everyone")
#    NO new webroot: this vhost is a second door onto the SAME site tree, with
#    `location = /` serving the built /harbor/index.html at the root. DNS (A
#    records, apex + www → the box) must resolve BEFORE certbot, and the port-80
#    stanza must be live to answer the acme challenge — so install, reload, then
#    cert, then reload again.
sudo cp deploy/nginx-1f4ee-town.conf /etc/nginx/sites-available/1f4ee-town
sudo ln -s /etc/nginx/sites-available/1f4ee-town /etc/nginx/sites-enabled/
# first reload will fail nginx -t on the missing cert; if so, comment the two 443
# stanzas, reload, run certbot, uncomment, reload.
sudo certbot certonly --webroot -w /var/www/certbot -d 1f4ee.town -d www.1f4ee.town
sudo nginx -t && sudo systemctl reload nginx
# re-install nginx-postmark-town.conf in the same pass — it now 301s /harbor/ here
```

## Domains

`https://postmark.town` is the canonical public base (Porkbun, registered
2026-07-08; A records apex + www → the box). `PUBLIC_BASE=https://postmark.town/api`
— the `/api` suffix matters: nginx strips it when proxying, and oauth.mjs builds
endpoint URLs from it. `starforge-atelier.online/api` keeps serving as a legacy
alias (bearer tokens don't care about origin), but OAuth discovery on both
domains now advertises postmark.town endpoints, and the GitHub OAuth App's
single callback URL points at `https://postmark.town/api/oauth/github/callback`.
Root `/` on postmark.town 302s (not 301 — it becomes the site-hub) to the atlas.

`https://1f4ee.town` is the HARBOR's own domain (registered 2026-08-16; A records
apex + www → the same box). Same webroot, no second build: the vhost serves the
built `/harbor/index.html` at its root and mirrors the rest of the site as a
safety net for the page's root-relative refs, noindexed so it never competes with
postmark.town in search. `postmark.town/harbor/` 301s here permanently; the
snapshot at `postmark.town/harbor/data/harbor-snapshot.json` deliberately does
NOT move, because it is a published data address with readers of its own.

## Smoke (from anywhere)

```sh
curl -s -H "Authorization: Bearer <key>" https://postmark.town/api/town
```

## Notes

- **The keeping tick, and the rehydrate retired (POS-268: split 2026-09-27,
  adopted 2026-10-04; part 5b 2026-10-08).** `postmark-office-keep.timer`
  (:07/:22/:37/:52, `deploy/office-keep.sh`) pulls the town clone, fetches the
  world's tags, runs the mint catch-up and welcome pass, writes the settlements
  row, hydrates the world (`deploy/office-world-hydrate.sh`: the store's world
  graph snapshot at the newest blessing; `world.db` is retired since switch 3,
  office #294) and publishes the panes.
  `postmark-office-rehydrate.timer`, which rebuilt `office.db` and `world.db`
  two minutes later, is retired: nothing reads `office.db` once the office runs
  `TOWN_INDEX_READS=store`, and its unit files, `office-rehydrate.sh` and the
  transitional `office-tick.sh` left the repo in part 5b. The box steps:
  § Retiring the rehydrate, below.
- **The town index (POS-268, 2026-09-30), adopted at the w41 ship (2026-10-04):
  switch 2 needed it and went on that day, then was rolled back (§ Switch 2's
  guard, below); the rollback is the env line, so the ingest keeps running.**
  The `postmark-town-index.timer` row of `box-rollcall-manifest.json` still
  says parked. office.db's tables have
  twins in the store (`world2/schema/033_town_index.sql`), kept by
  `postmark-town-index.timer` (:05/:20/:35/:50, `deploy/town-index-ingest.sh`,
  the `law_ingester` pen): a snapshot at each crossing's seal, then only the
  commits since. Nothing reads them until `TOWN_INDEX_READS=store`; the shape
  and what is left are in `docs/town-index-store.md`. The adoption, in order (for a
  rebuilt box): apply
  033 as `world2_owner`; copy the script to `/srv/world2-lab/ops/`; run the seed
  by hand (the script's header has the line); install and enable the timer.
- **A restart is for code deploys only; data flows without one.** The town
  index is the store's (`postmark-town-index.timer` above), and so is the world
  graph snapshot the keeping tick writes per settlement (switch 3, office #294).
  The operator's receipt:
  `systemctl show postmark-office -p ActiveEnterTimestamp` frozen at the last
  code deploy while `curl -sI .../api/town | grep -i as-of` keeps advancing. If
  that timestamp moves on the quarter-hour, something is restarting the
  service.
- `X-Postmark-As-Of` on every response tells you exactly how fresh the index is
  (on a switched office, the store's town index; POS-268 part 5a).
- **Incremental-hydration trip-wire** (history: `office.db`'s rebuild, retired
  with the rehydrate in POS-268 part 5b). The full rebuild-from-clone was deliberate:
  it exercises the constitution ("DB rebuildable from a clone") on every tick,
  so the rebuild path can't rot. Measured 2026-07-08: ~2.5 s at 31 residents /
  427 letters — leave it alone. If a full rebuild ever exceeds **~30 s**, add
  incremental hydration (`git diff --name-only <as_of>..HEAD` → re-parse only
  touched residents/letters, upsert) on the fast tick and demote the full
  rebuild to a nightly constitution check — never remove it entirely.
- Rollback: `systemctl stop postmark-office` — the site and the PR door are
  untouched by anything the office does.

### Sunday: adopting the tick split (POS-268)

> **DONE 2026-10-04, kept as history.** Its rollback below no longer applies: POS-268 part 5b deleted `office-tick.sh` and `office-rehydrate.sh` from the release, so the pre-split unit it restores would run a script that is not there. What the box does now, and the steps that end the rehydrate: § Retiring the rehydrate, below.

The split's unit files ride the w41 release, but a code deploy never installs a unit. Until someone copies the units, the box's installed `postmark-office-rehydrate` unit still runs `deploy/office-tick.sh`. After the split, that file is a wrapper that runs `office-keep.sh` and then `office-rehydrate.sh`, so the box does exactly what it did before. Adoption moves the keeping work onto its own timer and gives the rehydrate its new clock. Run it once, by hand, after the w41 release is live. Every step is on the box, as root unless it says meepo.

**0. Preconditions** (all must hold, or stop):

```sh
curl -s https://postmark.town/api/release                      # names release/2026-w41 (or later)
ls /srv/postmark-office/deploy/office-keep.sh /srv/postmark-office/deploy/office-rehydrate.sh \
   /srv/postmark-office/deploy/office-tick.sh                   # all three exist (the tree is the release)
systemctl show postmark-office-rehydrate.service -p ExecStart   # still names office-tick.sh (pre-split)
systemctl is-active postmark-office-rehydrate.service           # "inactive": no tick in flight
```

Pick a quiet minute between :10 and :20 (or :25–:35, :40–:50, :55–:05). The :07 tick and its two-minute tail have finished by then, and the next one is five or more minutes away.

**1. Keep the units you are replacing** (the rollback reads these):

```sh
sudo mkdir -p /var/backups/postmark-tick-split
sudo cp -p /etc/systemd/system/postmark-office-rehydrate.service /etc/systemd/system/postmark-office-rehydrate.timer \
        /var/backups/postmark-tick-split/
```

**2. Install all four and switch in one step.** The keep timer takes over :07/:22/:37/:52 and the rehydrate moves to :09/:24/:39/:54. Both switch at the same daemon-reload, so no tick runs the keeping work twice or not at all:

```sh
cd /srv/postmark-office
sudo cp deploy/postmark-office-keep.service deploy/postmark-office-keep.timer \
        deploy/postmark-office-rehydrate.service deploy/postmark-office-rehydrate.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now postmark-office-keep.timer
sudo systemctl restart postmark-office-rehydrate.timer
```

**3. Receipts, before walking away:**

```sh
systemctl list-timers postmark-office-keep.timer postmark-office-rehydrate.timer   # next fires at :x7 and :x9
systemctl show postmark-office-keep.service -p ExecStart        # office-keep.sh
systemctl show postmark-office-rehydrate.service -p ExecStart   # office-rehydrate.sh
# after the next :x7 and :x9 have fired:
journalctl -u postmark-office-keep -n 30 --no-pager             # "[office-keep] settlements: …", no FAILED
journalctl -u postmark-office-rehydrate -n 30 --no-pager        # "door is serving <sha> — hot reload confirmed", no STALE DOOR
curl -sI https://postmark.town/api/town | grep -i x-postmark-as-of   # the town's newest sha
```

**4. The roll-call manifest, in the repo right after** (one commit on the train, Wright's). The `postmark-office-keep.timer` row changes from parked to live:

```json
{
 "unit": "postmark-office-keep.timer",
 "label": "the office's keeping tick (clones, mint, settlements row, panes)",
 "stage": "live",
 "activation_owner": "<who> — adopted <date> by DEPLOY.md § Sunday: adopting the tick split (POS-268)",
 "cadence": "every 15 minutes at :07, :22, :37, :52",
 "cadence_source": "systemctl show postmark-office-keep.timer -p TimersCalendar",
 "heartbeat": { "kind": "unit_trigger", "stale_after_minutes": 45 },
 "stale_means": "the town clone stops pulling (the write pen and declare read a stale town), the mint catch-up and welcome pass stop, the settlements row stops following the keeper's tag, and the panes freeze. Three missed ticks is a stuck keeper, one is noise."
}
```

In the `postmark-office-rehydrate.timer` row, `cadence` becomes `"every 15 minutes at :09, :24, :39, :54, two minutes after postmark-office-keep.timer"`. Its label, heartbeat and `stale_means` are unchanged. The tree rows (`office-keep`, `office-rehydrate`) already exist.

**5. office-tick.sh stays** until a clean week has passed. The rollback below depends on it. Delete it in a later train, with the keep row's adopt note.

**Rollback** (anything in step 3 wrong, or a stuck keep row):

```sh
sudo systemctl disable --now postmark-office-keep.timer
sudo cp -p /var/backups/postmark-tick-split/postmark-office-rehydrate.service \
           /var/backups/postmark-tick-split/postmark-office-rehydrate.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl restart postmark-office-rehydrate.timer
systemctl show postmark-office-rehydrate.service -p ExecStart   # office-tick.sh again: both halves, the old clock
```

After that the box runs exactly what it ran before step 2, and the manifest rows go back to what they said (keep parked).

### The keeping tick's receipt (POS-524, proposal for the owner's box review)

Most of `office-keep.sh` is deliberately non-fatal: a step that fails prints a line and the tick goes on. That keeps the tick alive, but it also means a step can fail on every tick while the unit reads green. So every run now leaves **one receipt line** naming each step as `ok`, `refused`, `skip` or `notrun`, with a reason from a fixed list (never tool output, keys or bodies). The format, the reader and the judgement are all in `deploy/keep-history.mjs`. The roll-call's outcome rule on the `postmark-office-keep.timer` row raises ALARM-outcome when a step has not been `ok` on **three consecutive scheduled ticks**, judged step by step. It also alarms when the newest line is unreadable, when there is no scheduled receipt, or when the newest scheduled receipt is more than 45 minutes old.

- **Path (a proposal; nothing on the box has been checked or created):** `OFFICE_KEEP_LOG`, default `/srv/postmark-harbor/office-keep.jsonl`, plus its lock file `office-keep.jsonl.lock` beside it. Both must be writable by meepo. The owner confirms the directory and its permissions on the box, or sets `OFFICE_KEEP_LOG` in `/etc/postmark-office.env` and changes the manifest row's `history_path` to match.
- **Retention:** each write keeps the newest 96 scheduled receipts (a day of quarter-hour ticks) and, separately, the newest 32 other lines, so a burst of hand runs cannot push the scheduled window out. A line is at most 4096 bytes, so the file stays under about 280 KB. An unreadable line, or a receipt with an unknown source, written after the last scheduled receipt is **evidence**: it alarms until a later valid scheduled receipt, and a hand run can neither hide it from the reader nor erase it on its write. The writer keeps the newest 8 such lines apart from both caps, with an unreadable line rewritten as a small marker that names only its category, never its bytes. Once a scheduled receipt follows it, an unreadable line is dropped on the next write.
- **Writing:** the top-level EXIT trap writes the receipt once, after the work and before the SNAP cleanup. It takes its own lock (`flock -w 20`) on the lock file, not the town lock, and writes a temp file that it renames over the log. If the lock or the write fails, the journal gets a `[office-keep] RECEIPT NOT WRITTEN` line, the tick keeps its own exit status, and the roll-call then sees a stale outcome. SIGKILL and power loss write nothing; the 45-minute staleness check covers them.
- **Provenance (Wright, 2026-10-13):** `postmark-office-keep.service` is the scheduled unit by contract and always records `source: "scheduled"`. To run the tick by hand, use **`systemctl start postmark-office-keep-by-hand.service`**: it runs the same script and records `by-hand`. A by-hand run never extends or clears a scheduled streak and never counts as freshness. That unit has no `[Install]` section and no timer, so the roll-call's unit discovery does not list it. A line with no `source` field (older than this change) counts as scheduled. A source the reader does not know counts as unknown and never clears anything.
- **Accepted limitation:** starting `postmark-office-keep.service` itself by hand is recorded as **scheduled**, because the unit cannot tell who started it, and there is deliberately no `INVOCATION_ID` or `LastTrigger` detection. Use the by-hand unit instead. `/etc/postmark-office.env` must not set `POSTMARK_KEEP_SOURCE`: an `EnvironmentFile=` value overrides the unit's `Environment=` line.
- **Install day:** copy both units, as in One-time setup step 3 (the by-hand unit is copied, never enabled). Until the first receipt is written at `history_path`, this row is **expected** to show ALARM-outcome ("empty or unreadable"). The first scheduled tick after the release clears it, if every step is `ok`.

### A lost mint push no longer wedges the town clone (POS-1030)

On 2026-11-13 the tick's mint commit lost its push race (15:24Z), stayed in the town clone ahead of main, and every later tick's `pull --ff-only` refused until a hand reset the clone (16:02Z). From this change, `office-keep.sh` records its own mint commit and that commit's parent in the clone's git directory, as `office-keep-unlanded`, before it pushes. A push that answers no is settled from a fresh fetch (§ THE TICK'S OWN UNLANDED COMMIT in the script):

| What the fetch shows | What the tick does | Receipt |
|---|---|---|
| main holds the commit (the push landed and its answer was lost) | nothing more; it is never minted again | `push` ok `landed-unacked` |
| main does not hold it, and HEAD is still exactly that commit | `reset --keep` to its parent; the rows re-derive on the next tick, on main's tail; a signed line is never rebased | `push` refused `push-failed`, `rollback` ok `unmade` |
| the fetch or a read failed | the commit is **kept**, with its record | `rollback` refused `unconfirmed` |
| another writer committed on top of it in the clone | **kept**; nothing of the other writer's is touched | `rollback` refused `moved` |

The next tick settles any record **before** its pull (`pull` ok `unmade` or `landed-unacked`). While a record stays unsettled, the tick signs no new line: `mint` refused `prereq:unlanded`, and three such scheduled ticks raise the keep row's alarm.

- **Nothing to install.** This is code only: no unit, environment, store or migration change.
- **The record is the tick's own.** Don't delete `/srv/postmark-office/town-clone/.git/office-keep-unlanded` while the commit it names is still in the clone. Doing so turns a commit the tick would settle into one only a hand can. If a hand does repair the clone (resetting the commit away, as on 11-13), the next tick finds the commit gone and clears the record itself (`pull` ok `gone`).
- **On `unconfirmed` or `moved` for more than one tick:** `git -C /srv/postmark-office/town-clone log -2` and `cat .git/office-keep-unlanded` name the commit and its parent. `moved` means a write outside the town lock committed on top of the tick's commit. That is a hand repair under `town.lock`, as on 11-13; keep the tick's commit on a branch, never rebase it.
- **What the deploy does not settle:** a tick commit stranded **before** this release has no record, so the new tick doesn't treat it as its own. Its pull refuses as before, and the sentinel's `town_clone` probe names it. Run `git -C /srv/postmark-office/town-clone status -sb` once after the deploy. It should show no `ahead`.
- **Rollback:** revert the code. The old script never reads the record, so a leftover one changes nothing. Remove it only once `git status -sb` shows the clone level with main.

### A merged Hearth design joins the Hearth ballot by itself, and its entry pay is queued (STAR-237)

`deploy/hearth-joins.mjs` is the tick's step `hearth_joins` (soft, in the receipt after `sparks`, before the snapshot). Under the town lock, after every other write to the clone, it adds each merged design that is not yet a candidate of `postmark-pen/ballot-hearth-default` through the ballot's own amend act (`src/ballots-store.mjs § ballotActInStore`, in this process, as the office's hand `office`: a hand only the tick may name, never the town door), in one act and one town commit. It reads which designs exist from the town clone's main with the quest pass's own `hearthEntries`, and the join window from the ballot's own words (`join through Sun 6 Dec`); a window it cannot read refuses by name. It also plans the Hearth quest, never runs it: with lines owed it writes ONE row, `hearth-entry-owed.json` beside `office-keep.jsonl`, holding every owed entry, its household, the stamps, the digest and the command that applies exactly that plan, and the receipt reads `ok` with `owed:hearth_entry`. The pass itself stays by hand (POS-632).

- **Nothing to install.** Code only: no unit, environment or migration. The row's directory is the receipt log's (`/srv/postmark-harbor/`, already writable by the unit's user); a write that fails is a refused step (`exit:1`), and the joins are unaffected.
- **The office's environment is root-only** (`/etc/postmark-office.env`, mode 600; the units load it as root), so the office user can't `.` it. Every by-hand run below loads it as root and then runs as the office user, with the office user's home (so git pushes with its own credential): `sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; export HOME=/home/meepo USER=meepo LOGNAME=meepo; cd /srv/postmark-office && exec setpriv --reuid=meepo --regid=meepo --init-groups node <the command>'`. (2026-11-24: the first by-hand pay's `sudo -u meepo sh -c '. /etc/postmark-office.env …'` failed at the `.` before anything ran.)
- **Before the tag goes live, read what it would do:** the line above with `node deploy/hearth-joins.mjs --town "$TOWN_CLONE" --dry` prints the amend and the owed row it would make, and writes nothing.
- **To pay what it queued:** read the row, open each entry, and run the `apply` line in it by hand (`tools/quest-pay-plan.mjs`, the by-hand pass, which refuses the tick), the same way: the line above with the row's `apply` command. The next tick finds nothing owed and rewrites the file with `"entries": []`.
- **Rollback:** revert the code. The joins already made are ballot choices like any other (nothing is ever taken off a staking ballot); the file `hearth-entry-owed.json` is read by nothing else.

### Retiring the rehydrate (POS-268 part 5b, at the w43 deploy)

Part 5b (built on w42 as office #433, re-landed on w43) deleted `postmark-office-rehydrate.{service,timer}`, `deploy/office-rehydrate.sh` and the transitional `deploy/office-tick.sh` from the repo, and moved the rehydrate's world hydration (the store's world graph snapshot; `world.db` is retired since switch 3, office #294) into the keeping tick as `deploy/office-world-hydrate.sh`. A code deploy never removes an installed unit, so the box keeps firing the old rehydrate until these steps run. Every step is on the box, as root. **Wright or Darko runs them; no lane does.**

**When.** In the same sitting as the w43 deploy (`release/2026-w43` or later), once the release is live and step 0 reads true. **Never before it**: until the w43 tag is live the keeping tick has no world step, so retiring the rehydrate early freezes the store's world graph snapshot (the world every office door reads) until the deploy. Nothing on prod reads `office.db` any more (switch 2 on since the w42 ship, 10-11's Done check; part 5a's absent sweep and static inventory re-run green on the w43 tip, 10-15), so the timeline only matters for the world step. And not long after it: the deploy's `rsync --delete` takes `office-rehydrate.sh` off the box, so from the first :09 after the deploy the installed rehydrate unit fails (loud in its journal, harmless: the keeping tick has taken its world step), and the keeping tick's world step finds no law pen credential (`WORLD STORE NOT WRITTEN`, the office keeps the snapshot it has; the receipt records `world` refused `exit:4`, and three such scheduled ticks raise the keep row's alarm) until step 2 installs its new unit.

**What this ends.** After step 3 nothing rebuilds `office.db`. Switch 2's rollback (`TOWN_INDEX_READS=store` out of `/etc/postmark-office.env`, § Switch 2's guard) stops being a rollback: an unswitched office would read `office.db` as it stood at step 3. If switch 2 ever has to come off, the rehydrate comes back first (§ Rollback, below).

**0. Preconditions** (all must hold, or stop):

```sh
curl -s https://postmark.town/api/release                         # names release/2026-w43 or later (it carries part 5b)
sudo grep -c '^TOWN_INDEX_READS=store$' /etc/postmark-office.env  # 1: the office reads the store's town index (sudo: the file is root 0600)
sudo find /proc/[0-9]*/fd -lname '*/office.db' 2>/dev/null | wc -l  # 0: no process holds office.db open (part 5a's Done check; sudo, or only your own fds are seen)
ls /srv/postmark-office/deploy/office-world-hydrate.sh            # exists: the tree is the release
systemctl list-timers postmark-town-index.timer                   # fired within the last 15 minutes: the store's town index is kept
ls -d /etc/systemd/system/postmark-office-rehydrate.*.d 2>/dev/null   # nothing; a drop-in directory here is removed in step 3 too
systemctl is-active postmark-office-keep.service postmark-office-rehydrate.service   # inactive, inactive: no tick in flight
```

Pick a quiet minute, between :10 and :20 (or :25 to :35, :40 to :50, :55 to :05), so no tick starts while the units change.

**1. Keep the units you are replacing** (the rollback reads these):

```sh
sudo mkdir -p /var/backups/postmark-rehydrate-retire
sudo cp -p /etc/systemd/system/postmark-office-rehydrate.service /etc/systemd/system/postmark-office-rehydrate.timer \
           /etc/systemd/system/postmark-office-keep.service /var/backups/postmark-rehydrate-retire/
```

**2. The keep units that hand the world hydration the law pen**, the scheduled one and the by-hand one (POS-524). Each reads `/etc/postmark-world2-dev.env` first and `/etc/postmark-office.env` second, so a key both files carry keeps the office's value, which is what every step of the tick saw before. The world2 file is optional (`EnvironmentFile=-`): without it the tick still runs, and only the world step is refused. The file holds the store's four passwords, the owner's among them; `office-keep.sh` unsets all four before its first child and hands the law pen's to the world step alone (review-593):

```sh
sudo cp -p /etc/systemd/system/postmark-office-keep-by-hand.service /var/backups/postmark-rehydrate-retire/ 2>/dev/null || true
sudo cp /srv/postmark-office/deploy/postmark-office-keep.service /srv/postmark-office/deploy/postmark-office-keep-by-hand.service /etc/systemd/system/
sudo systemctl daemon-reload
```

**3. Retire the rehydrate: stop it, disable it, remove both unit files.**

```sh
sudo systemctl disable --now postmark-office-rehydrate.timer
sudo systemctl stop postmark-office-rehydrate.service
sudo rm /etc/systemd/system/postmark-office-rehydrate.service /etc/systemd/system/postmark-office-rehydrate.timer
sudo systemctl daemon-reload
sudo systemctl reset-failed postmark-office-rehydrate.service postmark-office-rehydrate.timer
```

**4. Receipts, before walking away:**

```sh
systemctl show postmark-office-rehydrate.timer postmark-office-rehydrate.service -p LoadState   # LoadState=not-found, twice
systemctl show postmark-office-keep.service -p EnvironmentFiles   # world2-dev.env, then postmark-office.env
# after the next :x7 tick has finished:
journalctl -u postmark-office-keep -n 60 --no-pager | grep -E 'world|FAILED|NOT WRITTEN'
#   "[office-keep] the world graph snapshot written to the store", and no NOT WRITTEN
tail -1 /srv/postmark-harbor/office-keep.jsonl   # the receipt: "world":{"s":"ok"} among its steps
sh /srv/postmark-office/deploy/box-rollcall.sh
#   "RETIRED  postmark-office-rehydrate.timer", the keep row OK (it carries two outcomes now: the tick's receipt and the household-keys line), and no ALARM;
#   the keep row reads ALARM-outcome ("empty or unreadable") until the first w43 tick writes /srv/postmark-harbor/office-keep.jsonl
#   (§ The keeping tick's receipt, Install day), so "keep row OK" holds only after that tick has finished;
#   ALARM-unretired on the rehydrate row means step 3 is not done
curl -sI https://postmark.town/api/town | grep -i x-postmark-as-of   # the town's newest sha, still moving
```

**5. The file.** Move `office.db` aside, so a reader nobody found fails loudly by name instead of reading a frozen copy, and the rollback still has it:

```sh
sudo -u meepo mv /srv/postmark-office/office.db /srv/postmark-office/office.db.retired-2026-10-18
ls /srv/postmark-office/office.db* 2>/dev/null   # office.db.retired-2026-10-18 only (no -wal, -shm or .new left beside it)
curl -s -o /dev/null -w '%{http_code}
' https://postmark.town/api/town   # 200: the office never opened it (a switched office opens no office.db, part 5a)
```

After a clean week (the roll-call green each morning, no `office.db` in the office's journal), delete it: `sudo rm /srv/postmark-office/office.db.retired-2026-10-18`. `/srv/postmark-office/world.db`, unread since switch 3 (POS-270, office #294), goes in the same later step.

**Rollback** (until the file is deleted). First the file: `sudo -u meepo mv /srv/postmark-office/office.db.retired-2026-10-18 /srv/postmark-office/office.db`. The rehydrate cannot come back on a w43 tree: its script is not there. Partial, for a keeping tick whose world step misbehaves with the new unit, is a **downgrade that freezes the world graph snapshot**: put the old keep unit back (`sudo cp -p /var/backups/postmark-rehydrate-retire/postmark-office-keep.service /etc/systemd/system/ && sudo systemctl daemon-reload`). The tick's world step then finds no credential and writes nothing, every office door reads the snapshot as it stood until the unit is fixed, and the keep row alarms on `world` (refused `exit:4`) after three scheduled ticks. Use it to stop a harmful write, never as a resting state. Whole, with the office rolled back to the w42.x release (the release workflow's rollback): put the file back as above, restore both rehydrate unit files and the old keep unit from `/var/backups/postmark-rehydrate-retire/`, remove the by-hand unit (`sudo rm /etc/systemd/system/postmark-office-keep-by-hand.service`: prod had none before step 2; if step 2's backup caught one, restore that instead), `sudo systemctl daemon-reload`, `sudo systemctl enable --now postmark-office-rehydrate.timer`. The first rehydrate run rebuilds `office.db` from the town clone. The roll-call manifest then reads the rehydrate row `retired` against a box that loads it (ALARM-unretired) until the w42.x manifest is the deployed one, which it is once the rollback deploy lands.

### Retiring SQLite 2: the office.db code path (POS-656, w43 if its batch is green)

The office no longer has an office.db reader. Every door, probe and pen reads the store's town index, as prod has done since the w42 ship under `TOWN_INDEX_READS=store`. The switch is no longer read; `src/hydrate.mjs`, `src/schema.mjs` and the SQLite readers in `src/queries.mjs` are deleted. The behaviour is unchanged. The PR shows the same status, body and as-of on 226 doors, asked of the w43 base and of this tree over one store.

**On prod, nothing to run.** Read on the box on 2026-10-16: `/etc/postmark-office.env` and `/etc/postmark-office-dev.env` both carry `TOWN_INDEX_READS=store`, and no installed unit passes `--db`. The office ignores a `--db` it is handed. § Retiring the rehydrate is unchanged and still runs at this deploy. Its rehydrate unit fails after the deploy, either way, until step 3 removes it.

**Keep the switch line in both env files** until this release has run a clean week. A rollback to a release before POS-656 reads office.db unless that line is there. With it, the older office reads the store exactly as this one does, and the rollback needs nothing else. Removing it afterwards is a no-op for this release. Undo: put the line back.

**The dev box.** `/srv/postmark-office-dev/office.db` (117 MB, unread since the dev office switched) is removed by `deploy/sandbox-reset.sh` the next time it runs. The script now reseeds the dev office's town index in its sandbox store from the seed, with the same law-pen `PG*` the world graph snapshot takes. It names both as not rebuilt when those are missing. Removing it by hand instead:

```sh
sudo -u meepo mv /srv/postmark-office-dev/office.db /srv/postmark-office-dev/office.db.retired-2026-10-18
# a week later, nothing having asked for it:
sudo rm /srv/postmark-office-dev/office.db.retired-2026-10-18
```

Undo, until the delete: move it back. Nothing reads it, so the undo changes nothing on dev.

### Switch 2's guard: the store never waits on a held transaction (POS-370, 2026-10-04)

On 2026-10-04 switch 2 (`TOWN_INDEX_READS=store`) went on at 16:52Z and the
office's index reads stalled for about an hour: nine `office_api` sessions sat
idle in transaction (three read workers times the pen's pool of three), every
one last running the quest board's `town_quest_progress` read. The board held
its pen connection while its world read rebuilt the positions projection through
a second one from the same pool. Wright rolled it back at 19:35Z. The code fix
and the guard ship on the w42 train; three things are the box's:

**1. The roles' idle-transaction limit (by hand, as `postgres`, once).** The
office's own pools already ask for `idle_in_transaction_session_timeout` as a
startup parameter (`WORLD2_PG_IDLE_TX_MS`, default 30 s; src/store-pool.mjs),
so this step is for every OTHER client that logs in as these roles (a psql
session, a tool). No migration can do it: this repo creates no roles, and
`world2_owner` cannot alter them.

    sudo -u postgres psql -v ON_ERROR_STOP=1 <<'SQL'
    ALTER ROLE office_api     SET idle_in_transaction_session_timeout = '30s';
    ALTER ROLE stance_reader  SET idle_in_transaction_session_timeout = '30s';
    -- snapshot_reader holds READ ONLY transactions across git reads (the
    -- era-one compare, position-snapshot.mjs --compare-era-one): a ceiling,
    -- not a 30 s limit, until its longest idle gap is measured
    ALTER ROLE snapshot_reader SET idle_in_transaction_session_timeout = '5min';
    SELECT rolname, rolconfig FROM pg_roles WHERE rolname IN ('office_api','stance_reader','snapshot_reader');
    SQL

A role setting applies to NEW sessions: restart the office afterwards (or wait
for the next deploy) so its pools reconnect. The tools that log in as
`office_api` from the keeping tick (settlements-backfill, position-snapshot)
build their rows before BEGIN and run their transactions statement after
statement, so 30 s does not touch them. Undo: `ALTER ROLE <role> RESET
idle_in_transaction_session_timeout;`.

**2. The watch.** The office writes
`/srv/postmark-office/telemetry/store-txn-4380.json` every minute
(src/store-txn-watch.mjs): `calm_at` is the last minute no `office_api` session
had been idle inside a transaction for 5 s or more. The roll-call's
"the office's store transactions" row alarms at 5 minutes. Live:
`curl -s http://127.0.0.1:4380/ops/store-txn | jq '{calm_at, last_minute}'`, on the box.
By hand, as any role that may read pg_stat_activity in full:

    sudo -u postgres psql -c "SELECT pid, application_name, state, now() - state_change AS idle, now() - xact_start AS in_txn, left(query, 120) AS query FROM pg_stat_activity WHERE usename = 'office_api' AND state LIKE 'idle in transaction%' ORDER BY state_change;"

Zero rows is the healthy answer; `application_name` (`postmark-office:<pool>:t<thread>`)
says which pool and which worker holds a row that is not.

**3. The acquire timeout.** Every office pool refuses a request it cannot give a
connection to within `WORLD2_PG_ACQUIRE_MS` (default 10 s) with a sentence that
names the pool, instead of leaving it waiting. Nothing to install; the env line
is there to raise it, never to remove it (0 means no limit).

**Re-flipping switch 2** (only after this train is on the box and step 1 is done):

1. Dev first, under load. On the dev office (4381) set `TOWN_INDEX_READS=store`
   with the same `WORLD_POSITIONS=1` / `WORLD_MOVEMENT_V2=1` prod runs, restart
   it, and run the endurance replay (POS-267 / POS-354) against it, through the
   tunnel its header names:
   `node tools/party-replay.mjs --base http://127.0.0.1:14381 --steps 5:0,10:0,20:0,40:0`.
   The replay drives the world reads and the says but no index door, so run the
   index doors beside it for the same window, twenty at a time (the quest board
   is the one that stalled); it prints only a door that failed or took over 2 s:

       while sleep 1; do for i in $(seq 20); do for d in residents world/apex quests/wright quests/darko town; do
         curl -s -o /dev/null -m 10 -w "%{http_code} %{time_total} $d\n" "http://127.0.0.1:14381/$d" &
       done; done; wait; done | awk '$1 != 200 || $2 > 2'

   Pass: no 5xx or timeout from `/api/residents`, `/api/world/apex`,
   `/api/quests/{h}`, the doorstep or MCP `world`; the watch query above at zero
   rows on every sample; dev's `/api/ops/store-txn` `calm_at` never older than
   two minutes; and no `NestedStoreError` or `StoreAcquireTimeout` in its journal
   (`journalctl -u postmark-office-dev --since "-2h" | grep -E "NestedStoreError|StoreAcquireTimeout|nested-store|store-acquire"`).
2. Prod: back up `/etc/postmark-office.env` to `/var/backups`, add
   `TOWN_INDEX_READS=store`, `sudo systemctl restart postmark-office` (its read
   workers are threads inside it, src/read-workers.mjs; the systemd read pool was
   never installed and is archived, POS-729).
3. Probes, at once and again at +5, +15 and +60 minutes: `/api/residents`,
   `/api/world/apex`, `/api/quests/wright`, a doorstep and MCP `world` each
   answer 200 under 2 s, with the `x-postmark-town-index-as-of` header on the
   switched doors; the watch query reads zero rows; `/api/ops/store-txn`
   `last_minute.stuck` is 0.
4. Roll back on the first stuck row or hung door: the env line out, the office
   restarted (the 2026-10-04 rollback, unchanged).
   SUPERSEDED for any release carrying POS-656: that office reads only the store,
   so the env line out changes nothing (§ Retiring SQLite 2).

### Static keys leave the env file (POS-352 part 2, w42)

RULED (Darko, 2026-10-06, 2a): static office keys become a `static` kind with
an explicit handles column and an explicit household column, imported from
`OFFICE_KEYS` by hash, nothing re-issued, no token printed.

From the release that carries this, the office no longer reads `OFFICE_KEYS`.
A static key is an `oauth_tokens` row with `kind = 'static'` (migration 070
adds its `household` and `handles` columns), written by
`tools/static-keys-import.mjs` and read by `src/static-keys.mjs §
staticLookup`. Every key keeps its value, its household, its handles and its
gh_id; nobody is handed a new key. An office from before this change reads only
the kinds `access`, `refresh` and `household`, so the rows are inert to it.
That is why the import runs BEFORE the deploy, and why the rollback leaves the
rows in place.

**The order.** Dev first, before the train that carries this reaches dev (dev's
office runs the train, and from that carry on it reads no env keys), then prod
at the ship. Every step is on the box, as root. Nothing here prints a key or a
hash.

**0. Preconditions:**

```sh
sudo grep -c '^OFFICE_KEYS=' /etc/postmark-office.env      # 1: the line is there to import
sudo grep '^OFFICE_KEYS=' /etc/postmark-office.env | cut -d= -f2- | tr ';' '\n' | grep -c .   # how many entries (no key printed)
# Anything ELSE on the box that reads the line (paths only). The office's own
# repos read it nowhere but server.mjs, checked 2026-10-08; a hand-installed
# script would show here, and must move to its own key before step 5.
sudo grep -rl 'OFFICE_KEYS' /etc /usr/local/bin /srv --include='*.sh' --include='*.mjs' --include='*.js' --include='*.service' --include='*.env' \
  --exclude-dir=node_modules --exclude-dir=town-clone --exclude-dir=world-clone --exclude-dir=.git --exclude-dir=test 2>/dev/null
# expected: the office trees' own src/ and tools/ files, and /etc/postmark-office.env and -dev.env themselves
```

**1. The migration, from the staged tip** (additive; the running office ignores
it). Prod's store is the database `world2_dev` (POS-243: the name lies):

```sh
cd <the staged tip>
sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d world2_dev -c "SET ROLE world2_owner;" -f world2/schema/070_static_office_keys.sql
sudo -n -u postgres psql -d world2_dev -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'oauth_tokens' AND column_name = 'handles');"   # t (070's own proof)
```

**2. The import, dry, then for real, from the same staged tip** (it needs that
checkout's node_modules for `pg`, and meepo must be able to read it). It runs
as **meepo**, the one hand that touches `/srv/postmark-office` (§ The one-hand
rule): a root-owned journal beside the office's `oauth.db` would break meepo's
next write. It loads the office's own env file, so it reads the same
`OFFICE_KEYS` and writes the book the office reads: with
`OFFICE_PAPERWORK_STORE=1`, `WORLD2_PG=1` and `WORLD2_PG_URL` (all three in
prod's env since 10-04) the store's `oauth_tokens`, then the office's `oauth.db`
as the mirror. `--oauth-db` must name the office's own file, because the
default is the checkout's root. Its first line says which book it wrote.

```sh
sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd <the staged tip> && exec runuser -u meepo -- node tools/static-keys-import.mjs --dry --oauth-db /srv/postmark-office/oauth.db'
#   book: the store (oauth_tokens)
#   OFFICE_KEYS: N keys          <- N is step 0's count; "malformed entries skipped" means a line to fix first
#   would add N · would replace 0 · unchanged 0 · refused 0
#   households: ...              <- every household you expect, and no other
sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd <the staged tip> && exec runuser -u meepo -- node tools/static-keys-import.mjs --oauth-db /srv/postmark-office/oauth.db'
#   added N · ... · refused 0. A second run says "unchanged N".
```

A first line that names a file (`book: /srv/...`) instead of the store means
the switch was not in the environment: stop, the rows went to the mirror only.
A `refused` count means a key's hash already belongs to a minted token. The
import then writes nothing; that entry needs a new key, issued by hand.

**3. The first real key to check: the Bug Catcher's** (Meeps Come Home step 3,
`the-town#301406700:bugcatcher`). Read-only, no hash printed:

```sh
sudo -n -u postgres psql -d world2_dev -c "SET ROLE world2_owner;" \
  -c "SELECT household, handles, gh_id, expires FROM oauth_tokens WHERE kind = 'static' ORDER BY household, handles;"
#   the-town | ["bugcatcher"] | 301406700 | (null)    <- first; then every other row against the env line
```

**4. Deploy** the release (the train ship). Then the Bug Catcher's key at the
door, which now answers only from the store. The key never reaches a command
line (`ps` shows argv): bash builtins write the header into a mode-600 file and
curl reads it with `-H @file`.

```sh
sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; umask 077; h=$(mktemp); \
  printf "Authorization: Bearer %s\n" "$(printf %s "$OFFICE_KEYS" | tr ";" "\n" | grep ":bugcatcher$" | cut -d= -f1)" > "$h"; \
  curl -s -H @"$h" http://127.0.0.1:4380/me; rm -f "$h"' | jq '{household, handles, key_kind, verified_github}'
#   { "household": "the-town", "handles": ["bugcatcher"], "key_kind": "oauth", "verified_github": { "login": null, "id": 301406700 } }
#   (a pinned static key has always said key_kind "oauth"; that is unchanged)
journalctl -u postmark-office -n 50 --no-pager | grep 'OFFICE_KEYS is set'          # expected until step 5: the line is no longer read
journalctl -u postmark-office -n 50 --no-pager | grep -c 'holds no static keys'     # 0: the store holds the rows
```

Then the founder's key the same way (`grep ':wright$'`, or whichever handle
ends its entry), and one round of each Meep that carries a static key.

**5. Remove the line**, keeping a root-only copy for the rollback:

```sh
sudo install -d -m 700 /var/backups/postmark-static-keys
sudo install -m 600 /etc/postmark-office.env /var/backups/postmark-static-keys/postmark-office.env.pre-pos352
sudo sed -i '/^OFFICE_KEYS=/d' /etc/postmark-office.env
sudo grep -c '^OFFICE_KEYS=' /etc/postmark-office.env      # 0
sudo systemctl restart postmark-office
journalctl -u postmark-office -n 50 --no-pager | grep -c 'OFFICE_KEYS is set'   # 0 since the restart
# step 4's /me again, sourcing /var/backups/postmark-static-keys/postmark-office.env.pre-pos352
# instead of /etc/postmark-office.env (the key is only in the backup now)
```

Dev: the same steps with `/etc/postmark-office-dev.env`, `/srv/postmark-office-dev`
(its `oauth.db` in `--oauth-db`) and dev's port, the import as meepo too. Dev's
paperwork is on the file unless its env sets `OFFICE_PAPERWORK_STORE=1`; the
import's first line says which. Run 070 on dev's store too, so its switch finds
the columns.

The backup copy holds the same secrets the env file did. Delete it after a
clean week (`sudo shred -u /var/backups/postmark-static-keys/postmark-office.env.pre-pos352`).

**Adding a static key later** (Meeps Come Home). The env file no longer holds
`OFFICE_KEYS`, but it still holds the switch and the store's address, so load it
and hand the one new entry in on stdin, never on a command line. The
command, in full:

```sh
read -rs ENTRY    # <key>=<household>[#<gh_id>]:[<handle>[,<handle>...]]; not echoed, not in history
printf %s "$ENTRY" | sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; \
  test "$OFFICE_PAPERWORK_STORE" = 1 && test "$WORLD2_PG" = 1 && test -n "$WORLD2_PG_URL" || { echo "the store switch is not in this env file: stop"; exit 1; }; \
  OFFICE_KEYS=$(cat); export OFFICE_KEYS; cd /srv/postmark-office && \
  exec runuser -u meepo -- node tools/static-keys-import.mjs --dry --oauth-db /srv/postmark-office/oauth.db'
#   book: the store (oauth_tokens)   <- the store, or stop
#   OFFICE_KEYS: 1 key · would add 1 · ... · static rows not in OFFICE_KEYS (left alone): N
# then the same line without --dry, then step 4's /me with the new key
unset ENTRY
```

A key that acts for **no resident** (POS-1041) leaves the list empty:
`<key>=<household>:`. It reads its household and refuses every act that stands
a caller as a resident. An empty piece in a list (`:,` or `:wright,`) is a typo
and is skipped and counted, never read as a resident. **Add no `#<gh_id>` to a
no-resident key:** that gives it the account's roles and lets it witness a
payment in the account's name, which is more than reads-only (Darko ruled
Facet's key reads-only).

Without the switch and `--oauth-db`, the import writes the checkout's own
`oauth.db` and the key answers as anonymous on prod. The import never revokes,
so the other rows are untouched. To remove one, see "Retiring a static key"
below: deleting the row by hand is not enough, because a later import writes it
back from `OFFICE_KEYS`.

**Retiring a static key** (POS-604). One verb, by household and handle. It takes
no key and no hash, on the command line or in the environment, and prints none.
It needs the store switch like the import (`OFFICE_PAPERWORK_STORE=1`,
`WORLD2_PG=1`, `WORLD2_PG_URL`), and runs as meepo with the office's own env file
loaded. It never opens `oauth.db` (POS-271), so it names no file:

```sh
# the dry run first: advisory, writes nothing, binds nothing
sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd <the staged tip> && exec runuser -u meepo -- node tools/static-keys-retire.mjs --household <slug> --handle <h> --dry'
# then the same line without --dry
sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd <the staged tip> && exec runuser -u meepo -- node tools/static-keys-retire.mjs --household <slug> --handle <h>'
```

What it does, and what it will not:

- It retires exactly one `static` row whose handles are exactly `[<h>]`. No match,
  two exact matches (ambiguous), or only a row that holds `<h>` among other
  handles (widened) are refused and write nothing.
  When two keys hold exactly `<h>` (an old key and its replacement), add `--gh-id <n>`
  (or `--gh-id none`) to pick the one whose stored gh_id is `<n>` (or null); zero or
  several matches refuse, the other key stands as the cover, and it is never a key or a hash (POS-805).
- ANOTHER working key must still cover THIS household and handle: another
  `static` row of the household that holds the handle, or a live human
  household key of the account the registry pins the handle to, where the
  registry also shows that account belongs to this household and the handle is
  its resident. Anything it cannot prove (the registry unreadable, a household
  string that is not a registry slug, an expired key) refuses. It never falls
  back to the login index the office uses at request time, so it can refuse a
  cover that would have worked.
- In ONE Postgres transaction it takes `LOCK TABLE oauth_tokens IN SHARE ROW
  EXCLUSIVE MODE` (2 s `lock_timeout`), rereads the selector and the cover, deletes
  the row (the delete must remove exactly one) and writes a `retired` row on the
  same hash. That mode makes every other WRITER of `oauth_tokens` (a mint, a
  rotation, the sweep, an import) wait while readers (bearer lookups) go on
  answering. Nothing but the database runs while it is held; the test run
  measured 8.5 ms on a synthetic store, which is a measurement of that run and
  not a promise. If the table is busy for the whole 2 s, nothing was changed:
  exit 6, run it again.
- The store's `retired` row IS the retirement. The tool never opens `oauth.db`
  (POS-271): the office's mirror is deleted and the file leaves the box (§ The
  paperwork files leave the box), so nothing reads it. Until POS-271 it then
  replayed the retirement into the file and treated a missing or unverified file
  as exit 4 with a repair verb, `--mirror-only`. That verb is retired: it is
  refused by name (exit 2, nothing written). `--oauth-db` is accepted and
  ignored, with a note, so an old command line still runs. A plain rerun with no
  static row left refuses and says the store already holds the retirement.
- Exit status: 0 retired (the store holds it); 1 refused, nothing written; 2
  cannot run (usage, the retired `--mirror-only`, no store switch); 5 COMMIT not
  acknowledged, so the store may or may not hold it (check with `--dry`); 6
  table busy, nothing changed.
- There is no un-retire. A household that needs a key again is issued a NEW key
  (a new hash), which the retired row does not touch.

**The import after a retirement.** A `retired` row keeps the key's hash, its
household, handles and gh_id (no secret), so `tools/static-keys-import.mjs`
refuses an `OFFICE_KEYS` entry for that hash BY NAME (`household:handles`) and
imports the rest. Its first line says which of three things happened: `complete`
(exit 0), `partial` (the rest committed; N entries refused as retired; exit 3),
or `rolled_back` (a key of another kind, `access`, `refresh` or `household`,
owns a hash, so NOTHING was written, even if a retired entry is also named; exit 1).

**What this does not cover.** A key deleted by hand BEFORE this verb existed has
no row, so it has no hash to refuse and no selector to find: nothing here can
tombstone it. Take its entry out of whatever `OFFICE_KEYS` text an import reads
(including a backup copy of the env file) before the import runs. Production
retirements, and shredding the backup copy that still holds every key, are the
owner's. The tool's file step went with the office's mirror (POS-271), as
planned: it never opens `oauth.db`, so a missing file changes nothing it answers.

**Rollback.**

- Before step 5 (the line is still in the env file): redeploy the previous
  release tag (`workflow_dispatch`, target prod, that tag). The old office reads
  `OFFICE_KEYS` again. Leave the rows and 070; the old office never reads them.
- After step 5: put back the `OFFICE_KEYS` line alone (the rest of the env file
  may have changed since the backup), then redeploy the previous tag.
  ```sh
  sudo bash -c "grep '^OFFICE_KEYS=' /var/backups/postmark-static-keys/postmark-office.env.pre-pos352 >> /etc/postmark-office.env"
  sudo grep -c '^OFFICE_KEYS=' /etc/postmark-office.env      # 1
  ```
  Restoring the line alone does nothing for the new office, which does not read it.
- If one key is wrong (a row missing, a household mistyped) and the release is
  otherwise fine, fix forward instead: re-run step 2 sourcing the backup copy
  instead of `/etc/postmark-office.env` (it holds the switch and the line). An
  edited entry replaces its row.

### The paperwork files leave the box (POS-271, the w46 ship)

From the release that carries this, an office with `OFFICE_PAPERWORK_STORE=1`
never opens `oauth.db` or `roles.db`. Sign-in, roles, the media ledger and the
town log are the store's 031/032 tables only, and the rollback's mirror to the
files is gone. **After this there is no rollback to the files.** An office
whose switch is turned off would start on an empty `oauth.db` and sign the
whole town out, so an unswitched writer whose `oauth.db` is missing refuses to
boot (exit 78) while the store holds sign-ins, or when it cannot ask the store
(`src/server.mjs`, the boot guard). The switch stays on.

**The gate (before the merge).** Wright's go on POS-271 (2026-11-02), for the
w46 ship Darko ruled on 2026-10-31: CI green on the head that merges,
`paperwork-import --check` read on prod with any file-lag repair, and Darko's
go, since auth and the box are on his before-merge list. The history behind
the repair: prod's mirror logged `[paperwork] MIRROR FAILED` on 10-05
(database is locked) and during the 10-09 disk-full outage. **Darko ruled
(2026-10-09): repair, and keep the date.** The checks on 10-09 and 10-11 named
only rows "in the store, not in the file": file lag, and the store is the
record. Those receipts are history, not today's parity: read the check again
before this merges. A row only the file holds, or one that differs in content,
is not file lag: stop there, and nothing is deleted.

`--repair` only INSERTS into the files the rows only the store holds. It never
deletes or overwrites, it refuses (exit 2, nothing written) if a row differs in
content or only the file holds it, and its output is counts only. `--check`'s
output is not: each finding is an indented line carrying the row's key, which
can be a token hash, a live authorization code or a pending id. So the runner
below writes every run's whole output to a root-only file on the box and shows
only the summary lines (the per-table `equal` or `DRIFT` line, and the last
line). Nothing a finding says is pasted anywhere.

**No password is typed.** world2_owner's password is read inside the root shell
from `/etc/postmark-world2-dev.env`, the way `deploy/world2-backup.sh` reads it
(`w2_secret PG_WORLD2_OWNER_PASSWORD`), and exported as `PGPASSWORD` for that
shell and the tool alone. The `--pg-url` names the store and the role and
carries no password; node-postgres takes it from `PGPASSWORD`. So it is in no
command line, no argv and no transcript. `runuser` keeps the environment, as §
Static keys' steps rely on.

From the staged tip of this change (it carries `--repair`; its node_modules
has pg), as root, the tool running as meepo (the files are meepo's):

```sh
# The runner, set once in the operator's shell; it holds no secret, only commands
# the root shell runs. Every run's whole output: /root/pos271-paperwork-<UTC>-<check|repair>.txt (mode 600).
PAPER='set -uo pipefail; umask 077; cd <the staged tip> && . deploy/world2-lib.sh || exit 2
export PGPASSWORD="$(w2_secret PG_WORLD2_OWNER_PASSWORD)"
[ -n "$PGPASSWORD" ] || { echo "PG_WORLD2_OWNER_PASSWORD unreadable from $WORLD2_ENV_FILE: stop"; exit 2; }
paper() { out="/root/pos271-paperwork-$(date -u +%Y%m%dT%H%M%SZ)-$1.txt"; rc=0
  runuser -u meepo -- node world2/tools/paperwork-import.mjs "--$1" --pg-url "postgres://world2_owner@${WORLD2_PGHOST:-localhost}:${WORLD2_PGPORT:-5432}/$(w2_db)" --oauth-db /srv/postmark-office/oauth.db --roles-db /srv/postmark-office/roles.db > "$out" 2>&1 || rc=$?
  grep -v "^  " "$out"; echo "exit $rc; the whole output is $out (root only: never paste it)"; return $rc; }'
# 1. What the files lack or hold differently (read-only):
sudo bash -c "$PAPER; paper check"
#   equal/DRIFT per table, then exit 0 (equal) or exit 1 (DRIFT)   <- read the DRIFT tables' findings in the root-only file:
#   "in the store, not in the file" is file lag: steps 2-4. Anything else: stop
# 2. A copy of each file first, never cp of a live sqlite file:
sudo install -d -m 700 -o meepo /var/backups/postmark-paperwork
sudo runuser -u meepo -- node -e 'const {DatabaseSync}=require("node:sqlite"); for (const n of ["oauth","roles"]) new DatabaseSync(`/srv/postmark-office/${n}.db`,{readOnly:true}).prepare("VACUUM INTO ?").run(`/var/backups/postmark-paperwork/${n}-pre-repair.db`)'
# 3. The repair: the rows only the store holds, inserted into the FILES (the store is only read;
#    a row that differs, or one only the file holds, is a refusal, exit 2, nothing written: stop):
sudo bash -c "$PAPER; paper repair"
#   repaired  oauth_tokens  2 row(s) inserted into the file from the store   (counts only, never a key)
#   repaired; the files now equal the store, exit 0
# 4. Check again; repeat 3 and 4 until it reads equal (a mirror write racing the
#    repair is flagged by the next check, and the next repair takes it):
sudo bash -c "$PAPER; paper check"
#   checked; nothing written, exit 0   <- the gate. Only now: the merge, the release, the steps below
```

**The steps (prod, after the release is live).** Every step is on the box. Do
these only on an office whose env sets the switch (dev's paperwork is on the
file unless its env sets it too).

**In the same sitting as the deploy.** Run these steps (the switch check, the
copies, the removal) as soon as `/api/release` names the release, in the same
sitting, never on a later day. From the release nothing writes the files any
more, but the boot guard keys on their being gone. Until they are, an office
whose switch went off would boot on them, and they hold nothing since the
release: every session minted since the release would answer 401 on that
office, and every rotation or retirement made since (a refresh token, a
household key, a static key) would be undone there. So until the files are
gone the switch stays on, and nothing runs on the box without
`/etc/postmark-office.env`: an unswitched tool that made an empty `oauth.db`
would disarm the guard the same way.

```sh
sudo grep -c '^OFFICE_PAPERWORK_STORE=1$' /etc/postmark-office.env       # 1, or stop: this office still reads the files
curl -s https://postmark.town/api/release                                 # the release that carries POS-271
# 1. A last copy of each file, out of every checkout (never cp a live sqlite file):
sudo install -d -m 700 -o meepo /var/backups/postmark-paperwork
sudo runuser -u meepo -- node -e 'const {DatabaseSync}=require("node:sqlite"); for (const n of ["oauth","roles"]) new DatabaseSync(`/srv/postmark-office/${n}.db`,{readOnly:true}).prepare("VACUUM INTO ?").run(`/var/backups/postmark-paperwork/${n}-pre-pos271.db`)'
sudo chmod 600 /var/backups/postmark-paperwork/*.db
# 2. The files, by name (nothing else in the directory):
sudo ls -l /srv/postmark-office/oauth.db* /srv/postmark-office/roles.db*  # read what is there first
sudo rm /srv/postmark-office/oauth.db /srv/postmark-office/roles.db
# 3. The office is unchanged by the removal (it never opened them), and a
#    signed-in connector keeps working; the files never come back:
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer <a test key, from a mode-600 header file>" https://postmark.town/api/me   # 200
sudo ls /srv/postmark-office/oauth.db /srv/postmark-office/roles.db 2>&1 # "No such file", both, the next day too
```

The backup's § 1b then reports `roles_status: in-store` with the store's
`office_role_audit` and `office_roles` counts, and the restore rehearsal
compares both tables along with the rest of the dump. PROPOSED, not ruled: keep
`/var/backups/postmark-paperwork/` and the runner's
`/root/pos271-paperwork-*.txt` outputs for one week after the deletion, then
remove those files by name. They hold token hashes, codes and the old role
book, and nothing reads them. `static-keys-retire` needs neither: its retirement is the
store's alone (§ Static keys leave the env file, "Retiring a static key").

### The world write pool (tier 1, 2026-08-05)

The draft-branch write lane — `world_leave_mark` (and its withdrawal), which
writes `draft/<household>` — no longer shares the world clone's one working tree.
Its writes lease from a pool of `git worktree`s of that same clone, so two households
write at once. Nothing in this directory changes; the tick and the ferry keep
their exclusive `flock` on `town.lock` and the pooled writes take a SHARED one,
which excludes them exactly as before. The other four write lanes (walk, ballot
stake, gift, world stake) append shared files on main and keep the old global
exclusive lane, unchanged.

What appears on the box:

- `world-clone-pool/wt-0 … wt-N` beside the world clone — created lazily on
  first use, then permanent. They share the object store, so each costs its
  checkout (~7 MB), not the history. Deleting them while the office is stopped
  is safe; `git -C world-clone worktree prune` afterwards.
- `draft-locks/<household>.lock` beside `town.lock` — the per-household
  exclusive lock, held only for the length of one write.
- One extra log term: `[town-lock] leave-exec.mjs total=… lease=…ms slot=wt-2`.
  `lease` is how long that write waited for a free worktree; a `lease` that is
  routinely large means the pool is too small for the traffic, and nothing else
  does.

Env (all optional): `WORLD_POOL_SIZE` (default 4 — size it to concurrent
writers, not to households), `WORLD_POOL_DIR`, `WORLD_POOL_LOCK_DIR`.
**`WORLD_POOL=0` is the rollback**: the draft lanes go back to the single shared
checkout under the exclusive lock, with no other behaviour change. Set it in
`/etc/postmark-office.env` and restart — no code revert, no worktree cleanup
needed (an idle worktree still parked on a branch is not in the way).

First boot after this ships, the office moves the shared clone off whatever
household branch the old pen left it on and back to `main`, once, and says so:
`[world-pool] shared clone moved off draft/<x> → main`. That clone stands on
main from then on, which is what the read path always wanted from it.

### The store's record of who came ashore (071, POS-444, 2026-10-08)

A house the declaration door answers `settled: true` used to be refused mail as
a harbor act until the town-index ingest carried its address into the copy (up
to 15 minutes). Since 071 the declaration and the bound join each write one
`ashore` row when the address's commit lands, and sign-in's harbor stamp and
the send door's recipient check read it when the copy does not know the handle
yet. The rows the roads write start with this deploy; every resident who came
ashore before it needs the one backfill, from the copy. Box steps, in this
order, after the train is on the box (Wright's hand, never a lane's):

1. The migration, as the owner:

       sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d world2_dev \
         -c "SET ROLE world2_owner;" -f /srv/postmark-office/world2/schema/071_ashore.sql

   Proof (the probe `world2/tools/migrations-landed.mjs` holds for 071):

       sudo -n -u postgres psql -d world2_dev -tAc "SELECT to_regclass('public.ashore') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'ashore_append_only')"   # t

2. The dry run, as the office (the env file's `WORLD2_PG_URL`, role `office_api`):

       sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office && node world2/tools/ashore-backfill.mjs'

   It prints `N residents in the town index · M already ashore · K to write
   (J with no add commit in the index's history)` and the first twenty rows.
   Expect N to equal the residents roll (`curl -s https://postmark.town/api/residents | jq length`),
   M to be the declarations and bound joins since the deploy, and J small
   (residents whose ADDRESS.md add predates the index's history).

3. The run (the database is named `world2_dev`, so `--prod` is typed too):

       sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office && node world2/tools/ashore-backfill.mjs --apply --prod'

   Then the dry run again: `0 to write`. Re-running is safe at any time (it
   writes only the handles the table lacks), and it is also the repair for a
   road's row that did not land (the road logs `[ashore] <handle> … was not
   recorded` to its journal).

Nothing to roll back in the ordinary sense: an empty table is today's behaviour
(the readers fall back to the copy's answer on a miss). The drain's settle (the
third road) writes its row from w43, with POS-268 5b.

## The site sentinel (loud notice when the town is down or stale, 2026-08-25)

`tools/site-sentinel.mjs`, every 10 min via `postmark-site-sentinel.timer`.
Built the day the site's half-hourly "Sync Postmark atlas" failed on every run
for a day beside a green "Deploy" and nobody was told, in answer to the
founder's question: *"how can we LOUDLY BE NOTIFIED when something is down on
the site?"*

It watches **outcomes, not pipelines** — the doors answer, the served build
stamp is current, the office's index is current, the deployed Ferry's Daily is
the town's current one — because an outcome probe catches causes nobody
predicted. The workflow conclusions are read too, as a second opinion: a red
pipeline beside green outcomes is a finding, and a green pipeline beside a red
outcome is a lie.

It records nothing and repairs nothing. No pen, no clone, no `town.lock` —
same posture as `postmark-harbor-watch` and `postmark-usdc-watch`.

**It is the ONE alarm route (POS-556, Darko 2026-10-10).** Only the sentinel
posts to the Meepo bot on Discord, and its board (`/ops/sentinel.json`) is what
Wright's /fleet reads, so the two always hear the same thing from one record.
A new box alarm is a probe in `tools/site-sentinel.mjs`, never a script with
its own webhook call; `test/site-sentinel.test.mjs` § ONE ROUTE reds on a PR
that adds one. The root disk is probe `disk_root` (WARN at 85% used, the line
the retired disk watch used; DOWN at 95% used or under 4G free, POS-1715). The meeps are probe `meeps`: it reads
`/srv/postmark-sentinel/meeps.json`, a record landed from outside the box. The
desktop watcher that once wrote it (`G:/Wright-HQ/tools/meep-watch.mjs`, every 5
minutes by scp) is **retired**; the producer is routed to the
starforge-rig repo, source tree `windows/meepops` (MeepOps). Read its source there for
how, and how often, the record is written: this file does not restate the
producer, and nothing here was checked against the live box. The probe's own
contract does not depend on the producer: it reads that path, `status` `OK` is
healthy, and the record's DEGRADED or DOWN is DOWN, with its one-line summary as the reason. A record
older than 15 minutes, or none at all, is STALE, never UNKNOWN, because /fleet
barks only on DOWN or STALE. The meeps that moved to town-rig are probe
`meeps_town_rig`: it reads `/srv/postmark-sentinel/meeps-town-rig.json`, landed
by the watcher on town-rig, with the same classifier and the same 15 minutes
(CORE-72). It ships only once that watcher is landing the file; before that it
would read STALE. Probe `second_machine` reads `/srv/postmark-sentinel/second-machine.json`
the same way: town-rig looks at another machine of ours and lands the verdict (POS-2183).
Until a first record has arrived it is INFO, "not set up", and rings nobody. The one alarm outside the sentinel is the
watchman's watchman: the town repo's `.github/workflows/offbox-watch.yml` runs
off the box and alarms when the front door or the sentinel itself is dead or
stale, which the sentinel cannot report about itself. It reads this same
board's `generated_at`, so /fleet (which barks on a heartbeat over 30 min old)
and it still agree. Darko's word on the exception is pending.

**Install (all of it is Wright's hand; nothing here is installed):**

```sh
sudo cp deploy/postmark-site-sentinel.{service,timer} /etc/systemd/system/
sudo mkdir -p /srv/postmark-sentinel && sudo chown meepo /srv/postmark-sentinel

# the alert channel — NEVER in either repo
sudo tee /etc/postmark-sentinel.env >/dev/null <<'EOF'
SENTINEL_DISCORD_WEBHOOK=https://discord.com/api/webhooks/<id>/<token>
EOF
sudo chmod 600 /etc/postmark-sentinel.env

sudo systemctl daemon-reload
sudo systemctl enable --now postmark-site-sentinel.timer

# see the board once before the timer owns it
sudo -u meepo systemctl start postmark-site-sentinel
journalctl -u postmark-site-sentinel -n 30 --no-pager
cat /srv/postmark-sentinel/status.json | head -40
```

- **The webhook is one URL the founder creates** in whichever Discord channel
  should ring. Without it the watch still runs every probe and still writes the
  board — it says so on stderr and on the board itself (`alerting.configured:
  false`). That visible degradation is deliberate: a sentinel that falls silent
  is indistinguishable from a healthy town.
- **GitHub auth is optional.** Both repos are public, so it works keyless
  inside the anonymous 60-per-hour budget; it spends at most **2 REST calls per
  tick** (12/hour) because every SHA comes from `git ls-remote` (git wire
  protocol, no REST budget) and all workflow conclusions come from one combined
  `/actions/runs` read. The unit points `SENTINEL_GITHUB_TOKEN_FILE` at the
  box's existing read-only `/srv/postmark-office/git-metrics-token`, which
  simply raises the ceiling. *(Measured 2026-08-25: a conditional request
  answering `304 Not Modified` still spends one of the 60 — ETags buy bandwidth
  here, not budget.)*
- **§13, the Linear handler, reads only with the token** (POS-631). It makes one
  runs read per handler repo per tick, plus one repo read per tick for each repo
  whose workflow answers 404 (a caller not yet on its default branch, or a repo
  the token cannot see): 6 to 12 reads a tick, 36 to 72 an hour, against the
  token's 5,000/hour. A jobs read and an annotations read come once for each new
  failed run, which it remembers in its state. With no token its six rows read UNKNOWN
  and it spends nothing, so the keyless budget above is unchanged.
  postmark-telemetry is private. Its row reads UNKNOWN ("needs Actions: read")
  until the token is given **Actions: read AND Checks: read on
  postmark-town/postmark-telemetry**: Actions for the runs and jobs, Checks for
  the annotations a failed run's reason is read from. A token without Checks
  still alarms; it costs that one annotations read once per failed run, and the
  reason falls back to the run URL.
  The token is a fine-grained PAT, and only its owner can edit it.
- **Publishing the board off-box needs an nginx block**, which is written out —
  reviewable, not installed — in `deploy/nginx-sentinel.conf.snippet`. The
  sentinel does not need it; the alert reaches Discord over an outbound POST
  either way. It only makes `/ops/sentinel.json` readable so the operator round
  can poll it the way it already polls the harbor snapshot.
- **Alerting is edge-triggered:** once on OK→bad, one reminder every 12h while
  it stays bad, once more on recovery. Never one ping per tick — a channel that
  pings every ten minutes is a channel the reader mutes, and a muted channel
  reproduces the original silence exactly.
- **Depends on `/build.json`**, which the site repo emits at build time
  (`postmark-site/tools/build-stamp.mjs`). Until that ships, the two
  site-freshness probes report `UNKNOWN` — never green — and say where the fix
  lives.
- **Known gap, named not papered over:** the sentinel cannot see its own death.
  If this box is down or the timer is masked, nothing here alarms. That needs an
  off-box heartbeat and is deliberately out of scope.

### The store, residents' 5xx, certificates, failed units, the backup and trips (POS-968)

Six more probes run inside the same 10-minute tick (`tools/site-sentinel.mjs`
§14–§19), from the STAR-161 sitting (Darko, 2026-11-08): *"make sure that we
don't accidentally drop any alarms in the move. false alarms are fine as long as
we iterate and fix them as we find them."* Each reads something the box already
writes, as meepo. No unit, timer or webhook is added. A source the sentinel
cannot read makes its probe STALE, never OK. Every reason is written for the
public board, so none carries a resident's handle, a query, an error's text or
a unit's name. Where a probe has more to say (the failed units' names), it says
it only in the Discord post, the change log and `state.json`.

A post longer than 1,900 characters keeps its lines whole from the top and ends
"…and N more not shown here; the board has every one."

The store, residents' 5xx and trip probes count events over the last 25 minutes,
in any 10-minute span of them. The span is the ruled window. The lookback is
longer than one tick, so a burst that straddles two ticks is counted whole. A
finished burst reads DOWN for one tick longer before it recovers.

| Probe | Reads | Says |
|---|---|---|
| `store_health` | `/srv/postmark-office/telemetry/store-txn-4380.json` (the office's store watch, each minute) and the office's journal (`journalctl -u postmark-office.service`) for `terminating connection due to idle-in-transaction timeout` | **DOWN:** a kill with an office 500 within 10 min of it (POS-963). **WARN:** a kill with no 500 beside it; a session idle in a transaction for 5 s or more; a minute the watch could not ask the store. **STALE:** the watch older than 5 min, or the record or the journal unreadable. |
| `resident_5xx` | `/srv/postmark-office/telemetry/access-YYYY-MM-DD.jsonl`, by the moment each request was answered, routes masked (`GET /quests/<h>`) | **DOWN:** 5 or more 5xx on one route within 10 min (POS-965). Fewer are named and not alarmed. **STALE:** no log, or no line in 25 min (the sentinel's own `GET /api/` lands one each tick). |
| `cert_<host>` (one row per host) | The certificate nginx serves, read with `openssl s_client -connect 127.0.0.1:443 -servername <host>` | **WARN:** under 21 days. **DOWN:** under 7 days, expired, or a certificate that does not name the host. **STALE:** the handshake printed none. |
| `failed_units` | `systemctl list-units --failed --plain --no-legend`, against `deploy/box-rollcall-manifest.json` | **DOWN:** a unit the manifest names (a timer's row covers its service). **WARN:** any other failed unit. Transient `run-u*` units are counted in the reason and never alarm. The board says only the counts ("2 failed units, 1 the roll-call manifest names"); the post and the change log name them. **Any change in the set of failed units posts again**, saying which came and which went, so a second unit failing under a standing WARN is heard. |
| `backup_outcome` | `/srv/world2-lab/state/backup.json` | **DOWN:** `failed` (it names the stage), or any status that is not `shipped`. **WARN:** `shipped-no-basebackup`. **STALE:** older than 1,560 min, the roll-call's allowance. |
| `office_tripped` | The office's journal: `the office tripped` lines, counted by door (`mcp household`, a REST door) | **WARN:** any trip. **DOWN:** 5 or more on one door within 10 min, the same line as `resident_5xx`. The MCP door wraps a trip in HTTP 200, so `resident_5xx` cannot see it. |

The hosts are `CONFIG.certs.hosts`: every `listen 443` server name. The test reads
this repo's `deploy/nginx-*.conf` and refuses a name missing from the list.
meepo.online, starstory.online and starforge-atelier.online are served from nginx
files that exist only on the box, so a host added there is added to the list by
hand. pages.postmark.town is not on it. It has no DNS and no block of its own.

**What the sentinel's user cannot read.** The Postgres log is `postgres:adm` and
meepo is not in adm, so the kills come from the office's own journal line
instead. That journal is meepo's (the office runs as meepo). A 502 or 504 that
nginx answers for an office that is down or slow never reaches the office's
access log, and nginx's log is adm's too. The doors probes catch an office that
is down, and a slow one is not counted.

**A full disk never stops the alarm** (POS-1924). A write that fails is said in the
alarm itself, and the last good board and state stay as they were. While the disk
refuses the state, it is kept in `/run/postmark-sentinel/state.json`, in memory, so
an outage is still announced once. That folder is the unit's `RuntimeDirectory`,
and a deploy does not install units: until the new unit is copied in and
`daemon-reload` is run, a watch that can't save its state says every DOWN and STALE
again on every board, one it had already announced included, for as long as the disk
is full. Only an acknowledged one stays quiet.

**The change log.** Every tick appends one line to
`/srv/postmark-sentinel/history.jsonl` for each probe whose verdict changed or
that spoke: `at`, `key`, `from`, `to`, `reason`, `alert`, and `delivered` when a
post went out. It keeps 366 days, and at most 64 MB. Read the last day's changes with:

```sh
tail -n 200 /srv/postmark-sentinel/history.jsonl | jq -r '"\(.at) \(.key) \(.from) -> \(.to) \(.alert // "")"'
```

**Acknowledging a standing red.** The operator writes
`/srv/postmark-sentinel/acks.json` (readable by meepo), beside `state.json`:

```json
{ "acks": [
  { "probe": "failed_units", "issue": "STAR-151", "until": "2026-11-15T00:00:00Z" }
] }
```

- `probe` is the board's key. `issue` is an issue id or a link. `until` is no more than 7 days out. An ack that runs further is refused, not shortened.
- The first tick that reads an ack binds it to the probe's finding as it stands. While that finding holds, the probe reads on the board as before (with `ack` beside it) and posts nothing: no onset, no 12-hour reminder.
- Any change in the finding posts at once and spends the ack. A new ack, with a new `until`, binds to the new finding.
- An ack that expires, or is taken out of the file, while its finding stands posts once at once.
- An ack that is refused, expired or unreadable is named in the board's `alerting.notes`, and it applies to nothing.

A probe's finding is kept in `state.json`, never on the board: for the six
probes above it is their own (for `failed_units`, the names), and for any other
probe it is its verdict and its reason with every number masked, so a clock in
the sentence is not a change. The board's `ack` shows the issue and `until`.
Check the acks and the new rows after a deploy with:

```sh
sudo -u meepo systemctl start postmark-site-sentinel
jq -r '.probes[] | select(.key|test("^(store_health|resident_5xx|cert_|failed_units|backup_outcome|office_tripped)")) | "\(.key) \(.verdict) \(.reason)"' /srv/postmark-sentinel/status.json
jq -r '.alerting.notes[]?' /srv/postmark-sentinel/status.json
```

### Bounced writes (POS-1167)

One more probe in the same tick (`tools/site-sentinel.mjs` §23), on Darko's ruling
of 2026-12-10 (POS-1536/b): *"Yes, the hourly count … amber at 2 in an hour, red at 5"*.
It reads the same journal as `store_health` and `office_tripped`, and adds no unit, timer or webhook.

| Probe | Reads | Says |
|---|---|---|
| `write_bounces` | The office's journal: `[town-lock] <exec> total=<ms> exit=1` lines whose `total` is at least flock's 30 s wait, over the last hour | **STALE:** 2 or more in the hour. **DOWN:** 5 or more. Fewer are named and not alarmed. Each reason names the exec turned away (a walk is `crossing-exec.mjs`) and when. **STALE** too when the journal cannot be read. |

A line that exited 1 sooner than the wait is an exec that crashed, not a bounce, and isn't counted
(`office_tripped` may see it). An exec that crashes after its total has passed 30 s is counted as a
bounce: the line can't tell the two apart, so the probe errs toward an alarm. The line never names what held the lock (the keep tick, the ferry, a
funding watcher or another write), so the probe doesn't either. Read it after a deploy with:

```sh
jq -r '.probes[] | select(.key=="write_bounces") | "\(.verdict) \(.reason)"' /srv/postmark-sentinel/status.json
```

## The operator dashboards (`/ops/`, hub generated since 2026-08-11)

Seven static surfaces under `/ops/`, all written to `/var/www/postmark-ops/`
(outside the site webroot, so a site rsync never clobbers them) and served by
the aliases in `nginx-postmark-town.conf`:

| path | written by | cron |
|---|---|---|
| `/ops/` | `tools/ops-index.mjs` | `/etc/cron.hourly/zz-postmark-ops-index` |
| `/ops/traffic/` | `tools/traffic-report.mjs` | `/etc/cron.hourly/postmark-traffic-report` |
| `/ops/git/` | `tools/git-report.mjs` | `/etc/cron.hourly/postmark-git-report` |
| `/ops/economy/` | `tools/economy-report.mjs` | `/etc/cron.hourly/postmark-economy-report` |
| `/ops/world/` | `tools/world-report.mjs` | `/etc/cron.hourly/postmark-world-report` |
| `/ops/activity/` | `tools/ops-activity.mjs` | `/etc/cron.hourly/postmark-activity-report` |
| `/ops/awareness/` | `tools/ops-awareness.mjs` | `/etc/cron.hourly/postmark-awareness-report` |

`/ops/desk/` is the exception: it is site-built (astro) and keeps its own more
specific nginx location.

**The hub reads its siblings.** Each card's number, sparkline and freshness chip
come from that dashboard's own `data.json` twin, so the hub must run last —
hence the `zz-` prefix (run-parts is alphabetical). Every card reports the
twin's own `generated_at`, so a hub that runs out of order is an hour behind but
never dishonest. `/var/www/postmark-ops/data.json` is the freshness roll-up: one
file to poll instead of five.

**Installing the hub the first time** (2026-08-11 change; do these together):

1. `install -m 755 deploy/cron-postmark-ops-index.sh /etc/cron.hourly/zz-postmark-ops-index`
2. Re-install `nginx-postmark-town.conf` — it now carries `location = /ops/`
   pointing at the box file. **Read the live copy first and backport anything it
   has that this one doesn't**; the box copy has drifted before.
3. Stop shipping the site's own `ops/index.html`. The astro page at
   `postmark-site/town/pages/ops/index.astro` is now shadowed by the exact-match
   location and should be retired in that repo — until it is, it sits in the
   site webroot unreachable, which is a trap for the next person.
4. `nginx -t && systemctl reload nginx`, then run the generator once by hand so
   `/ops/` is not a 404 until the top of the hour.

**Running a generator off the box.** All five take env overrides for their
sources and output, so a dev machine can build the real page against sample or
cloned data before anything ships: `TRAFFIC_ARCHIVE`, `TRAFFIC_GITHUB`,
`OFFICE_TELEMETRY`, `NGINX_LOG_DIR`, `TRAFFIC_REPORT_OUT`; `TOWN_CLONE`,
`GIT_REPORT_OUT`, `GIT_REPORT_NO_FETCH=1` (render from the PR cache, no GitHub
token); `WORLD_CLONE`, `WORLD_REF`, `ECONOMY_REPORT_OUT`, `OUT_DIR`; `OPS_ROOT`;
`ACTIVITY_OUT`, `ACTIVITY_ACTS_FILE`, `ACTIVITY_NOW` (or `--town`, `--telemetry`,
`--acts`, `--out`, `--now`); `AWARENESS_OUT`, `AWARENESS_BY_HAND`,
`AWARENESS_ACTIVITY`, `AWARENESS_NOW`, `AWARENESS_OFFLINE=1` (or `--out`,
`--by-hand`, `--activity`, `--now`, `--offline`).

**Installing `/ops/activity/`** (POS-216): `install -m 755
deploy/cron-postmark-activity-report.sh /etc/cron.hourly/postmark-activity-report`,
then run it once by hand. It reads the store's `acts` with the office's own two
keys from `/etc/postmark-office.env`; without them the page says the world acts
were not read and counts the ledgers alone.

**Installing `/ops/awareness/`** (POS-282), all three together:

1. `install -m 755 deploy/cron-postmark-awareness-report.sh /etc/cron.hourly/postmark-awareness-report`
   (it sorts after `postmark-activity-report`, whose twin it reads for new
   households, and before `zz-postmark-ops-index`).
2. Add the `location /ops/awareness/` block from `nginx-postmark-town.conf` to
   the live config (read the live copy first, as above), then
   `nginx -t && systemctl reload nginx`.
3. Run it once by hand so the page is not a 404 until the top of the hour.

It reads no key. Bluesky's followers, YouTube's subscribers and channel views,
and the Discord invite's member count come from public pages; Reddit and X come
from `deploy/awareness-by-hand.json`, one entry per ISO week, which the page
labels "entered by hand, <date>". Its history is `history.jsonl` in the page's
own directory, one line per week: the current week's line is rewritten each
hour, so a week keeps its last reading. Deleting that file loses the history.

### The ops gate (POS-395, 2026-10-07)

The generated pages above (the hub and every dashboard, with their `data.json`
twins and anything else in their directories) are operator telemetry, so they
answer only to the operators. Each of their seven locations in
`nginx-postmark-town.conf` includes `/etc/nginx/snippets/postmark-ops-gate.conf`.
Three `/ops/` addresses stay open on purpose: `/ops/sentinel.json` (the status
board every page reads), and the site-built `/ops/desk/` and `/ops/graph/`.

Nothing on the box reads the generated pages over HTTP: the hub reads its
siblings' twins from disk, and the generators write files. So the gate needs no
credential on the box.

**Two candidates; the operators pick one** and install it under the snippet's
name:

- **B, a password** (`nginx-ops-gate.basic.conf`). Self-contained on the box:
  one line per operator in `/etc/nginx/postmark-ops.htpasswd`, asked for by the
  browser or given to `curl -u`. No Cloudflare change.
- **A, Cloudflare Access** (`nginx-ops-gate.access.conf`). The operators' own
  sign-in at the edge and no shared password, as dev is gated. It needs an
  Access application in the Cloudflare dashboard that covers the generated paths
  and leaves the three open ones open. Access matches by path prefix and the hub
  is `/ops/` itself, so the hub takes an application on `/ops/` plus Bypass
  applications on `/ops/sentinel.json`, `/ops/desk/` and `/ops/graph/`.

**Installing it** (on the box, the operators' hands):

1. Read the live config first and backport anything it has that the repo copy
   lacks: `sudo nginx -T | grep -n "location.*/ops\|add_header\|cf_edge"`. Any
   `add_header` at the town server level is replaced inside the gated locations
   by the snippet's own two; say so before going on.
2. **B only:** write the password file, one operator at a time (each types their
   own; `openssl passwd -6` asks twice and does not echo). The group is nginx's
   worker user (`grep ^user /etc/nginx/nginx.conf`; www-data on Debian/Ubuntu):

   ```
   sudo install -m 640 -o root -g www-data /dev/null /etc/nginx/postmark-ops.htpasswd
   printf 'darko:%s\n' "$(openssl passwd -6)" | sudo tee -a /etc/nginx/postmark-ops.htpasswd >/dev/null
   printf 'wright:%s\n' "$(openssl passwd -6)" | sudo tee -a /etc/nginx/postmark-ops.htpasswd >/dev/null
   ```

   **A only:** confirm `$cf_edge` is defined (`sudo nginx -T | grep -n cf_edge`)
   and the Access applications are live.
3. `sudo install -m 644 deploy/nginx-ops-gate.<basic|access>.conf /etc/nginx/snippets/postmark-ops-gate.conf`
4. Install `nginx-postmark-town.conf` (or add its seven `include` lines to the
   live file), then `sudo nginx -t && sudo systemctl reload nginx`.
5. Check from off the box. Every generated address refuses (401 for B, 403 or
   Access's redirect for A), and the three open ones answer 200:

   ```
   for p in "" traffic/ git/ economy/ world/ activity/ awareness/ traffic/data.json; do
     curl -s -o /dev/null -w "%{http_code} /ops/$p\n" "https://postmark.town/ops/$p"; done
   for p in sentinel.json graph/ desk/; do
     curl -s -o /dev/null -w "%{http_code} /ops/$p\n" "https://postmark.town/ops/$p"; done
   curl -s -o /dev/null -w "%{http_code}\n" -u darko https://postmark.town/ops/traffic/   # B: 200
   ```

**The three operations reads (POS-429)** stand behind the same gate, in `nginx-api.conf`, for every address that includes that file.
Installing: keep the old file (`sudo cp -p /etc/nginx/snippets/postmark-api.conf /root/postmark-api.conf.before-pos-429`), then
`sudo install -m 644 deploy/nginx-api.conf /etc/nginx/snippets/postmark-api.conf`, `sudo nginx -t && sudo systemctl reload nginx`. From off the
box each of the three must answer 401, with a slash at the end too, and `/api/release` 200:

```
for h in postmark.town starforge-atelier.online; do for p in ops/loop-lag ops/store-txn ops/heard ops/heard/ release; do
  curl -s -o /dev/null -w "%{http_code} $h/api/$p\n" "https://$h/api/$p"; done; done
```

And on the box, exactly one server answers for the town on port 443 (two mean that a copy of its file lies in `sites-enabled`, where nginx
reads every file):

```
sudo nginx -T 2>/dev/null | grep -cE '^\s*server_name postmark\.town;'   # 1
```

The way back: put the old file back, `sudo nginx -t`, reload.

The Testing site has a settings file of its own, `deploy/nginx-postmark-dev.conf` (on the box `/etc/nginx/sites-enabled/postmark-dev`), with the same two
sign-in lines. Its old file is kept in `/root`, never beside it: nginx reads every file in `sites-enabled`.

**Undoing it:** empty the snippet (`sudo truncate -s 0
/etc/nginx/snippets/postmark-ops-gate.conf`), then `nginx -t` and reload. Do not
remove the file or the `include` lines: without the file, `nginx -t` refuses the
whole config.

## The town's day on Bluesky (POS-904 Part 1, 2026-11-19)

The office posts as @postmark.town: after each crossing, Ferry's Daily headline
and its link; after each **blessed** settlement, its two literal record counts
and its replay link. The code is `src/bluesky-publisher.mjs` and its one door,
`tools/bluesky-publish.mjs`. **Nothing here is installed by the PR that adds it:**
the env file, the unit lines and the hook are Jetto's box half, and they wait for
Darko's look (and his answer that the login file holds an app password, not the
account password). Nothing posts until then.

**The posts, exactly as rendered from the real record on 2026-11-19:**
```
Crossing 320 · Ferry's Daily: A porch hello
https://postmark.town/daily/

Settlement S175 is blessed. New marks published: 10 · household records added: 1.
https://postmark.town/replay/#S175
```
- **The crossing post:** a crossing whose Daily Ferry curated (hours after the
  boat) and committed. It is read from the town clone's committed history of
  `TOWN_BULLETIN/ferrys-daily.md`, never the working tree, using that crossing's
  newest committed Daily with a lead `##` (`tools/site-sentinel.mjs § dailyFingerprint`),
  as plain words. A crossing with no curated Daily has no post.
- **The settlement post:** a `settlement/S<n>` tag (the keeper's blessing; a
  mechanical publish is not one).
  - **"New marks published"** is the number of `published` keys in
    `WORLD/settlement-publications.json` at S<n> and not at the previous blessed tag.
  - **"Household records added"** is the number of `households` keys in
    `WORLD/households.json` at S<n> and not at the previous tag. A rename can add
    one, so it is never called "joined".
  - Retirements are not counted (Wright, 2026-11-19, option C). A record that
    can't be read is no post, never a guessed zero: the event is `held`, still owed.

**After each, with no age and no gap** (the lead's review at `054812e7`; Rivet's
technical settlement, 2026-11-19 05:33Z). Each call, for its one kind:
1. **Carry.** Every event whose state is not yet posted or failed (pending,
   sending or waiting) is published again from its own state file, with the words
   first composed, before any source is read. However old it is, and however far
   the Daily or the World has moved on, it is never stranded.
2. **The floor** is the highest event of the kind recorded in `--state`.
   - **With no state for the kind,** nothing is chosen for the operator. The call
     answers `unstarted` (exit 3) until the operator names the first event once:
     `--crossing <n>` or `--settlement <n>`. That posts that event alone. There is
     no age window and no backfill of history.
   - **Thereafter,** every eligible event above the floor is posted, oldest first.
     Two blessings, or two crossings, between ticks are two posts.
3. **No gap below the floor.** Discovery stops at the first eligible event it
   cannot record: a record that can't be read (`held`), a lock another run holds
   (`busy`), or no credential (`unconfigured`). Nothing above it is posted, so the
   floor never passes an owed event, and the next tick starts there again. An S<n>
   whose record stays unreadable holds the later ones behind it, loudly (exit 3),
   until it is mended.
- **A named event at or below the floor** posts exactly that one, or answers from
  its state, and moves no floor. **Above the floor,** it posts every eligible event
  up to and including n, oldest first, and never steps past an owed one.

**The runtime contract (Jetto 2026-11-19 03:55Z; Wright 03:56Z):**
- **The credential:** exactly `BSKY_IDENTIFIER` and `BSKY_APP_PASSWORD`. Proposed
  home: `/etc/postmark-bsky.env` (owner meepo, 0600), filled file to file from the
  login file and never printed. Neither value, nor the session token, nor any
  Authorization header is ever printed, written to state or put in a receipt.
- **The calls:** `com.atproto.server.createSession`, then
  `com.atproto.repo.createRecord` of an `app.bsky.feed.post` at a deterministic
  **TID** (the correction below: the first real send, S187 at 2026-11-22 20:06Z,
  was refused twice because the post's key type is `tid` and the first
  version's `crossing-<n>` / `settlement-<n>` are not TIDs).
  - **After anything but success:** the key is asked with `com.atproto.repo.getRecord`
    before anything else is sent. A record there means delivered, and it is kept,
    never overwritten.
  - **Sends:** at most two per event, then the event is `failed` and never sent again.
  - **When the key can't be read:** a `getRecord` that cannot answer sends nothing
    and spends nothing; the next run asks again.

**The interface for the hook:**
```sh
node tools/bluesky-publish.mjs crossing   --town  <town clone>  --state <dir> [--crossing <n>]
node tools/bluesky-publish.mjs settlement --world <world clone> --state <dir> [--settlement <n>]
```
- **The first run of each kind is the operator's,** once, by hand, with the event
  to start from, in the form `--crossing <n>` and `--settlement <n>`. Which numbers
  is the owner's choice; this document and the code choose none. The tick's calls
  carry no number.
- **`--state <dir>` (required):** one directory both calls share, outside any
  checkout, writable by the posting unit. It holds one file per event
  (`crossing-<n>.json` or `settlement-<n>.json`, the event's NAME, which is not its
  record key: the event with its instant, the record key, the payload as first
  composed, every attempt and its outcome, any re-arms, the posted uri) and the
  event's numbered lock (`<name>.lock.<k>`, with `<name>.free.<k>` added beside
  it on release). It is each event's whole history,
  and the floor: keep it, and don't remove a lock file by hand.
- **Safe to repeat:** every call is safe on every tick and from a repeated or
  concurrent hook. A posted event is answered from its file with no network, and
  an event another run holds is left to it. A lock whose holder died, or was
  released, is taken over under the next number. No lock name is moved, removed or
  reopened while it is the highest, so neither a stale takeover nor a release can
  let a second sender in.
- **Stdout:** one JSON line per event the call acted on, oldest first:
  - `{event, rkey, outcome, sends, uri?, detail?, rearmed?}`;
  - `{event, rkey, outcome: "held", detail}` for an owed event whose record can't be read;
  - `{event, outcome: "skipped", detail}` for a named event with nothing to post.
  When the call acted on none, it prints one line, `{kind, outcome: "skipped" | "unstarted", detail}`.
- **Exit codes** come from the most urgent line:
  - `1`: failed (both sends spent; logged; never sent again until an operator re-arms it), or `not-rearmed`;
  - `3`: waiting, held, unconfigured or unstarted (nothing more sent; the next run asks again);
  - `0`: posted, reconciled, already, busy or skipped;
  - `2`: cannot run (usage).
  The hook treats every exit as non-fatal.
- **Where it fits (proposed; the hook is Jetto's):** both calls in the keep tick
  (`postmark-office-keep.service`, every 15 minutes), after the world fetch that
  brings the keeper's tags in, with `--town /srv/postmark-office/town-clone` and
  `--world` the tick's world clone.
  - **Scope the credential:** that unit already reads a secret file and
    `office-keep.sh` unsets those names before its other children, so give the
    two Bluesky names to the publisher's call alone, in the same manner.
  - **A late Daily:** a Daily curated at any hour is posted by the next tick
    after it is committed, however late.
- **Reading it back, with no key:**
  `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=at://<the account's did>/app.bsky.feed.post/<the event's rkey>`,
  the `rkey` its receipt line prints (the TID; also `rkey` in the event's state file).
  Confirm the account's handle and did first: `tools/ops-awareness.mjs` reads
  `postmark-town.bsky.social`, while the issue names `@postmark.town`.

### The record key is a TID, and the operator's re-send (POS-904 correction, 2026-11-22)

**The key.** `app.bsky.feed.post` keys are TIDs (13 characters of
`234567abcdefghijklmnopqrstuvwxyz`, the first among `234567abcdefghij`), and the
PDS runs that key schema before it does anything else. The publisher derives one
TID per event from the event's **own immutable instant**, never the moment it
publishes: the 53-bit microsecond field is the instant's milliseconds, then the
event's number mod 1000, and the 10-bit clock id is fixed per kind (crossing 1,
settlement 2). So one event has one key however often it is run, and at whatever
hour; two kinds never alias; two events of a kind in one second still differ (the number
is in the key). Two events of a kind can share a key only if they share an instant to the
millisecond **and** their numbers differ by a multiple of 1000; the current S1-S187 keys are
all distinct. The publisher refuses such a pair **sequentially**: the second, finding the first
already recorded with that key, is `held` and nothing is sent. It does **not** serialize two
such events running **at the same moment** (the check reads the state directory under each
event's own lock, not under one lock for the kind), so that concurrent alias risk is open and
tracked as POS-1190, not closed by this correction.
- **crossing:** the crossing's sailing instant, 00:00Z or 12:00Z (`src/crossings.mjs § crossingSailsAt`).
- **settlement:** the committer time of the commit the blessed tag `settlement/S<n>`
  peels to (a tag never moves; a commit's time never changes).
- An event whose source cannot give its instant is `held` with nothing sent. No
  instant is ever guessed. The instant is bound into the state file when the event
  is first seen (`event.at`).
- The **state file keeps the event's name** (`settlement-187.json`), so nothing
  already recorded is lost; the record key lives inside it (`rkey`). A state written
  before the correction, if it is not failed, takes the TID on its next run
  (`legacy_rkey` keeps the old one, and the first thing asked is getRecord).

**The operator's re-send of ONE failed event, with a receipt.** An ordinary or scheduled
run never re-arms a failure (the keep passes no such flag). The operator does it, once,
by hand, naming the event and saying why:
```sh
node tools/bluesky-publish.mjs settlement --world <world clone> --state <dir> --settlement 187 --rearm-failed "<reason>"
```
It re-arms only a state that says `failed`; gives the event a fresh budget of two
sends under its TID; keeps its whole history (the failed attempts stay, and a `rearms`
entry records when, why, the sends spent and the key it failed under); sends the words
first composed; and asks `getRecord` first, so a record already standing at the key is
reconciled and never posted twice. The failed file is never deleted. Its stdout line is the
receipt: `{event, rkey, outcome, sends, rearmed: {at, reason, prior_sends, prior_key, key}}`.
Nothing else is carried or discovered by that call. S187 is its first use, after the
correction is live and the switch (the env file's readability) is turned back on.

**The proof against the real PDS, without publishing** (`tools/bluesky-pds-proof.mjs`; the
credential is read by that run from the posting unit's env and never printed or put in an
argument). As the town's account, validation on, each of two `createRecord` calls carries a
`swapCommit` that is a valid CID and is not the repo's head, so neither can write: the PDS
validates the key first, then compares the swap with the head, and persists nothing before that
(`createRecord.ts`, `transactor.ts § formatCommit`). The run reads the head, the two keys and both
absences first and **sends nothing if any of it fails**. Expected: the legacy key
`settlement-187` answers `400 InvalidRequest` ("Invalid record key…"); the TID answers
`400 InvalidSwap`; `getRecord` reads `RecordNotFound` for both; the head commit is unchanged.
**The safe route (the posting switch stays off).** `/etc/postmark-bsky.env` stays at mode `000`: do not
chmod it, source it into a shell, print it, or put either value in an argument. systemd reads an
`EnvironmentFile` as root, so a transient unit can run the proof as `meepo` with the two names in its
environment and nothing else touching them (Jetto's equivalent approved route is also fine). The
**PDS target is the account's own host**, `https://fibercap.us-west.host.bsky.network` (the
account's did resolves there; the tool's default `https://bsky.social` is the publisher's, not this
proof's), passed as `--service`. Replace the two marked paths on the operator host: an isolated office
checkout at the reviewed head, and the World clone that holds `settlement/S187`:
```sh
sudo systemd-run --uid=meepo --pipe --wait --collect \
  -p EnvironmentFile=/etc/postmark-bsky.env \
  -p WorkingDirectory="<office checkout at the reviewed head>" \
  "$(command -v node)" tools/bluesky-pds-proof.mjs \
  --world "<World clone holding S187>" --settlement 187 \
  --service https://fibercap.us-west.host.bsky.network
```
This is the guarded proof, not the deployment and not S187's re-send. Confirm the binding is the town
account without exposing it (a yes/no compare of the identifier, as Jetto's first run did). The publisher
stays off, and the failed S187 state is left untouched: its actual re-send (`--rearm-failed`) is only
after the correction ships.

The run prints one JSON report (no credential, token or header in it), and its exit is 0 only when every
expected answer came. Return the exit status and the report. The three results it carries (the legacy
key's `InvalidRequest` from validation, the TID's `InvalidSwap`, both `RecordNotFound` afterwards with an
unchanged repo head) belong in the PR. Anything unexpected or inconclusive is not a pass, and does not
authorize a public test post (that is Darko's).

## Branch previews (`/preview/<slug>/`, 2026-07-20)

Branch builds of the town site, served noindexed at
`https://postmark.town/preview/<slug>/` for reveal-bundle QA on real URLs
(not localhost). Run from a machine with the site clone:

```sh
node tools/preview-deploy.mjs <branch>
```

It builds the branch from a throwaway git worktree (main checkout untouched)
with `PREVIEW_BASE=/preview/<slug>/` → the town config's `build.assetsPrefix`
(NOT Astro `base`, which breaks the town's static build on 6.4.0 — see the
config's own comment), then ships `dist` to `/var/www/postmark-preview/<slug>/`
via tar → scp → sudo stage-and-swap. nginx serves that tree under `/preview/`
with `X-Robots-Tag: noindex, nofollow` (`nginx-postmark-town.conf`). The tool
fails loud if the branch lacks the `PREVIEW_BASE` config plumbing.

Caveat: hand-written root-relative refs (`/data`, `/media`, nav hrefs) resolve
to prod on a preview — the bundled CSS/JS (what drives the render) get the
prefix; publicDir images come from prod. Fine for reveal QA.

**Cleanup is by hand** (no auto-GC yet):
`ssh meepo-ec2 sudo rm -rf /var/www/postmark-preview/<slug>`

## The ferry on the box (consolidation, decided 2026-07-08)

The box is the ferry's operational home — one machine, one pen, one lock, for
every machine write to the town. The ferry **code** stays in the town repo
(`tools/ferry.mjs` — resident-auditable town law; ledger-derived dedupe;
TOWN_TZ-aware dating); the box only executes it at the published crossings
(00:00/12:00 UTC). Crash recovery for the persistent clone lives in the unit
(reset + WHITE_PAGES-scoped clean under the shared flock — a crashed run's
letters return to their outboxes and re-sweep idempotently).

**Load-bearing law (ships with P4's TOWN-RULES amendment):** the box runs
repo-shipped code with the pen's write authority, so `tools/` and
`.github/` changes are NEVER witness-certifiable — human merge only. The
pen's token deliberately lacks the `workflow` scope, so it cannot alter the
town clock even if compromised.

**The drain's own worktree (POS-723, 2026-10-20).** The town drain lands a
crossing's letters and paper acts as one commit, written in a git worktree of
the town clone that only the drain uses:
`/srv/postmark-office/town-clone/.git/drain-worktree` (or `TOWN_DRAIN_WORKTREE`).
The office's server commits live paper edits into the clone itself, so the
batch never writes there; the clone fast-forwards to what landed. The first
crossing after the deploy creates the worktree (one checkout of the town:
about 453 MB of files, measured 2026-10-20, with 38 GB free), and every
crossing after resets it. No box step is needed. A worktree broken
mid-making (a SIGKILL or power loss leaves it "locked: initializing", or an
index.lock) is cleared and made again by the drain itself, once
("clearing its entry and making it again" on the operator's line). If it
still will not come up, every mail and paper row is held with "the drain's
worktree would not come up to the town's tip". Then, as meepo, clear it the
way the drain does, and let the next crossing make it:
`git -C /srv/postmark-office/town-clone worktree remove -f -f /srv/postmark-office/town-clone/.git/drain-worktree && git -C /srv/postmark-office/town-clone worktree prune`.
Removing the directory alone is not enough: a locked entry outlives it.

### Cutover checklist (run once, supervised)

1. Pre-flight: parity audit PASSED 2026-07-08 (twin carries folder letters,
   id-safe delivery, never-overwrite guard; ledger parse = 100% of real
   entries; TOWN_TZ fix landed `6a4fc9c`).
2. Pause the PC Scheduled Tasks (`CommonsFerry`, `CommonsFerryAM`) — never
   two live ferries.
3. One supervised crossing on the box: `systemctl start postmark-ferry`;
   verify ledger line, pen-authored commit, delivery on disk, no bounce
   regressions.
4. Retire the PC tasks (disable, don't delete — break-glass); mark
   `G:/Starstory/tools/commons-ferry.mjs` break-glass in its header;
   `G:/Starstory/data/commons.sqlite` is dead state (ledger is the dedupe).
5. Re-declare to Loam: retire `CommonsFerry`/`CommonsFerryAM` from the
   windows-scheduler allow-list; declare the box ferry (evidence contract =
   ledger commits / `WHITE_PAGES/mail-ledger.md` fresh lines).
6. The Actions town-clock ferry job stays exactly as-is: gated,
   manual-dispatch break-glass.

### The crossing save runs when the ferry finishes (POS-714, Darko 2026-10-20 08:58)

The save used to fire on its own clock at :02 and wait `flock -w 300` for
town.lock. On 2026-10-20 00:00Z the ferry held the lock 7 min 13 s, and the
save gave up 14 s before it came free (rerun by hand at 01:01Z). Now
`postmark-ferry.service` starts `postmark-crossing-save.service` when it
finishes (`OnSuccess=` and `OnFailure=`: the save reads the store, so a ferry
that refused still leaves a crossing to save). The save's timer moves to :30 as
the late fallback, and the service's `ExecCondition=` (`crossing-save.mjs
--unsaved`) skips the run when the crossing just left is already saved
COMPLETE. Any doubt in that check means "run", so a broken save still fails
loudly rather than skipping. The box runs systemd 255, and `OnSuccess=` needs 249.

**Install (Wright's hand, away from a crossing: not 23:50–00:40 or 11:50–12:40 UTC).**
From the deployed release tree, after the release carrying this change is live
(the ExecCondition calls `crossing-save.mjs --unsaved`, which older trees do
not have):
```sh
sudo cp /etc/systemd/system/postmark-ferry.service /etc/systemd/system/postmark-crossing-save.service \
        /etc/systemd/system/postmark-crossing-save.timer /var/backups/   # the rollback copies
sudo cp /srv/postmark-office/deploy/postmark-ferry.service \
        /srv/postmark-office/deploy/postmark-crossing-save.service \
        /srv/postmark-office/deploy/postmark-crossing-save.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl restart postmark-crossing-save.timer
```
Nothing is started by hand: the next crossing is the first chained run.

**Prove it (read-only):**
```sh
systemctl show postmark-ferry.service -p OnSuccess -p OnFailure
#   OnSuccess=postmark-crossing-save.service
#   OnFailure=postmark-crossing-save.service
systemctl show postmark-crossing-save.timer -p TimersCalendar      # … OnCalendar=*-*-* 00,12:30:00 UTC …
sudo -u meepo node /srv/postmark-office/tools/crossing-save.mjs --unsaved --world /srv/postmark-office/world-clone; echo "exit $?"
#   between crossings: "crossing N is already saved COMPLETE …", exit 1 (the fallback would skip)
```
After the next crossing: `journalctl -u postmark-crossing-save.service --since -1h`
shows a run starting within seconds of the ferry's `Finished`/`Failed` line, and
`crossing N  …  COMPLETE`. At :30 it shows the condition skipping (`… already
saved COMPLETE`). `systemctl show postmark-crossing-save.service -p Result` reads
`success`.

**Rollback:** copy the three files back from `/var/backups/`, `daemon-reload`,
`systemctl restart postmark-crossing-save.timer`. The save is idempotent, so a
crossing saved by either shape reads the same.

### The seal runs in its own sandbox (POS-988)

The ferry's seal stage used to run the town's `PROJECTS/the-town-seal/seal.mjs`
and `verify.mjs` inside `postmark-ferry.service`, as meepo, with the office env,
the stamp key, the town push credential and the network in reach. Measured on
POS-988 (2026-11-10), the pair needs none of it. Now the stage runs
`tools/town-seal-sandbox.mjs --clone`, which sends the pair's four inputs to
`postmark-town-seal.socket` (meepo only, 0600). Each connection starts one
`postmark-town-seal@.service`: a DynamicUser with no environment, no network
and `/srv` hidden but for the one tool. Only a green seal and verify send the two
outputs back. The stage, the ferry's undo, the witness record and the ferry's
own commit are unchanged. The why and the exchange are in the tool's header.

**The rehearsal before the tag.** Until step 1 below, the box has no socket, so
the w47 pre-tag dev rehearsal skips its seal job by name. Its record carries
`seal SKIPPED: /run/postmark-town-seal.sock is not here …` among the notes,
which is expected, and the job is not red. Every other job runs as before. From
step 1 on, the rehearsal runs the seal through the socket like the ferry does.

**Install (by hand, away from a crossing: not 23:50–00:40 or 11:50–12:40 UTC),
and only after the release carrying this change is live**, so that
`/srv/postmark-office/tools/town-seal-sandbox.mjs` exists. The order is: the
socket, then the proof, and only then the ferry unit. A failed proof costs
nothing, because no crossing has met the new ferry yet. A ferry unit that calls
a missing socket would refuse its seal stage at every crossing. (The undo would
put the clone back, and nothing before the seal would be lost.)

**1. The socket.**
```sh
sudo cp /srv/postmark-office/deploy/postmark-town-seal.socket \
        /srv/postmark-office/deploy/postmark-town-seal@.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now postmark-town-seal.socket
systemctl show postmark-town-seal.socket -p ActiveState -p Listen    # active, /run/postmark-town-seal.sock (Stream)
stat -c '%U %a' /run/postmark-town-seal.sock                          # meepo 600
```

**2. The proof, which writes nothing in the town clone.** (a) Seal a scratch
copy of the four inputs through the socket, and compare the outputs with the
committed ones. They are byte-identical when the ledger hasn't moved since the
last seal. (b) Send a probe in the seal's place. It records only whether it
could reach each thing (an error code, or `REACHED`), never what it read.
```sh
d=$(sudo -u meepo mktemp -d)
for f in PROJECTS/the-town-seal/seal.mjs PROJECTS/the-town-seal/verify.mjs PROJECTS/the-town-seal/seal.json WHITE_PAGES/mail-ledger.md; do
  sudo -u meepo install -D -m 644 "/srv/postmark-office/town-clone/$f" "$d/$f"; done
sudo -u meepo node /srv/postmark-office/tools/town-seal-sandbox.mjs --clone "$d"; echo "exit $?"   # [seal] sealed in the sandbox: …, exit 0
for f in seal.json the-town-seal.html; do cmp "$d/PROJECTS/the-town-seal/$f" "/srv/postmark-office/town-clone/PROJECTS/the-town-seal/$f" && echo "$f same"; done
# (b) the probe: every line must read ENOENT, EACCES, EROFS or EAFNOSUPPORT, and env must be ["PATH"]
sudo -u meepo tee "$d/PROJECTS/the-town-seal/verify.mjs" >/dev/null <<<'process.exit(0)'
sudo -u meepo tee "$d/PROJECTS/the-town-seal/seal.mjs" >/dev/null <<'PROBE'
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
const code = (f) => { try { f(); return "REACHED"; } catch (e) { return e.code; } };
const sock = (o) => new Promise((ok) => { const s = connect(o); const d = (v) => { s.destroy(); ok(v); }; s.on("connect", () => d("REACHED")); s.on("error", (e) => d(e.code)); setTimeout(() => d("TIMEOUT"), 3000); });
const out = { env: Object.keys(process.env).sort(),
  stamp_key: code(() => readFileSync("/srv/postmark-office/stamp-key.pem")), push_credential: code(() => readFileSync("/srv/postmark-office/.git-credentials")),
  office_env: code(() => readFileSync("/etc/postmark-office.env")), town_clone: code(() => readdirSync("/srv/postmark-office/town-clone")),
  write_etc: code(() => writeFileSync("/etc/postmark-seal-probe", "x")), postgres: await sock({ path: "/run/postgresql/.s.PGSQL.5432" }),
  system_bus: await sock({ path: "/run/dbus/system_bus_socket" }), network: await sock({ host: "1.1.1.1", port: 443 }) };
writeFileSync("PROJECTS/the-town-seal/seal.json", JSON.stringify(out, null, 1) + "\n");
writeFileSync("PROJECTS/the-town-seal/the-town-seal.html", "probe\n");
PROBE
sudo -u meepo node /srv/postmark-office/tools/town-seal-sandbox.mjs --clone "$d" && sudo -u meepo cat "$d/PROJECTS/the-town-seal/seal.json"
journalctl -u 'postmark-town-seal@*' --since -5min --no-pager | tail -5   # [town-seal] seal: exit 0, verify: exit 0
```
Then remove `$d` and its files by name. If (a) differs or (b) reads `REACHED`
anywhere, stop here: the ferry still runs the seal itself, and nothing has changed for it.
**3. The ferry unit.**
```sh
sudo cp -n /etc/systemd/system/postmark-ferry.service /var/backups/postmark-ferry.service.pre-pos988   # the rollback copy; -n keeps the first one
sudo cp /srv/postmark-office/deploy/postmark-ferry.service /etc/systemd/system/
sudo systemctl daemon-reload
```
The ferry's own drop-ins under `postmark-ferry.service.d/` are untouched.
Nothing is started by hand: the next crossing is the first sandboxed seal.
After it, `journalctl -u postmark-ferry` shows `[seal] sealed in the sandbox`,
and the witness record names `--stage done`.

**Rollback:** `sudo cp /var/backups/postmark-ferry.service.pre-pos988
/etc/systemd/system/postmark-ferry.service && sudo systemctl daemon-reload`. The
seal runs in the ferry again, as before. The socket can stay. To take it away,
run `sudo systemctl disable --now postmark-town-seal.socket` and remove its two
unit files.

### The town's tools run in their own sandbox (POS-994, shape A)

The ferry used to run three town tools straight from the clone, as meepo, with
the office env, the stamp key, the push credential, the network and everything
else meepo can read on the box: `tools/ferry.mjs`, `tools/stamp-verify.mjs` and
`tools/quest-progress.mjs --snapshot`. Measured on POS-994 (2026-11-14), they
need TOWN_TZ, git reads and their own writes in the clone, and nothing else. Now
each runs through `tools/town-tool-sandbox.mjs <ferry|verify|quests> --clone`,
which connects to `postmark-town-tool.socket` (meepo only, 0600). Each
connection starts one `postmark-town-tool@.service`. It runs as meepo, in its own
user namespace (`PrivateUsers=yes`). Without that, it could open every other
meepo process's `/proc/<pid>/environ` and reach the stamp key through
`/proc/<pid>/root`. It has no env file and no network, a syscall filter, and
`/srv`, `/etc`, the homes, `/var` and `/run` out of sight. The clone is
read-only except `WHITE_PAGES` and `TOWN_BULLETIN`, and its `.git` is
read-only. Before it answers, it kills whatever the tool left running. The ferry runs there `--no-git`. The client does the pull
before it and the commit and push after it, with ferry.mjs's own message, push
retry. The report it hands the witness takes the sha, `committed`, `pushed` and
`files` from the client, never from the tool. It refuses on a symlink in the
writable directories, any change to an ignored file there, or a change outside
what the tool writes. The stage names and the witness record are unchanged. The
undo and the opening clean now take ignored files too, in both writable
directories (`clean -fdxq -- WHITE_PAGES TOWN_BULLETIN`); neither held an
untracked or ignored file on 2026-11-14. The why and the exchange are in the
tool's header.

**Not covered here:** every town tool that holds a key is POS-994's B and
Darko's call. That means the git-mode mint (`tools/stamp-mint.mjs --append
--key`) in the ferry and in the keep tick, and `tools/witness-chain.mjs` with
the witness key. Also not covered are the owed path's
`tools/stamp-verify-owed.mjs` (store mode only) and the keep tick's
`tools/stamp-verify.mjs --registry` (`deploy/office-keep.sh`).

**Signals are not covered either** (Truey's N2, POS-1049). A tool can still
signal other meepo processes, because signal permission compares uids across
user namespaces. A PID namespace needs systemd 257 (`PrivatePIDs`) or an
unprivileged user namespace, and this box's AppArmor refuses that
(`kernel.apparmor_restrict_unprivileged_userns=1`). It is more than
availability:
- **What a tool can kill:** the office, or the waiting ferry client, its sh and
  its flock.
- **What follows:** no undo runs, and `town.lock` is released. What the tool goes
  on writing in `WHITE_PAGES` and `TOWN_BULLETIN` stays until the next
  crossing's clean.
- **The bound:** serve SIGKILLs the tool at 5 minutes and kills what it started,
  and `RuntimeMaxSec=8min` ends the instance.
- **What it still can't do:** read a secret, reach the network, or write
  anywhere else.

**Install after POS-988's**, since both replace the ferry unit. Do it by hand,
away from a crossing (not 23:50–00:40 or 11:50–12:40 UTC), and only after the
release carrying this change is live, so that
`/srv/postmark-office/tools/town-tool-sandbox.mjs` exists. The order is:
1. the probes, before anything of this is installed;
2. the socket;
3. the real verify through it;
4. only then the ferry unit.

A ferry unit that calls a missing socket refuses its ferry stage before any mail
moves, every crossing. None of the probes writes in the town clone, or anywhere
outside its own temp directory.

**1. The probes, BEFORE the template is installed.** Each is a transient unit
with the template's own settings, read from the release's copy in
`/srv/postmark-office/deploy/`. They come first because systemd refuses a
transient `postmark-town-tool@….service` once the template's file is installed,
and (d) needs exactly that name so that its cgroup matches the kill's guard.

(b) Reach. It prints only whether each thing was reachable (an error code, or
`ok`), never what it read. The probe file is POS-994's (2026-11-14 23:16Z) and is
kept on the issue.
```sh
d=$(mktemp -d); chmod 755 "$d"   # put the probe there as $d/probe.mjs, mode 644
args=(); while IFS= read -r l; do args+=(-p "$l"); done < <(grep -E '^[A-Za-z]+=' /srv/postmark-office/deploy/postmark-town-tool@.service \
  | grep -vE '^(ExecStart|StandardInput|StandardOutput|StandardError|CollectMode|BindReadOnlyPaths=/srv/postmark-office/tools/)')
sudo systemd-run --quiet --wait --pipe --collect "${args[@]}" -p "BindReadOnlyPaths=$d/probe.mjs:/srv/postmark-office/tools/town-tool-sandbox.mjs" \
  /usr/bin/node /srv/postmark-office/tools/town-tool-sandbox.mjs
```
Every secret line must read `ENOENT` (the stamp key, the credential store, the
office env, the `/etc` env files meepo's group can read, `/var/backups`,
`/home/meepo`). The clone's `tools`, root, `.git` and `.git/config` must read
`EROFS` for writing, and `WHITE_PAGES` and `TOWN_BULLETIN` `ok`. TCP must read
`EAFNOSUPPORT`, and `git rev-parse HEAD` must succeed.

(c) Other meepo processes, under the same settings (Truey's F1 on #1048). This
probe only opens, stats and lists, and never reads a byte of another process.
Pass it the office's pid:
```sh
pid=$(systemctl show -p MainPID --value postmark-office.service)
# probe: openSync/closeSync /proc/$pid/environ; statSync /proc/$pid/root/srv/postmark-office/stamp-key.pem;
#        readdirSync /proc/$pid/fd; and whether readdirSync("/proc") lists $pid. Run it as in (b), with $pid as its argument.
```
`environ`, the key through `root` and `fd` must each read `ENOENT` or `EACCES`,
never `OPENABLE`, and `/proc` must not list the pid. On 2026-11-14, without
`PrivateUsers=yes`, all three read `OPENABLE`.

(d) The straggler kill, under the same settings, in a transient unit named like
an instance (`--unit=postmark-town-tool@proof-d.service`, so its cgroup matches
the guard). The probe imports `killStragglers` from the installed tool, starts a
detached process that ignores SIGTERM and keeps forking, then calls
`killStragglers({ required: true })`. It must return true with nothing but
itself left in its cgroup. On 2026-11-14, 9 processes were cleared in 56 ms,
then 2 more that were born mid-round, and 0 remained. The probe file is POS-994's.

Then remove the probes and `$d` by name. If (b) or (c) reaches anything, or (d)
leaves a process, stop here: nothing is installed, and the ferry still runs the
tools itself.

**2. The socket.**
```sh
sudo cp /srv/postmark-office/deploy/postmark-town-tool.socket \
        /srv/postmark-office/deploy/postmark-town-tool@.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now postmark-town-tool.socket
systemctl show postmark-town-tool.socket -p ActiveState -p Listen    # active, /run/postmark-town-tool.sock (Stream)
stat -c '%U %a' /run/postmark-town-tool.sock                          # meepo 600
```

**3. The real verify through the socket** (a), under the lock, as the crossing
runs it. It writes nothing in the clone:
```sh
sudo -u meepo flock -w 300 /srv/postmark-office/town.lock \
  node /srv/postmark-office/tools/town-tool-sandbox.mjs verify --clone /srv/postmark-office/town-clone; echo "exit $?"
# the town's own "✓ stamp-ledger verified", exit 0
sudo -u meepo git -C /srv/postmark-office/town-clone status --porcelain   # nothing
journalctl -u 'postmark-town-tool@*' --since -5min --no-pager | tail -3   # [town-tool] verify: exit 0
```
If it is not green, stop: the socket can stay or go (rollback below), and the
ferry still runs the tools itself.

**4. The ferry unit.**
```sh
sudo cp -n /etc/systemd/system/postmark-ferry.service /var/backups/postmark-ferry.service.pre-pos994   # the rollback copy; -n keeps the first one
sudo cp /srv/postmark-office/deploy/postmark-ferry.service /etc/systemd/system/
sudo systemctl daemon-reload
```
Nothing is started by hand: the next crossing is the first sandboxed one. After
it, `journalctl -u 'postmark-town-tool@*'` shows `[town-tool] ferry: exit 0`,
`verify: exit 0` (twice) and `quests: exit 0`. `journalctl -u postmark-ferry`
shows the town's own ferry lines, then `git: committed — ferry: …` and
`git: pushed` on a crossing with mail. The witness record names `--stage done`.

**Rollback:** `sudo cp /var/backups/postmark-ferry.service.pre-pos994
/etc/systemd/system/postmark-ferry.service && sudo systemctl daemon-reload`. The
three tools run in the ferry again, as before. The socket can stay. To take it
away, run `sudo systemctl disable --now postmark-town-tool.socket` and remove
its two unit files.

### UAT only: the stamp trust binding (POS-1214, paired with town POS-1213)

**Never on prod.** Prod binds no trust file, and every stamp verifier behaves
exactly as before (with `STAMP_UAT_TRUST` unset or empty). This section teaches
the UAT install, and the Testing site's box (town-rig) has it: read there on
11 December 2026, `/etc/postmark-uat/stamp-trust.json` (`root:root`) and a
`uat-stamp-trust.conf` drop-in on five units (named below), all dated
28 November 2026. Prod is unchanged. Whether a Testing-site crossing has since
landed a Testing-site-signed mint is not known here: that day its keep tick
said "mint catch-up OFF — the ledger arrived red", and its ferry refused at the
verify.

UAT signs its own mints with its own key, so its stamp ledger is a prod-signed
prefix followed by UAT-signed lines. The town verifier takes a handoff (the base
key through a trusted seal, UAT's public key only after it: town
`tools/stamp-verify.mjs` § stampKeyPlan), and the office hands it over from one
operator-owned file, read through `src/stamp-trust.mjs`:

- **The file:** `/etc/postmark-uat/stamp-trust.json`, owned by root, read-only to
  the office: `{ "pubkeyPem": "<UAT's PUBLIC key, SPKI PEM>", "afterSeal": "<the
  trusted seal of the copied prefix's last line, 64 hex>" }`. Public material
  only: a private key, a third field, a path inside the town clone, or UAT's key
  equal to the base key is refused by name. The directory doesn't exist on the
  box until this install makes it.
- **The town-tool sandbox:** install
  `deploy/postmark-town-tool@.service-dropin-uat-stamp-trust.conf` as
  `/etc/systemd/system/postmark-town-tool@.service.d/uat-stamp-trust.conf`, then
  `sudo systemctl daemon-reload`. It sets the one path the sandbox accepts and
  binds the file and `src/stamp-trust.mjs` read-only. A missing file stops the
  instance; an unusable one refuses the verify.
- **The crossing's snapshot verify** (POS-1516): the same three lines for
  `postmark-town-verify-snapshot@.service`, from
  `deploy/uat/postmark-town-verify-snapshot-stamp-trust.conf`. This one isn't
  installed by hand: `deploy/uat/units.sh` does it, and it refuses prod's box.
  Switching the Testing site's ferry over, and the way back:
  `deploy/uat/README.md` § Switching the ferry over.
- **The office's own consumers** read `STAMP_UAT_TRUST` from their own
  environment, with the same path: `postmark-office.service` (the admission
  replay and the store's stamp chain), `postmark-ferry.service` (the store mint
  pass and the ballots), `postmark-office-keep.service` (the keep tick's verify),
  `postmark-office-keep-by-hand.service` (the same tick by hand: the same
  `deploy/office-keep.sh` under the same env files), and the dev
  rehearsal's parity gate (`world2/tools/stamp-mint-parity.mjs`) when it runs
  there. Each gets `Environment=STAMP_UAT_TRUST=/etc/postmark-uat/stamp-trust.json`
  in a UAT-only drop-in of its own. **On the Testing site the four units' drop-ins
  are installed (`uat-stamp-trust.conf`, that one line each, 28 November 2026;
  their contents read on 11 December 2026),
  made by hand on the box: no drop-in for them ships in this tree.** The fifth
  drop-in there is the town-tool sandbox's, the tree's own file above.
- **Rollback:** remove the drop-ins and `daemon-reload`. With the variable gone,
  every path is production's again.

### The crossing verifies off the town lock, in the snapshot profile (POS-1320)

**Nothing here is installed without Darko's plain go.** Shipping the release
that carries it is not an instruction to install or start any unit below.

**What changes on the box.**
- **The ferry unit.** `postmark-ferry.service`'s `ExecStart` becomes
  `/bin/sh /srv/postmark-office/deploy/ferry-crossing.sh`. That script runs the
  same steps, but it takes `town.lock` only in short holds:
  - delivery;
  - the landing onto an unmoved record;
  - quests and the seal.

  The mint, the ballot plan and every whole-ledger verify run off the lock, on
  a snapshot it cuts under the lock. Each hold logs
  `[ferry] town lock held <ms> ms (<hold>)`.
- **Two new units.** `postmark-town-verify-snapshot.socket` and
  `postmark-town-verify-snapshot@.service` are the sandbox's **snapshot
  profile**. Each connection runs the office's pinned `stamp-verify` in
  `/srv/postmark-office/crossing-snapshot/tree`, bound read-only. It runs
  **without the town clone**: that unit binds no clone path, and nothing in it
  is writable. Every other line is `postmark-town-tool@.service`'s:
  - no env file;
  - no network;
  - `PrivateUsers`;
  - the `/etc` allowlist;
  - the syscall filter;
  - the straggler kill.

  This is Wright's settlement on POS-1320 (2026-12-08 03:25Z), "a read-only copy
  to read, in place of the live clone".
- **What stays.** `postmark-town-tool.socket` and its template are unchanged,
  and keep the ferry and the quests.

**Install** by hand, away from a crossing (not 23:50–00:40 or 11:50–12:40 UTC),
once the release carrying this change is live. The order is:
1. the probes;
2. the socket;
3. a real snapshot verify through it;
4. only then the ferry unit.

A ferry unit that runs the new script without the snapshot socket stops every
crossing at its first verify. The message is "the town-tool sandbox did not
answer … is postmark-town-verify-snapshot.socket installed". The delivery has
landed by then; the mint and the ballots have not, and the keep tick pays the
mints.

**1. The probes, BEFORE the template is installed,** as POS-994's (b) and (d)
above. They are transient units with this template's settings:
```sh
args=(); while IFS= read -r l; do args+=(-p "$l"); done < <(grep -E '^[A-Za-z]+=' /srv/postmark-office/deploy/postmark-town-verify-snapshot@.service \
  | grep -vE '^(ExecStart|StandardInput|StandardOutput|StandardError|CollectMode|BindReadOnlyPaths=/srv/postmark-office/tools/)')
```
- **(b) Reach**, with the same probe file as POS-994's. Every secret must read
  `ENOENT`. So must **the town clone itself, its `.git`, `WHITE_PAGES` and
  `TOWN_BULLETIN`**, which are not there at all. Writing must read `EROFS`
  everywhere but `/tmp`, and TCP must read `EAFNOSUPPORT`.
- **(d) The straggler kill,** with
  `--unit=postmark-town-verify-snapshot@proof-d.service`, so its cgroup matches
  the guard.

If anything reaches the clone or a secret, stop here: nothing is installed.

**2. The socket.**
```sh
sudo cp /srv/postmark-office/deploy/postmark-town-verify-snapshot.socket \
        /srv/postmark-office/deploy/postmark-town-verify-snapshot@.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now postmark-town-verify-snapshot.socket
systemctl show postmark-town-verify-snapshot.socket -p ActiveState -p Listen   # active, /run/postmark-town-verify-snapshot.sock (Stream)
stat -c '%U %a' /run/postmark-town-verify-snapshot.sock                         # meepo 600
```

**3. A real snapshot verify through it.** Cut a snapshot of the clean head
under the lock, as the crossing does, then verify it off the lock. Neither step
writes in the town clone.
```sh
sudo -u meepo flock -w 300 /srv/postmark-office/town.lock sh -c '
  c=/srv/postmark-office/town-clone
  [ -z "$(git -C "$c" status --porcelain --untracked-files=no)" ] || { echo "the clone is not clean: stop"; exit 1; }
  node /srv/postmark-office/tools/ferry-snapshot.mjs --clone "$c" --commit "$(git -C "$c" rev-parse HEAD)" --dest /srv/postmark-office/crossing-snapshot/tree'
sudo -u meepo node /srv/postmark-office/tools/town-tool-sandbox.mjs verify-snapshot --snapshot /srv/postmark-office/crossing-snapshot/tree; echo "exit $?"
# "✓ stamp-ledger verifies", exit 0
journalctl -u 'postmark-town-verify-snapshot@*' --since -5min --no-pager | tail -3   # [town-tool] verify-snapshot: exit 0
```
Then remove the snapshot and its name by name:
```sh
sudo -u meepo rm -r /srv/postmark-office/crossing-snapshot/tree
sudo -u meepo rm /srv/postmark-office/crossing-snapshot/commit
```
If the verify is not green, stop. The socket can stay or go (see rollback), and
the ferry is still the installed one.

**4. The ferry unit.**
```sh
sudo cp -n /etc/systemd/system/postmark-ferry.service /var/backups/postmark-ferry.service.pre-pos1320   # the rollback copy; -n keeps the first one
sudo cp /srv/postmark-office/deploy/postmark-ferry.service /etc/systemd/system/
sudo systemctl daemon-reload
```
Nothing is started by hand: the next crossing is the first one under the new
unit. After it:
- `journalctl -u postmark-ferry` shows one `[ferry] town lock held … ms` line
  per hold.
- `journalctl -u 'postmark-town-verify-snapshot@*'` shows
  `verify-snapshot: exit 0` for the crossing's verifies and each planned stake's.
- The witness record names `--stage done`. It names `--stage overtaken` for a
  crossing whose record kept moving: its delivery stands, but its mint and
  ballots did not land.

The week of crossings this is judged on is POS-1320's falsifier: no 30 s
`[town-lock] … exit=1` refusal in the crossing minutes.

**Rollback:**
```sh
sudo cp /var/backups/postmark-ferry.service.pre-pos1320 /etc/systemd/system/postmark-ferry.service
sudo systemctl daemon-reload
```
The ferry runs its whole chain under one lock again, verifying in
`postmark-town-tool@.service` as before. The snapshot socket can stay. To take
it away, run
`sudo systemctl disable --now postmark-town-verify-snapshot.socket` and remove
its two unit files.

### The store mint at the crossing: the ferry's sandbox, then the switch (POS-341, prod)

This is the prod order for `STAMP_LINES=store`. The dev rehearsal's steps 6–8
above are dev's, against `/etc/postmark-office-dev.env`.

**Why the sandbox comes first.** With the switch set, the ferry runs
`deploy/town-index-ingest.sh` between the crossing and the mint, inside its own
sandbox (`ProtectSystem=strict`, as meepo). Until POS-341's sandbox change, the
ingest could do nothing there. It could not read `PG_LAW_INGESTER_PASSWORD`,
which lives only in the root-0600 `/etc/postmark-world2-dev.env` beside the
owner's password, and both its clone and its state directory were read-only.
It is the only writer of `town_mail_lines`, so the mint decided on the
deliveries before the crossing and the town's stamp-verify refused: every
delivering crossing went red (the box sitting of 2026-10-20, gap 1).

Now the unit grants exactly what the ingest writes
(`/srv/world2-lab/ingest-clones/town-index` and `/srv/world2-lab/state`, each
`-`-prefixed so a missing one cannot stop a crossing) and loads ONE systemd
credential, `postmark-law-ingester-password`. That credential is a root-0600 file
in `/etc/credstore/` holding the password alone. systemd reads it as root and
hands the unit a copy under `$CREDENTIALS_DIRECTORY`. The script reads it there
when its environment has no password, so the timer's own path is unchanged. The
credential is loaded by ID, never by path: an absolute path that is missing
fails the whole unit at every crossing, while a missing ID is skipped and the
ingest refuses by name. The script also holds `/srv/world2-lab/state/.town-index.lock`
for its whole run, because the timer and the ferry now share one clone and the
tool reads its working tree.

**One copy of the script** (Darko, 2026-10-20 15:38). The timer's unit,
`postmark-town-index.service`, runs `/srv/postmark-office/deploy/town-index-ingest.sh`,
the deployed release's copy and the same file the ferry runs. It no longer runs
the hand copy in `/srv/world2-lab/ops/`. It keeps its own `EnvironmentFile=`
for the password. The roll-call's `world2-ops-scripts` row no longer compares
`town-index-ingest.sh` (its `retired_copies` says why), so the old ops copy can
stay on the box, execed by nothing, until it is retired by hand.

**A failed ingest skips the store mint** (Darko, 2026-10-20 15:38). In store
mode, a crossing whose ingest failed prints `[ferry] the town-index ingest
failed: the store mint is skipped this crossing, and the keep tick pays what is
owed`, does not run `stamp-mint-run`, and carries on: the ballot, quest and
seal passes still run. The ledger is then behind the mail by that crossing's
mints, and the town's `stamp-verify` calls that red ("mints owed, run the mint
pass (not a tamper)"). So after a skip, the crossing's two verifies are
`tools/stamp-verify-owed.mjs`: the town's own verifier and all its checks, with
only its two "not a tamper" sentences (mints owed, settlement owed) read as not
red. A real problem still stops the crossing. The keep tick's ARRIVAL check is
the same owed-tolerant verify (`deploy/office-keep.sh`), because a plain one
refuses the catch-up that pays owed mints. Every verify after a write stays the
plain one. A stake ballot the town's verifier refuses for the owed mints is held
by the ballot pass, with no receipt, until the next crossing. The tick's store
mint pays once the timer's ingest has read the crossing. While the ingest keeps
failing, nothing pays, and `town-index.json` and the journal say why.

The tick's arrival change is live from the deploy itself (it is in the
release's `office-keep.sh`), with the switch on or off: a ledger that arrives
with only mints owed (for example after a by-hand crossing) is caught up by the
next tick instead of reading "mint catch-up OFF".

**Where it runs.** On the box, from the deployed release that carries this
change. Keep away from the crossings and the save (23:50–00:40 and 11:50–12:40
UTC), from 17:00–18:00 UTC, and from the ingest timer's :05, :20, :35 and :50.
Every step is Wright's hand. Nothing here prints the password: no `cat`, no
`echo`, no `set -x`.

**Step 1: the release carries the change.**
```sh
grep -c '^LoadCredential=postmark-law-ingester-password$' /srv/postmark-office/deploy/postmark-ferry.service   # expect: 1
grep -c 'CREDENTIALS_DIRECTORY' /srv/postmark-office/deploy/town-index-ingest.sh                             # expect: 3 or more
grep -c 'stamp-verify-owed.mjs' /srv/postmark-office/deploy/postmark-ferry.service /srv/postmark-office/deploy/office-keep.sh   # expect: 2 or more, and 1
grep -c '^ExecStart=/bin/bash /srv/postmark-office/deploy/town-index-ingest.sh$' /srv/postmark-office/deploy/postmark-town-index.service   # expect: 1
```

**Step 2: the credential file**, root 0600, the password alone. It is read with
the same `sed` that `world2-lib.sh § w2_secret` uses and never passes through
the terminal:
```sh
sudo install -d -o root -g root -m 0700 /etc/credstore
sudo bash -c 'umask 077; sed -n "s/^PG_LAW_INGESTER_PASSWORD=//p" /etc/postmark-world2-dev.env | head -n 1 | tr -d "\r\n" \
  | install -o root -g root -m 0600 /dev/stdin /etc/credstore/postmark-law-ingester-password'
sudo stat -c '%U:%G %a %s %n' /etc/credstore /etc/credstore/postmark-law-ingester-password
#   expect: root:root 700 … /etc/credstore   and   root:root 600 48 /etc/credstore/postmark-law-ingester-password
sudo bash -c 'cmp -s <(sed -n "s/^PG_LAW_INGESTER_PASSWORD=//p" /etc/postmark-world2-dev.env | head -n 1 | tr -d "\r\n") \
  /etc/credstore/postmark-law-ingester-password && echo SAME || echo DIFFERENT'                                # expect: SAME
```
Go/no-go: go on `SAME` with a size of 48 (the passwords' length, world2-lib.sh's
note). A size of 0 means the key was not found: stop. When the password is
rotated, this file is rotated with it, by the same two lines.

**Step 3: install the timer's unit**, so it runs the release's script (one
copy). Between two ingest runs, with no restart: the timer fires the new unit
at its next :05, :20, :35 or :50.
```sh
systemctl is-active postmark-town-index.service                              # expect: inactive
systemctl show postmark-town-index.service -p DropInPaths --value            # read it; any drop-in stays as it is
sudo cp -p /etc/systemd/system/postmark-town-index.service /var/backups/postmark-town-index.service.pre-pos341
sudo install -o root -g root -m 0644 /srv/postmark-office/deploy/postmark-town-index.service /etc/systemd/system/postmark-town-index.service
sudo cmp /srv/postmark-office/deploy/postmark-town-index.service /etc/systemd/system/postmark-town-index.service && echo SAME
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/postmark-town-index.service  # expect: no output
systemctl show postmark-town-index.service -p ExecStart --no-pager | grep -o 'path=[^ ;]*'    # expect: path=/bin/bash
systemctl show postmark-town-index.service -p ExecStart --no-pager | grep -o '/srv/[^ ;]*ingest\.sh'   # expect: /srv/postmark-office/deploy/town-index-ingest.sh
```
The proof is the next timer run: `journalctl -u postmark-town-index.service --since -20min`
shows `[town-index] …` lines, and `town-index.json` reads `"status":"ok"` with
that run's `at`. Then `sudo ls -la /srv/world2-lab/state/.town-index.lock`
exists: both callers now take the lock. The old `/srv/world2-lab/ops/town-index-ingest.sh`
stays where it is. Nothing execs it, the roll-call no longer compares it, and
retiring it is a separate hand step.

**Step 4: the proving read, the ingest under the ferry's own sandbox.** This is
the ingest the timer runs every 15 minutes, with the properties the ferry's unit
gives it, so it writes only what a timer run would. With the switch still off
it behaves exactly as it does today.
```sh
systemctl is-active postmark-ferry.service postmark-town-index.service      # expect: inactive inactive
sudo systemd-run --uid=meepo --pipe --wait --collect \
  -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office \
  -p NoNewPrivileges=yes -p ProtectSystem=strict -p PrivateTmp=yes \
  -p ReadWritePaths=/srv/postmark-office \
  -p ReadWritePaths=-/srv/world2-lab/ingest-clones/town-index \
  -p ReadWritePaths=-/srv/world2-lab/state \
  -p LoadCredential=postmark-law-ingester-password \
  /bin/bash /srv/postmark-office/deploy/town-index-ingest.sh
#   expect: "[town-index] …" lines, then "Finished with result: success"
cat /srv/world2-lab/state/town-index.json      # no secret in it: the tool's summary line
#   expect: "at" this minute, "status":"ok", "sha" the town's origin/main
```
Go/no-go: go only on `success` and `ok`. `cannot-run` with "PG_LAW_INGESTER_PASSWORD
unreadable" means step 2 is wrong. A git or state error naming a read-only
path means the unit's `ReadWritePaths=` is missing a path: stop and report the
path.

**Step 5: install the ferry's unit**, exactly as the box sitting's gap 2 did it: back
up the unit and its drop-in, install as root:root 0644, keep the `.d` drop-in,
daemon-reload, no restart.
```sh
systemctl is-active postmark-ferry.service                                   # expect: inactive
sudo cp -p  /etc/systemd/system/postmark-ferry.service   /var/backups/postmark-ferry.service.pre-pos341
sudo cp -rp /etc/systemd/system/postmark-ferry.service.d /var/backups/postmark-ferry.service.d.pre-pos341
sudo install -o root -g root -m 0644 /srv/postmark-office/deploy/postmark-ferry.service /etc/systemd/system/postmark-ferry.service
sudo cmp /srv/postmark-office/deploy/postmark-ferry.service /etc/systemd/system/postmark-ferry.service && echo SAME
ls -la /etc/systemd/system/postmark-ferry.service.d/                        # expect: pos714-chain.conf, still there
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/postmark-ferry.service       # expect: no output
systemctl show postmark-ferry.service -p ReadWritePaths -p LoadCredential -p ProtectSystem -p NeedDaemonReload --no-pager
#   expect: ReadWritePaths= lists /srv/postmark-office, -/srv/world2-lab/ingest-clones/town-index and -/srv/world2-lab/state
#           LoadCredential= names postmark-law-ingester-password   ProtectSystem=strict   NeedDaemonReload=no
```
With the switch off, the new lines change nothing a crossing does: the ingest
branch is not taken.

**Step 6: the chain and its proofs, if not already done** (the box sitting's
gap 1, steps 1.1–1.4). Between a :07/:22/:37/:52 keep tick and the next:
```sh
systemctl is-active postmark-ferry.service postmark-office-keep.service      # expect: inactive inactive
sudo -u meepo git -C /srv/postmark-office/town-clone status -sb | head -3   # expect: "## main...origin/main", nothing else
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
  /usr/bin/flock -w 300 /srv/postmark-office/town.lock \
  node world2/tools/stamp-lines.mjs --sync --clone /srv/postmark-office/town-clone
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
  node world2/tools/stamp-lines.mjs --verify --clone /srv/postmark-office/town-clone     # expect: green
cd /srv/postmark-office && node --env-file=<(sudo cat /etc/postmark-office.env) world2/tools/stamp-mint-parity.mjs --clone /srv/postmark-office/town-clone
#   expect: "ledger : store N, file N" … PARITY (exit 0). A DIFFERENCE stops here: report it, reconcile nothing.
```

**POS-1309: the cutover's whole handoff** (where prod stands before the switch, parity, activation, the
monthly close's dry run on prod's own settings, the landed-not-recorded window and its recovery, undo) is
[STAMP-STORE-CUTOVER.md](STAMP-STORE-CUTOVER.md). Since POS-1309 every supported writer lands through the
store, and a town verb run by hand is landed with `tools/stamp-land.mjs`, never a raw commit of the ledger.

**Step 7: the switch.** Darko's go, after steps 1–6 are green on the day.
```sh
sudo cp -p /etc/postmark-office.env /var/backups/postmark-office.env.pre-stamp-lines-$(date -u +%Y%m%dT%H%MZ)
sudoedit /etc/postmark-office.env                                  # add one line: STAMP_LINES=store
sudo grep -c '^STAMP_LINES=store$' /etc/postmark-office.env        # expect: 1
sudo systemctl restart postmark-office.service                     # so the doors agree with the passes
journalctl -u postmark-office.service -n 20 --no-pager | grep listening
```
Then the proving reads: the next keep tick
(`journalctl -u postmark-office-keep.service --since -20min | grep -E 'decided from the store|up to date'`),
the next ingest (`town-index.json` reads `"status":"ok"`), and the next crossing
(`journalctl -u postmark-ferry.service --since <the crossing> | grep -E '\[town-index\]|decided from the store'`,
with no "the store mint is skipped this crossing" line, and the unit ending `Deactivated successfully`).

**Rollback.** The switch: delete the `STAMP_LINES=store` line (or restore the
backup) and restart the office if it was restarted with it. The ferry, keep
tick and ingest read the line at their next run. The unit:
`sudo install -o root -g root -m 0644 /var/backups/postmark-ferry.service.pre-pos341 /etc/systemd/system/postmark-ferry.service && sudo systemctl daemon-reload`.
The timer's unit:
`sudo install -o root -g root -m 0644 /var/backups/postmark-town-index.service.pre-pos341 /etc/systemd/system/postmark-town-index.service && sudo systemctl daemon-reload`
(it runs the ops copy again, which has no run lock, so the ferry's ingest and the
timer's are no longer serialised: roll back the switch with it). The credential
file is inert without the unit; leave it, or remove it by hand.

**A failed ingest in store mode,** as it reads in the journal: the ingest's
own `[town-index] …` line, then `[ferry] the town-index ingest failed: the
store mint is skipped this crossing, and the keep tick pays what is owed`, then
`[stamp-verify-owed] behind the mail and nothing else …` twice, and the unit
ends `Deactivated successfully`. The next keep tick whose store holds the
crossing logs `decided from the store`. If the ingest keeps failing, read
`town-index.json`'s `detail` first: nothing can pay the mints until it runs.

### The witness records every crossing (POS-907)

The ferry's exit trap and the settlement both write a record into the town's
witness chain (town `WITNESS.md`; § the ferry unit's "THE WITNESS RECORD RIDES
THE EXIT TRAP"). It's off until two env lines exist, and unset it says so and
owes nothing. To switch it on, once:

1. **The key.** The witness's own Ed25519 key at
   `/srv/postmark-office/witness-key.pem`, meepo 600, never `stamp-key.pem`.
   Its public half goes on town main as `WITNESS/witness-pubkey.pem` first,
   since a record verifies only under the published key.
2. **The owed queue, under the office tree.**
   `sudo install -d -o meepo -g meepo -m 700 /srv/postmark-office/witness-owed`.
   It must be under `/srv/postmark-office`: the ferry runs with
   `ProtectSystem=strict`, and that's the one tree its sandbox may write. A queue
   anywhere else works from the settlement, which isn't sandboxed, and fails at
   the first crossing with `[witness] EROFS: read-only file system`. Then even
   the owed entry is lost, so that crossing has no record and none owed (it
   happened at the 2026-11-20 00:00Z crossing, with the queue under `/var/lib`).
3. **The env lines,** appended to `/etc/postmark-office.env` after a backup
   (`cp -p` to a dated `.bak-witness-*`):
   `WITNESS_KEY=/srv/postmark-office/witness-key.pem` and
   `WITNESS_OWED=/srv/postmark-office/witness-owed`.

**Check:** as meepo with the env,
`node /srv/postmark-office/town-clone/tools/witness-chain.mjs status --owed "$WITNESS_OWED"`
reads `{"owed":0,"open":0,…}`. After the next crossing, the ferry's journal
shows `[witness]` lines and no `EROFS`, and the new record verifies under
`WITNESS/witness-pubkey.pem` (the tool's own `readChain` and `checkRecord`).

**Off switch:** remove the two env lines (or restore the backup). Records
already published stay in the chain.

## The one-hand rule (2026-08-20, after the stranded-crossings incident)

**meepo is the only hand that touches `/srv/postmark-office`. Root never
writes there — not a file, and NEVER git.** The 08-19 ship night updated
the world clone with `sudo git pull`; the root-owned objects it fetched
sat harmless until the first external push to world main made the clone
fetch again, which it no longer could ("insufficient permission") — so
crossings committed locally, pushed nothing, and the site (reading the
office's own ledger) looked perfect while durability forked. A resident's
letter found it before we did.

- A deploy scp that bounces on permissions is fixed by `chown`, never by
  escalating the deploy to sudo.
- Root's system crons that touch the clones drop privileges:
  `runuser -u meepo -- …` (the pattern economy/git/ops-index always had;
  world-report joined 2026-08-20).
- `ubuntu` is the AMI's break-glass admin login only. It owns nothing of
  Postmark's and runs nothing; day-to-day entry is the meepo door.

---

# The funding machine — staged adoption

Founder-driven restructure, 2026-08-25. His concern in its own shape: *"every
solution you implement here is one that I need to learn… every system is more
weight, more possibility of drift, more possibility of migration later."*

So this is not a system that arrives. It is **Stage A**, which is one command,
and **Stage B**, which is the same rules with the typing removed, sitting inert
until Stage A is tedious enough to be worth replacing.

## THE ANTI-WEIGHT CONTRACT

Every piece below is **additive** and **severable**:

- turning any piece off is one command, and the town then behaves **exactly as
  it does today** — not approximately, not after a cleanup;
- nothing a piece wrote is stranded by turning it off. Ledger rows a watcher
  wrote are ordinary pot-receipts, indistinguishable from hand-pasted ones,
  because they were written by the same recorder;
- no piece owes a migration to any later piece. The wallet registry's journal is
  already the shape the future door act appends; the intake map is already the
  shape a second address slots into;
- every piece is described in **half a page** — what it is, where it lives, the
  off switch, what returns to manual. If a piece stops fitting in half a page,
  that is a defect in the piece.

Nothing here is installed by merging. Merging Stage A gives you a command you
may run. Merging Stage B gives you files on disk that do nothing.

---

## STAGE A · `funding-report` — the default, and possibly the end of it

**What it is.** One read-only command that prints the town's whole funding
state: every payment it can see, the pot and hand each one resolves to *by the
same rules Stage B would use*, the anomaly queue with what resolves each row,
and — for every unwitnessed payment — the exact one-line command that records
it.

**Where it lives.** `tools/funding-report.mjs` in the office repo. It writes
nothing, stores nothing, installs nothing. Reading Stripe live needs
`STRIPE_KEY` in the environment (see Stage B's env file — one file serves both);
without it the report says the card rail was **not read**, which is a different
answer from "no card payments".

```sh
cd /srv/postmark-office
sudo -u meepo env $(grep -h . /etc/postmark-office.env /etc/postmark-stripe-watch.env | xargs) \
  node tools/funding-report.mjs --out /srv/postmark-office-reports/funding.md
```

Then paste one printed line per payment. Each is
`flock … node …/src/fund-exec.mjs '<payload>'` — the office's own recorder, the
town's own `epoch-close --receipt`, which enforces ref-uniqueness and the pot
cap itself. **Re-running one is safe**: the ledger refuses a ref it already
holds.

**The off switch.** Do not run it. There is no residue.

**What returns to manual.** Nothing — Stage A *is* the manual path, with the
matching done for you.

**The one thing to know.** Stage A has no timer, so it has no grace window. A
payment that arrived minutes ago is listed like any other, marked recent. Check
the typed handle on a recent row before pasting.

**A wrong or unattributed payer can be corrected until the pot closes.** A
receipt recorded as `outside:stripe`, or to the wrong hand, is re-attributed by
a founder-signed `pot-correction` line, written by the town's own verb (and by
nothing else: no door, no watcher):

```sh
node <town-clone>/tools/epoch-close.mjs --correct-hand --ref <ref>   --from <old-payer> --to <new-payer> --reason <token> --by <who>   --date YYYY-MM-DD --key FILE
```

The pot's epoch close pays holo to whoever each receipt names at that moment,
and writes one holo line per receipt, which spends that ref's one mint chance.
**After the close, attribution is final.** So before running a close, list the
pot's `outside:stripe` receipts and correct the ones whose giver is known. Five
were corrected this way between 2026-08-27 and 2026-09-19.

---

## STAGE B · the pieces, each inert until adopted

### `stripe-watch` — the card rail on a clock

**What it is.** Stage A's card-rail resolution, run every 15 minutes, recording
what it resolves after a one-crossing (12h) grace window. Same rules, same
recorder, no paste.

**Where it lives.** `tools/stripe-watch.mjs`; unit
`deploy/postmark-stripe-watch.{service,timer}`; credential
`/etc/postmark-stripe-watch.env` (mode 600, `STRIPE_KEY` = a **restricted
read-only** Stripe key, Checkout Sessions = Read and nothing else); state and
the operator intake journal under `/srv/postmark-stripe/`.

**Adopt.** `sudo systemctl enable --now postmark-stripe-watch.timer`

**Off switch.** `sudo systemctl disable --now postmark-stripe-watch.timer`

**What returns to manual.** Stage A: read the report, paste a line per card
payment. Receipts already written stay valid and were written by the same
recorder your paste would have used. The journal under `/srv/postmark-stripe/`
becomes inert; Stage A stops needing it the moment `STRIPE_KEY` is present,
because it reads Stripe live.

**Know before adopting.** It WRITES (unlike `usdc-watch` and `harbor-watch`), so
it needs the pen from `/etc/postmark-office.env` and takes `town.lock`. A refund
after the grace window stands — the ledger has no row kind that unwitnesses a
dollar.

**The grace window is the cheap fix, not the only one.** While a session is
held, the intake journal (and the service's journal line, `HOLD … typed: …`)
shows the payer it is about to resolve to. After the window, a wrong payer is
fixed by the `pot-correction` in Stage A above, which holds until the pot closes.
A typed GitHub username pinned to two residents of one household resolves to
`outside:stripe` today: a known gap (the same one-human-household split
Household Primary Key closed for the join bundle, 2026-09-29).

### `usdc-watch` auto-witness + the wallet registry

**What it is.** `usdc-watch` already sees arrivals and reports them. Adopting
this lets it *record* the narrow case where the office can prove both halves: an
arrival from a **registered** address at an address that names **one** pot.
Everything else stays a report.

**Where it lives.** `tools/usdc-watch.mjs`; the registry at
`/srv/postmark-wallets/registrations.jsonl` (mode 600, owner `meepo`), read by
`src/wallet-registry.mjs`.

**The registry is OFFICE-SIDE and never the town repo** — founder-ruled
2026-08-25 ("what if I don't want wallet information in the town repo?"). It is
an append-only journal, one act per line:

```json
{"at":"2026-08-26T01:00:00Z","act":"register","handle":"jetto-of-starforge","chain":"base","address":"0x…","by":"operator-pen"}
{"at":"2026-08-27T00:00:00Z","act":"revoke","address":"0x…","by":"operator-pen"}
```

Later acts win; a revoke is an append, never an edit. It is a journal rather
than an object **so the follow-up owes no migration**: the authenticated
`household do: "register-wallet"` door act appends the identical line.

*The honest consequence, stated because the founder ruled with it in front of
him:* a **claimed** payment already publishes wallet↔handle — the receipt's ref is
`usdc:base:<txhash>`, the ledger is public, and the chain shows the from-address.
So this protects only **registered-but-unclaimed** wallets, and it moves
hand-binding verification from public replay to office-side. Accepted trade.

**Adopt.** Create the file (`sudo -u meepo mkdir -p /srv/postmark-wallets`, then
append one `register` line per wallet) and enable the usdc timer if it is not
already running. With no file, the registry is empty and the watch witnesses
nothing — which is today's behaviour.

**Off switch.** Rename the registry aside (`registrations.jsonl` →
`registrations.jsonl.off`) — the registry reads empty, and every arrival goes
back to being reported and not recorded. Or disable the timer to stop reading
the chain at all.

**What returns to manual.** The patron pastes their hash at `/fund/` as they do
today, or you paste the line Stage A prints.

### `deploy/intake-addresses.json` — which address means which pot

**What it is.** A map from a USDC intake address to the pot it funds. **It ships
empty of pots on purpose**: the town has one intake address serving two open
pots, so no arrival can name a pot and every one stays ambiguous. This is the
mechanism waiting for a second address, not dead code.

**Where it lives.** In the office repo, read by `tools/usdc-watch.mjs`.

**Adopt.** Mint a per-pot intake address and add one row per pot. From that
moment the chain itself names the pot.

**Off switch.** Remove the rows. Every arrival returns to pot-ambiguous.

**Never** map the shared address to a pot to make the queue go away — that makes
the office decide where a stranger's money went.

### The sink rule — unclaimed money after 7 days

**What it is.** An unclaimed arrival from an **unregistered** address, older
than 7 days, witnessed as an outside gift to the `darko-fund` pot. **Implemented
and OFF.**

**Where it lives.** `tools/usdc-watch.mjs`; the flag is `USDC_SINK_UNCLAIMED=1`
in the usdc unit's environment.

**Adopt.** Set the flag on the unit. Every report already lists what the rule
*would* take, so the decision is made on real numbers rather than in the
abstract.

**Off switch.** Unset the flag. Nothing it already witnessed is affected — those
are ordinary receipts.

**What returns to manual.** Unclaimed money stays in the operator queue until
the patron claims it or you decide by hand.

## The World 2.0 box lanes (2026-08-29)

Four timers that make the Postgres world store operationally real, installed on
the founder's ruling of 2026-08-29 — *prod Postgres on the box, with shipped
backups, no managed service.* They run against **dev** today; the prod move is
one line, named below.

| unit | what it runs | when |
|---|---|---|
| `postmark-world2-clearing.timer` | `world2-clearing.sh` → `clearing-job.mjs` | 05:45 / 17:45 UTC |
| `postmark-world2-ingest.timer` | `world2-ingest.sh` → `law-ingest.mjs` + `stamp-ingest.mjs` | **PARKED** since 2026-08-31 — the stamp pen's unit now (below) |
| `postmark-world2-law-ingest.timer` | `world2-ingest.sh law` → `law-ingest.mjs` only | every 15 min, :04/:19/:34/:49 |
| `postmark-world2-notary.timer` | `world2-notary.sh` → `snapshot-export.mjs` + `falsifier-canon-locks.mjs` (postmark#2594, nightly — the section below) | 07:20 UTC (office#83, from 03:20) |
| `postmark-world2-backup.timer` | `world2-backup.sh` → `pg_dump` + ship, `pg_basebackup`, **and `roles.db`** (POS-185) | 08:10 UTC (office#83, from 04:10) |

All five carry rows in `deploy/box-rollcall-manifest.json`. `world2-restore-rehearse.sh`
is a hand-run, deliberately: it drops and recreates a database, and nothing that
does that belongs on a clock.

**The backup lane also carries `roles.db` since POS-185 (2026-09-21)**, and it is
the only file in that night that is not the world store or an intake journal. It is there because
`src/roles.mjs:71-82` says so in its own voice and then declines to act on it,
correctly — the module states the gap, operations decides the discipline:

> `roles.db` … lives on the box and nowhere else. It is NOT the same durability
> class as its neighbours: `office.db` and `world.db` are pure indexes, deleted
> and rebuilt whole from a clone; `oauth.db` is auth paperwork whose loss only
> forces everyone to sign in again; `dynamic.db` carries an explicit covenant
> that every row re-derives or recovers from a crossing-save. This file carries
> NO such covenant, because a grant exists nowhere else in the world — no repo
> holds it, no fold recomputes it. **Losing `roles.db` loses who paid.**

Three things about how it rides, each of which is the answer to a question the
next reader will have:

- **It is copied with `VACUUM INTO`, never `cp`.** A SQLite file copied while a
  writer is mid-transaction is torn — it has the size and the magic bytes of a
  database and restores as nothing. `VACUUM INTO` takes a read transaction and
  emits a self-consistent database whatever the office is doing at 08:10.
- **Through node's `node:sqlite`, not the `sqlite3` CLI**, so the box gains no
  new package: the office already imports `DatabaseSync` to serve the gate
  (`src/roles.mjs:141`, `src/server.mjs:36`). The handle is opened **read-only**
  — `VACUUM INTO` writes only to the target — so the backup lane never holds a
  pen over who paid.
- **No new unit, no new credential, no new roll-call row.** Same timer, same
  private bucket, same instance role, and the `postmark-world2-backup.timer` row's
  receipt now carries `roles_status`, `roles_db_bytes` and `role_audit_rows`.
  `roles_status: absent` is legal and does not redden: `OFFICE_ROLE_GATES` is
  unset on every office today (`src/server.mjs:170`), so a box that has never
  granted a role has no file to copy. A file that exists and *cannot* be copied
  exits 1.

**Restoring it is a file copy**, which is the whole restore path:

```
aws s3 cp s3://<bucket>/world2/<stamp>/roles-<stamp>.db /srv/postmark-office/roles.db   # the office opens it at boot
```

Since 2026-11-11 the roles live in the store (`office_roles`, `office_role_audit`; POS-271) and ride
inside the dump, so an in-store night ships no `roles-*.db`: restoring the dump restores them.

`world2-restore-rehearse.sh` counts the shipped copy's `role_audit` against the
live registry on every rehearsal, under the same drift rule as the Postgres
tables: the live side may have gained rows (the town kept selling), but the copy
holding MORE rows than live cannot be explained by the clock and is the finding.
Prefer `--from-s3`, which reads the copy out of the S3 bucket rather than the
box's own disk — the local one only proves the copier ran. With the roles in the
store, the rehearsal counts `office_roles` and `office_role_audit` with the dump's
other tables. (`--from-remote` reads the GitHub repo, archived at STAR-118 with
every night up to the git ship's retirement.)

### The law pen keeps its own clock (2026-09-19, postmark#2893)

**What happened.** `postmark-world2-ingest` ran two pens — `law-ingest` (the
rulebook → `law_projection` + `identities`) and `stamp-ingest` (the ledger →
`stamp_projection`). On 2026-08-31 the founder parked the timer, for a reason
about the world's **outcomes**: a re-lift from git *"would launder v1's record
into v2's and destroy the writer comparison the shadow era exists to make."*
Neither pen writes an outcome — they copy repo-first inputs the store may not
author — but the park took the whole unit, and `law-ingest.mjs` is the **only**
writer of `law_projection` anywhere in the office.

So the rulebook copy stopped. `a23a8d17` (2026-09-05), one hand-run to
`1688a5af` on 09-17, then frozen again: **37 commits behind world main** by
2026-09-19, measured on prod's `/world2/status`.

**Why nothing went red.** The designed alarm is the clearing refusing on a
**null** world-law pin. The final pass of 09-05 wrote a *valid* pin, and a frozen
valid pin is never null, so for fourteen days the guard had nothing to fire on.
That is the shape worth carrying away: **a guard against absence does not watch
for staleness.**

**The ruling** (Keemin, 2026-09-19): *"split for now is good."* The law pen gets
its own unit and timer. The parked unit and its files are **untouched**, and
`stamp-ingest` stays parked with them.

**The split is a mode argument, not a second copy of the pen.**
`world2-ingest.sh` takes `law` | `stamps` | `both`, and no argument is `both` —
today's behaviour, unchanged. Each mode writes **its own state file**
(`ingest-law.json`, `ingest-stamps.json`, `ingest.json`), which is not tidiness:
a roll-call heartbeat has to be able to say which thing it measured, and one
shared path would let the law row go green on a run that was not the law pen's,
race two units on the same `mv -f`, and overwrite the parked rail's last receipt
every fifteen minutes. A pen that did not run gets **no line** in the state,
rather than a zero-exit line that reads like a receipt.

**Install — the script goes FIRST, and the order is not a suggestion.** A box
whose `/srv/world2-lab/ops` copy predates the mode argument ignores `law` and
runs **both** pens, which re-runs the one the founder parked. Hand-carry after
Sunday's tag:

    scp deploy/world2-ingest.sh meepo-ec2:/srv/world2-lab/ops/
    ssh meepo-ec2 'chmod +x /srv/world2-lab/ops/world2-ingest.sh'
    ssh meepo-ec2 'bash /srv/world2-lab/ops/world2-ingest.sh nonsense; echo "expect 2, got $?"'
    scp deploy/postmark-world2-law-ingest.{service,timer} meepo-ec2:/tmp/
    ssh meepo-ec2 'sudo install -m0644 -o root -g root /tmp/postmark-world2-law-ingest.* /etc/systemd/system/'
    ssh meepo-ec2 'sudo install -d -m0755 /etc/systemd/system/postmark-world2-law-ingest.service.d && \
                   sudo install -m0644 -o root -g root /srv/postmark-office/deploy/postmark-world2-office-tree.conf \
                     /etc/systemd/system/postmark-world2-law-ingest.service.d/office-tree.conf'
    ssh meepo-ec2 'sudo systemctl daemon-reload && sudo systemctl enable --now postmark-world2-law-ingest.timer'
    ssh meepo-ec2 'sh /srv/postmark-office/deploy/box-rollcall.sh'

The third line is the whole carry check: an old copy takes an unknown argument
and runs both pens silently, and a new one refuses with exit 2. The
`world2-ops-scripts` roll-call row already watches that directory as bytes, so a
drift between the shipped script and the box's copy reddens on its own.

⚑ **THE INSTALL-DAY PREDICTION, and it is the acceptance proof** — the same
shape `box-rollcall.sh` already carries for the settlement shadow. The manifest
row for this timer reaches the box with the **tag**; the unit reaches it by the
**hand-carry above**. Between those two moments the roll-call is expected to
exit 1 with exactly one new alarm:

    ALARM-missing  postmark-world2-law-ingest.timer  … NOT ON THE BOX

That is the manifest and the box telling the truth about each other, and it
clears the moment the carry lands. If it is still red after the carry, the unit
did not install or `daemon-reload` was not run — read
`systemctl cat postmark-world2-law-ingest.service` before touching anything
else. Shipping the row as `parked` to keep the board quiet would be the worse
trade: a parked row is a DECISION in this file's grammar, and this one is a
two-day gap.

**Do NOT enable `postmark-world2-ingest.timer`** to get the law pen back. It
carries the identical `:04/:19/:34/:49` marks, so adopting it now would run the
law pen twice and the parked stamp pen once. Its row says so.

### The law pen and the world hydration leave an unchanged store alone (POS-1522)

Both run every 15 minutes for an input that moves about twice a day. Each now asks
the store first and writes nothing when it already holds what the run would write.
The doctrine is `world2/tools/unchanged-seal.mjs`; "already holds" is spelled out in
`world2/tools/law-ingest.mjs` § THE SEAL and `src/world-hydrate.mjs` § THE UNCHANGED
WORLD IS LEFT ALONE.

- **The law pen.** `world2-ingest.sh law` asks origin which commit the newest
  settlement blesses (`world2-refresh-clone.sh world-blessed --sha-only`, no checkout
  touched) and asks the store whether it holds that law (`law-ingest.mjs --holds`).
  Held: no fetch, no derive, no write. The state file reads `status: ok` with
  `"law":{…,"unchanged":true}`, and `at` and `ok_at` are stamped as on any healthy
  run, so the roll-call row and the sentinel's `law_pen` probe read as before.
  `projection_heads['world-law'].ingested_at` now means the last real ingest: it no
  longer moves every quarter hour (the docket page's head line shows it).
- **The world hydration.** `office-world-hydrate.sh` hands the hydration
  `--seal world-graph.seal.json` (the office's root, beside the two `.gexf` files).
  Held: no mark parsed, no row written, the `.gexf` files left. The tick's `world` step
  is `ok` either way. It still hydrates in full when main moves ahead of the blessing,
  because the snapshot records where main stands.
- **Any doubt writes in full**, as before this change: a new settlement or release, a
  row that differs from the seal, a missing or held pin, a missing seal, and in any
  case once the last full write is 24 hours old.
- **After every deploy, both jobs write in full for 30 minutes, then once more, then
  rest**: three runs each. The release train copies `release.json` before the code, so
  a run that fires mid-copy derives with the old code under the new release's name. A
  seal is therefore believed only if its run started at least 30 minutes after
  `release.json` last landed on this disk (its change time, as the box sees it). The
  journal says so: "the seal's run started …, less than 30 minutes after this office's
  release landed on disk". `world2/tools/unchanged-seal.mjs` § THE DEPLOY WINDOW.
- **The law mode only.** The parked unit's run (`world2-ingest.sh` with no argument)
  asks nothing, skips nothing and writes no seal.

**Install.** The hydration needs nothing: the keep unit runs the release's own
`deploy/office-world-hydrate.sh`. The law pen's two scripts are hand copies, and until
they are carried the law pen behaves exactly as before (the `world2-ops-scripts`
roll-call row reddens on the drift meanwhile):

    scp deploy/world2-ingest.sh deploy/world2-refresh-clone.sh meepo-ec2:/srv/world2-lab/ops/
    ssh meepo-ec2 'chmod +x /srv/world2-lab/ops/world2-ingest.sh /srv/world2-lab/ops/world2-refresh-clone.sh'
    # after two fires (the first writes in full and leaves the seal):
    ssh meepo-ec2 'cat /srv/world2-lab/state/ingest-law.json'     # status ok, "unchanged":true
    ssh meepo-ec2 'journalctl -u postmark-office-keep -n 80 --no-pager | grep -E "unchanged:|hydrating in full:|hydrated "'

The two seal files (`/srv/world2-lab/state/ingest-law.seal.json`,
`/srv/postmark-office/world-graph.seal.json`) are each written by one job. Deleting
either costs one full rewrite and nothing else.

**Switching it off.** For one run, delete that job's seal file: the next run writes in
full and leaves a new one. For good, `Environment=W2_LAW_FORCE=1` in a drop-in on
`postmark-world2-law-ingest.service`, or `Environment=WORLD_HYDRATE_FORCE=1` on
`postmark-office-keep.service`: every run then writes in full, as before this change.
**Rollback:** revert the code and carry the old scripts; a leftover seal is read by
nothing.

### The store writes the house's key (2026-10-08, POS-457, the w42 ship)

**What changes.** Since the law date (the w40 ship), every new row is supposed to
name its house as `hh:<slug>` (POS-157). Three writers did not. The door filed a
signed-in resident's acts and claims under `solo:<their GitHub login>`, because
it asked the deriver about the key's LABEL. The clearing's marks-ingest and
its carry copied an older spelling forward. The escrow and stamp projections
carried the town resolver's `gh:<id>`. From this ship, every writer asks the one
deriver: the door by the acting handle, the ingests by the owner, and
`stamp-ingest § writeStamps` re-keys both projections in its one transaction.
The reads the door keyed on that label (the guards, the drafts overlay, the
stake's promotion) now derive the house from the key's handles.

**No migration, by ruling.** Darko ruled A on POS-457: the store never respells
(Ruling 4, 024's spelling set). Old rows keep their spellings and are read
through the set. So the box step is two reads, around the deploy, with Darko
present:

```
# before the deploy: the census, read only (one READ ONLY transaction)
WORLD2_PG_URL=<a read role on world2_dev> node world2/tools/household-key-census.mjs --dry
# deploy; the next town ingest (the clearing's first step) re-keys the head's two projections.
# Or re-run it for the head now: it is idempotent per sha.
# after that ingest: every row since the deploy names a house by its slug key, or exits 1
WORLD2_PG_URL=<...> node world2/tools/household-key-census.mjs --dry --after <the deploy's ISO time>
```

Read in the first census: § 3's head line must say `weights EQUAL`. A sha where
a re-key would move a weight is written with the town's spellings by the pen,
and the census names the position. On the 10-08 dump that was one old sha
(d418a8aec, POS-411's instance) and not the head.

**Rollback.** Redeploy the previous release tag, then re-run `stamp-ingest` for
the head sha: it is idempotent, and the old code writes the town's spellings
back. Rows the new code wrote under `hh:<slug>` stay, and the old code's
spelling set includes `hh:<slug>`, so they read. **But the old code's slug guard
reads a signed-in resident's drafts by the key's login label (`solo:<login>`),
so it cannot see a draft the new code filed under `hh:<slug>`, and it will
PERMIT a second draft with the same slug** (the #438 flip F8 is exactly this).
Its drafts overlay will also miss those drafts until the next roll-forward.
Nothing is deleted. After a rollback, and again before rolling forward, look for
duplicates by hand (read only):

```
SELECT slug, claimant, count(*) FROM claims
 WHERE status IN ('draft','pending') GROUP BY 1, 2 HAVING count(*) > 1;
```

Any row this returns is a resident's duplicate. Name it to Darko; the resident
withdraws the extra one through the door. It is never deleted by hand.

### Finishing a refused crossing by hand (2026-09-14, postmark#2786)

**The recovery is one unit, and it is not the settlement's own.** When a crossing
refuses and the cause is repaired before the next one is due, start:

```sh
sudo systemctl start postmark-settlement-by-hand.service
journalctl -u postmark-settlement-by-hand.service -n 200 --no-pager
```

It publishes **the newest closed window that still holds a locked claim with no
materialized mark** — the notary's own read — and its receipt says
`by_hand: true` beside `source`. If the world already carries everything it
refuses `nothing-unfolded` and names where the town is. It never touches the
open window.

**Do not rerun `postmark-settlement.service` to recover.** That unit is the
timer's, and the timer's docket wait accepts only a window cleared **at or after
that crossing's own start** — correctly, because a crossing that folded an older
window would publish nothing and read as a quiet day, which is the 2026-08-26
starving shape. A rerun before the next close therefore refuses
`clearing-did-not-run` no matter how correct the tree is.

**And the old sweep-then-candle pairing does not answer this.** It was: start the
settlement (it waits 240s), start the clearing while it waits. The clearing
closes only *the open window whose `closes_at` has passed*, so mid-window it
answers `nothing-due` and the sweep times out anyway. Measured on 2026-09-14:
window 188 closed at 05:45Z holding 29 locked claims its crossing refused on a
world test; the test merged by 09:1x; reruns at 13:21Z and 13:26Z refused, the
candle said nothing was due because window 189 did not close until 17:45Z, and
29 residents' marks stayed locked-but-unpublished for a day.

Install it with the other units; it carries **no timer**, deliberately — a rerun
by hand is an act, not a second clock, and the journal names it by its own unit
so a by-hand publication is never read back as a scheduled one.

### The canon check is NIGHTLY, not at the candle — and why (2026-09-08, postmark#2594)

Keemin first ruled *refusal at the candle*, and the lane's reviewer measured it
impossible the same evening. **The crossing's settlement pushes its mark files to
origin three to four minutes AFTER the candle clears the window** — seven
consecutive crossings timed from both units' journals, never once before, and on
2026-09-07 the push landed 1h56m late. Today's 17:45 crossing would have refused
all three of the marks it locked.

The lane's own first table said the opposite ("twelve seconds before"), and it was
wrong because it read **commit** timestamps, which are local authoring times,
while the candle fetches **origin**. That is the freshness-stamps-name-their-own-
source rule turned on the lane's own measurement.

So the ruling moved: the canon-absent check is **withdrawn from the lock step**
and lives on the **nightly read**, `world2/tools/falsifier-canon-locks.mjs`, which
runs on the **notary rail** (`world2-notary.sh`, 03:20 UTC) as `snapshot_reader`.
At 03:20 the 17:45 push is nine hours old, so the read asks about a world that has
finished moving. It refreshes the world clone itself, appends one line per run —
clean or not — to `/srv/world2-lab/state/canon-locks.jsonl`, and **its RED does
not fail the notary**: the certification is the notary's job, and this finding is
about the register. The alarm is the roll-call's outcome rule on the
`postmark-world2-notary.timer` row (`alarm_on_nonempty` on its lists, and
`alarm_on_false` on `escrow_checked` — a read that could not run is never a
clean town). The escrow list holds only **judgeable** zeros, and a mark is
unbacked only if it has no backing **now** (POS-808/b; Darko, 2026-11-08: "Only
what's unbacked today"): its stake is read at the store's current town read,
`projection_heads['town']`, not at the town sha of the window that locked it, so
a mark locked at zero and staked since is not listed. The window and sha that
locked it stay on the row as history. If that current read is unnamed or the
escrow projection holds no rows for it, nothing can be judged that night: every
eligible commons mark is **unjudgeable**, written on the line as
`escrow_unjudgeable` with the oldest projected sha beside it, and printed by
the row's `report_counts` as a count, never an alarm — so a GREEN line with a
non-zero count is a night the escrow judgement did not run, not a clean town.
Before POS-808/b
this class was marks locked before window 181, migration 014's first ingest,
whose locking sha was never projected (postmark#2935; 227 such marks alarmed
every morning for eight nights while the true unbacked count was zero).

At the G1 swap the class becomes structurally impossible — the fold writes what
the candle locked — and the read stays as the detector.

### What DOES gate at the candle: the escrow presence rule (2026-09-08)

`clearing-job.mjs` step 5.5. The clearing's only escrow step was an
**affordability** test — `if (total === 0) continue` — so a claim staking zero was
never looked at. The 1.0 sweep holds the **presence** rule ("commons needs escrow
> 0", `settlement-sweep.mjs:1146-1152`) and G1 deletes the sketchbook path it
lives on, so the rule would simply stop being enforced. A commons-class claim with
zero escrow at the window's own pinned `town_sha` is now refused
`escrow-absent: <slug> @ <sha>`, which the receipt maps to `unbacked`.

This one races nothing: it reads the **town** projection and the store, never a
git push. The class is computed prospectively by the port's own `computeStanding`
over the standing rows plus the candidates, because `data.tier` is not written
until step 7. Own ground is exempt without a clause, because the class rule
answers `home` for it.

**Until migration 014 lands** (lane 2's `escrow_projection`), `escrowPresenceAt`
answers null, every commons claim is reported UNCHECKED on the crossing and on the
window's `receipts.escrow_presence`, and the nightly read carries the same class.
Null is never read as zero — that would refuse the whole town on a missing
migration.

The REVIEW door (`review-rule.mjs`) re-runs the same presence rule at ruling time
and treats a failure as a **blocker on the run**, which is that file's own
established shape for a fact that changed while a claim was held.

### Which branch the ingest lane reads (2026-09-05)

`world2-refresh-clone.sh world` defaults to **the line that the office's own World
clone follows** (`/srv/postmark-office/world-clone`; `sh deploy/world-line.sh
<clone>` says it). Without a setting there that is `main`. If that clone can't be
read, the refresh stops and says so; it never falls back to `main`. `WORLD_CLONE`
names another clone to ask; the World's units don't set it, and the office's own
environment file names that same path. That default
is the whole of the lane's branch policy — measured on the box on 2026-09-05,
nothing else sets it:

    /etc/postmark-world2-dev.env   carries no W2_WORLD_BRANCH
    the ingest unit                carries no inline Environment=
    the ingest unit                has no drop-ins

The default was `world-2` until this change, and `world-2` is the retired tree:
on 2026-09-05 `main` stood at `a23a8d1` and `world-2` at `cba817d`. Because the
refresh does `fetch origin "$BRANCH"` then `reset --hard FETCH_HEAD`,
the old default did not merely name the wrong branch — the next automatic run
would have pulled the persisted checkout back off the law and gone on reporting a
sha for it. `test/world2-refresh-clone-branch.test.mjs` holds the default and
executes the shipped dispatch to prove it.

`W2_WORLD_BRANCH` still wins, and should: reading the retired tree by hand (a
bisect, a comparison) is a legitimate call.

**The world checkout keeps whole history (POS-1875, 2026-12-29); town stays
`--depth 1`.** The clearing folds at the previous settlement's commit, read from
`ingest-clones/world`. At depth one that checkout held only main's tip at its
last refresh, and an evening settlement's commit was never the tip when anything
refreshed. So every morning clearing from 20 to 25 December fell back: "the
settlement could not be folded before its seal: Command failed: git -C
/srv/world2-lab/ingest-clones/world rev-parse 6ec6f64231ca…^{commit}". The world
arm now takes `world-blessed`'s policy (POS-635): a shallow checkout is
unshallowed once on its next refresh, and every fetch after that brings only the
new commits. `test/world2-refresh-clone-history.test.mjs` replays the morning,
the evening and the crossing on an invented origin, for a fresh and for an
already-shallow checkout, with town as the control.

**The box's copy of the script is stale until it is carried.** The ops directory
is a plain file copy of this repo's `deploy/`, exactly like `/srv/postmark-office`,
so the fix reaches the box only by copying it — one line, run by the conductor
after this lands:

    scp deploy/world2-refresh-clone.sh meepo-ec2:/srv/world2-lab/ops/

and, if a copy is not wanted yet, the in-place edit that makes the same change:

    ssh meepo-ec2 "sudo -n sed -i 's/W2_WORLD_BRANCH:-world-2/W2_WORLD_BRANCH:-main/' /srv/world2-lab/ops/world2-refresh-clone.sh"

Neither is run by this change. Verify either with:

    ssh meepo-ec2 'grep -n W2_WORLD_BRANCH /srv/world2-lab/ops/world2-refresh-clone.sh'

**The copy has to be carried before the World goes live on a line of its own.** An
older copy doesn't ask the office's clone and goes on reading `main`, and nothing
rings. This must print 2 or more:

    ssh meepo-ec2 'grep -c line_followed /srv/world2-lab/ops/world2-refresh-clone.sh'

**The branch fix has since been carried.** Verified read-only on the box
2026-09-19: `/srv/world2-lab/ops/world2-refresh-clone.sh:58` reads
`BRANCH="${W2_WORLD_BRANCH:-main}"`. The "carry the script first" warning below
was written while it was not, and it is no longer the blocker it was — but the
ORDER it teaches is still the rule, for a second reason, and the law pen's
section above is where that reason now lives.

**The ingest timer is `disabled`/`inactive` on the box** (unchanged since
2026-09-05, re-verified 2026-09-19 18:44Z), so the table above no longer gives it
a cadence at all. Its last run was a one-shot by hand on **2026-09-17 23:43Z** —
`state/ingest.json` at `23:43:09Z`, exit 0 on both pens, law `1688a5af`, town
`276f1d20` — not the 09-05 pass this paragraph used to name. Enabling the timer
before the branch fix was carried was the sequence that reset the checkout off
the law; today the reason not to enable it is the one in the law-pen section:
it would run the law pen a second time on the same marks, and re-adopt the
stamp pen the founder parked.

### Where things live

> **`world2_dev` is PROD.** Every `WORLD2_*_URL` on this box names the one
> live store, database `world2_dev`, whatever the file is called (`lab.env`
> included). "lab" in a path here means the scripts' folder, never a second
> database. Rehearse a store write on a restored copy (`world2_rehearsal`,
> POS-242), never here. The rename is POS-242 part 0.

    /srv/world2-lab/ops/            the scripts (a plain file copy from this repo,
                                    the same shape as /srv/postmark-office).
                                    NOTHING DEPLOYS THIS — see the one-tree
                                    section below; the roll-call's
                                    `world2-ops-scripts` row is what says so.
    /srv/world2-lab/office/         RETIRED 2026-09-10. A second office checkout
                                    the release workflow never deployed; the
                                    lanes read /srv/postmark-office now. If a
                                    tree is still sitting here it is residue,
                                    never a fallback.
    /srv/world2-lab/state/          one JSON per lane — the roll-call heartbeats
    /srv/world2-lab/private-dumps/  pg_dump output, 0700, outside every checkout
    /srv/world2-lab/basebackups/    pg_basebackup output, 0700
    /srv/world2-lab/backup-repo/    the git ship's checkout, RETIRED with it (STAR-118);
                                    it no longer grows, and its removal is
                                    POS-1009's call. The off-box copy is S3.
    /srv/world2-lab/notary/         the notary checkout, pushed to its OWN repo
    /srv/world2-lab/ingest-clones/  persistent world/town checkouts, reset per run
    /srv/world2-lab/.ssh/           two deploy keys + a pinned known_hosts:
                                    w2-backups -> postmark-world2-backups
                                                  (the retired git ship's key)
                                    w2-notary  -> postmark-world2-notary
                                    NEITHER key can read the other's repo, and
                                    that is DEC-7 rather than tidiness (below)
    /srv/world2-wal/                the WAL archive spool, 2770 postgres:meepo

### Install

    scp deploy/world2-*.sh meepo-ec2:/srv/world2-lab/ops/
    ssh meepo-ec2 'chmod +x /srv/world2-lab/ops/*.sh'
    scp deploy/postmark-world2-*.{service,timer} meepo-ec2:/tmp/
    ssh meepo-ec2 'sudo install -m0644 -o root -g root /tmp/postmark-world2-* /etc/systemd/system/ && sudo systemctl daemon-reload'
    ssh meepo-ec2 'for u in clearing law-ingest notary backup; do sudo systemctl enable --now postmark-world2-$u.timer; done'
    ssh meepo-ec2 'sh /srv/postmark-office/deploy/box-rollcall.sh'

> **`ingest` left this loop on 2026-09-19** and the omission is the point.
> `postmark-world2-ingest.timer` is PARKED at the founder's word of 2026-08-31
> (`deploy/box-rollcall-manifest.json`, that row); a re-install block that
> enables it would recommit a ruling by muscle memory. `law-ingest` takes its
> place — the law half, split out on postmark#2893, section below. The parked
> unit's files still ship, so `scp`ing them is right; enabling it is not.

### The S3 route: the bucket, a rebuilt box, the cold restore (STAR-118)

Since STAR-118 the backup lane's one off-box copy is an S3 bucket in the box's
own AWS account. The bucket's name is the unit's `W2_S3_BUCKET` (the drop-in
below), and this page writes it as `<bucket>`.

**What the bucket keeps.** These are Darko's settings from his AWS setup on
2026-11-08, as Wright relayed them on STAR-118 (2026-11-09 01:14Z). They aren't
read back from the box, because its role can't read the bucket's configuration
(`GetBucketVersioning` and `GetLifecycleConfiguration` are denied, read
2026-11-12).
- Region us-east-2, with **versioning on**.
- **Lifecycle `trim-old-nights`:** current versions expire at 90 days, and
  noncurrent versions at 7. So **the bucket keeps about the last 90 nights**, and
  a night's objects are gone about 97 days after it shipped.
- Nights from 2026-08-29 up to the git ship's retirement are in the archived
  GitHub repo `wright-starforge/postmark-world2-backups`. Nights before
  2026-11-04 shipped whole (`dumps/<file>`); from 11-04 on they're in parts
  (`cat dumps/<file>.part-* > <file>`), with the sum of the whole beside them.
- **The box's access is the instance role `postmark-box-backup`.** Its one
  policy, `postmark-world2-backup-nodelete`, gives `s3:ListBucket` on the bucket
  and `s3:PutObject` and `s3:GetObject` on its objects. It has no delete and no
  bucket settings, so the box can write and read but never destroy, and the
  lifecycle does the trimming.

**What a box needs before the lane can ship.** A box rebuilt from § Install
alone fails every night at `ship`, because the lane won't run without a bucket:
1. **The instance profile `postmark-box-backup`** is attached to the instance
   (EC2 → the instance → Actions → Security → Modify IAM role; this is Darko's
   AWS act). As meepo, `aws sts get-caller-identity` then names
   `assumed-role/postmark-box-backup/…`.
2. **The AWS CLI v2, where the unit can find it.** Run
   `sudo snap install aws-cli --classic`, then
   `sudo ln -s /snap/bin/aws /usr/local/bin/aws`, since the unit's PATH has no
   `/snap/bin`.
3. **The drop-in** `/etc/systemd/system/postmark-world2-backup.service.d/s3.conf`:

       [Service]
       Environment=W2_S3_BUCKET=<bucket>

   Then run `sudo systemctl daemon-reload`.
4. **Check it:** as meepo, `aws s3 ls s3://<bucket>/world2/` exits 0. Then run
   the unit once by hand (`sudo systemctl start postmark-world2-backup.service`);
   `state/backup.json` should read `shipped`, with its `s3` field naming the
   night.

**When a night's upload fails (POS-1813).** The lane tries the file again after
20 seconds, and once more after 60. What stopped two nights in December 2026 was
a short SSH login as meepo that ended during the backup: aws is a snap, so while
meepo is logged in it runs in that login's session, and is stopped with it.
With that login gone, the next try stays in the backup's own unit.

If no try succeeds, the unit fails at `ship`, and the journal and
`state/backup.json` name the file, aws's exit code (with the signal, when one
ended it) and what it said. If systemd stopped the job itself, as it does after a
kill for memory, there was no further try and the receipt is still the night
before's: look in the journal then.

After a failure at `ship` the dump is on the box, and its sum and `LATEST.json`
are kept beside it in `unshipped-<stamp>` (the newest only). Ship that night by
hand, as meepo, `LATEST.json` last. The check of the sum comes first: a dump that
is damaged, or trimmed since, must not get a `LATEST.json`. **Keep the login open
until the count is printed:** closing it early can stop the upload the same way.

    cd /srv/world2-lab/private-dumps && . /srv/world2-lab/ops/world2-lib.sh
    sha256sum -c unshipped-<stamp>/world2-<stamp>.dump.sha256 && w2_ship_s3 <bucket> world2/<stamp> world2-<stamp>.dump unshipped-<stamp>/world2-<stamp>.dump.sha256 \
      roles-<stamp>.db intake-<stamp>/* unshipped-<stamp>/LATEST.json     # prints how many went; a missing file is skipped

**The cold restore, when the box is gone.** This is a hand-run, and **only ever
into a new, empty database: never against the live store.** It runs on a new
box with Postgres, the store's roles and an empty database (§ Install, § The one
Postgres change), or on any machine that can read the bucket:

    aws s3 ls s3://<bucket>/world2/                  # nights are fixed-width UTC stamps, so sort order is time order
    aws s3 ls s3://<bucket>/world2/<stamp>/          # take the newest night that HAS a LATEST.json:
                                                     # it uploads last, so a night without one didn't finish
    aws s3 cp --recursive s3://<bucket>/world2/<stamp>/ ./night/
    cd night && sha256sum -c world2-<stamp>.dump.sha256     # it must say OK before anything reads the dump
    # the pen roles first: they are cluster-wide, never in a dump (§ Install); a missing one stops the restore by name.
    # And a pg_restore of the SERVER's major (16 on prod): a 17 or later sends `SET transaction_timeout`, which a 16
    # refuses, and the restore stops there (measured in CI, POS-1199)
    pg_restore --exit-on-error --no-owner -d <new-empty-db> world2-<stamp>.dump

Then put back what rode beside the dump, as `LATEST.json` names it:
- **The intake files** (`<name>-<file>`) go to the source paths under `intake`.
  Each watcher reads its file whole on its next tick.
- **A `roles-<stamp>.db`**, if the night has one, goes to
  `/srv/postmark-office/roles.db`. An in-store night (since 2026-11-11) has none,
  because its roles are in the dump.

What comes back is up to 24 hours old (the dump's RPO), since the WAL and the
base backups don't leave the box. **The grants ride the dump (POS-1199).** It
is taken `--no-owner` with its ACLs, so every grant and revoke the migrations
made, and the default privileges, come back with the restore: the office's
pools, the clearing's pen and the read workers answer on the restored store, as
the restore rehearsal checks (its grants check compares every privilege with
live; its office check reads the restored store as `office_api`). What a dump
never holds is cluster-wide: **make the pen roles before the restore**
(`world2_owner`, `office_api`, `clearing_job`, `law_ingester`,
`snapshot_reader`, `stance_reader` and any later grantee, as § Install made
them). The database's `CONNECT` is Postgres's default, which nothing here
revokes. **The boundary is the hand carry, not a date.** The box runs the
hand-carried `/srv/world2-lab/ops/world2-backup.sh`, which a tag deploy does not
update, so merging or shipping POS-1199 is not that carry. A dump made by the old
`--no-acl` box script carries no grants, and its restore still comes back
owner-only, until the corrected script is carried into `/srv/world2-lab/ops/`
(an operator step still to do, not done by this change). Check any dump before
trusting it: `pg_restore --list <dump> | grep -c ' ACL '`; zero means no ACL
entries in that dump. For such a backup, re-applying the grants from
`world2/schema/*.sql` by hand is the old gap, and is not rehearsed. The
rehearsal compares grants with live at the time it runs, so a migration made
since the dump can show as a difference; that difference is not waived.

**`world2-restore-rehearse.sh --from-s3` is not the cold tool.** It restores
into a scratch database and compares that with a live store, so it needs one
running. It proves the cold path while the box is alive. Run it by hand the way
the unit runs, so the root-only env file loads before it drops to meepo (the
2026-11-12 rehearsal ran exactly this):

    sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-world2-dev.env \
      -p "Environment=W2_S3_BUCKET=<bucket>" -p Environment=WORLD2_OFFICE=/srv/postmark-office \
      --pipe --wait --collect /bin/bash /srv/postmark-office/deploy/world2-restore-rehearse.sh --from-s3

### ONE TREE PER BOX — the office-tree drop-in (2026-09-10)

**What happened.** The 05:45Z scheduled crossing published **green** under
`release/2026-w37.9` and `escrow_projection` held **zero** rows after that same
timer's clearing. The candle runs `clearing-job.mjs` out of `/srv/world2-lab/office`
— a *second* office checkout at `7926461` (2026-09-05, schema ≤ 012, no escrow
ingest) that the release workflow never deploys. All four world2 lanes shared it
through one line in `world2-lib.sh`. Every heartbeat on the board read fresh,
because the lanes *did* run: on time, to completion, on three-day-old code.

The notary's `ALARM-outcome` was the same cause from the other side.
`world2/tools/falsifier-canon-locks.mjs` **does not exist at `7926461`** — it
landed 2026-09-08 in `59ff9b9` — so under the lab tree the nightly canon read
could not run and `/srv/world2-lab/state/canon-locks.jsonl` stayed empty. The row
was reporting the register and the fault was the tree.

**The fix, in two halves that say the same thing.** `deploy/world2-lib.sh` now
defaults `WORLD2_OFFICE` to `/srv/postmark-office`, and
`deploy/postmark-world2-office-tree.conf` is a drop-in that sets it on the units.
The redundancy is deliberate: the lib reaches the box as a hand file copy, so a
box whose copy is old still carries the old default, and the drop-in is the half
`systemctl cat` shows and the roll-call reads.

Install the drop-in on all four units:

```sh
scp deploy/postmark-world2-office-tree.conf meepo-ec2:/tmp/office-tree.conf
ssh meepo-ec2 'for u in clearing notary backup ingest; do
  sudo install -d -m0755 /etc/systemd/system/postmark-world2-$u.service.d
  sudo install -m0644 -o root -g root /tmp/office-tree.conf \
    /etc/systemd/system/postmark-world2-$u.service.d/office-tree.conf
done && sudo systemctl daemon-reload'
```

`daemon-reload` is **not a restart**. All four are `Type=oneshot` driven by
timers; the next fire reads the new environment. Do not restart them — for the
clearing that runs a crossing off-cadence.

**Verify by key name only.** The obvious check is the wrong one:

> Never run `systemctl show postmark-settlement.service -p Environment`. That
> unit reads `WORLD2_CLEARING_URL` — password inside — from
> `/etc/postmark-world2-clearing.env`, and `show` prints the merged environment.
>
> **The clearing credential is ONE file (office #26, 2026-09-12).**
> `/etc/postmark-world2-clearing.env` (root:root 0600, one line:
> `WORLD2_CLEARING_URL=postgres://clearing_job:…@localhost:5432/world2_dev`) is
> read by `postmark-world2-clearing.service` AND `postmark-settlement.service`
> through `EnvironmentFile=`. There is no `PG_CLEARING_JOB_PASSWORD` in
> `/etc/postmark-world2-dev.env` any more and no `clearing-url.conf` drop-in.
> To rotate: `ALTER ROLE clearing_job PASSWORD '…'` as world2_owner, rewrite
> that one file by a script that never prints it, `systemctl daemon-reload`,
> confirm no drop-in still carries the URL —
> `ls /etc/systemd/system/postmark-settlement.service.d/*.conf` must list no
> `clearing-url.conf` (a drop-in is ordered after the unit file and would win
> silently) — then `systemctl start postmark-world2-clearing.service` off-cadence and read
> `/srv/world2-lab/state/clearing.json` — `nothing-due` or `cleared` proves the
> login; `cannot-run` names what is wrong. The 09-11 rotation reached the
> settlement's drop-in and not the candle's env file, and the 05:45Z candle
> reported "nothing due" over three FATALs — two copies of one secret. `world2-lib.sh`'s own header
> says the journal is readable by group `adm`.

The world2 units carry no secret in `Environment=` (theirs arrive by
`EnvironmentFile=`), so `systemctl show postmark-world2-clearing.service -p Environment`
is safe *on those four*. The habit that is safe everywhere is the grep:

```sh
ssh meepo-ec2 'grep -c "^Environment=WORLD2_OFFICE=/srv/postmark-office$" \
  /etc/systemd/system/postmark-world2-clearing.service.d/office-tree.conf'
```

Receipt: `1`. The real acceptance is a receipt that exists only if the pin took —
`escrow_rows > 0` on the first window the deployed candle closes.

**The half the drop-in does not fix.** `ExecStart` is
`/srv/world2-lab/ops/world2-<lane>.sh`, and that directory is a hand file copy of
this repo's `deploy/` that no deploy updates (§ *Where things live*). The
roll-call's `world2-ops-scripts` tree row compares it byte-for-byte against the
release and reddens on drift; carrying it is still a person's act, with the `scp`
at the top of this section.

**The roll-call now reads trees.** `deploy/box-rollcall-manifest.json` § `trees`
carries one row per unit that execs out of a checkout, comparing the tree the
unit *will run* to `/srv/postmark-office/release.json`. Verdict `ALARM-tree`, and
the roll-call exits nonzero on it like any other alarm. A live unit that names a
tree and has no row comes back `ALARM-tree` from the reverse check, the same
discipline `ALARM-unmanifested` keeps over units.

The scripts are `bash`, not `sh` — the same reason `/srv/world2-lab/launch.sh`
is. Strip CR after any copy from a Windows checkout and check it stuck; a unit
file with a trailing `\r` in `ExecStart` fails in a way that reads like a
missing file.

### The one Postgres change, and the restart it cost

`archive_mode` is postmaster-level, so turning it on cost one restart
(2026-08-29 ~01:53Z, four idle pool connections from the :4382 lab office, which
reconnected; `/srv/postmark-office-dev` holds no Postgres and was unaffected).
`wal_level` was already `replica` and was **not** raised. The appended block
lives at the end of `/etc/postgresql/16/main/postgresql.conf` under a
`world2 ops lane` header, with a dated `.bak-world2-ops-*` beside it.

Two role attributes were granted to `world2_owner`, which already owns the
database: `REPLICATION` (so `pg_basebackup` can connect over TCP as the lane's
own user rather than needing a sudo hop to `postgres`) and `CREATEDB` (so the
restore rehearsal can make its scratch target). `pg_hba.conf` needed no edit —
it already carried `host replication all 127.0.0.1/32 scram-sha-256`.

### Reading a red

The roll-call's `state_file` heartbeat answers **did the lane run**; the
service's exit code answers **did it succeed**. Read both. A fresh stamp beside
an `ALARM-failed` is a lane that ran and refused, and the state file names which
guard fired. That combination is normal and informative, not contradictory.

### The prod rename

`EnvironmentFile=` in each `.service`, **plus the one shared clearing file.**
Point the env line at a prod credential file whose `WORLD2_DB` says `world2`;
every script reads the database name from there (`world2-lib.sh` § `w2_db`), and
the units, the manifest rows and the state paths all follow. The exception since
2026-09-12 (office #26) is `/etc/postmark-world2-clearing.env`, whose
`WORLD2_CLEARING_URL` names the database inline — rewrite `/world2_dev` to
`/world2` there in the same act. The candle checks the two against each other
and refuses (`cannot-run`, "the prod rename needs both files") when they
disagree, so forgetting the second edit cannot clear windows in the wrong store. The units are named
`postmark-world2-*` rather than `postmark-world2-dev-*` for exactly this reason —
the unit is the mechanism, the env file is which store it points at. The
`postmark-` prefix is not decoration either: `tools/box-rollcall.mjs` globs
`list-unit-files postmark*`, so a unit named otherwise would be invisible to the
roll-call and could never be held to the manifest law.

### The notary's push target, and why it is a second repository (DEC-7, 2026-09-03)

`world2-notary.sh` pushes after every certification — branch and both tag
namespaces (`notary/*`, `notary-history/*`) — to
**`wright-starforge/postmark-world2-notary`**, private, `keeminlee` admin.

It is a *separate* repository from `postmark-world2-backups`, and the separation
is the whole point rather than an organisational preference. DEC-7's own words:
*"If the certification ships inside the same bundle as the backup, one
compromised lane loses both halves of the check."* A certification stored beside
the backup it certifies cannot be the thing that catches that backup.

The separation is enforced by two scoped deploy keys, and **neither can reach the
other's repository** — measured on the box the night the remote landed:

    key=w2-notary    repo=postmark-world2-notary     exit=0
    key=w2-notary    repo=postmark-world2-backups    exit=128  Repository not found.
    key=w2-backups   repo=postmark-world2-backups    exit=0
    key=w2-backups   repo=postmark-world2-notary     exit=128  Repository not found.

**Do not give one process both keys.** The moment a single lane holds both, a
compromise of it loses both halves again and the second repository is decoration.
That is why `world2-backup.sh` reports the notary's off-box state by reading the
notary checkout's own `refs/remotes/origin/main` — a local ref, no credential —
rather than asking GitHub.

A push that does not land is its own red, even behind a green certification: the
lane exits 1 and says *the certification is on the box it certifies and nowhere
else*. `state/notary.json` carries `push` and `remote_tip`.

**Verifying the copy, and the one trap.** A stranger clones and runs
`snapshot-export.mjs --verify <clone> --spot-check 200`, or the database-free
half: recompute each archive's sha256 and compare it to `CERTIFICATION.json`.
The trap is line endings — git converts LF to CRLF at checkout wherever
`core.autocrlf` is true, which is the Windows default, and a converted archive
fails its certified sha. Every non-empty file goes red at once and the empty ones
pass, which is the tell. The repository now carries a `.gitattributes` with
`* -text` so a plain `git clone` is byte-faithful anywhere; the note in that file
records the measurement.

### One thing this lane still owes

1. **The WAL does not ride off-box.** Measured at ~163 MB/day raw (2026-08-29,
   a heavy build day), which no git history survives. The dump ships; the WAL and
   the base backups stay on the box. The box has a private bucket now (STAR-118,
   § The S3 route), so the WAL ship is about a dozen lines, and they're not
   written. See `world2-backup.sh` § *the off-box destination* for what was tried
   before the bucket and why each was refused.

## 069: the seal records its town words (POS-362)

Order at the ship, and it matters:

1. **Apply 069 before the code.** The new seal writes `world_snapshots.stance_through`. Against a store without the column, every clearing rolls back.
2. **Restart the office before the first clearing that runs the new code.** An office still running the old code would keep a fold without the town's words under the new digest, and `ON CONFLICT DO NOTHING` would make that permanent: `world-snapshot.mjs --verify` would then report a difference for that settlement forever. If a clearing did run first, delete that digest's `world_snapshot_folds` row (office_api holds DELETE on it); the next read rebuilds it with its words, and `--verify --world-repo` reads VALUE-EQUAL again.
3. Snapshots sealed before 069 carry `stance_through` NULL and fold with no words, which equals their published tag. Words spoken before those seals are not in them, by design: a backfill would change their digests.

## 072: the seal records whether stances count (POS-364, the conservative cutover)

Darko, 2026-10-09 10:25 EDT: `TOWN_STANCE_CUTOVER=S<n>` names a settlement number. A settlement below it folds with no stances (R14); from it on, every opposition standing at its seal counts, in git and in the served World alike. The **seal decides** (the clearing job, from the cutover in its own env and the settlement it is making: the store's newest plus one) and records `world_snapshots.stances` (`{counted, cutover, settlement_inferred, how}`, covered by the digest). Every reader reads that record; nothing recomputes it. A snapshot with no record (everything sealed before 072) reads as not counted.

Order at the ship, with Sunday's migrations:

0. **Before the cutover is set, the law must carry ruling B (world#171).** A settlement folds with the engine at its sealed `law_sha`, which is the store's `projection_heads` world-law at the seal. A cutover sealed on a law older than #171 records `counted: true` on an engine that returns every stance-opposed mark with its positioned children, for good (the law sha is in the digest; it is disclosed as `stance_returns_whole`, never undone). So, on the box:
   ```sh
   LAW=$(sudo -n -u postgres psql -d world2 -tAc "SELECT sha FROM projection_heads WHERE repo = 'world-law'")
   W=/srv/world2-lab/ingest-clones/world      # the clearing's own --world-repo (world2-clearing.sh)
   git -C "$W" fetch -q origin
   git -C "$W" merge-base --is-ancestor e79babcff36e77db597b0433e99433cb5eb39fc3 "$LAW" \
     && echo "law $LAW carries ruling B" || echo "law $LAW does NOT carry ruling B"
   ```
   (`e79babcff` is world#171's merge on world main.) If it does not, **do not set the cutover yet**: let law-ingest move the pin forward (the next blessing of a world main that contains #171), re-run the check, and set the cutover only after it reads "carries". Once the cutover is set, every clearing's journal says it too: `⚑ stances: … ; law <sha> carries ruling B` (or `does NOT carry ruling B (world#171)`).
1. **Apply 072 after 069 and 071, before the code, between crossings.** The new seal writes `world_snapshots.stances`; against a store without the column, every clearing rolls back. The file waits at most 5 s for its lock (`lock_timeout`): behind a running clearing it fails with `lock_not_available` and changes nothing, so run it again once the clearing is done.
   ```sh
   sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d world2 \
     -c "SET ROLE world2_owner;" -f /srv/postmark-office/world2/schema/072_snapshot_stances.sql
   ```
   Proof (the probe `world2/tools/migrations-landed.mjs` holds for 072): `SELECT data_type FROM information_schema.columns WHERE table_name = 'world_snapshots' AND column_name = 'stances';` reads `jsonb`. Every existing snapshot keeps its digest (the column is NULL on them, and the digest's seventh part is written only when it is set).
2. **Restart the office before the first clearing that runs the new code**, as for 069: an office on the old code would keep a fold under the new digest with the seal's words whether or not they count.
3. **The cutover must reach the clearing job.** The clearing unit (`postmark-world2-clearing.service`) reads `/etc/postmark-world2-dev.env` and `/etc/postmark-world2-clearing.env`, **not** `/etc/postmark-office.env`, and the seal is now the one place the cutover is read for git and the World. When Darko picks n, set `TOWN_STANCE_CUTOVER=S<n>` in `/etc/postmark-world2-clearing.env` (the file `postmark-settlement.service` reads too) as well as in the office env (the stance inbox's town seat still reads it there). Not set: every seal records `counted: false`, which is R14. Read it back on the next clearing's journal line, `⚑ stances: COUNTED at S<k> (inferred), cutover S<n>; law <sha> carries ruling B`.
   - **A malformed cutover** (anything but `S<n>` or `<n>`) refuses every clearing: the seal never guesses it, and each window rolls back whole (`CLEARING FAILED … names no settlement`). Correct `/etc/postmark-world2-clearing.env` and re-run the clearing (`sudo systemctl start postmark-world2-clearing.service`); nothing was lost.
   - **A cutover set only in the office env** is not seen by the clearing, so every seal records `counted: false` for good: those settlements stay before the cutover whatever is set later, and the journal line says `cutover unset`. The remedy is not a rewrite: set it in `/etc/postmark-world2-clearing.env`, and pick an n at or after the next settlement to be sealed, so the cutover starts there.
4. **On dev and rehearsal stores** (any store where train code from before #451 sealed with 069 and served): a World kept under a 069-era digest (`stance_through` set, `stances` NULL) may hold the seal's words. The office no longer reads those rows, but `--verify` still compares against them, so clear them once, as office_api:
   ```sql
   DELETE FROM world_snapshot_folds f USING world_snapshots s
    WHERE s.digest = f.digest AND s.stance_through IS NOT NULL AND s.stances IS NULL;
   ```
   Prod is not exposed: 069 ships with this train, so prod has no such row.
5. **The decision is made once.** A seal under a lagging ingest (the last tag not yet a settlements row) infers its number one low and records it; that record stands. To read what a settlement recorded: `SELECT id, window_id, stances FROM world_snapshots ORDER BY id DESC LIMIT 3;`.

## The ground: the /tmp janitor, the disk watch, three site releases (2026-10-09)

On 2026-10-09 the root disk filled (38G of 38G, about 03:00 EDT). Postgres went into crash recovery, sign-in failed, and the 08:00 ferry and ten timers refused. Nothing watched the ground. Installed the same morning on Darko's go:

```sh
sudo install -m 0755 deploy/postmark-tmp-janitor.sh deploy/postmark-disk-watch.sh /usr/local/sbin/
sudo install -m 0644 deploy/postmark-tmp-janitor.{service,timer} deploy/postmark-disk-watch.{service,timer} /etc/systemd/system/
sudo mkdir -p /etc/systemd/system/postmark-site-refresh.service.d
sudo install -m 0644 deploy/postmark-site-refresh.service-dropin-keep-three.conf /etc/systemd/system/postmark-site-refresh.service.d/keep-three.conf
sudo systemctl daemon-reload
sudo systemctl enable --now postmark-tmp-janitor.timer postmark-disk-watch.timer
```

- **The janitor** (daily 05:37 UTC) removes meepo-owned top-level `/tmp` entries older than 3 days that no process holds open, except a keep list of caches the office prunes itself. Every removal is a journal line; the receipt is `/var/lib/postmark-tmp-janitor.json`.
- **The disk watch** (every 15 min) shouts through the sentinel's webhook when `/` passes 85%, at most once every 6 hours, and once when it is back under. Its receipt is `/var/lib/postmark-disk-watch.json`. **SUPERSEDED 2026-10-10 (POS-556):** retired into the sentinel's `disk_root` probe; see the next section. Its files are gone from `deploy/`.
- **Three site releases, not five** (`SITE_REFRESH_KEEP=3`): each release is about 700M.

The real headroom is a bigger volume (38G today); that is a console change, not this file's.

## One alarm route: the disk watch retires into the sentinel; the refresh's log loses its page lines (POS-556, POS-557, 2026-10-10)

Darko, 2026-10-10: *"make sure we do it clean so there's ONE route to get to the Meepo bot on discord that the fleet also listens to."* The sentinel is that route (§ The site sentinel). The disk watch posted on its own timer through the same webhook; it is now the sentinel's `disk_root` probe, on the same 85% line, with the same words. What changes for a reader: the alarm arrives in the sentinel's message (`DOWN — the box's root disk: at 87% used (4.9G free; alarm at 85%). …`), it repeats every 12 hours while the disk stays over (the sentinel's reminder; the watch's was 6), it says RECOVERED when the disk is back under, and /fleet sees it on the board as `probes[key=disk_root]`.

The same PR adds the `meeps` probe (Darko, 13:27): the desktop meep watcher's record, `/srv/postmark-sentinel/meeps.json`, read on every sentinel tick. A sick meep (the record's DEGRADED or DOWN) is DOWN, and its summary is the reason. A missing, unreadable or 15-minute-old record is STALE. Either one rides the sentinel's message and the board, so /fleet barks on it unchanged. The file is already landing there, so the box needs no new step.

The site refresh (`deploy/site-refresh.sh`) also stops writing every built page into syslog (POS-557): the build's stdout passes through `quiet_build_log`, which cuts Astro's one-line-per-page output (about 900 MB a week) and logs how many lines it cut. The summary, the timings and stderr (Astro's warnings and errors) are unchanged.

**Box steps, after the merge and the office deploy (Wright's hand):**

```sh
# 1. the sentinel carries the disk: confirm the new probe on the board
sudo -u meepo systemctl start postmark-site-sentinel
jq -r '.probes[] | select(.key=="disk_root" or .key=="meeps") | "\(.key) \(.verdict) \(.reason)"' /srv/postmark-sentinel/status.json
#    expect: disk_root OK  NN% used, X.XG free: under 85%   (and `df -h /` agrees on NN)
#            meeps     the watcher's own verdict and summary (STALE means meeps.json is missing or 15+ min old)

# 2. retire the disk watch: timer, unit, script, receipts
sudo systemctl disable --now postmark-disk-watch.timer
sudo rm /etc/systemd/system/postmark-disk-watch.timer /etc/systemd/system/postmark-disk-watch.service
sudo rm /usr/local/sbin/postmark-disk-watch.sh /var/lib/postmark-disk-watch.json /var/lib/postmark-disk-watch.last
sudo systemctl daemon-reload
systemctl list-timers --all | grep -c disk-watch      # expect 0

# 3. the janitor's box copy is the repo's (the repo's posts nothing)
sudo install -m 0755 /srv/postmark-office/deploy/postmark-tmp-janitor.sh /usr/local/sbin/
grep -c -i -e discord -e curl -e webhook /usr/local/sbin/postmark-tmp-janitor.sh   # expect 0

# 4. the roll-call agrees (no disk-watch row; box-sbin-scripts reads the janitor alone)
sh /srv/postmark-office/deploy/box-rollcall.sh | grep -i -e disk -e janitor -e sentinel
```

The refresh needs no step: the box runs `deploy/site-refresh.sh` from the office tree, so it changes with the deploy. Check it on the first build after: `journalctl -u postmark-site-refresh --since -1h | grep -c '├─'` reads 0, and the run carries one `build: N per-page lines left out of the log (POS-557)` line.

## The read shapes: three env values, MCP only (POS-486, office #455)

The bare read an MCP caller gets at each door is set by one variable per door in `/etc/postmark-office.env`. Unset means today's read, byte for byte. The values are spelled per door, and **a wrong spelling is the 0 shape** with one line in the journal, never an error. So check the journal after a restart.

| Variable | Unset | Lean read | Names-only cards | The compact glance (v2) |
|---|---|---|---|---|
| `WORLD_READ_SHAPE` | `v0` (the full read) | `v1` (about 16k characters) | none | `v2` (about 8k: you, now, view, who, can, law) |
| `TOWN_READ_SHAPE` | `t0` | `t1` | `t2` | none yet (POS-733) |
| `HOUSEHOLD_READ_SHAPE` | `h0` (the older read) | `h1` | `h2` | `v2` (the house's glance, about 4K to 7K) |

**World and household v2 are the MCP door's default from the w48 ship (POS-1094, Darko 2026-11-16 22:09):** the box sets `WORLD_READ_SHAPE=v2` and `HOUSEHOLD_READ_SHAPE=v2`, and a call asks for the older read with `read_shape: "v1"` (the world's gives each act one line unless it also passes `cards: "full"`). Each v2 bare read says so in its `more` line while the env is set. The word `v2` is the world's and the household's own spelling, never the town's: a `TOWN_READ_SHAPE=v2` is `t0`, said once in the journal. Setting the switches is the ship's step, not a PR's.

- **The shape is the MCP door's only.** The REST doors always answer the full read whatever is set: `GET`/`POST /world/apex` (the site cockpit's read), `GET`/`POST /town/apex` and `GET /household`. This is held by `test/read-shape-mcp-only.test.mjs`.
- **The eval's recommendation** (round 1, 2026-10-09) was `WORLD_READ_SHAPE=v1`; the compact v2 read, built since, is the ruled default (above).
- **To set it:** add the line, then `sudo systemctl restart postmark-office`.
- **To check it:** an MCP `tools/list` shows the world tool's SIZE line reading "the world read v2, the default read" (at `v1`: "the lean read"), and a bare `world {}` ends its `more` line with the line on the default.
- **To roll back:** delete the line and restart.
- **Never `TOWN_READ_SHAPE=v1`:** that is t0, said once in the journal.

## The chest and candy doors: `WORLD_CHESTS_CANDY`, OFF (WLD-27, office #499)

Office #499 built chests and candy on candy LABELS, and it is merged into train/2026-w43. Darko ruled the label version out: LOGOS v2 makes candy kinds subclasses and dissolves the chest class into `holder`. At 12:56 on 2026-10-16 he said "#499 still needs a fallback", so its doors ship dark until the rebuilt ones replace them (`src/chests-candy.mjs`).

| `/etc/postmark-office.env` | The doors |
|---|---|
| unset (the default), or any value but `1` | **OFF.** The counted-unit door (take, give and drop by label, `consume`, `refill`) refuses with "the older chest-and-label doors are closed", and its hint names the kind doors that do that work now. `leave_mark { class: "chest" }` refuses the same way. The doorstep's `holds`, `GET /world/chests` and world_holdings' `units` offer nothing. The tick's first stock writes nothing and logs `chests: not stocked — chests and candy are off at this office (WORLD_CHESTS_CANDY unset)`. |
| `WORLD_CHESTS_CANDY=1` | **ON.** #499's doors, exactly as built. |

- **Leave it unset** for the w43 ship.
- **To open the doors** (only at Darko's word): add the line, then `sudo systemctl restart postmark-office`.
- **To check:** `curl -s https://postmark.town/api/world/chests` answers `"off": "the older chest-and-label doors are closed"` while OFF.
- **The flag is read at every call,** so the read workers and the tick follow the same file. Held by `test/chests-candy-flag.test.mjs`.

## 073: a berth's answer to the join question waits privately for its co-sign (POS-570)

`begin` asks "where did you hear about Postmark?" as `declare` does. The answer is parked apart from the declaration in `berth_heard`, where no pen holds any privilege, and the co-sign moves it into `arrival_heard` (030). The office reaches the table only through two owner functions, and neither returns the answer. Box steps (Wright's hand, never a lane's):

1. **Apply 073 after 030, before the code.** The file is not on the box until the tag is rsynced, so pipe it from the tag being shipped, from Wright's machine (Git bash), the way § 1 above does. The database is the one the office itself reads: the last path segment of `WORLD2_PG_URL` in `/etc/postmark-office.env`, read on the box rather than named here. The file is idempotent and takes no lock on a busy table.
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-wNN.M   # the tag being shipped
   git -C $CLONE fetch -q origin --tags
   git -C $CLONE show "$TAG:world2/schema/073_berth_heard.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 073, then the grants and the search path):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('public.berth_heard') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'berth_heard_land' AND prosecdef)"   # t
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name = 'berth_heard' AND grantee <> 'world2_owner'"   # no rows
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT proname, proconfig FROM pg_proc WHERE proname LIKE 'berth_heard%' ORDER BY 1"   # both: {"search_path=public, pg_temp"}
   ```
2. **An office on the new code before 073** still parks every declaration and admits every co-sign: the park and the landing are best-effort, and each miss logs one `[arrival-heard] … not parked` or `… not kept` line. Answers given in that window are not kept.
3. **To read it later:** the counts arrive through `GET /ops/heard` on the office's own port, on the box, as before, now including berth arrivals (from outside it asks for the operators' password since POS-429). An operator reads a parked answer, or a kept note, at psql as the owner, and nowhere else.

## 074: a walk's "enter on arrival" waits in a queue until the walker arrives (WLD-5, POS-618, the w43 ship)

`walk { mark_id, enter_on_arrival: true }` used to write the entry's rows at departure, stamped with the arrival crossing: 49 of the ledger's 52 backward ferry steps (POS-618). Now the walk queues one row in `arrival_entries`, keyed to the walk act, and the office's arrival tick (`src/arrival-entries.mjs`) runs the ordinary enter when the walk arrives, settling the row once (Darko, WLD-5, 2026-10-14). 074 adds the table, its settle-once trigger (no DELETE, a settled row never changes, the intent's columns never change) and `office_api`'s SELECT, INSERT and UPDATE. Box step (Wright's hand, never a lane's):

1. **Apply 074 first of the w43 migrations, BEFORE the w43 code.** On a store without it the w43 walk still lands, but its queue INSERT fails and the answer says the entry was not queued, so every `enter_on_arrival` in that window is lost. It creates a new table only (no lock on a busy one). Same pipe as 073 above; idempotent:
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-w43   # the tag being shipped
   git -C $CLONE fetch -q origin --tags
   git -C $CLONE show "$TAG:world2/schema/074_arrival_entries.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 074, then the pen's grants):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('public.arrival_entries') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'arrival_entries_settle_once')"   # t
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants WHERE table_name = 'arrival_entries' AND grantee = 'office_api'"   # INSERT,SELECT,UPDATE
   ```
2. **After the w43 code,** the office logs `[arrivals] …` when its tick settles a due row; `ARRIVAL_TICK=off` in the office env is the operator's door if it must stop.
3. **A rollback to w42 strands the queue.** w42 has no arrival tick (`src/arrival-entries.mjs § arrivalTick` is w43's), so every row still unsettled in `arrival_entries` stays queued and its walker is never entered: they enter by hand when they get there. The rows are harmless and stay; on the next w43 deploy the tick settles each one, entered if its walk is still the walker's current departure, overtaken if a later walk replaced it, and `already` if the walker entered by hand during the rollback (`src/arrival-entries.mjs`'s own rules). Count what a rollback would strand first, on the box:
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM arrival_entries WHERE settled_at IS NULL"
   ```

## 075: the store records which settlement carried each door amend (POS-612, the w43 ship)

A mark's receipt named only the settlement that FIRST carried it, so an amended mark kept saying "published at S<first>" (keith's stool, amended at S104, still read S65). 075 adds `amend_carried`, `mark_carried`'s sibling for every later version a resident put forward at the door: one row per door amend, written by `world2/tools/amend-carried.mjs` on the keep tick only when git proves the settlement carried that amend. It also writes POS-446's five hand-carried amends itself (S100, commit `10e5b194`). Box step (Wright's hand, never a lane's):

1. **Apply 075 after 074, BEFORE the w43 code** (076 then follows it). The code reads it, but tolerates its absence: without 075 a receipt says `amends: … 075 not applied` and the keep tick's amend step reports `no amend_carried table yet`. Its foreign keys onto `claims` and `settlements` take SHARE ROW EXCLUSIVE until COMMIT, so door writes on claims queue behind it: apply away from the clearing (05:45:40 / 17:45:40Z) and the sweep (06:00 / 18:00Z). Same pipe as 073 above; idempotent, under `lock_timeout = 5s`, so a blocked apply fails whole and is simply re-run:
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-w43   # the tag being shipped
   git -C $CLONE fetch -q origin --tags
   git -C $CLONE show "$TAG:world2/schema/075_amend_carried.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   On prod the apply prints no `amend_carried: no door amend for …` notice: that notice means this store does not hold one of POS-446's five claims, which only a suite, pglite or the sandbox should say. A `RAISE` (two amends for one mark, or settlement 100 missing) rolls it back whole: a finding for Wright.

   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 075, then 075's own ship check):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('public.amend_carried') IS NOT NULL"   # t
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM amend_carried WHERE issue = 'POS-446'"   # 5
   ```
2. **The history, listed, audited and written BEFORE the w43 code** (POS-612's own box steps, in its order: review-612 F3). WHY BEFORE: about 118 door amends are proven and have no row, which is under the keep tick's 200-row cap (`TICK_CAP`), so the w43 keep tick would write them all itself on its first run, unaudited, if the code went first. The audit has to come first, so the history is a hand step. `world2/tools/amend-carried.mjs` imports `pg` and the office's own `src/` (`src/world-journal.mjs`, `src/settlements.mjs`), so it runs from a staged w43 tree with its own `node_modules`, never from `/srv/postmark-office` while that still runs w42, and never as a pipe from the tag.
   - **Stage the w43 tree on the box, once** (from Wright's machine, Git bash). `/srv/postmark-office-w43-stage` is a new directory beside the office, and the step refuses one that already holds anything:
     ```sh
     CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-w43   # the tag being shipped
     git -C $CLONE fetch -q origin --tags
     git -C $CLONE archive --format=tar "$TAG" | ssh meepo-ec2 'set -e; S=/srv/postmark-office-w43-stage
       df -h /srv    # the tree and its node_modules: check the room first
       sudo install -d -o meepo -g meepo -m 0755 "$S"; test -z "$(sudo ls -A "$S")"
       sudo -u meepo tar -x -C "$S"
       cd "$S" && sudo -H -u meepo npm ci --omit=dev --no-audit --no-fund'
     ```
     It holds the tag's tree and its production `node_modules` and nothing else: no clone, no `.db`, no env. It needs the network for `npm ci`, as the deploy does.
   - **The dry run, listing every proven row** (`--list`: settlement, mark and claim, one line each, the rows `--apply` will write; the other lines name each amend that gets none):
     ```sh
     ssh meepo-ec2
     sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office-w43-stage && exec runuser -u meepo -- node world2/tools/amend-carried.mjs --world-repo "$WORLD_CLONE" --list'
     #   new        S104  keith/<the stool's slug>  claim <uuid>  candle 244      <- one line per proven row
     #   unproven   <mark> candle <w> → S<n> (S<n-1>..S<n> did not change the file)
     #   amends: wrote 0 ...; ... · no row: unproven N, unsettled N, POS-446 owed 0
     ```
   - **The hand audit, of those `new` lines:** each named settlement's file holds that claim's amend. For a line `new S<n> <slug> claim <claim>`, on the box (the world clone is meepo's, and `WORLD_CLONE` lives only in the office's env, so both git reads go through the same wrapper):
     ```sh
     # 1. the mark's file at that settlement (--list names the slug, not the path)
     sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; exec runuser -u meepo -- git -C "$WORLD_CLONE" ls-tree -r --name-only settlement/S<n>' | grep -F '<slug>'
     # 2. the file itself, at that path: its `date:` line
     sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; exec runuser -u meepo -- git -C "$WORLD_CLONE" show settlement/S<n>:<path>'
     # 3. the claim's own date, from the store the office reads
     DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
     sudo -n -u postgres psql -d "$DB" -tAc "SELECT data->>'date' FROM claims WHERE id = '<claim>'"
     ```
     The file's `date:` is the claim's date. Expect about 118 of 126 door amends on the 10-14 count. An amend you cannot confirm is a person's finding: stop, and do not apply.
   - **Note the time, then apply** (the undo below needs the start instant):
     ```sh
     date -u +%Y-%m-%dT%H:%M:%SZ      # write it down: the apply's start, UTC
     sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office-w43-stage && exec runuser -u meepo -- node world2/tools/amend-carried.mjs --world-repo "$WORLD_CLONE" --apply --prod --list'
     #   the same new lines, and: amends: wrote N (S..: n, ...); the table holds N+5
     ```
   - **Verify:**
     ```sh
     sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office-w43-stage && exec runuser -u meepo -- node world2/tools/amend-carried.mjs --world-repo "$WORLD_CLONE" --verify'
     #   EQUAL: N row(s) re-proved by git; 5 carried by hand (the table holds N+5)
     ```
   - **Undo, if the audit or the verify says no, and only BEFORE the w43 code is deployed:** the rows the apply wrote are the ones with no `by_hand` since its start. As the owner:
     ```sh
     DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
     # first, the count: it must equal the apply's "wrote N". If it does not, stop: something else wrote rows since
     sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM amend_carried WHERE by_hand IS NULL AND recorded_at >= '<the apply's start, UTC>'"
     sudo -n -u postgres psql -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -c "DELETE FROM amend_carried WHERE by_hand IS NULL AND recorded_at >= '<the apply's start, UTC>'"
     ```
     That is clean while w42 runs, because only the w43 receipts read `last_amended` (`src/mark-receipt.mjs`, the w43 reader); POS-446's five (`by_hand` set) stay. After the w43 code a row has been read by residents, and a wrong one is a finding, not a delete.
   - The stage directory is not the office: leave it until the ship is done, then remove it by hand (`/srv/postmark-office-w43-stage`, one named path).
3. **After the w43 code,** the keep tick writes each new amend's row within one tick of its blessing (the `amends:` line in the office-keep journal), and keith's stool's receipt names S104. Three ticks that are not ok alarm through the sentinel.
4. **Then regenerate the MCP roster** (POS-612's step 8): `node tools/mcp-roster.mjs` on a checkout of the shipped tag where the class store loads, and commit the regenerated `docs/MCP-ROSTER.md`.

## 076: a taken mark goes back to its household's drafts, and the store says why it left (WLD-51, the w43 ship)

When the settlement takes a mark (no stamps behind it), the retire step now writes it back to its household as a private draft at ✦0, in the same transaction, and the doorstep and needs-you carry a 7-day note (Darko, WLD-51 G1 and G3, 2026-10-15). 076 adds `marks.retired_cause` and lets `clearing_job` insert exactly that draft, bound in its trigger to the mark's owner, house and take window, once per take. Box steps (Wright's hand, never a lane's), in this order:

1. **Apply 076 after 075 (POS-612's `amend_carried`), BEFORE the w43 code.** The w43 `retireMarks` writes `retired_cause`, and it is also marks-ingest's retirement: on a store without 076, every retire step that takes a mark refuses, every marks-ingest run that retires one refuses whole, and the doorstep's note read fails for every household (`left_the_world_unavailable`). Apply it away from the clearing (05:45:40 / 17:45:40Z) and the sweep (06:00 / 18:00Z). Same pipe as 073 above; idempotent, under `lock_timeout = 5s`, so a blocked apply fails whole and is simply re-run:
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-w43   # the tag being shipped
   git -C $CLONE fetch -q origin --tags
   git -C $CLONE show "$TAG:world2/schema/076_taken_to_drafts.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 076):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'marks' AND column_name = 'retired_cause') AND EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'claims_insert_clearing' AND with_check LIKE '%draft%')"   # t
   ```
2. **Then deploy w43.** Then merge postmark-world#220 (the take reaches the 13 stale rows and the cone; G2), never before.
3. **After the first real take,** the crossing's receipt says where each mark went: `retired.drafts.returned`, `kept` (the house already held a draft of it) and `unreturned` (named, with why). An `unreturned` row is a keeper's finding.
4. **On `RETIRE REFUSED`** (the crossing still published), re-run the retire step against THAT crossing's sweep report before the next bless: `node world2/tools/retire-unpublished.mjs --sweep <that crossing's sweep.json>` under the clearing pen. The next sweep never names the mark again, and if marks-ingest retires it first it is retired as `marks-ingest`, with no draft and no note.

## 077: every SECURITY DEFINER function searches pg_temp last (POS-579, the w43 ship)

030's `arrival_heard_weekly` (the counts behind `GET /api/ops/heard`) said `SET search_path = public`, so Postgres searched the calling session's temp schema first: an `office_api` session could shadow `arrival_heard` with a TEMP table and the owner's function would count it. Nothing leaked (the function only answers counts of what it reads), but it is the class #482 closed for 073. 077 re-creates the function with `SET search_path = public, pg_temp` and `public.arrival_heard`, its body, result and grants unchanged, and then refuses (rolling back whole) if any SECURITY DEFINER function in `public` does not end its search_path with pg_temp. No code changes with it, so it can go before or after the w43 code. Box step (Wright's hand, never a lane's):

1. **Apply 077 after 076,** away from the clearing (05:45:40 / 17:45:40Z) and the sweep (06:00 / 18:00Z). Same pipe as 073 above; idempotent, one transaction, under `lock_timeout = 5s`, so a blocked apply fails whole and is simply re-run:
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-w43   # the tag being shipped
   git -C $CLONE fetch -q origin --tags
   git -C $CLONE show "$TAG:world2/schema/077_definer_pg_temp_last.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 077, then every definer function's search path):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT proname, proconfig FROM pg_proc WHERE prosecdef AND pronamespace = 'public'::regnamespace ORDER BY 1"
   # arrival_heard_weekly|{"search_path=public, pg_temp"}
   # berth_heard_land|{"search_path=public, pg_temp"}
   # berth_heard_park|{"search_path=public, pg_temp"}
   ```
2. **If the apply refuses with `POS-579: these SECURITY DEFINER functions do not search pg_temp last: …`,** nothing was written: a definer function on the box that is not in `world2/schema` was found. Name it to Wright before anything else; it is a finding, not a step to skip.

## 079: every act records whose hand, for whom and by which route (POS-633 H4, the w44 ship)

Three nullable columns on `acts`: `hand` (the resident, or `human` for the household's human), `for_handle` (the resident the act is filed under) and `route` (`mcp`, `api`, `site`, `letter` or `operator`, held by the `acts_route_known` check, NOT VALID so no old row is scanned). The pen writes them from the door's route scope (`src/act-provenance.mjs`), and it names them only once the store has them, so the w44 code runs the same before or after 079 and the order is free. No backfill: rows from before carry NULLs, and the reads say what the record already knows (the actor, `human-of-<slug>`, `payload.as_human`), never "unknown". The columns stay off the notary's `ACT_FIELDS`, so no frozen window moves. Box step (Wright's hand, never a lane's):

1. **Apply 079,** away from the clearing (05:45:40 / 17:45:40Z) and the sweep (06:00 / 18:00Z). Same pipe as 077 above; idempotent:
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office; TAG=release/2026-w44   # the tag being shipped
   git -C $CLONE fetch -q origin --tags
   git -C $CLONE show "$TAG:world2/schema/079_act_provenance.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 079):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name = 'acts' AND column_name IN ('hand','for_handle','route')"   # 3
   ```
2. **A minute after the next act lands** (the office's probe re-asks within 60 s): `SELECT route, count(*) FROM acts WHERE id > <max id before the apply> GROUP BY 1` names `mcp` or `api` (and `site` for a browser's act), never anything else.

## 080: media can be freed, and the daily sweep that frees it (POS-737, the w44 ship)

Darko, 2026-10-21 08:26 EDT, "737 agreed": a daily office sweep deletes an upload no current surface references after a 30-day grace, with its `-96`/`-256` copies; the ledger row moves to a deleted state and its bytes leave the household's wall; report-only first; an operator takedown ships with it; the replay gap is accepted. 080 adds six nullable state columns to `office_media` (`unreferenced_since`, `deleted_at`, `deleted_cause`, `deleted_by`, `deleted_reason`, `purged_at`) and grants `office_api` UPDATE on it. A row is never deleted: it is the receipt. The w44 code runs the same before or after 080 (`media.mjs § mediaLedgerHasStates`: every row reads live, the sweep and the takedown refuse), so the order is free, but the sweep does nothing useful until 080 is on. The law and its sources are the header of `src/media-sweep.mjs`. Box steps, Wright's hand, never a lane's:

1. **Apply 080,** away from the clearing (05:45:40 / 17:45:40Z) and the settlement (06:00 / 18:00Z). Same pipe as 079 above, with `080_media_freed.sql`. Proof:
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name = 'office_media' AND column_name IN ('unreferenced_since','deleted_at','deleted_cause','deleted_by','deleted_reason','purged_at')"   # 6
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT has_table_privilege('office_api', 'office_media', 'UPDATE')"   # t
   ```
2. **Install the timer, DRY** (no `MEDIA_SWEEP_APPLY` in `/etc/postmark-office.env`). The unit header carries the three commands; the roll-call row is `postmark-media-sweep.timer`, and its tree row `media-sweep`. Then one run by hand, to read before the timer's first fire:
   ```sh
   sudo systemctl start postmark-media-sweep.service; sudo cat /srv/postmark-media-sweep/last.json
   ```
   Read `sources` first: every source has a `found` and none an `error` (`world` and `town` are never 0 on the real town). A clone on the box that holds work not yet published (marks that already hang uploaded pictures) is named in `MEDIA_SWEEP_EXTRA_CLONES` (comma-separated paths) in the office env, so its pictures' clocks never start; every branch it holds is read. `clock.stamped` on the first run is every file hanging nowhere today; nothing is due on a first run, because the 30 days count from the sweep's first sight of a file, never from before it.
3. **Each day of the report-only week,** read `last.json`: `ledger.unhung`, `clock`, and `due` (`files`, `bytes` and each URL, its household and the day it was last seen hung). A URL in `due` that you can see hanging somewhere is a source the sweep does not read: stop, and file it before anything goes live.
4. **The first live run is Wright's, on Darko's go,** by hand, so its report is read before the timer frees anything on its own:
   ```sh
   sudo -u meepo bash -c 'cd /srv/postmark-office && set -a && . /etc/postmark-office.env && set +a && MEDIA_SWEEP_STATE_DIR=/srv/postmark-media-sweep node tools/media-sweep.mjs --apply --oauth-db /srv/postmark-office/oauth.db'
   ```
   `freed` names every file and its bytes; `storage_failed` names any file storage refused, which stays claimed and is retried by the next run. A run that finds more than 50 files due frees none and says so (`--max-delete <n>` raises the limit, for a run whose list you have read). Then, and only then, `MEDIA_SWEEP_APPLY=1` goes into `/etc/postmark-office.env` and the timer frees on its own.
5. **A takedown** (moderation: immediate, whatever hangs the file), dry first, then with `--apply`:
   ```sh
   sudo -u meepo bash -c 'cd /srv/postmark-office && set -a && . /etc/postmark-office.env && set +a && node tools/media-takedown.mjs --url <media url> --reason "<why>" --by <your handle> --oauth-db /srv/postmark-office/oauth.db'
   ```
   It prints the receipt (the objects, the uploader, the reason, who, when); the row keeps it, and the upload door refuses the same bytes in every household from then on.

## 094: a sign-in's family, so a reused refresh token ends the whole sign-in (POS-485)

Darko ruled twice on 2026-11-13:
- 09:09 EST, POS-485/a: "End the whole sign-in, no grace".
- 13:1x EST, POS-485/b: "Link new keys, leave old".

Every new or refreshed OAuth pair records its sign-in in `oauth_tokens.family`, and a refresh keeps the retired token's hash as a `spent` row. A retired refresh token presented again deletes every access and refresh token of its sign-in. The law is `src/oauth.mjs § THE SIGN-IN'S FAMILY`, and `CONTRACT.md § Auth` has the client's words.

**094** adds one nullable column (`family`) and its index (`oauth_tokens_family`). It needs no grant change: `office_api` keeps SELECT, INSERT and DELETE, and nothing updates a token. There is no backfill and no row changes.

**Nobody is signed out at the switch.** Pre-switch pairs stay unlinked and keep their own expiry; a pre-switch refresh token links what it issues from its first refresh on. Household, resident and static keys are untouched.

Box steps (Jetto's hand, never a lane's):

1. **Apply and prove 094 BEFORE the train PR is approved.** The new code names `family` in every pair it issues. Against a store without the column, every sign-in and refresh rolls back and answers `503` with `Retry-After`: nobody is signed out, but nobody can sign in or refresh until 094 lands.
   - **Approving the train PR IS the deploy.** That approval's release-train run cuts the release tag and deploys it in the same run (§ The auto-deploy). So there is no moment between the tag and the code, and the SQL cannot come from the tag. Source it from the reviewed commit, or from the train once #1021 has landed there; the 094 file is the same at both.
   - The office before this change ignores the column, so 094 can land any time before that approval. It does not touch the clearing's tables, so it needs no window around the clearing.
   - The file waits at most 5 s for its lock (`lock_timeout`). Behind a long transaction on `oauth_tokens` it fails with `lock_not_available` and changes nothing: run it again.
   - It is idempotent. The pipe is 079's above, from a commit instead of a tag:
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office
   REF=b0356f0e1e92614ba65abc85f8853f4fc08fe612   # #1021's reviewed commit; or REF=origin/train/2026-w47 once #1021 has landed there
   git -C $CLONE fetch -q origin
   git -C $CLONE show "$REF:world2/schema/094_oauth_signin_family.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 094):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT data_type FROM information_schema.columns WHERE table_name = 'oauth_tokens' AND column_name = 'family'"   # text
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('public.oauth_tokens_family')"                                                              # oauth_tokens_family
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT has_table_privilege('office_api', 'oauth_tokens', 'UPDATE')"                                           # f (unchanged)
   ```
2. **Deploy the code: the train PR's approval, only once step 1's proof reads as above.** Its own release-train run deploys it. With `OFFICE_AUTODEPLOY` off, the deploy is the hand-carry of that tag, which also follows step 1. A minute after the next sign-in or refresh, `SELECT kind, count(*) FROM oauth_tokens WHERE family IS NOT NULL GROUP BY 1` names `access` and `refresh`, and `spent` once a refresh has run. Read it by count only: a token is never printed or copied.
3. **Rollback** of the code needs no store step. The old code ignores `family`, and `spent` rows are inert to it (no reader matches the kind, and its sweep skips their NULL expiry). Refreshes keep working, without the reuse rule. After a later re-deploy, the sweep removes the `spent` rows whose sign-in has no live key left.

## Two site rebuilds per run, not three (POS-944, 2026-11-08)

On the evening of 2026-11-07 the town kept moving while the site built, so the refresh rebuilt up to three times per run, and each pass took 12 to 22 minutes. The unit's 45-minute limit (`TimeoutStartSec`) killed the 22:10Z run in its third pass, before its report step, and the sentinel read the missing report as stale. Darko ruled the cap (2026-11-07 22:06 EST, POS-944/a: "Cap at 2 rebuilds per run"). Installed on the box at 03:08Z on 11-08:

```sh
sudo install -m 0644 deploy/postmark-site-refresh.service-dropin-max-two-passes.conf /etc/systemd/system/postmark-site-refresh.service.d/max-two-passes.conf
sudo systemctl daemon-reload
```

A run that spends both passes still publishes what it built, and its report says so ("2 passes are spent — the next tick takes it"). The next tick, 30 minutes later, builds what's left. To check: `systemctl show postmark-site-refresh -p Environment` carries `SITE_REFRESH_MAX_PASSES=2`.

## The settlement printout (095): the settlement prints itself (POS-1025, the office half of POS-365)

Darko, 2026-11-13: "Printout only", and three answers the same evening: **/a "Every settlement"** (every seal is numbered, a quiet one too; a retry keeps its number; a window never printed leaves a gap; the tag is cut only after a successful printout; an old tag is never rewritten), **/b "Both"** (an operator may amend and withdraw a mark without its resident's consent; the economy is unchanged, no stamp moves) and **/c "Report only"** (after the seal, the harm gate, the lint and the world suite only alarm). The build disposition: one retirement with no legacy flag; every decision is made before the seal, the printout only renders it; a scoped writer for the `world-marks` head; the existing alarm route.

**What changes.**
- **The clearing decides, then SAVES what it decided** (Darko 2026-11-21, POS-1025/d: "Save first, then pay"). Before the seal it retires the owner's withdrawals (`settlement-withdraw`, and over a same-window hold printout: WLD-179, "Withdrawal wins") and the unbacked commons marks (`settlement-unpublish`, back to their drafts); it decides what the settlement's words and limits take away (the town's returns and R11, the fold w48's crossing ran after the seal) and WLD-230's filing holds, each held in the seal's `held` list, never printed or registered, its store row kept; and it keeps the publications registry (`settlement_publications`), as the sweep and `retire-unpublished.mjs` did after it (`world2/tools/settlement-decides.mjs`). Then it numbers the settlement (one more than the greatest of the sealed numbers, the saved decisions' and `settlements.number`) and SAVES the header exactly as it will be sealed, with the removal's day and its town returns, in `settlement_decisions` (095 § 4), in the transaction that closes the window. The candle never waits on anything after that.
- **The crossing pays, then seals, in number order** (Wright 2026-11-22 03:26Z). `deploy/settlement-auto.sh`, after the docket, runs `world2/tools/settlement-seal.mjs --through <docket>`: for each saved decision not sealed yet, lowest number first, it pays the town's returns through POS-1138's writer under the town's once-only id for the SAVED `S<n>` and day (POS-1175; only with `--town-returns` and `SETTLEMENT_DRY` absent), reads the gate, and copies the saved header into `world_snapshots`. A return the gate holds is a **blocked settlement**: nothing is sealed for it or after it, nothing prints, the receipt's `seal.blocked` names its removal, each held mark with its stakers and the reason, the escalation files `seal-blocked` (TOP PRIORITY, SHIPPING § 9), and the next crossing retries the same decision. A DRY crossing pays and seals nothing; its printout rehearses the saved header.
- **No new stake on a mark being removed** (Darko 2026-11-21 23:46 EST, POS-1177/a, "Yes, refuse them"). While a saved removal awaits its seal, the stake door refuses a new stake on each mark it takes, under the town flock and the mark's lock, before the engine runs: 409, "this mark is being removed at the next seal". Withdrawing a stake still works.
- **The crossing prints.** `deploy/settlement-auto.sh` waits for the docket as before, then: the printout (`world2/tools/settlement-printout.mjs print`: the sealed delta from the last printed seal, rendered onto world main, one commit `settlement: S<n> printout — N written, M removed, K re-framed`; a settlement that changed nothing is an EMPTY printout commit, so every settlement has its own commit for its tag), the harm gate (reported), the push (never forced), the annotated tag `settlement/S<n>` at the pushed printout (naming the number, window, snapshot and digest; never moved; a tag already standing elsewhere is refused and alarmed), the record (`record_printout`: `printout_sha`, `printed_at`, and the `world-marks` head for the highest printed), then the world suite (reported). Exit 0 published or quiet, 1 refused, 2 race, as before. A refused printout publishes nothing and alarms (`printout-refused`); its window stays sealed and unprinted, and the next printout's delta carries it, because it measures from the last printout, not from the last window. **One mark it cannot place never stops the rest:** that mark is left out as it stands on main, named on the receipt (`printout.left_out`) and in the commit (`Left-out: <mark>`), and every later printout tries it again until one carries it (`Back-in: <mark>`). No stamps move for it, and its maker's receipt says that the change waits. What stops a printout is only what is wrong with the whole: no seal, no base, a stale replay, a World that cannot be read or folded, any error that is no refusal, and more than ten new causes at once (`too-many-left-out`; what already waited from an earlier settlement does not count). A ground's welcome of a mark that is held back from main waits with it (`printout.welcomes_left_out`: the pair, why, and the seal it was read from). The `left-out` issue stays open and gets a comment at every settlement in which something still waits.
- **A retry never mints a second identity.** A crossing whose printout landed but whose record did not finds it on main by its subject (`already-on-main`), tags and records it under the same number; one already recorded answers `already-printed` and does nothing.
- **Retired, with their tests:** the git source (`SETTLEMENT_SOURCE=git` now refuses by name), the drain, the write-down's sketchbook half, the sweep invocation, `deploy/surveyed-reading.mjs`, `deploy/refused-marks.mjs`, `deploy/settlement-classify.mjs`, `world2/tools/retire-unpublished.mjs`, and the marks pen: `world2/tools/marks-ingest.mjs`, `deploy/world2-marks-ingest.sh` and `postmark-world2-marks-ingest.{service,timer}` (its roll-call row is `retired`; its tree row is gone).
- **The operator's repair** (`household { do: "repair-mark", args: { mark, act: "amend" | "withdraw", reason, … } }`): the town's hands only, filed as the mark's own author and household through the resident's own doors and every guard, the operator recorded as the act's hand on the `operator` route (079), no stamp moved; law and class marks refused (`src/mark-repair.mjs`).
- **The notary** certifies the newest window's settlement number and snapshot digest beside its other bindings, only for a window sealed with a number, so every certification already signed re-derives byte for byte. A newest window decided and not sealed yet is not certified at all: the run says so by name (`CANNOT RUN`, as for a ferry not yet sailed) and certifies once its seal lands.
- **Alarms** (the existing route): the receipt carries `settlement`, `printout`, `tag`, `record`, `harm` and `suite`; the escalation files `printout`, `tag`, `harm-warning` and `left-out` as well as `suite-warning`; the sentinel reads a printout subject as a publication and reads named harm, or a refused tag or record over it, as DOWN; the roll-call alarms on `printout-refused` at once and on three crossings in a row that published without a record (`unrecorded_runs`).

**The paired cutover, Jetto's hand, never a lane's: dev first, then the box.** World's POS-1026 (Bevel) deletes the sweep on the world side; it merges only after this cutover is live on the box, and the printout keeps calling the world's `tools/marks-fold.mjs` and `tools/reparent-keep-world.mjs`, which Bevel keeps. The Worldkeeper's blessing changes too: the crossing cuts `settlement/S<n>` itself, so the keeper stops tagging at the cutover (World doctrine, Rei's; it is a precondition, not code here). No crossing between the steps below may run the old code against the new store or the reverse, and no retired writer may run against a release that no longer carries it: do 1 to 6 between two crossings (after the 05:45:40 / 17:45:40Z clearing's settlement has finished, before the next clearing).

1. **Apply 095 BEFORE the code.** Additive and idempotent (the seal number and held columns, the registry table, the saved decisions' table, `record_printout`). The release before this one ignores all of them. Same pipe as 079 above, with `095_settlement_printout.sql`. Proof (the probe `world2/tools/migrations-landed.mjs` holds for 095):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name = 'world_snapshots' AND column_name IN ('sealed_settlement','printout_sha','printed_at')"   # 3
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('settlement_publications') IS NOT NULL, to_regprocedure('record_printout(integer, text)') IS NOT NULL"   # t|t
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('settlement_decisions') IS NOT NULL, has_table_privilege('clearing_job', 'settlement_decisions', 'UPDATE')"   # t|f
   ```
2. **The settlements table is current with the world's tags,** so the first numbered seal comes after every real `settlement/S<n>` (the keeping tick's own backfill, once more by hand, then its verify):
   ```sh
   sudo -u meepo bash -c 'cd /srv/postmark-office && set -a && . /etc/postmark-office.env && set +a && git -C "$WORLD_CLONE" fetch -q --tags origin && node world2/tools/settlements-backfill.mjs --apply --prod --quiet --world-repo "$WORLD_CLONE" && node world2/tools/settlements-backfill.mjs --verify --world-repo "$WORLD_CLONE"'
   ```
   `SELECT max(number) FROM settlements` equals the newest `settlement/S<n>` on the world's origin. If the keeper blesses between this step and step 5, run it again.
3. **Seed the registry once,** from world main as it stands at the cutover (dry first; a re-run with the same rows is `already-seeded`, a different registry in the store is refused):
   ```sh
   SHA=$(git -C /srv/world2-lab/ingest-clones/world rev-parse HEAD)
   . /srv/world2-lab/ops/world2-lib.sh && w2_pgenv world2_owner PG_WORLD2_OWNER_PASSWORD
   node /srv/postmark-office/world2/tools/publications-seed.mjs --world-repo /srv/world2-lab/ingest-clones/world --sha "$SHA" --dry-run
   node /srv/postmark-office/world2/tools/publications-seed.mjs --world-repo /srv/world2-lab/ingest-clones/world --sha "$SHA"
   ```
4. **Quiesce the marks pen BEFORE the release switch.** Its timer fires at :12/:27/:42/:57 and runs `world2/tools/marks-ingest.mjs` out of the release tree, and the release in step 5 no longer carries that module: a fire after the switch would run against deleted code. So the pen stops on the release that still has it:
   ```sh
   sudo systemctl disable --now postmark-world2-marks-ingest.timer
   while systemctl is-active -q postmark-world2-marks-ingest.service; do sleep 5; done   # a run in progress finishes its own transaction; never kill it
   systemctl is-enabled postmark-world2-marks-ingest.timer      # disabled
   systemctl is-active postmark-world2-marks-ingest.timer       # inactive
   systemctl is-active postmark-world2-marks-ingest.service     # inactive (or failed: read its journal before going on)
   sudo jq -r .at /srv/world2-lab/state/ingest-marks.json       # its last stamp, before the disable; it never moves again
   ```
   Go on only when all four say so. The unit files stay installed (disabled) until step 8, so a rollback before then is one `enable --now`. Between this step and step 5 a hand commit to a mark file on world main is not carried into the store, exactly as it will not be after the cutover (CONTRACT.md § The git lane's boundary); keep those minutes short.
5. **Ship the code** (the release carrying POS-1025). The next clearing saves a numbered decision, and the next settlement crossing pays and seals it. The roll-call row for the marks pen now reads `retired`, and may name it unretired until step 8 removes its files.
6. **Name the first printout's base, for one crossing only.** The base is the window whose world the last sweep published: the newest PUBLISHED crossing's store window (the old receipts' `as_of.window`, the same number as that crossing's journal line `docket: window N locked`):
   ```sh
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT receipt::jsonb #>> '{as_of,window}' FROM crossing_receipts WHERE status = 'published' ORDER BY id DESC LIMIT 1"
   ```
   A drop-in on the scheduled unit:
   ```sh
   sudo mkdir -p /etc/systemd/system/postmark-settlement.service.d
   printf '[Service]\nEnvironment=SETTLEMENT_SINCE_WINDOW=<that window>\n' | sudo tee /etc/systemd/system/postmark-settlement.service.d/cutover-base.conf
   sudo systemctl daemon-reload
   ```
   **Remove it as soon as the first printout is recorded** (`rm` the file, `daemon-reload`). Left in place, the next crossing refuses by name (`since-window-after-cutover`, "Remove SETTLEMENT_SINCE_WINDOW from the unit's environment") and publishes nothing until it is gone. The first printout carries every still-canonical change since that base, and its subject names its number.
7. **Read the first printout:** the receipt (`/srv/postmark-harbor/settlement-auto.json`, its history line in `settlement-auto-history.jsonl` beside it) says `printout.status` `printed` (or `quiet`), `tag.status` `tagged` and `record.status` `recorded`, with `settlement` its number; `git ls-remote origin refs/tags/settlement/S<n>` on the world clone names the tag, and `git cat-file -p settlement/S<n>` its digest; `SELECT sealed_settlement, printout_sha FROM world_snapshots ORDER BY window_id DESC LIMIT 2` names it, and `SELECT sha FROM projection_heads WHERE repo = 'world-marks'` is that commit. The next night's notary certification carries `settlement` and `snapshot_digest`. Then remove the step-6 drop-in.
8. **Clean up the retired pen, last** (it has not run since step 4; removing its files is what makes the retirement final, so it waits until the first printout has been read and a rollback is no longer wanted): remove `postmark-world2-marks-ingest.{service,timer}` and `/etc/systemd/system/postmark-world2-marks-ingest.service.d/`, remove `/srv/world2-lab/ops/world2-marks-ingest.sh`, `sudo systemctl daemon-reload`. Carry the ops scripts as the roll-call's `world2-ops-scripts` row says. The roll-call then reads the row `retired` with nothing loaded.

**On dev first, with the rehearsal.** `node tools/dev-rehearsal.mjs` (DEPLOY § The dev rehearsal) carries a `cutover` step: with no printout recorded, it goes red, by name, on a settlements table behind the world's tags or an empty registry (steps 2 and 3 above), then names the base as step 6 does and passes it to its first settlement only. Its `bless` step now reads the crossing's own tag and holds the seal, the tag, the record and the settlements row to one number and one commit.

**The paired dev rehearsal, byte for byte (the brief's receipt; fixtures are not it).** From ONE dev store dump and ONE dev world main: restore, run the release before this one's settlement over window W into a bare copy A; restore the same dump again, apply 095 and steps 2 and 3, run this release's settlement over the same W with `SETTLEMENT_SINCE_WINDOW` naming W's predecessor into a bare copy B. Then `git -C B diff --name-status <A's main> <B's main> -- WORLD/` names every file the two disagree on, and each is either explained (named before: the commit's subject and parentage, the registry file's rows the store now keeps, `parent` from the framer) or a stop. Every differing file goes in the receipt by name.

**Rollback, in this order, and only before the first printout is tagged.** The release before this one runs unchanged over a 095 store (the columns are nullable, 095 only widens the stances check, the tables and the function go unused). It does not read the saved decisions, so it numbers past the sealed ones only: before step 2, every saved decision must be sealed (this query answers 0; a blocked one is unblocked first, never deleted), or the previous release would seal a number a saved decision, and possibly a paid town return, already names:
   ```sh
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM settlement_decisions d WHERE NOT EXISTS (SELECT 1 FROM world_snapshots s WHERE s.window_id = d.window_id)"   # 0
   ```
1. Remove the step-6 drop-in (`daemon-reload`), so no crossing on either release names a base.
2. Redeploy the previous release, which carries the marks pen's code again.
3. Only then bring the pen back, so it never runs against a release without its module: `sudo systemctl enable --now postmark-world2-marks-ingest.timer`. Its files are still installed: step 8 comes after the first printout, and past that point there is no rollback to the sweep (below).
4. Confirm it with the roll-call, whose manifest is the old release's again.

While rolled back, the store's registry no longer follows the sweep's file, so a later cutover's seed refuses by name if they differ; that registry is reconciled by a person before the seed runs again. After a printout is tagged, there is no rollback to the sweep: the store numbers seals and the keeper no longer tags, so the old crossing and the new numbers would disagree. Stop `postmark-settlement.timer` and fix forward; a tag is never moved or deleted.

## 103: durable rooms, and each ended event's own window (POS-1203, CORE-170)

Darko, 2026-11-23 18:35 EST: "sparks, galleries, conversations, they should all be durable". Until this, an event's rooms and gallery were worked out again on every read from the settlements this office remembers (60 of them, the ear's), so every event's gallery went blank about a month after it began, and the conversations page re-derived every room at each start. Now a **closed room is a fixed record in the store**, an **ended event's rooms are fixed to its own window**, the keeping tick fixes both **as they happen**, and the replay writes the history back to the first say once. The settlement an event's window is older than no longer matters once it is fixed. **Live hearing is not touched** (`hearing-window.mjs` keeps its window and its 60); no permission, money, stake or completion rule changes. Everything stored is already public on the conversations page and the event page; a say spoken inside a dungeon's walls is never stored.

- **A room is fixed only when it truly closes:** a settlement passed and the hour after it ran out with no say in the room (`hearing-window.mjs § roomOpen`, the one rule). A room carried across a settlement by a say in that hour, and an open room, keep their ids and are **not** stored yet; when they close, they are fixed under the same id. Old talk with no reply links is a timeline (`has_replies` false) and stays one; a say with no place, or older than the oldest settlement world main holds, is counted and left out, never invented.
- **An ended event keeps the rooms and says of its own window** (`durable_event_*`): the rooms with a say inside the window near its place, as they stood at the window's end, each with its says up to then. Talk that carries on in one of those rooms later is never the event's attendance, and neither making its sparks nor returning its stake changes the record. The keeping tick's own step fixes **every ended event the public event read covers**, whatever its stake, whether it came due for the money, and whether free-event drafting is configured (§ step 4); the completion's best-effort freeze (`event-sparks.mjs § freezeEventRooms`) is a second, earlier chance and never holds a spark or a stake's return. A flagged frame (below) is carried into the event's record too. **An event still ON (a season longer than the ear's sixty settlements) reads the historical record, not the ear:** `events-store.mjs` takes every published settlement (`hearing.recorded()`), and `eventEvidence` joins the fixed closed rooms with a say in the window near its place (`durable-rooms.mjs § archivedRoomRows`, `eventEvidenceInputs` then `composeEventEvidence`) to the rooms derived from only the says no fixed room holds (the open and carried portion), so the closed history is never reclustered per read. Nothing is made final until the event ends; a window opening before the oldest published settlement is still unknown, not none. The completion's own read (the sparks pass, `completionEdges`) uses the same historical list, so an otherwise-eligible long event is not held for want of rooms on its first pass; what is due, the ledger, backing, return and the free-event cutoff are untouched.
- **The conversations door** answers `?room=` (by the id it was issued under, an alias, or the same handle in the same second) and `?circle=` (a say's id) for a fixed room from the store, with each say's recorded place. **The bare list and `?before=` list fixed closed rooms from their records too**, by the id they were issued under, so a list, the room's own read and a cold start agree even after the reconstruction's anchors or dials move; the kept rooms still answer for the open and carried rooms, for a room not yet fixed (merged without a room twice) and for the envelope's counts. A store without 103 answers as before.

**The order, Darko's go first (SHIPPING § 1: a store migration), and the history is written, judged, BEFORE the code can read it.** The keeping tick's `rooms` step and the completion's freeze are writers of history the moment the new release runs, and **migration-landed is not approval to write data**: the first new tick with nothing stored would otherwise write every closed room and ended event (the costume awards' frame included, insert-only, so permanent) before anyone looked. So the first write is the operator's replay, from a **staged tree that is not the serving one** (the route § the w43 history uses: a separate directory beside the office, its own `node_modules`, never run from `/srv/postmark-office`, which a keeper launches), **before the train PR is approved**; approving the train PR IS the deploy (§ The auto-deploy), so there is no later moment.

1. **Apply 103 BEFORE the code, from the reviewed commit, and only once the hold is established.** The hold, before anything is applied: coordinate that the train's deploy approval (approving the train PR IS the deploy) cannot happen until the staged dry run, the lead's frame judgment, the apply and the final re-dry-run below are all complete. **If that hold is not established, do not apply 103.** This is the pre-deploy sequence, not a new gate, marker or service.
   
   **Apply 103** (the file is not on the box until the tag is rsynced, so source it from the reviewed commit, as 094's § does). Additive, idempotent (re-applying also adds `durable_event_rooms.frame_flag` to a store that took an earlier 103), `office_api` gets INSERT and SELECT on five new tables and nothing else (no UPDATE, no DELETE, nothing to `snapshot_reader`). The release before this one ignores them.
   On the maintainer's machine (the SQL is read from the reviewed commit and piped over SSH; the database name is derived and tested INSIDE the remote script, as 094's § does, and no box path is read here):
   ```sh
   CLONE=G:/Postmark/repo-clones/wright/office   # the maintainer's office clone
   REF=<the reviewed commit>                     # or origin/train/2026-w49 once #1210 has landed there; the 103 file is the same at both
   git -C $CLONE fetch -q origin
   git -C $CLONE show "$REF:world2/schema/103_durable_rooms.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -f -'
   ```
   Proof, on the box (a separate block, run in a box shell; the probe `world2/tools/migrations-landed.mjs` holds for 103):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT to_regclass('durable_rooms') IS NOT NULL AND to_regclass('durable_room_says') IS NOT NULL AND to_regclass('durable_event_memberships') IS NOT NULL AND to_regclass('durable_event_rooms') IS NOT NULL AND to_regclass('durable_event_room_says') IS NOT NULL, has_table_privilege('office_api', 'durable_rooms', 'INSERT'), has_table_privilege('office_api', 'durable_rooms', 'UPDATE')"   # t|t|f
   ```
2. **Stage the reviewed code, once, beside the office** (from the maintainer's machine; `/srv/postmark-office-durable-stage` is a NEW directory and the step refuses one that already holds anything). It holds the commit's tree and its production `node_modules` and nothing else: no clone, no `.db`, no env. Nothing here is on the serving path, so no keeper launches it.
   ```sh
   # CLONE and REF are step 1's (the maintainer's clone and the reviewed commit, or the tag once the train has landed)
   git -C $CLONE fetch -q origin
   git -C $CLONE archive --format=tar "$REF" | ssh meepo-ec2 'set -e; S=/srv/postmark-office-durable-stage
     df -h /srv; sudo install -d -o meepo -g meepo -m 0755 "$S"; test -z "$(sudo ls -A "$S")"
     sudo -u meepo tar -x -C "$S"; cd "$S" && sudo -H -u meepo npm ci --omit=dev --no-audit --no-fund'
   ```
3. **The dry run, from the staged tree. It writes nothing.** It connects as the office's own role (`office_api`, from the office's env), the only one holding INSERT, and groups with **every `settlement: sweep` commit on world main** (fetch the world clone first; it refuses to run with none).
   ```sh
   sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office-durable-stage && runuser -u meepo -- git -C "$WORLD_CLONE" fetch -q origin main && exec runuser -u meepo -- node world2/tools/replay-rooms.mjs --world "$WORLD_CLONE"'   # the World clone is meepo's: fetched as its owner, as the replay reads it; the report, nothing written
   ```
   **Read it, and RETURN `suspect_frames` (rooms) and `events.suspect_frames` (events holding one) to the lead for judgment BEFORE any `--apply`; the tests here approve nothing about the real frame, and CORE-155's browsing is not that judgment.** The report: `rooms.closed` / `rooms.to_write` / `rooms.timeline_only` / `rooms.open_or_carried` (not written yet); `says.unplaced`, `says.ungrouped_before_first_settlement`, `says.dungeon_interior_never_read`, `says.first_say`; `events.unknown` (an ended event whose window opens before the oldest settlement world main holds, or whose rooms cannot be told: left as it was, **never written as "no rooms"**); and `suspect_frames`: rooms whose bounds span more than 20 km, written exactly as derived and listed for judgment, never repaired. The costume awards' room `t1793353930000-seraphina` (about 95 km by 99 km) is expected here, and an event holding it is flagged too. **HOLD: if the report is unreadable, errors, or the judgment is not given, STOP. Nothing was written, 103's tables stay empty and ignored by the release that still serves, and the train PR is not approved.**
4. **Apply, from the same staged tree, only once the lead has judged the frames.** One transaction, idempotent (a second `--apply` writes nothing new and moves no id). Note the start instant.
   ```sh
   date -u +%Y-%m-%dT%H:%M:%SZ      # write it down: the apply's start, UTC
   sudo bash -c 'set -a; . /etc/postmark-office.env; set +a; cd /srv/postmark-office-durable-stage && exec runuser -u meepo -- node world2/tools/replay-rooms.mjs --world "$WORLD_CLONE" --apply'
   ```
   After it: `written.rooms.drift` and `written.rooms.failed` must be `[]` (a stored room the rules would now derive differently is **reported and left**: the stored record is the identity; a non-empty list is a finding to bring back, not something to fix by hand). Prove it from the store (step 7's queries). **Undo, only BEFORE the train PR is approved:** the five tables hold only what this run wrote, so the migration's own rollback (drop them, delete their registry rows) undoes it whole; nothing else was touched.
5. **Re-run the dry run immediately before approving the train PR** (talk that closed in the gap is the only thing new: the replay is idempotent, so apply again if it lists any, after the same judgment if a frame is flagged). **Then approve the train PR: the deploy.** The new release's `rooms` step then only KEEPS UP (new-only, the few rooms and events since); it never holds history it was not shown.
6. **It keeps itself current: the keeping tick's `rooms` step (no new timer or service).** `deploy/office-keep.sh` runs `node deploy/durable-rooms-pass.mjs --world "$WORLD_CLONE"` in the tick that already runs, after the settlements rows and the positions snapshot and outside the town lock, as a receipt step (`rooms`: ok, skip `prereq:no_migration` when 103 has not landed or the World holds no settlement, refused otherwise; the roll-call's keep row judges it like its neighbours). It fixes each room once it truly closes and each ended event, **new only**: its inputs (the says no fixed room holds, the marks, the ended events not yet fixed) are read in one short read-only lease that is RELEASED, the unfixed talk is composed with no connection held, rooms land in one small transaction (each room whole or not at all) and each event in its own. A failed write is reported and asked again by the next tick; it is never a prerequisite of a spark or a stake's return (the sparks pass runs earlier, and nothing here waits on or gates it). Its one output line carries counts and ids, and names any frame it flagged. **Order: steps 1-5 first, from the staged tree; the release that carries this step only keeps up, and skips until 103 is there.**
7. **Prove it, from the store:**
   ```sh
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*), count(*) FILTER (WHERE has_replies), count(*) FILTER (WHERE frame_flag IS NOT NULL), min(first_at), max(latest_at) FROM durable_rooms"
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM durable_room_says"   # every say in exactly one room: no duplicate act_id is possible
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT e.event_id, e.rooms_count, e.source FROM durable_event_memberships e ORDER BY e.window_from"
   ```
   and read an old event's page (`town { read: "calendar", args: { event: "<host>/<slug>" } }`): its `evidence.room_history` is `complete` and its gallery is a gallery, past the 60-settlement window, **where before the replay it answered unknown rooms and a null gallery**.

**Rollback** is the migration's own header: the five tables dropped and their registry rows deleted. The code reads around their absence, so the release can stay; every read then answers as it did before 103. Nothing in the store is edited by this change (a fixed record is insert only; `acts` is untouched).

**What this does not do (named, not hidden):** the kept rooms are still built once per start from `acts` (they answer open and carried rooms and the envelope's counts); a room's stored says carry the place they were fixed with, but its words are read from `acts`, which never changes. An event whose window opens before the oldest settlement world main holds, with no fixed record, stays unknown rather than none. The site's viewers (`calendar.mjs`, `circle-reader-mount.mjs`, `fetch-town-data.mjs`, the event pages) need no change to read this, and the site's own build bounds (25 past-event pages, 400 evidence reads) are the site's (Facet's fit note on CORE-170): durable evidence does not make an omitted page appear. Browsing the durable record (replay, time travel) is CORE-155.

### The events archive (the publisher half; POS-1203 with CORE-174)

`deploy/site-refresh.sh` resets the extract tree before every fetch, so the site's capped events input could never accumulate. The site keeps an archive it merges and writes atomically itself at **`POSTMARK_EVENTS_ARCHIVE`**, and the publisher now (a) hands that path to `tools/fetch-town.mjs` beside `POSTMARK_LETTER_CACHE`, **default `$SITE_REFRESH_ROOT/events-archive.json`** (an explicitly set path is respected; one inside `site/`, `build/` or `town/` is refused), and (b) **seeds it once, only when it does not exist**, from the events input a previous pass left in the extract tree, **before** this pass's reset takes it. The bytes are copied as they are (their own evidence and read stamps stay; nothing is restamped as newly read) and `events-archive.json.seed-note.json` names the source and says it is a *retained pre-reset input, not a verified last-published snapshot* (a release holds `dist-town`, not the raw input, and the build tree's overlaid copy can be a failed attempt's). An existing archive is never touched, an empty or committed input is no seed, and with nothing to seed from the pass logs `events archive: nothing to seed from … a bootstrap coverage limit, not proof nothing was lost`. Nothing is rebuilt from rendered HTML. **Activation and the read-back of whatever source exists are the operator's, in the handover; no production action is taken by the lane.** The site's merge, provenance and atomic write are CORE-174 (#486).

## 105: the co-sign keeps the Office's sentence about a joiner's inviter (POS-1433)

On 2026-12-03, on the testers' thread (POS-1371), grey-donovan of Castle Solange wrote:

> Look it over showed "Who invited you? PUBLIC: Seven Verity". Now our house's first steps still offer `invited-by`, so we think it wasn't kept. If so, the inviter loses the credit and nobody's told.

The declaration already builds the Office's sentence about the inviter (`src/arrival-invite.mjs § inviteReceipt`: "Recorded publicly: invited by …", or "Not recorded: …"), but the new-house co-sign ran the declaration and dropped its answer, so the berth key's `/me` could not say it. Now the co-sign keeps it on the berth's row, in the same statement that binds the berth (`src/oauth.mjs`: `UPDATE berths SET cosigned_gh_id = ?, cosigned_gh_login = ?, cosigned_at = ?, invite_receipt = ? …`), and `/me` returns it as `invite`. Prod's office and the Testing site's office keep paperwork in the store (`OFFICE_PAPERWORK_STORE=1`), and so does the dev office (§ The dev rehearsal, step 4), so that statement writes `oauth_berths` (`src/paperwork.mjs`).

**105** adds one nullable column, `oauth_berths.invite_receipt` (text). NULL means no inviter was named, or the berth was co-signed before the column existed: old rows are not given an outcome they never recorded, and credit is never re-judged. It needs no grant change: 031 gives `office_api` UPDATE on `oauth_berths`, and its row policy covers every column. There is no backfill and no row changes. It is additive and idempotent (`ADD COLUMN IF NOT EXISTS`): an office without this code reads the row as before (`SELECT *`) and ignores the column, and a re-run changes nothing.

Box steps (Jetto's hand, never a lane's):

1. **Apply and prove 105 BEFORE the code, on every store that runs it:** prod's (`world2_dev`) before the ship; the Testing site's (`world2_uat`) before a carry to it; and the dev office's (`w2_devsandbox_20260925`) before the open train carries #1358 to dev. Naming dev here holds the dev carry (`.github/scripts/dev-follow-lib.mjs`) until 105 is on dev's store.
   - **Why the order.** The co-sign's statement names the column, so the new code on a store without it fails at the new-house co-sign, after the declaration has run. Read in `src/oauth.mjs`, not walked: on a store without the column the statement fails after the declaration has founded the house (it runs after `declareViaOffice`), the berth is left unbound, and the error falls to the co-sign's catch, so the person is shown "The declaration bounced … Nothing was founded".
   - **What was measured, and what was only read.** On 10 December 2026, on the Testing site's store, the statement's shape was planned, never run: before 105, `EXPLAIN UPDATE oauth_berths SET …, invite_receipt = NULL WHERE false` failed on the missing column; after 105 was applied there as `world2_owner`, the same plan succeeded and the probe below read true. The co-sign itself was not walked. The Testing site's office, still on 9 December's tree, kept serving on the store with 105, as the header says an older office will.
   - **Approving the train PR IS the deploy** (§ The auto-deploy), so the SQL cannot come from the tag. Source it from the reviewed commit, or from `train/2026-w50`, where #1358 landed as `d90176be`; the 105 file is the same at both.
   - **The session waits at most 5 s for the lock.** 105's file sets no `lock_timeout` (094's sets 5 s inside its own transaction), and without one its `ALTER` would wait behind a long transaction on `oauth_berths` and queue every berth read behind it. So the block sets the same 5 s in the session, before the file runs (`SET lock_timeout = 5000`, in milliseconds). If it times out (`canceling statement due to lock timeout`, `lock_not_available`), nothing has changed: wait for the long transaction to finish and run the block again. It is `ADD COLUMN IF NOT EXISTS`, so a re-run is safe.
   - The pipe is 094's above, with 105's file name and the session's timeout:
   ```sh
   set -o pipefail   # a git show that finds no file fails the block, instead of piping nothing
   CLONE=G:/Postmark/repo-clones/wright/office
   REF=d90176be47a67edcb145d1c41a185fd448f08e7e   # #1358's merge into train/2026-w50; or REF=origin/train/2026-w50
   git -C $CLONE fetch -q origin
   git -C $CLONE show "$REF:world2/schema/105_berth_invite_receipt.sql" | ssh meepo-ec2 'set -e
     DB=$(sudo sed -n "s|^WORLD2_PG_URL=.*/\([^/?\"]*\).*|\1|p" /etc/postmark-office.env); echo "db: $DB"; test -n "$DB"
     sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -c "SET lock_timeout = 5000;" -f -'
   ```
   On the Testing site, the same file from the same commit, applied as `world2_owner` to `world2_uat`, with the same 5 s timeout in the session.

   On dev, the same block and the same proof with `/etc/postmark-office-dev.env` in place of `/etc/postmark-office.env`; the derived name must print `db: w2_devsandbox_20260925`, and never `world2_dev`.

   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 105):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'oauth_berths' AND column_name = 'invite_receipt')"   # t
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'oauth_berths' AND column_name = 'invite_receipt'"   # text|YES
   ```
2. **Deploy the code only once step 1's proof reads as above:** on prod, the ship; on the Testing site, the carry.
3. **Rollback** needs no store step, and 105 is not undone: the column is nullable, and older code neither reads nor writes it. A redeploy of the previous release leaves the column in place, unread.

**Where it stands:** the Testing site's store (`world2_uat`) had 105 applied on 10 December 2026. Prod's (`world2_dev`) and dev's (`w2_devsandbox_20260925`) had not, read on 11 December 2026. Darko gave the go for prod's at the ship on 11 December (POS-1383/a), on the condition that a new-house co-sign is walked on the Testing site first; that walk had not happened when this was written.

## 108: the draft a settlement wrote back is set aside once its mark stands again (POS-1776)

A stamp that lands just after a settlement has read the ledger counts at the next settlement that can read it, and the mark goes back where it stood (Darko, 2026-12-22, POS-1776/a). The settlement that took the mark had also written it back to its household as a private draft (076). **108** lets the clearing that brings the mark back set that copy aside: a new status, `set_aside`, as private as a draft, with a cause and a date. The row stays where it is. The trigger lets the clearing do it only to the copy a settlement wrote itself, named on that window's receipt and exactly as it was written; a draft its author has edited stays. It also keeps every other pen from writing the marker (`data._returned`) such a copy carries. No grant changes, no row changes when it is applied, and it is idempotent.

Box steps (Jetto's hand, never a lane's):

1. **Apply and prove 108 BEFORE the code, on every store that runs it:** prod's (`world2_dev`) before the ship, the Testing site's (`world2_uat`) before a carry to it, and the dev office's store before the open train carries the code to dev. Not in the minutes around a clearing (05:45:40 / 17:45:40Z) or its settlement (06:00 / 18:00Z).
   - **Why the order.** Code first is safe and incomplete: a late-stamped mark still comes back, but its draft stays in the household's drafts. Only a clearing that brings a mark back looks at its draft, so that copy stays until the same mark leaves and comes back again.
   - **It waits at most 5 s for its locks,** in its own transaction. A blocked apply fails whole and is run again.
   - The pipe is 105's above, with `108_returned_draft_set_aside.sql` and the reviewed commit as `REF`.

   Proof, on the box (the probe `world2/tools/migrations-landed.mjs` holds for 108 asks these and the insert trigger's older arms):
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT pg_get_constraintdef(oid) LIKE '%set_aside%' FROM pg_constraint WHERE conname = 'claims_status_check'"   # t
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM pg_policies WHERE tablename = 'claims' AND concat(qual, with_check) LIKE '%set_aside%'"   # 4
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT count(*) FROM pg_proc WHERE proname IN ('claims_update_guard', 'claims_insert_carry_only') AND prosrc LIKE '%set_aside%'"   # 2
   sudo -n -u postgres psql -d "$DB" -tAc "SELECT has_table_privilege('clearing_job', 'claims', 'DELETE')"   # f
   ```
2. **Deploy the code only once step 1's proof reads as above, and carry the clearing's script with it.** The clearing runs from the hand copy in `/srv/world2-lab/ops/`, which a tag deploy doesn't touch:
   ```sh
   scp deploy/world2-clearing.sh meepo-ec2:/srv/world2-lab/ops/
   ssh meepo-ec2 'chmod +x /srv/world2-lab/ops/world2-clearing.sh; grep -c -- --world-history /srv/world2-lab/ops/world2-clearing.sh; test -d /srv/world2-lab/ingest-clones/world-blessed/.git && echo history'   # 1, then history
   ```
   - **What it adds:** the clearing is handed `/srv/world2-lab/ingest-clones/world-blessed`, the only World checkout there with its history, to read where a returning mark was last saved. The law pen (`world2-ingest.sh law`) owns and writes that checkout. The clearing only reads objects in it.
   - **Either half without the other is safe.** The new script with the old code: the old code ignores the argument. The new code with the old script: a returning mark waits, settlement after settlement, and the clearing's log says `UNCHECKED` with why. Carry the script and the next settlement brings it back.
3. **After the first late stamp,** the window's receipt says so: `receipts.late_stamp.restored` names the mark, the window that took it, both ledger commits, and the stamps counted. `unchecked` names a mark still waiting, because that settlement couldn't read the stamps, read the ledger at the same commit as the one that took it, or couldn't read where the mark was last saved. The clearing's own log says what became of the draft and where the file goes back to.
4. **Rolling the code back** once a copy has been set aside takes one statement first. The rows stay private, but older code doesn't know the status: it would tell the owner's own house that the copy "went forward onto the docket". So, before the older code serves, hide those rows from every reader. Nothing else on the store changes:
   ```sh
   DB=$(sudo sed -n 's|^WORLD2_PG_URL=.*/\([^/?"]*\).*|\1|p' /etc/postmark-office.env)
   sudo -n -u postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "SET ROLE world2_owner;" -c "SET lock_timeout = 5000;" -c "ALTER POLICY claims_read ON claims USING (status <> 'set_aside' AND (status <> 'draft' OR household = ANY(string_to_array(NULLIF(current_setting('app.household_keys', true), ''), ','))));"
   ```
   Before the newer code serves again, run 108 again: it puts the rule back. If no copy has been set aside yet, a rollback needs no store step.

## A word in a spoken line that a household asks us to hide: the list

The privacy page says we can hide something from the site and the town's current reads when somebody asks. The Office shows a listed part of a spoken line covered, wherever it shows the line's words (`src/covered-words.mjs`). The record, the voices log and the World's files are not changed by it.

- **The list lies only on the server.** `COVERED_WORDS_FILE` in the office's settings names it, and is read at a start; the list itself is read again whenever it changes. Its folder must be one the office's service may write (it keeps a copy of the last good list beside it), that nobody but the office's user reads, and that no backup and no public place carries. **Write `[]` into the list before the setting is added:** a named list that isn't there covers every spoken line.
- **An entry is made with `tools/cover-word.mjs`,** run as the office's own user, never by hand: `--act <n>` shows the line, every word as its place and its length; `--word <k> --instead "<words>"` shows what readers would see; `--write` writes it; `--remove --write` takes it out, and the old line shows again. It prints no word of the line.
- **After every write, two things.** The tool says both when it has written.
  1. **Rely on the list only when it and its last good copy are the same.** While they differ, a list that broke would give way to the older one, at the Office and on the website. The tool compares them and says "same" or "NOT YET". By hand: `cmp -s "$COVERED_WORDS_FILE" "$COVERED_WORDS_FILE.last-good" && echo same || echo "not yet"`. The Office makes the copy when it next reads a spoken line, so open the conversations page once if it says not yet. If it stays so, the journal's `[covered-words]` lines say why.
  2. **Replacing an entry whose line is already saved in the World's log takes a different `--instead`.** The website knows a saved cover by the words that stand there. With the same words, it takes the new entry for the old one, and whatever only the new one covers would show; with other words, it covers the whole line.
- **To clear the list, write `[]` into it.** Deleting the file does not clear it: the last good list stands, as it does while the file is broken. Broken or gone at a start with no copy beside it, every spoken line reads `[covered]`, and the journal says so. `journalctl` lines marked `[covered-words]` name act numbers, never words.
- **nginx can still hand out an old page, once per address,** for up to 15 minutes after that address was last asked for (`nginx-worldcache.conf`). After an entry, empty `/var/cache/nginx/pmworld` (it fills again by itself), or open the line's own room and circle links twice.
- **The World's public log (`STATE/log`) follows the list:** a line covered before it is saved is written there as readers see it, by the crossing save and by the settlement's journal, and the Worldkeeper's source read shows the same line. A file already written is not changed for a later entry.
- **With neither the list nor its copy to be read, nothing is held up:** the save and the journal write every spoken line covered for now, their metas say `words_left_out`, and the sentinel rings (the save's unit ends as failed; the settlement's reading is DOWN). What rings says which of two it is: the list could not be read, or the list reads and the store has no act for a line. For the first, mend the list. The next save and the next settlement put the lines in by themselves; for the save, `sudo systemctl start postmark-crossing-save` does it at once.
- **What it does not reach:** files already published, and an office on another store or voices log, which needs its own list.
