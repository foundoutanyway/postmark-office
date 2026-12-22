#!/usr/bin/env node
// law-ingest.mjs — the `law_ingester` pen, repo → DB, mechanical.
//
// THE LAW THIS IMPLEMENTS (gold plan postmark-world-2.md § 3, anti-rebake rule 2,
// pen 3), verbatim:
//
//   "`law_ingester` (REPLACED `review_publisher`, Keemin-ruled 2026-08-28: law is
//    REPO-FIRST, exported to DB — never authored in the DB): a MECHANICAL sync
//    fired on a law merge — parses LOGOS/class marks into `law_projection`,
//    stamping every row with the law commit sha. No judgment, no schedule."
//
// ── THE STATELESS CONTRACT (gold § 2, the git-facing reuse line) ─────────────
//
//   "The two new sync jobs (law_ingester, snapshot_exporter) are built small and
//    STATELESS — GitHub-API commits or fresh shallow clone per run, discarded
//    after; NO long-lived clones on the box, which makes the month's entire
//    clone-pathology class (wedged rebases, ownership poisonings, stash/upstream
//    traps, ff-freezes) unrepresentable."
//
// So this tool:
//   · takes a checkout path as an ARGUMENT — it does not own, create, fetch,
//     rebase, or clean one;
//   · NEVER writes to that checkout, and never runs a git command that mutates
//     it (the only git it runs is `rev-parse HEAD`, to check the caller's `--sha`);
//   · keeps NO state between runs — every run that writes is a full re-derivation
//     of one sha, and re-running the same sha is a no-op by construction (DELETE
//     then INSERT inside one transaction). The one thing a caller may hand it is
//     a SEAL path (`--seal`, § THE SEAL below): the caller's file, as the checkout
//     is the caller's, and never an input to a derivation.
//
// The caller supplies a fresh or pinned checkout and disposes of it. That is the
// whole of the seam: if the checkout is wrong, the `--sha` guard refuses; if the
// DB is wrong, the standing falsifier (falsifier-projection-equality.mjs) reds.
//
// ── REUSE, NOT RE-IMPLEMENTATION (gold § 2: "reuse the READERS") ─────────────
//
// Every parse below is the world repo's OWN proven parser, imported live out of
// the checkout that is being ingested — so the projection is by construction
// derived by the same code the lint, the fold and the hydrator use, at the sha
// being ingested. Nothing here re-implements a parse:
//
//   loadMarks / parseRecord   world  tools/marks-fold.mjs   the marks register reader
//                                    (world-hydrate.mjs imports the identical pair)
//   termsAt / entryLawOf      world  tools/enter-exit.mjs   the threshold entry law
//   actionEntriesOf           office src/world-store.mjs    what a class GRANTS —
//                                    the door's own reader, so the projection says
//                                    exactly what the door says (a static in-repo
//                                    import; this file ships in the office)
//
// The ONE exception is documented at `isClassDeclaration` below, which the world
// keeps private to its lint. It is vendored as four lines with its source named.
//
// ── USAGE ───────────────────────────────────────────────────────────────────
//
//   PGHOST=localhost PGDATABASE=world2_dev PGUSER=law_ingester PGPASSWORD=… \
//     node world2/tools/law-ingest.mjs --law-repo /tmp/world-at-sha --sha <sha>
//
//   --dry-run   derive and print the row census; touch no database
//   --json      machine-readable summary on stdout
//   --seal <f>  leave an unchanged store alone (§ THE SEAL): when the store already
//               holds exactly the rows this pen last wrote for this sha, with the
//               pin on it, derive nothing and write nothing; after a write, leave
//               the seal at <f>. Without it every run rewrites, as it always did.
//   --force     with --seal: rewrite in full without asking the seal
//
//   node world2/tools/law-ingest.mjs --holds <sha> --seal <f>
//               the same question with no checkout at all, for a caller that
//               would rather not refresh one: exit 0 the store holds <sha>'s law
//               (nothing to do) · 3 it is to be written · 1 could not ask

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

import { actionEntriesOf, OFFICE_ROOT } from "../../src/world-store.mjs";
import { FULL_RUN_HOURS, officeNow, readSeal, runStartedAt, sealTooNearADeploy, writeSeal } from "./unchanged-seal.mjs";
import { classNodeNameOf, dialsOfClassNode, extendsFromMarks, isSited, kindFieldOf, propertyParentId } from "../../src/world-grants.mjs"; // the kind rung (LOGOS v2, O1)

export const LAW_REPO_KEY = "world-law"; // projection_heads.repo for this pen

// ── the checkout's own parsers, imported from the checkout ───────────────────
// A dynamic import off a path argument is what makes "reuse the readers" literal
// rather than aspirational: the code that parses sha X is the code that shipped
// at sha X. A cross-repo static import is impossible (different package roots),
// and a copy would be a twin that drifts silently — the exact failure class the
// gold plan's rule 5 exists to forbid.
const toolUrl = (repo, file) => pathToFileURL(join(resolve(repo), "tools", file)).href;

async function readersOf(lawRepo) {
  // TWO-NAME FALLBACK (the rename-orphans class, 4th instance, found by the
  // seed jetto 2026-08-28): the entry-law reader was tools/thresholds.mjs until
  // world e14a0bd7 renamed it tools/enter-exit.mjs — AFTER the frozen
  // sandbox/seed tag (52c281b8). Both export the same termsAt/entryLawOf.
  // "Import the reader from the checkout" is only sha-portable as far back as
  // the reader's name goes, so a historical sha gets the name of its own day.
  const entryLawReader = async () => {
    try { return await import(toolUrl(lawRepo, "enter-exit.mjs")); }
    catch (err) {
      if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err;
      return import(toolUrl(lawRepo, "thresholds.mjs"));
    }
  };
  const [fold, enterExit] = await Promise.all([
    import(toolUrl(lawRepo, "marks-fold.mjs")),
    entryLawReader(),
  ]);
  return { loadMarks: fold.loadMarks, termsAt: enterExit.termsAt, entryLawOf: enterExit.entryLawOf,
    lossyValues: fold.lossyValues, lossyMessage: fold.lossyMessage };
}

