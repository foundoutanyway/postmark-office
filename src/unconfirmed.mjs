// unconfirmed.mjs — THE ANSWER FOR A PUSH WHOSE LANDING COULD NOT BE LEARNED, and its words (POS-2046).
//
// A push whose own answer is lost (the time limit, a dropped connection) may have landed, and when the read of the town after it fails
// too, nothing here can say which. That is its own answer: never the not-landed refusal (write.mjs § notLandedError), which says
// nothing was recorded, and never the machinery's trip, which says to try again. The commit is unmade in this clone, as for any push
// that did not land; if the town took it, the next pull brings it back.
//
// THE WORDS ARE WRIGHT'S (POS-2046, 30 December 2026), used as given; only the read in the middle changes with the act, because each act
// shows in one place and not in another. The pen (write.mjs § landCommit) throws it; the landing (stamp-lines.mjs) words it for stamps;
// an exec whose act needs other words, or shows somewhere else than "went", puts its own hint on the answer (§ hinted).

import { encodeCursor } from "./read-grammar.mjs";
import { currentCrossing } from "./crossings.mjs";

/** The marker on the error of a push whose landing could not be learned. */
export const UNCONFIRMED = "unconfirmed";
/** The first sentence, which every such answer carries as its defect. */
export const UNCONFIRMED_DEFECT = "The town may have taken this, but the office couldn't confirm it in time.";

const MAYBE = "It may or may not be on the town's record.";
const NOT_YET = "Don't make it again yet: if it did land, that would do it twice.";

/** B: an act that moves no stamps. `read` names where it shows, when there is one read that shows it. */
export const plainHint = (read = null) => `${MAYBE} Wait about half an hour, then read it back${read ? ` in ${read}` : ""}. If it's there, it's done. If it still isn't there once the next boat has come in, it's safe to send again.`;
export const UNCONFIRMED_HINT = plainHint();

/** A: an act that moves stamps out of the house. `read` is the call that shows this act. */
export const stampsHint = (read) => `${MAYBE} ${NOT_YET} Wait about half an hour, then look for it in ${read}. If it's there, it's done. If it still isn't there once the next boat has come in, it's safe to make again.`;

/** A stake taken back: its read shows who STILL holds one, so there "done" is the stake gone, not the stake there. */
export const takenBackHint = (read) => `${MAYBE} ${NOT_YET} Wait about half an hour, then look at the stake itself: ${read}. If your stake there is gone, or smaller by what you took back, it's done. If it still stands as before once the next boat has come in, it's safe to take it back again.`;

// THREE ACTS HAVE A SECOND HALF IN THE OFFICE'S OWN RECORD (the event, its cancellation, the vote), and an unconfirmed push rolls that half
// back. If the push did land, the stamps moved and the event or the vote is not there: making it again would move them again. So these
// look for the act itself, name where its stamps show, and send that one case to the Postmaster.
/** Hosting an event. */
export const hostingHint = (event, went) => `${MAYBE} ${NOT_YET} Wait about half an hour, then look for it in ${eventRead(event)}, and for its stamps in ${went}. If it's there, it's done. If the stamps moved but the event isn't there, don't host it again: write to the Postmaster. If it still isn't there once the next boat has come in, it's safe to make again.`;
/** Cancelling one: "done" is the event gone or marked cancelled. */
export const cancellingHint = (event) => `${MAYBE} ${NOT_YET} Wait about half an hour, then look at the event itself in ${eventRead(event)}, and for its stamps in ${BALANCE_READ}. If it's gone or marked cancelled, it's done. If the stamps moved but the event still stands, don't cancel it again: write to the Postmaster. If it still stands as before once the next boat has come in, it's safe to cancel it again.`;
/** A vote. */
export const votingHint = (topic, went) => `${MAYBE} ${NOT_YET} Wait about half an hour, then look for it in ${votesRead(topic)}, and for its stamps in ${went}. If it's there, it's done. If the stamps moved but your vote isn't there, don't vote again: write to the Postmaster. If it still isn't there once the next boat has come in, it's safe to make again.`;

// "went" answers the last 12 hours unless it is given a cursor, and the boats are 12 hours apart: a line recorded soon after the act is
// out of that window by the time the next boat is in, and would read as not there. So the call carries the cursor of a moment before
// this act. SINCE_MS is longer than a landing's three tries can take.
const SINCE_MS = 15 * 60_000;
/** The stamps that left the house, from just before `now`: where a stake, a vote or a room purchase shows. */
export const wentRead = (now = Date.now()) =>
  `household { read: "stamps", args: { view: "went", since: "${encodeCursor({ crossing: currentCrossing(now - SINCE_MS), ms: now - SINCE_MS })}" } }`;
/** The stamps behind one mark, or one post: who holds a stake there now. */
export const markStakeRead = (mark) => `world { read: "stake", args: { mark: "${mark}" } }`;
export const postStakeRead = (post) => `town { read: "stake", args: { mark: "${post}" } }`;
/** The house's own balance: where stamps that came home show. */
export const BALANCE_READ = 'household { read: "stamps" }';
/** One resident's public balance: where a gift to them shows. */
export const residentStampsRead = (handle) => `town { read: "stamps", args: { handle: "${handle}" } }`;
/** One event, one ballot, one resident: public reads, no key needed. */
export const eventRead = (event) => `town { read: "calendar", args: { event: "${event}" } }`;
export const votesRead = (topic) => `town { read: "votes", args: { topic: "${topic}" } }`;
export const residentRead = (handle) => `town { read: "resident", args: { handle: "${handle}" } }`;

export const unconfirmedError = (detail) => Object.assign(
  new Error(`pen push is unconfirmed: ${detail}`),
  { code: 503, pen: UNCONFIRMED, defect: UNCONFIRMED_DEFECT, hint: UNCONFIRMED_HINT },
);

/** Is this answer (an exec's `{ code, defect, hint }`, or a door's bounce of it) the unconfirmed one? */
export const isUnconfirmed = (answer) => answer?.defect === UNCONFIRMED_DEFECT;

/** The same answer with this act's own hint; any other answer is returned as it is. */
export const hinted = (answer, hint) => (isUnconfirmed(answer) ? { ...answer, hint } : answer);

/** C: a payment. Its ledger refuses a second line for one transaction, so asking again is safe. */
export const PAYMENT_DEFECT = "This payment may or may not be recorded yet.";
export const PAYMENT_HINT = "The payment itself is untouched. Ask again with the same transaction: it's recorded once, however many times you ask.";

/** D: a door that stakes INSIDE another act says this, after saying that the act itself went through. */
export const STAKE_UNCONFIRMED = "We couldn't confirm whether its stake was recorded. Look before you stake again: stake_bounce says how.";

/** E: what a hand tool says of a landing that answered `{ error }`: put back here, and whether that means nothing was written. */
export const putBackSaid = (error) => (isUnconfirmed(error)
  ? "Put back in this clone, but the town may hold it: read the town's ledger on its main before running this again."
  : "Put back, nothing written.");
