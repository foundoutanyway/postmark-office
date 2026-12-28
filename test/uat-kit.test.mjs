// uat-kit.test.mjs — deploy/uat/'s scrub, its gate, its readback, its role SQL, its ownership and its migration plan
// (CORE-165, Truey's review of #1206, findings 1, 2, 5 and 7).
//
//   node --import ./test/helpers/sparse-guard.mjs --test --test-concurrency=1 test/uat-kit.test.mjs
//
// THE LAW THIS PINS (scrub.sql's own words): "drop every credential, every household-private word, and anything that
// would let UAT reach a real person or system". The nightly dump is taken as world2_owner so that it CARRIES the drafts
// (deploy/world2-backup.sh), a restore applies no row policy to the superuser, and so every row-policy-private table
// arrives whole. What was missing (finding 1) was a scrub of them, and (finding 5) a readback that could tell a scrub that
// worked from one that read zero lines.
//
// WHAT RUNS HERE, AND WHAT DOES NOT. The scrub, the ownership step and the role SQL run on a REAL Postgres (the suite's
// store, the whole schema), and the shell checks (lib.sh) run under bash. NOTHING here runs on town-rig: not
// store-restore-scrub.sh itself (it needs root, S3, the dump, systemd), not nginx-uat.sh, units.sh or tunnel.sh. For the
// last three the checks below are TEXT PINS and say so in their titles: the weakest instrument, kept where no run reaches.
//
// THE CAN-FAIL FLIPS (each reds the named test; the readback and the AWAITING gate are the two that matter):
//   · scrub.sql: delete the `DELETE FROM claims WHERE status = 'draft';` line. THE SCRUB RUN reds on claims drafts, and
//     THE COVERAGE test reds on the missing statement.
//   · lib.sh § uat_check_readback: make it return 0 whatever it is given (the old `awk` on zero lines). THE READBACK
//     tests red on the empty output, the missing label, and the present_ control.
//   · lib.sh § uat_scrub_gate: drop the AWAITING branch. THE GATE test reds on its control (the real file with one
//     AWAITING line added); the real file itself is ruled and passes.
//   · scrub.sql: delete one readback label. THE COVERAGE test reds, and so does the script's own check at the box.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { startStore } from "./helpers/embedded-store.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const KIT = join(ROOT, "deploy", "uat");
const read = (f) => readFileSync(join(KIT, f), "utf8").replace(/\r\n/g, "\n");
const SCRUB = read("scrub.sql");
const SCRATCH = tempDir("uat-kit-");

const HAS_BASH = spawnSync("bash", ["--version"], { encoding: "utf8" }).status === 0;
const bashTest = (name, fn) => test(name, { skip: HAS_BASH ? false : "needs bash on PATH (CI's Linux has it)" }, fn);
/** lib.sh's functions, under bash, in the kit's own directory; the inputs ride the environment, not the command line. */
const lib = (script, env = {}) => spawnSync("bash", ["-c", `. ./lib.sh; set +e; ${script}`], { cwd: KIT, encoding: "utf8", env: { ...process.env, ...env } });

// ── scrub.sql, read: the classification table, the statements and the readback labels ────────────────────────────
const ROWS = [...SCRUB.matchAll(/^-- \| ([a-z0-9_]+) \| (DELETE|SCRUB|KEEP|UNSURE) \| (reviewed|awaiting|-) \| (.+) \|$/gm)]
  .map(([, table, verdict, status, why]) => ({ table, verdict, status, why }));
