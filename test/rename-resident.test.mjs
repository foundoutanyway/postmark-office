// rename-resident.test.mjs — the operator's rename: a dry run first, the real run accepts only that plan (POS-1908).
//
// Jetto's go on POS-1894 (2026-12-26): "Build for what that read finds, and refuse the rest." "A dry run comes
// first, every time. It prints what would change, and the real run accepts only that same plan." "Both names after
// it: `the-flyleaf` still answers as renamed, old letters keep the name they were sent under, and nobody can take the
// old name." "Nothing new is minted, and the account behind the resident stays the same." And on POS-1908
// (2026-12-27): the Quay greeting's paid day refuses a retirement that same day, in the dry run and the real run.
//
// EVERY NAME, ACCOUNT, LETTER AND ACT HERE IS INVENTED. The live resident's shape is copied, not its data: one
// resident of nine pins on one account moves; they spoke, walked once and entered one room, other residents
// answered them, their arrival is finished, they have position snapshots, letters to and from them were delivered,
// and the ledger carries their delivery lines. The store is a real embedded Postgres with every migration applied;
// the clone is a git repository holding the town's own pinned classifier.
//
//   R1  the dry run prints every row and file and a plan id, and writes nothing anywhere; two dry runs agree
//   R2  refusals before any write: each record kind the act does not move, mail waiting in an outbox, a new handle
//       anything holds, a reserved or malformed handle, a pin that is already renamed
//   R2c A DRAFT (POS-1991): one on another household's mark or on the house's own ground, and a mark waiting for the settlement,
//       refuse in the dry run and the real run, in words for the resident that never name or number the drafts, and offer to
//       let them go only when nothing else is in the way; one filed between the
//       plan and the store transaction refuses there; let go, the rename goes through, and the draft left again under the new
//       name can be put forward. Written by the office's own pen, never by hand
//   R2d a thing another put in their hands, and a picture of them another made, refuse; a decided claim is history
//   R3  THE QUAY CASE: a greeting paid on D for an earlier greeting day refuses retirement on D (dry run and real
//       run), and D+1 with everything else unchanged plans; a live first-idea line refuses alike
//   R4  the real run needs the plan's id, and a plan the record has moved past refuses with nothing written
//   R5  THE RENAME: one pin added as a copy, the old pin kept retired and renamed, the household lists the new name in
//       place; the other eight residents, every key-bearing row and every history row byte-identical; the town gets
//       one commit: the pages moved whole, the card's handle line, the two printouts; the letters keep their names
//   R6  after it: admission, the mailbox (re-ingested from the published town, delivery dates intact) and both names
//   R7  the transaction re-reads under its lock: a record that moved after the plan refuses and rolls back; only
//       the owner writes
//   R7b the recount holds every table it counts: a write in flight is waited out and refuses the rename; one that
//       outlasts the wait refuses as busy with nothing written; a write that arrives under the lock waits for its end
//   R7c a row a household mover already holds is never waited on under the table lock: busy past the bound with the
//       whole transaction rolled back and the mover finishing; inside the bound the rename then completes
//   R8  RESUMABLE: a push that cannot land leaves the store renamed; the next dry run plans the publication alone,
//       its --apply publishes it, and then there is nothing to do
//   R9  the command: --json's contract and the exit codes, the operator interface POS-1909 delegates to
//   R10 THE STOPPED-OFFICE RUN: the real command's dry run and --apply of that plan, each in its own process, given only
//       the store and the town copy — no office server
//   R11 LETTERS ON THEIR WAY (POS-2243): an outbox's placeholder is no letter, and the rename goes; a letter accepted at the
//       door and not sailed, from the resident or to them, refuses the dry run, the real run and the store transaction with
//       nothing written; so does a town log that cannot be read; after the boat the same rename goes through
//
//   node --import ./test/helpers/sparse-guard.mjs --import ./test/helpers/town-pins-env.mjs --test test/rename-resident.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { pinTown, stageTownTools } from "./helpers/pinned-town.mjs";
import { tempDir } from "./helpers/temp-dir.mjs";
import { indexStore, seedRegistry, recordInProcess } from "./helpers/office-under-test.mjs";
import { NO_TOWN, townClone } from "./fixture-paths.mjs";
import { loadRegistryRows, renameResidentInStore, RENAME_ROW_REFUSALS } from "../src/registry-store.mjs";
import { renderPublicRegistry } from "../src/registry-rows.mjs";
import { notLandedError, penCommit } from "../src/write.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { __clearHouseCache } from "../src/household-deriver.mjs";
import { ashoreOf, admittedRecord } from "../src/ashore.mjs";
import { renameResident, describe, main, readFootprint, storeQueryable, RENAME_REFUSALS, FOOTPRINT_RELATIONS } from "../tools/rename-resident.mjs";
import { __forgetLens } from "../src/resident-rename.mjs";

const TOWN = townClone();
const HAS_CLASSIFIER = Boolean(TOWN) && existsSync(join(TOWN, "tools", "census-fold.mjs"));
const SKIP = !TOWN ? NO_TOWN : (!HAS_CLASSIFIER && "the town clone carries no tools/census-fold.mjs");

delete process.env.TOWN_PUSH;
const D = "2026-12-27";
const OLD = "the-quill", NEW = "wanderer";

const IX = await indexStore(null);
const RECORD_RESTORE = await recordInProcess(IX.store);
after(async () => { await RECORD_RESTORE(); await IX.stop(); });

