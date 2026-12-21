# The settlement shadow on the Beelink — box packet (POS-1462, for POS-1446's box go)

**Nothing in this file is installed, started or enabled by shipping the release that carries it.** Every step below is
Darko's box go, on the reviewed candidate it names. Until then the units in `deploy/` that this packet names are files.
No pilot runs while the testers walk week 50 (Jetto, Wright: POS-1446).

## 1. The receiver contract (for POS-1463, Operations)

The shadow runs on town-rig (the Beelink) and prod receives **one verdict per run and nothing else**. The transport, its
key and its custody are the receiver's (POS-1463, Jetto). What a verdict is, when one may be installed, and what prod's
readers make of it are the Office's, in `src/settlement-shadow/verdict.mjs`, tested by
`test/settlement-shadow-verdict.test.mjs`.

### 1.1 What the producer hands the receiver

One file, the verdict, at most **16 KiB**, UTF-8 JSON, schema `postmark.settlement-shadow.verdict/2` (POS-1542). The producer writes
it to its outbox (`tools/settlement-shadow.mjs run --out <dir>`) as `<dir>/verdict-<run_id>.json`, atomically, after the
run's scratch database is dropped. The contract is **closed**: every key is listed here, and a verdict with any other
key is invalid. There is no free-text field, so no stderr, log line, claimant or row can travel in it.

