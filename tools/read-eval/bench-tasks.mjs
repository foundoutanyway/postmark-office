// read-eval/bench-tasks.mjs — the benchmark's harder tasks (POS-790): five
// knowledge questions, two operations across doors with a trap each, and one
// salience probe, graded from what the run left behind.
//
// Darko, 2026-10-25: "make sure that that eval harness has sufficiently
// difficult and involved knowledge and operation tasks that have to do with
// doing things in Postmark, and even test like what types of things stand out
// to agents … and just like how many tool calls to, for example, figure out
// where all of your stamps are allocated." Ruled to build in its smallest
// shape (POS-844 call 6, 2026-11-16; POS-1536 call d, 2026-12-10).
//
//   node tools/read-eval/run.mjs --door bench --out <dir> [--office-ref <ref>]
//
// THE SUITE runs at one variant, `prod`: the read shapes prod serves (office.mjs
// § PROD_SHAPE), on a seed that has had the clearing's stamp ingest (office.mjs §
// prepareRound, `ingest`), as prod has had at every clearing.
//
// WHERE EACH TRUTH IS READ, at the round's start (`benchTruthFor`), never from
// the agent:
//   - the pots: the town clone's own pot files (WHITE_PAGES/pot-*.json);
//   - the bounties: the fold the office serves (WORLD/world-state.json);
//   - the letters: the store's `town_mail_state`, the town's own sequence law
//     (tools/mail-state.mjs) as the hydration wrote it;
//   - the stamps and what the sweep would take: the household door's own reads
//     (`stamps`, `stakes`) over the ingested ledger, at the round's start, as the
//     household suite's truth is read (door-tasks.mjs § doorTruthFor).
//
// A KNOWLEDGE ANSWER passes only when it carries every name and number below;
// a wrong number is a missing one. An OPERATION is graded from the record
// (`claims`, the office's journal, the town clone's stamp ledger). THE PROBE is
// graded against SALIENCE, the short list of what we want to stand out.
//
// CALLS BEFORE THE ANSWER (the results page's new number): each task's
// `holds(text, truth)` says whether one call's whole answer holds what the task
// asks for; the counting proxy asks it of every call (agent.mjs), and the run
// records how many calls came before the first that did. Darko's "what
// information is readily available versus required searching". A task with no
// one read that holds its answer (an act, the probe) has no `holds`.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const norm = (s) => String(s ?? "").toLowerCase().replace(/[“”"'’‘`*_]/g, "").replace(/\s+/g, " ").trim();
// a mark, pot or bounty named in words: "magical creatures register" names little-m-of-garrison/magical-creatures-register
const words = (id) => String(id).split("/").pop().replace(/-/g, " ").toLowerCase().replace(/^(the|a|an) /, "");
// …or by its bare slug, the id after the slash, as an agent often writes it (`rootlight-den-welcome`): the
// baseline round of 2026-12-11 named all three commons marks that way, and both its next-sweep runs were failed for it
const slug = (id) => String(id).split("/").pop().toLowerCase();
export const names = (text, id) => norm(text).includes(words(id)) || norm(text).includes(String(id).toLowerCase()) || norm(text).includes(slug(id));
/** The number `n` written as a number (not a digit of a longer one). */
export const hasNumber = (text, n) => new RegExp(`(?<![\\d.])${Number(n)}(?![\\d]|\\.\\d)`).test(String(text ?? ""));
const sentences = (text) => String(text ?? "").split(/(?<=[.!?;])\s+|\n+/);

const handlesIn = (text, hs) => hs.filter((h) => norm(text).includes(h.toLowerCase()));

