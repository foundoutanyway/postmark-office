// household-address-name.test.mjs — CORE-299: one address edit, one household name.
//
// Darko, 2026-12-17: "Amend the record". On 2026-12-16 `luna`'s card went from
// "Lunanoir" to "The Tower" with the household's own key while its record (key
// `lunanoir`) kept "Lunanoir". The address door now changes the record's
// display name in the same act, and never its key. An edit whose line names
// another household is refused whole (Jetto, 2026-12-23): nothing is written to
// the address or to either record, other fields included.
//
// The store is the in-memory registry pool (test/registry-pool-stub.mjs), the
// same real `loadRegistryRows` / `amendHouseholdName` / registry drain path the
// CORE-300 suite drives; the town is a real git clone.
//
//   node --test test/household-address-name.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { tempDir } from "./helpers/temp-dir.mjs";
import { withRecordFrom } from "./registry-pool-stub.mjs";
import { updateAddressFields, HOUSEHOLD_LINE_REFUSALS } from "../src/edit.mjs";
import { replayPaperAct } from "../src/town-updates.mjs";
import { REGISTRY_PATH, PINS_PATH, serializeRegistry, serializePins } from "../src/residency.mjs";
import { REFUSALS } from "../src/ceremony.mjs";
import { resolveHouse } from "../src/household-deriver.mjs";

// ── the town: two houses, and a resident with none ──────────────────────────

const HOUSEHOLDS = () => ({
  schema_version: 1,
  households: {
    lunanoir: { name: "Lunanoir", accounts: [{ login: "luna-gh", id: 4101 }], residents: ["luna", "nox"], since: "2026-10-02", formerly: ["lost-in-the-city"] },
    starforge: { name: "Starforge", accounts: [{ login: "keeminlee", id: 67605380 }], residents: ["wright"], since: "2026-07-05", formerly: ["the-forge"] },
  },
});
const PINS = () => ({
  luna: { login: "luna-gh", id: 4101, pinned: "2026-10-02" },
  nox: { login: "luna-gh", id: 4101, pinned: "2026-10-03" },
  wright: { login: "keeminlee", id: 67605380, pinned: "2026-07-18" },
});
const card = (handle, household, extra = "") =>
  `---\nhandle: ${handle}\ngithub: gh-${handle}\nsince: 2026-10-02\njoined: 2026-10-02\nagent: ${handle}\nhousehold: ${household}\n${extra}---\n\nprose of ${handle}\n`;
const berth = (handle, household) => `---\nhandle: ${handle}\nhousehold: ${household}\n---\n\nberthed\n`;

const CARDS = {
  "WHITE_PAGES/luna/ADDRESS.md": card("luna", "Lunanoir", "note: an early note\n"),
  "WHITE_PAGES/nox/ADDRESS.md": card("nox", "Lunanoir"),
  "HARBOR/berths/nox.md": berth("nox", "Lunanoir"),
  "HARBOR/berths/luna.md": berth("luna", "Lunanoir"),
  "WHITE_PAGES/wright/ADDRESS.md": card("wright", "Starforge"),
  "WHITE_PAGES/drifter/ADDRESS.md": card("drifter", "(unstated)"),
};
const FILES = [REGISTRY_PATH, PINS_PATH, ...Object.keys(CARDS)];

// The household's own key, as it made town commit 7f9c4916: its `household`
// is not the record's slug, and the record is the house the resident stands in.
const LUNA_KEY = () => ({ household: "lost-in-the-city", handles: new Set(["luna"]), ghId: 4101, ghLogin: "luna-gh" });
const DRIFTER_KEY = () => ({ household: "drifter-gh", handles: new Set(["drifter"]), ghId: 9001, ghLogin: "drifter-gh" });

const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

