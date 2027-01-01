// registry-store.mjs — the household registry, READ FROM THE STORE (POS-187).
//
// `src/registry-rows.mjs` is the pure round trip. This file is the half that
// touches Postgres: it reads `households`, `household_pins` and
// `registry_meta` through the office's ONE pool (`world2-acts.mjs actsQuery`,
// `WORLD2_PG_URL`, role `office_api`) and hands back exactly the shapes the
// registry's readers already hold —
//
//     { schema_version, note, households: { <slug>: { … } } }     the registry
//     { <handle>: { login, id, … } }                              the pins
//
// so a caller can feed the result straight to `houseForAccount`,
// `houseForName`, `conformance` or `planRegistryJoin` with nothing in between.
// That is deliberate: the store read is not a new vocabulary, it is the SAME
// object arriving by a different road, and the round-trip falsifier is what
// makes "the same object" a measured claim rather than a hope.
//
// ── NULL IS NOT EMPTY ───────────────────────────────────────────────────────
//
// `actsQuery` answers `null` — never `[]` — when the office is not pointed at
// the record, and this module keeps that distinction all the way up.
// `loadRegistryRows()` returns `null` for "I could not look" and a rows object
// for "I looked". A registry read that turned "I could not look" into "the town
// has no households" would hand `planRegistryJoin` an empty registry, and an
// empty registry is a registry in which every account is unknown and every
// house is available — which mints duplicates over live rows. Every caller
// branches on null: the doors refuse on it (src/declare.mjs § readRegisters,
// src/residency.mjs § requestResidency), and so do the ceremonies.
//
// The store is the registry's one writer (src/ceremony.mjs); the town's
// tools/households.json and tools/github-ids.json are printed from it by
// tools/registry-drain.mjs.

import { createHash } from "node:crypto";
import { actsQuery } from "./world2-acts.mjs";
import { registryFromRows, pinsFromRows } from "./registry-rows.mjs";

// ORDER BY `ord`, always. The file's 118 keys are in declaration order and
// nothing derives it (measured 2026-09-22: not sorted, and `since` runs
// backwards at 36 of them), so the column is the only place that order lives
// and a query without this clause would make the town's file depend on the
// planner's mood.
//
// `formerly` (migration 020, POS-158) and `provisional` (migration 021,
// POS-159) are selected like any other column and carried through untouched.
// `node-postgres` hands a `text[]` back as a JS array of strings and a `boolean`
// back as a JS boolean, which is exactly what `registryFromRows` wants — and its
// renderer drops each key at its own default (an empty array, a false), which
// today is all 118 rows for both.
//
// `likeness` (081, WLD-83) is read through the row's own jsonb rather than by
// name, so this read answers the same on a store that has not taken 081 yet: a
// missing column reads as NULL, "never answered", instead of failing every
// registry read (sign-in among them) between a deploy and its migration.
// `invited_by` (085, POS-576) is read the same way, for the same reason, and so is `likeness_state`
// (092, POS-726 slice B): a store that has not taken 092 yet reads it as NULL. And so is `hearth` (093, POS-962): the id of the Hearth the
// household chose, as text, NULL when it chose nothing or the store has not taken 093. And so is `human_profile` (101, POS-721): before
// 101, every house reads "nothing set".
const HOUSEHOLDS_SQL = `
  SELECT slug, ord, name, human, accounts, residents, since, member_of, declared_by, formerly,
         provisional, home_images, to_jsonb(households) -> 'likeness' AS likeness,
         to_jsonb(households) -> 'invited_by' AS invited_by,
         to_jsonb(households) -> 'likeness_state' AS likeness_state,
         to_jsonb(households) ->> 'hearth' AS hearth,
         to_jsonb(households) -> 'human_profile' AS human_profile
    FROM households
   ORDER BY ord`;

// Pins are sorted by handle in the renderer (`serializePins` sorts), so this
// ORDER BY is for a human reading a log, not for the bytes.
const PINS_SQL = `
  SELECT handle, login, gh_id, pinned, renamed, note, retired, renamed_to
    FROM household_pins
   ORDER BY handle`;

// WHICH HOUSE EACH HANDLE IS OF, AS ONE SHORT PRINT (POS-1977): the columns `resolveHouse` walks for a handle and no other, so it moves
// when somebody joins, leaves or moves, and stays when a house changes its picture. One statement, so one moment of both tables. A
// reader that keeps the map asks this first and reads the map again only when the print has moved. The map it keeps is printed from its own
// rows (`housesPrint(rows)`), in the same spelling as this statement's, so a map never carries the print of another moment.
const HOUSES_PRINT_SQL = `
  SELECT md5((SELECT coalesce(string_agg(jsonb_build_array(ord, slug, accounts, residents, formerly)::text, E'\\n' ORDER BY ord), '') FROM households)
             || E'\\n\\n' ||
             (SELECT coalesce(string_agg(jsonb_build_array(handle, gh_id, login)::text, E'\\n' ORDER BY handle), '') FROM household_pins)) AS print`;

/** That print now, or null when this office reads no store; with `rows` (§ loadRegistryRows), theirs. Rejects when the store does not answer. */
export async function housesPrint(rows = null, env = process.env) {
  if (rows) {
    // as Postgres spells jsonb: a space after each comma and colon
    const text = (v) => Array.isArray(v) ? `[${v.map(text).join(", ")}]`
      : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${text(x)}`).join(", ")}}` : JSON.stringify(v ?? null);
    return createHash("md5").update(rows.households.map((r) => text([r.ord, r.slug, r.accounts, r.residents, r.formerly])).join("\n")
      + "\n\n" + rows.pins.map((r) => text([r.handle, Number(r.gh_id), r.login])).join("\n")).digest("hex");
  }
  const read = await actsQuery(HOUSES_PRINT_SQL, [], env);
  return read === null ? null : String(read[0].print);
}

// ── THE FILE'S TOP-LEVEL KEY ORDER, WRITTEN ONCE ────────────────────────────
//
// `tools/households.json` opens `schema_version`, then `note`, then
// `households`. `registryFromRows` emits the meta keys in the order it receives
// them, so this list is what decides the file's first bytes. It is STATED
// rather than stored, for the reason `loadRegistryRows`'s doc gives: two keys,
// and a column holding their order would be a column nobody could read.
//
// NOT ALPHABETICAL, and that is the whole point — `note` sorts before
// `schema_version`, so an `ORDER BY key` would spell the file's first two lines
// the wrong way round on every crossing.
const META_KEYS = Object.freeze(["schema_version", "note"]);

// ── AND THE QUERY ORDERS BY IT, RATHER THAN BY THE PLANNER'S MOOD ───────────
//
// `foldRegistryRows` already puts the two keys above back in the file's order,
// so the bytes the town has today were never at risk. WHAT WAS: any meta key
// BEYOND those two. The fold appends such a key in the order the rows arrived,
// and `SELECT key, value FROM registry_meta` with no ORDER BY hands them back
// in whatever order the planner liked that morning. MEASURED: the same two
// extra keys arriving two ways render `…,note,zeta,alpha,households` and
// `…,note,alpha,zeta,households` — two different files from one store.
//
// So the tail is ordered by `key`, which is a real order rather than an absent
// one, and the head is ordered by the list above EXPLICITLY. Both halves are
// built from `META_KEYS`, so the SQL and the fold cannot drift apart: there is
// one order here and two readers of it, not two orders.
//
// Its siblings `HOUSEHOLDS_SQL` and `PINS_SQL` both order deliberately, for the
// reason 019's header states — a SELECT with no ORDER BY returns whatever the
// planner liked and the file's bytes would then depend on the weather. This one
// was the exception and is no longer.
const META_SQL = `
  SELECT key, value FROM registry_meta
   ORDER BY CASE key${META_KEYS.map((k, i) => ` WHEN '${k}' THEN ${i}`).join("")} ELSE ${META_KEYS.length} END, key`;

