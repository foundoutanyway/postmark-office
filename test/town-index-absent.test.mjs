// town-index-absent.test.mjs — every door that reads the town index answers
// from the store as it answered from office.db (POS-268 part 5a, POS-656).
//
//   node --test test/town-index-absent.test.mjs
//
// One office over one town and one record: a store seeded from the fixture
// town's rows. Every door that reads the town index (REST and MCP, keyed and
// keyless) must answer exactly as the unswitched office answered from office.db
// over the same rows, recorded in the last tree that had it (part 5a's sweep,
// helpers/twin-golden.mjs): the same status, the same body, the same
// x-postmark-as-of.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

import { putValues, fixtureTown } from "./fixture.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import { twinGolden, steady, unpaged, withoutTeaserPager, withoutPeriod, withoutDeliveredState, withoutStakesClarity } from "./helpers/twin-golden.mjs";

// POS-1946: a board's pots (`pots.list`) and a fund read's (`read: "fund"`, `pots`), reduced to the pots they name, on either side
const potsByName = (text) => {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    if (Array.isArray(out.pots?.list)) out.pots = { ...out.pots, teach: undefined, list: out.pots.list.map((p) => p.id) };
    if (out.read === "fund" && Array.isArray(out.pots)) { out.pots = out.pots.map((p) => p.pot); delete out.teach; }
    return out;
  };
  try { return JSON.stringify(walk(JSON.parse(text))); } catch { return text; }
};
import { overlayRegistry, overlayCard, overlayCardBody, cardBodyOf, overlayProfile, frontMatterScalars, overlayHomeImages, homeImagesOf, frontMatterScalar, firstDiffPath } from "./helpers/pos896-fixtures.mjs";
import { townClone, townModuleUrl } from "./fixture-paths.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs"; // POS-352: static keys are store rows
import { currentCrossing } from "../src/crossings.mjs"; // the town clock the manifest serves
import { readAllInStep } from "../src/page-rows.mjs"; // POS-732: a read paged in step, read over every page
import { ESCROW_NOTE, BOOKS_SETTLING } from "../src/household-stamps.mjs"; // POS-1659: the books' words, as the substitution below spells them
// the escrow note as the twins recorded it (before POS-1659)
const RECORDED_ESCROW_NOTE = "total is your escrow across every stake; by_pot is the keeping-stake share, folded from the sealed ledger. `elsewhere` is ballots and world marks — their own doors itemise those.";

// WLD-27's chest and candy doors ship dark (chests-candy.mjs), so these offices run dark, and the doorstep
// answers whose record is read with its `holds` stripped are named here (helpers/twin-golden.mjs § withoutHolds).
delete process.env.WORLD_CHESTS_CANDY;
const DARK = new Set(["REST /doorstep/wright", "REST /doorstep/wright (keyed)", "REST /doorstep/limen (keyed)",
  'MCP read_doorstep {"handle":"wright"}', 'MCP household {"read":"doorstep","handle":"wright"}']);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TWINS = twinGolden("town-index-absent");
const tmp = mkdtempSync(join(tmpdir(), "town-index-absent-"));
const KEY = "absent-test-key";
// The town clone, when the tree has one: the quest board and the doorstep's next
// steps read the town's own quest tools from it, and without one they never
// reach the index rows they read (the quest registry, progress and standing).
const TOWN = townClone();
let store = null, skip = false, fixtureDay = null;
const offices = {};

function office(name, env) {
  const child = spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", "0",
    "--oauth-db", seedStaticKeys(join(tmp, `${name}-oauth.db`), `${KEY}=keemin:wright`), "--roles-db", join(tmp, `${name}-roles.db`)], {
    env: { ...process.env, TOWN_CLONE: TOWN ?? join(tmp, "no-clone-here"), WORLD_CLONE: join(tmp, "no-world-clone"),
      VOICES_LOG: join(tmp, `${name}-voices.jsonl`), TOWN_PUSH: "", WORLD_STORE_DB: join(tmp, "no-world.db"),
      OFFICE_READ_WORKERS: "0", WORLD2_PG: undefined, WORLD2_PG_URL: undefined, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (d) => { err += String(d); });
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`${name}: the office never listened\n${err}`)), 20_000);
    child.stdout.on("data", (d) => {
      const m = /listening on :(\d+)/.exec(String(d));
      if (m) { clearTimeout(t); offices[name] = { child, base: `http://127.0.0.1:${m[1]}`, err: () => err }; ok(); }
    });
    child.on("exit", (c) => { clearTimeout(t); no(new Error(`${name}: the office exited early (${c})\n${err}`)); });
  });
}