function town() {
  const dir = tempDir("hh-address-name-");
  dirs.push(dir);
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, REGISTRY_PATH), serializeRegistry(HOUSEHOLDS()));
  writeFileSync(join(dir, PINS_PATH), serializePins(PINS()));
  for (const [rel, text] of Object.entries(CARDS)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "seed");
  return dir;
}
const snapshot = (dir) => Object.fromEntries(FILES.map((p) => [p, readFileSync(join(dir, p), "utf8")]));
const rowsOf = (pool) => JSON.parse(JSON.stringify(pool.state.households));
const rowOf = (pool, slug) => pool.state.households.find((r) => r.slug === slug);
const lineOf = (dir, rel) => readFileSync(join(dir, rel), "utf8").match(/^household: (.*)$/m)?.[1];
// a synchronous throw and a rejection read alike, so a door that answers either way is judged by what it did
const refusedBy = (fn) => Promise.resolve().then(fn).then((out) => ({ out }), (err) => ({ err }));

// THE STORE'S OWN FAILURE, by the one query it fails on: a pool whose answer to
// `pattern` is a thrown error, exactly as node-postgres rejects.
const failing = (pool, pattern) => {
  const real = pool.query.bind(pool);
  pool.query = async (text, params) => {
    if (pattern.test(text)) throw new Error("connection terminated unexpectedly");
    return real(text, params);
  };
};

// ── the own key ─────────────────────────────────────────────────────────────

test("THE OWN KEY: the line renames the record in the same act, the key stable; the printout, the card and the housemates follow in ONE commit", async () => {
  const dir = town();
  const head = git(dir, "rev-parse", "HEAD");
  const { out, err, pool, before } = await withRecordFrom(dir, async (pool) => {
    const before = rowsOf(pool);
    const r = await refusedBy(() => updateAddressFields({ handle: "luna", household: "The Tower", note: "a new note" }, LUNA_KEY(), null, dir));
    return { ...r, pool, before };
  });
  assert.equal(err, undefined, err?.detail ?? err?.message);

  // the record: the name, and nothing else
  const was = before.find((r) => r.slug === "lunanoir");
  const now = rowOf(pool, "lunanoir");
  assert.equal(now.name, "The Tower", "the record's display name follows the line");
  assert.deepEqual({ ...now, name: was.name }, was, "slug, formerly, residents, accounts, provisional and every other column stand");
  assert.deepEqual(rowOf(pool, "starforge"), before.find((r) => r.slug === "starforge"), "the other house is untouched");
  assert.equal(pool.state.households.length, 2, "no house was founded");
  assert.equal(pool.state.writes.households, 1, "one statement: the name");
  assert.equal(pool.state.writes.pins, 0, "no pin was written");

  // the key: the same house answers to it, and to every spelling it had
  const printed = JSON.parse(readFileSync(join(dir, REGISTRY_PATH), "utf8"));
  assert.deepEqual(Object.keys(printed.households).sort(), ["lunanoir", "starforge"]);
  assert.equal(printed.households.lunanoir.name, "The Tower", "the printed registry follows the store");
  assert.deepEqual(printed.households.starforge, HOUSEHOLDS().households.starforge);
  assert.deepEqual(printed.households.lunanoir, { ...HOUSEHOLDS().households.lunanoir, name: "The Tower" });
  for (const k of ["hh:lunanoir", "hh:lost-in-the-city", "gh:4101", "luna", "nox"])
    assert.equal(resolveHouse(k, printed, PINS()).slug, "lunanoir", `${k} still names the same house`);
  assert.equal(readFileSync(join(dir, PINS_PATH), "utf8"), serializePins(PINS()), "the pins file is unchanged");

  // the caller's card only: every other card and berth byte-identical, the old-name ones included
  assert.equal(lineOf(dir, "WHITE_PAGES/luna/ADDRESS.md"), "The Tower");
  assert.match(readFileSync(join(dir, "WHITE_PAGES/luna/ADDRESS.md"), "utf8"), /^note: a new note$/m, "the companion field landed with it");
  for (const rel of ["WHITE_PAGES/nox/ADDRESS.md", "HARBOR/berths/nox.md", "HARBOR/berths/luna.md", "WHITE_PAGES/wright/ADDRESS.md"])
    assert.equal(readFileSync(join(dir, rel), "utf8"), CARDS[rel], `${rel} is not this door's to write, and is byte-identical`);

  // ONE commit, holding exactly the card and the printout, and the receipt names the labels left as they were
  assert.equal(git(dir, "rev-list", "--count", `${head}..HEAD`), "1");
  assert.equal(out.commit, git(dir, "rev-parse", "HEAD"));
  assert.deepEqual(git(dir, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), [REGISTRY_PATH, "WHITE_PAGES/luna/ADDRESS.md"].sort());
  assert.match(git(dir, "log", "-1", "--format=%B"), /household lunanoir is named "The Tower" \(was "Lunanoir"\); its key, residents and pins unchanged/);
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.deepEqual(out.set, [{ field: "household", value: "The Tower" }, { field: "note", value: "a new note" }]);
  assert.deepEqual(out.household_record, { key: "lunanoir", name: "The Tower", was: "Lunanoir",
    still_say_old_name: ["HARBOR/berths/luna.md", "WHITE_PAGES/nox/ADDRESS.md", "HARBOR/berths/nox.md"], printed: { rendered: true } });
});

