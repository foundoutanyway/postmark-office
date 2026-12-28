// uat-snapshot-trust.test.mjs — THE TESTING SITE'S STAMP TRUST REACHES THE CROSSING'S SNAPSHOT VERIFY, and the live town's
// snapshot verify is untouched by it (POS-1516).
//
//   node --test test/uat-snapshot-trust.test.mjs
//
// Why: the Testing site signs its own mints with its own key, so its ledger is a prod-signed prefix followed by lines signed there
// (POS-1214). POS-1320's crossing verifies on a snapshot, in a profile of its own, and serve handed the trust to the clone
// profile's `verify` alone: under the live town's ferry, the Testing site's own lines were refused.
//
// LAW (Wright, 2026-11-24 14:32:35Z on POS-1213): "with no UAT file bound, every path behaves exactly as today, byte for byte."
// And the paired contract: "Explicitly requested but unusable UAT trust fails closed."
//
// WHAT RUNS HERE. The real `serve --snapshot`, the real runner and the town's real verifier as the office pins them, over a real
// snapshot (tools/ferry-snapshot.mjs) of an invented town whose mail, mints and signatures are all lawful. serve runs from an
// OFFICE FOLDER BUILT FROM THE UNIT'S OWN BIND LINES: exactly the files deploy/postmark-town-verify-snapshot@.service binds under
// /srv/postmark-office, and, on the Testing site's side, the files and the environment its drop-in adds. So prod's side has no
// src/stamp-trust.mjs at all, and a drop-in that forgets a bind is red here, not at a crossing. Two paths are the fixture's: the
// pins (made for a town with an invented key) and the one fixed trust path, a constant rewritten in the copied policy file.
// WHAT DOES NOT: systemd. That it makes these binds is the box's to show (deploy/uat/README.md § Switching the ferry over).
//
// THE CAN-FAIL FLIPS (each reds the named test):
//   · town-tool-sandbox § serve: hand the trust to `verify` alone, as before → "THE TESTING SITE" and "ASKED FOR AND UNUSABLE";
//   · the same line: hand sandboxTrustEnv no snapshot → "a trust file inside the snapshot";
//   · town-tool-sandbox § sandboxTrustEnv: answer {} when the policy throws (fall back to prod's key) → "ASKED FOR AND UNUSABLE";
//   · the drop-in: drop either bind, or the Environment= → "THE TESTING SITE";
//   · town-tool-sandbox § sandboxTrustEnv: drop the unset check (always ask) → "PROD CONTROL".

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyTownModule, pinTown } from "./helpers/pinned-town.mjs";
import { DECOY_ENV } from "./helpers/town-tool-socket.mjs";
import { makeSnapshot } from "../tools/ferry-snapshot.mjs";
import { UAT_TRUST_ENV, UAT_TRUST_PATH } from "../src/stamp-trust.mjs";
import { PIN_ROOT, readPins } from "../src/town-tool.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const UNIT = "deploy/postmark-town-verify-snapshot@.service";
const DROPIN = "deploy/uat/postmark-town-verify-snapshot-stamp-trust.conf";
const SRV = "/srv/postmark-office/";
const scratch = tempDir("uat-snapshot-trust-");
let seq = 0;
const fresh = (what) => { const d = join(scratch, `${what}-${++seq}`); mkdirSync(d, { recursive: true }); return d; };

const keyPair = () => {
  const k = generateKeyPairSync("ed25519");
  return { pub: k.publicKey.export({ type: "spki", format: "pem" }), priv: k.privateKey.export({ type: "pkcs8", format: "pem" }) };
};
const BASE = keyPair(), UAT = keyPair();
const ENGINE = await import(pathToFileURL(join(PIN_ROOT, "tools", "stamp-mint.mjs")).href);
const LEDGER = join("WHITE_PAGES", "stamp-ledger.md");

// ── the town: invented, and wholly lawful ───────────────────────────────────

