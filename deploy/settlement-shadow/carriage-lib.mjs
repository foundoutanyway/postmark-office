// carriage-lib.mjs: THE SETTLEMENT SHADOW'S CARRIAGE BETWEEN PROD AND THE BEELINK (POS-1463, POS-1446).
//
// One module, five forced commands' worth of logic. Each command has a three-line launcher beside this file
// (settlement-shadow-receive.mjs, -carry.mjs, -pull.mjs, -send.mjs, -expire.mjs); the launchers carry no logic and no
// entry guard, so this module can be imported by a test and nothing runs.
//
// INERT UNTIL THE BOX GO. Nothing in a release installs, enables or starts any of it (deploy/settlement-shadow-box-packet.md,
// "Shipping installs nothing"). Keys are made on town-rig at Darko's word, never here: the templates in this directory
// hold placeholders where a public key goes.
//
// THE DIRECTION. town-rig (the Beelink) is on a home network behind NAT, so prod cannot reach it. Every connection starts
// on town-rig and goes to prod over ssh, each key restricted to ONE forced command:
//
//   prod   RECEIVE  (key 1)  stdin: one verdict, at most 16 KiB. Read bounded into a fresh temp file, then
//                            `flock ... node tools/settlement-shadow.mjs accept` under ONE lock around the whole call
//                            (box packet § 1.2: the Office's CLI has no cross-process exclusion). Exit = accept's exit.
//                            SSH_ORIGINAL_COMMAND is never read.
//   prod   CARRY    (key 2)  SSH_ORIGINAL_COMMAND is exactly one of `latest`, `fetch <id>`, `remove <id>`. The id is a
//                            PUBLISHED capture directory's name (capture.mjs § takeCapture), resolved under the outbox.
//   prod   EXPIRE   (timer)  removes published captures past their 14 h expires_at, so a dropped pull never leaves prod's
//                            data lying in staging.
//   rig    PULL              `latest`, `fetch`, verify, and only on a match `remove`.
//   rig    SEND              pipes each verdict-<run_id>.json to the receive key; deletes the file only on exit 0.
//
// THE ADMIN'S ARGUMENTS. sshd runs a forced command as `command="<line>"`, with whatever the client asked for in
// SSH_ORIGINAL_COMMAND and nothing else: arguments written in authorized_keys are the admin's, never the client's. So
// every path has a default (the box packet's own) and can be overridden by an argument there; the templates use none.
// The client controls stdin (RECEIVE) and SSH_ORIGINAL_COMMAND (CARRY) and nothing more.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { captureId, DUMP_FILE, fileDigest, MANIFEST_FILE } from "../../src/settlement-shadow/manifest.mjs";
import { MAX_AGE_MS, MAX_VERDICT_BYTES } from "../../src/settlement-shadow/verdict.mjs";

// ── the box packet's own paths and names ──────────────────────────────────────

export const DEFAULTS = Object.freeze({
  office: "/srv/postmark-office",
  slot: "/srv/postmark-harbor/settlement-shadow",
  lock: "/run/lock/settlement-shadow-accept.lock",
  receiveLog: "/var/log/settlement-shadow-receive.log",
  outbox: "/srv/postmark-harbor/settlement-shadow-outbox",
  carryLog: "/var/log/settlement-shadow-carry.log",
});

/** `flock -w 30` is the binding; `-E 75` makes a lock TIMEOUT exit 75, which accept never does, so the log's exit code says which. */
export const LOCK_WAIT_S = 30;
export const LOCK_TIMEOUT_EXIT = 75;
export const lockArgv = (lockFile) => ["flock", "-E", String(LOCK_TIMEOUT_EXIT), "-w", String(LOCK_WAIT_S), lockFile];

/**
 * A PUBLISHED capture's directory name, as capture.mjs § takeCapture writes it: `capture-<instant>-<id12>`, the instant being
 * `captured_at` (toISOString, always three millisecond digits) with `-`, `:` and `.` removed. A staging directory
 * (`.capture-staging-*`) starts with a dot and can never match, so a half capture is never listed, fetched or removed here.
 */
