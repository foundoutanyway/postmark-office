// witness-writers-fixture.mjs — what a separate process holds of the town roll when it ends (POS-1561).
//
// NOT A TEST FILE. test/witness-writers.test.mjs starts a process the way the keep tick or an operator does
// (`node deploy/event-sparks-pass.mjs …`, `node tools/town-signpost-amend.mjs …`) with this module preloaded
// (`node --import`). It shares that process's module cache, so as the process exits it prints the roll the
// office's own producer holds there (town-index-store.mjs § storeRollHandles), which is what a witness stamp
// in that process reads (world.mjs § witnessStampAt). Null is a process that never loaded it.
import * as store from "../../src/town-index-store.mjs";

export const HELD = "witness-writers: roll held";
process.on("exit", () => { process.stderr.write(`\n${HELD} ${JSON.stringify(store.storeRollHandles())}\n`); });