/**
 * A committed town whose ledger the town's own `--append` founded under BASE and, with `suffix`, went on under that key: the second
 * letters' mints, signed by it. Every line is owed and paid, so the real verifier has only the signatures left to refuse.
 */
function town({ suffix = null } = {}) {
  const repo = fresh("town");
  const put = (p, body) => { mkdirSync(dirname(join(repo, p)), { recursive: true }); writeFileSync(join(repo, p), body); };
  put("tools/stamp-pubkey.pem", BASE.pub); // first, so the copied verifier keeps this key and not the shipped pin's
  for (const m of ["stamp-verify.mjs", "stamp-mint.mjs"]) copyTownModule(PIN_ROOT, repo, m);
  put("tools/github-ids.json", JSON.stringify({ dora: { id: 4 }, carl: { id: 5 } }));
  put("tools/households.json", JSON.stringify({ households: { keep: { residents: ["dora"], accounts: [{ id: 4 }] }, castle: { residents: ["carl"], accounts: [{ id: 5 }] } } }));
  for (const h of ["dora", "carl"]) put(`WHITE_PAGES/${h}/ADDRESS.md`, `---\nhandle: ${h}\n---\n`);
  put("WHITE_PAGES/mail-ledger.md", "# ledger\n\n- 2026-10-27 · a-1 · dora → carl · thread: new\n");
  const keys = fresh("keys");
  const mint = (key) => {
    const f = join(keys, `${++seq}.pem`);
    writeFileSync(f, key.priv);
    execFileSync(process.execPath, [join(repo, "tools", "stamp-mint.mjs"), "--append", "--key", f, "--repo", repo], { stdio: ["ignore", "pipe", "pipe"] });
    return ENGINE.parseStampLedger(readFileSync(join(repo, LEDGER), "utf8")).map((e) => e.canonical);
  };
  const prefix = mint(BASE);
  const afterSeal = ENGINE.sealChain(prefix).at(-1);
  let lines = prefix.length;
  if (suffix) {
    appendFileSync(join(repo, "WHITE_PAGES/mail-ledger.md"), "- 2026-10-28 · b-1 · carl → dora · thread: new\n");
    lines = mint(suffix).length;
    assert.ok(lines > prefix.length, "the second letter owed at least one line, so there is a suffix to sign");
  }
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@postmark.invalid", ...a], { stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q"); git("config", "core.autocrlf", "false"); git("add", "-A"); git("commit", "-q", "-m", "town");
  return { repo, pinsDir: pinTown(repo), afterSeal, prefix: prefix.length, lines };
}

// ── the office folder the unit sees, built from the unit's own lines ─────────

const settings = (path) => readFileSync(join(OFFICE, path), "utf8").split("\n").filter((l) => /^[A-Za-z]+=/.test(l));
/** Each path the lines bind read-only, one per word, without the optional "-". */
const binds = (lines) => lines.filter((l) => l.startsWith("BindReadOnlyPaths=")).flatMap((l) => l.slice(l.indexOf("=") + 1).split(/\s+/)).map((p) => p.replace(/^-/, ""));

/**
 * One instance of the snapshot profile over `t`'s snapshot: prod's unit alone, or with the Testing site's drop-in (`uat`). `trust`
 * is what stands at the trust path on the box (an object is JSON, null is no file); `trustAt` puts that path elsewhere. Answers
 * the serve's `{ code, answer, err }`, the answer's words decoded, and `names`, the files the instance was given.
 */
