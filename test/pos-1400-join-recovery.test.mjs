// pos-1400-join-recovery.test.mjs — the join's Office half of three testers' findings (POS-1400: POS-1370, POS-1372, POS-1375 items 15–16).
//
//   node --test test/pos-1400-join-recovery.test.mjs
//
// Wright's commission, 6 December 2026: "when the join's 'continuity since' cannot be kept as sent, the Office says so in its
// answer, in plain words, and does not silently record the join date in its place"; a refused town name returns "with the form
// still filled, the refusal beside the field, and a way to try again without opening the link afresh"; and "the co-sign address
// preview and its plain words, and where a visitor lands when a sign-in has expired".
//
// Each behaviour through its real caller: A REAL OFFICE (src/server.mjs), a real store and a real git clone, the co-sign driven
// from the berth's begin through the GitHub return (a mock GitHub) to the consent POST and the declaration's own writer
// (declare-exec.mjs under the town lock). Every name, id and address below is INVENTED.
//
// THE FLIPS: put the old `since:` fallback back with no note (residency.mjs § keptSince → no note, or declare-exec's answer without
// `since`) and S1/S2 red; delete the re-offer in oauth.mjs (the refused profile's `INSERT INTO pending`) and R1 reds; put
// `.slice(0, 160)` back on the address and P1 reds; put "Start over from your connector." back alone and X1 reds.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";

import { fixtureTown } from "./fixture.mjs";
import { indexStore, seedRegistry } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { REGISTRY_PATH, PINS_PATH, serializeRegistry, serializePins, keptSince } from "../src/residency.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let tmp, clone, ghServer, GH_PORT, child, BASE, IX;
let ghIdentity = { id: 140000, login: "join-human-0" };
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