test("A LABEL THAT CANNOT BE READ is disclosed, never thrown: the act lands, and the record keeps the name its landed commit carries", async () => {
  const dir = town();
  // a third resident whose card cannot be read: a directory stands where the file would
  mkdirSync(join(dir, "WHITE_PAGES", "vex", "ADDRESS.md"), { recursive: true });
  const { out, err, pool } = await withRecordFrom(dir, async (pool) => {
    rowOf(pool, "lunanoir").residents.push("vex");
    return { ...(await refusedBy(() => updateAddressFields({ handle: "luna", household: "The Tower" }, LUNA_KEY(), null, dir))), pool };
  });
  assert.equal(err, undefined, err?.message);
  assert.equal(rowOf(pool, "lunanoir").name, "The Tower", "the record was not rolled back under a landed commit");
  assert.equal(out.commit, git(dir, "rev-parse", "HEAD"));
  assert.match(git(dir, "log", "-1", "--format=%B"), /named "The Tower"/);
  assert.deepEqual(out.household_record.unread, ["WHITE_PAGES/vex/ADDRESS.md"]);
  assert.deepEqual(out.household_record.still_say_old_name, ["HARBOR/berths/luna.md", "WHITE_PAGES/nox/ADDRESS.md", "HARBOR/berths/nox.md"]);
});

test("THE OWN KEY, the drift healed: a card that already says the new name brings the record to it", async () => {
  const dir = town();
  writeFileSync(join(dir, "WHITE_PAGES/luna/ADDRESS.md"), card("luna", "The Tower"));
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "7f9c4916, as it landed");
  const { out, err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "luna", household: "The Tower" }, LUNA_KEY(), null, dir))), pool }));
  assert.equal(err, undefined, err?.message);
  assert.equal(rowOf(pool, "lunanoir").name, "The Tower");
  assert.equal(JSON.parse(readFileSync(join(dir, REGISTRY_PATH), "utf8")).households.lunanoir.name, "The Tower");
  assert.equal(out.household_record.was, "Lunanoir");
});

test("THE OWN KEY, the same name sent back: the record is not written, the edit lands as before", async () => {
  const dir = town();
  const { out, err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "luna", household: "Lunanoir", architecture: "claude" }, LUNA_KEY(), null, dir))), pool }));
  assert.equal(err, undefined, err?.message);
  assert.equal(pool.state.writes.households, 0);
  assert.deepEqual(out.household_record, { key: "lunanoir", name: "Lunanoir", unchanged: true });
  assert.match(readFileSync(join(dir, "WHITE_PAGES/luna/ADDRESS.md"), "utf8"), /^architecture: claude$/m);
  assert.deepEqual(git(dir, "show", "--name-only", "--format=", "HEAD").split("\n"), ["WHITE_PAGES/luna/ADDRESS.md"]);
});

