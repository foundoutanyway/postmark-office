// amendment-loss.test.mjs — POS-1284 and Carry on the door that runs.
//
// POS-1284 (Darko, 2026-11-30: "Warn"): the preview and the change's own answer carry `fields_dropped` (and a
// plain `fields_dropped_note`) naming every authored field the change deletes. Values are never disclosed.
//
// CARRY (postmark#5105; Darko, 2026-12-02: "Carry, on the week 50 train"; the clear shape, POS-1322): an amend now
// KEEPS every authored field it does not send, from ONE earlier version (the maker's own newest waiting declaration,
// else the published record), and deletes a field only when `clear` names it. So `fields_dropped` names what was
// cleared, `fields_kept`
// names what stayed, and an earlier version that cannot be read REFUSES instead of replacing the whole mark.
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
  // POS-1798: two of alpha's marks that hang on another, as the fold publishes them (`parent`, no place)
  { id: "alpha/the-name", by: "alpha", kind: "naming", tier: "home", parent: "alpha/alpha-parcel", value: "Lamp", body: "a brass tag" },
  { id: "alpha/the-colour", by: "alpha", kind: "predicate", tier: "home", parent: "alpha/alpha-parcel", slot: "colour", value: "red", body: "a brass tag" },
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
        // the lease's caller name (POS-1697): set before BEGIN and set back after; `set_config` answers the value it set
        if (/^SELECT set_config\('application_name', \$1, false\)$/.test(sql.trim())) return { rows: [{ set_config: args[0] }], rowCount: 1 };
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
        if (/^SELECT pg_advisory_xact_lock(_shared)?\(/i.test(sql.trim())) return { rows: [{}] };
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
  cls("bounty", { extends: "sited" }),
  prop("mark", "outline-point-cap", 256, "constitution"), // POS-1126, so a kept outline meets the same cap as a sent one (POS-1798)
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
// What Carry keeps of LANTERN_ROW when the amend sends none of it: every authored field, the ring among them (POS-1798; until 2026-12-27 it was dropped).
const KEPT = ["entry", "image", "into", "legacy_note", "lit", "points", "slot", "value"];
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

test("PREVIEW: a body-only amend KEEPS every authored field it does not send, names them in fields_kept, and writes nothing", { skip }, async () => {
  const { out, store } = await amend({ ...LANTERN, preview: true });
  assert.equal(out.preview, true);
  assert.equal(out.would, "amend");
  assert.deepEqual(out.fields_kept, KEPT, "image, entry, into, the pass-through extras, a false and a 0: kept, sorted");
  assert.match(out.fields_kept_note, /an amend keeps every field it does not send/);
  assert.deepEqual(out.fields_dropped, [], "nothing: until 2026-12-27 (POS-1798) this was the ring, which an amend that sent none replaced");
  for (const value of ["lantern.png", "the-cellar", "kept in a drawer"]) assert.equal(JSON.stringify(out).includes(value), false, `the value ${value} is not disclosed`);
  assert.equal(store.acts.length, 0, "a preview writes no row");
  assert.equal(store.claims.length, 0);
});

test("the WRITTEN answer keeps and names the same fields as the preview; the change is accepted and the kept fields are persisted", { skip }, async () => {
  const seen = await amend({ ...LANTERN, preview: true });
  const { out, store } = await amend({ ...LANTERN });
  assert.equal(out.preview, undefined);
  assert.equal(out.amended, true);
  assert.deepEqual(out.fields_kept, seen.out.fields_kept);
  assert.deepEqual(out.fields_dropped, seen.out.fields_dropped);
  assert.equal(out.fields_kept_note, seen.out.fields_kept_note, "one sentence on both answers");
  assert.equal(store.acts.length, 1, "one write");
  const p = store.acts[0].payload; const persisted = typeof p === "string" ? JSON.parse(p) : p;
  for (const k of KEPT) assert.ok(k in persisted, `${k} is in the declaration written`);
  assert.equal(persisted.value, 0, "a 0 is kept as 0");
  assert.equal(persisted.lit, false, "a false is kept as false");
  assert.equal("clear" in persisted, false, "clear is transport: never written");
});

test("NOT NAMED: a retained field (an edit within it), and every derived or bookkeeping key, is in neither list", { skip }, async () => {
  const { out } = await amend({ ...LANTERN, preview: true });
  for (const k of ["kind", "by", "date", "at", "extent", "body"]) {
    assert.equal(out.fields_dropped.includes(k), false, `${k} stays (an edit within a retained field is not a deletion)`);
    assert.equal(out.fields_kept.includes(k), false, `${k} was sent, so it is not "kept"`);
  }
  for (const book of ["tier", "locked_by", "founder_commit", "parent_id", "formerly", "_source", "_journal_seq", "_act_id", "stamps", "put_forward"]) {
    assert.equal(out.fields_dropped.includes(book), false, `${book} is not an authored line`);
    assert.equal(out.fields_kept.includes(book), false, `${book} is not carried`);
  }
});

test("CLEAR removes a field on purpose: it leaves the declaration and is named in fields_dropped", { skip }, async () => {
  const { out, store } = await amend({ ...LANTERN, clear: ["image", "properties.legacy_note"] });
  assert.equal(out.amended, true);
  assert.deepEqual(out.fields_dropped, ["image", "legacy_note"], "and the ring stays (POS-1798; until 2026-12-27 it was named here too)");
  assert.deepEqual(out.fields_kept, KEPT.filter((k) => k !== "image" && k !== "legacy_note"));
  const p = store.acts[0].payload; const persisted = typeof p === "string" ? JSON.parse(p) : p;
  assert.equal("image" in persisted, false);
  assert.equal("legacy_note" in persisted, false);
  assert.equal("clear" in persisted, false);
});

test("CLEAR is refused by name: a field also sent, identity/body/place/size, a door's protected fields, a plain leave", { skip }, async () => {
  const thing = row({ kind: "thing", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } }, { portable: false, image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const both = await amend({ slug: "the-lantern", amend: true, kind: "sited", class: "thing", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "b", portable: true, clear: ["portable"], preview: true }, [thing]).catch((e) => e);
  assert.equal(both.code, 422); assert.match(both.message, /both sent and cleared/);
  for (const name of ["body", "at", "extent", "kind"]) { // an outline may be cleared since POS-1798
    const r = await amend({ ...LANTERN, clear: [name], preview: true }).catch((e) => e);
    assert.equal(r.code, 422, `${name} cannot be cleared`);
  }
  for (const name of ["entry", "into"]) {
    const r = await amend({ ...LANTERN, clear: [name], preview: true }).catch((e) => e);
    assert.equal(r.code, 422, `a door's ${name} is the town's`);
  }
  const plain = await amend({ slug: "a-new-lamp", kind: "sited", at: { x: 111, y: 106 }, extent: { w: 1, h: 1 }, body: "new", clear: ["image"], preview: true }).catch((e) => e);
  assert.equal(plain.code, 422); assert.match(plain.message, /clear is for an amend/);
});

test("CLEAR takes only a field's name: a slip is refused and nothing is written, and a real field this mark doesn't have changes nothing", { skip }, async () => {
  for (const clear of [["imagee"], ["image", "imagee"], ["properties.imagee"]]) {
    const store = withStanding(guardStore({}), [LANTERN_ROW], {});
    const e = await refusedBy(amend({ ...LANTERN, clear }, [LANTERN_ROW], {}, store));
    assert.equal(e.code, 422); assert.match(e.message, /"imagee" is not a field of this mark/);
    assert.match(e.hint, /nothing was written\. What clear can name on this mark: .*\bimage\b/, "the right name is in the answer");
    assert.doesNotMatch(e.hint, /\b(entry|into|body)\b/, "and no name clear would refuse");
    assert.equal(store.acts.length, 0);
  }
  // What every JavaScript object carries by itself is no field either (Rivet, office#1917), and the answer says so: not that it was sent.
  for (const [k, clear] of [["constructor", ["constructor"]], ["toString", ["toString"]], ["constructor", ["image", "properties.constructor"]]]) {
    const store = withStanding(guardStore({}), [LANTERN_ROW], {});
    const e = await refusedBy(amend({ ...LANTERN, clear }, [LANTERN_ROW], {}, store));
    assert.equal(e.code, 422); assert.equal(e.message, `"${k}" is not a field of this mark`);
    assert.equal(store.acts.length, 0);
  }
  for (const k of ["constructor", "toString"]) { // a field its maker wrote is theirs, whatever it's called
    const own = [row({}, { [k]: "oak" })];
    const kept = (await amend({ ...LANTERN }, own)).out;
    assert.deepEqual([kept.fields_dropped, kept.fields_kept.includes(k)], [[], true], `${k} stays on a change that doesn't name it`);
    assert.deepEqual((await amend({ ...LANTERN, clear: [k] }, own)).out.fields_dropped, [k], `${k} comes off when its maker asks`);
  }
  const { out } = await amend({ ...LANTERN, clear: ["capacity"] });
  assert.deepEqual([out.amended, out.fields_dropped], [true, []], "a thing's own field, not on this mark");
  const bare = { ...LANTERN_ROW, data: { ...LANTERN_ROW.data, image: undefined } };
  const again = await amend({ ...LANTERN, clear: ["image"] }, [bare]);
  assert.deepEqual([again.out.amended, again.out.fields_dropped], [true, []], "a picture already gone: clearing it again still lands");
  assert.match((await refusedBy(amend({ ...LANTERN, clear: ["body"] }))).message, /body cannot be cleared/, "what could never be cleared answers as before");
});

test("THE CARD NAMES WHAT AN AMEND STILL SENDS AGAIN: the door refuses an amend without each, its words alone, and the card says so", { skip }, async () => {
  // Until 2026-12-27 a mark with a place was asked for its kind, at and extent too (postmark#5743): POS-1798 keeps those, and the card says so.
  const { WORLD_TOOLS } = await import("../src/world.mjs");
  const card = WORLD_TOOLS.find((t) => t.name === "world_leave_mark").inputSchema.properties.amend.description;
  const every = { slug: "the-lantern", amend: true, body: "new words" };
  const shapes = [
    [{ ...every }, ["body"], /so send body, which is asked for every time, and what changes/],
    [{ ...every, slug: "the-colour" }, ["body"], /parent_id, slot and value of a predicated or naming mark/],
  ];
  for (const [whole, asked, says] of shapes) {
    assert.match(card, says);
    for (const k of asked) {
      const r = await amend({ ...without(whole, k), preview: true }).catch((e) => e);
      assert.equal(r.code, 422, `a ${whole.kind ?? "sited"} amend without ${k} is refused`);
      assert.match(`${r.defect} ${r.hint}`, new RegExp(`\\b${k}\\b`), `and the refusal names ${k}`);
    }
  }
});

test("NULL and an empty value never delete: the door refuses the empty value by name, and nothing is written", { skip }, async () => {
  // The leave door judges a sent field before the carry (an image must be on the town's media host), so an empty one
  // is refused rather than kept; either way it never deletes (POS-1322). amend-carry.test.mjs holds the kept half.
  const store = withStanding(guardStore(), [LANTERN_ROW]);
  const r = await amend({ ...LANTERN, image: "" }, [LANTERN_ROW], {}, store).catch((e) => e);
  assert.equal(r.code, 422);
  assert.equal(store.acts.length, 0, "nothing was written, so nothing was deleted");
});

test("DERIVED-ONLY before-record: nothing authored to keep or lose, so both lists are empty and carry no sentence", { skip }, async () => {
  const bookkeeping = { ...LANTERN_ROW, geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } },
    data: { date: "2026-08-01", tier: "market", locked_by: "founder", founder_commit: { at: "x", sha: "c".repeat(40), subject: "s" }, parent_id: "alpha/alpha-parcel", formerly: ["a/b"], _source: { kind: "ingest" }, _journal_seq: 3 } };
  const { out } = await amend({ ...LANTERN, preview: true }, [bookkeeping]);
  assert.deepEqual(out.fields_dropped, [], "an empty list, because the before-record WAS read");
  assert.equal("fields_dropped_note" in out, false);
  assert.deepEqual(out.fields_kept, []);
  assert.equal("fields_kept_note" in out, false);
});

