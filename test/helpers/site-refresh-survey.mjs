// site-refresh-survey.mjs — deploy/site-refresh.sh's own survey(), run VERBATIM under bash, between a fake git and a local office.
//
// deploy/site-refresh-selftest.sh drives the whole script in a disposable sandbox, and it needs flock and rsync, which a Windows dev machine does not have.
// The survey is the part of the script that DECIDES (what the key is, and whether the index is brought level before it), and it needs neither: it runs four git
// commands and asks the office's box door. So this helper cuts the shipped functions out of the script by name, exactly as test/site-refresh-index-as-of.test.mjs
// cuts index_as_of(), and runs them under the script's own shell options with two stand-ins:
//
//   git      a bash function answering the survey's five calls from files in the test's scratch folder. `fetch` of the town copies town-remote to town-fetched
//            and `rev-parse origin/main` reads town-fetched, so a test can move the town BETWEEN two fetches the way a commit landing mid-survey does.
//            POS-1717: every call is logged to git-asked, one line each; and a file fail-<read> (town-fetch, site-fetch, ls-remote) holding a count makes
//            that many calls of the read fail as a GitHub blip does (exit 128, git's own words on stderr, or fail-<read>.said's), counting down.
//            The survey runs its network reads under coreutils `timeout`, which runs programs and never a bash function, so TIMEOUT_FOR_FAKE_GIT stands in for
//            it: a git command runs as the fake git, and anything else goes to the real `timeout` (the levelling ingest's bound is the real one).
//   office   this process: a real HTTP server on 127.0.0.1. The functions that ask it (index_as_of, store_as_of, events_as_of) are the shipped ones, over
//            real curl. `/__ingest` is the stand-in ingest's doorbell: the stub ingest script rings it, and the test decides what the index says afterwards.
//
// Nothing here re-implements a decision the script makes: the key line, the level-or-not rule and the unknown-keeps-the-last rule are all the script's own text.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "./temp-dir.mjs";