export const PUBLISHED_ID = /^capture-\d{8}T\d{9}Z-[0-9a-f]{12}$/;
export const VERDICT_FILE = /^verdict-[0-9a-f]{32}\.json$/;
const RUN_ID = /^[0-9a-f]{32}$/;
const CAPTURE_FILES = Object.freeze([DUMP_FILE, MANIFEST_FILE]);

export const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");

/** The directory name a manifest's capture is published under (the same expression as capture.mjs). */
export const publishedName = (m) => `capture-${m.captured_at.replace(/[-:.]/g, "")}-${m.id.slice(0, 12)}`;

// ── small shared parts ────────────────────────────────────────────────────────

/** A log value that cannot carry a newline or a control character into a one-line record. */
export const tame = (s, max = 80) => String(s).replace(/[^\x20-\x7e]/g, "?").slice(0, max);

/** Append one line to a log. Best effort: a log that cannot be written is said on stderr and never changes an exit code. */
export function appendLog(file, line, err = console.error) {
  try { appendFileSync(file, `${line}\n`, { mode: 0o640 }); }
  catch (e) { err(`[settlement-shadow] log: ${file} not written (${e.code ?? "error"})`); }
}

/** At most `limit` bytes of a stream, and one byte more as the sentinel that says it was over. Nothing past that is held. */
export async function readBounded(stream, limit, deadlineMs = 0) {
  const chunks = [];
  let n = 0, timedOut = false, timer = null;
  const reading = (async () => {
    for await (const c of stream) {
      const b = Buffer.isBuffer(c) ? c : Buffer.from(c);
      chunks.push(b);
      n += b.length;
      if (n > limit) { stream.destroy?.(); break; }
    }
  })().catch(() => {});
  if (deadlineMs > 0) {
    const late = new Promise((resolve) => { timer = setTimeout(() => { timedOut = true; stream.destroy?.(); resolve(); }, deadlineMs); });
    await Promise.race([reading, late]);
    clearTimeout(timer);
  } else await reading;
  const all = Buffer.concat(chunks);
  return { buf: all.subarray(0, limit), over: n > limit, timedOut };
}

/** How long a client may take to send a verdict: 16 KiB over ssh is milliseconds, so 60 s is generous and still frees a held session. */
export const READ_DEADLINE_MS = 60_000;
const SIGNALS = Object.freeze({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 });

/** Run a child to its end: `{ code, signal }`. Its stdout and stderr go where `stdio` says. */
function runChild(cmd, args, { stdio = ["ignore", "inherit", "inherit"], env, input = null, track = null } = {}) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(cmd, args, { stdio, env }); } catch (e) { resolve({ code: null, signal: null, error: e }); return; }
    if (track) track(child);
    child.on("error", (error) => resolve({ code: null, signal: null, error }));
    child.on("close", (code, signal) => resolve({ code, signal }));
    if (input !== null && child.stdin) { child.stdin.on("error", () => {}); child.stdin.end(input); }
  });
}

// ── prod: RECEIVE ─────────────────────────────────────────────────────────────

/**
 * THE VERDICT FORCED COMMAND. Exit 0 only when the Office's own `accept` installed the verdict; otherwise accept's exit code
 * (1 refused, with its reason word on stderr), 75 when the lock was not got in 30 s, 1 for anything refused before accept
 * (oversize, a failure here). One log line, whatever happened: when, run_id, the SHA-256 of the received bytes, the exit code.
 */