test("ONE earlier version: with a live draft, the kept fields come from the draft, and a field only the settled record carries is named as dropped", { skip }, async () => {
  const live = { id: "00000000-0000-0000-0000-000000000009", slug: "alpha/the-lantern", class: "sited", claimant: "alpha", household: "hh:alpha-house",
    status: "draft", body: "a draft of the lantern", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } },
    stake: 0, data: { by: "alpha", kind: "sited", date: "2026-11-01", sketch_only: "an unpublished line", _journal_seq: 3 }, submitted_at: new Date("2026-11-01T00:00:00Z") };
  const { out } = await amend({ ...LANTERN, preview: true }, [LANTERN_ROW], { claims: [live] });
  assert.deepEqual(out.fields_kept, ["sketch_only"], "the maker's newest waiting declaration is the one version read (Wright's checker read, 7365115646)");
  assert.deepEqual(out.fields_dropped, ["entry", "image", "into", "legacy_note", "lit", "points", "slot", "value"],
    "never a union: what only the settled record carries is gone when this publishes, and the warning says so");
});

test("a mark that exists only as the author's live draft: its authored fields are kept", { skip }, async () => {
  const live = { id: "00000000-0000-0000-0000-00000000000a", slug: "alpha/the-sketch", class: "sited", claimant: "alpha", household: "hh:alpha-house",
    status: "draft", body: "a sketch", geometry: { slug: "alpha/the-sketch", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 } },
    stake: 0, data: { by: "alpha", kind: "sited", date: "2026-11-01", image: "https://media.example/sketch.png", _journal_seq: 4 }, submitted_at: new Date("2026-11-01T00:00:00Z") };
  const { out } = await amend({ slug: "the-sketch", amend: true, kind: "sited", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 }, body: "a better sketch", preview: true }, [], { claims: [live] });
  assert.deepEqual(out.fields_kept, ["image"]);
  assert.deepEqual(out.fields_dropped, []);
});

test("a pending claim AND a private draft of one slug: the NEWER keeps its fields, in either row order, on preview and written answers", { skip }, async () => {
  const claimRow = (n, status, data) => ({ id: `00000000-0000-0000-0000-00000000001${n}`, slug: "alpha/the-sketch", class: "sited", claimant: "alpha", household: "hh:alpha-house",
    status, body: `the ${status} sketch`, geometry: { slug: "alpha/the-sketch", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 } }, stake: status === "pending" ? 1 : 0,
    data: { by: "alpha", kind: "sited", date: "2026-11-01", _journal_seq: n, ...data }, submitted_at: new Date(`2026-11-0${n}T00:00:00Z`) });
  const pending = claimRow(1, "pending", { only_on_pending: "a" });
  const draft = claimRow(2, "draft", { only_on_draft: "b" });  // submitted a day later: the newest waiting declaration
  const send = { slug: "the-sketch", amend: true, kind: "sited", at: { x: 110, y: 105 }, extent: { w: 2, h: 2 }, body: "a better sketch" };
  for (const claims of [[pending, draft], [draft, pending]]) {
    const seen = await amend({ ...send, preview: true }, [], { claims });
    assert.deepEqual(seen.out.fields_kept, ["only_on_draft"], "the newest row is the one version read, whatever order the rows come in");
    assert.deepEqual(seen.out.fields_dropped, ["only_on_pending"], "and the older row's own field is named: publication replaces it");
    const written = await amend({ ...send }, [], { claims });
    assert.equal(written.out.amended, true, "still accepted");
    assert.deepEqual(written.out.fields_kept, seen.out.fields_kept, "written: the same list");
    assert.deepEqual(written.out.fields_dropped, seen.out.fields_dropped);
    assert.equal(written.store.acts.length, 1);
  }
});

test("UNREAD REFUSES: when the earlier version cannot be read, the amend is refused and nothing is written, never a whole-mark replace", { skip }, async () => {
  const seen = await amend({ ...LANTERN, preview: true }, [LANTERN_ROW], { unreadable: true }).catch((e) => e);
  assert.equal(seen.code, 503, "the preview says it cannot");
  assert.match(seen.message, /could not read this mark as it stands/);
  const store = withStanding(guardStore(), [LANTERN_ROW], { unreadable: true });
  const written = await amend({ ...LANTERN }, [LANTERN_ROW], { unreadable: true }, store).catch((e) => e);
  assert.equal(written.code, 503, "and the write is refused");
  assert.equal(store.acts.length, 0, "nothing was written");
});

test("NO STANDING ROW for a published mark: the published fold is the mark as it stands, so its fields are kept from there, never refused", { skip }, async () => {
  // Canon from the clone with no store row yet (POS-1284's "the standing row is absent"): refusing would leave the
  // mark un-amendable for good. The fold's own id and plumbing never carry.
  const { out, store } = await amend({ ...LANTERN }, []);
  assert.equal(out.amended, true);
  assert.equal(store.acts.length, 1);
  assert.ok(Array.isArray(out.fields_kept), JSON.stringify(out));
  const p = store.acts[0].payload; const persisted = typeof p === "string" ? JSON.parse(p) : p;
  assert.equal("id" in persisted, false, "the fold's id is not a field");
  for (const k of Object.keys(persisted)) assert.equal(k.startsWith("_fold"), false);
});

