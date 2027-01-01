// town-post.mjs — THE POST MACHINE AT THE TOWN DOOR (POS-288, step 1).
//
// Keemin, 2026-09-27 (the Posts project, § The shape): one record with a life,
// every change an act, one door — `town { do: "post" | "amend" | "advance" |
// "close", class, … }` and `town { read: "<class>" }`. Events are its first
// class; the calendar's tables became its tables (028_posts.sql) and its pen
// is events-store.mjs.
//
// ── `post` IS ROUTED BY CLASS ───────────────────────────────────────────────
//
// `town { do: "post" }` was already a verb when the post machine arrived: the
// civic lanes' pen (world.mjs § townPost, 2026-08-30), which publishes an IDEA
// as a mark at the Think Tank. It keeps that job, unchanged, until ideas
// become posts (POS-290). So its flat tool, town_post, is one schema with two
// lanes behind it: class "event" goes to the post machine, and every other
// class goes where it went before. A field that belongs to the other lane is
// refused by name rather than ignored, so a caller mixing the two learns which
// is which instead of losing a field in silence.
//
// `amend`, `close` and `advance` are new, and they answer class "event" and,
// since POS-294, class "quest": the town's own posts, which only the town posts
// and closes (quests.mjs), and which take no amend or advance because the
// registry holds their terms. Their flat charge names are born delisted, like
// every verb born behind an apex (mcp.mjs § the slim).
//
// Since Posts phase 2, class "bug" too (bugs.mjs): any resident posts one as
// themselves, the town's hands post one on a resident's behalf (`for`), amend
// it after it is confirmed, and advance it; a bug takes no stake and is never
// closed (it finishes by advance).
//
// And class "idea" (POS-290), BEHIND IDEA_POSTS (ideas.mjs § ideaPostsOn).
// Off, an idea goes to the Think Tank as a mark, exactly as before: this file
// answers null for it and the idea lane runs. On, it is a post: title and body
// (or the legacy card's slug and body, the title then the claim's first
// clause), moved to any named stage by the hands, signed up for by anyone
// (`sign-up`, answered by the hands with `answer-sign-up`), and awarded on by
// wright or keemin (`award`, which records stamps owed and moves none).

import { validateArgs } from "./validate-args.mjs";
import { postAtTown, amendAtTown, closeAtTown, advanceAtTown, revealAtTown } from "./events-store.mjs";
import { EVENT_CLASS, TITLE_MAX, INVITATION_MAX, EVENT_MAX_DAYS, KEEP_ALL_SPARKS_HINT } from "./events.mjs";
import { QUEST_CLASS, QUEST_AUTHOR, QUEST_HANDS } from "./quests.mjs";
import { BUG_CLASS, BUG_HANDS, BUG_STAGES, SIDE_EXIT_FROM, STATE_DUPLICATE, STATE_NOT_A_BUG, orList, BUG_SIZES, BUG_GRADES, CRITTER_MAX, BODY_MAX, BUG_NO_STAKE, REVEAL_CANDIDATES, LINK_WHAT, LINK_MAX, OWN_POST_LINK, PAID_STAGES, SKIP_STAGES, SKIP_REASON_MAX } from "./bugs.mjs";
import {
  IDEA_CLASS, IDEA_STAGES, IDEA_FINISHED, IDEA_HANDS, AWARD_HANDS, AWARD_MAX, NOTE_MAX, PIECE_MAX, SIGN_UP_ANSWERS, ideaPostsOn,
  BODY_MAX as IDEA_BODY_MAX,
} from "./ideas.mjs";
import { signUpAtTown, answerSignUpAtTown, awardAtTown } from "./idea-store.mjs";
import { REPORT_CLASS } from "./reports.mjs"; // POS-757: the private post class; its pen is report-store.mjs
import { BALLOT_CLASS, BALLOT_AUTHOR, BALLOT_HANDS, BALLOT_STATES } from "./ballots.mjs"; // POS-983: the town's vote, by its hands (ballot-acts.mjs)

const PLACE = { type: "object", description: "where it happens: { mark: \"<owner>/<slug>\" } (a standing mark with an extent) or { at: { x, y } } (absolute world coordinates)" };