export async function receive({
  stdin = process.stdin, office = DEFAULTS.office, slot = DEFAULTS.slot, lock = DEFAULTS.lock, logFile = DEFAULTS.receiveLog,
  tmp = tmpdir(), lockCmd = lockArgv(lock), now = () => new Date(), err = console.error,
  deadlineMs = READ_DEADLINE_MS, exit = (c) => process.exit(c),
} = {}) {
  let code = 1, runId = "-", digest = "-", dir = null, child = null, logged = false;
  // One cleanup and one log line, whichever way the call ends: its end, or a signal (sshd sends SIGHUP when a client goes away).
  const finish = () => {
    if (logged) return;
    logged = true;
    if (dir) rmSync(dir, { recursive: true, force: true }); // this call's own fresh temp directory
    appendLog(logFile, `${now().toISOString()} run_id=${runId} verdict_sha256=${digest} exit=${code}`, err);
  };
  const onSignal = (sig) => () => { code = SIGNALS[sig]; try { child?.kill(); } catch { /* gone */ } finish(); exit(code); };
  const handlers = Object.keys(SIGNALS).map((s) => [s, onSignal(s)]);
  for (const [s, h] of handlers) process.once(s, h);
  try {
    const { buf, over, timedOut } = await readBounded(stdin, MAX_VERDICT_BYTES, deadlineMs);
    if (timedOut) { err("[settlement-shadow] receive: refused (the verdict was not sent in time)"); return (code = 1); }
    if (over) { err("[settlement-shadow] receive: refused (oversize)"); return (code = 1); }
    digest = sha256hex(buf);
    try { const v = JSON.parse(buf.toString("utf8")); if (typeof v?.run_id === "string" && RUN_ID.test(v.run_id)) runId = v.run_id; } catch { /* accept names the refusal */ }
    dir = mkdtempSync(join(tmp, "shadow-receive-"));
    const file = join(dir, "verdict.json");
    writeFileSync(file, buf, { mode: 0o600 });
    // ONE lock around the whole accept call, start to finish (box packet § 1.2). accept's own rename keeps a reader from seeing
    // half a file; the lock keeps two installers from interleaving between its compare and its rename.
    const r = await runChild(lockCmd[0], [...lockCmd.slice(1), process.execPath, join(office, "tools", "settlement-shadow.mjs"), "accept", "--verdict", file, "--slot", slot],
      { env: { PATH: process.env.PATH ?? "/usr/bin:/bin" }, track: (c) => { child = c; } });
    if (r.error) { err(`[settlement-shadow] receive: the lock or accept did not start (${r.error.code ?? "error"})`); return (code = 1); }
    return (code = r.code ?? 1);
  } catch (e) {
    err(`[settlement-shadow] receive: failed (${e.code ?? e.message})`);
    return (code = 1);
  } finally {
    for (const [s, h] of handlers) process.removeListener(s, h);
    finish();
  }
}

// ── prod: CARRY ───────────────────────────────────────────────────────────────

/** What a client's SSH_ORIGINAL_COMMAND may be: `{ ok: true, verb, id? }` or `{ ok: false, reason }`. Exactly three verbs; one space. */
export function parseVerb(cmd) {
  if (typeof cmd !== "string" || cmd === "") return { ok: false, reason: "no-command" };
  if (cmd === "latest") return { ok: true, verb: "latest" };
  const sp = cmd.indexOf(" ");
  const verb = sp === -1 ? cmd : cmd.slice(0, sp);
  if (verb !== "fetch" && verb !== "remove") return { ok: false, reason: "unknown-verb" };
  if (sp === -1) return { ok: false, reason: "no-id" };
  const id = cmd.slice(sp + 1);
  if (!PUBLISHED_ID.test(id)) return { ok: false, reason: "bad-id" };
  return { ok: true, verb, id };
}

/**
 * A published capture's directory under the outbox, or null. The id has already matched PUBLISHED_ID (no separator can);
 * this is the second wall: the entry must be a real directory (never a link), and its real path must sit directly under the
 * outbox's real path, so a planted link can never lead the carriage out of it.
 */
export function resolvePublished(root, id) {
  if (!PUBLISHED_ID.test(id)) return null;
  try {
    const realRoot = realpathSync(root);
    const dir = join(realRoot, id);
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.isSymbolicLink()) return null;
    const real = realpathSync(dir);
    if (real !== dir || !real.startsWith(realRoot + sep)) return null;
    return real;
  } catch { return null; }
}

/** The published captures in an outbox, oldest first: complete directories (both files present as plain files), never staging. */
export function listPublished(root) {
  let names;
  try { names = readdirSync(root, { withFileTypes: true }); } catch { return []; }
  return names.filter((e) => e.isDirectory() && PUBLISHED_ID.test(e.name)).map((e) => e.name).filter((id) => {
    try { return CAPTURE_FILES.every((f) => lstatSync(join(root, id, f)).isFile()); } catch { return false; }
  }).sort();
}