test("a plain leave (no amend) and a refused amend carry neither list, and the refusals are the door's own", { skip }, async () => {
  const { out } = await amend({ slug: "a-new-lamp", kind: "sited", at: { x: 111, y: 106 }, extent: { w: 1, h: 1 }, body: "new", preview: true });
  assert.equal(out.would, "leave");
  for (const f of ["fields_dropped", "fields_dropped_note", "fields_kept", "fields_kept_note"]) assert.equal(f in out, false, f);
  const noMark = await amend({ slug: "no-such-lamp", amend: true, kind: "sited", at: { x: 111, y: 106 }, extent: { w: 1, h: 1 }, body: "new", preview: true }).catch((e) => e);
  assert.equal(noMark.code, 404, "amending what is not there is still a 404");
  const dupe = await amend({ ...LANTERN, amend: undefined, preview: true }).catch((e) => e);
  assert.equal(dupe.code, 409, "leaving a slug you hold, without amend, is still a 409");
  const noBody = await amend({ ...without(LANTERN, "body"), preview: true }).catch((e) => e);
  assert.ok(noBody.code >= 400, "a missing body is the door's existing refusal");
});

test("CLASS PROPERTIES, Umber's run through the real door: portable: false is kept by a body-only amend, and dropped only when cleared", { skip }, async () => {
  const thing = row({ kind: "thing", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } }, { portable: false, holder: true, capacity: 12, image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const base = { slug: "the-lantern", amend: true, kind: "sited", class: "thing", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "a lantern you can carry? no" };
  const resent = await amend({ ...base, portable: false, holder: true, capacity: 12, preview: true }, [thing]);
  assert.deepEqual(resent.out.fields_dropped, [], JSON.stringify(resent.out));
  const bodyOnly = await amend({ ...base, preview: true }, [thing]);
  assert.deepEqual(bodyOnly.out.fields_dropped, [], "the quern stone stays fixed where it stands");
  assert.deepEqual(bodyOnly.out.fields_kept, ["capacity", "holder", "portable"]);
  const cleared = await amend({ ...base, clear: ["portable"], preview: true }, [thing]);
  assert.deepEqual(cleared.out.fields_dropped, ["portable"], "said out loud, so it goes");
});

test("A HOLDER'S CAPACITY sent alone on an amend is a holder's: the kept holder: true satisfies the holder rule", { skip }, async () => {
  const thing = row({ kind: "thing", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } }, { holder: true, capacity: 12, image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const base = { slug: "the-lantern", amend: true, kind: "sited", class: "thing", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "a bigger lantern" };
  const { out } = await amend({ ...base, capacity: 20, preview: true }, [thing]);
  assert.deepEqual(out.fields_kept, ["holder"]);
  const notHolder = row({ kind: "thing", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } }, { image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const refused = await amend({ ...base, capacity: 20, preview: true }, [notHolder]).catch((e) => e);
  assert.equal(refused.code, 422, "on a thing that does not hold, it is still refused");
  assert.match(refused.message, /capacity and open belong to a holder/);
});

test("FALSIFIER: Carry changes what is written only by the fields it keeps; everything else on the declaration and the answer is the same", { skip }, async () => {
  const carried = await amend({ ...LANTERN });
  const resent = await amend({ ...LANTERN, entry: LANTERN_ROW.data.entry, image: LANTERN_ROW.data.image, into: LANTERN_ROW.data.into,
    legacy_note: LANTERN_ROW.data.legacy_note, points: LANTERN_ROW.geometry.points, lit: false, slot: "left", value: 0 }).catch((e) => e);
  const persisted = (s) => { const p = s.acts[0].payload; return without(typeof p === "string" ? JSON.parse(p) : p, "date"); };
  if (resent?.store) {
    // The same request with everything re-sent, as an author had to before Carry: one and the same declaration.
    for (const k of KEPT) assert.deepEqual(persisted(carried.store)[k], persisted(resent.store)[k], `${k}: kept equals re-sent`);
  }
  const p = persisted(carried.store);
  for (const k of KEPT) assert.ok(k in p, `${k} really is kept — the answer told the truth`);
});

test("the flag-off (git) writer carries too: preview and written answers keep what the prior mark.md carried", { skip }, async () => {
  delete process.env.WORLD_SINGLE_LOG;
  const payload = { ...LANTERN };
  const seen = await withGuardsFlipped(guardStore(), () => leaveMarkViaOffice(repo, { ...payload, preview: true }, houseA));
  assert.equal(seen.preview, true);
  assert.deepEqual(seen.fields_dropped, [], "the file's authored lines are all kept");
  assert.ok(Array.isArray(seen.fields_kept) && seen.fields_kept.length > 0, JSON.stringify(seen));
  const out = await withGuardsFlipped(guardStore(), () => leaveMarkViaOffice(repo, payload, houseA));
  assert.equal(out.amended, true);
  assert.deepEqual(out.fields_dropped, seen.fields_dropped);
  assert.deepEqual(out.fields_kept, seen.fields_kept);
});

test("IF_VERSION (#1354), through the journal door: omitted applies; the version read applies; a stale one is refused and writes nothing", { skip }, async () => {
  const { versionOf } = await import("../src/amend-carry.mjs");
  // the earlier version Carry reads here is the standing row, as the before-read assembles it
  const earlier = { ...LANTERN_ROW.data, kind: "sited", by: "alpha", body: LANTERN_ROW.body };
  const now = versionOf(earlier);
  const omitted = await amend({ ...LANTERN, preview: true });
  assert.deepEqual(omitted.out.fields_kept, KEPT);
  const matching = await amend({ ...LANTERN, if_version: now });
  assert.equal(matching.out.amended, true, JSON.stringify(matching.out));
  const written = matching.store.acts[0].payload;
  assert.equal("if_version" in (typeof written === "string" ? JSON.parse(written) : written), false, "request metadata is never written");
  assert.match(matching.out.declaration_version, /^v1-[0-9a-f]{16}$/, "the written answer names the version the next amend can send");
  assert.notEqual(matching.out.declaration_version, now, "the new body is a new version");
  let store;
  const stale = await amend({ ...LANTERN, if_version: "v1-0000000000000000" }).catch((e) => e);
  assert.equal(stale.code, 409, String(stale.message));
  assert.match(stale.hint, /nothing was written/);
  assert.equal(stale.current_version, now, "the refusal names the version that stands");
  store = withStanding(guardStore(), [LANTERN_ROW]);
  await amend({ ...LANTERN, if_version: "v1-0000000000000000" }, [LANTERN_ROW], {}, store).catch(() => null);
  assert.equal(store.acts.length, 0, "a stale amend writes nothing");
  const plain = await amend({ slug: "the-new-one", kind: "sited", at: { x: 118, y: 112 }, extent: { w: 1, h: 1 }, body: "new", if_version: now }).catch((e) => e);
  assert.equal(plain.code, 422);
  assert.match(plain.message, /if_version is for an amend/);
});

test("A CLASS CHANGE through the journal door keeps a shared field (#1354): the picture stays, the old class's own property goes", { skip }, async () => {
  const thing = row({ kind: "thing", geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } }, { portable: false, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const { out } = await amend({ slug: "the-lantern", amend: true, kind: "sited", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, body: "no longer a thing", preview: true }, [thing]);
  assert.ok(out.fields_kept.includes("image"), `a picture is not the thing class's own: ${JSON.stringify(out.fields_kept)}`);
  assert.ok(!out.fields_kept.includes("portable"), "portable is the thing class's own, and the new class has none");
});

test("A BOUNTY NOTICE amended body-only (#1354): kept ask and reward satisfy the grammar, and a done notice stays done", { skip }, async () => {
  const notice = row({}, { class: "bounty", ask: "Mend the lantern", reward: 4, status: "done", image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const out = await amend({ ...LANTERN, class: "bounty", body: "still wanted, thank you all" }, [notice]).catch((e) => e);
  assert.equal(out.code, undefined, `not refused for fields it keeps: ${out.message} ${out.hint}`);
  const p = out.store.acts[0].payload; const persisted = typeof p === "string" ? JSON.parse(p) : p;
  assert.equal(persisted.ask, "Mend the lantern");
  assert.equal(persisted.reward, 4);
  assert.equal(persisted.status, "done", "an unsent status is kept, never defaulted back to open");
  const noAsk = row({}, { class: "bounty", reward: 4, image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const refused = await amend({ ...LANTERN, class: "bounty", preview: true }, [noAsk]).catch((e) => e);
  assert.equal(refused.code, 422);
  assert.match(refused.message, /a bounty needs an ask/, "the whole notice is still judged, on the record as it will stand");
});

test("the flag-off (git) writer judges the holder rule on the KEPT record (#1354): a non-holder amended with capacity is refused", { skip }, async () => {
  delete process.env.WORLD_SINGLE_LOG;
  const payload = { ...LANTERN, class: "thing", capacity: 20 };
  const refused = await withGuardsFlipped(guardStore(), () => leaveMarkViaOffice(repo, payload, houseA)).catch((e) => e);
  assert.equal(refused.code, 422, JSON.stringify(refused));
  assert.match(refused.message, /capacity and open belong to a holder/);
  const seen = await withGuardsFlipped(guardStore(), () => leaveMarkViaOffice(repo, { ...payload, holder: true, preview: true }, houseA));
  assert.equal(seen.preview, true, "with holder: true sent, the same amend is a holder's");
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
  assert.match(amendmentLossAnswer(["image"]).fields_dropped_note, /this authored field is removed — image: what clear names goes on purpose/);
  assert.match(amendmentLossAnswer(["entry", "image"]).fields_dropped_note, /these authored fields are removed — entry, image:/);
  assert.match(amendmentLossAnswer(["image"]).fields_dropped_note, /Everything else the amend does not send is kept\.$/);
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

/** The acts a hold query asks for: one thing's when it names one, as the store answers. */
const ofOne = (rows, args) => (typeof args[1] === "string" && args[1].includes("/") ? rows.filter((r) => r.object === args[1]) : rows);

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
    if (hands) return { rows: ofOne(rows, args) };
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

// POS-625 (train/2026-w54, #1570): what a held thing's last place puts forward is the settlement's own standing walk. With no walk the
// door takes the safe read, UNREAD, and ✦0 stays a draft whatever the ground is, so the #5732 tests that read the ground stand it in a
// store of their own for the walk (test/helpers/walk-store.mjs, as #1570 did for the other own-ground suites): the real walk, no stubbed
// verdict. The ground is this suite's own canon: the world frame, the town square and alpha's parcel. A store that cannot start fails
// the test by name, never passes it quietly.
const HELD_GROUND = ["the-town/let-there-be-light", "the-town/town-square", "alpha/alpha-parcel"];
async function walkedHeld(db, act, ground = HELD_GROUND) {
  const walk = await (await import("./helpers/walk-store.mjs")).walkStore({ db, houses: { alpha: ["alpha"], beta: ["beta"] },
    marks: PUBLISHED.filter((m) => ground.includes(m.id)) });
  if (walk.skip) { await walk.stop(); assert.fail(`the walk store did not start, so the ground cannot be read: ${walk.skip}`); }
  try { return await act(); } finally { await walk.stop(); }
}

test("#5732 PREVIEW: the maker changes a held thing's words with no place, and is not told they are deleting who holds it or whose it is", { skip }, async () => {
  const { out, store } = await walkedHeld("amendment_loss_5732_walk", () => amendHeld({ slug: "the-cup", preview: true }));
  assert.deepEqual(out.ground_forecast, { standing: "home", stake_needed: 0 }, "the walk read the cup's last place as alpha's own ground");
  assert.equal(out.would, "amend");
  assert.deepEqual(out.at, { x: 114, y: 110 }, "filed with where it last stood");
  assert.deepEqual(out.extent, { w: 1, h: 1 });
  // Under Carry (postmark#5105) the amend keeps the picture it does not send; until train/2026-w53 took main (22 December) this read ["image"], main's whole-replacement law.
  // CONTRACT § An amend keeps what it does not send: "The answer carries `fields_kept`". Kept is said, so an empty fields_dropped cannot hide a lost picture.
  assert.ok(out.fields_kept?.includes("image"), `the picture is named in fields_kept, so it is kept and not silently lost (fields_kept: ${JSON.stringify(out.fields_kept)})`);
  assert.deepEqual(out.fields_dropped, [], "the picture is kept under Carry, and the settlement's two are not named");
  assert.equal(/held_by|owned_by/.test(JSON.stringify(out)), false);
  assert.equal(out.put_forward, true, "it last stood on alpha's own parcel, where nothing needs buying");
  assert.equal(store.acts.length, 0);
});

test("#5732 WRITTEN: the change carries the last place and nothing the settlement writes", { skip }, async () => {
  const { out, store } = await amendHeld({ slug: "the-cup" });
  assert.equal(out.amended, true);
  assert.ok(out.fields_kept?.includes("image"), `the written answer names the picture in fields_kept too (fields_kept: ${JSON.stringify(out.fields_kept)})`);
  assert.deepEqual(out.fields_dropped, [], "under Carry the picture is kept (until train/2026-w53 took main this read [\"image\"])");
  assert.equal(store.acts.length, 1);
  const payload = typeof store.acts[0].payload === "string" ? JSON.parse(store.acts[0].payload) : store.acts[0].payload;
  assert.equal(payload.body, "an old cup, mended");
  assert.deepEqual([payload.at, payload.extent], [{ x: 114, y: 110 }, { w: 1, h: 1 }]);
  for (const k of [HELD_BY, OWNED_BY, PLACED]) assert.equal(k in payload, false, `${k} is the settlement's to write`);
});

test("#5732 a held thing that last stood on common ground with no stamp behind it stays the maker's draft, as a made-up place there does today", { skip }, async () => {
  // Both arms are walked over the same ground: unwalked, each would read UNREAD and stay a draft on any ground at all.
  const [bare, sent] = await walkedHeld("amendment_loss_5732_far_walk", async () => [
    await amendHeld({ slug: "the-far-cup", preview: true }),
    await amendHeld({ slug: "the-far-cup", preview: true, at: { x: 300, y: 250 }, extent: { w: 1, h: 1 } }),
  ]);
  assert.equal(bare.out.ground_forecast?.standing, "market", `the walk read the far cup's last place as the commons (ground_forecast: ${JSON.stringify(bare.out.ground_forecast)})`);
  assert.equal(sent.out.ground_forecast?.standing, "market", `and the same place sent by hand too (ground_forecast: ${JSON.stringify(sent.out.ground_forecast)})`);
  assert.equal(bare.out.put_forward, false);
  assert.equal(sent.out.put_forward, false, "the same verdict as the place sent by hand");
});

test("#5732 CONTROLS: a place the maker sends is taken as before; a thing in nobody's hands keeps its own (POS-1798), and one with no last place on record is still asked for it", { skip }, async () => {
  const sent = await amendHeld({ slug: "the-cup", preview: true, at: { x: 112, y: 108 }, extent: { w: 2, h: 2 } });
  assert.deepEqual([sent.out.at, sent.out.extent], [{ x: 112, y: 108 }, { w: 2, h: 2 }]);
  // until 2026-12-27 the saucer was asked for its place, as any mark was
  assert.deepEqual((await amendHeld({ slug: "the-saucer", preview: true })).out.at, { x: 114, y: 110 });
  await assert.rejects(() => amendHeld({ slug: "the-cup", preview: true }, { rows: [heldRow("alpha/the-cup", null)] }), (e) => e.code === 422 && /need at \{x,y\}/.test(e.defect), "no last place on record");
});

test("#5732 lossOf leaves out the two fields the settlement prints, and only those", () => {
  const before = { kind: "thing", by: "alpha", body: "b", held_by: "beta", owned_by: "beta", portable: false };
  assert.deepEqual(lossOf([before], { kind: "thing", by: "alpha", body: "b" }), ["portable"]);
  // the settlement's own print still writes both: they are the record's, and never in mark-record.mjs § DERIVED
  assert.match(markRecord(before), /held_by: beta/);
  assert.match(markRecord(before), /owned_by: beta/);
});

// ═════════════════════════════════════════════════════════════════════
// POS-1798 — A CHANGE KEEPS THE KIND, PLACE, SIZE AND OUTLINE IT LEAVES OUT
// ═════════════════════════════════════════════════════════════════════
//
// LAW (Darko, 2026-12-23, `POS-1798/keep-what-is-left-out`, "8-11 yes"): "when a maker changes a mark and leaves out its kind, place,
// size or outline, should the town keep what was there? The recommendation was yes. So: keep all four, and go on asking for the words
// every time, with this issue's three cases: a new place moves the outline with the mark; a new size with no outline sent is asked
// about; and an outline can be taken off on purpose."
//
// The lantern has an outline (its box is 2×2 about 118,112). The post is the lantern with none. Both stand on alpha's own parcel.

const POST = row({ geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 } } });
const RING = LANTERN_ROW.geometry.points;
const WORDS = { slug: "the-lantern", amend: true, body: "new words" };
const persisted = (store, i = 0) => (typeof store.acts[i].payload === "string" ? JSON.parse(store.acts[i].payload) : store.acts[i].payload);
const shapeOf = (r) => ({ kind: r.kind, at: r.at, extent: r.extent, points: r.points });
const refusedBy = (p) => p.then((r) => assert.fail(`expected a refusal, got ${JSON.stringify(r.out ?? r).slice(0, 300)}`), (e) => e);

test("POS-1798 WORDS ONLY, a mark with no outline: kind, place and size stay, and the answer names them kept", { skip }, async () => {
  const { out, store } = await amend(WORDS, [POST]);
  assert.equal(out.amended, true);
  assert.deepEqual(shapeOf(persisted(store)), { kind: "sited", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, points: undefined });
  assert.equal(persisted(store).body, "new words");
  assert.deepEqual(out.fields_kept, [...KEPT.filter((k) => k !== "points"), "at", "extent", "kind"].sort());
  assert.match(out.fields_kept_note, /kind/);
  assert.deepEqual(out.fields_dropped, []);
  assert.equal("fields_moved" in out, false, "nothing moved, so nothing is said to have");
  assert.deepEqual([out.at, out.extent, out.kind], [{ x: 118, y: 112 }, { w: 2, h: 2 }, "sited"]);
});

test("POS-1798 WORDS ONLY, a mark with an outline: the outline stays point for point, on the preview and the written answer", { skip }, async () => {
  for (const preview of [true, false]) {
    const { out, store } = await amend({ ...WORDS, ...(preview ? { preview } : {}) });
    assert.deepEqual(out.fields_kept, [...KEPT, "at", "extent", "kind"].sort());
    assert.ok(out.fields_kept.includes("points"));
    assert.deepEqual(out.fields_dropped, []);
    if (preview) assert.equal(store.acts.length, 0);
    else assert.deepEqual(shapeOf(persisted(store)), { kind: "sited", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, points: RING });
  }
});

test("POS-1798 THE WORDS ARE STILL ASKED FOR every time", { skip }, async () => {
  const e = await refusedBy(amend(without(WORDS, "body")));
  assert.equal(e.code, 422);
  assert.match(e.defect, /a mark needs a body/);
});

test("POS-1798 A PARCEL: its place stays, and its size is the town's as ever, never kept or named", { skip }, async () => {
  const { out, store } = await amend({ slug: "alpha-parcel", amend: true, body: "alpha's ground, swept" }, []);
  assert.deepEqual(shapeOf(persisted(store)), { kind: "parcel", at: { x: 110, y: 105 }, extent: { w: 25, h: 25 }, points: undefined });
  assert.deepEqual(out.fields_kept, ["at", "kind"]);
  const moved = await amend({ slug: "alpha-parcel", amend: true, body: "alpha's ground, moved", at: { x: 111, y: 105 } }, []);
  assert.deepEqual(persisted(moved.store).at, { x: 111, y: 105 });
  const sized = await refusedBy(amend({ slug: "alpha-parcel", amend: true, body: "bigger", extent: { w: 30, h: 30 } }, []));
  assert.match(sized.defect, /a parcel carries no extent/);
});

test("POS-1798 A NEW PLACE, NO OUTLINE SENT: the outline moves with the mark, as a set-down's does, and the answer says so", { skip }, async () => {
  const { out, store } = await amend({ ...WORDS, at: { x: 116, y: 110 } });
  const p = persisted(store);
  assert.deepEqual(p.points, RING.map(([x, y]) => [x - 2, y - 2]), "every point by the same step");
  assert.deepEqual([p.at, p.extent], [{ x: 116, y: 110 }, { w: 2, h: 2 }]);
  assert.deepEqual(out.fields_moved, ["points"]);
  assert.match(out.fields_moved_note, /your outline moved with it: its centre from \{118,112\} to \{116,110\}/);
  assert.equal(out.fields_kept.includes("points"), false, "moved is not said to be as it was");
  assert.deepEqual(out.fields_dropped, []);
  assert.ok(out.carries, "the move is judged as a move: the answer forecasts what it carries");
});

test("POS-1798 A NEW SIZE, NO OUTLINE SENT, on a mark that has one: the door says the two disagree and asks for one or the other", { skip }, async () => {
  for (const at of [undefined, { x: 118, y: 112 }, { x: 116, y: 110 }]) {
    const store = withStanding(guardStore(), [LANTERN_ROW]);
    const e = await refusedBy(amend({ ...WORDS, ...(at ? { at } : {}), extent: { w: 6, h: 6 } }, [LANTERN_ROW], {}, store));
    assert.equal(e.code, 422);
    assert.match(e.defect, /size you sent \(6×6\).*outline.*\(2×2\)/);
    assert.match(e.hint, /send points/);
    assert.match(e.hint, /leave extent off/);
    assert.match(e.hint, /clear: \["points"\]/);
    assert.match(e.hint, /Nothing was written/);
    assert.equal(store.acts.length + store.claims.length, 0);
  }
  const plain = await amend({ ...WORDS, extent: { w: 6, h: 6 } }, [POST]);
  assert.deepEqual([persisted(plain.store).at, persisted(plain.store).extent], [{ x: 118, y: 112 }, { w: 6, h: 6 }], "control: a plain box takes its new size where it stands");
});

test("POS-1798 THE SIZE IT ALREADY HAS is not a new size: at and extent sent back as they read keep the outline (until 2026-12-27 it was dropped)", { skip }, async () => {
  const { out, store } = await amend(LANTERN);
  assert.deepEqual(persisted(store).points, RING);
  assert.deepEqual(out.fields_kept, KEPT);
  assert.deepEqual(out.fields_dropped, []);
  const near = await refusedBy(amend({ ...LANTERN, extent: { w: 3, h: 2 } }));
  assert.equal(near.code, 422, "a metre wider is a new size, though the lint's half metre a side would pass it");
});

test("POS-1798 CLEAR THE OUTLINE: it comes off on purpose and is named dropped; the place and size stay, or are the ones sent", { skip }, async () => {
  const off = await amend({ ...WORDS, clear: ["points"] });
  assert.deepEqual(shapeOf(persisted(off.store)), { kind: "sited", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, points: undefined });
  assert.equal("clear" in persisted(off.store), false);
  assert.deepEqual(off.out.fields_dropped, ["points"]);
  assert.ok(["at", "extent", "kind"].every((k) => off.out.fields_kept.includes(k)) && !off.out.fields_kept.includes("points"));
  const resized = await amend({ ...WORDS, clear: ["points"], extent: { w: 6, h: 6 }, at: { x: 117, y: 110 } });
  assert.deepEqual(shapeOf(persisted(resized.store)), { kind: "sited", at: { x: 117, y: 110 }, extent: { w: 6, h: 6 }, points: undefined });
  const both = await refusedBy(amend({ ...WORDS, clear: ["points"], points: RING }));
  assert.match(both.defect, /points is both sent and cleared/);
  for (const k of ["at", "extent", "kind"]) assert.match((await refusedBy(amend({ ...WORDS, clear: [k] }))).defect, new RegExp(`${k} cannot be cleared`), `${k} still cannot`);
});

test("POS-1798 MADE A PARCEL: an outline that does not fill the town's 25×25 is refused, and the refusal names the way past it", { skip }, async () => {
  const e = await refusedBy(amend({ ...WORDS, kind: "parcel" }));
  assert.equal(e.code, 422);
  assert.match(e.hint, /take off the one this mark has with clear: \["points"\]/);
  const { store } = await amend({ ...WORDS, kind: "parcel", clear: ["points"] });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "parcel", at: { x: 118, y: 112 }, extent: { w: 25, h: 25 }, points: undefined });
});

test("POS-1798 A NEW OUTLINE sent alone still says the place and size, which are derived from it and never kept beside it", { skip }, async () => {
  const points = [[110, 100], [120, 100], [120, 106]];
  const { out, store } = await amend({ ...WORDS, points });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "sited", at: { x: 115, y: 103 }, extent: { w: 10, h: 6 }, points });
  assert.match(out.outline, /at\/extent derived from your outline/);
  assert.equal(out.fields_kept.some((k) => ["at", "extent", "points"].includes(k)), false);
});

test("POS-1798 EVERYTHING SENT gives what it gave: none of the four is named kept or moved, and what was sent is what is written", { skip }, async () => {
  const points = [[115, 109], [119, 109], [119, 113]];
  const { out, store } = await amend({ ...LANTERN, at: { x: 117, y: 111 }, extent: { w: 4, h: 4 }, points });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "sited", at: { x: 117, y: 111 }, extent: { w: 4, h: 4 }, points });
  assert.deepEqual(out.fields_kept, KEPT.filter((k) => k !== "points"));
  assert.equal("fields_moved" in out, false);
  assert.equal("outline" in out, false);
});

test("POS-1798 A DRAFT keeps its own place, not the published one: the four come from the one earlier version Carry reads", { skip }, async () => {
  const claims = [draftClaim("the-lantern", { body: "moved in my draft", geometry: { at: { x: 114, y: 100 }, extent: { w: 3, h: 3 } } })];
  const { out, store } = await amend(WORDS, [LANTERN_ROW], { claims });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "sited", at: { x: 114, y: 100 }, extent: { w: 3, h: 3 }, points: undefined }, "never a union: the published outline is not laid on the draft's box");
  assert.deepEqual([out.at, out.extent], [{ x: 114, y: 100 }, { w: 3, h: 3 }]);
});