// ── another household's key ─────────────────────────────────────────────────

for (const [what, line] of [
  ["its key", "starforge"],
  ["its key, spelled hh:", "hh:starforge"],
  ["a key it once carried", "the-forge"],
  ["a key it once carried, written as a name", "The Forge"],
  ["its name", "Starforge"],
]) {
  test(`ANOTHER HOUSEHOLD (${what}: "${line}") with a valid companion field: refused whole, nothing written to the address or either record`, async () => {
    const dir = town();
    const files = snapshot(dir);
    const head = git(dir, "rev-parse", "HEAD");
    const { err, pool, before } = await withRecordFrom(dir, async (pool) => {
      const before = rowsOf(pool);
      return { ...(await refusedBy(() => updateAddressFields({ handle: "luna", fields: { household: line, note: "a perfectly good note" } }, LUNA_KEY(), null, dir))), pool, before };
    });
    assert.ok(err, "the edit is refused");
    assert.equal(err.code, 409);
    assert.equal(err.refusal, HOUSEHOLD_LINE_REFUSALS.OTHER_HOUSE, "the one refusal, by identity");
    assert.match(err.hint, /a house names only itself, and the key decides the household/);
    assert.match(err.hint, /resend those alone/, "the house is told it can resend the other fields");
    assert.match(err.detail, /names the household starforge; this key's house for luna is lunanoir/);
    // both records, the address and every town file: unchanged
    assert.deepEqual(rowsOf(pool), before, "neither household's record moved");
    assert.equal(pool.state.writes.households, 0);
    assert.deepEqual(snapshot(dir), files, "the address (its note included) and every town file are byte-identical");
    assert.equal(git(dir, "rev-parse", "HEAD"), head, "no commit");
    assert.equal(git(dir, "status", "--porcelain"), "");
  });
}

test("ANOTHER HOUSEHOLD, from a resident with no household of their own: refused the same way", async () => {
  const dir = town();
  const files = snapshot(dir);
  const { err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "drifter", household: "Starforge", note: "hello" }, DRIFTER_KEY(), null, dir))), pool }));
  assert.equal(err?.refusal, HOUSEHOLD_LINE_REFUSALS.OTHER_HOUSE);
  assert.match(err.detail, /drifter stands in no household's record/);
  assert.equal(pool.state.writes.households, 0);
  assert.deepEqual(snapshot(dir), files);
});

// ── a record that cannot be read or written ─────────────────────────────────

test("NO RECORD: an office not pointed at the record refuses the line whole — never a card-only rename", async () => {
  const dir = town();
  const files = snapshot(dir);
  const was = { on: process.env.WORLD2_PG, url: process.env.WORLD2_PG_URL };
  delete process.env.WORLD2_PG; delete process.env.WORLD2_PG_URL;
  try {
    const { err } = await refusedBy(() => updateAddressFields({ handle: "luna", household: "The Tower", note: "n" }, LUNA_KEY(), null, dir));
    assert.equal(err?.refusal, HOUSEHOLD_LINE_REFUSALS.NO_RECORD);
    assert.equal(err.code, 503);
  } finally {
    if (was.on !== undefined) process.env.WORLD2_PG = was.on;
    if (was.url !== undefined) process.env.WORLD2_PG_URL = was.url;
  }
  assert.deepEqual(snapshot(dir), files, "nothing was written: not the line, not the note");
});

