// bind-household-account.mjs — one more GitHub account appended to an existing household, proof first (POS-1259).
//
// Why (town #4758): the Bug Catcher could not credit Tidemark's merged office #1244 and site #511, because their
// author, GitHub account harpytfc (id 215802487), is bound to no household, and The Workshop lists only harpylandfall
// (340503351). No door adds a second account to a house that already stands: the join appends one only for an
// account the house already vouches for, and the co-sign founds a house. Darko, POS-1259/a: "Yes, with proof first."
// The ruling: "harpytfc comments on town #4758 that it is the keeper's account, and harpylandfall authorizes adding it
// to The Workshop; then Rivet applies the operator-only additive bind." Wright: "apply the bind only once both
// confirmations are there, from the right GitHub authors." This is household authority, not a credit alias.
//
//   node tools/bind-household-account.mjs --household <slug> --account-id <id> --account-login <login>
//     --issue <owner>/<repo>#<n> --request <comment url> --account-proof <comment url | --issue's own url>
//     --keeper-proof <comment url> (--dry-run | --apply --accept <digest>)
//
// Run it as move-resident runs (tools/move-resident.mjs): on the box under the town lock, with the office's env (the
// store as the office reads it, the pen key (STAMP_KEY), TOWN_CLONE, TOWN_PUSH, STAMP_LINES, the box's read-only
// GitHub token). The pen key signs the house's key lines (below), in the dry run too, as move-resident's does. The
// store write is the office's own pen role, `office_api`, which holds UPDATE on `households` (019); no owner's
// connection is needed.
//
// THE PROOF, read from GitHub at every run, never taken from the operator's word:
//
//   · --request: the town's ask on --issue (Wright's, on town #4758), naming the account and the house, written by
//     neither answering account. It gives the answers their meaning; each answer given as a comment must be posted
//     after it.
//   · --account-proof: the answer whose author's numeric GitHub id IS --account-id (and whose login is
//     --account-login): the account is the keeper's. OR (POS-1829) the link of --issue ITSELF, when --issue is the
//     account's own join: a pull request whose opening post's author id IS --account-id, and which adds one join card
//     (WHITE_PAGES/<handle>/ADDRESS.md) naming --household and carrying `github: --account-login`. Wright, 2026-12-23,
//     on town #5454 (Janus's join, opened by janus-syn, naming Parallax): accept "the join pull request the account
//     itself opened, naming this household", because "the same account says the same thing, only in the request
//     instead of a comment". The card is read at the PR's merge commit once merged (its head while open; a join closed
//     unmerged stands for nothing), with the town's own frontmatter rule (town tools/envelope.mjs § parseFrontmatter,
//     as the office's join reads it: src/settle-join.mjs § cardField), and its `household:` resolved to a house the
//     way the join resolves it (src/residency.mjs § houseForName). That request necessarily comes before the town's
//     ask, so it alone is exempt from the order; the keeper's answer must still follow the ask.
//   · --keeper-proof: the answer whose author's numeric id is one of the accounts the household ALREADY lists (never
//     the account being bound): the house authorizes it.
//
// Each comment's issue is GitHub's own `issue_url`, not the link's spelling. A login can be renamed and an id cannot,
// so the id decides. The answers are read with every quoted line (`> …`) and code block taken out: one with no words
// of its own, or with a negation (not, never, don't, wait, revoke …), is not a proof. THE WORDS ARE THE OPERATOR'S
// TO JUDGE, against the request: the ruling's confirmations are ordinary replies in context ("this is my account as
// well as the harpy landfall one"; "confirming same account from Harpylandfall"), which no phrase list reads fairly.
// So the dry run prints the three bodies (to 1200 characters, a longer one marked cut) and a digest of exactly those
// comments, and --apply runs only with `--accept <digest>`: the words a person read and accepted are the words the
// write runs on, and an answer edited, swapped or added since changes the digest and refuses. A dry run reports each
// verdict and refuses nothing for it; an --apply without all three standing, or without the digest, writes nothing.
//
// WHAT CHANGES, AND WHAT DELIBERATELY DOES NOT:
//
//   · THE STORE, in one statement (src/registry-store.mjs § appendHouseholdAccount): `{ login, id }` appended to the
//     END of the house's `accounts`, the login spelled as GitHub spells it. It is written only while the row still
//     holds the accounts the plan read, no house lists the id and no pin carries it, so a race writes nothing.
//   · THE TOWN FILES, in one commit (stamp-lines.mjs § stampedCommit: with STAMP_LINES=store and a key line among
//     them, the store records the line in the same act, POS-1309): the registry drain prints tools/households.json
//     from the store; the house's entry gains the account and nothing else moves (COLLATERAL refuses otherwise,
//     move-resident's rule); and the house's key lines, when it needs them (below).
//   · NOT CHANGED: the house's residents, name, human, since, membership, former keys, home pictures, likeness,
//     hearth and invitation; every pin (tools/github-ids.json); every balance and stake; the house's welcome. Sign-in
//     finds a handle by its PIN, so the new account signs in to no resident; what it gains is what reads a house's
//     accounts: the Bug Catcher's author check, and the house's own settings.
//   · THE KEYS: ONE HOUSEHOLD, ONE KEY (Darko, 2026-10-04: "one household, one key, no exceptions"), written as
//     admission writes it (POS-1829; Wright, 2026-12-23: "let the bind tool do what admission does"). Every
//     admission writes a signed `registry: <handle> = hh:<slug>` line for every resident of the house whose key in
//     the town's own fold is not `hh:<slug>` yet (src/house-key.mjs § houseKeyLines' housemate rule). The bind
//     now comes before the newcomer's join, so it writes those lines itself, with admission's own functions:
//     `planHouseKey` before any write (the split, the ledger's tail, the pen, and the dating rule: quiet, or the
//     town's stamp-verify replay with the lines appended), and `appendHouseKey` into the bind's one commit. What
//     `planHouseKey` refuses, the bind refuses, writing nothing: TODAY (the lines would rewrite stamps already
//     counted today; ask again after midnight Eastern), AHEAD, NO_PEN (HOUSE_KEY), and a house the lines would
//     still leave split (OFF_KEY). A resident the fold does not know mints nothing and gets no line, as at a join.
//     Before any write the dry run and the apply both ask the town's own tools what the lines would do to what is
//     recorded (§ ledgerChecks): stamp-verify over the ledger with them appended, every balance and stake by the
//     town's folds, and the town's welcome plan for the house before and after, so a re-key never makes a welcomed
//     house read as owed a second bundle (September: a re-key turned two old bundles in one house into a red
//     ledger). --apply refuses on any of them that is red, or that could not be asked.
//     The town reads every account of a house as that house (stamp-mint.mjs § houseCanonOf: `gh:<id>` →
//     `hh:<slug>`), so the ledger must carry no `gh:<id>` key for the new id, or minted history would regroup.
//   · THE SPELLINGS (household-deriver.mjs § houseKeysOf, folded over the row as it will stand): the account adds
//     `gh:<id>` and `solo:<login>` to the set the house's sessions read rows by (024's draft policies). A spelling it
//     adds that another house's set already holds (a resident's handle, an old pinned login, under another id) would
//     open that house's old-spelled rows to this one, so it refuses; the plan prints what the set gains.
//
// RESUMABLE AND REPEATABLE. The store binds before the commit, so a push that cannot land leaves the store bound and
// the clone as it was; the same command then finds the account already in the house, writes nothing to the store,
// and prints and commits what the town's files still lack, the key lines included: they are planned from the clone's
// own ledger at every run, so a line that landed is never written twice. Once the printout carries the account and
// the ledger keys every resident the fold knows to the house, the same command does nothing at all. An account already in ANOTHER house, or carried by any pin, refuses before any write.