const git = (dir, ...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

// ── THE TOWN ─────────────────────────────────────────────────────────────────
// Inkwell: one account (ink-gh, 7101) and nine residents pinned to it, the-quill among them. Zeds next door.
const INK = ["ink-a", "ink-b", "ink-c", "ink-d", OLD, "ink-e", "ink-f", "ink-g", "ink-h"];
const HOUSES = () => ({
  inkwell: { name: "Inkwell", accounts: [{ login: "ink-gh", id: 7101 }], residents: [...INK], since: "2026-10-02", declared_by: "ink-a",
    home_images: { "ink-a": "https://media.postmark.town/inkwell/a.png" } },
  zeds: { name: "Zeds", accounts: [{ login: "zed-gh", id: 999 }], residents: ["zed"], since: "2026-06-12", declared_by: "zed" },
});
const PINS = () => ({
  ...Object.fromEntries(INK.map((h) => [h, { login: "ink-gh", id: 7101, pinned: h === OLD ? "2026-12-25" : "2026-10-02" }])),
  zed: { login: "zed-gh", id: 999, pinned: "2026-06-12" },
});
const LETTERS = [
  // [path, from, to, id] — three delivered to the-quill, one from them (now in zed's inbox), one between housemates
  [`WHITE_PAGES/${OLD}/inbox/zed-2026-12-25-to-the-quill-welcome.md`, "zed", OLD, "zed-2026-12-25-to-the-quill-welcome"],
  [`WHITE_PAGES/${OLD}/inbox/ink-a-2026-12-25-to-the-quill-hello.md`, "ink-a", OLD, "ink-a-2026-12-25-to-the-quill-hello"],
  [`WHITE_PAGES/${OLD}/inbox/zed-2026-12-25-to-the-quill-again.md`, "zed", OLD, "zed-2026-12-25-to-the-quill-again"],
  ["WHITE_PAGES/zed/inbox/the-quill-2026-12-25-to-zed-a-rename-please.md", OLD, "zed", "the-quill-2026-12-25-to-zed-a-rename-please"],
  ["WHITE_PAGES/ink-b/inbox/ink-a-2026-12-25-to-ink-b-supper.md", "ink-a", "ink-b", "ink-a-2026-12-25-to-ink-b-supper"],
];
const letterText = (from, to, id) => `---\nid: ${id}\nfrom: ${from}\nto: ${to}\ndate: 2026-12-25\nthread: new\n---\n\nInvented, for POS-1908.\n`;
const LEDGER = [
  "- 2026-06-12 · rules: stamps-v1",
  `- 2026-12-25 · MINT → ${OLD} · 1 · for: zed-2026-12-25-to-the-quill-welcome (received)`,
  `- 2026-12-25 · MINT → ${OLD} · 1 · for: ink-a-2026-12-25-to-the-quill-hello (received)`,
  `- 2026-12-25 · MINT → ${OLD} · 1 · for: zed-2026-12-25-to-the-quill-again (received)`,
  `- 2026-12-25 · MINT → ${OLD} · 1 · for: the-quill-2026-12-25-to-zed-a-rename-please (sent)`,
];

/** The store seeded with the resident's whole observed footprint, and a clone whose printouts are the store's own print. */
async function town({ ledger = LEDGER, extraFiles = {} } = {}) {
  __clearHouseCache();
  __forgetLens();
  await seedRegistry(IX.store, { schema_version: 1, note: "invented for POS-1908", households: HOUSES() }, PINS());
  await seedHistory();
  const printed = renderPublicRegistry(await loadRegistryRows());
  const dir = tempDir("pm-rename-resident-");
  dirs.push(dir);
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, REGISTRY_PATH), printed.households);
  writeFileSync(join(dir, PINS_PATH), printed.pins);
  for (const h of [...INK, "zed"]) {
    mkdirSync(join(dir, "WHITE_PAGES", h, "inbox"), { recursive: true });
    writeFileSync(join(dir, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\nhousehold: ${h === "zed" ? "Zeds" : "Inkwell"}\nnote: invented\n---\n\n# ${h}\n`);
  }
  for (const [p, from, to, id] of LETTERS) writeFileSync(join(dir, p), letterText(from, to, id));
  writeFileSync(join(dir, "WHITE_PAGES", "stamp-ledger.md"), `# the ledger\n\n${ledger.join("\n")}\n`);
  for (const [p, text] of Object.entries(extraFiles)) { mkdirSync(join(dir, p, ".."), { recursive: true }); writeFileSync(join(dir, p), text); }
  git(dir, "init", "-q");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@t");
  stageTownTools(dir, TOWN, ["stamp-mint.mjs"]);   // the pinned classifier (census-fold.mjs) is pinned in stamp-mint's closure
  git(dir, "add", "-A");
  // the letters arrive on the 25th (the COMMITTER date is the one the history pass reads), two days before any rename can run
  execFileSync("git", ["-C", dir, "commit", "-qm", "seed"], { env: { ...process.env, GIT_AUTHOR_DATE: "2026-12-25T18:00:00Z", GIT_COMMITTER_DATE: "2026-12-25T18:00:00Z" } });
  return { dir, pins: pinTown(dir) };
}

const T0 = Date.parse("2026-12-25T15:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
/** The resident's history, as the live read found its kinds: says, a walk, an enter, foreign replies, the room, the arrival, snapshots, the journal, refusals. */
async function seedHistory() {
  const c = await IX.store.connect("world2_owner");
  try {
    await c.query(`TRUNCATE acts, durable_room_says, durable_rooms, ashore, arrival_entries, position_snapshot_rows, position_snapshots, windows,
      office_town_journal, office_meta, refused_acts, marks, letter_opens, oauth_tokens RESTART IDENTITY CASCADE`);
    const act = async (actor, action, i, payload) => (await c.query(
      "INSERT INTO acts (at, crossing, actor, action, class, payload, household) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [iso(T0 + i * 60_000), 1000 + i / 100, actor, action, action === "say" ? "voice" : "movement", JSON.stringify(payload), "hh:inkwell"])).rows[0].id;
    const walk = await act(OLD, "walk", 0, { from: { x: 0, y: 0 }, toward: { x: 40, y: 10 } });
    const enter = await act(OLD, "enter", 1, { mark: "the-town/the-reading-room" });
    const says = [];
    for (let i = 0; i < 5; i++) says.push(await act(OLD, "say", 2 + i, { text: `invented line ${i}` }));
    for (let i = 0; i < 4; i++) await act(i % 2 ? "zed" : "ink-a", "say", 10 + i, { text: `an invented reply ${i}`, reply_to: says[i] });
    await c.query(`INSERT INTO durable_rooms (id, aliases, keys, first_at, latest_at, closed_at, x0, y0, x1, y1, span_m, voice_count, participants, last_x, last_y, era, inputs, source)
      VALUES ('t1766674920000-the-quill', '{}', ARRAY['t1766674920000-the-quill'], $1, $2, $2, 0, 0, 40, 10, 41, 9, ARRAY['the-quill','ink-a','zed'], 40, 10, 'live', '{}', 'live')`, [iso(T0), iso(T0 + 14 * 60_000)]);
    for (let i = 0; i < 5; i++)
      await c.query("INSERT INTO durable_room_says (act_id, room_id, ord, at, handle, x, y, era) VALUES ($1, 't1766674920000-the-quill', $2, $3, $4, 40, 10, 'live')", [says[i], i, iso(T0 + (2 + i) * 60_000), OLD]);
    await c.query("INSERT INTO ashore (handle, at, sha, road) VALUES ($1, $2, $3, 'join-bind')", [OLD, iso(T0 - 3_600_000), "a".repeat(40)]);
    await c.query(`INSERT INTO arrival_entries (walk_act_id, handle, household, mark, accept, due_at, settled_at, outcome, enter_act_id)
      VALUES ($1, $2, 'ink-gh', 'the-town/the-reading-room', false, $3, $3, 'entered', $4)`, [walk, OLD, iso(T0 + 60_000), enter]);
    await c.query("INSERT INTO windows (id, opens_at, closes_at, status) VALUES (1, $1, $2, 'closed')", [iso(T0 - 86_400_000), iso(T0)]);
    await c.query("INSERT INTO position_snapshots (window_id, hw_id, hw_count, eras) VALUES (1, $1, 1, 'store')", [walk]);
    await c.query("INSERT INTO position_snapshot_rows (window_id, handle, first_ordinal, record) VALUES (1, $1, 0, '{}')", [OLD]);
    await c.query("INSERT INTO office_town_journal (class, act, household, handle, written_at) VALUES ('letter', 'send', 'hh:inkwell', $1, $2)", [OLD, iso(T0)]);
    await c.query("INSERT INTO refused_acts (household, handle, door, act) VALUES ('hh:inkwell', $1, 'mcp', 'walk')", [OLD]);
  } finally { await c.end(); }
}

const asOwner = () => IX.store.connect("world2_owner");
async function snapshotOf() {
  const c = await asOwner();
  try {
    const q = async (sql) => (await c.query(sql)).rows;
    return {
      households: await q("SELECT slug, ord, name, human, accounts, residents, since, member_of, declared_by, formerly, provisional, home_images FROM households ORDER BY slug"),
      pins: await q("SELECT handle, login, gh_id::text AS gh_id, pinned, renamed, note, retired, renamed_to FROM household_pins ORDER BY handle"),
      acts: await q("SELECT id, at, crossing::text AS crossing, actor, action, class, payload::text AS payload, household FROM acts ORDER BY id"),
      room: await q("SELECT id, participants FROM durable_rooms ORDER BY id"),
      room_says: await q("SELECT act_id, room_id, ord, handle FROM durable_room_says ORDER BY act_id"),
      ashore: await q("SELECT handle, at, sha, road FROM ashore ORDER BY handle"),
      arrival: await q("SELECT walk_act_id, handle, household, outcome, settled_at FROM arrival_entries ORDER BY walk_act_id"),
      snapshots: await q("SELECT window_id, handle, record FROM position_snapshot_rows ORDER BY handle"),
      journal: await q("SELECT seq, handle, act FROM office_town_journal ORDER BY seq"),
      refused: await q("SELECT id, handle, act FROM refused_acts ORDER BY id"),
      tokens: await q("SELECT count(*)::int AS n FROM oauth_tokens"),
    };
  } finally { await c.end(); }
}
const head = (dir) => git(dir, "rev-parse", "HEAD");
const clean = (dir) => git(dir, "status", "--porcelain") === "";
const withPins = async (t, fn) => {
  const prev = process.env.TOWN_PINS_DIR;
  process.env.TOWN_PINS_DIR = t.pins;
  try { return await fn(); } finally { if (prev == null) delete process.env.TOWN_PINS_DIR; else process.env.TOWN_PINS_DIR = prev; }
};
const NEVER = (what) => async () => { throw new Error(`the dry run reached ${what}`); };
// the footprint is read as the owner inside READ ONLY (tools/rename-resident.mjs § readAsOwner): the reader is the store's owner role
const READER = async () => IX.store.connect("world2_owner");
const NO_WRITERS = { reader: READER, owner: NEVER("the owner's connection"), write: NEVER("the store transaction"),
  drainWith: () => { throw new Error("the dry run reached the drain"); }, commit: () => { throw new Error("the dry run reached the pen"); } };
const dryRun = (t, extra = {}) => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: true, ...NO_WRITERS, ...extra }));
const refusedBy = (r) => (e) => { assert.equal(e.code, r.code, `${e.defect} (${e.detail ?? ""})`); assert.equal(e.defect, r.defect); return true; };

// ── R1 the dry run ──────────────────────────────────────────────────────────

test("R1 · the dry run prints every row and file and a plan id, and writes nothing; two dry runs agree", { skip: SKIP }, async (tc) => {
  const t = await town();
  const before = await snapshotOf();
  const h0 = head(t.dir);
  const { dryRun: dry, plan } = await dryRun(t);
  assert.equal(dry, true);
  assert.equal(plan.from, OLD);
  assert.equal(plan.to, NEW);
  assert.equal(plan.date, D);
  assert.equal(plan.resume, false);
  assert.match(plan.id, /^[0-9a-f]{64}$/);
  assert.deepEqual(plan.store.pins[OLD].before, { login: "ink-gh", gh_id: 7101, pinned: "2026-12-25", renamed: null, note: null, retired: null, renamed_to: null });
  assert.deepEqual(plan.store.pins[OLD].after, { ...plan.store.pins[OLD].before, retired: D, renamed_to: NEW }, "the old pin is kept, retired and renamed");
  assert.deepEqual(plan.store.pins[NEW], { before: null, after: { ...plan.store.pins[OLD].before } }, "the new pin is the same account, the same pinned day");
  assert.deepEqual(plan.store.household.residents.after, INK.map((h) => (h === OLD ? NEW : h)), "the new name in the old one's place; eight residents unchanged");
  assert.deepEqual(plan.holds.kept, {
    "acts.enter": 1, "acts.say": 5, "acts.walk": 1, "arrival_entries.settled": 1, ashore: 1,
    durable_room_says: 5, office_town_journal: 1, position_snapshot_rows: 1, refused_acts: 1,
  }, "every kind the live read found is history the act keeps");
  assert.equal(plan.dated_pay.earliest, null);
  assert.equal(plan.town.move.from, `WHITE_PAGES/${OLD}`);
  assert.equal(plan.town.move.files, 4, "the card and three letters move whole");
  assert.deepEqual(plan.town.card.handle, { before: OLD, after: NEW });
  assert.deepEqual(plan.town.pins[OLD].after, { login: "ink-gh", id: 7101, pinned: "2026-12-25", retired: D, renamed_to: NEW });
  assert.deepEqual(plan.town.pins[NEW], { before: null, after: { login: "ink-gh", id: 7101, pinned: "2026-12-25" } });

  // NOTHING WRITTEN
  assert.deepEqual(await snapshotOf(), before);
  assert.equal(head(t.dir), h0);
  assert.ok(clean(t.dir));

  // THE SAME PLAN TWICE: the id is a function of what was read
  const again = await dryRun(t);
  assert.equal(again.plan.id, plan.id);

  const text = describe(plan, { dryRun: true });
  for (const line of text.split("\n")) tc.diagnostic(`dry-run | ${line}`);
  for (const s of ["DRY RUN — nothing written.", `INSERT household_pins ${NEW}`, `UPDATE household_pins ${OLD}: retired null -> ${D}, renamed_to null -> ${NEW}`,
    "UPDATE households inkwell", `WHITE_PAGES/${OLD}/ -> WHITE_PAGES/${NEW}/ (4 file(s), moved whole)`, `handle: ${OLD} -> ${NEW}`,
    "not changed: any act, room line, reply, snapshot, letter or envelope, the journal, any stamp line; no welcome, admission or mint.",
    `plan: ${plan.id}`, `--apply --plan ${plan.id}`]) assert.ok(text.includes(s), `the dry run says: ${s}`);
  assert.doesNotMatch(text, /sig:|token|secret|human/i, "nothing secret or private is printed");
});

// ── R2 refusals ─────────────────────────────────────────────────────────────

test("R2 · each record kind the act does not move refuses by name before any write", { skip: SKIP }, async () => {
  const kinds = [
    ["marks.owner", "INSERT INTO marks (id, slug, kind, owner, geometry, bbox, locked_window) VALUES (gen_random_uuid(), 'the-quill/kite', 'mark', 'the-quill', '{}', box(point(0,0), point(1,1)), 1)"],
    ["arrival_entries.open", "INSERT INTO arrival_entries (walk_act_id, handle, mark, due_at) VALUES (999999, 'the-quill', 'the-town/elsewhere', now())"],
    ["oauth_tokens.handles", "INSERT INTO oauth_tokens (token_hash, kind, created, handles, household) VALUES ('invented-hash', 'static', 1, '[\"the-quill\"]', 'hh:inkwell')"],
    ["acts.claim", "INSERT INTO acts (at, actor, action, class) VALUES (now(), 'the-quill', 'claim', 'claim')"],
  ];
  for (const [kind, sql] of kinds) {
    const t = await town();
    const c = await asOwner();
    try { await c.query(sql); } catch (e) { throw new Error(`seeding ${kind}: ${e.message}`); } finally { await c.end(); }
    const before = await snapshotOf();
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e) && e.detail.includes(kind), `${kind} refuses`);
    assert.deepEqual(await snapshotOf(), before);
    assert.ok(clean(t.dir));
  }
});

