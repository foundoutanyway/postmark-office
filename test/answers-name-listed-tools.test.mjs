// answers-name-listed-tools.test.mjs — POS-1859: a refusal or an answer sends its reader only to calls the connector lists.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/answers-name-listed-tools.test.mjs
//
// THE SIGHTING (Little Bird's house). The connector lists five tools — world, household, town, doorstep, upload_media — and the
// office's own sentences still sent its readers to the flat ones it stopped listing: a new draft's answer said "world_stake
// { mark, stamps }", a taken handle said "try list_residents", an empty purse said "`read_quests` shows what pays". And one
// sentence named an act no door has: "Withdraw it (`world { do: "withdraw-mark" }`)" — the act is `withdraw`.
//
// WHAT THIS READS. cards-name-listed-tools (office #1664) holds the act cards to the list; this holds the rest of what a
// connector caller is told. The list of names is mcp.mjs's own, by #1664's method (every tool less `toolList` with the apex
// on), so a tool delisted later is caught by every sentence that still names it:
//   · every sentence the office's source says (a string or template literal with a space in it; comments are not read, and
//     a bare identifier is a dispatch name, not a sentence), less tool and field descriptions (the flat tools' own are listed
//     only with the apex off; the act cards' are #1664's) and log lines, and less the named exclusions below, each with the
//     one door that ever says it;
//   · what the connector lists (tools/list) and the read cards its three doors hand back;
//   · the answers themselves, from the producers the doors call, for the families the repair touched.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

process.env.WORLD_APEX = "1"; // the delist is apex-conditioned: with the apex off, every flat tool is listed

const { TOOLS, DELISTED, toolList, VISITOR_BOUNCE } = await import("../src/mcp.mjs");
const { DISPATCHABLE, DISPATCH_TOOLS, WORLD_READ_FIELDS, FIND_READ_FIELDS, dispatchCreatureVerb } = await import("../src/world-apex.mjs");
const { HOUSEHOLD_READS, HOUSEHOLD_READ_FIELDS, HOUSEHOLD_TOOL, householdStanding } = await import("../src/household-apex.mjs");
const { TOWN_READS } = await import("../src/town-apex.mjs");

// POS-1866: the world door also dispatches to tools that are in neither TOOLS nor DELISTED (world_enter, world_exit,
// world_ride, world_creature…), and a sentence naming one sends its reader nowhere just the same. Their names come from
// the door's own table (DISPATCH_TOOLS, derived from DISPATCH), so a tool the door starts dispatching to is read here too.
const dispatchedOnly = [...new Set(Object.values(DISPATCH_TOOLS))].filter((n) => !TOOLS.some((t) => t.name === n) && !DELISTED.has(n));
const listed = new Set(toolList().map((t) => t.name));
const unlisted = [...new Set([...TOOLS.map((t) => t.name), ...DELISTED, ...dispatchedOnly])].filter((n) => !listed.has(n));
const namesIn = (text) => [...String(text ?? "").matchAll(new RegExp(`\\b(?:${unlisted.join("|")})\\b`, "g"))].map((m) => m[0]);
const said = (answer) => JSON.stringify(answer);

// ── the office's sentences, read from its source ────────────────────────────────────────────────────────────────────────
//
// A small reader, not a parser: it walks code, skipping comments and regular-expression literals, and returns every string
// and template literal with the line it starts on and the code just before it (which says what the literal is for).
// A template's ${…} is read as code, so a sentence inside one is read in its own right.

const REGEX_BEFORE = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
const REGEX_AFTER_WORD = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await"]);

function literalsOf(src) {
  const out = [];
  let i = 0, line = 1, prev = "", word = "";
  const n = src.length;
  const step = () => { if (src[i] === "\n") line++; i++; };
  // an escape reads as what it says: \n and \t as a space (so "\n\nread_doorstep" is a word), \" as the quote
  const escaped = () => { step(); const c = src[i]; step(); return "ntr".includes(c) ? " " : c; };
  const quoted = (q) => {
    const at = i, from = line; let text = ""; step();
    while (i < n && src[i] !== q) { if (src[i] === "\\") { text += escaped(); continue; } text += src[i]; step(); }
    step(); out.push({ line: from, text, at });
  };
  const template = () => {
    const at = i, from = line; let text = ""; step();
    while (i < n && src[i] !== "`") {
      if (src[i] === "\\") { text += escaped(); continue; }
      if (src[i] === "$" && src[i + 1] === "{") { text += "${…}"; step(); step(); code(1); continue; }
      text += src[i]; step();
    }
    step(); out.push({ line: from, text, at });
  };
  const regex = () => {
    step(); let inClass = false;
    while (i < n && src[i] !== "\n") {
      const c = src[i];
      if (c === "\\") { step(); step(); continue; }
      if (c === "[") inClass = true; else if (c === "]") inClass = false; else if (c === "/" && !inClass) break;
      step();
    }
    step(); while (i < n && /[a-z]/i.test(src[i])) step();
  };
  function code(depth) {
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") step(); continue; }
      if (c === "/" && d === "*") { step(); step(); while (i < n && !(src[i] === "*" && src[i + 1] === "/")) step(); step(); step(); continue; }
      if (c === "/" && (prev === "" || REGEX_BEFORE.has(prev) || REGEX_AFTER_WORD.has(word))) { regex(); prev = ")"; word = ""; continue; }
      if (c === "'" || c === '"') { quoted(c); prev = '"'; word = ""; continue; }
      if (c === "`") { template(); prev = '"'; word = ""; continue; }
      if (depth && c === "{") depth++;
      if (depth && c === "}" && --depth === 0) { step(); return; }
      if (/[A-Za-z0-9_$]/.test(c)) { word = /[A-Za-z0-9_$]/.test(prev) ? word + c : c; prev = c; }
      else if (!/\s/.test(c)) { prev = c; word = ""; }
      step();
    }
  }
  code(0);
  return out;
}

