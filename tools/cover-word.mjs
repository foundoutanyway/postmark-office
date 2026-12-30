#!/usr/bin/env node
// cover-word.mjs — covers a word in a spoken line that a household asks us to hide, without the word ever being typed or printed.
//
//   node tools/cover-word.mjs --act <n>                                      shows the line: every word as its place and its length
//   node tools/cover-word.mjs --act <n> --word <k> [--to <m>]                shows what readers would see (a dry run: nothing is written)
//   node tools/cover-word.mjs --act <n> --word <k> [--to <m>] --write        adds the entry to the list
//   node tools/cover-word.mjs --act <n> --remove [--write]                   takes the act's entries out, so the old line shows again
//
//   --instead "<words>"   what stands there; the square brackets are put round it here (default: covered)
//
//   env: WORLD2_PG_URL, the office's own store: the say is read from it, and nothing is written to it.
//        COVERED_WORDS_FILE, the list (src/covered-words.mjs says what it holds). It has to be there: a first one holds [].
//
// Run it AS THE OFFICE'S OWN USER. The list is written so that only its owner can read it, and a list the office can't read is a broken
// list: root is refused. It prints no word of the line, no hash and no name; a fault says its kind and nothing of the line or the list.

import { createHash } from "node:crypto";
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { coverText, lastGoodOf, parseCoveredWords } from "../src/covered-words.mjs";

const USAGE = 'usage: node tools/cover-word.mjs --act <n> [--word <k> [--to <m>] [--instead "<words>"] | --remove] [--write]';
export const SPOKEN_SQL = "SELECT id::text AS id, actor, action, at, payload FROM acts WHERE id = $1::bigint";
class Refusal extends Error {}
const no = (why) => { throw new Refusal(why); };

/** A say's stored words, its instant and its speaker, from its row: both eras, as world2/tools/conversations.mjs § voiceOf reads them. */
export function spokenOf(row) {
  const p = row?.payload, e = row?.action === "say" ? { text: p?.text, by: row.actor, at: row.at } : p?.payload?.class === "sound" ? { text: p.payload.text, by: p.payload.spoken_by ?? row.actor, at: p.at ?? row.at } : null;
  const at = e ? (e.at instanceof Date ? e.at : new Date(e.at)) : null;
  if (!e || typeof e.text !== "string" || !e.text || !e.by || Number.isNaN(at.getTime())) return null;
  return { act: String(row.id), text: e.text, by: e.by, at: at.toISOString() };
}

