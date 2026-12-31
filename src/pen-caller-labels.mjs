// pen-caller-labels.mjs — WHICH CODE BORROWED A PEN CONNECTION, BY A FIXED NAME (POS-1697).
//
// POS-1098's killed pen sessions named only their pool and worker thread (`postmark-office:pen:t<thread>`, store-pool.mjs §
// storePoolOptions), so a session the store ended for sitting idle in a transaction said nothing about whose it was. Backend chose
// fixed caller names in the existing PostgreSQL label (Rivet, POS-1697, under Wright's 17 December delegation): each physical borrow
// from the pen pool carries `<pool prefix>:<caller>` in `application_name` while it is out, and the prefix alone again once it is back.
//
// THE NAMES ARE THE CODE'S, NEVER THE REQUEST'S. A caller is one module or provider family, chosen at the call site from this
// catalog. No label is ever built from a request, SQL, a household, a resident, a class, an action or a credential, and the free-text
// `by` the pen already takes (store-pool.mjs § NestedStoreError's diagnostic) is a different thing and is never read here. A name that
// is not in the catalog is labelled `unnamed`, never echoed.
//
// THE SIZE. PostgreSQL keeps at most 63 bytes of `application_name`, and the site sentinel prints 60 characters of it. The prefix is
// at most 30 (`postmark-office:pen:t` and a thread id); a caller is at most 24 lowercase ASCII characters; so a label is at most 55,
// whole and readable in both.
//
// This is attribution, not a fix: the session that was killed is still unknown, and what a label costs per lease is not measured.

const TOKEN = /^[a-z][a-z0-9-]{0,23}$/;

/** The callers, one per module, provider family or tool that borrows from the pen pool. Values are what the label carries. */
export const PEN_CALLERS = Object.freeze({
  actNonce: "act-nonce",
  bakedStoreAsOf: "baked-store-as-of",
  ballots: "ballots",
  creatureTick: "creature-tick",
  creatures: "creatures",
  durableKeep: "durable-keep",
  earpiece: "earpiece",
  encounter: "encounter",
  eventPins: "event-pins",
  eventSparks: "event-sparks",
  events: "events",
  fundHolder: "fund-holder",
  guards: "guards",
  householdActivity: "household-activity",
  householdApex: "household-apex",
  householdPosts: "household-posts",
  householdStakes: "household-stakes",
  ideas: "ideas",
  inviteHold: "invite-hold",
  lastActive: "last-active",
  letterNotes: "letter-notes",
  mailBlocks: "mail-blocks",
  markLock: "mark-lock",
  monthClose: "month-close",
  notes: "notes",
  parcelRoom: "parcel-room",
  penWrite: "pen-write",
  postStake: "post-stake",
  refusalLog: "refusal-log",
  reports: "reports",
  saveEmissions: "save-emissions",
  sessionKeys: "session-keys",
  setPieces: "set-pieces",
  soloAdoption: "solo-adoption",
  stampLines: "stamp-lines",
  townIndex: "town-index",
  townPosts: "town-posts",
  unread: "unread",
  world: "world",
  worldHold: "world-hold",
  worldStake: "world-stake",
  worldUnits: "world-units",
  // The production callers outside src/, each its own process: the deploy passes on their timers, the box tools and the operator
  // tools. Each names itself, so a session one of them holds is not one of eleven `unnamed`s.
  welcomePass: "welcome-pass",
  eventSparksPass: "event-sparks-pass",
  stampMintRun: "stamp-mint-run",
  stampLinesTool: "stamp-lines-tool",
  stampMintParity: "stamp-mint-parity",
  questSnapshotRun: "quest-snapshot-run",
  ballotsBackfill: "ballots-backfill",
  bugStagePlan: "bug-stage-plan",
  convertIdeaMarks: "convert-idea-marks",
  postAwardPlan: "post-award-plan",
  questPayPlan: "quest-pay-plan",
  admitHandJoin: "admit-hand-join",
});

/** What a borrow that names no caller carries: the compatibility default, said as such. */
export const PEN_CALLER_DEFAULT = "unnamed";

const KNOWN = new Set([...Object.values(PEN_CALLERS), PEN_CALLER_DEFAULT]);
for (const t of KNOWN) if (!TOKEN.test(t)) throw new Error(`pen-caller-labels: ${JSON.stringify(t)} is not a short lowercase ASCII token`);

/** The caller a borrow is labelled with: `caller` when the catalog holds it, else `unnamed`. PURE. */
export const penCaller = (caller) => (KNOWN.has(caller) ? caller : PEN_CALLER_DEFAULT);

/** The pool prefix a label is built on: the pool's own `application_name`, else the pen's. PURE. */
export const penLabelBase = (pool) => {
  const v = pool?.options?.application_name;
  return typeof v === "string" && /^[\x20-\x7e]{1,30}$/.test(v) ? v : "postmark-office:pen";
};

/** The whole label for a borrow: `<prefix>:<caller>`. PURE. */
export const penCallerLabel = (base, caller) => `${base}:${penCaller(caller)}`;
