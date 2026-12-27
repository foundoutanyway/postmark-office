// house-posts-bare.test.mjs — `household { read: "posts" }` with nobody named answers for your own house (postmark#5874).
//
//   node --test test/house-posts-bare.test.mjs
//
// The house glance and its explainer both send a reader to the bare call. In a house of two or more it was refused, "whose posts?",
// though every resident's name gives the same answer. These hold the bare call to the named one, through the real door.
//
// The registry is the in-memory stub; the posts themselves come from nowhere here, so this proves WHOSE house is read and nothing
// about the rows (household-posts.test.mjs does that).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { poolFromClone, RECORD_ON } from "./registry-pool-stub.mjs";
import { __setPoolForTest } from "../src/world2-acts.mjs";
import { householdApex } from "../src/household-apex.mjs";

const clone = tempDir("pm-house-posts-");
mkdirSync(join(clone, "tools"), { recursive: true });
writeFileSync(join(clone, "tools", "households.json"), JSON.stringify({ households: {
  "the-pair": { name: "The Pair", human: "P", accounts: [{ login: "pair", id: 1 }], residents: ["ada", "bo"] },
  "next-door": { name: "Next Door", human: "N", accounts: [{ login: "next", id: 2 }], residents: ["cy"] },
} }));
const kept = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
Object.assign(process.env, RECORD_ON);
__setPoolForTest(poolFromClone(clone));
after(() => {
  __setPoolForTest(null);
  for (const [k, v] of [["WORLD2_PG", kept.on], ["WORLD2_PG_URL", kept.url]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(clone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const PAIR = { household: "the-pair", handles: new Set(["bo", "ada"]) };
const posts = (key, more = {}) => householdApex({ read: "posts", ...more }, key, { clone, asOf: "fixture", odb: null });

test("in a shared house, the bare read is the named read, whoever is named", async () => {
  const bare = await posts(PAIR);
  assert.equal(bare.error, undefined, JSON.stringify(bare).slice(0, 300));
  assert.deepEqual([bare.household, bare.residents], ["hh:the-pair", ["ada", "bo"]]);
  for (const handle of ["ada", "bo"]) assert.deepEqual(await posts(PAIR, { handle }), bare, handle);
});

test("the page travels with the bare call too", async () => {
  const page = await posts(PAIR, { args: { limit: 1 } });
  assert.equal(page.error, undefined, JSON.stringify(page).slice(0, 300));
  assert.deepEqual([page.household, page.put_up.limit, page.taking_part.limit], ["hh:the-pair", 1, 1]);
});

test("naming somebody else still answers for their house", async () => {
  const next = await posts(PAIR, { handle: "cy" });
  assert.deepEqual([next.household, next.residents], ["hh:next-door", ["cy"]]);
});

test("a key that also holds somebody in no house reads the house it does hold", async () => {
  const r = await posts({ household: "the-pair", handles: new Set(["berth-visitor", "bo"]) });
  assert.deepEqual([r.household, r.residents], ["hh:the-pair", ["ada", "bo"]]);
});

test("a key that holds nobody is still asked", async () => {
  const r = await posts({ household: null, handles: new Set() });
  assert.equal(r.error, "bounce");
  assert.match(r.defect, /whose posts\?/);
});

test("a key of residents in no declared house is asked whose posts, not pointed at household:", async () => {
  const r = await posts({ household: null, handles: new Set(["drifter", "wanderer"]) });
  assert.equal(r.error, "bounce");
  assert.equal(r.code, 422);
  assert.match(r.defect, /^whose posts\? this key holds several residents$/);
  assert.doesNotMatch(JSON.stringify(r), /household:/);
});

test("a registry that cannot be read is said, never turned into whose posts", async () => {
  const down = async () => { throw new Error("store down"); };
  __setPoolForTest({ query: down, connect: down });
  try {
    const r = await posts(PAIR);
    assert.equal(r.code, 503);
    assert.match(r.defect, /cannot read the household registry/);
  } finally { __setPoolForTest(poolFromClone(clone)); }
});

// A houseless resident may be named like another house's slug, and the registry's walk then finds that house (household-deriver.mjs
// § THE ORDER DEPENDS ON WHAT THE CALLER IS HOLDING). The key holds nobody in it, so its posts are not the bare answer.
test("a house the key holds nobody in is never the bare answer", async () => {
  const r = await posts({ household: null, handles: new Set(["next-door", "drifter"]) });
  assert.equal(r.code, 422, JSON.stringify(r).slice(0, 300));
  assert.match(r.defect, /^whose posts\? this key holds several residents$/);
  // the walk did find the stranger's house: asked by name, that same house answers
  assert.equal((await posts(PAIR, { handle: "next-door" })).household, "hh:next-door");
});

test("the reads about one person still ask which one", async () => {
  for (const read of ["address", "home", "mail", "window", "doorstep"]) {
    const r = await householdApex({ read }, PAIR, { clone, asOf: "fixture", odb: null });
    assert.equal(r.code, 422, read);
    assert.match(r.defect, /^whose .+\? this key holds several residents$/, read);
  }
});
