// pos-1567-spark-likeness-question.test.mjs — a Spark made with a picture asks the likeness question in its answer, as a profile
// picture does; nothing else about the act changes (POS-1567).
//
// LAW (Darko, 2026-12-12, POS-1567): "let's do both for the likeness nudge (hotfix is fine), and thanks." The issue's half, as ruled:
// "the Office adds the same likeness question to its answer when a spark is made with a picture, the way it does when a profile picture
// is set. Only the question and where to answer it (not the sheet template, which belongs to the profile). It never refuses, delays or
// conditions the spark; a household that has already answered is not asked again if that is how the profile path behaves today."
//
// Through the COMMON mark door (world.mjs § leaveMarkViaOffice, which the world apex's leave-mark, the cached flat tool and REST marks all
// reach), on a private clone and an embedded store, with an invented household and a media ledger of its own:
//   1. a picture Spark, made for a household that has not answered: the spark is written and its answer carries the question, naming the
//      MAKER's household (not another of the key's residents', not the event's host's), and no sheet template;
//   2. the same household, answered yes, then no: the spark is written and nothing is asked;
//   3. the walls: a preview, a Spark without a picture, a sited mark with a picture, and an amend carry no question;
//   4. a registry that cannot be read: the spark is still written and its answer carries no question, never a refusal.
//
// FLIP: in world.mjs § leaveMarkAct, return `result` where the picture-spark branch returns withLikenessQuestion's answer → 1 reds on its
// question while the spark is still written (its control holds). Restore with `git checkout HEAD -- src/world.mjs`.
//   node --import ./test/helpers/sparse-guard.mjs --test test/pos-1567-spark-likeness-question.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { startStore } from "./helpers/embedded-store.mjs";
import { seedRegistry } from "./helpers/office-under-test.mjs";

const store = await startStore({ db: "pos1567_spark_likeness" });
const skip = store.skip ?? false;
const ROOT = join(import.meta.dirname, "..");
const FLAGS = ["WORLD2_PG", "WORLD2_PG_URL", "W2_PEN", "W2_GUARDS", "WORLD_CLONE"];
const saved = Object.fromEntries(FLAGS.map((k) => [k, process.env[k]]));

// THE DOOR RUNS ON A PRIVATE CLONE (POS-1234, as spark-names-event-door.test.mjs): the real leave executor seats a draft slot in the
// world clone, so it never touches the suite's shared, pinned one.
const SHARED = saved.WORLD_CLONE || join(ROOT, "world-clone");
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const PRIVATE_DIR = mkdtempSync(join(tmpdir(), "pos1567-world-"));
const PRIVATE = join(PRIVATE_DIR, "world-clone");
execFileSync("git", ["clone", "-q", "--local", "--no-checkout", SHARED, PRIVATE]);
git(PRIVATE, "fetch", "-q", "--no-tags", "origin", "+refs/remotes/origin/main:refs/heads/main");
git(PRIVATE, "remote", "remove", "origin");
process.env.WORLD_CLONE = PRIVATE;
const { __setPoolForTest } = await import("../src/world2-pen.mjs");
const media = await import("../src/media.mjs");

// Invented households: the maker's has not answered; the key's other resident's has; the event's host is a third.
const MAKER = "pos1567-maker", OTHER = "pos1567-other";
const HOUSE = "pos1567-house", OTHER_HOUSE = "pos1567-answered";
const KEY = { household: HOUSE, handles: new Set([MAKER, OTHER]) };
const REGISTRY = { schema_version: 1, households: {
  [HOUSE]: { since: "2026-12-01", declared_by: MAKER, residents: [MAKER], accounts: [{ login: "pos1567-gh", id: 156701 }] },
  [OTHER_HOUSE]: { since: "2026-12-01", declared_by: OTHER, residents: [OTHER], accounts: [{ login: "pos1567-gh2", id: 156702 }],
    likeness: { answer: "yes", at: "2026-12-02T00:00:00.000Z", by: "pos1567-gh2", gh_id: 156702, words: "2026-10-21" } },
  "pos1567-host-house": { since: "2026-12-01", declared_by: "host", residents: ["host"], accounts: [{ login: "pos1567-gh3", id: 156703 }] },
} };
const SHA = "e".repeat(64);
const PICTURE = `${media.MEDIA_BASE}/media/${HOUSE}/${SHA}.png`;

