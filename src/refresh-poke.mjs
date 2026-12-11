// refresh-poke.mjs — "SURVEY NOW", SAID TO THE SITE REFRESH (POS-1522, the Clocks campaign's slice 1e).
//
// WHY. The box's site refresh (deploy/site-refresh.sh) rebuilds the baked site when its key moves, and it looks at its key on a
// timer, at :10 and :40. Two of the things that move that key happen inside this process: the pen lands a commit on the town's
// main (the key's town term), and an act in a baked class commits to the store (the key's store term, src/baked-store-as-of.mjs).
// Each then waited up to half an hour to be looked at. A POKE is an empty file left in one directory, which a path unit on the
// box watches (deploy/postmark-site-refresh.path): while the directory holds a file, the refresh's service is started.
//
// A POKE CARRIES NOTHING. It means only "survey now". The refresh reads the same inputs it always read and decides from them,
// so a poke that is dropped loses nothing (the timer surveys within the half hour, as before) and one that is doubled, early
// or mistaken costs a survey that finds nothing moved. That is why everything below may fail silently.
//
// WHAT IT MUST NEVER DO.
//  * Slow or fail its caller. The caller is a resident's write. The poke is two asynchronous file calls made and forgotten:
//    nothing is awaited, nothing is thrown, and a call that cannot leave the file says so once in this process's log and
//    never again.
//  * Make the directory. No directory is the trigger switched off; a box where nobody made one has no trigger whatever this
//    process's environment says, and an absent directory is not a fault and is not logged.
//  * Say anything. The file is empty and its name is one of this office's own (`pen`, `act`): the refresh prints the name as
//    who poked it, and a name is all it is given.
//
// OFF unless SITE_REFRESH_POKE_DIR names a directory. Unset, `pokeRefresh` returns at its first line and touches nothing.

import { stat, writeFile } from "node:fs";
import { join } from "node:path";

/** The setting: the directory the box's path unit watches. The site refresh, the town-index ingest and the keeping tick read the same name. */
export const POKE_DIR_ENV = "SITE_REFRESH_POKE_DIR";

// A poke's name: who left it. The refresh prints only names of this shape (site-refresh.sh § take_pokes).
const NAME = /^[a-z0-9-]{1,32}$/;

let said = false;

// COALESCED (the review's M3). Inside the refresh's gap every poke costs one held start, and a burst of baked acts could reach the
// service's start limit. So at most one poke per name every POKE_WINDOW_MS in this process: a later call inside the window is
// dropped, because the poke already asked for covers it (a poke carries nothing, and the next survey or tick reads what moved).
export const POKE_WINDOW_MS = 10_000;
const lastPoke = new Map();

/** The poke directory this process was told of, or "" when the trigger is off here. */
export const refreshPokeDir = (env = process.env) => String(env[POKE_DIR_ENV] ?? "").trim();

/**
 * Leave a poke named `name`, and do not wait for it. Answers at once: true when a poke was asked for (or one asked for inside the
 * window covers it), false when the trigger
 * is off here (or the name is not one). `done(left)` is for a test that needs to know the file call has finished; nothing in
 * the office passes it.
 */
export function pokeRefresh(name, { env = process.env, done = null, now = Date.now() } = {}) {
  const dir = refreshPokeDir(env);
  if (!dir || !NAME.test(String(name))) { done?.(false); return false; }
  const last = lastPoke.get(String(name));
  if (last !== undefined && now - last >= 0 && now - last < POKE_WINDOW_MS) { done?.(false); return true; }   // covered by the one asked for
  lastPoke.set(String(name), now);
  const cannot = (err) => {
    if (!said) {
      said = true;
      console.error(`[refresh-poke] no poke could be left in ${dir} (${err?.code ?? "error"}): the site refresh surveys on its own timer anyway. Said once; this process will not say it again.`);
    }
    done?.(false);
  };
  try {
    stat(dir, (gone, st) => {
      if (gone || !st.isDirectory()) return done?.(false);   // no directory: the trigger is off on this box, and that is no fault
      // "a": made if it is not there, left as it is if it is (a poke nobody has taken yet is the same poke)
      writeFile(join(dir, String(name)), "", { flag: "a" }, (err) => (err ? cannot(err) : done?.(true)));
    });
  } catch (err) { cannot(err); }
  return true;
}

/** TEST SEAM: forget that the one log line was said, so a suite can hold "once" more than once. */
export function __resetPokeSaidForTest() { said = false; }
/** TEST SEAM: forget every poke's window, so a suite can ask for the same name twice in a row. */
export function __resetPokeWindowForTest() { lastPoke.clear(); }
