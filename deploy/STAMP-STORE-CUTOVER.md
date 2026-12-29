# The stamp store cutover: parity, activation, the close's dry run, undo (POS-1309)

Darko, 2026-12-08 (POS-1309/b): **"finish the store path."** Every writer of stamp lines lands through the
store, and `STAMP_LINES=store` goes on only after a green mint parity, as its own box step. This page is
the operator's handoff for that step. The code it relies on is the reviewed, deployed release that
carries POS-1309; the bindings (host, store and pen) are Jetto's, and the switch is Darko's go. **Nothing
on this page is run by the build.** The production flag stays off until the step in § 3.

The box's commands below use the existing shapes in [DEPLOY.md § The store mint at the crossing (POS-341,
prod)](DEPLOY.md#the-store-mint-at-the-crossing-the-ferrys-sandbox-then-the-switch-pos-341-prod): steps 1–5
there (the ferry's unit, the index timer, the credential) are already done on prod; this page is its steps
6 and 7, the close, and the undo, for the road POS-1309 finished.

## What changed, and what an operator now does differently

- **Every supported stamp landing goes through the store's seam** (`src/stamp-lines.mjs`
  § `stampedCommit` / `landStamped` / `landPlannedVia`, the mint runner's `--append` and `--prepare`/`--land`):
  the door execs, admission and key changes (`declare`, `join-bind`, `settle-join`, `move-resident`,
  `rekey-household`), the drain and first-idea sweep (`src/town-bridge.mjs`), the keep tick (every
  store-mode candidate lands with `stamp-mint-run.mjs --land`, the welcome and bug-stage lines included),
  the ferry (`deploy/ferry-crossing.sh`: the drain's own landings in the delivery hold, the mint's plan through
  `stamp-mint-run.mjs --land` and each planned stake through `ballot-pass-run.mjs --land` in the landing hold; a
  ledger line none of them carried is refused, never committed raw and never handed to `stamp-land.mjs` under
  the lock), the ballot, award and quest passes, and the monthly close.
- **A town verb run by hand is landed with `tools/stamp-land.mjs`, never `git commit`.** After
  `stamp-mint.mjs --gift`, `epoch-close.mjs --close --retire`, `ballot.mjs --close` or any other town verb that
  writes `WHITE_PAGES/stamp-ledger.md`, under the town lock:
  ```sh
  sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
    /usr/bin/flock -w 300 /srv/postmark-office/town.lock \
    node tools/stamp-land.mjs --clone /srv/postmark-office/town-clone --message "<what the verb did>"
  ```
  It refuses a ledger whose past moved and a ledger the town's pinned verifier reads red, and lands
  nothing then. A bug-stage pass by hand is `tools/bug-stage-plan.mjs --apply --land`.
- **The founding act: never `--commit`.** The town's `tools/founding-act.mjs --execute --commit` makes a
  LOCAL commit of the ledger (not pushed). That is not a supported landing: `stamp-land` compares the disk
  with HEAD, so after it there is nothing to land, and the act's lines reach the store only when a later
  writer happens to catch them up. Run the act **without** `--commit` (its default leaves the lines in the
  working tree), then land them with `tools/stamp-land.mjs` as above, under the same lock:
  ```sh
  #   1. the act, uncommitted (the town's own verb, its own flags; see its header), then
  #   2. node tools/stamp-land.mjs --clone /srv/postmark-office/town-clone --message "founding act: <what it issued>"
  ```
  Every other town verb at the named Town frame writes the file only; none pushes.
- **The switch is never turned on by code.** With `STAMP_LINES` unset every one of these is the plain pen
  commit, exactly as before, and the store is not written.

## 1. Before the switch: read where prod stands (read-only)

Between a :07/:22/:37/:52 keep tick and the next, as DEPLOY.md's step 6 says:
```sh
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
  node world2/tools/stamp-lines.mjs --verify --clone /srv/postmark-office/town-clone
#   expect (today): RED, "export: N line(s) past the store's M (the store is behind its export: run stamp-lines.mjs --sync)"
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
  node tools/month-close.mjs plan --month <the month just ended> --date <a date on or after the 1st>
#   expect, with the switch unset: refused, store-not-on (the close never takes the plain-Git road)
```
A store that is **not** a prefix of its export (a line that differs, a gap, a line the export lost) is a
stop: report it on POS-1309 and reconcile nothing.

## 2. Parity: the gate (DEPLOY.md step 6)

The chain recorded, proved, and the mint's parity over prod's populated inputs: the commands are
DEPLOY.md step 6's, in its order (`--sync` under the town lock, `--verify`, then
`stamp-mint-parity.mjs`). The `--sync` is the one-time fill of the lines the store is behind: it records
the EXISTING signed lines from the export (each seal recomputed, each signature checked) and appends,
signs and pays nothing. It is a store write, so it waits on the same go as the switch.

Green is all three: `--verify` green, and parity exit 0 with `ledger : store N, file N` and no difference in
the key base, the deliveries, the replay or the quest folds. **A difference is a STOP:** it is reported,
never reconciled to obtain a green, and no reward, cap, identity or verifier rule is changed for it.

The same road was rehearsed from prod's shape (the switch unset, the store a valid prefix behind its export
in prod's proportion) by the stamp sandbox on Actions: `tools/stamp-sandbox.mjs`, steps S0, 00 and A0
(the `stamp sandbox` check on the PR; label `stamp-sandbox`).

## 3. Activation: the switch (DEPLOY.md step 7)

Darko's go, on a day steps 1 and 2 are green. The commands are DEPLOY.md step 7's (the backup, the one
line `STAMP_LINES=store`, the office's restart). Then the proving reads, besides step 7's own:

```sh
# the keep tick's receipt: its candidate landed through the store, with no sync refusal
journalctl -u postmark-office-keep.service --since -20min --no-pager | grep -E 'landed .* decided from the store|nothing past the plan'
# after the next crossing: the store's head IS the export's, with no catch-up
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
  node world2/tools/stamp-lines.mjs --verify --clone /srv/postmark-office/town-clone      # expect: green
# and no landing that went around the store
journalctl -u postmark-office.service -u postmark-office-keep.service -u postmark-ferry.service --since <the switch> --no-pager | grep -c 'LANDED, NOT RECORDED'   # expect: 0
```

## 4. The close's dry run on prod's own configuration

`tools/month-close.mjs plan` reads, derives and fingerprints; it appends, pushes and signs nothing and
loads no key. Run it on prod's own settings, as the recurring calendar's rehearsal on the 24th does:
```sh
sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
  node tools/month-close.mjs plan --month 2026-12 --date 2027-01-01
```
- **Before the month ends** (the 24th), the only refusals may be the calendar's: `month-not-ended` and
  `date-in-future`. Any other refusal is a blocker to clear before the 1st: `store-not-on` (the switch is
  off), `store-unverified` or `store-unreachable` (§ 1 and § 2), `ledger-unsettled` (the town's verifier
  is red), `clone-dirty`, `provisional-unreadable`, `town-pin-mismatch`.
- **If a pot is to be retired this month, retire it before the plan and the apply below** (CORE-307;
  Darko, 2026-12-18: "retire happens at a close"). A pot closes once a month and this command never retires
  one, so if it closes the pot first, the retirement waits a month. Retiring is the town's own act, on or
  after the 1st, by the founder's word, landed as any town verb run by hand is (above):
  ```sh
  # 1. the dry run: read what it would write
  sudo -u meepo node /srv/postmark-office/town-clone/tools/epoch-close.mjs --close --retire --pot <pot> --epoch <the month just ended> --date <today> --dry-run
  # 2. the act and its landing, under one hold of the town lock
  sudo systemd-run --uid=meepo -p EnvironmentFile=/etc/postmark-office.env -p WorkingDirectory=/srv/postmark-office --pipe --wait \
    /usr/bin/flock -w 300 /srv/postmark-office/town.lock \
    /bin/sh -c 'node town-clone/tools/epoch-close.mjs --close --retire --pot <pot> --epoch <the month just ended> --date <today> --key stamp-key.pem && node tools/stamp-land.mjs --clone /srv/postmark-office/town-clone --message "retire <pot> at its <the month just ended> close"'
  ```
  A refused act lands nothing. **If the act passes and `stamp-land` says `NOT LANDED`, or `FATAL` (the store can't be reached), finish it before the next
  crossing** (00:00 and 12:00 UTC): a crossing starts by putting the clone back to its last commit, so the retirement would be
  gone without a word. Until then every stake is refused. Read the reason, then look at the ledger in the clone:
  `sudo -u meepo git -C /srv/postmark-office/town-clone status --short`.
  - **The ledger is changed:** the act's lines are still there. Clear the reason, then run `stamp-land` alone, by the locked
    command at the top of this page. Don't run the act again over them: the town refuses it, as already closed.
  - **Nothing is changed:** the lines were put back. Clear the reason, then run the whole command again.

  Once it has landed, the plan reads that pot `already-complete`. Give it no Starforge attestation that month: the plan
  refuses one on a pot already closed.
- **When the town refuses the retirement.** It writes nothing, and says which of these it is:
  - `has nothing to close`: no stake is in the pot and no gift waits for a close, so it can't retire this month. Leave its
    file open and retire it after a month that brings a stake or a gift. Or, on the founder's word, close its file without a
    retirement: nothing is waiting in it. It then reads `closed`, not `retired`.
  - `has rolled $N of the $M its close needs`: an elastic pot under its floor closes no month, and so can't retire in one.
    Leave its file open and retire it once what it has gathered since its last close reaches the floor. Don't close its
    file instead: the town closes only an open pot, so its stakes would stay in it.
- **Leave a retired pot's file open; close the file later.** The town retires and closes a monthly pot only
  while its file says `open`. A file closed too early leaves the staying stakes in the pot, and leaves any
  payment still on its way with no close to answer it. Close the file once a plan reads the pot `empty`
  and no payment to it is still on its way. **First open its page on the site, `/fund/<pot>/`, and check that it says
  RETIRED.** If the site's data step has failed, the old page still has its pay buttons, and a gift made there after the
  file closes is charged and not recorded. A late payment closes in the ordinary way, at 0 holo. Once the
  file is closed, every door refuses a payment to that pot, and the pot's reads say it takes no more dollars.
- **Never close an older month after a newer one, once a stake is staying.** A close for a month before
  the stake choice's first one (`ECONOMY-DIALS.json` § `law_side.keeping.stake_choices.from_epoch`) follows
  the old rule: it sends every stake home, the staying ones too, and the town's verifier accepts it. If an
  older month was missed, leave it unclosed and report it.
- **Leave Starforge's attestation out for a pot whose every stake stays and which has no receipts to settle.**
  That pot has nothing to close, and an attestation on it is refused `attested-empty-pot`, which refuses the
  whole plan: no pot closes that month. Without it, the pot is skipped as `empty` and the others close. What
  is lost: Starforge's dollars for that pot that month never reach the public record. One stake that comes
  home, or one receipt, and the pot closes with its attestation as usual. This line goes once the close can
  record an attestation on such a pot.
- **On or after the 1st,** the plan prints each keeping pot's rows and a fingerprint. The apply is a
  separate invocation bound to that fingerprint (`apply … --fingerprint <hex>`), and it refuses
  `plan-changed` if any input moved since the review: run a fresh plan and review again. A stop after a
  landed pot (`partial`, exit 11) is finished by a NEW dry run, which reads the landed pot
  `already-complete`, and its apply. Rehearsed in the stamp sandbox, steps 25a–25c.

## 5. The one window: Git landed, the store did not record

A landing whose push reached the town and whose store transaction then failed is its own outcome, never
a success and never a refusal (`src/stamp-lines.mjs` § `landedNotRecorded`). The act **happened**: do not
run it again, which would append and pay it twice. How it reads:

The act's own answer carries `unrecorded: { code: "landed-unrecorded", commit, defect, hint }` (CONTRACT.md §
writer answers). Where it reads, by the boundary that answers:

| where | what it says |
|---|---|
| any journal | `[stamp-lines] LANDED, NOT RECORDED: commit <sha> is the act's, …` |
| the act completed in Git (the act's own answer, 200, plus `unrecorded`) | the ops desk's gift (`/ops/gift`); the keeping stake, the world-mark stake and unstake, the post stake and unstake, the parcel room (their doors pass the exec's answer through); the town's return (the settlement's receipt); the join and declare doors; settle-join and the settle pass (`[settle-pass] … LANDED, NOT RECORDED`) |
| a payment's receipt (`fund-exec`) | its receipt plus `unrecorded`; `/fund` answers its receipt and amounts with `recorded: false`, `landed: true`, `unrecorded` and a `recorded_note` (verified, in the ledger at this commit; do not verify it again); the card, PayPal and USDC watchers journal it, print `LANDED, NOT RECORDED` and retire the witness as for any landed receipt; the ledger's ref uniqueness still refuses a second recording |
| the act and its office record land in one store transaction (the ballot stake, a staked event's post or cancellation) | still 200, never a 503: `recorded: false`, `landed: true`, the `commit`, `unrecorded` and a `note` that the stake **landed in the town's ledger and the office has not recorded it**, do not repeat it; never the rolled-back record's own fields (a stake's `act_id`/`choice`, an event's view). The vote is recorded by `tools/ballots-backfill.mjs`; an event's record is the operator's reconciliation. The mail ballot pass prints `LANDED, NOT RECORDED <letter>` and never holds it for re-reading |
| `stamp-mint-run.mjs`, `stamp-land.mjs`, `rekey-household.mjs`, `move-resident.mjs`, `bug-stage-plan.mjs --land`, `post-award-plan.mjs`, `quest-pay-plan.mjs`, `convert-idea-marks.mjs` | exit **5** and `LANDED, NOT RECORDED` |
| the keep tick | receipt `sync refused unconfirmed` (kept even after its recovery sync records the lines) and `mint catch-up LANDED, NOT RECORDED (non-fatal)` in its log; the mint pass stays non-fatal, so the tick's exit is 0 as for any mint failure |
| the ferry | the mint runner's exit 5 stops the crossing there with `[ferry] the crossing's mint LANDED, NOT RECORDED` (its commit stays; nothing is minted again); a planned stake's B is `[ballot-pass] LANDED, NOT RECORDED <letter>`, the crossing goes on and the items after it wait; the next stamped write or the crossing's `stamp-lines --sync` records the lines |
| the drain | `stamp_unrecorded` in its answer |
| the monthly close | `reconciliation-required`, exit 12 |

Recovery records the existing signed suffix, never re-appends or repays it: `stamp-lines.mjs --verify`
(it names the lines past the store), then `--sync` under the town lock (DEPLOY.md step 6's command), then
`--verify` green. The next stamped write or mint also records them first. A refusal before Git (a push that
could not land, a store that refused) wrote nothing anywhere and is a refusal as before.

## 6. Undo

DEPLOY.md's **Rollback**: delete the `STAMP_LINES=store` line (or restore the backup) and restart the office;
the ferry, keep tick and ingest read the line at their next run. Restore the previous reviewed release to
undo the code. Undo never erases a ledger line or a `stamp_lines` row, and it restores the readiness gap
too: with the switch off the store falls behind again with every landing, and the monthly close refuses
`store-not-on` until § 2 and § 3 are done again.
