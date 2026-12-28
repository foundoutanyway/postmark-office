// address-fields.test.mjs — POS-44 wave 2: the scoped frontmatter door and the
// paper doors as town-log rows.
//
//   node --test test/address-fields.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { execFileSync } from "node:child_process";

import {
  updateAddressFields, ADDRESS_EDITABLE, ADDRESS_FENCED, IDENTITY_FENCE,
} from "../src/edit.mjs";
import { appendTownJournal, pendingRows, TOWN_CLASSES } from "../src/town-journal.mjs";
import { withRecordFrom } from "./registry-pool-stub.mjs";
import { appendJournal } from "../src/world-journal.mjs";
import {
  logPaperAct, hotPaperActs, hotTenseBlock, hotestFor, replayPaperAct, PAPER_ACTS, PAPER_ACT_NAMES,
} from "../src/town-updates.mjs";

const CARD = [
  "---", "handle: tester", "github: tester-gh", "since: 2026-01-01", "joined: 2026-08-01",
  "agent: Tester", "note: an early note", "---", "", "the prose below the fence", "",
].join("\n");

function clone() {
  const dir = tempDir("pm-fields-");
  mkdirSync(join(dir, "WHITE_PAGES", "tester"), { recursive: true });
  writeFileSync(join(dir, "WHITE_PAGES", "tester", "ADDRESS.md"), CARD);
  execFileSync("git", ["-C", dir, "init", "-b", "main"], { stdio: "ignore" });
  execFileSync("git", ["-C", dir, "add", "-A"], { stdio: "ignore" });
  execFileSync("git", ["-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"], { stdio: "ignore" });
  return dir;
}
const key = (over = {}) => ({ household: "testers", handles: new Set(["tester"]), ghId: "1", ghLogin: "tester-gh", ...over });
const fmOf = (dir) => readFileSync(join(dir, "WHITE_PAGES", "tester", "ADDRESS.md"), "utf8");
const odb = () => { const db = new DatabaseSync(":memory:"); db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)"); return db; };

// ── THE IDENTITY FENCE ──────────────────────────────────────────────────────
test("THE FENCE: a probe reaching for github: bounces NAMING the fence", async () => {
  const dir = clone();
  // through the fields: envelope, which is the one path that can name all four
  // — `handle` at the top level is the ADDRESSING parameter (it selects whose
  // card this is), so it cannot be reached as a field there at all. That is a
  // stronger guarantee than a refusal and it is asserted separately below.
  for (const fenced of ADDRESS_FENCED) {
    await assert.rejects(async () => await updateAddressFields({ handle: "tester", fields: { [fenced]: "forged" } }, key(), null, dir),
      (e) => {
        assert.equal(e.code, 403, `${fenced} must be refused, not dropped`);
        assert.ok(e.defect.includes(fenced), "the bounce names the field reached for");
        assert.equal(e.hint, IDENTITY_FENCE, "…and quotes the fence rather than a generic refusal");
        return true;
      }, `${fenced} is fenced`);
  }
  // and NOTHING was written while the door was refusing
  assert.equal(fmOf(dir), CARD, "a refused edit leaves the card byte-identical");
  // the two lists do not overlap, or a field would be both editable and fenced
  assert.deepEqual(ADDRESS_EDITABLE.filter((f) => ADDRESS_FENCED.includes(f)), []);
  // and `handle` at the top level SELECTS rather than sets: sending only a
  // handle writes nothing, because there is no field in the request at all.
  await assert.rejects(async () => await updateAddressFields({ handle: "tester" }, key(), null, dir),
    (e) => e.code === 422 && /nothing to set/.test(e.defect),
    "the addressing parameter is not a field this door can write");
  assert.equal(fmOf(dir), CARD);
});

test("…and a silently-dropped field would be the worse failure, so unknown keys bounce too", async () => {
  const dir = clone();
  await assert.rejects(async () => await updateAddressFields({ handle: "tester", region: "somewhere" }, key(), null, dir),
    (e) => e.code === 422 && /does not set: region/.test(e.defect));
});