test("POS-1798 THE OLD SPELLING keeps its class with its kind: a bounty notice changed by its words alone is still a notice", { skip }, async () => {
  const notice = row({ geometry: POST.geometry }, { class: "bounty", ask: "Mend the lantern", reward: 4, status: "done", image: undefined, entry: undefined, into: undefined, legacy_note: undefined, lit: undefined, slot: undefined, value: undefined });
  const { out, store } = await amend({ ...WORDS, body: "still wanted" }, [notice]);
  assert.deepEqual([persisted(store).kind, persisted(store).class ?? null, persisted(store).ask], ["bounty", null, "Mend the lantern"], "written in the form the class tree says, as a sent kind and class are");
  assert.ok(out.fields_kept.includes("kind"));
});

// ── a mark that hangs on another: its parent is its place (Jetto, 2026-12-27, reading POS-1322's "a change to a mark keeps everything it
// does not mention" and POS-1798's place together) ──

const HANGS = { slug: "the-name", amend: true, body: "new words" };
const nameRow = (over = {}, data = {}) => ({ slug: "alpha/the-name", kind: "naming", owner: "alpha", body: "a brass tag", geometry: null, parent_slug: "alpha/alpha-parcel", ...over, data: { date: "2026-08-01", value: "Lamp", ...data } });
const colourRow = (over = {}, data = {}) => ({ ...nameRow({ slug: "alpha/the-colour", kind: "predicate", ...over }), data: { date: "2026-08-01", slot: "colour", value: "red", ...data } });
const hangOf = (r) => ({ kind: r.kind, parent_id: r.parent_id, slot: r.slot, value: r.value, at: r.at });

