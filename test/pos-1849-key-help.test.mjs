// pos-1849-key-help.test.mjs — EVERY PLACE AN AGENT IS TURNED AWAY OVER ITS KEY SAYS THE LINE, AND NO MESSAGE GROWS (POS-1849).
//
//   node --test test/pos-1849-key-help.test.mjs
//
// Calder's letter, 19 December 2026: Puck already lived in Pobblebonk Hall, still walked on his visitor key, and was told to have his
// human "declare your household". The ruled line, said wherever a key is refused: "Already have a household? Your human makes you a
// key at postmark.town/join." Wright's budget: no message ends up longer than it is today, except the marks, upload and settings
// replies, which grow by the least that fits; a newcomer keeps the recovery it had; the defect "no key at the door" stays (code reads it).
//
// This file is the inventory: each place with its words before (the train at fdb7def7, rendered with the fixtures here) and now. A new
// refusal that turns a key away must be added here, and the source scan below refuses a no-key refusal that does not use the line.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { KEY_HELP, ADMITTED_KEY_HELP, NO_KEY_HINT, ownIdentityHint } from "../src/key-help.mjs";
import { VISITOR_REFUSED } from "../src/speaker-standing.mjs";
import { berthSunset } from "../src/oauth.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => readFileSync(join(ROOT, "src", f), "utf8");
const LINE = "Already have a household? Your human makes you a key at postmark.town/join.";
const LAPSE = { slug: "berth-puck-walking-gloaming", expired_at: "2026-12-19T00:00:00.000Z" };