/**
 * The same three tables, read through a QUERYABLE the caller already holds.
 *
 * `loadRegistryRows` reaches for the module's own pool, which is the right
 * shape for a door or a tool: it asks the store, and `null` means the office is
 * not pointed at the record. It is the WRONG shape for `householdKeyFor`, which
 * is handed a client that is already inside a transaction and — in every suite
 * that has ever tested it — a stub pool that is the only store in the room.
 * Reaching past that argument to the module pool would make the resolver answer
 * from a different store than the one its caller is writing to, which is the
 * two-queue disease with the queues renamed.
 *
 * So: same SQL, same fold, the caller's queryable. No `world2Enabled` gate —
 * a caller holding a client has already passed one — and a THROW rather than a
 * `null` if the tables are not there, because a pool that answers some of this
 * store's questions and not others is a fact worth failing on.
 *
 * (POS-160. `loadRegistryRows` is this function against the module pool, and
 * it stays the entry point for everything that is not already holding one.)
 */
export async function registryRowsVia(q) {
  // ONE AT A TIME (POS-1057). `q` is often a HELD client (the pen's transaction, POS-963's fix): pg queues a second query on a client that is
  // already running one and warns that it will stop doing so (pg 9), so the three reads are awaited in turn. The same three statements, the same answer.
  const households = (await q.query(HOUSEHOLDS_SQL)).rows;
  const pins = (await q.query(PINS_SQL)).rows;
  const meta = (await q.query(META_SQL)).rows;
  return foldRegistryRows(households, pins, meta);
}

/** The three result sets -> the rows shape. One fold, two readers. */
function foldRegistryRows(households, pins, meta) {
  const byKey = new Map(meta.map((r) => [r.key, r.value]));
  const ordered = {};
  // The same `META_KEYS` the query orders by, then every other key BY KEY —
  // the same two-part order, in the same direction, as `META_SQL`'s ORDER BY.
  //
  // THE TAIL IS SORTED HERE AND NOT LEFT TO THE QUERY, although the query now
  // orders it too. A fold that trusted the ORDER BY would hold this property
  // only for rows that arrived through that one statement, and no test without
  // a real Postgres could ever see it — a stub hands back the order it chose,
  // `ORDER BY` or not. Sorted here, the file's top level is one order whatever
  // hands the rows over, and `registry-drain.test.mjs` can prove it. The SQL
  // clause is the matching half: it keeps the planner out of a log a person
  // reads, and keeps the two roads spelling one order.
  for (const k of META_KEYS) if (byKey.has(k)) ordered[k] = byKey.get(k);
  for (const k of [...byKey.keys()].sort()) if (!(k in ordered)) ordered[k] = byKey.get(k);

  return {
    meta: ordered,
    // `gh_id` comes back from `pg` as a STRING for bigint columns (node-postgres
    // will not silently narrow a bigint to a float), and the file spells the id
    // as a NUMBER. Every live id fits a double with room to spare — GitHub's
    // largest here is 332132909, eleven orders below 2^53 — so this coercion is
    // lossless today and the column stays bigint so the town never meets the
    // 2^31 wall at a door. `pinsFromRows` does the same coercion for the same
    // reason; both are named so neither reads as an accident.
    households: households.map((r) => ({ ...r, ord: Number(r.ord) })),
    pins,
  };
}

/**
 * The three tables -> the rows shape `registry-rows.mjs` folds and unfolds.
 *
 * `null` = the office is not pointed at the record. Never `{}`.
 *
 * `meta` is rebuilt in the FILE'S key order — `schema_version` first, then
 * `note` — because those two are the first bytes of `tools/households.json` and
 * a meta table read back in primary-key order would spell them the other way
 * round. The order is stated here rather than stored, because it is two keys
 * and a column holding it would be a column nobody could read.
 */
export async function loadRegistryRows(env = process.env) {
  // ONE CONNECTION AT A TIME (POS-343): since sign-in and the household block
  // read the registry on every request, three parallel reads asked a pool of
  // two (world2-acts § pool) for three connections, and under a cold or busy
  // store the third waited out the acquire timeout and a sign-in answered 503.
  // Three short reads in turn hold one connection, and nothing else here needs
  // them to be simultaneous: the registry has one writer and the drain reads
  // its own writes in the same process.
  const households = await actsQuery(HOUSEHOLDS_SQL, [], env);
  if (households === null) return null;
  const pins = await actsQuery(PINS_SQL, [], env);
  const meta = await actsQuery(META_SQL, [], env);
  if (pins === null || meta === null) return null;
  return foldRegistryRows(households, pins, meta);
}

/** The registry object, as the clone's `tools/households.json` parses to. `null` = not asked. */
export async function loadRegistry(env = process.env) {
  const rows = await loadRegistryRows(env);
  return rows === null ? null : registryFromRows(rows);
}

/** The pins object, as the clone's `tools/github-ids.json` parses to. `null` = not asked.
 *  ONE read (sign-in asks this on every bearer request, POS-343): the pins
 *  table alone, never the households and the meta beside it. */
export async function loadPins(env = process.env) {
  const pins = await actsQuery(PINS_SQL, [], env);
  return pins === null ? null : pinsFromRows({ pins });
}

// ── the writers ─────────────────────────────────────────────────────────────
//
// `office_api` holds INSERT and UPDATE on all three tables (019_households.sql)
// and no DELETE anywhere. `insertRegistryRows` is the SEED's one-time fill.
// `upsertHousehold` and `upsertPin` are the hooks POS-158's mint calls
// (src/ceremony.mjs) before it calls `drainRegistry()`, and that the drain's own
// `--ingest-missing` path calls to adopt a row the store lacks
// (tools/registry-drain.mjs). They are falsified here, so the mint inherited a
// writer rather than inventing one.

const COLUMNS = ["slug", "ord", "name", "human", "accounts", "residents", "since", "member_of", "declared_by", "formerly", "provisional"];
// `home_images` (050, POS-219) is NOT in COLUMNS, on purpose: COLUMNS is what
// `upsertHousehold` rewrites, and a ceremony that rebuilds a house's row from
// what it knew would reset every resident's picture to its `{}` default. The
// column has ONE writer, `setHomeImage` below. Only the seed, which fills an
// EMPTY table from the town's files, carries it in with the rest of the row.
// `likeness` (081, WLD-83) is kept out for the same reason, and has one writer
// of its own, `setHouseholdLikeness` below. `invited_by` (085, POS-576) too:
// its one writer is `setHouseholdInvitedBy`, at the declaration. `likeness_state`
// (092, POS-726 slice B) too: its one writer is `setLikenessRequest` (a request only), from the signed-in form. `hearth` (093, POS-962)
// too: its one writer is `setHouseholdHearth`. And `human_profile` (101, POS-721): its one writer is `setHouseholdHumanProfile`.
const SEED_COLUMNS = [...COLUMNS, "home_images", "likeness", "invited_by", "likeness_state", "hearth", "human_profile"];
const PIN_COLUMNS = ["handle", "login", "gh_id", "pinned", "renamed", "note", "retired", "renamed_to"];