/**
 * THE CAPTURE FORCED COMMAND. Exit 0 done; 1 refused or failed. Every call is journaled, refusals with the (tamed) text asked.
 *   latest      stdout: the newest published id and a newline, or nothing when none is published (exit 0 either way)
 *   fetch <id>  stdout: capture.dump and manifest.json of that directory, as one tar (the id is in the tar's own paths nowhere)
 *   remove <id> deletes that published directory: renamed to a hidden name first, so nothing lists a half-removed capture
 */
export async function carry({
  command = process.env.SSH_ORIGINAL_COMMAND, root = DEFAULTS.outbox, logFile = DEFAULTS.carryLog, stdout = process.stdout,
  tar = "tar", now = () => new Date(), err = console.error,
} = {}) {
  const stamp = () => now().toISOString();
  const p = parseVerb(command);
  if (!p.ok) {
    appendLog(logFile, `${stamp()} refused reason=${p.reason} asked=${JSON.stringify(tame(command ?? ""))}`, err);
    err(`[settlement-shadow] carry: refused (${p.reason})`);
    return 1;
  }
  const done = (code, id, note = "") => { appendLog(logFile, `${stamp()} ${p.verb} ${id ?? "-"} exit=${code}${note}`, err); return code; };
  if (p.verb === "latest") {
    const all = listPublished(root);
    if (all.length) stdout.write(`${all[all.length - 1]}\n`);
    return done(0, all[all.length - 1] ?? null);
  }
  const dir = resolvePublished(root, p.id);
  if (!dir) { err("[settlement-shadow] carry: refused (not-found)"); return done(1, p.id, " reason=not-found"); }
  if (p.verb === "remove") {
    try {
      const gone = join(root, `.capture-removing-${process.pid}-${p.id}`);
      renameSync(dir, gone);
      rmSync(gone, { recursive: true, force: true });
    } catch (e) { err(`[settlement-shadow] carry: remove failed (${e.code ?? "error"})`); return done(1, p.id, ` reason=${e.code ?? "error"}`); }
    return done(0, p.id);
  }
  // fetch: the two files, named, from inside the directory; tar's own stdout is the client's stdout
  const t = spawn(tar, ["-cf", "-", "-C", dir.replace(/\\/g, "/"), ...CAPTURE_FILES], { stdio: ["ignore", "pipe", "inherit"] });
  const code = await new Promise((resolve) => {
    t.on("error", () => resolve(1));
    t.stdout.pipe(stdout, { end: false });
    t.on("close", (c) => resolve(c ?? 1));
  });
  return done(code === 0 ? 0 : 1, p.id, code === 0 ? "" : ` reason=tar-${code}`);
}

// ── prod: EXPIRE ──────────────────────────────────────────────────────────────

/**
 * THE STAGING BOUND (Rivet's accepted carriage, point 4). Removes, from the outbox, every published capture past its
 * `expires_at` (the capture's instant + 14 h: the verdict's own definition, verdict.mjs § MAX_AGE_MS), and any hidden
 * leftover (a crashed capture's staging directory, a half-finished removal) older than the same bound by its own mtime. A
 * published capture whose manifest does not read is judged by its directory's mtime, never kept forever.
 * Answers `{ removed: [names], kept: n, failed: [names] }`.
 */
export function expire({ root = DEFAULTS.outbox, now = Date.now(), maxAgeMs = MAX_AGE_MS, log = () => {} } = {}) {
  const out = { removed: [], kept: 0, failed: [] };
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const path = join(root, e.name);
    const published = PUBLISHED_ID.test(e.name);
    const hidden = /^\.capture-(staging|removing)-/.test(e.name);
    if (!published && !hidden) continue;
    let expiresAt;
    try {
      if (published) expiresAt = Date.parse(JSON.parse(readFileSync(join(path, MANIFEST_FILE), "utf8")).captured_at) + maxAgeMs;
    } catch { /* judged by mtime below */ }
    if (!Number.isFinite(expiresAt)) { try { expiresAt = statSync(path).mtimeMs + maxAgeMs; } catch { continue; } }
    if (now <= expiresAt) { out.kept++; continue; }
    try {
      const gone = published ? join(root, `.capture-removing-${process.pid}-${e.name}`) : path;
      if (published) renameSync(path, gone);
      rmSync(gone, { recursive: true, force: true });
      out.removed.push(e.name);
      log(`expired ${e.name}`);
    } catch { out.failed.push(e.name); }
  }
  return out;
}

