// left-the-world.mjs — THE WORDS FOR A THING IN SOMEBODY'S HANDS THAT IS NOT IN THE WORLD (POS-1805). PURE.
//
// RULED (Darko, 2026-12-23, POS-1805/the-holder-keeps-it): when a thing leaves the World while somebody holds it, they
// keep it, "with its last words, until they let it go"; it fills none of their places, and letting it go costs nothing.
// Which things those are is held.mjs § leftTheWorld; the store's read of them is held-view.mjs § goneInHands. Every read
// and every refusal about one takes its words here, so no two doors can say different things about the same thing. It
// imports nothing: the pure readers take it as it is.
//
// TWO MARKS, EACH TRUE OF WHAT CARRIES IT. `left_the_world`: a published World had it, so it was there and it
// left. `not_in_the_world`: none ever did (a draft handed over before a draft was kept to its house); such a thing is
// never said to have left, or to have last words.

/** Why it left, by the door the store says it left by (`marks.retired_cause`, 076). */
const WHY = Object.freeze({
  "settlement-withdraw": "its maker withdrew it",
  "settlement-unpublish": "it had no stamps behind it, so a settlement let it go",
});

/**
 * One gone thing as its holder's household reads it: its name, its last published words, its mark, and why. `row` is what
 * the last World that had it said (held.mjs § LAST_WORLD_SQL), or `null` when the World never had it. `nameOf` is the town's rule for a mark no one named (world-find.mjs § prettyName).
 */
export function goneRow(id, row, nameOf = String) {
  const names = (row?.names ?? []).filter(Boolean);
  return { name: names.length === 1 ? names[0] : nameOf(id), body: row?.body ?? "", [row ? "left_the_world" : "not_in_the_world"]: true,
    why: !row ? `it is not in the World, and the town has no published words of it. ${String(id).split("/")[0]} made it, and can still publish it`
      : WHY[row.retired_cause] ?? "it is no longer in the World" };
}

/** The same thing as anybody else reads it (Jetto, 2026-12-27: the ruling gives the words to the holder): its name, and that it isn't in the World. */
export const goneToOthers = ({ body: _words, why: _why, ...row }) => ({ ...row, body: "" });

/** Is this row, or this close look, one of these things? */
export const isGone = (m) => m?.left_the_world === true || m?.not_in_the_world === true;

/**
 * HOW IT COMES BACK, to a holder of its maker's household (`yours_to_bring_back`, held-view.mjs § goneInHands). Letting it go is final for
 * everybody else, and never for them. ONE SENTENCE, FOR THE STATE IT IS IN (world2-claims.mjs § comingBackOf), since what helps in one is
 * refused in another: once the town has a version, a stamp is turned away and a second leaving meets the first. The state rides on the row
 * under `RETURNS`, a symbol, so it goes wherever the row is spread and never into an answer.
 */
export const RETURNS = Symbol("how it comes back");
const HOW = Object.freeze({
  waiting: () => "Your household made it, and a version of it is already waiting for the settlement. You don't need to do anything.",
  draft: () => "Your household made it, so it can come back: put a stamp behind your draft of it.",
  left: () => "Your household made it, so it can come back: leave it again.",
  // a key that doesn't act for the maker can't leave the maker's mark, so it is told who can
  leftToMaker: (id) => `Your household made it, so it can come back: ${String(id).split("/")[0]} can leave it again.`,
  // the state couldn't be read: words that are true in every one
  unread: () => "It can come back, because your household made it. If a version of it is already on the docket, the town is deciding that one, and nothing more is needed. If you have a draft of it, put a stamp behind that. If you have neither, leave it again.",
});
const comesBack = (id, gone) => (HOW[gone[RETURNS]] ?? HOW.unread)(id);

/** What its holder can do with one: keep it, or let it go, said to be for good wherever it is. */
export const keepOrLetGo = (id, gone) => `It's yours to keep${gone?.body ? ", with its last words" : ""}, or you can let it go, free${gone?.yours_to_bring_back ? "" : " and for good"}: world { do: "drop", args: { thing: "${id}" } }.${gone?.yours_to_bring_back ? ` ${comesBack(id, gone)}` : ""}`;