// ── the ONE vendored predicate ───────────────────────────────────────────────
//
// VENDOR SHIM. Source: postmark-town/postmark-world `tools/mark-lint.mjs` lines
// 114–124 at world commit c701988f9ff937661297a8acc87a48925ba3b37f (blob
// 68b1e35a67522cb03488cd8d8b940231d769f0c5), where it is `standsInTheWorks` +
// `isClassDeclaration`. The world does not export it — it is a `const` inside a
// CLI module that loads the whole marks tree at import — so it cannot be reached
// the way the other readers are, and this is the four-line copy the gold plan's
// reuse line allows with its source named.
//
// The law it encodes (LOGOS/classes.md § Instantiation, as the lint states it):
// a class-carrying mark standing in the Keeping Works DECLARES its class;
// anywhere else it is an INSTANCE. Ancestry-walked, never direct parent — a
// definition nested under another class mark (household/human) is still of the
// works. The hydrator draws the identical line at its `standsInWorks`.
//
// IF THIS DRIFTS: the equality falsifier will NOT catch it (falsifier and
// ingester share this function by design, so it can only catch DB drift). What
// catches it is the world's own lint disagreeing with this projection about the
// roster — a cross-check worth owning when the class roster next changes shape.
const KEEPING_WORKS_ID = "the-town/the-keeping-works";
const standsInTheWorks = (rec, byId) => {
  let cur = rec, hops = 0;
  while (cur && hops++ < 64) {
    if (cur.id === KEEPING_WORKS_ID) return true;
    cur = cur._parentMarkId ? byId.get(cur._parentMarkId) : null;
  }
  return false;
};
// In either form (LOGOS v2, O1): the old form names the class in `class:`; the
// new form is `kind: class` and names it by its own slug (ruled 16:02).
const isClassDeclaration = (m, byId) =>
  m.by === "the-town" && m.tier === "constitution" && (m.class !== undefined || kindFieldOf(m) === "class")
  && classNodeNameOf(m) != null && standsInTheWorks(m, byId);

// A mark record carries `_dir` as an ABSOLUTE path on the machine that parsed it.
// Left in `data` it would make the projection machine-dependent — two honest
// ingests of the same sha from two checkouts would compare unequal, and the
// standing falsifier would red on a difference that is not drift. So `_dir` is
// dropped from `data` and its repo-relative form becomes the `path` COLUMN,
// which is the column's whole job. Everything else the parser produced rides
// through untouched (the brief's rule: `data` is the parser's own output).
const relPath = (repo, abs) => relative(resolve(repo), abs).replace(/\\/g, "/");
// ONE SPELLING OF `ambient`, NORMALISED AT THE PEN (2026-09-04, the B2 lane's
// finding, taken as the runbook's own item). The world's loader
// (marks-fold.mjs § parseRecord) "coerces objects, arrays and numbers but has
// NO boolean case", so `ambient: true` in a class mark reaches here as the
// STRING "true"; the sqlite hydrator normalises it (world-hydrate.mjs:457) and
// this ingester did not, so `nodes` held a boolean and `law_projection` held a
// string, and the first cut of the 2.0 apex read every ambient class as
// non-ambient. The hydrator's own pair, applied once, here — never truthiness:
// `1`, `"yes"`, `"TRUE"` stay what they were, because one spelling is the rule.
/**
 * HOUSEHOLD KEY → GITHUB LOGIN, where the registry actually states one.
 *
 * `WORLD/households.json`'s `logins` map is keyed by LOGIN and valued by
 * HOUSEHOLD KEY. Inverting it reaches a handle's login, which is what an
 * identity row wants. Two things make that inversion unsound, and both resolve
 * to NULL rather than to a pick, because a fabricated identity in the law store
 * is worse than a missing one.
 *
 * 1. SEVERAL LOGINS ON ONE KEY. A household aggregates a human's agents, so two
 *    logins on one key make "this handle's login" a guess. (Measured against the
 *    live file 2026-08-28: 0 of 73 keys carried more than one, so this guard
 *    changed nothing then and forecloses the drift.)
 *
 * 2. A KEY WHOSE ONE "LOGIN" IS NOT A LOGIN — added 2026-09-09, and it is not
 *    hypothetical. Since that day the export deliberately binds more than
 *    logins: every household key no login binds is planted in this same map
 *    under THE SKETCHBOOK NAME the key carries, so the authorship wall can read
 *    a branch name through it (tools/world-households-export.mjs § THE SECOND
 *    KEY). So `logins` now holds rows like `"cadaeic.space" -> "hh:cadaeic.space"`,
 *    and inverting them hands back a house's name as somebody's GitHub login.
 *    Measured against the refreshed registry: EIGHT handles — argos, arky,
 *    errant, nfh, solin-sunraven, vertas-marginalia, yuanqu, zeno-at-the-seam.
 *
 * ONLY `gh:<digits>` KEYS ARE READ HERE. Their binding came from the town's own
 * pins file, so it is a login by provenance. `login:<name>` keys are a login by
 * construction too, but the caller reads those straight off the key and never
 * needs this map. Every other shape — `hh:<house>`, `solo:<handle>` — is a
 * sketchbook name, and gets nothing.
 */
export function githubLoginByHouseholdKey(logins) {
  const byKey = new Map();
  for (const [login, key] of Object.entries(logins ?? {})) {
    const k = String(key);
    if (!/^gh:\d+$/.test(k)) continue;      // not a credential key → not a login
    byKey.set(k, [...(byKey.get(k) ?? []), String(login)]);
  }
  return new Map([...byKey].filter(([, v]) => v.length === 1).map(([k, v]) => [k, v[0]]));
}

export const recordData = (rec) => {
  const { _dir, ...rest } = rec;
  if (Object.prototype.hasOwnProperty.call(rest, "ambient")) {
    rest.ambient = rest.ambient === true || rest.ambient === "true" ? true
      : rest.ambient === false || rest.ambient === "false" ? false
      : rest.ambient;
  }
  return rest;
};