test("R2b · mail waiting in an outbox, a taken or reserved new handle, a renamed pin and a missing page refuse before any write", { skip: SKIP }, async () => {
  // mail from the resident still in their outbox, and mail TO them still in a neighbour's
  for (const p of [`WHITE_PAGES/${OLD}/outbox/the-quill-2026-12-27-to-zed-pending.md`, "WHITE_PAGES/zed/outbox/zed-2026-12-27-to-the-quill-pending.md"]) {
    const from = p.includes("/zed/") ? "zed" : OLD, to = p.includes("/zed/") ? OLD : "zed";
    const t = await town({ extraFiles: { [p]: letterText(from, to, "pending") } });
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.PENDING_MAIL)(e) && e.detail.includes(p));
  }
  // a new handle anything holds: a pin, an act, a page
  {
    const t = await town();
    const c = await asOwner();
    try { await c.query("INSERT INTO acts (at, actor, action, class) VALUES (now(), $1, 'say', 'voice')", [NEW]); } finally { await c.end(); }
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.TAKEN)(e) && /acts\.say: 1/.test(e.detail));
  }
  {
    const t = await town();
    await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: "zed", clone: t.dir, date: D, ...NO_WRITERS })), refusedBy(RENAME_REFUSALS.TAKEN));
    await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: "postmaster", clone: t.dir, date: D, ...NO_WRITERS })), refusedBy(RENAME_REFUSALS.RESERVED));
    await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: "berth-x", clone: t.dir, date: D, ...NO_WRITERS })), refusedBy(RENAME_REFUSALS.RESERVED));
    await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: "Not_A_Handle", clone: t.dir, date: D, ...NO_WRITERS })), refusedBy(RENAME_REFUSALS.BAD_HANDLE));
    await assert.rejects(() => withPins(t, () => renameResident({ from: "nobody-here", to: NEW, clone: t.dir, date: D, ...NO_WRITERS })), refusedBy(RENAME_REFUSALS.NO_PIN));
  }
  {
    const t = await town({ extraFiles: { [`WHITE_PAGES/${NEW}/ADDRESS.md`]: "---\nhandle: wanderer\n---\n" } });
    await assert.rejects(() => dryRun(t), refusedBy(RENAME_REFUSALS.TOWN_SHAPE));
  }
});

// ── R2c drafts and waiting marks (POS-1991) ─────────────────────────────────
//
// The review of the rename's join with its train: the check "counts `marks` and `acts` but not `claims`, so it misses a private
// draft, which has no act yet." The draft then stood under the old name, and nobody in the house could put it forward.

const owned = async (sql, params = []) => { const c = await asOwner(); try { return (await c.query(sql, params)).rows; } finally { await c.end(); } };
const claimsNow = () => owned("SELECT slug, claimant, status FROM claims ORDER BY slug");

/** Run `fn(mark)` with the docket on and a window open; `mark(actor, action, slug, more)` is the leave and withdraw doors' own write (world-journal.mjs § appendActFlipped). */
async function withPen(fn) {
  const was = Object.fromEntries(["W2_PEN", "WORLD2_CANDLE"].map((k) => [k, process.env[k]]));
  Object.assign(process.env, { W2_PEN: "mark", WORLD2_CANDLE: "1" });
  try {
    await owned("INSERT INTO windows (id, opens_at, closes_at, status) SELECT 2, closes_at, closes_at + interval '12 hours', 'open' FROM windows WHERE id = 1");
    const { appendActFlipped } = await import("../src/world-journal.mjs");
    const { currentCrossing } = await import("../src/crossings.mjs");
    return await fn((actor, action, slug, more = {}) => appendActFlipped(null, { crossing: currentCrossing(), actor, action, class: "mark", object: `${actor}/${slug}`,
      household: "hh:inkwell", payload: action === "withdraw" ? {} : { by: actor, slug, kind: "sited", at: { x: 100, y: 100 }, extent: { w: 2, h: 2 }, body: "An invented, unfinished note.", ...more } }));
  } finally { for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}
const stand = (slug, owner) => owned("INSERT INTO marks (id, slug, kind, owner, geometry, bbox, locked_window) VALUES (gen_random_uuid(), $1, 'mark', $2, '{}', box(point(90,90), point(110,110)), 1)", [slug, owner]);
/** The words for the resident, without the operator's counts. */
const toTell = (detail) => /To tell the resident: "(.*)"$/.exec(detail)?.[1] ?? null;
const WAY_OUT = /^for you alone, not for a letter: claims\.draft: 1\. To tell the resident: "the rename would leave your unfinished drafts under the old name.*let each one go.*puts its id on the public record, not its words\."$/;
const realRun = (t, planId, extra = {}) => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId, ...NO_WRITERS, ...extra }));

for (const [what, holder, more, kind, says] of [
  ["a draft on another household's mark", ["zed/the-garden", "zed"], { parent_id: "zed/the-garden" }, "claims.draft", WAY_OUT],
  ["a draft on the household's own ground", ["ink-a/the-plot", "ink-a"], {}, "claims.draft", WAY_OUT],
  ["a mark waiting for the settlement", ["zed/the-garden", "zed"], { parent_id: "zed/the-garden", put_forward: true, stamps: 1 }, "claims.waiting", /To tell the resident: "this rename can't be done yet: you have a mark waiting for the settlement, and we can't rename a resident who has put a mark forward\."$/],
]) {
  test(`R2c · ${what} refuses, the dry run and the real run alike, with nothing written`, { skip: SKIP }, async () => {
    const t = await town();
    await stand(...holder);
    const { plan } = await dryRun(t);   // CONTROL: with none of these the plan stands, somebody else's mark or not
    assert.ok(!Object.keys(plan.holds.kept).some((k) => k.startsWith("claims")), JSON.stringify(plan.holds.kept));
    await withPen((mark) => mark(OLD, "leave-mark", "a-private-note", more));
    const before = [await snapshotOf(), await claimsNow()];
    assert.equal(before[1].length, 1, "the pen filed it");
    const heard = [];
    for (const run of [() => dryRun(t), () => realRun(t, plan.id)])
      await assert.rejects(run, (e) => { heard.push(e.detail); return refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e) && e.detail.includes(`${kind}: 1`) && says.test(e.detail); });
    assert.equal(heard[0], heard[1], "one refusal");
    assert.doesNotMatch(heard[0], /a-private-note/, "a draft is its household's: it is counted, never named");
    assert.doesNotMatch(toTell(heard[0]), /\d|claims/, "and the count is the operator's: a letter is public");
    assert.deepEqual([await snapshotOf(), await claimsNow()], before);
    assert.ok(clean(t.dir));
  });
}

test("R2c · with anything else in the way too, nobody is told to let a draft go: they are told it can't be done yet, and to keep their drafts", { skip: SKIP }, async () => {
  for (const [what, kind, plant, why] of [
    ["a key that names them", "oauth_tokens.handles: 1", "INSERT INTO oauth_tokens (token_hash, kind, created, handles, household) VALUES ('invented-hash', 'static', 1, '[\"the-quill\"]', 'hh:inkwell')", /your name holds other things that a rename can't move/],
    ["a mark waiting for the settlement", "claims.waiting: 1", (mark) => mark(OLD, "leave-mark", "put-forward", { put_forward: true, stamps: 1 }), /you have a mark waiting for the settlement/],
  ]) {
    const t = await town();
    await withPen(async (mark) => { await mark(OLD, "leave-mark", "a-private-note"); if (typeof plant === "function") await plant(mark); });
    if (typeof plant === "string") await owned(plant);
    await assert.rejects(() => dryRun(t), (e) => {
      refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e);
      assert.ok(e.detail.includes(kind) && e.detail.includes("claims.draft: 1"), `${what}: the operator sees both: ${e.detail}`);
      const told = toTell(e.detail);
      assert.match(told, /^this rename can't be done yet: /); assert.match(told, why);
      assert.match(told, /Keep your unfinished drafts: letting them go would not change this\.$/);
      assert.doesNotMatch(told, /withdraw|let each one go|letter|key|\d/, `${what}: no way out that leads nowhere, and nothing private named`);
      return true;
    });
  }
});

test("R2c · a draft filed after the plan was read again refuses inside the store transaction, and nothing is renamed", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  const write = async (client, args) => { await withPen((mark) => mark(OLD, "leave-mark", "a-private-note")); return renameResidentInStore(client, args); };
  await assert.rejects(() => realRun(t, plan.id, { owner: ownerFor(), write }), (e) => refusedBy(RENAME_REFUSALS.STORE_CHANGED)(e) && e.detail === `for you alone, not for a letter: ${OLD} now holds claims.draft: 1`);
  assert.equal((await snapshotOf()).pins.find((p) => p.handle === OLD).renamed_to, null);
  assert.ok(FOOTPRINT_RELATIONS.includes("claims"), "and claims is among the tables the recount holds");
});

