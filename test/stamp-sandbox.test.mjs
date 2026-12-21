// stamp-sandbox.test.mjs — the stamp sandbox's own checks can fail (POS-366).
//
// The sandbox (tools/stamp-sandbox.mjs) is the gate every stamp-touching PR
// passes, so its checks are the thing that must not be a probe that cannot go
// red. Each check is driven here into its refusal on a small ledger built with
// the town's OWN engine (the town checkout's tools/stamp-mint.mjs, as the
// sandbox uses it), plus the one property the copy depends on: re-signing a
// ledger under another key moves no seal and verifies under that key.
//
// The whole sandbox run (minutes, a Postgres, the town's history) is not run
// here; it is the command a PR attaches. These are its parts.

import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { join } from "node:path";

import { resignLedger, chainCheck, conservation, holdings, judge } from "../tools/stamp-sandbox.mjs";
import { NO_TOWN, townClone, townModuleUrl } from "./fixture-paths.mjs";

const TOWN = townClone();
const ENGINE = TOWN ? await import(townModuleUrl("tools", "stamp-mint.mjs")) : null;
const SKIP = !TOWN && NO_TOWN;

const keys = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }), pub: publicKey.export({ type: "spki", format: "pem" }) };
};

// A ledger of signed canonicals, built the way appendSigned builds one.
function ledgerOf(canonicals, key) {
  const seals = ENGINE.sealChain(canonicals);
  return `# a test ledger\n\n${canonicals.map((c, i) => `${c} · sig: ${ENGINE.signSeal(seals[i], key)}`).join("\n")}\n`;
}

const BASE = [
  "- 2026-06-12 · rules: stamps-v1",
  "- 2026-06-13 · MINT → ada · 1 · for: letter-a (sent)",
  "- 2026-06-13 · MINT → bea · 1 · for: letter-a (received)",
];

test("re-signing moves no seal, and the copy verifies under the new key, line for line", { skip: SKIP }, () => {
  const a = keys(), b = keys();
  const text = ledgerOf(BASE, a.key);
  const copy = resignLedger(text, b.key, ENGINE);
  const e0 = ENGINE.parseStampLedger(text), e1 = ENGINE.parseStampLedger(copy);
  assert.deepEqual(e1.map((e) => e.canonical), e0.map((e) => e.canonical));
  assert.notDeepEqual(e1.map((e) => e.sig), e0.map((e) => e.sig));
  // every line of the copy checks under b, from an empty prefix
  assert.deepEqual(chainCheck(ENGINE, "", copy, b.pub).problems, []);
  // and the original does not
  assert.ok(chainCheck(ENGINE, "", text, b.pub).problems.length === BASE.length);
});

test("the chain check refuses a rewritten past, a forged signature and an unsigned line", { skip: SKIP }, () => {
  const k = keys();
  const prev = ledgerOf(BASE, k.key);
  const next = ledgerOf([...BASE, "- 2026-06-14 · MINT → ada · 1 · for: letter-b (sent)"], k.key);
  assert.deepEqual(chainCheck(ENGINE, prev, next, k.pub).problems, []);

  const rewritten = next.replace("letter-a (sent)", "letter-z (sent)");
  assert.match(chainCheck(ENGINE, prev, rewritten, k.pub).problems.join("\n"), /append-only/);

  const forged = next.replace(/sig: \S+\n$/, `sig: ${"A".repeat(86)}\n`);
  assert.match(chainCheck(ENGINE, prev, forged, k.pub).problems.join("\n"), /bad signature at line 4/);

  const unsigned = `${prev}- 2026-06-14 · MINT → ada · 1 · for: letter-b (sent)\n`;
  assert.match(chainCheck(ENGINE, prev, unsigned, k.pub).problems.join("\n"), /unsigned line 4/);
});

test("conservation refuses a resident below zero", { skip: SKIP }, () => {
  const ok = ENGINE.parseStampLedger(BASE.join("\n"));
  assert.deepEqual(conservation(ENGINE, ok), []);
  const over = ENGINE.parseStampLedger([...BASE, "- 2026-06-14 · ada → bea · 3 · via: mail:letter-c"].join("\n"));
  assert.match(conservation(ENGINE, over).join("\n"), /ada is negative \(-2\)/);
});

