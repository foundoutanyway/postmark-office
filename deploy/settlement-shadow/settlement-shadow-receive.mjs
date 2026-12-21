#!/usr/bin/node
// settlement-shadow-receive: PROD's forced command for the verdict key (POS-1463). One verdict on stdin, at most 16 KiB,
// installed only through the Office's own `accept`, under one lock. All of it is in carriage-lib.mjs § receive; this file is
// only the entry, and has no guard on purpose (the library is what a test imports). Not installed by shipping.
import { main } from "./carriage-lib.mjs";

process.exitCode = await main("receive", process.argv.slice(2));
