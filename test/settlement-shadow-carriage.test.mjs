// settlement-shadow-carriage.test.mjs: THE SETTLEMENT SHADOW'S CARRIAGE, BOTH ENDS (POS-1463, for POS-1446's box go).
//
//   node --test test/settlement-shadow-carriage.test.mjs
//
// deploy/settlement-shadow/carriage-lib.mjs is what runs behind the forced commands of two ssh keys and on the Beelink:
//   RECEIVE  prod, the verdict key: at most 16 KiB on stdin, installed only through the Office's own `accept`, under ONE lock
//   CARRY    prod, the capture key: `latest`, `fetch <id>`, `remove <id>` and nothing else
//   EXPIRE   prod: the staging bound, 14 h from the capture's instant
//   PULL     town-rig: latest, fetch, verify against the manifest, and only on a match remove prod's copy
//   SEND     town-rig: each verdict to the receive key, deleted from the outbox only on exit 0
//
// WHAT RUNS FOR REAL AND WHAT IS STUBBED. Real: the Office's own `tools/settlement-shadow.mjs accept` (the receive tests install a
// composed verdict into a temp slot and a replay is refused by accept itself), manifest.mjs's own buildManifest/captureId/
// fileDigest (every capture fixture is the writer's own manifest), tar, and, on Linux, flock and takeCapture. Stubbed: ssh
// (the boundary: a function that calls the real CARRY in-process, or a program of the test's own where `ssh` goes), and in
// the concurrency tests an `accept` that sleeps and traces. Nothing here reaches a network, a box or a real slot.
//
// THE CAN-FAIL FLIPS (each was struck once and the named test went red): let receive run accept without the lock (the
// serialization test); let pull send `remove` before it verifies, or skip the sha256 compare (the mismatch rows);
// let carry's id check accept a path (the verb table); drop the oversize bound (the oversize test); delete a verdict on any
// exit (the send table); drop the 14 h bound (the expiry table).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync,
  utimesSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { buildManifest, captureId, DUMP_FILE, MANIFEST_FILE } from "../src/settlement-shadow/manifest.mjs";
import { composeVerdict, MAX_AGE_MS, MAX_VERDICT_BYTES, NOT_REHEARSED, STAGES } from "../src/settlement-shadow/verdict.mjs";
import {
  carry, DEFAULTS, expire, listPublished, lockArgv, main, makeSsh, parseVerb, PUBLISHED_ID, publishedName, pull, readBounded,
  receive, resolvePublished, send, sha256hex, sshArgs, tarExtractArgs, verifyCaptureDir,
} from "../deploy/settlement-shadow/carriage-lib.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = join(OFFICE, "deploy", "settlement-shadow");
const scratch = tempDir("shadow-carriage-");
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });
let seq = 0;
const fresh = (what) => { const d = join(scratch, `${what}-${++seq}`); mkdirSync(d, { recursive: true }); return d; };
const H = 3600 * 1000;

// ── fixtures ──────────────────────────────────────────────────────────────────

/** A published capture in `outbox`, written the way capture.mjs § takeCapture writes it (the writer's own manifest builder and name). */
async function publish(outbox, { at = new Date(Date.now() - H).toISOString(), dump = `dump bytes ${++seq}` } = {}) {
  mkdirSync(outbox, { recursive: true });
  const staging = join(outbox, `.capture-staging-test-${++seq}`);
  mkdirSync(staging);
  writeFileSync(join(staging, DUMP_FILE), dump);
  const manifest = await buildManifest({
    capturedAt: at, dumpPath: join(staging, DUMP_FILE),
    window: { id: 401, opens_at: new Date(Date.parse(at) - 6 * H).toISOString(), closes_at: new Date(Date.parse(at) + 3 * H).toISOString() },
    pins: { office: "1".repeat(40), town: "3".repeat(40), world: "2".repeat(40) }, cost: { cpu_s: 1.5, wall_s: 2.5 },
  });
  writeFileSync(join(staging, MANIFEST_FILE), `${JSON.stringify(manifest, null, 1)}\n`);
  const dir = join(outbox, `capture-${manifest.captured_at.replace(/[-:.]/g, "")}-${manifest.id.slice(0, 12)}`);
  renameSync(staging, dir);
  return { id: basename(dir), dir, manifest };
}

