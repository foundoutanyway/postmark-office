// post-kinds-declared.test.mjs — every kind of post the Office accepts is written down in the World it is pinned to (CORE-420).
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/post-kinds-declared.test.mjs
//
// WHY (Darko, 29 December 2026, signing Platform's side of Launching LOGOS's Implementing, CORE-409): nothing goes
// live with a new kind of post until our World says what that kind is. So this compares two lists, and fails when
// the first has a kind the second doesn't:
//
//   1. THE KINDS THE OFFICE ACCEPTS: town_post's `class` enum in src/mcp.mjs's TOOLS, the schema the door
//      validates against (not town-post.mjs's reference schemas, nor list_posts, which also reads `invite`).
//   2. THE KINDS THE WORLD DEFINES: the class declarations the Keeping Works carries, read by the law pen's own
//      deriveLaw (world2/tools/law-ingest.mjs), whose discovery is the law's (a class-carrying mark standing in the
//      Keeping Works declares its class; anywhere else it is an instance), at the World commit the Office ships
//      with: src/world-pins/PINS.json's world_commit. Not the World's tip, and not test/clone-pins.json's suite pin
//      (test/helpers/world-pins-env.mjs moves the suite's tool pins there on purpose; the Office's own World is this
//      one). The World's own readers do the reading, from a copy of that commit's tools/ and WORLD/marks/.
//
// LET THROUGH BY NAME, AND NOTHING NEW JOINS THEM: event, until its words are live (POS-2041); bug and report, until
// The ABCs of Posts and Marks (POS-1376) has decided what they are. A kind comes off this list by review, with its
// decision and its pinned definition, not because some checkout holds the word.
//
// NO PINNED WORLD, NO GREEN. The suite's World clone (world-clone/) is where the commit is read from. When it
// does not hold the pinned commit, the comparison fails, naming the commit; it never passes on another World and
// never skips.
//
// New acts are outside this test (Darko leaves those to the line in every review). Nothing the Office serves
// changes here.

import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { tempDir } from "./helpers/temp-dir.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLONE = join(ROOT, "world-clone");
const KEEPING_WORKS = "WORLD/marks/let-there-be-light/the-town-centre/the-keeping-works/";

/** The kinds the Office lets through without a definition: by name, each with the decision it waits for. */
export const NOT_YET_WRITTEN = Object.freeze({
  event: "its words are POS-2041's; it comes off this list when they are live",
  bug: "The ABCs of Posts and Marks (POS-1376) decides what it is",
  report: "The ABCs of Posts and Marks (POS-1376) decides what it is",
});

/** The kinds a post may be, as the door validates them: town_post's class enum. */
export async function acceptedKinds() {
  const { TOOLS } = await import("../src/mcp.mjs");
  const enumOf = TOOLS.find((t) => t.name === "town_post")?.inputSchema?.properties?.class?.enum;
  if (!Array.isArray(enumOf) || !enumOf.length) throw new Error("src/mcp.mjs's TOOLS has no town_post class enum to read");
  return [...enumOf];
}

/**
 * The kinds the Office accepts that its World doesn't define, and that aren't let through by name: one plain sentence
 * each, saying which kind and where its definition belongs. `defined` maps a class name to the mark that declares it.
 */
export function undefinedKinds(accepted, defined, { pin, allowed = NOT_YET_WRITTEN } = {}) {
  const examples = ["quest", "idea", "ballot"].filter((k) => defined.has(k)).map((k) => `${k} at ${defined.get(k)}`);
  return accepted.filter((k) => !defined.has(k) && !Object.hasOwn(allowed, k)).map((k) =>
    `the Office accepts the post kind "${k}" (town_post's class enum, src/mcp.mjs), and the World it is pinned to `
    + `(${pin ?? "src/world-pins/PINS.json"}) does not define it. Write its class mark in the Keeping Works, under `
    + `${KEEPING_WORKS}, as a mark with kind: class named "${k}"${examples.length ? ` (as ${examples.join("; ")})` : ""}, `
    + `and move the Office's World pin to a commit that holds it.`);
}

