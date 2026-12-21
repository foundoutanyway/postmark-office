// world-report-shadow-card.test.mjs — the /ops/world "settlement shadow" card (POS-1419).
//   node --test test/world-report-shadow-card.test.mjs
//
// LAW (POS-1419/e, Darko, 2026-12-08): "Pause it until the move lands". The roll-call manifest row for
// postmark-settlement-shadow.timer says `stage: "parked"`, and while it does the world dashboard's shadow card is a
// neutral note, not a standing warning. Rivet's words on POS-1419: "Use the manifest's parked state for a neutral card,
// retaining the last verdict as dated history. Don't infer deliberate pause from age alone."
//
// The generator is a top-level script (it does its work at import), so the card is read where the operator reads it:
// run tools/world-report.mjs over a world-in-a-bottle and a town-in-a-bottle (real git repos, invented data), with the
// verdict file and the manifest pointed at fixtures, and read index.html. The manifest fixtures are the repo's own
// deploy/box-rollcall-manifest.json with only the shadow row's stage set, so the row's other fields are the real ones.
// The generator also tries the site pin over the network and fails soft (8 s cap), so each run can take that long.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const GEN = join(ROOT, "tools", "world-report.mjs");
const SHADOW_UNIT = "postmark-settlement-shadow.timer";

const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
function initRepo(dir) {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.email", "test@example.invalid"]);
  git(dir, ["config", "user.name", "test"]);
}
function commitAll(dir, msg) { git(dir, ["add", "-A"]); git(dir, ["commit", "-q", "-m", msg]); }

const root = tempDir("world-report-shadow-card-");

const town = join(root, "town");
initRepo(town);
mkdirSync(join(town, "WHITE_PAGES"), { recursive: true });
writeFileSync(join(town, "WHITE_PAGES", "stamp-ledger.md"), "# stamp-ledger\n\n- 2026-06-12 · rules: stamps-v1\n");
commitAll(town, "town fixture");

const world = join(root, "world");
initRepo(world);
mkdirSync(join(world, "WORLD"), { recursive: true });
writeFileSync(join(world, "WORLD", "world-state.json"), JSON.stringify({
  marks: [{ id: "ada/the-shed", by: "ada", household: "ada", tier: "market", sovereign: true, stamps: 0, date: "2026-06-14" }],
}, null, 2));
commitAll(world, "world fixture");
git(world, ["update-ref", "refs/remotes/origin/main", "HEAD"]); // the generator reads origin/main, never the working tree

// The real manifest, with the shadow row's stage set.
function manifestWith(stage) {
  const m = JSON.parse(readFileSync(join(ROOT, "deploy", "box-rollcall-manifest.json"), "utf8"));
  const row = m.units.find((r) => r.unit === SHADOW_UNIT);
  assert.ok(row, `deploy/box-rollcall-manifest.json has no row for ${SHADOW_UNIT}`);
  row.stage = stage;
  if (stage === "retired") { row.retired_because = "POS-1446's cutover: the shadow runs on the Beelink (fixture)"; delete row.parked_because; }
  return m;
}
const hoursAgo = (h) => new Date(Date.now() - h * 3.6e6).toISOString();

