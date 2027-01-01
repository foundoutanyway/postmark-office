// held-marks-asked-again.test.mjs — A MARK HELD FROM THE PRINTED WORLD IS ASKED AGAIN AT EVERY SETTLEMENT (POS-2025).
// suite-file-timeout: 1200000
// (some forty settlements in one file, each the real clearing, seal and printout: about 13 minutes on a slow machine)
//
//   RULED: Bevel (World lead), 2026-12-29: "A hold is deferral, not rejection; clearing its obstruction must not require resubmission." At each
//   try the stamp behind it and the ordinary gates are asked as they stand then. Work withdrawn, retired or replaced stays out.
//
// A mark is held when it can't be filed: its place is another's, the mark it hangs on isn't in the World, its owner is on no household's list. It
// stands in the store and has no file. No list of such marks is kept, so none can fall off one: every settlement finds them afresh
// (settlement-decides.mjs § stillHeld), and its seal names each that still waits, with why.
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/world-pins-env.mjs --test test/held-marks-asked-again.test.mjs
//
// THE RIG: a small World with the real engine and a real store; every settlement is the real clearing-job.mjs, settlement-seal.mjs and printout,
// then the World's own checker and harm gate. What is in the World is read from the World's own fold. Every name is invented.
// What the household reads at each door: mark-carried.test.mjs § POS-2025.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startStore } from "./helpers/embedded-store.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { pinFixtureWorld } from "./helpers/world-pins-fixture.mjs";
import { renderRecord } from "../world2/tools/mark-render.mjs";
import { lockedReceiptFacts, sealHeldOf, WAITS_FOR_ITS_FILE } from "../src/locked-receipt-facts.mjs";
import { leftBy, PrintoutRefusal, printSettlement, recordPrintout } from "../world2/tools/settlement-printout.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = (name) => join(ROOT, "world2", "tools", name);
const PINNED = process.env.WORLD_CLONE ?? join(ROOT, "world-clone");
const store = await startStore({ db: "held_marks" });
after(() => store.stop());
const skip = store.skip ?? (existsSync(join(PINNED, "tools", "marks-fold.mjs")) ? false : "no World clone here");

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const as = async (role, fn) => { const c = await store.connect(role); try { return await fn((t, a) => c.query(t, a)); } finally { await c.end(); } };
const read = (sql, args = []) => as("world2_owner", async (q) => (await q(sql, args)).rows);
const box = (p, e) => `((${p.x - e.w / 2},${p.y - e.h / 2}),(${p.x + e.w / 2},${p.y + e.h / 2}))`;
const TOWN = "t".repeat(40);