// ── town-rig: the ssh boundary ────────────────────────────────────────────────

/**
 * The ssh the rig's pull and send go through. The arguments are the never-prompt ones: BatchMode (no password, no
 * passphrase, no host-key question), only the named key, a host key that must already be known, and a bounded connect.
 * `bin` and `pre` exist so a test can stand a program of its own where ssh is. Answers an async function
 * `(remoteCommand|null, { input?, stdoutTo? }) => { code, stdout }`; stderr passes through to the unit's journal.
 */
export function sshArgs({ host, user, key, port = null, knownHosts = null, pre = [] }) {
  return [...pre, "-T", "-i", key, "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=30", "-o", "ServerAliveInterval=15", ...(knownHosts ? ["-o", `UserKnownHostsFile=${knownHosts}`] : []),
    ...(port ? ["-p", String(port)] : []), `${user}@${host}`];
}

export function makeSsh({ bin = "ssh", ...target }) {
  return (remoteCommand, { input = null, stdoutTo = null } = {}) => new Promise((resolve) => {
    const args = [...sshArgs(target), ...(remoteCommand === null ? [] : [remoteCommand])];
    let child;
    try { child = spawn(bin, args, { stdio: [input === null ? "ignore" : "pipe", "pipe", "inherit"] }); } catch (error) { resolve({ code: 255, stdout: "", error }); return; }
    let text = "";
    if (stdoutTo) child.stdout.pipe(stdoutTo); else child.stdout.on("data", (d) => { if (text.length < 65536) text += d.toString("utf8"); });
    child.on("error", (error) => resolve({ code: 255, stdout: text, error }));
    child.on("close", (code) => resolve({ code: code ?? 255, stdout: text }));
    if (input !== null) { child.stdin.on("error", () => {}); child.stdin.end(input); }
  });
}

// ── town-rig: PULL ────────────────────────────────────────────────────────────

/**
 * VERIFY A DIRECTORY AS THE CAPTURE ITS MANIFEST CLAIMS. `{ ok: true, manifest, manifest_sha256 }` or `{ ok: false, reason }`.
 * The capture defines its own digests (src/settlement-shadow/manifest.mjs), and this is those definitions, imported:
 *   - the directory holds exactly capture.dump and manifest.json, both plain files;
 *   - the manifest's `id` is the digest of what it claims (captureId), so an edited manifest is not the same capture;
 *   - the directory's name is that manifest's published name (its instant and the first 12 hex of `id`);
 *   - capture.dump's size and SHA-256 are the manifest's `dump_bytes` and `dump_sha256`.
 * There is no digest held anywhere outside the capture to check it against: this proves the bytes are the ones the manifest
 * summed and the manifest is self-consistent, which catches a damaged or half-carried transfer. It is not authentication.
 * (`manifest_sha256`, the digest of the manifest file's own bytes, is what the run's verdict carries, taken by the run
 * itself in manifest.mjs § verifyCapture; it is returned here only so the pull can journal it.)
 */
export async function verifyCaptureDir(dir, name) {
  try {
    const names = readdirSync(dir).sort();
    if (names.join("/") !== [...CAPTURE_FILES].sort().join("/")) return { ok: false, reason: "files" };
    if (!CAPTURE_FILES.every((f) => lstatSync(join(dir, f)).isFile())) return { ok: false, reason: "files" };
    const raw = readFileSync(join(dir, MANIFEST_FILE));
    const m = JSON.parse(raw.toString("utf8"));
    if (typeof m?.id !== "string" || typeof m.captured_at !== "string" || typeof m.dump_sha256 !== "string" || !Number.isSafeInteger(m.dump_bytes)) return { ok: false, reason: "manifest" };
    if (captureId(m) !== m.id) return { ok: false, reason: "manifest-id" };
    if (publishedName(m) !== name) return { ok: false, reason: "name" };
    const { sha256, bytes } = await fileDigest(join(dir, DUMP_FILE));
    if (bytes !== m.dump_bytes) return { ok: false, reason: "dump-size" };
    if (sha256 !== m.dump_sha256) return { ok: false, reason: "dump-sha256" };
    return { ok: true, manifest: m, manifest_sha256: sha256hex(raw) };
  } catch (e) { return { ok: false, reason: `unreadable-${e.code ?? "error"}` }; }
}