export const SCRIPT = readFileSync(new URL("../../deploy/site-refresh.sh", import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** One shipped function, by name, as the script spells it. */
export function fn(name) {
  const m = SCRIPT.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m"));
  assert.ok(m, `deploy/site-refresh.sh no longer defines ${name}()`);
  return m[0];
}

// bash on Windows (Git Bash) takes a drive path with forward slashes
const posix = (p) => p.replace(/\\/g, "/");

// The fake git's fixed answers, and the world-tags hash the survey makes of its ls-remote line.
export const SITE_MAIN = "5173".repeat(10);
export const TAG = "release/2026-w50";
export const TAG_COMMIT = "7a6c".repeat(10);
const WORLD_LISTING = "w0r1d refs/tags/settlement/S1\n";
export const WORLD_TAGS = createHash("sha1").update(WORLD_LISTING).digest("hex");

/**
 * coreutils `timeout` runs programs, never a bash function, so under it the survey's network reads (net_read, POS-1717) would reach past a fake git to the real
 * one. This stand-in runs a git command as whatever `git` means in the program (the fake), unbounded, and hands anything else to the real `timeout`.
 */
export const TIMEOUT_FOR_FAKE_GIT = [
  "timeout() {",
  '  local args=("$@")',
  '  while [ $# -gt 0 ]; do case "$1" in -k|-s) shift 2;; -*) shift;; *) break;; esac; done',
  "  shift",
  '  if [ "${1:-}" = git ]; then "$@"; else command timeout "${args[@]}"; fi',
  "}",
].join("\n");

/** What git says when GitHub does not answer (18 December 2026, the issue's own words, with curl's tail as git prints it). */
export const GITHUB_BLIP = "fatal: unable to access 'https://github.com/postmark-town/postmark-site.git/': Failed to connect to github.com port 443 after 21 ms: Couldn't connect to server";

/** The key as the script made it before POS-1522, for a town sha and the index term it carries (none when `index` is empty). */
export const keyBefore = (town, index = "") => `town:${town} site:${SITE_MAIN} tag:${TAG}@${TAG_COMMIT} world:${WORLD_TAGS}${index ? ` index:${index}` : ""}`;
/** The key with the office's baked-store token in it (POS-1522): after the world tags, before the index term. */
export const keyWithStore = (town, store, index = "") => `town:${town} site:${SITE_MAIN} tag:${TAG}@${TAG_COMMIT} world:${WORLD_TAGS} store:${store}${index ? ` index:${index}` : ""}`;

/**
 * A local office. `routes` maps a path (the part before `?`) to a function of the request answering `{ status, headers }`; anything else is a 404.
 * `asked` is every request it got, in order.
 */
export async function localOffice(routes = {}) {
  const asked = [];
  const server = createServer((req, res) => {
    asked.push({ url: req.url, auth: req.headers.authorization ?? null, cookie: req.headers.cookie ?? null });
    const r = routes[req.url.split("?")[0]]?.(req) ?? { status: 404, headers: {} };
    res.writeHead(r.status, { "content-type": "application/json", ...(r.headers ?? {}) });
    res.end("[]");
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { api: `http://127.0.0.1:${server.address().port}`, asked, routes, close: () => new Promise((ok) => server.close(ok)) };
}

/** The stand-in ingest: it rings the office's `/__ingest`, moves the town when STUB_TOWN_MOVES_TO says so, prints what a real one might, and exits STUB_EXIT. */
const STUB_INGEST = [
  "#!/bin/bash",
  // what must never reach the refresh's log: the ingest's own lines, a tool's stderr among them
  'echo "[town-index] THE-INGEST-SAID-THIS-ON-STDOUT"',
  'echo "[town-index] THE-INGEST-SAID-THIS-ON-STDERR" >&2',
  // the poke directory it was handed, as it saw it: UNSET, or the value (POS-1522: the refresh hands its own ingest an empty one)
  'printf "%s" "${SITE_REFRESH_POKE_DIR-UNSET}" > "$STUB_DIR/ingest-saw-poke-dir"',
  '[ -z "${STUB_SLEEP:-}" ] || exec sleep "$STUB_SLEEP"',
  'curl -fsS --max-time 5 "$STUB_API/__ingest" >/dev/null 2>&1 || exit 9',
  '[ -z "${STUB_TOWN_MOVES_TO:-}" ] || printf \'%s\' "$STUB_TOWN_MOVES_TO" > "$STUB_DIR/town-remote"',
  'exit "${STUB_EXIT:-0}"',
  "",
].join("\n");

/** A scratch folder holding the town's remote sha and the stand-in ingest. */
export function surveyDir(town) {
  const dir = tempDir("site-refresh-survey-");
  writeFileSync(join(dir, "town-remote"), town);
  writeFileSync(join(dir, "stub-ingest.sh"), STUB_INGEST);
  return dir;
}

/**
 * Run the shipped survey() once. `vars` are the script's own variables as the run should find them (LEVEL_INDEX, INDEX_KEYED, STORE_KEYED, …); `functions` the
 * shipped functions it needs, in order; `env` reaches the stand-in ingest (STUB_EXIT, STUB_SLEEP, STUB_TOWN_MOVES_TO). Answers the exit status, what it printed,
 * and the KEY, TOWN_SHA, INDEX_AS_OF, STORE_AS_OF and EVENTS_AS_OF it ended with.
 */
export function runSurvey({ api, dir, vars = {}, functions = ["take_pokes", "index_as_of", "store_as_of", "events_as_of", "level_index", "survey"], env = {}, prelude = "", then = "" }) {
  const d = posix(dir);
  // EVENTS_KEYED (POS-1654, met here at week 53's take of main): survey() asks GET /calendar too; a local office that does not answer it adds no events term,
  // so every key below is spelled as it was
  const set = { API: api, TOWN: "town", SITE: "site", DATA_BRANCH: "main", CODE_BRANCH: "", WORLD_REMOTE: "world",
    LEVEL_INDEX: "0", LEVEL_INDEX_SECS: "120", INDEX_INGEST: `${d}/stub-ingest.sh`, INDEX_KEYED: "", INDEX_AS_OF: "", STORE_KEYED: "", STORE_KEY: "1",
    EVENTS_KEYED: "", EVENTS_AS_OF: "",
    // the run's clock, as the script sets it: a run that has just begun, with its whole time budget ahead of it
    MAX_MINUTES: "40", RUN_START: String(Math.floor(Date.now() / 1000)),
    // the trigger (POS-1522, slice 1e): off, as on a box where nobody made a poke directory
    POKE_DIR: "", POKED: "",
    // the network reads (POS-1717): the script's bound, no wait before the retry, and stderr kept in the scratch folder. A survey the network could not read
    // returns before it sets the key and the town, so they start empty for the lines printed after it.
    NET_SECS: "60", NET_WAIT: "0", NET_ERR: `${d}/net.err`, KEY: "", TOWN_SHA: "", STORE_AS_OF: "", ...vars };
  const program = [
    "set -Eeuo pipefail",
    `DIR=${JSON.stringify(d)}`,
    ...Object.entries(set).map(([k, v]) => `${k}=${JSON.stringify(String(v))}`),
    'say() { echo "[site-refresh] $*"; }',
    "git() {",
    '  echo "$*" >> "$DIR/git-asked"',
    '  local k="$1"; [ "$1" != "-C" ] || k="$2-$3"',
    '  if [ -f "$DIR/fail-$k" ] && [ "$(cat "$DIR/fail-$k")" -gt 0 ]; then',
    '    echo $(( $(cat "$DIR/fail-$k") - 1 )) > "$DIR/fail-$k"',
    `    if [ -f "$DIR/fail-$k.said" ]; then cat "$DIR/fail-$k.said" >&2; else printf '%s\\n' ${JSON.stringify(GITHUB_BLIP)} >&2; fi`,
    "    return 128",
    "  fi",
    `  if [ "$1" = "ls-remote" ]; then printf '%s' ${JSON.stringify(WORLD_LISTING.trimEnd())}; echo; return 0; fi`,
    '  local repo="$2"; shift 2',
    '  case "$repo:$1" in',
    '    town:fetch) cp "$DIR/town-remote" "$DIR/town-fetched";;',
    '    town:rev-parse) cat "$DIR/town-fetched";;',
    "    site:fetch) :;;",
    `    site:tag) echo ${JSON.stringify(TAG)};;`,
    `    site:rev-parse) if [ "$1 $2" = "rev-parse -q" ]; then echo ${TAG_COMMIT}; else echo ${SITE_MAIN}; fi;;`,
    '    *) echo "the fake git was asked something the survey never asked before: $repo $*" >&2; return 1;;',
    "  esac",
    "}",
    TIMEOUT_FOR_FAKE_GIT,
    // survey()'s network reads (POS-1717), always: every caller's survey makes them. die() is the script's own; it writes the board through report(), which a
    // test that drives a local failure brings in its prelude.
    fn("net_blip"), fn("net_read"), SCRIPT.match(/^die\(\) .*\n/m)[0],
    ...functions.map(fn),
    prelude,   // shipped text a test wants run between the functions and the survey (the trigger's gap, say)
    "survey",
    "printf 'KEY=%s\\nTOWN_SHA=%s\\nINDEX_AS_OF=%s\\nSTORE_AS_OF=%s\\nEVENTS_AS_OF=%s\\n' \"$KEY\" \"$TOWN_SHA\" \"$INDEX_AS_OF\" \"$STORE_AS_OF\" \"${EVENTS_AS_OF:-}\"",
    then,      // shipped text a test wants run after the first survey (the decision and the convergence loop, say)
  ].join("\n");
  // Run from a file, never as `bash -c <program>`: with every shipped function in it the program is longer than a Windows command line may be
  // (32,767 characters), and what bash is then handed is the program cut off mid-word.
  writeFileSync(join(dir, "survey-probe.sh"), program);
  return new Promise((ok) => {
    const p = spawn("bash", [`${d}/survey-probe.sh`], { env: { ...process.env, STUB_API: api, STUB_DIR: d, ...env } });
    let out = "", err = "";
    p.stdout.on("data", (c) => { out += c; }); p.stderr.on("data", (c) => { err += c; });
    p.on("close", (status) => {
      const field = (k) => new RegExp(`^${k}=(.*)$`, "m").exec(out)?.[1] ?? null;
      ok({ status, out, err, key: field("KEY"), town: field("TOWN_SHA"), index: field("INDEX_AS_OF"), store: field("STORE_AS_OF"), events: field("EVENTS_AS_OF"),
        said: out.split("\n").filter((l) => l.startsWith("[site-refresh] ")) });
    });
  });
}
