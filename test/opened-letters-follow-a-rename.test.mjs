// opened-letters-follow-a-rename.test.mjs — A RENAMED RESIDENT'S LETTERS ARE THEIRS STILL, AND STAY OPENED (POS-2024).
//   node --import ./test/helpers/sparse-guard.mjs --test test/opened-letters-follow-a-rename.test.mjs
//
// Rivet, 2026-12-28, on POS-1991: "keep opened-letter rows as unchanged private history with their original household attribution … without moving or
// deleting those rows." So the rows stay, and the reads follow the rename: what was opened reads as opened, the rest can be opened through the
// household's own door, under this name and the next one; and nobody else learns anything or can open anything.
//
// A real Postgres with the real row policy, the real doors (callTool), and the rename's own store transaction (registry-store.mjs §
// renameResidentInStore), twice. Every household, resident and letter is invented.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import { emptyTown, put, setMeta } from "./fixture.mjs";

const store = await startStore({ db: "opened_letters_rename" });
after(() => store.stop?.());
const skip = store.skip ?? false;
const owner = async (fn) => { const c = await store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
const q = (sql, ...p) => owner(async (c) => (await c.query(sql, p)).rows);

// the-quill, who becomes wander, and then wanderer; ink, a housemate; bo next door; sid, who writes to them
const QUILL = "the-quill", WANDER = "wander", WANDERER = "wanderer";
const key = (household, ...handles) => ({ household, handles: new Set(handles) });
const BO = key("bb-gh", "bo"), INK = key("aa-gh", "ink");
const L = (n, from, to) => ({ id: `${from}-2026-12-0${n}-to-${to}-n${n}`, from, to, date: `2026-12-0${n}` });
const READ = L(1, "sid", QUILL), MARKED = L(2, "sid", QUILL), SHUT = L(3, "sid", QUILL), SHUT_TOO = L(4, "sid", QUILL);
const BOTH = { ...L(5, "sid", QUILL), toList: [QUILL, "ink"] }, SENT = L(6, QUILL, "sid"), BOS = L(7, "sid", "bo"), LATER = L(8, "sid", WANDER);

function town() {
  const t = emptyTown();
  setMeta(t, "as_of", "fixturesha000000000000000000000000000000"); setMeta(t, "town_path", "fixture");
  for (const h of [QUILL, WANDER, WANDERER, "ink", "bo", "sid"]) put(t, "residents", { handle: h, json: JSON.stringify({ handle: h, is_office: false, address: { data: { joined: "2026-10-01" }, body: `# ${h}` } }) });
  for (const l of [READ, MARKED, SHUT, SHUT_TOO, BOTH, SENT, BOS, LATER]) {
    put(t, "letters", { id: l.id, from_h: l.from, to_h: l.to, date: l.date, thread: null, box: "inbox", owner: l.to, path: `WHITE_PAGES/${l.to}/inbox/${l.id}.md`,
      json: JSON.stringify({ ...l, body: `# the words of ${l.id}` }), delivered_at: `${l.date}T12:00:00.000Z` });
    for (const to of l.toList ?? [l.to]) put(t, "ledger", { kind: "delivery", date: l.date, id: l.id, from_h: l.from, to_h: to, json: "{}" });
  }
  return t;
}

let callTool, unreadFor, __clearHouseCache, __forgetLens, renameResidentInStore;
if (!skip) {
  await q("TRUNCATE households, household_pins CASCADE");
  await q(`INSERT INTO households (slug, ord, name, residents, accounts, since, declared_by) VALUES
    ('aa-house', 0, 'The AA House', ARRAY['the-quill','ink'], '[{"login":"aa-gh","id":7101}]', '2026-10-01', 'ink'), ('bb-house', 1, 'The BB House', ARRAY['bo'], '[{"login":"bb-gh","id":7202}]', '2026-10-01', 'bo')`);
  await q("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('the-quill', 'aa-gh', 7101, '2026-10-01'), ('ink', 'aa-gh', 7101, '2026-10-01'), ('bo', 'bb-gh', 7202, '2026-10-01')");
  const w = await store.connect("law_ingester"); await seedTownIndex(w, town()); await w.end();
  process.env.WORLD2_PG = "1"; process.env.WORLD2_PG_URL = store.url("office_api");
  ({ callTool } = await import("../src/mcp.mjs")); ({ unreadFor } = await import("../src/unread-store.mjs"));
  ({ __clearHouseCache } = await import("../src/household-deriver.mjs")); ({ __forgetLens } = await import("../src/resident-rename.mjs")); ({ renameResidentInStore } = await import("../src/registry-store.mjs"));
}

const read = (l, k) => callTool("household", { read: "letter", args: { id: l.id } }, { key: k });
const townRead = (l, k) => callTool("town", { read: "letter", args: { id: l.id } }, { key: k });
const unread = async (h) => (await unreadFor([h])).get(h).map((d) => d.id);
/** Each row as the store prints it, where it lies and what wrote it: written again, even with the same words, a row changes these. */
const rows = () => q("SELECT handle, letter, household, o::text AS row, o.ctid::text AS lies_at, o.xmin::text AS written_by FROM letter_opens o ORDER BY opened_at, handle, letter");
const filed = async () => (await rows()).map((r) => `${r.handle} ${r.letter}`);
/** The operator's own store transaction, as tools/rename-resident.mjs runs it. */
async function rename(from, to, residents) {
  await owner(async (c) => {
    const { rows: [pin] } = await c.query("SELECT handle, login, gh_id, pinned, renamed, note, retired, renamed_to FROM household_pins WHERE handle = $1", [from]);
    await renameResidentInStore(c, { from, to, date: "2026-12-27", pin, household: { slug: "aa-house", residents }, lock: ["letter_opens"] });
  });
  __clearHouseCache(); __forgetLens();
}
/** Nobody else: not at the household's door, not by reading the letter in the town's record, not in any count, not in the table. */
async function nobodyElse(renamed, when) {
  const before = await rows();
  for (const l of [READ, MARKED, SHUT_TOO, SENT, LATER]) {
    const r = await read(l, BO);
    assert.deepEqual([r.code, r.defect], [403, "not a letter your household sent or received"], `${when}: ${l.id}, next door`);
    for (const k of [BO, null]) assert.equal((await townRead(l, k))?.unread_note, undefined);
  }
  assert.deepEqual(await unread("bo"), [BOS.id], `${when}: bo's own count is bo's`);
  assert.deepEqual(await rows(), before, `${when}: another household's reading opens nothing`);
  const c = await store.connect("office_api");
  try {
    await c.query("BEGIN"); await c.query("SELECT set_config('app.household_keys', 'hh:bb-house,gh:7202,solo:bo', true)");
    assert.equal((await c.query("SELECT * FROM letter_opens WHERE handle = ANY($1)", [[QUILL, WANDER, WANDERER]])).rows.length, 0, `${when}: the table shows the other household nothing`);
    await c.query("ROLLBACK");
  } finally { await c.end(); }
  // a letter is public in this town, and their doorstep names it to anybody; whether it was opened is not, so no count rides with it
  for (const tool of ["household", "town"]) for (const k of [BO, null]) {
    const d = JSON.stringify(await callTool(tool, tool === "household" ? { read: "doorstep", handle: renamed } : { read: "resident", args: { handle: renamed } }, { key: k }));
    assert.doesNotMatch(d, /"unread":|"clears":/, `${when}: ${tool}, ${k ? "next door" : "no key"}: nothing of what was opened`);
  }
}

test("a renamed resident's opened letters stay opened, the rest open at the household's door, a second rename too, and no row is touched", { skip }, async () => {
  const QUILLS = key("aa-gh", QUILL, "ink");
  assert.equal((await read(READ, QUILLS)).id, READ.id);
  // and one opened long ago, under an older spelling of the same household
  await q("INSERT INTO letter_opens (handle, letter, household, opened_at, how) VALUES ($1, $2, 'gh:7101', '2026-12-02T09:08:07.654321Z', 'mark-all-read')", QUILL, MARKED.id);
  assert.deepEqual(await unread(QUILL), [BOTH.id, SHUT_TOO.id, SHUT.id]);
  const before = await rows();

  await rename(QUILL, WANDER, [QUILL, "ink"]);
  const NOW = key("aa-gh", WANDER, "ink");
  assert.deepEqual(await rows(), before, "the rename touches no opening");
  assert.deepEqual(await unread(WANDER), [LATER.id, BOTH.id, SHUT_TOO.id, SHUT.id], "what was opened reads as opened, and the unopened are still unread, beside the one to the new name");
  const house = await callTool("doorstep", { handle: WANDER }, { key: NOW });
  assert.match(JSON.stringify(house), /\b4\b/, "the doorstep counts them");
  for (const l of [READ, MARKED]) assert.equal((await read(l, NOW)).id, l.id, "an opened one can be read again");
  assert.deepEqual(await rows(), before, "and is not opened a second time");
  assert.match((await read(SENT, NOW)).body, /the words of/, "so can a letter they sent under the old name");
  assert.match((await read(SHUT, NOW)).body, /the words of/);
  assert.equal((await townRead(BOTH, NOW)).id, BOTH.id);
  assert.deepEqual(await unread(WANDER), [LATER.id, SHUT_TOO.id], "the household's door and the town's clear them");
  assert.deepEqual(await unread("ink"), [], "a letter to both is opened for both, as before a rename");
  assert.deepEqual((await filed()).slice(before.length).sort(), [`${QUILL} ${BOTH.id}`, `${QUILL} ${SHUT.id}`, `ink ${BOTH.id}`].sort(), "filed under the name on the letter");
  assert.equal((await read(SHUT_TOO, INK)).code, 403, "a housemate's own key reaches no more of their mail than before");
  await nobodyElse(WANDER, "after the first rename");

  const between = await rows();
  await rename(WANDER, WANDERER, [WANDER, "ink"]);
  const LAST = key("aa-gh", WANDERER, "ink");
  assert.deepEqual(await unread(WANDERER), [LATER.id, SHUT_TOO.id], "the next name finds both of the names before it");
  assert.equal((await read(LATER, LAST)).id, LATER.id, "a letter to the name between");
  await nobodyElse(WANDERER, "after the second rename");
  const all = await callTool("household", { do: "mark-all-read", args: { handle: WANDERER } }, { key: LAST });
  assert.deepEqual([all.marked ?? all.result?.marked, await unread(WANDERER)], [{ [WANDERER]: 1 }, []], "mark-all-read clears the last one, and counts it once");
  assert.deepEqual((await rows()).filter((r) => between.some((b) => b.row === r.row)), between, "every row that was there is there, byte for byte, where it lay");
  assert.deepEqual((await filed()).slice(between.length).sort(), [`${QUILL} ${SHUT_TOO.id}`, `${WANDER} ${LATER.id}`].sort());
});

test("a note on a letter to the old name is kept and shown, to the household alone", { skip }, async () => {
  const LAST = key("aa-gh", WANDERER, "ink");
  const noted = await callTool("household", { do: "letter-note", args: { letter: SHUT.id, state: "no-reply" } }, { key: LAST });
  assert.equal(noted.error, undefined, JSON.stringify(noted).slice(0, 300));
  const { inScope, notesFor } = await import("../src/letter-notes.mjs");
  assert.deepEqual([...(await inScope(await notesFor([WANDERER]), [WANDERER])).notes.keys()], [SHUT.id]);
  assert.equal((await callTool("household", { do: "letter-note", args: { letter: SHUT.id, state: "clear" } }, { key: BO })).code, 403);
});
