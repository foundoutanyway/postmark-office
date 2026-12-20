#!/usr/bin/node
// settlement-shadow-expire: PROD's staging bound (POS-1463). Removes published captures past their 14 h expires_at from the
// capture outbox. All of it is in carriage-lib.mjs § expire; this file is only the entry, and has no guard on purpose
// (the library is what a test imports). Run by settlement-shadow-expire.timer, which shipping does not install.
import { main } from "./carriage-lib.mjs";

process.exitCode = await main("expire", process.argv.slice(2));