// ── the World at the Office's pin ──────────────────────────────────────────────────────────────────────────────
const PIN = JSON.parse(readFileSync(join(ROOT, "src", "world-pins", "PINS.json"), "utf8")).world_commit;
let defined = null, unread = null;

before(async () => {
  try {
    execFileSync("git", ["-C", CLONE, "cat-file", "-e", `${PIN}^{commit}`], { stdio: "ignore" });
  } catch {
    unread = `the World clone (world-clone/) does not hold ${PIN}, the commit src/world-pins/PINS.json pins the Office to, `
      + `so the World's definitions cannot be read there; nothing is compared against any other World. The suite needs `
      + `that commit's objects in world-clone/ (CI fetches only test/clone-pins.json's commit today).`;
    return;
  }
  const law = tempDir("post-kinds-world-");
  const tar = execFileSync("git", ["-C", CLONE, "archive", "--format=tar", PIN, "tools", "WORLD/marks"], { maxBuffer: 1 << 29 });
  const x = spawnSync("tar", ["-x", "-C", law], { input: tar });
  if (x.status !== 0) { unread = `the World at ${PIN} could not be unpacked: ${String(x.stderr)}`; return; }
  const { deriveLaw } = await import("../world2/tools/law-ingest.mjs");
  const { rows } = await deriveLaw({ lawRepo: law });
  defined = new Map(rows.filter((r) => r.kind === "class").map((r) => [r.key, r.path]));
});

const world = () => { if (unread) assert.fail(unread); return defined; };

test("the World is read at the Office's own pin, and its Keeping Works defines quest, idea and ballot there", () => {
  assert.match(PIN, /^[0-9a-f]{40}$/);
  const d = world();
  for (const k of ["quest", "idea", "ballot"]) {
    assert.ok(d.has(k), `${k} is defined at ${PIN}`);
    assert.ok(d.get(k).startsWith(KEEPING_WORKS), `${k}'s definition stands in the Keeping Works: ${d.get(k)}`);
  }
  assert.ok(d.size > 100, `${d.size} classes read at ${PIN}`);
});

test("every kind of post the Office accepts is defined in its pinned World, save the three let through by name", async () => {
  const accepted = await acceptedKinds();
  assert.deepEqual(undefinedKinds(accepted, world(), { pin: PIN }), []);
});

test("the names let through are exactly event, bug and report, and each is one the Office still accepts and its World doesn't define", async () => {
  assert.deepEqual(Object.keys(NOT_YET_WRITTEN).sort(), ["bug", "event", "report"], "nothing new joins the list");
  const accepted = await acceptedKinds();
  for (const k of Object.keys(NOT_YET_WRITTEN)) {
    assert.ok(accepted.includes(k), `${k} is still accepted`);
    assert.ok(!world().has(k), `${k} is defined at ${PIN} now: its decision and a reviewed change take it off the list`);
  }
});

test("a kind the World hasn't defined is named, with where its definition belongs", () => {
  const d = new Map([["quest", `${KEEPING_WORKS}postmark-rules/the-asks/quest/mark.md`], ["idea", `${KEEPING_WORKS}postmark-node/mark/idea/mark.md`]]);
  const said = undefinedKinds(["quest", "idea", "event", "raffle"], d, { pin: "f".repeat(40) });
  assert.equal(said.length, 1, "event is let through by name; raffle is not");
  assert.match(said[0], /the post kind "raffle"/);
  assert.match(said[0], new RegExp(`does not define it\\. Write its class mark in the Keeping Works, under ${KEEPING_WORKS.replace(/[/]/g, "\\/")}`));
  assert.match(said[0], /kind: class named "raffle" \(as quest at .*the-asks\/quest\/mark\.md; idea at .*\/idea\/mark\.md\)/);
});
