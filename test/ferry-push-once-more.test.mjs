// ferry-push-once-more.test.mjs — a crossing's push that lost a race is rebased once and pushed once more; nothing else is (POS-1112).
//
// LAW (Wright, 18 November 2026, POS-1112): "On 'fetch first', the publish step rebases once onto the new main and retries. A conflict
// (not just 'fetch first') still fails loudly, as now, so a real collision is never papered over."
// RULED (Darko, 10 December 2026, POS-1536/e): "Rivet builds the one retry (and judges whether it also covers the gate's push …)".
// Rivet's judgement (POS-1112, 11 December 2026): the gate's push after the drain, the quests leaderboard and the seal take it; the mint
// and the ballot belt do not ("they sit inside the verify-and-land loop, which already treats a moved record as `again`"). And the
// guard: "if the commits that arrived touch a file the step computed from or wrote … the step fails loudly".
//
// push_once_more is lifted whole from the shipped deploy/ferry-crossing.sh and run under the box's /bin/sh (dash where it exists) against
// a bare origin of its own, a town clone (the shared clone's stand-in) and a second writer that pushes to the same origin:
//   1. THE RACE: the second writer lands first, the push is refused "fetch first", and the retry lands both, the town's commit on top;
//      the gate's shape too (a clone behind, nothing of its own to push), which is how the Testing site refused (Wright, 2026-11-28);
//   2. A REAL CONFLICT: the rebase collides; it fails loudly, the remote holds only the other writer's commit, and the clone is not left
//      mid-rebase;
//   3. A SECOND REFUSAL: another push lands while the retry rebases; the second push is refused and there is no third;
//   4. THE GUARD: what arrived touches a path the step names (the seal's mail ledger): nothing is rebased or pushed;
//   5. ANY OTHER REFUSAL (the remote's own hook): no fetch, no rebase, one push, as before;
//   6. THE WIRING (a text pin, the weakest instrument, labelled so): the three sites call it with their paths, the mint and the ballot
//      belt keep the plain push. tick-and-ferry-whole-or-nothing.test.mjs drives races through the whole shipped crossing.
//
// FLIPS (each reddens the named tests; restore with `git checkout HEAD -- deploy/ferry-crossing.sh`):
//   · push_once_more: `return 1` straight after the first refused push (the retry removed)          → 1, 1 (gate), 2, 3, 4 red (0, 5, 6 stay green)
//   · push_once_more: match any refusal, not only "(fetch first)"                                    → 5 reds
//   · push_once_more: drop the guard (`if false && …`)                                               → 4 reds
//   · push_once_more: drop `rebase --abort`                                                          → 2 reds (left mid-rebase)
//   · push_once_more: push a third time on a second refusal (`push || push || …`)                    → 3 reds (a third push)
//   · the mint's line: `push_once_more "the mint"` in place of `git push -q`                         → 6 reds (and the whole crossing's mint race)
// (each run at d99c1147 on 11 December 2026, one flip at a time, restored with `git checkout HEAD --` and checked by `git diff --quiet`)
//   node --test test/ferry-push-once-more.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";

const OFFICE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(OFFICE, "deploy", "ferry-crossing.sh");

