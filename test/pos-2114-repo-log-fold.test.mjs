// pos-2114-repo-log-fold.test.mjs — POS-2114: the town log's filters (`path`, `author`) fold ASCII case with `lower(x COLLATE "C")`, as search does since
// POS-1072, and every answer is the one `translate(x, 'A-Z', 'a-z')` gave.
//
// WHY. The World page's Lately list asks the log for one file's commits (POS-2109), and that read took seconds on the live Office: `translate` ran on every
// row of the log, for the page and again for its total. On the town's own log (164,904 rows, Postgres 16, median of five whole reads): the stamp ledger 871 ms
// before and 65 after, `WHITE_PAGES/` 963 and 137. An index on the old fold made the first quick and the second slower (2,614 ms), so there is none.
//
// § 1 THE FOLD: the two agree on every character Postgres can hold, one by one. Both fold a text character by character, so they agree on every text.
//     (POS-1072 says this was checked by hand; its test tries a list of words.)
// § 2 THE ANSWER: whole answers of `repoLog`, page and total and files, against the old predicate put back into the very statements it sends (the oracle).
// § 3 THE CAUSE: no statement of the log folds with `translate`.
//
// FLIPS, in town-index-store.mjs § likeAscii: drop COLLATE "C" → § 2 and § 3; ilike → § 2 and § 3; ESCAPE '' for `path` → § 2; no ESCAPE at all → § 2 (the author said outright) and § 3; translate again → § 2 (the oracle finds nothing to put back) and § 3. In § repoLog: the author's own escape rule → § 2.
// The oracle takes the escape rule along from the new statement, so it can't see that change; the filters said outright at the end of § 2 hold it.
//
//   node --test test/pos-2114-repo-log-fold.test.mjs

import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { fixtureTown, put } from "./fixture.mjs";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedTownIndex } from "./helpers/index-to-store.mjs";
import { repoLog } from "../src/town-index-store.mjs";

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", LOWER = "abcdefghijklmnopqrstuvwxyz";
const old = (x) => `translate(${x}, '${UPPER}', '${LOWER}')`;

// Names a locale's fold would fold and ours must not (É/é, İ, the Kelvin sign, ẞ/ß, Σ/σ/ς), other scripts, and what LIKE treats specially.
const NAMES = ["Éclair", "éclair", "İstanbul", "istanbul", "\u212Aelvin", "kelvin", "STRASSE", "Straße", "STRA\u1E9EE", "ΣΊΣΥΦΟΣ", "σίσυφος", "ς", "ÀÉÎÕÜ", "àéîõü", "東京", "Привет", "привет", "🌙 Moon",
  "100% sure", "100x sure", "under_score", "underXscore", "back\\slash", "back/slash", "MiXeD CaSe", "[a-z]", "@AZ`az{"];
const FOLDERS = ["WHITE_PAGES", "white_pages", "docs"];

let s = null, skip = false, api = null;
before(async () => {
  s = await startStore({ db: "pos2114_repo_log" });
  if (s.skip) { skip = s.skip; return; }
  const db = fixtureTown();
  let i = 0;
  // each name in each folder, under an author of that name; every third commit has two more files, one of them elsewhere
  for (const folder of FOLDERS) for (const name of NAMES) {
    const sha = `f${String(i).padStart(4, "0")}`, at = new Date(Date.UTC(2026, 6, 1) + i * 3_600_000).toISOString(), author = `${name} of ${folder}`;
    const files = [`${folder}/${name}/letter.md`, ...(i % 3 ? [] : [`${folder}/${name.toUpperCase()}/x.md`, `tools/${name}.mjs`])];
    for (const path of files) put(db, "repo_log", { sha, committed_at: at, author, subject: `about ${name}`, op: "A", path });
    i++;
  }
  const w = await s.connect("law_ingester");
  await seedTownIndex(w, db);
  await w.end();
  api = await s.connect("office_api");
});
after(async () => { if (api) await api.end().catch(() => {}); if (s?.stop) await s.stop(); });