// THE STORAGE ROUND-TRIP, APPLIED AT DERIVATION. Every row's `data` goes through
// this before it is either stored or compared, so what the deriver returns is
// exactly what `jsonb` will hold — one value, not two shapes of one value.
//
// This is not tidiness; it is what makes the equality falsifier's question
// answerable. `JSON.stringify` DROPS a key whose value is `undefined`, and a
// mark record has several (`_explicitParent` on any mark that authored no
// parent; both members of `_stray` on any mark that carried no legacy field).
// So the in-memory row had keys the stored row did not, and the standing
// falsifier's FIRST run against the live dev DB reported 129 class rows as
// drift — every one a false alarm about a difference the database never had a
// choice about. A guard whose first real firing is a false positive is a guard
// people turn off, so the asymmetry is removed at the source rather than
// papered over in the comparator.
const jsonSafe = (v) => JSON.parse(JSON.stringify(v ?? null));

/**
 * Derive every `law_projection` row for one checkout.
 *
 * `identities` IS NO LONGER DERIVED HERE (POS-350, 055): it is a VIEW over the
 * store's registry (`households` / `household_pins`), and this pen does not
 * write it. The roster rows below stay: they are law_projection's record of
 * what the world repo's WORLD/households.json says, read by the sweep's era
 * until POS-337 E.
 *
 * PURE with respect to the checkout and the database: it reads files and returns
 * rows. Both the ingester and the standing falsifier call THIS — one derivation,
 * so an equality check can only ever be about the database, never about two
 * parsers that fell out of step.
 *
 * Rows come back sorted by (kind, key) so any two runs produce byte-identical
 * order, which is what lets the falsifier diff positionally and cheaply.
 */