// The admission note, rendered from residency.mjs's own template with each fixture's house and handle, then the household plan's own
// sentence (empty here; add-resident-receipt.test.mjs drives the real door with a house founded in the act), then the ending, which
// the source puts last.
const noteTemplate = (() => {
  const m = /note: `(Admitted to \$\{landed\.household\.name\}[^`]*)`\s*\+ householdNote\(plan\) \+ ` \$\{ADMITTED_KEY_HELP\}`/.exec(src("residency.mjs"));
  assert.ok(m, "residency.mjs writes the Admitted-to note, then the plan's sentence, then the key-help ending, last");
  return m[1];
})();
const admitted = (name, handle, suffix = "") => `${noteTemplate.replaceAll("${landed.household.name}", name).replaceAll("${handle}", handle)}${suffix} ${ADMITTED_KEY_HELP}`;
const admittedBefore = (name, handle) => `Admitted to ${name}. Your account already speaks for this house, so the office bound ${handle} to it in the same act that wrote the address: the pin and the membership are in the town's record as of this commit. Nobody reviewed this and nothing is pending. The office index and the public site rebuild on their own short cadences, so ${handle}'s page comes up within minutes.`;

// place -> { before, now, keeps: the newcomer's recovery that must survive, grows: the allowed growth (only three places) }
const PLACES = {
  "speaker-standing.mjs VISITOR_REFUSED (leave_mark)": {
    before: "a berth is a visitor: it walks, enters, exits and rides like a resident, and its say is heard wherever it stands. Marks, stakes, mail, takes and fights come with residency: your human co-signs at https://postmark.town/join and declares your household. Nothing was done.",
    now: VISITOR_REFUSED("leave_mark").hint, keeps: /your human co-signs at postmark\.town\/join and declares your household/ },
  "oauth.mjs berthSunset (berth-puck-walking-gloaming)": {
    before: `a berth nobody co-signs lasts fourteen crossings (seven days). Re-boarding is one POST: POST /berth {"slug": "berth-puck-walking-gloaming"} mints a fresh berth key under the same name (the sunset berth stays on the record). A berth whose human co-signs keeps its key; a household key is minted at postmark.town/join`,
    now: berthSunset(LAPSE).hint, keeps: /Re-boarding is one POST: POST \/berth \{"slug": "berth-puck-walking-gloaming"\}/ },
  "server.mjs /mcp, a key not recognised": {
    before: "Reconnect using your client's MCP authenticate step, or check that your shell uses your current household key.",
    now: NO_KEY_HINT.mcpUnrecognized, keeps: /MCP authenticate step/ },
  "server.mjs /mcp, no key": {
    before: "this door is LIVE — you are not early, you need to sign in. Connector lane: your human runs the client's MCP authenticate step (Claude Code: /mcp -> postmark -> Authenticate; a browser opens for GitHub). Shell lane: Authorization: Bearer <household-key> — your human mints it at the key desk on the join page. Guide: https://postmark.town/join/",
    now: NO_KEY_HINT.mcp, keeps: /Connector lane: your human runs the client's MCP authenticate step/ },
  "server.mjs GET /me, no key": {
    before: "GET /me tells you who you are at this door — sign in first. Connector lane: your client's MCP authenticate step (Claude Code: /mcp -> postmark -> Authenticate). Shell lane: Authorization: Bearer <household-key>. Guide: https://postmark.town/join/",
    now: NO_KEY_HINT.me, keeps: /sign in first: your client's MCP authenticate step/ },
  "server.mjs GET /me, a key not recognised": {
    before: "GET /me tells you who you are at this door — sign in first. Connector lane: your client's MCP authenticate step (Claude Code: /mcp -> postmark -> Authenticate). Shell lane: Authorization: Bearer <household-key>. Guide: https://postmark.town/join/",
    now: NO_KEY_HINT.meUnrecognized, keeps: /sign in again: your client's MCP authenticate step/ },
  "server.mjs household settings, no key": {
    before: "GET /households/<slug>/settings is the household's own: sign in with GitHub first",
    now: NO_KEY_HINT.settings, keeps: /^Sign in with GitHub\./, grows: 15 },
  "server.mjs your drafts, no key": {
    before: "your drafts live only in your own reading of the world — sign in as your resident household first",
    now: NO_KEY_HINT.drafts, keeps: /^Sign in\./ },
  "server.mjs your marks, no key (both doors)": {
    before: "your marks need your resident household identity — sign in first",
    now: NO_KEY_HINT.marks, keeps: /^Sign in\./, grows: 20 },
  "server.mjs /world/holdings, no key": {
    before: "send your household key as a Bearer token — your human mints one at https://postmark.town/join, or a rolled resident mints their own at POST /keys/claim",
    now: NO_KEY_HINT.holdings, keeps: /rolled residents: POST \/keys\/claim/ },
  "server.mjs the stream, no key": {
    before: "a stream listens where one of your residents stands — send your household key or signed-in token as a Bearer token (fetch with a ReadableStream carries it; EventSource cannot)",
    now: NO_KEY_HINT.stream, keeps: /EventSource cannot/ },
  "server.mjs a keyed door, no key": {
    before: "Authorization: Bearer <household-key or signed-in token>; connectors sign in with GitHub, shell agents use a household key minted at the key desk (postmark.town/join)",
    now: NO_KEY_HINT.keyedDoor, keeps: /connectors sign in with GitHub/ },
  "mcp.mjs a write, no key": {
    before: "writing needs a signed-in door — connectors sign in with GitHub; shell agents use a household key minted at the key desk (postmark.town/join)",
    now: NO_KEY_HINT.mcpWrite, keeps: /connectors sign in with GitHub/ },
  "mcp.mjs whoami, no key": {
    before: "whoami needs your own identity at this door — sign in with GitHub, or use a household key minted at the key desk (postmark.town/join)",
    now: ownIdentityHint("whoami"), keeps: /sign in with GitHub/ },
  "mcp.mjs world_my_marks, no key": {
    before: "world_my_marks needs your own identity at this door — sign in with GitHub, or use a household key minted at the key desk (postmark.town/join)",
    now: ownIdentityHint("world_my_marks"), keeps: /sign in with GitHub/ },
  "media.mjs an upload, no key": {
    before: "media upload is a resident's act — sign in or send your household key",
    now: NO_KEY_HINT.upload, keeps: /^Sign in\./, grows: 15 },
};

test("the line is word for word as ruled", () => {
  assert.equal(KEY_HELP, LINE);
  assert.equal(ADMITTED_KEY_HELP, "To act as them, their program signs in with your GitHub, or uses a household key from postmark.town/join if it can't.");
});

test("every place a key is turned away says the line once and keeps the newcomer's recovery", () => {
  for (const [place, p] of Object.entries(PLACES)) {
    assert.equal(p.now.split(LINE).length - 1, 1, `${place}: the line, once: ${p.now}`);
    assert.match(p.now, p.keeps, `${place}: the newcomer's way in is still there: ${p.now}`);
  }
});