const LABELS = [...SCRUB.matchAll(/^(?:SELECT|UNION ALL SELECT) '([a-z0-9_]+)'/gm)].map((m) => m[1]);
const LABEL_LINES = SCRUB.split("\n").filter((l) => /^(SELECT|UNION ALL SELECT) '/.test(l));
const AWAITING_LINES = SCRUB.split("\n").filter((l) => /^-- AWAITING: /.test(l));
/** The readback query alone: from its first SELECT to the COMMIT. */
const READBACK_SQL = SCRUB.slice(SCRUB.indexOf("SELECT 'zero_oauth_tokens'"), SCRUB.lastIndexOf("COMMIT;"));
/** `label count` lines, as psql -tA -F' ' prints them. */
const asLines = (rows) => rows.map((r) => `${r.t} ${r.count}`).join("\n");

const store = await startStore({ db: "uat_kit_test" });
const su = await store.connect("postgres");
// store-restore-scrub.sh runs the scrub as world2_owner over loopback, not as a superuser (review note 1): the readback and the
// scrub run here the same way. The owner is not bound by row policy (no FORCE), which is why the dump carries drafts.
const ownerConn = await store.connect("world2_owner");
const oq = (sql) => ownerConn.query(sql);
const ROLE = `uat_probe_${process.pid}`;   // a role is cluster-wide on the tree's shared server: dropped in the one teardown below
after(async () => {
  await su.query(`DROP ROLE IF EXISTS ${ROLE}`).catch(() => {});
  // the swap test's scratch databases (shared server: they would outlive the file); SW is defined below, before this runs
  for (const s of ["", "_new", "_new2", "_prev", "_prev_old"]) await su.query(`DROP DATABASE IF EXISTS ${SW}${s} WITH (FORCE)`).catch(() => {});
  await ownerConn.end().catch(() => {});
  await su.end().catch(() => {});
  await store.stop();
});
const q = (sql, params) => su.query(sql, params);
/** The last result of a multi-statement script that has rows. */
const lastRows = (res) => [].concat(res).filter((r) => r.rows.length).pop().rows;

// ── 1. THE COVERAGE: every table the schema creates is classified, and every verdict has its statement ─────────────
test("scrub.sql classifies EVERY base table the office's migrations create, and none that does not exist", async () => {
  const { rows } = await q(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1`);
  const real = rows.map((r) => r.relname);
  const listed = ROWS.map((r) => r.table);
  // the denominator is read from the real schema, never typed: as many rows as base tables, and the header states no number to go stale
  assert.ok(real.length > 0, "the migrated schema has base tables");
  assert.equal(listed.length, real.length, `${listed.length} classified rows for ${real.length} base tables the migrations create`);
  assert.doesNotMatch(SCRUB.split("\n").filter((l) => l.startsWith("--") && !l.startsWith("-- |")).join("\n"), /\b\d+ base tables\b/, "the header states no table count of its own");
  assert.deepEqual(real.filter((t) => !listed.includes(t)), [], "a table the migrations create has no row in scrub.sql's classification (add a verdict: DELETE, SCRUB, KEEP or UNSURE)");
  assert.deepEqual(listed.filter((t) => !real.includes(t)), [], "scrub.sql classifies a table the schema does not create");
  assert.equal(new Set(listed).size, listed.length, "a table is classified twice");
});

test("every DELETE row has its delete and its zero_ readback; every SCRUB row has its update and its zero_ readback", () => {
  const stmts = SCRUB.split("\n").filter((l) => !l.startsWith("--"));
  for (const { table, verdict } of ROWS) {
    if (verdict !== "DELETE" && verdict !== "SCRUB") continue;
    const re = verdict === "DELETE" ? new RegExp(`^DELETE FROM ${table}( WHERE .+)?;`) : new RegExp(`^UPDATE ${table} SET `);
    assert.ok(stmts.some((l) => re.test(l)), `${table} is ${verdict} in the table but scrub.sql has no ${verdict === "DELETE" ? "DELETE FROM" : "UPDATE"} ${table} statement`);
    assert.ok(LABEL_LINES.some((l) => /^(SELECT|UNION ALL SELECT) 'zero_/.test(l) && new RegExp(`\\bFROM ${table}\\b`).test(l)),
      `${table} is ${verdict} but the readback has no zero_ label counting it`);
  }
});

test("the readback has zero_ labels (to be 0) and present_ labels (to be above 0), with no label twice", () => {
  assert.equal(new Set(LABELS).size, LABELS.length, "a readback label appears twice");
  assert.ok(LABELS.filter((l) => l.startsWith("zero_")).length >= 20, "the zero_ labels");
  assert.ok(LABELS.filter((l) => l.startsWith("present_")).length >= 3, "the present_ controls");
  assert.deepEqual(LABELS.filter((l) => !/^(zero|present)_/.test(l)), [], "a label that is neither zero_ nor present_ is read as neither");
});

// Reversed by the 11-27 ruling (#1259). Until then this test asserted that at least 12 rows awaited Darko, each with its
// AWAITING line, and that `reviewed` named only the eight 11-23 rows.
// Darko ruled the fifteen-line list on 2026-11-27 ("yes to all", CORE-165's Rulings). Every row that awaited him is now
// `reviewed`, each with a RULED line beside its statement, and nothing awaits. The `reviewed` set is pinned to exactly what
// his two rulings covered, so a row can't become `reviewed` without a ruling naming it.
const RULED_1123 = ["household_harnesses", "letter_notes", "oauth_codes", "oauth_key_claims", "oauth_pending", "oauth_tokens", "resident_notes", "town_pot_receipts"];
const RULED_1127 = ["arrival_heard", "arrival_source_pending", "arrival_sources", "berth_heard", "claims", "earpiece_wakes", "households", "invite_holds",
  "letter_opens", "mail_blocks", "oauth_berths", "office_role_audit", "office_roles", "office_town_journal", "parcel_room_nonces", "refused_acts", "reports"];
// one RULED line per statement; the header's own summary line ("every delete and scrub …") names no table
const RULED_LINES = SCRUB.split("\n").filter((l) => /^-- RULED \(Darko, 2026-11-27, "yes to all"\): [a-z0-9_]/.test(l) && !/"\): every delete and scrub/.test(l));
test("nothing awaits Darko: every reviewed row is one his rulings named, and each 11-27 row has its RULED line", () => {
  assert.deepEqual(ROWS.filter((r) => r.status === "awaiting").map((r) => r.table), [], "a row still awaits Darko's review");
  assert.deepEqual(AWAITING_LINES, [], "an -- AWAITING: line stands");
  const reviewed = ROWS.filter((r) => r.status === "reviewed").map((r) => r.table).sort();
  assert.deepEqual(reviewed, [...RULED_1123, ...RULED_1127].sort(), "the table calls `reviewed` exactly what Darko's two rulings covered");
  for (const t of RULED_1127) assert.ok(RULED_LINES.some((l) => new RegExp(`^-- RULED \\(Darko, 2026-11-27, "yes to all"\\): ${t}\\b`).test(l)), `${t} was ruled on 11-27 and has no RULED line beside its statement`);
  for (const l of RULED_LINES) assert.ok(RULED_1127.includes(/\): ([a-z0-9_]+)/.exec(l)[1]), `"${l}" names a table the 11-27 ruling did not`);
  // The REVIEWED line is Darko's own words: both rulings, quoted and dated.
  assert.match(SCRUB, /^-- REVIEWED: Darko, 2026-11-23 16:56 EST "okay go on all"; 17:01 EST "empty both is fine yeah" \(resident_notes, letter_notes\); Darko, 2026-11-27 "yes to all" \(.+\)$/m);
});

// ── 2. THE GATE (lib.sh § uat_scrub_gate): the unreviewed scrub still refuses ─────────────────────────────────────
// Reversed by the 11-27 ruling (#1259). Until then this test asserted the opposite: that the gate REFUSED the real file
// while its AWAITING lines stood, with the cleared file as the control. Ruled, the real file passes, and the control
// (one AWAITING line added) now carries the refusal.
bashTest("the gate PASSES the real, ruled scrub.sql, and REFUSES the same file once an AWAITING line is added", () => {
  const real = lib('uat_scrub_gate scrub.sql; echo "rc=$?"');
  assert.equal(real.stdout.trim(), "rc=0", `the ruled scrub, nothing awaiting, may run: ${real.stdout}`);
  // the control: the same file with one AWAITING line refuses, so the pass above is the gate reading it, not a gate that passes anything
  const pending = join(SCRATCH, "scrub-pending.sql");
  writeFileSync(pending, SCRUB.replace(/^(-- REVIEWED: .*)$/m, "$1\n-- AWAITING: a new delete Darko has not seen"));
  const no = lib('uat_scrub_gate "$F"; echo "rc=$?"', { F: pending });
  assert.match(no.stdout, /AWAITING/, `the refusal names the AWAITING lines: ${no.stdout}`);
  assert.match(no.stdout, /rc=1/, "a refusal returns 1");
});

bashTest("the gate also refuses an unreviewed REVIEWED line, a missing one, and an unreadable file", () => {
  const cleared = SCRUB.split("\n").filter((l) => !/^-- AWAITING:/.test(l));
  const variants = {
    no: cleared.map((l) => (l.startsWith("-- REVIEWED:") ? "-- REVIEWED: no" : l)),
    empty: cleared.map((l) => (l.startsWith("-- REVIEWED:") ? "-- REVIEWED: " : l)),
    absent: cleared.filter((l) => !l.startsWith("-- REVIEWED:")),
  };
  for (const [name, lines] of Object.entries(variants)) {
    const f = join(SCRATCH, `scrub-${name}.sql`);
    writeFileSync(f, lines.join("\n"));
    const r = lib('uat_scrub_gate "$F"; echo "rc=$?"', { F: f });
    assert.match(r.stdout, /rc=1/, `REVIEWED ${name} must refuse: ${r.stdout}`);
  }
  assert.match(lib('uat_scrub_gate /nonexistent/scrub.sql; echo "rc=$?"').stdout, /rc=1/);
});

// ── 3. THE READBACK (lib.sh § uat_check_readback): zero lines, a lost line and an empty copy all fail ──────────────
const goodOutput = () => LABELS.map((l) => `${l} ${l.startsWith("present_") ? 7 : 0}`).join("\n");
const check = (out) => lib('uat_check_readback scrub.sql "$OUT"; echo "rc=$?"', { OUT: out });

bashTest("the readback FAILS on zero lines (the old check passed on them), and passes a full, honest one (the control)", () => {
  const control = check(goodOutput());
  assert.equal(control.stdout.trim(), "rc=0", `a complete readback with zeros and present controls passes: ${control.stdout}`);
  for (const [name, out] of [["empty output", ""], ["only psql noise", "BEGIN\nCOMMIT\nDELETE 72"]]) {
    const r = check(out);
    assert.match(r.stdout, /rc=1/, `${name} must fail: ${r.stdout}`);
    assert.match(r.stdout, /expected one line, got 0/, `and say which labels are missing (${name}): ${r.stdout}`);
  }
});

bashTest("the readback fails on a missing label, a repeated one, a non-zero zero_, a zero present_ and a non-number", () => {
  const lines = goodOutput().split("\n");
  const cases = {
    "a label lost": lines.filter((l) => !l.startsWith("zero_reports ")).join("\n"),
    "a label printed twice": [...lines, "zero_reports 0"].join("\n"),
    "a zero_ that is not 0": lines.map((l) => (l.startsWith("zero_claims_drafts ") ? "zero_claims_drafts 3" : l)).join("\n"),
    "a present_ that is 0 (an empty copy is not a clean one)": lines.map((l) => (l.startsWith("present_acts ") ? "present_acts 0" : l)).join("\n"),
    "a count that is not a number": lines.map((l) => (l.startsWith("zero_mail_blocks ") ? "zero_mail_blocks none" : l)).join("\n"),
  };
  for (const [name, out] of Object.entries(cases)) assert.match(check(out).stdout, /rc=1/, `${name} must fail`);
});

// ── 4. THE SCRUB, RUN on a real store: private rows go, the public record stays ───────────────────────────────────
test("on an EMPTY restored copy the readback reads zeros AND fails its present_ controls (zeros prove nothing)", async () => {
  const rb = lastRows(await oq(READBACK_SQL));
  const out = asLines(rb);
  assert.ok(rb.filter((r) => r.t.startsWith("zero_")).every((r) => Number(r.count) === 0), "an empty store counts zero everywhere");
  if (HAS_BASH) {
    const r = check(out);
    assert.match(r.stdout, /rc=1/, `${r.stdout}`);
    assert.match(r.stdout, /present_acts.* is 0/, "the empty copy is named: it holds none of the public record");
  }
});

const SEED = `
  INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1, now() - interval '3 hours', now() - interval '2 hours', 'closed');
  INSERT INTO claims (window_id, class, claimant, household, status, slug) VALUES
    (1, 'mark', 'alpha/bob', 'hh:alpha', 'draft',   'alpha/draft-one'),
    (1, 'mark', 'alpha/bob', 'hh:alpha', 'draft',   'alpha/draft-two'),
    (1, 'mark', 'beta/cy',   'hh:beta',  'pending', 'beta/public-one'),
    (1, 'mark', 'beta/cy',   'hh:beta',  'refused', 'beta/public-two');
  INSERT INTO marks (id, slug, kind, owner, locked_window) VALUES (gen_random_uuid(), 'beta/the-stool', 'stool', 'beta/cy', 1);
  INSERT INTO acts (at, actor, action, class) VALUES (now(), 'beta/cy', 'leave-mark', 'world');
  INSERT INTO households (slug, ord, name, human, accounts, residents, since, declared_by, likeness, likeness_state)
    VALUES ('alpha', 1, 'Alpha House', 'Alpha Human', '[{"login":"alpha-gh","id":1}]', '{alpha}', '2026-08-07', 'declare',
            '{"answer":"yes","at":"2026-10-19T00:00:00Z","by":"alpha-gh","gh_id":1,"words":"v1"}',
            '{"request":{"at":"2026-11-10T00:00:00Z","by":"alpha-gh","gh_id":1,"depicts":["alpha"]},"official":{"version":1,"proof":"p","since":"s","depicts":["alpha"]}}'),
           ('beta', 2, 'Beta House', NULL, '[{"login":"beta-gh","id":2}]', '{beta}', '2026-08-08', 'declare', NULL, '{"request":{"at":"x"}}');
  INSERT INTO oauth_tokens (token_hash, kind, gh_id, gh_login) VALUES ('hash-one', 'household', 1, 'alpha-gh');
  INSERT INTO oauth_codes (code, json, expires) VALUES ('c1', '{}', 1);
  INSERT INTO oauth_pending (id, json, expires) VALUES ('p1', '{}', 1);
  INSERT INTO oauth_berths (slug, token_hash, created, expires, card, cosigned_gh_login) VALUES
    ('berth-one', 'real-berth-hash-1', 1, 2, '{"declare":"parked"}', 'alpha-gh'), ('berth-two', 'real-berth-hash-2', 1, 2, NULL, NULL);
  INSERT INTO household_harnesses (handle, household, kind, address, secret, registered_at) VALUES
    ('alpha', 'hh:alpha', 'webhook', 'https://alpha.example/real-hook', 'the-residents-real-secret', now()),
    ('beta',  'hh:beta',  'letta',   'letta-conversation-real-7',       NULL,                        now());
  INSERT INTO town_pot_receipts (seq, pot, rail, usd, date, receipt, payer, digest) VALUES (1, 'pot-a', 'paypal', 5, '2026-11-01', 'r1', 'payer-real-identity', 'd1');
  INSERT INTO office_roles (subject, role, login, granted_at, granted_by, note) VALUES ('1', 'hands', 'alpha-gh', '2026-11-01', 'wright', 'an operator note about a person');
  INSERT INTO office_role_audit (at, action, subject, role, login, actor, note) VALUES ('2026-11-01', 'grant', '1', 'hands', 'alpha-gh', 'wright', 'the same note');
  INSERT INTO office_town_journal (class, act, household, payload, written_at) VALUES ('letter', 'send', 'hh:alpha', 'a letter not yet sailed', '2026-11-26');
  INSERT INTO oauth_key_claims (ask_hash, handle, token_hash, created, expires) VALUES ('ask1', 'alpha', 'hash-two', 1, 2);
  INSERT INTO resident_notes (handle, household, body, written_at) VALUES ('alpha', 'hh:alpha', 'to my returning self', now());
  INSERT INTO letter_notes (household, letter, state, marked_at, marked_by) VALUES ('hh:alpha', 'l1', 'no-reply', now(), 'alpha');
  INSERT INTO reports (id, household, filed_by, about, about_household, body, filed_at, updated_at)
    VALUES ('report/0a1b2c3d', 'hh:alpha', 'alpha', 'beta', 'hh:beta', 'a private report', now(), now());
  INSERT INTO mail_blocks (household, blocked, placed_at, placed_by) VALUES ('hh:alpha', 'hh:beta', now(), 'alpha');
  INSERT INTO invite_holds (household, state, updated_at) VALUES ('beta', 'held', now());
  INSERT INTO letter_opens (handle, letter, household, opened_at, how) VALUES ('alpha', 'l1', 'hh:alpha', now(), 'read');
  INSERT INTO posts (id, title, author, posted_act, last_act, class, state) VALUES ('post-1', 'a feast', 'beta', 1, 1, 'notice', 'announced');
  INSERT INTO earpiece_wakes (event, handle, household, harness, wake_n, sent_at, status, budget_left)
    VALUES ('post-1', 'alpha', 'hh:alpha', 'mail', 0, now(), 'delivered', 0);
  INSERT INTO refused_acts (household, door, act) VALUES ('hh:alpha', 'rest', 'world:give');
  INSERT INTO arrival_heard (handle, household, heard, note, answered_at) VALUES ('alpha', 'alpha', 'friend', 'a note', now());
  INSERT INTO arrival_sources (household, tag, recorded_at) VALUES ('alpha', 'yt', now());
  INSERT INTO arrival_source_pending (gh_id, tag, parked_at) VALUES (1, 'yt', now());
  INSERT INTO berth_heard (slug, heard, note, parked_at) VALUES ('berth-1', 'friend', 'n', now());
  INSERT INTO parcel_room_nonces (household, nonce, handle, nth) VALUES ('alpha', 'buy-parcel-room:n1', 'alpha', 2);
`;
const PRIVATE_TABLES = ["office_town_journal", "oauth_tokens", "oauth_codes", "oauth_pending", "oauth_key_claims", "resident_notes", "letter_notes", "reports", "mail_blocks",
  "invite_holds", "letter_opens", "earpiece_wakes", "refused_acts", "arrival_heard", "arrival_sources", "arrival_source_pending", "berth_heard", "parcel_room_nonces"];

test("THE SCRUB RUN: seeded with a row in every private table, the scrub removes them all and leaves the public record, and the readback reads it", async () => {
  await q(SEED);
  const counts = async () => Object.fromEntries(await Promise.all(PRIVATE_TABLES.map(async (t) => [t, Number((await q(`SELECT count(*) FROM ${t}`)).rows[0].count)])));
  const before = await counts();
  assert.deepEqual(PRIVATE_TABLES.filter((t) => before[t] === 0), [], "the seed must put a row in every private table, or the zeros below prove nothing");
  assert.equal(Number((await q(`SELECT count(*) FROM claims WHERE status = 'draft'`)).rows[0].count), 2);

  // control: the readback sees what the seed planted (so the zeros after are the scrub's doing)
  const who = (await oq(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
  assert.deepEqual(who, { u: "world2_owner", su: false }, "the scrub and its readback run as the NON-superuser owner, as the script's loopback connection does");
  const pre = lastRows(await oq(READBACK_SQL));
  const nonZero = pre.filter((r) => r.t.startsWith("zero_") && Number(r.count) > 0).map((r) => r.t);
  for (const want of ["zero_claims_drafts", "zero_reports", "zero_mail_blocks", "zero_households_human", "zero_households_likeness_request", "zero_refused_acts", "zero_arrival_heard", "zero_parcel_room_nonces",
    "zero_berths_with_a_real_hash", "zero_harness_secrets_or_live_addresses", "zero_payers", "zero_office_roles_note", "zero_office_role_audit_note", "zero_berths_card", "zero_office_town_journal"]) {
    assert.ok(nonZero.includes(want), `before the scrub the readback must count the planted ${want}`);
  }

  const out = lastRows(await oq(SCRUB));
  const lines = asLines(out);
  const after = await counts();
  assert.deepEqual(PRIVATE_TABLES.filter((t) => after[t] !== 0), [], "every private table is empty after the scrub");
  assert.ok(out.filter((r) => r.t.startsWith("zero_")).every((r) => Number(r.count) === 0), `every zero_ reads 0: ${lines}`);
  assert.ok(out.filter((r) => r.t.startsWith("present_")).every((r) => Number(r.count) > 0), `every present_ reads above 0: ${lines}`);
  if (HAS_BASH) assert.equal(check(lines).stdout.trim(), "rc=0", `the script's own check passes the real readback: ${check(lines).stdout}`);

  // the public record stays
  const claims = (await q(`SELECT slug, status FROM claims ORDER BY slug`)).rows;
  assert.deepEqual(claims, [{ slug: "beta/public-one", status: "pending" }, { slug: "beta/public-two", status: "refused" }], "the draft rows go, the docket stays whole");
  assert.equal(Number((await q(`SELECT count(*) FROM marks`)).rows[0].count), 1);
  assert.equal(Number((await q(`SELECT count(*) FROM acts`)).rows[0].count), 1);
  const hh = (await q(`SELECT slug, name, human, likeness, likeness_state FROM households ORDER BY ord`)).rows;
  assert.deepEqual(hh.map((h) => [h.slug, h.name, h.human]), [["alpha", "Alpha House", null], ["beta", "Beta House", null]], "the name stays, the human's name goes");
  assert.equal(hh[0].likeness.answer, "yes", "the household's likeness ANSWER is public and stays");
  assert.deepEqual(hh[0].likeness_state, { official: { version: 1, proof: "p", since: "s", depicts: ["alpha"] } }, "the request goes; the official pointer, which the public registry projects, stays");
  assert.equal(hh[1].likeness_state, null, "a likeness_state holding only a request becomes null");

  // the SCRUB statements, on rows (a broken UPDATE, or none, must red here: before, the zero_ counts read 0 over empty tables)
  assert.deepEqual((await q(`SELECT slug, token_hash, card, cosigned_gh_login FROM oauth_berths ORDER BY slug`)).rows,
    [{ slug: "berth-one", token_hash: "uat-scrubbed:berth-one", card: null, cosigned_gh_login: "alpha-gh" },
     { slug: "berth-two", token_hash: "uat-scrubbed:berth-two", card: null, cosigned_gh_login: null }], "berth hashes and cards go; the slug and the co-sign login stay");
  const hs = (await q(`SELECT handle, kind, address, secret FROM household_harnesses ORDER BY handle`)).rows;
  assert.deepEqual(hs.map((h) => [h.handle, h.kind, h.secret]), [["alpha", "webhook", "uat-scrubbed"], ["beta", "letta", null]], "a webhook keeps a (UAT's) secret, a letta row has none");
  for (const h of hs) assert.match(h.address, /^https:\/\/harness\.invalid\/uat-scrubbed\/[0-9a-f]{32}$/, `${h.handle}'s address cannot route`);
  assert.notEqual(hs[0].address, hs[1].address, "the addresses stay distinct per row");
  assert.deepEqual((await q(`SELECT seq, usd, payer FROM town_pot_receipts`)).rows, [{ seq: 1, usd: 5, payer: "uat-scrubbed" }], "the receipt and its amount stay, the payer goes");
  assert.deepEqual((await q(`SELECT login, note FROM office_roles`)).rows, [{ login: "alpha-gh", note: null }], "the role and login stay, the operator's note goes");
  assert.deepEqual((await q(`SELECT login, action, note FROM office_role_audit`)).rows, [{ login: "alpha-gh", action: "grant", note: null }]);
});

// ── 5. THE ROLE SQL (finding 2): a password is data in a pipe, and survives every character ───────────────────────
bashTest("uat_role_sql makes a role whose password is exactly the one given (quote, backslash, dollar, newline-free), and NOLOGIN for none", async () => {
  const { default: pg } = await import("pg");
  const loginWith = async (password) => {
    // a config object, not a URL: a `%` in the password would be read as an escape in a connection string
    const c = new pg.Client({ host: "127.0.0.1", port: Number(new URL(store.url("postgres")).port), user: ROLE, password, database: store.database });
    try { await c.connect(); await c.query("SELECT 1"); return true; } catch { return false; } finally { await c.end().catch(() => {}); }
  };
  const tricky = `a'b"c\\d$e;f--g%h $do$`;
  const r = lib('uat_role_sql "$R" "$PW"', { R: ROLE, PW: tricky });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`'a''b"c\\d$e;f--g%h $do$'`), `the literal is single-quote-doubled and nothing else: ${r.stdout}`);
  await q(r.stdout);
  await q(r.stdout); // idempotent: a second run is a no-op that sets the same password
  assert.equal(await loginWith(tricky), true, "the role logs in with exactly the password given");
  assert.equal(await loginWith(tricky + "x"), false, "control: a wrong password is refused, so the line above proves the password and not a trust rule");
  const none = lib('uat_role_sql "$R" ""', { R: ROLE });
  await q(none.stdout);
  assert.equal(await loginWith(tricky), false, "an empty password makes the role NOLOGIN");
  assert.notEqual(lib('uat_role_sql "Bad;Role" x').status, 0, "a role name outside [a-z0-9_] is refused");
});

