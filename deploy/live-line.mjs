#!/usr/bin/env node
// live-line.mjs — WHEN A RELEASE GOES LIVE, EACH TOWN BUG IT FIXES HEARS IT (POS-1412).
//
// ── THE LAW ─────────────────────────────────────────────────────────────────
//
// Darko, 2026-12-12, POS-1412/a: "Yes, as a hotfix", to the call: "Build the
// shape above as a hotfix: the live line on each town bug issue at release,
// plus the PR check that refuses a closing word aimed at a town issue?"
//
// The shape it rules (Jetto's design read on POS-1412, 2026-12-06): "When a
// release goes live, the release machinery posts one line on each town bug
// issue whose fix it contains: `Live: <repo> <release> contains <PR>`. That's
// where the Bug Catcher's round already reads." It is "idempotent, keyed on
// the tag and the PR, so a re-run adds nothing". Nothing here records a rung,
// closes an issue, mints or pays: the Bug Catcher still records the rung, and
// whoever records "shipped" closes the issue.
//
// Why (Darko, 6 December 2026, at the weekly review): "so currently, we have
// no reliable mechanism to ensure that a bug github issue gets closed when its
// pr is merged and goes live?" Town 4442 closed two seconds after Office #1316
// merged into main, eleven hours before that fix was live; a fix merged to a
// train never closed its issue at all. Knowing which release contains a fix is
// the release machinery's; this file says it, on the issue, when it is true.
//
// ── WHAT "LIVE" MEANS, PER REPOSITORY ───────────────────────────────────────
//
// A fix is live when the commit that merged it is in what the live box runs.
// So the range is always (the release that was live) .. (the release now live):
//
//   postmark-office  release/<week>[.k] tags: the previous live tag to the new
//                    one. ALSO: World code the office pins (src/world-pins/,
//                    POS-1078) is live only when an office release moves that
//                    pin, so when the pinned World commit moved between the two
//                    tags, every World PR in the pin's range that touches a
//                    pinned file gets its line HERE, under the office's tag.
//   postmark-site    release/<week>[.k] tags: the previous published tag to the
//                    new one.
//   postmark-world   settlement/S<n> tags: the previous settlement to the new
//                    one, said as `S<n>`. A World PR that touches a file the
//                    office pins is NOT said here: that code rides the office
//                    release (above), and saying it at the settlement would
//                    tell the Bug Catcher a fix is live while the office still
//                    runs the old copy. The pinned list is read from the
//                    office's `main` (what prod serves, give or take a hotfix
//                    between its merge and its tag); no PINS.json there means
//                    the office pins no World code, and nothing is held back.
//
// ── HOW A PR NAMES ITS BUG ──────────────────────────────────────────────────
//
// `Refs postmark-town/postmark#N` (the word every fix PR now uses), and, for
// PRs written before the check, the closing-word forms (`Fixes …`, `Closes …`,
// `Resolves …`, any tense, any case), a list after one word included, and the
// issue's full URL in place of the short form. Read from the PR's title, body
// and every one of its commit messages. A bare mention ("see …") names nothing.
//
// Which PRs a range holds: the merge commits GitHub lists between the two
// tags. A merge-commit subject (`Merge pull request #N from …`) or a squash
// subject (`… (#N)`) proposes N, and N counts only when GitHub says that PR is
// merged AND its merge commit is one of the range's commits — a subject alone
// proves nothing. A CARRIER from this repository is skipped: a ship, a
// take-main or a train copy, whose work is said under the PR that made it (a
// train copy's hotfix was said at its own hotfix tag). Carriers' head names are
// made by hand and vary (`take-main/office-w48-3dbf98ac`, `takes-main-w47.21`,
// `jetto/w49-takes-main-w48.6`, `pos-1086/train-copy-1110`, `main`), so a PR
// is a carrier when its head is `main`, `train/*`, `release/*`, `settlement/*`,
// `take-main/*` or `train-copy/*`, or its head name says takes-main / takes-wNN /
// train-copy, or its title says "takes main", "takes wNN" or "train copy". Read
// against the real w48 ship (release/2026-w47.23...release/2026-w48, 87 PRs),
// this names the 25 carriers and none of the 62 fixes; with heads alone it
// missed the three take-mains that name town issues (#1146, #1153, #1166).
// A resident's fork PR from their own `main` is a real fix and is not skipped.
//
// ── IDEMPOTENT ──────────────────────────────────────────────────────────────
//
// Each line is its own key: the repo, the tag and the PR are all in it. Before
// posting, every comment on the town issue is read (a listing, never search,
// for settlement-escalate.mjs's reason: the index lags), and only the lines no
// comment already carries are posted, as ONE comment per issue per run. A
// re-run, or a run after a partial failure, posts what is missing and nothing
// twice.
//
// ── THE CREDENTIAL ──────────────────────────────────────────────────────────
//
// The box's own: /srv/postmark-office/.git-credentials, the town pen's store
// (`postmark-pen`, scope public_repo, write access to postmark-town/postmark
// and nothing else; deploy/DEPLOY.md step 2b). settlement-escalate.mjs already
// comments on town issues with it, and this reads it through the same
// `tokenFrom`. No new secret. The token is never logged or returned. With no
// usable credential the run says so and reads nothing: a deploy is never
// failed or slowed by its own announcement.
//
// Usage:
//   node deploy/live-line.mjs --repo postmark-town/postmark-office --to release/2026-w50 [--from release/2026-w49]
//   node deploy/live-line.mjs --repo postmark-town/postmark-world  --to settlement/S171 [--from settlement/S170]
//     --from        the release that was live; without it, the newest tag of the
//                   same kind below --to (by week and re-cut, or by S number)
//     --dry-run     read everything, post nothing, print what would be posted
//     --credentials a git credential store (default $LIVE_LINE_CRED, then the box's)
//     --api         the GitHub API base (default $LIVE_LINE_API, then api.github.com);
//                   tests point it at a fake server, never at GitHub
// Exit: 0 said (or nothing to say, or no credential) · 1 a read or a post failed,
// named · 2 usage. Callers on the box run it with `|| true`-shaped guards.

import { readFileSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tokenFrom } from "./settlement-escalate.mjs";
import { parseWeekName } from "../tools/week-names.mjs";

export const TOWN_REPO = "postmark-town/postmark";
export const OFFICE_REPO = "postmark-town/postmark-office";
export const SITE_REPO = "postmark-town/postmark-site";
export const WORLD_REPO = "postmark-town/postmark-world";
export const DEFAULT_CRED = "/srv/postmark-office/.git-credentials";
export const DEFAULT_API = "https://api.github.com";
export const PINS_PATH = "src/world-pins/PINS.json";
const PAGE = 100;
const MAX_PAGES = 30;

/** GitHub's closing keywords, every tense (docs: "Linking a pull request to an issue"). */
export const CLOSING_WORDS = ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved"];
/** The words that NAME a town bug for this tool: `Refs` first, then the old closing forms. */
export const NAMING_WORDS = ["refs", "ref", "references", ...CLOSING_WORDS];

const REF_SOURCE = String.raw`(?:postmark-town\/postmark#(\d+)|https:\/\/github\.com\/postmark-town\/postmark\/issues\/(\d+))(?![\w-])`;

/** The town issue numbers a text names, ascending. A list after one word counts; a bare mention does not. */
export function townRefs(text) {
  const s = String(text ?? "");
  const out = new Set();
  const word = new RegExp(String.raw`(?<![\w/-])(?:${NAMING_WORDS.join("|")})\b:?`, "gi");
  const ref = new RegExp(String.raw`\s*(?:(?:,|&|\band\b)\s*)?${REF_SOURCE}`, "iy");
  for (const m of s.matchAll(word)) {
    ref.lastIndex = m.index + m[0].length;
    let r;
    while ((r = ref.exec(s))) out.add(Number(r[1] ?? r[2]));
  }
  return [...out].sort((a, b) => a - b);
}