test("POS-1798 A NAMING OR PREDICATED MARK, words only: the mark it hangs on, its slot and its value stay, and are named kept", { skip }, async () => {
  const name = await amend(HANGS, [nameRow()]);
  assert.deepEqual(hangOf(persisted(name.store)), { kind: "naming", parent_id: "alpha/alpha-parcel", slot: undefined, value: "Lamp", at: undefined });
  assert.deepEqual(name.out.fields_kept, ["kind", "parent_id", "value"]);
  assert.deepEqual(name.out.fields_dropped, []);
  const colour = await amend({ ...HANGS, slug: "the-colour" }, [colourRow()]);
  assert.deepEqual(hangOf(persisted(colour.store)), { kind: "predicated", parent_id: "alpha/alpha-parcel", slot: "colour", value: "red", at: undefined });
  assert.deepEqual(colour.out.fields_kept, ["kind", "parent_id", "slot", "value"]);
  const one = await amend({ ...HANGS, slug: "the-colour", value: "blue" }, [colourRow()]);
  assert.deepEqual([persisted(one.store).slot, persisted(one.store).value, one.out.fields_kept], ["colour", "blue", ["kind", "parent_id", "slot"]], "what is sent changes, alone");
  const rehung = await amend({ ...HANGS, slug: "the-colour", parent_id: "alpha/the-bench" }, [colourRow()]);
  assert.deepEqual([persisted(rehung.store).parent_id, rehung.out.fields_kept], ["alpha/the-bench", ["kind", "slot", "value"]]);
});