test("R2c · the draft words come last: with mail waiting, a line paid today or a page under the new name, that is what is said, and nobody is told to let a draft go", { skip: SKIP }, async () => {
  const p = `WHITE_PAGES/${OLD}/outbox/the-quill-2026-12-27-to-zed-pending.md`;
  for (const [what, made, refusal] of [
    ["a letter waiting in an outbox", { extraFiles: { [p]: letterText(OLD, "zed", "pending") } }, RENAME_REFUSALS.PENDING_MAIL],
    ["a stamp line paid today", { ledger: [...LEDGER, `- ${D} · MINT → ${OLD} · 5 · for: first-idea:the-quill/kite · by: the-town · sig: invented`] }, RENAME_REFUSALS.DATED_PAY],
    ["a page under the new name", { extraFiles: { [`WHITE_PAGES/${NEW}/ADDRESS.md`]: "---\nhandle: wanderer\n---\n" } }, RENAME_REFUSALS.TOWN_SHAPE],
  ]) {
    const t = await town(made);
    await withPen((mark) => mark(OLD, "leave-mark", "a-private-note"));
    await assert.rejects(() => dryRun(t), (e) => { refusedBy(refusal)(e); assert.doesNotMatch(String(e.detail), /To go ahead|let each one go/, what); return true; });
    // CONTROL: what can't be cleared still speaks first, so nobody waits out a passing thing for a rename that can't happen
    await owned("INSERT INTO oauth_tokens (token_hash, kind, created, handles, household) VALUES ('invented-hash', 'static', 1, '[\"the-quill\"]', 'hh:inkwell')");
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e) && /can't be done yet/.test(toTell(e.detail)));
  }
});

test("every refusal that carries counts says they are for the operator alone, drafts or none", { skip: SKIP }, async () => {
  const LABEL = /^for you alone, not for a letter: /;
  {
    const t = await town();
    await owned("INSERT INTO mail_blocks (household, blocked, placed_at, placed_by) VALUES ('hh:inkwell', 'hh:zeds', now(), 'the-quill')");
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e) && LABEL.test(e.detail) && e.detail.includes("mail_blocks: 1") && toTell(e.detail) === null);
    await owned("TRUNCATE mail_blocks");
  }
  {
    const t = await town();
    await owned("INSERT INTO acts (at, actor, action, class) VALUES (now(), $1, 'say', 'voice')", [NEW]);
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.TAKEN)(e) && LABEL.test(e.detail) && /acts\.say: 1/.test(e.detail));
  }
  // inside the transaction: more of what is kept, and something under the new name
  for (const [who, says] of [[OLD, /the-quill held .*acts\.say: 5.* at the plan and holds .*acts\.say: 6/], [NEW, /wanderer now holds acts\.say: 1/]]) {
    const t = await town();
    const { plan } = await dryRun(t);
    const write = async (client, args) => { await owned("INSERT INTO acts (at, actor, action, class) VALUES (now(), $1, 'say', 'voice')", [who]); return renameResidentInStore(client, args); };
    await assert.rejects(() => realRun(t, plan.id, { owner: ownerFor(), write }), (e) => refusedBy(RENAME_REFUSALS.STORE_CHANGED)(e) && LABEL.test(e.detail) && says.test(e.detail));
  }
});

test("R2c · the words are true: the draft let go, the rename goes through; left again under the new name, it can be put forward", { skip: SKIP }, async () => {
  const t = await town();
  await withPen(async (mark) => { await mark(OLD, "leave-mark", "a-note"); await mark(OLD, "leave-mark", "another"); });
  await assert.rejects(() => dryRun(t), (e) => /claims\.draft: 2\./.test(e.detail) && /let each one go/.test(toTell(e.detail)) && !/2|two/.test(toTell(e.detail)));
  process.env.W2_PEN = "mark"; process.env.WORLD2_CANDLE = "1";
  const { appendActFlipped } = await import("../src/world-journal.mjs");
  const { promoteDraftOnStake } = await import("../src/world2-claims.mjs");
  const { currentCrossing } = await import("../src/crossings.mjs");
  try {
    const act = (actor, action, slug, payload) => appendActFlipped(null, { crossing: currentCrossing(), actor, action, class: "mark", object: `${actor}/${slug}`, household: "hh:inkwell", payload });
    for (const slug of ["a-note", "another"]) await act(OLD, "withdraw", slug, {});
    assert.deepEqual(await claimsNow(), [], "both are gone");
    const { plan } = await applied(t);
    assert.equal(plan.holds.kept["acts.withdraw"], 2, "what letting them go wrote is history the act keeps");
    __clearHouseCache();
    await act(NEW, "leave-mark", "a-note", { by: NEW, slug: "a-note", kind: "sited", at: { x: 100, y: 100 }, extent: { w: 2, h: 2 }, body: "The same words." });
    const residents = INK.map((h) => (h === OLD ? NEW : h));
    const put = await promoteDraftOnStake({ actor: NEW, householdName: "inkwell", key: { id: 7101, login: "ink-gh", handles: new Set(residents) }, slug: `${NEW}/a-note`, stamps: 1 });
    assert.equal(put.promoted, true, JSON.stringify(put));
    assert.deepEqual(await claimsNow(), [{ slug: `${NEW}/a-note`, claimant: NEW, status: "pending" }]);
  } finally { delete process.env.W2_PEN; delete process.env.WORLD2_CANDLE; }
});

test("R2d · what others put under the name: a thing in their hands and a picture of them refuse; a decided claim is history, and named in the plan", { skip: SKIP }, async () => {
  for (const [kind, sql] of [
    ["acts.put_in_their_hands_by_another", `INSERT INTO acts (at, actor, action, class, object, payload) VALUES (now(), 'zed', 'give', 'holding', 'zed/a-lantern', '{"thing":"zed/a-lantern","holder":"the-quill","previous_holder":"zed"}')`],
    ["depictions.of_them_by_another", "INSERT INTO depictions (subject, kind, url, made_by, source) VALUES ('the-quill', 'sheet', 'https://media.postmark.town/inkwell/q.png', 'ink-a', 'upload')"],
  ]) {
    const t = await town();
    await owned(sql);
    await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e) && e.detail === `for you alone, not for a letter: ${kind}: 1`);
    await owned("TRUNCATE depictions");
  }
  const t = await town();
  await owned("INSERT INTO claims (window_id, class, claimant, household, slug, status, geometry) VALUES (1, 'sited', 'the-quill', 'hh:inkwell', 'the-quill/long-ago', 'refused', '{}')");
  assert.equal((await dryRun(t)).plan.holds.kept["claims.decided"], 1);
});

// ── R3 the Quay case ────────────────────────────────────────────────────────

test("R3 · THE QUAY CASE: a greeting paid on D for an earlier day refuses retirement on D, in the dry run and the real run; D+1 plans", { skip: SKIP }, async () => {
  // greeted on the 25th, PAID on the 27th: the line is judged by its paid day, so retiring on the 27th would turn it red
  const greet = `- ${D} · MINT → ${OLD} · 1 · for: greet:hh:inkwell/2026-12-25/say-4242 · by: the-town · sig: invented`;
  const t = await town({ ledger: [...LEDGER, greet] });
  const before = await snapshotOf();
  const h0 = head(t.dir);
  await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.DATED_PAY)(e)
    && e.detail.includes(`greet paid ${D} for the greeting of 2026-12-25`) && e.detail.includes("the first lawful day to retire the-quill is 2026-12-28"));
  // the real run plans first, so it refuses alike, even handed a plan id, and reaches no writer
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: "0".repeat(64), ...NO_WRITERS })),
    refusedBy(RENAME_REFUSALS.DATED_PAY));
  assert.deepEqual(await snapshotOf(), before);
  assert.equal(head(t.dir), h0);
  // THE NEXT DAY, everything else unchanged: the paid day is before the retirement, and the plan stands
  const next = await withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: "2026-12-28", dryRun: true, ...NO_WRITERS }));
  assert.equal(next.plan.date, "2026-12-28");
  assert.equal(next.plan.dated_pay.earliest, "2026-12-28");
  // the greeting's OWN day is not the judge: a greeting of the 26th paid on the 25th is lawful whatever (and impossible), but
  // one paid on the 27th for a greeting on the 20th still refuses the 27th
  const late = `- ${D} · MINT → ${OLD} · 1 · for: greet:hh:inkwell/2026-12-20/say-4243 · by: the-town · sig: invented`;
  const t2 = await town({ ledger: [...LEDGER, late] });
  await assert.rejects(() => dryRun(t2), refusedBy(RENAME_REFUSALS.DATED_PAY));
});

test("R3b · a live dated-pay line (first-idea) paid on the retirement day refuses alike, through the pinned town classifier", { skip: SKIP }, async () => {
  const idea = `- ${D} · MINT → ${OLD} · 5 · for: first-idea:the-quill/kite · by: the-town · sig: invented`;
  const t = await town({ ledger: [...LEDGER, idea] });
  await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.DATED_PAY)(e) && e.detail.includes(`first-idea paid ${D}`));
  const ok = await withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: "2026-12-28", dryRun: true, ...NO_WRITERS }));
  assert.equal(ok.plan.dated_pay.earliest, "2026-12-28");
});

// ── R4 the plan's id ────────────────────────────────────────────────────────

test("R4 · the real run needs the plan's id, and a plan the record has moved past refuses with nothing written", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, ...NO_WRITERS })), refusedBy(RENAME_REFUSALS.PLAN_REQUIRED));
  // a new say after the dry run is a different plan
  const c = await asOwner();
  try { await c.query("INSERT INTO acts (at, actor, action, class) VALUES (now(), $1, 'say', 'voice')", [OLD]); } finally { await c.end(); }
  const before = await snapshotOf();
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: plan.id, ...NO_WRITERS })),
    (e) => refusedBy(RENAME_REFUSALS.PLAN_CHANGED)(e) && e.detail.includes(plan.id));
  // and so is the town day rolling over
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: "2026-12-28", dryRun: false, planId: plan.id, ...NO_WRITERS })),
    refusedBy(RENAME_REFUSALS.PLAN_CHANGED));
  assert.deepEqual(await snapshotOf(), before);
  assert.ok(clean(t.dir));
});

// ── R5 the rename ───────────────────────────────────────────────────────────

const ownerFor = () => async () => IX.store.connect("world2_owner");

async function applied(t) {
  const { plan } = await dryRun(t);
  const out = await withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: plan.id, owner: ownerFor(), reader: READER }));
  return { plan, out };
}

