// read-classes.mjs — every read on the household, town and world doors, classified (POS-732). Shared by
// test/paged-reads-one-grammar.test.mjs (the classification and its fields) and test/paged-reads-at-scale.test.mjs (a size test
// for every paged read). Moved here from the grammar test on 2026-12-10, unchanged but for the exports.

// ── EVERY READ THAT LISTS THINGS TAKES `limit` AND `offset` (POS-732) ───────
//
// LAW (Darko, 2026-11-16 22:58 EST, POS-844 sitting): "Ooh, yes, paging unification. That sounds really good. We need
// to do this." — `limit` (default 20, held under the ~10K ceiling) and `offset` in; `next_offset` and `more_note` out,
// on every door.
//
// The probe above holds the spelling where a read ANSWERS a cursor. This holds the other half: that a read which lists
// takes `limit` and `offset` at all. THE REGISTRIES ARE THE SOURCE (the household and town doors' own read tables), and
// every read in them is CLASSIFIED below, so a read born tomorrow fails here until somebody says what it is:
//   list     lists things: must declare `limit` and `offset` (a read with no `limit` fails)
//   cursor   lists things and walks by a cursor instead (the feed's and stances', ruled): must declare `limit` and `cursor`
//   bounded  one thing, or a fixed set the door itself names: says why
//   debt     lists things and does not take `limit` + `offset` yet: named, and it can only shrink (a debt read that
//            now takes both fails until it moves to `list`)
// The world door's reads are classified below (POS-732).
import { HOUSEHOLD_READ_FIELDS } from "../../src/household-apex.mjs";
import { TOWN_READS } from "../../src/town-apex.mjs";
import { TOOLS } from "../../src/mcp.mjs";