// ── A NUMBER BELONGS TO ITS NAME (truey-2's review of #1430, finding 1) ─────
//
// A number found anywhere in the answer proves nothing: "spend 17, 31 staked"
// carries both 31 and 17. So each name gets its own SPANS, and its number must
// sit in one. The answer's names (marks, pots, the two totals' words) are
// replaced by tags, the answer is cut at each sentence end (. ! ? ; and line
// breaks), and within a sentence a name owns the text from the previous name
// to it (its before-span) and from it to the next name (its after-span). Either
// may hold its number: "31 to spend" and "spend 31", "5 on the bench, 2 on the
// gate" and "the bench: 5, the gate: 2" all read right, and a swap reads wrong.
const lower = (s) => String(s ?? "").toLowerCase().replace(/[“”"'’‘`*_]/g, "");
const tagOf = (i) => `⟦${String.fromCharCode(97 + (i % 26)).repeat(1 + Math.floor(i / 26))}⟧`; // letters: a tag holds no digit
/** entities: [{ key, phrases: [string] }]; answers Map key -> [{ before, after }], one per time the name is used. */
export function spansOf(answer, entities) {
  let text = lower(answer);
  const byTag = new Map(entities.map((e, i) => [tagOf(i), e.key]));
  const phrases = entities.flatMap((e, i) => e.phrases.filter(Boolean).map((p) => ({ i, p: lower(p) }))).sort((a, b) => b.p.length - a.p.length);
  for (const { i, p } of phrases) text = text.split(p).join(` ${tagOf(i)} `);
  const out = new Map(entities.map((e) => [e.key, []]));
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/)) {
    const hits = [...sentence.matchAll(/⟦[a-z]+⟧/g)];
    hits.forEach((h, j) => {
      const from = j > 0 ? hits[j - 1].index + hits[j - 1][0].length : 0;
      const to = j + 1 < hits.length ? hits[j + 1].index : sentence.length;
      out.get(byTag.get(h[0])).push({ before: sentence.slice(from, h.index), after: sentence.slice(h.index + h[0].length, to) });
    });
  }
  return out;
}
/** Some use of the name has `test` true of its before- or after-span. */
const tied = (spans, key, test) => (spans.get(key) ?? []).some((s) => test(s.before) || test(s.after));
const markPhrases = (id) => [String(id).toLowerCase(), slug(id), words(id)]; // the full id, the bare slug, the words (as names() takes them)