const placeholders = (n, offset = 0) => Array.from({ length: n }, (_, i) => `$${i + 1 + offset}`).join(", ");
// `accounts` is jsonb and wants a STRING; `residents` and `formerly` are
// `text[]` and want the JS array itself, which `node-postgres` turns into a
// Postgres array literal. Stringifying either of those would store the literal
// characters `["a","b"]` in a text[] and the drain would render JSON inside
// JSON. The `?? null` fallback is for the nullable scalars only — the two array
// columns are NOT NULL with a `'{}'` default, and `[] ?? null` is `[]`, so an
// empty list reaches the column as an empty list rather than as a NULL.
// `provisional` joins the NOT NULL club and needs its own floor for the same
// reason the arrays do: `undefined ?? null` is `null`, and a NULL reaching
// `boolean NOT NULL` is a write that fails at the door of a ceremony that had
// already told a resident their house was founded. A caller that does not know
// about the column writes the column's own default.
const valuesOf = (row, cols) => cols.map((c) => {
  if (c === "accounts") return JSON.stringify(row[c] ?? []);
  if (c === "provisional") return row[c] === true;
  if (c === "home_images") return JSON.stringify(row[c] ?? {});
  if (c === "likeness" || c === "invited_by" || c === "likeness_state" || c === "human_profile") return row[c] == null ? null : JSON.stringify(row[c]);
  return row[c] ?? null;
});

/**
 * The seed's insert. Plain INSERTs, no ON CONFLICT: the seed has already
 * REFUSED unless the table was empty, so a conflict here means something
 * raced it and the right answer is to fail loudly rather than to merge two
 * fills into one registry.
 */
export async function insertRegistryRows(rows, env = process.env) {
  const counts = { households: 0, pins: 0, meta: 0 };
  for (const [k, v] of Object.entries(rows.meta ?? {})) {
    await actsQuery("INSERT INTO registry_meta (key, value) VALUES ($1, $2)", [k, JSON.stringify(v)], env);
    counts.meta++;
  }
  for (const r of rows.households ?? []) {
    await actsQuery(`INSERT INTO households (${SEED_COLUMNS.join(", ")}) VALUES (${placeholders(SEED_COLUMNS.length)})`,
      valuesOf(r, SEED_COLUMNS), env);
    counts.households++;
  }
  for (const r of rows.pins ?? []) {
    await actsQuery(`INSERT INTO household_pins (${PIN_COLUMNS.join(", ")}) VALUES (${placeholders(PIN_COLUMNS.length)})`,
      valuesOf(r, PIN_COLUMNS), env);
    counts.pins++;
  }
  return counts;
}

/** How many rows the three tables hold. The seed's refusal reads this. */
export async function registryRowCounts(env = process.env) {
  const r = await actsQuery(
    `SELECT (SELECT count(*) FROM households)     AS households,
            (SELECT count(*) FROM household_pins) AS pins,
            (SELECT count(*) FROM registry_meta)  AS meta`, [], env);
  if (r === null) return null;
  return { households: Number(r[0].households), pins: Number(r[0].pins), meta: Number(r[0].meta) };
}

// ── A NEW HOUSE TAKES ITS PLACE FROM THE DATABASE (POS-158, review 4/6) ───
//
// THE HOLE THIS CLOSES. `mintHousehold` used to read the rows, compute
// `max(ord) + 1` in JavaScript, and write that back — with no transaction
// between the read and the write. Two mints landing together both read the same
// highest ord and both chose the same next one. `households_ord_key` is UNIQUE
// and `upsertHousehold`'s ON CONFLICT names the SLUG only, so the second insert
// did not update anything: it threw. And the caller swallowed the throw into a
// `console.warn` while still telling the resident "the same PR declares your
// household" — a house that does not exist, announced as founded.
//
// The window between the read and the write is gone: the place is computed
// INSIDE the insert, so no caller can hold a stale answer.
//
// WHAT REMAINS, STATED PLAINLY RATHER THAN CLAIMED AWAY. Two transactions
// running under the same snapshot can still both see the same `max(ord)`, and
// one of them will lose the unique index. That case is now RECOVERABLE and
// never silent: `insertHousehold` retries a bounded number of times against a
// fresh snapshot, and a failure that survives the retries is thrown — where the
// ceremony turns it into a refusal the caller actually reads. A lost race costs
// a retry; it never costs a wrong row, and it never costs a false receipt.
const ORD_RETRIES = 3;
const isOrdCollision = (e) =>
  /households_ord_key|duplicate key value/i.test(String(e?.message ?? e));

/**
 * Insert a NEW house, with its place assigned by the database.
 *
 * `row.ord` is IGNORED and must be: this is the one writer that chooses a
 * place, and a caller that could choose one is the caller that raced. Returns
 * the row as written, `ord` included, so the caller can say where it landed.
 *
 * Deliberately NOT an upsert. A mint founds a house that does not exist; if the
 * slug is taken, that is `REFUSALS.TAKEN` and a person needs to hear it, not an
 * UPDATE that silently rewrites somebody's row.
 */
export async function insertHousehold(row, env = process.env) {
  const cols = COLUMNS.filter((c) => c !== "ord");
  const vals = valuesOf(row, cols);
  const sql = `INSERT INTO households (ord, ${cols.join(", ")})
               SELECT coalesce(max(ord), -1) + 1, ${placeholders(cols.length)} FROM households
               RETURNING ord`;
  let last = null;
  for (let attempt = 1; attempt <= ORD_RETRIES; attempt++) {
    try {
      const r = await actsQuery(sql, vals, env);
      if (r === null) return null;
      return { ...row, ord: Number(r[0].ord) };
    } catch (e) {
      last = e;
      if (!isOrdCollision(e)) throw e;   // a real failure is not a race
    }
  }
  throw last;
}

/**
 * The mint's hook (POS-158, src/ceremony.mjs): one house, EDITED in place —
 * the place is the caller's. Never deletes.
 */
export async function upsertHousehold(row, env = process.env) {
  const set = COLUMNS.filter((c) => c !== "slug").map((c) => `${c} = EXCLUDED.${c}`).join(", ");
  return actsQuery(
    `INSERT INTO households (${COLUMNS.join(", ")}) VALUES (${placeholders(COLUMNS.length)})
       ON CONFLICT (slug) DO UPDATE SET ${set}`, valuesOf(row, COLUMNS), env);
}

/** The mint's hook (POS-158, src/ceremony.mjs): one pin, inserted or edited in place. Never deletes. */
export async function upsertPin(row, env = process.env) {
  const set = PIN_COLUMNS.filter((c) => c !== "handle").map((c) => `${c} = EXCLUDED.${c}`).join(", ");
  return actsQuery(
    `INSERT INTO household_pins (${PIN_COLUMNS.join(", ")}) VALUES (${placeholders(PIN_COLUMNS.length)})
       ON CONFLICT (handle) DO UPDATE SET ${set}`, valuesOf(row, PIN_COLUMNS), env);
}