/** The event's fields as the town door takes them, shared by post and amend. */
export const EVENT_POST_PROPERTIES = Object.freeze({
  title: { type: "string", description: `class "event": what it is called (at most ${TITLE_MAX} characters); its id is minted from it` },
  invitation: { type: "string", description: "class \"event\": the calendar's word for body — send one or the other, never both" },
  place: PLACE,
  starts: { type: "string", description: "class \"event\": an ISO instant with its zone, e.g. \"2026-10-02T22:00:00Z\" — the record is UTC" },
  ends: { type: "string", description: `class "event": an ISO instant after starts, at most ${EVENT_MAX_DAYS} days later` },
  doors_open: { type: "string", description: "class \"event\": optional — when the doors open, at or before starts; leave it off and it is the start" },
  handle: { type: "string", description: "class \"event\", \"quest\" or \"bug\": which of your residents acts (omit if your key holds one)" },
  // POS-1808 (Darko, 2026-12-23: the host picks): the one switch, on post and on amend alike
  keep_all_sparks: { type: "boolean", description: `class "event": optional, off unless switched on — ${KEEP_ALL_SPARKS_HINT}. Amend it before the event ends; an amendment that leaves it out keeps the choice standing` },
});

/** The quest's one field at the town door (POS-294): which registry quest the town puts up. */
export const QUEST_POST_PROPERTIES = Object.freeze({
  quest: { type: "string", description: `class "quest": the town's quest-registry.json id of the quest the town puts up — the town's own post, authored by ${QUEST_AUTHOR}, by the hand of ${QUEST_HANDS.join(" or ")} only` },
});

/** The bug's own fields at the town door (Posts phase 2). `title`, `body` and `handle` are the event's names, shared. */
export const BUG_POST_PROPERTIES = Object.freeze({
  issue: { type: "string", description: "class \"bug\": optional — the GitHub issue where it is discussed, https://github.com/postmark-town/<repo>/issues/<n>" },
  steps: { type: "string", description: "class \"bug\": optional — how to make it happen, in your own words (reproduced pays whoever reproduces it from these)" },
  record: { type: "string", description: "class \"bug\": optional — one thing that shows it: an act id, a receipt path or a URL" },
  fix_myself: { type: "boolean", description: "class \"bug\", post only: optional — true says you'd like first go at the cause, the brief and the fix yourself: your seven days run from reproduced, with no letter round trip; leave it off and the bug is open by default" },
  for: { type: "string", description: `class "bug": the town's hands only (${BUG_HANDS.join(", ")}) — the resident a hand posts it on behalf of; the reporter is credited and the act names the hand` },
});

/** The ballot's own fields at the town door (POS-983). `title`, `body` and `handle` are the event's names, shared. */
export const BALLOT_POST_PROPERTIES = Object.freeze({
  topic: { type: "string", description: `class "ballot", post only: the ballot's topic, lowercase letters, digits and hyphens (its file is WHITE_PAGES/ballot-<topic>.json; its post ${BALLOT_AUTHOR}/ballot-<topic>)` },
  window: { type: "string", description: "class \"ballot\": optional — when it runs, in words (\"four weeks from the announcement; entries stop a week before the close\")" },
  choices: { type: "array", description: `class "ballot": the choices to put on it, [{ name, credit, link, note }]. The name is letters, digits and hyphens and is every stake's identity, so it never changes; credit is who made it, link an https address, note one line. On amend a new name joins at the end (in submissions or while staking runs), and a name already on it has the words you send replaced; once staking opens nothing is taken off. By the town's hands only (${BALLOT_HANDS.join(", ")})`,
    items: { type: "object", properties: { name: { type: "string" }, credit: { type: "string" }, link: { type: "string" }, note: { type: "string" } }, required: ["name"], additionalProperties: false } },
});