/** Extraction runs as root on bytes from prod: take no owner and no mode (setuid included) from the archive. Only the two named members. */
export const tarExtractArgs = (dir) => ["-xf", "-", "--no-same-owner", "--no-same-permissions", "-C", dir.replace(/\\/g, "/"), ...CAPTURE_FILES];

/**
 * PULL ONE CAPTURE INTO THE RUN'S INBOX, VERIFY IT, AND ONLY THEN TELL PROD TO REMOVE ITS COPY.
 * Exit 0 pulled, verified and removed on prod; 1 failed (a mismatch KEEPS prod's copy); 3 nothing published; 6 pulled and
 * verified but prod's removal failed (the capture is safe here; prod's expiry sweep bounds the copy there).
 * It lands in `<inbox>/<id>` by one rename of a hidden staging directory, so the run (which reads the inbox) never sees half
 * a capture. `owner`, when given, is chown'ed over the directory (the rig runs this as root, the shadow unit as its own user).
 */
export async function pull({ ssh, inbox, owner = null, tar = "tar", chown = (who, dir) => runChild("chown", ["-R", who, dir]), log = console.log, err = console.error } = {}) {
  const latest = await ssh("latest");
  if (latest.code !== 0) { err(`[settlement-shadow] pull: latest failed (${latest.code})`); return 1; }
  const id = latest.stdout.trim();
  if (id === "") { err("[settlement-shadow] pull: nothing is published on prod"); return 3; }
  if (!PUBLISHED_ID.test(id)) { err("[settlement-shadow] pull: prod named an id that is not a published capture"); return 1; }

  const final = join(inbox, id);
  let staging = null;
  if (!existsSync(final)) {
    mkdirSync(inbox, { recursive: true, mode: 0o700 });
    staging = join(inbox, `.pull-${process.pid}-${id}`);
    mkdirSync(staging, { mode: 0o700 });
    const x = spawn(tar, tarExtractArgs(staging), { stdio: ["pipe", "ignore", "inherit"] });
    const extracted = new Promise((resolve) => { x.on("error", () => resolve(1)); x.on("close", (c) => resolve(c ?? 1)); x.stdin.on("error", () => {}); });
    const f = await ssh(`fetch ${id}`, { stdoutTo: x.stdin });
    const xc = await extracted;
    if (f.code !== 0 || xc !== 0) { rmSync(staging, { recursive: true, force: true }); err(`[settlement-shadow] pull: fetch ${id} failed (ssh ${f.code}, tar ${xc}); prod's copy is kept`); return 1; }
  }
  // a capture left in the inbox by an earlier pull that died before its remove is verified where it lies
  const v = await verifyCaptureDir(staging ?? final, id);
  if (!v.ok) {
    if (staging) rmSync(staging, { recursive: true, force: true });
    err(`[settlement-shadow] pull: ${id} does not verify (${v.reason}); prod's copy is kept`);
    return 1;
  }
  if (staging) renameSync(staging, final);
  // On the leftover path too (idempotent): a pull that died or failed its chown after the rename must not let the next one
  // remove prod's copy over a root-only capture the shadow's user cannot read.
  if (owner) { const c = await chown(owner, final); if (c.code !== 0) { err(`[settlement-shadow] pull: chown ${owner} failed; prod's copy is kept`); return 1; } }
  const rm = await ssh(`remove ${id}`);
  if (rm.code !== 0) { err(`[settlement-shadow] pull: ${id} is verified in the inbox, but prod's remove failed (${rm.code}); its expiry sweep bounds that copy`); return 6; }
  log(`[settlement-shadow] pull: ${id} delivered and verified (dump ${v.manifest.dump_bytes} bytes sha256 ${v.manifest.dump_sha256}, manifest sha256 ${v.manifest_sha256}); prod's copy removed`);
  return 0;
}