const sink = () => { const lines = []; const f = (s) => lines.push(String(s)); f.lines = lines; return f; };
const readLog = (file) => (existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n") : []);

/** A valid verdict (composed by the Office's own composer) whose instants are relative to now, for the real `accept`. */
function validVerdict({ run = "a".repeat(32), captureMinutesAgo = 30 } = {}) {
  const T = Date.now(), iso = (ms) => new Date(T + ms).toISOString(), M = 60_000;
  const h = (c) => c.repeat(64), c40 = (c) => c.repeat(40);
  return composeVerdict({
    run_id: run,
    window: { id: 401, opens_at: iso(-6 * H), closes_at: iso(5 * H) },
    capture: { id: h("c"), at: iso(-captureMinutesAgo * M), dump_sha256: h("d"), dump_bytes: 123456, manifest_sha256: h("e"), cost: { cpu_s: 42.5, wall_s: 61 } },
    copy: { capture_id: h("c"), restored_at: iso(-(captureMinutesAgo - 5) * M), policy: `shadow-policy/1@${h("f")}`, dropped: true },
    pins: { office: c40("1"), world: c40("2"), town: c40("3"), law: c40("4") },
    snapshot: { window_id: 401, digest: h("5") },
    started_at: iso(-(captureMinutesAgo - 2) * M), completed_at: iso(-2 * M),
    // verdict/2 (POS-1542): the crossing's steps a shadow does not rehearse are always `not-run`
    stages: STAGES.map((name) => ({ name, outcome: Object.hasOwn(NOT_REHEARSED, name) ? "not-run" : "ok", ms: 1000 })), refusal: null,
    resources: { cpu_s: 1800, max_rss_bytes: 2_000_000_000, disk_peak_bytes: 5_000_000_000, wall_s: 2280,
      budget: { cpu_s: 3600, memory_bytes: 4 * 1024 ** 3, wall_s: 3 * 3600 }, exhausted: false },
  });
}

/** A stand-in for the Office: tools/settlement-shadow.mjs whose `accept` traces its own start and end around a 300 ms sleep. */
function stubOffice() {
  const office = fresh("office");
  mkdirSync(join(office, "tools"));
  writeFileSync(join(office, "tools", "settlement-shadow.mjs"), [
    'import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";',
    "const a = process.argv.slice(2);",
    "const val = (n) => a[a.indexOf(n) + 1];",
    'const file = val("--verdict"), slot = val("--slot");',
    "const bytes = readFileSync(file);",
    'appendFileSync(slot + "/argv.log", JSON.stringify({ a, existed: existsSync(file), size: bytes.length }) + "\\n");',
    'appendFileSync(slot + "/trace.log", "enter " + Date.now() + "\\n");',
    "await new Promise((r) => setTimeout(r, 300));",
    'writeFileSync(slot + "/last-verdict.json", bytes);',
    'appendFileSync(slot + "/trace.log", "exit " + Date.now() + "\\n");',
    'process.exit(bytes.toString().includes("REFUSE") ? 1 : 0);',
  ].join("\n"));
  return office;
}

/** A lock for the tests: the real flock where there is one, else a stand-in that holds one exclusive file around the command. */
const HAS_FLOCK = spawnSync("flock", ["--version"], { stdio: "ignore" }).status === 0;
const STAND_IN_LOCK = join(fresh("lockprog"), "lock.mjs");
writeFileSync(STAND_IN_LOCK, [
  'import { openSync, closeSync, unlinkSync } from "node:fs";',
  'import { spawnSync } from "node:child_process";',
  "const [lock, ...cmd] = process.argv.slice(2);",
  'const held = lock + ".held";',
  "const t0 = Date.now();",
  "let fd;",
  "for (;;) {",
  '  try { fd = openSync(held, "wx"); break; } catch (e) { if (e.code !== "EEXIST") throw e; if (Date.now() - t0 > 30000) process.exit(75); await new Promise((r) => setTimeout(r, 20)); }',
  "}",
  'try { const r = spawnSync(cmd[0], cmd.slice(1), { stdio: "inherit" }); process.exitCode = r.status ?? 1; } finally { closeSync(fd); unlinkSync(held); }',
].join("\n"));
const PASS_THROUGH = join(fresh("lockprog"), "nolock.mjs");
writeFileSync(PASS_THROUGH, [
  'import { spawnSync } from "node:child_process";',
  "const [, ...cmd] = process.argv.slice(2);",
  'const r = spawnSync(cmd[0], cmd.slice(1), { stdio: "inherit" });',
  "process.exitCode = r.status ?? 1;",
].join("\n"));
const testLock = (lockFile) => (HAS_FLOCK ? lockArgv(lockFile) : [process.execPath, STAND_IN_LOCK, lockFile]);
const noLock = (lockFile) => [process.execPath, PASS_THROUGH, lockFile];

/** A receive call with its own slot, temp and log, over `bytes`. */
function receiveEnv(office = stubOffice()) {
  const slot = fresh("slot"), tmp = fresh("tmp"), logFile = join(fresh("log"), "receive.log"), lock = join(fresh("lock"), "accept.lock");
  return { office, slot, tmp, logFile, lock, err: sink() };
}
const callReceive = (e, bytes, over = {}) => receive({ stdin: Readable.from([bytes]), office: e.office, slot: e.slot, lock: e.lock, logFile: e.logFile, tmp: e.tmp,
  lockCmd: testLock(e.lock), err: e.err, now: () => new Date("2026-12-09T12:00:00.000Z"), ...over });

// ── RECEIVE ───────────────────────────────────────────────────────────────────

test("RECEIVE: a valid verdict is installed through the Office's own accept, its temp file is gone, and the log holds run_id, digest, exit and time only", async () => {
  const e = receiveEnv(OFFICE);
  const bytes = Buffer.from(`${JSON.stringify(validVerdict())}\n`);
  const code = await callReceive(e, bytes);
  assert.equal(code, 0, `accept refused a valid verdict: ${e.err.lines.join(" | ")}`);
  const delivered = JSON.parse(readFileSync(join(e.slot, "delivered.json"), "utf8"));
  assert.equal(delivered.schema, "postmark.settlement-shadow.delivered/1");
  assert.equal(delivered.verdict.run_id, "a".repeat(32));
  assert.deepEqual(readdirSync(e.tmp), [], "the temp file (and its directory) must be gone after the call");
  assert.deepEqual(readLog(e.logFile), [`2026-12-09T12:00:00.000Z run_id=${"a".repeat(32)} verdict_sha256=${sha256hex(bytes)} exit=0`]);
});

test("RECEIVE: a replay is refused by accept itself (exit 1), the installed slot is left byte for byte, and the refusal is logged", async () => {
  const e = receiveEnv(OFFICE);
  const bytes = Buffer.from(`${JSON.stringify(validVerdict())}\n`);
  assert.equal(await callReceive(e, bytes), 0, "the control: the first delivery installs");
  const before = readFileSync(join(e.slot, "delivered.json"));
  assert.equal(await callReceive(e, bytes), 1, "the same run_id again is a replay");
  assert.deepEqual(readFileSync(join(e.slot, "delivered.json")), before, "a refused replay must not touch the slot");
  assert.deepEqual(readLog(e.logFile).map((l) => l.split(" ").pop()), ["exit=0", "exit=1"]);
  const older = Buffer.from(JSON.stringify(validVerdict({ run: "b".repeat(32), captureMinutesAgo: 90 })));
  assert.equal(await callReceive(e, older), 1, "an older capture than the slot's high water is refused too");
});

test("RECEIVE: more than 16 KiB is refused before any temp file is made and accept never runs; exactly 16 KiB goes through (the bound's both sides)", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  const big = Buffer.alloc(MAX_VERDICT_BYTES + 1, 0x20);
  assert.equal(await callReceive(e, big), 1);
  assert.equal(existsSync(join(e.slot, "argv.log")), false, "accept must not run over an oversize input");
  assert.deepEqual(readdirSync(e.tmp), [], "no temp file for an oversize input");
  assert.ok(e.err.lines.some((l) => l.includes("oversize")), `the refusal names itself: ${e.err.lines.join(" | ")}`);
  assert.match(readLog(e.logFile)[0], / run_id=- verdict_sha256=- exit=1$/);
  const exact = Buffer.alloc(MAX_VERDICT_BYTES, 0x20);
  assert.equal(await callReceive(e, exact), 0, "the control: exactly the limit is not oversize");
  assert.equal(JSON.parse(readFileSync(join(e.slot, "argv.log"), "utf8").trim()).size, MAX_VERDICT_BYTES, "accept saw every byte of it");
});

test("RECEIVE: accept is called as `accept --verdict <tmp> --slot <slot>`, the temp file existed for it, and a client's SSH_ORIGINAL_COMMAND is never read", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  const marker = join(fresh("marker"), "pwned");
  const was = process.env.SSH_ORIGINAL_COMMAND;
  process.env.SSH_ORIGINAL_COMMAND = `node -e "require('fs').writeFileSync('${marker.replace(/\\/g, "/")}','x')"; echo accept`;
  try { assert.equal(await callReceive(e, Buffer.from("{}")), 0); } finally { if (was === undefined) delete process.env.SSH_ORIGINAL_COMMAND; else process.env.SSH_ORIGINAL_COMMAND = was; }
  assert.equal(existsSync(marker), false, "what the client asked for must not run");
  const call = JSON.parse(readFileSync(join(e.slot, "argv.log"), "utf8").trim());
  assert.equal(call.existed, true, "the verdict file must exist while accept runs");
  assert.equal(call.a.length, 5);
  assert.deepEqual([call.a[0], call.a[1], call.a[3], call.a[4]], ["accept", "--verdict", "--slot", e.slot]);
  assert.ok(call.a[2].startsWith(e.tmp), "the verdict is read from a fresh file under the receive's own temp directory");
  assert.equal(existsSync(call.a[2]), false, "and is gone afterwards");
});