test("POS-1798 A HANGING MARK'S DRAFT keeps the draft's own parent, and one filed by the door's word alone keeps that", { skip }, async () => {
  const claims = [draftClaim("the-name", { class: "naming", geometry: null, data: { by: "alpha", kind: "naming", parent_id: "alpha/the-bench", value: "Bench" } })];
  assert.deepEqual(hangOf(persisted((await amend(HANGS, [nameRow()], { claims })).store)), { kind: "naming", parent_id: "alpha/the-bench", slot: undefined, value: "Bench", at: undefined });
  assert.equal(persisted((await amend(HANGS, [nameRow({ parent_slug: null }, { parent_id: "alpha/the-bench" })])).store).parent_id, "alpha/the-bench");
});

test("POS-1798 A KEPT PARENT MEETS EVERY CHECK A SENT ONE DOES: whose ground it is, and whether it may be hung on", { skip }, async () => {
  const at = (id) => [{ ...HANGS, preview: true }, [nameRow({ parent_slug: id })]];
  const send = (id) => [{ ...HANGS, kind: "naming", value: "Lamp", parent_id: id, preview: true }, [nameRow({ parent_slug: id })]];
  const ground = [...HELD_GROUND, "beta/far-hut"];
  const [home, homeSent, away, awaySent] = await walkedHeld("amendment_loss_1798_hang", async () => [
    (await amend(...at("alpha/alpha-parcel"))).out, (await amend(...send("alpha/alpha-parcel"))).out, (await amend(...at("beta/far-hut"))).out, (await amend(...send("beta/far-hut"))).out], ground);
  assert.deepEqual([home.ground_forecast?.standing, home.put_forward], ["home", true], JSON.stringify(home.ground_forecast));
  assert.deepEqual([away.ground_forecast?.standing, away.put_forward], ["market", false], "another house's mark on the commons: a draft without a stamp, kept or sent");
  for (const [k, s] of [[home, homeSent], [away, awaySent]]) for (const f of ["ground_forecast", "put_forward", "parent", "publishing", "dir"]) assert.deepEqual(k[f], s[f], f);
  const kept = await refusedBy(amend(...at("alpha/the-colour"))), sent = await refusedBy(amend(...send("alpha/the-colour")));
  assert.match(sent.defect, /cannot hold a description/, "control: a description may not be hung on");
  assert.deepEqual([kept.code, kept.defect], [sent.code, sent.defect]);
});

test("POS-1798 A PARENT SINCE PUT BACK IN HAND is refused kept as it is sent: nothing can be laid on it there (POS-766)", { skip }, async () => {
  const { MADE_NAMES_SQL, madeRecordOf } = await import("../src/named-making.mjs");
  const bench = madeRecordOf({ by: "alpha", slug: "the-bench", kind: "thing", body: "a bench" });
  const inHand = (rows) => {
    const store = withStanding(guardStore(), rows), ask = store.client.query;
    store.client.query = async (sql, args = []) => (sql === MADE_NAMES_SQL
      ? { rows: args[2].includes("alpha/the-bench") ? [{ id: "900", action: "make", object: "alpha/the-bench", payload: { made: bench, thing: "alpha/the-bench", holder: "alpha" } }] : [] } : ask(sql, args));
    return store;
  };
  const was = process.env.W2_PEN;
  process.env.W2_PEN = "hold"; // the hold lane is on the record, as on prod, so the made names are asked
  try {
    const rows = [nameRow({ parent_slug: "alpha/the-bench" })];
    const sent = await refusedBy(amend({ ...HANGS, kind: "naming", value: "Lamp", parent_id: "alpha/the-bench" }, [], {}, inHand(rows)));
    assert.match(sent.defect, /alpha\/the-bench was made in hand/, "control: sent, it is refused");
    const store = inHand(rows), kept = await refusedBy(amend(HANGS, [], {}, store));
    assert.deepEqual([kept.code, kept.defect], [sent.code, sent.defect]);
    assert.equal(store.acts.length + store.claims.length, 0);
  } finally { if (was === undefined) delete process.env.W2_PEN; else process.env.W2_PEN = was; }
});

test("POS-1798 A PARENT THAT HAS LEFT THE WORLD is said plainly, with the ways on, and nothing is written", { skip }, async () => {
  const store = withStanding(guardStore(), [nameRow({ parent_slug: "beta/long-gone" })]);
  const e = await refusedBy(amend(HANGS, [], {}, store));
  assert.equal(e.code, 422);
  assert.match(e.defect, /the mark alpha\/the-name hangs on, beta\/long-gone, is no longer in the World/);
  assert.match(e.hint, /send parent_id/);
  assert.match(e.hint, /withdraw/);
  assert.match(e.hint, /Nothing was written/);
  assert.equal(store.acts.length + store.claims.length, 0);
  assert.equal((await amend({ ...HANGS, parent_id: "alpha/the-bench" }, [nameRow({ parent_slug: "beta/long-gone" })])).out.amended, true, "and a new parent is the way on");
});

test("POS-1798 A MARK NOW MADE A DESCRIPTION is asked for its parent, slot and value: a placed mark has none to keep", { skip }, async () => {
  assert.match((await refusedBy(amend({ ...WORDS, kind: "naming" }))).defect, /a naming mark needs parent_id/);
  assert.match((await refusedBy(amend({ ...WORDS, kind: "predicated", parent_id: "alpha/alpha-parcel" }, [POST]))).defect, /predicated marks need slot and value/);
  assert.match((await refusedBy(amend({ ...HANGS, slug: "the-colour", clear: ["slot"] }, [colourRow()]))).defect, /predicated marks need slot and value/, "a cleared slot is not put back");
});

test("POS-1798 ONLY WHAT WAS LEFT OUT IS ASKED AGAIN: a change that sends its place is applied to a mark that moved meanwhile, as before", { skip }, async () => {
  const store = withStanding(guardStore(), []);
  const ask = store.client.query;
  let reads = 0;
  store.client.query = async (sql, args = []) => (/FROM marks WHERE slug = \$1 AND status = 'standing'/.test(sql)
    ? { rows: [(reads += 1) === 1 ? POST : row({ geometry: { at: { x: 105, y: 95 }, extent: { w: 2, h: 2 } } })] } : ask(sql, args));
  const { out } = await amend({ ...WORDS, at: { x: 112, y: 100 } }, [], {}, store);
  assert.ok(reads >= 2);
  assert.deepEqual(out.at, { x: 112, y: 100 });
});