const works = (shell) => spawnSync(shell, ["-c", "true"], { stdio: "ignore" }).status === 0;
const SH = works("dash") ? "dash" : works("sh") ? "sh" : null;
const skip = SH ? false : "no POSIX shell on this machine";
const fwd = (p) => p.replace(/\\/g, "/");
const REAL_GIT = SH ? spawnSync(SH, ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim() : "git";

const git = (cwd, ...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=ferry-test", "-c", "user.email=ferry-test@example.invalid", "-C", cwd, ...args],
  { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();

/** push_once_more, lifted whole from the shipped crossing: its `push_once_more() {` line to the first line that is only `}`. */
function lifted() {
  const text = readFileSync(SCRIPT, "utf8").replace(/\r\n/g, "\n");
  const m = text.match(/^push_once_more\(\) \{\n[\s\S]*?\n\}\n/m);
  assert.ok(m, "deploy/ferry-crossing.sh has no push_once_more() { … } block to lift");
  assert.match(m[0], /\brebase\b/, "the lifted push_once_more rebases nothing");
  return m[0];
}

const FILES = {
  "TOWN_BULLETIN/quests.md": "quests at the founding\n",
  "WHITE_PAGES/mail-ledger.md": "the mail ledger at the founding\n",
  "PROJECTS/the-town-seal/seal.json": "{\"seal\":\"founding\"}\n",
  "shared.txt": "one line both writers may touch\n",
};

/** A bare origin, the town clone (the shared clone's stand-in, tracking origin/main) and a second writer's clone of the same origin. */
function fixture() {
  const root = tempDir("postmark-push-once-");
  const origin = join(root, "town.git");
  const town = join(root, "town");
  const writer = join(root, "writer");
  git(root, "init", "-q", "--bare", "-b", "main", "town.git");
  git(root, "clone", "-q", origin, "town");
  for (const [rel, body] of Object.entries(FILES)) { mkdirSync(dirname(join(town, rel)), { recursive: true }); writeFileSync(join(town, rel), body); }
  git(town, "add", "-A");
  git(town, "commit", "-qm", "founding");
  git(town, "push", "-q", "-u", "origin", "main");
  git(root, "clone", "-q", origin, "writer");
  // the git every call of push_once_more makes goes through this wrapper: it logs the call, and (when told) lets a third writer land
  // while the retry rebases, so the second push meets a remote that moved again
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), `#!/bin/sh
echo "$*" >> "$GIT_LOG"
case " $* " in *" rebase -q @{upstream} "*) if [ -n "$RACE_AT_REBASE" ] && [ ! -e "$RACE_AT_REBASE.done" ]; then : > "$RACE_AT_REBASE.done"; . "$RACE_AT_REBASE"; fi ;; esac
exec "$REAL_GIT" "$@"
`);
  chmodSync(join(bin, "git"), 0o755);
  return { root, origin, town, writer, bin, log: join(root, "git.log") };
}

/** A commit in `dir`: `file` gets `body`. */
const commit = (dir, file, body, msg) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), body); git(dir, "add", "--", file); git(dir, "commit", "-qm", msg); return git(dir, "rev-parse", "HEAD"); };
/** The second writer lands a commit on origin's main, as a resident's push or the Bug Catcher's would mid-crossing. */
const lands = (fx, file, body, msg) => { git(fx.writer, "pull", "-q", "--ff-only"); const sha = commit(fx.writer, file, body, msg); git(fx.writer, "push", "-q"); return sha; };

/** Run the lifted push_once_more in the town clone, as the crossing calls it: `push_once_more <step> [<path>…]`. */
function run(fx, step, paths = [], extra = {}) {
  const r = spawnSync(SH, ["-c", `${lifted()}push_once_more "$@"`, "push_once_more", step, ...paths], {
    env: { ...process.env, PATH: `${fx.bin}${delimiter}${process.env.PATH}`, TOWN_CLONE: fwd(fx.town), GIT_LOG: fx.log, REAL_GIT,
      GIT_AUTHOR_NAME: "pen", GIT_AUTHOR_EMAIL: "pen@example.invalid", GIT_COMMITTER_NAME: "pen", GIT_COMMITTER_EMAIL: "pen@example.invalid", ...extra },
    encoding: "utf8", windowsHide: true, timeout: 60000,
  });
  const calls = existsSync(fx.log) ? readFileSync(fx.log, "utf8").trim().split("\n").filter(Boolean) : [];
  return { ...r, calls, pushes: calls.filter((c) => /(^| )push( |$)/.test(c)).length, fetches: calls.filter((c) => /(^| )fetch( |$)/.test(c)).length,
    rebases: calls.filter((c) => /(^| )rebase -q @\{upstream\}( |$)/.test(c)).length };
}

const originHead = (fx) => git(fx.origin, "rev-parse", "main");
const originSubjects = (fx) => git(fx.origin, "log", "--format=%s", "main").split("\n");
const midRebase = (fx) => ["rebase-merge", "rebase-apply"].some((d) => existsSync(join(fx.town, ".git", d)));