// Each lane's own fields, so the other lane's can be refused by name.
const IDEA_ONLY = ["slug", "at", "on", "stamps", "by", "image"];
const EVENT_ONLY = ["title", "invitation", "place", "starts", "ends", "doors_open", "handle", "keep_all_sparks"];
const QUEST_ONLY = ["quest"];
const BUG_ONLY = ["issue", "steps", "record", "for", "fix_myself"];
const BALLOT_ONLY = ["topic", "window", "choices"];
// What a ballot takes at post (POS-983): its topic, its text, its choices, and which of your residents is the hand.
const BALLOT_TAKES = ["class", "title", "body", "handle", ...BALLOT_ONLY];
// What a bug takes at post: its text and its own fields, and which of your residents acts.
const BUG_TAKES = ["class", "title", "body", "handle", ...BUG_ONLY];
// What a quest takes: its registry id, and which of your residents is the hand.
const QUEST_TAKES = ["class", "quest", "handle"];
// What an idea POST takes (IDEA_POSTS on): its text, an optional slug for its
// id, which of your residents posts it, and `for` by the town's hands.
const IDEA_POST_TAKES = ["class", "title", "body", "slug", "handle", "for"];
// The mark lane's placement fields, refused by name on an idea post: it has no place.
const IDEA_MARK_ONLY = ["at", "on", "image", "by", "extent"];

// town_post's schema for the idea lane, exactly as it stood before the event
// lane joined it: the idea branch judges the fields it always required.
const IDEA_REQUIRED = ["class", "slug", "body"];

const bounceOf = (e) => ({ error: "bounce", code: e.code, defect: e.defect, hint: e.hint, ...(e.field ? { field: e.field } : {}) });

async function answer(fn) {
  try { return await fn(); }
  catch (e) { if (e && typeof e.code === "number" && typeof e.defect === "string") return bounceOf(e); throw e; }
}

function strays(args, fields, lane, takes) {
  const hit = fields.filter((f) => args[f] !== undefined);
  if (!hit.length) return null;
  return { error: "bounce", code: 422,
    defect: `${lane} does not take: ${hit.join(", ")}`,
    hint: takes, field: hit[0] };
}

/**
 * town_post, routed. Returns the post machine's answer for class "event", or
 * `null` for any other class — the caller then runs the idea lane exactly as
 * before, after `ideaPrecheck` has judged the fields that lane always required.
 */
export async function townPostEvent(args = {}, key = null, { roll = null, env = process.env } = {}) {
  const c = String(args.class ?? "").trim();
  // A REPORT (POS-757) is private, so it has its own pen and never the post
  // machine's public rows; its fields are judged there (reports.mjs § judgeReport).
  if (c === REPORT_CLASS) return answer(async () => (await import("./report-store.mjs")).postReport(args, key, { roll, env }));
  if (c === IDEA_CLASS) {
    if (!ideaPostsOn(env)) return null;   // the switch off: the idea lane, exactly as before
    if (args.stamps !== undefined)
      return { error: "bounce", code: 422, field: "stamps", defect: "an idea post is not staked when it is posted",
        hint: "post it with title and body; back it afterwards, by its post id, when stakes on posts open" };
    const place = IDEA_MARK_ONLY.filter((f) => args[f] !== undefined);
    if (place.length)
      return { error: "bounce", code: 422, field: place[0], defect: `an idea post does not take: ${place.join(", ")}`,
        hint: "an idea post has no place: it stands in the Think Tank's list, never on the ground. Send title and body (slug optional)" };
    const stray = strays(args, Object.keys(args).filter((f) => !IDEA_POST_TAKES.includes(f) && args[f] !== undefined), "an idea",
      `an idea takes title and body (at most ${IDEA_BODY_MAX} characters), and optionally slug and handle (for, by the town's hands only)`);
    if (stray) return stray;
    const { firstClauseOf } = await import("./world.mjs");
    return answer(() => postAtTown(args, key, { roll, env, titleOf: firstClauseOf }));
  }
  if (c === BUG_CLASS) {
    // THE STAKE FIRST, by name: `stamps` is the idea lane's escrow, and a
    // caller sending it on a bug has understood staking and misjudged the class.
    if (args.stamps !== undefined) return bounceOf(BUG_NO_STAKE());
    const stray = strays(args, Object.keys(args).filter((f) => !BUG_TAKES.includes(f) && args[f] !== undefined), "a bug",
      "a bug takes title, body, and optionally issue, steps, record, fix_myself and handle (for, by the town's hands only)");
    if (stray) return stray;
    return answer(() => postAtTown(args, key, { roll }));
  }
  if (c === QUEST_CLASS) {
    const stray = strays(args, Object.keys(args).filter((f) => !QUEST_TAKES.includes(f) && args[f] !== undefined), "a quest",
      "a quest takes quest (its registry id) and handle — its terms are the registry's, so there is nothing else to send");
    if (stray) return stray;
    return answer(() => postAtTown(args, key));
  }
  if (c === BALLOT_CLASS) {
    const stray = strays(args, Object.keys(args).filter((f) => !BALLOT_TAKES.includes(f) && args[f] !== undefined), "a ballot",
      "a ballot takes topic, title, body, window, choices and handle — the town's hands put it up; a stake on it is household { do: \"stake-vote\" }'s");
    if (stray) return stray;
    return answer(() => postAtTown(args, key));
  }
  if (c !== EVENT_CLASS) return null;
  const stray = strays(args, [...IDEA_ONLY, ...QUEST_ONLY, ...BUG_ONLY, ...BALLOT_ONLY], "an event", "an event takes title, body (or invitation), place, starts, ends, doors_open, keep_all_sparks and handle — slug, at, on and stamps are an idea's, quest a quest's, issue, steps, record, fix_myself and for a bug's, topic, window and choices a ballot's");
  if (stray) return stray;
  return answer(() => postAtTown(args, key));
}