test("RECEIVE: two concurrent calls are serialized by ONE lock around the whole accept: enter, exit, enter, exit", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  const both = await Promise.all([callReceive(e, Buffer.from("one"), { logFile: join(fresh("log"), "a.log") }), callReceive(e, Buffer.from("two"), { logFile: join(fresh("log"), "b.log") })]);
  assert.deepEqual(both, [0, 0]);
  const trace = readFileSync(join(e.slot, "trace.log"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]);
  assert.deepEqual(trace, ["enter", "exit", "enter", "exit"], "a second accept started before the first had finished");
});

test("RECEIVE (control for the lock test): with no lock the same two calls DO overlap, so the harness can see the failure the lock prevents", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  const call = (b) => callReceive(e, Buffer.from(b), { lockCmd: noLock(e.lock), logFile: join(fresh("log"), `${b}.log`) });
  await Promise.all([call("one"), call("two")]);
  const trace = readFileSync(join(e.slot, "trace.log"), "utf8").trim().split("\n").map((l) => l.split(" ")[0]);
  assert.deepEqual(trace, ["enter", "enter", "exit", "exit"], "without the lock the two accepts interleave");
});

test("RECEIVE: the lock is `flock -E 75 -w 30 <lock>`, so a timeout (75) is told from accept's refusal (1), and the defaults are the box packet's own paths", () => {
  assert.deepEqual(lockArgv("/run/lock/settlement-shadow-accept.lock"), ["flock", "-E", "75", "-w", "30", "/run/lock/settlement-shadow-accept.lock"]);
  // the binding's paths, as the box packet and POS-1446's bindings name them (a text pin of the binding, not a reader of it)
  assert.deepEqual({ ...DEFAULTS }, {
    office: "/srv/postmark-office", slot: "/srv/postmark-harbor/settlement-shadow", lock: "/run/lock/settlement-shadow-accept.lock",
    receiveLog: "/var/log/settlement-shadow-receive.log", outbox: "/srv/postmark-harbor/settlement-shadow-outbox", carryLog: "/var/log/settlement-shadow-carry.log",
  });
});

test("RECEIVE: a run_id that is not 32 hex never reaches the log (a client cannot write a line of its own into it)", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  await callReceive(e, Buffer.from(JSON.stringify({ run_id: "x\n2026-12-09T00:00:00.000Z run_id=forged exit=0" })));
  const lines = readLog(e.logFile);
  assert.equal(lines.length, 1);
  assert.match(lines[0], / run_id=- verdict_sha256=[0-9a-f]{64} exit=0$/);
});

test("RECEIVE: readBounded keeps at most limit bytes and says when there were more", async () => {
  assert.deepEqual((await readBounded(Readable.from([Buffer.alloc(10, 1)]), 10)).over, false);
  const r = await readBounded(Readable.from([Buffer.alloc(6, 1), Buffer.alloc(6, 2)]), 10);
  assert.equal(r.over, true);
  assert.equal(r.buf.length, 10);
});

test("RECEIVE (launcher, flock on PATH): the real launcher entry runs end to end on the admin's arguments, and a client's argument-looking stdin changes nothing",
  { skip: HAS_FLOCK ? false : "needs flock on PATH; the library's call is proved above and flock itself on CI" }, async () => {
    const e = receiveEnv();
    mkdirSync(e.slot, { recursive: true });
    const r = spawnSync(process.execPath, [join(DEPLOY, "settlement-shadow-receive.mjs"), "--office", e.office, "--slot", e.slot, "--lock", e.lock, "--log", e.logFile],
      { input: Buffer.from("--slot /etc"), encoding: "utf8", env: { ...process.env, TMPDIR: e.tmp, TEMP: e.tmp, TMP: e.tmp } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(e.slot, "last-verdict.json"), "utf8"), "--slot /etc");
    assert.equal(readLog(e.logFile).length, 1);
  });

// ── CARRY ─────────────────────────────────────────────────────────────────────

const ID = "capture-20261209T030000123Z-0123456789ab";

test("CARRY: the verb table, whole: exactly three verbs and one published id; everything else is refused with its reason", () => {
  const ok = (verb, id) => ({ ok: true, verb, ...(id ? { id } : {}) });
  const no = (reason) => ({ ok: false, reason });
  const table = [
    ["latest", ok("latest")], [`fetch ${ID}`, ok("fetch", ID)], [`remove ${ID}`, ok("remove", ID)],
    [undefined, no("no-command")], ["", no("no-command")], ["latest extra", no("unknown-verb")], ["latest ", no("unknown-verb")], [" latest", no("unknown-verb")],
    ["LATEST", no("unknown-verb")], ["put x", no("unknown-verb")], ["ls", no("unknown-verb")], ["fetch", no("no-id")], ["fetch ", no("bad-id")],
    ["fetch ../etc/passwd", no("bad-id")], ["fetch /etc/passwd", no("bad-id")], [`fetch ${ID}/../..`, no("bad-id")], [`fetch ${ID}\n`, no("bad-id")],
    [`fetch ${ID} ${ID}`, no("bad-id")], [`fetch  ${ID}`, no("bad-id")], [`remove ${ID};rm -rf /`, no("bad-id")], ["remove *", no("bad-id")],
    ["remove .capture-staging-1-2", no("bad-id")], ["fetch capture-20261209T030000123Z-0123456789AB", no("bad-id")], ["fetch capture-20261209T030000Z-0123456789ab", no("bad-id")],
    [`fetch ..${"/"}${ID}`, no("bad-id")], [`fetch ${ID}\0`, no("bad-id")],
  ];
  assert.deepEqual(table.map(([cmd]) => parseVerb(cmd)), table.map(([, want]) => want));
});

test("CARRY: the published-id pattern is the one the capture's own writer produces, for any instant (millisecond digits included)", async () => {
  const outbox = fresh("outbox");
  for (const at of ["2026-12-09T03:00:00.000Z", "2026-12-09T15:00:00.010Z", "2027-01-01T00:00:00.999Z"]) {
    const c = await publish(outbox, { at });
    assert.ok(PUBLISHED_ID.test(c.id), `${c.id} must match the carriage's pattern`);
    assert.equal(publishedName(c.manifest), c.id, "and the pull's name for a manifest is the writer's name");
  }
});

test("CARRY: `latest` is the newest PUBLISHED capture: staging, an incomplete directory and other names are never listed; none published prints nothing", async () => {
  const outbox = fresh("outbox"), logFile = join(fresh("log"), "carry.log");
  const run = async (command) => { const out = new PassThrough(); let text = ""; out.on("data", (d) => { text += d; }); const code = await carry({ command, root: outbox, logFile, stdout: out, err: sink() }); return { code, text }; };
  assert.deepEqual(await run("latest"), { code: 0, text: "" }, "an outbox that does not exist yet answers none");
  const older = await publish(outbox, { at: new Date(Date.now() - 6 * H).toISOString() });
  const newer = await publish(outbox, { at: new Date(Date.now() - 1 * H).toISOString() });
  mkdirSync(join(outbox, ".capture-staging-1-2")); // a capture in progress
  mkdirSync(join(outbox, "capture-20261231T000000000Z-ffffffffffff")); // published-looking, with no files in it
  writeFileSync(join(outbox, "notes.txt"), "x");
  assert.deepEqual(listPublished(outbox), [older.id, newer.id].sort());
  assert.deepEqual(await run("latest"), { code: 0, text: `${newer.id}\n` });
  assert.deepEqual(readLog(logFile).map((l) => l.split(" ").slice(1, 4).join(" ")), ["latest - exit=0", `latest ${newer.id} exit=0`]);
});