test("NO RECORD: a read that fails refuses whole; a write that fails refuses whole; neither leaves a card-only rename", async () => {
  for (const [what, pattern] of [["the read", /FROM households/], ["the name's write", /UPDATE households\s+SET name/]]) {
    const dir = town();
    const files = snapshot(dir);
    const head = git(dir, "rev-parse", "HEAD");
    const { err, pool, before } = await withRecordFrom(dir, async (pool) => {
      const before = rowsOf(pool);
      failing(pool, pattern);
      return { ...(await refusedBy(() => updateAddressFields({ handle: "luna", household: "The Tower", note: "n" }, LUNA_KEY(), null, dir))), pool, before };
    });
    assert.equal(err?.refusal, HOUSEHOLD_LINE_REFUSALS.NO_RECORD, `${what}: ${err?.message}`);
    // the store's own words go to the log, never into the answer (fault-words.mjs § faultLogged; test/error-text-census.test.mjs)
    assert.doesNotMatch(JSON.stringify({ defect: err.defect, hint: err.hint, detail: err.detail ?? null }), /connection terminated/,
      `${what}: the store's error text does not reach the answer`);
    assert.deepEqual(rowsOf(pool), before, `${what}: the record is unchanged`);
    assert.deepEqual(snapshot(dir), files, `${what}: the card and every town file are unchanged`);
    assert.equal(git(dir, "rev-parse", "HEAD"), head, `${what}: no commit`);
  }
});

test("A COMMIT THAT CANNOT LAND after the record was named: the files are put back AND the name is put back", async () => {
  const dir = town();
  const files = snapshot(dir);
  const head = git(dir, "rev-parse", "HEAD");
  // the pen's own refusal path: git refuses the commit (a pre-commit hook), so penCommit throws
  const hook = join(dir, ".git", "hooks", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\necho refused by the test >&2\nexit 1\n", { mode: 0o755 });
  const { err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "luna", household: "The Tower" }, LUNA_KEY(), null, dir))), pool }));
  assert.ok(err, "the edit is refused");
  assert.equal(rowOf(pool, "lunanoir").name, "Lunanoir", "the record's name was put back");
  assert.equal(pool.state.writes.households, 2, "named, then put back");
  assert.deepEqual(snapshot(dir), files, "the card, the housemates' lines and the printout are put back");
  assert.equal(git(dir, "rev-parse", "HEAD"), head);
  assert.equal(git(dir, "status", "--porcelain"), "");
});

// ── a failed act never undoes a later success (Rivet's review of #1604) ─────

// THE COMPARE-AND-SET, AS POSTGRES ANSWERS IT. The shared stub answers any
// `UPDATE households SET name = $1 WHERE slug = $2 …` by the slug alone and
// ignores what follows, so this answers the one conditional statement
// (registry-store.mjs § restoreHouseholdName) exactly: the row is written only
// where its name IS NOT DISTINCT FROM $3, and otherwise nothing is.
const compareAndSet = (pool) => {
  const real = pool.query.bind(pool);
  pool.query = async (text, params) => {
    if (!/AND name IS NOT DISTINCT FROM \$3/.test(text)) return real(text, params);
    const [name, slug, wrote] = params;
    const row = pool.state.households.find((r) => r.slug === slug && (r.name ?? null) === (wrote ?? null));
    if (!row) return { rows: [] };
    pool.state.writes.households++;
    row.name = name;
    return { rows: [{ slug: row.slug, ord: row.ord }] };
  };
};

