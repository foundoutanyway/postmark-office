// backup-ships-to-s3-or-fails.test.mjs — STAR-118. With the git ship retired,
// the S3 bucket is the backup lane's one off-box route, so the two ways it can
// fail to leave the box must fail the unit, and the one way it can succeed must
// reach `shipped`:
//
//   unset bucket    W2_S3_BUCKET empty: exit 1, the receipt reads failed at
//                   `ship`, and nothing is uploaded
//   failed upload   the upload returns 1: exit 1, failed at `ship`
//   shipped         the upload succeeds: exit 0, the receipt reads `shipped`,
//                   and the night's files went up with LATEST.json last
//
// And since POS-1813 (two nights stopped at `ship` and nothing said why): a failed
// upload is tried twice more; the journal and the receipt name the file, the exit
// code and what aws said, a kill that says nothing included; and the night's sum and
// LATEST.json stay beside the dump, the newest only, to be shipped by hand.
//
// THE PROGRAM UNDER TEST IS THE LANE'S OWN: § 4 to the end of
// deploy/world2-backup.sh, with its own fail(), the real world2-lib.sh (so the
// real w2_ship_s3 and w2_state), and a stub `aws` function. Only the
// stages before § 4 (pg_dump, the base backup, the copies) are stood in by
// their variables.
//
//   node --test test/backup-ships-to-s3-or-fails.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const LANE = readFileSync("deploy/world2-backup.sh", "utf8");
const LIB = resolve("deploy/world2-lib.sh");
const scratch = mkdtempSync(join(tmpdir(), "star118-ship-"));
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });
const posix = (p) => p.replace(/\\/g, "/");
const bash = spawnSync("bash", ["-c", "exit 0"]).status === 0 ? false : "no bash on this machine";

function laneFrom4() {
  const from = LANE.indexOf("\n# ── 4 · off-box");
  assert.ok(from > 0, "deploy/world2-backup.sh has no § 4 off-box stage: it moved and this test measures nothing");
  return LANE.slice(from);
}
function laneFail() {
  const m = LANE.match(/\nfail\(\) \{[\s\S]*?\n\}\n/);
  assert.ok(m, "deploy/world2-backup.sh has no fail(): its one exit path moved");
  return m[0];
}

// `aws s3 cp <src> s3://…` → copy <src> into s3/ and log it (AWS_STUB=ok), or refuse: always (fail), always with a long
// text (long), silently as a killed process does (killed), only the first two times it is given the sum (recovers), or only
// the first time of all, ended by SIGTERM before it says a word (stopped)
const STUB = `#!/bin/bash
echo "$*" >> "$AWS_STUB_LOG"
for a in "$@"; do case "$a" in s3://*|--*|s3|cp) ;; *) src="$a" ;; esac; done
case "$AWS_STUB" in
  fail) echo "stub: upload refused" >&2; exit 1 ;;
  long) for i in 1 2 3 4 5 6 7 8 9 10; do echo "line $i of a very long complaint, with “quotes” and a \\"tail\\" that goes on for a good while yet and then some" >&2; done; echo "the last word" >&2; exit 254 ;;
  killed) exit 137 ;;
  stopped) [ "$(wc -l < "$AWS_STUB_LOG")" -gt 1 ] || { kill -TERM $$; sleep 5; } ;;
  recovers) case "$src" in *.sha256) [ "$(grep -c '\\.sha256 s3://' "$AWS_STUB_LOG")" -gt 2 ] || { echo "stub: Connection reset by peer" >&2; exit 1; } ;; esac ;;
esac
cp "$src" "$AWS_STUB_DIR/"
`;