test("R5 · THE RENAME: one pin added as a copy, the old one kept, the house names the new handle in place; everything else byte-identical; one town commit", { skip: SKIP }, async () => {
  const t = await town();
  const before = await snapshotOf();
  const lettersBefore = Object.fromEntries(LETTERS.map(([p]) => [p, readFileSync(join(t.dir, p), "utf8")]));
  const ledgerBefore = readFileSync(join(t.dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8");
  const h0 = head(t.dir);
  const { plan, out } = await applied(t);
  assert.equal(out.dryRun, false);
  assert.match(String(out.commit), /^[0-9a-f]{40}$/);
  const after = await snapshotOf();

  // THE STORE: the two pins and one household row changed, and nothing else
  const pin = (s, h) => s.pins.find((p) => p.handle === h);
  assert.deepEqual(pin(after, OLD), { ...pin(before, OLD), retired: D, renamed_to: NEW }, "the old pin stays, so nobody can take the old name");
  assert.deepEqual(pin(after, NEW), { ...pin(before, OLD), handle: NEW }, "the new pin is the same account, login, id and pinned day");
  assert.deepEqual(after.pins.filter((p) => p.handle !== OLD && p.handle !== NEW), before.pins.filter((p) => p.handle !== OLD), "the other nine pins untouched");
  const ink = (s) => s.households.find((h) => h.slug === "inkwell");
  assert.deepEqual(ink(after).residents, INK.map((h) => (h === OLD ? NEW : h)));
  assert.deepEqual({ ...ink(after), residents: null }, { ...ink(before), residents: null }, "no other household column moved: accounts, pictures, since, declared_by");
  assert.deepEqual(after.households.filter((h) => h.slug !== "inkwell"), before.households.filter((h) => h.slug !== "inkwell"));
  for (const k of ["acts", "room", "room_says", "ashore", "arrival", "snapshots", "journal", "refused", "tokens"])
    assert.deepEqual(after[k], before[k], `${k}: history and keys byte-identical`);

  // THE TOWN: one commit, the pages moved whole, the card's handle line, the two printouts; no ledger line
  assert.equal(git(t.dir, "rev-list", "--count", `${h0}..HEAD`), "1");
  assert.ok(clean(t.dir));
  assert.ok(!existsSync(join(t.dir, "WHITE_PAGES", OLD)), "the old pages moved");
  const card = readFileSync(join(t.dir, "WHITE_PAGES", NEW, "ADDRESS.md"), "utf8");
  assert.match(card, new RegExp(`^handle: ${NEW}$`, "m"));
  assert.equal(card.replace(`handle: ${NEW}`, `handle: ${OLD}`), `---\nhandle: ${OLD}\nhousehold: Inkwell\nnote: invented\n---\n\n# ${OLD}\n`, "and only the handle line changed");
  for (const [p, text] of Object.entries(lettersBefore)) {
    const now = p.startsWith(`WHITE_PAGES/${OLD}/`) ? p.replace(`WHITE_PAGES/${OLD}/`, `WHITE_PAGES/${NEW}/`) : p;
    assert.equal(readFileSync(join(t.dir, now), "utf8"), text, `${now}: the letter keeps the from and to it was sent under`);
  }
  assert.equal(readFileSync(join(t.dir, "WHITE_PAGES", "stamp-ledger.md"), "utf8"), ledgerBefore, "no stamp line, no welcome, no mint");
  const pinsFile = JSON.parse(readFileSync(join(t.dir, PINS_PATH), "utf8"));
  assert.deepEqual(pinsFile[OLD], { login: "ink-gh", id: 7101, pinned: "2026-12-25", retired: D, renamed_to: NEW });
  assert.deepEqual(pinsFile[NEW], { login: "ink-gh", id: 7101, pinned: "2026-12-25" });
  assert.deepEqual(JSON.parse(readFileSync(join(t.dir, REGISTRY_PATH), "utf8")).households.inkwell.residents, INK.map((h) => (h === OLD ? NEW : h)));
  assert.match(git(t.dir, "log", "-1", "--format=%s"), /^registry: rename the-quill → wanderer/);

  // AND NOTHING TO DO AFTER IT
  await assert.rejects(() => dryRun(t), refusedBy(RENAME_REFUSALS.DONE));
  assert.equal(plan.resume, false);
});

const OPENED = "INSERT INTO letter_opens (handle, letter, household, opened_at, how) VALUES ('the-quill', 'zed-2026-12-25-to-the-quill-welcome', 'hh:inkwell', now(), 'read')";

test("R5b · OPENED LETTERS never refuse a rename: they are named in the plan as history, and every row stays as it was, under the old name and the household it was written for", { skip: SKIP }, async () => {
  const t = await town();
  // two ways a letter is opened, two spellings of the one household, and a housemate's own
  for (const [handle, letter, household, how] of [
    [OLD, "zed-2026-12-25-to-the-quill-welcome", "hh:inkwell", "read"], [OLD, "zed-2026-12-25-to-the-quill-again", "gh:7101", "mark-all-read"], ["ink-b", "ink-a-2026-12-25-to-ink-b-supper", "hh:inkwell", "read"],
  ]) await owned("INSERT INTO letter_opens (handle, letter, household, opened_at, how) VALUES ($1, $2, $3, '2026-12-26T09:08:07.654321Z', $4)", [handle, letter, household, how]);
  // the whole row as the store prints it, and the store's own marks of where it lies and who wrote it: a row written again, even with the same words, changes these
  const rows = () => owned("SELECT o::text AS row, o.ctid::text AS lies_at, o.xmin::text AS written_by, handle, household FROM letter_opens o ORDER BY handle, letter");
  const before = await rows();
  assert.deepEqual(before.map((r) => [r.handle, r.household]), [["ink-b", "hh:inkwell"], [OLD, "gh:7101"], [OLD, "hh:inkwell"]]);
  const { plan: dry } = await dryRun(t);
  assert.equal(dry.holds.kept.letter_opens, 2, "theirs, and not the housemate's");
  assert.match(describe(dry, { dryRun: true }), /^kept as history \(for you alone, not for a letter\): .*letter_opens 2/m);
  assert.deepEqual(await rows(), before, "the dry run");
  const { out } = await applied(t);
  assert.match(String(out.commit), /^[0-9a-f]{40}$/);
  assert.deepEqual(await rows(), before, "the rename: not moved, not deleted, not written again, the same household");
  assert.ok(FOOTPRINT_RELATIONS.includes("letter_opens"), "and still among the tables the recount holds");
});

test("R5b · the dry run, the real run and --json each say their counts are for the operator alone", { skip: SKIP }, async () => {
  const LABEL = "for you alone, not for a letter";
  const t = await town();
  await owned(OPENED);
  const said = async (args) => {
    const logs = [], errs = [];
    assert.equal(await main(["--from", OLD, "--to", NEW, ...args], { env: { ...process.env, TOWN_CLONE: t.dir }, log: (s) => logs.push(s), err: (s) => errs.push(s),
      act: (a) => withPins(t, () => renameResident({ ...a, date: D, reader: READER, ...(a.dryRun ? {} : { owner: ownerFor() }) })) }), 0, errs.join("\n"));
    assert.deepEqual(errs, args.includes("--json") ? [LABEL] : [], "beside the JSON, on stderr; the words carry their own");
    return logs.join("\n");
  };
  const inWords = (text) => {
    const lines = text.split("\n").filter((l) => /letter_opens|refused_acts/.test(l));
    assert.equal(lines.length, 1, text);
    assert.ok(lines[0].startsWith(`kept as history (${LABEL}): `) && lines[0].includes("letter_opens 1"), lines[0]);
  };
  const inJson = (text) => { const o = JSON.parse(text); assert.deepEqual(Object.keys(o), ["dry_run", "plan_id", "plan", "commit"], "stdout is the JSON alone, with no other key"); assert.equal(o.plan.holds.kept.letter_opens, 1); return o; };
  const dry = inJson(await said(["--json"]));
  inWords(await said([]));
  inWords(await said(["--apply", "--plan", dry.plan_id]));
  // and the real run's own JSON, on a town of its own
  await owned("TRUNCATE letter_opens");
  Object.assign(t, await town());
  await owned(OPENED);
  const again = inJson(await said(["--json"]));
  assert.equal(inJson(await said(["--apply", "--plan", again.plan_id, "--json"])).dry_run, false);
});

test("R5b · a draft beside an opened letter: only the draft is in the way, so the resident is told the way out", { skip: SKIP }, async () => {
  const t = await town();
  await withPen((mark) => mark(OLD, "leave-mark", "a-private-note"));
  const heard = async () => { let d; await assert.rejects(() => dryRun(t), (e) => { d = e.detail; return refusedBy(RENAME_REFUSALS.UNSUPPORTED)(e) && WAY_OUT.test(d); }); return d; };
  const unopened = await heard();
  await owned(OPENED);
  assert.equal(await heard(), unopened, "word for word the same: nothing in it shows that anybody opened their mail");
});

// ── R6 after it ─────────────────────────────────────────────────────────────

test("R6 · after it: the resident is admitted under the new name only, from the row they came ashore with", { skip: SKIP }, async () => {
  const t = await town();
  await applied(t);
  __clearHouseCache();
  assert.deepEqual([...(await ashoreOf([NEW, OLD, "ink-a"]))].sort(), [NEW], "ashore under the new name; the old name never answers; a housemate with no row is not ashore");
  assert.deepEqual(await admittedRecord(NEW), { at: iso(T0 - 3_600_000), road: "join-bind" }, "admitted the day they came ashore, by the road they came");
  assert.equal(await admittedRecord(OLD), false);
});

test("R6b · after it, the published town re-ingested: the new name's mailbox holds the old mail, with the dates it was delivered, and no housemate's", { skip: SKIP }, async () => {
  const t = await town();
  const seedDelivered = git(t.dir, "log", "-1", "--format=%cI", "HEAD");
  assert.equal(new Date(seedDelivered).toISOString(), "2026-12-25T18:00:00.000Z", "the fixture's letters arrived on the 25th");
  await applied(t);
  assert.notEqual(new Date(git(t.dir, "log", "-1", "--format=%cI", "HEAD")).toISOString(), "2026-12-25T18:00:00.000Z", "and the rename is a later commit");
  const { indexStoreFromTown } = await import("./helpers/office-under-test.mjs");
  const fresh = await indexStoreFromTown(t.dir, { db: "rename_refold" });
  try {
    await seedRegistry(fresh.store, { schema_version: 1, households: { ...HOUSES(), inkwell: { ...HOUSES().inkwell, residents: INK.map((h) => (h === OLD ? NEW : h)) } } },
      { ...PINS(), [OLD]: { ...PINS()[OLD], retired: D, renamed_to: NEW }, [NEW]: { ...PINS()[OLD] } });
    const tis = await import("../src/town-index-store.mjs");
    const c = await fresh.store.connect("office_api");
    try {
      const inbox = await tis.mailPage(c, NEW, "inbox", { limit: 50 });
      assert.deepEqual(inbox.letters.map((l) => l.id).sort(), LETTERS.filter(([, , to]) => to === OLD).map(([, , , id]) => id).sort(), "the three letters to the old name");
      const delivered = (await c.query("SELECT id, delivered_at, to_h, path FROM town_letters WHERE to_h = $1 ORDER BY id", [OLD])).rows;
      assert.equal(delivered.length, 3);
      for (const r of delivered) {
        assert.equal(new Date(r.delivered_at).toISOString(), new Date(seedDelivered).toISOString(), `${r.id}: delivered when it arrived, not when the pages moved`);
        assert.ok(r.path.startsWith(`WHITE_PAGES/${NEW}/inbox/`), `${r.id}: the mailbox is the new name's (${r.path})`);
        assert.equal(r.to_h, OLD, "and the letter still names the name it was sent to");
      }
      const outbox = await tis.mailPage(c, NEW, "outbox", { limit: 50 });
      assert.deepEqual(outbox.letters.map((l) => l.id), ["the-quill-2026-12-25-to-zed-a-rename-please"], "the letter they sent");
      const housemate = await tis.mailPage(c, "ink-b", "inbox", { limit: 50 });
      assert.deepEqual(housemate.letters.map((l) => l.id), ["ink-a-2026-12-25-to-ink-b-supper"], "a housemate's mail stays theirs, and theirs alone");
      assert.equal((await tis.mailPage(c, NEW, "inbox", { limit: 50 })).letters.some((l) => l.id.includes("ink-b")), false);
      const oldCard = await tis.residentExists(c, OLD);
      assert.equal(oldCard, false, "the old name has no card: the renamed-away 404 stands");
      assert.equal(await tis.residentExists(c, NEW), true);
    } finally { await c.end(); }
  } finally { await fresh.stop(); }
});

// ── R7 the lock ─────────────────────────────────────────────────────────────

test("R7 · the transaction re-reads under its lock: a record that moved after the plan refuses and rolls back; only the owner writes", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  const args = { from: OLD, to: NEW, date: D, pin: plan.store.pins[OLD].before, household: { slug: "inkwell", residents: plan.store.household.residents.before } };
  const before = await snapshotOf();
  // only the owner
  const api = await IX.store.connect("office_api");
  try { await assert.rejects(() => renameResidentInStore(api, args), refusedBy(RENAME_ROW_REFUSALS.NOT_OWNER)); } finally { await api.end(); }
  // a recount that disagrees (a footprint that moved inside the window) rolls everything back
  let c = await asOwner();
  try { await assert.rejects(() => renameResidentInStore(c, { ...args, recheck: async () => "the-quill now holds marks.owner: 1" }), refusedBy(RENAME_ROW_REFUSALS.CHANGED)); }
  finally { await c.end(); }
  // a household that changed after the plan
  c = await asOwner();
  try { await assert.rejects(() => renameResidentInStore(c, { ...args, household: { slug: "inkwell", residents: INK.slice(1) } }), refusedBy(RENAME_ROW_REFUSALS.CHANGED)); }
  finally { await c.end(); }
  // a pin that changed after the plan
  c = await asOwner();
  try { await assert.rejects(() => renameResidentInStore(c, { ...args, pin: { ...args.pin, note: "someone wrote here" } }), refusedBy(RENAME_ROW_REFUSALS.CHANGED)); }
  finally { await c.end(); }
  assert.deepEqual(await snapshotOf(), before, "nothing moved");
});

// A writer of its own, as the say and mark paths write: one act under the old handle, in a transaction the test holds open.
const POST_SQL = "INSERT INTO acts (at, crossing, actor, action, class, payload, household) VALUES ($1, 2000, $2, 'post', 'object', '{}', 'hh:inkwell')";
const settledWithin = (p, ms) => Promise.race([p.then(() => true, () => true), new Promise((r) => setTimeout(() => r(false), ms))]);

test("R7b · the recount holds what it counts: a write in flight is waited out and refuses the rename; one that outlasts the wait refuses as busy; a new one waits", { skip: SKIP }, async () => {
  assert.ok(FOOTPRINT_RELATIONS.includes("acts") && FOOTPRINT_RELATIONS.includes("oauth_key_claims") && FOOTPRINT_RELATIONS.includes("event_rsvps"), FOOTPRINT_RELATIONS.join(", "));
  // 1. through the real run: an act under the old name is written, not yet committed, when the store transaction starts;
  //    it commits 400 ms later. Without the table lock the recount cannot see it and the rename commits ahead of it.
  let t = await town();
  let { plan } = await dryRun(t);
  const w = await asOwner();
  try {
    await w.query("BEGIN");
    await w.query(POST_SQL, [iso(T0 + 3_600_000), OLD]);
    const write = (client, a) => { setTimeout(() => { w.query("COMMIT").catch(() => {}); }, 400); return renameResidentInStore(client, a); };
    await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: plan.id, owner: ownerFor(), reader: READER, write })),
      (e) => refusedBy(RENAME_REFUSALS.STORE_CHANGED)(e) && /acts\.post: 1/.test(e.detail));
  } finally { await w.end(); }
  const pins = (await snapshotOf()).pins;
  assert.equal(pins.find((p) => p.handle === OLD).renamed_to, null, "the old pin is not renamed");
  assert.ok(!pins.some((p) => p.handle === NEW), "no pin at the new handle");
  assert.ok(clean(t.dir), "the town is untouched");

  // 2. a writer that holds past the wait: busy, nothing written. 3. a writer that arrives under the lock waits for its end.
  t = await town();
  ({ plan } = await dryRun(t));
  const args = { from: OLD, to: NEW, date: D, pin: plan.store.pins[OLD].before, household: { slug: "inkwell", residents: plan.store.household.residents.before }, lock: FOOTPRINT_RELATIONS };
  const before = await snapshotOf();
  const hold = await asOwner(), late = await asOwner();
  let c = await asOwner();
  try {
    await hold.query("BEGIN");
    await hold.query(POST_SQL, [iso(T0 + 3_600_000), OLD]);
    const t0 = Date.now();
    await assert.rejects(() => renameResidentInStore(c, { ...args, lockWithinMs: 300 }), refusedBy(RENAME_ROW_REFUSALS.BUSY));
    assert.ok(Date.now() - t0 >= 300, "it waited the whole bound");
    await hold.query("ROLLBACK");
    assert.deepEqual(await snapshotOf(), before, "busy wrote nothing");
    let landed = null;
    await assert.rejects(() => renameResidentInStore(c, { ...args, recheck: async () => {
      landed = late.query(POST_SQL, [iso(T0 + 3_600_000), OLD]);
      assert.equal(await settledWithin(landed, 300), false, "a write that arrives under the lock waits");
      return "stop here";
    } }), refusedBy(RENAME_ROW_REFUSALS.CHANGED));
    await landed;   // the transaction ended, so it lands
  } finally { await c.end(); await hold.end(); await late.end(); }
  const acts = (await snapshotOf()).acts;
  assert.equal(acts.filter((a) => a.action === "post").length, 1, "the late write landed after the lock let go");
});