const QUESTS = ["TOWN_BULLETIN/quests.md", "WHITE_PAGES/mail-ledger.md", "WHITE_PAGES/stamp-ledger.md", "quest-registry.json", "tools/households.json"];
const SEAL = ["PROJECTS/the-town-seal", "WHITE_PAGES/mail-ledger.md"];

test("0 · control: an uncontested push lands once, with no fetch and no rebase", { skip }, () => {
  const fx = fixture();
  const mine = commit(fx.town, "TOWN_BULLETIN/quests.md", "quests moved\n", "quests: crossing leaderboard");
  const r = run(fx, "the quests leaderboard", QUESTS);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(originHead(fx), mine);
  assert.deepEqual([r.pushes, r.fetches, r.rebases], [1, 0, 0], `one push and nothing else: ${r.calls.join(" | ")}`);
  assert.doesNotMatch(r.stderr, /fetch first|rebas/);
});

test("1 · the race: another push lands first, the push is refused \"fetch first\", and the retry rebases once and lands both", { skip }, () => {
  const fx = fixture();
  const mine = commit(fx.town, "TOWN_BULLETIN/quests.md", "quests moved\n", "quests: crossing leaderboard");
  // crossing 351's shape: a resident's own window push, landed about a minute before the leaderboard's
  const theirs = lands(fx, "WHITE_PAGES/someone/WINDOW/window.html", "<p>a window</p>\n", "window (someone): a new shelf");
  const r = run(fx, "the quests leaderboard", QUESTS);
  // LAW (Wright, POS-1112): "On 'fetch first', the publish step rebases once onto the new main and retries."
  assert.equal(r.status, 0, `the retry landed: ${r.stderr}`);
  assert.match(r.stderr, /\(fetch first\)/, "control: the first push was refused as fetch first");
  assert.deepEqual([r.pushes, r.fetches, r.rebases], [2, 1, 1], `one refused push, one fetch, one rebase, one push: ${r.calls.join(" | ")}`);
  assert.deepEqual(originSubjects(fx).slice(0, 3), ["quests: crossing leaderboard", "window (someone): a new shelf", "founding"], "both landed, the town's on top");
  assert.equal(git(fx.origin, "rev-parse", "main^"), theirs, "the other writer's commit stands, unrewritten, under the town's");
  assert.notEqual(originHead(fx), mine, "the town's commit was rebased (a new sha), not pushed as it was");
  assert.equal(git(fx.town, "rev-parse", "HEAD"), originHead(fx), "the clone ends at what landed");
  assert.match(r.stderr, /the quests leaderboard: rebased once and pushed/, "the retry is logged");
});

test("1 · the gate's shape: a clone behind main with nothing of its own is refused \"fetch first\", and the retry brings it current", { skip }, () => {
  const fx = fixture();
  // the Testing site, 2026-11-28: the clone four commits behind (the witness's records), no pull first
  for (let i = 1; i <= 4; i++) lands(fx, `WITNESS/record-${i}.json`, `{"n":${i}}\n`, `witness: record ${i}`);
  const r = run(fx, "the gate's push after the drain");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\(fetch first\)/, "control: a clone behind is refused as fetch first");
  assert.equal(r.rebases, 1);
  assert.equal(git(fx.town, "rev-parse", "HEAD"), originHead(fx), "the clone now stands on the new main, where the ferry runs next");
});