let n = 0;
/** Run the generator; return the shadow card's HTML (the one tile whose label starts with `labelStart`). */
function runCard({ manifestPath, verdict, slot = join(root, "no-slot") }) {
  const dir = join(root, `run-${++n}`);
  mkdirSync(dir, { recursive: true });
  const shadowFile = join(dir, "settlement-shadow.json");
  if (verdict) writeFileSync(shadowFile, JSON.stringify(verdict));
  const out = join(dir, "out");
  execFileSync(process.execPath, [GEN], {
    encoding: "utf8",
    env: {
      ...process.env, WORLD_CLONE: world, TOWN_CLONE: town, OUT_DIR: out,
      OFFICE_TELEMETRY: join(dir, "no-telemetry"), SHADOW_FILE: shadowFile, ROLLCALL_MANIFEST: manifestPath, SHADOW_SLOT: slot,
    },
  });
  const html = readFileSync(join(out, "index.html"), "utf8");
  const cards = [...html.matchAll(/<div class="kpi[^"]*"><span class="k-l">[^<]*(?:shadow)[^<]*<\/span>.*?<\/div>/g)].map((m) => m[0]);
  assert.equal(cards.length, 1, `exactly one shadow card on the page, got ${cards.length}`);
  return cards[0];
}

function writeManifest(stage) {
  const p = join(root, `manifest-${stage}-${++n}.json`);
  writeFileSync(p, JSON.stringify(manifestWith(stage)));
  return p;
}

test("parked row: a neutral, labelled card with the last verdict as dated history (an old file does not warn)", () => {
  const at = hoursAgo(30 * 24);
  const card = runCard({ manifestPath: writeManifest("parked"), verdict: { at, status: "would-settle", detail: "ok" } });
  assert.match(card, /settlement shadow — parked/, "labelled as parked");
  assert.match(card, /<span class="k-v">parked<\/span>/, "value says parked");
  assert.match(card, /paused on purpose \(POS-1419\)/, "says it is deliberate and names the issue");
  assert.match(card, new RegExp(`last verdict would-settle, ${at.slice(0, 10)} ${at.slice(11, 16)} UTC, 7[0-9]{2}\\.\\dh old`), "the last verdict is dated history");
  assert.doesNotMatch(card, /k-warn|k-bad/, "neutral: no warn and no bad class");
  assert.doesNotMatch(card, /class="kpi k-/, "no status class at all");
});

test("parked row with no verdict file: still neutral, and says there is none", () => {
  const card = runCard({ manifestPath: writeManifest("parked"), verdict: null });
  assert.match(card, /settlement shadow — parked/);
  assert.match(card, /no verdict on file/);
  assert.doesNotMatch(card, /k-warn|k-bad/);
});

test("live row with a stale verdict file: the card is the old one and warns (age alone never reads as a pause)", () => {
  const card = runCard({ manifestPath: writeManifest("live"), verdict: { at: hoursAgo(30 * 24), status: "would-settle", detail: "ok" } });
  assert.match(card, /^<div class="kpi k-warn"><span class="k-l">next crossing \(shadow\)<\/span>/);
  assert.match(card, /<span class="k-v">would-settle<\/span>/);
  assert.doesNotMatch(card, /parked/);
});

test("live row with a refusing verdict: still bad, as before", () => {
  const card = runCard({ manifestPath: writeManifest("live"), verdict: { at: hoursAgo(1), status: "would-refuse", detail: "grammar suite would go red" } });
  assert.match(card, /^<div class="kpi k-bad">/);
  assert.match(card, /grammar suite would go red/);
});

test("manifest unreadable: today's behaviour, a stale live verdict still warns (a failed read never hides a warning)", () => {
  const card = runCard({ manifestPath: join(root, "no-such-manifest.json"), verdict: { at: hoursAgo(30 * 24), status: "would-settle", detail: "ok" } });
  assert.match(card, /^<div class="kpi k-warn"><span class="k-l">next crossing \(shadow\)<\/span>/);
  assert.doesNotMatch(card, /parked/);
});

// ── RETIRED: the cutover (POS-1462, POS-1446) ────────────────────────────────
// Once the row is retired, the shadow runs on the Beelink and the card reads the receiver's delivered slot through
// verdict.mjs § readSlot (the sentinel's reader), or says "moved". The retired prod file is never read: here it holds an
// old would-refuse with a telling detail, and no retired card may show it or warn over it. CAN-FAIL FLIP: treat a
// retired row as a live one (all three retired tests go red; the five above stay green).
const { acceptVerdict, composeVerdict, STAGES, NOT_REHEARSED } = await import("../src/settlement-shadow/verdict.mjs");
const OLD_PROD_FILE = { at: hoursAgo(30 * 24), status: "would-refuse", detail: "THE-RETIRED-PROD-FILE-SAYS-THIS" };
/**
 * A slot the receiver installed: a verdict/2 captured `capturedAgoH` ago, would-settle (with `warnings`, if any) or refusing at
 * the printout (POS-1542: week 50's crossing; the steps a shadow does not rehearse are `not-run` in every verdict).
 */
function deliveredSlot({ capturedAgoH = 1, refuse = false, warnings = [], unmeasured = false } = {}) {
  const H64 = (c) => c.repeat(64), C40 = (c) => c.repeat(40);
  // `unmeasured` (POS-1542 F2): the preflight warned at seal-dry and the chain went on, every later stage run
  const stages = STAGES.map((name) => ({ name, ms: 1, outcome: Object.hasOwn(NOT_REHEARSED, name) ? "not-run"
    : unmeasured && name === "seal-dry" ? "failed"
    : !refuse || STAGES.indexOf(name) < STAGES.indexOf("printout") || name === "drop" ? "ok" : name === "printout" ? "refused" : "not-run" }));
  const v = composeVerdict({
    run_id: (refuse ? "b" : "a").repeat(32),
    window: { id: 401, opens_at: hoursAgo(capturedAgoH + 9), closes_at: hoursAgo(capturedAgoH - 3) },
    capture: { id: H64("c"), at: hoursAgo(capturedAgoH), dump_sha256: H64("d"), dump_bytes: 1, manifest_sha256: H64("e"), cost: { cpu_s: 1, wall_s: 1 } },
    copy: { capture_id: H64("c"), restored_at: hoursAgo(capturedAgoH - 0.1), policy: `shadow-policy/1@${H64("f")}`, dropped: true },
    pins: { office: C40("1"), world: C40("2"), town: C40("3"), law: C40("4") },
    snapshot: refuse ? { window_id: null, digest: null } : { window_id: 401, digest: H64("5") },
    started_at: hoursAgo(capturedAgoH - 0.05), completed_at: hoursAgo(capturedAgoH - 0.5),
    stages, refusal: refuse ? { stage: "printout", code: "printout-refused", count: null } : unmeasured ? { stage: "seal-dry", code: "preflight-warned", count: 1 } : null, warnings,
    resources: { cpu_s: 1, max_rss_bytes: 1e9, disk_peak_bytes: 1, wall_s: 1, budget: { cpu_s: 3600, memory_bytes: 4 * 1024 ** 3, wall_s: 3600 }, exhausted: false },
  });
  const slot = join(root, `slot-${++n}`);
  assert.equal(acceptVerdict(slot, Buffer.from(JSON.stringify(v))).accepted, true);
  return slot;
}

test("retired row, nothing delivered yet: a neutral card that says the shadow moved, and never the retired prod file", () => {
  const card = runCard({ manifestPath: writeManifest("retired"), verdict: OLD_PROD_FILE });
  assert.match(card, /settlement shadow — moved/);
  assert.match(card, /<span class="k-v">moved<\/span>/);
  assert.match(card, /no verdict delivered yet/);
  assert.doesNotMatch(card, /k-warn|k-bad|class="kpi k-/, "neutral");
  assert.doesNotMatch(card, /THE-RETIRED-PROD-FILE-SAYS-THIS|would-refuse|parked/, "the retired file is not read");
});

test("retired row with a fresh delivered would-settle: the Beelink's verdict, green", () => {
  const card = runCard({ manifestPath: writeManifest("retired"), verdict: OLD_PROD_FILE, slot: deliveredSlot() });
  assert.match(card, /^<div class="kpi k-ok"><span class="k-l">next crossing \(shadow, Beelink\)<\/span>/);
  assert.match(card, /<span class="k-v">would-settle<\/span>/);
  assert.match(card, /window 401 would settle/);
  assert.doesNotMatch(card, /THE-RETIRED-PROD-FILE-SAYS-THIS/);
});

test("retired row with a delivered refusal: bad, naming the stage; with an old capture delivered late: expired, warn", () => {
  const refusing = runCard({ manifestPath: writeManifest("retired"), slot: deliveredSlot({ refuse: true }) });
  assert.match(refusing, /^<div class="kpi k-bad">/);
  assert.match(refusing, /would refuse at printout: printout-refused/);
  const old = runCard({ manifestPath: writeManifest("retired"), slot: deliveredSlot({ capturedAgoH: 20 }) });
  assert.match(old, /^<div class="kpi k-warn">/);
  assert.match(old, /<span class="k-v">expired<\/span>/, "freshness is the capture's, not the delivery's");
});

test("POS-1542 · retired row with a would-settle that carries warnings: warn, never green, and the warnings stand beside the verdict", () => {
  const card = runCard({ manifestPath: writeManifest("retired"), slot: deliveredSlot({ warnings: [{ stage: "harm", code: "harm-named" }, { stage: "suite", code: "suite-red" }] }) });
  assert.match(card, /^<div class="kpi k-warn">/, "a would-settle with warnings is never plain green");
  assert.match(card, /<span class="k-v">would-settle · 2 warnings<\/span>/);
  assert.match(card, /harm-named, suite-red · WARNINGS: harm-named at harm/);
  const green = runCard({ manifestPath: writeManifest("retired"), slot: deliveredSlot() });
  assert.match(green, /^<div class="kpi k-ok">/, "the control: no warning, green");
  assert.match(green, /<span class="k-v">would-settle<\/span>/);
});

// POS-1542 review F3, required by Jetto (12-11): "The ops card must show the not-certified list whole, on its own line or uncut.
// A green that drops "sealed on the copy, unpaid" or "the returns paying" is the reading the contract forbids." The card carries the
// verdict's reading (readSlot's `why`, the sentinel's) whole and escaped. CAN-FAIL FLIP: cut it again (`.slice(0, 100)`), and the
// green, the warned and the unmeasured cards below each lose their qualification and go red.
test("POS-1542 F3 · the card carries the verdict's reading WHOLE: a green names everything it does not certify, warnings and all, and an unmeasured step is named", async () => {
  const { readSlot } = await import("../src/settlement-shadow/verdict.mjs");
  const { esc } = await import("../tools/lib/ops-viz.mjs");
  for (const [what, opts, klass] of [
    ["a green would-settle", {}, "k-ok"],
    ["a would-settle with both warnings", { warnings: [{ stage: "harm", code: "harm-named" }, { stage: "suite", code: "suite-red" }] }, "k-warn"],
    ["a preflight that went unmeasured, the chain run to its end (F2)", { unmeasured: true }, "k-warn"],
  ]) {
    const slot = deliveredSlot(opts);
    const why = readSlot(slot).why;
    const card = runCard({ manifestPath: writeManifest("retired"), slot });
    assert.match(card, new RegExp(`^<div class="kpi ${klass}">`), what);
    assert.ok(card.includes(esc(why)), `${what}: the reading, whole: ${why}`);
    if (opts.unmeasured) { assert.match(card, /not measured, and the chain went on past it: preflight-warned at seal-dry/, what); continue; }
    assert.match(card, /sealed on the copy, unpaid; not certified: /, what);
    for (const step of Object.values(NOT_REHEARSED)) assert.ok(card.includes(esc(step)), `${what}: names "${step.slice(0, 40)}…"`);
    assert.match(card, /the town's returns paying and POS-1138's gate/, `${what}: the returns paying, which a green does not certify`);
  }
});