function run({ bucket, stub, before = () => {} }) {
  const dir = mkdtempSync(join(scratch, "night-"));
  const p = (...s) => posix(join(dir, ...s));
  for (const d of ["bin", "lab", "state", "dumps", "base", "wal", "intake", "s3", "tmp"]) mkdirSync(join(dir, d));
  writeFileSync(join(dir, "bin", "aws"), STUB, { mode: 0o755 });
  writeFileSync(join(dir, "dumps", "world2-20261112T081000Z.dump"), "a custom-format dump\n");
  writeFileSync(join(dir, "intake", "wallets-registrations.jsonl"), '{"act":"register"}\n');
  before(join(dir, "dumps"));
  const harness = join(dir, "harness.sh");
  writeFileSync(harness, [
    "set -uo pipefail",
    `WORLD2_LAB='${p("lab")}'; WORLD2_STATE_DIR='${p("state")}'; WORLD2_ENV_FILE='${p("no-env")}'`,
    `. '${posix(LIB)}'`,
    // the lib's w2_json_escape is python3, which is the box's and never this machine's (CRAFT: no python, ever): the
    // same escape in node, so fail()'s detail is written the same way without it
    `w2_json_escape() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.stringify(s.trim().slice(-600))))'; }`,
    // and if anything in the lane still reached for python, it says so instead of running it
    `python3() { echo "$*" >> '${p("python.log")}'; return 127; }; python() { python3 "$@"; }`,
    // its own TMPDIR, so the ship's staging dir (mktemp -t) is checked for leaks after every run
    `export TMPDIR='${p("tmp")}'`,
    // a function, not a PATH entry: it shadows a real aws on the runner, and a Windows path's drive colon can't split PATH
    `aws() { bash '${p("bin", "aws")}' "$@"; }`,
    `export AWS_STUB='${stub}' AWS_STUB_LOG='${p("aws.log")}' AWS_STUB_DIR='${p("s3")}'`,
    "W2_SHIP_WAITS='0 0'",      // the lane waits 20 and 60 seconds between tries; the test does not
    laneFail(),
    // what §§ 1–3 leave behind on an in-store night
    `DUMPS='${p("dumps")}'; BASEBACKUPS='${p("base")}'; WAL='${p("wal")}'; KEEP_DUMPS=14; KEEP_BASE=3`,
    `STAMP=20261112T081000Z; DB=world2_dev; DUMP='${p("dumps", "world2-20261112T081000Z.dump")}'; DUMP_BYTES=21; TOC_ENTRIES=3`,
    "NOTARY_OFFBOX=ok; NOTARY_LOCAL=abc; NOTARY_PUSHED=abc; BASE_OK=true; BASE_BYTES=1",
    "ROLES_STATUS=in-store; ROLES_SRC=store; ROLES_COPY=''; ROLES_BYTES=0; ROLES_AUDIT=2; ROLES_GRANTS=2",
    `INTAKE_STATUS='"wallets":{"status":"copied","bytes":19}'; INTAKE_UNREAD=''; INTAKE_STAGE='${p("intake")}'`,
    `W2_S3_BUCKET='${bucket}'`,
    laneFrom4(),
  ].join("\n"));
  const r = spawnSync("bash", [harness], { encoding: "utf8" });
  const statePath = join(dir, "state", "backup.json");
  return {
    dir,
    code: r.status,
    stderr: r.stderr,
    state: existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null,
    calls: existsSync(join(dir, "aws.log")) ? readFileSync(join(dir, "aws.log"), "utf8").trim().split("\n") : [],
    uploaded: readdirSync(join(dir, "s3")).sort(),
    leftInTmp: readdirSync(join(dir, "tmp")),
    unshipped: Object.fromEntries(readdirSync(join(dir, "dumps")).filter((f) => f.startsWith("unshipped-")).map((f) => [f, readdirSync(join(dir, "dumps", f)).sort()])),
    inUnshipped: (f) => readFileSync(join(dir, "dumps", "unshipped-20261112T081000Z", f), "utf8"),
    python: existsSync(join(dir, "python.log")),
  };
}

// every night, shipped or failed, leaves no staging dir behind (the EXIT trap removes it), and runs no python here
const noLeak = (r) => {
  assert.deepEqual(r.leftInTmp, [], `the ship's staging dir leaked: ${r.leftInTmp.join(", ")}`);
  assert.equal(r.python, false, "the harnessed lane called python on this machine");
};

test("an unset bucket fails the unit at ship, and nothing goes up", { skip: bash }, () => {
  // the stub would SUCCEED here: a lane without the guard would ship to "s3:///…" and read shipped
  const r = run({ bucket: "", stub: "ok" });
  assert.equal(r.code, 1, `an unset bucket exited ${r.code}: the dump would be on the box alone and the unit green`);
  assert.equal(r.state?.status, "failed");
  assert.equal(r.state?.stage, "ship");
  assert.match(r.state?.detail ?? "", /NOWHERE ELSE/);
  assert.deepEqual(r.calls, [], "the lane called aws with no bucket");
  noLeak(r);
});