export const HOUSEHOLD_CLASSES = {
  doorstep: ["bounded", "a bundle of named segments, each a bounded read; its offset walks the correspondence ledger"],
  mail: ["list"], window: ["bounded", "one pane"],
  stances: ["cursor", "pages by size with a cursor (CORE-88)"],
  outcomes: ["list"],   // until 2026-12-10 a debt (audit item 6); now limit/offset page the events of the `crossings` window (Rivet's Settled, POS-732)
  rulings: ["bounded", "the old name of outcomes: a renamed pointer"],
  stakes: ["list"],   // until 2026-11-17 (POS-1102, Darko: "Page it at 20") a debt: bare was every row (POS-902); now limit/offset page both parts at 20
  address: ["bounded", "one card"], home: ["bounded", "one page"], standing: ["bounded", "one fixed block of numbers"],
  stamps: ["list"],
  // until 2026-12-10 a debt on Darko's Call: the registry's rows alone pass the page budget (10,557 bytes measured); ruled POS-1524/a,
  // the quests and pots.list page in step (page-rows.mjs § pageInStep)
  quests: ["list"],
  fund: ["list"],     // until 2026-12-10 a debt (audit item 4); now the pots page, each pot's stakers the biggest 20 with a count (POS-1524/a)
  media: ["list"],
  letter: ["bounded", "one letter"],
  earpiece: ["list"], // until 2026-12-10 a debt: every wake for one event, no page
  house: ["list"],
  "needs-you": ["bounded", "pages by size, by part and cursor (CORE-88)"],
  posts: ["list"],
  closer: ["list"], correspondents: ["list"], happened: ["list"],
  day: ["bounded", "one UTC day"], hearth: ["bounded", "one house's bundle"],
  waiting: ["bounded", "groups with counts; its stubs open the paged reads (CORE-88)"],
  marks: ["list"],
  blocks: ["list"],   // until 2026-12-10 a debt: a house's mail blocks, uncapped
  settings: ["bounded", "a fixed set of the house's settings"],
  refusals: ["list"],
};
export const TOWN_CLASSES = {
  town: ["bounded", "the town at a glance"], bulletin: ["list"], metrics: ["bounded", "a fixed set of counts"],
  residents: ["list"], resident: ["bounded", "one card"], home: ["bounded", "one page"],
  votes: ["list"],    // until 2026-12-10 a debt: every topic, no page
  stamps: ["list"], regions: ["list"], letters: ["list"],
  letter: ["bounded", "one letter"],
  commits: ["list"],
  search: ["list"],
  // until 2026-12-10 a debt ("takes `limit` but no `offset`"): its walk is work-bounded and filters as it goes, so no row has a stable index to
  // offset by; it takes `limit` and walks by `cursor`, which is the ruled cursor kind (POS-497 slice one, "Bounded pages: pass back cursor")
  discover: ["cursor", "a work-bounded walk by cursor, filtering as it goes (POS-497)"],
  // the published marks page; `drafts_mine` and `docket` beside them stay whole (Rivet's Settled, 2026-12-10): a resident's own drafts and
  // its standing on the docket, each bounded by what one resident has put forward
  marks: ["list"],
  // until 2026-12-10 a debt on Darko's Call; ruled POS-1524/a: the quests and pots.list page in step (page-rows.mjs § pageInStep)
  quests: ["list"],
  bounties: ["list"], // until 2026-12-10 a debt: every notice on the board, no page
  // until 2026-12-10 each a debt on Darko's Call (several lists in one answer); ruled POS-1524/a: the lists page in step, one limit and one
  // offset (page-rows.mjs § pageInStep). An event row's RSVPs and announcements stay as they are: the call left them open (Jetto's to file).
  ideas: ["list"],
  calendar: ["list"],
  event: ["list"],
  posts: ["list"], quest: ["list"],
  asks: ["bounded", "the five buildings' plaques"],
  feed: ["cursor", "the feed pages by cursor, ruled (POS-844)"],
  pair: ["bounded", "two residents' summary"], docs: ["bounded", "the town's own docs, a fixed set"],
};
// ── THE WORLD DOOR (POS-732, the rest of it) ─────────────────────────────────
// The world door keeps no one read table: a `read:` is an action's shadow (WORLD_READ_FIELDS), a v2 block (BLOCK_READS), find, the keeper's
// source-act, or a creature's, fight's or encounter's verb (world-apex.mjs § apexReadAction, in that order). The registry here is all of them,
// read from the modules, plus the top-level crossing cursors the door's own schema declares (`since:` as a number, `since_crossing:`), which
// are the v1 delta and answer with no read: at all. A cursor read whose walk field is not `cursor` names its own (the room's `before`).
// Not reachable from any table, so not classified: `ride` (answered at world-apex.mjs § readDomainFor with no WORLD_READ_FIELDS row; a bounded
// timer and its doors). Named here so its absence is visible.
import { WORLD_READ_FIELDS, FIND_READ, FIND_READ_FIELDS, APEX_TOOL } from "../../src/world-apex.mjs";
import { BLOCK_READS } from "../../src/world-read-v2.mjs";
import { SOURCE_ACT_READ } from "../../src/source-act.mjs";
import { CREATURE_VERBS } from "../../src/usable-verbs.mjs";
import { FIGHT_VERBS } from "../../src/creature-verbs.mjs";
import { SPEAK_FOR } from "../../src/encounter-verbs.mjs";
import { ENCOUNTER_VERBS } from "../../src/encounter.mjs";

