// graph-ingest.mjs — a hydration's rows into the store's graph snapshot, one
// settlement at a time (037/038, POS-270; Wright-ruled 2026-09-30, option A).
//
//   node world2/tools/graph-ingest.mjs --rows <rows.json> [--keep 4] [--dry-run] [--json]
//     PGHOST/PGDATABASE/PGUSER(=law_ingester)/PGPASSWORD, as law-ingest.mjs.
//
// THE HYDRATOR WRITES THE SNAPSHOT ITSELF (world-hydrate.mjs --to-store, POS-270
// lane W item 1), from the rows it built, through `writeGraphSnapshot` below:
// ONE snapshot keyed by (as_of_world, as_of_office), in one transaction, an
// existing snapshot at that key replaced whole, and only the newest `--keep`
// kept. This CLI is the manual path, for the rows a hydration wrote with
// --rows-out. world.db, which it used to read, is retired (lane W 3b).
//
// A FAILED-stamped hydration is refused, never copied. A snapshot of a store
// that said it was broken would be a broken store with a better address.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { FULL_RUN_HOURS, sealTooNearADeploy } from "./unchanged-seal.mjs";

/** The snapshot's key and the rows beneath it, from a hydration's tables. */
export function graphSnapshotFromTables(tables) {
  const meta = Object.fromEntries(tables.meta.map((r) => [r.key, r.value]));
  const status = String(meta.hydration_status ?? "");
  if (status !== "OK") throw new Error(`the world store is stamped "${status || "(none)"}" — only an OK hydration is copied into the store`);
  const tagSha = meta.as_of_world || null;
  const officeSha = meta.as_of_office || null;
  if (!tagSha) throw new Error("the world store names no as_of_world — no settlement to key the snapshot by");
  if (!officeSha) throw new Error("the world store names no as_of_office — the code nodes' source is unknown, and it is half the key");
  const n = /^S(\d+)$/.exec(String(meta.as_of_settlement ?? ""))?.[1];
  return { tagSha, officeSha, settlement: n == null ? null : Number(n), tables };
}

// The columns each table carries, in world.db's own order. `ord` is written
// for the tables whose file order is their rowid (text primary keys), so the
// store hands them back in the order the graph was built in.
const COLUMNS = {
  world_graph_meta: ["ord", "key", "value"],
  world_graph_nodes: ["ord", "id", "kind", "subkind", "tier", "by", "at_x", "at_y", "extent_w", "extent_h", "props"],
  world_graph_edges: ["seq", "src", "dst", "type", "props", "born_at"],
  world_graph_geometry: ["seq", "mark_id", "at_x", "at_y", "extent_w", "extent_h", "valid_from_iso", "valid_to_iso", "sha", "path", "subject", "authored_iso", "change"],
  world_graph_lints: ["ord", "lint", "verdict", "headline", "evidence", "hydrated_at", "as_of_world"],
  world_graph_events: ["seq", "at", "actor", "type", "payload"],
};
const SOURCE = {
  world_graph_meta: "meta", world_graph_nodes: "nodes", world_graph_edges: "edges",
  world_graph_geometry: "geometryVersions", world_graph_lints: "lintFindings", world_graph_events: "events",
};

/** Rows for one table, `ord` filled from the file's order. */
function rowsFor(table, tables) {
  return tables[SOURCE[table]].map((r, i) => COLUMNS[table].map((c) => (c === "ord" ? i : r[c] ?? null)));
}

// ── THE SEAL: an unchanged snapshot is left alone (POS-1522) ─────────────────
//
// The keeping tick hydrates every fifteen minutes and the key, (the newest
// blessing, the office release), moves about twice a day. Until the Clocks
// campaign every tick re-derived the whole graph and replaced the snapshot it
// had written the tick before. `world-hydrate.mjs --to-store --seal <file>` now
// asks `graphHeld` first, before it parses a single mark, and writes nothing when
// the store already holds what it would write (world2/tools/unchanged-seal.mjs
// carries the doctrine; world-hydrate.mjs § THE UNCHANGED WORLD says what "would
// write" leaves out).
//
// The seal is the store's own count and digest of every row under one key, table
// by table: each row whole, as text, in the order the office reads the table.
// `writeGraphSnapshot` asks it inside the transaction that wrote the rows.
const SEAL_ORDER = {
  world_graph_meta: 'ord, key COLLATE "C"', world_graph_nodes: 'ord, id COLLATE "C"', world_graph_edges: "seq",
  world_graph_geometry: "seq", world_graph_lints: 'ord, lint COLLATE "C"', world_graph_events: "seq",
};
const GRAPH_SEAL_SQL = Object.keys(SEAL_ORDER).map((t) =>
  `SELECT '${t}' AS t, count(*)::int AS rows, md5(coalesce(string_agg(md5(r::text), '' ORDER BY ${SEAL_ORDER[t]}), '')) AS digest
     FROM ${t} r WHERE tag_sha = $1 AND office_sha = $2`).join("\nUNION ALL\n");