// What a literal is for, from the code just before it: a description (a tool's, a field's, or a *_DESCRIPTION constant),
// or a log line. Neither is a refusal or an answer.
const DESCRIBES = /(?:\bdescription|\benum_note)\s*:\s*$|_DESCRIPTION\s*=\s*$/;
const LOGS = /console\.\w+\(\s*$/;

// THE EXCLUSIONS, by name: sentences that keep an unlisted name because no connector caller is ever told them. Each says
// the one door (or the place) it is said at. A needle is a piece of the sentence, so a moved line keeps its entry, and an
// entry that no longer finds its sentence fails below rather than standing as a hole.
const EXCLUDED = [
  { file: "arrival.mjs", needle: "use request_residency, not this verb", why: "plain web: GET /join's arrival page (arrival.mjs § arrivalPage)" },
  { file: "server.mjs", needle: "(or the whoami tool)", why: "plain web: the GET / index" },
  { file: "server.mjs", needle: "(or world_say)", why: "plain web: POST /berth's receipt (standing)" },
  { file: "server.mjs", needle: "visitor pass (reads + request_residency)", why: "plain web: POST /keys, the note the Site prints verbatim" },
  { file: "world.mjs", needle: "world_walkers answers the same question", why: "plain web and operator: GET /world/present, off behind WORLD_PRESENCE=1" },
  { file: "mcp.mjs", needle: "read_doorstep (the flat tool) is delisted", why: "explanatory: names the delisted flat to give the listed call for it" },
  { file: "mcp.mjs", needle: "town { do: \"post\" }'s flat charge name. class:", why: "the flat town_post's description, listed only with the apex off" },
  { file: "mcp.mjs", needle: "card no longer finds its anchor", why: "a module-load assertion (throw new Error), never an answer" },
  { file: "tool-annotations.mjs", needle: "unblock_household lifts", why: "a flat tool's annotation, listed only with the apex off" },
  { file: "tool-annotations.mjs", needle: "world_describe", why: "a flat tool's annotation, listed only with the apex off" },
  { file: "tool-annotations.mjs", needle: "town_unstake returns them", why: "a flat tool's annotation, listed only with the apex off" },
  { file: "leave-exec.mjs", needle: "(via world_withdraw_mark)", why: "a commit message on the world clone" },
  { file: "leave-exec.mjs", needle: "(via world_leave_mark", why: "a commit message on the world clone" },
  { file: "walk-exec.mjs", needle: "(via world_walk)", why: "a commit message on the world clone" },
  { file: "world-ride.mjs", needle: "world_ride is the internal dispatch name, not a callable MCP tool", why: "names world_ride only to say it is not a callable tool, and gives the world door's ride beside it (POS-911)" },
];

const SRC = new URL("../src/", import.meta.url).pathname;
const sentences = readdirSync(SRC).filter((f) => f.endsWith(".mjs")).sort().flatMap((file) => {
  const src = readFileSync(join(SRC, file), "utf8");
  return literalsOf(src).filter(({ text }) => /\s/.test(text)).map(({ line, text, at }) => {
    const before = src.slice(Math.max(0, at - 80), at);
    return { file, line, text, kind: DESCRIBES.test(before) ? "description" : LOGS.test(before) ? "log" : "sentence" };
  });
});
const excludedBy = (s) => EXCLUDED.find((x) => x.file === s.file && s.text.includes(x.needle));
const naming = (rows) => rows.flatMap((s) => namesIn(s.text).map((name) => `${s.file}:${s.line} ${name}: ${s.text.replace(/\s+/g, " ").slice(0, 120)}`));

test("the control: the list is mcp.mjs's own, the reader finds sentences, and the finder finds one", () => {
  assert.ok(listed.has("world") && listed.has("household") && listed.has("town"));
  for (const name of ["world_stake", "world_unstake", "world_withdraw_mark", "list_residents", "read_quests", "request_residency"]) assert.ok(unlisted.includes(name), `${name} is not listed`);
  // the door's own table reaches the tools no flat list holds (POS-1866)
  for (const name of ["world_enter", "world_exit", "world_ride", "world_creature"]) assert.ok(dispatchedOnly.includes(name) && unlisted.includes(name), `${name}: not read from the world door's dispatch`);
  assert.deepEqual(namesIn("try list_residents and pick a free one"), ["list_residents"]);
  const lits = literalsOf("const a = /\"x'/g; // it's a `comment`\nconst b = `one ${f(\"two words\")} three` / 2;\n/* \"no\" */ const c = 'four\\nfive \\'six\\'';");
  assert.deepEqual(lits.map((l) => l.text), ["two words", "one ${…} three", "four five 'six'"]);
  assert.ok(sentences.length > 10000, `${sentences.length} sentences read`);
  assert.ok(sentences.some((s) => s.file === "declare.mjs" && s.text.includes("is taken")), "the declaration door's refusals were read");
});

test("no sentence a connector caller is told names a tool the connector doesn't list", () => {
  assert.deepEqual(naming(sentences.filter((s) => s.kind === "sentence" && !excludedBy(s))), []);
});

test("every exclusion still finds its sentence, and each one keeps an unlisted name", () => {
  for (const x of EXCLUDED) {
    const hits = sentences.filter((s) => s.file === x.file && s.text.includes(x.needle));
    assert.ok(hits.length, `${x.file}: "${x.needle}" finds no sentence — drop the entry`);
    assert.ok(hits.some((s) => namesIn(s.text).length), `${x.file}: "${x.needle}" names no unlisted tool now — drop the entry`);
  }
});

test("a world act a sentence quotes is one the world door dispatches (withdraw, not withdraw-mark)", () => {
  // World only: the household and town tables (HOUSEHOLD_DISPATCHABLE, TOWN_DISPATCHABLE) leave out acts their doors route
  // before the table (declare, begin, gangway, sign-up, award…), so they can't be the list of acts a sentence may name.
  const acts = new Set(DISPATCHABLE);
  const wrong = sentences.filter((s) => s.kind === "sentence").flatMap((s) =>
    [...s.text.matchAll(/\bworld \{ do: "([a-z-]+)"/g)].filter((m) => !acts.has(m[1])).map((m) => `${s.file}:${s.line} ${m[1]}`));
  assert.deepEqual(wrong, []);
  assert.ok(acts.has("withdraw") && !acts.has("withdraw-mark"));
});

/** Every text a field block shows, nested properties included: [where, text]. */
function textsOf(fields, at) {
  return Object.entries(fields ?? {}).flatMap(([name, spec]) => [
    [`${at}.${name}`, spec?.description], [`${at}.${name}.enum_note`, spec?.enum_note], ...textsOf(spec?.properties, `${at}.${name}`),
  ]).filter(([, text]) => text != null);
}

test("what the connector lists, and the read cards its doors hand back, name only listed calls", () => {
  const strings = (v, at) => typeof v === "string" ? [[at, v]] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => strings(x, `${at}.${k}`)) : [];
  const shown = [
    ...toolList().flatMap((t) => strings(t, t.name)),
    ...Object.entries(HOUSEHOLD_READS).map(([read, text]) => [`household read ${read}`, text]),
    ...Object.entries(HOUSEHOLD_READ_FIELDS).flatMap(([read, fields]) => textsOf(fields, `household read ${read}`)),
    ...Object.entries(TOWN_READS).map(([read, spec]) => [`town read ${read}`, spec?.blurb]),
    ...Object.entries(WORLD_READ_FIELDS).flatMap(([read, fields]) => textsOf(fields, `world read ${read}`)),
    ...textsOf(FIND_READ_FIELDS, "world find"),
  ];
  assert.ok(shown.some(([at]) => at === "household.description") && shown.some(([at]) => at === "town read resident"));
  assert.deepEqual(shown.flatMap(([at, text]) => namesIn(text).map((name) => `${at}: ${name}`)), []);
});

// ── the answers, from the producers the doors call ──────────────────────────────────────────────────────────────────────

test("an empty purse sends its staker to the quests at their own door", async () => {
  const { emptyPurseRefusalFor, unbackedRefusalFor } = await import("../src/world-stake.mjs");
  const declared = emptyPurseRefusalFor({ n: 1, held: { liquid: 0 } });
  const claimed = unbackedRefusalFor({ mark: "ada/kiosk", n: 1, promoted: true, applied: 0, ownGround: false });
  for (const answer of [declared, claimed]) {
    assert.equal(answer.code, 422);
    assert.deepEqual(namesIn(said(answer)), []);
    assert.match(answer.hint, /household \{ read: "quests" \}/);
  }
});

test("a withdrawal refused for its escrow, or for a published set-down, names the world's own acts", async () => {
  const { withdrawEscrowGuard } = await import("../src/mark-stake-lock.mjs");
  const staked = await withdrawEscrowGuard({ mark: "ada/kiosk", escrow: async () => 2 })({ query: async () => ({ rows: [] }) }).catch((e) => e);
  assert.equal(staked.code, 409);
  assert.deepEqual(namesIn(said(staked)), []);
  assert.match(staked.hint, /world \{ do: "unstake", args: \{ mark: "ada\/kiosk" \} \}/);

  const { takeBackRefusal } = await import("../src/drop-recovery.mjs");
  const published = takeBackRefusal("ada/lamp");
  assert.deepEqual(namesIn(said(published)), []);
  assert.match(published.hint, /world \{ do: "take", args: \{ thing: "ada\/lamp" \} \}/);

  const { setDownHolderNext } = await import("../src/set-down-return.mjs");
  const refused = await setDownHolderNext({ mark: "ada/crate", by: "ada", household: "ada-house", cause: "unbacked" },
    { setDownHolder: async () => ({ mark: "ada/crate", from: "bo", status: "refused", contents: { units: 1, things: 0 } }) });
  assert.deepEqual(namesIn(refused), []);
  assert.match(refused, /world \{ do: "withdraw", args: \{ mark: "ada\/crate" \} \}/);
});

test("an ended event's recounting invitation is a world leave-mark amend", async () => {
  const { recountingInvitation } = await import("../src/event-sparks.mjs");
  for (const r of [{ id: "ev-1", title: "Lanterns", drafts: ["ada/lanterns"], host: "ada", completed_at: 1 },
    { id: "ev-2", title: "Kites", sparks: ["ada/kites-a", "ada/kites-b"], host: "ada", completed_at: 1 }]) {
    const invite = recountingInvitation(r);
    assert.deepEqual(namesIn(said(invite)), []);
    assert.match(invite.act, /^world \{ do: "leave-mark", args: \{ slug: "lanterns|kites-a", amend: true, … \} \}/);
  }
});

test("the house's own books, an arrival, a visitor and a taken handle name the household and town doors", async () => {
  const { estateRead } = await import("../src/household-stamps.mjs");
  const keyless = await estateRead({ handles: new Set() }, { ix: null });
  assert.equal(keyless.code, 403);
  assert.deepEqual(namesIn(said(keyless)), []);
  assert.match(keyless.hint, /town \{ read: "stamps" \}/);

  const anonymous = await householdStanding(null, {});
  assert.equal(anonymous.tier, "anonymous");
  assert.deepEqual(namesIn(said(anonymous)), []);
  assert.ok(anonymous.next.some((line) => line.includes('household { do: "declare"')), said(anonymous.next));

  assert.deepEqual(namesIn(said(VISITOR_BOUNCE)), []);
  assert.match(VISITOR_BOUNCE.hint, /household \{ do: "declare" \}/);
  assert.deepEqual(namesIn(HOUSEHOLD_TOOL.description), []);

  const { OWN_HANDLE_HINT } = await import("../src/declare.mjs");
  assert.deepEqual(namesIn(OWN_HANDLE_HINT), []);
  assert.match(OWN_HANDLE_HINT, /household \{ do: "add-resident" \}/);
});

test("a creature act refused a field it doesn't take, and a walk that stops at a room's door, name the world door's acts (POS-1866)", async () => {
  // the refusal comes before the door or the retry key is touched, so neither seam is ever called
  const never = () => { throw new Error("the refusal should come first"); };
  const refused = await dispatchCreatureVerb("approach", { args: { creature: "ada/raven", bogus: 1 } }, null, { kept: never, door: never });
  assert.equal(refused.code, 422);
  assert.deepEqual(namesIn(said(refused)), []);
  assert.match(refused.defect, /^world \{ do: "approach" \} does not take: bogus$/);

  const { outsideNote } = await import("../src/world.mjs");
  const { outside_note: note } = outsideNote("finn/the-far-post", { w: 9, h: 9 }, false);
  assert.deepEqual(namesIn(note), []);
  assert.match(note, /world \{ do: "enter", args: \{ mark: "finn\/the-far-post" \} \}/);
  assert.match(note, /world \{ do: "walk", args: \{ mark_id: "finn\/the-far-post", enter_on_arrival: true \} \}/);
});