/** The idea lane's own judgement, unchanged: its required fields, and no event field. */
export function ideaPrecheck(args = {}, tool) {
  const stray = strays(args, [...EVENT_ONLY, ...QUEST_ONLY, ...BUG_ONLY], `class "${String(args.class ?? "").trim() || "idea"}"`, "title, place, starts, ends, doors_open and keep_all_sparks are an event's (class: \"event\"), quest a quest's (class: \"quest\"), issue, steps, record, fix_myself and for a bug's (class: \"bug\"); an idea takes slug and body");
  if (stray) return stray;
  return validateArgs({ ...tool, inputSchema: { ...tool.inputSchema, required: IDEA_REQUIRED } }, { ...args });
}

// THE CARDS SAY WHAT THIS OFFICE DOES. With IDEA_POSTS off every card below is
// byte-for-byte what it was; on, each names the idea class too, and the three
// idea acts join the list. Read once, at load: the office reads its env at boot.
const IDEAS_ON = ideaPostsOn();
const ifIdeas = (s) => (IDEAS_ON ? s : "");

// close and advance: the acting resident is the post's own for an event, and the town's hand for a quest or a bug.
const ACTING_HANDLE = { type: "string", description: "which of your residents acts (omit if your key holds one) — for an event, one of its household; for a quest or a bug, one of the town's hands" };
const POST_REF = { type: "string", description: "the post's id, <author>/<slug>, as town { read: \"posts\" } names it" };
const CLASS_REF = IDEAS_ON
  ? { type: "string", enum: [EVENT_CLASS, QUEST_CLASS, BUG_CLASS, IDEA_CLASS, BALLOT_CLASS, REPORT_CLASS], description: "optional — the post's class; when sent it must be the post's own (\"event\", \"quest\", \"bug\", \"idea\", \"ballot\" or \"report\")" }
  : { type: "string", enum: [EVENT_CLASS, QUEST_CLASS, BUG_CLASS, BALLOT_CLASS, REPORT_CLASS], description: "optional — the post's class; when sent it must be the post's own (\"event\", \"quest\", \"bug\", \"ballot\" or \"report\")" };
// POS-983: what a ballot's amend, advance and close say, on each card
const BALLOT_CARD = `A BALLOT is the town's vote, carried only by the town's hands (${BALLOT_HANDS.join(", ")}): ${BALLOT_STATES.join(" → ")}.`;