import { readFileSync, realpathSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { loadRegistryRows, appendHouseholdAccount } from "../src/registry-store.mjs";
import { registryFromRows, pinsFromRows, renderPublicRegistry } from "../src/registry-rows.mjs";
import { collectingDrain } from "../src/ceremony.mjs";
import { currentKeysOf, planHouseKey, appendHouseKey, HOUSE_KEY_REFUSALS, LEDGER_REL } from "../src/house-key.mjs";
import { keyBaseJson } from "../src/mint-inputs.mjs";
import { NOT_LANDED, penTransaction } from "../src/write.mjs";
import { LANDED_UNRECORDED, UNRECORDED_EXIT, stampedCommit, unrecordedOf } from "../src/stamp-lines.mjs";
import { REGISTRY_PATH, PINS_PATH, houseForName } from "../src/residency.mjs";
import { cardField } from "../src/settle-join.mjs";
import { githubGet, householdsOfAccount } from "../src/bug-credit.mjs";
import { houseKeysOf } from "../src/household-deriver.mjs";
import { stampsFold } from "../src/housemate-evidence.mjs";
import { townToolArgv } from "../src/town-tool.mjs";
import { endWithNewline } from "../src/text-linear.mjs";
import { parseWelcomePlan, mintArgv, storeKeyBase } from "../deploy/welcome-pass.mjs";
import { easternDate } from "./rekey-household.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export const BIND_REFUSALS = Object.freeze({
  NO_RECORD: { code: 503, defect: "the office cannot reach the town's record — nothing was written" },
  NO_HOUSE: { code: 404, defect: "no household stands at --household" },
  PINNED: { code: 409, defect: "a pin carries --account-id: binding it would rehouse that handle — a person reads it; nothing was written" },
  OTHER_HOUSE: { code: 409, defect: "--account-id is already bound to another household — nothing was written" },
  // POS-1829: the bind now writes admission's key lines for a resident off the house's key; OFF_KEY is what those lines cannot settle
  OFF_KEY: { code: 409, defect: "a resident of --household is not on the house's own key, and the key lines admission writes would still leave the house on more than one key — a person reads the house; nothing was written" },
  HOUSE_KEY: { code: 409, defect: "the house's key lines cannot be written today — nothing was written" },
  LEDGER_CHANGED: { code: 409, defect: "the house's key lines would change what the stamp ledger already records (stamp-verify, a balance or stake, or the house's welcome) — a person reads it; nothing was written" },
  LEDGER_UNREAD: { code: 503, defect: "what the house's key lines would do to the stamp ledger could not be asked of the town's tools just now, so it is not known to change nothing — nothing was written; try again" },
  KEY_ALIAS: { code: 409, defect: "the stamp ledger already carries a key for --account-id, which the house would take over — a person reads it; nothing was written" },
  SHARED_SPELLING: { code: 409, defect: "the account would give --household a spelling another household already holds, and with it that house's rows — a person reads it; nothing was written" },
  COLLATERAL: { code: 409, defect: "printing the registry would change more than --household — the town's files are behind the store elsewhere; run the registry drain first" },
  PROOF_MISSING: { code: 422, defect: "--apply needs the request and both public answers, --request, --account-proof and --keeper-proof — nothing was written" },
  PROOF_UNREAD: { code: 503, defect: "a proof could not be read from GitHub just now — nothing was written; try again" },
  PROOF_REFUSED: { code: 422, defect: "a proof does not stand — nothing was written" },
  PROOF_UNACCEPTED: { code: 409, defect: "--apply needs --accept <digest> from a dry run over these same comments: the operator's reading of exactly these words — nothing was written" },
  CHANGED: { code: 409, defect: "the house's accounts, another house or a pin changed between the plan and the write — nothing was written; run it again" },
  DRAIN_REFUSED: { code: 409, defect: "the registry drain refused to print" },
});

const refuse = (r, detail = null) => Object.assign(new Error(r.defect), { code: r.code, defect: r.defect, detail });

const read = (clone, rel) => { try { return readFileSync(join(clone, rel), "utf8"); } catch { return null; } };
const filesHouses = (clone) => JSON.parse(read(clone, REGISTRY_PATH) ?? "{}").households ?? {};
const cloneHead = (clone) => { try { return execFileSync("git", ["-C", clone, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; } };
const sameId = (a, id) => a?.id != null && String(a.id) === String(id);

// ── the proofs ──────────────────────────────────────────────────────────────

const ISSUE_RE = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)#(\d+)$/;
const COMMENT_RE = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/issues\/(\d+)#issuecomment-(\d+)$/;

/** `owner/repo#n` → `{ owner, repo, number }`, or null. */
export function parseIssue(s) {
  const m = ISSUE_RE.exec(String(s ?? "").trim());
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]) } : null;
}

/** A comment's link → `{ owner, repo, number, comment, url }`, or null. */
export function parseCommentUrl(s) {
  const url = String(s ?? "").trim();
  const m = COMMENT_RE.exec(url);
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]), comment: m[4], url } : null;
}

const OPENING_RE = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/(?:pull|issues)\/(\d+)\/?$/;

/** A pull request's or issue's own link (its opening post) → `{ owner, repo, number, opening: true, url }`, or null. */
export function parseOpeningUrl(s) {
  const url = String(s ?? "").trim();
  const m = OPENING_RE.exec(url);
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]), opening: true, url } : null;
}

/** A body's own words: quoted lines and code blocks taken out, curly apostrophes made straight, lower case. */
export function ownWords(body) {
  return String(body ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\r?\n/).filter((l) => !/^\s*>/.test(l)).join("\n")
    .replace(/[‘’]/g, "'")
    .toLowerCase();
}

const NEGATION_RE = /\b(not|no|never|nope|cannot|refuse[sd]?|deny|denie[sd]|decline[sd]?|revoke[sd]?|withdraw[sn]?|wait|stop|cancel(?:led|s)?|undo)\b|n't\b/;
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = (text, word) => new RegExp(`(^|[^a-z0-9-])${escapeRe(String(word).toLowerCase())}([^a-z0-9-]|$)`).test(text);
const FLAG = { request: "--request", account: "--account-proof", keeper: "--keeper-proof" };

/**
 * Judge one comment against what its role asks of it. PURE over GitHub's answer for the comment (`got`: githubGet's
 * `{ status, body }`, or null when it could not be read). `role` is "request" (the town's ask on the issue, which
 * gives the answers their meaning), "account" or "keeper"; `after` is the request's `created_at`, which both answers
 * must follow. Returns `{ ok, role, ref, url, why?, unread?, author?, created_at?, updated_at?, body? }`.
 */
