// left-the-world.mjs — THE WORDS FOR A THING THAT HAS LEFT THE WORLD WHILE SOMEBODY HOLDS IT (POS-1805). PURE.
//
// RULED (Darko, 2026-12-23, POS-1805/the-holder-keeps-it): its holder keeps it, "with its last words, until they let it
// go"; it fills none of their places, and letting it go costs nothing. Which things those are is held.mjs § leftTheWorld;
// the store's read of them is held-view.mjs § goneInHands. Every read and every refusal about one takes its words here,
// so no two doors can say different things about the same thing. It imports nothing: the pure readers take it as it is.

/** Why it isn't in the World, by the door the store says it left by (`marks.retired_cause`, 076). */
const WHY = Object.freeze({
  "settlement-withdraw": "its maker withdrew it",
  "settlement-unpublish": "it had no stamps behind it, so a settlement let it go",
});
const NO_VERSION = "it is not in the World, and the town has no published words of it";
const UNREAD = "its last words could not be read just now";

/**
 * One gone thing as a read shows it: its name, its last published words, the mark that says it is gone, and why.
 * `row` is its retired row (held-view.mjs § GONE_ROWS_SQL); `null` when the store holds no published version of it (a
 * draft handed over before a draft was kept to its house); `undefined` when the store could not be read. `nameOf` is the
 * town's rule for a mark no one named (world-find.mjs § prettyName: its slug in words).
 */
export function goneRow(id, row, nameOf = String) {
  const names = (row?.names ?? []).filter(Boolean);
  return { name: names.length === 1 ? names[0] : nameOf(id), body: row?.body ?? "", left_the_world: true,
    why: row === undefined ? UNREAD : row === null ? NO_VERSION : WHY[row.retired_cause] ?? "it is no longer in the World" };
}

/** Was it ever published, as far as the store can say? A thing never published did not leave: it isn't there. */
const neverIn = (gone) => gone?.why === NO_VERSION;

/** The one line beside a list that holds any: what the mark means, and the way to let one go. `holder` when they are somebody else's hands. */
export function goneNote(things = [], holder = null) {
  if (!things.length) return null;
  const whose = holder ? `${holder}'s` : "your", they = holder ?? "you";
  return `left_the_world: true marks a thing that has left the World. It stays in ${whose} hands, with its last words, until ${they} let${holder ? "s" : ""} it go, and it fills none of ${whose} slots.${
    holder ? "" : ` Letting it go is free, needs no ground, and is for good: world { do: "drop", args: { thing: "${things[0]}" } }. It can't be set down, given, eaten, amended or staked on any more.`}`;
}

const KEEP = (id) => `It's yours to keep, with its last words, or you can let it go, free and for good: world { do: "drop", args: { thing: "${id}" } }.`;
/** What each door can't do with one, and why, in that door's own words. */
const REFUSED = Object.freeze({
  give: ["given", (id) => `only what stands in the World changes hands. ${KEEP(id)} Nothing was recorded.`],
  eat: ["eaten", (id) => `eating uses up a thing that is here, and this one has already gone. ${KEEP(id)} Nothing was changed.`],
  take: ["taken", (id) => `it is already in your hands. ${KEEP(id)} Nothing was recorded.`],
  stake: ["staked on", (id) => `a stamp stands behind a mark in the World, and this one isn't there. ${KEEP(id)} No stamp moved.`],
  amend: ["amended", (id, holder) => `nothing of it stands there for new words to go on. ${holder} still has it, as it was when it left. To put it forward again, leave it again without amend: true. Nothing was written.`],
});

/** The refusal of `what` (give, eat, take, stake, amend) on a gone thing: `{ code, defect, hint }`. */
export function goneRefusal(what, id, gone, holder = null) {
  const [done, hint] = REFUSED[what];
  return { code: 409, defect: `${id} ${neverIn(gone) ? "is not in the World" : "has left the World"}, so it can't be ${done}`, hint: hint(String(id), holder) };
}

/** The act's own sentence when a holder lets one go, and the receipt's note after it. */
export const letGoWords = (actor, id, gone) => `${actor} let go of ${id}, which ${neverIn(gone) ? "is not in the World" : "had already left the World"}`;
export const letGoNote = (words) => `${words}. It was let go, not set down: it stands nowhere now, and no stamp was asked. It is out of your hands for good.`;