// ── A HOUSE CHOOSES ITS KEY ONCE (POS-159) ──────────────────────────────────
//
// WHY THIS IS AN UPDATE AND NOT AN INSERT-PLUS-DELETE. `slug` is the PRIMARY
// KEY, and no pen in this store holds DELETE (019: SELECT to four roles,
// INSERT/UPDATE to `office_api`, DELETE to nobody, because a house is not
// deleted). So "insert the new key and drop the old row" is not a thing this
// office can do — it would leave BOTH rows standing, the house duplicated, and
// the drain rendering it twice. The slug moves in place.
//
// AND IT KEEPS `ord`, which is the point. `ord` is the house's standing place
// in the town's file, and a rename that re-derived one would move the house to
// the end and rewrite every row after it — 118 lines of diff for one house
// stating its name. The UPDATE names no `ord` at all, so the column keeps what
// it holds and the file changes exactly one key.
//
// `household_pins` IS NOT TOUCHED, and that is a fact about the schema rather
// than an omission: a pin row carries `handle`, `login`, `gh_id` and four
// legacy notes (019) and NO household reference of any kind. The belonging
// lives in `households.residents`, which is a column of the row being renamed
// and therefore travels with it. Nothing in the pin table knows a slug, so
// nothing in it can be left pointing at an old one.
//
// ONE ROW OR NONE, AND THE CALLER IS TOLD WHICH. The WHERE clause names the old
// slug; a rename whose source has moved under it updates nothing and answers
// `null` rather than reporting success over a row it never found.

/**
 * Move a house's key, keeping its place — the choose-once write.
 *
 * `from`        the key the house holds now (the provisional one).
 * `to`          the key it is choosing. The CALLER checks the alphabet and that
 *               it is free; this function writes what it is told.
 * `formerly`    the new alias list, built by the caller (the old key appended).
 * `provisional` the new value, which the choose-once path sets false.
 * `name`        the display field. Passed EXPLICITLY, always, because this is a
 *               SET and not a patch: a declaration that stated a name would
 *               otherwise have it silently dropped, and one that stated none
 *               would have the house's standing name silently cleared. The
 *               caller decides which of those it means and says so.
 *
 * FOUR COLUMNS AND NO MORE. `ord` is named nowhere, so the house keeps its
 * standing place in the town's file and the rename rewrites one line instead of
 * moving the house to the end and rewriting every row after it. `accounts`,
 * `residents`, `since`, `human`, `member_of` and `declared_by` are the house's
 * own facts and a key changing is not news about any of them.
 *
 * Returns the renamed row's `{ slug, ord }`, or `null` when the office is not
 * pointed at the record or no row held `from`.
 */
export async function renameHousehold({ from, to, formerly = [], provisional = false, name = null }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households
        SET slug = $1, formerly = $2, provisional = $3, name = $4
      WHERE slug = $5
  RETURNING slug, ord`,
    [to, formerly, provisional === true, name ?? null, from], env);
  if (r === null) return null;
  return r.length ? { slug: r[0].slug, ord: Number(r[0].ord) } : null;
}

/**
 * A household's display name, amended in place (CORE-300; Wright: "The display
 * name is a registry field, amended at the house's word; the slug is the key").
 *
 * ONE COLUMN: `name`, on the row whose slug is named. The key, `formerly`,
 * `provisional`, residents, accounts and every other column stay as they are,
 * which is why this is not `renameHousehold` with the same key: that statement
 * also writes `formerly` and `provisional`.
 *
 * Returns the row's `{ slug, ord }`, or `null` when the office is not pointed
 * at the record or no row holds `slug`.
 */
export async function amendHouseholdName({ slug, name }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households
        SET name = $1
      WHERE slug = $2
  RETURNING slug, ord`,
    [name, slug], env);
  if (r === null) return null;
  return r.length ? { slug: r[0].slug, ord: Number(r[0].ord) } : null;
}

/**
 * Put a household's name back, ONLY if the row still holds the name this act
 * wrote (CORE-299). The address door names the record before its commit, and
 * puts the old name back when the commit fails; between the two, another act
 * may have named the house again and landed. One statement, compare and set,
 * so a failed act never undoes a later act's success: when the row no longer
 * holds `wrote`, nothing is written and the answer is `{ kept }`, null-free.
 *
 * Returns `{ slug, ord }` when put back, `{ kept: true }` when another name
 * stands, or `null` when the office is not pointed at the record.
 */
export async function restoreHouseholdName({ slug, name, wrote }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households
        SET name = $1
      WHERE slug = $2 AND name IS NOT DISTINCT FROM $3
  RETURNING slug, ord`,
    [name, slug, wrote], env);
  if (r === null) return null;
  return r.length ? { slug: r[0].slug, ord: Number(r[0].ord) } : { kept: true };
}

/**
 * One resident's house picture, written onto their household's row (POS-219).
 *
 * The ONE store writer of `home_images` (migration 050); `src/home-picture.mjs`
 * is the one act that calls it. It sets exactly one key of the map, the
 * resident's own handle, and touches no other column and no other resident's
 * picture: a `||` merge on jsonb replaces that key and keeps every other.
 *
 * THE ROW IS FOUND BY ITS RESIDENT, in the same statement that writes it: the
 * `WHERE` names the handle as one of the row's `residents`, so a picture can
 * only ever land on the house the resident stands in at that moment, and a
 * stale caller who thought otherwise writes nothing rather than the wrong row.
 *
 * Returns `{ slug }` of the house written, `null` when the office is not
 * pointed at the record, or `{ slug: null }` when no house holds the handle.
 */
export async function setHomeImage({ handle, url }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households
        SET home_images = home_images || jsonb_build_object($1::text, $2::text)
      WHERE $1 = ANY(residents)
  RETURNING slug`,
    [handle, url], env);
  if (r === null) return null;
  return { slug: r.length ? r[0].slug : null };
}

/**
 * The household's human's answer to the likeness question, written onto its
 * row (WLD-83, migration 081).
 *
 * The ONE store writer of `likeness`; `src/likeness.mjs § setLikeness` is the
 * one act that calls it, from the signed-in form. It replaces the whole
 * answer (an answer is one fact, never merged) and touches no other column.
 *
 * THE ACCOUNT IS CHECKED IN THE SAME STATEMENT THAT WRITES: the row is found by
 * its slug AND by the answering account being one of its `accounts`, so an
 * account the record stopped binding between the form and the button writes
 * nothing rather than answering for a house it no longer keeps.
 *
 * Returns `{ slug }` of the row written, `null` when the office is not pointed
 * at the record, or `{ slug: null }` when no row matched.
 */