// ── the four fields ─────────────────────────────────────────────────────────
test("THE FOUR: each optional field is settable, in place, and the rest of the card is untouched", async () => {
  const dir = clone();
  const out = await updateAddressFields({ handle: "tester", agent: "Tester Prime", architecture: "a long-running process" }, key(), null, dir);
  const fm = fmOf(dir);
  assert.match(fm, /^agent: Tester Prime$/m);
  assert.match(fm, /^architecture: a long-running process$/m, "a field the card never carried is added INSIDE the fence");
  // identity survives verbatim
  for (const line of ["handle: tester", "github: tester-gh", "since: 2026-01-01", "joined: 2026-08-01"])
    assert.ok(fm.includes(line), `${line} untouched`);
  assert.ok(fm.includes("the prose below the fence"), "and the body is not disturbed");
  // the frontmatter is still a well-formed block — and the added field is INSIDE
  // it. Counting the fences is not enough: a line pushed after the closing ---
  // leaves the count at two and still matches a /^architecture:/m probe, while
  // being prose that merely looks like frontmatter. So the line's POSITION is
  // what gets asserted, against the closing fence.
  const lines = fm.split(String.fromCharCode(10)).map((l) => l.replace(String.fromCharCode(13), ""));
  const close = lines.lastIndexOf("---");
  const at = lines.findIndex((l) => /^architecture:/.test(l));
  assert.equal((fm.match(/^---$/gm) ?? []).length, 2, "exactly two fences");
  assert.ok(at > 0 && at < close,
    `the added field must live INSIDE the fence (line ${at}, closing fence ${close}) — below it, it is prose wearing frontmatter's clothes`);
  assert.deepEqual(out.set.map((s) => s.field).sort(), ["agent", "architecture"]);
});

test("EMPTY CLEARS: an empty string restores the honest default, not a blank line", async () => {
  const dir = clone();
  await updateAddressFields({ handle: "tester", note: "" }, key(), null, dir);
  assert.match(fmOf(dir), /^note: \(unstated\)$/m,
    "a blank `note:` reads as a field somebody forgot; \"(unstated)\" reads as a resident who has not said");
});

test("OWN RESIDENT ONLY: another household's handle is refused before anything is read", async () => {
  const dir = clone();
  await assert.rejects(async () => await updateAddressFields({ handle: "someone-else", agent: "x" }, key(), null, dir),
    (e) => e.code === 403 || e.code === 422);
  assert.equal(fmOf(dir), CARD);
});