async function verifyIn(t, { uat = false, trust = null, trustAt = null, env = {} } = {}) {
  const root = fresh("srv");
  const lines = [...settings(UNIT), ...(uat ? settings(DROPIN) : [])];
  cpSync(t.pinsDir, join(root, "src", "town-pins"), { recursive: true });
  const tree = join(fresh("snapshot"), "tree");
  makeSnapshot({ clone: t.repo, commit: "HEAD", dest: tree, pins: readPins(t.pinsDir) });
  const snap = realpathSync(tree);
  const trustPath = trustAt ? trustAt(snap) : join(fresh("etc"), "stamp-trust.json");
  const names = [];
  for (const p of binds(lines)) {
    if (p === UAT_TRUST_PATH) {
      if (trust !== null) writeFileSync(trustPath, typeof trust === "string" ? trust : JSON.stringify(trust));
      continue;
    }
    if (!p.startsWith(SRV) || p.endsWith("/crossing-snapshot/tree") || p.endsWith("/src/town-pins")) continue;
    const rel = p.slice(SRV.length);
    names.push(rel);
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    copyFileSync(join(OFFICE, rel), join(root, rel));
    if (rel === "src/stamp-trust.mjs") {
      const parts = readFileSync(join(root, rel), "utf8").split(`UAT_TRUST_PATH = "${UAT_TRUST_PATH}"`);
      assert.equal(parts.length, 2, "the fixed path is written once in the policy file");
      writeFileSync(join(root, rel), parts.join(`UAT_TRUST_PATH = ${JSON.stringify(trustPath)}`));
    }
  }
  const unitEnv = Object.fromEntries(lines.filter((l) => l.startsWith("Environment=")).map((l) => l.slice("Environment=".length))
    .map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)]).map(([k, v]) => [k, v === UAT_TRUST_PATH ? trustPath : v]));
  const r = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, "tools", "town-tool-sandbox.mjs"), "serve", "--snapshot", snap],
      { stdio: ["pipe", "pipe", "pipe"], env: { ...DECOY_ENV, ...unitEnv, ...env } });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, answer: out ? JSON.parse(out) : null, err }));
    child.stdin.end(JSON.stringify({ tool: "verify-snapshot", clone: snap }));
  });
  const text = (k) => Buffer.from(r.answer?.[k] ?? "", "base64").toString();
  return { ...r, out: text("out"), said: text("err"), names, trustPath };
}

// CI's Linux always runs these. On Windows the system's own tar does too; Git Bash's reads "G:" as a host.
const probe = spawnSync("tar", ["-c", "-f", "-", "-C", fresh("tar-from"), "."]);
const noTar = spawnSync("tar", ["-x", "-f", "-", "-C", fresh("tar-to")], { input: probe.stdout }).status === 0 ? false : "the snapshot is unpacked by tar, and this one can't take a drive path (run from PowerShell)";
const trustOf = (t, pubkeyPem = UAT.pub) => ({ pubkeyPem, afterSeal: t.afterSeal });
const GREEN = (n) => new RegExp(`^✓ stamp-ledger verifies — ${n} line\\(s\\)`);

test("PROD CONTROL: the snapshot unit as the live town installs it verifies a base-signed ledger, with no trust policy in reach, and refuses a line under any other key", { skip: noTar }, async () => {
  const own = town({ suffix: BASE });
  for (const env of [{}, { [UAT_TRUST_ENV]: "" }]) {
    const r = await verifyIn(own, { env });
    assert.deepEqual([r.code, r.answer.ok, r.answer.exit], [0, true, 0], r.err + r.said);
    assert.match(r.out, GREEN(own.lines));
    assert.doesNotMatch(r.out, /handoff/, "the live town's words, with no handoff side named");
    assert.ok(!r.names.includes("src/stamp-trust.mjs") && r.names.includes("src/stamp-verify-pinned.mjs"), `what the live unit binds: ${r.names.join(", ")}`);
  }
  const other = town({ suffix: UAT });
  const no = await verifyIn(other);
  assert.deepEqual([no.code, no.answer.ok, no.answer.exit], [1, false, 1], no.err);
  assert.match(no.said, new RegExp(`line ${other.prefix + 1}: SIGNATURE FAILS — first divergence`), "a line the live town's key did not sign is refused, in the live town's words");
});