test("CARRY: `fetch <id>` is one tar of capture.dump and manifest.json, byte for byte, and nothing else of the directory", async () => {
  const outbox = fresh("outbox"), logFile = join(fresh("log"), "carry.log");
  const c = await publish(outbox);
  writeFileSync(join(c.dir, "stray.txt"), "not part of a capture");
  const out = new PassThrough(); const chunks = []; out.on("data", (d) => chunks.push(d));
  const code = await carry({ command: `fetch ${c.id}`, root: outbox, logFile, stdout: out, err: sink() });
  assert.equal(code, 0);
  const into = fresh("untar");
  const x = spawnSync("tar", ["-xf", "-", "-C", into.replace(/\\/g, "/")], { input: Buffer.concat(chunks) });
  assert.equal(x.status, 0, String(x.stderr));
  assert.deepEqual(readdirSync(into).sort(), [DUMP_FILE, MANIFEST_FILE].sort());
  assert.deepEqual(readFileSync(join(into, DUMP_FILE)), readFileSync(join(c.dir, DUMP_FILE)));
  assert.deepEqual(readFileSync(join(into, MANIFEST_FILE)), readFileSync(join(c.dir, MANIFEST_FILE)));
});

test("CARRY: a refused verb, an unknown id and a staging name are refused with exit 1, journaled with the (printable) text asked, and touch nothing", async () => {
  const outbox = fresh("outbox"), logFile = join(fresh("log"), "carry.log");
  const c = await publish(outbox);
  const err = sink();
  const ask = (command) => carry({ command, root: outbox, logFile, stdout: new PassThrough(), err });
  assert.equal(await ask("cat /etc/passwd"), 1);
  assert.equal(await ask(`fetch ${ID}`), 1, "a well-formed id that is not published");
  assert.equal(await ask("fetch ../../../etc/passwd"), 1);
  assert.equal(await ask(`remove ${ID}`), 1);
  assert.equal(await ask("remove .capture-staging-1-2"), 1);
  assert.equal(await ask(`fetch ${"x".repeat(500)}\u0007\n`), 1);
  assert.equal(await ask(undefined), 1);
  assert.ok(existsSync(c.dir), "none of that removed the published capture");
  const log = readLog(logFile);
  assert.equal(log.length, 7, "every refusal is a journal line");
  assert.ok(log.every((l) => /^\S+ (refused reason=\S+ asked="[ -~]{0,80}"|(fetch|remove) \S+ exit=1 reason=not-found)$/.test(l)), `a line carried more than the tamed text: ${log.join(" | ")}`);
  assert.ok(log[0].includes('asked="cat /etc/passwd"'));
  const control = await carry({ command: `remove ${c.id}`, root: outbox, logFile, stdout: new PassThrough(), err });
  assert.equal(control, 0, "the control: the same call with a published id works");
});

test("CARRY: an id is resolved under the outbox with no traversal: a directory that is not directly there, or is a link out, is not found", async (t) => {
  const outbox = fresh("outbox"), elsewhere = fresh("elsewhere");
  const real = await publish(outbox);
  assert.ok(resolvePublished(outbox, real.id), "the control: a published id resolves");
  assert.equal(resolvePublished(outbox, `../${basename(elsewhere)}`), null);
  assert.equal(resolvePublished(outbox, ".."), null);
  assert.equal(resolvePublished(outbox, ID), null, "absent");
  const outside = await publish(elsewhere);
  const link = join(outbox, outside.id);
  try { symlinkSync(outside.dir, link, "junction"); } catch { t.diagnostic("no symlink right here: the link row is skipped, the rows above stand"); return; }
  assert.equal(resolvePublished(outbox, outside.id), null, "a link out of the outbox is never followed");
  assert.deepEqual(listPublished(outbox).includes(outside.id), false, "and is never listed");
});

test("CARRY: `remove <id>` deletes that published directory, only that one", async () => {
  const outbox = fresh("outbox"), logFile = join(fresh("log"), "carry.log");
  const a = await publish(outbox, { at: new Date(Date.now() - 5 * H).toISOString() });
  const b = await publish(outbox, { at: new Date(Date.now() - 2 * H).toISOString() });
  assert.equal(await carry({ command: `remove ${a.id}`, root: outbox, logFile, stdout: new PassThrough(), err: sink() }), 0);
  assert.equal(existsSync(a.dir), false);
  assert.deepEqual(readdirSync(outbox), [b.id], "nothing else of the outbox moved, and no hidden leftover of the removal");
});

// ── PULL ──────────────────────────────────────────────────────────────────────

/** An ssh that is the real CARRY run in-process over `outbox`; it records every remote command it was asked. */
function sshOver(outbox, { wrap = null } = {}) {
  const calls = [];
  const ssh = async (cmd, { stdoutTo = null } = {}) => {
    calls.push(cmd);
    if (wrap) { const r = await wrap(cmd); if (r) return r; }
    const out = new PassThrough();
    let text = "";
    if (stdoutTo) out.pipe(stdoutTo); else out.on("data", (d) => { text += d; });
    const code = await carry({ command: cmd, root: outbox, logFile: join(scratch, "carry-ssh.log"), stdout: out, err: () => {} });
    out.end();
    await new Promise((r) => setImmediate(r));
    return { code, stdout: text };
  };
  ssh.calls = calls;
  return ssh;
}
const pullEnv = () => ({ outbox: fresh("outbox"), inbox: fresh("inbox"), err: sink(), log: sink() });
const inboxLeft = (inbox) => readdirSync(inbox);

test("PULL: latest, fetch into the inbox, verify, and only then remove: the capture lands byte for byte and prod's copy is gone", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  const prodDump = readFileSync(join(c.dir, DUMP_FILE)), prodManifest = readFileSync(join(c.dir, MANIFEST_FILE));
  const ssh = sshOver(e.outbox);
  assert.equal(await pull({ ssh, inbox: e.inbox, err: e.err, log: e.log }), 0, e.err.lines.join(" | "));
  assert.deepEqual(ssh.calls, ["latest", `fetch ${c.id}`, `remove ${c.id}`], "the order is the contract: nothing is removed before it is verified");
  assert.deepEqual(inboxLeft(e.inbox), [c.id], "one directory, no staging left behind");
  assert.deepEqual(readFileSync(join(e.inbox, c.id, DUMP_FILE)), prodDump);
  assert.deepEqual(readFileSync(join(e.inbox, c.id, MANIFEST_FILE)), prodManifest);
  assert.equal((await verifyCaptureDir(join(e.inbox, c.id), c.id)).ok, true, "the inbox copy verifies on its own");
  assert.equal(existsSync(c.dir), false, "prod's copy is removed after the verified delivery");
  assert.ok(e.log.lines[0].includes(c.manifest.dump_sha256), "the journal line names the dump's digest");
});

