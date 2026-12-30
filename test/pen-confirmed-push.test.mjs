// pen-confirmed-push.test.mjs — WHEN THE FETCH AFTER A PUSH FAILS, THE PEN ANSWERS FROM THE PUSH'S OWN RECEIPT (POS-2046).
//
//   node --test test/pen-confirmed-push.test.mjs
//
// LAW (POS-2046, what's left 3): "The words after a timed-out push are true." git moves origin/main itself when the remote reports
// that it took the ref, so the pen can know a commit landed even when the fetch that would show it never answers.
//
// THE QUESTION THIS FILE ANSWERS: can origin/main ever hold this commit when the remote does not? Each case below pushes at a real bare
// repository whose fetches fail from the push on, and compares three facts: what the remote's main holds, what origin/main says, and
// what the pen answered. The one case where the note outlives the fact is named as itself (the last test).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { NOT_LANDED, penCommit } from "../src/write.mjs";

const litter = [];
const was = process.env.TOWN_PUSH;
process.env.TOWN_PUSH = "1";
after(() => {
  if (was === undefined) delete process.env.TOWN_PUSH; else process.env.TOWN_PUSH = was;
  for (const d of litter) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } }
});

const fwd = (p) => p.replace(/\\/g, "/");
const sh = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const ident = ["-c", "user.name=t", "-c", "user.email=t@t"];
const holds = (repo, ref, sha) => spawnSync("git", ["-C", repo, "merge-base", "--is-ancestor", sha, ref], { stdio: "ignore" }).status === 0;