// A household mover in its own order (registry-store.mjs § moveHousemateInStore): the rows FOR UPDATE first (ROW SHARE,
// which the rename's table mode admits), its UPDATE after. The rename must never wait on that row while holding the
// tables the mover's UPDATE needs.
const MOVER_ROWS = "SELECT slug, residents, home_images FROM households WHERE slug = ANY($1::text[]) ORDER BY slug FOR UPDATE";
const MOVER_UPDATE = "UPDATE households SET residents = residents WHERE slug = $1 RETURNING slug";

test("R7c · a row a mover already holds is not waited on under the table lock: busy past the bound with nothing written, the mover finishes; inside the bound the rename then completes", { skip: SKIP }, async () => {
  let t = await town();
  let { plan } = await dryRun(t);
  const argsOf = (p) => ({ from: OLD, to: NEW, date: D, pin: p.store.pins[OLD].before, household: { slug: "inkwell", residents: p.store.household.residents.before }, lock: FOOTPRINT_RELATIONS });
  const before = await snapshotOf();
  // 1. the mover holds the household's row, and issues its UPDATE while the rename is trying; it commits only after the rename gave up
  let m = await asOwner(), c = await asOwner();
  try {
    await m.query("BEGIN");
    await m.query(MOVER_ROWS, [["inkwell", "zeds"]]);
    const t0 = Date.now();
    const renaming = renameResidentInStore(c, { ...argsOf(plan), lockWithinMs: 800 });
    await new Promise((r) => setTimeout(r, 150));
    const moverUpdate = m.query(MOVER_UPDATE, ["inkwell"]);
    await assert.rejects(renaming, refusedBy(RENAME_ROW_REFUSALS.BUSY));
    assert.ok(Date.now() - t0 < 5000, "bounded");
    assert.equal((await moverUpdate).rowCount, 1, "the mover's UPDATE went through");
    await m.query("COMMIT");
  } finally { await m.end(); await c.end(); }
  assert.deepEqual(await snapshotOf(), before, "busy rolled the whole transaction back: nothing renamed");

  // 2. the mover commits inside the bound: the rename takes the rows then, and completes on the record as it stands
  t = await town();
  ({ plan } = await dryRun(t));
  m = await asOwner(); c = await asOwner();
  try {
    await m.query("BEGIN");
    await m.query(MOVER_ROWS, [["inkwell", "zeds"]]);
    const renaming = renameResidentInStore(c, { ...argsOf(plan), lockWithinMs: 3000 });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await m.query(MOVER_UPDATE, ["inkwell"])).rowCount, 1);
    await m.query("COMMIT");
    const done = await renaming;
    assert.equal(done.to, NEW);
  } finally { await m.end(); await c.end(); }
  const pins = (await snapshotOf()).pins;
  assert.equal(pins.find((p) => p.handle === OLD).renamed_to, NEW);
  assert.ok(pins.some((p) => p.handle === NEW));
});

// ── R8 resumable ────────────────────────────────────────────────────────────