test("2 · a real conflict: the rebase collides, it fails loudly, nothing of the town's reaches the remote, and the clone is not left mid-rebase", { skip }, () => {
  const fx = fixture();
  const mine = commit(fx.town, "shared.txt", "the town's version of the line\n", "drain: a letter");
  const theirs = lands(fx, "shared.txt", "the other writer's version of the line\n", "a resident's edit");
  const r = run(fx, "the gate's push after the drain");
  // LAW (Wright, POS-1112): "A conflict (not just 'fetch first') still fails loudly, as now, so a real collision is never papered over."
  assert.notEqual(r.status, 0, "the collision fails");
  assert.equal(r.rebases, 1, `control: the rebase was tried: ${r.calls.join(" | ")}`);
  assert.match(r.stderr, /conflicts: a real collision, nothing more is pushed/);
  assert.equal(originHead(fx), theirs, "nothing half-pushed: the remote holds only the other writer's commit");
  assert.equal(r.pushes, 1, "no second push after a conflict");
  assert.equal(midRebase(fx), false, "the clone is not left mid-rebase (the hold's undo resets, it does not abort)");
  assert.equal(git(fx.town, "rev-parse", "HEAD"), mine, "the clone is back on its own commit, for the hold's undo");
});

test("3 · a second refusal: another push lands while the retry rebases; the second push is refused and there is no third", { skip }, () => {
  const fx = fixture();
  commit(fx.town, "TOWN_BULLETIN/quests.md", "quests moved\n", "quests: crossing leaderboard");
  lands(fx, "WHITE_PAGES/someone/WINDOW/window.html", "<p>a window</p>\n", "window (someone): a new shelf");
  // the third writer, landing between the retry's fetch and its push (sourced by the git wrapper at the rebase)
  const third = join(fx.root, "third.sh");
  writeFileSync(third, `"$REAL_GIT" -C "${fwd(fx.writer)}" pull -q --ff-only && printf 'again\\n' > "${fwd(fx.writer)}/later.txt" && "$REAL_GIT" -C "${fwd(fx.writer)}" add later.txt && "$REAL_GIT" -C "${fwd(fx.writer)}" -c user.name=w -c user.email=w@example.invalid commit -qm "the Bug Catcher's second push" && "$REAL_GIT" -C "${fwd(fx.writer)}" push -q\n`);
  const r = run(fx, "the quests leaderboard", QUESTS, { RACE_AT_REBASE: fwd(third) });
  assert.ok(existsSync(`${third}.done`), "control: the third writer ran at the retry's rebase");
  // LAW (Wright, POS-1112): "rebases once"; the brief: "a second refusal … fails exactly as today"
  assert.notEqual(r.status, 0, "the second refusal fails");
  assert.equal(r.pushes, 2, `exactly two pushes, never a third: ${r.calls.join(" | ")}`);
  assert.equal(r.rebases, 1, "one rebase");
  assert.match(r.stderr, /refused again after the rebase: no third try/);
  assert.equal(originSubjects(fx)[0], "the Bug Catcher's second push", "the remote holds the other writers' commits and not the town's");
  assert.ok(!originSubjects(fx).includes("quests: crossing leaderboard"));
});

test("4 · the guard: what arrived touches what the step read (the seal's mail ledger): nothing is rebased or pushed, and it says which file", { skip }, () => {
  const fx = fixture();
  const mine = commit(fx.town, "PROJECTS/the-town-seal/seal.json", "{\"seal\":\"resealed\"}\n", "seal: re-seal at the crossing");
  const theirs = lands(fx, "WHITE_PAGES/mail-ledger.md", "the mail ledger at the founding\na late delivery\n", "the pen: a late delivery");
  const r = run(fx, "the seal", SEAL);
  // the brief (Rivet, POS-1112): "if the commits that arrived touch a file the step read or wrote … fail loudly without pushing"
  assert.notEqual(r.status, 0, "a seal computed from an older ledger does not land");
  assert.equal(r.fetches, 1, "control: it fetched, so it saw what arrived");
  assert.equal(r.rebases, 0, "nothing was rebased");
  assert.equal(r.pushes, 1, "no second push");
  assert.match(r.stderr, /the seal: what landed first touches what this step read or wrote \(WHITE_PAGES\/mail-ledger\.md \)/);
  assert.equal(originHead(fx), theirs, "the remote holds only the other writer's commit");
  assert.equal(git(fx.town, "rev-parse", "HEAD"), mine, "the clone is untouched");
  // the control the guard needs: the same seal over an arrival that touches none of its paths lands (case 1's shape, the seal's paths)
  const fy = fixture();
  commit(fy.town, "PROJECTS/the-town-seal/seal.json", "{\"seal\":\"resealed\"}\n", "seal: re-seal at the crossing");
  lands(fy, "WHITE_PAGES/someone/WINDOW/window.html", "<p>a window</p>\n", "window (someone): a new shelf");
  const ok = run(fy, "the seal", SEAL);
  assert.equal(ok.status, 0, `control: an arrival outside the seal's paths is rebased over and lands: ${ok.stderr}`);
  // and the seal's own outputs are its paths too: another writer's seal is never rebased over
  const fz = fixture();
  commit(fz.town, "PROJECTS/the-town-seal/seal.json", "{\"seal\":\"resealed\"}\n", "seal: re-seal at the crossing");
  lands(fz, "PROJECTS/the-town-seal/the-town-seal.html", "<p>another hand</p>\n", "seal: by another hand");
  assert.notEqual(run(fz, "the seal", SEAL).status, 0, "an arrival in the seal's own folder refuses too");
});