/** A World of its own: the pinned one's engine and files, its root mark, the marks that declare its classes, and no other. */
const WORLD = join(tempDir("held-marks-"), "world");
if (!skip) {
  cpSync(join(PINNED, "tools"), join(WORLD, "tools"), { recursive: true });
  for (const f of readdirSync(join(PINNED, "WORLD"), { withFileTypes: true })) if (f.name !== "marks") cpSync(join(PINNED, "WORLD", f.name), join(WORLD, "WORLD", f.name), { recursive: true });
  mkdirSync(join(WORLD, "WORLD", "marks", "let-there-be-light"), { recursive: true });
  // the root, and the works that declare the World's classes: a thing is a thing to the checker because they say so
  for (const f of ["mark.md", "the-town-centre/mark.md", "the-town-centre/the-keeping-works"]) cpSync(join(PINNED, "WORLD", "marks", "let-there-be-light", f), join(WORLD, "WORLD", "marks", "let-there-be-light", f), { recursive: true });
  writeFileSync(join(WORLD, "WORLD", "filing-freeze.json"), `${JSON.stringify({ frozen_at: "2026-08-25", count: 0, marks: {} })}\n`);
  writeFileSync(join(WORLD, "WORLD", "world-state.json"), `${JSON.stringify({ marks: [] })}\n`);
  execFileSync("git", ["init", "-q", "-b", "main", WORLD]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.invalid"], ["core.autocrlf", "false"]]) git(WORLD, "config", k, v);
}
const fileAt = (path) => join(WORLD, path);

const mark = (slug, kind, at, extent, inside = null) => ({ slug, kind, at, extent, inside, by: slug.split("/")[0],
  path: `${inside ? dirname(inside.path) : `WORLD/marks/${slug.split("/")[0]}`}/${slug.split("/")[1]}/mark.md` });
const SHOP = mark("sable/the-shop", "sited", { x: 578, y: -1504.5 }, { w: 12, h: 12 }), PORCH = mark("rei/the-porch", "sited", { x: 1128, y: -794.5 }, { w: 10, h: 10 });
const ALL = [SHOP, PORCH];
const HOUSES = { rei: "otter", sable: "rabbit", mari: "rabbit", otto: "rabbit" };

let open = 800, act = 100;
/** Its maker takes it out of the World, at the next settlement. */
const withdraw = (m) => { left.add(m.slug); return read("INSERT INTO acts (id, at, crossing, actor, action, object, class) OVERRIDING SYSTEM VALUE VALUES ($1, now(), $2, $3, 'withdraw', $4, 'mark')", [++act, open + 0.1, m.by, m.slug]); };
const left = new Set();
/** Put forward by its maker, with a stamp behind it: a note on `on` (`says`: a word about it instead, which can carry notes of its own), or (with a place) a mark that stands by itself. */
async function put(slug, on, { at = null, extent = { w: 5, h: 5 }, says = null } = {}) {
  const by = slug.split("/")[0], one = async (s) => (s ? (await read("SELECT id::text FROM marks WHERE slug = $1 AND status = 'standing'", [s]))[0]?.id ?? null : null);
  if (!NEW.includes(slug)) NEW.push(slug);
  await read("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:otter', 'hh:rabbit', 1, 5) ON CONFLICT DO NOTHING", [TOWN, slug]);
  await read("INSERT INTO claims (window_id, class, claimant, household, status, body, geometry, bbox, stake, data, slug, parent, supersedes) VALUES ($1, $2, $3, $4, 'pending', 'Invented.', $5, $6::box, 1, $7, $8, $9, $10)",
    [open, at ? "sited" : says ? "predicated" : "naming", by, `hh:${HOUSES[by]}`, at ? JSON.stringify({ at, extent }) : null, at ? box(at, extent) : null, JSON.stringify({ by, date: "2026-08-21", ...(on ? { parent_id: on, value: "X", ...(says ? { slot: says } : {}) } : {}), _act_id: String(++act) }), slug, await one(on), await one(slug)]);
}
const NEW = [];
const env = () => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, WORLD_PINS_DIR: process.env.WORLD_PINS_DIR, WORLD2_CLEARING_URL: store.url("clearing_job") });
const run = (file, ...args) => { const r = spawnSync(process.execPath, [file, ...args], { cwd: ROOT, encoding: "utf8", env: env() }); return { code: r.status, out: `${r.stdout}\n${r.stderr}` }; };
/** The clearing of the open window: the real job. */
async function clear(world = ["--world-repo", WORLD]) {
  const r = run(TOOL("clearing-job.mjs"), "--window", String(open), ...world);
  assert.equal(r.code, 0, r.out);
  open += 1;
  return r.out;
}
const STAKES = () => [...ALL.map((m) => m.slug), ...NEW].filter((slug) => !left.has(slug)).map((mark) => ({ mark, holder: "rei", n: 1 }));
/** One settlement, whole: clearing, seal, printout, its record; and what the World's own checker and harm gate say of it. */
async function settle({ world, byHand = null, through = null } = {}) {
  await clear(world);
  const window = open - 1, base = git(WORLD, "rev-parse", "HEAD");
  const sealed = run(TOOL("settlement-seal.mjs"), "--through", String(window), "--world-repo", WORLD);
  assert.equal(sealed.code, 0, sealed.out);
  if (byHand) await byHand(window);
  const p = await as("clearing_job", (q) => (through ? printSettlement(through(q), { world: WORLD, window }) : printSettlement(q, { world: WORLD, window, stakes: STAKES() })));
  assert.ok(["printed", "quiet"].includes(p.status), JSON.stringify(p));
  await as("clearing_job", (q) => recordPrintout(q, { window, commit: p.commit }));
  const acts = join(WORLD, ".git", "acts.json"), ids = (xs) => (xs ?? []).map((x) => ({ id: x.id ?? x.slug }));
  writeFileSync(acts, JSON.stringify({ published: ids(p.written), unpublished: ids(p.removed), withdrawn: [], reframed: ids(p.reframed) }));
  const harm = spawnSync(process.execPath, [join(WORLD, "tools", "harm-gate.mjs"), "--repo", WORLD, "--sweep", acts, "--base", base, "--stakes", join(WORLD, ".git", "printout-stakes.json"), "--json"], { cwd: WORLD, encoding: "utf8" });
  return { ...p, window, wrote: p.written.map((w) => w.id).sort(), holds: await holdsOf(window), harm: JSON.parse(harm.stdout), refused: checker() };
}
/** What the World's own checker refuses in the tree as it stands. The small World lacks the documents its class marks render, so it starts with some. */
const checker = () => JSON.parse(spawnSync(process.execPath, [join(WORLD, "tools", "mark-lint.mjs"), "--json"], { cwd: WORLD, encoding: "utf8", maxBuffer: 1 << 28 }).stdout)
  .findings.filter((f) => f.sev === "ERROR").map((f) => `${f.file}: ${f.msg}`);