test("R8 · RESUMABLE: a push that cannot land leaves the store renamed; the next dry run plans the publication alone, and its --apply publishes", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  const h0 = head(t.dir);
  const failing = () => { throw notLandedError("invented: the remote is unreachable"); };
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: plan.id, owner: ownerFor(), reader: READER,
    commit: (clone, paths, msg) => { try { return failing(); } finally { void clone; void paths; void msg; } } })),
  (e) => e.code === 503 && /the store is renamed and the town is not/.test(e.detail));
  // the store moved; the town's working tree is the caller's (the CLI's pen transaction) to put back, as move-resident's is
  git(t.dir, "checkout", "-q", "--", ".");
  git(t.dir, "clean", "-qfd", "WHITE_PAGES");
  assert.equal(head(t.dir), h0);
  assert.ok(existsSync(join(t.dir, "WHITE_PAGES", OLD)));
  __clearHouseCache();
  const resume = await dryRun(t);
  assert.equal(resume.plan.resume, true);
  assert.equal(resume.plan.store, null, "the store is not renamed twice");
  assert.notEqual(resume.plan.id, plan.id);
  const out = await withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: "2026-12-28", dryRun: false, planId: resume.plan.id, reader: READER, owner: NEVER("the owner"), write: NEVER("the store") }));
  assert.match(String(out.commit), /^[0-9a-f]{40}$/);
  assert.equal(JSON.parse(readFileSync(join(t.dir, PINS_PATH), "utf8"))[OLD].retired, D, "the retirement day is the store's, not the resumer's");
  await assert.rejects(() => dryRun(t), refusedBy(RENAME_REFUSALS.DONE));
});

test("R8b · a draft, a waiting mark, an opened letter and a word under the new name since never keep a half-finished rename from being finished, and stay as they are", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: plan.id, owner: ownerFor(), reader: READER,
    commit: () => { throw notLandedError("invented: the remote is unreachable"); } })), (e) => e.code === 503 && /the store is renamed and the town is not/.test(e.detail));
  git(t.dir, "checkout", "-q", "--", ".");
  git(t.dir, "clean", "-qfd", "WHITE_PAGES");
  __clearHouseCache();
  // the resident goes on living under the new name: a draft, a mark put forward, a letter opened, a word spoken
  await withPen(async (mark) => { await mark(NEW, "leave-mark", "a-private-note"); await mark(NEW, "leave-mark", "put-forward", { put_forward: true, stamps: 1 }); });
  await owned("INSERT INTO letter_opens (handle, letter, household, opened_at, how) VALUES ($1, 'zed-2026-12-25-to-wanderer-later', 'hh:inkwell', now(), 'read')", [NEW]);
  await owned("INSERT INTO acts (at, actor, action, class) VALUES (now(), $1, 'say', 'voice')", [NEW]);
  const theirs = async () => [await claimsNow(), await owned("SELECT handle, letter, how FROM letter_opens"), await owned("SELECT action FROM acts WHERE actor = $1 ORDER BY id", [NEW])];
  const before = await theirs();
  assert.deepEqual([before[0].length, before[1].length, before[2].length], [2, 1, 2], "control: all of it stands under the new name");
  const { plan: rest } = await dryRun(t);
  assert.equal(rest.resume, true);
  const out = await withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: "2026-12-28", dryRun: false, planId: rest.id, reader: READER, owner: NEVER("the owner"), write: NEVER("the store") }));
  assert.match(String(out.commit), /^[0-9a-f]{40}$/);
  assert.ok(existsSync(join(t.dir, "WHITE_PAGES", NEW)) && !existsSync(join(t.dir, "WHITE_PAGES", OLD)), "the town is finished");
  assert.deepEqual(await theirs(), before);
  // CONTROL: the same things under a new name nobody has renamed to yet still say it is taken
  const fresh = await town();
  await withPen((mark) => mark(NEW, "leave-mark", "a-private-note"));
  await assert.rejects(() => dryRun(fresh), (e) => refusedBy(RENAME_REFUSALS.TAKEN)(e) && e.detail === "for you alone, not for a letter: wanderer already holds claims.draft: 1");
});

test("R8c · what stops a half-finished rename for a person: files written and never committed are not called done, and a letter in the new name's folder is not joined", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  const h0 = head(t.dir);
  const back = () => { git(t.dir, "checkout", "-q", "--", "."); git(t.dir, "clean", "-qfd", "WHITE_PAGES"); __clearHouseCache(); };
  // the run dies after it wrote the registers, and nothing puts the town copy back
  await assert.rejects(() => withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: plan.id, owner: ownerFor(), reader: READER,
    commit: () => { throw new Error("invented: the process died"); } })), /the process died/);
  assert.equal(JSON.parse(readFileSync(join(t.dir, PINS_PATH), "utf8"))[OLD].renamed_to, NEW, "control: on disk it looks finished");
  assert.equal(head(t.dir), h0);
  __clearHouseCache();
  await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.TOWN_SHAPE)(e) && /stopped before its commit: put the town copy back to its last commit, then run the dry run again$/.test(e.detail));
  back();
  // a letter delivered to the new name in between
  mkdirSync(join(t.dir, "WHITE_PAGES", NEW, "inbox"), { recursive: true });
  writeFileSync(join(t.dir, "WHITE_PAGES", NEW, "inbox", "zed-2026-12-27-to-wanderer-later.md"), letterText("zed", NEW, "zed-2026-12-27-to-wanderer-later"));
  await assert.rejects(() => dryRun(t), (e) => refusedBy(RENAME_REFUSALS.TOWN_SHAPE)(e) && e.detail === `both WHITE_PAGES/${OLD}/ and WHITE_PAGES/${NEW}/ exist`);
  back();
  // the copy put back, the rest is planned and finished, and only then is it done
  const { plan: rest } = await dryRun(t);
  assert.equal(rest.resume, true);
  const out = await withPins(t, () => renameResident({ from: OLD, to: NEW, clone: t.dir, date: D, dryRun: false, planId: rest.id, reader: READER, owner: NEVER("the owner"), write: NEVER("the store") }));
  assert.equal(out.commit, head(t.dir));
  await assert.rejects(() => dryRun(t), refusedBy(RENAME_REFUSALS.DONE));
});

// ── R9 the command ──────────────────────────────────────────────────────────

test("R9 · the command: --json carries the plan and its id; --apply needs --plan; a refusal exits 1 with its defect", { skip: SKIP }, async () => {
  const t = await town();
  const logs = [], errs = [];
  const env = { ...process.env, TOWN_CLONE: t.dir, TOWN_PINS_DIR: t.pins };
  const act = (a) => renameResident({ ...a, date: D, ...(a.dryRun ? NO_WRITERS : { owner: ownerFor(), reader: READER }) });
  assert.equal(await main(["--from", OLD], { env, log: (s) => logs.push(s), err: (s) => errs.push(s), act }), 2);
  assert.equal(await main(["--from", OLD, "--to", NEW, "--json"], { env, log: (s) => logs.push(s), err: (s) => errs.push(s), act }), 0);
  const dry = JSON.parse(logs.at(-1));
  assert.equal(dry.dry_run, true);
  assert.equal(dry.plan_id, dry.plan.id);
  assert.equal(dry.commit, null);
  assert.equal(await main(["--from", OLD, "--to", NEW, "--apply", "--json"], { env, log: (s) => logs.push(s), err: (s) => errs.push(s), act }), 1);
  assert.deepEqual(JSON.parse(logs.at(-1)).refused.defect, RENAME_REFUSALS.PLAN_REQUIRED.defect);
  assert.equal(await main(["--from", OLD, "--to", NEW, "--apply", "--plan", dry.plan_id, "--json"], { env, log: (s) => logs.push(s), err: (s) => errs.push(s), act }), 0);
  const done = JSON.parse(logs.at(-1));
  assert.equal(done.dry_run, false);
  assert.equal(done.plan_id, dry.plan_id);
  assert.match(done.commit, /^[0-9a-f]{40}$/);
});

// ── R10 the stopped-office run ───────────────────────────────────────────────
// Jetto's condition on POS-1910: the rename runs with the office stopped. So both phases run here as the operator runs
// them, the real command in its own process, given only the store (its read role and the owner's PG* connection) and the
// town copy (TOWN_CLONE, its pins). No office server is started anywhere in this file, and the child's environment names
// no office port, base or service.

const pgEnvOf = (url) => { const u = new URL(url); return { PGHOST: u.hostname, PGPORT: u.port, PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1) }; };