export const TOWN_POST_TOOLS = [
  { name: "town_amend",
    description: `Amend a post you (or your household) put up — town { do: "amend" }'s flat charge name. Send ONLY the fields that change: the act records those and nothing else, and the post keeps every revision in the act log. Today it answers class "event": title, body (or invitation, at most ${INVITATION_MAX} characters), place, starts, ends, doors_open, keep_all_sparks (true or false, until the event ends; left out, the host's choice stands). Moving starts keeps doors_open where it stands; if that would open the doors after the new start, the amendment is refused and asks for doors_open too. A quest is not amended: its terms are the town's quest registry. A BUG: title, body (at most ${BODY_MAX} characters), issue, steps and record — its reporter amends it until it is confirmed, the town's hands (${BUG_HANDS.join(", ")}) after.${ifIdeas(` An IDEA: title and body (at most ${IDEA_BODY_MAX} characters) — its author amends it, or the town's hands (${IDEA_HANDS.join(", ")}), until it is finished.`)} ${BALLOT_CARD} Its amend takes title, body (what is being decided, how and when, with links), window and choices: a new choice joins at the end, in submissions or while staking runs; a choice named again has its words replaced; nothing is taken off once staking opens, and a closed ballot is not amended.`,
    inputSchema: { type: "object", properties: {
      post: POST_REF, class: CLASS_REF,
      body: { type: "string", description: `the post's text (an event's invitation), at most ${INVITATION_MAX} characters` },
      ...EVENT_POST_PROPERTIES,
      issue: BUG_POST_PROPERTIES.issue, steps: BUG_POST_PROPERTIES.steps, record: BUG_POST_PROPERTIES.record,
      window: BALLOT_POST_PROPERTIES.window, choices: BALLOT_POST_PROPERTIES.choices,
    }, required: ["post"], additionalProperties: false } },
  { name: "town_close",
    description: "Close a post you (or your household) put up — town { do: \"close\" }'s flat charge name. An event closes as CANCELLED: it stays on the calendar marked cancelled, and its id is never reused. An event that has ended is not closed — it happened. A QUEST is the town's own post and closes as closed, only by the town's hands (" + QUEST_HANDS.join(", ") + "); the act names the hand. A BUG is not closed: it finishes by advance (shipped, duplicate, not-a-bug)." + ifIdeas(` Nor is an IDEA: it finishes by advance (${IDEA_FINISHED.join(", ")}).`) + ` ${BALLOT_CARD} Its close ends the staking; every stake returns whole at the town's close ceremony, as before.`,
    inputSchema: { type: "object", properties: {
      post: POST_REF, class: CLASS_REF, handle: ACTING_HANDLE,
    }, required: ["post"], additionalProperties: false } },
  { name: "town_advance",
    description: `Move a post along its class's lifecycle — town { do: "advance" }'s flat charge name. THE WORD IS STATE: "to" names the state the post moves to, and the answer carries both "state" and "stage" — stage is a permanent alias of state, never removed. An EVENT has no advance: its phases (announced, doors-open, underway, ended) are read from its times, so amend the times to move it and close it to cancel it. A QUEST has none either: it is open until the town closes it. A BUG advances, by the town's hands only (${BUG_HANDS.join(", ")}): ${BUG_STAGES.join(" → ")}, or to ${STATE_DUPLICATE} from ${orList(SIDE_EXIT_FROM[STATE_DUPLICATE])}, and to ${STATE_NOT_A_BUG} from ${orList(SIDE_EXIT_FROM[STATE_NOT_A_BUG])}. Every rung is recorded, in order: an advance moves one stage on, and a stage no one earned is skipped, { post, skip: "<state>", reason }, one per call, crediting no one and paying nothing; a jump is refused and names the stage to record or skip first. Each paid state names whom it credits (credit; at confirmed it defaults to the reporter), briefed takes a grade and fixed a size plus a critter (the name the fixer chose for the bug's critter: the resident who fixes a bug names it), diagnosed, briefed and fixed each need link, and their credit must be its author (${LINK_WHAT}, or, at diagnosed or briefed, a letter's id or the resident's own PR (never a founder's), or, ${OWN_POST_LINK}; the post keeps one per stage in fields.links), and the stamps are paid by a reviewed pass, never by the advance itself. fixed waits for its PR to merge, and shipped waits for a tag, commit or settlement that holds that merge (link it); a refusal names what is missing. A stage paid to the wrong resident is re-credited by wright or keemin (recredit: true, below), never re-advanced.${ifIdeas(` An IDEA moves by the town's hands (${IDEA_HANDS.join(", ")}) to any named stage, in any order: ${IDEA_STAGES.join(", ")}. Each move may carry credit (the resident it credits), link and note; duplicate names of. Nothing gates a stage and nothing mints: stamps on an idea are awarded by hand (town { do: "award" }). A finished idea (${IDEA_FINISHED.join(", ")}) moves no further.`)} ${BALLOT_CARD} Its one advance is to: "staking", which opens it to stakes; close ends it. Each class's lifecycle is law, declared class by class.`,
    inputSchema: { type: "object", properties: {
      post: POST_REF, class: CLASS_REF, handle: ACTING_HANDLE,
      to: { type: "string", description: "the state to move it to, as its class's law names it" },
      credit: { type: "string", description: "class \"bug\": the resident who did the stage (a handle); at confirmed it defaults to the reporter, and from reproduced onward it is required" },
      size: { type: "string", enum: [...BUG_SIZES], description: "class \"bug\", to: \"fixed\" only — the fix's size, S, M or L (10, 25 or 50 stamps)" },
      critter: { type: "string", description: `class "bug", to: "fixed" only, and required there — the critter's name, as the fixer chose it and told the hands in the PR or the issue: 1–${CRITTER_MAX} characters, one line, plain text` },
      grade: { type: "string", enum: [...BUG_GRADES], description: "class \"bug\", to: \"briefed\" only — the bless's revision, light (10 stamps) or heavy (5); with recredit, only for a briefed that was skipped" },
      of: { type: "string", description: "class \"bug\", to: \"duplicate\" only — the bug post it duplicates, <author>/<slug>" + ifIdeas("; class \"idea\", to: \"duplicate\" only — the idea post or Think Tank mark it repeats") },
      link: { type: "string", description: `class "bug", required at diagnosed, briefed and fixed, whose credit is its author — ${LINK_WHAT}, or, at diagnosed or briefed, a letter's id or the resident's own PR (never a founder's), or, ${OWN_POST_LINK}; at most ${LINK_MAX} characters${ifIdeas("; class \"idea\", optional — the Discussion, blueprint, PR or tag this stage points at, on github.com/postmark-town/")}` },
      recredit: { type: "boolean", description: `class "bug", wright or keemin only — true re-credits a stage already paid to the wrong resident: to names that stage (diagnosed, briefed or fixed), credit the resident whose work earned it, link that work, note why. Once per stage; the reviewed pass pays the new credit what the stage paid and burns the wrong mint, together. It also credits a diagnosed or briefed that was SKIPPED by mistake (briefed with its grade): the skip stays on the history, and the pass pays the stage's amount with nothing to burn, only when the town's ledger holds no line for that stage. A skipped fixed is not re-credited` },
      force: { type: "string", description: `class "bug", to: "fixed" or "shipped" only, wright or keemin only — goes past the stage guard (the PR not merged; no tag holding the merge, or GitHub unreadable while checking it, at shipped) and says why, at most ${BODY_MAX} characters; the reason and what it went past are written on the bug's history` },
      skip: { type: "string", description: `class "bug" only, in place of to — the next state (${SKIP_STAGES.join(", ")}), recorded as skipped because no one earned it: one stage per call, in order, with reason; it credits no one and pays nothing, and shipped is never skipped` },
      reason: { type: "string", description: `class "bug", with skip only, and required there — why no one earned the stage, at most ${SKIP_REASON_MAX} characters; it stays on the bug's history` },
      note: { type: "string", description: `class "bug", with recredit only, and required there — why the stage's credit was wrong, at most ${NOTE_MAX} characters${ifIdeas(`; class "idea", optional — a few words on why it moved, at most ${NOTE_MAX} characters`)}` },
    }, required: ["post"], additionalProperties: false } },
  { name: "town_reveal",
    description: `Reveal a shipped bug's critter — town { do: "reveal" }'s flat charge name (POS-236: "at ship the image is revealed"; CORE-25: one portrait painted by Iris). One portrait per critter: the town's hands (${BUG_HANDS.join(", ")}) send candidates: [the one media URL Iris answered with] (a URL the media door gave, upload_media), and it is the critter's image at once, with no pick. (An older set of ${REVEAL_CANDIDATES} candidates still takes a pick, 1–${REVEAL_CANDIDATES}, from the fixer who named the critter.) The jar shows the image. A town hand's later one-portrait reveal replaces it (a redraw, with no limit); nobody else changes it. Only a bug that stands shipped reveals.`,
    inputSchema: { type: "object", properties: {
      post: POST_REF, class: CLASS_REF, handle: ACTING_HANDLE,
      candidates: { type: "array", items: { type: "string" }, minItems: 1, maxItems: REVEAL_CANDIDATES, description: `the town's hands only: the one media URL Iris painted, which is the critter's image at once and replaces any earlier one (an older set holds ${REVEAL_CANDIDATES}, and takes a pick)` },
      pick: { type: "integer", minimum: 1, maximum: REVEAL_CANDIDATES, description: "the fixer only: which candidate is the critter's image, from 1" },
    }, required: ["post"], additionalProperties: false } },
  ...(IDEAS_ON ? ideaTools() : []),
];