/** The PR number a commit's subject proposes, or null. A proposal only: the caller checks it with GitHub. */
export function proposedPr(message) {
  const first = String(message ?? "").split(/\r?\n/, 1)[0];
  const merge = /^Merge pull request #(\d+) from \S/.exec(first);
  if (merge) return Number(merge[1]);
  const squash = /\(#(\d+)\)\s*$/.exec(first);
  return squash ? Number(squash[1]) : null;
}

/** Which kind of tag a repo goes live by. */
export function kindOf(repo) {
  if (repo === WORLD_REPO) return "settlement";
  if (repo === OFFICE_REPO || repo === SITE_REPO) return "release";
  return null;
}

/**
 * A tag's place in its kind's order, or null when it is not of that kind.
 *
 * A release tag reads in either form (POS-1574; Darko, 2026-12-22: "with every tool reading both
 * forms"): [form, year, week, k], where every ISO-form tag (`release/2026-w54.3`, form 0) comes
 * before every town-age one (`release/y1-w31`, form 1), so the release before release/y1-w31 is
 * the newest release/2026-w*. tools/week-names.mjs holds the two patterns.
 */
export function tagOrder(tag, kind) {
  const t = String(tag ?? "");
  if (kind === "settlement") {
    const m = /^settlement\/S(\d+)$/.exec(t);
    return m ? [Number(m[1])] : null;
  }
  const p = /^refs\//.test(t) ? null : parseWeekName(t);
  return p && p.kind === "release" ? [p.form === "town" ? 1 : 0, p.year, p.week, p.k ?? 0] : null;
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };

/** How the tag is said on the line: `S<n>` for a settlement, the tag itself otherwise. */
export const labelOf = (tag) => (/^settlement\/(S\d+)$/.exec(tag)?.[1] ?? tag);
const bare = (repo) => repo.split("/")[1];
const prUrl = (repo, n) => `https://github.com/${repo}/pull/${n}`;

/** The one line, which is also its own idempotency key. */
export const lineFor = ({ repo, tag, prRepo = repo, pr }) => `Live: ${bare(repo)} ${labelOf(tag)} contains ${prUrl(prRepo, pr)}`;

export const FOOTER = "<sub>Said by the release machinery when that release went live (postmark-office `deploy/live-line.mjs`, POS-1412). It records no rung and closes nothing.</sub>";

const CARRIER_HEAD = /^(main|train\/.+|release\/.+|settlement\/.+|take-main\/.+|train-copy\/.+)$/;
// A week is named either way (POS-1574): `takes-w54` and `takes-y1-w31`, "takes w54" and "takes y1-w31".
const CARRIER_NAME = /(?:^|[/-])takes?-(?:main|(?:y\d{1,2}-)?w\d+)\b|train-cop(?:y|ies)/i;
const CARRIER_TITLE = /\btakes (?:main|train\/|(?:y\d{1,2}-)?w\d+)\b|\btrain cop(?:y|ies)\b/i;

/** A ship, a take-main or a train copy from this repository: its work is said under the PR that made it. */
export function isCarrier(pr, repo) {
  if (pr?.head?.repo?.full_name !== repo) return false;
  const head = pr.head?.ref ?? "";
  return CARRIER_HEAD.test(head) || CARRIER_NAME.test(head) || CARRIER_TITLE.test(pr.title ?? "");
}

/** A refusal of the arguments (exit 2), apart from a read or a post that failed (exit 1). */
export class UsageError extends Error {}

/**
 * Say each live fix on its town issue. Everything GitHub is reached through `fetch`
 * at `api`, so a test hands both and nothing real is touched.
 */
export async function liveLine({
  repo, to, from = null, token, api = DEFAULT_API, fetch: f = globalThis.fetch,
  log = (s) => console.log(s), town = TOWN_REPO, office = OFFICE_REPO, dryRun = false,
}) {
  const kind = kindOf(repo);
  if (!kind) throw new UsageError(`--repo ${repo} is not one this tool says: ${OFFICE_REPO}, ${SITE_REPO} or ${WORLD_REPO}`);
  if (!tagOrder(to, kind)) throw new UsageError(`--to ${to} is not a ${kind === "settlement" ? "settlement/S<n>" : "release/<year>-w<week>[.k]"} tag`);
  if (from != null && !tagOrder(from, kind)) throw new UsageError(`--from ${from} is not a tag of the same kind as --to`);
  if (!token) {
    log(`[live-line] no usable GitHub credential: nothing read, nothing posted for ${repo} ${to}. The fixes it carries are live and unsaid; run it again by hand once the credential is back.`);
    return { said: false, reason: "no-credential", posted: [] };
  }
  const base = api.replace(/\/+$/, "");
  const call = async (path, { method = "GET", body = null } = {}) => {
    const res = await f(`${base}/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "postmark-live-line",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* the status is the answer */ }
    return { ok: res.ok, status: res.status, json };
  };
  const must = async (path) => {
    const r = await call(path);
    if (!r.ok) throw new Error(`GitHub answered ${r.status} to GET ${path}`);
    return r.json;
  };
  // A listing read to its end; hitting the page cap is a refusal, never a silent denominator.
  const all = async (path) => {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const got = await must(`${path}${sep}per_page=${PAGE}&page=${page}`);
      if (!Array.isArray(got)) throw new Error(`GitHub's answer to ${path} is not a list`);
      out.push(...got);
      if (got.length < PAGE) return out;
    }
    throw new Error(`${path} runs past ${MAX_PAGES} pages of ${PAGE}; refusing to say a capped list`);
  };

  // ── the range ─────────────────────────────────────────────────────────────
  if (from == null) {
    const want = tagOrder(to, kind);
    const below = (await all(`repos/${repo}/tags`))
      .map((t) => ({ name: t.name, order: tagOrder(t.name, kind) }))
      .filter((t) => t.order && cmp(t.order, want) < 0)
      .sort((a, b) => cmp(b.order, a.order));
    if (!below.length) throw new Error(`no ${kind} tag below ${to} in ${repo}; name the live one with --from`);
    from = below[0].name;
    log(`[live-line] ${repo}: the release before ${to} is ${from} (the newest of its kind below it)`);
  }

  const rangeCommits = async (r, a, b) => {
    const commits = [];
    let status = null;
    let total = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const got = await must(`repos/${r}/compare/${a}...${b}?per_page=${PAGE}&page=${page}`);
      status = got.status;
      total = got.total_commits;
      if (status === "identical" || status === "behind") return { status, commits: [] };
      commits.push(...(got.commits ?? []));
      if (!got.commits?.length || commits.length >= total) break;
    }
    if (commits.length < total) throw new Error(`${r} ${a}...${b} holds ${total} commits and only ${commits.length} were read; refusing to say a capped range`);
    return { status, commits };
  };

  // The PRs a range holds, each confirmed by GitHub: merged, and its merge commit in the range.
  const prsIn = async (r, commits) => {
    const shas = new Set(commits.map((c) => c.sha));
    const proposed = [...new Set(commits.map((c) => proposedPr(c.commit?.message)).filter((n) => n != null))].sort((a, b) => a - b);
    const prs = [];
    for (const n of proposed) {
      const pr = await must(`repos/${r}/pulls/${n}`);
      if (!pr.merged_at || !shas.has(pr.merge_commit_sha)) continue;
      if (isCarrier(pr, r)) {
        log(`[live-line] ${r}#${n} is a carrier (head ${pr.head.ref}: "${pr.title}"); its work is said under the PR that made it`);
        continue;
      }
      const messages = (await all(`repos/${r}/pulls/${n}/commits`)).map((c) => c.commit?.message ?? "");
      prs.push({ n, refs: townRefs([pr.title ?? "", pr.body ?? "", ...messages].join("\n")) });
    }
    return prs;
  };
  const filesOf = async (r, n) => (await all(`repos/${r}/pulls/${n}/files`)).flatMap((x) => [x.filename, x.previous_filename].filter(Boolean));

  // The office's pinned World files at a ref, or null when the office pins none there (a 404, and only a 404).
  const pinsAt = async (ref) => {
    const r = await call(`repos/${office}/contents/${PINS_PATH}?ref=${encodeURIComponent(ref)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub answered ${r.status} reading ${office} ${PINS_PATH} at ${ref}`);
    const pins = JSON.parse(Buffer.from(String(r.json?.content ?? ""), "base64").toString("utf8"));
    return { worldRepo: pins.world_repo ?? WORLD_REPO, commit: pins.world_commit, paths: Object.keys(pins.files ?? {}) };
  };

  const wanted = new Map(); // town issue -> [lines]
  const want = (issue, line) => { if (!wanted.has(issue)) wanted.set(issue, []); if (!wanted.get(issue).includes(line)) wanted.get(issue).push(line); };
  const rides = [];

  const { status, commits } = await rangeCommits(repo, from, to);
  if (!commits.length) log(`[live-line] ${repo} ${from}...${to} is ${status}: nothing new went live`);

  let pinned = null;
  if (kind === "settlement") {
    pinned = await pinsAt("main");
    pinned = new Set(pinned?.paths ?? []);
  }
  for (const pr of await prsIn(repo, commits)) {
    if (!pr.refs.length) continue;
    if (pinned?.size) {
      const touched = (await filesOf(repo, pr.n)).filter((p) => pinned.has(p));
      if (touched.length) {
        rides.push({ pr: pr.n, refs: pr.refs, touched });
        log(`[live-line] ${repo}#${pr.n} touches office-pinned World code (${touched.join(", ")}): it goes live with the office release that pins it, so ${labelOf(to)} does not say it`);
        continue;
      }
    }
    for (const issue of pr.refs) want(issue, lineFor({ repo, tag: to, pr: pr.n }));
  }

  // The office release that moved the World pin makes that pinned World code live.
  if (repo === OFFICE_REPO) {
    const [was, now] = [await pinsAt(from), await pinsAt(to)];
    if (now && !was) log(`[live-line] ${to} is the first office release to pin World code (${now.commit}); nothing pinned was live before it, so nothing rides it`);
    if (now && was && now.commit !== was.commit) {
      const paths = new Set([...was.paths, ...now.paths]);
      const world = await rangeCommits(now.worldRepo, was.commit, now.commit);
      for (const pr of await prsIn(now.worldRepo, world.commits)) {
        if (!pr.refs.length) continue;
        if (!(await filesOf(now.worldRepo, pr.n)).some((p) => paths.has(p))) continue;
        for (const issue of pr.refs) want(issue, lineFor({ repo, tag: to, prRepo: now.worldRepo, pr: pr.n }));
      }
    }
  }

  // ── say it, once per line ─────────────────────────────────────────────────
  const posted = [];
  const already = [];
  for (const issue of [...wanted.keys()].sort((a, b) => a - b)) {
    const lines = wanted.get(issue);
    const head = await call(`repos/${town}/issues/${issue}`);
    if (head.status === 404) { log(`[live-line] ${town}#${issue} does not exist; ${lines.length} line(s) unsaid`); continue; }
    if (!head.ok) throw new Error(`GitHub answered ${head.status} to GET repos/${town}/issues/${issue}`);
    if (head.json?.pull_request) { log(`[live-line] ${town}#${issue} is a pull request, not a bug; nothing said there`); continue; }
    const said = new Set((await all(`repos/${town}/issues/${issue}/comments`))
      .flatMap((c) => String(c.body ?? "").split(/\r?\n/).map((l) => l.trim())));
    const missing = lines.filter((l) => !said.has(l));
    if (!missing.length) { already.push(issue); log(`[live-line] ${town}#${issue} already carries ${lines.length === 1 ? "its line" : `all ${lines.length} lines`}`); continue; }
    const body = `${missing.join("\n")}\n\n${FOOTER}`;
    if (dryRun) { log(`[live-line] DRY RUN — would comment on ${town}#${issue}:\n${body}`); posted.push({ issue, lines: missing, dryRun: true }); continue; }
    const r = await call(`repos/${town}/issues/${issue}/comments`, { method: "POST", body: { body } });
    if (!r.ok) throw new Error(`GitHub answered ${r.status} to the comment on ${town}#${issue}; ${posted.length} issue(s) were said before it, and a re-run says the rest`);
    posted.push({ issue, lines: missing });
    log(`[live-line] said on ${town}#${issue}: ${missing.join(" · ")}`);
  }
  log(`[live-line] ${repo} ${from}...${to}: ${commits.length} commit(s); ${posted.length} town issue(s) ${dryRun ? "would be " : ""}said, ${already.length} already said${rides.length ? `, ${rides.length} PR(s) left to the office release that pins them` : ""}`);
  return { said: true, from, to, posted, already, rides };
}