let refusedAtFirst = [];
/** What the seal of this window says it held, mark by mark. */
const holdsOf = async (window) => Object.fromEntries(sealHeldOf((await read("SELECT held FROM world_snapshots WHERE window_id = $1", [window]))[0].held).map((h) => [h.id, h.crossing_output]));
/** A mark in the printed World's own fold. */
const folded = (m) => JSON.parse(readFileSync(fileAt("WORLD/world-state.json"), "utf8")).marks.find((x) => x.id === m.slug) ?? null;
const filed = (slug) => folded({ slug }) !== null;
const receipt = async (window) => (await read("SELECT receipts->'settlement' AS s FROM windows WHERE id = $1", [window]))[0].s;
const listed = (slug) => JSON.parse(readFileSync(fileAt("WORLD/settlement-publications.json"), "utf8")).published[slug] ?? null;
/** A settlement the World's own checker and harm gate have nothing against. */
function fine(p) { assert.deepEqual(p.refused.filter((f) => !refusedAtFirst.includes(f)), []); assert.deepEqual(p.harm.checks.filter((c) => c.name !== "lint" && !c.ok), []); return p; }

test("setup: a shop and a porch in the World", { skip }, async () => {
  for (const m of ALL) {
    mkdirSync(dirname(fileAt(m.path)), { recursive: true });
    const o = m.inside?.at ?? { x: 0, y: 0 };
    writeFileSync(fileAt(m.path), renderRecord({ slug: m.slug, kind: m.kind, owner: m.by, body: "Invented.", geometry: { at: { x: m.at.x - o.x, y: m.at.y - o.y }, extent: m.extent }, data: { by: m.by, date: "2026-08-20" } }));
  }
  writeFileSync(fileAt("WORLD/settlement-publications.json"), `${JSON.stringify({ version: 1, published: Object.fromEntries(ALL.map((m) => [m.slug, { household: HOUSES[m.by], path: m.path, class: "commons" }])) }, null, 2)}\n`);
  git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", "a small World");
  pinFixtureWorld(WORLD);
  refusedAtFirst = checker();
  assert.ok(!refusedAtFirst.some((f) => /rei|sable|moth/.test(f)));
  const base = git(WORLD, "rev-parse", "HEAD");
  await as("world2_owner", async (q) => {
    for (const w of [open - 1, open]) await q("INSERT INTO windows (id, opens_at, closes_at, status) VALUES ($1::int, timestamptz '2026-01-01Z' + $1::int * interval '12 hours', timestamptz '2026-01-01Z' + ($1::int + 1) * interval '12 hours', $2)", [w, w === open ? "open" : "closed"]);
    await q("INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ('world-law', $1, now()), ('world-marks', $1, now()), ('town', $2, now())", [base, TOWN]);
    for (const [i, slug] of [...new Set(Object.values(HOUSES))].entries()) {
      const people = Object.keys(HOUSES).filter((h) => HOUSES[h] === slug);
      await q("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ($1, $2, $1, $3, '2026-08-01', $4, '[]')", [slug, i, people, people[0]]);
    }
    for (const [i, by] of Object.keys(HOUSES).entries()) {
      await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ($1, $1, $2, '2026-08-01')", [by, 300 + i]);
    }
    for (const [i, m] of ALL.entries()) {
      const g = JSON.stringify({ at: m.at, extent: m.extent }), data = JSON.stringify({ by: m.by, date: "2026-08-20", tier: "market", ...(m.inside ? { _fileAt: { x: m.at.x - m.inside.at.x, y: m.at.y - m.inside.at.y }, _origin: m.inside.at, _parentMarkId: m.inside.slug } : {}) });
      const { rows: [c] } = await q("INSERT INTO claims (window_id, class, claimant, household, status, decided_at, body, geometry, bbox, stake, data, slug) VALUES ($1, $2, $3, $4, 'locked', now(), 'Invented.', $5, $6::box, 1, $7, $8) RETURNING id", [open - 1, m.kind, m.by, `hh:${HOUSES[m.by]}`, g, box(m.at, m.extent), data, m.slug]);
      await q("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES ($1, $2, $3, $4, $5, 'Invented.', $6, $7::box, 'standing', $8, $9)", [c.id, m.slug, m.kind, m.by, `hh:${HOUSES[m.by]}`, g, box(m.at, m.extent), open - 1, data]);
      await q("INSERT INTO settlement_publications (slug, class, stale, ord, from_window) VALUES ($1, 'commons', false, $2, $3)", [m.slug, i, open - 1]);
      await q("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:otter', 'hh:otter', 1, 5)", [TOWN, m.slug]);
    }
    await q("INSERT INTO settlements (number, tag_sha, published_at, window_id, blessed_at) VALUES (90000, $1, '2026-01-01Z', NULL, '2026-01-01Z')", [base]);
  });
  await as("clearing_job", async (q) => { const { sealSnapshot } = await import("../world2/tools/world-snapshot-seal.mjs"); await q("BEGIN"); await sealSnapshot(q, { windowId: open - 1, settlement: 90001 }); await q("COMMIT"); });
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [base, open - 1]);
  fine(await settle());
});