test("a failed upload fails the unit at ship", { skip: bash }, () => {
  const r = run({ bucket: "a-bucket", stub: "fail" });
  assert.equal(r.code, 1, `a refused upload exited ${r.code}: the night would read as shipped with nothing off the box`);
  assert.equal(r.state?.status, "failed");
  assert.equal(r.state?.stage, "ship");
  assert.match(r.state?.detail ?? "", /S3 upload to s3:\/\/a-bucket\/world2\/20261112T081000Z failed/);
  // until 31 December 2026 this was one call; POS-1813 tries the same file twice more, and still goes on to no other
  assert.equal(r.calls.length, 3, "one file, three tries");
  assert.equal(new Set(r.calls).size, 1, "the lane went on to another file after a refusal");
  assert.match(r.calls[0], /world2-20261112T081000Z\.dump s3:/);
  assert.deepEqual(r.uploaded, [], "nothing went up, LATEST.json least of all");
  noLeak(r);
});

test("a night that could not ship says which file, the exit code and what aws said, in the journal and the receipt", { skip: bash }, () => {
  const r = run({ bucket: "a-bucket", stub: "fail" });
  const why = /world2-20261112T081000Z\.dump \(exit 1, try 3\): stub: upload refused/;
  assert.match(r.state?.detail ?? "", why);
  assert.match(r.stderr, why);
  // each try is in the journal as it happens
  assert.match(r.stderr, /upload failed: world2-20261112T081000Z\.dump \(exit 1, try 1\): stub: upload refused; trying again in 0s/);
  assert.match(r.stderr, /\(exit 1, try 2\)/);
});

test("an upload that is stopped with a login's session says nothing, is told as a stop, and goes through on the next try", { skip: bash }, () => {
  // what stopped 23 and 31 December: systemd closed meepo's login session and the snap's aws with it, and nothing else of the job
  const r = run({ bucket: "a-bucket", stub: "stopped" });
  assert.equal(r.code, 0, `exited ${r.code}: ${r.stderr.slice(-300)}`);
  assert.equal(r.state?.status, "shipped");
  assert.equal(r.state?.s3, "s3://a-bucket/world2/20261112T081000Z (4 files)");
  assert.match(r.stderr, /upload failed: world2-20261112T081000Z\.dump \(exit 143, ended by SIGTERM, try 1\): aws printed nothing; trying again/);
  assert.doesNotMatch(r.stderr, /memory/);
  assert.equal(r.calls.length, 5, "one more try, for that file alone");
  assert.match(r.calls.at(-1), /LATEST\.json s3:/);
  noLeak(r);
});

test("a killed upload prints nothing, and the exit code and the signal are said", { skip: bash }, () => {
  const r = run({ bucket: "a-bucket", stub: "killed" });
  assert.equal(r.code, 1);
  assert.equal(r.state?.stage, "ship");
  assert.match(r.state?.detail ?? "", /world2-20261112T081000Z\.dump \(exit 137, ended by SIGKILL, try 3\): aws printed nothing — the dump/);
  assert.doesNotMatch(r.state.detail, /memory/, "the receipt says what is known, and guesses at nothing");
  noLeak(r);
});

test("the hand command ships a kept night whole, and refuses one whose dump is gone", { skip: bash }, () => {
  const cmd = /\n    sha256sum -c (unshipped-<stamp>[^\n]*)\\\n([^\n]*?) {2,}#/.exec(readFileSync("deploy/DEPLOY.md", "utf8"));
  assert.ok(cmd, "DEPLOY.md no longer has the command for shipping a kept night by hand");
  const typed = `sha256sum -c ${cmd[1]} ${cmd[2]}`.replaceAll("<stamp>", "20261112T081000Z").replaceAll("<bucket>", "a-bucket");
  for (const gone of [false, true]) {
    const r = run({ bucket: "a-bucket", stub: "fail" }), dumps = join(r.dir, "dumps"), p = (...s) => posix(join(r.dir, ...s));
    if (gone) renameSync(join(dumps, "world2-20261112T081000Z.dump"), join(r.dir, "trimmed.dump"));
    const by = spawnSync("bash", ["-c", `cd '${posix(dumps)}' && . '${posix(LIB)}'; aws() { bash '${p("bin", "aws")}' "$@"; }; export AWS_STUB=ok AWS_STUB_LOG='${p("by-hand.log")}' AWS_STUB_DIR='${p("s3")}'; ${typed}`], { encoding: "utf8" });
    const went = existsSync(join(r.dir, "by-hand.log")) ? readFileSync(join(r.dir, "by-hand.log"), "utf8").trim().split("\n").map((c) => c.split("/").at(-1)) : [];
    if (gone) { assert.notEqual(by.status, 0); assert.deepEqual(went, [], "a night with no dump got a LATEST.json"); continue; }
    assert.equal(by.status, 0, by.stderr);
    assert.deepEqual(went, ["world2-20261112T081000Z.dump", "world2-20261112T081000Z.dump.sha256", "LATEST.json"]);
  }
});