test("the judge holds every number the script writes, and every resident it does not name", { skip: SKIP }, () => {
  const before = holdings(ENGINE, ENGINE.parseStampLedger(BASE.join("\n")));
  const added = ["- 2026-06-14 · MINT → ada · 1 · for: letter-b (sent)", "- 2026-06-14 · MINT → cid · 1 · for: letter-b (received)"];
  const all = ENGINE.parseStampLedger([...BASE, ...added].join("\n"));
  const after = holdings(ENGINE, all);
  const appended = all.slice(BASE.length);

  assert.deepEqual(judge(ENGINE, { lines: { mint: 2 }, bal: { ada: 1, cid: 1 } }, before, after, appended).problems, []);
  // a wrong count, a wrong figure, a resident moved without being named
  assert.match(judge(ENGINE, { lines: { mint: 1 }, bal: { ada: 1, cid: 1 } }, before, after, appended).problems.join("\n"), /lines of kind mint: expected 1, got 2/);
  assert.match(judge(ENGINE, { lines: { mint: 2 }, bal: { ada: 2, cid: 1 } }, before, after, appended).problems.join("\n"), /ada: balance moved 1, expected 2/);
  assert.match(judge(ENGINE, { lines: { mint: 2 }, bal: { ada: 1 } }, before, after, appended).problems.join("\n"), /cid was not named and its balance moved 1/);
  // a household's sum
  assert.deepEqual(judge(ENGINE, { lines: { mint: 2 }, sums: [{ handles: ["ada", "cid"], bal: 2 }] }, before, after, appended).problems, []);
});