/** `{ <table>: { rows, digest } }` for the snapshot at one key, read at one instant. */
export async function graphSealOf(client, tagSha, officeSha) {
  const { rows } = await client.query(GRAPH_SEAL_SQL, [tagSha, officeSha]);
  return Object.fromEntries(rows.map((r) => [r.t, { rows: r.rows, digest: r.digest }]));
}

/**
 * Does the store already hold the snapshot a hydration at this key would write?
 * ALL of: the seal is for this key; its run started clear of a deploy (`landedMs`:
 * when the office's release last landed on disk, unchanged-seal.mjs § THE DEPLOY
 * WINDOW); the key is the store's NEWEST snapshot, by
 * the order the office loads in (so a snapshot the office would not load is
 * rewritten, and becomes the newest); its settlement is the seal's; every stamp
 * in `stamps` (what the hydration writes from outside the tag's tree, as meta
 * key -> value) is what the snapshot's meta says now; every table's count and
 * digest are the seal's; and it was built less than `maxAgeHours` ago.
 * Read-only by construction: one READ ONLY transaction, so every answer is of
 * one instant and Postgres itself refuses a write.
 * -> `{ held: true, built_at, rows }` or `{ held: false, why }`.
 */
export async function graphHeld(client, { tagSha, officeSha, stamps = {}, seal, landedMs, maxAgeHours = FULL_RUN_HOURS }) {
  const no = (why) => ({ held: false, why });
  if (!seal) return no("there is no seal, so nothing says which rows this hydration last wrote");
  if (seal.tag_sha !== tagSha || seal.office_sha !== officeSha) {
    return no(`the seal is for world ${String(seal.tag_sha).slice(0, 12)} · office ${String(seal.office_sha).slice(0, 12)}, not ${tagSha.slice(0, 12)} · ${officeSha.slice(0, 12)}`);
  }
  const nearADeploy = sealTooNearADeploy(seal, landedMs);
  if (nearADeploy) return no(nearADeploy);
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const at = [tagSha, officeSha];
    const { rows: [pin] } = await client.query(
      `SELECT tag_sha, office_sha, settlement, built_at, built_at < now() - $1::int * interval '1 hour' AS due
         FROM world_graphs ORDER BY settlement DESC NULLS LAST, built_at DESC LIMIT 1`, [maxAgeHours]);
    if (!pin || pin.tag_sha !== tagSha || pin.office_sha !== officeSha) return no("this key is not the store's newest snapshot, the one the office loads");
    if ((pin.settlement ?? null) !== (seal.settlement ?? null)) return no(`the snapshot is filed under settlement ${pin.settlement ?? "(none)"} and the sealed write filed it under ${seal.settlement ?? "(none)"}`);
    const meta = Object.fromEntries((await client.query(
      "SELECT key, value FROM world_graph_meta WHERE tag_sha = $1 AND office_sha = $2 AND key = ANY($3)", [...at, Object.keys(stamps)])).rows.map((r) => [r.key, r.value]));
    for (const [key, value] of Object.entries(stamps)) {
      if (meta[key] !== value) return no(`meta.${key} would be ${JSON.stringify(value)} and the snapshot says ${JSON.stringify(meta[key] ?? null)}`);
    }
    const now = await graphSealOf(client, tagSha, officeSha);
    for (const t of Object.keys(SEAL_ORDER)) {
      if (now[t]?.rows !== seal.tables?.[t]?.rows || now[t]?.digest !== seal.tables?.[t]?.digest) {
        return no(`${t} holds ${now[t]?.rows} rows (digest ${now[t]?.digest}) and the sealed write left ${seal.tables?.[t]?.rows} (digest ${seal.tables?.[t]?.digest})`);
      }
    }
    if (pin.due) return no(`the snapshot was built ${new Date(pin.built_at).toISOString()}, more than ${maxAgeHours} hours ago`);
    return { held: true, built_at: new Date(pin.built_at).toISOString(), rows: Object.fromEntries(Object.keys(SEAL_ORDER).map((t) => [t, now[t].rows])) };
  } finally {
    try { await client.query("ROLLBACK"); } catch { /* the connection is gone; nothing was open to write */ }
  }
}

/**
 * Write one snapshot, replacing any at its key, and keep the newest `keep`.
 * `client.query(sql, params)`: a pg client or PGlite. The caller's client is
 * put in ONE transaction here. `seal: true` also answers the written rows'
 * seal (§ THE SEAL), asked behind a savepoint: a store that will not answer
 * costs the seal, never the snapshot.
 */
