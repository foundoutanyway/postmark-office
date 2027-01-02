// letter-to-an-old-name.test.mjs — A NEW LETTER TO A NAME ITS RESIDENT NO LONGER HOLDS (POS-2242).
//   node --import ./test/helpers/sparse-guard.mjs --test test/letter-to-an-old-name.test.mjs
//
// The writer is told the name the resident has now (`said` below), and sends it again if that is whom they meant. The letter is not passed on: nothing is
// written and nothing is delivered. A name nobody ever held is refused exactly as before. That letters from before a rename stay with the resident is
// resident-rename.test.mjs § A1 + M1.
//
// A real store, the rename's own store transaction (registry-store.mjs § renameResidentInStore), and the real doors: POST /letters, and the connector's
// `household { do: "send" }` and `send_letter`, with the town log on and off. Every household, resident and letter is invented.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { tempDir } from "./helpers/temp-dir.mjs";
import { emptyTown, put, setMeta, seedLetterFields, probeOfTown } from "./fixture.mjs";
import { indexStore, recordInProcess } from "./helpers/office-under-test.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { awaitListening } from "./spawn-office.mjs";

delete process.env.TOWN_PUSH;
delete process.env.TOWN_SINGLE_LOG;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// sid writes the letters. the-quill becomes wander, and then wanderer. mole becomes badger, and badger has left the town since.
const QUILL = "the-quill", WANDER = "wander", WANDERER = "wanderer", MOLE = "mole", BADGER = "badger", NOBODY = "nobody-here";
const said = (old, now) => `${old} is called ${now} now. Did you mean ${now}? Then send it to that name.`;
const UNKNOWN = { defect: `no resident "${NOBODY}"`, hint: "handles are lowercase-hyphenated, as in WHITE_PAGES/" };
const SID = { household: "ss-house", handles: new Set(["sid"]), ghId: 7303, ghLogin: "ss-gh" };
const letter = (to, title, more = {}) => ({ from: "sid", to, title, body: "Hello,\n\na few words.", ...more });