/** The line beside a list that holds any (`rows`: `{ id, ...goneRow }`): what each mark on it means and, in your own hands, how to let one go. `holder` when they are somebody else's hands. */
export function goneNote(rows = [], holder = null) {
  if (!rows.length) return null;
  const whose = holder ? `${holder}'s` : "your", until = holder ? `${holder} lets it go` : "you let it go";
  const says = [];
  if (rows.some((r) => r.left_the_world)) says.push(`left_the_world: true marks a thing that has left the World. It stays in ${whose} hands${holder ? "" : ", with its last words,"} until ${until}, and it fills none of ${whose} slots.${
    holder ? ` Its last words are for ${whose} household to read.` : ""}`);
  if (rows.some((r) => r.not_in_the_world)) says.push(`not_in_the_world: true marks a thing that is not in the World. It stays in ${whose} hands until ${until}, and it fills none of ${whose} slots.`);
  const ours = holder ? [] : rows.filter((r) => r.yours_to_bring_back), others = holder ? [] : rows.filter((r) => !r.yours_to_bring_back);
  if (others.length) says.push(`Letting it go is free, needs no ground, and is for good: world { do: "drop", args: { thing: "${others[0].id}" } }. It can't be set down, given, eaten, amended or staked on.`);
  // things in different states each get their own sentence, under their own names
  const back = new Map();
  for (const r of ours) back.set(comesBack(r.id, r), [...(back.get(comesBack(r.id, r)) ?? []), r.id]);
  if (ours.length) says.push(`yours_to_bring_back: true marks one your household made. Letting it go is free and needs no ground: world { do: "drop", args: { thing: "${ours[0].id}" } }. In your hands it can't be set down, given or eaten. ${[...back].map(([how, ids]) => (back.size > 1 ? `${ids.join(", ")}: ${how}` : how)).join(" ")}`);
  return says.join(" ");
}

/** The close look's own sentence about one: whose hands it is in and, to its holder's household (`gone.why`), why it isn't in the World. */
export const goneLook = (gone, holder) => `it is in ${holder}'s hands, and it stands nowhere: ${gone.why ?? (gone.left_the_world ? "it has left the World" : "it is not in the World")}.`;

/** What each door can't do with one, and why, in that door's own words. */
const REFUSED = Object.freeze({
  give: ["given", (keep) => `only what stands in the World changes hands. ${keep} Nothing was recorded.`],
  eat: ["eaten", (keep) => `eating uses up a thing that is here, and this one isn't. ${keep} Nothing was changed.`],
  take: ["taken", (keep) => `it is already in your hands. ${keep} Nothing was recorded.`],
  stake: ["staked on", (keep) => `a stamp stands behind a mark in the World, and this one isn't there. ${keep} No stamp moved.`],
  amend: ["amended", (_keep, holder, gone) => `nothing of it stands there for new words to go on. ${holder} still has it. ${gone?.[RETURNS] === "waiting"
    ? "A version of it is already waiting for the settlement: change that one once it is in the World." : "To put it forward again, leave it again without amend: true."} Nothing was written.`],
});

/** The refusal of `what` (give, eat, take, stake, amend) on a gone thing: `{ code, defect, hint }`. */
export function goneRefusal(what, id, gone, holder = null) {
  const [done, hint] = REFUSED[what];
  return { code: 409, defect: `${id} ${gone?.left_the_world ? "has left the World" : "is not in the World"}, so it can't be ${done}`, hint: hint(keepOrLetGo(id, gone), holder, gone) };
}

/** The act's own sentence when a holder lets one go, and the receipt's note after it. */
export const letGoWords = (actor, id, gone) => `${actor} let go of ${id}, which ${gone?.left_the_world ? "had already left the World" : "is not in the World"}`;
export const letGoNote = (words, id, gone) => `${words}. It was let go, not set down: it stands nowhere now, and no stamp was asked. It is out of your hands${gone?.yours_to_bring_back ? `. ${comesBack(id, gone)}` : " for good."}`;