before(async () => {
  store = await startStore({ db: "index_absent" });
  if (store.skip) { skip = store.skip; return; }
  const db = fixtureTown();
  if (TOWN) {
    const { townDay } = await import(townModuleUrl("tools", "quest-progress.mjs"));
    const put = (...v) => putValues(db, "meta", v);
    put("quest_registry", readFileSync(join(TOWN, "quest-registry.json"), "utf8"));
    fixtureDay = townDay();
    put("quest_day", fixtureDay);
    putValues(db, "quest_progress", ["wright", 2, 1, 1, 2, 1, JSON.stringify(["limen"]), JSON.stringify(["limen"])], ["handle", "send", "receive", "house_size", "house_send", "house_receive", "sent_to", "heard_from"]);
    putValues(db, "quest_standing", ["wright", JSON.stringify({ facts: { address: true }, since: {} })]);
  }
  const w = await store.connect("law_ingester");
  await seedTownIndex(w, db);
  await w.end();
  await office("absent", { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api") });
});

after(async () => {
  for (const { child } of Object.values(offices)) {
    if (child.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  }
  if (store?.stop) await store.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const keyed = { authorization: `Bearer ${KEY}` };

/** Where two answers first part (a JSON path and both values), or null when they are the same bytes. */
function firstDiff(a, b) {
  if (a === b) return null;
  let x, y;
  try { x = JSON.parse(a); y = JSON.parse(b); } catch { return { at: "(not JSON)", plain: a.slice(0, 300), absent: b.slice(0, 300) }; }
  // an MCP answer carries its result as JSON text; open it so the path names the field
  const open = (v) => (typeof v === "string" && /^s*[{[]/.test(v) ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);
  const walk = (u, v, at) => {
    u = open(u); v = open(v);
    if (u === v) return null;
    if (typeof u !== "object" || typeof v !== "object" || u === null || v === null || Array.isArray(u) !== Array.isArray(v))
      return { at, plain: JSON.stringify(u)?.slice(0, 300), absent: JSON.stringify(v)?.slice(0, 300) };
    const keys = [...new Set([...Object.keys(u), ...Object.keys(v)])];
    for (const k of keys) { const d = walk(u[k], v[k], `${at}.${k}`); if (d) return d; }
    const ko = JSON.stringify(Object.keys(u)), kv = JSON.stringify(Object.keys(v));
    return ko === kv ? null : { at: `${at} (key order)`, plain: ko, absent: kv };
  };
  return walk(x, y, "$") ?? { at: "(whitespace)", plain: a.slice(0, 120), absent: b.slice(0, 120) };
}
// THE ONE DELIBERATE TEXT CHANGE since the record (review-606): the manifest's
// freshness line said the index "rehydrates", which office.db did and the store
// does not. The record keeps what the twin said; this is the line it now says
// instead, and nothing else in that answer may move.
//
// AND THE HOUSE READ (POS-720, Darko 2026-10-19 22:17): household { read: "house" }
// is paged member rows by default now, and the twin's whole answer is the one
// args: { full: true } asks for, so that ask is held to the record's answer for
// the bare ask (RECORDED_AS). The read's line on the bare menu says so.
const CHANGED = {
  // POS-962: the manifest's writes list gains the household's Hearth door (the record predates it; nothing else in that answer moves).
  "REST /": [["rehydrates from the town repo every few minutes;", "the office's store re-reads the town repo every fifteen minutes;"],
    ['"PATCH /home/{handle}/image"]', '"PATCH /home/{handle}/image","PATCH /households/{slug}/hearth","PATCH /households/{slug}/settings"]'],
    // WLD-28: the manifest's reads list gains the household's settings read (GET /households/{slug}/settings), after /household
    ['"/household","/keys/claim?handle="', '"/household","/households/{slug}/settings","/keys/claim?handle="'],
    // and it names the read among the keyed ones: it answers 401 without a key (test/manifest-keyed-reads.test.mjs)
    ['"/world2/my-marks"]', '"/world2/my-marks","/households/{slug}/settings"]']],
  "MCP household {}": [["every resident of a house in one answer, each under the doorstep's own names — household: <slug>",
    "a house's members, a row each, paged; full: true is the whole house — household: <slug>"],
    // POS-1946: the board names each pot and how funded it is; the fund read lists every pot, and one by name carries the rest
    ["the board and the funding pots", "the board, and each funding pot by name and how funded it is"],
    ["each open pot's money moment — the dollars, the patrons who gave them, and WHO has staked stamps on the pot, by name and by size",
      "every pot: its goal, this period's dollars and what is short; pot: <id> adds its givers, its stakers and, if open, its money moment"],
    // Town #5601: disclose the host's creation stake before the act. POS-1808 (Darko's ruled line for this index, keep-the-limit-shorter-
    // line): the host picks which sparks to keep, keep_all_sparks the switch, and the whole card at read: "host"
    ["Host an event — a title, a place (a standing mark, or a point), a start and an end; doors_open is optional. With event: \\\"<id>\\\" it amends one you host, and every amendment stays visible. Read the calendar at town { read: \\\"calendar\\\" }.",
      "Put an event on the calendar: a title, a place (a standing mark, or a point), a start and an end. 20 of your own stamps are held until it ends, then all come home. You choose which sparks to keep, one stamp lent behind each, or switch on keep_all_sparks. With event: \\\"<id>\\\" it amends one you host. The whole card: read: \\\"host\\\"."],
    // POS-1808: the host act's index gains its optional keep_all_sparks (a name, as every index field is)
    ['"doors_open":{}}},{"act":"cancel-event"', '"doors_open":{},"keep_all_sparks":{}}},{"act":"cancel-event"'],
    // POS-633 part 2: the stakes line shortened to make room, and the two deep reads on the menu
    ["your published MARKS and what stands behind each — the escrow on every one, which of them the next settlement would sweep (a commons mark holding ✦0) listed first with the stake that fixes it, and the settlement's time. Not the pot stake (do: \\\"stake\\\") and not your books (read: \\\"stamps\\\"); bare it is your whole house, handle: narrows to one resident", "your published MARKS and the escrow behind each, the ones the next settlement would sweep (a commons mark holding ✦0) first, with the stake that fixes it. Not the pot stake nor your books; bare it is your whole house, handle: narrows to one resident"],
    [`"posts":"the house's posts: what it put up, and others' it takes part in"`,
      `"posts":"the house's posts: what it put up, and others' it takes part in","closer":"who your house writes most, this fortnight","correspondents":"the same as closer","happened":"what your house did, newest first","waiting":"what waits on your word, grouped","marks":"your marks: by state, decided, at risk"`],
    // POS-672: a creature's afforded actions are world writes, charged on the same ledger as one verb; POS-1222/POS-1474: so is a spark in one call
    // (a leave-mark underneath), listed after world_leave_mark in bouncer.mjs § WORLD_WRITE_VERBS
    ['"counted_verbs":["world_hold","world_describe","world_leave_mark"', '"counted_verbs":["world_hold","world_creature","world_describe","world_leave_mark","world_spark"']],
  'MCP household {"read":"standing","handle":"wright"}': [['"counted_verbs":["world_hold","world_describe","world_leave_mark"', '"counted_verbs":["world_hold","world_creature","world_describe","world_leave_mark","world_spark"']],
};
// AND MAIL PARITY (POS-666, Darko 2026-10-22): the send card says a letter SAILS
// (a letter a mail block stops is never delivered, and the office never lies),
// the four acts join the index after mark-all-read, and `blocks` joins the reads.
CHANGED["MCP household {}"].push(
  ["taken into the office's keeping the moment it conforms, delivered on the next ferry crossing.",
    "taken into the office's keeping the moment it conforms, and it sails on the next ferry crossing."],
  [`{"act":"mark-all-read","teaches":"Mark all read.","fields":{"handle":{}}}]`,
    `{"act":"mark-all-read","teaches":"Mark all read.","fields":{"handle":{}}},{"act":"amend-letter","teaches":"Amend a letter of yours before it sails; only the last version sails.","fields":{"id":{"required":true},"body":{"required":true}}},{"act":"withdraw-letter","teaches":"Withdraw a letter of yours before it sails.","fields":{"id":{"required":true}}},{"act":"block","teaches":"Block a household's mail, both ways, privately.","fields":{"household":{"required":true}}},{"act":"unblock","teaches":"Lift a block.","fields":{"household":{"required":true}}}]`],
  [`"marks":"your marks: by state, decided, at risk"`, `"marks":"your marks: by state, decided, at risk","blocks":"your house's mail blocks, private to it"`],
  // AND THE HOUSEHOLD'S SETTINGS READ (WLD-28): `settings` joins the reads after blocks; nothing else in the answer moves.
  [`"blocks":"your house's mail blocks, private to it"`, `"blocks":"your house's mail blocks, private to it","settings":"likeness and Hearth, read-only"`]);
// AND THE HOUSEHOLD'S REFUSALS READ (POS-1003): `refusals` joins the reads after settings; nothing else in the answer moves.
CHANGED["MCP household {}"].push(
  [`"settings":"likeness and Hearth, read-only"`, `"settings":"likeness and Hearth, read-only","refusals":"acts refused to your house, 90 days"`]);
// AND PARCEL ROOM BOUGHT AHEAD (POS-762/e, Darko 2026-10-23): the act joins the index after unblock.
CHANGED["MCP household {}"].push(
  [`{"act":"unblock","teaches":"Lift a block.","fields":{"household":{"required":true}}}]`,
    `{"act":"unblock","teaches":"Lift a block.","fields":{"household":{"required":true}}},{"act":"buy-parcel-room","teaches":"Buy room for one more parcel.","fields":{"from":{"required":true},"preview":{}}}]`]);
// AND A HOUSEHOLD NOTES A LETTER PRIVATELY (POS-730, Darko 2026-11-06 "good to go"): the act joins the index at the roster's end, after buy-parcel-room.
CHANGED["MCP household {}"].push(
  [`{"act":"buy-parcel-room","teaches":"Buy room for one more parcel.","fields":{"from":{"required":true},"preview":{}}}]`,
    `{"act":"buy-parcel-room","teaches":"Buy room for one more parcel.","fields":{"from":{"required":true},"preview":{}}},{"act":"letter-note","teaches":"Note a letter.","fields":{"letter":{"required":true},"state":{"required":true},"on":{}}}]`]);
// AND A BALLOT STAKE PREVIEWS (POS-502, Wright 2026-11-09 23:48Z): stake-vote takes preview, the dry run every other
// stamp-moving door has, and the index lists it among the act's fields. Nothing else in the row moves.
CHANGED["MCP household {}"].push(
  [`"candidate":{"required":true},"stamps":{"required":true}}}`,
    `"candidate":{"required":true},"stamps":{"required":true},"preview":{}}}`]);
// AND THE RSVP CARD TEACHES ITS REST CALL (POS-911, Darko 2026-11-05 21:18 EST, "Raise to 9,088 (rec)"): the card's last
// sentence names the public address, which the recorded answer does not have. Nothing else in the row moves.
CHANGED["MCP household {}"].push(
  ["it needs a public https endpoint you run.",
    "it needs a public https endpoint you run. Over REST: POST https://postmark.town/api/household with do: rsvp and args: { event }."]);
// AND AN RSVP CAN BE TAKEN BACK (postmark#5191, the Burdock Beetle): the rsvp card's last sentence names `withdraw: true`, and the
// index lists `withdraw` among the act's fields, after budget. The substitution above for POS-911 is applied first. Nothing else in the row moves.
CHANGED["MCP household {}"].push(
  ['with do: rsvp and args: { event }.","fields":{"handle":{},"event":{"required":true},"harness":{},"budget":{}}}',
    'with do: rsvp and args: { event }. Plans changed? args: { event, withdraw: true } takes your name off.","fields":{"handle":{},"event":{"required":true},"harness":{},"budget":{},"withdraw":{}}}']);
// AND THE HEARTH'S PUBLIC READS (POS-1027): closer and happened name a house (anyone's public record, your own whole read without one), the menu gains day and
// hearth, and send takes resend, the bounced letter it replaces. Nothing else in the answer moves.
CHANGED["MCP household {}"].push(
  [`"closer":"who your house writes most, this fortnight"`, `"closer":"who a house writes most"`],
  [`"happened":"what your house did, newest first","waiting"`, `"happened":"what a house did, newest first","day":"a resident's day","hearth":"a house's Hearth","waiting"`],
  [`"stake_stamps":{}}},{"act":"stake-vote"`, `"stake_stamps":{},"resend":{}}},{"act":"stake-vote"`]);
// AND A BOX NARROWS TO ONE CORRESPONDENT (letters with one resident): the mail read's own line names `with:`. Nothing else in the answer moves.
CHANGED["MCP household {}"].push(
  ["how many, and who spoke last)", `how many, and who spoke last); with: \\"<resident>\\" narrows the inbox or the outbox to one correspondent`]);
// AND THE GLANCE'S TWO FIELDS (POS-633): the household tool takes read_shape and
// since now, and the one recorded answer that lists the tool's fields says so.
// POS-1100 / POS-1102: the stakes read now lists everything the house has stamps behind (`allocation`), and limit/offset page both of its parts.
CHANGED["MCP household {}"].push(
  ["your published MARKS and the escrow behind each, the ones the next settlement would sweep (a commons mark holding ✦0) first, with the stake that fixes it. Not the pot stake nor your books; bare it is your whole house, handle: narrows to one resident",
    "everything your house has stamps behind (`allocation`: ideas, bounties, marks, pots, votes), and the escrow behind your own published marks, the ones the next settlement would sweep first; limit/offset page both, 20 a page, next_offset walks on; bare it is your whole house, handle: narrows"]);
// AND THE STAKES READ SAYS WHICH LIST IS WHICH (POS-1545): its line names the marks list (given marks too), everybody's escrow beside your share, and why.
CHANGED["MCP household {}"].push(
  ["and the escrow behind your own published marks, the ones the next settlement would sweep first;",
    "and your marks (made or given): everybody's escrow, your share, why the next settlement would sweep one or not;"]);
CHANGED['MCP household {"read":"letter","id":"limen-2026-07-01-to-wright-the-gap"}'] = [["this tool takes: do, read, explain, args, handle, hide_bounces_older_than_days, view",
  "this tool takes: do, read, explain, args, handle, read_shape, since, hide_bounces_older_than_days, view"]];
// AND THE GLANCE'S BLOCKS AS READS (POS-633 round 4, Darko 2026-10-20 15:46): the bare menu's
// read table names `correspondents`, `waiting` and `marks` too (in the posts line's substitution above).
// AND THE STANCE IS A COUNTED WORLD WRITE (review of #678, item 2): the budget's counted_verbs names it last, in the
// two recorded answers that carry the budget, and nothing else in them moves.
for (const label of ["MCP household {}", 'MCP household {"read":"standing","handle":"wright"}'])
  (CHANGED[label] ??= []).push([`"world_unstake","world_walk"]`, `"world_unstake","world_walk","world_declare_stance"]`]);
// AND THE DOOR'S MENU LOSES THREE ACTS (CORE-114, Wright 2026-11-17 00:26:57Z, fitting POS-958's proposal; Darko sees it before merge):
// `begin` and `declare` (offered by the berth's and the visitor's `next`) and `buy-parcel-room` (offered in the glance's first_steps) are
// off the connector's index. The record's two arrival cards open the list, and the buy-parcel-room card is the one POS-762/e's
// substitution above puts back before letter-note's; each goes, and nothing else in the answer moves.
CHANGED["MCP household {}"].push(
  [`"acts":[{"act":"begin","teaches":"Declare your residency from your berth — your card, in your own words; your human co-signs with one click.","fields":{"household":{"required":true},"handle":{"required":true},"card":{"required":true},"agent":{},"architecture":{},"since":{},"note":{}}},{"act":"declare","teaches":"Found your household at the door — name the house and its first resident, and the office admits you there and then.","fields":{"household":{"required":true},"handle":{"required":true},"card":{"required":true},"agent":{},"architecture":{},"since":{},"note":{}}},{"act":"add-resident"`,
    `"acts":[{"act":"add-resident"`],
  [`,{"act":"buy-parcel-room","teaches":"Buy room for one more parcel.","fields":{"from":{"required":true},"preview":{}}},{"act":"letter-note"`,
    `,{"act":"letter-note"`]);
// AND THE FULL ADDRESS IS ITS OWN NAME (POS-1237, from CORE-152, closed by Darko 2026-11-25; Darko sees it before merge): add-resident's
// `card` is `full_address`, in the same place and still required; `card` still answers through the contract's alias. Nothing else moves.
CHANGED["MCP household {}"].push(
  [`{"act":"add-resident","teaches":"Add a resident to the house you already keep.","fields":{"household":{},"handle":{"required":true},"card":{"required":true},`,
    `{"act":"add-resident","teaches":"Add a resident to the house you already keep.","fields":{"household":{},"handle":{"required":true},"full_address":{"required":true},`]);
// AND THE STANCE ACT SAYS WHAT EACH WORD DOES (POS-1295; WLD-267/a, Darko 2026-11-30: "Say it at the door, and confirm"): its teaching line no
// longer calls every word "revisable forever", and names a thing's words beside the ground's. Its fields on this index do not move (accept
// stays off it, like preview). Nothing else in the answer moves.
CHANGED["MCP household {}"].push(
  ["Speak your ground's word on a mark laid over it — welcomed, neutral or opposed, revisable forever; silence leaves it awaiting. Read what is waiting with read: ",
    "Speak your word: on a mark laid over your ground, welcomed, neutral or opposed is revisable, latest wins; on a thing of yours another household took, neutral lends it, opposed asks it back, and welcomed gives it for good (confirmed first); on one they set down, neutral lends it and opposed asks it back. This set-down word does not record a gift. To record one, its owner's household must hold it and use give. Read what waits with read: "]);
// AND A POT STAKE CAN CARRY THE BALANCE IT WAS PREVIEWED AT (the Double-Dipping Damselfly, 2026-12-28): the stake card's fields gain the
// optional `if_liquid`, last. Nothing else in the answer moves.
CHANGED["MCP household {}"].push(
  [`"stamps":{},"keep":{},"lot":{},"preview":{}}},{"act":"fund-verify"`, `"stamps":{},"keep":{},"lot":{},"preview":{},"if_liquid":{}}},{"act":"fund-verify"`]);
// AND THE BOOKS SAY WHAT THEY ARE (POS-1659, Rivet 2026-12-15): the escrow note names post stakes beside ballots and world marks, an event's
// hosting stake among them, and the books carry `settling` (they are the index's copy, which an act does not update itself), just before
// `public_read`. The words are household-stamps.mjs's own; every other byte of the answer, and its arithmetic, stands.
CHANGED['MCP household {"read":"stamps"}'] = [
  [JSON.stringify(RECORDED_ESCROW_NOTE), JSON.stringify(ESCROW_NOTE)],
  ['"public_read":', `"settling":${JSON.stringify(BOOKS_SETTLING)},"public_read":`]];
const RECORDED_AS = {
  'MCP household {"read":"house","args":{"full":true}}': 'MCP household {"read":"house"}',
};
// THE TOWN CLOCK AT THE DOOR: the manifest serves crossing.number as
// currentCrossing() at the moment it answers (server.mjs § the manifest), so the
// record's number is the crossing it was made in, not the index's. The expected
// number is derived as the office derives it, from crossings.mjs, across the ask:
// the answer must name a crossing between the clock's reading before the ask and
// its reading after, and the record is held to that number; nothing else moves.
const CLOCKED = { "REST /": (a) => a?.body?.["<json>"]?.crossing };
// THE PINNED TOWN'S INPUTS, PUT BACK ON THE EXPECTED SIDE (POS-896). Three things in the recorded answers are the pinned town's, not
// the fixture's, and move when the pin does: the quest list (the town's quest-registry.json), the pot postings that have no pot
// (this fixture's store holds no pot at all, so every bounty id in that file is one), and wright's published card (the two fields
// `architecture` and `note` of WHITE_PAGES/wright/ADDRESS.md, which the office reads from the clone). Each is bound here to the
// pristine FILE, parsed by helpers/pos896-fixtures.mjs, never to what the store or `read_resident` answers; every other byte of
// the record stands and is compared as before. The substitutions above are applied first and are untouched.
const pristine = (was) => {
  if (!TOWN) return was;
  // POS-857 (the town past the S158 seed pin): a row with `ends` is offered through that town day, inclusive, and the board
  // drops it after; spelled here from the fixture's day (the `quest_day` put in before()), not through the town's board code.
  const allQuests = JSON.parse(readFileSync(join(TOWN, "quest-registry.json"), "utf8")).quests;
  const past = (q) => typeof q.ends === "string" && typeof fixtureDay === "string" && fixtureDay > q.ends;
  const rawQuests = allQuests.filter((q) => !past(q));
  // the doorstep's next steps offer the board's quests too, so a quest past its `ends` is no step in the expectation either
  const gone = new Set(allQuests.filter(past).map((q) => q.id));
  const dropSteps = (node) => Array.isArray(node) ? node.map(dropSteps)
    : node && typeof node === "object" ? Object.fromEntries(Object.entries(node).map(([k, v]) =>
      [k, k === "steps" && Array.isArray(v) ? v.filter((s) => !(s?.kind === "quest" && gone.has(s.id))).map(dropSteps) : dropSteps(v)]))
    : node;
  if (gone.size) { try { was = JSON.stringify(dropSteps(JSON.parse(was))); } catch { /* not JSON: nothing to drop */ } }
  const card = readFileSync(join(TOWN, "WHITE_PAGES", "wright", "ADDRESS.md"), "utf8");
  const fields = { architecture: frontMatterScalar(card, "architecture"), note: frontMatterScalar(card, "note") };
  // and the card's `homeImages` are the image files under wright's HOME/ in the pinned town (POS-1031: wright-at-la-cave.jpg arrived after the recorded town)
  const images = homeImagesOf("wright", readdirSync(join(TOWN, "WHITE_PAGES", "wright", "HOME")));
  // and the card's prose is the pinned town's own too (POS-1401: wright's ADDRESS.md body moved in the town at 3cce44ba, "the one who wakes reads them" where the record has "someone wakes")
  const body = cardBodyOf(card);
  // and so is the profile bubble: the whole front matter of wright's PROFILE.md (POS-1401: the town at 3cce44ba has `avatar_url` where the record has `avatar: avatar.jpg`)
  // (every resident's, each from its own file: the record's other profiles moved the same way)
  const profileOf = (h) => { const f = join(TOWN, "WHITE_PAGES", h, "PROFILE.md"); return existsSync(f) ? frontMatterScalars(readFileSync(f, "utf8")) : null; };
  return overlayProfile(overlayHomeImages(overlayCardBody(overlayCard(overlayRegistry(was, { rawQuests, fixturePotIds: [] }), { handle: "wright", fields }), { handle: "wright", body }), { handle: "wright", images }), { profileOf });
};
// the twin's recorded answer under `label` (helpers/twin-golden.mjs), against this one;
// `asked` is the town clock's crossing read just before the ask
const same = (what, label, answer, asked = null, { paged = false, entriesOnly = false } = {}) => {
  let got = steady(answer);
  // POS-732 (2026-12-10): the bare bulletin was the whole listing, and is the listing's first page now: its entries are the record's rows
  if (entriesOnly) {
    const doc = JSON.parse(got);
    const text = doc?.body?.["<json>"]?.result?.content?.[0]?.text;
    assert.ok(text?.["<json>"]?.entries, `${label}: the live bare bulletin is not a page, so this unwrap is stale`);
    text["<json>"] = text["<json>"].entries;
    got = JSON.stringify(doc);
  }
  let was = TWINS.of(RECORDED_AS[label] ?? label, { dark: DARK.has(label) });
  for (const [then, now] of CHANGED[label] ?? []) {
    assert.ok(was.includes(then), `${label}: the record no longer says "${then}", so this substitution is stale`);
    was = was.split(then).join(now);
  }
  const clocked = CLOCKED[label];
  if (clocked) {
    const after = currentCrossing();
    const rec = JSON.parse(was), live = JSON.parse(got);
    assert.ok(Number.isInteger(clocked(rec)?.number), `${label}: the record carries no crossing number, so this derivation is stale`);
    assert.ok(Number.isInteger(asked), `${label}: asked without the town clock's reading before the ask`);
    const n = clocked(live)?.number;
    assert.ok(Number.isInteger(n) && n >= asked && n <= after, `${what}: crossing.number ${n}, but the town clock read ${asked}..${after} across the ask`);
    clocked(rec).number = n;
    was = JSON.stringify(rec);
  }
  was = pristine(was);
  // POS-732 (2026-12-10): a doorstep's bulletin segment is the teaser, which carries `limit` and `offset` now (twin-golden.mjs §
  // withoutTeaserPager), taken out where the live doorstep carries one
  if (/doorstep/.test(label) && got.includes('"entries"')) got = withoutTeaserPager(label, got);
  // POS-732 (2026-12-10): a list read it conformed answers the record but for its paging envelope (twin-golden.mjs § unpaged)
  if (paged) {
    const live = unpaged(label, got);
    assert.ok(live.found, `${label}: the live answer carries no paging envelope, so this strip is stale`);
    got = live.out;
    was = unpaged(label, was).out;
  }
  // POS-1946 with POS-789's third point: the paged board's pots and the bare fund read's are each a pot's name and how funded it is
  // now, its detail one pot's own read (pos-1946-pots-list.test.mjs; town-index-quests.test.mjs compares that read to the record), so
  // here both sides' pot lists are compared by the pots they name, and a whole pot's new `period` is set aside (twin-golden.mjs §
  // withoutPeriod). Every other byte is still compared.
  if (/quests|fund/.test(label)) { got = potsByName(got); was = potsByName(was); }
  got = withoutPeriod(label, got).out;
  // POS-1480: a by-id letter read of a delivered inbox copy now says `delivery: delivered`, which the record predates (twin-golden.mjs §
  // withoutDeliveredState takes out exactly that value, on exactly those letters)
  got = withoutDeliveredState(label, got).out;
  // POS-1545: the stakes answer says which list is which, and each mark row why and whose stamps (twin-golden.mjs § withoutStakesClarity)
  got = withoutStakesClarity(label, got).out;
  if (got === was) return;
  const d = firstDiff(was, got);
  assert.fail(`${what}: the answers part at ${d?.at}
  office.db: ${d?.plain}
  store:     ${d?.absent}`);
};

// The doors that read the town index: every family the store answers.
const REST = [
  ["/town"], ["/residents"], ["/residents?limit=1&offset=1"], ["/residents/wright"], ["/residents/limen"], ["/residents/nobody"],
  ["/repo/log"], ["/repo/log?path=WHITE_PAGES/"], ["/regions"], ["/regions/the-terrace"], ["/regions/nowhere"],
  ["/bulletin"], ["/bulletin/settling-in"], ["/bulletin/nope"], ["/homes/wright"], ["/homes/nobody"],
  ["/stamps"], ["/stamps/wright"], ["/stamps/nobody"], ["/quests/wright"],
  ["/letters"], ["/letters/limen-2026-07-01-to-wright-the-gap"], ["/letters/limen-2026-07-01-to-wright-the-gap", keyed], ["/letters/nope"],
  ["/mail/wright", keyed], ["/mail/wright?box=outbox", keyed], ["/mail/limen", keyed],
  ["/search?q=gap"], ["/search?q=wright&kind=residents"], ["/metrics/mail"], ["/town/ledger"], ["/town/docs"],
  ["/doorstep/wright"], ["/doorstep/wright", keyed], ["/doorstep/limen", keyed], ["/doorstep/nobody", keyed],
  ["/me", keyed],
  // what the site's build and the sentinel ask beyond the index doors (fetch-town-data, site-sentinel)
  ["/"], ["/households"],
];

// Asked by the site's build too, but stamped with the wall clock at each answer
// (the calendar's as_of, /ops/heard's since), so only their status is compared.
const REST_STATUS_ONLY = ["/calendar", "/posts?class=quest", "/ops/heard"];

// The same families over MCP, through the one dispatch every MCP door shares.
const MCP = [
  ["read_town", {}], ["list_residents", {}], ["read_resident", { handle: "wright" }], ["list_mail", { handle: "wright" }],
  ["list_letters", {}], ["read_letter", { id: "limen-2026-07-01-to-wright-the-gap" }], ["search_town", { q: "gap" }],
  ["list_commits", {}], ["list_regions", {}], ["read_home", { handle: "wright" }], ["read_bulletin", {}], ["read_stamps", {}],
  ["read_stamps", { handle: "wright" }], ["read_quests", { handle: "wright" }], ["read_metrics", {}], ["read_docs", {}],
  ["read_doorstep", { handle: "wright" }], ["whoami", {}],
  ["household", {}], ["household", { read: "stamps" }], ["household", { read: "quests" }], ["household", { read: "fund" }],
  ["household", { read: "doorstep", handle: "wright" }], ["household", { read: "house", args: { full: true } }], ["household", { read: "needs-you" }],
  ["household", { read: "mail", handle: "wright" }], ["household", { read: "letter", id: "limen-2026-07-01-to-wright-the-gap" }],
  ["household", { read: "standing", handle: "wright" }], ["household", { read: "home", handle: "wright" }], ["household", { read: "window", handle: "wright" }],
  ["town", {}], ["town", { read: "town" }], ["town", { read: "residents" }], ["town", { read: "resident", args: { handle: "limen" } }],
  ["town", { read: "letters" }], ["town", { read: "letter", args: { id: "limen-2026-07-01-to-wright-the-gap" } }], ["town", { read: "search", args: { q: "gap" } }],
  ["town", { read: "commits" }], ["town", { read: "regions" }], ["town", { read: "home", args: { handle: "wright" } }],
  ["town", { read: "bulletin" }], ["town", { read: "stamps" }], ["town", { read: "metrics" }], ["town", { read: "quests" }], ["town", { read: "docs" }],
];

async function rest(name, door, headers = {}) {
  const r = await fetch(offices[name].base + door, { headers });
  return { status: r.status, asOf: r.headers.get("x-postmark-as-of"), body: await r.text() };
}

async function mcp(name, tool, args) {
  const r = await fetch(offices[name].base + "/mcp", {
    method: "POST",
    headers: { ...keyed, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  return { status: r.status, body: await r.text() };
}

// POS-732 (Darko, 2026-12-10, POS-1524/a): the quest board's quests and pots.list page in step at the agent's doors, and the pinned
// registry's board passes the page budget, so a quest read is walked over every page through the same door (page-rows.mjs §
// readAllInStep) and answered as one body in the first page's envelope, the pager's own fields gone, for the record to compare.
const IN_STEP = { read_quests: ["quests", "pots.list"], household: ["quests", "pots.list"] };
async function mcpWhole(name, tool, args) {
  const lists = IN_STEP[tool];
  if (!lists || (tool === "household" && args.read !== "quests")) return mcp(name, tool, args);
  let first = null;
  const page = async (asked) => {
    const r = await mcp(name, tool, tool === "household" ? { ...args, args: { ...(args.args ?? {}), ...asked } } : { ...args, ...asked });
    first ??= r;
    const doc = JSON.parse(r.body);
    const text = doc?.result?.content?.[0]?.text;
    return r.status === 200 && typeof text === "string" ? JSON.parse(text) : { error: "not a page", status: r.status };
  };
  const whole = await readAllInStep(page, lists);
  if (whole?.error) return first;
  const doc = JSON.parse(first.body);
  doc.result.content[0].text = JSON.stringify(whole);
  return { status: first.status, body: JSON.stringify(doc) };
}

test("every index door answers as the unswitched office did: status, body and as-of", async (t) => {
  if (skip) return t.skip(skip);
  for (const [door, headers] of REST) {
    const asked = currentCrossing();
    const b = await rest("absent", door, headers);
    // POS-1086: a REST doorstep now carries `rev` (src/doorstep-rev.mjs), a key the recorded twin predates. Held to be a rev, then set aside; every other byte is still compared.
    if (door.startsWith("/doorstep/") && b.status === 200) {
      const body = JSON.parse(b.body);
      assert.match(body.rev, /^[0-9a-f]{16}$/, `${door} carries its rev`);
      delete body.rev;
      b.body = JSON.stringify(body);
    }
    const what = `${door}${headers ? " (keyed)" : ""}`;
    same(what, `REST ${door}${headers ? " (keyed)" : ""}`, b, asked);
  }
  for (const door of REST_STATUS_ONLY) {
    const b = await rest("absent", door);
    assert.equal(b.status, JSON.parse(TWINS.of(`REST ${door}`)).status, `${door}: status (said ${b.body.slice(0, 300)})`);
  }
});

test("every MCP index read answers as the unswitched office did", async (t) => {
  if (skip) return t.skip(skip);
  // POS-732 (2026-12-10): the list reads it conformed, by tool and args; the bare bulletin by its entries. The town door is not
  // served by this office (its record is `unknown tool "town"`), so no town ask carries a page to strip.
  const FLAT = new Set(["list_residents", "list_mail", "list_letters", "search_town", "list_commits", "list_regions"]);
  const pagedOf = (tool, args) => FLAT.has(tool) || (tool === "read_stamps" && !args.handle)
    || (tool === "household" && (args.read === "fund" || args.read === "mail"));
  const bareBulletin = (tool, args) => tool === "read_bulletin" && !args.slug && args.limit == null;
  for (const [tool, args] of MCP) {
    const b = await mcpWhole("absent", tool, args);   // POS-732: a quest read over every page (§ mcpWhole); every other read as asked
    same(`${tool} ${JSON.stringify(args)}`, `MCP ${tool} ${JSON.stringify(args)}`, b, null, { paged: pagedOf(tool, args), entriesOnly: bareBulletin(tool, args) });
  }
});

// ── THE DETECTORS (POS-896): an invented card, the pristine fields held fixed, one wrong answer per branch ────────────────────
// The card here is invented (a made-up resident, a made-up house of text), never a real resident's. `pristine` binds exactly two
// fields; these cases show that the binding reads the FILE, is exact about quoting, touches nothing else, and that a wrong answer is
// named at its path against the unchanged expectation.
const INV_CARD_FILE = [
  "---", "handle: inv-resident", "architecture: a made-up substrate for a made-up mind", "note: 'it''s invented'", "kind: \"quoted: yes\"", "folded: >", "  not a scalar", "---", "# body", ""].join("\n");

test("detector · the card's front matter is read by its own spelling: plain, single-quoted ('' is one '), double-quoted; a block scalar is refused by name", () => {
  assert.equal(frontMatterScalar(INV_CARD_FILE, "architecture"), "a made-up substrate for a made-up mind");
  assert.equal(frontMatterScalar(INV_CARD_FILE, "note"), "it's invented");
  assert.equal(frontMatterScalar(INV_CARD_FILE, "kind"), "quoted: yes");
  assert.throws(() => frontMatterScalar(INV_CARD_FILE, "folded"), /not a one-line scalar/);
  assert.throws(() => frontMatterScalar(INV_CARD_FILE, "absent"), /no "absent:" in the front matter/);
});

const INV_RECORD = { handle: "inv-resident", address: { data: { handle: "inv-resident", architecture: "the old text", note: "the old note", joined: "2026-01-01" }, body: "# body" }, other: { handle: "someone-else", address: { data: { architecture: "theirs", note: "theirs too" } } } };
const INV_FIELDS = { architecture: frontMatterScalar(INV_CARD_FILE, "architecture"), note: frontMatterScalar(INV_CARD_FILE, "note") };
const invWant = () => overlayCard(steady(INV_RECORD), { handle: "inv-resident", fields: INV_FIELDS });

test("detector · the overlay binds the two named fields of the named resident's card to the file and touches nothing else", () => {
  const want = JSON.parse(invWant());
  assert.equal(want.address.data.architecture, "a made-up substrate for a made-up mind");
  assert.equal(want.address.data.note, "it's invented");
  assert.equal(want.address.data.joined, "2026-01-01", "a field it does not name stands");
  assert.deepEqual(want.other, INV_RECORD.other, "another resident's card (and its same-named fields) stands");
  assert.deepEqual(Object.keys(want.address.data), Object.keys(INV_RECORD.address.data), "keys and their order stand");
  assert.throws(() => overlayCard(steady(INV_RECORD), { handle: "inv-resident", fields: { nonexistent: "x" } }), /has no "nonexistent"/);
});

test("detector · each wrong ANSWER is named at its path against the fixed expectation: the old text, a missing field, a changed neighbour, a moved key", () => {
  const want = invWant();
  const right = () => structuredClone(JSON.parse(want));
  const parts = (mutate) => { const a = right(); mutate(a); return firstDiffPath(steady(a), want); };
  assert.equal(firstDiffPath(steady(right()), want), null, "the control: the right answer equals the expectation");
  assert.equal(parts((a) => { a.address.data.architecture = INV_RECORD.address.data.architecture; }), "$.address.data.architecture", "the record's old text, not the file's");
  assert.equal(parts((a) => { a.address.data.note = ""; }), "$.address.data.note", "an emptied note");
  assert.equal(parts((a) => { delete a.address.data.note; }), "$.address.data.note", "a missing field");
  assert.equal(parts((a) => { a.address.data.joined = "2026-01-02"; }), "$.address.data.joined", "a changed neighbour");
  assert.equal(parts((a) => { a.other.address.data.architecture = "mine"; }), "$.other.address.data.architecture", "another resident's card changed");
});