/** The line's words, in order: where each begins and how long it is, in characters. A word is letters (circled ones too), digits and accents, with ' - _ or a hidden joiner inside it. */
export function wordsOf(text) {
  return [...text.matchAll(/[\p{Alphabetic}\p{M}\p{N}]+(?:['\u2019\-_\p{Cf}]+[\p{Alphabetic}\p{M}\p{N}]+)*/gu)].map((m) => ({ start: Array.from(text.slice(0, m.index)).length, length: Array.from(m[0]).length }));
}

/** The line with every word as `<place>:<length>` and only the marks between them kept, or with a part of it standing covered. */
export function maskOf(text, part = null) {
  const chars = Array.from(text), end = part ? part.start + part.length : 0;
  let out = "", from = 0;
  wordsOf(text).forEach((w, i) => {
    if (part && w.start > part.start && w.start < end) return; // a later word of the covered part
    const covered = part && w.start === part.start;
    out += chars.slice(from, w.start).join("") + (covered ? part.instead : `${i + 1}:${w.length}`);
    from = covered ? end : w.start + w.length;
  });
  return out + chars.slice(from).join("");
}

/** The entry that covers words `first` to `last` of a line. */
export function entryFor(line, first, last, instead) {
  const words = wordsOf(line.text), a = words[first - 1], b = words[last - 1];
  if (!a || !b || last < first) no(`the line has ${words.length} word(s): --word and --to name places from 1 to ${words.length}`);
  const start = a.start, length = b.start + b.length - a.start;
  const part = Array.from(line.text).slice(start, start + length).join("");
  return { act: line.act, at: line.at, by: line.by, start, length, instead, sha256: createHash("sha256").update(part, "utf8").digest("hex") };
}

/** The list as it is, checked whole: a broken one is mended by hand first, never written over. */
function listAt(file) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") no("the list isn't there. If it was lost, bring it back first: a new one would show what the old one covered. A first list is a file holding []"); no(`the list can't be read (${e.code})`); }
  try { parseCoveredWords(text); } catch (e) { no(`the list is broken (${e.message}): nothing was written over it`); }
  return JSON.parse(text);
}
function writeList(file, list) {
  const text = `${JSON.stringify(list, null, 1)}\n`;
  parseCoveredWords(text);
  writeFileSync(`${file}.new`, text, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

/** `read(sql, params)` answers rows. Answers what to print. */
export async function coverWord({ act, word = null, to = null, instead = "covered", remove = false, write = false, file, read }) {
  if (!/^[1-9]\d*$/.test(String(act ?? ""))) no(USAGE);
  if (!file) no("COVERED_WORDS_FILE names no list");
  const list = listAt(file), mine = list.filter((e) => String(e.act) === String(act)), others = list.filter((e) => String(e.act) !== String(act));
  const done = write ? "written" : "a dry run: nothing written (add --write)";
  if (remove) {
    if (!mine.length) no(`the list holds nothing for act ${act}`);
    if (write) writeList(file, others);
    return [`act ${act}: ${mine.length} entr${mine.length === 1 ? "y" : "ies"} taken out, so the line shows as it was spoken. ${done}`];
  }
  const [row] = await read(SPOKEN_SQL, [String(act)]), line = spokenOf(row);
  if (!line) no(row ? `act ${act} is not a spoken line` : `the store holds no act ${act}`);
  const now = mine.length ? [`the list already covers ${mine.length} part(s) of it`] : [];
  if (word == null) return [`act ${act}, ${wordsOf(line.text).length} word(s), each as its place and its length:`, maskOf(line.text), ...now];
  const first = Number(word), last = to == null ? first : Number(to);
  if (!Number.isInteger(first) || !Number.isInteger(last)) no("--word and --to are whole numbers");
  const stands = String(instead).replace(/[[\]]/g, "").trim();
  if (!stands) no("--instead is empty");
  const entry = entryFor(line, first, last, `[${stands}]`);
  if (!coverText(line.text, [...mine, entry]).fits) no(`that part and one already covered in act ${act} lie over each other, or the list does not fit this line`);
  if (write) writeList(file, [...list, entry]);
  return [`act ${act}, as readers will see it, the other words as their place and length:`, maskOf(line.text, entry), ...now, done];
}

/**
 * The two things to know after a write, as lines to print. The first is asked here: does the office's last good copy hold the new list yet? While
 * it doesn't, a list that broke would give way to an older one, at the office and on the website. The office copies when it next reads a line.
 */
export async function afterWrite(file, { tries = 20, every = 250 } = {}) {
  const read = (f) => { try { return readFileSync(f, "utf8"); } catch { return null; } };
  const same = () => { const now = read(file); return now != null && now === read(lastGoodOf(file)); };
  let held = same();
  for (let i = 1; i < tries && !held; i++) { await new Promise((ok) => setTimeout(ok, every)); held = same(); }
  return ["",
    held ? "1. The last good copy: same. This list can be relied on."
      : `1. The last good copy: NOT YET. Don't rely on this list until they are the same. Open the conversations page once, then ask again:\n   cmp -s ${file} ${lastGoodOf(file)} && echo same || echo "not yet"`,
    "2. If you ever replace an entry of a line that is already saved in the World's log, give the new one a different --instead. With the same words standing there, the website takes the new entry for the old one, and words only the new one covers would show."];
}

function isMain() {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
}

async function main(argv = process.argv.slice(2)) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; }, has = (name) => argv.includes(name);
  if (opt("--act") === undefined) no(USAGE);
  if (process.getuid?.() === 0) no("run this as the office's own user: a list only root can read is a list the office can't read");
  if (!process.env.WORLD2_PG_URL) no("WORLD2_PG_URL names no store");
  const { default: pg } = await import("pg"), client = new pg.Client({ connectionString: process.env.WORLD2_PG_URL, options: "-c default_transaction_read_only=on" });
  const read = async (sql, params) => { await client.connect(); return (await client.query(sql, params)).rows; };
  try {
    const out = await coverWord({ act: opt("--act"), word: opt("--word"), to: opt("--to"), instead: opt("--instead"), remove: has("--remove"), write: has("--write"), file: process.env.COVERED_WORDS_FILE, read });
    console.log(out.join("\n"));
    if (has("--write")) console.log((await afterWrite(process.env.COVERED_WORDS_FILE)).join("\n"));
  } finally { await client.end().catch(() => {}); }
}

if (isMain()) main().catch((e) => { console.error(`cover-word: ${e instanceof Refusal ? e.message : `it stopped (${e?.code ?? e?.name ?? "a fault"}); nothing was printed of the line`}`); process.exit(e instanceof Refusal ? 2 : 1); });
