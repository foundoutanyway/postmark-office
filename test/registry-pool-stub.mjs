// registry-pool-stub.mjs — the store, in memory, for suites that used to seed a file.
//
// NOT A TEST FILE. The suite glob is `test/*.test.mjs`, so this is a helper and
// not a roster entry.
//
// ── WHY EVERY DRAIN SUITE SUDDENLY NEEDS ONE (POS-158) ──────────────────────
//
// The household registry is store-of-record (019_households.sql, POS-187), and
// POS-158 moved the last office readers and the last office writers onto it.
// `planTownDrain` reads `loadRegistry()`; `writeTownDrain` writes rows through
// `src/ceremony.mjs` and renders the files through `tools/registry-drain.mjs`.
//
// These suites were all written against the OLD shape: seed
// `tools/households.json` in a temp clone, run a crossing, read the file back.
// That intent is still exactly right — a crossing reads the town's registry and
// leaves it holding one more resident — so rather than rewrite twenty tests,
// this seeds THE STORE from the same fixture the test already wrote, and the
// file it wrote is then what the drain renders back.
//
// THE POOL IS STUBBED, NOT MOCKED AROUND. `world2-acts.mjs` exports
// `__setPoolForTest` for exactly this (it is how `registry-drain.test.mjs` has
// worked since POS-187), and this stub answers the REAL queries with rows
// shaped the way `node-postgres` shapes them: `gh_id` a STRING for a bigint,
// `ord` a number, and `accounts` parsed jsonb WITH ITS KEYS SORTED THE WAY
// JSONB SORTS THEM — see the reads below and `test/jsonb-key-order.mjs`. So the
// path under test stays the real `loadRegistryRows` -> `registryFromRows` ->
// the ceremony -> the drain, over the values the real column hands back.
//
// IT APPLIES THE WRITES. A stub that answered reads and swallowed upserts would
// let "the crossing settled them" pass while nothing was settled. The rows go
// into the same arrays the reads come out of, which is what makes a suite's
// "read it back" assertion mean something.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { __setPoolForTest } from "../src/world2-acts.mjs";
import { rowsFromRegistry } from "../src/registry-rows.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { GANGWAY_PATH, gangwayOfFile } from "../src/gangway.mjs";
import { asJsonbReturns } from "./jsonb-key-order.mjs";

/** The env that says "this office IS pointed at the record". */
export const RECORD_ON = Object.freeze({ WORLD2_PG: "1", WORLD2_PG_URL: "postgres://stub/none" });

const readJson = (clone, rel) => {
  try { return JSON.parse(readFileSync(join(clone, rel), "utf8")); } catch { return null; }
};

/**
 * Seed the store from whatever two registers a clone already holds.
 *
 * A clone with no registry seeds an EMPTY store rather than no store — which is
 * the truthful translation of the old `?? { households: {} }`: the office can
 * look, and there is nothing there. "Cannot look" is a different fact and it is
 * reached by not calling this at all.
 */
export function poolFromClone(clone) {
  const households = readJson(clone, REGISTRY_PATH) ?? { schema_version: 1, households: {} };
  const pins = readJson(clone, PINS_PATH) ?? {};

  let seed;
  try {
    seed = rowsFromRegistry(households, pins);
  } catch {
    // A fixture carrying a key the columns do not cover. `rowsFromRegistry`
    // throws on purpose there (it would otherwise render a file that drops
    // somebody's field), and a helper must not paper over it — but a suite
    // proving something else entirely should not fail on it either, so it
    // starts empty and the suite's own assertions say whether that mattered.
    seed = { meta: { schema_version: 1 }, households: [], pins: [] };
  }
  // THE GANGWAY, AS THE STORE ADOPTS IT (POS-353). The office reads the
  // gangway from `gangway_acts`; a fixture clone that carries a
  // HARBOR/GANGWAY.md stands for a store that adopted it (tools/gangway-drain
  // .mjs § THE STORE READS GIT), so its state seeds the one row.
  let gangway = null;
  try {
    const g = gangwayOfFile(readFileSync(join(clone, GANGWAY_PATH), "utf8"));
    gangway = { id: 1, state: g.state, since: g.since ?? "2026-08-21", reason: null, by_who: "git", actor_gh_id: null, source: "git" };
  } catch { /* no file: a town that never raised it */ }
  return makePool({ ...seed, gangway });
}