/** The client as it is, keeping what it is asked. */
const spy = () => { const sql = []; return { sql, query: (text, params) => { sql.push(text); return api.query(text, params); } }; };
/** The oracle: the same statements with the old fold in the new one's place. */
const asBefore = () => { const o = { put: 0, query: (text, params) => api.query(text.replace(/lower\((\w+|\$\d+)(?:::text)? COLLATE "C"\)/g, (_, x) => { o.put++; return old(x); }), params) }; return o; };

test("§ 1 the two folds agree on every character there is", async (t) => {
  if (skip) return t.skip(skip);
  const r = (await api.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE lower(c COLLATE "C") <> ${old("c")})::int AS differ, count(*) FILTER (WHERE lower(c COLLATE "C") <> c)::int AS folded
    FROM (SELECT chr(g) AS c FROM generate_series(1, 1114111) g WHERE g NOT BETWEEN 55296 AND 57343) x`)).rows[0];
  assert.deepEqual(r, { n: 1112063, differ: 0, folded: 26 }, "all of Unicode but the surrogates, which no text holds: none differs, and only A-Z is folded");
});

test("§ 2 every answer is the old one: capitals, accents, other scripts, %, _, the backslash, an empty filter", async (t) => {
  if (skip) return t.skip(skip);
  const words = [...NAMES, "", "%", "_", "\\", "\\%", "100%", "100", "under_", "UNDER_", "back\\", "é", "É", "i", "İ", "ß", "\u1E9E", "σ", "Σ", "k", "\u212A", "п", "П", "nothing at all"];
  const asks = [{}, { path: "" }, { author: "" }, { path: "WHITE_PAGES/", author: "MIXED" }, { path: "white_pages/", since: "2026-07-02", until: "2026-07-03" }, { path: "Docs", limit: 5, offset: 7 }];
  for (const w of words) for (const v of new Set([w, w.toUpperCase(), w.toLowerCase()])) asks.push({ author: v }, { path: v }, ...FOLDERS.map((f) => ({ path: `${f}/${v}` })), { path: `TOOLS/${v}` });
  let some = 0;
  for (const ask of asks) {
    const o = asBefore(), got = await repoLog(api, { limit: 200, ...ask }), was = await repoLog(o, { limit: 200, ...ask });
    assert.deepEqual(got, was, JSON.stringify(ask));
    if (ask.path || ask.author) assert.ok(o.put >= 4, `the oracle is the old fold: ${JSON.stringify(ask)}`);
    if (got.total) some++;
  }
  t.diagnostic(`${asks.length} filters, ${some} of them with commits`);
  assert.ok(some > 200 && some < asks.length, `${some} of ${asks.length} filters found something`);

  // and four said outright, so the oracle isn't the only judge
  const names = async (path) => [...new Set((await repoLog(api, { path, limit: 200 })).commits.flatMap((c) => c.files.map((f) => f.path)))].filter((p) => p.endsWith("/letter.md")).sort();
  assert.deepEqual(await names("DOCS/É"), ["docs/Éclair/letter.md"], "and not docs/éclair: an ASCII capital is folded, an accented one is not");
  assert.deepEqual(await names("docs/100%"), ["docs/100% sure/letter.md"], "% is a letter here, not a wildcard");
  assert.deepEqual(await names("docs/BACK\\"), ["docs/back\\slash/letter.md"], "and the backslash is one too");
  const authors = [...new Set((await repoLog(api, { author: "BACK\\", limit: 200 })).commits.map((c) => c.author))].sort();
  assert.deepEqual(authors, FOLDERS.map((f) => `back\\slash of ${f}`).sort(), "in an author too, where no character escapes another");
});

test("§ 3 the cause: the log's statements fold with lower(x COLLATE \"C\"), and none with translate", async (t) => {
  if (skip) return t.skip(skip);
  const c = spy();
  await repoLog(c, { path: "WHITE_PAGES/", author: "eclair" }); await repoLog(c, { path: "docs/" });
  const folds = c.sql.filter((q) => / LIKE /.test(q));
  assert.ok(folds.length >= 4, `${folds.length} statements with a filter`);
  for (const q of folds) {
    assert.doesNotMatch(q, /translate\(/i);
    assert.equal(q.match(/lower\(\w+ COLLATE "C"\) LIKE lower\(\$\d+::text COLLATE "C"\) ESCAPE/g)?.length, q.match(/ LIKE /g).length, q.replace(/\s+/g, " "));
  }
});