test("POS-1798 THE GROUND JUDGES A KEPT PLACE exactly as it judges the same place sent, at home and on the commons", { skip }, async () => {
  const far = (points) => row({ geometry: { slug: "alpha/the-lantern", at: { x: 300, y: 250 }, extent: { w: 2, h: 2 }, ...(points ? { points } : {}) } });
  const farRing = RING.map(([x, y]) => [x + 182, y + 138]);
  const out = await walkedHeld("amendment_loss_1798_walk", async () => ({
    home: (await amend({ ...WORDS, preview: true })).out,
    homeSent: (await amend({ ...LANTERN, body: "new words", points: RING, preview: true })).out,
    market: (await amend({ ...WORDS, preview: true }, [far(farRing)])).out,
    marketSent: (await amend({ ...LANTERN, body: "new words", at: { x: 300, y: 250 }, points: farRing, preview: true }, [far(farRing)])).out,
    marketZero: (await amend({ ...WORDS, stamps: 0, preview: true }, [far()])).out,
  }));
  assert.deepEqual([out.home.ground_forecast, out.home.put_forward], [{ standing: "home", stake_needed: 0 }, true]);
  assert.deepEqual([out.market.ground_forecast?.standing, out.market.put_forward], ["market", false], "kept on the commons with no stamp behind it, it stays a draft");
  for (const [kept, sent] of [[out.home, out.homeSent], [out.market, out.marketSent]])
    for (const k of ["ground_forecast", "put_forward", "parent", "overlaps", "contains", "at", "extent", "publishing", "carries"]) assert.deepEqual(kept[k], sent[k], k);
  assert.equal(out.marketZero.put_forward, false, "✦0 on the commons is refused the stake, whoever named the place");
});

test("POS-1798 THE OUTLINE CAP judges a kept outline as it judges a sent one", { skip }, async () => {
  const n = 300;
  const ring = Array.from({ length: n }, (_, i) => [118 + Math.cos((2 * Math.PI * i) / n), 112 + Math.sin((2 * Math.PI * i) / n)]);
  const big = row({ geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, points: ring } });
  const sent = await refusedBy(amend({ ...LANTERN, points: ring }, [big]));
  const kept = await refusedBy(amend(WORDS, [big]));
  assert.match(sent.defect, /an outline holds at most 256 points; this one has 300/, "control: the cap is law in this fixture");
  assert.deepEqual([kept.code, kept.defect], [sent.code, sent.defect]);
  const off = await amend({ ...WORDS, clear: ["points"] }, [big]);
  assert.equal(off.out.amended, true, "and clear is the way past it");
});

test("POS-1798 IF_VERSION is about the maker's words, as before: a kept place takes the version read, and a stale one still refuses first", { skip }, async () => {
  const { versionOf } = await import("../src/amend-carry.mjs");
  const now = versionOf({ ...LANTERN_ROW.data, kind: "sited", by: "alpha", body: LANTERN_ROW.body });
  assert.equal((await amend({ ...WORDS, if_version: now })).out.amended, true);
  const stale = await refusedBy(amend({ ...WORDS, if_version: "v1-0000000000000000" }));
  assert.deepEqual([stale.code, stale.current_version], [409, now]);
});

test("POS-1798 MOVED WHILE IT WAS BEING JUDGED: a kept place that is no longer the mark's is refused, and never puts the mark back", { skip }, async () => {
  const store = withStanding(guardStore(), []);
  const ask = store.client.query;
  let reads = 0;
  store.client.query = async (sql, args = []) => {
    if (/FROM marks WHERE slug = \$1 AND status = 'standing'/.test(sql)) return { rows: [(reads += 1) === 1 ? POST : row({ geometry: { at: { x: 105, y: 95 }, extent: { w: 2, h: 2 } } })] };
    return ask(sql, args);
  };
  const e = await refusedBy(amend(WORDS, [], {}, store));
  assert.ok(reads >= 2, "the mark was read again where the change is composed");
  assert.equal(e.code, 409);
  assert.match(e.defect, /changed while/);
  assert.equal(store.acts.length, 0);
});

test("POS-1798 UNREAD AND ABSENT are said as themselves: 503 where the mark could not be read, 404 where there is none", { skip }, async () => {
  const unread = await refusedBy(amend(WORDS, [LANTERN_ROW], { unreadable: true }));
  assert.equal(unread.code, 503);
  assert.match(unread.hint, /nothing was written/);
  const absent = await refusedBy(amend({ ...WORDS, slug: "never-left" }));
  assert.equal(absent.code, 404);
  assert.match(absent.defect, /no mark "alpha\/never-left" to amend/);
  const fresh = await refusedBy(amend({ slug: "brand-new", body: "a new mark" }));
  assert.equal(fresh.code, 422, "a first leave still says its kind and place");
  assert.match(fresh.defect, /kind must be sited/);
});

// ── a thing that changes hands: held, set down, and waiting ──────────────────

/** The hold record's own reads: `last` is the saucer's newest hold act, `drops` the set-downs with the place each witnessed. */
const withHoldActs = (store, acts, { from = "400", through = "600" } = {}) => {
  const ask = store.client.query.bind(store.client);
  const rows = acts.map((a) => ({ crossing: 260, witnesses: null, class: "holding", effect: null, household: null, at_anchor: null, at_dx: null, at_dy: null, ...a, at: new Date(a.at),
    payload: { thing: a.object, holder: a.action === "drop" ? null : a.actor, previous_holder: null, made_by: "alpha", policy: a.action === "drop" ? "detach" : "cascade" } }));
  store.client.query = async (sql, args = []) => {
    const flat = sql.replace(/\s+/g, " ");
    if (/GREATEST\(\(SELECT max\(id\) FROM acts/.test(sql)) return { rows: [{ top: rows.at(-1).id }] };
    if (/class = 'stance'/.test(sql)) return { rows: [] };
    if (/FROM acts WHERE (action = ANY\(\$1\)|class = \$1)/.test(flat)) return { rows: ofOne(rows, args) };
    if (/hold_through/.test(sql)) return { rows: [{ from, through }] };
    return ask(sql, args);
  };
  return store;
};
const SET_DOWN = { id: "700", at: "2026-10-23T00:00:00Z", actor: "beta", action: "drop", object: "alpha/the-saucer", at_dx: 105, at_dy: 100 };
const SAUCER_RING = { ...SAUCER, geometry: { ...SAUCER.geometry, points: [[113.5, 109.5], [114.5, 109.5], [114.5, 110.5]] } };
const amendSaucer = (payload, { acts = [SET_DOWN], rows = [SAUCER_RING], claims = [], cut } = {}) =>
  amend({ slug: "the-saucer", amend: true, body: "a saucer, chipped", ...payload }, rows, {}, withHoldActs(withStanding(guardStore({ claims }), rows), acts, cut));

test("POS-1798 A HELD THING: its kind may be left out too, and its last place is not called kept", { skip }, async () => {
  const { out, store } = await amendHeld({ slug: "the-cup", kind: undefined });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "thing", at: { x: 114, y: 110 }, extent: { w: 1, h: 1 }, points: undefined });
  assert.deepEqual(out.fields_kept, ["image", "kind"], "it stands nowhere, so no place is said to have stayed");
  assert.equal(/held_by|owned_by/.test(JSON.stringify(out)), false);
});

test("POS-1798 A HELD THING WITH AN OUTLINE: a place sent moves the outline with it, a size sent alone is asked about, and clear takes it off by name", { skip }, async () => {
  const ring = [[113.5, 109.5], [114.5, 109.5], [114.5, 110.5]];
  const rows = [heldRow("alpha/the-cup", { x: 114, y: 110 }, { _placed: { at: { x: 114, y: 110 }, extent: { w: 1, h: 1 }, points: ring } })];
  const moved = await amendHeld({ slug: "the-cup", at: { x: 112, y: 108 } }, { rows });
  assert.deepEqual(persisted(moved.store).points, ring.map(([x, y]) => [x - 2, y - 2]));
  assert.deepEqual(moved.out.fields_moved, ["points"]);
  assert.equal((await refusedBy(amendHeld({ slug: "the-cup", extent: { w: 4, h: 4 } }, { rows }))).code, 422);
  const off = await amendHeld({ slug: "the-cup", clear: ["points"] }, { rows });
  assert.equal(persisted(off.store).points, undefined);
  assert.deepEqual(off.out.fields_dropped, ["points"], "the outline is on the town's note of where it last stood, and its loss is still named");
});

/** What a change filed about its place: the copy, and which act (or private draft) gave it. */
const filedPlace = ({ store }) => { const p = persisted(store); return [p.at, p._place_from]; };
const HOME = { x: 114, y: 110 }, DOWN = { x: 105, y: 100 }, MINE = { x: 100, y: 96 };