test("5 · any other refusal (the remote's own hook): no fetch, no rebase, one push, and the refusal is printed as before", { skip }, () => {
  const fx = fixture();
  writeFileSync(join(fx.origin, "hooks", "pre-receive"), "#!/bin/sh\necho 'the remote refuses this push' >&2\nexit 1\n");
  chmodSync(join(fx.origin, "hooks", "pre-receive"), 0o755);
  const before = originHead(fx);
  commit(fx.town, "TOWN_BULLETIN/quests.md", "quests moved\n", "quests: crossing leaderboard");
  const r = run(fx, "the quests leaderboard", QUESTS);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /the remote refuses this push/, "git's own refusal reaches the journal");
  assert.doesNotMatch(r.stderr, /fetch first/, "control: not a fetch-first refusal");
  assert.deepEqual([r.pushes, r.fetches, r.rebases], [1, 0, 0], `only "fetch first" is retried: ${r.calls.join(" | ")}`);
  assert.equal(originHead(fx), before);
});

// ── 6 · the wiring: a TEXT PIN (it reads the script's lines, not a run; the whole crossing's races are in tick-and-ferry-whole-or-nothing) ──
test("6 · the gate, the quests and the seal push through push_once_more with their paths; the mint and the ballot belt keep the plain push", () => {
  const text = readFileSync(SCRIPT, "utf8").replace(/\r\n/g, "\n");
  const code = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  // week 52's take of main (POS-1309 with POS-1112): the drain's ledger check follows the gate's push, before the ferry stage
  assert.match(code, /tools\/town-drain-run\.mjs &&\n\s*push_once_more "the gate's push after the drain" &&\n\s*ledger_landed "the drain" &&\n\s*stage ferry/, "the gate's push after the drain, then the drain's ledger check");
  assert.match(code, /git commit -qm "quests: crossing leaderboard" &&\n\s*push_once_more "the quests leaderboard" TOWN_BULLETIN\/quests\.md WHITE_PAGES\/mail-ledger\.md WHITE_PAGES\/stamp-ledger\.md \\\n\s*quest-registry\.json tools\/households\.json; \}; \}/,
    "the quests leaderboard, with what it reads and writes");
  assert.match(code, /git commit -qm "seal: re-seal at the crossing" &&\n\s*push_once_more "the seal" PROJECTS\/the-town-seal WHITE_PAGES\/mail-ledger\.md; \}; \}/, "the seal, with its inputs and outputs");
  // Rivet (POS-1112): "Line 270, the mint, and line 279, the ballot belt: no."
  assert.match(code, /git commit -qm "mint: crossing pass" && git push -q \|\| exit \$\?/, "the mint keeps its plain push");
  assert.match(code, /git commit -qm "ballot: crossing pass" && git push -q; \}; \}; \} \|\| exit \$\?/, "the ballot belt keeps its plain push");
  assert.equal((code.match(/\bpush_once_more "/g) ?? []).length, 3, "three sites, no more");
  assert.equal((code.match(/\bgit push -q\b/g) ?? []).length, 2, "the two plain pushes are the mint's and the ballots'");
});