function argOf(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}

export async function run() {
  const repo = argOf("repo");
  const to = argOf("to");
  if (!repo || !to) {
    console.error("usage: node deploy/live-line.mjs --repo postmark-town/<postmark-office|postmark-site|postmark-world> --to <tag> [--from <tag>] [--dry-run] [--credentials <file>] [--api <base>]");
    return 2;
  }
  const credPath = argOf("credentials", process.env.LIVE_LINE_CRED || DEFAULT_CRED);
  let token = null;
  try { token = existsSync(credPath) ? tokenFrom(readFileSync(credPath, "utf8")) : null; } catch { token = null; }
  try {
    await liveLine({
      repo, to, from: argOf("from"), token,
      api: argOf("api", process.env.LIVE_LINE_API || DEFAULT_API),
      dryRun: process.argv.includes("--dry-run"),
    });
    return 0;
  } catch (err) {
    console.error(`[live-line] FAILED: ${err.message}`);
    return err instanceof UsageError ? 2 : 1;
  }
}

// ── entry guard ──────────────────────────────────────────────────────────────
// The realpath compare (settlement-escalate.mjs's, for the junction lesson of
// 2026-09-05); test/cli-guard.test.mjs spawns it plain and through a junction.
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) run().then((c) => { process.exitCode = c; });