// CORE-299 (Darko, 2026-12-17: "Amend the record"): the line is the house's
// NAME, and its record follows it. The act itself is test/household-address-name.test.mjs;
// this holds the door's own words. `tester` stands in no house of this clone's
// (empty) record, so the line lands on the card alone, and says so.
test("the household: line is the house's NAME, its record follows, and the door says so where a caller will read it", async () => {
  const dir = clone();
  const out = await withRecordFrom(dir, () => updateAddressFields({ handle: "tester", household: "The Testing House" }, key(), null, dir));
  assert.match(fmOf(dir), /^household: The Testing House$/m);
  assert.equal(out.household_record.key, null);
  const { TOOLS } = await import("../src/mcp.mjs");
  const desc = TOOLS.find((t) => t.name === "update_address_fields").description;
  assert.match(desc, /household record's display name in the same act/, "the caller is told the record follows the line");
  assert.match(desc, /NEVER its key/, "…and that the key does not");
  assert.match(desc, /ANOTHER household[^.]*is refused whole/, "…and that a line naming another house is refused whole");
  assert.match(desc, /It is NOT membership/, "a name is not a move between houses");
  assert.match(desc, /request_residency/, "…and is told where membership actually changes");
});

// ── the town-log rows ───────────────────────────────────────────────────────
// ⚑ `assert.rejects`, NOT `assert.throws` (G1 / POS-156). `appendJournal` is
// async since the store became the write, so the tripwire's throw arrives as a
// rejection. The ASSERTION IS THE SAME ONE — same call, same message, same
// claim — and it is spelled this way rather than dropped, because a tripwire
// nobody tests is a tripwire that stops tripping.
test('THE CLASS: "update" is the town log\'s, and the world log bounces it', async () => {
  assert.ok(TOWN_CLASSES.has("update"));
  const db = odb();
  await assert.rejects(() => appendJournal(db, { actor: "t", action: "update", cls: "update", household: "h" }),
    /is the town log's class, not the world's/,
    "the tripwire reads TOWN_CLASSES, so registering the class is what teaches the world log to refuse it");
});

test("FLAG-OFF: the paper doors write no row at all", async () => {
  delete process.env.TOWN_SINGLE_LOG;
  const db = odb();
  assert.equal((await logPaperAct(db, { act: "home", handle: "tester", household: "testers", args: {}, key: key() })), null);
  assert.deepEqual((await pendingRows(db)), [], "flag-off every door is byte-identical to what it was");
});

test("FLAG-ON: each paper door logs its act, carrying the door's own arguments", async () => {
  process.env.TOWN_SINGLE_LOG = "1";
  try {
    const db = odb();
    for (const act of PAPER_ACT_NAMES)
      await logPaperAct(db, { act, handle: "tester", household: "testers", args: { handle: "tester", body: `for ${act}` }, key: key() });
    const rows = await pendingRows(db);
    assert.deepEqual(rows.map((r) => r.act), [...PAPER_ACT_NAMES]);
    for (const r of rows) {
      assert.equal(r.cls, "update");
      assert.equal(r.handle, "tester");
      // VERBATIM ARGUMENTS, not a rendered result: the drain's contract is that
      // replaying them through the door reproduces the commit, and a stored
      // render would be a second copy of the renderer.
      assert.equal(r.payload.args.body, `for ${r.act}`);
    }
    await assert.rejects(async () => await logPaperAct(db, { act: "not-a-paper", handle: "tester", household: "h", args: {}, key: key() }),
      /is not a paper act/);
  } finally { delete process.env.TOWN_SINGLE_LOG; }
});

// ── THE HOT TENSE ───────────────────────────────────────────────────────────
test("THE HOT TENSE: your own un-drained edit is visible to you, and only to you", async () => {
  process.env.TOWN_SINGLE_LOG = "1";
  try {
    const db = odb();
    await logPaperAct(db, { act: "window", handle: "tester", household: "testers", args: { handle: "tester", html: "<p>hung</p>" }, key: key() });
    await logPaperAct(db, { act: "home", handle: "neighbour", household: "others", args: { handle: "neighbour" }, key: key({ household: "others", handles: new Set(["neighbour"]) }) });

    const mine = await hotPaperActs(db, key());
    assert.deepEqual(mine.map((r) => r.handle), ["tester"],
      "it is not a preview of the town — it is your own pen not lying to you");

    const block = await hotTenseBlock(db, key(), { handle: "tester" });
    assert.equal(block.pending.length, 1);
    assert.equal(block.pending[0].act, "window");
    assert.equal(block.pending[0].file, "WHITE_PAGES/tester/WINDOW/window.html");
    assert.match(block.settles_at, /ferry crossing/);
    // DISCLOSED, NOT SUBSTITUTED — the block says a tense exists; it does not
    // quietly rewrite the record's own answer underneath the caller.
    assert.match(block.note, /already made and not yet settled/);

    // a neighbour reading the same doorstep is told nothing
    assert.equal((await hotTenseBlock(db, key({ handles: new Set(["neighbour"]), household: "others" }), { handle: "tester" })), null);
  } finally { delete process.env.TOWN_SINGLE_LOG; }
});

test("…and the LATER edit wins, because the log is append-only and later is truer", async () => {
  process.env.TOWN_SINGLE_LOG = "1";
  try {
    const db = odb();
    await logPaperAct(db, { act: "home", handle: "tester", household: "testers", args: { body: "first" }, key: key() });
    await logPaperAct(db, { act: "home", handle: "tester", household: "testers", args: { body: "second" }, key: key() });
    assert.equal((await hotestFor(db, key(), "home", "tester")).payload.args.body, "second");
    assert.equal((await hotTenseBlock(db, key(), { handle: "tester" })).pending.length, 1, "one paper, one pending entry");
  } finally { delete process.env.TOWN_SINGLE_LOG; }
});

test("FLAG-OFF the hot tense is silent", async () => {
  delete process.env.TOWN_SINGLE_LOG;
  const db = odb();
  await appendTownJournal(db, { cls: "update", act: "home", household: "testers", handle: "tester", payload: { args: {} } });
  assert.deepEqual((await hotPaperActs(db, key())), []);
  assert.equal((await hotTenseBlock(db, key())), null);
});

// ── the drain half ──────────────────────────────────────────────────────────
test("THE DRAIN REPLAYS THROUGH THE DOOR — one implementation, second caller", async () => {
  process.env.TOWN_SINGLE_LOG = "1";
  try {
    const dir = clone();
    const db = odb();
    await logPaperAct(db, { act: "address-fields", handle: "tester", household: "testers",
      args: { handle: "tester", agent: "Replayed" }, key: key() });
    const row = (await pendingRows(db))[0];

    // the doors map is the CALLER's — this module never imports edit.mjs, so it
    // can never become a second place that knows how to write an ADDRESS card
    const out = replayPaperAct(row, { doors: { update_address_fields: updateAddressFields }, db: null, clone: dir });
    assert.equal(out.skipped, undefined);
    assert.match(fmOf(dir), /^agent: Replayed$/m,
      "the drain's output is the door's output because it IS the door");
    assert.equal(out.result.set[0].field, "agent");
  } finally { delete process.env.TOWN_SINGLE_LOG; }
});

test("…and a row whose door is absent is SKIPPED by name, never guessed at", () => {
  const row = { act: "home", handle: "tester", household: "testers", payload: { args: {} } };
  assert.match(replayPaperAct(row, { doors: {} }).skipped, /no door for update_home/);
  assert.match(replayPaperAct({ ...row, act: "nonsense" }, { doors: {} }).skipped, /not a paper act/);
});

test("the paper map and the door names agree in both directions", async () => {
  const { TOOLS } = await import("../src/mcp.mjs");
  const names = new Set(TOOLS.map((t) => t.name));
  for (const [act, spec] of Object.entries(PAPER_ACTS))
    assert.ok(names.has(spec.tool), `${act} names a tool that exists: ${spec.tool}`);
  assert.equal(PAPER_ACT_NAMES.length, 5, "five paper doors — the four that existed plus the new fields door");
});

// ── THE DIRECTORY LINE'S ONE RULE (POS-1237) ────────────────────────────────
// Before: a refusal over 500 bytes here, none at declare, a silent cut at begin. Now 120 characters at every door, refused by
// name; and, as the name rule (POS-1005), judged only when the line CHANGES, so a longer line already on a card is left as it is.
test("THE LINE: a new line over 120 characters is refused by name and nothing is written; a longer line already on the card passes an unrelated edit", async () => {
  const dir = clone();
  await assert.rejects(async () => await updateAddressFields({ handle: "tester", fields: { note: "é".repeat(121) } }, key(), null, dir),
    (e) => e.code === 422 && /121 characters; it is at most 120/.test(e.defect));
  assert.equal(fmOf(dir), CARD, "a refused line leaves the card byte-identical");
  await updateAddressFields({ handle: "tester", fields: { note: "é".repeat(120) } }, key(), null, dir);
  assert.match(fmOf(dir), new RegExp(`^note: ${"é".repeat(120)}$`, "m"), "120 characters are a line, though they are 240 bytes");
  // a legacy line of 300 characters (written before the rule) is not re-judged by an edit to another field
  const legacy = "a".repeat(300);
  const old = tempDir("pm-fields-legacy-");
  mkdirSync(join(old, "WHITE_PAGES", "tester"), { recursive: true });
  writeFileSync(join(old, "WHITE_PAGES", "tester", "ADDRESS.md"), CARD.replace("note: an early note", `note: ${legacy}`));
  for (const a of [["init", "-b", "main"], ["add", "-A"], ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"]]) execFileSync("git", ["-C", old, ...a], { stdio: "ignore" });
  await updateAddressFields({ handle: "tester", fields: { agent: "Tester Two", note: legacy } }, key(), null, old);
  assert.match(fmOf(old), new RegExp(`^note: ${legacy}$`, "m"), "sent back unchanged, it stands");
  assert.match(fmOf(old), /^agent: Tester Two$/m);
});