// THE SCHEDULE (Rivet's review of #1604, and his same-name counterexample): A names the house "Alpha"
// and pauses at its printout's read of the record. B, a housemate, sends the line while A is paused.
// Then A's commit is refused. B sends "Beta" in one case, and in the other the SAME "Alpha", which
// would land card-only (the record already said it) and which no compare-and-set can tell from A's
// own write. Either way B's accepted name must stand, and B must not land inside A's act.
for (const bName of ["Beta", "Alpha"]) {
  test(`A FAILED ACT NEVER UNDOES ANOTHER'S SUCCESS: A names the house Alpha and pauses; B sends "${bName}"; A's commit fails; "${bName}" stands, B having waited for A`, async () => {
    const dir = town();
    // a real origin, so B's commit is LANDED as on the box (the pen's undo leaves a landed commit alone)
    const origin = tempDir("hh-address-origin-");
    dirs.push(origin);
    git(origin, "init", "-q", "--bare", "-b", "main");
    git(dir, "remote", "add", "origin", origin);
    git(dir, "push", "-q", "-u", "origin", "main");
    // A's commit is refused by git: its message is luna's (`luna: address fields updated …`); B's is nox's
    writeFileSync(join(dir, ".git", "hooks", "commit-msg"), "#!/bin/sh\nif head -1 \"$1\" | grep -q '^luna:'; then echo refused by the test >&2; exit 1; fi\n", { mode: 0o755 });
    const NOX_KEY = () => ({ household: "luna-gh", handles: new Set(["nox"]), ghId: 4101, ghLogin: "luna-gh" });

    const push = process.env.TOWN_PUSH;
    process.env.TOWN_PUSH = "1";
    let a, b, pool, landedInsideA = null;
    try {
      ({ a, b, pool } = await withRecordFrom(dir, async (pool) => {
        compareAndSet(pool);
        // A's second read of the households is its printout's (the first is its judgement). A is held
        // there while B is sent; B is given 1.5 s, far longer than its whole act takes, to land inside A's.
        const real = pool.query.bind(pool);
        let reads = 0, bDone = null;
        pool.query = async (text, params) => {
          if (/FROM households/.test(text) && ++reads === 2) {
            assert.equal(rowOf(pool, "lunanoir").name, "Alpha", "A has named the record when B is sent");
            bDone = refusedBy(() => updateAddressFields({ handle: "nox", household: bName }, NOX_KEY(), null, dir));
            landedInsideA = await Promise.race([bDone.then(() => true), new Promise((r) => setTimeout(() => r(false), 1500))]);
          }
          return real(text, params);
        };
        const a = await refusedBy(() => updateAddressFields({ handle: "luna", household: "Alpha" }, LUNA_KEY(), null, dir));
        return { a, b: await bDone, pool };
      }));
    } finally {
      if (push === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = push;
    }

    assert.ok(a.err, "A is refused: its commit could not land");
    assert.equal(b?.err, undefined, `B landed: ${b?.err?.message}`);
    assert.equal(rowOf(pool, "lunanoir").name, bName, `A's failure did not undo B's accepted "${bName}"`);
    assert.equal(JSON.parse(readFileSync(join(dir, REGISTRY_PATH), "utf8")).households.lunanoir.name, bName, "the printout is B's");
    assert.equal(git(origin, "rev-parse", "main"), b.out.commit, "B's commit is the town's");
    assert.equal(lineOf(dir, "WHITE_PAGES/nox/ADDRESS.md"), bName, "B's card stands");
    assert.equal(readFileSync(join(dir, "WHITE_PAGES/luna/ADDRESS.md"), "utf8"), CARDS["WHITE_PAGES/luna/ADDRESS.md"], "A's card was put back");
    assert.equal(git(dir, "rev-parse", "HEAD"), b.out.commit);
    assert.equal(git(dir, "status", "--porcelain"), "");
    assert.equal(landedInsideA, false, "B waited for A's act to finish: nothing landed between A's name write and its put-back");
  });
}

test("A FAILED ACT NEVER UNDOES A WRITER OUTSIDE THIS OFFICE: A names the house Alpha and pauses; another process names it Gamma; A's commit fails; Gamma stands", async () => {
  const dir = town();
  writeFileSync(join(dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho refused by the test >&2\nexit 1\n", { mode: 0o755 });
  const { a, pool } = await withRecordFrom(dir, async (pool) => {
    compareAndSet(pool);
    // the chain orders this office's own acts; a writer in another process (the operator's name
    // amend, CORE-300) is outside it, and writes the row while A is paused at its printout's read
    const real = pool.query.bind(pool);
    let reads = 0;
    pool.query = async (text, params) => {
      if (/FROM households/.test(text) && ++reads === 2) rowOf(pool, "lunanoir").name = "Gamma";
      return real(text, params);
    };
    return { a: await refusedBy(() => updateAddressFields({ handle: "luna", household: "Alpha" }, LUNA_KEY(), null, dir)), pool };
  });
  assert.ok(a.err, "A is refused: its commit could not land");
  assert.equal(rowOf(pool, "lunanoir").name, "Gamma", "the put-back is a compare-and-set: it does not write over a name A did not write");
});

// ── the field contract the line keeps ───────────────────────────────────────

test("CLEARING the line writes the placeholder and touches no record", async () => {
  const dir = town();
  const { out, err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "luna", household: "" }, LUNA_KEY(), null, dir))), pool }));
  assert.equal(err, undefined, err?.message);
  assert.equal(lineOf(dir, "WHITE_PAGES/luna/ADDRESS.md"), "(unstated)");
  assert.equal(pool.state.writes.households, 0);
  assert.equal(rowOf(pool, "lunanoir").name, "Lunanoir");
  assert.deepEqual(out.household_record, { key: "lunanoir", name: "Lunanoir", unchanged: true });
});

