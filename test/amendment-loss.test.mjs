// amendment-loss.test.mjs — POS-1284 on the door that runs: an amendment REPLACES the whole mark, so a
// preview and the written answer both name every authored field the change would delete.
//
// Darko (2026-11-30): "Warn". The door keeps accepting the change; the preview and the change's own
// answer carry `fields_dropped` (and a plain `fields_dropped_note`). Values are never disclosed, nothing
// is refused, and what the same request writes is untouched — the falsifiers below hold all three.
//
// THE BOTTLE is placement-relations-door.test.mjs's (the journal door over a hand-built store, the REAL
// fold and geometry from the pinned world clone), with the two things this lane needs added: the store's
// own `marks` row for the mark being amended (its columns and its `data` residue — the authored
// before-record, which is NOT the folded canon row the guards read), and a W1-shaped class layer so a
// `thing`'s class properties (portable: false) ride the declaration. Invented fixtures throughout.
//
//   node --test test/amendment-loss.test.mjs

import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { copyEngineFiles } from "./helpers/engine-closure.mjs";
import { ACTION_WITHDRAW, CLASS_MARK, resetPathIndex } from "../src/world-journal.mjs";

const CLONE = join(dirname(fileURLToPath(import.meta.url)), "..", "world-clone");
const have = existsSync(join(CLONE, "tools", "geometry.mjs")) && existsSync(join(CLONE, "tools", "marks-fold.mjs"));
const skip = !have && "no world-clone (the consumed engine is copied from it)";

const sweep = (d) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* litter */ } };
const repo = tempDir("postmark-1156-repo-");
const scratch = tempDir("postmark-1156-db-");
after(() => { sweep(repo); sweep(scratch); });
const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const put = (path, text) => {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
};
const record = (by, body) => `---\nkind: sited\nby: ${by}\ndate: 2026-08-01\nat: { x: 0, y: 0 }\nextent: { w: 4, h: 4 }\n---\n\n${body}\n`;

// Canon. alpha's parcel is x 97.5..122.5, y 92.5..117.5; the town square (x 80..120) is the larger holder.
// The candidate is alpha's shed: x 105..115, y 100..110.
const sited = (id, x, y, w, h, extra = {}) => ({ id, by: id.split("/")[0], kind: "sited", tier: "market", at: { x, y }, extent: { w, h }, body: id, ...extra });
const PUBLISHED = [
  { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", tier: "constitution", at: { x: 0, y: 0 }, extent: { w: 1000, h: 1000 }, body: "the world frame" },
  { id: "the-town/town-square", by: "the-town", kind: "sited", tier: "constitution", at: { x: 100, y: 100 }, extent: { w: 40, h: 40 }, body: "the square" },
  { id: "alpha/alpha-parcel", by: "alpha", kind: "parcel", tier: "home", household: "alpha", at: { x: 110, y: 105 }, extent: { w: 25, h: 25 }, body: "alpha's ground" },
  sited("alpha/the-bench", 112, 105, 2, 2),   // alpha's own mark, wholly inside the shed
  sited("alpha/the-lantern", 118, 112, 2, 2), // alpha's own mark on its own ground: the one these tests amend
  sited("beta/the-box", 108, 105, 6, 6),      // another house's mark, wholly inside the shed
  sited("alpha/the-crate", 107, 103, 2, 2),   // wholly inside the shed AND inside the box: held by the tighter box
  sited("beta/the-cart", 116, 105, 6, 6),     // sticks out of the shed
  sited("beta/far-hut", -300, -300, 4, 4),    // nowhere near
  sited("beta/edge-pot", 104, 105, 2, 2),     // its edge touches the shed's, no shared area
  // a crowd far from everything else: 47 small marks the over-forty control places a yard over
  ...Array.from({ length: 47 }, (_, i) => sited(`beta/spot-${String(i).padStart(2, "0")}`, 300 + (i % 10), 300 + Math.floor(i / 10), 0.5, 0.5)),
];

// ── the bottle's engine: the REAL fold and geometry, the stand-ins the door needs beside them ────────
if (have) copyEngineFiles(CLONE, repo, ["marks-fold.mjs", "geometry.mjs"]);
// THE ENGINE, in miniature, on main — the office materialises `tools/` at the
// published ref, so the door's own path can only be exercised if the fixture
// commits one. Faithful to the SHAPES the door reads, not to the world's
// arithmetic, which has its own suite.
put("tools/world-build.mjs", `export function assembleWorld({ worldState, skeleton }) { return { ...worldState, skeleton }; }\n`);
put("tools/where-is.mjs", `
export const NOWHERE = Object.freeze({ x: null, y: null, placed: false, source: null, mark_id: null });
export function homeOf(handle, world) {
  const parcel = (world?.parcels ?? []).find((p) => p.household === handle);
  if (!parcel) return { ...NOWHERE };
  return { x: parcel.at.x, y: parcel.at.y, placed: true, source: "parcel", mark_id: parcel.id, parcel };
}
export function whereIs(handle, { world = null } = {}) { return homeOf(handle, world); }
export function publicResidents() { return []; }
`);
put("tools/world-verbs.mjs", `
export function containmentChain(pos, marks) {
  return (marks ?? [])
    .filter((m) => m.at && m.extent && Math.abs(pos.x - m.at.x) <= m.extent.w / 2 && Math.abs(pos.y - m.at.y) <= m.extent.h / 2)
    .sort((a, b) => (b.extent.w * b.extent.h) - (a.extent.w * a.extent.h))
    .map((m) => ({ id: m.id, by: m.by, tier: m.tier, body: m.body }));
}
export function orient() { return { seen: [] }; }
export function investigate() { return null; }
`);

put("WORLD/households.json", JSON.stringify({ households: { alpha: "gh:1", beta: "gh:2" } }));
put("WORLD/marks/let-there-be-light/mark.md", record("the-town", "the world frame"));
// the legacy (flag-off) writer reads the clone's FILES, not the published state: every canon mark is filed too
const fileOf = (m) => `---\nkind: ${m.kind}\nby: ${m.by}\ndate: 2026-08-01\nat: { x: ${m.at.x}, y: ${m.at.y} }\nextent: { w: ${m.extent.w}, h: ${m.extent.h} }\n---\n\n${m.body}\n`;
for (const m of PUBLISHED.slice(1).filter((m) => m.id !== "alpha/the-lantern")) put(`WORLD/marks/let-there-be-light/${m.id.split("/")[1]}/mark.md`, fileOf(m));
// the lantern's FILE (what the flag-off writer reads as the prior record): authored lines beyond the carry list,
// a zero, a false, and the store-derived tier that no author wrote
put("WORLD/marks/alpha/the-lantern/mark.md",
  "---\nkind: sited\nby: alpha\ntier: market\ndate: 2026-08-01\nat: { x: 118, y: 112 }\nextent: { w: 2, h: 2 }\nimage: https://media.example/lantern.png\nvalue: 0\nentry: {\"to\":\"the-cellar\"}\nlegacy_note: kept in a drawer\nlit: false\n---\n\nthe old lantern\n");
put("WORLD/skeleton.json", JSON.stringify({ features: [], physics_registry: {} }));
// postmark#5732: two of alpha's cups in beta's hands, printed as the settlement prints a held thing (no place), and a saucer nobody holds
const HELD_CANON = [
  ...["the-cup", "the-far-cup"].map((slug) => ({ id: `alpha/${slug}`, by: "alpha", kind: "thing", tier: "market", held_by: "beta", owned_by: "beta", body: "an old cup" })),
  { ...sited("alpha/the-saucer", 114, 110, 1, 1), kind: "thing" },
];
put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [...PUBLISHED, ...HELD_CANON], parcels: [{ id: "alpha/alpha-parcel", household: "alpha", at: { x: 110, y: 105 }, extent: { w: 25, h: 25 } }], determined: {}, vague: [], rivalries: [], portfolios: {}, terrain_weight: {}, errors: [] }));
put("WORLD/filing-freeze.json", JSON.stringify({ law: "Filing is frozen as of 2026-08-25.", source: "LOGOS/state-and-time.md", frozen_at: "2026-08-25", marks: {} }));
git("init", "-q", "-b", "main");
git("config", "user.email", "test@postmark.town");
git("config", "user.name", "placement falsifier");
git("add", "-A");
git("commit", "-qm", "canon");

