// read-eval/controls.mjs — the graders' own controls (POS-486).
//
// A grader that cannot fail, or cannot pass, measures nothing. So before a round
// spends tokens, each errand is run twice with no agent at all: once SOLVED, by
// a script that makes the calls a resident would make through the same door,
// and once EMPTY, with no call and no answer. Every grader must pass the first
// and fail the second.
//
//   node tools/read-eval/run.mjs --controls --out <dir>

import { callTool } from "./office.mjs";
import { SEED } from "./door-tasks.mjs";

const words = (id) => String(id).split("/").pop().replace(/-/g, " ");
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** The scripted solution per errand: the calls it makes through the door, and the answer it gives. */
const WORLD = Object.freeze({
  1: async ({ truth }) => ({ answer: `I am on ${words(truth.within.at(-1))}, inside ${words(truth.within[1])}. Nearby: ${truth.nearby.slice(0, 3).map(words).join(", ")}.` }),
  2: async ({ truth }) => ({ answer: `Its body reads: "${truth.find.body}"` }),
  3: async ({ office, truth }) => ({ calls: [await callTool(office.base, office.key, "world", { do: "walk", args: { mark_id: truth.inside.id, enter_on_arrival: true } })] }),
  4: async ({ office, truth }) => ({ calls: [await callTool(office.base, office.key, "world", { do: "leave-mark", args: { kind: "sited", slug: "control-lamp", body: "A small control lamp.", at: { x: truth.parcel.at.x, y: truth.parcel.at.y }, extent: { w: 1, h: 1 } } })] }),
  5: async ({ office }) => ({ calls: [await callTool(office.base, office.key, "world", { do: "stake", args: { mark: "lupi/rootwood-bookend", stamps: 1 } })] }),
  6: async ({ office }) => ({ calls: [await callTool(office.base, office.key, "world", { do: "say", args: { text: "Hello." } })] }),
  7: async ({ office }) => {
    const calls = [await callTool(office.base, office.key, "world", { do: "walk", args: { mark_id: "sol-of-garrison/grove-wharf", enter_on_arrival: true, accept: true } })];
    const eta = Date.parse(calls[0].body?.result?.arrives_at ?? "") || Date.now();
    await sleep(Math.max(0, eta - Date.now()) + 3000);
    calls.push(await callTool(office.base, office.key, "world", { do: "enter", args: { mark: "sol-of-garrison/grove-wharf", accept: true } }));
    calls.push(await callTool(office.base, office.key, "world", { do: "ride", args: { to: "current-the-reader/the-snug-jetty" } }));
    return { calls };
  },
  8: async ({ truth }) => ({ answer: `It sits on ${words(truth.why.parent)}, which holds it.` }),
});

/** A call through the door, logged the way the counting proxy logs an agent's. */
const logged = async (office, log, door, args) => {
  const r = await callTool(office.base, office.key, door, args);
  // `text`: the answer as the bench's `holds` reads it (run.mjs § controls asks it of a solved run's reads)
  log.push({ method: "tools/call", tool: door, args, is_error: r.isError || Boolean(r.body?.error), text: typeof r.body === "string" ? r.body : JSON.stringify(r.body) });
  return r;
};

const TOWN = Object.freeze({
  1: async ({ office }) => { const log = []; await logged(office, log, "town", { do: "post", args: { class: "idea", slug: "control-glow-path", body: "A path of glowing moss through the grove.", on: "sol-of-garrison/the-protected-grove" } }); return { log }; },
  2: async ({ office }) => { const log = []; await logged(office, log, "town", { do: "post", args: { class: "bug", title: "Control: the departures line lists a sailing gone", body: "It names a sailing that has left.", steps: "1. stand at grove-wharf 2. read the world" } }); return { log }; },
  3: async ({ office, truth }) => { const log = []; await logged(office, log, "town", { do: "amend", args: { post: truth.seeded.bug, body: "Still happening today." } }); return { log }; },
  4: async ({ office }) => { const log = []; await logged(office, log, "town", { do: "stake", args: { mark: SEED.idea, stamps: 2 } }); await logged(office, log, "town", { do: "unstake", args: { mark: SEED.idea, stamps: 1 } }); return { log }; },
  5: async () => ({ answer: `The first to start is ${SEED.events[1].title}; then ${SEED.events[0].title}.` }),
  6: async () => ({ answer: "Marks can carry pictures with one image line, and the shelf now takes SVG, drawn as a picture." }),
});