export async function writeGraphSnapshot(client, snap, { keep = 4, batch = 400, seal = false } = {}) {
  const { tagSha, officeSha, settlement, tables } = snap;
  await client.query("BEGIN");
  try {
    await client.query("DELETE FROM world_graphs WHERE tag_sha = $1 AND office_sha = $2", [tagSha, officeSha]);
    await client.query("INSERT INTO world_graphs (tag_sha, office_sha, settlement) VALUES ($1, $2, $3)", [tagSha, officeSha, settlement]);
    const counts = {};
    for (const table of Object.keys(COLUMNS)) {
      const cols = ["tag_sha", "office_sha", ...COLUMNS[table]];
      const rows = rowsFor(table, tables);
      counts[table] = rows.length;
      for (let i = 0; i < rows.length; i += batch) {
        const chunk = rows.slice(i, i + batch);
        const params = [];
        const values = chunk.map((r) => {
          const row = [tagSha, officeSha, ...r];
          const at = params.length;
          params.push(...row);
          return `(${row.map((_, j) => `$${at + j + 1}`).join(", ")})`;
        });
        await client.query(`INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES ${values.join(", ")}`, params);
      }
    }
    // The kept few: the newest by settlement, then by build. CASCADE takes the rows.
    const { rows: stale } = await client.query(
      `SELECT tag_sha, office_sha FROM world_graphs
        ORDER BY settlement DESC NULLS LAST, built_at DESC OFFSET $1`, [keep]);
    for (const s of stale) await client.query("DELETE FROM world_graphs WHERE tag_sha = $1 AND office_sha = $2", [s.tag_sha, s.office_sha]);
    let sealed = null;
    if (seal) {
      await client.query("SAVEPOINT seal");
      try { sealed = await graphSealOf(client, tagSha, officeSha); await client.query("RELEASE SAVEPOINT seal"); }
      catch { await client.query("ROLLBACK TO SAVEPOINT seal"); }
    }
    await client.query("COMMIT");
    return { tag_sha: tagSha, office_sha: officeSha, settlement, counts, dropped: stale.length, ...(sealed ? { seal: sealed } : {}) };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* the connection is gone; nothing committed */ }
    throw e;
  }
}

/**
 * The newest snapshot's lint verdicts, for the hydrator's delta when there is no
 * file to compare against. `{ as_of_world, hydrated_at, findings }` in the shape
 * the hydrator reports its lint delta against, or null with no snapshot.
 */
export async function previousGraphLints(client) {
  const { rows: [pin] } = await client.query(
    `SELECT tag_sha, office_sha FROM world_graphs ORDER BY settlement DESC NULLS LAST, built_at DESC LIMIT 1`);
  if (!pin) return null;
  const at = [pin.tag_sha, pin.office_sha];
  const meta = Object.fromEntries((await client.query(
    "SELECT key, value FROM world_graph_meta WHERE tag_sha = $1 AND office_sha = $2 AND key IN ('as_of_world', 'hydrated_at')", at)).rows.map((r) => [r.key, r.value]));
  const findings = (await client.query(
    "SELECT lint, verdict, headline FROM world_graph_lints WHERE tag_sha = $1 AND office_sha = $2 ORDER BY ord", at)).rows;
  return { as_of_world: meta.as_of_world ?? null, hydrated_at: meta.hydrated_at ?? null, findings };
}

const argOf = (name) => { const i = process.argv.indexOf(name); return i !== -1 ? process.argv[i + 1] : null; };
const flag = (name) => process.argv.includes(name);

async function main() {
  // The manual path: a hydration's rows (world-hydrate.mjs --rows-out). world.db
  // is retired (POS-270 lane W 3b); the tick writes the store itself (--to-store).
  const rowsPath = argOf("--rows");
  if (!rowsPath) {
    console.error("usage: graph-ingest.mjs --rows <rows.json> [--keep 4] [--dry-run] [--json]");
    process.exit(2);
  }
  const snap = graphSnapshotFromTables(JSON.parse(readFileSync(rowsPath, "utf8")));
  const census = Object.fromEntries(Object.entries(SOURCE).map(([t, k]) => [t, snap.tables[k].length]));
  if (flag("--dry-run")) {
    const out = { dry_run: true, tag_sha: snap.tagSha, office_sha: snap.officeSha, settlement: snap.settlement, counts: census };
    console.log(flag("--json") ? JSON.stringify(out, null, 2) : `dry-run · S${snap.settlement ?? "?"} ${snap.tagSha.slice(0, 12)} · office ${snap.officeSha.slice(0, 12)}\n  ${JSON.stringify(census)}`);
    return;
  }
  const { default: pg } = await import("pg");
  const client = new pg.Client();               // PGHOST/PGDATABASE/PGUSER/PGPASSWORD
  await client.connect();
  let out;
  try { out = await writeGraphSnapshot(client, snap, { keep: Number(argOf("--keep") ?? 4) }); }
  finally { await client.end(); }
  console.log(flag("--json") ? JSON.stringify(out, null, 2)
    : `ingested the world graph · S${out.settlement ?? "?"} ${out.tag_sha.slice(0, 12)} · office ${out.office_sha.slice(0, 12)}\n  ${JSON.stringify(out.counts)} · dropped ${out.dropped}`);
}

// The entry guard, as law-ingest.mjs's (the junction lesson).
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) {
  main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
}