// the office reads this clone as the world (set before world.mjs is first imported, below)
process.env.WORLD_CLONE = repo;

const houseA = { household: "alpha", handles: new Set(["alpha"]) };

let dbSeq = 0;
beforeEach(() => {
  process.env.WORLD_DYNAMIC_DB = join(scratch, `dynamic-${++dbSeq}.db`);
  process.env.WORLD_SINGLE_LOG = "1";
  resetPathIndex();
});
after(() => { delete process.env.WORLD_DYNAMIC_DB; delete process.env.WORLD_SINGLE_LOG; });

// ── the hand-built store (world-journal.test.mjs's, verbatim) ───────────────
const guardStore = ({ claims = [], identities = { alpha: "hh:alpha-house", beta: "hh:beta-house" }, scopeAs = (h) => h } = {}) => {
  // TWO SESSION SETTINGS since POS-160 RULING 4 — the store never re-spells a
  // row, so a house declares EVERY spelling it has ever carried and 024's four
  // draft policies compare against that set. `app.household` is still the one
  // current spelling, and `guard-reads.mjs § assertHouseholdDeclared` refuses a
  // guard read on a connection that declared only one of the two. The
  // `_keys` arm must be matched FIRST: `app.household` is a prefix of
  // `app.household_keys`, so a looser pattern would let the set clobber the key.
  let declared = null;
  let declaredKeys = null;
  const calls = { claims: 0 };
  const acts = [];
  let nextActId = 1;
  const self = {
    calls,
    acts,
    // The docket, exposed: a test that files a mark reads back the row the
    // door put on it, which is where an unstaked declaration lives.
    claims,
    client: {
      async query(sql, args = []) {
        if (/set_config\(.app\.household_keys./.test(sql)) {
          declaredKeys = args[0] ? String(args[0]).split(",") : null; return { rows: [{}] };
        }
        if (/set_config\(.app\.household./.test(sql)) { declared = args[0]; return { rows: [{}] }; }
        if (/current_setting\(.app\.household./.test(sql)) return { rows: [{ declared, keys: declaredKeys }] };
        // The drafts overlay's DELETED arm (guard-reads.mjs § WITHDRAW_ACT_SELECT):
        // withdraw acts by the house's residents, or under one of the names in $2.
        // Matched BEFORE the identities line, whose subquery it contains.
        if (/^SELECT/i.test(sql.trim()) && /FROM acts a/.test(sql) && /'withdraw'/.test(sql)) {
          const [keys, named] = args;
          const inHouse = (h) => (keys ?? []).includes(identities[h]);
          return { rows: acts.filter((a) => a.action === ACTION_WITHDRAW && a.class === CLASS_MARK
            && (inHouse(a.actor) || (named ?? []).includes(a.household))) };
        }
        if (/FROM identities/.test(sql)) return { rows: identities[args[0]] ? [{ household: identities[args[0]] }] : [] };
        // THE REGISTRY, which is what `householdKeyFor` reads since POS-160.
        // Same statement as the `identities` line above — these handles live in
        // these houses — in the vocabulary the resolver now asks in. The keys
        // are `hh:` because that is what the resolver answers from the law
        // date, and what the rows' own `household` column therefore holds.
        if (/FROM households/.test(sql)) return { rows:
          [...new Set(Object.values(identities))].map((key, ord) => ({
            slug: String(key).replace(/^hh:/, ""), ord, name: null, human: null, accounts: [],
            residents: Object.keys(identities).filter((h) => identities[h] === key),
            since: null, member_of: null, declared_by: null, formerly: [], provisional: false,
          })) };
        if (/FROM household_pins/.test(sql)) return { rows: [] };
        if (/FROM registry_meta/.test(sql)) return { rows: [{ key: "schema_version", value: 1 }] };
        // THE AMEND'S SUPERSESSION LOOKUP, which is a different question with
        // different arguments: "is there a PENDING claim for this slug in this
        // window to chain from". Told apart by `window_id`, because answering
        // it with the guard's branch read `statuses.includes` off a window id.
        // Empty is the truthful answer here -- nothing in these fixtures is
        // pending -- so an amend files a fresh claim, which is what
        // `claimTxFromJournal` does when it finds no in-window chain.
        // ⚑ THE READ BRANCHES MUST REQUIRE `SELECT`. "DELETE FROM claims"
        // contains "FROM claims", so a bare match here swallowed the
        // withdrawal's deletion and answered it with a row list -- the drafts
        // stayed on the docket and nothing said so.
        if (/^SELECT/i.test(sql.trim()) && /FROM claims/.test(sql) && /window_id/.test(sql)) return { rows: [] };
        // "Is there a STANDING mark with this slug to amend?" -- the fall-back
        // the supersession chain asks when no in-window pending claim exists
        // (#2806). No fixture here has ever been published, so the truthful
        // answer is none, and the amend files a fresh claim.
        if (/FROM marks/.test(sql)) return { rows: [] };
        if (/^SELECT/i.test(sql.trim()) && /FROM claims/.test(sql)) {
          calls.claims += 1;
          // `asked` is the SPELLING SET now (`household = ANY($2)`), so the
          // filter is membership rather than equality — the predicate the
          // policy evaluates, in the shape it evaluates it. `scopeAs` still
          // rewrites what the guard asked for, which is what the CAN-FAIL test
          // below flips to make the duplicate slip through.
          const [statuses, asked] = args;
          const keys = asked == null ? null : [].concat(asked).map(scopeAs);
          return { rows: claims.filter((c) => statuses.includes(c.status) && (keys == null || keys.includes(c.household))) };
        }
        if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql.trim())) return { rows: [] };
        // the withdrawal's mark lock (WLD-27 A): one client, nothing to wait on
        if (/^SELECT pg_advisory_(xact_)?(un)?lock(_shared)?\(hashtext\((\$1|'[^']*')\)\)$/.test(sql.trim())) return { rows: [{}] };
        // the withdrawal's replay question (WLD-27 D, R2): has a withdrawal of this mark returned a set-down unit? Never, here
        if (/FROM acts\s+WHERE object = \$1 AND class = 'holding' AND action = \$2 AND actor = \$3/.test(sql)) return { rows: [] };

        // THE WRITE. `insertAct`'s column list, in its order; the id is
        // assigned here because that is what the sequence does.
        if (/^INSERT INTO acts/i.test(sql.trim())) {
          const id = nextActId++;
          acts.push({ id, at: args[0], crossing: args[1], actor: args[2], action: args[3],
            object: args[4],
            // THE WITNESSED LINE IS THREE COLUMNS, on this side of the seam as
            // on the other -- it has never lived in `payload`, and a fixture
            // that put it there would agree with a reader nothing writes for.
            at_anchor: args[5], at_dx: args[6], at_dy: args[7],
            witnesses: args[8], class: args[9], payload: args[10],
            effect: args[11], household: args[12],
            // ⚑ ONLY PRESENT IF THE PEN SENT IT. G1 drops `acts.journal_seq`
            // (migration 025) and the pen stopped naming it; a row that carried
            // the key unconditionally would let a suite assert the column's
            // absence and pass while the pen still wrote it.
            ...(args.length > 13 ? { journal_seq: args[13] } : {}) });
          return { rows: [{ id }], rowCount: 1 };
        }
        // The docket half a mark-class row reaches on the same client.
        // The candle's lock (POS-404), shared before the window read; no clearing runs here.
        if (/^SELECT pg_advisory_xact_lock_shared\(/i.test(sql.trim())) return { rows: [{}] };
        if (/FROM windows/i.test(sql)) return { rows: [{ id: 1 }] };
        // THE DOCKET RECEIVES THE ROW, it does not swallow it. A stub that
        // acknowledged the INSERT and kept nothing would let "the door filed a
        // duplicate slug" pass, because the guard's next read would find the
        // docket empty -- the permissive direction, which is the one direction a
        // guard may not fail in. The column list is `claimTxFromJournal`'s.
        if (/^INSERT INTO claims/i.test(sql.trim())) {
          const [, kind, claimant, household, body, geometry, bbox, stake, supersedes, data, slug, status] = args;
          claims.push({ id: `00000000-0000-0000-0000-0000000000${String(claims.length + 1).padStart(2, "0")}`,
            slug, class: kind, claimant, household, status, body,
            geometry: typeof geometry === "string" ? JSON.parse(geometry) : geometry,
            bbox, stake, supersedes, data, submitted_at: new Date() });
          return { rows: [{ id: claims.at(-1).id }], rowCount: 1 };
        }
        // Withdraw's two outcomes: a draft is DELETED, a pending claim retracted.
        // THE HOUSEHOLD IS A SPELLING SET NOW (POS-160 / #165). The withdraw's
        // DELETE went from `household = $3` to `household = ANY($3)`, and $3 is
        // `declaredKeys`' array -- a house may be spelled more than one way and
        // a draft filed under any of its spellings is still its draft. A stub
        // still comparing against a scalar matched none of them, so the drafts
        // stayed on the docket and the slug stayed taken.
        if (/^DELETE FROM claims/i.test(sql.trim())) {
          const [slug, claimant, households] = args;
          const keys = Array.isArray(households) ? households : [households];
          const before = claims.length;
          for (let i = claims.length - 1; i >= 0; i--) {
            const c = claims[i];
            if (c.status === "draft" && c.slug === slug && c.claimant === claimant && keys.includes(c.household)) claims.splice(i, 1);
          }
          return { rows: [], rowCount: before - claims.length };
        }
        // `declaredKeys` asks the session for the house's spellings; a client
        // that has none falls back to the one key it was given, which is this
        // fixture's case and the honest answer for a store with no session.
        if (/current_setting\('app\.household_keys'/i.test(sql)) return { rows: [{ keys: null }] };
        if (/^UPDATE claims/i.test(sql.trim())) return { rows: [], rowCount: 0 };
        // WLD-138 B: the withdraw door asks whether the mark is a full set-down holder (its newest hold row,
        // set-down-return.mjs § setDownHolderOf). This fixture keeps no hold lane, so there is none.
        if (/FROM acts\s+WHERE class = \$1 AND object = ANY\(\$2\) AND action = ANY\(\$3\)/i.test(sql)) return { rows: [] };

        throw new Error(`the hand-built store was asked something it does not know: ${sql.slice(0, 80)}`);
      },
      release() { /* pooled in name only */ },
    },
  };
  // The pools take a POOL, so the store is one: `connect()` hands back the same
  // client every read in this file already uses.
  self.connect = async () => self.client;
  self.query = (sql, args) => self.client.query(sql, args);
  self.end = async () => {};
  return self;
};

/** One live draft of alpha's, filed under the RESOLVED KEY, as the docket pen files it. */
const draftClaim = (slug, over = {}) => ({
  id: "00000000-0000-0000-0000-000000000001",
  // POS-160: the resolved key is the house's SLUG now, so the row wears what
  // `householdKeyFor` files it under. If these two ever drift apart again the
  // guard reads an empty `claims` and permits the duplicate, which is exactly
  // what the CAN-FAIL test below makes happen on purpose.
  slug: `alpha/${slug}`, class: "sited", claimant: "alpha", household: "hh:alpha-house", status: "draft",
  body: "the docket already holds this one",
  geometry: { slug: `alpha/${slug}`, at: { x: 110, y: 105 }, extent: { w: 2, h: 2 } },
  stake: 0, data: { by: "alpha", kind: "sited", date: "2026-09-03", _journal_seq: 1 },
  submitted_at: new Date("2026-09-03T00:00:00Z"),
  ...over,
});

const withGuardsFlipped = async (store, fn) => {
  const guards = await import("../src/world2-guards.mjs");
  const acts = await import("../src/world2-acts.mjs");
  const pen = await import("../src/world2-pen.mjs");
  const house = await import("../src/household-deriver.mjs");
  const claims = await import("../src/world2-claims.mjs");
  const prev = { pg: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL, flag: process.env.W2_GUARDS };
  process.env.WORLD2_PG = "1";
  process.env.WORLD2_PG_URL = "postgres://hand-built/none";   // never dialled — the reader is replaced
  process.env.W2_GUARDS = "1";
  const restore = guards.useGuardReader((run) => run(store.client));
  // THE WRITE GOES TO THE SAME STORE (G1). Both pools, because the office holds
  // two: `world2-acts.mjs` has the mirror's and `world2-pen.mjs` the awaited
  // pen's, and a test that set only one would write through the other and reach
  // a real socket.
  acts.__setPoolForTest(store);
  pen.__setPoolForTest(store);
  // And the docket pen's own pool: `claimHouseholdFor` resolves the house on it
  // (POS-457). Unset, it reached a real socket whenever its memo was cold.
  claims.__setPoolForTest(store);
  house.__clearHouseCache();
  try {
    assert.equal(guards.guardsFlipped(), true, "the flag is READ, not merely set — B1's gate 1");
    return await fn(guards);
  } finally {
    restore();
    acts.__setPoolForTest(null);
    pen.__setPoolForTest(null);
    claims.__setPoolForTest(null);
    house.__clearHouseCache();
    for (const [k, v] of [["WORLD2_PG", prev.pg], ["WORLD2_PG_URL", prev.url], ["W2_GUARDS", prev.flag]])
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// POS-1284 — the fixtures and the tests
// ═════════════════════════════════════════════════════════════════════════════

// A W1-shaped class layer (holder-word-at-the-door.test.mjs's pattern), so `class: "thing"` and its sovereign
// `portable` ride the declaration as a class property.
const { reloadLawSnapshot, resetLawSnapshot, LAW_REFRESH_SQLS } = await import("../src/law-snapshot.mjs");
const SHA = "a".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier, parent = null) => ({ number: 300, tag_sha: SHA, newest: 300, kind: "property",
  key: `${klass}/${name}`, data: { class: klass, parent, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [
  cls("postmark-node"), cls("mark", { extends: "postmark-node" }), cls("sited", { extends: "mark" }), cls("thing", { extends: "sited" }),
  prop("postmark-node", "makers", false, "constitution"), prop("sited", "makers", true, "constitution"), prop("thing", "makers", true, "constitution"),
  prop("thing", "holder", false, "sovereign"), prop("thing", "capacity", 30, "sovereign", "holder"),
  prop("thing", "min", 1, "constitution", "capacity"), prop("thing", "max", 120, "constitution", "capacity"),
  prop("thing", "open", true, "sovereign", "holder"), prop("thing", "portable", true, "sovereign"),
];
if (!skip) await reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
after(() => resetLawSnapshot());

const { leaveMarkViaOffice } = await import("../src/world.mjs");
const { lossOf, amendmentLossAnswer, journalLoss, recordTextOf } = await import("../src/amendment-loss.mjs");
const { markRecord } = await import("../src/mark-record.mjs");

/**
 * The standing `marks` row of alpha's lantern, as the store holds it: columns, then `data`, "the record's own
 * residue". Authored beyond any carry list: `image`, `entry`, `into`, `legacy_note`, `lit: false`, `points`;
 * retained below: `slot`, `value: 0`. Present but NOT authored: the walk's `tier`, the seating stamp, the
 * path's `parent_id`, the rename trail, the ingest's `_source` and the pen's own plumbing.
 */
const LANTERN_ROW = {
  slug: "alpha/the-lantern", kind: "sited", owner: "alpha", body: "the old lantern",
  geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, points: [[117, 111], [119, 111], [119, 113]] },
  data: {
    date: "2026-08-01", tier: "market", slot: "left", value: 0, lit: false,
    image: "https://media.example/lantern.png", entry: { to: "the-cellar" }, into: "the-cellar", legacy_note: "kept in a drawer",
    locked_by: "founder", founder_commit: { at: "2026-08-02", sha: "b".repeat(40), subject: "seat" }, parent_id: "alpha/alpha-parcel",
    formerly: ["alpha/old-lantern"], _source: { at: "2026-08-02", kind: "ingest" }, _journal_seq: 7, _act_id: 9,
  },
};
const row = (over = {}, data = {}) => ({ ...LANTERN_ROW, ...over, data: { ...LANTERN_ROW.data, ...data } });

/** The same hand-built store, answering the `marks` read the amendment's before-record asks. */
const withStanding = (store, rows, { unreadable = false } = {}) => {
  const ask = store.client.query.bind(store.client);
  store.client.query = async (sql, args = []) => {
    if (/FROM marks WHERE slug = \$1 AND status = 'standing'/.test(sql)) {
      if (unreadable) throw new Error("the marks table could not be read");
      return { rows: rows.filter((r) => r.slug === args[0]) };
    }
    return ask(sql, args);
  };
  store.asked = () => store.client.query.length;
  return store;
};
const amend = async (payload, rows = [LANTERN_ROW], opts = {}, store = withStanding(guardStore(opts.claims ? { claims: opts.claims } : {}), rows, opts)) => {
  const out = await withGuardsFlipped(store, () => leaveMarkViaOffice(repo, payload, houseA));
  return { out, store };
};

// What the amendment sends: a sited mark's own fields, the body edited. (`slot` and `value` are a naming mark's: the door refuses them here.)
const LANTERN = { slug: "the-lantern", amend: true, kind: "sited", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "the lantern, repainted" };
const LOST = ["entry", "image", "into", "legacy_note", "lit", "points", "slot", "value"];
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

test("PREVIEW names every authored field the amendment would delete — outside any carry list — and writes nothing", { skip }, async () => {
  const { out, store } = await amend({ ...LANTERN, preview: true });
  assert.equal(out.preview, true);
  assert.equal(out.would, "amend");
  assert.deepEqual(out.fields_dropped, LOST, "image, entry, into, lands-nowhere extras and the ring: whole-field losses, sorted");
  assert.match(out.fields_dropped_note, /an amendment replaces the whole mark/);
  for (const name of LOST) assert.ok(out.fields_dropped_note.includes(name), `${name} is in the sentence`);
  for (const value of ["lantern.png", "the-cellar", "kept in a drawer"]) assert.equal(JSON.stringify(out).includes(value), false, `the value ${value} is not disclosed`);
  assert.equal(store.acts.length, 0, "a preview writes no row");
  assert.equal(store.claims.length, 0);
});

test("the WRITTEN answer names the same fields, from the same list the preview named; the change is accepted", { skip }, async () => {
  const seen = await amend({ ...LANTERN, preview: true });
  const { out, store } = await amend({ ...LANTERN });
  assert.equal(out.preview, undefined);
  assert.equal(out.amended, true);
  assert.deepEqual(out.fields_dropped, LOST);
  assert.deepEqual(out.fields_dropped, seen.out.fields_dropped);
  assert.equal(out.fields_dropped_note, seen.out.fields_dropped_note, "one sentence on both answers");
  assert.equal(store.acts.length, 1, "the door still accepts the change: one write");
});

test("NOT NAMED: a retained field (an edit within it), false and zero that are resent, and every derived or bookkeeping key", { skip }, async () => {
  const { out } = await amend({ ...LANTERN, preview: true });
  for (const kept of ["kind", "by", "date", "at", "extent", "body"]) assert.equal(out.fields_dropped.includes(kept), false, `${kept} stays (an edit within a retained field is not a deletion)`);
  for (const book of ["tier", "locked_by", "founder_commit", "parent_id", "formerly", "_source", "_journal_seq", "_act_id", "stamps", "put_forward"])
    assert.equal(out.fields_dropped.includes(book), false, `${book} is not an authored line`);
  // a deleted false/zero IS a loss: present values, not truthy ones
  assert.ok(out.fields_dropped.includes("value"), "a zero is a field: leaving it out deletes it");
  assert.ok(out.fields_dropped.includes("lit"), "a false is a field too");
});

test("DERIVED-ONLY before-record: nothing authored is lost, so the list is empty and carries no sentence", { skip }, async () => {
  const bookkeeping = { ...LANTERN_ROW, geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } },
    data: { date: "2026-08-01", tier: "market", locked_by: "founder", founder_commit: { at: "x", sha: "c".repeat(40), subject: "s" }, parent_id: "alpha/alpha-parcel", formerly: ["a/b"], _source: { kind: "ingest" }, _journal_seq: 3 } };
  const { out } = await amend({ ...LANTERN, preview: true }, [bookkeeping]);
  assert.deepEqual(out.fields_dropped, [], "an empty list, because the before-record WAS read");
  assert.equal("fields_dropped_note" in out, false);
});

test("a SETTLED field is named even when the author's own live draft does not carry it (a partial live view hides nothing)", { skip }, async () => {
  const live = { id: "00000000-0000-0000-0000-000000000009", slug: "alpha/the-lantern", class: "sited", claimant: "alpha", household: "hh:alpha-house",
    status: "draft", body: "a draft of the lantern", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } },
    stake: 0, data: { by: "alpha", kind: "sited", date: "2026-11-01", sketch_only: "an unpublished line", _journal_seq: 3 }, submitted_at: new Date("2026-11-01T00:00:00Z") };
  const { out } = await amend({ ...LANTERN, preview: true }, [LANTERN_ROW], { claims: [live] });
  assert.deepEqual(out.fields_dropped, [...LOST, "sketch_only"].sort(), "the settled row's fields AND the live draft's one extra, as one sorted list");
});

test("a mark that exists only as the author's live draft: its authored fields and body are the before-record", { skip }, async () => {
  const live = { id: "00000000-0000-0000-0000-00000000000a", slug: "alpha/the-sketch", class: "sited", claimant: "alpha", household: "hh:alpha-house",
    status: "draft", body: "a sketch", geometry: { slug: "alpha/the-sketch", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 } },
    stake: 0, data: { by: "alpha", kind: "sited", date: "2026-11-01", image: "https://media.example/sketch.png", _journal_seq: 4 }, submitted_at: new Date("2026-11-01T00:00:00Z") };
  const { out } = await amend({ slug: "the-sketch", amend: true, kind: "sited", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 }, body: "a better sketch", preview: true }, [], { claims: [live] });
  assert.deepEqual(out.fields_dropped, ["image"]);
});

test("a pending claim AND a private draft of one slug, a distinct authored field on each: both are named, in either row order, on preview and written answers", { skip }, async () => {
  const claimRow = (n, status, data) => ({ id: `00000000-0000-0000-0000-00000000001${n}`, slug: "alpha/the-sketch", class: "sited", claimant: "alpha", household: "hh:alpha-house",
    status, body: `the ${status} sketch`, geometry: { slug: "alpha/the-sketch", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 } }, stake: status === "pending" ? 1 : 0,
    data: { by: "alpha", kind: "sited", date: "2026-11-01", _journal_seq: n, ...data }, submitted_at: new Date(`2026-11-0${n}T00:00:00Z`) });
  const pending = claimRow(1, "pending", { only_on_pending: "a" });
  const draft = claimRow(2, "draft", { only_on_draft: "b" });
  const send = { slug: "the-sketch", amend: true, kind: "sited", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 }, body: "a better sketch" };
  for (const claims of [[pending, draft], [draft, pending]]) {
    const seen = await amend({ ...send, preview: true }, [], { claims });
    assert.deepEqual(seen.out.fields_dropped, ["only_on_draft", "only_on_pending"], "preview: a field only the other row carries is not hidden");
    const written = await amend({ ...send }, [], { claims });
    assert.equal(written.out.amended, true, "still accepted");
    assert.deepEqual(written.out.fields_dropped, seen.out.fields_dropped, "written: the same list");
    assert.equal(written.out.fields_dropped_note, seen.out.fields_dropped_note);
    assert.equal(written.store.acts.length, 1);
  }
});

test("UNREAD is never an empty list and never a refusal: the answer says it could not read, and the change is accepted", { skip }, async () => {
  for (const [label, rows, opts] of [["the standing row is absent", [], {}], ["the read throws", [LANTERN_ROW], { unreadable: true }]]) {
    const { out } = await amend({ ...LANTERN, preview: true }, rows, opts);
    assert.equal(out.preview, true, `${label}: the preview still answers`);
    assert.equal(out.fields_dropped, null, `${label}: null, not []`);
    assert.match(out.fields_dropped_note, /could not be read/);
    const written = await amend({ ...LANTERN }, rows, opts);
    assert.equal(written.out.amended, true, `${label}: and the write still lands`);
    assert.equal(written.store.acts.length, 1);
    assert.equal(written.out.fields_dropped, null);
  }
});

test("a plain leave (no amend) and a refused amend carry no warning, and the refusals are the door's own", { skip }, async () => {
  const { out } = await amend({ slug: "a-new-lamp", kind: "sited", at: { x: 111, y: 106 }, extent: { w: 1, h: 1 }, body: "new", preview: true });
  assert.equal(out.would, "leave");
  assert.equal("fields_dropped" in out, false);
  assert.equal("fields_dropped_note" in out, false);
  const noMark = await amend({ slug: "no-such-lamp", amend: true, kind: "sited", at: { x: 111, y: 106 }, extent: { w: 1, h: 1 }, body: "new", preview: true }).catch((e) => e);
  assert.equal(noMark.code, 404, "amending what is not there is still a 404");
  const dupe = await amend({ ...LANTERN, amend: undefined, preview: true }).catch((e) => e);
  assert.equal(dupe.code, 409, "leaving a slug you hold, without amend, is still a 409");
  const noBody = await amend({ ...without(LANTERN, "body"), preview: true }).catch((e) => e);
  assert.ok(noBody.code >= 400, "a missing body is the door's existing refusal, never a warning");
});

test("CLASS PROPERTIES: a retained portable: false is not a loss, an omitted one is — through the real door", { skip }, async () => {
  const thing = row({ kind: "thing", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } }, { portable: false, holder: true, capacity: 12, image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const keep = await amend({ slug: "the-lantern", amend: true, kind: "sited", class: "thing", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "a lantern you can carry? no", portable: false, holder: true, capacity: 12, preview: true }, [thing]);
  assert.deepEqual(keep.out.fields_dropped, [], JSON.stringify(keep.out));
  const drop = await amend({ slug: "the-lantern", amend: true, kind: "sited", class: "thing", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "a lantern you can carry? no", holder: true, capacity: 12, preview: true }, [thing]);
  assert.deepEqual(drop.out.fields_dropped, ["portable"], "false is a field: dropping it is named");
});

test("FALSIFIER: the warning changes nothing the same request writes or accepts — only the two answer fields differ", { skip }, async () => {
  const warned = await amend({ ...LANTERN });
  const unread = await amend({ ...LANTERN }, [LANTERN_ROW], { unreadable: true });
  const persisted = (s) => { const p = s.acts[0].payload; return without(typeof p === "string" ? JSON.parse(p) : p, "date"); };
  assert.deepEqual(persisted(warned.store), persisted(unread.store), "the declaration persisted is the same (but for the clock's own date)");
  for (const f of ["fields_dropped", "fields_dropped_note"]) assert.ok(f in warned.out && f in unread.out);
  const strip = (o) => without(o, "fields_dropped", "fields_dropped_note", "seq", "witnesses", "crossing");
  assert.deepEqual(strip(warned.out), strip(unread.out), "everything else on the answer is identical");
  const p = persisted(warned.store);
  for (const gone of LOST) assert.equal(gone in p, false, `${gone} really is dropped by the replacement — the warning told the truth`);
});

test("the flag-off (git) writer warns too: preview and written answers name what the prior mark.md carried", { skip }, async () => {
  delete process.env.WORLD_SINGLE_LOG;
  const payload = { ...LANTERN };
  const seen = await withGuardsFlipped(guardStore(), () => leaveMarkViaOffice(repo, { ...payload, preview: true }, houseA));
  assert.equal(seen.preview, true);
  // POS-1289 (week 49 takes main): on this train an amend KEEPS the prior record's `entry` (POS-1238, door-class.mjs § keptDoorFields), so the file the git writer
  // writes still carries it and the warning, which is computed over that very record, rightly does not name it. Main's list had `entry` first because main has no such keep.
  assert.deepEqual(seen.fields_dropped, ["image", "legacy_note", "lit", "value"], "the file's authored lines (a false and a 0 among them), not the walk's tier; the kept entry is not lost");
  assert.match(seen.fields_dropped_note, /an amendment replaces the whole mark/);
  const out = await withGuardsFlipped(guardStore(), () => leaveMarkViaOffice(repo, payload, houseA));
  assert.equal(out.amended, true);
  assert.deepEqual(out.fields_dropped, seen.fields_dropped);
  assert.equal(out.fields_dropped_note, seen.fields_dropped_note);
});

// ── the pure helper, last: the door tests above are the ones that hold the contract ──────────────────

test("lossOf: whole-field losses over the writer's own rule; body counts; value edits do not", () => {
  const before = { kind: "sited", by: "a", date: "d", at: { x: 1, y: 1 }, body: "words", image: "i", count: 0, flag: false, tier: "market", locked_by: "founder", _x: 1 };
  assert.deepEqual(lossOf([before], { kind: "sited", by: "a", date: "d2", at: { x: 2, y: 2 }, body: "other", count: 5 }), ["flag", "image"]);
  assert.deepEqual(lossOf([before], { kind: "sited", by: "a", date: "d", at: { x: 1, y: 1 }, body: "  ", image: "i", count: 0, flag: false }), ["body"]);
  assert.deepEqual(lossOf([null, before], { ...before, flag: undefined, image: "" }), ["flag", "image"], "undefined and empty are absent, as the writer treats them");
});

test("the answer grammar: a list, [] with no sentence, or null with the unread sentence", () => {
  assert.deepEqual(amendmentLossAnswer([]), { fields_dropped: [] });
  assert.equal(amendmentLossAnswer(null).fields_dropped, null);
  assert.match(amendmentLossAnswer(["image"]).fields_dropped_note, /this authored field it leaves out is deleted — image\. Send it again to keep it\.$/);
  assert.match(amendmentLossAnswer(["entry", "image"]).fields_dropped_note, /these authored fields it leaves out are deleted — entry, image\. Send them again to keep them\.$/);
});

test("journalLoss: a before-record that is not whole is unread, never empty", () => {
  const settled = { kind: "sited", by: "a", image: "i" };
  const after = { kind: "sited", by: "a" };
  assert.deepEqual(journalLoss({ read: { settled, live: null }, hadSettled: true, hadLive: false }, after), ["image"]);
  assert.equal(journalLoss({ read: null, hadSettled: true, hadLive: false }, after), null);
  assert.equal(journalLoss({ read: { settled: null, live: null }, hadSettled: true, hadLive: false }, after), null);
  assert.equal(journalLoss({ read: { settled, live: null }, hadSettled: true, hadLive: true }, after), null, "a live draft was expected and not read");
});

test("recordTextOf: reads authored lines out of a mark.md the writer's own grammar wrote, and says null for none", () => {
  const text = markRecord({ kind: "sited", by: "a", date: "d", at: { x: 1, y: 2 }, entry: { to: "x" }, lit: false, value: 0, tier: "market" }, "the body");
  const rec = recordTextOf(text);
  assert.deepEqual(lossOf([rec], { kind: "sited", by: "a" }), ["at", "body", "date", "entry", "lit", "value"], "false and 0 read back as present; the walk's tier is not compared");
  assert.equal(recordTextOf("no frontmatter here"), null);
});

// ═════════════════════════════════════════════════════════════════════
// postmark#5732 — A THING IN SOMEBODY'S HANDS: its maker changes its words and is not asked where it stands
// ═════════════════════════════════════════════════════════════════════
//
// POS-688: "a held thing is published but unplaced", and "words, amends and withdrawal stay the maker's". The cup is
// alpha's, beta holds it and owns it, and the settlement has printed it so: no geometry, `held_by`, `owned_by`, and
// where it last stood in `_placed`. The far cup last stood on common ground. The saucer is in nobody's hands.

const { lastPlaceOfHeld, viewOf, HELD_BY, PLACED } = await import("../src/held.mjs");
const { OWNED_BY } = await import("../src/ownership.mjs");

const heldRow = (slug, at, data = {}) => ({ slug, kind: "thing", owner: "alpha", body: "an old cup", geometry: null,
  data: { date: "2026-08-01", tier: "market", image: "https://media.example/cup.png", held_by: "beta", owned_by: "beta", _placed: { at, extent: { w: 1, h: 1 } }, ...data } });
const CUP = heldRow("alpha/the-cup", { x: 114, y: 110 });            // last stood on alpha's own parcel
const FAR_CUP = heldRow("alpha/the-far-cup", { x: 300, y: 250 });    // last stood on common ground
const SAUCER = { slug: "alpha/the-saucer", kind: "thing", owner: "alpha", body: "a saucer", geometry: { at: { x: 114, y: 110 }, extent: { w: 1, h: 1 } }, data: { date: "2026-08-01" } };
const HELD_ROWS = [CUP, FAR_CUP, SAUCER];

/** The hold record's own reads, answered: beta took both cups (acts 500 and 501). `unread` is a hold record the store cannot give. */
const withHands = (store, { unread = false } = {}) => {
  const ask = store.client.query.bind(store.client);
  const rows = ["alpha/the-cup", "alpha/the-far-cup"].map((thing, i) => ({ id: String(500 + i), at: new Date("2026-10-22T00:00:00Z"), crossing: 260, actor: "beta", action: "take",
    object: thing, at_anchor: null, at_dx: null, at_dy: null, witnesses: null, class: "holding", effect: null, household: null,
    payload: { thing, holder: "beta", previous_holder: null, made_by: "alpha", policy: "cascade" } }));
  store.client.query = async (sql, args = []) => {
    const hands = /GREATEST\(\(SELECT max\(id\) FROM acts/.test(sql) || /FROM acts WHERE (action = ANY\(\$1\)|class = \$1|class = 'stance')/.test(sql.replace(/\s+/g, " "));
    if (hands && unread) throw new Error("the hold record could not be read");
    if (/GREATEST\(\(SELECT max\(id\) FROM acts/.test(sql)) return { rows: [{ top: "501" }] };
    if (/class = 'stance'/.test(sql)) return { rows: [] };
    if (hands) return { rows };
    if (/hold_through/.test(sql)) return { rows: [{ from: "400", through: "600" }] };
    return ask(sql, args);
  };
  return store;
};
const amendHeld = (payload, { hands = {}, rows = HELD_ROWS } = {}) =>
  amend({ kind: "thing", amend: true, body: "an old cup, mended", ...payload }, rows, {}, withHands(withStanding(guardStore(), rows), hands));

test("#5732 lastPlaceOfHeld: the kept place, the row's own while the take is not printed, and null for anything not in hands or with no place on record", () => {
  const view = viewOf({ record: { attachments: [{ target: "a/cup", policy: "cascade", entity: "b", act_id: 5 }, { target: "a/plate", policy: "detach", entity: "b", act_id: 6 }] }, from: 1, through: 9 });
  const kept = { held_by: "b", [PLACED]: { at: { x: 1, y: 2 }, extent: { w: 1, h: 1 } } };
  assert.deepEqual(lastPlaceOfHeld("a/cup", view, kept), { at: { x: 1, y: 2 }, extent: { w: 1, h: 1 } });
  assert.deepEqual(lastPlaceOfHeld("a/cup", view, { at: { x: 7, y: 8 }, extent: { w: 2, h: 2 } }), { at: { x: 7, y: 8 }, extent: { w: 2, h: 2 } }, "taken since the last printout: its row still has its ground");
  assert.equal(lastPlaceOfHeld("a/cup", view, { held_by: "b" }), null, "no last place on record");
  assert.equal(lastPlaceOfHeld("a/plate", view, kept), null, "set down: not in hands");
  assert.equal(lastPlaceOfHeld("a/fork", view, kept), null, "never held");
  assert.equal(lastPlaceOfHeld("a/cup", null, kept), null, "an unread hold record says nothing");
});

test("#5732 PREVIEW: the maker changes a held thing's words with no place, and is not told they are deleting who holds it or whose it is", { skip }, async () => {
  const { out, store } = await amendHeld({ slug: "the-cup", preview: true });
  assert.equal(out.would, "amend");
  assert.deepEqual(out.at, { x: 114, y: 110 }, "filed with where it last stood");
  assert.deepEqual(out.extent, { w: 1, h: 1 });
  assert.deepEqual(out.fields_dropped, ["image"], "the maker's own field is still named; the settlement's two are not");
  assert.equal(/held_by|owned_by/.test(JSON.stringify(out)), false);
  assert.equal(out.put_forward, true, "it last stood on alpha's own parcel, where nothing needs buying");
  assert.equal(store.acts.length, 0);
});

test("#5732 WRITTEN: the change carries the last place and nothing the settlement writes", { skip }, async () => {
  const { out, store } = await amendHeld({ slug: "the-cup" });
  assert.equal(out.amended, true);
  assert.deepEqual(out.fields_dropped, ["image"]);
  assert.equal(store.acts.length, 1);
  const payload = typeof store.acts[0].payload === "string" ? JSON.parse(store.acts[0].payload) : store.acts[0].payload;
  assert.equal(payload.body, "an old cup, mended");
  assert.deepEqual([payload.at, payload.extent], [{ x: 114, y: 110 }, { w: 1, h: 1 }]);
  for (const k of [HELD_BY, OWNED_BY, PLACED]) assert.equal(k in payload, false, `${k} is the settlement's to write`);
});

test("#5732 a held thing that last stood on common ground with no stamp behind it stays the maker's draft, as a made-up place there does today", { skip }, async () => {
  const bare = await amendHeld({ slug: "the-far-cup", preview: true });
  assert.equal(bare.out.put_forward, false);
  const sent = await amendHeld({ slug: "the-far-cup", preview: true, at: { x: 300, y: 250 }, extent: { w: 1, h: 1 } });
  assert.equal(sent.out.put_forward, false, "the same verdict as the place sent by hand");
});

test("#5732 CONTROLS: a place the maker sends is taken as before; a thing in nobody's hands, and a hold record that cannot be read, are still asked for one", { skip }, async () => {
  const sent = await amendHeld({ slug: "the-cup", preview: true, at: { x: 112, y: 108 }, extent: { w: 2, h: 2 } });
  assert.deepEqual([sent.out.at, sent.out.extent], [{ x: 112, y: 108 }, { w: 2, h: 2 }]);
  await assert.rejects(() => amendHeld({ slug: "the-saucer", preview: true }), (e) => e.code === 422 && /need at \{x,y\}/.test(e.defect));
  await assert.rejects(() => amendHeld({ slug: "the-cup", preview: true }, { rows: [heldRow("alpha/the-cup", null)] }), (e) => e.code === 422 && /need at \{x,y\}/.test(e.defect), "no last place on record");
});

test("#5732 lossOf leaves out the two fields the settlement prints, and only those", () => {
  const before = { kind: "thing", by: "alpha", body: "b", held_by: "beta", owned_by: "beta", portable: false };
  assert.deepEqual(lossOf([before], { kind: "thing", by: "alpha", body: "b" }), ["portable"]);
  // the settlement's own print still writes both: they are the record's, and never in mark-record.mjs § DERIVED
  assert.match(markRecord(before), /held_by: beta/);
  assert.match(markRecord(before), /owned_by: beta/);
});