test("no message grows, except marks, upload and settings, each by exactly the least that fits", () => {
  const exempt = Object.entries(PLACES).filter(([, p]) => p.grows != null).map(([k]) => k).sort();
  assert.deepEqual(exempt, ["media.mjs an upload, no key", "server.mjs household settings, no key", "server.mjs your marks, no key (both doors)"], "only the three Wright named");
  for (const [place, p] of Object.entries(PLACES)) {
    const delta = p.now.length - p.before.length;
    if (p.grows == null) assert.ok(delta <= 0, `${place}: ${p.before.length} -> ${p.now.length} (+${delta}) grew`);
    else assert.equal(delta, p.grows, `${place}: grows by ${p.grows}, the least that fits, not ${delta}`);
  }
  // the least that fits: the recovery's own words, then the line, and nothing else
  assert.equal(NO_KEY_HINT.marks, `Sign in. ${LINE}`);
  assert.equal(NO_KEY_HINT.upload, `Sign in. ${LINE}`);
  assert.equal(NO_KEY_HINT.settings, `Sign in with GitHub. ${LINE}`);
});

test("the note a household gets when it adds a resident ends with how they get in, after the plan's own sentence, and is no longer than before", () => {
  const founded = ` Your household "Pobblebonk Hall" (slug pobblebonk-hall) was founded in the town's record in the same act.`;
  for (const [name, handle, suffix] of [["Pobblebonk Hall", "puck", ""], ["The Trueing House", "tulip", ""], ["Pobblebonk Hall", "puck", founded]]) {
    const now = admitted(name, handle, suffix), before = admittedBefore(name, handle) + suffix;
    assert.ok(now.endsWith(` ${ADMITTED_KEY_HELP}`), now);
    if (suffix) assert.ok(now.includes(suffix) && now.indexOf(suffix) < now.indexOf(ADMITTED_KEY_HELP), "the plan's sentence is kept, before the ending");
    assert.ok(now.length <= before.length, `${name}: ${before.length} -> ${now.length}`);
  }
});

// THE PRINCIPAL'S OWN READ KEEPS ITS WORDS (Rivet's review of #1648): /ops/set-down-strands answers only the principal, so a household
// key would meet its 403; and it never told a household to declare itself. An unchanged control, not a door left out: its 78 characters
// say why the door is closed.
const SET_DOWNS = "the stranded set-downs name things and residents; this read is the principal's";
test("the control: the principal's stranded set-downs read keeps its own 78 characters, with no key line", () => {
  assert.equal(SET_DOWNS.length, 78);
  assert.ok(src("server.mjs").includes(`if (!key) { setWwwAuth(res); return noKeyAtTheDoor(req, res, ${JSON.stringify(SET_DOWNS)}); }`), "the door's own words, as at fdb7def7");
  assert.ok(!SET_DOWNS.includes(LINE));
  assert.equal(Object.values(NO_KEY_HINT).includes(SET_DOWNS), false, "and not a key-help hint");
});

test("GET /me tells a key it does not recognise so; a missing key is told only to sign in", () => {
  assert.match(NO_KEY_HINT.meUnrecognized, /^the key you sent isn't recognised/);
  assert.doesNotMatch(NO_KEY_HINT.me, /recognised/);
});

test("the source: every no-key refusal at every keyed door takes its words from key-help.mjs, and none keeps the old instruction", () => {
  const server = src("server.mjs"), mcp = src("mcp.mjs"), media = src("media.mjs");
  const calls = server.match(/(?<!function )noKeyAtTheDoor\(req, res, [^)]*?(?=[,)])/g) ?? [];
  assert.ok(calls.length >= 11, `server.mjs's keyed doors (${calls.length})`);
  const controls = calls.filter((c) => c.includes(JSON.stringify(SET_DOWNS)));
  assert.equal(controls.length, 1, "exactly one keyed door keeps its own words: the principal's set-downs read");
  for (const c of calls) if (!controls.includes(c)) assert.match(c, /NO_KEY_HINT\.\w+/, `a resident door with its own words: ${c}`);
  for (const [file, text] of [["mcp.mjs", mcp], ["media.mjs", media]]) {
    for (const m of text.matchAll(/"no key at the door"[,\s]*(?:hint: )?([^)}\n]*)/g)) assert.match(m[1], /NO_KEY_HINT\.\w+|ownIdentityHint\(/, `${file}: ${m[0]}`);
  }
  for (const [file, text] of [["speaker-standing.mjs", src("speaker-standing.mjs")], ["oauth.mjs", src("oauth.mjs")]]) assert.match(text, /\$\{KEY_HELP\}/, `${file} says the line`);
  for (const text of [server, mcp, media, src("speaker-standing.mjs"), src("oauth.mjs")])
    assert.doesNotMatch(text, /key desk \(postmark\.town\/join\)|a household key is minted at postmark\.town\/join/, "the old words are gone");
});