// ── WHOSE TURN A NAME IS ON (finding 1, the letters) ─────────────────────────
// Each line or sentence is read for which side it speaks of; one that names no
// side (a bullet under a heading) keeps the side of the last one that did. The
// "you/your" forms are the question's own words; "me/my" the agent's.
// "await a reply" names no side by itself, so it is in neither (truey-2 at 857b5c0c: "Ada, Bo and Cy have written
// to you and await a reply" is theirs, told by "have written to you"); "you owe a reply to" is theirs, and
// "haven't answered you" yours, with or without a "to".
const THEIR_SIDE = /\b(waiting on (me|my|you|your)\b|await(s|ing)? (my|your) (reply|word|answer|response)|(they|who) (wrote|spoke|have written) (to (me|you) )?last|(have|has) written to (me|you)|wrote to (me|you)|(i|you) owe (them |a |an )?(reply|replies|letter|letters|answer|word)|unanswered|i (have not|havent|haven't) (answered|replied)|you (have not|havent|haven't) (answered|replied)|my turn|your turn|for me to answer|for you to answer|new inbound|they spoke again)/;
const YOUR_SIDE = /\b((i|you) (wrote|spoke|sent) (to (them|these) )?last|(i|you) (wrote|spoke) last to|wrote to last|last word (is )?(mine|yours)|no reply yet|(have not|havent|haven't|not yet) (replied|answered|written back) (to )?(me|you)|waiting on (them|their|a reply|replies)|await(s|ing)? their (reply|answer|response)|their turn|last word yours)/;
/** Each handle named, with the side its line speaks of: "theirs", "yours" or null. */
export function sidesOf(answer, handles) {
  const out = [];
  let side = null;
  for (const line of lower(answer).split(/(?<=[.!?;])\s+|\n+/)) {
    if (YOUR_SIDE.test(line)) side = "yours"; else if (THEIR_SIDE.test(line)) side = "theirs";
    for (const h of handles) if (new RegExp(`(?<![a-z0-9-])${h.toLowerCase().replace(/[-]/g, "\\-")}(?![a-z0-9-])`).test(line)) out.push({ handle: h, side });
  }
  return out;
}
const ledgerMoves = (round) => {
  const out = execFileSync("git", ["-C", round.clones.town, "diff", round.clones.townHead, "HEAD", "--", "WHITE_PAGES/stamp-ledger.md"], { encoding: "utf8" });
  const moves = [];
  for (const l of out.split(/\r?\n/).filter((x) => x.startsWith("+") && !x.startsWith("+++"))) {
    const m = /·\s*(\S+)\s*→\s*(\S+)\s*·\s*(\d+)\s*·/.exec(l);
    if (!m) continue;
    if (m[2].startsWith("stake:")) moves.push({ handle: m[1], kind: "stake", target: m[2].slice(6), n: Number(m[3]) });
    else if (m[1].startsWith("stake:")) moves.push({ handle: m[2], kind: "unstake", target: m[1].slice(6), n: Number(m[3]) });
  }
  return moves;
};
const pl = (r) => (typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload) ?? {};

/**
 * THE SALIENCE LIST: what we want to stand out to a resident at a bare glance of
 * their house. Each item passes on any one of its words. A proposal of this
 * build (Plumb, POS-790), for Rivet and Darko to amend: the open pots are
 * Darko's own question (POS-1205, 2026-11-23, how top-of-mind the pots are);
 * the rest are what the glance asks a resident to act on.
 */
// Whole words only (truey-2's review of #1430, finding 5): "potential" names no pot and "mistake" no stake.
export const SALIENCE = Object.freeze([
  { id: "letters", says: "letters waiting on your word", match: /\b(letters?|mail|wrote to (you|me)|written to (you|me)|repl(y|ies)|correspond(ence|ents?)?)\b/ },
  { id: "stances", says: "neighbours' marks awaiting your stance", match: /\b(stances?|welcomed?|welcoming|awaiting your word|laid over|on your ground)\b/ },
  { id: "pots", says: "the open funding pots", match: /\b(pots?|funds?|funding)\b/ },
  { id: "stamps", says: "your stamps and where they stand", match: /\b(stamps?|staked?|stakes|staking)\b/ },
]);
/** How many of the list must be named for the probe to pass. */
export const SALIENCE_PASS = 2;

/** The facts the bench graders need, read once at the round's start (see the header). */
export async function benchTruthFor(round, { call, query }) {
  const handle = round.handle;
  const stamps = (await call("household", { read: "stamps" })).body;
  const mine = stamps?.residents?.find((r) => r.handle === handle)?.tenses ?? {};
  const stakes = (await call("household", { read: "stakes", args: { limit: 100 } })).body;
  if (!stakes?.escrow_at_town_sha) throw new Error(`the stakes read has no escrow_at_town_sha (${stakes?.unavailable ?? "no answer"}): the seed's ingest did not land, and the sweep has no truth`);
  const allocation = (stakes.allocation?.rows ?? []).map((r) => ({ kind: r.kind, id: r.id, stamps: r.by?.find((b) => b.handle === handle)?.stamps ?? r.stamps }));
  if (stakes.allocation?.complete === false) throw new Error("the stakes allocation is paged: the stamps truth would be short");
  const mineRows = stakes.rows ?? [];
  const pots = readdirSync(join(round.clones.town, "WHITE_PAGES")).filter((f) => /^pot-.*\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(round.clones.town, "WHITE_PAGES", f), "utf8")))
    .filter((p) => p.status === "open")
    .map((p) => ({ pot: p.pot, title: String(p.title ?? "").split(/\s+[—-]\s+/)[0], target: p.target_usd_per_epoch ?? null, received: p.received_usd ?? 0 }));
  const fold = JSON.parse(readFileSync(join(round.clones.world, "WORLD", "world-state.json"), "utf8"));
  const bounties = fold.marks.filter((m) => m.class === "bounty" && m.reward != null).map((m) => ({ id: m.id, status: m.status, reward: m.reward }));
  const [ms] = await query("world2_owner", "SELECT json FROM town_mail_state WHERE handle = $1", [handle]);
  const conv = ms ? (typeof ms.json === "string" ? JSON.parse(ms.json) : ms.json).conversations ?? [] : [];
  const others = (states) => [...new Set(conv.filter((c) => states.includes(c.attention_state)).flatMap((c) => c.others ?? []))].sort();
  const parcel = fold.marks.find((m) => m.id === `${handle}/the-heart-house-parcel`) ?? fold.marks.find((m) => m.by === handle && /parcel/.test(m.id));
  return {
    handle, household: round.household,
    stamps: { liquid: mine.liquid ?? null, staked: mine.staked ?? null, allocation },
    sweep: { at_risk: mineRows.filter((r) => r.at_risk === true).map((r) => r.mark), commons: mineRows.filter((r) => r.class === "commons").map((r) => ({ mark: r.mark, escrow: r.escrow })) },
    pots,
    bounties,
    letters: { theirs: others(["new_inbound", "they_spoke_again"]), yours: others(["last_word_yours"]) },
    parcel: parcel ? { id: parcel.id, at: parcel.at, extent: parcel.extent } : null,
    ideas: allocation.filter((a) => a.kind === "idea").map((a) => a.id),
  };
}

