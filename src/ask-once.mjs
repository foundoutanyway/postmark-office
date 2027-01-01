// ask-once.mjs — WITHIN ONE ANSWER, THE SAME QUESTION IS ASKED ONCE (POS-2168).
//
// A Hearth is some forty standalone reads, and many ask the store the same thing: a house of six with 29 pairs asked 92 times whether a resident
// exists, for 17 residents. What was asked is remembered here, for the one answer being made.
//
//   · IT LIVES INSIDE ONE ANSWER. Whoever makes the answer makes a new one of these and hands it to its own parts. Nothing here is kept in the module,
//     so two answers made at the same time share nothing, and the next answer asks afresh.
//   · A QUESTION THAT FAILED IS NOT AN ANSWER. It is forgotten, and the next part that needs it asks again, as it always did.
//   · EACH ASKER GETS ITS OWN COPY, so no part can change what another is given.

/** `fn`, asked once for the same arguments. `answered(value)` says whether a value is an answer at all: false for a reader that reports its failure as a value. */
export function askOnce(fn, { answered = () => true } = {}) {
  const asked = new Map();
  return async (...args) => {
    const key = JSON.stringify(args);
    if (!asked.has(key)) {
      const mine = (async () => fn(...args))();
      const forget = () => { if (asked.get(key) === mine) asked.delete(key); };
      asked.set(key, mine);
      mine.then((v) => { if (!answered(v)) forget(); }, forget);
    }
    return structuredClone(await asked.get(key));
  };
}

/**
 * The town index's questions that a Hearth's parts repeat: is this resident here (every part), a resident's quest board (the house, its ties, every pair),
 * the index's own date (every day, every pair), the stamp ledger since an instant (every day), the quest registry (each resident's next steps). The rest of `ix` is as it was.
 *
 * A board some section of which could not be read is still a board: the parts after the house take only its `earned_with` rows, and a board without those throws.
 */
const REPEATED = ["hasResident", "questBoard", "asOf", "stampLinesSince", "questRegistry"];
export const indexAskedOnce = (ix) => ({ ...ix, ...Object.fromEntries(REPEATED.map((name) => [name, askOnce(ix[name])])) });