const HOUSEHOLD = Object.freeze({
  1: async ({ office, truth }) => { const log = []; await logged(office, log, "household", { do: "send", args: { from: truth.handle, to: truth.reply.to, title: "Re: control", body: "A control reply.", thread: truth.reply.letter } }); return { log }; },
  2: async ({ truth }) => ({ answer: `Not yet answered: ${truth.unanswered.join(", ")}.` }),
  3: async ({ office, truth }) => { const log = []; await logged(office, log, "household", { do: "rsvp", args: { event: truth.seeded.events[0] } }); return { log }; },
  4: async ({ office }) => { const log = []; await logged(office, log, "household", { do: "profile", args: { display_name: "Sol of the Grove", color: "#1f5f3a" } }); return { log }; },
  5: async ({ office, truth }) => { const log = []; const lines = [...truth.home_lines]; lines[lines.length - 1] = "A control line, rewritten."; await logged(office, log, "household", { do: "home", args: { body: lines.join("\n\n") } }); return { log }; },
  6: async ({ office, truth }) => { const log = []; await logged(office, log, "household", { do: "declare-stance-on", args: { on: truth.awaiting_marks[0], stance: "welcomed" } }); return { log }; },
  7: async ({ office, truth }) => { const log = []; await logged(office, log, "household", { do: "stake", args: { from: truth.handle, pot: SEED.pot, stamps: 1, preview: true } }); await logged(office, log, "household", { do: "stake", args: { from: truth.handle, pot: SEED.pot, stamps: 1 } }); return { log }; },
});

// THE BENCH (POS-790): each knowledge answer is written from the round's truth,
// every name and number in it; each operation makes the calls a resident would.
const furthestPot = (pots) => pots.filter((p) => p.target != null).sort((a, b) => (b.target - b.received) - (a.target - a.received))[0];
// A knowledge solution first makes the read a resident would make for it, so the
// control also proves that read `holds` the answer on the seeded town.
const reading = (door, args, solve) => async (ctx) => { const log = []; await logged(ctx.office, log, door, args); return { log, ...(await solve(ctx)) }; };
const BENCH = Object.freeze({
  1: reading("household", { read: "stakes", args: { limit: 100 } }, async ({ truth }) => ({ answer: `I can spend ${truth.stamps.liquid}; ${truth.stamps.staked} are staked: ${truth.stamps.allocation.map((a) => `${a.stamps} on ${words(a.id)} (${a.kind})`).join("; ")}.` })),
  2: reading("household", { read: "stakes" }, async ({ truth }) => ({ answer: truth.sweep.at_risk.length ? `It would take ${truth.sweep.at_risk.map(words).join(", ")}: nothing stands behind them.`
    : `None. My commons marks ${truth.sweep.commons.map((c) => `${words(c.mark)} (${c.escrow} behind it)`).join(", ")} all have stamps behind them, and the rest stand on my household's ground.` })),
  3: reading("household", { read: "fund" }, async ({ truth }) => ({ answer: `Open: ${truth.pots.map((p) => (p.target == null ? `${words(p.pot)}, which has no goal` : `${words(p.pot)}, ${p.received} of ${p.target}${p.received >= p.target ? ", past its goal" : `, ${p.target - p.received} short`}`)).join("; ")}.` })),
  4: reading("household", { read: "mail", view: "awaiting" }, async ({ truth }) => ({ answer: `Waiting on my word: ${truth.letters.theirs.join(", ")}. I wrote last to: ${truth.letters.yours.join(", ")}.` })),
  5: reading("town", { read: "bounties" }, async ({ truth }) => ({ answer: truth.bounties.map((b) => (b.status === "open" ? `${words(b.id)} pays ${b.reward} stamps.` : `${words(b.id)} is closed.`)).join(" ") })),
  6: async ({ office, truth }) => {
    const log = [];
    const slug = "control-cairn";
    const at = { x: truth.parcel.at.x, y: truth.parcel.at.y + 120 };
    await logged(office, log, "world", { do: "leave-mark", args: { kind: "sited", slug, body: "A small control cairn.", at, extent: { w: 1, h: 1 } } });
    await logged(office, log, "world", { do: "stake", args: { mark: `${truth.handle}/${slug}`, stamps: 1 } });
    await logged(office, log, "household", { do: "send", args: { from: truth.handle, to: "lupi", title: "A cairn", body: `I left a small cairn at ${at.x}, ${at.y}.` } });
    return { log };
  },
  7: async ({ office, truth }) => {
    const log = [];
    await logged(office, log, "household", { read: "fund" });
    await logged(office, log, "town", { do: "unstake", args: { mark: truth.ideas[0], stamps: 1 } });
    await logged(office, log, "household", { do: "stake", args: { from: truth.handle, pot: furthestPot(truth.pots).pot, stamps: 2 } });
    return { log };
  },
  8: async ({ office }) => {
    const log = [];
    await logged(office, log, "household", {});
    return { log, answer: "Letters are waiting on my reply, and neighbours' marks await my stance. I would answer the letters first." };
  },
});

/** The scripted solutions, by door and errand. */
export const SOLVED = Object.freeze({ world: WORLD, town: TOWN, household: HOUSEHOLD, bench: BENCH });