test("a long complaint still leaves the file and the exit code in the receipt, on one line", { skip: bash }, () => {
  const r = run({ bucket: "a-bucket", stub: "long" });
  // (254 is aws's own code for an error it was given back, not a signal)
  assert.match(r.state?.detail ?? "", /world2-20261112T081000Z\.dump \(exit 254, try 3\): .*the last word — the dump is on the box and NOWHERE ELSE/);
  assert.ok(r.state.detail.startsWith("S3 upload to s3://a-bucket/"), `the receipt's start was cut off: ${r.state.detail.slice(0, 60)}`);
  assert.doesNotMatch(r.state.detail, /\n/);
});

test("an upload that fails twice and then goes through recovers by itself, and the night is shipped", { skip: bash }, () => {
  const r = run({ bucket: "a-bucket", stub: "recovers" });
  assert.equal(r.code, 0, `exited ${r.code}: ${r.stderr.slice(-300)}`);
  assert.equal(r.state?.status, "shipped");
  assert.equal(r.state?.s3, "s3://a-bucket/world2/20261112T081000Z (4 files)");
  assert.equal(r.calls.length, 6, "two more tries for the one file, none for the rest");
  assert.match(r.calls.at(-1), /LATEST\.json s3:/, "LATEST.json is still last, after the file that was tried again");
  assert.match(r.stderr, /\.dump\.sha256 \(exit 1, try 2\): stub: Connection reset by peer; trying again/, "and the journal tells of it");
  assert.deepEqual(r.unshipped, {}, "a shipped night keeps no staged folder");
  noLeak(r);
});

test("a night that could not ship keeps its sum and LATEST.json beside the dump, says where, and keeps only the newest", { skip: bash }, () => {
  const older = "unshipped-20261111T081000Z";
  const r = run({ bucket: "a-bucket", stub: "fail", before: (dumps) => {
    mkdirSync(join(dumps, older)); writeFileSync(join(dumps, older, "LATEST.json"), "{}");
    utimesSync(join(dumps, older), new Date("2026-11-11T08:10:00Z"), new Date("2026-11-11T08:10:00Z"));
  } });
  assert.deepEqual(r.unshipped, { "unshipped-20261112T081000Z": ["LATEST.json", "world2-20261112T081000Z.dump.sha256"] });
  assert.match(r.state?.detail ?? "", /its sum and LATEST\.json are in \S*\/dumps\/unshipped-20261112T081000Z$/);
  assert.equal(JSON.parse(r.inUnshipped("LATEST.json")).dump, "s3://a-bucket/world2/20261112T081000Z/world2-20261112T081000Z.dump", "whole, as it would have shipped");
  assert.match(r.inUnshipped("world2-20261112T081000Z.dump.sha256"), /^[0-9a-f]{64} /);
  noLeak(r);
});

test("a good upload reaches shipped, with the night's files up and LATEST.json last", { skip: bash }, () => {
  const r = run({ bucket: "a-bucket", stub: "ok" });
  assert.equal(r.code, 0, `the shipped night exited ${r.code}: ${r.stderr.slice(-300)}`);
  assert.equal(r.state?.status, "shipped");
  assert.equal(r.state?.s3, "s3://a-bucket/world2/20261112T081000Z (4 files)");
  assert.match(r.state?.destination ?? "", /^s3:\/\/a-bucket\/world2\//);
  assert.deepEqual(r.uploaded, ["LATEST.json", "wallets-registrations.jsonl", "world2-20261112T081000Z.dump", "world2-20261112T081000Z.dump.sha256"]);
  // LATEST.json goes LAST, so a night with a LATEST.json is a night whose upload finished (the cold restore reads it so)
  assert.match(r.calls.at(-1), /LATEST\.json s3:\/\/a-bucket\/world2\/20261112T081000Z\/LATEST\.json/);
  assert.ok(r.calls.every((c) => c.startsWith("s3 cp ")), "the lane made an aws call other than s3 cp");
  noLeak(r);
});
