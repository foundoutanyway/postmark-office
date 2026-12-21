#!/usr/bin/node
// settlement-shadow-send: town-rig's side of the verdict's way back (POS-1463). Pipes each verdict-<run_id>.json in the
// run's outbox to the receive key, and deletes the file only on exit 0. All of it is in carriage-lib.mjs § send; this file
// is only the entry, and has no guard on purpose (the library is what a test imports). Not installed by shipping.
import { main } from "./carriage-lib.mjs";

process.exitCode = await main("send", process.argv.slice(2));