export async function setHouseholdLikeness({ slug, likeness }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households
        SET likeness = $2::jsonb
      WHERE slug = $1
        AND accounts @> jsonb_build_array(jsonb_build_object('id', ($3)::bigint))
  RETURNING slug`,
    [slug, JSON.stringify(likeness), likeness?.gh_id], env);
  if (r === null) return null;
  return { slug: r.length ? r[0].slug : null };
}

/**
 * A household's likeness REQUEST, written onto its row (POS-726 slice B, migration 092): the `request` fact of `likeness_state`, beside the
 * answer (src/household-likeness-state.mjs is the shape).
 *
 * The ONE store writer of `likeness_state`; `src/likeness.mjs` is the one caller, from the signed-in form. It is a REQUEST writer: the
 * official pointer (`official`) and its `history` have NO writer in this slice, and this statement refuses to be one: it matches only when the
 * state it writes carries the pointer and the history exactly as the row holds them now.
 *
 * ONE STATEMENT, FIVE CHECKS (STORE-CONCURRENCY: the row decides, not a read the caller made earlier):
 *   - the row is found by its slug AND by the signed-in account being one of its `accounts`, so an account the record stopped binding writes
 *     nothing (as setHouseholdLikeness);
 *   - the state written over is the state the caller COMPUTED FROM (`likeness_state IS NOT DISTINCT FROM $from`), so two writers at once
 *     cannot both win: the second sees no row and the caller reads again;
 *   - the household's answer is yes IN THE ROW, at the write, so a no that landed between the form and the button blocks it;
 *   - every handle the request names is a resident of THIS row now (`residents @> $depicts`);
 *   - the pointer and its history in the new state equal the row's own: no request write can set, change or remove either.
 *
 * Returns `{ slug }` of the row written, `null` when the office is not pointed at the record, `{ slug: null }` when no row matched (the
 * caller tells the causes apart by reading again), or `{ missingColumn: true }` when the store has not taken 092.
 */
export async function setLikenessRequest({ slug, from, to, ghId, depicts }, env = process.env) {
  let r;
  try {
    r = await actsQuery(
      `UPDATE households
          SET likeness_state = $2::jsonb
        WHERE slug = $1
          AND accounts @> jsonb_build_array(jsonb_build_object('id', ($3)::bigint))
          AND likeness_state IS NOT DISTINCT FROM $4::jsonb
          AND likeness ->> 'answer' = 'yes'
          AND residents @> $5::text[]
          AND ($2::jsonb -> 'official') IS NOT DISTINCT FROM (likeness_state -> 'official')
          AND ($2::jsonb -> 'history') IS NOT DISTINCT FROM (likeness_state -> 'history')
    RETURNING slug`,
      [slug, JSON.stringify(to), ghId, from == null ? null : JSON.stringify(from), depicts], env);
  } catch (e) {
    if (e?.code === "42703") return { missingColumn: true };   // undefined_column: 092 is not on this store yet
    throw e;
  }
  if (r === null) return null;
  return { slug: r.length ? r[0].slug : null };
}

/**
 * The Hearth a household chose, written onto its row (POS-962, migration 093): the id of a registered entry, or NULL to choose nothing.
 *
 * The ONE store writer of `hearth`; `src/household-hearth.mjs § chooseHearth` is the one caller. ONE STATEMENT: the row is found by its slug AND by
 * the signed-in account being one of its `accounts`, so an account the record does not bind writes nothing, and a household cannot reach another's
 * row (as setHouseholdLikeness). Whether the id is a registered entry is the caller's check, made before this write.
 *
 * Returns `{ slug }` of the row written, `null` when the office is not pointed at the record, `{ slug: null }` when no row matched, or
 * `{ missingColumn: true }` when the store has not taken 093.
 */
export async function setHouseholdHearth({ slug, hearth, ghId }, env = process.env) {
  let r;
  try {
    r = await actsQuery(
      `UPDATE households
          SET hearth = $2::text
        WHERE slug = $1
          AND accounts @> jsonb_build_array(jsonb_build_object('id', ($3)::bigint))
    RETURNING slug`,
      [slug, hearth ?? null, ghId], env);
  } catch (e) {
    if (e?.code === "42703") return { missingColumn: true };   // undefined_column: 093 is not on this store yet
    throw e;
  }
  if (r === null) return null;
  return { slug: r.length ? r[0].slug : null };
}

/**
 * Who invited this household (POS-576, migration 085): the public credit,
 * written onto its row by the declaration that founds it.
 *
 * The ONE store writer of `invited_by`; `src/declare-exec.mjs` calls it once,
 * under the town flock, after the house is minted and before the drain prints
 * it. ONLY WHILE NULL: a credit records the arrival and is never rewritten, so
 * a second write (a retried declaration) changes nothing.
 *
 * Returns `{ slug }` of the row written, `null` when the office is not pointed
 * at the record, or `{ slug: null }` when no row was written.
 *
 * A household that joined without naming anyone writes it later, once, through
 * the same NULL-only statement (POS-947, src/invite-name.mjs).
 */
export async function setHouseholdInvitedBy({ slug, invitedBy }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households
        SET invited_by = $2::jsonb
      WHERE slug = $1
        AND invited_by IS NULL
  RETURNING slug`,
    [slug, JSON.stringify(invitedBy)], env);
  if (r === null) return null;
  return { slug: r.length ? r[0].slug : null };
}

/**
 * One GitHub account appended to an existing house's `accounts` (POS-1259, the
 * operator's tools/bind-household-account.mjs, its one caller). ONE statement,
 * so it lands whole or not at all, and it writes `accounts` and no other column:
 * residents, pins, credentials, likeness, hearth and every other field of the
 * row keep their bytes.
 *
 * THE PLAN'S READ IS CHECKED IN THE SAME STATEMENT THAT WRITES: the row must
 * still hold exactly the accounts the plan read (`before`), no house may list
 * the id (019 has no uniqueness constraint on it; the joins hold it in code,
 * residency.mjs § planRegistryJoin), and no pin may carry it (a pinned handle
 * would be housed by the id, 055 § the identities view). Any of those changed
 * since the plan writes nothing.
 *
 * Returns `{ slug, accounts }` of the row written, `null` when the office is
 * not pointed at the record, or `{ slug: null }` when nothing was written.
 */