const DAMAGES = {
  "the dump's bytes differ at the same length": (c) => writeFileSync(join(c.dir, DUMP_FILE), "X".repeat(c.manifest.dump_bytes)),
  "the dump is a different length": (c) => writeFileSync(join(c.dir, DUMP_FILE), "short"),
  "the manifest's dump digest was edited (so it is no longer its own id)": (c) => {
    const m = JSON.parse(readFileSync(join(c.dir, MANIFEST_FILE), "utf8")); m.dump_sha256 = "0".repeat(64);
    writeFileSync(join(c.dir, MANIFEST_FILE), JSON.stringify(m));
  },
  "the manifest and its id were both rewritten for another dump (so the directory's name no longer names it)": (c) => {
    const m = JSON.parse(readFileSync(join(c.dir, MANIFEST_FILE), "utf8")); m.dump_sha256 = "1".repeat(64); m.id = captureId(m);
    writeFileSync(join(c.dir, MANIFEST_FILE), JSON.stringify(m));
  },
  "the manifest is not JSON": (c) => writeFileSync(join(c.dir, MANIFEST_FILE), "not json"),
};
for (const [what, damage] of Object.entries(DAMAGES)) {
  test(`PULL: a mismatch keeps prod's copy and exits non-zero, and nothing lands in the inbox: ${what}`, async () => {
    const e = pullEnv();
    const c = await publish(e.outbox);
    damage(c);
    const ssh = sshOver(e.outbox);
    const code = await pull({ ssh, inbox: e.inbox, err: e.err, log: e.log });
    assert.equal(code, 1);
    assert.ok(!ssh.calls.some((x) => x.startsWith("remove")), `remove was sent over a capture that does not verify: ${ssh.calls.join(", ")}`);
    assert.equal(existsSync(c.dir), true, "prod's copy stays");
    assert.deepEqual(inboxLeft(e.inbox), [], "no half capture and no staging directory in the inbox");
    assert.ok(e.err.lines.some((l) => l.includes("does not verify") || l.includes("prod's copy is kept")), e.err.lines.join(" | "));
  });
}

test("PULL (control for the mismatch rows): the same capture, undamaged, IS removed, so the rows above are red for the damage and not for a broken remove", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  assert.equal(await pull({ ssh: sshOver(e.outbox), inbox: e.inbox, err: e.err, log: e.log }), 0);
  assert.equal(existsSync(c.dir), false);
});

test("PULL: a capture with an extra or a missing file in its tar is not a capture", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  const staged = fresh("staged");
  copyFileSync(join(c.dir, DUMP_FILE), join(staged, DUMP_FILE));
  assert.equal((await verifyCaptureDir(staged, c.id)).reason, "files", "no manifest");
  copyFileSync(join(c.dir, MANIFEST_FILE), join(staged, MANIFEST_FILE));
  assert.equal((await verifyCaptureDir(staged, c.id)).ok, true, "the control: both files, verified");
  writeFileSync(join(staged, "extra"), "x");
  assert.equal((await verifyCaptureDir(staged, c.id)).reason, "files", "an extra file");
});

test("PULL: nothing published is exit 3 and nothing is fetched or removed", async () => {
  const e = pullEnv();
  const ssh = sshOver(e.outbox);
  assert.equal(await pull({ ssh, inbox: e.inbox, err: e.err, log: e.log }), 3);
  assert.deepEqual(ssh.calls, ["latest"]);
});

test("PULL: a failing `latest` is exit 1, and an id prod names that is not a published id is refused before any fetch", async () => {
  const e = pullEnv();
  assert.equal(await pull({ ssh: async () => ({ code: 255, stdout: "" }), inbox: e.inbox, err: e.err, log: e.log }), 1);
  const calls = [];
  const odd = async (cmd) => { calls.push(cmd); return { code: 0, stdout: "../../etc\n" }; };
  assert.equal(await pull({ ssh: odd, inbox: e.inbox, err: e.err, log: e.log }), 1);
  assert.deepEqual(calls, ["latest"]);
});

test("PULL: a capture an earlier pull left in the inbox (it died before its remove) is verified where it lies, not fetched again, and then removed on prod", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  mkdirSync(join(e.inbox, c.id));
  copyFileSync(join(c.dir, DUMP_FILE), join(e.inbox, c.id, DUMP_FILE));
  copyFileSync(join(c.dir, MANIFEST_FILE), join(e.inbox, c.id, MANIFEST_FILE));
  const ssh = sshOver(e.outbox);
  assert.equal(await pull({ ssh, inbox: e.inbox, err: e.err, log: e.log }), 0);
  assert.deepEqual(ssh.calls, ["latest", `remove ${c.id}`]);
  const e2 = pullEnv();
  const c2 = await publish(e2.outbox);
  mkdirSync(join(e2.inbox, c2.id));
  writeFileSync(join(e2.inbox, c2.id, DUMP_FILE), "damaged");
  writeFileSync(join(e2.inbox, c2.id, MANIFEST_FILE), readFileSync(join(c2.dir, MANIFEST_FILE)));
  const ssh2 = sshOver(e2.outbox);
  assert.equal(await pull({ ssh: ssh2, inbox: e2.inbox, err: e2.err, log: e2.log }), 1, "a damaged leftover is not trusted");
  assert.equal(existsSync(c2.dir), true, "and prod's copy stays");
});

test("PULL: a verified delivery whose remove then fails is exit 6, the inbox copy stays, and the unit shows failed", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  const ssh = sshOver(e.outbox, { wrap: async (cmd) => (cmd.startsWith("remove") ? { code: 255, stdout: "" } : null) });
  assert.equal(await pull({ ssh, inbox: e.inbox, err: e.err, log: e.log }), 6);
  assert.deepEqual(inboxLeft(e.inbox), [c.id]);
  assert.equal(existsSync(c.dir), true, "prod's copy is still there for its expiry sweep to bound");
});

test("PULL: the inbox's owner is set after the verification and before prod's copy is removed; a failed chown keeps prod's copy", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  const order = [];
  const ssh = sshOver(e.outbox, { wrap: async (cmd) => { order.push(cmd.split(" ")[0]); return null; } });
  const chown = async (who, dir) => { order.push(`chown ${who} ${basename(dir)}`); return { code: 0 }; };
  assert.equal(await pull({ ssh, inbox: e.inbox, owner: "postmark-shadow:postmark-shadow", chown, err: e.err, log: e.log }), 0);
  assert.deepEqual(order, ["latest", "fetch", `chown postmark-shadow:postmark-shadow ${c.id}`, "remove"]);
  const e2 = pullEnv();
  const c2 = await publish(e2.outbox);
  assert.equal(await pull({ ssh: sshOver(e2.outbox), inbox: e2.inbox, owner: "x", chown: async () => ({ code: 1 }), err: e2.err, log: e2.log }), 1);
  assert.equal(existsSync(c2.dir), true);
});

// ── SEND ──────────────────────────────────────────────────────────────────────

const verdictName = (n) => `verdict-${String(n).padStart(32, "0")}.json`;