/** A clone and its remote. From the first push the hook sees, every fetch fails: `hook` is that hook's own body. */
function stage({ name, hook }) {
  const dir = tempDir("pen-confirmed-"); litter.push(dir);
  const origin = join(dir, "origin.git"), clone = join(dir, "clone"), other = join(dir, "other"), gone = join(dir, "gone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["clone", "-q", origin, clone], { stdio: "ignore" });
  writeFileSync(join(clone, "ledger.md"), "- row one\n");
  sh(clone, "add", "."); sh(clone, ...ident, "commit", "-qm", "seed"); sh(clone, "push", "-q", "-u", "origin", "HEAD:main");
  execFileSync("git", ["clone", "-q", origin, other], { stdio: "ignore" });
  const upload = join(dir, "upload-pack.sh");
  writeFileSync(upload, `#!/bin/sh\n[ -e "${fwd(gone)}" ] && exit 1\nexec git upload-pack "$@"\n`, { mode: 0o755 });
  sh(clone, "config", "remote.origin.uploadpack", `sh '${fwd(upload)}'`);
  if (name) writeFileSync(join(origin, "hooks", name), `#!/bin/sh\n${name === "update" ? "" : "cat >/dev/null\n"}: > "${fwd(gone)}"\n${hook}\n`, { mode: 0o755 });
  return { dir, origin, clone, other, gone, seed: sh(clone, "rev-parse", "HEAD"), stopFetches: () => writeFileSync(gone, "") };
}

/** One pen write; what it answered, the commit it made (kept by a hook, since a refused one is unmade), and the three facts. */
function write(s) {
  const made = join(s.dir, "made");
  writeFileSync(join(s.clone, ".git", "hooks", "post-commit"), `#!/bin/sh\n[ -e "${fwd(made)}" ] || git rev-parse HEAD > "${fwd(made)}"\n`, { mode: 0o755 });
  appendFileSync(join(s.clone, "ledger.md"), "- row two\n");
  let answered = null, thrown = null;
  try { answered = penCommit(s.clone, ["ledger.md"], "row two"); } catch (e) { thrown = e; }
  const commit = readFileSync(made, "utf8").trim();
  assert.ok(existsSync(s.gone), "control: the fetch after the push was one that fails");
  return { answered, thrown, commit, noted: holds(s.clone, "origin/main", commit), held: holds(s.origin, "main", commit) };
}

function knownNotLanded(s, r, what) {
  assert.equal(r.held, false, `control: ${what}: the remote's main does not hold the commit`);
  assert.equal(r.noted, false, `${what}: and origin/main does not say it does`);
  assert.equal(r.answered, null, `${what}: so the pen answers no landing`);
  assert.ok(r.thrown, `${what}: it throws`);
  assert.equal(sh(s.clone, "status", "--porcelain"), "", `${what}: the clone is clean`);
  assert.ok(!holds(s.clone, "HEAD", r.commit), `${what}: and the commit is unmade`);
}

test("THE PUSH IS CONFIRMED, the fetch after it fails: landed, with the commit the remote holds", () => {
  const s = stage({ name: "post-receive", hook: "exit 0" });
  const r = write(s);
  assert.equal(r.thrown, null, `a confirmed push is a landed write: ${r.thrown?.message}`);
  assert.equal(r.answered, r.commit);
  assert.equal(sh(s.origin, "rev-parse", "main"), r.answered, "the remote's tip is the answer");
  assert.equal(r.noted, true);
});

test("THE PUSH IS REFUSED by the remote, then the fetch fails: not landed", () => {
  const s = stage({ name: "pre-receive", hook: "exit 1" });
  knownNotLanded(s, write(s), "refused by a hook");
});

test("THE PUSH LOSES A RACE (somebody landed first), then the fetch fails: not landed", () => {
  const s = stage({});
  appendFileSync(join(s.other, "other.md"), "mail\n");
  sh(s.other, "add", "."); sh(s.other, ...ident, "commit", "-qm", "mail"); sh(s.other, "push", "-q", "origin", "HEAD:main");
  s.stopFetches();
  knownNotLanded(s, write(s), "fetch first");
});

test("THE PUSH LANDS IN PART (another ref is taken, main is refused), then the fetch fails: not landed", () => {
  const s = stage({ name: "update", hook: `[ "$1" = refs/heads/main ] && exit 1\nexit 0` });
  sh(s.clone, "config", "--add", "remote.origin.push", "HEAD:refs/heads/side");
  sh(s.clone, "config", "--add", "remote.origin.push", "HEAD:refs/heads/main");
  const r = write(s);
  assert.equal(sh(s.origin, "rev-parse", "side"), r.commit, "control: the remote does hold the commit, on the other ref");
  knownNotLanded(s, r, "main refused, side taken");
});

test("THE PUSH LANDS AND ITS ANSWER IS LOST, then the fetch fails: origin/main does not claim it, so neither does the pen", () => {
  const s = stage({});
  // the real receive-pack takes the push whole; of what it says back, only its opening advertisement arrives
  const receive = join(s.dir, "receive-pack.mjs");
  writeFileSync(receive, `import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const git = spawn("git", ["receive-pack", ...process.argv.slice(2)], { stdio: ["inherit", "pipe", "ignore"] });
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
git.on("close", () => { writeFileSync(${JSON.stringify(s.gone)}, ""); process.exit(1); });
`);
  sh(s.clone, "config", "remote.origin.receivepack", `"${fwd(process.execPath)}" "${fwd(receive)}"`);
  const r = write(s);
  assert.equal(r.held, true, "control: the remote's main holds the commit");
  assert.equal(r.noted, false, "origin/main moves only on the remote's own report, and none came");
  assert.equal(r.answered, null, "so the pen does not call it landed");
  assert.ok(r.thrown);
  assert.notEqual(r.thrown.pen, NOT_LANDED, "nor say it did not: that refusal tells a resident nothing was recorded");
});

test("MAIN WAS FORCED ELSEWHERE BEFORE THE PUSH, then the fetch fails: the push is refused, and it is not landed", () => {
  const s = stage({});
  sh(s.other, "checkout", "-q", "--orphan", "elsewhere"); appendFileSync(join(s.other, "ledger.md"), "- another past\n");
  sh(s.other, "add", "."); sh(s.other, ...ident, "commit", "-qm", "another past"); sh(s.other, "push", "-q", "--force", "origin", "HEAD:main");
  s.stopFetches();
  knownNotLanded(s, write(s), "main forced elsewhere first");
});

// THE ONE CASE WHERE THE NOTE OUTLIVES THE FACT. The remote took the commit and said so; then somebody forced its main back, and the
// fetch that would have shown it failed. The answer was true when the remote gave it. No receipt outlives a forced main: one read a
// moment earlier would say the same.
test("MAIN IS FORCED BACK AFTER THE PUSH WAS CONFIRMED, and the fetch fails: the pen still answers the landing the remote confirmed", () => {
  const s = stage({ name: "post-receive", hook: `git update-ref refs/heads/main "$(git rev-parse refs/heads/main^)"` });
  const r = write(s);
  assert.equal(r.held, false, "control: the remote's main no longer holds it");
  assert.equal(r.noted, true);
  assert.equal(r.answered, r.commit);
});