test("ITS PLACE IS TAKEN: held at every settlement, by name, for as long as the other is there; in the World at the first one after it left, with nobody sending it again", { skip }, async () => {
  await put("sable/a-bell", SHOP.slug); assert.deepEqual(fine(await settle()).wrote, ["sable/a-bell"]);
  await put("mari/a-bell", SHOP.slug);
  for (const _ of [1, 2, 3]) { const p = fine(await settle()); assert.deepEqual([p.wrote, p.holds], [[], { "mari/a-bell": "path-held-by-another-id" }]); }
  await withdraw({ by: "sable", slug: "sable/a-bell" }); fine(await settle());
  const p = fine(await settle());
  assert.deepEqual([p.wrote, p.holds, filed("mari/a-bell")], [["mari/a-bell"], {}, true]);
  assert.equal(listed("mari/a-bell").class, "commons", "and it is in the World's register, so the commons rule sees it from now on");
  assert.deepEqual((await receipt(p.window)).asked_again, ["mari/a-bell"]);
  assert.deepEqual(fine(await settle()).wrote, []);
});

test("THE MARK IT HANGS ON COMES LATE, two settlements after: it goes in with it, and so does the note on the note", { skip }, async () => {
  const notes = ["sable/a-label", "sable/on-the-label"];
  await put(notes[0], "sable/the-den", { says: "sound" }); await put(notes[1], notes[0]);
  for (const _ of [1, 2]) assert.deepEqual(fine(await settle()).holds, Object.fromEntries(notes.map((s) => [s, "parent-unresolved"])));
  await put("sable/the-den", null, { at: { x: 6000, y: 5000 } });
  const p = fine(await settle());
  assert.deepEqual([p.wrote, p.holds], [[...notes, "sable/the-den"].sort(), {}]);
});

test("ITS STAMP WENT HOME WHILE IT WAITED: it doesn't appear when its place comes free; it goes back to its household's drafts, as any mark without one does", { skip }, async () => {
  await put("sable/a-key", SHOP.slug); await settle(); await put("mari/a-key", SHOP.slug); await settle();
  await read("DELETE FROM escrow_projection WHERE mark = 'mari/a-key'"); await withdraw({ by: "sable", slug: "sable/a-key" });
  const p = fine(await settle());
  assert.ok((await receipt(p.window)).unpublished.includes("mari/a-key"));
  for (const _ of [1, 2]) assert.deepEqual([fine(await settle()).wrote, filed("mari/a-key")], [[], false]);
  assert.deepEqual((await read("SELECT status FROM claims WHERE slug = 'mari/a-key' ORDER BY submitted_at")).map((c) => c.status), ["locked", "draft"]);
});

test("TAKEN BACK BY ITS MAKER WHILE IT WAITED: it is asked no more", { skip }, async () => {
  await put("sable/a-pin", SHOP.slug); await settle(); await put("mari/a-pin", SHOP.slug); await settle();
  await withdraw({ by: "mari", slug: "mari/a-pin" }); assert.deepEqual(fine(await settle()).holds, {});
  await withdraw({ by: "sable", slug: "sable/a-pin" }); await settle();
  assert.deepEqual([fine(await settle()).wrote, filed("mari/a-pin")], [[], false]);
});

test("ITS OWNER IS ON NO HOUSEHOLD'S LIST WHILE IT WAITS: it is held for that, with what hangs on it, and everything else is printed; on a list again, it goes in", { skip }, async () => {
  const home = async (on) => { await read("UPDATE households SET residents = $1 WHERE slug = 'rabbit'", [Object.keys(HOUSES).filter((h) => HOUSES[h] === "rabbit" && (on || h !== "mari"))]);
    await read(on ? "INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('mari', 'mari', 302, '2026-08-01')" : "DELETE FROM household_pins WHERE handle = 'mari'"); };
  await put("mari/a-flag", "sable/the-hut", { says: "sound" }); await put("sable/on-the-flag", "mari/a-flag"); await settle();
  await home(false); await put("sable/the-hut", null, { at: { x: 7000, y: 5000 } });
  const p = fine(await settle());
  assert.deepEqual([p.wrote, p.holds], [["sable/the-hut"], { "mari/a-flag": "no-sealed-household", "sable/on-the-flag": "parent-held" }]);
  assert.deepEqual(fine(await settle()).holds, p.holds);
  await home(true);
  assert.deepEqual(fine(await settle()).wrote, ["mari/a-flag", "sable/on-the-flag"]);
});

test("THE PRINTED WORLD CAN'T BE READ, or no World at all: that is never 'nothing waits'. The last settlement's holds stand with their reasons, the receipt says nobody looked, and the next one that can read asks", { skip }, async () => {
  await put("sable/a-drum", SHOP.slug); await settle(); await put("mari/a-drum", SHOP.slug); await settle();
  const old = join(tempDir("held-marks-old-"), "world"), law = (await read("SELECT sha FROM projection_heads WHERE repo = 'world-law'"))[0].sha;
  execFileSync("git", ["clone", "-q", WORLD, old]); git(old, "checkout", "-q", "-B", "main", law); git(old, "remote", "remove", "origin"); git(old, "reflog", "expire", "--expire=now", "--all"); git(old, "gc", "-q", "--prune=now");   // the law, and none of the printouts
  await withdraw({ by: "sable", slug: "sable/a-drum" });   // so that its place comes free meanwhile
  for (const world of [["--world-repo", old], []]) {
    const p = fine(await settle({ world }));
    assert.deepEqual([p.wrote, p.holds, filed("mari/a-drum")], [[], { "mari/a-drum": "path-held-by-another-id" }, false]);
    const said = await receipt(p.window);
    assert.match(said.not_asked_again, /could not be read/); assert.equal(said.asked_again, undefined);
  }
  const p = fine(await settle());
  assert.deepEqual([p.wrote, p.holds, (await receipt(p.window)).not_asked_again], [["mari/a-drum"], {}, undefined]);
});