test("SEND: oldest first, each file's bytes piped to the receive key, and a file leaves the outbox only on exit 0 (accept's refusal, a lock timeout and a lost connection keep it)", async () => {
  const outbox = fresh("verdicts"), err = sink(), log = sink();
  const names = [verdictName(1), verdictName(2), verdictName(3), verdictName(4)];
  names.forEach((n, i) => { writeFileSync(join(outbox, n), `body ${i}`); const t = new Date(Date.now() - (names.length - i) * 60_000); utimesSync(join(outbox, n), t, t); });
  const exits = { [names[0]]: 0, [names[1]]: 1, [names[2]]: 75, [names[3]]: 255 };
  const sent = [];
  const ssh = async (cmd, { input }) => { assert.equal(cmd, null, "the receive key takes no remote command"); sent.push(input.toString()); return { code: exits[names[sent.length - 1]], stdout: "" }; };
  assert.equal(await send({ ssh, outbox, err, log }), 1, "something stayed");
  assert.deepEqual(sent, ["body 0", "body 1", "body 2", "body 3"], "oldest first, the file's own bytes");
  assert.deepEqual(readdirSync(outbox).sort(), [names[1], names[2], names[3]].sort(), "only the exit-0 file was deleted");
});

test("SEND: when every verdict is installed the outbox is empty and the exit is 0; none waiting, or no outbox yet, is exit 0 and no ssh", async () => {
  const outbox = fresh("verdicts");
  writeFileSync(join(outbox, verdictName(5)), "x");
  assert.equal(await send({ ssh: async () => ({ code: 0, stdout: "" }), outbox, err: sink(), log: sink() }), 0);
  assert.deepEqual(readdirSync(outbox), []);
  const never = async () => { throw new Error("ssh must not be called"); };
  assert.equal(await send({ ssh: never, outbox, err: sink(), log: sink() }), 0);
  assert.equal(await send({ ssh: never, outbox: join(scratch, "no-such-outbox"), err: sink(), log: sink() }), 0);
});

test("SEND: only a finished verdict-<32 hex>.json is sent: the producer's .tmp (mid-rename) and any other name are left alone; an oversize file is kept and not sent", async () => {
  const outbox = fresh("verdicts");
  writeFileSync(join(outbox, `.verdict-${"a".repeat(32)}.tmp`), "half");
  writeFileSync(join(outbox, "verdict-short.json"), "x");
  writeFileSync(join(outbox, "notes.txt"), "x");
  writeFileSync(join(outbox, `verdict-${"b".repeat(32)}.json`), Buffer.alloc(MAX_VERDICT_BYTES + 1, 0x20));
  const calls = [];
  const code = await send({ ssh: async (c, o) => { calls.push(o); return { code: 0, stdout: "" }; }, outbox, err: sink(), log: sink() });
  assert.equal(code, 1, "the oversize one stayed");
  assert.deepEqual(calls, [], "nothing was sent");
  assert.equal(readdirSync(outbox).length, 4, "nothing was deleted");
});

// ── the ssh boundary ──────────────────────────────────────────────────────────

test("SSH: every connection is non-interactive (BatchMode, one named key, a host key that must already be known), with the remote command last", () => {
  const args = sshArgs({ host: "prod.example", user: "meepo", key: "/etc/seat-secrets/k", knownHosts: "/etc/settlement-shadow/known_hosts", port: 2222 });
  const has = (a, b) => args.some((x, i) => x === a && args[i + 1] === b);
  assert.ok(args.includes("-T"));
  assert.ok(has("-i", "/etc/seat-secrets/k"));
  assert.ok(has("-o", "BatchMode=yes") && has("-o", "IdentitiesOnly=yes") && has("-o", "StrictHostKeyChecking=yes"));
  assert.ok(has("-o", "UserKnownHostsFile=/etc/settlement-shadow/known_hosts") && has("-p", "2222"));
  assert.equal(args.at(-1), "meepo@prod.example");
});

test("SSH: the real runner pipes stdin to the program and reads its stdout, and puts the remote command after user@host (a program of the test's own stands where ssh goes)", async () => {
  const prog = join(fresh("sshprog"), "ssh.mjs");
  writeFileSync(prog, [
    "const chunks = [];",
    "for await (const c of process.stdin) chunks.push(c);",
    "console.log(JSON.stringify({ args: process.argv.slice(2), stdin: Buffer.concat(chunks).toString() }));",
  ].join("\n"));
  const ssh = makeSsh({ bin: process.execPath, pre: [prog], host: "prod.example", user: "shadow-recv", key: "/k" });
  const withInput = await ssh(null, { input: Buffer.from("the verdict") });
  const seen = JSON.parse(withInput.stdout);
  assert.equal(withInput.code, 0);
  assert.equal(seen.stdin, "the verdict");
  assert.equal(seen.args.at(-1), "shadow-recv@prod.example", "the receive key is given no remote command");
  const withCommand = JSON.parse((await ssh("latest")).stdout);
  assert.deepEqual(withCommand.args.slice(-2), ["shadow-recv@prod.example", "latest"]);
  const gone = await makeSsh({ bin: join(scratch, "no-such-ssh"), host: "h", user: "u", key: "/k" })("latest");
  assert.equal(gone.code, 255, "an ssh that will not start is a failed connection, never a success");
});

test("MAIN: the pull and send launchers refuse to run without a target (exit 2), and say what they need", async () => {
  const quiet = console.error; const said = []; console.error = (s) => said.push(String(s));
  try {
    assert.equal(await main("pull", []), 2);
    assert.equal(await main("send", ["--host", "h", "--user", "u"]), 2);
    assert.equal(await main("nonsense", []), 2);
  } finally { console.error = quiet; }
  assert.ok(said.every((s) => s.includes("usage") || s.includes("unknown")), said.join(" | "));
});

// ── EXPIRE ────────────────────────────────────────────────────────────────────

test("EXPIRE: a published capture goes at its 14 h expires_at (the capture's instant + 14 h), not before; the bound is the verdict's own", async () => {
  assert.equal(MAX_AGE_MS, 14 * H, "the verdict's freshness bound the sweep follows");
  const outbox = fresh("outbox"), now = Date.now();
  const stale = await publish(outbox, { at: new Date(now - 14 * H - 1000).toISOString() });
  const edge = await publish(outbox, { at: new Date(now - 14 * H + 1000).toISOString() });
  const young = await publish(outbox, { at: new Date(now - 2 * H).toISOString() });
  const r = expire({ root: outbox, now });
  assert.deepEqual(r.removed, [stale.id]);
  assert.equal(r.kept, 2);
  assert.deepEqual(readdirSync(outbox).sort(), [edge.id, young.id].sort(), "the others stay, and no hidden leftover of the removal");
  assert.deepEqual(expire({ root: outbox, now: Date.parse(edge.manifest.captured_at) + 14 * H }).removed, [], "at the very instant it is not past");
  assert.deepEqual(expire({ root: outbox, now: Date.parse(edge.manifest.captured_at) + 14 * H + 1 }).removed, [edge.id], "one millisecond later it is");
});

test("EXPIRE (control for the bound): with the bound lifted the same stale capture is kept, so the row above is red for the bound alone", async () => {
  const outbox = fresh("outbox");
  const stale = await publish(outbox, { at: new Date(Date.now() - 30 * H).toISOString() });
  assert.deepEqual(expire({ root: outbox, maxAgeMs: 1000 * H }).removed, []);
  assert.equal(existsSync(stale.dir), true);
});