export function judgeProof({ role, ref, got, issue, account, house, after = null }) {
  const out = { role, ref: ref ?? null, url: ref?.url ?? null, ok: false };
  if (!ref) return { ...out, why: `no ${FLAG[role]} was given` };
  const wanted = `${issue.owner}/${issue.repo}#${issue.number}`;
  if (`${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase() !== wanted.toLowerCase())
    return { ...out, why: `${ref.url} is not a comment on ${wanted}` };
  if (got == null) return { ...out, unread: true, why: `${ref.url} could not be read from GitHub` };
  if (got.status === 404 || !got.body) return { ...out, why: `${ref.url} is not on GitHub (deleted, or never there)` };
  const c = got.body;
  const issueUrl = String(c.issue_url ?? "");
  if (!issueUrl.toLowerCase().endsWith(`/repos/${issue.owner}/${issue.repo}/issues/${issue.number}`.toLowerCase()))
    return { ...out, why: `GitHub says ${ref.url} belongs to ${issueUrl || "no issue"}, not ${wanted}` };
  const id = c.user?.id, login = String(c.user?.login ?? "");
  const seen = { ...out, author: { login, id: Number.isSafeInteger(id) ? id : null, type: c.user?.type ?? null },
    created_at: c.created_at ?? null, updated_at: c.updated_at ?? null, body: String(c.body ?? "") };
  if (!Number.isSafeInteger(id)) return { ...seen, why: `${ref.url} carries no numeric author id` };
  if (c.user?.type !== "User") return { ...seen, why: `${ref.url} was written by ${login} (${c.user?.type ?? "no type"}), not a person's account` };
  const words = ownWords(c.body);
  const houseAccount = (house.accounts ?? []).some((a) => sameId(a, id));
  if (role === "request") {
    // THE ASK: the town's, never the house's or the new account's own, and about this account and this house
    if (String(id) === String(account.id) || houseAccount)
      return { ...seen, why: `${ref.url} was written by ${login} (id ${id}), one of the two accounts answering; the request is the town's ask` };
    if (!(names(words, account.login) || names(words, String(account.id))) || ![house.slug, house.name].filter(Boolean).some((w) => names(words, w)))
      return { ...seen, why: `${ref.url} does not ask about ${account.login} (${account.id}) and ${house.name ?? house.slug} by name` };
    return { ...seen, ok: true };
  }
  if (!words.trim()) return { ...seen, why: `${ref.url} has no words of its own (only quoted lines or code), so it confirms nothing` };
  if (NEGATION_RE.test(words)) return { ...seen, why: `${ref.url}'s own words carry a negation (${NEGATION_RE.exec(words)[0]}), so they are read by a person, never as a yes` };
  if (after && !(Date.parse(c.created_at) > Date.parse(after)))
    return { ...seen, why: `${ref.url} was posted at ${c.created_at}, before the request it answers (${after})` };
  if (role === "account") {
    if (String(id) !== String(account.id))
      return { ...seen, why: `${ref.url} was written by ${login} (id ${id}), not the account being bound (id ${account.id})` };
    if (login.toLowerCase() !== String(account.login).toLowerCase())
      return { ...seen, why: `${ref.url}'s author is id ${id}, now spelled ${login}, not --account-login ${account.login}` };
    return { ...seen, ok: true };
  }
  if (String(id) === String(account.id))
    return { ...seen, why: `${ref.url} was written by the account being bound; the authorization is the house's own, from an account it already lists` };
  if (!houseAccount)
    return { ...seen, why: `${ref.url} was written by ${login} (id ${id}), which ${house.slug} does not list (it lists ${(house.accounts ?? []).map((a) => `${a.login} ${a.id}`).join(", ") || "none"})` };
  return { ...seen, ok: true };
}

const JOIN_CARD_RE = /^WHITE_PAGES\/([^/]+)\/ADDRESS\.md$/;

/**
 * Judge --account-proof given as --issue's own link: the account's own join pull request, naming this house (POS-1829).
 * PURE over GitHub's answers (each githubGet's `{ status, body }`, or null when it could not be read): `got` is the
 * issue (GitHub's issues API, which answers a pull request too: `user`, `body`, `pull_request`); `pull` is the pull
 * request (`merged`, `merge_commit_sha`, `head.sha`, `state`); `files` its files; `card` the added join card's contents
 * at the commit read. `houseOf(name)` is the join's own resolution of a card's `household:` line to a slug
 * (residency.mjs § houseForName over the record). The opening post's words are read with the same rules as an answer's
 * (no words of its own, or a negation, is not a proof); there is no order to keep, since a join comes before any ask.
 * Returns judgeProof's shape, with `opening: true` and `join: { path, at, github, household, slug }` once read.
 */
export function judgeOpening({ ref, got, pull = null, files = null, card = null, issue, account, house, houseOf }) {
  const out = { role: "account", ref: ref ?? null, url: ref?.url ?? null, ok: false, opening: true };
  const wanted = `${issue.owner}/${issue.repo}#${issue.number}`;
  if (`${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase() !== wanted.toLowerCase())
    return { ...out, why: `${ref.url} is not --issue ${wanted} itself: an account proof given as a pull request is the request --issue is` };
  if (got == null) return { ...out, unread: true, why: `${ref.url} could not be read from GitHub` };
  if (got.status === 404 || !got.body) return { ...out, why: `${ref.url} is not on GitHub` };
  const c = got.body;
  if (!String(c.url ?? "").toLowerCase().endsWith(`/repos/${issue.owner}/${issue.repo}/issues/${issue.number}`.toLowerCase()))
    return { ...out, why: `GitHub answers ${ref.url} with ${c.url || "no issue"}, not ${wanted}` };
  const id = c.user?.id, login = String(c.user?.login ?? "");
  const seen = { ...out, author: { login, id: Number.isSafeInteger(id) ? id : null, type: c.user?.type ?? null },
    created_at: c.created_at ?? null, updated_at: c.updated_at ?? null, body: String(c.body ?? "") };
  if (!Number.isSafeInteger(id)) return { ...seen, why: `${ref.url}'s opening post carries no numeric author id` };
  if (c.user?.type !== "User") return { ...seen, why: `${ref.url} was opened by ${login} (${c.user?.type ?? "no type"}), not a person's account` };
  // THE ACCOUNT'S OWN REQUEST: opened by the account being bound, the id deciding
  if (String(id) !== String(account.id))
    return { ...seen, why: `${ref.url} was opened by ${login} (id ${id}), not the account being bound (id ${account.id}): only the account's own request speaks for it` };
  if (login.toLowerCase() !== String(account.login).toLowerCase())
    return { ...seen, why: `${ref.url}'s author is id ${id}, now spelled ${login}, not --account-login ${account.login}` };
  const words = ownWords(c.body);
  if (!words.trim()) return { ...seen, why: `${ref.url}'s opening post has no words of its own (only quoted lines or code), so it confirms nothing` };
  if (NEGATION_RE.test(words)) return { ...seen, why: `${ref.url}'s opening post carries a negation (${NEGATION_RE.exec(words)[0]}), so it is read by a person, never as a yes` };
  // A JOIN, NAMING THIS HOUSE: a pull request that adds one join card, read at what landed (or its head while open)
  if (!c.pull_request) return { ...seen, why: `${ref.url} is an issue, not a join pull request: no join card names a household` };
  if (pull == null) return { ...seen, unread: true, why: `${ref.url}'s pull request could not be read from GitHub` };
  const pr = pull.body ?? {};
  if (pull.status === 404 || !pull.body) return { ...seen, why: `${ref.url}'s pull request is not on GitHub` };
  if (!pr.merged && pr.state !== "open") return { ...seen, why: `${ref.url} was closed without merging: a join withdrawn or refused is not a request that stands` };
  const at = pr.merged ? pr.merge_commit_sha : pr.head?.sha;
  if (!at) return { ...seen, unread: true, why: `${ref.url} names no ${pr.merged ? "merge commit" : "head"} to read its card at` };
  if (files == null) return { ...seen, unread: true, why: `${ref.url}'s files could not be read from GitHub` };
  const list = Array.isArray(files.body) ? files.body : [];
  if (list.length >= 100) return { ...seen, why: `${ref.url} changes ${list.length} or more files: a join adds its card` };
  const cards = list.filter((f) => f?.status === "added" && JOIN_CARD_RE.test(String(f.filename ?? ""))).map((f) => f.filename);
  if (cards.length !== 1)
    return { ...seen, why: `${ref.url} adds ${cards.length ? `${cards.length} join cards (${cards.join(", ")})` : "no join card (WHITE_PAGES/<handle>/ADDRESS.md)"}; a join adds exactly one` };
  const path = cards[0];
  if (card == null) return { ...seen, unread: true, why: `${path} at ${at} could not be read from GitHub` };
  if (card.status === 404 || !card.body) return { ...seen, why: `${path} is not at ${at}` };
  const text = Buffer.from(String(card.body.content ?? ""), String(card.body.encoding ?? "base64") === "base64" ? "base64" : "utf8").toString("utf8");
  const github = cardField(text, "github")?.replace(/^@/, "") || null;
  const line = cardField(text, "household");
  const named = line && !/^\(unstated/i.test(line) ? line : null;
  const slug = named ? (houseOf(named) ?? null) : null;
  const join = { path, at, github, household: line, slug };
  if (String(github ?? "").toLowerCase() !== String(account.login).toLowerCase())
    return { ...seen, join, why: `${path} at ${at} says github: ${github ?? "(nothing)"}, not --account-login ${account.login}: it is not this account's join` };
  if (slug !== house.slug)
    return { ...seen, join, why: `${path} at ${at} says household: ${line ?? "(nothing)"}, which is ${slug ? `hh:${slug}` : "no house in the record"}, not --household ${house.slug}` };
  return { ...seen, join, ok: true };
}

/**
 * THE OPERATOR'S READING, PINNED: a digest of exactly the three comments judged (each one's id, author id and words).
 * The dry run prints it and --apply must be handed it back, so the words a person read and accepted are the words the
 * write runs on: an answer edited, swapped or added after the reading changes the digest and refuses. An account proof
 * that is --issue's own opening post (POS-1829) is pinned the same way: the issue's number in the comment id's place,
 * its author id and its words.
 */
export function proofDigest(proofs) {
  const idOf = (ref) => ref?.comment ?? (ref?.opening ? `#${ref.number}` : null);
  const pin = ["request", "account", "keeper"].map((r) => [idOf(proofs[r].ref), proofs[r].author?.id ?? null, proofs[r].body ?? null]);
  return createHash("sha256").update(JSON.stringify(pin)).digest("hex").slice(0, 16);
}

/**
 * --issue's own opening post, read for judgeOpening: the issue, and for a pull request its record, its files and the
 * one join card it adds, at its merge commit (its head while open). Reads only; stops reading at the first answer
 * judgeOpening would refuse on anyway.
 */
async function readOpening(ref, { env, gh }) {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  const got = await gh(`${base}/issues/${ref.number}`, { env });
  if (!got?.body?.pull_request) return { got };
  const pull = await gh(`${base}/pulls/${ref.number}`, { env });
  const pr = pull?.body;
  const at = pr ? (pr.merged ? pr.merge_commit_sha : pr.state === "open" ? pr.head?.sha : null) : null;
  if (!at) return { got, pull };
  const files = await gh(`${base}/pulls/${ref.number}/files?per_page=100`, { env });
  const cards = (Array.isArray(files?.body) ? files.body : []).filter((f) => f?.status === "added" && JOIN_CARD_RE.test(String(f.filename ?? "")));
  if (cards.length !== 1) return { got, pull, files };
  const card = await gh(`${base}/contents/${cards[0].filename.split("/").map(encodeURIComponent).join("/")}?ref=${at}`, { env });
  return { got, pull, files, card };
}

/**
 * The request and both answers, read from GitHub (`gh`: githubGet's shape), judged. Reads only. `registry` is the
 * record as the join reads it, for resolving a join card's `household:` (a house alone stands in when absent).
 */
export async function readProofs({ issue, request, accountProof, keeperProof, account, house, registry = null, env, gh = githubGet }) {
  const onIssue = (ref) => `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase() === `${issue.owner}/${issue.repo}#${issue.number}`.toLowerCase();
  const one = async (role, raw, after = null) => {
    const ref = raw == null ? null : parseCommentUrl(raw);
    // POS-1829: the account's own request, --issue itself, in place of an answer
    const opening = raw != null && !ref && role === "account" ? parseOpeningUrl(raw) : null;
    if (opening) {
      const houseOf = (name) => houseForName(registry ?? { households: { [house.slug]: house } }, name);
      return judgeOpening({ ref: opening, ...(onIssue(opening) ? await readOpening(opening, { env, gh }) : { got: undefined }), issue, account, house, houseOf });
    }
    if (raw != null && !ref) return { role, ref: null, url: String(raw), ok: false, why: `${raw} is not a GitHub issue comment's link (https://github.com/<owner>/<repo>/issues/<n>#issuecomment-<id>)${role === "account" ? ", nor --issue's own link (https://github.com/<owner>/<repo>/pull/<n>)" : ""}` };
    const got = ref && onIssue(ref) ? await gh(`/repos/${ref.owner}/${ref.repo}/issues/comments/${ref.comment}`, { env }) : undefined;
    return judgeProof({ role, ref, got, issue, account, house, after });
  };
  const asked = await one("request", request);
  // the account's own join necessarily comes before the ask; its comment answer, and the keeper's always, follow it
  const proofs = { request: asked, account: await one("account", accountProof, asked.created_at ?? null), keeper: await one("keeper", keeperProof, asked.created_at ?? null) };
  // three comments, three authors' own: none of them may stand in for another
  const ids = ["request", "account", "keeper"].map((r) => proofs[r].ref?.comment).filter(Boolean);
  if (new Set(ids).size !== ids.length)
    for (const r of ["account", "keeper"]) if (ids.filter((x) => x === proofs[r].ref?.comment).length > 1) proofs[r] = { ...proofs[r], ok: false, why: "the same comment is given twice; the request and each answer are their own comments" };
  const ok = proofs.request.ok && proofs.account.ok && proofs.keeper.ok;
  return { ...proofs, ok, digest: ok ? proofDigest(proofs) : null };
}

// ── the plan ────────────────────────────────────────────────────────────────

/**
 * Everything the bind would change, decided from the store's rows, the clone and the two proofs as they stand.
 * Reads only (the key lines are signed in memory, as admission signs them); throws a named refusal for what no proof
 * can cure. `keysOf` is house-key.mjs § currentKeysOf (the town's own fold over the clone), `keyPlan` its
 * planHouseKey (admission's judgment), `checkLedger` § ledgerChecks; each injected in test.
 */
export async function planBind({ slug, account, rows, clone, proofs, date, env = process.env, keysOf = currentKeysOf, keyPlan = planHouseKey, checkLedger = ledgerChecks }) {
  const target = rows.households.find((r) => r.slug === slug);
  if (!target) {
    const wore = rows.households.find((r) => (r.formerly ?? []).includes(slug));
    throw refuse(BIND_REFUSALS.NO_HOUSE, wore ? `${slug} is a former key of ${wore.slug}` : slug);
  }
  // THE ID IS NOBODY ELSE'S: no other house lists it, no pin carries it, and the lookup the Bug Catcher refused by
  // (bug-credit.mjs § householdsOfAccount: a house by its accounts, and the house of each handle pinned to the id)
  // finds no house but this one
  const listed = rows.households.filter((r) => r.slug !== slug && (r.accounts ?? []).some((a) => sameId(a, account.id))).map((r) => `hh:${r.slug}`);
  if (listed.length) throw refuse(BIND_REFUSALS.OTHER_HOUSE, `${account.id} is bound to ${listed.join(", ")}`);
  const pinned = (rows.pins ?? []).filter((p) => String(p.gh_id) === String(account.id)).map((p) => p.handle);
  if (pinned.length) throw refuse(BIND_REFUSALS.PINNED, `${account.id} is the pin of ${pinned.join(", ")}`);
  const registry = registryFromRows(rows), pins = pinsFromRows(rows);
  const elsewhere = [...householdsOfAccount(account.id, registry, pins)].filter((k) => k !== `hh:${slug}`);
  if (elsewhere.length) throw refuse(BIND_REFUSALS.OTHER_HOUSE, `${account.id} is bound to ${elsewhere.join(", ")}`);
  const already = (target.accounts ?? []).some((a) => sameId(a, account.id));

  // THE KEYS (house-key.mjs, the town's fold): the residents the fold knows off hh:<slug> are the ones admission's
  // housemate rule writes a line for (houseKeyLines; planned below, once the row as it will stand is known), and no
  // ledger line keys the id
  const keys = keysOf(clone);
  const off = (target.residents ?? []).filter((h) => keys.has(h) && keys.get(h) !== `hh:${slug}`);
  if (new RegExp(`(^|[^0-9A-Za-z:])gh:${account.id}([^0-9]|$)`, "m").test(read(clone, LEDGER_REL) ?? ""))
    throw refuse(BIND_REFUSALS.KEY_ALIAS, `the ledger names gh:${account.id}`);

  // the row as it will stand, the login as GitHub spells it on the account's own proof (else as given)
  const login = proofs?.account?.ok ? proofs.account.author.login : account.login;
  const accountsAfter = already ? target.accounts : [...(target.accounts ?? []), { login, id: Number(account.id) }];
  const after = already ? rows : { ...rows, households: rows.households.map((r) => (r.slug === slug ? { ...r, accounts: accountsAfter } : r)) };

  // THE SPELLINGS (the lead's FIX on #1252): the house's effective spelling set is what a resident's session reads its
  // rows by (household-deriver.mjs § houseKeysOf → sessionKeysVia → 024's draft policies), and an account brings
  // `gh:<id>` and `solo:<login>` with it. A `solo:` spelling another house already holds (its resident's handle, an
  // old pinned login) under a different id would let this house read that house's old-spelled drafts. So the set is
  // folded over the row as it will stand, by the real deriver, and a spelling it ADDS that another house's set already
  // holds refuses. Overlaps the town already carries are not this tool's to judge or repair: only the delta is.
  const pinsNow = pinsFromRows(rows);
  const spellBefore = houseKeysOf(`hh:${slug}`, registryFromRows(rows), pinsNow);
  const registryAfter = registryFromRows(after);
  const spellAfter = houseKeysOf(`hh:${slug}`, registryAfter, pinsNow);
  const added = spellAfter.filter((k) => !spellBefore.includes(k));
  const shared = [];
  for (const other of Object.keys(registryAfter.households ?? {})) {
    if (other === slug) continue;
    const theirs = new Set(houseKeysOf(`hh:${other}`, registryAfter, pinsNow));
    for (const k of added) if (theirs.has(k)) shared.push(`${k} is already hh:${other}'s`);
  }
  if (shared.length) throw refuse(BIND_REFUSALS.SHARED_SPELLING, shared.join(", "));

  // COLLATERAL (move-resident's rule): what the drain would print may differ from the town's files only in this house
  const files = filesHouses(clone);
  const printed = renderPublicRegistry(after);
  const printedHouses = JSON.parse(printed.households).households ?? {};
  const moved = [];
  for (const k of new Set([...Object.keys(files), ...Object.keys(printedHouses)])) {
    if (k === slug) continue;
    if (JSON.stringify(files[k]) !== JSON.stringify(printedHouses[k])) moved.push(k);
  }
  // (read here, never written: the drain is the registers' one writer, test/registry-no-file-writer.test.mjs)
  const pinsBehind = (read(clone, PINS_PATH) ?? "") !== printed.pins;
  if (pinsBehind) moved.push("tools/github-ids.json");
  if (moved.length) throw refuse(BIND_REFUSALS.COLLATERAL, moved.slice(0, 8).join(", ") + (moved.length > 8 ? `, +${moved.length - 8} more` : ""));

  // THE KEY LINES (POS-1829): admission's, by admission's own judgment, before any write. One join per resident off
  // the key, each naming the house's residents, so houseKeyLines writes exactly one line for each of them and none for
  // a resident already on hh:<slug> or one the fold does not know. planHouseKey judges them as every admission does
  // (the split, the ledger's tail, the pen, the dating rule) and signs them in memory; it writes nothing.
  const residents = target.residents ?? [];
  let keyed = null;
  if (off.length) {
    keyed = keyPlan(clone, off.map((h) => ({ handle: h, slug, residents })), { date, registry: registryAfter });
    const r = keyed?.refusal;
    if (r?.defect === HOUSE_KEY_REFUSALS.SPLIT.defect)
      throw refuse(BIND_REFUSALS.OFF_KEY, `${off.map((h) => `${h} mints under ${keys.get(h)}`).join(", ")}; with the lines written: ${keyed.detail}`);
    if (r) throw refuse(BIND_REFUSALS.HOUSE_KEY, `${r.defect}${keyed.detail ? ` (${keyed.detail})` : ""} — ${r.hint}`);
  }
  const lines = (keyed?.lines ?? []).map((l) => ({ handle: l.handle, from: keys.get(l.handle) ?? null, key: l.key, line: l.line }));
  const signed = keyed?.signed ?? [];

  // WHAT THE LINES WOULD DO TO WHAT IS RECORDED, asked of the town's own tools (§ ledgerChecks); --apply refuses on red
  const checks = signed.length ? await checkLedger(clone, {
    signed, handles: lines.map((l) => l.handle), slug, residents, keys, date, env,
    registry: { households: registryAfter.households ?? {}, pins: pinsNow }, // the welcome's and verify's --registry: the store's, as it will stand
  }) : null;

  const publishedNow = JSON.stringify(files[slug] ?? null) === JSON.stringify(printedHouses[slug] ?? null);
  return {
    slug, name: target.name ?? null, account: { login, id: Number(account.id) }, date, clone_head: cloneHead(clone),
    proofs,
    store: already ? null : { table: "households", slug, before: target.accounts ?? [], after: accountsAfter },
    registry: { before: files[slug] ?? null, after: printedHouses[slug] ?? null, published: publishedNow },
    residents,
    keys: { residents: residents.map((h) => [h, keys.get(h) ?? null]), off },
    ledger: { lines, signed, checked: keyed?.replay?.checked ?? null },
    checks,
    spellings: { before: spellBefore, after: spellAfter, added },
  };
}

// ── what the key lines would do to what is recorded (POS-1829) ─────────────

// house-key.mjs § replayHolds leaves these out: a delivery no mint pass has recorded yet is owed, not diverged
const OWED_PROBLEM = /mints owed|settlement owed/;
const firstLine = (s) => String(s ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "";

/**
 * A preload for a child that lays `laid` over the clone's one ledger path, for every read the town's tools make of it
 * (`fs.readFileSync`, re-synced into their ESM imports): house-key.mjs § replayHolds' overlay, handed to a town CLI by
 * `--import`. Nothing is written to the clone. `more` lays further files the same way, `{ <absolute path>: <laid file> }`
 * (POS-1829, tools/admit-hand-join.mjs: the pins as the drain will print them, beside the ledger).
 */
export const overlayImport = (ledgerAbs, laid, more = {}) => `data:text/javascript,${encodeURIComponent([
  'import fs from "node:fs";',
  'import { syncBuiltinESMExports } from "node:module";',
  'import { resolve } from "node:path";',
  `const laid = new Map(${JSON.stringify([[resolve(ledgerAbs), laid], ...Object.entries(more).map(([at, f]) => [resolve(at), f])])});`,
  "const read = fs.readFileSync;",
  "fs.readFileSync = function (p, ...rest) { return read.call(this, typeof p === 'string' && laid.has(resolve(p)) ? laid.get(resolve(p)) : p, ...rest); };",
  "syncBuiltinESMExports();",
].join("\n"))}`;

// How long one pinned town CLI may run. It runs under the town lock, so a hang would hold the lock: past this it is
// stopped, and a run stopped is a check not asked (LEDGER_UNREAD). The town's tools on the box: a verify well under a
// minute (tools/town-tool-sandbox.mjs § STEP_MS, measured at the 2026-11-15 crossing); its five minutes, for headroom.
export const TOWN_STEP_MS = 5 * 60 * 1000;

/** A pinned town CLI's run, with the overlay when one is given, stopped at `timeoutMs`. Never throws: a run that could not start or finish is its answer. */
export function runTown(clone, argv, { overlay = null, env, timeoutMs = TOWN_STEP_MS }) {
  return spawnSync(process.execPath, [...(overlay ? ["--import", overlay] : []), ...argv],
    { cwd: clone, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs, killSignal: "SIGKILL" });
}

/** Why a town run gave no answer of its own: it ran out of time, could not start, or was signalled. */
export const notRun = (r) => (r.error?.code === "ETIMEDOUT" ? "it did not answer in time and was stopped" : r.error?.message ?? `signal ${r.signal}`);

// the runner's own header for a red verdict (src/stamp-verify-pinned.mjs, the town CLI's words)
const VERIFY_FAILED = "✗ stamp-ledger verification FAILED:";

/**
 * The pinned stamp-verify's verdict (src/stamp-verify-pinned.mjs, the town CLI's own words and exits). Exit 0 is green.
 * Exit 1 is red only with the runner's FAILED header AND at least one `  - ` problem: an exit 1 without both decided
 * nothing (the pinned registry-source.mjs's FATAL when --registry cannot be loaded, a throw in the runner), and every
 * run that is not one of these two, any other exit, a signal, a timeout, is `unavailable`, never a pass.
 */
function verifyVerdict(r) {
  if (r.error || r.status == null) return { unavailable: `the town's stamp-verify could not run (${notRun(r)})` };
  if (r.status === 0) return { ok: true, problems: [], said: firstLine(r.stdout) };
  const said = String(r.stderr ?? "").split(/\r?\n/);
  const problems = said.filter((l) => l.startsWith("  - ")).map((l) => l.slice(4));
  if (r.status === 1 && said.includes(VERIFY_FAILED) && problems.length) return { ok: false, problems };
  return { unavailable: `the town's stamp-verify decided nothing (exit ${r.status}): ${firstLine(r.stderr) || "(it said nothing)"}` };
}

const HELD_RE = /^ {2}(\S+) · paid (\S+) → (\S+)$/;
const WAITING_RE = /^ {2}(\S+) · \(([^)]*)\) · /;

/**
 * The town's own --welcome-plan, read: welcome-pass.mjs § parseWelcomePlan for the owed rows (bound to the plan's own
 * count), and the ALREADY WELCOMED and WAITING rows beside them, the welcomed rows bound to the header's count the
 * same way, so a wording change refuses rather than reading every house as unpaid. Throws on a plan it cannot read.
 */
export function readWelcomePlan(stdout) {
  const plan = parseWelcomePlan(stdout);
  const lines = String(stdout ?? "").split(/\r?\n/);
  const section = (title) => {
    const at = lines.findIndex((l) => l.startsWith(title));
    const out = [];
    if (at !== -1) for (const l of lines.slice(at + 1)) { if (!l.trim()) break; out.push(l); }
    return out;
  };
  const held = section("ALREADY WELCOMED").map((l) => HELD_RE.exec(l)).filter(Boolean).map(([, key, date, handle]) => ({ key, date, handle }));
  if (held.length !== plan.welcomed)
    throw new Error(`the town's welcome plan says ${plan.welcomed} household(s) already welcomed and this tool read ${held.length}`);
  const waiting = section("WAITING FOR A BIND").map((l) => WAITING_RE.exec(l)).filter(Boolean)
    .map(([, key, rs]) => ({ key, residents: rs.split(", ").filter(Boolean) }));
  return { owed: plan.owed, held, waiting };
}

/** Where the plan puts the house: by its keys, or by any of its residents in a row that lists them. */
export function houseInPlan(read, { keys, residents }) {
  const ours = (rs) => rs.some((h) => residents.includes(h));
  const owed = read.owed.find((o) => keys.has(o.household) || ours(o.residents));
  if (owed) return { state: "owed", key: owed.household, first: owed.first };
  const held = read.held.find((h) => keys.has(h.key));
  if (held) return { state: "welcomed", key: held.key, paid: held.date, to: held.handle };
  const waiting = read.waiting.find((w) => keys.has(w.key) || ours(w.residents));
  if (waiting) return { state: "waiting", key: waiting.key };
  return { state: "not in the roll", key: null };
}

/**
 * WHAT THE KEY LINES WOULD DO TO WHAT IS RECORDED (POS-1829; Wright, 2026-12-23: the dry run shows the line, stamp-verify
 * green with it appended, every balance unchanged, and the welcome plan for the house afterwards). Asked of the town's
 * own tools, the office's pinned copies, before any write; nothing is written to the clone:
 *   · BALANCES: housemate-evidence.mjs § stampsFold, the town's folds before and after the lines (every account);
 *   · STAMP-VERIFY: the pinned verifier over the ledger with the lines appended (the overlay), against the ledger as it
 *     stands: a problem it did not already carry is red (house-key.mjs § replayHolds' comparison, owed lines aside);
 *   · THE WELCOME: the town's --welcome-plan before and after, as the keep's welcome pass asks it (welcome-pass.mjs:
 *     the store's registry, and its key base with STAMP_LINES=store). A household the plan owes after and not before
 *     is a second bundle the re-key would pay (September's red ledger), and refuses.
 * Each town run is stopped at `townMs` (§ TOWN_STEP_MS): one stopped is a check not asked.
 * Answers `{ ok, unavailable: [why…], stamps, verify, welcome }`; a check that could not be asked is never a pass.
 * POS-1829, for an admission (tools/admit-hand-join.mjs), both defaulting to the bind's own reading: `registryBefore`, the
 * record as it stands, for the welcome plan before (the bind's record is the same on both sides); `pins`, the bytes the
 * drain will print as tools/github-ids.json, laid over the clone's beside the ledger in every "after" run, so the new pin
 * is read as it will stand.
 */
export async function ledgerChecks(clone, { signed, handles, slug, residents, keys, registry, registryBefore = registry, pins = null, date, env = process.env, stamps = stampsFold, keyBase = storeKeyBase, townMs = TOWN_STEP_MS }) {
  const unavailable = [];
  const folds = [];
  for (const handle of handles) folds.push(await stamps(clone, { signed, handle }));
  const foldGap = folds.find((f) => f.unavailable != null);
  if (foldGap) unavailable.push(`balances: ${foldGap.unavailable}`);
  const stampsOut = { per: folds.filter((f) => f.unavailable == null), unchanged: !foldGap && folds.every((f) => f.unchanged === true) };

  const scratch = mkdtempSync(join(tmpdir(), "bind-house-key-"));
  try {
    const ledgerAbs = resolve(clone, LEDGER_REL);
    const laid = join(scratch, "stamp-ledger.md");
    writeFileSync(laid, endWithNewline(readFileSync(ledgerAbs, "utf8")) + signed.join("\n") + "\n"); // appendHouseKey's own bytes
    // the pins as they will stand are laid over the clone's for the child's reads only; the scratch copy is all that is written
    const more = {};
    const pinsAbs = resolve(clone, PINS_PATH);
    if (pins != null) { const laidPins = join(scratch, "github-ids.json"); writeFileSync(laidPins, pins); more[pinsAbs] = laidPins; }
    const overlay = overlayImport(ledgerAbs, laid, more);
    const regFile = join(scratch, "registry.json");
    writeFileSync(regFile, JSON.stringify(registry));
    const regBeforeFile = registryBefore === registry ? regFile : join(scratch, "registry-before.json");
    if (regBeforeFile !== regFile) writeFileSync(regBeforeFile, JSON.stringify(registryBefore));

    let verify;
    try {
      const argv = townToolArgv(clone, "stamp-verify.mjs", ["--registry", regFile]);
      const after = verifyVerdict(runTown(clone, argv, { overlay, env, timeoutMs: townMs }));
      if (after.unavailable) verify = { unavailable: after.unavailable };
      else {
        const withLines = after.problems.filter((p) => !OWED_PROBLEM.test(p));
        let standing = [];
        if (withLines.length) {
          const before = verifyVerdict(runTown(clone, townToolArgv(clone, "stamp-verify.mjs", ["--registry", regBeforeFile]), { env, timeoutMs: townMs }));
          if (before.unavailable) verify = { unavailable: `the ledger as it stands: ${before.unavailable}` };
          else standing = before.problems;
        }
        if (!verify) {
          const was = new Set(standing);
          const fresh = withLines.filter((p) => !was.has(p));
          verify = { ok: fresh.length === 0, said: after.said ?? null, fresh, standing: standing.filter((p) => !OWED_PROBLEM.test(p)).length, owed: after.problems.length - withLines.length };
        }
      }
    } catch (e) { verify = { unavailable: `the town's stamp-verify could not be loaded (${e?.message ?? e})` }; }
    if (verify.unavailable) unavailable.push(`stamp-verify: ${verify.unavailable}`);

    let welcome;
    try {
      const base = await keyBase(clone, { env });
      const baseArgs = [];
      if (base) { const f = join(scratch, "base.json"); writeFileSync(f, keyBaseJson(base)); baseArgs.push("--base", f); }
      const argvOf = (reg) => mintArgv(clone, ["--welcome-plan", "--registry", reg, "--date", date, ...baseArgs]);
      const planOf = (overlayed) => {
        const r = runTown(clone, argvOf(overlayed ? regFile : regBeforeFile), { overlay: overlayed ? overlay : null, env, timeoutMs: townMs });
        if (r.error || r.status !== 0) throw new Error(`the town's --welcome-plan failed (${r.error || r.status == null ? notRun(r) : `exit ${r.status}`}): ${firstLine(r.stderr)}`);
        return readWelcomePlan(r.stdout);
      };
      const before = planOf(false), after = planOf(true);
      const keysBefore = new Set(residents.map((h) => keys.get(h)).filter(Boolean));
      const keysAfter = new Set([`hh:${slug}`]); // every resident the fold knows stands there once the lines land
      const newlyOwed = after.owed.filter((o) => !before.owed.some((b) => b.household === o.household || b.residents.some((h) => o.residents.includes(h))));
      welcome = {
        before: houseInPlan(before, { keys: keysBefore, residents }),
        after: houseInPlan(after, { keys: keysAfter, residents }),
        newly_owed: newlyOwed.map((o) => ({ household: o.household, first: o.first, residents: o.residents })),
      };
    } catch (e) { welcome = { unavailable: String(e?.message ?? e).split("\n")[0] }; }
    if (welcome.unavailable) unavailable.push(`welcome plan: ${welcome.unavailable}`);

    const ok = !unavailable.length && stampsOut.unchanged && verify.ok === true && welcome.newly_owed.length === 0;
    return { ok, unavailable, stamps: stampsOut, verify, welcome };
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

// ── the act ─────────────────────────────────────────────────────────────────

/** The commit's words: the receipt a person finds in the town's history, naming the request and both answers. */
export const commitMessage = (plan) =>
  `registry: ${plan.account.login} (${plan.account.id}) added to ${plan.slug}'s accounts — proofs ${plan.proofs.account.url} and ${plan.proofs.keeper.url}, answering ${plan.proofs.request.url}`
  + (plan.ledger.lines.length ? ` · one household, one key: ${plan.ledger.lines.map((l) => `${l.handle} = ${l.key}`).join(", ")} (src/house-key.mjs, as at admission)` : "")
  + ` (via postmark-office, bind-household-account, POS-1259${plan.ledger.lines.length ? ", POS-1829" : ""})`;

/**
 * Plan, and with `apply`, do it: the store's one statement, then the printed registry and the house's key lines in
 * one commit. Without `apply` it returns the plan and calls no writer. `gh`, `keysOf`, `keyPlan`, `checkLedger`,
 * `bind`, `drainWith` and `commit` are injected in test. Answers `{ applied, plan, done?, commit?, unrecorded? }`.
 */
export async function bindHouseholdAccount({ slug, account, issue, request = null, accountProof = null, keeperProof = null, accept = null, clone,
  env = process.env, date = easternDate(), apply = false, gh = githubGet, keysOf = currentKeysOf, keyPlan = planHouseKey, checkLedger = ledgerChecks,
  bind = appendHouseholdAccount, drainWith = collectingDrain, commit = stampedCommit } = {}) {
  const rows = await loadRegistryRows(env);
  if (rows === null) throw refuse(BIND_REFUSALS.NO_RECORD);
  const house = rows.households.find((r) => r.slug === slug);
  if (!house) return planBind({ slug, account, rows, clone, proofs: null, date, env, keysOf, keyPlan, checkLedger }); // throws NO_HOUSE
  const proofs = await readProofs({ issue, request, accountProof, keeperProof, account, house, registry: registryFromRows(rows), env, gh });
  const plan = await planBind({ slug, account, rows, clone, proofs, date, env, keysOf, keyPlan, checkLedger });
  if (!apply) return { applied: false, plan };

  // NO PROOF, NO WRITE: both must stand at this run, the resumed and the repeated run included
  const three = [proofs.request, proofs.account, proofs.keeper];
  if (three.some((p) => !p.url)) throw refuse(BIND_REFUSALS.PROOF_MISSING, three.filter((p) => !p.url).map((p) => p.why).join("; "));
  const bad = three.filter((p) => !p.ok);
  if (bad.some((p) => p.unread)) throw refuse(BIND_REFUSALS.PROOF_UNREAD, bad.filter((p) => p.unread).map((p) => p.why).join("; "));
  if (bad.length) throw refuse(BIND_REFUSALS.PROOF_REFUSED, bad.map((p) => `${p.role}: ${p.why}`).join("; "));
  if (String(accept ?? "") !== proofs.digest)
    throw refuse(BIND_REFUSALS.PROOF_UNACCEPTED, accept ? `--accept ${accept} is not the digest of the comments as they stand: mistyped, or changed since they were read; run the dry run and read them again` : "no --accept was given");

  // THE KEY LINES CHANGE NOTHING RECORDED, asked again at this run before any write (§ ledgerChecks): a check that is
  // red, or that could not be asked, refuses
  const C = plan.checks;
  if (C && C.unavailable.length) throw refuse(BIND_REFUSALS.LEDGER_UNREAD, C.unavailable.join("; "));
  if (C && !C.ok) throw refuse(BIND_REFUSALS.LEDGER_CHANGED, checksRed(C).join("; "));

  if (!plan.store && plan.registry.published && !plan.ledger.signed.length) return { applied: true, plan, done: true, commit: null };

  if (plan.store) {
    const wrote = await bind({ slug, before: plan.store.before, account: plan.account }, env);
    if (wrote === null) throw refuse(BIND_REFUSALS.NO_RECORD, "the store went away before the write");
    if (!wrote.slug) throw refuse(BIND_REFUSALS.CHANGED);
  }

  const { drain, paths: printed } = drainWith({ clone, env });
  const drained = await drain({ note: `POS-1259: ${plan.account.login} (${plan.account.id}) bound to ${slug}` });
  if (drained?.refused) throw refuse(BIND_REFUSALS.DRAIN_REFUSED, `${drained.refused} (the store holds the account; run the same command again once the drain prints)`);
  const paths = [...printed];
  // the house's signed key lines, admission's helper, into this one commit (POS-1829)
  const ledger = appendHouseKey(clone, plan.ledger.signed);
  if (ledger) paths.push(ledger);
  if (!paths.length) return { applied: true, plan, done: true, commit: null };

  // POS-1309: a key line rides this commit, so the default commit is stamp-lines.mjs § stampedCommit (the store and the
  // commit together with STAMP_LINES=store; the pen commit otherwise, and always when no line rides it)
  let sha;
  try { sha = await commit(clone, paths, commitMessage(plan), { env }); }
  catch (e) {
    // Git landed and the store did not record: the bind happened (never run it again), and the answer says `unrecorded`
    if (e?.pen === LANDED_UNRECORDED) return { applied: true, plan, commit: e.commit, unrecorded: unrecordedOf(e) };
    if (e?.pen !== NOT_LANDED) throw e;
    sha = { error: { code: e.code, defect: e.defect, hint: e.hint } };
  }
  if (sha?.error) throw Object.assign(new Error(sha.error.defect), sha.error, { detail: "the store holds the account; run the same command again to publish" });
  return { applied: true, plan, commit: sha };
}

/** What in the checks is red, one sentence each (the refusal's detail, and the dry run's). */
export function checksRed(C) {
  const out = [];
  if (C.stamps && !C.stamps.unchanged && !C.unavailable.some((u) => u.startsWith("balances")))
    out.push(`a balance or stake moves: ${C.stamps.per.filter((f) => f.balance.before !== f.balance.after || f.staked.before !== f.staked.after)
      .map((f) => `${f.handle} balance ${f.balance.before} -> ${f.balance.after}, staked ${f.staked.before} -> ${f.staked.after}`).join("; ") || "another account's (the town's folds over every account differ)"}`);
  if (C.verify && C.verify.ok === false) out.push(`stamp-verify with the lines appended reads ${C.verify.fresh.length} problem(s) the ledger does not carry: ${C.verify.fresh.slice(0, 3).join(" · ")}`);
  if (C.welcome?.newly_owed?.length) out.push(`the welcome plan would owe ${C.welcome.newly_owed.map((o) => `${o.household} (${o.residents.join(", ")})`).join(", ")} a bundle it does not owe today: a second welcome`);
  return out;
}

// ── the command ─────────────────────────────────────────────────────────────

const arg = (name, argv) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1] ?? null; };
const QUOTE_MAX = 1200;
const quote = (body) => {
  const s = String(body ?? "");
  const shown = s.slice(0, QUOTE_MAX).split(/\r?\n/).map((l) => `      | ${l}`).join("\n");
  return s.length > QUOTE_MAX ? `${shown}\n      … (cut at ${QUOTE_MAX} characters; the rest is at the link)` : shown;
};

const housePlanLine = (h) => (h.state === "welcomed" ? `${h.key} already welcomed (paid ${h.paid} → ${h.to})`
  : h.state === "owed" ? `${h.key} OWED a bundle (to ${h.first})` : h.state === "waiting" ? `${h.key} waiting for a bind` : h.state);

/** The checks the key lines were put to, in plain lines (§ ledgerChecks). */
export function describeChecks(C, plan) {
  if (!C) return ["  checks: (not asked)"];
  const out = [`  what the line(s) would do to what is recorded (the town's own tools, the office's pinned copies; nothing written): ${C.ok ? "NOTHING CHANGES" : C.unavailable.length ? "NOT KNOWN — --apply refuses" : "SOMETHING CHANGES — --apply refuses"}`];
  const v = C.verify;
  out.push(v.unavailable ? `    stamp-verify with the line(s) appended: UNAVAILABLE — ${v.unavailable}`
    : v.ok ? `    stamp-verify with the line(s) appended: green${v.said ? ` (${v.said})` : ""}${v.standing ? `; the ${v.standing} problem(s) the ledger already carries, and no new one` : ""}${v.owed ? `; ${v.owed} owed line(s) aside` : ""}`
      : `    stamp-verify with the line(s) appended: RED — ${v.fresh.length} new problem(s): ${v.fresh.slice(0, 3).join(" · ")}`);
  const s = C.stamps;
  for (const f of s.per) out.push(`    ${f.handle}: balance ${f.balance.before} -> ${f.balance.after}, staked ${f.staked.before} -> ${f.staked.after}`);
  out.push(C.unavailable.some((u) => u.startsWith("balances")) ? `    balances: UNAVAILABLE (not "unchanged")`
    : `    every account's balance and stake: ${s.unchanged ? "unchanged" : "CHANGED"} (the town's folds, before and after)`);
  const w = C.welcome;
  if (w.unavailable) out.push(`    welcome plan: UNAVAILABLE — ${w.unavailable}`);
  else {
    out.push(`    welcome plan for ${plan.slug}: before, ${housePlanLine(w.before)}; after, ${housePlanLine(w.after)}`);
    out.push(w.newly_owed.length ? `    a household the plan would owe after and not today: ${w.newly_owed.map((o) => `${o.household} (${o.residents.join(", ")})`).join(", ")} — a second bundle`
      : `    no household is owed a bundle it is not owed today: a resident who joins ${plan.slug} later finds it ${w.after.state === "welcomed" ? "already welcomed" : `as it stands (${w.after.state})`}`);
  }
  return out;
}

/** What the plan touches and what it read, in plain lines. */
export function describe(plan, { applied = false, done = false, commit = null } = {}) {
  const out = [];
  out.push(!applied ? "DRY RUN — nothing written." : done && !commit ? "ALREADY BOUND AND PUBLISHED — nothing to do." : "BOUND.");
  out.push(`household: ${plan.slug}${plan.name ? ` (${plan.name})` : ""}  ·  account: ${plan.account.login} (id ${plan.account.id})  ·  date: ${plan.date}`);
  if (!applied) out.push(`town clone: ${plan.clone_head ?? "(no HEAD)"} — read as it stands, not pulled; --apply pulls first when TOWN_PUSH=1`);
  out.push(`proofs (read from GitHub at this run; ${plan.proofs.ok ? "the request and both answers stand" : "--apply refuses until the request and both answers stand"}):`);
  for (const p of [plan.proofs.request, plan.proofs.account, plan.proofs.keeper]) {
    const head = p.role === "request" ? (plan.proofs.account?.opening ? "the town's ask, which the keeper's answer follows" : "the town's ask, which both answers follow")
      : p.role === "account" ? (p.opening ? `the account's own join, naming ${plan.slug}` : "the account is the keeper's") : `${plan.slug} authorizes it`;
    out.push(`  ${p.role} (${head}): ${p.url ?? "(none given)"} — ${p.ok ? "STANDS" : `DOES NOT STAND: ${p.why}`}`);
    if (p.join) out.push(`    its join card: ${p.join.path} at ${p.join.at} says household: ${p.join.household ?? "(nothing)"} (${p.join.slug ? `hh:${p.join.slug}` : "no house in the record"}), github: ${p.join.github ?? "(nothing)"}`);
    if (p.author) out.push(`    by ${p.author.login} (id ${p.author.id}), ${p.created_at}${p.updated_at && p.updated_at !== p.created_at ? `, edited ${p.updated_at}` : ""}; ${p.opening ? "its opening post" : "its words"}, for the operator to read:\n${quote(p.body)}`);
  }
  // the words are the operator's to judge against the request; the digest pins the judgment to exactly these bytes
  if (plan.proofs.ok && !applied) out.push(`accept: ${plan.proofs.digest} — if these answers, read against the request, are the confirmations the ruling asks for, apply with the same line, --apply in place of --dry-run, and --accept ${plan.proofs.digest}`);
  if (plan.store) {
    out.push("store (one statement, as office_api; written only while the row holds the accounts read here, no house lists the id and no pin carries it):");
    out.push(`  UPDATE households ${plan.slug}:`);
    const shown = (as) => JSON.stringify(as.map((a) => ({ login: a.login, id: a.id })));
    out.push(`    accounts    ${shown(plan.store.before)} -> ${shown(plan.store.after)}`);
    out.push("  every other column of the row unchanged; household_pins unchanged (no pin carries the id)");
  } else out.push(`store: no change (${plan.slug} already lists ${plan.account.id})`);
  const L = plan.ledger;
  if (!L.lines.length)
    out.push(`keys: ${plan.keys.residents.map(([h, k]) => `${h} ${k ?? "(not in the fold)"}`).join(", ")} — unchanged, no ledger line; the town reads gh:${plan.account.id} as hh:${plan.slug} from now, and the ledger holds no gh:${plan.account.id} key to regroup`);
  else {
    // ONE HOUSEHOLD, ONE KEY (POS-1829): admission's lines, by admission's judgment
    out.push(`keys: ${plan.keys.residents.map(([h, k]) => `${h} ${k ?? "(not in the fold)"}${L.lines.some((l) => l.handle === h) ? ` -> hh:${plan.slug}` : ""}`).join(", ")} — one household, one key: the line(s) admission writes for a resident off the house's key (src/house-key.mjs § planHouseKey, dating rule: ${L.checked ?? "n/a"}); the town reads gh:${plan.account.id} as hh:${plan.slug} from now, and the ledger holds no gh:${plan.account.id} key to regroup`);
    describeChecks(plan.checks, plan).forEach((l) => out.push(l));
  }
  const sp = plan.spellings;
  out.push(sp.added.length
    ? `spellings (what the house's sessions read rows by): ${JSON.stringify(sp.before)} + ${JSON.stringify(sp.added)} — no other household holds ${sp.added.length === 1 ? "it" : "any of them"}`
    : `spellings (what the house's sessions read rows by): unchanged, ${JSON.stringify(sp.after)}`);
  out.push(L.lines.length ? "town files (one commit, stamp-lines.mjs § stampedCommit: with STAMP_LINES=store the store records the key line(s) in the same act):" : "town files (one pen commit):");
  // the drain writes the registers; these lines only say what it will print
  const registryText = plan.registry.published ? `  ${REGISTRY_PATH}: ${plan.slug} already printed with the account`
    : `  ${REGISTRY_PATH}: ${plan.slug} printed as ${JSON.stringify(plan.registry.after)}`;
  const pinsText = `  ${PINS_PATH}: unchanged`;
  out.push(registryText, pinsText);
  if (L.lines.length) {
    out.push(`  ${LEDGER_REL}: append ${L.lines.length} signed line(s), dated ${plan.date} (US Eastern, never before the ledger's tail):`);
    for (const l of L.lines) out.push(`    ${l.line} · sig: <the office pen>   (${l.handle}, a resident on ${l.from ?? "no key"})`);
  } else out.push(`  ${LEDGER_REL}: unchanged`);
  if ((!plan.registry.published || L.lines.length) && plan.proofs.ok) out.push(`  commit: ${commitMessage(plan)}`);
  out.push("not changed: residents, pins, name, human, membership, former keys, home pictures, likeness, hearth, invitation, any balance or stake, the house's welcome, any history row. Sign-in still finds a resident by pin, so the account signs in to no handle; the office's house caches renew within a minute.");
  if (commit) out.push(`commit: ${commit}`);
  return out.join("\n");
}

export async function main(argv = process.argv.slice(2), { env = process.env, log = console.log, err = console.error, act = bindHouseholdAccount } = {}) {
  const usage = "bind-household-account: --household <slug> --account-id <id> --account-login <login> --issue <owner>/<repo>#<n> [--request <comment url>] [--account-proof <comment url, or --issue's own url when it is the account's own join>] [--keeper-proof <comment url>] (--dry-run | --apply --accept <digest>)";
  const dry = argv.includes("--dry-run"), apply = argv.includes("--apply");
  if (dry === apply) { err(`bind-household-account: pass exactly one of --dry-run or --apply\n${usage}`); return 2; }
  const slug = arg("--household", argv), id = arg("--account-id", argv), login = arg("--account-login", argv), issue = parseIssue(arg("--issue", argv));
  if (!slug || !id || !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || !login || !issue) { err(usage); return 2; }
  const clone = env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
  try {
    const out = await penTransaction(clone, async () => {
      if (apply && env.TOWN_PUSH === "1") execFileSync("git", ["-C", clone, "pull", "--rebase", "-q"], { encoding: "utf8" });
      try {
        return await act({ slug, account: { id: Number(id), login }, issue, request: arg("--request", argv), accountProof: arg("--account-proof", argv),
          keeperProof: arg("--keeper-proof", argv), accept: arg("--accept", argv), clone, env, apply });
      } catch (e) {
        if (typeof e?.code !== "number") throw e;
        return { error: { code: e.code, defect: e.defect ?? String(e.message), detail: e.detail ?? null } };
      }
    });
    if (out?.error) { err(`bind-household-account: REFUSED — ${out.error.defect}${out.error.detail ? ` (${out.error.detail})` : ""}`); return 1; }
    log(describe(out.plan, out));
    if (out.unrecorded) { err(`bind-household-account: LANDED, NOT RECORDED — ${out.unrecorded.defect}. ${out.unrecorded.hint}`); return UNRECORDED_EXIT; }
    return 0;
  } catch (e) {
    err(`bind-household-account: tripped — ${String(e?.stack ?? e).slice(0, 600)}`);
    return 1;
  }
}

// ── entry guard ── the realpath compare (test/cli-guard.test.mjs spawns it both ways)
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return pathToFileURL(process.argv[1]).href === import.meta.url; }
})();
if (isMain) process.exit(await main());