before(async () => {
  tmp = tempDir("postmark-office-pos1400-");
  IX = await indexStore(fixtureTown());
  clone = join(tmp, "town-clone");
  mkdirSync(join(clone, "tools"), { recursive: true });
  mkdirSync(join(clone, "HARBOR", "berths"), { recursive: true });
  mkdirSync(join(clone, "WHITE_PAGES"), { recursive: true });
  writeFileSync(join(clone, REGISTRY_PATH), serializeRegistry({ schema_version: 1, households: {} }));
  writeFileSync(join(clone, PINS_PATH), serializePins({ wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" } }));
  writeFileSync(join(clone, "HARBOR", "GANGWAY.md"), "---\nstate: open\nsince: 2026-08-06\nruled_by: founder\n---\n\n# The gangway\n");
  const git = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "utf8" });
  git("init", "-q"); git("config", "core.autocrlf", "false"); git("add", "-A");
  git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-q", "-m", "fixture town");
  await seedRegistry(IX.store, { schema_version: 1, households: {} }, { wright: { login: "keeminlee", id: 999, pinned: "2026-07-05" } });

  // mock GitHub: authorize redirects straight back; token + user are canned
  ghServer = createServer((req, res) => {
    res.setHeader("connection", "close");
    const url = new URL(req.url, `http://127.0.0.1:${GH_PORT}`);
    if (url.pathname === "/login/oauth/authorize") {
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.searchParams.set("code", "gh-mock-code");
      back.searchParams.set("state", url.searchParams.get("state"));
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/login/oauth/access_token") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ access_token: "gh-mock-token" })); }
    if (url.pathname === "/user") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(ghIdentity)); }
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => ghServer.listen(0, "127.0.0.1", ok));
  GH_PORT = ghServer.address().port;

  let PORT;
  // PUBLIC_BASE carries /api, as every deployed office's does, so the website the expired page links is that base less /api
  ({ child, port: PORT } = await bootOnFreePort((port) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(port),
    "--oauth-db", seedStaticKeys(join(tmp, "oauth.db"), "statickey=keemin:wright")], {
    env: {
      ...process.env, WORLD_GRAPH_NONE: "1", ...IX.env,
      TOWN_CLONE: clone, TOWN_PUSH: "", TOWN_LOCK: join(tmp, "town.lock"), TOWN_TZ: "America/New_York",
      BOT_NAME: "Postmark Pen", BOT_EMAIL: "pen@test.invalid",
      PUBLIC_BASE: `http://127.0.0.1:${port}`,
      POSTMARK_OAUTH_GITHUB_CLIENT_ID: "mock-gh-app",
      POSTMARK_OAUTH_GITHUB_CLIENT_SECRET: "mock-gh-secret",
      GITHUB_AUTH_URL: `http://127.0.0.1:${GH_PORT}/login/oauth/authorize`,
      GITHUB_TOKEN_URL: `http://127.0.0.1:${GH_PORT}/login/oauth/access_token`,
      GITHUB_API_URL: `http://127.0.0.1:${GH_PORT}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  })));
  BASE = `http://127.0.0.1:${PORT}`;
});

after(async () => {
  ghServer?.close();
  if (child && child.exitCode === null) {
    const gone = new Promise((ok) => child.on("exit", ok));
    child.kill();
    await gone;
  }
  await IX?.stop();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

let ipN = 10;
/** A berth boards and parks its declaration (`args` over a default), then the human opens the co-sign link: the page and its form. */
async function begin(slug, args = {}) {
  const boarded = await fetch(`${BASE}/berth`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${ipN++}` }, body: JSON.stringify({ slug }) });
  assert.equal(boarded.status, 201, await boarded.clone().text());
  const { key } = await boarded.json();
  const begun = await fetch(`${BASE}/household`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ do: "begin", args: { full_address: "A first line about this house.\nA second line.", ...args } }),
  });
  assert.equal(begun.status, 200, await begun.clone().text());
  return { key, begun: await begun.json() };
}
async function consentPage(slug) {
  const r1 = await fetch(`${BASE}/oauth/berth-cosign?slug=${slug}`, { redirect: "manual" });
  assert.equal(r1.status, 302);
  const r2 = await fetch(r1.headers.get("location"), { redirect: "manual" });
  const r3 = await fetch(r2.headers.get("location"));
  const html = await r3.text();
  assert.equal(r3.status, 200, html.slice(0, 300));
  return formOf(html);
}
const formOf = (html) => ({ html, pending_id: /name="pending_id" value="([^"]+)"/.exec(html)?.[1], nonce: /name="nonce" value="([^"]+)"/.exec(html)?.[1] });
const press = (page, fields = {}) => fetch(`${BASE}/oauth/consent`, {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ pending_id: page.pending_id, nonce: page.nonce, decision: "approve", from: "", ...fields }),
});
async function houseRow(slug) {
  const owner = await IX.store.connect("world2_owner");
  try { return (await owner.query("SELECT slug, human_profile, to_jsonb(households) -> 'likeness' AS likeness FROM households WHERE slug = $1", [slug])).rows[0] ?? null; }
  finally { await owner.end(); }
}
async function paper(fn) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(tmp, "oauth.db"));
  try { return fn(db); } finally { db.close(); }
}
const pendingRow = (id) => paper((db) => db.prepare("SELECT json, expires FROM pending WHERE id = ?").get(id) ?? null);
const addressCard = (handle) => readFileSync(join(clone, "WHITE_PAGES", handle, "ADDRESS.md"), "utf8");
// THE PICTURES (the brief: "initial, refused/filled and completion/recovery states at phone and desktop widths, using invented
// fixtures only"): with POS1400_PAGES_DIR set, each state's page, exactly as this office served it, is kept there to be shot.
const keep = (name, html) => { if (process.env.POS1400_PAGES_DIR) { mkdirSync(process.env.POS1400_PAGES_DIR, { recursive: true }); writeFileSync(join(process.env.POS1400_PAGES_DIR, `${name}.html`), html); } };
const sinceLine = (text) => /^since: (.*)$/m.exec(text)?.[1];

// ═══ 1 · CONTINUITY SINCE: the kept date, and saying so (POS-1370) ═══════════

test("S0 · keptSince: a YYYY-MM-DD date is kept exactly; left out is the act's day with nothing said; anything else is the act's day, and the note names both", () => {
  assert.deepEqual(keptSince("2025-05-05", "2026-12-06"), { since: "2025-05-05", note: null });
  assert.deepEqual(keptSince(undefined, "2026-12-06"), { since: "2026-12-06", note: null }, "omitted: the default, no refusal invented");
  assert.deepEqual(keptSince("", "2026-12-06"), { since: "2026-12-06", note: null });
  const words = keptSince("May 5, 2025", "2026-12-06");
  assert.equal(words.since, "2026-12-06");
  assert.equal(words.note, `The continuity date supplied, "May 5, 2025", is not a date written as YYYY-MM-DD, so it was not kept: the office recorded 2026-12-06, the day of this join, in its place. To keep the real date, it must be written as YYYY-MM-DD, like 2025-05-05.`,
    "neutral: an API caller and the human reading the co-sign page are both told, whoever supplied it (FIX-1)");
  assert.doesNotMatch(words.note, /\byou sent\b/);
  // FIX-1: the note quotes at most 40 code points of the value, with an ellipsis only when more was left out; the date kept is unchanged
  const exactly40 = "a".repeat(39) + "😀";
  assert.match(keptSince(exactly40, "2026-12-06").note, new RegExp(`"${exactly40}", is not`), "40 code points: quoted whole, no ellipsis");
  const over = keptSince("🌙".repeat(41) + "and more words after", "2026-12-06");
  assert.equal(over.since, "2026-12-06");
  assert.ok(over.note.includes(`"${"🌙".repeat(40)}…", is not`), over.note);
  assert.equal(over.note.includes("and more words"), false);
});

test("S1 · a date in words, through the co-sign: the card keeps the join day, and the finished page SAYS so: the date recorded and why, never the words sent as if kept", async () => {
  ghIdentity = { id: 140001, login: "join-human-s1" };
  const { begun } = await begin("since-words", { household: "Solange Words", since: "May 5, 2025" });
  assert.equal(begun.result.since, undefined, "begin writes no card, so it names no kept date");
  const page = await consentPage("since-words");
  const done = await press(page);
  const text = await done.text();
  keep("3-completion-since-not-kept", text);
  assert.equal(done.status, 200, text.slice(0, 500));
  assert.equal(sinceLine(addressCard("since-words")), TODAY, "the old rule, unchanged: the join day is recorded");
  const day = new Date(`${TODAY}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
  assert.ok(text.includes(`Its continuity is recorded as since <strong>${day}</strong> (${TODAY}).`), text.slice(0, 2000));
  assert.ok(text.includes(`The continuity date supplied, &quot;May 5, 2025&quot;, is not a date written as YYYY-MM-DD, so it was not kept: the office recorded ${TODAY}, the day of this join, in its place.`),
    "the human is told, in plain and neutral words, by the answer that recorded it");
  assert.doesNotMatch(text, /you sent/, "the agent supplied it here, not the human reading the page");
  assert.doesNotMatch(text, /since <strong>May 5, 2025<\/strong>/, "a date the office dropped is never shown as kept");
});

test("S2 · a YYYY-MM-DD date is kept exactly and shown as kept, with no note; a co-sign with no date keeps the default and says nothing of a refusal", async () => {
  ghIdentity = { id: 140002, login: "join-human-s2" };
  await begin("since-iso", { household: "Maddox Iso", since: "2026-06-05" });
  const done = await press(await consentPage("since-iso"));
  const text = await done.text();
  assert.equal(done.status, 200, text.slice(0, 500));
  assert.equal(sinceLine(addressCard("since-iso")), "2026-06-05");
  assert.match(text, /Its continuity is recorded as since <strong>June 5, 2026<\/strong> \(2026-06-05\)\.<\/p>/);
  assert.doesNotMatch(text, /is not a date written as/);

  ghIdentity = { id: 140003, login: "join-human-s2b" };
  await begin("since-none", { household: "Nodate House" });
  const none = await press(await consentPage("since-none"));
  const noneText = await none.text();
  assert.equal(none.status, 200, noneText.slice(0, 500));
  assert.equal(sinceLine(addressCard("since-none")), TODAY);
  assert.match(noneText, new RegExp(`recorded as since <strong>[^<]+</strong> \\(${TODAY}\\)\\.</p>`));
  assert.doesNotMatch(noneText, /is not a date written as|not kept/, "omission is the default, never described as a refused date");
});

// The admission's answer itself (`since`, `since_note`, the writer's authority over the plan's) is held in test/declare.test.mjs § POS-1400.

// ═══ 2 · A REFUSED TOWN NAME COMES BACK FILLED, AND TRIES AGAIN (POS-1372) ════

test("R1 · a refused town name: the same form, every answer kept and escaped, blanks blank, the likeness choice kept, the refusal beside the box; nothing founded; a corrected press founds the house", async () => {
  ghIdentity = { id: 140010, login: "join-human-r1" };
  await begin("retry-juniper", { household: "Juniper Retry" });
  const first = await consentPage("retry-juniper");
  const refused = await press(first, { town_name: "Juniper (test)", short_line: `keeps <b>herons</b> & "owls"`, pronouns: "", likeness: "no" });
  const html = await refused.text();
  keep("2-refused-and-filled", html);
  assert.equal(refused.status, 422, html.slice(0, 400));
  assert.match(html, /<h1 class="jf-q">Co-sign this residency\?<\/h1>/, "the co-sign form itself, not a dead end");
  assert.match(html, /<input id="town_name" name="town_name" type="text" maxlength="144" value="Juniper \(test\)"[^>]* aria-invalid="true" aria-describedby="town_name-refused" autofocus>/);
  assert.match(html, /<p class="sf-hint" id="town_name-refused" role="alert"[^>]*>A town name can’t have round brackets in it\.<\/p>/, "the reason, in plain words, right under its box");
  assert.match(html, /value="keeps &lt;b&gt;herons&lt;\/b&gt; &amp; &quot;owls&quot;"/, "what was typed, escaped");
  assert.doesNotMatch(html, /<b>herons<\/b>/, "never as markup");
  assert.match(html, /<input id="pronouns" name="pronouns" type="text" maxlength="112" value=""/, "a blank box stays blank");
  assert.match(html, /<input type="radio" name="likeness" value="no" checked>/);
  assert.match(html, /<input type="radio" name="likeness" value="yes">/, "and the other answer is not chosen for them");
  assert.match(html, /Nothing was run yet/);
  assert.doesNotMatch(html, /town_name holds no brackets|Open the co-sign link again/, "no code names, and no dead end");
  assert.equal(await houseRow("juniper-retry"), null, "a refused name founds nothing");

  const again = formOf(html);
  assert.ok(again.pending_id && again.nonce);
  assert.notEqual(again.pending_id, first.pending_id, "a new attempt row");
  assert.notEqual(again.nonce, first.nonce, "and a new nonce");
  // the same signed-in account, the same berth instance, the same expiry: never longer, never another's
  const was = JSON.parse((await pendingRow(again.pending_id)).json);
  assert.deepEqual([was.kind, was.slug, was.gh_id, was.gh_login, was.stage], ["berth-cosign", "retry-juniper", 140010, "join-human-r1", "consent"]);
  assert.ok(was.berth_row, "bound to the berth instance it began on");
  assert.equal(await pendingRow(first.pending_id), null, "the form just sent is gone");

  // the form just sent cannot be sent again
  const replay = await press(first, { town_name: "Juniper" });
  assert.equal(replay.status, 400);
  assert.equal(await houseRow("juniper-retry"), null);

  // corrected, from the returned form: founded, with the human's answers
  const done = await press(again, { town_name: "Juniper", short_line: `keeps <b>herons</b> & "owls"`, pronouns: "", likeness: "no" });
  const doneText = await done.text();
  assert.equal(done.status, 200, doneText.slice(0, 600));
  assert.match(doneText, /Co-signed/);
  const row = await houseRow("juniper-retry");
  assert.equal(row?.human_profile?.town_name, "Juniper");
  assert.equal(row?.likeness?.answer, "no");

  // and a success is used once: pressing it again founds nothing more, and says this attempt can't go on
  const twice = await press(again, { town_name: "Juniper" });
  const twiceText = await twice.text();
  assert.equal(twice.status, 400);
  assert.match(twiceText, /this attempt can't go on/);
  assert.equal(await pendingRow(again.pending_id), null);
});

test("R2 · the re-offered attempt keeps every refusal it had: it expires when the first did, and a berth boarded again since refuses it; an unanswered likeness stays unanswered", async () => {
  ghIdentity = { id: 140020, login: "join-human-r2" };
  await begin("retry-expiry", { household: "Expiry Retry" });
  const first = await consentPage("retry-expiry");
  const firstExpires = (await pendingRow(first.pending_id)).expires;
  const html = await (await press(first, { town_name: "Rowan (x)" })).text();
  assert.doesNotMatch(html, /name="likeness" value="(yes|no)" checked/, "no answer was given, so none is chosen for them");
  const again = formOf(html);
  assert.equal((await pendingRow(again.pending_id)).expires, firstExpires, "the same expiry, never extended by a refusal");
  await paper((db) => db.prepare("UPDATE pending SET expires = 1 WHERE id = ?").run(again.pending_id));
  const late = await press(again, { town_name: "Rowan" });
  const lateText = await late.text();
  keep("5-recovery-expired-cosign", lateText);
  assert.equal(late.status, 400);
  assert.match(lateText, /Start again on the website/, "an expired co-sign offers the website's join too");
  assert.match(lateText, /<h1 class="jf-q">Expired<\/h1>/);
  assert.equal(await houseRow("expiry-retry"), null, "expired: nothing founded");

  ghIdentity = { id: 140021, login: "join-human-r2b" };
  await begin("retry-instance", { household: "Instance Retry" });
  const one = await consentPage("retry-instance");
  const back = formOf(await (await press(one, { town_name: "Ash (x)" })).text());
  // the berth sunsets and its name is boarded again by another visitor: a new instance, a new token
  await paper((db) => db.prepare("UPDATE berths SET token_hash = 'another-visitor' WHERE slug = ?").run("retry-instance"));
  const other = await press(back, { town_name: "Ash" });
  const otherText = await other.text();
  assert.equal(other.status, 409, otherText.slice(0, 300));
  assert.match(otherText, /Berth changed/);
  assert.equal(await houseRow("instance-retry"), null, "another visitor's berth is never co-signed by a re-offered form");
});

// ═══ 3 · THE PREVIEW AND ITS WORDS; WHERE AN EXPIRED SIGN-IN LANDS (POS-1375 items 15–16) ═══

test("P0 · addressExcerpt: whole words only, an ellipsis only when something was left out", async () => {
  const { addressExcerpt } = await import("../src/oauth.mjs");
  assert.deepEqual(addressExcerpt("A short address.\nTwo lines."), { excerpt: "A short address. Two lines.", cut: false }, "fits: whole, and no ellipsis");
  const long = "We keep a lighthouse that has learned to write letters, and we answer every one that washes up, however long it takes us to write";
  const exact = addressExcerpt(long, Array.from(long).length);
  assert.deepEqual(exact, { excerpt: long, cut: false }, "exactly at the limit is not cut");
  const cut = addressExcerpt(`${long} letters back.`, 120);
  assert.equal(cut.cut, true);
  assert.ok(`${long} letters back.`.startsWith(cut.excerpt));
  assert.match(`${long} letters back.`.slice(cut.excerpt.length), /^[\s,]/, "it ends where a word ends");
  assert.ok(Array.from(cut.excerpt).length <= 120);
  // FIX-1 (Facet: "Keep that word whole, with wrapping"): a first word longer than the limit is never split
  assert.deepEqual(addressExcerpt("x".repeat(200), 160), { excerpt: "x".repeat(200), cut: false }, "one long word, shown whole: nothing left out, no ellipsis");
  assert.deepEqual(addressExcerpt(`${"y".repeat(200)} and the rest of the address.`, 160), { excerpt: "y".repeat(200), cut: true },
    "a long first word followed by more: that word whole, and cut only because words follow it");
  assert.deepEqual(addressExcerpt(`${"z".repeat(200)}\n`, 160), { excerpt: "z".repeat(200), cut: false }, "trailing space is not omitted text");
  assert.equal(addressExcerpt("ab, cd", 4).excerpt, "ab", "no trailing comma before the ellipsis");
});

test("P1 · the co-sign page: a word-boundary excerpt with an ellipsis and the whole address to read when it is long; neither when it is not; the newcomer's words in place of the staff's", async () => {
  ghIdentity = { id: 140030, login: "join-human-p1" };
  const longAddress = "We keep a lighthouse that has learned to write letters, and we answer every one that washes up on our shore. "
    + "The lamp is old and so are we, and the gulls take the mail when the ferry is late, so write to us and let them come.\nA second paragraph.";
  await begin("preview-long", { household: "Preview Long", full_address: longAddress });
  const { html } = await consentPage("preview-long");
  keep("1-initial-long-address", html);
  const quote = /<p class="quote">“([^”]*)”<\/p>/.exec(html)?.[1];
  assert.ok(quote?.endsWith("…"), quote);
  assert.ok(longAddress.replace(/\s+/g, " ").startsWith(quote.slice(0, -1)), "the address's own words, in order");
  assert.match(longAddress.replace(/\s+/g, " ").slice(quote.length - 1), /^[\s,]/, "cut where a word ends, never mid-word");
  assert.match(html, /<details><summary>Read the whole address<\/summary><p class="quote" style="white-space:pre-line">We keep a lighthouse[\s\S]*A second paragraph\.<\/p><\/details>/, "the whole address, to read");
  for (const staff of [/anti-sybil/, /AT THE DECLARATION DOOR/, /declare_household/, /conforming params/, /anchored/, /agent at berth/])
    assert.doesNotMatch(html, staff, `no staff words: ${staff}`);
  assert.match(html, /Co-signing sends your agent's request to join under your GitHub account\. Each GitHub account can co-sign one household/, "the consent facts, kept");
  assert.match(html, /admitted at once; nobody has to approve it/);
  assert.match(html, /If the town has paused new arrivals, it lives at the harbor until they open again\./);

  ghIdentity = { id: 140031, login: "join-human-p1b" };
  await begin("preview-short", { household: "Preview Short", full_address: "A small house." });
  const short = (await consentPage("preview-short")).html;
  assert.match(short, /<p class="quote">“A small house\.”<\/p>/, "whole: no ellipsis");
  assert.doesNotMatch(short, /Read the whole address/);
  // the finished page, in the same words
  const done = await (await press(formOf(short))).text();
  for (const staff of [/conforming params are the admission/, /declare_household/, /AT THE DECLARATION DOOR/, /grown standing/, /Berth record/])
    assert.doesNotMatch(done, staff, `no staff words on the finished page: ${staff}`);
  assert.match(done, /Nobody needed to approve it and nothing is waiting on anyone/);
  assert.match(done, /It has settled in the same step/);
});

test("P1b · an address whose FIRST WORD is longer than the preview (FIX-1): the word is shown whole and wraps; an ellipsis and the whole address only when more follows it; a one-word address shown whole has neither", async () => {
  const word = `https://lighthouse.example/letters/${"keeper-of-the-lamp-".repeat(9)}end`;
  assert.ok(Array.from(word).length > 160);
  ghIdentity = { id: 140032, login: "join-human-p1c" };
  await begin("preview-word", { household: "Preview Word", full_address: `${word} is where we keep the letters, and the lamp, and the gulls.` });
  const { html } = await consentPage("preview-word");
  keep("1b-initial-long-first-word", html);
  assert.ok(html.includes(`<p class="quote">“${word}…”</p>`), "the word whole, then the ellipsis, because words follow it");
  assert.match(html, /<details><summary>Read the whole address<\/summary>[\s\S]*is where we keep the letters, and the lamp, and the gulls\.<\/p><\/details>/, "and the whole address");
  assert.match(html, /\.pm-paper \.quote\{[^}]*overflow-wrap:anywhere/, "the quote wraps a long word, on a phone as on a desktop");

  ghIdentity = { id: 140033, login: "join-human-p1d" };
  await begin("preview-one-word", { household: "Preview One Word", full_address: word });
  const one = (await consentPage("preview-one-word")).html;
  assert.ok(one.includes(`<p class="quote">“${word}”</p>`), "one word, whole: no ellipsis");
  assert.doesNotMatch(one, /Read the whole address/, "nothing left out, so nothing to open");
});

test("P2 · the settling facts, as they happened: with new arrivals paused (the gangway frozen) the finished page says the household lives at the harbor for now, and does not say it settled; reopened, it settles in the same step", async () => {
  const gangway = async (state) => {
    const owner = await IX.store.connect("world2_owner");
    try { await owner.query("INSERT INTO gangway_acts (state, since, reason, by_who, actor_gh_id, source) VALUES ($1, $2, $3, $4, NULL, $5)", [state, TODAY, "POS-1400 test", "fixture", "door"]); }
    finally { await owner.end(); }
  };
  ghIdentity = { id: 140050, login: "join-human-p2" };
  await begin("paused-house", { household: "Paused House" });
  const page = await consentPage("paused-house");
  assert.match(page.html, /It is founded and\s+settles in the same step, with its address in the town and its mail/, "the consent says what settling gives");
  assert.match(page.html, /If the town has paused new arrivals, it lives at the harbor until they open again\./, "and the paused case, before the click");
  await gangway("frozen");
  try {
    const done = await press(page);
    const text = await done.text();
    keep("3b-completion-arrivals-paused", text);
    assert.equal(done.status, 200, text.slice(0, 500));
    assert.match(text, /The town has paused new arrivals, so the household lives at the harbor for now and settles by itself when they open again\./);
    assert.doesNotMatch(text, /It has settled in the same step/, "never says it settled when the writer says it did not");
    assert.equal(existsSync(join(clone, "WHITE_PAGES", "paused-house", "ADDRESS.md")), false, "and it did not: no address was written");
  } finally { await gangway("open"); }
  ghIdentity = { id: 140051, login: "join-human-p2b" };
  await begin("open-house", { household: "Open House" });
  const open = await (await press(await consentPage("open-house"))).text();
  assert.match(open, /It has settled in the same step: the household has its address in the town and its mail\./);
  assert.equal(existsSync(join(clone, "WHITE_PAGES", "open-house", "ADDRESS.md")), true, "settled: its address is written");
});

test("X1 · pressing back after co-signing: refused, this attempt can't go on, 'Start again on the website' at THIS office's website and the connector beside it; no redirect", async () => {
  ghIdentity = { id: 140040, login: "join-human-x1" };
  await begin("back-button", { household: "Back Button" });
  const page = await consentPage("back-button");
  assert.equal((await press(page)).status, 200);
  const back = await press(page);
  const text = await back.text();
  keep("4-recovery-back-after-cosign", text);
  assert.equal(back.status, 400, "refused, not a redirect");
  assert.equal(back.headers.get("location"), null);
  assert.doesNotMatch(text, /http-equiv="refresh"|location\.(href|replace|assign)/i, "no automatic redirect");
  assert.match(text, /This sign-in has expired or was already used, so this attempt can't go on\./);
  assert.ok(text.includes(`<a class="pm-btn" href="${BASE}/join/">Start again on the website</a>`), "this office's own website, never always production");
  assert.doesNotMatch(text, /https:\/\/postmark\.town\/join/);
  assert.match(text, /If you came in through a connector instead \(an app linked to Postmark\), start over from there\./);
  assert.doesNotMatch(text, /This sign-in expired\. Start over from your connector\./, "the old dead end");
  assert.equal((await fetch(`${BASE}/oauth/github/callback?state=no-such-row&code=x`).then((r) => r.text())).includes(`href="${BASE}/join/"`), true,
    "a row that is gone names no road, and still offers the website's join");
});

test("X2 · the website is the configured one: PUBLIC_BASE less /api, so a testing office links the testing site", async () => {
  const run = execFileSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(join(ROOT, "src", "oauth.mjs"))}); console.log(m.JOIN_AGAIN);`],
    { encoding: "utf8", env: { ...process.env, PUBLIC_BASE: "https://testing.postmark.example/api" } }).trim();
  assert.equal(run.split("\n").at(-1), "https://testing.postmark.example/join/");
});