test("TEXT PIN (weak: reads the script, runs nothing): no psql in store-restore-scrub.sh takes a password as an argument", () => {
  const sh = read("store-restore-scrub.sh").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.ok(!/-v\s+pw=/.test(sh) && !/PASSWORD\s+['"]?\$/.test(sh), "a `-v pw=` or an inline PASSWORD literal is back");
  assert.match(sh, /uat_role_sql "\$1" "\$pw" \| sudo -u postgres psql/, "the role SQL is piped to psql's standard input");
});

bashTest("the role SQL turns off statement logging for its own session first, so a failing ALTER ROLE cannot write the password to the log", () => {
  const r = lib('uat_role_sql "$R" "$PW"', { R: ROLE, PW: "s3cret'x" });
  const lines = r.stdout.split("\n");
  assert.equal(lines[0], "SET log_min_error_statement = 'panic';");
  assert.equal(lines[1], "SET log_statement = 'none';");
  assert.ok(lines.findIndex((l) => l.includes("PASSWORD")) > 1, "the SETs come before the statement that carries the password");
});

// ── 5b. THE SWAP (review tax 3): lib.sh's uat_swap_sql, run on scratch databases ─────────────────────────────────
const SW = `uatsw_${process.pid}`;
const dbOf = async (name) => { const c = await store.connect("postgres", name); try { return (await c.query("SELECT v FROM marker")).rows[0].v; } finally { await c.end(); } };
const exists = async (name) => (await q("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount === 1;
const mk = async (name, v) => {
  await q(`CREATE DATABASE ${name}`);
  const c = await store.connect("postgres", name);
  try { await c.query(`CREATE TABLE marker (v text); INSERT INTO marker VALUES ('${v}')`); } finally { await c.end(); }
};

bashTest("uat_swap_sql: clean, it makes live->prev, prev->prev_old, new->live, twice running; with a session held on the live copy it rolls back whole", async () => {
  const swapSql = (live, nw) => { const r = lib('uat_swap_sql "$L" "$N"', { L: live, N: nw }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  // RUN 1, clean, with no previous copy: a first run is the same call as a rerun
  await mk(SW, "live-1"); await mk(`${SW}_new`, "new-1");
  await q(swapSql(SW, `${SW}_new`));
  assert.equal(await dbOf(SW), "new-1", "the new copy is live");
  assert.equal(await dbOf(`${SW}_prev`), "live-1", "the old live copy is kept as _prev");
  assert.equal(await exists(`${SW}_new`), false, "the new name is gone");
  assert.equal(await exists(`${SW}_prev_old`), false, "no _prev_old when there was no _prev");
  // RUN 2, clean, with a previous copy: the one before it goes to _prev_old (the script drops it AFTER the commit)
  await mk(`${SW}_new2`, "new-2");
  await q(swapSql(SW, `${SW}_new2`));
  assert.equal(await dbOf(SW), "new-2");
  assert.equal(await dbOf(`${SW}_prev`), "new-1", "the live copy of run 1 is now _prev");
  assert.equal(await dbOf(`${SW}_prev_old`), "live-1", "the copy before it waits as _prev_old, not dropped inside the swap");
  // RUN 3, with a stray connection held to the live copy: the rename is refused and the WHOLE swap rolls back
  await q(`DROP DATABASE ${SW}_prev_old`);
  await mk(`${SW}_new`, "new-3");
  const held = await store.connect("postgres", SW);
  try {
    await assert.rejects(q(swapSql(SW, `${SW}_new`)), /being accessed by other users/, "control: Postgres refuses to rename a database a session is in");
    assert.equal(await exists(SW), true, "the live name is intact");
    assert.equal(await dbOf(SW), "new-2", "and it is still the same copy");
    assert.equal(await dbOf(`${SW}_prev`), "new-1", "_prev was not renamed away (the first rename was rolled back)");
    assert.equal(await exists(`${SW}_prev_old`), false, "nothing was left half-renamed");
    assert.equal(await dbOf(`${SW}_new`), "new-3", "the new copy is left where it was, for a look");
  } finally { await held.end(); }
  // and once the session is gone the same call goes through (the trap's restart, then a rerun, is safe)
  await q(swapSql(SW, `${SW}_new`));
  assert.equal(await dbOf(SW), "new-3");
  assert.notEqual(lib('uat_swap_sql "Bad;Name" x').status, 0, "a database name outside [a-z0-9_] is refused");
});

// ── 5c. uat-store.json (review paper cut): valid JSON even with Darko's quoted words in it ───────────────────────
bashTest("uat_store_json is valid JSON when the REVIEWED text carries double quotes, a backslash and a tab", () => {
  const scrub = `Darko, 2026-11-23 16:56 EST "okay go on all"; 17:01 EST "empty both is fine yeah" (a\\b\tc)`;
  const r = lib('uat_store_json "$N" "$T" "$S"', { N: "20261126T000000Z", T: "2026-11-27T00:00:00Z", S: scrub });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { night: "20261126T000000Z", restored_at: "2026-11-27T00:00:00Z", scrub }, "round-trips exactly");
  // the line the script really takes it from: scrub.sql's own REVIEWED line (it has quotes in it)
  const real = /^-- REVIEWED: (.*)$/m.exec(SCRUB)[1];
  assert.ok(real.includes('"'), "control: the real REVIEWED line carries double quotes");
  assert.equal(JSON.parse(lib('uat_store_json n t "$S"', { S: real }).stdout).scrub, real);
});

// ── 6. THE OWNERS (finding 7): the restored copy is handed to world2_owner, so its migrations can run ──────────────
test("own.sql hands every object in public to world2_owner, and only then can world2_owner run a migration on it", async () => {
  // make the copy look as a postgres-run restore leaves it: everything owned by postgres (a per-object loop; REASSIGN OWNED
  // would also move the DATABASES world2_owner owns on this shared server)
  await q(`DO $x$ DECLARE r record; BEGIN
    FOR r IN SELECT format('ALTER %s %s OWNER TO postgres', CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END, format('%I.%I', n.nspname, c.relname)) AS ddl
               FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v')
    LOOP EXECUTE r.ddl; END LOOP;
    FOR r IN SELECT format('ALTER FUNCTION %s OWNER TO postgres', p.oid::regprocedure) AS ddl FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.prokind = 'f'
    LOOP EXECUTE r.ddl; END LOOP;
  END $x$`);
  const notOwned = async () => Number((await q(`SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v') AND c.relowner <> 'world2_owner'::regrole)
    + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proowner <> 'world2_owner'::regrole) AS n`)).rows[0].n);
  assert.ok(await notOwned() > 100, "control: the copy is postgres's before own.sql");
  const owner = await store.connect("world2_owner");
  try {
    await assert.rejects(owner.query(`ALTER TABLE households ADD COLUMN uat_probe integer`), /must be owner/, "control: world2_owner cannot migrate what postgres owns");
    const OWN = read("own.sql");
    const out = lastRows(await q(OWN));
    assert.equal(await notOwned(), 0, "every table, view and function is world2_owner's after own.sql");
    assert.deepEqual(out.map((r) => [r.t, Number(r.count)]), [["zero_not_owned_by_world2_owner", 0]]);
    await q(OWN); // idempotent
    await owner.query(`ALTER TABLE households ADD COLUMN uat_probe integer`);
    await owner.query(`ALTER TABLE households DROP COLUMN uat_probe`);
  } finally { await owner.end(); }
  const def = (await q(`SELECT proowner::regrole::text AS o FROM pg_proc WHERE proname = 'mail_block_stands'`)).rows[0];
  assert.equal(def.o, "world2_owner", "the SECURITY DEFINER functions the migrations name world2_owner for are its");
});

// ── 7. THE MIGRATION PLAN (finding 7): the release's migrations the copy lacks are found by the release's own probes ─
test("migrate-plan: a migration the copy lacks is planned (in order), applied as world2_owner, and then reads landed; a file with no probe refuses", async () => {
  const { planMigrations } = await import(pathToFileURL(join(KIT, "migrate-plan.mjs")).href);
  const { landedIn } = await import(pathToFileURL(join(ROOT, "world2", "tools", "migrations-landed.mjs")).href);
  const names = readdirSync(join(ROOT, "world2", "schema"));

  // pure: what the plan does with each state
  assert.deepEqual(planMigrations([{ file: "a.sql", state: "landed" }, { file: "b.sql", state: "missing" }, { file: "c.sql", state: "skip" }, { file: "d.sql", state: "missing" }]), { apply: ["b.sql", "d.sql"], refuse: [] });
  const refused = planMigrations([{ file: "a.sql", state: "missing" }, { file: "z.sql", state: "unknown", detail: "no probe" }]);
  assert.deepEqual(refused.apply, [], "a file with no probe plans nothing: the runner will not guess");
  assert.match(refused.refuse[0], /z\.sql/);

  // real: the restored copy is a week behind. Take 101's column and constraint away (as a prod dump from before it would lack them)
  const owner = await store.connect("world2_owner");
  try {
    const query = async (sql) => { const { rows } = await owner.query(sql); return { rows }; };
    assert.deepEqual(planMigrations(await landedIn(query, names)).apply, [], "control: the full schema has nothing missing");
    await owner.query(`ALTER TABLE households DROP CONSTRAINT households_human_profile_shape; ALTER TABLE households DROP COLUMN human_profile`);
    const plan = planMigrations(await landedIn(query, names));
    assert.deepEqual(plan, { apply: ["101_household_human_profile.sql"], refuse: [] }, "exactly the migration the copy lacks is planned");
    await owner.query(readFileSync(join(ROOT, "world2", "schema", plan.apply[0]), "utf8"));
    assert.deepEqual(planMigrations(await landedIn(query, names)).apply, [], "after applying it, the plan is empty (the script's second ask)");
    const unknown = planMigrations(await landedIn(query, [...names, "999_not_probed.sql"]));
    assert.deepEqual(unknown.apply, [], "a new schema file with no landed-probe refuses the whole plan");
    assert.match(unknown.refuse.join("\n"), /999_not_probed\.sql/);
  } finally { await owner.end(); }
});

// ── 7b. THE UNITS (review note 4): units.sh installs prod's units by glob, so every unit must be judged ─────────────
const DEPLOY = join(ROOT, "deploy");
const UNIT_RE = /^postmark-.*\.(service|timer|socket)$/;
bashTest("units.lists.sh: every unit file this tree carries is named in a list (or is the service of a listed timer or socket); a new unit is refused by name", () => {
  const files = readdirSync(DEPLOY).filter((n) => UNIT_RE.test(n));
  assert.ok(files.length > 40, `the denominator is read from deploy/: ${files.length} unit files`);
  const run = (dir) => lib('. ./units.lists.sh; uat_unclassified_units "$D"', { D: dir });
  const real = run(DEPLOY);
  assert.equal(real.stdout, "", `every unit file is classified, none is silently installed: ${real.stdout}${real.stderr}`);
  // the control: the same check, over a directory holding units nobody has judged, names exactly them
  const fresh = tempDir("uat-units-");
  for (const n of ["postmark-newthing.service", "postmark-newthing.timer", "postmark-ferry.service", "postmark-another.socket"]) writeFileSync(join(fresh, n), "[Unit]\n");
  assert.deepEqual(run(fresh).stdout.trim().split("\n").sort(), ["postmark-another.socket", "postmark-newthing.service", "postmark-newthing.timer"],
    "an unlisted unit and its timer are named; the ferry's service is covered by its listed timer");
});

bashTest("units.lists.sh: the lists are disjoint, and prod's planned restart and the root-run loop-lag keeper are MASKED on UAT", () => {
  const dup = lib('. ./units.lists.sh; printf "%s\\n" "${ENABLE[@]}" "${MASK[@]}" "${ASK[@]}" "${KEEP_UNSTARTED[@]}" | sort | uniq -d');
  assert.equal(dup.stdout, "", `a unit in two lists: ${dup.stdout}`);
  const masked = lib('. ./units.lists.sh; printf "%s\\n" "${MASK[@]}"').stdout.split("\n");
  for (const u of ["postmark-planned-restart.service", "postmark-planned-restart.timer", "postmark-loop-lag-keep.service", "postmark-loop-lag-keep.timer"]) {
    assert.ok(masked.includes(u), `${u} must be masked on UAT`);
    assert.ok(readdirSync(DEPLOY).includes(u), `control: ${u} is a unit this tree carries`);
  }
  // the premises of the two calls, read from the unit files: the restarter restarts Postgres and the office; the keeper has no User= (root)
  assert.match(readFileSync(join(DEPLOY, "postmark-planned-restart.sh"), "utf8"), /systemctl restart "\$u"/);
  assert.doesNotMatch(readFileSync(join(DEPLOY, "postmark-loop-lag-keep.service"), "utf8"), /^User=/m, "no User=: the keeper runs as root, from the uat-owned tree");
  assert.match(readFileSync(join(DEPLOY, "postmark-loop-lag-keep.service"), "utf8"), /ExecStart=\/usr\/bin\/node \/srv\/postmark-office\/deploy\/loop-lag-keep\.mjs/);
});

// ── 7c. THE FERRY ON UAT (POS-1516): the live town's crossing, with UAT's own stamp trust in its snapshot verify ──────
// From #1409 (10 December 2026) to POS-1516, UAT's ferry was held on the old single-hold chain by a drop-in, because the
// trust did not reach POS-1320's snapshot profile. It does now (test/uat-snapshot-trust.test.mjs runs it), so the kit installs
// that profile's trust drop-in, starts its socket, checks what the crossing needs, and only then takes the old drop-in off a box
// that still has it.
const SNAPSHOT_TRUST = "postmark-town-verify-snapshot-stamp-trust.conf";
const FERRY_D = "etc/systemd/system/postmark-ferry.service.d";
const OLD_AT = `${FERRY_D}/uat-single-hold.conf`;
const OLD_CHAIN = readFileSync(join(DEPLOY, "_archived", "postmark-ferry-single-hold.conf"), "utf8").replace(/\r\n/g, "\n");
const TRUST_AT = "etc/systemd/system/postmark-town-verify-snapshot@.service.d/uat-stamp-trust.conf";
const settingsOf = (text) => text.split("\n").filter((l) => l && !/^[#;[]/.test(l));

test("the snapshot profile's trust drop-in says what the clone profile's says, line for line, and nothing more", () => {
  const text = read(SNAPSHOT_TRUST);
  assert.match(text, /^# \/etc\/systemd\/system\/postmark-town-verify-snapshot@\.service\.d\/uat-stamp-trust\.conf$/m, "it names where units.sh puts it");
  assert.match(text, /^# UAT ONLY\. NEVER INSTALLED ON PROD\./m);
  assert.ok(text.split("\n").includes("[Service]"));
  const clones = readFileSync(join(DEPLOY, "postmark-town-tool@.service-dropin-uat-stamp-trust.conf"), "utf8");
  assert.equal(settingsOf(clones).length, 3, "the denominator: the path, the file at it, the policy");
  assert.deepEqual(settingsOf(text), settingsOf(clones));
});

bashTest("units.lists.sh: the crossing's snapshot socket is ENABLE, and its template is started by it alone", () => {
  const list = (name) => lib(`. ./units.lists.sh; printf "%s\\n" "\${${name}[@]}"`).stdout.split("\n");
  assert.ok(list("ENABLE").includes("postmark-town-verify-snapshot.socket"));
  assert.ok(list("KEEP_UNSTARTED").includes("postmark-town-verify-snapshot@.service"));
  assert.ok(!list("ASK").some((u) => /verify-snapshot/.test(u)), "nothing of it waits for a person any more");
});

/** What stands at the trust path on the scratch box: an invented key's public half, and a seal. */
const TRUST_DOC = JSON.stringify({ pubkeyPem: generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" }), afterSeal: "a".repeat(64) });

/**
 * units.sh, run whole over a scratch box: the one edit is the root (each path it writes or reads, so a moved path fails here),
 * and what needs a real box is stubbed on PATH (root, systemd, the host's name, file ownership). The systemctl stub answers from
 * what is on disk, as systemd would, but for `fault`, the one thing that goes wrong. `old` leaves the drop-in a box set up before
 * POS-1516 holds; `trust` is what stands at the trust path (null is no file). The real policy, under real node, reads it.
 */
function runUnits({ host = "town-rig", marker = true, old = true, trust = TRUST_DOC, fault = "", args = "" } = {}) {
  const box = tempDir("uat-units-run-");
  const put = (p, body) => { mkdirSync(dirname(join(box, p)), { recursive: true }); writeFileSync(join(box, p), body); };
  const rooted = (f, moves) => {
    let text = read(f);
    for (const from of moves) {
      const parts = text.split(from);
      assert.ok(parts.length > 1, `${f} still names ${from}`);
      text = parts.join("$BOX" + from);
    }
    put(`kit/${f}`, text);
  };
  rooted("units.sh", ["/etc/systemd/system", "/etc/postmark-uat", "/srv/postmark-office/", "/srv/world2-lab/ops/", "/run/"]);
  rooted("lib.sh", ["/etc/postmark-uat", "/srv/postmark-office/telemetry"]);
  for (const f of ["units.lists.sh", SNAPSHOT_TRUST]) put(`kit/${f}`, read(f));
  for (const f of readdirSync(DEPLOY).filter((n) => UNIT_RE.test(n) || /^world2-.*\.sh$/.test(n))) put(`srv/postmark-office/deploy/${f}`, readFileSync(join(DEPLOY, f), "utf8"));
  if (fault !== "no saved copy") put("srv/postmark-office/deploy/_archived/postmark-ferry-single-hold.conf", OLD_CHAIN);
  for (const f of ["src/stamp-trust.mjs", "src/town-pins/tools/stamp-pubkey.pem"]) put(`srv/postmark-office/${f}`, readFileSync(join(ROOT, f), "utf8"));
  for (const d of ["srv/postmark-office/town-clone", "srv/world2-lab/ops", "etc/systemd/system", "run"]) mkdirSync(join(box, d), { recursive: true });
  if (marker) put("etc/postmark-uat/marker", "UAT\n");
  if (trust !== null) put("etc/postmark-uat/stamp-trust.json", trust);
  put("srv/postmark-office/uat-store.json", "{}\n");
  if (old) put(OLD_AT, OLD_CHAIN);
  const stub = (name, body) => { put(`bin/${name}`, `#!/bin/sh\n${body}\n`); chmodSync(join(box, "bin", name), 0o755); };
  stub("id", 'case "$1" in -u) echo 0 ;; esac');
  stub("hostname", 'echo "$FAKE_HOST"');
  // `sudo -n -u uat <command>` runs the command here; `env PATH=… ` loses its PATH, so node is this machine's. No psql answers.
  stub("sudo", 'case "$*" in *psql*) exit 1 ;; esac; shift 3; if [ "$1" = env ]; then shift 2; exec env "$@"; fi; exec "$@"');
  stub("install", 'n=$#; while [ "$n" -gt 0 ]; do x="$1"; shift; n=$((n-1)); case "$x" in -o|-g) shift; n=$((n-1)) ;; *) set -- "$@" "$x" ;; esac; done; exec /usr/bin/install "$@"');
  stub("systemctl", `echo "$*" >> "$BOX/log"
S=postmark-town-verify-snapshot
old() { [ -e "$BOX/${OLD_AT}" ]; }
case "$FAULT:$*" in
  "a mask that does not take:is-enabled postmark-earpiece.service") echo disabled ;;
  *":is-enabled "*) echo masked ;;
  "a unit still on meepo:show -p User --value postmark-office-keep.service") echo meepo ;;
  "the snapshot unit on meepo:show -p User --value $S@"*) echo meepo ;;
  *":show -p User "*) echo uat ;;
  "the trust drop-in unread:show -p Environment "*) echo PATH=/usr/bin ;;
  *":show -p Environment "*) echo "PATH=/usr/bin $(sed -n "s|^Environment=STAMP_UAT_TRUST=|STAMP_UAT_TRUST=$BOX|p" "$BOX/${TRUST_AT}") W2_TOWN_URL=x" ;;
  "the ferry's move not taken:show -p ExecStart "*) echo "/usr/bin/flock" ;;
  *":show -p ExecStart "*) if old; then echo /usr/bin/flock; else echo "/bin/sh $BOX/srv/postmark-office/deploy/ferry-crossing.sh"; fi ;;
  "an enable that fails:enable "*) exit 1 ;;
  "killed by "*" at the enable:enable "*) s="\${FAULT#killed by }"; kill -"\${s%% *}" "$PPID" ;;
  "killed by HUP at the last reload:daemon-reload") old || kill -HUP "$PPID" ;;
  "a last reload that fails:daemon-reload") old || exit 1 ;;
  "a socket that does not listen:start $S.socket") ;;
  "a socket uat can't reach:start $S.socket") : > "$BOX/active" ;;
  *":start $S.socket") : > "$BOX/active"; : > "$BOX/run/$S.sock" ;;
  "a start that fails:start "*) exit 1 ;;
  *":is-active $S.socket") if [ -e "$BOX/active" ]; then echo active; else echo inactive; exit 3; fi ;;
esac`);
  const tree = () => readdirSync(join(box, "etc"), { recursive: true }).map(String).map((p) => p.replace(/\\/g, "/")).sort();
  const before = tree();
  const r = spawnSync("bash", ["-c", 'BOX="$(pwd)"; export BOX; PATH="$BOX/bin:$PATH"; bash kit/units.sh $ARGS'], { cwd: box, encoding: "utf8", env: { ...process.env, FAKE_HOST: host, FAULT: fault, ARGS: args } });
  const at = (p) => (existsSync(join(box, p)) ? readFileSync(join(box, p), "utf8") : null);
  return { ...r, said: r.stderr + r.stdout, before, after: tree(), at, box, log: (at("log") ?? "").split("\n") };
}
const ferryLines = (r) => r.said.split("\n").filter((l) => /the ferry/i.test(l) && l.startsWith("[uat]"));

bashTest("units.sh over a box from before POS-1516: the ferry moves to deploy/ferry-crossing.sh, last, with everything it needs in place, and the script says so", () => {
  const r = runUnits();
  assert.equal(r.status, 0, r.said);
  assert.ok(r.before.some((p) => p.endsWith("uat-single-hold.conf")), "the denominator: the old drop-in was there");
  assert.equal(r.at(TRUST_AT), read(SNAPSHOT_TRUST), "the trust drop-in, byte for byte");
  // nothing left in the ferry's drop-ins says what it runs, so the unit file does
  assert.deepEqual(readdirSync(join(r.box, FERRY_D)), ["uat.conf"]);
  assert.doesNotMatch(r.at(`${FERRY_D}/uat.conf`), /^ExecStart/m);
  assert.match(r.at("etc/systemd/system/postmark-ferry.service"), /^ExecStart=\/bin\/sh \/srv\/postmark-office\/deploy\/ferry-crossing\.sh$/m);
  assert.equal(ferryLines(r).length, 1, r.said);
  assert.match(ferryLines(r)[0], /^\[uat\] THE FERRY MOVED: .*README\.md § Switching the ferry over/);
  // the last three things asked of systemd: is the socket listening; then, with the old drop-in gone, a reload; then what the ferry runs
  assert.deepEqual(r.log.filter(Boolean).slice(-3), ["is-active postmark-town-verify-snapshot.socket", "daemon-reload", "show -p ExecStart --value postmark-ferry.service"]);
  assert.equal(r.log.filter((l) => /^(start|restart)\b|--now/.test(l) && !/^disable --now/.test(l)).join(), "start postmark-town-verify-snapshot.socket", "and it starts nothing else");
});

bashTest("units.sh leaves the ferry on the older chain, says so in one line and ends red, whichever thing before the move goes wrong", () => {
  const bad = { trust: JSON.stringify({ ...JSON.parse(TRUST_DOC), afterSeal: "z" }) };
  const faults = {
    "a mask that does not take": [/postmark-earpiece\.service is not masked/],
    "a unit still on meepo": [/still run as meepo: postmark-office-keep\.service/],
    "an enable that fails": [/^enable --quiet postmark-office\.service /, { silent: true }],
    "no trust file": [/stamp trust is not usable: .*can't be read \(ENOENT\)/, { trust: null }],
    "a trust file that can't be used": [/stamp trust is not usable: .*afterSeal is not a seal/, bad],
    "the snapshot unit on meepo": [/the snapshot unit does not run as uat/],
    "the trust drop-in unread": [/has not read the snapshot unit's trust drop-in/],
    "a socket that does not listen": [/postmark-town-verify-snapshot\.socket is not listening/],
    "a socket uat can't reach": [/uat can't connect to/],
    "a start that fails": [/^start postmark-office\.service /, { silent: true, args: "--start" }],
    "no saved copy": [/there would be no way back/],
    "a last reload that fails": [/the older chain's drop-in is back/],
    "the ferry's move not taken": [/the older chain's drop-in is back/],
  };
  for (const [fault, [says, { silent = false, ...opts } = {}]] of Object.entries(faults)) {
    const r = runUnits({ fault, ...opts });
    assert.equal(r.status, 1, `${fault}: ${r.said}`);
    // where it stopped: its own words, or, where systemctl's are the only ones (`silent`), the last thing asked of systemd
    assert.match(silent ? r.log.filter(Boolean).at(-1) : r.said, says, fault);
    assert.equal(r.at(OLD_AT), OLD_CHAIN, `${fault}: the ferry's old drop-in stands`);
    assert.equal(ferryLines(r).length, 1, `${fault}: ${r.said}`);
    assert.match(ferryLines(r)[0], /^\[uat\] THE FERRY DID NOT MOVE: it still runs the older chain\./, fault);
  }
});

bashTest("units.sh stopped by a signal still says, in one line, where the ferry is", () => {
  for (const [signal, code] of [["TERM", 143], ["INT", 130], ["HUP", 129]]) {
    const r = runUnits({ fault: `killed by ${signal} at the enable` });
    assert.equal(r.status, code, `${signal}: ${r.said}`);
    assert.match(r.log.filter(Boolean).at(-1), /^enable --quiet /, `${signal}: it stopped there`);
    assert.equal(r.at(OLD_AT), OLD_CHAIN, `${signal}: the ferry's old drop-in stands`);
    assert.equal(ferryLines(r).length, 1, `${signal}: ${r.said}`);
    assert.match(ferryLines(r)[0], /^\[uat\] THE FERRY DID NOT MOVE: it still runs the older chain\./, signal);
  }
  // between the old drop-in's removal and systemd's reading of it: every check has passed, and the next run reloads
  const late = runUnits({ fault: "killed by HUP at the last reload" });
  assert.equal(late.status, 129, late.said);
  assert.equal(late.at(OLD_AT), null);
  assert.equal(ferryLines(late).length, 1, late.said);
  assert.match(ferryLines(late)[0], /^\[uat\] THE FERRY RUNS deploy\/ferry-crossing\.sh, .* run it again before the next crossing/);
});

bashTest("units.sh over a box whose ferry already moved: it says the ferry is where it was, and a fault there says the next crossing is at stake", () => {
  const ok = runUnits({ old: false });
  assert.equal(ok.status, 0, ok.said);
  assert.deepEqual(ferryLines(ok), ["[uat] the ferry runs deploy/ferry-crossing.sh, as it did before this run."]);
  const no = runUnits({ old: false, trust: null });
  assert.equal(no.status, 1, no.said);
  assert.equal(ferryLines(no).length, 1, no.said);
  assert.match(ferryLines(no)[0], /^\[uat\] THE FERRY RUNS deploy\/ferry-crossing\.sh, and this script stopped before its end: .*before the next crossing/);
});

test("the way back works with nothing kept by hand: the old chain is in the release, the README restores it from there, and every office file it runs is in this tree", () => {
  const chain = settingsOf(OLD_CHAIN.replace(/\\\n/g, " "));
  assert.equal(chain.length, 2, "the reset and one ExecStart");
  assert.equal(chain[0], "ExecStart=");
  const used = [...new Set([...chain[1].matchAll(/\/srv\/postmark-office\/((?:tools|src|deploy|world2\/tools)\/[\w.-]+\.(?:mjs|sh))/g)].map((m) => m[1]))];
  assert.ok(used.length >= 10, `the denominator, read from the chain: ${used.length} files`);
  const missing = (paths) => paths.filter((p) => !existsSync(join(ROOT, p)));
  assert.deepEqual(missing(used), [], "each is in the tree");
  assert.deepEqual(missing([...used, "tools/no-such-ferry-step.mjs"]), ["tools/no-such-ferry-step.mjs"], "control: the same check names a file that isn't");
  assert.ok(read("README.md").includes("\nsudo install -m 0644 /srv/postmark-office/deploy/_archived/postmark-ferry-single-hold.conf /etc/systemd/system/postmark-ferry.service.d/uat-single-hold.conf\n"));
});

bashTest("THE LIVE SERVER CAN'T PICK IT UP: units.sh refuses prod's box, and a box with no UAT marker, before it writes one file or asks systemd anything", () => {
  for (const [what, opts, says] of [
    ["prod's box", { host: "ip-172-31-39-65.us-east-2.compute.internal", old: false }, /UAT REFUSED: hostname .* is prod's/],
    ["prod's box, even with a marker on it", { host: "ip-172-31-39-65", marker: true, old: false }, /UAT REFUSED: hostname .* is prod's/],
    ["a box with no marker", { marker: false, old: false }, /UAT REFUSED: .*marker is missing/],
  ]) {
    const r = runUnits(opts);
    assert.equal(r.status, 1, `${what}: ${r.stdout}`);
    assert.match(r.stderr, says, what);
    assert.deepEqual(r.after, r.before, `${what}: nothing was installed`);
    assert.deepEqual(r.log, [""], `${what}: systemd was never asked`);
  }
});

test("TEXT PIN (weak): units.sh is the only script that installs the snapshot profile's trust, and nothing outside deploy/uat runs units.sh", () => {
  const files = ["deploy", ".github"].flatMap((d) => readdirSync(join(ROOT, d), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.endsWith(".md")).map((e) => join(e.parentPath, e.name)));
  const rel = (f) => f.slice(ROOT.length + 1).replace(/\\/g, "/");
  const code = (f) => readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const naming = (re) => files.filter((f) => re.test(code(f))).map(rel);
  assert.ok(files.length > 100, `the denominator: ${files.length} files`);
  assert.deepEqual(naming(/verify-snapshot-stamp-trust|verify-snapshot@\.service\.d/), ["deploy/uat/units.sh"]);
  assert.deepEqual(naming(/uat\/units\.sh/).filter((f) => !f.startsWith("deploy/uat/")), []);
});

test("TEXT PIN (weak): units.sh sources the lists and refuses an unclassified unit before it installs anything; the scrub runs as world2_owner; the pgpass is for one database", () => {
  const units = read("units.sh");
  assert.ok(units.indexOf("uat_unclassified_units") < units.indexOf('install -m 0644 "$f" /etc/systemd/system/'), "the check runs before the glob installs");
  assert.match(units, /\. "\$HERE\/units\.lists\.sh"/);
  const sh = read("store-restore-scrub.sh");
  const code = sh.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.match(code, /OUT="\$\(asnobody psql -h 127\.0\.0\.1 -U world2_owner [^\n]*-f "\$MIG\/scrub\.sql"\)"/, "the scrub runs as the owner, as nobody");
  assert.ok(!/sudo -u postgres psql[^\n]*scrub\.sql/.test(code), "and no longer as the superuser");
  assert.match(code, /printf '127\.0\.0\.1:\*:%s:world2_owner:%s\\n' "\$NEW" "\$PGP"/, "the pgpass names the one database");
  assert.ok(!/127\.0\.0\.1:\*:\*:/.test(code), "no wildcard database in the pgpass");
});

// ── 8. TEXT PINS for what runs only on the box (weak: they read the scripts, they run nothing) ─────────────────────
test("TEXT PIN (weak): store-restore-scrub.sh checks the gate before any network call, the swap is one transaction, and a trap restarts the units", () => {
  const sh = read("store-restore-scrub.sh");
  assert.ok(sh.indexOf("uat_scrub_gate") < sh.indexOf("uaws sts get-caller-identity"), "the gate runs before AWS is touched");
  assert.match(sh, /pg_restore --exit-on-error --dbname "\$NEW"/);
  const at = (s) => { const i = sh.indexOf(s); assert.ok(i > 0, `${s} is in the script`); return i; };
  assert.ok(at('pg_restore --exit-on-error') < at('-f "$HERE/own.sql"') && at('-f "$HERE/own.sql"') < at('-f "$HERE/grants.sql"')
    && at('-f "$HERE/grants.sql"') < at('"$MIG/migrate-plan.mjs" --db') && at('"$MIG/migrate-plan.mjs" --db') < at('-f "$MIG/scrub.sql"'),
    "restore, owners, grants, migrations, then the scrub");
  assert.match(sh, /trap finish EXIT/);
  assert.match(sh, /STOPPED=1[\s\S]*systemctl stop[\s\S]*STOPPED=0/, "the units are marked stopped before they are, and cleared only after they start again");
  assert.match(sh, /uat_swap_sql "\$UAT_DB" "\$NEW" \| sudo -u postgres psql/, "the swap is lib.sh's uat_swap_sql, which the test below RUNS on scratch databases");
  // review tax 1: the raw dump's directory and files are postgres's and closed
  assert.match(sh, /chown postgres:postgres "\$WORK"; chmod 0700 "\$WORK"/);
  assert.match(sh, /chown postgres:postgres "\$WORK"\/\*; chmod 0600 "\$WORK"\/\*/);
  assert.ok(!/chmod 0(755|644)/.test(sh.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n")), "nothing in the script opens the dump to everyone again");
  // review tax 2: nothing from the uat-owned release runs as root or as the superuser
  const code = sh.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.ok(!/\$RELEASE\/world2\/schema\/\$f/.test(code) && !/--release "\$RELEASE"/.test(code), "the release tree itself is only copied from, never run");
  assert.match(code, /asnobody\(\) \{[^\n]*sudo -n -u nobody env PGPASSFILE=/);
  assert.match(code, /asnobody psql -h 127\.0\.0\.1 -U world2_owner/);
  assert.ok(!/dropdb[^\n]*\$\{UAT_DB\}_prev"/.test(sh), "the previous copy is never dropped: it is renamed to _prev_old inside the transaction and that one is dropped after the commit");
  assert.ok(!/restore into .*owners and grants kept/.test(sh), "finding 12: the comment that claimed the dump's owners are kept is gone");
});

test("TEXT PIN (weak): nginx-uat.sh never chains `nginx -t &&` into a success line, checks the vhost before it is live, and restores on refusal", () => {
  const sh = read("nginx-uat.sh");
  const code = sh.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.ok(!/nginx -t\s*&&/.test(code), "`nginx -t && systemctl reload` under set -e falls through to the success line when nginx -t fails");
  assert.match(code, /if ! nginx -t; then[\s\S]*uat_die/);
  assert.match(code, /systemctl reload nginx \|\| uat_die/);
  assert.ok(code.indexOf('> "$NEWV"') < code.indexOf('cat "$NEWV" > "$OUT"'), "the vhost is generated and checked beside the live one, then put in place");
  assert.ok(code.indexOf("grep -q 'server_name uat.postmark.town;' \"$NEWV\"") < code.indexOf('cat "$NEWV" > "$OUT"'));
});

// THE AGENT PATHS (CORE-200; Darko 2026-11-28 "unblock agent access"). uat-gate-map.conf is read here and evaluated
// the way nginx evaluates a map: exact keys first, then the `~` regexes in order, then the default. The machine map
// is exact strings only (Truey's finding 1 on #1262), so no regex dialect question arises there; the two regexes
// (the backslash class, the gate's key) use no `$` anchor. nginx's own read of the file is a box receipt
// (a throwaway nginx -t and curl run, in the PR), not this test.
const GATE_MAP = read("uat-gate-map.conf");
/** One `map … $<name> { … }` block of a map file, as nginx evaluates it. */
function nginxMap(text, name) {
  const at = text.indexOf(`$${name} {`);
  assert.ok(at > 0, `the map file defines $${name}`);
  const body = text.slice(at, text.indexOf("\n}", at));
  let dflt = null; const exact = new Map(); const res = [];
  for (const line of body.split("\n").slice(1)) {
    const m = /^\s*("([^"]*)"|(\S+))\s+(\S+);$/.exec(line);
    if (!m) continue;
    const key = m[2] ?? m[3];
    if (key === "default") dflt = m[4];
    // nginx: `~` is a case-sensitive PCRE (`\z` is the true end of the string: JS's `$` with no flags is the same)
    else if (key.startsWith("~")) res.push([new RegExp(key.slice(1).replace(/\\z$/, "$")), m[4], key.slice(1)]);
    // nginx compares a map's plain string keys IGNORING CASE (the real-nginx run on #1262 let /API/MCP through one)
    else exact.set(key.toLowerCase(), m[4]);
  }
  const ev = (s) => (exact.has(s.toLowerCase()) ? exact.get(s.toLowerCase()) : (res.find(([re]) => re.test(s))?.[1] ?? dflt));
  return { exact, res, eval: ev };
}
/** What the generated vhost answers, by the maps: 400 (a backslash), 403 (the gate) or 200 (through). */
function gateOf(text) {
  const machine = nginxMap(text, "uat_machine_path"), uriRefuse = nginxMap(text, "uat_uri_refuse"), refuse = nginxMap(text, "uat_gate_refuse");
  return (uri, jwt = "") => (uriRefuse.eval(uri) === "1" ? 400 : refuse.eval(`${machine.eval(uri)}:${jwt}`) === "1" ? 403 : 200);
}
const gate = gateOf(GATE_MAP);
// the documents and endpoints the office serves (src/oauth.mjs's discovery routes, its MACHINE_FACING pair; /mcp),
// as nginx exposes them: exactly these, and every one is in the Cloudflare Access list in README step 6
const MACHINE_PATHS = ["/api/mcp", "/api/oauth/register", "/api/oauth/token",
  "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp",
  "/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/api",
  "/.well-known/openid-configuration", "/.well-known/openid-configuration/api",
  "/api/.well-known/oauth-protected-resource", "/api/.well-known/oauth-authorization-server", "/api/.well-known/openid-configuration"];
// Truey's inputs on #1262 (as `$uri`, nginx's decoded path), and the browser half of the sign-in, and look-alikes
const WALKS = ["/.well-known/oauth-protected-resource/..\\..\\oauth\\authorize", "/api/.well-known/openid-configuration/..\\..\\berth",
  "/.well-known/oauth-authorization-server/api/..\\..\\oauth\\consent", "/api/mcp\\..\\oauth\\authorize"];
const GATED = ["/", "/join/", "/api/oauth/authorize", "/api/oauth/github/callback", "/api/oauth/consent", "/api/oauth/human",
  "/api/oauth/berth-cosign", "/api/oauth/claim-cosign", "/api/oauth/likeness", "/api/mcpx", "/api/mcp/", "/api/mcp/tools",
  "/api/mcp\n", "/api/oauth/tokens", "/api/oauth/token/x", "/api/town", "/api/world", "/.well-known/oauth-protected-resource/x",
  "/.well-known/oauth-protected-resource/api/mcp/x", "/.well-known/acme-challenge/x", "/.well-known/security.txt", "/x/api/mcp",
  "/API/MCP", "/Api/Mcp", "/api/MCP", "/api/OAuth/Token", "/.WELL-KNOWN/openid-configuration", "/_well-known/openid-configuration"];
test("the gate map lets past exactly the twelve machine paths, each a literal anchored case-sensitive row, and the README's Access list is the same twelve", () => {
  const machine = nginxMap(GATE_MAP, "uat_machine_path");
  assert.equal(machine.exact.size, 0, "no plain string rows: nginx compares those ignoring case");
  // every row is ^<literal>\z: only lowercase letters, digits, '/', '-', '_' and an escaped '.', so no wildcard, tail or alternation
  for (const [, , src] of machine.res) assert.match(src, /^\^(?:[a-z0-9/_-]|\\\.)+\\z$/, `${src} is a literal, anchored at both ends`);
  assert.deepEqual(machine.res.map(([, , src]) => src.slice(1, -2).replace(/\\\./g, ".")).sort(), [...MACHINE_PATHS].sort());
  for (const uri of MACHINE_PATHS) assert.equal(gate(uri), 200, `${uri} must pass without a JWT`);
  const readme = read("README.md");
  for (const p of MACHINE_PATHS) assert.ok(readme.includes("`" + p.slice(1) + "`"), `README step 6 lists ${p.slice(1)} for the Access app`);
  assert.ok(!/`(api\/)?\.well-known\/\*`/.test(readme), "the Access list names exact paths, never a .well-known wildcard");
});
test("the browser half of the sign-in, the site and look-alikes stay gated; a backslash walk is refused even with a JWT", () => {
  for (const uri of GATED) { assert.equal(gate(uri), 403, `${JSON.stringify(uri)} must stay behind Access`); assert.equal(gate(uri, "x"), 200); }
  for (const uri of WALKS) { assert.equal(gate(uri), 400, `${JSON.stringify(uri)} is a backslash walk`); assert.equal(gate(uri, "x"), 400, "refused with a JWT too"); }
});
test("each lock holds alone, and the negatives can fail: restore the open tail AND drop the backslash rule, and the walk gets through", () => {
  const tail = "    ~^(/api)?/\\.well-known/(oauth-protected-resource|oauth-authorization-server|openid-configuration)(/.*)?$ 1;\n";
  const withTail = GATE_MAP.replace("    ~^/\\.well-known/oauth-protected-resource\\z 1;\n", tail);
  assert.notEqual(withTail, GATE_MAP, "the mutation applied");
  // the class rule alone still refuses the walk
  for (const uri of WALKS.slice(0, 3)) assert.equal(gateOf(withTail)(uri), 400, `the backslash rule holds ${uri} with the tail restored`);
  // with the class rule gone too, the old tail lets the walk through: the instance fix is what refuses it then
  const open = withTail.replace(/\n\s*"~\\x5c" 1;/, "");
  assert.notEqual(open, withTail, "the second mutation applied");
  assert.equal(gateOf(open)(WALKS[0]), 200, "both locks off: the walk reaches the office (the bug #1262 found)");
  assert.equal(gate(WALKS[0]), 400, "and the file as committed refuses it");
  // the exact map alone: drop only the backslash rule from the committed file, and the exact rows still gate the walk (403)
  const exactOnly = GATE_MAP.replace(/\n\s*"~\\x5c" 1;/, "");
  assert.notEqual(exactOnly, GATE_MAP, "the third mutation applied");
  for (const uri of WALKS) assert.equal(gateOf(exactOnly)(uri), 403, `the exact rows alone keep ${JSON.stringify(uri)} behind Access`);
  // and the case rule can fail: the same twelve as plain string keys (compared ignoring case) let /API/MCP through
  const plain = GATE_MAP.replace(/^    ~\^(\S+)\\z 1;$/gm, (m, p) => `    ${p.replace(/\\\./g, ".")} 1;`);
  assert.notEqual(plain, GATE_MAP, "the fourth mutation applied");
  assert.equal(gateOf(plain)("/API/MCP"), 200, "plain keys: nginx lets a case variant through");
  assert.equal(gate("/API/MCP"), 403, "the committed anchored rows refuse it");
});
test("the gate refuses by default: any drift in its key refuses, never opens (Truey's finding 4)", () => {
  const refuse = nginxMap(GATE_MAP, "uat_gate_refuse");
  assert.equal(refuse.eval("0:"), "1", "not a machine path, no JWT");
  assert.equal(refuse.eval("1:"), "0"); assert.equal(refuse.eval("1:x"), "0"); assert.equal(refuse.eval("0:x"), "0");
  for (const drift of ["", ":", "x", ":x", "2:x", "01:x"]) assert.equal(refuse.eval(drift), "1", `a drifted key ${JSON.stringify(drift)} refuses`);
});
test("TEXT PIN (weak): nginx-uat.sh installs the map, emits the backslash refusal before the gate, and checks both", () => {
  const sh = read("nginx-uat.sh");
  assert.match(sh, /install -m 0644 "\$HERE\/uat-gate-map\.conf"\s+\/etc\/nginx\/conf\.d\/uat-gate-map\.conf/);
  assert.match(sh, /\\n\\1if \(\$uat_uri_refuse\) \{ return 400; \}\\n\\1if \(\$cf_edge = 0\) \{ return 403; \}\\n\\1if \(\$uat_gate_refuse\) \{ return 403; \}\|' \\/,
    "the generated server block refuses a backslash, then the edge, then the gate, in that order");
  assert.ok(!/\\1if \(\$http_cf_access_jwt_assertion = ""\)/.test(sh), "the old presence-only if is no longer generated");
  assert.match(sh, /grep -c 'if \(\\\$uat_gate_refuse\) \{ return 403; \}' "\$NEWV"\)" = 1 \] \|\| uat_die/);
  assert.match(sh, /grep -c 'if \(\\\$uat_uri_refuse\) \{ return 400; \}' "\$NEWV"\)" = 1 \] \|\| uat_die/);
  assert.match(sh, /the backslash refusal is not before the gate/);
  assert.match(sh, /grep -q 'http_cf_access_jwt_assertion = ""' "\$NEWV" && uat_die/);
});

// THE MARKER AND THE STAMP TRUST SHARE A DIRECTORY (CORE-165, found at the w49 carry 2026-11-28): the first kit wrote
// the marker AS /etc/postmark-uat, and src/stamp-trust.mjs fixes the trust file at /etc/postmark-uat/stamp-trust.json,
// so the trust file could not be made. The marker is now a file inside that directory, and this keeps them apart.
test("the UAT marker is a file inside the stamp trust's directory, never the directory itself or the trust file", async () => {
  const lib = read("lib.sh");
  const marker = /^UAT_MARKER=(\S+)$/m.exec(lib)?.[1];
  const old = /^UAT_MARKER_OLD=(\S+)$/m.exec(lib)?.[1];
  const { UAT_TRUST_PATH } = await import(new URL("../src/stamp-trust.mjs", import.meta.url));
  const trustDir = UAT_TRUST_PATH.slice(0, UAT_TRUST_PATH.lastIndexOf("/"));
  assert.ok(marker && marker.startsWith(trustDir + "/"), `the marker ${marker} lives inside ${trustDir}/`);
  assert.notEqual(marker, UAT_TRUST_PATH, "the marker is not the trust file");
  assert.equal(old, trustDir, "the old layout named is the directory path the trust needs");
  assert.match(lib, /if \[ -f "\$UAT_MARKER_OLD" \]; then\n\s*uat_die "[^"]*Convert it once:/, "the old layout is refused with its one-time conversion named");
  assert.match(read("provision.sh"), /install -d -o root -g root -m 0755 "\$\(dirname "\$UAT_MARKER"\)"/, "provision makes the directory before the marker");
});

test("TEXT PIN (weak): units.sh gives /srv/uat-stubs only to units that already write /srv/postmark-office; the sandboxed ones get nothing", () => {
  const sh = read("units.sh");
  assert.match(sh, /if grep -q '\^ReadWritePaths=\/srv\/postmark-office' "\$f"; then echo "ReadWritePaths=-\/srv\/uat-stubs"; fi/);
  // the premise, measured on the unit files this tree carries: the sandboxes have no such line, the pushers do
  const unit = (n) => readFileSync(join(ROOT, "deploy", n), "utf8");
  for (const pusher of ["postmark-office.service", "postmark-ferry.service", "postmark-crossing-save.service"]) assert.match(unit(pusher), /^ReadWritePaths=\/srv\/postmark-office/m, pusher);
  for (const sandbox of ["postmark-town-seal@.service", "postmark-town-tool@.service"]) assert.doesNotMatch(unit(sandbox), /^ReadWritePaths=\/srv\/postmark-office/m, sandbox);
});

test("TEXT PIN (weak): tunnel.sh restarts the connector after enabling it, so a rotated token is read; uat.slice weighs CPU", () => {
  const sh = read("tunnel.sh").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.ok(!/enable --now cloudflared-uat/.test(sh));
  assert.match(sh, /systemctl enable --quiet cloudflared-uat\.service\nsystemctl restart cloudflared-uat\.service/);
  assert.match(read("uat.slice"), /^CPUWeight=25$/m, "the live box has uat.slice at 25 against letta-town's 1000 (CORE-72 step 1): UAT yields");
  assert.match(read("README.md"), /CPUWeight=25/);
});

test("TEXT PIN (weak): the env template carries no comment on PUBLIC_BASE's own line; the README names the GitHub callback URL", () => {
  const env = read("env/office.env.template");
  assert.match(env, /^PUBLIC_BASE=https:\/\/uat\.postmark\.town\/api$/m, "the value's own line ends at the value");
  assert.match(env, /^POSTMARK_SITE_BASE=https:\/\/uat\.postmark\.town$/m, "resident links use the Testing Site origin");
  assert.match(read("README.md"), /https:\/\/uat\.postmark\.town\/api\/oauth\/github\/callback/);
});

// ── THE INGEST CHECKOUTS READ UAT'S STUBS (CORE-165, 2026-11-28) ─────────────────────────────────────────────────
// On 11-28 the four /srv/world2-lab/ingest-clones/* still had prod's GitHub origin, so UAT's clearing ingested
// prod's live town; and the last guard, reading remotes with root's git, got "dubious ownership" for uat's clones,
// printed no github.com, and passed. The executed half is test/world2-refresh-clone-history.test.mjs (W2_*_URL).
test("TEXT PIN (weak): every UAT unit's uat.conf points W2_TOWN_URL and W2_WORLD_URL at stubs stubs.sh seeds", () => {
  const units = read("units.sh"), stubs = read("stubs.sh");
  assert.match(stubs, /^S=\/srv\/uat-stubs$/m);
  for (const [v, name] of [["W2_TOWN_URL", "postmark"], ["W2_WORLD_URL", "postmark-world"]]) {
    assert.ok(units.includes(`echo "Environment=${v}=/srv/uat-stubs/${name}.git"`), `units.sh sets ${v} to the ${name} stub`);
    assert.match(stubs, new RegExp(`^seed ${name} https://github\.com/postmark-town/${name}\.git `, "m"), `stubs.sh seeds ${name}`);
  }
});

// CORE-205, 2026-11-30: town-rig's stubs were made by a plain `git init --bare`, so HEAD named master, a branch the stub
// never has. `git ls-remote <stub>` then lists no HEAD, npm's git fetch crashes ("Cannot read properties of undefined
// (reading 'sha')"), and the site refresh's WORLD_PACKAGE install failed. EXECUTED: a bare repo made the old way lists no
// HEAD (the control: the bug, reproduced), and the command stubs.sh runs makes it list main's tip. TEXT PIN: seed runs
// that command on a new stub AND on an existing one (a box seeded before the fix is repaired by a re-run).
const HAS_GIT = spawnSync("git", ["--version"], { encoding: "utf8" }).status === 0;
test("stubs.sh: a stub's HEAD names main, so ls-remote lists HEAD and npm can fetch from it (CORE-205)", { skip: HAS_GIT ? false : "needs git on PATH" }, () => {
  const sh = read("stubs.sh");
  const m = /^\s*head_main\(\) \{ sudo -u uat (git -C "\$bare" symbolic-ref HEAD refs\/heads\/main); \}$/m.exec(sh);
  assert.ok(m, "stubs.sh defines head_main as the symbolic-ref of HEAD to main");
  const seed = /^seed\(\) \{[\s\S]*?^\}$/m.exec(sh)?.[0] ?? "";
  assert.match(seed, /if \[ -d "\$bare" \]; then head_main;/, "an existing stub gets HEAD -> main too");
  assert.match(seed, /fetch -q --tags[^\n]*\n\s*head_main\n/, "a new stub gets HEAD -> main after its fetch");
  const g = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } });
  const src = join(SCRATCH, "stub-src"), bare = join(SCRATCH, "stub.git");
  assert.equal(g(SCRATCH, "-c", "init.defaultBranch=main", "init", "-q", src).status, 0);
  writeFileSync(join(src, "a.txt"), "a\n");
  assert.equal(g(src, "add", "a.txt").status, 0);
  assert.equal(g(src, "commit", "-qm", "a").status, 0);
  assert.equal(g(SCRATCH, "-c", "init.defaultBranch=master", "init", "-q", "--bare", bare).status, 0);
  assert.equal(g(bare, "fetch", "-q", src, "+refs/heads/*:refs/heads/*").status, 0);
  assert.equal(g(SCRATCH, "ls-remote", bare, "HEAD").stdout.trim(), "", "control: the old way, ls-remote lists no HEAD");
  const cmd = m[1].split(" ");   // git -C "$bare" <the rest>: the rest runs here, in the bare repo
  assert.deepEqual(cmd.slice(0, 3), ["git", "-C", '"$bare"']);
  assert.equal(g(SCRATCH, "-C", bare, ...cmd.slice(3)).status, 0, `ran stubs.sh's own: ${m[1]}`);
  const tip = g(src, "rev-parse", "HEAD").stdout.trim();
  assert.match(g(SCRATCH, "ls-remote", bare, "HEAD").stdout, new RegExp(`^${tip}\\s+HEAD$`, "m"), "ls-remote lists HEAD at main's tip");
});

test("TEXT PIN (weak): stubs.sh points all four ingest checkouts at their stubs, guards them, and reads every remote as uat", () => {
  const sh = read("stubs.sh");
  for (const [c, s] of [["town", "postmark"], ["town-index", "postmark"], ["world", "postmark-world"], ["world-blessed", "postmark-world"]]) {
    assert.ok(sh.includes(`repoint "$INGEST/${c}" ${s}\n`), `repoint ${c} -> ${s}`);
    assert.ok(sh.includes(`"$INGEST/${c}"`), `the last guard reads ${c}`);
  }
  const bare = sh.split("\n").filter((l) => !l.trim().startsWith("#") && /\bgit -C\b/.test(l) && !/sudo -u uat git -C/.test(l));
  assert.deepEqual(bare, [], "no remote read with root's git: it refuses a uat-owned repo and answers nothing");
  assert.match(sh, /r="\$\(sudo -u uat git -C "\$p" remote -v\)" \|\| uat_die/, "an unreadable remote list is a refusal, not a pass");
});

test("TEXT PIN (weak): the site refresh bakes UAT's town and world: stubs.sh repoints and guards its town checkout; only its unit gets TOWN_REMOTE, WORLD_REMOTE and WORLD_PACKAGE", () => {
  const sh = read("stubs.sh"), units = read("units.sh");
  assert.ok(sh.includes("\nSITE_TOWN=/srv/postmark-site-refresh/town\n"));
  assert.ok(sh.includes('\nrepoint "$SITE_TOWN" postmark\n'), "the site's town checkout points at the town stub");
  assert.ok(sh.includes('"$INGEST/world-blessed" "$SITE_TOWN"; do'), "the last guard reads the site's town checkout");
  // the site refresh's own block, and the only lines in units.sh that name these three (CORE-205: the world pin is
  // resolved against WORLD_REMOTE and installed from WORLD_PACKAGE, so the two must name the same repo)
  const block = /\n {8}if \[ "\$u" = postmark-site-refresh\.service \]; then\n([\s\S]*?)\n {8}fi\n/.exec(units);
  assert.ok(block, "units.sh has the site refresh's own block");
  assert.deepEqual(block[1].split("\n").map((l) => l.trim()), [
    'echo "Environment=TOWN_REMOTE=/srv/uat-stubs/postmark.git"',
    'echo "Environment=WORLD_REMOTE=/srv/uat-stubs/postmark-world.git"',
    'echo "Environment=WORLD_PACKAGE=git+file:///srv/uat-stubs/postmark-world.git"',
  ], "the site refresh's town and world both read UAT's stubs, the world pin and its install from the same one");
  const outside = units.replace(block[0], "\n");
  assert.ok(!/TOWN_REMOTE|WORLD_REMOTE|WORLD_PACKAGE/.test(outside.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n")),
    "no other unit gets them, quoted or not");
  // the arm that lets the guard skip a site checkout not cloned yet: without it a fresh box (stubs.sh before the first
  // site refresh) refuses "cannot read its remotes" (Truey on #1271, finding A: dropping it stayed green)
  assert.ok(sh.includes('case "$p" in "$INGEST"/*|"$SITE_TOWN") [ -d "$p/.git" ] || continue ;; esac'), "the guard skips a site checkout not cloned yet");
});