// ── town-rig: SEND ────────────────────────────────────────────────────────────

/**
 * SEND EVERY WAITING VERDICT, OLDEST FIRST (accept refuses an older one after a newer, so order matters), to the receive
 * key. A verdict leaves the outbox only on exit 0: a refusal (accept's 1, with its reason on stderr, which passes to the
 * journal), a lock timeout (75) or a failed connection (ssh's 255) keeps the file. Exit 0 when every one was delivered or
 * none waited; 1 when any stayed.
 */
export async function send({ ssh, outbox, log = console.log, err = console.error } = {}) {
  let files;
  try {
    files = readdirSync(outbox).filter((f) => VERDICT_FILE.test(f)).map((f) => ({ f, t: statSync(join(outbox, f)).mtimeMs })).sort((a, b) => a.t - b.t || (a.f < b.f ? -1 : 1)).map((x) => x.f);
  } catch (e) { if (e.code === "ENOENT") return 0; err(`[settlement-shadow] send: the outbox does not read (${e.code})`); return 1; }
  let stayed = 0;
  for (const f of files) {
    const path = join(outbox, f);
    const bytes = readFileSync(path);
    if (bytes.length > MAX_VERDICT_BYTES) { err(`[settlement-shadow] send: ${f} is over ${MAX_VERDICT_BYTES} bytes; kept, not sent`); stayed++; continue; }
    const r = await ssh(null, { input: bytes });
    if (r.code === 0) { unlinkSync(path); log(`[settlement-shadow] send: ${f} installed; removed from the outbox`); continue; }
    err(`[settlement-shadow] send: ${f} not installed (exit ${r.code}); kept in the outbox`);
    stayed++;
  }
  return stayed === 0 ? 0 : 1;
}

// ── the launchers' one entry ──────────────────────────────────────────────────

const flag = (argv, name) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1] ?? null; };

/** `main("receive" | "carry" | "pull" | "send" | "expire", argv)`: the admin's arguments (never the client's) over the packet's defaults. */
export async function main(which, argv = []) {
  const f = (n, d) => flag(argv, n) ?? d;
  const target = () => {
    const host = flag(argv, "--host"), user = flag(argv, "--user"), key = flag(argv, "--key");
    if (!host || !user || !key) return null;
    return { host, user, key, port: flag(argv, "--port"), knownHosts: flag(argv, "--known-hosts") };
  };
  if (which === "receive") {
    const lock = f("--lock", DEFAULTS.lock);
    return receive({ office: f("--office", DEFAULTS.office), slot: f("--slot", DEFAULTS.slot), lock, logFile: f("--log", DEFAULTS.receiveLog), lockCmd: lockArgv(lock) });
  }
  if (which === "carry") return carry({ root: f("--outbox", DEFAULTS.outbox), logFile: f("--log", DEFAULTS.carryLog) });
  if (which === "expire") {
    const r = expire({ root: f("--outbox", DEFAULTS.outbox), log: console.log });
    console.log(`[settlement-shadow] expire: ${r.removed.length} removed, ${r.kept} kept, ${r.failed.length} failed`);
    return r.failed.length ? 1 : 0;
  }
  const t = target();
  if (!t) { console.error(`usage: settlement-shadow-${which} --host <prod> --user <user> --key <private key file> [--port n] [--known-hosts file] ${which === "pull" ? "--inbox <dir> [--chown <user>]" : "--outbox <dir>"}`); return 2; }
  const ssh = makeSsh(t);
  if (which === "pull") {
    const inbox = flag(argv, "--inbox");
    if (!inbox) { console.error("usage: settlement-shadow-pull --inbox <dir> ..."); return 2; }
    return pull({ ssh, inbox, owner: flag(argv, "--chown") });
  }
  if (which === "send") {
    const outbox = flag(argv, "--outbox");
    if (!outbox) { console.error("usage: settlement-shadow-send --outbox <dir> ..."); return 2; }
    return send({ ssh, outbox });
  }
  console.error(`settlement-shadow: unknown command ${which}`);
  return 2;
}