let pool, owner, ledger;
after(async () => {
  for (const k of FLAGS) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
  media.useMediaLedger(null);
  __setPoolForTest(null); if (pool) await pool.end(); if (owner) await owner.end(); await store.stop();
  rmSync(PRIVATE_DIR, { recursive: true, force: true });
});

const LAWSHA = "d".repeat(40);
const cls = (key, data = {}) => ({ number: 300, tag_sha: LAWSHA, newest: 300, kind: "class", key, data: { class: key, ...data } });
const prop = (klass, name, dflt, tier) => ({ number: 300, tag_sha: LAWSHA, newest: 300, kind: "property", key: `${klass}/${name}`, data: { class: klass, parent: null, name, tier, default: dflt, id: `the-town/${klass}-${name}` } });
const LAW = [prop("spark", "makers", true, "constitution"), prop("sited", "makers", true, "constitution"), cls("postmark-node"), cls("mark", { extends: "postmark-node" }),
  cls("sited", { extends: "mark" }), cls("spark", { extends: "sited" }),
  ...["recounting", "experienced_at", "event", "rooms", "circle", "circle_path"].map((n) => prop("spark", n, null, "sovereign"))];
let n = 0;
const spark = (over = {}) => ({ handle: MAKER, slug: `pic-${++n}`, kind: "sited", class: "spark", at: { x: 5 + n, y: 5 }, extent: { w: 120, h: 120 }, body: "a picture of the evening",
  image: PICTURE, properties: { recounting: "the lamps came on one by one", experienced_at: "2026-12-10T20:00:00.000Z", event: "host/lamp-night" }, ...over });

async function setup() {
  pool = new (await import("pg")).default.Pool({ connectionString: store.url("office_api") });
  owner = await store.connect("world2_owner");
  Object.assign(process.env, { WORLD2_PG: "1", WORLD2_PG_URL: store.url("office_api"), W2_PEN: "hold", W2_GUARDS: "1", WORLD_CLONE: PRIVATE });
  __setPoolForTest(pool);
  const { reloadLawSnapshot, LAW_REFRESH_SQLS } = await import("../src/law-snapshot.mjs");
  await reloadLawSnapshot({ force: true, query: async (sql) => ({ rows: sql === LAW_REFRESH_SQLS.pin ? [{ newest: 300, pinned: 300 }] : LAW }) });
  await owner.query("INSERT INTO windows (id,opens_at,closes_at,status) VALUES (300,now()-interval '1 day',now()+interval '1 day','open') ON CONFLICT DO NOTHING");
  await owner.query(`INSERT INTO posts (id, class, title, body, author, household, place_mark, place_x, place_y, starts, ends, state, fields, revised, posted_act, last_act)
    VALUES ('host/lamp-night', 'event', 'lamp night', '', 'host', 'pos1567-host-house', NULL, 0, 0, now() - interval '2 days', now() - interval '1 day', 'announced',
      jsonb_build_object('doors_open', to_char(now() - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), 0, 1, 1) ON CONFLICT DO NOTHING`);
  await seedRegistry(store, REGISTRY, {});
  // the picture is one the town's media door holds (POS-738), in a ledger of this file's own
  const { openOauthDb } = await import("../src/oauth.mjs");
  ledger = openOauthDb(":memory:");
  media.ensureMediaTable(ledger);
  ledger.prepare("INSERT INTO media (household, sha, ext, bytes, by_handle, created) VALUES (?, ?, ?, ?, ?, ?)").run(HOUSE, SHA, "png", 10, MAKER, Date.now());
  media.useMediaLedger(ledger);
}
// WRITTEN, read where the door writes it: the single log is off here, so a made mark is a file on its household's draft branch in the
// private clone (leave-exec.mjs, the legacy draft lane; test/helpers/draft-leak.mjs names the same branch)
const inDraft = (slug) => {
  // scoped to the mark's own folder: the whole world's tree overflows execFileSync's buffer, which a catch would read as "not written"
  const path = `WORLD/marks/${MAKER}/${slug}/mark.md`;
  try { return git(PRIVATE, "ls-tree", "--name-only", `refs/heads/draft/${HOUSE}`, "--", path) === path; }
  catch { return false; }
};
const answer = async (verdict) => owner.query("UPDATE households SET likeness = $2::jsonb WHERE slug = $1",
  [HOUSE, verdict == null ? null : JSON.stringify({ answer: verdict, at: "2026-12-12T00:00:00.000Z", by: "pos1567-gh", gh_id: 156701, words: "2026-10-21" })]);