/** The in-memory pool itself, over a `rowsFromRegistry`-shaped seed. */
export function makePool(seed) {
  const state = {
    households: seed.households.map((r) => ({ ...r })),
    pins: seed.pins.map((r) => ({ ...r })),
    meta: { ...seed.meta },
    writes: { households: 0, pins: 0 },
    // THE WORLD'S HALF, for the ceremony's adoption (POS-212). A suite that
    // seeds only the registry holds no marks, and "no marks" is then the TRUE
    // answer to the adoption's read rather than a kindness — the store it
    // stands in for would say the same. `test/solo-adoption.test.mjs` seeds
    // marks and an open window and reads back what the one statement wrote.
    marks: (seed.marks ?? []).map((m) => ({ ...m })),
    claims: (seed.claims ?? []).map((c) => ({ ...c })),
    acts: (seed.acts ?? []).map((a) => ({ ...a })),
    windows: (seed.windows ?? []).map((w) => ({ ...w })),
    gangway: seed.gangway ? [{ ...seed.gangway }] : [],
    // WHO CAME ASHORE (071, POS-444): the rows the roads write after an
    // address lands. Empty by default, which is the store before its backfill.
    ashore: (seed.ashore ?? []).map((a) => ({ ...a })),
  };
  return {
    state,
    // one connection of this pool, for a write that holds a transaction (the ceremony's adoption, POS-1941): the locks and the
    // transaction's own words answer nothing, and every other statement is this pool's
    async connect() {
      const ask = (text, params) => (/^\s*(BEGIN|COMMIT|ROLLBACK)\b|pg_advisory_xact_lock|'application_name'/.test(text) ? { rows: [], rowCount: 0 } : this.query(text, params));
      return { query: async (text, params) => ask(text, params), on() {}, removeListener() {}, release() {} };
    },
    async query(text, params = []) {
      // ASHORE (src/ashore.mjs), before the pins read below: its read names
      // household_pins in a subquery, and the pins branch would answer it with
      // every pin.
      if (/^\s*INSERT INTO ashore\b/.test(text)) {
        const [handle, at, sha, road] = params;
        if (state.ashore.some((a) => a.handle === handle)) return { rows: [], rowCount: 0 };
        state.ashore.push({ handle, at, sha, road });
        return { rows: [{ handle }], rowCount: 1 };
      }
      if (/FROM ashore a/.test(text)) {
        const asked = new Set(params[0] ?? []);
        const retired = new Set(state.pins.filter((p) => p.retired != null || p.renamed_to != null).map((p) => p.handle));
        return { rows: state.ashore.filter((a) => asked.has(a.handle) && !retired.has(a.handle)).map((a) => ({ handle: a.handle })) };
      }
      // THE MINT'S OWN INSERT, which lets the DATABASE choose the place
      // (`src/registry-store.mjs` § A NEW HOUSE TAKES ITS PLACE FROM THE
      // DATABASE). The stub computes it the same way the statement does, and
      // enforces the UNIQUE index, so a test that races two mints meets the
      // real constraint rather than a kindness.
      if (/^\s*INSERT INTO households \(ord,/.test(text)) {
        state.writes.households++;
        const ord = state.households.reduce((hi, r) => Math.max(hi, Number(r.ord) + 1), 0);
        if (state.households.some((r) => Number(r.ord) === ord))
          throw new Error(`duplicate key value violates unique constraint "households_ord_key"`);
        const row = {
          slug: params[0], ord, name: params[1], human: params[2],
          accounts: JSON.parse(params[3]), residents: params[4] ?? [], since: params[5],
          member_of: params[6], declared_by: params[7], formerly: params[8] ?? [],
          provisional: params[9] === true, home_images: {}, likeness: null, invited_by: null, likeness_state: null, hearth: null,
        };
        if (state.households.some((r) => r.slug === row.slug))
          throw new Error(`duplicate key value violates unique constraint "households_pkey"`);
        state.households.push(row);
        return { rows: [{ ord }] };
      }
      if (/^\s*INSERT INTO households/.test(text)) {
        state.writes.households++;
        const row = {
          slug: params[0], ord: Number(params[1]), name: params[2], human: params[3],
          accounts: JSON.parse(params[4]), residents: params[5] ?? [], since: params[6],
          member_of: params[7], declared_by: params[8], formerly: params[9] ?? [],
          provisional: params[10] === true,
        };
        const at = state.households.findIndex((r) => r.slug === row.slug);
        // `home_images` (050) rides only the SEED's insert (twelve columns). The
        // upsert names eleven and its ON CONFLICT never sets the column, so an
        // existing row keeps its pictures, exactly as the statement does.
        row.home_images = params.length > 11 ? JSON.parse(params[11]) : (at >= 0 ? state.households[at].home_images ?? {} : {});
        // `likeness` (081) rides only the seed's insert too, as its thirteenth column.
        row.likeness = params.length > 12 ? (params[12] == null ? null : JSON.parse(params[12])) : (at >= 0 ? state.households[at].likeness ?? null : null);
        // `invited_by` (085) rides only the seed's insert too, as its fourteenth column.
        row.invited_by = params.length > 13 ? (params[13] == null ? null : JSON.parse(params[13])) : (at >= 0 ? state.households[at].invited_by ?? null : null);
        // `likeness_state` (092) rides only the seed's insert too, as its fifteenth column.
        row.likeness_state = params.length > 14 ? (params[14] == null ? null : JSON.parse(params[14])) : (at >= 0 ? state.households[at].likeness_state ?? null : null);
        // `hearth` (093) rides only the seed's insert too, as its sixteenth column (after 092's, as SEED_COLUMNS orders them).
        row.hearth = params.length > 15 ? (params[15] ?? null) : (at >= 0 ? state.households[at].hearth ?? null : null);
        if (at >= 0) state.households[at] = row; else state.households.push(row);
        return { rows: [] };
      }
      if (/^\s*INSERT INTO household_pins/.test(text)) {
        state.writes.pins++;
        const row = {
          handle: params[0], login: params[1], gh_id: params[2], pinned: params[3],
          renamed: params[4], note: params[5], retired: params[6], renamed_to: params[7],
        };
        const at = state.pins.findIndex((r) => r.handle === row.handle);
        if (at >= 0) state.pins[at] = row; else state.pins.push(row);
        return { rows: [] };
      }
      // THE CHOOSE-ONCE UPDATE (POS-159). A rename is an UPDATE because no pen
      // in this store holds DELETE and `slug` is the primary key. The stub
      // answers it the way the statement does: zero rows when nothing held the
      // old key, and the row's own `ord` — untouched — when one did.
      // THE HOUSE'S PICTURE (POS-219, 050): one key of the map, on the row that
      // holds the handle as a resident — or on no row at all.
      if (/^\s*UPDATE households\s+SET home_images = home_images \|\|/.test(text)) {
        state.writes.households++;
        const [handle, url] = params;
        const row = state.households.find((r) => (r.residents ?? []).includes(handle));
        if (!row) return { rows: [] };
        row.home_images = { ...(row.home_images ?? {}), [handle]: url };
        return { rows: [{ slug: row.slug }] };
      }
      // THE LIKENESS ANSWER (WLD-83, 081): the whole answer, on the row whose
      // slug is named AND whose accounts hold the answering id — or on none.
      if (/^\s*UPDATE households\s+SET likeness = /.test(text)) {
        state.writes.households++;
        const [slug, likeness, ghId] = params;
        const row = state.households.find((r) => r.slug === slug && (r.accounts ?? []).some((a) => Number(a.id) === Number(ghId)));
        if (!row) return { rows: [] };
        row.likeness = JSON.parse(likeness);
        return { rows: [{ slug: row.slug }] };
      }
      // THE LIKENESS REQUEST (POS-726, 092): one compare-and-swap UPDATE: the named slug, a bound account, the state the writer computed from
      // (IS NOT DISTINCT FROM, so null matches null), a yes in the row, every depicted handle on the row's roster, and a new state whose
      // `official` and `history` equal the row's own — or no row at all.
      if (/^\s*UPDATE households\s+SET likeness_state = /.test(text)) {
        state.writes.households++;
        const [slug, to, ghId, from, depicts] = params;
        // jsonb equality ignores key order, so this does too.
        const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
        const same = (a, b) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));
        const next = JSON.parse(to);
        const row = state.households.find((r) => r.slug === slug && (r.accounts ?? []).some((a) => Number(a.id) === Number(ghId))
          && same(r.likeness_state, from == null ? null : JSON.parse(from)) && r.likeness?.answer === "yes"
          && (depicts ?? []).every((h) => (r.residents ?? []).includes(h))
          && same(next?.official, r.likeness_state?.official) && same(next?.history, r.likeness_state?.history));
        if (!row) return { rows: [] };
        row.likeness_state = next;
        return { rows: [{ slug: row.slug }] };
      }
      // THE HOUSEHOLD'S HEARTH (POS-962, 093): the id, on the row whose slug is named AND whose accounts hold the signed-in id — or on none.
      if (/^\s*UPDATE households\s+SET hearth = /.test(text)) {
        state.writes.households++;
        const [slug, hearth, ghId] = params;
        const row = state.households.find((r) => r.slug === slug && (r.accounts ?? []).some((a) => Number(a.id) === Number(ghId)));
        if (!row) return { rows: [] };
        row.hearth = hearth ?? null;
        return { rows: [{ slug: row.slug }] };
      }
      // THE INVITATION CREDIT (POS-576, 085): written on the named row only while
      // it holds none — or on no row at all.
      if (/^\s*UPDATE households\s+SET invited_by = /.test(text)) {
        state.writes.households++;
        const [slug, invitedBy] = params;
        const row = state.households.find((r) => r.slug === slug && r.invited_by == null);
        if (!row) return { rows: [] };
        row.invited_by = JSON.parse(invitedBy);
        return { rows: [{ slug: row.slug }] };
      }
      // THE NAME ALONE (CORE-300, registry-store.mjs § amendHouseholdName): one column on the named row — or no row at all. Answered
      // before the rename below, which would otherwise read its two parameters as a new key and a formerly list.
      if (/^\s*UPDATE households\s+SET name = \$1\s+WHERE slug = \$2/.test(text)) {
        state.writes.households++;
        const [name, slug] = params;
        const row = state.households.find((r) => r.slug === slug);
        if (!row) return { rows: [] };
        row.name = name;
        return { rows: [{ slug: row.slug, ord: row.ord }] };
      }
      if (/^\s*UPDATE households/.test(text)) {
        state.writes.households++;
        const [to, formerly, provisional, name, from] = params;
        const at = state.households.findIndex((r) => r.slug === from);
        if (at < 0) return { rows: [] };
        if (to !== from && state.households.some((r) => r.slug === to))
          throw new Error(`duplicate key value violates unique constraint "households_pkey"`);
        state.households[at] = {
          ...state.households[at], slug: to, formerly: formerly ?? [],
          provisional: provisional === true, name: name ?? null,
        };
        return { rows: [{ slug: to, ord: state.households[at].ord }] };
      }
      // ── THE READS, AND THE JSONB REORDER THEY CARRY ───────────────────────
      //
      // `accounts` is a `jsonb` column, and a stub that handed the JS object
      // back whole would be a store that behaves BETTER than Postgres. It did,
      // until 2026-09-22: every registry suite was green while the dev sandbox
      // printed `tools/households.json differs at line 9 — store renders
      // "id": 306985727, / the clone has "login": "vertas-marginalia",`, because
      // jsonb sorts an object's keys by (length, bytes) on the way in and these
      // reads never sorted anything. `asJsonbReturns` is that rule, named once
      // in `test/jsonb-key-order.mjs`, and every registry suite now reads what
      // the box reads.
      if (/FROM households/.test(text))
        return { rows: [...state.households].sort((a, b) => a.ord - b.ord).map((r) => ({ ...r, ord: Number(r.ord), accounts: asJsonbReturns(r.accounts), home_images: asJsonbReturns(r.home_images ?? {}), likeness: r.likeness == null ? null : asJsonbReturns(r.likeness), invited_by: r.invited_by == null ? null : asJsonbReturns(r.invited_by), likeness_state: r.likeness_state == null ? null : asJsonbReturns(r.likeness_state), hearth: r.hearth ?? null })) };
      if (/FROM household_pins/.test(text))
        return { rows: [...state.pins].sort((a, b) => (a.handle < b.handle ? -1 : 1)).map((r) => ({ ...r, gh_id: String(r.gh_id) })) };
      if (/FROM registry_meta/.test(text))
        return { rows: Object.entries(state.meta).map(([key, value]) => ({ key, value: asJsonbReturns(value) })) };
      // The standing gate (POS-347) asks the record before every act: this
      // record has suspended nobody.
      if (/FROM standing_acts/.test(text)) return { rows: [] };
      // The gangway (POS-353): its newest row, or none.
      if (/FROM gangway_acts/.test(text)) return { rows: state.gangway.slice(-1).map((r) => ({ ...r })) };
      // ── THE ADOPTION'S STATEMENTS (src/solo-adoption.mjs), answered as they read ──
      if (/FROM marks\s+WHERE status = 'standing' AND household LIKE 'solo:%'/.test(text))
        return { rows: state.marks.filter((m) => m.status === "standing" && String(m.household).startsWith("solo:")).map((m) => ({ ...m })) };
      if (/FROM marks\s+WHERE status = 'standing' AND kind = 'parcel' AND household NOT LIKE 'solo:%'/.test(text))
        return { rows: state.marks.filter((m) => m.status === "standing" && m.kind === "parcel" && !String(m.household).startsWith("solo:")).map((m) => ({ ...m })) };
      if (/SELECT supersedes::text AS id FROM claims/.test(text))
        return { rows: state.claims.filter((c) => c.status === "pending" && c.supersedes != null && c.data?._adopted).map((c) => ({ id: String(c.supersedes) })) };
      if (/^\s*WITH open_window AS/.test(text)) {
        // One statement: the act only if a window is open AND a mark is still
        // eligible, then one pending claim per eligible mark — every column read
        // off the mark, exactly as the SQL does.
        const [actor, key, payload, effect, ids] = params;
        const win = state.windows.filter((w) => w.status === "open").sort((a, b) => b.id - a.id)[0];
        const eligible = state.marks.filter((m) => ids.includes(String(m.id)) && m.status === "standing"
          && String(m.household).startsWith("solo:")
          && !state.claims.some((c) => c.status === "pending" && String(c.supersedes) === String(m.id) && c.data?._adopted));
        if (!win || !eligible.length) return { rows: [] };
        const act = { id: state.acts.length + 1, actor, action: "adopt", object: key, class: "household",
          payload: JSON.parse(payload), effect, household: key };
        state.acts.push(act);
        const out = [];
        for (const m of eligible) {
          const id = `adopt-${state.claims.length + 1}`;
          state.claims.push({
            id, window_id: win.id, class: m.kind, claimant: m.owner, household: key, body: m.body,
            geometry: m.geometry, bbox: m.bbox, stake: 0, supersedes: m.id, parent: m.parent ?? null,
            data: { ...(m.data ?? {}), _adopted: { from: m.household, to: key, at: "ceremony" }, _act_id: String(act.id),
              _place_from: { act: m.data?._place_from && "act" in m.data._place_from ? m.data._place_from.act : m.data?._act_id ?? null } }, // POS-1941
            slug: m.slug, status: "pending",
          });
          out.push({ id, slug: m.slug });
        }
        return { rows: out };
      }
      // what the ceremony leaves alone (POS-1941): a mark with a pending claim of its maker's own (this stand-in files no withdrawals)
      if (/THEN 'withdrawal' ELSE 'change' END AS what/.test(text))
        return { rows: state.claims.filter((c) => c.status === "pending" && c.supersedes && !(c.data && "_adopted" in c.data)).map((c) => ({ id: String(c.supersedes), what: "change" })) };
      throw new Error(`the stub pool was asked something it does not answer: ${text}`);
    },
  };
}

/**
 * Point the office at a store seeded from `clone`, for the length of one call.
 *
 * The pool is ALWAYS cleared, including on a throw, because a leaked stub makes
 * the next suite in the same process read this one's town — and the failure it
 * causes lands in a file nobody edited.
 */
export async function withRecordFrom(clone, fn) {
  const pool = poolFromClone(clone);
  __setPoolForTest(pool);
  const was = process.env.WORLD2_PG;
  const wasUrl = process.env.WORLD2_PG_URL;
  process.env.WORLD2_PG = RECORD_ON.WORLD2_PG;
  process.env.WORLD2_PG_URL = RECORD_ON.WORLD2_PG_URL;
  try { return await fn(pool); }
  finally {
    __setPoolForTest(null);
    if (was === undefined) delete process.env.WORLD2_PG; else process.env.WORLD2_PG = was;
    if (wasUrl === undefined) delete process.env.WORLD2_PG_URL; else process.env.WORLD2_PG_URL = wasUrl;
  }
}