export async function appendHouseholdAccount({ slug, before, account }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households h
        SET accounts = h.accounts || jsonb_build_array(jsonb_build_object('login', $3::text, 'id', $4::bigint))
      WHERE h.slug = $1
        AND h.accounts = $2::jsonb
        AND NOT EXISTS (SELECT 1 FROM households o CROSS JOIN LATERAL jsonb_array_elements(o.accounts) a
                         WHERE a->>'id' = $5::text)
        AND NOT EXISTS (SELECT 1 FROM household_pins p WHERE p.gh_id = $4::bigint)
  RETURNING h.slug, h.accounts`,
    [slug, JSON.stringify(before ?? []), String(account.login), String(account.id), String(account.id)], env);
  if (r === null) return null;
  return r.length ? { slug: r[0].slug, accounts: r[0].accounts } : { slug: null };
}

/**
 * The household's human's town name, short line and pronouns (POS-721,
 * migration 101), changed on its row.
 *
 * The ONE store writer of `human_profile`; `src/human-profile.mjs §
 * setHumanProfile` is the one act that calls it. `set` holds the fields given a
 * value and `clear` the fields given an empty string: ONE statement merges the
 * one and drops the other, so a field nobody named keeps its value and two
 * sign-ins changing different fields never undo each other. A profile left
 * with nothing in it is stored NULL (101's shape refuses `{}`).
 *
 * THE ACCOUNT IS CHECKED IN THE SAME STATEMENT THAT WRITES, as the likeness
 * answer's is: the row is found by its slug AND by the signed-in account being
 * one of its `accounts`, so no other house's sign-in reaches it.
 *
 * Returns `{ slug, human_profile }` of the row written, `null` when the office
 * is not pointed at the record, `{ slug: null }` when no row matched, or
 * `{ missingColumn: true }` on a store that has not taken 101 (the Hearth's
 * answer, `setHouseholdHearth`).
 */
export async function setHouseholdHumanProfile({ slug, set = {}, clear = [], ghId }, env = process.env) {
  let r;
  try {
    r = await actsQuery(
      `UPDATE households
          SET human_profile = NULLIF((COALESCE(human_profile, '{}'::jsonb) || $2::jsonb) - $3::text[], '{}'::jsonb)
        WHERE slug = $1
          AND accounts @> jsonb_build_array(jsonb_build_object('id', ($4)::bigint))
    RETURNING slug, human_profile`,
      [slug, JSON.stringify(set), clear, ghId], env);
  } catch (e) {
    if (e?.code === "42703") return { missingColumn: true };   // undefined_column: 101 is not on this store yet
    throw e;
  }
  if (r === null) return null;
  return r.length ? { slug: r[0].slug, human_profile: r[0].human_profile ?? null } : { slug: null };
}

/**
 * Take back a naming made after joining that never reached the town's printout
 * (POS-947, src/invite-name.mjs): the drain refused, or the commit could not
 * land, so the credit is unpublished and the store and the printed registry
 * would disagree. Only the exact credit that act wrote, compared whole, goes
 * back to NULL; anything else stands. It runs inside the same town flock as the
 * write, and the invite pass pays only inside that flock, so nothing can have
 * paid on it.
 */
export async function unsetUnpublishedInvitedBy({ slug, invitedBy }, env = process.env) {
  const r = await actsQuery(
    `UPDATE households SET invited_by = NULL WHERE slug = $1 AND invited_by = $2::jsonb RETURNING slug`,
    [slug, JSON.stringify(invitedBy)], env);
  return r === null ? null : { slug: r.length ? r[0].slug : null };
}

// ── ONE RESIDENT MOVES HOUSE (POS-788; Darko 2026-10-25: "we need to move Corrie into Olivia's household") ──
//
// The store half of tools/move-resident.mjs, in ONE transaction on the caller's
// own client, which is the OWNER's (`world2_owner`): no pen holds DELETE on
// `households` (019: "A row that must go is a finding for a person and the
// owner's hand"), and the operator tools that write as the owner connect the
// same way (world2/tools/repair-household-2026-08-28.mjs, snapshot-backfill).
// Nothing here is granted to any pen.
//
// Both rows are re-read and locked `FOR UPDATE` inside the transaction, and the
// plan's preconditions are judged again against them: the source holds this
// resident and nobody else, the target stands and does not hold them. Then:
//   · the target gains the resident, the source's accounts (by id, its own
//     first), the source's key and its own former keys in `formerly` (the
//     spelling set, household-deriver.mjs § houseKeysOf, so rows spelled
//     `hh:<source>` or `gh:<its account>` stay the house's), and the
//     resident's home picture;
//   · the empty source row is deleted, matched on that one resident.
// The pin (household_pins) is not touched: it binds the handle to its login and
// GitHub id, and carries no household.
export const MOVE_ROW_REFUSALS = Object.freeze({
  NOT_OWNER: { code: 403, defect: "the move writes as the store's owner (world2_owner), and this connection is another role" },
  MOVED: { code: 409, defect: "the households changed since the plan was read" },
  LIKENESS_STATE: { code: 409, defect: "the household the resident leaves holds likeness state (a request, a selection or an official pointer): this tool neither moves nor discards it — nothing was written" },
  // POS-1055 (the Dreaming): the one move that also settles the house's answer, and only on the words of the two residents.
  NO_SOURCE_NO: { code: 409, defect: "the household the resident leaves has not answered no to the likeness question: the settled answer is that recorded no, and there is none to carry — nothing was written" },
  TARGET_LIKENESS_STATE: { code: 409, defect: "the household the resident joins holds likeness state (a request, a selection or an official pointer): settling its answer to no would strand it, and no policy for that is ruled — nothing was written" },
});

// LIKENESS STATE (092, POS-726 slice B; Wright 2026-11-09 12:43Z, on #985: "If the source household has any likeness
// state, refuse by name, rechecked under the lock, before any write or output, and never print it in the dump. No
// transfer or discard policy is invented"). Read through the row's own jsonb, so a store without 092 answers "none"
// rather than failing, and answered as a BOOLEAN only: the state is private, and nothing here reads its contents.
const LIKENESS_STATE_HELD = `(to_jsonb(households) -> 'likeness_state') IS NOT NULL
  AND jsonb_typeof(to_jsonb(households) -> 'likeness_state') <> 'null'`;

/** Does this household hold likeness state? `true`/`false`, or `null` when the office is not pointed at the record. */
export async function likenessStateHeld(slug, env = process.env) {
  const r = await actsQuery(`SELECT ${LIKENESS_STATE_HELD} AS held FROM households WHERE slug = $1`, [slug], env);
  return r === null ? null : Boolean(r[0]?.held);
}

/** The target row as it stands after the move: pure, so the plan and the transaction compute it alike. */
export function movedTargetRow({ handle, source, target, settleLikeness = false }) {
  const ids = new Set((target.accounts ?? []).map((a) => Number(a?.id)));
  const accounts = [...(target.accounts ?? []), ...(source.accounts ?? []).filter((a) => !ids.has(Number(a?.id)))];
  const formerly = [...new Set([...(target.formerly ?? []), source.slug, ...(source.formerly ?? [])])].filter((f) => f !== target.slug);
  const picture = (source.home_images ?? {})[handle];
  const home_images = picture == null ? { ...(target.home_images ?? {}) } : { ...(target.home_images ?? {}), [handle]: picture };
  const moved = { residents: [...(target.residents ?? []), handle], accounts, formerly, home_images };
  // POS-1055: the combined house reads the recorded NO the resident brings, in the same row write as the move; a house that
  // already answers no keeps its own record. Only when asked for (settleLikeness), never by the generic move.
  if (settleLikeness && target.likeness?.answer !== "no") moved.likeness = source.likeness;
  return moved;
}

const asJson = (v) => (typeof v === "string" ? JSON.parse(v) : v);

/**
 * Run the move on `client` (a connected pg client, the owner's). Throws a
 * refusal (`code`, `defect`, `detail`) and writes nothing, or answers
 * `{ from, to, target }` with the target row as committed.
 */
export async function moveResidentInStore(client, { handle, from, to, settleLikeness = false }) {
  const refuse = (r, detail = null) => Object.assign(new Error(r.defect), { code: r.code, defect: r.defect, detail });
  const { rows: [who] } = await client.query("SELECT current_user::text AS u");
  if (who?.u !== "world2_owner") throw refuse(MOVE_ROW_REFUSALS.NOT_OWNER, `connected as ${who?.u ?? "nobody"}`);
  await client.query("BEGIN");
  try {
    const { rows } = await client.query(
      `SELECT slug, residents, accounts, formerly, home_images, to_jsonb(households) -> 'invited_by' AS invited_by,
              ${LIKENESS_STATE_HELD} AS likeness_state_held, to_jsonb(households) -> 'likeness' AS likeness
         FROM households WHERE slug = ANY($1::text[]) ORDER BY slug FOR UPDATE`,
      [[from, to]]);
    const source = rows.find((r) => r.slug === from);
    const target = rows.find((r) => r.slug === to);
    const sourceRes = source?.residents ?? [];
    if (!source || !target || sourceRes.length !== 1 || sourceRes[0] !== handle || (target.residents ?? []).includes(handle))
      throw refuse(MOVE_ROW_REFUSALS.MOVED, `${from}: ${source ? `[${sourceRes.join(", ")}]` : "gone"} · ${to}: ${target ? `[${(target.residents ?? []).join(", ")}]` : "gone"}`);
    // AN INVITATION CREDIT THAT APPEARED AFTER THE PLAN (the review of #985, finding 2): the plan refuses a
    // source carrying one (how a credit moves is a payout ruling), and so does the lock, or the delete below
    // would drop it unruled.
    if (source.invited_by != null)
      throw refuse(MOVE_ROW_REFUSALS.MOVED, `${from} now carries an invitation credit (invited by ${asJson(source.invited_by)?.by ?? "?"})`);
    // LIKENESS STATE, RECHECKED UNDER THE LOCK (Wright 12:43Z): state that arrived after the plan refuses here and
    // rolls back, named by the house alone; its contents are never read.
    if (source.likeness_state_held === true) throw refuse(MOVE_ROW_REFUSALS.LIKENESS_STATE, from);
    if (settleLikeness) {
      // POS-1055, rechecked under the lock: the answer carried is the one the source recorded, and a target with private state is not touched.
      if (asJson(source.likeness)?.answer !== "no") throw refuse(MOVE_ROW_REFUSALS.NO_SOURCE_NO, from);
      if (target.likeness_state_held === true) throw refuse(MOVE_ROW_REFUSALS.TARGET_LIKENESS_STATE, to);
    }
    const after = movedTargetRow({ handle, settleLikeness,
      source: { ...source, accounts: asJson(source.accounts), home_images: asJson(source.home_images), likeness: asJson(source.likeness) },
      target: { ...target, accounts: asJson(target.accounts), home_images: asJson(target.home_images), likeness: asJson(target.likeness) } });
    const up = await client.query(
      `UPDATE households SET residents = $2::text[], accounts = $3::jsonb, formerly = $4::text[], home_images = $5::jsonb${after.likeness !== undefined ? ", likeness = $6::jsonb" : ""}
        WHERE slug = $1 RETURNING slug`,
      [to, after.residents, JSON.stringify(after.accounts), after.formerly, JSON.stringify(after.home_images), ...(after.likeness !== undefined ? [JSON.stringify(after.likeness)] : [])]);
    const del = await client.query(`DELETE FROM households WHERE slug = $1 AND residents = ARRAY[$2]::text[] RETURNING slug`, [from, handle]);
    if (up.rowCount !== 1 || del.rowCount !== 1) throw refuse(MOVE_ROW_REFUSALS.MOVED, `updated ${up.rowCount}, retired ${del.rowCount}`);
    await client.query("COMMIT");
    return { from, to, target: after };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  }
}

// ── A RESIDENT LEAVES A HOUSE THAT KEEPS OTHERS (POS-1162) ──────────────────
//
// The other shape of a move (tools/move-housemate.mjs). `moveResidentInStore` above retires a house whose
// only resident leaves, and carries the source's accounts, its key and its home picture to the target. THIS
// ONE CARRIES NONE OF THAT. Darko, POS-448/a: the five meeps move to the town's household, "their past acts
// staying recorded as Starforge's", so the source row STAYS (no DELETE), nothing goes into the target's
// `formerly` (rows spelled `hh:<source>` stay the source's through the source's own spelling set), and the
// target gains no account of the source's. The ONLY columns written are `residents` and `home_images` on the
// two rows. The resident's own home picture GOES WITH THEM (Wright, POS-1162, 2026-11-26: "carry it with the
// resident, so the public record and the site keep showing it under their new house"): the public printout
// lists a house's pictures only for its current residents (registry-public.mjs § publicHomeImages), so a
// picture left on the source's row would stop showing. It leaves the source's map and joins the target's, as
// `movedTargetRow` carries it for the sole resident; every other resident's picture stays where it is.
//
// Both rows are re-read and locked `FOR UPDATE` (in slug order, so two moves can never wait on each other),
// and the plan's preconditions are judged again against them: the handle is in the source, the source keeps
// at least one other resident, the target stands and does not hold the handle. Each UPDATE matches the exact
// prior array and picture map, so a row that changed between the read and the write moves nothing, and any
// failure rolls the whole transaction back.

/** The two rows' `residents` and `home_images` as they will stand: pure, so the plan and the transaction compute them alike. */
export function movedHousemateRows({ handle, source, target }) {
  const picture = (source.home_images ?? {})[handle];
  const sourcePictures = { ...(source.home_images ?? {}) };
  delete sourcePictures[handle];
  const targetPictures = picture == null ? { ...(target.home_images ?? {}) } : { ...(target.home_images ?? {}), [handle]: picture };
  return {
    source: { residents: (source.residents ?? []).filter((h) => h !== handle), home_images: picture == null ? { ...(source.home_images ?? {}) } : sourcePictures },
    target: { residents: [...(target.residents ?? []), handle], home_images: targetPictures },
  };
}

export async function moveHousemateInStore(client, { handle, from, to }) {
  const refuse = (r, detail = null) => Object.assign(new Error(r.defect), { code: r.code, defect: r.defect, detail });
  const { rows: [who] } = await client.query("SELECT current_user::text AS u");
  if (who?.u !== "world2_owner") throw refuse(MOVE_ROW_REFUSALS.NOT_OWNER, `connected as ${who?.u ?? "nobody"}`);
  await client.query("BEGIN");
  try {
    const { rows } = await client.query(
      "SELECT slug, residents, home_images FROM households WHERE slug = ANY($1::text[]) ORDER BY slug FOR UPDATE", [[from, to]]);
    const source = rows.find((r) => r.slug === from);
    const target = rows.find((r) => r.slug === to);
    const sourceRes = source?.residents ?? [];
    const targetRes = target?.residents ?? [];
    if (from === to || !source || !target || !sourceRes.includes(handle) || sourceRes.length < 2 || targetRes.includes(handle))
      throw refuse(MOVE_ROW_REFUSALS.MOVED, `${from}: ${source ? `[${sourceRes.join(", ")}]` : "gone"} · ${to}: ${target ? `[${targetRes.join(", ")}]` : "gone"}`);
    const sourcePics = asJson(source.home_images) ?? {};
    const targetPics = asJson(target.home_images) ?? {};
    const after = movedHousemateRows({ handle, source: { ...source, home_images: sourcePics }, target: { ...target, home_images: targetPics } });
    const UPDATE = "UPDATE households SET residents = $2::text[], home_images = $3::jsonb"
      + " WHERE slug = $1 AND residents = $4::text[] AND home_images = $5::jsonb RETURNING slug";
    const out = await client.query(UPDATE,
      [from, after.source.residents, JSON.stringify(after.source.home_images), sourceRes, JSON.stringify(sourcePics)]);
    const inn = await client.query(UPDATE,
      [to, after.target.residents, JSON.stringify(after.target.home_images), targetRes, JSON.stringify(targetPics)]);
    if (out.rowCount !== 1 || inn.rowCount !== 1) throw refuse(MOVE_ROW_REFUSALS.MOVED, `updated ${out.rowCount} and ${inn.rowCount} of the two rows`);
    await client.query("COMMIT");
    return { from, to, source: after.source, target: after.target };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  }
}

// ── ONE RESIDENT'S HANDLE MOVES (POS-1908) ──────────────────────────────────
//
// The store's half of tools/rename-resident.mjs, in ONE owner transaction, so
// the authoritative identity is renamed whole or not at all:
//
//   · household_pins: the NEW handle is inserted as a copy of the old pin (the
//     same login and GitHub id, the same `pinned` day, `renamed` and `note`): the
//     same account, nothing re-bound. The OLD pin stays, its `retired` set to the
//     plan's town day and its `renamed_to` to the new handle, the relationship
//     the town's rename tool has always written and the office already prints
//     (registry-public.mjs keeps both). Nothing deletes a pin, so nobody can take
//     the old name.
//   · households: the one household that lists the old handle lists the new one
//     IN ITS PLACE, the same position in `residents`; no other column is written,
//     and no other household is touched.
//
// Every row is re-read and locked `FOR UPDATE` and the plan's preconditions are
// judged again against them: the old pin as the plan read it and not yet
// renamed, the new handle in no pin and no household, the household's residents
// exactly as the plan read them. `recheck(client)` is the caller's own recount of
// everything else the plan read (the footprint), asked inside the same
// transaction; a non-null answer refuses. Each write matches its exact prior
// state, and any failure rolls the whole transaction back.
//
// THE RECOUNT HOLDS THE TABLES IT COUNTS. Row locks on the pin and the household
// do not stop a say, a mark or a key claim being written under the old handle
// while the recount runs: no writer of those kinds locks a pin or household row
// or shares an advisory key with this one. So `lock` names every relation the
// recount reads, and before anything is read the transaction takes them all, and
// the pins and households, IN SHARE ROW EXCLUSIVE MODE: a writer still in flight
// has committed (and is counted) or rolled back, and a new one waits until this
// COMMIT. Plain reads go on. The precedent is static-keys-retire.mjs (POS-604),
// which waits on its one table; this takes many, and rows after them, so it never
// waits while holding any: the LOCK statement and both row reads are NOWAIT,
// tried again until `lockWithinMs` and then refused as busy, so the rename can
// never be half of a deadlock whose victim is a resident's write. A relation the
// store has not taken is skipped.

export const RENAME_ROW_REFUSALS = Object.freeze({
  NOT_OWNER: { code: 403, defect: "the rename writes as the store's owner (world2_owner), and this connection is another role" },
  CHANGED: { code: 409, defect: "the record changed since the plan was read — nothing was written; run the dry run again" },
  BUSY: { code: 503, defect: "writers held the resident's record past the wait — nothing was written; run --apply again" },
});

const PIN_FIELDS = ["login", "gh_id", "pinned", "renamed", "note", "retired", "renamed_to"];
const samePin = (row, pin) => PIN_FIELDS.every((k) => String(row?.[k] ?? "") === String(pin?.[k] ?? ""));
export const RENAME_LOCK_WITHIN_MS = 2000;
const RELATION_RE = /^[a-z_][a-z0-9_]*$/;

export async function renameResidentInStore(client, { from, to, date, pin, household, recheck = null, lock = [], lockWithinMs = RENAME_LOCK_WITHIN_MS }) {
  const refuse = (r, detail = null) => Object.assign(new Error(r.defect), { code: r.code, defect: r.defect, detail });
  const { rows: [who] } = await client.query("SELECT current_user::text AS u");
  if (who?.u !== "world2_owner") throw refuse(RENAME_ROW_REFUSALS.NOT_OWNER, `connected as ${who?.u ?? "nobody"}`);
  const named = [...new Set([...lock, "households", "household_pins"])];
  const odd = named.filter((n) => !RELATION_RE.test(n));
  if (odd.length) throw new Error(`renameResidentInStore: not a relation name: ${odd.join(", ")}`);
  const { rows: held } = await client.query("SELECT n FROM unnest($1::text[]) AS n WHERE to_regclass(n) IS NOT NULL ORDER BY n", [named]);
  const tables = held.map((r) => `"${r.n}"`).join(", ");
  // The tables AND the rows, every lock this transaction takes, are taken NOWAIT inside the one bounded try: a writer that
  // already holds a row (a household mover's FOR UPDATE takes ROW SHARE, which the table mode admits) is never waited on
  // while this holds its tables and so blocks that writer's own UPDATE. A busy row rolls everything back and tries again.
  let pins, houses;
  for (const until = Date.now() + Math.max(0, lockWithinMs); ;) {
    await client.query("BEGIN");
    try {
      await client.query(`LOCK TABLE ${tables} IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      ({ rows: pins } = await client.query(
        "SELECT handle, login, gh_id, pinned, renamed, note, retired, renamed_to FROM household_pins WHERE handle = ANY($1::text[]) ORDER BY handle FOR UPDATE NOWAIT",
        [[from, to]]));
      ({ rows: houses } = await client.query(
        "SELECT slug, residents FROM households WHERE $1 = ANY(residents) OR $2 = ANY(residents) ORDER BY slug FOR UPDATE NOWAIT", [from, to]));
      break;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      if (e?.code !== "55P03") throw e;
      if (Date.now() >= until) throw refuse(RENAME_ROW_REFUSALS.BUSY, `waited ${Math.max(0, lockWithinMs)} ms for ${held.length} tables and the resident's rows`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  try {
    const src = pins.find((r) => r.handle === from);
    if (!src) throw refuse(RENAME_ROW_REFUSALS.CHANGED, `no pin stands at ${from}`);
    if (pins.some((r) => r.handle === to)) throw refuse(RENAME_ROW_REFUSALS.CHANGED, `a pin now stands at ${to}`);
    if (!samePin(src, pin) || src.retired != null || src.renamed_to != null)
      throw refuse(RENAME_ROW_REFUSALS.CHANGED, `the pin at ${from} is not the one the plan read`);
    const house = houses.find((r) => r.slug === household.slug);
    if (houses.length !== 1 || !house || (house.residents ?? []).join("\n") !== (household.residents ?? []).join("\n") || (house.residents ?? []).includes(to))
      throw refuse(RENAME_ROW_REFUSALS.CHANGED, `the households holding ${from} or ${to}: ${houses.map((r) => `${r.slug} [${(r.residents ?? []).join(", ")}]`).join("; ") || "none"}`);
    if (recheck) {
      const why = await recheck(client);
      if (why) throw refuse(RENAME_ROW_REFUSALS.CHANGED, why);
    }
    const residents = house.residents.map((h) => (h === from ? to : h));
    const added = await client.query(
      "INSERT INTO household_pins (handle, login, gh_id, pinned, renamed, note) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (handle) DO NOTHING RETURNING handle",
      [to, src.login, src.gh_id, src.pinned, src.renamed, src.note]);
    const retired = await client.query(
      "UPDATE household_pins SET retired = $2, renamed_to = $3 WHERE handle = $1 AND retired IS NULL AND renamed_to IS NULL RETURNING handle",
      [from, date, to]);
    const moved = await client.query(
      "UPDATE households SET residents = $2::text[] WHERE slug = $1 AND residents = $3::text[] RETURNING slug",
      [household.slug, residents, house.residents]);
    if (added.rowCount !== 1 || retired.rowCount !== 1 || moved.rowCount !== 1)
      throw refuse(RENAME_ROW_REFUSALS.CHANGED, `pinned ${added.rowCount}, retired ${retired.rowCount}, moved ${moved.rowCount}`);
    await client.query("COMMIT");
    return { from, to, date, household: household.slug, residents };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  }
}