export async function deriveLaw({ lawRepo }) {
  const repo = resolve(lawRepo);
  const { loadMarks, termsAt, lossyValues, lossyMessage } = await readersOf(repo);

  const marksDir = join(repo, "WORLD", "marks");
  if (!existsSync(marksDir)) throw new Error(`no WORLD/marks under ${repo} — is this a world-law checkout?`);
  const marks = loadMarks(marksDir);
  const byId = new Map(marks.map((m) => [m.id, m]));

  const rows = [];
  const push = (kind, path, key, data) => rows.push({ kind, path, key, data: jsonSafe(data) });

  // ── kind: class ────────────────────────────────────────────────────────────
  // One row per class the law DECLARES, keyed by the class name, carrying the
  // whole record the world's own loader built (dials, implements, actions,
  // extends, version, body — the fields that make a class mark law).
  const declarations = marks.filter((m) => isClassDeclaration(m, byId));
  // A class's DIALS are its property nodes first, its old `dials:` second (LOGOS
  // v2, W1 G3/G5), so the row carries the one merged map and every reader of a
  // class row's `dials` reads a dial in either form.
  const childrenOf = new Map();
  for (const m of marks) if (m._parentMarkId) { if (!childrenOf.has(m._parentMarkId)) childrenOf.set(m._parentMarkId, []); childrenOf.get(m._parentMarkId).push(m); }
  for (const m of declarations) {
    const data = recordData(m);
    // THE FILE'S OWN DIALS, KEPT BESIDE THE MERGE (POS-704). `dials` below is the
    // merge every live reader asks for; a class node's own frontmatter `dials:`
    // (absent on a W2 class) rides under its own key, written only when the file
    // has the line, so the store fold rebuilds the record the loader built.
    if (data.dials !== undefined) data._fileDials = data.dials;
    const dials = dialsOfClassNode(m, childrenOf.get(m.id));
    if (dials) data.dials = dials;
    push("class", relPath(repo, join(m._dir, "mark.md")), String(classNodeNameOf(m)), data);
  }

  // ── kind: grant ────────────────────────────────────────────────────────────
  // "everything a class grants IS an action" (world-hydrate.mjs § the class
  // fields, on the 2026-08-15 rename of `affordances:` to `actions:`). A grant
  // is the (class, action) PAIR, which is why the pair is the row's key.
  //
  // READ BY THE DOOR'S OWN READER. An `actions:` entry is an OBJECT in the live
  // law — `{"action": "say", "residue": "the-town/say"}` — and the first cut of
  // this file assumed a bare string, which stringified twelve of resident's
  // grants to `[object Object]` and collided on the primary key. The fix is not
  // a better guess at the shape: it is `actionEntriesOf`, the office's ONE reader
  // of that field (src/world-store.mjs), which also carries the `for:` actor kind
  // ("`for:` absent means resident — today's intent made explicit, never a
  // guess") and reads both the pre- and post-rename spellings.
  //
  // A consequence worth stating: an entry the door cannot read — a legacy bare
  // string — yields NO grant here, because it grants nothing at the door either.
  // The projection says what the door says, including where the door says
  // nothing.
  for (const m of declarations) {
    const path = relPath(repo, join(m._dir, "mark.md"));
    for (const entry of actionEntriesOf({ props: m })) {
      push("grant", path, grantKey(classNodeNameOf(m), entry),
        { class: String(classNodeNameOf(m)), ...entry, from: m.id });
    }
  }

  // ── kind: predicate ────────────────────────────────────────────────────────
  // A class's PREDICATE CHILDREN (POS-270, 2026-09-27). classes.md § the seam:
  // "Every dial is a predicate ... a number the law carries rides a predicate
  // child, never a frontmatter JSON". Say's and the doorstep's dials live there
  // since 2026-08-22, and the office's `dialNumber` reads them FIRST — so a
  // class read from this projection that carried only the class mark would
  // answer say's earshot from the fallback. Measured at S83: 51 of 155 classes
  // carry predicate children; every frontmatter `dials` already agrees.
  //
  // The same relation world-hydrate.mjs draws as a `describes` edge: a
  // non-geometric mark nested under the class mark (its `_parentMarkId`, the
  // loader's own), carrying a `slot`. `id` rides so `dialNode` can point at the
  // node, not guess it.
  //
  // KEYED BY (class, slot, id), NOT (class, slot): two children may name one
  // slot (the suite's own world carries vehicle/aboard twice), and a coarser key
  // would make this pen THROW on that world — the clearing's rulebook held
  // hostage by a duplicate dial. world.db answers such a pair by row order — the
  // LAST for classPredicates, the FIRST for dialNode's `LIMIT 1` — and `ord`
  // (the loader's order, which is the order the hydrator writes its edges in)
  // lets law-classes.mjs answer the same way.
  const lineage = extendsFromMarks(marks);
  const isGeometric = (m) => isSited(m, lineage);
  const classOfId = new Map(declarations.map((m) => [m.id, String(classNodeNameOf(m))]));
  marks.forEach((m, ord) => {
    const klass = classOfId.get(m._parentMarkId);
    if (klass === undefined || isGeometric(m) || m.slot === undefined || m.slot === null) return;
    push("predicate", relPath(repo, join(m._dir, "mark.md")), `${klass}/${m.slot}/${m.id}`,
      { class: klass, slot: m.slot, value: m.value ?? null, id: m.id, ord });
  });

  // ── kind: property ─────────────────────────────────────────────────────────
  // A class's PROPERTY NODES (LOGOS v2, lane O1; classes.md § Property: "The
  // four fields of a property are fixed … a name, a tier, a default and a
  // body", and "A property may have child properties, each with its own tier").
  // A `kind: property` mark filed under its class node is the class's own, and
  // properties nest: one filed under a property node is that property's child,
  // to any depth (holder → capacity → min, max; holder → open). The row names
  // its class, its own name and its immediate parent property's name.
  // KEYED BY (class, the names down from the class): a class states each once.
  const propName = (m) => String(m.name ?? m.slug ?? String(m.id).split("/").pop());
  marks.forEach((m, ord) => {
    if (kindFieldOf(m) !== "property") return;
    // the parent is `of:` when the node names one (W1's flat layout), else its directory parent
    const path = [propName(m)];
    let up = byId.get(propertyParentId(m)), hops = 0;
    while (up && kindFieldOf(up) === "property" && hops++ < 16) { path.unshift(propName(up)); up = byId.get(propertyParentId(up)); }
    const klass = up ? classOfId.get(up.id) : undefined;
    if (klass === undefined) return;
    push("property", relPath(repo, join(m._dir, "mark.md")), `${klass}/${path.join("/")}`,
      { class: klass, parent: path.length > 1 ? path[path.length - 2] : null, name: path[path.length - 1], tier: m.tier ?? null, default: m.default ?? null, id: m.id, ord });
  });

  // ── kind: threshold ────────────────────────────────────────────────────────
  // The entry law a mark answers at its threshold — `termsAt` is the world's own
  // reader and its return value IS the row's data ("what a walker reads AT the
  // threshold, before he crosses"). A mark that writes no `entry:` has no entry
  // law and answers the town's standing default, so it gets no row: law is an
  // exceptions ledger (enter-exit.mjs, atom 10), and a projection that spelled
  // out every silent mark's default would be asserting law nobody wrote.
  for (const m of marks) {
    const terms = termsAt(m);
    if (!terms) continue;
    push("threshold", relPath(repo, join(m._dir, "mark.md")), String(m.id), terms);
  }

  // ── kind: skeleton ─────────────────────────────────────────────────────────
  // "WORLD/skeleton.json (the map is law)" — census.md decision 1. One row per
  // TOP-LEVEL KEY of the document, so the rows use the document's own vocabulary
  // and nothing is invented; the whole file reassembles by building an object
  // from the rows, exactly and losslessly. Per-feature rows were considered and
  // refused: the real consumer (marks-fold's `fold({ terrain })`) wants the whole
  // document, so splitting `features` would be a normal form no reader asked for.
  const skeletonPath = join(repo, "WORLD", "skeleton.json");
  if (existsSync(skeletonPath)) {
    const skeleton = JSON.parse(readFileSync(skeletonPath, "utf8"));
    for (const [key, value] of Object.entries(skeleton)) {
      push("skeleton", "WORLD/skeleton.json", key, value);
    }
  }

  // ── kind: roster ───────────────────────────────────────────────────────────
  // "WORLD/households.json (roster is REVIEW-class)" — census.md decision 1. One
  // row per handle, carrying the file's own two statements about it: its
  // household key and its GitHub login where the file records one.
  const householdsPath = join(repo, "WORLD", "households.json");
  if (existsSync(householdsPath)) {
    const doc = JSON.parse(readFileSync(householdsPath, "utf8"));
    const households = doc.households ?? {};
    const logins = doc.logins ?? {};
    // `logins` is keyed by LOGIN and valued by HOUSEHOLD KEY — the file's own
    // shape. Inverting it reaches a handle's login, which is what an identity row
    // wants, but the inversion is only sound while a household key has exactly
    // ONE login: a household aggregates a human's agents, so two logins on one
    // key would make "this handle's login" a guess, and picking the first would
    // be a fabrication indistinguishable from a fact. Ambiguity therefore
    // resolves to null, not to an arbitrary pick. (Verified against the live
    // file 2026-08-28: 0 of 73 household keys carry more than one login, so this
    // guard changes nothing today and forecloses the drift.)
    //
    // ── AND THE SECOND GUARD: A KEY WHOSE ONE "LOGIN" IS NOT A LOGIN ──────────
    //                                                            (2026-09-09)
    //
    // The guard above asks whether a key carries SEVERAL logins. It never asked
    // whether the one it carries is a login at all, and since 2026-09-09 the
    // export deliberately binds more than logins: every household key no login
    // binds is planted in this same map under THE SKETCHBOOK NAME that key
    // carries, so the authorship wall can read a branch name through it
    // (tools/world-households-export.mjs § THE SECOND KEY).
    //
    // So `logins` now contains rows like `"cadaeic.space" -> "hh:cadaeic.space"`,
    // and inverting them yields a household key whose "login" is a house's name.
    // Measured against the refreshed registry: EIGHT handles — argos, arky,
    // errant, nfh, solin-sunraven, vertas-marginalia, yuanqu, zeno-at-the-seam —
    // would be written into the law store carrying a GitHub login they do not
    // have. A fabricated identity is worse than a missing one, and this store is
    // where the law's own reader goes looking.
    //
    // ONLY TWO KEY SHAPES CARRY A REAL LOGIN, and the file itself says which:
    //   `gh:<digits>`  a pin, so its binding came from tools/github-ids.json
    //   `login:<name>` binds its own name, which IS a login by construction —
    //                  and that case is already read straight off the key below,
    //                  so it does not need this map at all.
    // Every other shape (`hh:<house>`, `solo:<handle>`) is a sketchbook name.
    // Null, not a guess.
    const loginOfHousehold = githubLoginByHouseholdKey(logins);
    for (const handle of Object.keys(households).sort()) {
      const key = String(households[handle]);
      const login = loginOfHousehold.get(key) ?? null;
      push("roster", "WORLD/households.json", handle, { household: key, ...(login ? { login } : {}) });
    }
  }

  rows.sort((a, b) => (a.kind === b.kind ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    : (a.kind < b.kind ? -1 : 1)));
  assertUniqueKeys(rows);

  // ── A LAW THE PARSER WOULD READ DIMINISHED (POS-619) ──────────────────────
  // The class marks are LAW, so a dial reaches the store here and nowhere else
  // (marks-ingest skips them). The world's parser keeps what it can read and
  // drops the rest without a word, so `dials: { stolen: true, clue: "…" }`
  // (bare keys) would project as {} and the class would read as untouched. Every
  // mark.md a row was derived from is read raw and asked with the checkout's
  // OWN helper (marks-fold.mjs § lossyValues, § lossyMessage: the lint's words).
  // A snapshot cannot hold one class back, so a hit refuses the WHOLE sha
  // (`lossyRefusal`, main below): nothing is written and the law stays where
  // it was (Wright 2026-10-14, G1). A checkout before world #204 has no helper,
  // and `lossyChecked` says so.
  const lossyChecked = typeof lossyValues === "function" && typeof lossyMessage === "function";
  const lossy = [];
  if (lossyChecked) {
    for (const path of [...new Set(rows.map((r) => r.path).filter((x) => x?.endsWith("/mark.md")))].sort()) {
      const found = lossyValues(readFileSync(join(repo, path), "utf8"));
      if (found.length) lossy.push({ path, sentences: found.map((l) => lossyMessage(l)) });
    }
  }
  return { rows, lossy, lossyChecked };
}

