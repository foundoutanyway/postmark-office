// lost-answer.mjs — a remote whose answer to a push never arrives (POS-2046). Nothing here waits: the connection simply ends.
//
// loseAnswers: the push is taken whole. The real receive-pack runs; of what it says back, only its opening advertisement is passed on.
// `then` is a file made once the push is in: a fixture's upload-pack that refuses while the file is there makes every fetch after the
// push fail. loseAnswers with `taken: false`: the push is not taken either (a remote still working on it looks the same from here), and
// `then` counts the pushes, one line each.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const fwd = (p) => p.replace(/\\/g, "/");

export function loseAnswers(clone, dir, { then, taken = true }) {
  const receive = join(dir, "receive-pack.mjs");
  writeFileSync(receive, `import { spawn } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
const taken = ${JSON.stringify(taken)};
const git = spawn("git", ["receive-pack", ...process.argv.slice(2)], { stdio: [taken ? "inherit" : "ignore", "pipe", "ignore"] });
let buf = Buffer.alloc(0), opened = false;
git.stdout.on("data", (d) => {
  if (opened) return; // the report: dropped
  buf = Buffer.concat([buf, d]);
  for (let at = 0; at + 4 <= buf.length;) { // pkt-lines, up to the flush that ends the advertisement
    const n = parseInt(buf.toString("latin1", at, at + 4), 16);
    if (n === 0) { opened = true; process.stdout.write(buf.subarray(0, at + 4)); return; }
    at += n;
  }
});
git.on("close", () => { if (taken) writeFileSync(${JSON.stringify(then)}, ""); else appendFileSync(${JSON.stringify(then)}, "a push\\n"); process.exit(1); });
`);
  execFileSync("git", ["-C", clone, "config", "remote.origin.receivepack", `"${fwd(process.execPath)}" "${fwd(receive)}"`]);
}