test("THE TESTING SITE: with its drop-in, the snapshot verify takes the prefix under the base key and the lines signed there under its own, and no line under the wrong one", { skip: noTar }, async () => {
  const t = town({ suffix: UAT });
  const r = await verifyIn(t, { uat: true, trust: trustOf(t) });
  assert.deepEqual([r.code, r.answer.ok, r.answer.exit], [0, true, 0], r.err + r.said);
  assert.match(r.out, GREEN(t.lines));
  assert.match(r.out, new RegExp(`handoff: lines 1–${t.prefix} verified under the base key \\(through the trusted seal\\), lines ${t.prefix + 1}–${t.lines} under the handoff key`));
  // never either key on any line: the live town's key past the trusted seal is refused too
  const forged = town({ suffix: BASE });
  const no = await verifyIn(forged, { uat: true, trust: trustOf(forged) });
  assert.deepEqual([no.code, no.answer.exit], [1, 1], no.err);
  assert.match(no.said, new RegExp(`line ${forged.prefix + 1}: SIGNATURE FAILS under the handoff key`));
});

test("ASKED FOR AND UNUSABLE refuses, on a ledger the live town's key alone would pass: it never falls back", { skip: noTar }, async () => {
  // wholly BASE-signed, so a quiet fall back to prod's key would read green: PROD CONTROL above shows that it does
  const t = town({ suffix: BASE });
  const cases = {
    "it can't be read (ENOENT)": { trust: null },
    "it is not JSON": { trust: "{" },
    "a private key is never trust": { trust: trustOf(t, UAT.priv) },
    "it must hold exactly pubkeyPem and afterSeal": { trust: { ...trustOf(t), note: "x" } },
    "afterSeal is not a seal": { trust: { pubkeyPem: UAT.pub, afterSeal: "9" } },
    "the town-tool sandbox reads UAT's trust only at": { trust: trustOf(t), env: { [UAT_TRUST_ENV]: join(scratch, "elsewhere.json") } },
  };
  const verdicts = {};
  for (const [why, c] of Object.entries(cases)) {
    const r = await verifyIn(t, { uat: true, ...c });
    // stage "sandbox" is serve's own refusal: it answers it before it starts the verifier
    verdicts[why] = r.code === 1 && r.answer.ok === false && r.answer.stage === "sandbox" && r.answer.why.startsWith("STAMP_UAT_TRUST names ") && r.answer.why.includes(why)
      ? "refused by name, nothing run" : JSON.stringify([r.code, r.answer.stage, r.answer.why, r.out, r.said]);
  }
  assert.deepEqual(verdicts, Object.fromEntries(Object.keys(cases).map((k) => [k, "refused by name, nothing run"])));
  // and the runner's own refusals, which only it can make: the base key as its own handoff, and a seal this ledger never had
  const same = await verifyIn(t, { uat: true, trust: trustOf(t, BASE.pub) });
  assert.deepEqual([same.code, same.answer.exit, same.out], [1, 2, ""], same.err);
  assert.match(same.said, /NOT verified: .*its key is the base key/);
  const lost = await verifyIn(t, { uat: true, trust: { pubkeyPem: UAT.pub, afterSeal: "8".repeat(64) } });
  assert.deepEqual([lost.code, lost.answer.exit], [1, 1], lost.err);
  assert.match(lost.said, /afterSeal 8{64} is not a seal of this ledger/);
});

test("a trust file inside the snapshot is refused before the verifier runs: trust never comes from the record it checks", { skip: noTar }, async () => {
  const t = town({ suffix: UAT });
  const r = await verifyIn(t, { uat: true, trust: trustOf(t), trustAt: (snap) => join(snap, "stamp-trust.json") });
  assert.ok(existsSync(r.trustPath), "the file is there, and usable but for where it is");
  assert.deepEqual([r.code, r.answer.ok, r.answer.stage], [1, false, "sandbox"], r.err);
  assert.match(r.answer.why, /inside the town clone, and trust never comes from the town it checks/);
});
