#!/usr/bin/node
// settlement-shadow-carry: PROD's forced command for the capture key (POS-1463). SSH_ORIGINAL_COMMAND is exactly `latest`,
// `fetch <id>` or `remove <id>`; anything else is refused and journaled. All of it is in carriage-lib.mjs § carry; this file
// is only the entry, and has no guard on purpose (the library is what a test imports). Not installed by shipping.
import { main } from "./carriage-lib.mjs";

process.exitCode = await main("carry", process.argv.slice(2));