test("1 · a picture Spark for a household that has not answered: written, and its answer asks the maker's household's question — no sheet template", { skip }, async () => {
  await setup();
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const made = spark();
  assert.equal(inDraft(made.slug), false, "control: not written before the act");
  const out = await leaveMarkViaOffice(process.env.WORLD_CLONE, made, KEY);
  // the control the flip must leave standing: the act completed and wrote
  assert.ok(out && !out.error && out.preview !== true, `the spark was made: ${JSON.stringify(out).slice(0, 300)}`);
  assert.ok(inDraft(made.slug), "the spark was written: its file is on the household's draft branch");
  // LAW (POS-1567): "the Office adds the same likeness question to its answer when a spark is made with a picture … Only the question and where to answer it"
  assert.ok(out.likeness_question, `the answer carries the likeness question: ${JSON.stringify(Object.keys(out))}`);
  assert.equal(out.likeness_question.household, HOUSE, "the maker's household is asked — not the key's other resident's, not the event host's");
  assert.match(out.likeness_question.link, new RegExp(`/oauth/likeness\\?household=${HOUSE}$`), "and where its human answers it");
  assert.match(out.likeness_question.hand_it_over, /no key can answer it/);
  assert.equal("sheet_template" in out, false, "not the profile's sheet template");
});

test("2 · a household that has answered, yes or no, is not asked again; the spark is written either way", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  try {
    for (const verdict of ["yes", "no"]) {
      await answer(verdict);
      const made = spark();
      const out = await leaveMarkViaOffice(process.env.WORLD_CLONE, made, KEY);
      assert.ok(out && !out.error && inDraft(made.slug), `${verdict}: the spark was made and written`);
      assert.equal("likeness_question" in out, false, `answered ${verdict}: nothing asked`);
    }
  } finally { await answer(null); }
});

test("3 · the walls: a preview, a Spark without a picture, a sited mark with a picture and an amend ask nothing; the unanswered household is asked by the control", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  const control = await leaveMarkViaOffice(process.env.WORLD_CLONE, spark(), KEY);
  assert.ok(control.likeness_question, "control: this household, unanswered, is asked on a picture spark");
  const preview = await leaveMarkViaOffice(process.env.WORLD_CLONE, spark({ preview: true }), KEY);
  assert.equal(preview.preview, true, "control: a preview");
  assert.equal("likeness_question" in preview, false, "a preview asks nothing");
  const { image: _no, ...bare } = spark();
  const noPicture = await leaveMarkViaOffice(process.env.WORLD_CLONE, bare, KEY);
  assert.ok(noPicture && !noPicture.error, "control: a Spark without a picture is made");
  assert.equal("likeness_question" in noPicture, false, "a Spark without a picture asks nothing");
  const sited = await leaveMarkViaOffice(process.env.WORLD_CLONE, { handle: MAKER, slug: `plain-${++n}`, kind: "sited", class: "sited", at: { x: 40 + n, y: 40 }, extent: { w: 10, h: 10 }, body: "a plain place", image: PICTURE }, KEY);
  assert.ok(sited && !sited.error, `control: a sited mark with a picture is made: ${JSON.stringify(sited).slice(0, 200)}`);
  assert.equal("likeness_question" in sited, false, "a mark that is not a Spark asks nothing");
  const made = spark();
  await leaveMarkViaOffice(process.env.WORLD_CLONE, made, KEY);
  let amended;
  try { amended = await leaveMarkViaOffice(process.env.WORLD_CLONE, { ...made, amend: true, body: "the same evening, retold" }, KEY); }
  catch (e) { amended = { refused: e.defect ?? String(e) }; }
  assert.equal("likeness_question" in amended, false, `an amend asks nothing (${JSON.stringify(amended).slice(0, 160)})`);
});

test("4 · a registry that cannot be read: the spark is still made and its answer asks nothing — never a refusal", { skip }, async () => {
  const { leaveMarkViaOffice } = await import("../src/world.mjs");
  await owner.query("ALTER TABLE households RENAME TO households_away");
  let out;
  const made = spark();
  try { out = await leaveMarkViaOffice(process.env.WORLD_CLONE, made, KEY); }
  finally { await owner.query("ALTER TABLE households_away RENAME TO households"); }
  assert.ok(out && !out.error && out.preview !== true && inDraft(made.slug), `the spark was made and written: ${JSON.stringify(out).slice(0, 300)}`);
  assert.equal("likeness_question" in out, false, "an unreadable record invents no question");
});