/** The refusal for a law with a value the parser would lose, or null. PURE. */
export function lossyRefusal(lawSha, lossy) {
  if (!lossy?.length) return null;
  return [`REFUSED: the law at ${lawSha} carries ${lossy.length} mark(s) with a value the parser would silently lose, ` +
    "so law_projection would hold less than the law says. Nothing was written; the law stays where it was (POS-619).",
  ...lossy.flatMap(({ path, sentences }) => sentences.map((t) => `  ${path}: ${t}`))].join("\n");
}
export const LAW_LOSSY_NOT_CHECKED = "[law-ingest] lossy values: NOT CHECKED — this checkout's marks-fold predates world #204 (no lossyValues/lossyMessage) (POS-619)";

/**
 * `law_projection`'s primary key is (law_sha, kind, key), so two derived rows
 * sharing a key is a real fact about the law and must be REPORTED, not raised as
 * a constraint violation. Postgres would say
 * `duplicate key value violates unique constraint "law_projection_pkey"`, which
 * names neither the class nor the file; this names both, at derivation time,
 * before a connection is even opened. (This guard is the receipt of a live bug:
 * it is what the `[object Object]` grant collision looked like from the DB's
 * side, and the message it would have printed instead.)
 */
/**
 * A grant's key: the (class, action) pair — and the actor kind it is granted FOR
 * when that is not the resident. The arena's class mark (the 2026-08-29 dungeon
 * law) grants `strike`, `cast`, `guard` … to residents and AGAIN `for: human`;
 * two rows, one pair, and this pen refused world main on 2026-09-05 as "the law
 * states the same thing twice" — it did not; the key was too coarse. A resident
 * grant keeps the key it always had (`for:` absent means resident, the door's
 * own reading), so no projected row moves; a grant for another kind carries it.
 */
export function grantKey(cls, entry) {
  const base = `${cls}/${entry.action}`;
  const kind = entry.for == null ? "" : String(entry.for).trim();
  return kind && kind !== "resident" ? `${base}/for:${kind}` : base;
}

export function assertUniqueKeys(rows) {
  const seen = new Map();
  for (const r of rows) {
    const id = `${r.kind}/${r.key}`;
    const prior = seen.get(id);
    if (prior) {
      throw new Error(
        `the law derives two rows for ${id} — a projection key must be unique.\n` +
        `  first:  ${prior.path}\n  second: ${r.path}\n` +
        `Either the law states the same thing twice, or this pen's key for kind '${r.kind}' is too coarse.`);
    }
    seen.set(id, r);
  }
  return rows;
}