test("SOMEBODY FILLS ITS PLACE BY HAND between the seal and the printout: it waits on, the rest is printed, and it is asked again", { skip }, async () => {
  await put("sable/a-horn", SHOP.slug); await settle(); await put("mari/a-horn", SHOP.slug); await settle(); await withdraw({ by: "sable", slug: "sable/a-horn" }); await settle();
  const file = "WORLD/marks/sable/the-shop/a-horn/mark.md";
  const byHand = () => { mkdirSync(dirname(fileAt(file)), { recursive: true }); writeFileSync(fileAt(file), "---\nkind: naming\nby: someone\ndate: 2026-08-20\nvalue: X\n---\n\nBy hand.\n"); git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", "by hand"); };
  await put("sable/a-new-hut", null, { at: { x: 8000, y: 5000 } });
  const p = await settle({ byHand });
  assert.deepEqual([p.wrote, p.held_path_collision.map((h) => h.id), listed("mari/a-horn")], [["sable/a-new-hut"], ["mari/a-horn"], null]);
  const q = await settle(); assert.deepEqual([q.wrote, q.holds], [[], { "mari/a-horn": "path-held-by-another-id" }]);
  git(WORLD, "rm", "-q", file); git(WORLD, "commit", "-qm", "by hand");   // and it is taken away again
  assert.deepEqual((await settle()).holds, { "mari/a-horn": "path-held-by-another-id" }, "the last printed World still had it");
  assert.deepEqual([(await settle()).wrote, filed("mari/a-horn")], [["mari/a-horn"], true]);
});

/** Things as the World prints them and as the store has them, where the two disagree; the last printout is made to have known them. `held`, `fileHeld`: whose hands each says; `more`: what only the store has. */
async function stand(things) {
  const extent = { w: 1, h: 1 }, house = (by) => (by === "the-town" ? "solo:the-town" : `hh:${HOUSES[by] ?? "nobody"}`);
  for (const { slug, at, words = "Invented.", fileWords = words, more = {}, held = null, fileHeld = null, fileAt: there = at, path = `WORLD/marks/${slug}/mark.md` } of things) {
    const by = slug.split("/")[0], place = held ? null : { at, extent };
    mkdirSync(dirname(fileAt(path)), { recursive: true });
    writeFileSync(fileAt(path), renderRecord({ slug, kind: "thing", owner: by, body: fileWords, geometry: fileHeld ? null : { at: there, extent }, data: { by, date: "2026-08-20", ...(fileHeld ? { held_by: fileHeld } : {}) } }));
    await read("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES (gen_random_uuid(), $1, 'thing', $2, $3, $4, $5, $6::box, 'standing', $7, $8)",
      [slug, by, house(by), words, place && JSON.stringify(place), place && box(at, extent), open - 1, JSON.stringify({ by, date: "2026-08-20", tier: by === "the-town" ? "constitution" : "market", ...(held ? { held_by: held, _placed: { at, extent } } : {}), ...more })]);
    await read("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'rei', 'hh:otter', 'hh:rabbit', 1, 5)", [TOWN, slug]); await read("INSERT INTO mark_carried (mark, settlement, added_sha) VALUES ($1, 90000, $2)", [slug, "a".repeat(40)]);
  }
  // the World's own fold over them, as the last printout would have left it
  const stakes = join(WORLD, ".git", "fold-stakes.json"); writeFileSync(stakes, JSON.stringify(STAKES().map((s, i) => ({ ...s, weight: 1, tick: i }))));
  const fold = spawnSync(process.execPath, [join(WORLD, "tools", "marks-fold.mjs"), "--stakes", stakes], { cwd: WORLD, encoding: "utf8", maxBuffer: 1 << 28 }); assert.equal(fold.status, 0, fold.stderr);
  git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", "things");
  await clear(); const w = open - 1; assert.equal(run(TOOL("settlement-seal.mjs"), "--through", String(w), "--world-repo", WORLD).code, 0);
  await read("UPDATE world_snapshots SET printout_sha = $1, printed_at = now() WHERE window_id = $2", [git(WORLD, "rev-parse", "HEAD"), w]);
}
const text = (path) => readFileSync(fileAt(path), "utf8");
const leftAs = (p) => Object.fromEntries(p.held_path_collision.map((h) => [h.id, h.crossing_output]));

test("THE STORE SAYS SOMEBODY HAS IT, AND ITS FILE SHOWS IT ON THE GROUND, a change of hands no printout was ever told of: it is printed as held; a thing whose words were edited in the repository meanwhile isn't touched", { skip }, async () => {
  const at = { x: 9500, y: 5000 }, held = "mari";
  await stand([{ slug: "sable/a-lantern", at, held }, { slug: "the-town/a-lighter", at, held }, { slug: "the-town/a-notice", at, held, words: "The old words.", fileWords: "The new words, edited in the repository." }, { slug: "rei/a-lamp", at }]);
  const notice = text("WORLD/marks/the-town/a-notice/mark.md"), p = await settle();
  assert.deepEqual(p.wrote, ["sable/a-lantern", "the-town/a-lighter"]);
  for (const slug of p.wrote) assert.deepEqual([folded({ slug }).held_by, folded({ slug }).at ?? null], ["mari", null], slug);
  assert.equal(text("WORLD/marks/the-town/a-notice/mark.md"), notice, "the newer words stay, to the byte");
  assert.deepEqual([folded({ slug: "rei/a-lamp" }).at, (await settle()).wrote], [at, []]);
});

// THE FLIP: print a household's thing from the store's row, not over its file (settlement-printout.mjs § printOnce, `marks`).
test("A LINE SOMEBODY TOOK OUT OF THE FILE STAYS OUT: the hands are printed over the file's own bytes, a household's thing as the town's; one set down again in a folder is left alone", { skip }, async () => {
  const at = { x: 9600, y: 5000 }, more = { image: "https://media.postmark.town/old.png" }, inShop = { path: "WORLD/marks/sable/the-shop/a-peg/mark.md", at: { x: 580, y: -1503 }, fileHeld: "mari" };
  await stand([{ slug: "sable/a-kite", at, held: "mari", more }, { slug: "the-town/a-whistle", at, held: "mari", more }, { slug: "sable/a-peg", ...inShop, more }, { slug: "sable/a-hook", ...inShop, path: "WORLD/marks/sable/the-shop/a-hook/mark.md" }]);
  const peg = text(inShop.path), p = await settle(), printed = (by) => `---\nkind: thing\nby: ${by}\ndate: 2026-08-20\nheld_by: mari\n---\n\nInvented.\n`;
  assert.deepEqual([p.wrote, leftAs(p)], [["sable/a-hook", "sable/a-kite", "the-town/a-whistle"], {}]);
  assert.deepEqual([text("WORLD/marks/sable/a-kite/mark.md"), text("WORLD/marks/the-town/a-whistle/mark.md"), text(inShop.path)], [printed("sable"), printed("the-town"), peg]);
  assert.deepEqual([folded({ slug: "sable/a-hook" }).at, (await settle()).wrote], [inShop.at, []]);
});

// THE FLIP: take the second try out of settlement-printout.mjs § printSettlement, or `inHands` out of `mayWait`.
test("A THING WHOSE FILE NAMES THE WRONG HOLDER, AND THAT CAN'T BE WRITTEN, whatever the reason: its file is left to the byte and it is named with why, the rest is printed, and it is looked for again", { skip }, async () => {
  const shop = "WORLD/marks/sable/the-shop", at = { x: 9700, y: 5000 };
  await stand([
    { slug: "sable/a-kettle", at, held: "mari" },                                                                             // nothing wrong with it: the rest
    { slug: "pell/a-cane", at, held: "mari" },                                                                                // its maker is on no household's list
    { slug: "sable/a-jug", at, fileHeld: "mari", path: `${shop}/a-jug/mark.md` },                                             // its maker's word sets it down outside the mark whose folder it is in
    { slug: "sable/a-table", at: { x: 0, y: -1503 }, fileAt: { x: -578, y: 1.5 }, held: "mari", path: `${shop}/a-table/mark.md` },   // what stands on it has no exact number without it: it is printed, and that stays where it stood
    { slug: "sable/a-saucer", at: { x: 0.1, y: -1502.5 }, fileAt: { x: 0.1, y: 0.5 }, path: `${shop}/a-table/a-saucer/mark.md` },
    { slug: "sable/a-tray", at: { x: 0, y: -1503 }, fileAt: { x: -578, y: 1.5 }, held: "mari", path: `${shop}/a-tray/mark.md` },     // the file of what stands on it has two places, so it can't be written again
    { slug: "sable/a-mug", at: { x: 1, y: -1502 }, fileAt: { x: 1, y: 1 }, path: `${shop}/a-tray/a-mug/mark.md` },
  ]);
  const files = ["WORLD/marks/pell/a-cane/mark.md", `${shop}/a-jug/mark.md`, `${shop}/a-tray/mark.md`, `${shop}/a-tray/a-mug/mark.md`];
  writeFileSync(fileAt(files[3]), text(files[3]).replace(/^at: /m, "at: { x: 9, y: 9 }\nat: ")); git(WORLD, "commit", "-qam", "two places, by hand");
  const was = files.map(text), saucer = folded({ slug: "sable/a-saucer" }).at;
  const p = await settle();
  assert.deepEqual([p.wrote, leftAs(p)], [["sable/a-kettle", "sable/a-table"], { "pell/a-cane": "no-sealed-household", "sable/a-jug": "mark-outside-declared-parent", "sable/a-tray": "reframe-refused" }]);
  const now = folded({ slug: "sable/a-saucer" }).at; assert.ok(Math.hypot(now.x - saucer.x, now.y - saucer.y) < 1e-9, JSON.stringify([saucer, now]));
  assert.deepEqual(files.map(text), was);
  // on a list again: only the other two are left
  await read("INSERT INTO households (slug, ord, name, residents, since, declared_by, accounts) VALUES ('pells-house', 90, 'Pell', ARRAY['pell'], '2026-08-01', 'pell', '[]')"); await read("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('pell', 'pell', 390, '2026-08-01')");
  const again = await settle();
  assert.deepEqual([again.wrote, Object.keys(leftAs(again)).sort()], [["pell/a-cane"], ["sable/a-jug", "sable/a-tray"]]);
});

test("AND WHEN THE REFUSAL COMES AFTER THE FILES ARE WRITTEN, and names nobody: the clone is put back, such things are left, and the rest is printed; a refusal that isn't about them is answered as ever", { skip }, async () => {
  const path = "WORLD/marks/sable/a-wick/mark.md";
  await stand([{ slug: "sable/a-wick", at: { x: 9800, y: 5000 }, held: "mari" }]); await put("sable/a-stool", null, { at: { x: 8200, y: 5000 } });
  const was = text(path), trips = (when) => (q) => (sql, args) => { if (when()) throw new Error("something later refuses"); return q(sql, args); };
  // every refusal the writer and the printout have a word for, and every reason a mark can wait for its file: said of the wick, each leaves the wick, and it alone
  const words = [...new Set([...WAITS_FOR_ITS_FILE, ...["src/store-writedown.mjs", "world2/tools/settlement-printout.mjs"].flatMap((f) => [...readFileSync(join(ROOT, f), "utf8").matchAll(/(?:FoldInputRefusal|PrintoutRefusal)\(\s*"([a-z-]+)"/g)].map((m) => m[1]))])];
  assert.ok(words.length > 25, String(words.length));
  const two = [{ slug: "sable/a-wick", path }, { slug: "sable/a-wick-2", path: "WORLD/marks/sable/a-wick-2/mark.md" }];
  for (const why of words) assert.deepEqual([...leftBy(new PrintoutRefusal(why, "sable/a-wick can't be written"), two)], [["sable/a-wick", why]], why);
  assert.deepEqual([...leftBy(new Error("no name in it"), two).keys()], two.map((h) => h.slug), "one that names none of them leaves them all");
  const clean = () => { git(WORLD, "reset", "-q", "--hard"); git(WORLD, "clean", "-fdq", "--", "WORLD"); };
  const each = async (window) => { for (const why of ["mark-frame-unresolved", "path-held-by-another-id"]) {
    let asked = 0;
    const d = await as("clearing_job", (q) => printSettlement((sql, args) => { if (/FILTER \(WHERE supersedes IS NULL\)/.test(sql) && args[1].includes("sable/a-wick")) { asked += 1; throw new PrintoutRefusal(why, "sable/a-wick can't be written"); } return q(sql, args); }, { world: WORLD, window, dryRun: true, stakes: STAKES() }));
    assert.deepEqual([asked, d.status, d.written.map((w) => w.id), leftAs(d)["sable/a-wick"], text(path)], [1, "dry", ["sable/a-stool"], why, was], why);
    clean();
  } };
  const p = await settle({ byHand: each, through: trips(() => text(path) !== was) });
  assert.deepEqual([p.wrote, leftAs(p)["sable/a-wick"], text(path), git(WORLD, "status", "--porcelain", "--", "WORLD")], [["sable/a-stool"], "printout-tripped", was, ""]);
  await put("sable/a-shelf", null, { at: { x: 8400, y: 5000 } });
  const shelf = fileAt("WORLD/marks/sable/a-shelf/mark.md"), base = git(WORLD, "rev-parse", "HEAD");
  await assert.rejects(settle({ through: trips(() => existsSync(shelf)) }), /something later refuses/);
  assert.equal(git(WORLD, "rev-parse", "HEAD"), base, "nothing was printed");
  clean();
  assert.deepEqual((await settle()).wrote, ["sable/a-shelf", "sable/a-wick"], "and the next one prints both");
});

// THE FLIP: take § TWO MARKS, ONE PLACE out of store-writedown.mjs § filingHolds.
test("THREE HOUSEMATES' NOTES FOR ONE PLACE, new in one settlement and then waiting together: the first that was sent gets it, the others are held by name, and each comes in when the place is free again", { skip }, async () => {
  const three = ["otto/a-gong", "sable/a-gong", "mari/a-gong"], by = (slug) => ({ by: slug.split("/")[0], slug });
  for (const slug of three) await put(slug, SHOP.slug);
  for (const [i, slug] of three.entries()) {
    const waits = Object.fromEntries(three.slice(i + 1).map((s) => [s, "path-held-by-another-id"])), p = fine(await settle());
    assert.deepEqual([p.wrote, p.holds, three.map(filed)], [[slug], waits, three.map((s) => s === slug)]);
    assert.deepEqual([(await settle()).wrote, three.map(filed)], [[], three.map((s) => s === slug)], "a rerun changes nothing");
    await withdraw(by(slug)); await settle();
  }
});

// THE FLIP: count from the name's first claim (settlement-printout.mjs § turnsOf, `min(window_id)` alone).
test("LEFT AGAIN UNDER ITS OLD NAME JUST AS THE PLACE COMES FREE: the one that waited all along gets it; an amendment of the one that waits costs it nothing", { skip }, async () => {
  await put("sable/a-fife", SHOP.slug); await settle(); await put("mari/a-fife", SHOP.slug); await settle();
  await withdraw({ by: "sable", slug: "sable/a-fife" }); await settle();
  left.delete("sable/a-fife"); await read("INSERT INTO acts (id, at, crossing, actor, action, object, class) OVERRIDING SYSTEM VALUE VALUES ($1, now(), $2, 'sable', 'leave-mark', 'sable/a-fife', 'mark')", [++act, open + 0.1]);
  await put("sable/a-fife", SHOP.slug); await put("mari/a-fife", SHOP.slug);   // mari's waits, so this is an amendment of it, sent last
  const p = fine(await settle());
  assert.deepEqual([p.wrote, p.holds], [["mari/a-fife"], { "sable/a-fife": "path-held-by-another-id" }]);
  await withdraw({ by: "sable", slug: "sable/a-fife" }); assert.deepEqual((await settle()).holds, {});
});

test("LEFT AGAIN UNDER ITS OLD NAME, and its place taken meanwhile: a settlement carried it once, and it is asked again all the same, because the last seal says it waits", { skip }, async () => {
  await put("sable/a-cup", SHOP.slug); await settle(); await read("INSERT INTO mark_carried (mark, settlement, added_sha) VALUES ('sable/a-cup', 90000, $1)", ["a".repeat(40)]);
  await withdraw({ by: "sable", slug: "sable/a-cup" }); await settle(); await put("mari/a-cup", SHOP.slug); await settle();
  left.delete("sable/a-cup"); await read("INSERT INTO acts (id, at, crossing, actor, action, object, class) OVERRIDING SYSTEM VALUE VALUES ($1, now(), $2, 'sable', 'leave-mark', 'sable/a-cup', 'mark')", [++act, open + 0.1]); await put("sable/a-cup", SHOP.slug);
  for (const _ of [1, 2]) assert.deepEqual(fine(await settle()).holds, { "sable/a-cup": "path-held-by-another-id" });
  await withdraw({ by: "mari", slug: "mari/a-cup" }); await settle();
  assert.deepEqual(fine(await settle()).wrote, ["sable/a-cup"]);
});

for (const [whose, by, tier] of [["THE TOWN'S OWN", "the-town", "constitution"], ["A HOUSEHOLD'S FROM BEFORE THE REGISTER", "rei", "market"]]) test(`A MARK OF ${whose}, TAKEN OUT OF THE WORLD BY HAND, isn't brought back: nobody held it`, { skip }, async () => {
  const slug = `${by}/an-old-post`, path = `WORLD/marks/${by}/an-old-post/mark.md`, at = { x: 9000 + by.length * 50, y: 5000 }, extent = { w: 2, h: 2 };
  mkdirSync(dirname(fileAt(path)), { recursive: true }); writeFileSync(fileAt(path), renderRecord({ slug, kind: "sited", owner: by, body: "Invented.", geometry: { at, extent }, data: { by, date: "2026-08-20" } }));
  git(WORLD, "add", "-A"); git(WORLD, "commit", "-qm", "by hand");
  await read("INSERT INTO marks (id, slug, kind, owner, household, body, geometry, bbox, status, locked_window, data) VALUES (gen_random_uuid(), $1, 'sited', $6, $7, 'Invented.', $2, $3::box, 'standing', $4, $5)",
    [slug, JSON.stringify({ at, extent }), box(at, extent), open - 1, JSON.stringify({ by, date: "2026-08-20", tier }), by, by === "rei" ? "hh:otter" : "solo:the-town"]);
  if (by === "rei") await read("INSERT INTO mark_carried (mark, settlement, added_sha) VALUES ($1, 90000, $2)", [slug, "a".repeat(40)]);   // the town's own needn't be on that record
  await read("INSERT INTO escrow_projection (town_sha, mark, holder, household, own_household, n, weight_k) VALUES ($1, $2, 'sable', 'hh:rabbit', 'hh:otter', 1, 5)", [TOWN, slug]);   // a stamp stands behind it, so that isn't what keeps it out
  await settle(); git(WORLD, "rm", "-q", path); git(WORLD, "commit", "-qm", "taken out");
  for (const _ of [1, 2, 3]) { const p = await settle(); assert.deepEqual([p.wrote, filed(slug), p.holds, (await receipt(p.window)).asked_again], [[], false, {}, undefined]); }
});
