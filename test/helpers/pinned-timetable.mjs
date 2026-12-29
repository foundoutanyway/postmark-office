// pinned-timetable.mjs — the Post Office's stop count, read from the pinned World's own timetable (CORE-311).
//
// The office.db twins' record (helpers/twin-golden.mjs) was made on a World whose wheelhouse timetable named four stops, and a
// home's transport line carries that count ("stops": 4, "stops at 4 places"). The store's answer reads the pinned World clone, so
// the count moves with the pin: World #527's merge (9c7be1ce, CORE-311) holds POS-1600's fifth stop, the line its wheelhouse mark
// gained in 130c8fcc ({"mark": "glyph/the-jetty", "departs": ["04:40Z", "16:40Z"]}). `withPinnedStops` swaps exactly the recorded
// count for the one the office's own ride reader (world-movement.mjs § vesselServiceFrom, world-ride.mjs § stopsOfService) reads
// at the pin. Every other byte of the record, the nearest stop and its distance included, is still compared.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vesselServiceFrom } from "../../src/world-movement.mjs";
import { stopsOfService } from "../../src/world-ride.mjs";

export const RECORDED_STOPS = 4;

/** How many stops the pinned World's timetable names, through the office's own reader. */
export async function pinnedStopCount(clone) {
  const worldState = JSON.parse(readFileSync(join(clone, "WORLD", "world-state.json"), "utf8"));
  const { service } = await vesselServiceFrom(worldState, { repo: clone });
  if (!service) throw new Error(`no Post Office timetable reads at ${clone}`);
  return stopsOfService(service).length;
}

/** The record's text with its one transport line's stop count read at the pin. A record that no longer carries it is stale. */
export async function withPinnedStops(label, recorded, clone) {
  const n = await pinnedStopCount(clone);
  let out = recorded;
  for (const [then, now] of [[`"stops":${RECORDED_STOPS},"nearest"`, `"stops":${n},"nearest"`], [`stops at ${RECORDED_STOPS} places`, `stops at ${n} places`]]) {
    const found = out.split(then).length - 1;
    if (found !== 1) throw new Error(`${label}: the record carries ${found} of ${JSON.stringify(then)}, not one, so this substitution is stale`);
    out = out.split(then).join(now);
  }
  return out;
}
