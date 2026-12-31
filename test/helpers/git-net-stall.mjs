// git-net-stall.mjs — the child test/git-net.test.mjs runs (POS-1720): one act against a town clone whose GitHub never answers,
// timed, its outcome printed as one JSON line. It is a child because the acts are synchronous git calls: a hang blocks the thread
// it runs on, so only a parent process can hold it to a cap and call it red.
//
//   node test/helpers/git-net-stall.mjs <op> <clone>
//     pen        append a row to ledger.md and land it with penCommit (the household door's pen), TOWN_PUSH=1
//     freshen    freshenClone: the pull every pen write begins with
//     ls-remote  one bare network read through gitNet

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { penCommit } from "../../src/write.mjs";
import { freshenClone, isNeedsTending } from "../../src/clone-fresh.mjs";
import { gitNet } from "../../src/git-net.mjs";

const [op, clone] = process.argv.slice(2);
const t0 = Date.now();
let commit = null;
const say = (o) => process.stdout.write(`${JSON.stringify({ ...o, ms: Date.now() - t0 })}\n`);
try {
  if (op === "pen") {
    appendFileSync(join(clone, "ledger.md"), "- row two\n");
    commit = penCommit(clone, ["ledger.md"], "row two");
  } else if (op === "freshen") freshenClone(clone, { waitMs: 0 });
  else if (op === "ls-remote") execFileSync(...gitNet(["-C", clone, "ls-remote", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  else throw new Error(`unknown op ${op}`);
  say({ ok: true, commit });
} catch (e) {
  say({
    ok: false, status: e?.status ?? null, signal: e?.signal ?? null, pen: e?.pen ?? null, tending: isNeedsTending(e),
    stderr: String(e?.stderr ?? "").slice(0, 400), message: String(e?.message ?? e).split("\n")[0].slice(0, 200),
  });
}