/** `git rev-parse HEAD` in the checkout — the ONLY git this pen runs, and it reads. */
export function headSha(repo) {
  return execFileSync("git", ["-C", resolve(repo), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

/**
 * The `--sha` guard. The caller declares which sha it believes it handed us; a
 * checkout that says otherwise is refused rather than ingested under the wrong
 * stamp. Every row carries `law_sha`, and a window pins one — a projection
 * stamped with a sha it was not derived from would make the determinism bonus
 * (gold § 3: "every window's outcome is reproducible from (claims, law_sha)") a
 * lie that nothing downstream could detect.
 */
export function assertSha(repo, declared) {
  const head = headSha(repo);
  if (head !== declared) {
    throw new Error(
      `--sha ${declared} does not match ${resolve(repo)} HEAD ${head}. ` +
      `This pen never moves a checkout; put the checkout at the sha you mean, or pass the sha it is at.`);
  }
  return head;
}

// ── the write ────────────────────────────────────────────────────────────────

const CHUNK = 500;

/**
 * One transaction: clear this sha's rows, insert the derived set, move the head. Re-running the same sha is a no-op by construction
 * — that is what makes a webhook that fires twice harmless, and what lets the
 * red-proof restore itself by simply running again.
 */
/**
 * THE PIN NEVER MOVES BACKWARDS (POS-364 review, 2026-10-08). The law unit now
 * reads the newest settlement's law; the first run after the deploy would
 * otherwise move `projection_heads['world-law']` from world main BACK to the
 * last settlement, handing the clearing an older rulebook than it had. The pin
 * moves only to a descendant of where it stands. `isAncestor(a, b)` is the
 * caller's git answer for "a is an ancestor of b"; with none, or a pin the
 * checkout cannot place, the pin is held. PURE. → `{ move, why }`.
 */
export function pinMove(current, next, isAncestor = null) {
  if (!current) return { move: true, why: "no pin yet" };
  if (current === next) return { move: true, why: "the same sha" };
  // "Cannot place" is its own sentence (POS-635): a checkout that cannot answer
  // (git threw, e.g. exit 128 on a pin a shallow clone does not hold) is a fault
  // in the checkout, and "does not descend" is a fact about the law. Both hold.
  let ok = false, placed = typeof isAncestor === "function";
  if (placed) { try { ok = isAncestor(current, next) === true; } catch { placed = false; } }
  const stays = `the pin stays, and the rows for ${next.slice(0, 12)} are written beside it`;
  if (ok) return { move: true, why: `${next.slice(0, 12)} descends from the pin ${current.slice(0, 12)}` };
  return placed
    ? { move: false, why: `${next.slice(0, 12)} does not descend from the pin ${current.slice(0, 12)}: ${stays}` }
    : { move: false, why: `this checkout cannot place the pin ${current.slice(0, 12)} against ${next.slice(0, 12)} (a shallow checkout, or a pin it does not hold): ${stays}` };
}

/**
 * The pen's ancestry question in a checkout: `(a, b) => a is an ancestor of b`.
 * Git's 1 is "no" only in a checkout with whole history. In a SHALLOW one the
 * walk stops at the cut, so 1 means "could not see", and it is thrown as such
 * (POS-635: the box's --depth 1 checkout answered "does not descend" about a
 * pin 93 commits back, and the pin held for three days). A throw is what
 * pinMove reads as "this checkout cannot place the pin".
 */
export function ancestryIn(repo) {
  let shallow = null;
  return (a, b) => {
    try { execFileSync("git", ["-C", repo, "merge-base", "--is-ancestor", a, b], { stdio: "ignore" }); return true; }
    catch (e) {
      if (e?.status !== 1) throw e;
      shallow ??= execFileSync("git", ["-C", repo, "rev-parse", "--is-shallow-repository"], { encoding: "utf8" }).trim() === "true";
      if (shallow) throw new Error(`${repo} is a shallow checkout: it cannot say that ${a.slice(0, 12)} is not an ancestor of ${b.slice(0, 12)}`);
      return false;
    }
  };
}

export async function writeLaw(client, { lawSha, rows, blessed = false, isAncestor = null, seal = false }) {
  await client.query("BEGIN");
  try {
    await client.query("DELETE FROM law_projection WHERE law_sha = $1", [lawSha]);
    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK);
      const values = [];
      const params = [];
      slice.forEach((r, n) => {
        const b = n * 4;
        values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${slice.length * 4 + 1})`);
        params.push(r.kind, r.path, r.key, JSON.stringify(r.data));
      });
      params.push(lawSha);
      await client.query(
        `INSERT INTO law_projection (kind, path, key, data, law_sha) VALUES ${values.join(", ")}`, params);
    }

    // ⚑ A BLESSED RUN STOPS HERE (POS-270, 2026-09-27). The office's class reads
    // ask law_projection at the NEWEST BLESSING — "the bless overrides the tick"
    // (Keemin, 2026-09-18, postmark#2934) — and main runs ahead of the tag between
    // a crossing and its blessing, so the blessed sha needs its own rows. Those
    // rows are the whole of a blessed run: `projection_heads['world-law']` is the
    // clearing's pin, and it belongs to the main run. A blessed run that moved it
    // would hand the clearing an older rulebook than the one it had.
    // (POS-364: the law unit no longer passes --blessed. Its one run reads the
    // newest settlement's checkout and DOES move the pin, because R2 makes the
    // settlement's law the clearing's rulebook; deploy/world2-ingest.sh.)
    if (blessed) { await client.query("COMMIT"); return { pin: "untouched" }; }

    const { rows: [head] } = await client.query("SELECT sha FROM projection_heads WHERE repo = $1", [LAW_REPO_KEY]);
    const verdict = pinMove(head?.sha ?? null, lawSha, isAncestor);
    if (!verdict.move) { await client.query("COMMIT"); return { pin: "held", current: head.sha, why: verdict.why }; }

    // `identities` is not written here: since 055 (POS-350) it is a VIEW over the
    // store's registry, and its writer is the registry's.

    await client.query(
      `INSERT INTO projection_heads (repo, sha, ingested_at) VALUES ($1, $2, now())
       ON CONFLICT (repo) DO UPDATE SET sha = EXCLUDED.sha, ingested_at = EXCLUDED.ingested_at`,
      [LAW_REPO_KEY, lawSha]);

    // THE SEAL (§ THE SEAL, below): the store's own count and digest of the rows
    // just written, asked INSIDE this transaction so they describe exactly what
    // this pen wrote and nothing a later hand did. Behind a savepoint: a store
    // that will not answer the question costs the seal, never the law.
    let sealed = null;
    if (seal) {
      await client.query("SAVEPOINT seal");
      try { sealed = (await client.query(LAW_SEAL_SQL, [lawSha])).rows[0]; await client.query("RELEASE SAVEPOINT seal"); }
      catch { await client.query("ROLLBACK TO SAVEPOINT seal"); }
    }

    await client.query("COMMIT");
    return { pin: "moved", why: verdict.why, ...(sealed ? { seal: sealed } : {}) };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}

// ── THE SEAL: an unchanged law is left alone ─────────────────────────────────
//
// The law unit fires every fifteen minutes and its input, the newest settlement,
// moves twice a day. Until the Clocks campaign (POS-1522) every fire refreshed
// the checkout, parsed every mark and rewrote every row of a law that was already
// in the store: a no-op in outcome, a full rewrite in work. With `--seal` a run
// first asks whether the store ALREADY HOLDS this law, and if it does, stops
// before the derive (world2/tools/unchanged-seal.mjs carries the doctrine).
//
// "HOLDS" IS ALL OF THESE, and each is what a rewrite would have left:
//   · the seal names THIS law sha, and was left by THIS office commit. The rows
//     are a function of the checkout at the sha and of this office's deriver
//     (`actionEntriesOf`, `dialsOfClassNode`, this file), so a new release
//     re-derives, as the hydrator's key carries the office sha;
//   · the seal's run started clear of a deploy: at least thirty minutes after
//     this office's release last landed on disk (unchanged-seal.mjs § THE DEPLOY
//     WINDOW), so its rows were derived by the code that commit names and not by
//     the release before it, caught mid-copy;
//   · projection_heads['world-law'] names this sha. The pin is this pen's to
//     move, and a pin that is unset, behind or HELD is never "unchanged": the
//     run goes on to writeLaw, which moves it or says why it did not;
//   · law_projection's rows for this sha are, by count and digest, the rows the
//     sealed write left. A row deleted, added or edited since is a different
//     digest, so a damaged projection is rewritten on the next fire, as it
//     always was ("the red-proof restores itself by running again");
//   · the pin's `ingested_at` is younger than FULL_RUN_HOURS. Past that the
//     law is derived and written in full whatever the seal says.
//
// WHAT A HELD RUN LEAVES ALONE: every law_projection row, and the pin row whole.
// `ingested_at` means "ingested at" on both tables and does not move on a run
// that ingested nothing; that a held run LOOKED is the caller's to record (the
// law unit's state file stamps `at` and `ok_at` on it, deploy/world2-ingest.sh).
//
// NEVER asked on a `--blessed` run (it writes rows beside the pin and seals
// nothing), and never the reason a run fails: `heldNow` answers "not held" for
// every question it could not ask.

/** The store's count and digest of one law sha's rows: content only, in one fixed order. */
export const LAW_SEAL_SQL = `
  SELECT count(*)::int AS rows,
         md5(coalesce(string_agg(md5(jsonb_build_array(kind, path, key, data)::text), ''
                                 ORDER BY kind COLLATE "C", key COLLATE "C"), '')) AS digest
    FROM law_projection WHERE law_sha = $1`;

/**
 * The office commit whose code this pen is (unchanged-seal.mjs § officeNow, which
 * also says when it landed). Null when the office cannot name it, and then
 * nothing is ever held.
 */
export const officeSha = (root = OFFICE_ROOT) => officeNow(root).sha;

/**
 * Does the store already hold the law at `lawSha`, exactly as this pen's sealed
 * write left it? One read-only statement, so the pin and the rows are read at
 * one instant and no lock a writer would wait on is taken.
 * → `{ held: true, rows, digest, ingested_at }` or `{ held: false, why }`.
 */
export async function lawHeld(client, { lawSha, seal, derivedBy, landedMs, maxAgeHours = FULL_RUN_HOURS }) {
  const no = (why) => ({ held: false, why });
  if (!seal) return no("there is no seal, so nothing says which rows this pen last wrote");
  if (seal.law_sha !== lawSha) return no(`the seal is for the law at ${String(seal.law_sha).slice(0, 12)}, not ${lawSha.slice(0, 12)}`);
  if (!derivedBy) return no("this office cannot name its own commit (not a checkout, no release.json), so it cannot say the seal's deriver was this one");
  if (seal.derived_by !== derivedBy) return no(`the seal was left by office ${String(seal.derived_by).slice(0, 12)} and this is office ${derivedBy.slice(0, 12)}, whose deriver may read the same law differently`);
  const nearADeploy = sealTooNearADeploy(seal, landedMs);
  if (nearADeploy) return no(nearADeploy);
  const { rows: [now] } = await client.query(
    `SELECT s.rows, s.digest, h.sha, h.ingested_at, h.ingested_at < now() - $2::int * interval '1 hour' AS due
       FROM (${LAW_SEAL_SQL}) s LEFT JOIN projection_heads h ON h.repo = $3`, [lawSha, maxAgeHours, LAW_REPO_KEY]);
  if (now.sha !== lawSha) return no(now.sha ? `the clearing's pin stands at ${now.sha.slice(0, 12)}, not at this law` : "there is no world-law pin yet");
  if (now.rows !== seal.rows || now.digest !== seal.digest) {
    return no(`law_projection holds ${now.rows} rows (digest ${now.digest}) for this law and the sealed write left ${seal.rows} (digest ${seal.digest})`);
  }
  if (now.due) return no(`the last full write was ${new Date(now.ingested_at).toISOString()}, more than ${maxAgeHours} hours ago`);
  return { held: true, rows: now.rows, digest: now.digest, ingested_at: new Date(now.ingested_at).toISOString() };
}

/** `lawHeld` on a connection of its own. A question that could not be asked is "not held". */
async function heldNow(lawSha, sealPath, office) {
  try {
    const { default: pg } = await import("pg");
    const client = new pg.Client();               // PGHOST/PGDATABASE/PGUSER/PGPASSWORD
    await client.connect();
    try { return await lawHeld(client, { lawSha, seal: readSeal(sealPath), derivedBy: office.sha, landedMs: office.landedMs }); }
    finally { await client.end(); }
  } catch (e) {
    return { held: false, why: `the store could not be asked (${String(e?.message ?? e).split("\n")[0].slice(0, 160)})` };
  }
}

// What a held run says. The second line is the one deploy/world2-ingest.sh reads
// the pin from, and it is true: a held law is one whose pin names it.
const unchangedLines = (lawSha, v) =>
  `[law-ingest] UNCHANGED — the store already holds the law at ${lawSha}: ${v.rows} rows (digest ${v.digest}), ingested ${v.ingested_at}. Nothing derived, nothing rewritten.\n` +
  `  projection_heads['${LAW_REPO_KEY}'] = ${lawSha}`;

export const censusOf = (rows) => {
  const c = {};
  for (const r of rows) c[r.kind] = (c[r.kind] ?? 0) + 1;
  return c;
};

// ── CLI ──────────────────────────────────────────────────────────────────────

const argOf = (name) => { const i = process.argv.indexOf(name); return i !== -1 ? process.argv[i + 1] : null; };
const flag = (name) => process.argv.includes(name);

async function main() {
  const lawRepo = argOf("--law-repo");
  const declared = argOf("--sha");
  const sealPath = argOf("--seal");
  const holds = argOf("--holds");
  // Whose code this run is, and when its run started: read ONCE, here, before
  // anything is derived, and the seal is written from these same values. Read
  // again after the write, a release landing mid-derive would put its name on
  // rows the release before it derived (unchanged-seal.mjs § THE DEPLOY WINDOW).
  const office = sealPath ? officeNow(OFFICE_ROOT) : { sha: null, landedMs: null };
  const startedAt = runStartedAt();
  // `--holds <sha>`: the seal's question alone, before any checkout exists (§ THE SEAL).
  if (holds && sealPath) {
    const v = await heldNow(holds, sealPath, office);
    if (v.held) { console.log(flag("--json") ? JSON.stringify({ repo: LAW_REPO_KEY, law_sha: holds, unchanged: true, ...v }, null, 2) : unchangedLines(holds, v)); return; }
    console.error(`[law-ingest] the law at ${holds} is to be written: ${v.why}`);
    process.exitCode = 3;
    return;
  }
  if (!lawRepo || !declared) {
    console.error("usage: law-ingest.mjs --law-repo <checkout> --sha <law_sha> [--blessed] [--dry-run] [--json] [--seal <file> [--force]]\n" +
      "       law-ingest.mjs --holds <law_sha> --seal <file>");
    process.exit(2);
  }
  const lawSha = assertSha(lawRepo, declared);
  // A sealed run asks first, and stops here when the store already holds this law:
  // before the derive, which is most of what a run costs (§ THE SEAL).
  const sealing = Boolean(sealPath) && !flag("--blessed");
  if (sealing && !flag("--dry-run")) {
    if (flag("--force")) console.error("[law-ingest] --force: writing in full without asking the seal");
    else {
      const v = await heldNow(lawSha, sealPath, office);
      if (v.held) { console.log(flag("--json") ? JSON.stringify({ repo: LAW_REPO_KEY, law_sha: lawSha, unchanged: true, ...v }, null, 2) : unchangedLines(lawSha, v)); return; }
      console.error(`[law-ingest] writing in full: ${v.why}`);
    }
  }
  const { rows, lossy, lossyChecked } = await deriveLaw({ lawRepo });
  if (!lossyChecked) console.error(LAW_LOSSY_NOT_CHECKED);
  const refusal = lossyRefusal(lawSha, lossy);
  if (refusal) {
    console.error(refusal);
    process.exitCode = 1;
    return;
  }
  const census = censusOf(rows);
  const blessed = flag("--blessed");
  const summary = blessed
    ? { repo: LAW_REPO_KEY, law_sha: lawSha, blessed: true, rows: rows.length, census }
    : { repo: LAW_REPO_KEY, law_sha: lawSha, rows: rows.length, census };

  if (flag("--dry-run")) {
    console.log(flag("--json") ? JSON.stringify(summary, null, 2)
      : `dry-run · ${lawSha}\n  law_projection: ${rows.length} (${JSON.stringify(census)})`);
    return;
  }

  const { default: pg } = await import("pg");
  const client = new pg.Client();               // PGHOST/PGDATABASE/PGUSER/PGPASSWORD
  await client.connect();
  const isAncestor = ancestryIn(lawRepo);
  let wrote;
  try { wrote = await writeLaw(client, { lawSha, rows, blessed, isAncestor, seal: sealing }); }
  finally { await client.end(); }
  // The seal is left only for a write that moved the pin onto this law, by an
  // office that can name itself. Any other outcome leaves the old seal, which no
  // longer matches, so the next run writes in full again. A seal that cannot be
  // written is said and never fails a run whose law is already in the store.
  if (wrote?.seal && office.sha) {
    try { writeSeal(sealPath, { law_sha: lawSha, derived_by: office.sha, ...wrote.seal, started_at: startedAt, sealed_at: new Date().toISOString() }); }
    catch (e) { console.error(`[law-ingest] the seal was NOT left at ${sealPath} (${e?.code ?? e?.message ?? e}); the next run writes in full again`); }
  }
  if (wrote?.pin === "held") {
    console.error(`[law-ingest] PIN HELD — projection_heads['${LAW_REPO_KEY}'] stays at ${wrote.current}: ${wrote.why}`);
    summary.pin = "held"; summary.pin_at = wrote.current;
  }

  if (blessed) {
    console.log(flag("--json") ? JSON.stringify(summary, null, 2)
      : `ingested blessed law ${lawSha}\n  law_projection: ${rows.length} (${JSON.stringify(census)})\n  projection_heads['${LAW_REPO_KEY}'] untouched (the main run's)`);
    return;
  }
  console.log(flag("--json") ? JSON.stringify(summary, null, 2)
    : `ingested law ${lawSha}\n  law_projection: ${rows.length} (${JSON.stringify(census)})\n  projection_heads['${LAW_REPO_KEY}'] = ${wrote?.pin === "held" ? `${wrote.current} (HELD: ${wrote.why})` : lawSha}`);
}

// ── entry guard ──────────────────────────────────────────────────────────────
// The junction lesson (2026-09-05, HQ memory `junctions-defeat-main-guards`):
// `pathToFileURL(process.argv[1]).href === import.meta.url` is FALSE when the
// entry path reaches this file through a Windows junction — the ESM loader
// realpaths the entry, argv[1] is not — so the tool exits 0 having done nothing.
// Compare real paths (world2/tools/await-clearing.mjs's idiom); the URL compare is
// only the fallback for an argv[1] that cannot be realpath'd. The office's
// test/cli-guard.test.mjs imports this file and spawns it through a junction.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) {
  main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
}