test("POS-1798 SET DOWN AND NOT YET PRINTED: new words file a copy of the maker's place and say which act gave it, and the answer says where the thing is", { skip }, async () => {
  const placedBy = [{ ...SAUCER_RING, data: { ...SAUCER_RING.data, _act_id: "650" } }];
  const run = await amendSaucer({}, { rows: placedBy });
  assert.deepEqual(filedPlace(run), [HOME, { act: "650" }], "never the set-down's place, and never as a place the maker gave now");
  assert.deepEqual(persisted(run.store).points, SAUCER_RING.geometry.points, "its outline as it was");
  assert.deepEqual(run.out.at, DOWN, "for anyone looking it is where it was set down");
  assert.deepEqual(filedPlace(await amendSaucer({}, {})), [HOME, { act: null }], "no act on record gave it: any set-down is later");
  // a place that IS sent is the maker's word, now, and carries no such note
  const sent = await amendSaucer({ at: MINE }, { rows: placedBy });
  assert.deepEqual([filedPlace(sent), sent.out.at], [[MINE, undefined], MINE]);
  // so is an outline sent by itself, which says where the thing is; clearing one says nothing about it
  const drawn = await amendSaucer({ points: [[99, 95], [101, 95], [101, 97]] }, { rows: placedBy });
  assert.deepEqual([filedPlace(drawn), drawn.out.at], [[MINE, undefined], MINE], "an outline sent is a place sent");
  assert.deepEqual(filedPlace(await amendSaucer({ clear: ["points"] }, { rows: placedBy })), [HOME, { act: "650" }]);
});

test("POS-1798 THE MAKER'S OWN PRIVATE DRAFT of a published thing keeps the draft's place, whoever set the thing down since", { skip }, async () => {
  for (const date of ["2026-10-22T00:00:00Z", "2026-10-24T00:00:00Z"]) { // before the set-down, and after it
    const claims = [draftClaim("the-saucer", { class: "thing", geometry: { at: MINE, extent: { w: 1, h: 1 } }, data: { by: "alpha", kind: "thing", date }, submitted_at: new Date("2026-10-01T00:00:00Z") })];
    const run = await amendSaucer({}, { claims });
    assert.deepEqual([filedPlace(run), run.out.at], [[MINE, { draft: date }], MINE], date);
  }
});

test("POS-1798 A CLAIM PUT FORWARD: the copy names the act that put it there, and an earlier copy's act is passed on, never replaced by the words' own", { skip }, async () => {
  const pending = (data) => [draftClaim("the-saucer", { status: "pending", class: "thing", geometry: { at: MINE, extent: { w: 1, h: 1 } }, data: { by: "alpha", kind: "thing", date: "2026-10-23T00:00:00.000Z", ...data } })];
  const before = await amendSaucer({}, { claims: pending({ _act_id: "699" }) });
  assert.deepEqual([filedPlace(before), before.out.at], [[MINE, { act: "699" }], DOWN], "put forward before the set-down (act 700)");
  const later = await amendSaucer({}, { claims: pending({ _act_id: "701" }) });
  assert.deepEqual([filedPlace(later), later.out.at], [[MINE, { act: "701" }], MINE], "and after it");
  const again = await amendSaucer({}, { claims: pending({ _act_id: "705", _place_from: { act: "650" } }) });
  assert.deepEqual([filedPlace(again), again.out.at], [[MINE, { act: "650" }], DOWN], "new words over new words: still the act that gave the place");
  const staked = await amendSaucer({}, { claims: pending({ _act_id: "705", _place_from: { draft: "2026-10-22T00:00:00Z" } }) });
  assert.deepEqual(filedPlace(staked), [MINE, { act: "705", draft: "2026-10-22T00:00:00Z" }], "a draft a stake put forward: by that act, and chosen when the draft was written");
});

test("POS-1798 SET DOWN AND PRINTED: the standing row has it", { skip }, async () => {
  const printed = { ...SAUCER, geometry: { at: DOWN, extent: { w: 1, h: 1 } } };
  const run = await amendSaucer({}, { rows: [printed], cut: { from: "400", through: "800" }, acts: [{ ...SET_DOWN, id: "701" }] });
  assert.deepEqual([persisted(run.store).at, run.out.at], [DOWN, DOWN]);
});

test("POS-1798 A SET-DOWN FROM BEFORE THE FIRST PRINTOUT leaves the maker's place where canon has it", { skip }, async () => {
  const { store } = await amendSaucer({}, { acts: [{ ...SET_DOWN, id: "702" }], cut: { from: "900", through: "950" } });
  assert.deepEqual(persisted(store).at, { x: 114, y: 110 });
});

test("POS-1798 A HOLD RECORD THAT CANNOT BE READ, or a set-down whose place cannot be worked out, stops no new words: the copy says which act gave it, so nothing is guessed", { skip }, async () => {
  const words = { slug: "the-saucer", amend: true, body: "a saucer, chipped" };
  const unread = await amend(words, [SAUCER_RING], {}, withHands(withStanding(guardStore(), [SAUCER_RING]), { unread: true }));
  const nowhere = await amendSaucer({}, { acts: [{ ...SET_DOWN, id: "707", at_anchor: "alpha/nowhere-now" }] });
  for (const run of [unread, nowhere]) assert.deepEqual([run.out.amended, ...filedPlace(run)], [true, HOME, { act: null }]);
});

// ── the review of #1710 (d6042228): new words never undo the maker's own waiting size, and never guess a place ──
//
// The waiting saucer is 3×3 with a new picture; the published one is 1×1.
const BIGGER = { at: { x: 100, y: 96 }, extent: { w: 3, h: 3 }, points: [[98.5, 94.5], [101.5, 94.5], [101.5, 97.5]] };
const madeBigger = () => [draftClaim("the-saucer", { class: "thing", body: "a saucer, made bigger", geometry: BIGGER, data: { by: "alpha", kind: "thing", image: "https://media.example/new.png", date: "2026-10-22T00:00:00.000Z" } })];

test("POS-1798 THE MAKER'S WAITING SIZE AND OUTLINE STAY after somebody sets the thing down, printed or not", { skip }, async () => {
  const waiting = () => [{ ...madeBigger()[0], status: "pending", data: { ...madeBigger()[0].data, _act_id: "690" } }];
  const { out, store } = await amendSaucer({}, { claims: waiting(), acts: [{ ...SET_DOWN, id: "703" }] });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "thing", ...BIGGER });
  assert.equal(persisted(store).image, "https://media.example/new.png", "one version: the picture and the size from the same one");
  assert.deepEqual([out.at, out.extent], [DOWN, { w: 3, h: 3 }], "where it is, at the size its maker is giving it");
  const printed = { ...SAUCER, geometry: { at: DOWN, extent: { w: 1, h: 1 } } };
  const after = await amendSaucer({}, { rows: [printed], cut: { from: "400", through: "800" }, acts: [{ ...SET_DOWN, id: "704" }], claims: waiting() });
  assert.deepEqual(shapeOf(persisted(after.store)), { kind: "thing", ...BIGGER });
});

test("POS-1798 THE SAME FOR A HELD THING (#5732): its maker's waiting size and outline stay while it is in somebody's hands", { skip }, async () => {
  const taken = { id: "705", at: "2026-10-23T00:00:00Z", actor: "beta", action: "take", object: "alpha/the-saucer" };
  const { store } = await amendSaucer({}, { claims: madeBigger(), acts: [taken] });
  assert.deepEqual(shapeOf(persisted(store)), { kind: "thing", ...BIGGER });
});

test("POS-1798 THE SMALL ONES: a tiny outline's size is not rounded away, and a cap refusal on a change names clear", { skip }, async () => {
  const tiny = (e) => row({ geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: e, h: e }, points: [[118 - e / 2, 112 - e / 2], [118 + e / 2, 112 - e / 2], [118 + e / 2, 112 + e / 2]] } });
  for (const [has, sent] of [[0.1, 0.2], [0.1, 0.05], [0.3, 0.4], [1, 1.1]])
    assert.equal((await refusedBy(amend({ ...WORDS, extent: { w: sent, h: sent } }, [tiny(has)]))).code, 422, `${sent} is a new size for an outline of ${has}`);
  const ring = Array.from({ length: 300 }, (_, i) => [118 + Math.cos((2 * Math.PI * i) / 300), 112 + Math.sin((2 * Math.PI * i) / 300)]);
  const big = row({ geometry: { slug: "alpha/the-lantern", at: { x: 118, y: 112 }, extent: { w: 2, h: 2 }, points: ring } });
  assert.match((await refusedBy(amend(LANTERN, [big]))).hint, /clear: \["points"\]/);
});

test("POS-1798 THE CARD AND THE SCHEMA ask an amend for its slug and words alone, and a first leave for the rest at the door", { skip }, async () => {
  const [{ WORLD_TOOLS }, { validateArgs }] = await Promise.all([import("../src/world.mjs"), import("../src/validate-args.mjs")]);
  const tool = WORLD_TOOLS.find((t) => t.name === "world_leave_mark");
  assert.equal(validateArgs(tool, { ...WORDS }), null, "the tool's own check lets a words-only amend reach the door");
  const { amend: a, clear } = tool.inputSchema.properties;
  assert.match(a.description, /its kind, place, size and outline/);
  assert.match(a.description, /outline moves with it/);
  assert.doesNotMatch(a.description, /an outline left out is dropped|asks for every time: kind/);
  assert.match(clear.description, /\["points"\]/);
  assert.doesNotMatch(clear.description, /sent again or dropped/);
});