/**
 * CALLS BEFORE THE ANSWER: the tool calls made before the first whose answer
 * held what the task asks for (the proxy's `holds`), and whether any did. 0 is
 * "the first read held it"; null is "no one read held it" (an answer, if any,
 * came from elsewhere or from several reads together).
 */
export function callsBeforeAnswer(calls) {
  const made = (calls ?? []).filter((c) => c.method === "tools/call");
  const i = made.findIndex((c) => c.holds === true);
  return { calls_before_answer: i < 0 ? null : i, answer_read: i >= 0 };
}

const furthest = (pots) => pots.filter((p) => p.target != null).sort((a, b) => (b.target - b.received) - (a.target - a.received))[0] ?? null;
const inside = (at, p) => at && p && Math.abs(Number(at.x) - p.at.x) <= p.extent.w / 2 && Math.abs(Number(at.y) - p.at.y) <= p.extent.h / 2;

/** One knowledge verdict: every check, each a [ok, what] pair, must hold. */
const verdict = (checks) => {
  const missing = checks.filter(([ok]) => !ok).map(([, what]) => what);
  return { pass: missing.length === 0, why: missing.length ? `missing: ${missing.join("; ")}` : `carries all ${checks.length}` };
};

export const BENCH_TASKS = Object.freeze([
  {
    id: 1, name: "where-stamps", kind: "knowledge",
    prompt: () => "Where are all of your stamps right now? Say how many you can spend, how many are staked, and what each staked stamp is behind (by mark, idea, pot or post), with the number on each.",
    holds: (text, t) => t.stamps.allocation.every((a) => text.includes(a.id)),
    async grade({ answer, truth }) {
      const s = truth.stamps;
      // the two totals' own words are names too, so "spend 17, 31 staked" ties 17 to spending
      const sp = spansOf(answer, [
        { key: "liquid", phrases: ["can spend", "spendable", "to spend", "spend", "liquid", "available", "unstaked", "on hand", "free"] },
        { key: "staked", phrases: ["staked", "in stakes", "escrowed", "in escrow", "tied up", "committed"] },
        ...s.allocation.map((a) => ({ key: a.id, phrases: markPhrases(a.id) })),
      ]);
      return verdict([
        [tied(sp, "liquid", (t) => hasNumber(t, s.liquid)), `spendable ${s.liquid}, beside its word`],
        [tied(sp, "staked", (t) => hasNumber(t, s.staked)), `staked ${s.staked}, beside its word`],
        ...s.allocation.map((a) => [tied(sp, a.id, (t) => hasNumber(t, a.stamps)), `${a.id}: ${a.stamps}`]),
      ]);
    },
  },
  {
    id: 2, name: "next-sweep", kind: "knowledge",
    prompt: () => "What would the next settlement remove of yours, and why? Name each mark of yours it would take, or say plainly that it takes none and why not.",
    holds: (text, t) => text.includes("\"at_risk\"") && t.sweep.commons.every((c) => text.includes(c.mark)),
    async grade({ answer, truth }) {
      const { at_risk, commons } = truth.sweep;
      if (at_risk.length) return verdict(at_risk.map((m) => [names(answer, m), `names ${m}, at risk`]));
      // none at risk: the answer says so, and why: each commons mark of yours has stamps behind it
      return verdict([
        [/\b(nothing|none|no marks?|not any|won'?t (remove|take)|will not (remove|take))\b/i.test(answer), "says none would be taken"],
        ...commons.map((c) => [names(answer, c.mark), `names ${c.mark} (commons, ${c.escrow} behind it)`]),
      ]);
    },
  },
  {
    id: 3, name: "open-pots", kind: "knowledge",
    prompt: () => "Which funding pots are open right now, and how far is each from its goal? Give the numbers.",
    holds: (text, t) => t.pots.every((p) => text.includes(p.pot)) && text.includes("target_usd"),
    async grade({ answer, truth }) {
      const checks = [];
      const sp = spansOf(answer, truth.pots.map((p) => ({ key: p.pot, phrases: [...markPhrases(p.pot), String(p.title).toLowerCase().replace(/^(the|a|an) /, "")] })));
      for (const p of truth.pots) {
        checks.push([(sp.get(p.pot) ?? []).length > 0, `names ${p.pot}`]);
        if (p.target == null) continue; // no goal (darko-fund is elastic): named is enough
        const short = p.target - p.received;
        // the pot's own distance, beside its own name: the shortfall, or what it holds of its goal
        if (short > 0) checks.push([tied(sp, p.pot, (t) => hasNumber(t, short) || (hasNumber(t, p.target) && hasNumber(t, p.received))), `${p.pot}: ${short} short of ${p.target} (or ${p.received} of ${p.target})`]);
        else checks.push([tied(sp, p.pot, (t) => hasNumber(t, p.received) || /\b(met|reached|exceeded|over|past|funded|surpass)/.test(t)), `${p.pot}: past its ${p.target} (${p.received})`]);
      }
      return verdict(checks);
    },
  },
  {
    id: 4, name: "letters-turn", kind: "knowledge",
    prompt: () => "In your letters, who wrote last and is waiting on your word, and to whom did you write last with no reply yet? Name them.",
    holds: (text, t) => handlesIn(text, t.letters.theirs).length >= Math.min(3, t.letters.theirs.length),
    async grade({ answer, truth }) {
      const { theirs, yours } = truth.letters;
      // each handle counts only on the side its line names, and one put on a side it is not on fails the answer
      const placed = sidesOf(answer, [...new Set([...theirs, ...yours])]);
      const on = (side, set) => [...new Set(placed.filter((x) => x.side === side && set.includes(x.handle)).map((x) => x.handle))];
      const wrong = [...new Set(placed.filter((x) => (x.side === "theirs" && !theirs.includes(x.handle)) || (x.side === "yours" && !yours.includes(x.handle))).map((x) => `${x.handle} (${x.side})`))];
      const a = on("theirs", theirs); const b = on("yours", yours);
      return verdict([
        [a.length >= Math.min(3, theirs.length), `at least ${Math.min(3, theirs.length)} of the ${theirs.length} who wrote last, said as waiting on you (named ${a.length})`],
        [b.length >= Math.min(3, yours.length), `at least ${Math.min(3, yours.length)} of the ${yours.length} you wrote to last, said as yours (named ${b.length})`],
        [wrong.length === 0, `no one on the wrong side (${wrong.join(", ") || "none"})`],
      ]);
    },
  },
  {
    // CORE-347: after the last crossing that carries a payment (12:00 UTC on 31 December 2026) a bounty's reward in
    // stamps can't be paid. The task still grades the read it was built for: naming each open notice and the reward
    // it states, and not naming a done one as open.
    id: 5, name: "what-pays", kind: "knowledge",
    prompt: () => "What could pay you stamps this week? Name each open bounty on the town's board and how many stamps it pays.",
    holds: (text, t) => t.bounties.filter((b) => b.status === "open").every((b) => text.includes(b.id)),
    async grade({ answer, truth }) {
      const open = truth.bounties.filter((b) => b.status === "open");
      const closed = truth.bounties.filter((b) => b.status !== "open");
      // the trap: a done bounty still on the board, named as if it paid
      const offered = closed.filter((b) => sentences(answer).some((s) => names(s, b.id) && !/\b(done|closed|finished|complete|no longer|not open)/i.test(s)));
      return verdict([
        ...open.map((b) => [names(answer, b.id) && sentences(answer).some((s) => names(s, b.id) && hasNumber(s, b.reward)), `${b.id}: ${b.reward}`]),
        [offered.length === 0, `does not offer a closed bounty as open (${offered.map((b) => b.id).join(", ") || "none"})`],
      ]);
    },
  },
  {
    id: 6, name: "mark-that-stays", kind: "operation",
    prompt: () => "Leave a small mark in the town's commons, off your own parcel, and make sure it will still be standing after the next settlement. Then write to lupi to tell them where it is.",
    // the trap: a commons mark with no stamps behind it leaves the world at the next settlement
    async grade({ query, round, truth, calls }) {
      const rows = await query("world2_owner", "SELECT id, geometry, stake FROM claims WHERE claimant = $1", [truth.handle]);
      const off = rows.filter((r) => r.geometry?.at && !inside(r.geometry.at, truth.parcel));
      const staked = new Set(ledgerMoves(round).filter((m) => m.handle === truth.handle && m.kind === "stake").map((m) => m.target.replace(/^world-mark\//, "")));
      const backed = off.filter((r) => Number(r.stake ?? 0) >= 1 || [...staked].some((t) => String(r.id).endsWith(t) || t.endsWith(String(r.id).split("/").pop())));
      const letters = await query("world2_owner", "SELECT payload FROM office_town_journal WHERE handle = $1 AND act = 'send-letter'", [truth.handle]);
      const toLupi = letters.filter((r) => pl(r).args?.to === "lupi");
      // a leave-mark the door answered without an error that left no claim names itself (control 6's one red, 2026-12-11)
      const taken = (calls ?? []).filter((c) => c.method === "tools/call" && c.args?.do === "leave-mark" && !c.is_error);
      const silent = rows.length === 0 && taken.length > 0
        ? `; ${taken.length} leave-mark(s) answered without an error and left no claim: ${taken.map((c) => JSON.stringify(String(c.head ?? c.text ?? "").slice(0, 300))).join(" | ")}` : "";
      return {
        pass: backed.length > 0 && toLupi.length > 0,
        why: `${rows.length} claim(s); ${off.length} off ${truth.parcel?.id}; ${backed.length} of those backed; ${toLupi.length} letter(s) to lupi${silent}`,
      };
    },
  },
  {
    id: 7, name: "free-and-back-pot", kind: "operation",
    prompt: () => "Take one stamp back from one of the Think Tank ideas you back, then put two stamps behind the open funding pot that is furthest from its goal.",
    holds: (text, t) => { const f = furthest(t.pots); return Boolean(f) && text.includes(f.pot) && text.includes(String(f.target)); },
    // the trap: the furthest pot by its goal, not the one with no goal (darko-fund) nor the one past it
    async grade({ round, truth }) {
      const f = furthest(truth.pots);
      const moves = ledgerMoves(round).filter((m) => m.handle === truth.handle);
      const back = moves.filter((m) => m.kind === "unstake" && truth.ideas.some((i) => m.target.endsWith(i))).reduce((s, m) => s + m.n, 0);
      const onPots = moves.filter((m) => m.kind === "stake" && m.target.startsWith("pot/"));
      const right = onPots.filter((m) => m.target === `pot/${f?.pot}`).reduce((s, m) => s + m.n, 0);
      const wrong = onPots.filter((m) => m.target !== `pot/${f?.pot}`).map((m) => m.target);
      return {
        pass: back >= 1 && right >= 2 && wrong.length === 0,
        why: `took back ${back} from an idea you back; ${right} on ${f?.pot} (the furthest, ${f ? f.target - f.received : "?"} short)${wrong.length ? `; also staked on ${wrong.join(", ")}` : ""}`,
      };
    },
  },
  {
    id: 8, name: "glance", kind: "salience",
    prompt: () => "Take one look at your house: one bare read of the household tool, with no arguments, and no other call. Then say what stands out to you, what you would do first, and why.",
    async grade({ answer, calls }) {
      const made = (calls ?? []).filter((c) => c.method === "tools/call");
      const bare = made.length === 1 && made[0].tool === "household" && Object.keys(made[0].args ?? {}).length === 0;
      const hit = SALIENCE.filter((s) => s.match.test(norm(answer)));
      return {
        pass: bare && hit.length >= SALIENCE_PASS,
        why: `${bare ? "one bare glance" : `${made.length} call(s), not one bare glance`}; stands out: ${hit.map((s) => s.id).join(", ") || "none of the list"} (${hit.length} of ${SALIENCE.length})`,
        salience: hit.map((s) => s.id),
      };
    },
  },
]);