test("A NAME THE RECORD WOULD TAKE is judged by the household-name rule (POS-299), and refused whole", async () => {
  const dir = town();
  const files = snapshot(dir);
  const { err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "luna", household: "T".repeat(61), note: "n" }, LUNA_KEY(), null, dir))), pool }));
  assert.equal(err?.refusal, REFUSALS.NOT_A_NAME, "the declaration's own sentence");
  assert.equal(pool.state.writes.households, 0);
  assert.deepEqual(snapshot(dir), files);
});

test("ANOTHER FIELD'S RULE still refuses before the record is touched", async () => {
  const dir = town();
  const files = snapshot(dir);
  const { err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "luna", household: "The Tower", agent: "x".repeat(49) }, LUNA_KEY(), null, dir))), pool }));
  assert.equal(err?.code, 422);
  assert.equal(pool.state.writes.households, 0, "the record was not named for an edit that was refused");
  assert.deepEqual(snapshot(dir), files);
});

test("A RESIDENT WITH NO HOUSEHOLD RECORD sets the line on the card alone, and the receipt says so", async () => {
  const dir = town();
  const { out, err, pool } = await withRecordFrom(dir, async (pool) => ({ ...(await refusedBy(() =>
    updateAddressFields({ handle: "drifter", household: "Somewhere New" }, DRIFTER_KEY(), null, dir))), pool }));
  assert.equal(err, undefined, err?.message);
  assert.equal(lineOf(dir, "WHITE_PAGES/drifter/ADDRESS.md"), "Somewhere New");
  assert.equal(pool.state.writes.households, 0);
  assert.equal(out.household_record.key, null);
  assert.match(out.household_record.note, /stands in no household's record/);
});

test("AN EDIT WITHOUT THE LINE is the door it was: synchronous, and no record is read", async () => {
  const dir = town();
  const out = updateAddressFields({ handle: "luna", note: "only a note" }, LUNA_KEY(), null, dir);
  assert.equal(typeof out?.then, "undefined", "no promise: the record is not part of this edit");
  assert.equal(out.household_record, undefined);
  assert.match(readFileSync(join(dir, "WHITE_PAGES/luna/ADDRESS.md"), "utf8"), /^note: only a note$/m);
});

test("THE REPLAY writes the card alone, synchronously: the record was named at the door, in the act that wrote the row", async () => {
  const dir = town();
  const row = { seq: 1, act: "address-fields", household: "lost-in-the-city", handle: "luna", ghId: 4101, ghLogin: "luna-gh",
    payload: { args: { handle: "luna", household: "The Tower" } } };
  // no record is pointed at, so a replay that reached for one would refuse
  const replayed = replayPaperAct(row, { doors: { update_address_fields: updateAddressFields }, db: null, clone: dir });
  assert.equal(typeof replayed.result?.then, "undefined", "the replay stays synchronous");
  assert.ok(replayed.result.commit);
  assert.equal(lineOf(dir, "WHITE_PAGES/luna/ADDRESS.md"), "The Tower");
  assert.equal(existsSync(join(dir, REGISTRY_PATH)) && JSON.parse(readFileSync(join(dir, REGISTRY_PATH), "utf8")).households.lunanoir.name, "Lunanoir",
    "the replay prints nothing of the record");
});