// THE MINT COMPARISON (POS-366): the store's runner held to the town's own
// --append, run again at the head the runner started on. A small town built from
// the checkout's own files (every room's ADDRESS, the first 300 deliveries, the
// first 40 ledger lines re-signed under a test key); the "runner's" ledger is the
// one the town wrote (agrees), or the same with one line gone (named).
test("the mint comparison agrees with the town's own --append, and names the first line that does not", { skip: SKIP }, async () => {
  const { compareMints } = await import("../tools/stamp-sandbox.mjs");
  const { key } = keys();
  const dir = tempDir("sandbox-mints-");
  try {
    const town = join(dir, "town");
    const g = (...a) => execFileSync("git", ["-C", town, ...a], { encoding: "utf8" }).trim();
    cpSync(join(TOWN, "tools"), join(town, "tools"), { recursive: true });
    for (const e of readdirSync(join(TOWN, "WHITE_PAGES"), { withFileTypes: true })) {
      const addr = join(TOWN, "WHITE_PAGES", e.name, "ADDRESS.md");
      if (e.isDirectory() && existsSync(addr)) cpSync(addr, join(town, "WHITE_PAGES", e.name, "ADDRESS.md"));
    }
    const mail = readFileSync(join(TOWN, "WHITE_PAGES", "mail-ledger.md"), "utf8").replace(/\r\n/g, "\n").split("\n").filter((l) => l.startsWith("- ")).slice(0, 300);
    writeFileSync(join(town, "WHITE_PAGES", "mail-ledger.md"), `# Mail ledger\n\n${mail.join("\n")}\n`);
    const canon = ENGINE.parseStampLedger(readFileSync(join(TOWN, "WHITE_PAGES", "stamp-ledger.md"), "utf8")).slice(0, 40).map((e) => e.canonical);
    ENGINE.appendSigned(town, canon, key);
    const keyPath = join(dir, "key.pem");
    writeFileSync(keyPath, key);
    execFileSync("git", ["init", "-q", town]);
    g("config", "core.autocrlf", "false");
    const commit = (m) => { g("add", "-A"); g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", m); return g("rev-parse", "HEAD"); };
    const before = commit("the town");
    const LEDGER = join(town, "WHITE_PAGES", "stamp-ledger.md");
    execFileSync(process.execPath, [join(town, "tools", "stamp-mint.mjs"), "--append", "--key", keyPath, "--repo", town]);
    const good = readFileSync(LEDGER, "utf8");
    assert.ok(ENGINE.parseStampLedger(good).length > canon.length + 1, "the fixture owes lines");
    const agrees = commit("mint: as the town's --append");
    writeFileSync(LEDGER, good.replace(/\n[^\n]*\n$/, "\n"));
    const short = commit("mint: one line short");
    const sb = { dir, town, keyPath, engine: ENGINE, store: { url: () => "postgres://none@127.0.0.1:1/none" } };

    sb.mintRuns = [{ before, after: agrees }, { before: agrees, after: agrees }];
    assert.deepEqual(await compareMints(sb), [], "a pass the town would write, and a pass that owed nothing, agree");
    assert.deepEqual(sb.mintRuns, [], "each pass is compared once");
    const owed = ENGINE.parseStampLedger(good).length - canon.length;
    assert.deepEqual(sb.mintCompared, { passes: 2, lines: owed }, "it counts the passes run again and the lines held side by side");
    sb.mintRuns = [{ before, after: short }];
    const p = await compareMints(sb);
    const n = ENGINE.parseStampLedger(good).length;
    assert.equal(p.length, 1);
    assert.ok(p[0].includes(`line ${n} differs (the town's --append wrote ${n - canon.length} line(s), the store's runner ${n - 1 - canon.length})`), p[0]);
    assert.match(p[0], /store runner : \(no line\)/);
    sb.mintRuns = [{ before, after: before }];
    assert.match((await compareMints(sb))[0] ?? "", /line \d+ differs/, "a pass that appended nothing where the town owes lines is named too");
    assert.equal(readFileSync(LEDGER, "utf8"), good.replace(/\n[^\n]*\n$/, "\n"), "the comparison leaves the town's own checkout alone");
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("a comparison that compared nothing is RED: no pass, or no line", async () => {
  const { mintComparisonProblem } = await import("../tools/stamp-sandbox.mjs");
  assert.match(mintComparisonProblem(undefined), /compared no runner pass/);
  assert.match(mintComparisonProblem({ passes: 0, lines: 0 }), /compared no runner pass/);
  assert.match(mintComparisonProblem({ passes: 3, lines: 0 }), /compared 3 runner pass\(es\) and no ledger line/);
  assert.equal(mintComparisonProblem({ passes: 3, lines: 41 }), null);
});

// POS-1309: the run starts in production's shape, and the store is held to its export after every step with no catch-up
test("the store starts behind its export in prod's proportion: a valid prefix, never empty, never whole", async () => {
  const { behindPrefix, PROD_BEHIND } = await import("../tools/stamp-sandbox.mjs");
  assert.equal(behindPrefix(PROD_BEHIND.exported), PROD_BEHIND.held, "prod's own numbers give prod's prefix");
  assert.equal(behindPrefix(36_075), Math.floor(36_075 * 44_110 / 47_204));
  assert.equal(behindPrefix(2), 1, "at least one line behind");
  assert.equal(behindPrefix(1), 0);
  for (const n of [3, 10, 1000, 36_075]) assert.ok(behindPrefix(n) > 0 && behindPrefix(n) < n, `${n}: a prefix strictly behind`);
});

test("the store against its export: equal heads with the switch on, an unmoved store with it off, and every other shape named", async () => {
  const { storeAgainstExport } = await import("../tools/stamp-sandbox.mjs");
  const entries = [{ canonical: "a", sig: "s1" }, { canonical: "b", sig: "s2" }, { canonical: "c", sig: "s3" }];
  const seals = ["x1", "x2", "x3"];
  const row = (i) => ({ seq: i + 1, canonical: entries[i].canonical, sig: entries[i].sig, seal: seals[i] });
  assert.deepEqual(storeAgainstExport({ on: true, head: row(2), entries, seals }), [], "the head IS the export's last line");
  assert.match(storeAgainstExport({ on: true, head: row(1), entries, seals })[0], /went around the store, which is now 1 line\(s\) behind/);
  assert.match(storeAgainstExport({ on: true, head: null, entries, seals })[0], /the store's head is empty and the export holds 3/);
  assert.match(storeAgainstExport({ on: true, head: { ...row(2), seal: "forged" }, entries, seals })[0], /is not the export's line 3/);
  assert.deepEqual(storeAgainstExport({ on: false, head: row(1), before: row(1), entries, seals }), [], "switch unset: the store held still");
  assert.match(storeAgainstExport({ on: false, head: row(2), before: row(1), entries, seals })[0], /the store moved with the switch unset/);
});