test("EXPIRE: a capture whose manifest does not read is judged by its directory's age, a crashed capture's staging directory the same, and anything else is left alone", async () => {
  const outbox = fresh("outbox"), now = Date.now();
  const old = new Date(now - 20 * H), recent = new Date(now - 1 * H);
  const mk = (name, when, files = { [DUMP_FILE]: "d" }) => {
    const d = join(outbox, name); mkdirSync(d, { recursive: true });
    for (const [f, body] of Object.entries(files)) writeFileSync(join(d, f), body);
    utimesSync(d, when, when); return d;
  };
  mk("capture-20261201T030000000Z-aaaaaaaaaaaa", old, { [DUMP_FILE]: "d", [MANIFEST_FILE]: "not json" });
  mk("capture-20261201T150000000Z-bbbbbbbbbbbb", recent, { [DUMP_FILE]: "d", [MANIFEST_FILE]: "not json" });
  mk(".capture-staging-1-111", old);
  mk(".capture-staging-1-222", recent);
  mk(".capture-removing-1-capture-x", old);
  mk("someone-elses", old);
  writeFileSync(join(outbox, "a-file"), "x");
  const r = expire({ root: outbox, now });
  assert.deepEqual(r.removed.sort(), [".capture-removing-1-capture-x", ".capture-staging-1-111", "capture-20261201T030000000Z-aaaaaaaaaaaa"]);
  assert.deepEqual(readdirSync(outbox).sort(), [".capture-staging-1-222", "a-file", "capture-20261201T150000000Z-bbbbbbbbbbbb", "someone-elses"]);
  assert.deepEqual(expire({ root: join(scratch, "no-outbox") }), { removed: [], kept: 0, failed: [] }, "an outbox that does not exist is nothing to sweep");
});

// ── the real writer's output (Linux: the stub pg_dump is a script) ───────────