const verbCard = ["bounded", "one verb's card and terms, read before the act"];
export const WORLD_CLASSES = {
  say: ["cursor", "the newest hear_max voices within earshot; `before: <older>` walks back to hearable_since (POS-226)", ["before"]],
  walk: ["bounded", "the walkers near your standpoint, cut at the visible cap; `who` finds one resident"],
  // until 2026-12-10 a debt (five lists at a fixed 20, no `limit`, every withheld id named); ruled POS-1524/a: the five shelves page in
  // step under one `limit` and `offset`, and `withheld` is a count (world.mjs § portfolioTail)
  "leave-mark": ["list"],
  stake: ["bounded", "one mark's escrow"], unstake: ["bounded", "one mark's escrow"],
  take: ["list"], give: ["list"], drop: ["list"],   // until 2026-12-10 dead-end paging: the holdings said "call again with offset" and the door refused it
  "note-to-self": ["bounded", "your one note"],
  "declare-stance-on": ["cursor", "the consent inbox walks by cursor (POS-5)"],
  you: ["bounded", "where you stand"],
  view: ["bounded", "the places in sight of your standpoint, ranked and cut at `limit` (at most 60)"],
  who: ["list"],
  happened: ["bounded", "the live delta reaches back at most HAPPENED_REACH crossings and says so in `reach`; the walk on is the top-level since: cursor"],
  happening: ["bounded", "what is on where you stand"],
  [FIND_READ]: ["list"],
  [SOURCE_ACT_READ]: ["bounded", "one source act, the keeper's own"],
  ...Object.fromEntries([...CREATURE_VERBS, ...FIGHT_VERBS, ...ENCOUNTER_VERBS, SPEAK_FOR].map((v) => [v, verbCard])),
  // A STOP STANDS, by ruling (POS-687): the v1 delta has no limit by design, and the brief says classify it, never page it.
  "since:": ["debt", "the v1 delta by crossing number: unbounded by design (POS-687); a STOP stands, never paged here"],
  "since_crossing:": ["debt", "the v1 delta's renamed spelling: unbounded by design (POS-687); a STOP stands"],
};
const TOP_LEVEL_CURSORS = ["since", "since_crossing"].filter((k) => Object.hasOwn(APEX_TOOL.inputSchema?.properties ?? {}, k)).map((k) => `${k}:`);
export const WORLD_READS = [...new Set([...Object.keys(WORLD_READ_FIELDS), ...Object.keys(BLOCK_READS), FIND_READ, SOURCE_ACT_READ,
  ...CREATURE_VERBS, ...FIGHT_VERBS, ...ENCOUNTER_VERBS, SPEAK_FOR, ...TOP_LEVEL_CURSORS])];
const worldFields = (read) => Object.keys(WORLD_READ_FIELDS[read] ?? BLOCK_READS[read] ?? (read === FIND_READ ? FIND_READ_FIELDS : {}) ?? {});

const schemaFields = (read) => {
  const tool = TOOLS.find((t) => t.name === TOWN_READS[read].tool);
  return Object.keys(tool?.inputSchema?.properties ?? {});
};
export const FIELDS_OF = {
  household: (read) => Object.keys(HOUSEHOLD_READ_FIELDS[read] ?? {}),
  town: schemaFields,
  world: worldFields,
};
export const DOORS = { household: [HOUSEHOLD_CLASSES, Object.keys(HOUSEHOLD_READ_FIELDS)], town: [TOWN_CLASSES, Object.keys(TOWN_READS)], world: [WORLD_CLASSES, WORLD_READS] };

// THE NAMED EXEMPTIONS FROM THE FIVE FIELDS' NUMBERS (POS-732). Two paged reads keep a page field under their own long-standing shape
// instead of the five fields' single number, so their size tests read the five through a `view` (test/helpers/scale-walk.mjs):
export const SHOWN_EXEMPTIONS = {
  "town search": "its per-bucket counts (letters and residents) stay its own names (Rivet's Settled, 2026-12-10: \"Search keeps its fields under a named exemption\"; queries.mjs § searchHeld)",
  "world leave-mark": "`shown` (and `counts`) were a per-shelf object before POS-732 and stay one; `total` is the five shelves' sum (Rivet, 2026-12-11, on truey-2's review; world.mjs § portfolioTail)",
};

// THE DEBT HOLDS ONLY WHAT A STOP STANDS ON (POS-732's acceptance). Every read still in debt is named here with the STOP that holds it; a read
// joins this list only by somebody editing it, and a read that leaves the debt leaves it here too.
// The five reads that were on Darko's Call left on 2026-12-10, when he ruled POS-1524/a (read-grammar.mjs § PAGE_RULE).
export const STOPS = {
  "world since:": "POS-687, unbounded by design", "world since_crossing:": "POS-687, unbounded by design",
};
