#!/usr/bin/node
// settlement-shadow-pull: town-rig's side of the capture's carriage (POS-1463). `latest`, `fetch` into the run's inbox,
// verify against the manifest, and only on a match `remove` on prod. All of it is in carriage-lib.mjs § pull; this file is
// only the entry, and has no guard on purpose (the library is what a test imports). Not installed by shipping.
import { main } from "./carriage-lib.mjs";

process.exitCode = await main("pull", process.argv.slice(2));