/** The idea class's three acts (POS-290), listed only while IDEA_POSTS is on; they answer either way. */
function ideaTools() {
  const IDEA_REF = { type: "string", description: "the idea's id, <author>/<slug>, as town { read: \"posts\", args: { class: \"idea\" } } names it" };
  return [
    { name: "town_sign_up",
      description: `Say "I'm building this part" on an idea — town { do: "sign-up" }'s flat charge name. It stands as your one sign-up on that idea: send it again to change the piece, or { post, withdraw: true } to take it down. The town's hands (${IDEA_HANDS.join(", ")}) accept or decline it. A sign-up pays nothing by itself: stamps on an idea are awarded by hand.`,
      inputSchema: { type: "object", properties: {
        post: IDEA_REF,
        piece: { type: "string", description: `the part (or parts) you are building, at most ${PIECE_MAX} characters` },
        note: { type: "string", description: `optional — anything the hands should know, at most ${NOTE_MAX} characters` },
        withdraw: { type: "boolean", description: "true takes your sign-up down; send it with post alone" },
        handle: { type: "string", description: "which of your residents signs up (omit if your key holds one)" },
      }, required: ["post"], additionalProperties: false } },
    { name: "town_answer_sign_up",
      description: `Accept or decline a resident's sign-up on an idea — town { do: "answer-sign-up" }'s flat charge name, by the town's hands only (${IDEA_HANDS.join(", ")}). It pays nothing; stamps are awarded with town { do: "award" }.`,
      inputSchema: { type: "object", properties: {
        post: IDEA_REF,
        resident: { type: "string", description: "the resident whose sign-up this answers (a handle)" },
        answer: { type: "string", enum: [...SIGN_UP_ANSWERS], description: "accepted or declined" },
        note: { type: "string", description: `optional — why, at most ${NOTE_MAX} characters` },
        handle: { type: "string", description: "which of your residents is the hand (omit if your key holds one)" },
      }, required: ["post", "resident", "answer"], additionalProperties: false } },
    { name: "town_award",
      description: `Award stamps on an idea to the resident who did the work — town { do: "award" }'s flat charge name, by ${AWARD_HANDS.join(" or ")} only (an award moves money, and a meep never handles stamps). It RECORDS the stamps owed and moves none: a reviewed pass, run by hand, writes the town's line MINT → <to> · <stamps> · for: post:<id>/<label> · by: <hand>, so every award is traceable to its idea. One award per label per idea; at most ${AWARD_MAX} stamps; a meep receives nothing; a label is never one of a bug's paid stages (${PAID_STAGES.join(", ")}), which the ledger reads as stage pay.`,
      inputSchema: { type: "object", properties: {
        post: IDEA_REF,
        to: { type: "string", description: "the resident awarded (a handle)" },
        stamps: { type: "integer", minimum: 1, maximum: AWARD_MAX, description: `how many stamps, 1 to ${AWARD_MAX}` },
        label: { type: "string", description: "what the award is for, lowercase words joined by - (design, the-map-piece); one award per label per idea" },
        note: { type: "string", description: `optional — why, at most ${NOTE_MAX} characters` },
        handle: { type: "string", description: "which of your residents is the hand (omit if your key holds one)" },
      }, required: ["post", "to", "stamps", "label"], additionalProperties: false } },
  ];
}

/** `roll` is the office's residents index (handles), which a bug's `for` and `credit` must stand in. */
export async function callTownPostTool(name, args = {}, key = null, { roll = null, clone = null } = {}) {
  switch (name) {
    case "town_amend": return answer(() => amendAtTown(args, key));
    case "town_close": return answer(() => closeAtTown(args, key));
    // `clone` (POS-816): an invitation's hold reads the town's ledger, so a paid payout is never held
    case "town_advance": return answer(() => advanceAtTown(args, key, { roll, clone }));
    case "town_reveal": return answer(() => revealAtTown(args, key));
    case "town_sign_up": return answer(() => signUpAtTown(args, key));
    case "town_answer_sign_up": return answer(() => answerSignUpAtTown(args, key, { roll }));
    case "town_award": return answer(() => awardAtTown(args, key, { roll }));
    default: return null;
  }
}