**`verdict/2` adds one key to `verdict/1`, `warnings`** (Jetto, as POS-1463's owner, on POS-1542). Everything else keeps
v1's shape; its stage list and refusal codes are week 50's crossing's (below). A v1 verdict, from a runner not yet
upgraded, is still a verdict: the receiver accepts **`verdict/1` and `verdict/2`, and nothing else**, and reads each by its
own stages and codes.

| Field | Meaning |
|---|---|
| `schema` | `postmark.settlement-shadow.verdict/2` (a `/1` is read by v1's rules) |
| `run_id` | 32 hex, unique per run |
| `producer` | `uat-settlement-shadow` |
| `status` | `would-settle` · `would-refuse` · `incomplete`, **derived** from the stages (never passed in) |
| `window` | `{ id, opens_at, closes_at }`: the open window the copy held, which the run cleared on the copy |
| `capture` | `{ id, at, dump_sha256, dump_bytes, manifest_sha256, cost: { cpu_s, wall_s } }`: the prod capture; `cost` is what taking it cost prod (Wright's condition 1), measured by the capture itself, or null |
| `copy` | `{ capture_id, restored_at, policy, dropped }`: the scratch copy; `policy` pins the data policy (`shadow-policy/<n>@<sha256>`); `dropped` is whether the scratch database was dropped |
| `pins` | `{ office, world, town, law }`: the commits the run used (40 hex or null) |
| `snapshot` | `{ window_id, digest }`: the window's **saved decision** the scratch clearing wrote (`settlement_decisions.header.digest`: week 50's clearing saves, and the crossing seals that header after paying, POS-1025/d), or nulls. A v1 verdict's is the sealed snapshot's |
| `unseen` | `{ from, to, minutes }`: from the capture to the window's close, the part of the window the copy did not see (Wright's condition 2) |
| `started_at`, `completed_at` | the run's own instants |
| `expires_at` | `capture.at` + 14 h. **Freshness is the capture's**, never the delivery's |
| `stages` | the sixteen stages in order, each `{ name, outcome, ms }`; outcome `ok` · `refused` · `failed` · `not-run` · `budget`. They are week 50's crossing step for step (§ 1.4): `verify-capture`, `restore`, `policy`, `open-window`, `registry`, `clear`, `docket`, `seal-dry`, `pay-returns`, `seal-copy`, `photograph`, `printout`, `harm`, `publish`, `suite`, `drop`. **`registry`, `pay-returns`, `photograph` and `publish` are the crossing's steps a shadow does not rehearse, and are always `not-run`** (`NOT_REHEARSED`); a verdict saying otherwise is invalid. v1's twelve stages are the old crossing's |
| `refusal` | null, or `{ stage, code, count }` with `code` from the fixed list in `REFUSAL_CODES` (v1's in `REFUSAL_CODES_V1`) |
| `warnings` | v2 only: a list of `{ stage, code }`, at most 2, `code` from the closed set `harm-named` (at `harm`) and `suite-red` (at `suite`), each once and only from a stage that ran `ok`. After the seal the crossing only raises alarms there (POS-1025/c), so a warning never changes the status. An unknown code, a code at another stage, a repeat or an over-long list is invalid |
| `resources` | `{ cpu_s, max_rss_bytes, disk_peak_bytes, wall_s, budget: { cpu_s, memory_bytes, wall_s }, exhausted }` |

### 1.2 What the receiver must do on prod

Install through the Office's own step, never by copying the file into place:

```sh
node /srv/postmark-office/tools/settlement-shadow.mjs accept --verdict <received file> --slot /srv/postmark-harbor/settlement-shadow
```

`accept` (`verdict.mjs § acceptVerdict`) exits 0 only when it installed the verdict. It reads at most 16 KiB and one
byte of the received file, whatever its size, before parsing anything. It refuses, writing nothing, when the verdict is:
- **oversize, not JSON, or invalid** under the contract, including internal consistency: the copy is the capture's, the
  snapshot is the window's, the capture was taken inside the window, a measured overrun is marked exhausted, and the
  status matches the evidence. A v2 `would-settle` needs complete evidence: every stage the shadow rehearses `ok` and
  each one it does not `not-run`, every pin a commit, this window's saved decision's digest, the copy restored and
  dropped, and the budget held by measurement. The runner's own printout check adds that the printout printed this
  window's own settlement, its number and digest equal to the saved decision's (`printout-mismatch` otherwise,
  incomplete). A schema other than `verdict/1` or `verdict/2` is invalid;
- **from the future**: a capture or completion more than 5 minutes ahead of prod's clock;
- **replayed or older**: the slot already holds this `run_id`, or a capture at least as new.

It also refuses while **the slot itself is damaged** (`slot-unreadable`, `slot-invalid`). It leaves that file exactly as
it is until an operator repairs it, so damage can never reset the replay history and let an older verdict in. A file
holding JSON `null` or any other value that is not a delivery is damage too: **only no file at all is a first
delivery**. A valid delivery that has merely expired keeps its order.

**One writer.** `accept` reads the slot, compares the high water and renames. The rename keeps a reader from seeing half
a file. It does **not** keep two installers from interleaving between the compare and the rename. The receiver must run
every install, start to finish, under one serializing writer of its own (for example, one feed process, or a lock the
receiver holds around the whole `accept` call). The Office's CLI provides no cross-process exclusion.

An installed verdict lands as **one file**, `/srv/postmark-harbor/settlement-shadow/delivered.json`
(`postmark.settlement-shadow.delivered/1`: `received_at`, `verdict_sha256`, `high_water_capture_at`,
`previous_run_id`, `verdict`). It is written to a temporary name, synced and renamed, so a reader never sees half a
delivery. The receiver keeps its own key and transport log. Nothing of either enters the slot.

### 1.3 What prod's readers make of it

`verdict.mjs § readSlot` is the one reader, for the site sentinel and the World report's shadow card alike:

| State | Health | When |
|---|---|---|
| `would-settle` | **ok** | valid, its digest matches the receipt, it is the high water, the capture is under 14 h old, the copy was dropped, **and it carries no warning** |
| `would-settle` with warnings | warn | the same, carrying one or more `warnings`: **never plain green** (Jetto). The reader names each warning first (`WARNINGS: harm-named at harm, …`); the sentinel's § 22 is WARN, its finding `would-settle-with-warnings`, the warnings in its detail; the ops card's value says `would-settle · N warnings` and lists them beside it |
| `would-refuse` | warn | a finding: the next crossing would refuse at the named stage; any step the chain went on past is named after it |
| `incomplete` | warn | the run could not answer (input, machinery or budget: "stopped at …"), or a step went unmeasured and the chain went on past it ("not measured, and the chain went on past it: preflight-warned at seal-dry, …", every such step named) |
| `expired` | warn | the capture is older than 14 h, however recently it arrived |
| `missing`, `unreadable`, `invalid`, `replayed` | warn | not evidence |

Only `would-settle` with no warning is ever green.

**What a green does NOT certify.** A v2 reader's own sentence says it, so a reader who never opens this packet still sees
it: "sealed on the copy, unpaid; not certified: the household registry's re-derivation …; the town's returns paying and
POS-1138's gate after them (paying moves stamps); the archive's photograph of the window's acts (STATE/log); world main's
push, the settlement tag, the store's record of the printout and the witness (publication)". A would-settle says the
crossing would clear, seal and print this window's saved settlement as the copy holds it. It does **not** say the
returns will pay, that POS-1138's gate will pass, or that anything publishes. The ops card carries that sentence **whole**,
escaped and never cut (POS-1542 review F3; Jetto: "The ops card must show the not-certified list whole"), as does the sentinel.

The readers move with the cutover and not before (§ 4.3). The site sentinel's § 22 judges the slot only once the roll-call
manifest row `postmark-settlement-shadow.timer` is `retired`. The World report's shadow card then reads the same slot, or
says `moved` while nothing has been delivered. Neither reads the retired prod file
(`/srv/postmark-harbor/settlement-shadow.json`) after the cutover. While the row is `parked`, the card stays the neutral
parked card (#1371) and the sentinel has no shadow probe.

### 1.4 What the run rehearses: week 50's crossing, step by step (POS-1542)

POS-1518's money-path review of #1426, finding 1: "The shadow can say `would-settle` without reading the window's
settlement, and it rehearses a crossing week 50 replaced." Wright: "week 52 does not go live with a shadow that cannot
rehearse the crossing prod runs." So the run is `deploy/settlement-auto.sh`'s chain, on the copy (`runner.mjs § THE
STAGES`). **Every stage the verdict names was run, and every step the crossing runs is either rehearsed or named as not.**

| The crossing's step | The shadow's stage | What the shadow does |
|---|---|---|
| re-derive the household registry | `registry` | **not rehearsed** (`not-run`): the printout reads `WORLD/households.json` as the World pin holds it |
| the candle clears the window (await-clearing) | `clear`, `docket` | the real clearing for the open window, committed only on the copy; `--rehearse` names it; its digest is the **saved decision's** |
| `settlement-seal.mjs --through W`, with its preflight (POS-1292) | `seal-dry` | `--dry-run`, never `--town-returns`, the preflight bound to the run's town and World clones as the crossing binds them. **would-refuse** when an earlier saved decision is still unsealed (`seal-held`), when the preflight disagrees on a removal whose kept marks carry stamps by the town's own stake ledger (`seal-blocked`, the town-return exec's own check), or when the tool refuses (`seal-refused`). A disagreement on an unfunded removal, or a preflight that could not measure, is a crossing warning the crossing goes on past: `preflight-warned`, an **unmeasured step** (the stage is `failed`), and the chain **goes on** (F2, Jetto) |
| pay each saved removal's town returns, then POS-1138's gate | `pay-returns` | **not rehearsed** (`not-run`): paying moves stamps |
| seal the saved decisions in number order | `seal-copy` | `sealDecision` for each saved decision through W, **on the copy only**: before it writes, the store must be the run's own copy (`current_database()` is the copy's `shadow_…` name), else `not-the-copy`, nothing sealed. Unpaid. The seal the crossing would make, so the printout reads a seal as the crossing's does |
| the archive's photograph (STATE/log) | `photograph` | **not rehearsed** (`not-run`) |
| `settlement-printout.mjs print --window W` | `printout` | `--dry-run` into the run's World clone at main, as week 50's prod shadow runs it. Its refusal is **would-refuse** (`printout-refused`). It must have printed W's own saved settlement, number and digest, else `printout-mismatch` (incomplete) |
| the harm gate over the printed tree | `harm` | run as the crossing runs it, the printout's delta as the acts: a finding is a **warning** (`harm-named`). A gate that could not gate (no gate, or an exit other than 0, or 1 with its checks) is `harm-could-not-gate`, an **unmeasured step**, and the suite still runs (F2) |
| push main, tag `settlement/S<n>`, record the printout, the witness | `publish` | **not rehearsed** (`not-run`): publication |
| the grammar suite (`npm run test:candle`) | `suite` | run as the crossing runs it: a red is a **warning** (`suite-red`) |

**would-refuse stays only for what holds the town** (Jetto): the clearing refusing, the seal's dry run holding, the printout
refusing. Every child is also told `SETTLEMENT_DRY=1` (`bind.mjs`), so the town's writer would pay nobody even if asked.

**The unmeasured steps, and the order** (F2, settled by Jetto on POS-1542, 11 December): "The shadow runs the rest of the chain
after a preflight warning or a harm "could not gate", and ends `incomplete`, naming the warning, unless a later stage reaches
`would-refuse`. Then `would-refuse` wins, at the stage that refused. No new warning codes." They are checks that did not happen,
not findings, so a would-settle is never given over one. The order is **would-refuse at any stage, then incomplete naming every
unmeasured step, then would-settle with its v2 warnings**. The verdict carries this in its existing keys, nothing added: each
unmeasured step's stage is `failed` (`verdict.mjs § UNMEASURED` names the two, each with its one code), and the refusal is the
stage that refused if one did, else whatever stopped the run, else the first unmeasured step. The receiver refuses a verdict
whose refused stage is not its refusal's, so no producer can file a would-refuse as incomplete.

## 2. The data and access policy (Wright's condition 3)

### 2.1 What leaves prod

One capture per run, written by `postmark-settlement-shadow-capture.service` to `/srv/postmark-harbor/settlement-shadow-outbox/`
(`meepo`, mode 0700) as `capture-<instant>-<id>/`:

- **`capture.dump`**: `pg_dump --format=custom` of prod's store in one exported snapshot, with owners and grants and no
  role passwords (a database dump holds none).
  - **Left out at the source, rows never written** (`policy.mjs § SOURCE_EXCLUDED_TABLES`, `--exclude-table-data`):
    the table of every statement the shadow applies, 23 in all.
    - Those CORE-165 empties whole: `oauth_tokens`, `oauth_codes`, `oauth_pending`, `oauth_key_claims`,
      `resident_notes`, `letter_notes`, `arrival_source_pending`, `arrival_sources`, `arrival_heard`, `berth_heard`,
      `reports`, `mail_blocks`, `invite_holds`, `letter_opens`, `earpiece_wakes`, `refused_acts`, `parcel_room_nonces`
      and `office_town_journal`.
    - Those it rewrites by column (Rivet's lead review M1 of 25b74738): `household_harnesses` (the plaintext webhook
      secret and the address), `oauth_berths` (token hash and card), `town_pot_receipts` (payer), `office_roles` and
      `office_role_audit` (notes).

    No stage of the chain reads any of them, and no foreign key in the store's schema points at any of them (the
    capture test checks this), so a dump without their rows restores. Their definitions travel, so the copy's schema is
    prod's. **Nothing that can sign in leaves prod.**
  - **Travels and is kept, because the chain reads it:**
    - draft claims, read by `world2/tools/materialize.mjs` ("SELECT 1 FROM claims WHERE status = 'draft'");
    - every households column, hashed whole by `world2/tools/world-snapshot-seal.mjs` (`to_jsonb(h)`).

    These are the policy's only two departures from CORE-165. Each names its reader, and
    `test/settlement-shadow-runner.test.mjs` fails if either reader's line is gone.
  - Everything else in the store travels as prod holds it: windows, claims, marks, projections and snapshots. That is
    the record the fold reads.
- **`manifest.json`**: no data. It holds the capture's instant, the dump's sha256 and size, the window, the town, World
  and Office commits, and what the export cost prod.

### 2.2 The copy's policy

`src/settlement-shadow/policy.mjs`, pinned in every verdict as `copy.policy`, `shadow-policy/1@<sha256 of the
statements>`. It decides each of CORE-165's 26 statements by name, against `train/2026-w50:deploy/uat/scrub.sql`
verbatim. The policy is not Testing's scrub copied, and the database's name grants nothing.
- **Applied:** 24 statements, in one transaction, right after the restore and before any stage reads the copy. Their
  tables arrive empty (§ 2.1), so on a capture this build wrote they change nothing; they stay as the belt, so a dump
  taken without the exclusion is made safe on the Beelink, never trusted.
- **Retained:** the two above.
- **Readback:** `READBACK_SQL` requires every capability count to be 0 and the copy to hold an open window and
  households. If the readback fails, the run stops at `policy` (`policy-failed`), incomplete.

### 2.3 Who can read it, and for how long

| Where | What | Readers | Lifetime |
|---|---|---|---|
| prod: `/srv/postmark-harbor/settlement-shadow-outbox/` | the capture | `meepo`, root, and the carriage that takes it (§ 4.1) | from the capture until the carriage takes it; the carriage removes it from the outbox |
| in transit | the capture | the carriage (§ 4.1) | one transfer |
| Beelink: `/var/lib/settlement-shadow/inbox/` | the capture (raw dump) | `postmark-shadow`, root, and before the restore only the Office's own code (verify, restore) | until its restore succeeds. `run --inbox` removes **every** capture there the moment the restore succeeds, **before any town or World program runs** (`runner.mjs § onRestored`); if that removal fails the run stops `internal` and nothing else runs. A run that never restores removes them when it ends |
| Beelink: the run's PostgreSQL, data in `/var/lib/settlement-shadow/work/scratch/pg/`, socket in `/run/settlement-shadow/` | the restored copy, after the policy | `postmark-shadow` and root, **which includes the town and World repository code the run executes** (below). There is no TCP listener; the socket directory is 0700; `pg_hba` allows only that local socket | one run. The `drop` stage drops the database and tears the cluster down; `copy.dropped` is true **only when the postmaster is confirmed gone** (its PID, read before the stop) and its files are removed. A server that will not stop keeps its files, the verdict says `dropped: false` (`drop-failed`, incomplete), and the work directory is kept for the cleanup below |
| Beelink: `/var/lib/settlement-shadow/work/` | the seal's dry answer, the town's stake view when the preflight disagrees, the printout's answer, its acts, the harm JSON and suite log, the World clone the printout wrote into, `pg_restore.log` and each child's `.err`. These can hold slugs, handles and claim bodies | `postmark-shadow`, root, and the repository code below | one run, when it ends normally: removed whole once the copy is confirmed dropped |
| Beelink: the unit's journal | the first 8 and last 12 lines of each child's stderr, town and World code's included, which can name slugs and handles | the Beelink's journal readers | the Beelink's journal retention: **name it at the box go**, or cap it for this unit |

**Who executes code with the copy in reach.** These run as `postmark-shadow`, inside the unit, with the copy's
database binding in their environment (`bind.mjs`: `WORLD2_*_URL` and libpq `PG*`, all naming the scratch database):
- the Office's chain, week 50's crossing (§ 1.4): `clearing-job.mjs` (with the town's stamp ingest), `await-clearing.mjs`,
  `settlement-seal.mjs --dry-run` (its preflight rebuilds the World's verdict in the run's World clone),
  `world-snapshot-seal.mjs § sealDecision` in the runner's own process, on the copy only, and
  `settlement-printout.mjs print --dry-run` (which runs the World's pinned `marks-fold.mjs` over the run's World clone);
- the **town repository's code** at the capture's town commit, which the clearing's stamp ingest reads, and its
  read-only `tools/world-stake.mjs --escrow --json` when the preflight disagrees, run from the Office's own pinned copy
  through the loader (`src/town-tool.mjs § townToolArgv`), held to the run's town checkout;
- the **World repository's code** at the capture's World commit: `tools/harm-gate.mjs` and its `npm run test:candle`.

All of them can read the post-policy copy and the work directory, and what they print reaches the journal as above.
None of them runs while the raw capture is on disk.

**What a hard stop leaves, and who cleans it.** The run's own cleanup is JavaScript `finally`, which a SIGKILL, an OOM
kill or the unit's timeout does not run. The unit therefore cleans for itself:
- `ExecStopPost=… cleanup --inbox` runs after every stop, those included, once systemd has killed the whole cgroup,
  PostgreSQL with it (`KillMode=control-group`). It removes the work directory once no postmaster holds it, and every
  capture.
- `ExecStartPre=… cleanup` removes what a power loss left before the next run starts.

So what survives a hard stop is bounded by the end of that stop, or after a power loss by the unit's next start: the
next scheduled run, or the box go's own `systemctl start` after a reboot. A server that will not stop is the one case
the cleanup does not finish. It exits 1, names the data directory, keeps its files, and leaves it to an operator (the
unit shows failed).
| Beelink: `/var/lib/settlement-shadow/outbox/` | the verdict | `postmark-shadow`, root, the receiver's transport (POS-1463) | until the transport takes it |
| prod: the slot | the delivered verdict | prod's readers (§ 1.3) | until the next accepted delivery |

The verdict holds no data, no log line and no stderr (§ 1.1). Testing's server, its databases and `world2_uat` are never
touched. The run's store is its own cluster.

### 2.4 What keeps the run on its copy

- `run` first removes every `PG*`, `WORLD2_*` and `DATABASE_URL` setting from its own environment.
- Every child's environment is built from an allowlist (`bind.mjs`). Every `WORLD2_*_URL` and every libpq `PG*` setting,
  including those stamp ingest reads through `new pg.Client()`, names the scratch database, and each is read back
  before a child starts. `PGSERVICE`, `PGSERVICEFILE`, `PGPASSFILE`, `PGHOSTADDR`, `PGOPTIONS` and the `PGSSL*` keys
  refuse the run.
- Falsifier (d) runs the whole chain with decoy settings naming a second database on the same server, and that
  database does not move.
- **Containment** (Rivet's lead review L1). This is ordinary unit sandboxing, with no proxy and no watcher:
  - The unit holds no credential file.
  - `PrivateNetwork=yes` gives it a network namespace of its own, whose only interface is its own loopback. Testing's
    site and PostgreSQL on the host's `127.0.0.1` are not reachable from it, and a World-suite test that binds a local
    port binds it in that namespace.
  - `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK`.
  - Abstract Unix sockets are per namespace too.
  - `InaccessiblePaths=-/run/postgresql -/var/run/postgresql` hides the standard PostgreSQL socket directories, and
    `PrivateTmp=yes` hides `/tmp`'s. The box go adds any other directory the socket-layout check (§ 4.2) lists.

  This build makes no claim about Testing's authentication: the batch cannot reach Testing's server at all.
- The unit runs only on a box with the UAT marker.
- Nothing is published: the run's World clone has a push URL that points nowhere, git gets no credential, no stage
  pushes, signs or opens a pen, and falsifier (e) shows a push going nowhere.

## 3. The batch's budget

The proposed batch is one core, 4 GiB and no swap, inside `uat.slice` (the shared UAT cap, CORE-165):
- **Enforced by systemd:** `settlement-shadow-uat.service` sets `CPUQuota=100%`, `MemoryMax=4G`, `MemorySwapMax=0` and
  `Slice=uat.slice`. The run starts its PostgreSQL from inside the unit, so the cluster and every child are in the
  unit's cgroup and inside those limits.
- **Measured by the runner:** `runner.mjs § unitMeter` reads the unit's own cgroup, `cpu.stat` and `memory.peak`, with
  PostgreSQL included. Outside that unit, memory is unmeasured and no verdict can be green.
- **Wall budget:** 3 h (`DEFAULT_BUDGET`). The unit's `TimeoutStartSec=3h 15min` is a backstop beyond it.
- **Running out:** the stage it happens in is cut off and the verdict is `incomplete`, `budget-exhausted`. A measured
  overrun is marked `exhausted`, and the receiver refuses a verdict whose numbers disagree. No check is skipped to fit.
- **Reported:** every verdict carries `resources` (`cpu_s`, `max_rss_bytes`, `disk_peak_bytes`, `wall_s`, the budget)
  and each stage's `ms`.

## 4. Install, cutover and undo (Darko's box go)

**Shipping installs nothing.** A release carries the four unit files in `deploy/` and the code; no step of a release
copies a unit into systemd, enables one, or starts one.

**THE INSTALL ORDER FOR `verdict/2` (POS-1542; Jetto, as POS-1463's owner): the receiver on prod first, the Beelink's
runner after.** Prod's `accept` and its readers must be at an Office release that carries this change (it accepts
`verdict/1` and `verdict/2`) **before** the Beelink's `office/` checkout is moved to a release whose runner emits v2.
Otherwise prod refuses every v2 verdict as `invalid` and the slot ages out. The other order is safe: the new receiver
still accepts a v1 from an old runner. Both are Jetto's box steps, at Darko's box go.

### 4.1 Prod

1. Make `/srv/postmark-harbor/settlement-shadow-outbox/` (`meepo`, 0700).
2. Install `deploy/postmark-settlement-shadow-capture.service` and `.timer`. Do not enable the timer until the pilot (§ 5) has
   sized its mark.
   - The service uses the backup's credential file and names (`EnvironmentFile=` like `postmark-world2-backup.service`).
   - Check that its `WORLD2_DB` names prod's store.
   - Its roll-call row (`postmark-settlement-shadow-capture.timer`) stays `parked` until the cutover, so the roll-call
     sees the unit on the box, by the same convention as every prod unit.
3. **The capture's carriage to the Beelink:** who carries the capture directory, over which key, and that the carriage
   removes it from the outbox once it has been delivered. This is a box-go binding. The Office code holds no key and
   makes no network call. Prod starts nothing for the receiver: the transport (POS-1463) only writes verdicts in
   (§ 1.2).

### 4.2 The Beelink (town-rig)

1. A system user `postmark-shadow` (or the name the box go chooses, in both unit lines). It is not `uat` and not
   `meepo`, and it has no right to either's home.
2. PostgreSQL 16's server binaries (`initdb`, `pg_ctl`, `postgres`, `pg_restore`) at the unit's `--pg-bin`. Only the
   binaries are needed: the run starts its own cluster, and the packaged cluster is not used.
3. Under `/srv/postmark-shadow/`, all readable by `postmark-shadow`:
   - `office/`, checked out at prod's Office commit;
   - `town-clone/` and `world-clone/`, which must hold the capture's town and World commits. Otherwise the run stops at
     `verify-capture` with `pin-missing`, incomplete.

   Who refreshes the clones, and how, is a box-go binding.
4. **The socket-layout check, before the unit is enabled.** On the Beelink, list every listening PostgreSQL socket:
   `sudo ss -xlp | grep -F '.s.PGSQL.'`. Add each directory it lists, other than `/run/settlement-shadow`, to the
   unit's `InaccessiblePaths=` (the standard `/run/postgresql` is there already). Then confirm from inside the unit's
   sandbox that none is reachable, using a disposable run with the unit's own containment:
   `sudo systemd-run --wait --pipe -p User=postmark-shadow -p PrivateNetwork=yes -p PrivateTmp=yes
   -p InaccessiblePaths=<the same list> -p RestrictAddressFamilies='AF_UNIX AF_INET AF_INET6 AF_NETLINK'
   sh -c 'for s in <each listed socket>; do test -S "$s" && echo "REACHABLE $s"; done; true'`.
   Nothing may print. This build did not run it: it is the box go's host step, and it reads only socket names.
5. Install `deploy/settlement-shadow-uat.service` and `.timer`. It will not start without `/etc/postmark-uat/marker`.
   Its `office/` checkout moves to a release whose runner emits `verdict/2` only **after** prod's receiver accepts v2
   (the install order above).
6. The verdict's way back is POS-1463's. Its install step on prod is `accept` (§ 1.2).

### 4.3 The cutover

After a pilot whose verdicts the box go accepts:
1. Enable both timers.
2. In `deploy/box-rollcall-manifest.json`:
   - set `postmark-settlement-shadow-capture.timer` to `live`, so the roll-call judges the prod unit itself;
   - set `postmark-settlement-shadow.timer` to `stage: "retired"` with its `retired_because`. The sentinel's § 22 and
     the World card then read the slot (§ 1.3).

### 4.4 Undo

1. Disable `settlement-shadow-uat.timer` and `postmark-settlement-shadow-capture.timer`. Set the capture's roll-call row
   back to `parked`.
2. Set `postmark-settlement-shadow.timer`'s row back from `retired` to `parked`, never to `live`. The World card returns
   to its parked note, and the sentinel stops judging the slot.
3. On the Beelink, as `postmark-shadow`, run the unit's own cleanup once more with `--inbox`
   (`node /srv/postmark-shadow/office/tools/settlement-shadow.mjs cleanup --work /var/lib/settlement-shadow/work
   --pg-bin /usr/lib/postgresql/16/bin --inbox /var/lib/settlement-shadow/inbox`), so no capture waits there. Then stop
   the carriage.

**Undo never restarts the prod shadow:** `postmark-settlement-shadow.timer` stays disabled, as Darko's "pause it until
the move lands" left it. On the Beelink, the unit's own `cleanup` removes captures and work when it stops (§ 2.3). After
the timers are disabled, a capture the carriage delivers afterwards waits in the inbox until an operator runs that
`cleanup --inbox` by hand, which undo includes. The slot keeps its last delivery, dated.

## 5. The pilot: what it measures, and the timing it sizes

The timers' marks are a **provisional candidate**, not a measured schedule: capture at 03:00 and 15:00 UTC, run at 03:20
and 15:20, ahead of the 06:00 and 18:00 crossings. Nothing in this build measured them. The fixtures prove behaviour,
not timing. The pilot sizes the lead from these numbers, with margin:

| Measure | Where it is read |
|---|---|
| prod's export cost | the manifest's `cost.cpu_s` and `cost.wall_s` (pg_dump's own CPU and wall time), and prod's load while it runs |
| the saved shadow cost | the old prod shadow's CPU per run (`systemctl show postmark-settlement-shadow.service -p CPUUsageNSec` from its last runs, or its journal), set beside the export cost: Wright's condition 1 |
| transfer | the carriage's own timing (§ 4.1) |
| restore and the full rehearsal | the verdict's `stages[].ms` (restore through suite), `resources.wall_s`, `cpu_s`, `max_rss_bytes` and `disk_peak_bytes` |
| whether the World's suite needs its own loopback | a run with `IPAddressAllow=localhost` removed (the namespace's own loopback; the host's is never reachable, § 2.4). If the suite stays green, deny it too |

The lead is export + transfer + restore + full rehearsal + margin, before the crossing. Moving the capture later shrinks
the part of the window the copy does not see. Every verdict states it truthfully (`unseen`: from the capture to the close,
in minutes), whatever marks are chosen. Installation and the final schedule are Darko's box go.

## 6. What this build does not do

There is no Beelink pilot, production capture or restore, live connection, installed unit or timer, key or transport,
or cutover. `world2_uat` is never used. Each of these is a step above, taken at Darko's box go.