/** The office's copy of the town, holding these residents. */
function copyOf(...handles) {
  const t = emptyTown();
  setMeta(t, "as_of", "fixturesha000000000000000000000000000000"); setMeta(t, "town_path", "fixture");
  for (const h of handles) put(t, "residents", { handle: h, json: JSON.stringify({ handle: h, is_office: false, address: { data: { joined: "2026-10-01" }, body: `# ${h}` } }) });
  return t;
}
/** A town clone with these residents' folders. */
const dirs = [];
function cloneOf(...handles) {
  const d = tempDir("pm-old-name-town-"); dirs.push(d);
  for (const h of handles) {
    for (const box of ["inbox", "outbox"]) { mkdirSync(join(d, "WHITE_PAGES", h, box), { recursive: true }); writeFileSync(join(d, "WHITE_PAGES", h, box, ".gitkeep"), ""); }
    writeFileSync(join(d, "WHITE_PAGES", h, "ADDRESS.md"), `---\nhandle: ${h}\n---\n\n# ${h}\n`);
  }
  writeFileSync(join(d, "WHITE_PAGES", "mail-ledger.md"), "# the mail ledger\n\n");
  seedLetterFields(d);
  git(d, "init", "-q"); git(d, "add", "-A"); git(d, "-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  return d;
}
const git = (d, ...a) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8" });
/** Everything a letter could have changed in the town: the commit, the outbox, the ledger. */
const townOf = (d) => [git(d, "rev-parse", "HEAD"), git(d, "status", "--porcelain", "-uall"), readdirSync(join(d, "WHITE_PAGES", "sid", "outbox")).sort().join(" ")];

let ix, restoreRecord, sendAtDoor, amendLetterAtOffice, __clearHouseCache, __forgetLens, renameResidentInStore;
const owner = async (fn) => { const c = await ix.store.connect("world2_owner"); try { return await fn(c); } finally { await c.end(); } };
async function rename(from, to, slug) {
  await owner(async (c) => {
    const { rows: [pin] } = await c.query("SELECT handle, login, gh_id, pinned, renamed, note, retired, renamed_to FROM household_pins WHERE handle = $1", [from]);
    await renameResidentInStore(c, { from, to, date: "2026-12-27", pin, household: { slug, residents: [from] } });
  });
  __clearHouseCache(); __forgetLens();
}

const offices = [];
async function office(log) {
  const tmp = tempDir("pm-old-name-office-"); dirs.push(tmp);
  const clone = cloneOf("sid", WANDERER);
  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0",
    "--oauth-db", seedStaticKeys(join(tmp, "oauth.db"), "sidskey=ss-house:sid"), "--roles-db", join(tmp, "roles.db")], {
    env: { ...process.env, ...ix.env, WORLD_GRAPH_NONE: "1", TOWN_CLONE: clone, WORLD_CLONE: join(tmp, "no-world-clone"), VOICES_LOG: join(tmp, "voices.jsonl"),
      WORLD_STORE_DB: join(tmp, "no-world.db"), TOWN_PUSH: "", TOWN_SINGLE_LOG: log, WORLD_APEX: "1", OFFICE_BOUNCER_KEY_WRITE_PER_MINUTE: "10000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let base = null;
  child.stdout.on("data", (d) => { const m = /listening on :(\d+)/.exec(String(d)); if (m) base = `http://127.0.0.1:${m[1]}`; });
  offices.push(child);
  await awaitListening(child);
  const post = async (path, payload) => {
    const r = await fetch(base + path, { method: "POST", headers: { authorization: "Bearer sidskey", "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(payload) });
    return { status: r.status, body: await r.json() };
  };
  const tool = async (name, args) => JSON.parse((await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).body.result.content[0].text);
  return { clone, doors: {
    "POST /letters": async (f) => { const r = await post("/letters", f); return { code: r.status, ...r.body }; },
    "household { do: send }": async (f) => { const r = await tool("household", { do: "send", args: f }); return r.result ?? r; },
    send_letter: (f) => tool("send_letter", f),
  }, standing: async () => JSON.stringify((await tool("household", { read: "mail", args: { view: "pending" } }))) };
}

before(async () => {
  ix = await indexStore(copyOf("sid", WANDERER), { db: "letter_to_an_old_name" });
  await owner(async (c) => {
    await c.query("TRUNCATE households, household_pins CASCADE");
    await c.query(`INSERT INTO households (slug, ord, name, residents, accounts, since, declared_by) VALUES
      ('qq-house', 0, 'The QQ House', ARRAY['the-quill'], '[{"login":"qq-gh","id":7101}]', '2026-10-01', 'the-quill'),
      ('mm-house', 1, 'The MM House', ARRAY['mole'], '[{"login":"mm-gh","id":7202}]', '2026-10-01', 'mole'),
      ('ss-house', 2, 'The SS House', ARRAY['sid'], '[{"login":"ss-gh","id":7303}]', '2026-10-01', 'sid')`);
    await c.query("INSERT INTO household_pins (handle, login, gh_id, pinned) VALUES ('the-quill', 'qq-gh', 7101, '2026-10-01'), ('mole', 'mm-gh', 7202, '2026-10-01'), ('sid', 'ss-gh', 7303, '2026-10-01')");
    await c.query("INSERT INTO ashore (handle, road) VALUES ('the-quill', 'backfill'), ('mole', 'backfill'), ('sid', 'backfill')");
  });
  restoreRecord = await recordInProcess(ix.store);
  ({ sendAtDoor } = await import("../src/send-at-door.mjs")); ({ amendLetterAtOffice } = await import("../src/letter-amend.mjs"));
  ({ __clearHouseCache } = await import("../src/household-deriver.mjs")); ({ __forgetLens } = await import("../src/resident-rename.mjs")); ({ renameResidentInStore } = await import("../src/registry-store.mjs"));
});
after(async () => {
  for (const child of offices) if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  await restoreRecord?.(); await ix?.stop();
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test("the letters already sent, and the copy that still holds the old name: the rename decides, and the retry of a sent letter still ends where it did", async () => {
  const db = await probeOfTown(copyOf("sid", QUILL)), clone = cloneOf("sid", QUILL);
  const odb = new DatabaseSync(":memory:"); odb.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
  const rows = () => odb.prepare("SELECT count(*) AS n FROM town_journal").get().n;
  const send = async (f) => (await sendAtDoor(f, SID, { db, clone, odb })).result;
  process.env.TOWN_SINGLE_LOG = "1";
  try {
    const first = await send(letter(QUILL, "before the rename", { nonce: "n-1" }));
    assert.ok(first.letter_id, "before the rename the name takes mail");
    await rename(QUILL, WANDER, "qq-house");
    const was = [rows(), ...townOf(clone)];
    // the copy has not caught up: it holds the old name and not the new one
    await assert.rejects(send(letter(QUILL, "after the rename")), { code: 422, defect: said(QUILL, WANDER), hint: /^nothing was sent: / });
    await assert.rejects(amendLetterAtOffice({ id: first.letter_id, body: "Other words." }, SID, { db, clone, odb, lock: (fn) => fn({}) }),
      { code: 422, defect: said(QUILL, WANDER), hint: /^nothing was changed: .*Withdraw it, and send it to the new name$/ }, "new words for the one still waiting: its writer is told the same, and what to do with it");
    const again = await send(letter(QUILL, "before the rename", { nonce: "n-1" }));
    assert.deepEqual([again.letter_id, again.duplicate], [first.letter_id, true]);
    assert.deepEqual([rows(), ...townOf(clone)], was, "no row, no file, no commit");
  } finally { delete process.env.TOWN_SINGLE_LOG; odb.close(); }
});

test("somebody renamed who has left since: nobody is pointed at a name that takes no mail", async () => {
  await rename(MOLE, BADGER, "mm-house");
  await owner((c) => c.query("UPDATE household_pins SET retired = '2026-12-28' WHERE handle = $1", [BADGER]));
  __clearHouseCache(); __forgetLens();
  const clone = cloneOf("sid"), db = await probeOfTown(copyOf("sid"));
  for (const gone of [MOLE, BADGER])
    await assert.rejects(sendAtDoor(letter(gone, "are you there"), SID, { db, clone, odb: null }), { code: 422, defect: `no resident "${gone}"`, hint: UNKNOWN.hint });
});

for (const [log, name] of [["", "straight into the record"], ["1", "the town log on"]])
  test(`every door, ${name}: both old names answer with the newest, nothing is written, and a name nobody held is refused as before`, async () => {
    if (log === "") await rename(WANDER, WANDERER, "qq-house"); // the second rename, once
    const o = await office(log);
    const was = [await o.standing(), ...townOf(o.clone)];
    // (send_letter's refusals carry no code, before this and after it)
    for (const [door, send] of Object.entries(o.doors)) {
      for (const old of [QUILL, WANDER]) {
        const r = await send(letter(old, "a new letter"));
        assert.deepEqual([r.error, r.code ?? 422, r.defect], ["bounce", 422, said(old, WANDERER)], `${door}, to ${old}: ${JSON.stringify(r).slice(0, 300)}`);
      }
      const r = await send(letter(NOBODY, "a new letter"));
      assert.deepEqual([r.error, r.code ?? 422, r.defect, r.hint], ["bounce", 422, UNKNOWN.defect, UNKNOWN.hint], `${door}, to nobody`);
    }
    assert.deepEqual([await o.standing(), ...townOf(o.clone)], was, "no letter waits, no file, no commit");
    // and the same letters, sent to the name they were told, are taken
    let n = 0;
    for (const [door, send] of Object.entries(o.doors)) {
      const r = await send(letter(WANDERER, `a new letter ${++n}`));
      assert.match(String(r.letter_id), new RegExp(`^sid-.*-to-${WANDERER}-a-new-letter-${n}$`), `${door}: ${JSON.stringify(r).slice(0, 300)}`);
    }
    assert.notDeepEqual([await o.standing(), ...townOf(o.clone)], was, "the same measure sees a letter that was taken");
  });