test("CARRIAGE: a capture the Office's own takeCapture publishes is found, fetched, verified and removed by the carriage (the writer's real output, not a fixture)",
  { skip: process.platform === "win32" ? "the pg_dump stand-in is an executable script; needs a POSIX box (CI is one)" : false }, async () => {
    const { takeCapture } = await import("../src/settlement-shadow/capture.mjs");
    const repo = (n) => {
      const d = fresh(n);
      const git = (...a) => execFileSync("git", ["-C", d, ...a], { stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
      git("init", "-q"); git("commit", "-q", "--allow-empty", "-m", n); git("update-ref", "refs/remotes/origin/main", "HEAD");
      return d;
    };
    const bin = join(fresh("pgbin"), "pg_dump");
    writeFileSync(bin, '#!/bin/sh\nfor a in "$@"; do case "$a" in --file=*) printf "a custom-format dump" > "${a#--file=}";; esac; done\n');
    chmodSync(bin, 0o755);
    const client = { query: async (sql) => {
      if (/pg_export_snapshot/.test(sql)) return { rows: [{ snap: "00000003-0000001B-1", at: new Date() }] };
      if (/FROM windows/.test(sql)) return { rows: [{ id: 401, opens_at: new Date(Date.now() - 6 * H), closes_at: new Date(Date.now() + 5 * H) }] };
      return { rows: [] };
    } };
    const outbox = fresh("outbox"), inbox = fresh("inbox");
    const r = await takeCapture({ client, pgDump: bin, dumpEnv: {}, outDir: outbox, townRepo: repo("town"), worldRepo: repo("world"), officeRepo: repo("office") });
    assert.equal(r.ok, true, JSON.stringify(r));
    const ssh = sshOver(outbox);
    assert.equal(await pull({ ssh, inbox, err: sink(), log: sink() }), 0);
    assert.deepEqual(ssh.calls, ["latest", `fetch ${basename(r.dir)}`, `remove ${basename(r.dir)}`]);
    assert.deepEqual(readdirSync(inbox), [basename(r.dir)]);
    assert.equal(existsSync(r.dir), false);
  });

// ── the templates ─────────────────────────────────────────────────────────────

// templates read as their committed LF: a Windows checkout under autocrlf holds CRLF in the files .gitattributes does not pin
const tpl = (f) => readFileSync(join(DEPLOY, f), "utf8").replace(/\r\n/g, "\n");
const ini = (text) => Object.fromEntries(text.split("\n").filter((l) => /^[A-Za-z]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("TEMPLATES: authorized_keys.example holds two forced-command lines, each `restrict`, each naming a launcher that exists, and no key", () => {
  const lines = tpl("authorized_keys.example").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  assert.equal(lines.length, 2);
  const cmds = lines.map((l) => /^command="([^"]+)",([^ ]+) (\S+) (<[^>]+>) (\S+)$/.exec(l));
  assert.ok(cmds.every(Boolean), `a line is not command="…",options keytype <placeholder> comment: ${lines.join(" | ")}`);
  for (const m of cmds) {
    assert.ok(m[2].split(",").includes("restrict"), "restrict");
    assert.equal(m[3], "ssh-ed25519");
    assert.match(m[4], /^<PUBLIC HALF OF THE (VERDICT|CAPTURE) KEY/, "a placeholder where the public key goes, never a key");
    const script = m[1].split(" ")[1];
    assert.ok(existsSync(join(DEPLOY, basename(script))), `${script} is not a launcher in deploy/settlement-shadow/`);
  }
  assert.deepEqual(cmds.map((m) => basename(m[1].split(" ")[1])), ["settlement-shadow-receive.mjs", "settlement-shadow-carry.mjs"]);
  for (const f of readdirSync(DEPLOY)) {
    const text = readFileSync(join(DEPLOY, f), "utf8");
    assert.equal(/AAAA[0-9A-Za-z+/]{20,}/.test(text) || /BEGIN [A-Z ]*PRIVATE KEY/.test(text), false, `${f} holds key material`);
  }
});

test("TEMPLATES: the journal namespace's retention is 7 days and 200M, and the drop-in joins the namespace the journald file is named for", () => {
  const j = ini(tpl("journald@settlement-shadow.conf"));
  assert.equal(j.MaxRetentionSec, "7day");
  assert.equal(j.SystemMaxUse, "200M");
  const namespace = /^journald@(.+)\.conf$/.exec("journald@settlement-shadow.conf")[1];
  assert.equal(ini(tpl("settlement-shadow-uat.logging.conf")).LogNamespace, namespace);
  assert.equal(ini(tpl("settlement-shadow-pull.service.example")).LogNamespace, namespace);
  assert.equal(ini(tpl("settlement-shadow-send.service.example")).LogNamespace, namespace);
});

test("TEMPLATES: the logrotate stanza keeps the receive log daily for 30 rotations (30 days) and the carry log the same", () => {
  const blocks = [...tpl("settlement-shadow-receive.logrotate").matchAll(/^(\/\S+) \{\n([\s\S]*?)\n\}/gm)].map((m) => ({ path: m[1], body: m[2].split("\n").map((s) => s.trim()) }));
  assert.deepEqual(blocks.map((b) => b.path), ["/var/log/settlement-shadow-receive.log", "/var/log/settlement-shadow-carry.log"]);
  for (const b of blocks) assert.ok(b.body.includes("daily") && b.body.includes("rotate 30"), `${b.path}: daily, rotate 30`);
  assert.equal(blocks[0].path, DEFAULTS.receiveLog, "the stanza rotates the file the receive writes");
  assert.equal(blocks[1].path, DEFAULTS.carryLog);
});

test("TEMPLATES: the expiry unit runs the expire launcher as the outbox's owner over the outbox alone, its timer is an install-time [Install], and the town-rig units run the pull and send launchers", () => {
  const s = ini(tpl("settlement-shadow-expire.service"));
  assert.equal(s.ExecStart, `/usr/bin/node /srv/postmark-office/deploy/settlement-shadow/settlement-shadow-expire.mjs`);
  assert.ok(existsSync(join(DEPLOY, "settlement-shadow-expire.mjs")));
  assert.equal(s.ReadWritePaths, DEFAULTS.outbox);
  assert.equal(s.User, "meepo");
  assert.match(tpl("settlement-shadow-expire.timer"), /^\[Install\]\nWantedBy=timers\.target$/m);
  for (const [f, launcher] of [["settlement-shadow-pull.service.example", "settlement-shadow-pull.mjs"], ["settlement-shadow-send.service.example", "settlement-shadow-send.mjs"]]) {
    assert.ok(tpl(f).includes(`/deploy/settlement-shadow/${launcher}`), `${f} runs ${launcher}`);
    assert.ok(existsSync(join(DEPLOY, launcher)));
  }
});

test("TEMPLATES: nothing here installs itself: no template sits where the roll-call scan or a release's installer reads (deploy/ top level), and every .service carries no [Install] section but the timer's", () => {
  const top = readdirSync(join(OFFICE, "deploy")).filter((f) => /settlement-shadow-(receive|carry|pull|send|expire)/.test(f) || f.startsWith("authorized_keys"));
  assert.deepEqual(top, [], "the carriage's files live under deploy/settlement-shadow/ only");
  for (const f of readdirSync(DEPLOY).filter((x) => /\.service(\.example)?$/.test(x))) assert.equal(/^\[Install\]/m.test(tpl(f)), false, `${f} would enable itself`);
  assert.ok(statSync(join(DEPLOY, "carriage-lib.mjs")).isFile());
});

// ── the review's FIX turn (Truey on 81a8a0ae: F1 to F4) ───────────────────────

test("PULL (F1): a pull whose chown failed after the rename is retried WITH the chown, and prod's copy is removed only after it succeeds", async () => {
  const e = pullEnv();
  const c = await publish(e.outbox);
  const owner = "postmark-shadow:postmark-shadow";
  const chowned = [];
  // first pass: the capture lands in the inbox, the chown fails, prod keeps its copy
  const first = sshOver(e.outbox);
  assert.equal(await pull({ ssh: first, inbox: e.inbox, owner, chown: async () => ({ code: 1 }), err: e.err, log: e.log }), 1);
  assert.deepEqual(inboxLeft(e.inbox), [c.id], "the capture is in the inbox, root-owned in the real world");
  assert.equal(existsSync(c.dir), true);
  // retry: found in the inbox, verified in place, and the chown runs BEFORE the remove
  const order = [];
  const second = sshOver(e.outbox, { wrap: async (cmd) => { order.push(cmd.split(" ")[0]); return null; } });
  const chown = async (who, dir) => { order.push("chown"); chowned.push([who, basename(dir)]); return { code: 0 }; };
  assert.equal(await pull({ ssh: second, inbox: e.inbox, owner, chown, err: e.err, log: e.log }), 0);
  assert.deepEqual(order, ["latest", "chown", "remove"], "the leftover path chowns, then removes");
  assert.deepEqual(chowned, [[owner, c.id]]);
  assert.equal(existsSync(c.dir), false);
  // and a retry whose chown fails again keeps prod's copy
  const e2 = pullEnv();
  const c2 = await publish(e2.outbox);
  mkdirSync(join(e2.inbox, c2.id));
  copyFileSync(join(c2.dir, DUMP_FILE), join(e2.inbox, c2.id, DUMP_FILE));
  copyFileSync(join(c2.dir, MANIFEST_FILE), join(e2.inbox, c2.id, MANIFEST_FILE));
  const s2 = sshOver(e2.outbox);
  assert.equal(await pull({ ssh: s2, inbox: e2.inbox, owner, chown: async () => ({ code: 1 }), err: e2.err, log: e2.log }), 1);
  assert.deepEqual(s2.calls, ["latest"], "no remove after a failed chown");
  assert.equal(existsSync(c2.dir), true);
});

test("TEMPLATES (F2): the tmpfiles.d template creates both log files the code writes, owned as the logrotate stanza will re-create them", () => {
  const rows = tpl("settlement-shadow.tmpfiles.conf").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.trim().split(/\s+/));
  assert.deepEqual(rows.map((r) => r.slice(0, 5)), [["f", DEFAULTS.receiveLog, "0640", "shadow-recv", "shadow-recv"], ["f", DEFAULTS.carryLog, "0640", "meepo", "meepo"]]);
  const rot = tpl("settlement-shadow-receive.logrotate");
  assert.ok(rot.includes("create 0640 shadow-recv shadow-recv") && rot.includes("create 0640 meepo meepo"), "the same owners and modes at rotation");
});

test("PULL (F3): tar extracts with no owner and no mode from the archive, only the two named members, and the real tar accepts the flags", () => {
  const args = tarExtractArgs(["G:", "x", "staging"].join(String.fromCharCode(92)));
  assert.ok(args.includes("--no-same-owner") && args.includes("--no-same-permissions"));
  assert.deepEqual(args.slice(-2), [DUMP_FILE, MANIFEST_FILE]);
  assert.equal(args[args.indexOf("-C") + 1], "G:/x/staging");
  // the end-to-end pull rows above run the real tar with exactly these arguments
});

test("RECEIVE (F4): a client that never finishes sending is cut off at the read deadline: exit 1, no temp file, no accept, one log line", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  const hang = new PassThrough(); hang.write("{");
  const t0 = Date.now();
  assert.equal(await callReceive(e, null, { stdin: hang, deadlineMs: 150 }), 1);
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(existsSync(join(e.slot, "argv.log")), false, "accept never ran");
  assert.deepEqual(readdirSync(e.tmp), []);
  assert.match(readLog(e.logFile)[0], /exit=1$/);
  const got = await readBounded(Readable.from([Buffer.from("ok")]), 10, 1000);
  assert.equal(got.timedOut, false, "the control: a client that finishes is not timed out");
});

test("RECEIVE (F4): a signal during accept stops accept, removes the temp directory and still writes the one log line (exit 128+signal)", async () => {
  const e = receiveEnv();
  mkdirSync(e.slot, { recursive: true });
  const exits = [];
  const running = callReceive(e, Buffer.from("slow"), { exit: (c) => exits.push(c) });
  for (let i = 0; i < 100 && !existsSync(join(e.slot, "argv.log")); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(existsSync(join(e.slot, "argv.log")), true, "accept started");
  process.emit("SIGHUP");
  await running;
  assert.deepEqual(exits, [129]);
  assert.deepEqual(readdirSync(e.tmp), [], "the temp directory is gone");
  const log = readLog(e.logFile);
  assert.equal(log.length, 1, "one line, not two");
  assert.match(log[0], /exit=129$/);
  assert.equal(process.listenerCount("SIGHUP"), 0, "the handlers are removed when the call ends");
});