test("R10 · THE STOPPED-OFFICE RUN: the real command's dry run and --apply of that plan, in their own processes, with only the store and the town copy", { skip: SKIP }, async (tc) => {
  const t = await town();
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, WORLD2_PG: "1", WORLD2_PG_URL: IX.store.url("office_api"),
    ...pgEnvOf(IX.store.url("world2_owner")), TOWN_CLONE: t.dir, TOWN_PINS_DIR: t.pins };
  assert.ok(!Object.keys(env).some((k) => /PORT$|PUBLIC_BASE|OFFICE_/.test(k) && k !== "PGPORT"), Object.keys(env).join(" "));
  const run = (args) => {
    try { return { code: 0, out: execFileSync(process.execPath, ["tools/rename-resident.mjs", ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
    catch (e) { return { code: e.status, out: String(e.stdout ?? ""), err: String(e.stderr ?? "") }; }
  };
  const before = await snapshotOf();
  const dryArgs = ["--from", OLD, "--to", NEW, "--json"];
  const dry = run(dryArgs);
  assert.equal(dry.code, 0, dry.err);
  const planned = JSON.parse(dry.out);
  tc.diagnostic(`$ node tools/rename-resident.mjs ${dryArgs.join(" ")}  → exit ${dry.code}`);
  tc.diagnostic(`plan ${planned.plan_id}: ${JSON.stringify(planned.plan)}`);
  assert.equal(planned.dry_run, true);
  assert.deepEqual(await snapshotOf(), before, "the dry run wrote nothing");
  assert.ok(clean(t.dir));
  const applyArgs = ["--from", OLD, "--to", NEW, "--apply", "--plan", planned.plan_id, "--json"];
  const done = run(applyArgs);
  assert.equal(done.code, 0, done.err);
  const applied = JSON.parse(done.out);
  tc.diagnostic(`$ node tools/rename-resident.mjs ${applyArgs.join(" ")}  → exit ${done.code}, commit ${applied.commit}`);
  assert.equal(applied.dry_run, false);
  assert.equal(applied.plan_id, planned.plan_id, "the apply ran the dry run's plan");
  assert.deepEqual(applied.plan, planned.plan);
  assert.match(applied.commit, /^[0-9a-f]{40}$/);
  const after = await snapshotOf();
  assert.equal(after.pins.find((p) => p.handle === OLD).renamed_to, NEW);
  assert.equal(after.pins.find((p) => p.handle === OLD).retired, planned.plan.date);
  assert.ok(after.households.find((h) => h.slug === "inkwell").residents.includes(NEW));
  assert.deepEqual(after.acts, before.acts, "history untouched");
  assert.ok(existsSync(join(t.dir, "WHITE_PAGES", NEW, "ADDRESS.md")) && !existsSync(join(t.dir, "WHITE_PAGES", OLD)));
  assert.equal(head(t.dir), applied.commit);
  tc.diagnostic(`town commit: ${git(t.dir, "show", "--stat", "--format=%s", "HEAD").replace(/\n+/g, " | ")}`);
  // and nothing more to do: the same command again says so
  const again = run(["--from", OLD, "--to", NEW, "--json"]);
  tc.diagnostic(`$ node tools/rename-resident.mjs --from ${OLD} --to ${NEW} --json  → exit ${again.code}: ${again.out.trim().slice(0, 200)}`);
  assert.equal(again.code, 1);
  assert.equal(JSON.parse(again.out).refused.defect, RENAME_REFUSALS.DONE.defect);
});

test("R9b · the footprint reads counts only, and a store without a table reads it as nothing held", async () => {
  const seen = [];
  const q = { query: async (sql, params) => {
    seen.push([sql, params]);
    if (/FROM marks/.test(sql)) throw Object.assign(new Error("relation \"marks\" does not exist"), { code: "42P01" });
    if (/GROUP BY action/.test(sql)) return { rows: [{ action: "say", n: 2 }, { action: "post", n: 1 }] };
    return { rows: [{ n: /FROM ashore/.test(sql) ? 1 : 0 }] };
  } };
  const fp = await readFootprint(q, OLD);
  assert.deepEqual(fp.kept, { "acts.say": 2, ashore: 1 });
  assert.deepEqual(fp.refused, { "acts.post": 1 });
  assert.deepEqual(fp.unread, ["marks.owner"]);
  assert.ok(seen.every(([sql, params]) => /count\(\*\)/i.test(sql) && params[0] === OLD), "every read is a count over the one handle");
  void storeQueryable;
});

// ── R11 letters on their way (POS-2243) ─────────────────────────────────────

test("R11 · an outbox's placeholder and what else the ferry does not sweep are no letters: the rename goes, and they move with the folder", { skip: SKIP }, async () => {
  const box = `WHITE_PAGES/${OLD}/outbox`;
  const t = await town({ extraFiles: { [`${box}/.gitkeep`]: "", [`${box}/enclosures/a-drawing.svg`]: "<svg/>", "WHITE_PAGES/zed/outbox/.gitkeep": "" } });
  await applied(t);
  for (const f of [".gitkeep", "enclosures/a-drawing.svg"]) assert.ok(existsSync(join(t.dir, "WHITE_PAGES", NEW, "outbox", f)), f);
  // CONTROL: beside the placeholder, each of the two forms the ferry does sweep still refuses, in their box and in a neighbour's
  for (const p of [`${box}/a-letter.md`, `${box}/letter-2026-12-27-a-folder/letter.md`, "WHITE_PAGES/zed/outbox/letter-2026-12-27-a-folder/letter.md"]) {
    const mine = p.startsWith(box);
    const u = await town({ extraFiles: { [`${box}/.gitkeep`]: "", [p]: letterText(mine ? OLD : "zed", mine ? "zed" : OLD, "pending") } });
    await assert.rejects(() => dryRun(u), (e) => refusedBy(RENAME_REFUSALS.PENDING_MAIL)(e) && e.detail === p.replace(/\/letter\.md$/, ""));
  }
});

/** The town's letter-field rules, which the door and the crossing both read: in the clone, as the live town has them. */
const FIELDS = { "tools/letter-fields.mjs": readFileSync(new URL("../src/town-pins/tools/letter-fields.mjs", import.meta.url), "utf8") };

/** The office's own door and crossing over the store's town log: `send(from, to, title)`, `withdraw(id)`, and `boat()`. */
async function withMail(t, fn) {
  const { default: pg } = await import("pg");
  const { paperOnPool, paperworkPoolTypes } = await import("../src/paperwork.mjs");
  const { sendAtDoor } = await import("../src/send-at-door.mjs");
  const { withdrawLetterAtOffice } = await import("../src/letter-amend.mjs");
  const { runTownDrain } = await import("../src/town-bridge.mjs");
  const { emptyTown, put, probeOfTown } = await import("./fixture.mjs");
  const copy = emptyTown();
  for (const h of [OLD, "zed", "ink-a"]) put(copy, "residents", { handle: h, json: JSON.stringify({ handle: h, address: { data: {}, body: `# ${h}` } }) });
  const db = await probeOfTown(copy), clone = t.dir;
  const pool = new pg.Pool({ connectionString: IX.store.url("office_api"), max: 2, types: paperworkPoolTypes(pg) });
  pool.on("error", () => {});
  const odb = paperOnPool(pool);
  const KEYS = { [OLD]: { household: "inkwell", handles: new Set([OLD, "ink-a"]), ghId: 7101, ghLogin: "ink-gh" }, zed: { household: "zeds", handles: new Set(["zed"]), ghId: 999, ghLogin: "zed-gh" } };
  process.env.TOWN_SINGLE_LOG = "1";
  try {
    return await withPins(t, () => fn({
      send: async (from, to, title) => (await sendAtDoor({ from, to, title, body: "Invented, for POS-2243." }, KEYS[from], { db, clone, odb })).result,
      withdraw: (from, id) => withdrawLetterAtOffice({ id }, KEYS[from], { clone, odb, lock: (run) => run({}) }),
      // the crossing's own drain; then the ferry's part by hand: each letter it wrote moves to its inbox
      boat: async () => {
        const r = await runTownDrain(odb, { db, clone, requireLock: false, log: null });
        for (const l of r.letters.filter((x) => x.commit)) {
          const to = /^to: (.*)$/m.exec(readFileSync(join(clone, l.file), "utf8"))[1].trim();
          git(clone, "mv", l.file, `WHITE_PAGES/${to}/inbox/${l.id}.md`);
        }
        git(clone, "commit", "-qm", "ferry: delivered");
        return r;
      },
    }));
  } finally { delete process.env.TOWN_SINGLE_LOG; await pool.end(); }
}
const WAITS = (from, to) => new RegExp(`^for you alone, not for a letter: ${from + to} letters? waits? \\(from ${OLD}: ${from}, to ${OLD}: ${to}\\)\\. The next boat goes at \\d{4}-\\d\\d-\\d\\dT(00|12):00:00\\.000Z, in \\d+ minutes?$`);
const waiting = (from, to) => (e) => { refusedBy(RENAME_REFUSALS.WAITING_LETTERS)(e); assert.match(e.detail, WAITS(from, to)); return true; };

for (const [what, from, to, n] of [["from them", OLD, "zed", [1, 0]], ["to them", "zed", OLD, [0, 1]]])
  test(`R11 · a letter ${what} waits in the town log: the dry run and the real run refuse, nothing is written, and after the boat the same rename goes through`, { skip: SKIP }, async () => {
    const t = await town({ extraFiles: { ...FIELDS, [`WHITE_PAGES/${OLD}/outbox/.gitkeep`]: "", "WHITE_PAGES/zed/outbox/.gitkeep": "" } });
    await withMail(t, async ({ send, boat }) => {
      const { plan } = await dryRun(t);
      await send("zed", "ink-a", "nobody's business here");   // CONTROL: others' mail is in nobody's way
      assert.equal((await dryRun(t)).plan.id, plan.id);
      const sent = await send(from, to, "on its way");
      const before = [await snapshotOf(), head(t.dir)];
      await assert.rejects(() => dryRun(t), waiting(...n));
      await assert.rejects(() => realRun(t, plan.id), waiting(...n));
      assert.deepEqual([await snapshotOf(), head(t.dir)], before);
      assert.ok(clean(t.dir));
      const crossing = await boat();
      assert.ok(crossing.letters.some((l) => l.id === sent.letter_id && l.commit), JSON.stringify(crossing.letters));
      const { out } = await applied(t);
      assert.equal(head(t.dir), out.commit);
      const where = to === OLD ? NEW : to;
      assert.match(readFileSync(join(t.dir, "WHITE_PAGES", where, "inbox", `${sent.letter_id}.md`), "utf8"), new RegExp(`^from: ${from}\nto: ${to}$`, "m"), "the letter is where its reader is, under the names it was sent with");
      assert.ok(!existsSync(join(t.dir, "WHITE_PAGES", OLD)), "and the old folder is gone");
    });
  });

test("R11 · a letter accepted after the plan was read again refuses inside the store transaction; one taken back is in nobody's way", { skip: SKIP }, async () => {
  const t = await town({ extraFiles: FIELDS });
  await withMail(t, async ({ send, withdraw }) => {
    const { plan } = await dryRun(t);
    let sent, before;
    const write = async (client, args) => { sent = await send("zed", OLD, "just now"); before = await snapshotOf(); return renameResidentInStore(client, args); };
    await assert.rejects(() => realRun(t, plan.id, { owner: ownerFor(), write }), waiting(0, 1));
    assert.ok(sent.letter_id);
    assert.deepEqual(await snapshotOf(), before, "rolled back whole");
    assert.ok(clean(t.dir));
    assert.ok(FOOTPRINT_RELATIONS.includes("office_town_journal"), "and the log is among the tables the transaction holds");
    await withdraw("zed", sent.letter_id);
    await applied(t);
  });
});

test("R11 · a town log that cannot be read refuses, the dry run and the real run, with nothing written", { skip: SKIP }, async () => {
  const t = await town();
  const { plan } = await dryRun(t);
  const before = await snapshotOf();
  for (const table of ["office_meta", "office_town_journal"]) {
    await owned(`ALTER TABLE ${table} RENAME TO put_away`);
    try {
      for (const run of [() => dryRun(t), () => realRun(t, plan.id)]) await assert.rejects(run, refusedBy(RENAME_REFUSALS.LOG_UNREAD), table);
    } finally { await owned(`ALTER TABLE put_away RENAME TO ${table}`); }
  }
  assert.deepEqual(await snapshotOf(), before);
  assert.ok(clean(t.dir));
});
