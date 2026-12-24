// admit-hand-join.mjs — a person-approved, hand-written join that the ledger already knows unbound, admitted with its
// dated registry line (POS-1829).
//
// Why (town #5454): newcomer Janus's join card, opened by hand from janus-syn and naming Parallax, merged on
// 2026-12-23. The keep tick's settle pass (deploy/settle-pass.mjs) refused it then, the account not yet on Parallax, and
// it never asks a merge again. tools/bind-household-account.mjs then bound janus-syn to Parallax (with Callisto's
// house-key line), and a rerun of the pass refused MINTED (src/settle-join.mjs): the ledger already holds a mint to
// janus, unbound, and a pin is read from genesis. Wright, 2026-12-23, ruling the road: the code road, not a hand-written
// ledger line: "one tool that admits a person-approved, hand-written join", planned by house-key's own code, refusing
// wherever admission refuses, dating the line after the handle's last mint "and refuses rather than re-key anything".
//
//   node tools/admit-hand-join.mjs --handle <handle> --household <slug> --account-id <id> --account-login <login>
//     --issue <owner>/<repo>#<n> --approval <comment url> --household-yes <comment url> (--dry-run | --apply --accept <digest>)
//
// Run it as the bind runs (tools/bind-household-account.mjs § the header): on the box under the town lock, with the
// office's env (the store as the office reads it, the pen key STAMP_KEY, TOWN_CLONE, TOWN_PUSH, STAMP_LINES, the box's
// read-only GitHub token). The pen key signs the line in the dry run too, as admission and the bind sign it.
//
// THE PROOF, read from GitHub at every run by author id, as the bind reads its own (§ readProofs there, reused whole):
//   · --approval: the person's ruling on --issue (on #5454, Wright's comment), written by neither the joining account nor
//     the house's, naming the account and the house. It is the bind's "request": it gives the yes its meaning.
//   · the join itself: --issue's own opening post, a pull request opened by --account-id that adds one join card,
//     WHITE_PAGES/<--handle>/ADDRESS.md, naming --household and carrying `github: --account-login` (the bind's
//     judgeOpening). It must be MERGED: admission follows the Registrar's merge, never an open join.
//   · --household-yes: the house's own answer, by an account the house already lists (never the joining account), posted
//     after the approval (the bind's "keeper").
// The dry run prints the three bodies and a digest of exactly them; --apply runs only with `--accept <digest>`.
//
// WHAT MUST ALREADY STAND: --household lists --account-id (binding it is the bind tool's job, run first), and no pin
// binds --handle to another account or another house holds it.
//
// THE ACT IS ADMISSION'S OWN (src/settle-join.mjs § settleUnderLock, the road the keep tick takes), with one difference
// allowed, behind its default-off `admitMinted`: in place of the MINTED refusal, the handle lands with its dated
// `registry: <handle> = hh:<slug>` line, which admission plans anyway (src/house-key.mjs § planHouseKey: the split, the
// ledger's tail, the pen, the dating rule), in the same one commit as the pin and the membership. Why that is safe, by
// the town's own rule (stamp-mint.mjs § householdKeys): a pin dated on or after the handle's earliest sealed registry
// line is INERT, so every line before that date keeps the key it was minted under (the card's `login:`). The pin is
// dated the day the line is. So the line is dated today (US Eastern, the ledger's day) and never before the ledger's
// tail (AHEAD), and if the handle has any ledger line or delivery dated today or later, it refuses as TODAY: ask again
// after midnight US Eastern, exactly as admission does (settle-join.mjs § lineAdmitsRefusal). Every refusal
// settleUnderLock makes before its first write, the dry run makes too (`planOnly`).
//
// WHAT THE DRY RUN SHOWS, and --apply asks again before any write (§ keysOnDays, and the bind's ledgerChecks):
//   · the existing lines keeping their key: the handle's key on every day it has a ledger line before the line's date,
//     by the town's own fold (householdOn), over the record as its lines were minted (the pins without the handle's)
//     and over the ledger and pins as they will stand (the line appended, the pin printed): equal, or it refuses;
//   · every balance and stake unchanged (the town's folds, before and after);
//   · stamp-verify green with the line appended and the pin printed (the same overlay house-key.mjs § replayHolds and the
//     bind use), each town run stopped at five minutes, and a run that decided nothing never a pass;
//   · the house's welcome plan before (the record as it stands) and after (as it will stand): no new bundle;
//   · the pin, the residents, and the registry line.
// --apply refuses on any of them that is red (LEDGER_CHANGED) or that could not be asked (LEDGER_UNREAD).
//
// RESUMABLE AND REPEATABLE. settleUnderLock writes the pin and the membership before its commit, so a push that cannot
// land leaves the store holding them and the clone as it was. The same command then finds the pin (same account, same
// house), writes nothing to the store, and lands what the town's files still lack (the printouts by the drain, and the
// line, planned again from the clone's own ledger, so a line that landed is never written twice) in one commit, after
// the same checks: a resume on a later day plans a line dated after the pin, the pin would read from genesis, and the
// key check refuses it. Once the printouts carry the pin and the ledger keys the handle to the house, it does nothing.

import { readFileSync, realpathSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { loadRegistryRows } from "../src/registry-store.mjs";
import { registryFromRows, pinsFromRows, renderPublicRegistry } from "../src/registry-rows.mjs";
import { collectingDrain } from "../src/ceremony.mjs";
import { currentKeysOf, planHouseKey, appendHouseKey, houseKeyBounce, LEDGER_REL } from "../src/house-key.mjs";
import { NOT_LANDED, penTransaction } from "../src/write.mjs";
import { LANDED_UNRECORDED, UNRECORDED_EXIT, stampedCommit, unrecordedOf } from "../src/stamp-lines.mjs";
import { REGISTRY_PATH, PINS_PATH } from "../src/residency.mjs";
import { settleUnderLock, lineAdmitsRefusal } from "../src/settle-join.mjs";
import { githubGet } from "../src/bug-credit.mjs";
import { pinnedToolsDir } from "../src/town-tool.mjs";
import { endWithNewline } from "../src/text-linear.mjs";
import { parseIssue, readProofs, ledgerChecks, describeChecks, checksRed, overlayImport, runTown, notRun, TOWN_STEP_MS } from "./bind-household-account.mjs";
import { easternDate } from "./rekey-household.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export const ADMIT_REFUSALS = Object.freeze({
  NO_RECORD: { code: 503, defect: "the office cannot reach the town's record — nothing was written" },
  NO_HOUSE: { code: 404, defect: "no household stands at --household" },
  NOT_ON_HOUSE: { code: 409, defect: "--household does not list --account-id: binding the account to the house comes first (tools/bind-household-account.mjs) — nothing was written" },
  ELSEWHERE: { code: 409, defect: "--handle is already pinned to another account, or lives in another household — a person reads it; nothing was written" },
  NOT_MERGED: { code: 409, defect: "the join pull request has not merged: admission follows the Registrar's merge — nothing was written" },
  JOIN_UNREAD: { code: 503, defect: "the join pull request could not be read from GitHub just now — nothing was written; try again" },
  PROOF_MISSING: { code: 422, defect: "--apply needs the person's approval and the household's yes, --approval and --household-yes — nothing was written" },
  PROOF_UNREAD: { code: 503, defect: "a proof could not be read from GitHub just now — nothing was written; try again" },
  PROOF_REFUSED: { code: 422, defect: "a proof does not stand — nothing was written" },
  PROOF_UNACCEPTED: { code: 409, defect: "--apply needs --accept <digest> from a dry run over these same comments: the operator's reading of exactly these words — nothing was written" },
  LEDGER_CHANGED: { code: 409, defect: "the admission would change what the stamp ledger already records (a line's key, stamp-verify, a balance or stake, or the house's welcome) — a person reads it; nothing was written" },
  LEDGER_UNREAD: { code: 503, defect: "what the admission would do to the stamp ledger could not be asked of the town's tools just now, so it is not known to change nothing — nothing was written; try again" },
  COLLATERAL: { code: 409, defect: "printing the registry would change more than --household and --handle's pin — the town's files are behind the store elsewhere; run the registry drain first" },
  DRAIN_REFUSED: { code: 409, defect: "the registry drain refused to print" },
});

const refuse = (r, detail = null) => Object.assign(new Error(r.defect), { code: r.code, defect: r.defect, detail });
const read = (clone, rel) => { try { return readFileSync(join(clone, rel), "utf8"); } catch { return null; } };
const cloneHead = (clone) => { try { return execFileSync("git", ["-C", clone, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; } };
const sameId = (a, id) => a?.id != null && String(a.id) === String(id);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ── the proofs ──────────────────────────────────────────────────────────────

/** --issue's own link: the join pull request, the account proof the bind reads as an opening post. */
export const joinUrl = (issue) => `https://github.com/${issue.owner}/${issue.repo}/pull/${issue.number}`;

/**
 * The approval, the join and the house's yes, judged by the bind's own readProofs (the approval in the request's place,
 * the join pull request in the account proof's, the yes in the keeper's), and the join's card held to --handle.
 */
export async function readAdmitProofs({ handle, issue, approval, yes, account, house, registry, env, gh = githubGet }) {
  const proofs = await readProofs({ issue, request: approval, accountProof: joinUrl(issue), keeperProof: yes, account, house, registry, env, gh });
  const card = `WHITE_PAGES/${handle}/ADDRESS.md`;
  if (proofs.account.ok && proofs.account.join?.path !== card) {
    const account = { ...proofs.account, ok: false, why: `the join adds ${proofs.account.join?.path ?? "no card"}, not ${card}: it is not --handle's join` };
    return { ...proofs, account, ok: false, digest: null };
  }
  return proofs;
}

/** Is the join merged, at the commit its card was read at? `{ merged, at, unread?, why? }`, from GitHub's pull request. */
export async function readJoin({ issue, proofs, env, gh = githubGet }) {
  const got = await gh(`/repos/${issue.owner}/${issue.repo}/pulls/${issue.number}`, { env });
  if (got == null) return { merged: false, unread: true, why: `${joinUrl(issue)} could not be read from GitHub` };
  const pr = got.body;
  if (got.status === 404 || !pr) return { merged: false, why: `${joinUrl(issue)} is not on GitHub` };
  if (!pr.merged) return { merged: false, why: `${joinUrl(issue)} is ${pr.state ?? "not merged"}, not merged` };
  const at = proofs.account?.join?.at ?? null;
  if (at && pr.merge_commit_sha !== at) return { merged: false, why: `${joinUrl(issue)} merged as ${pr.merge_commit_sha}, not the ${at} its card was read at` };
  return { merged: true, at: pr.merge_commit_sha };
}

// ── the lines' keys, before and after (POS-1829) ───────────────────────────

/** The days, before `date`, on which the ledger names `handle` (its own token, as house-key.mjs § replayHolds reads activity). */
export function handleDays(text, handle) {
  const days = new Set();
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const m = /^- (\d{4}-\d{2}-\d{2}) · (.*)$/.exec(raw);
    if (!m) continue;
    if (m[2].replace(/ · sig: \S+$/, "").split(/[^A-Za-z0-9._-]+/).includes(handle)) days.add(m[1]);
  }
  return [...days].sort();
}

const KEYS_SCRIPT = [
  "const [engineDir, clone, handle, ...days] = process.argv.slice(1);",
  "const fs = (await import('node:fs')).default;",
  "const { join } = await import('node:path');",
  "const { pathToFileURL } = await import('node:url');",
  "const M = await import(pathToFileURL(engineDir + '/stamp-mint.mjs'));",
  "const households = M.householdKeys(clone);",
  "const { revisions } = M.parseLaws(M.parseStampLedger(fs.readFileSync(join(clone, 'WHITE_PAGES', 'stamp-ledger.md'), 'utf8')));",
  "process.stdout.write(JSON.stringify(Object.fromEntries(days.map((d) => [d, M.householdOn(households, revisions, handle, d).key]))));",
].join("\n");

/**
 * THE EXISTING LINES KEEP THEIR KEY: `handle`'s key on every day it has a ledger line before `date`, and on `date`
 * itself, by the town's own fold (the pinned stamp-mint's householdKeys and householdOn, in a child stopped at
 * `townMs`). BEFORE is the record those lines were minted under: the ledger as it stands, the clone's pins without the
 * handle's. AFTER is as it will stand: the ledger with `signed` appended, the pins as the drain prints them (`pins`).
 * Answers `{ ok, unavailable?, days: [{ day, before, after }], from: { day, before, after } }`; ok only when every
 * earlier day is unchanged and the handle stands on `hh:<slug>` from `date`.
 */
export function keysOnDays(clone, { signed, pins, handle, slug, date, env = process.env, townMs = TOWN_STEP_MS }) {
  const ledgerAbs = resolve(clone, LEDGER_REL), pinsAbs = resolve(clone, PINS_PATH);
  const days = handleDays(readFileSync(ledgerAbs, "utf8"), handle).filter((d) => d < date);
  const scratch = mkdtempSync(join(tmpdir(), "admit-hand-join-"));
  try {
    let now;
    try { now = JSON.parse(readFileSync(pinsAbs, "utf8")); } catch (e) { return { ok: false, unavailable: `the clone's ${PINS_PATH} could not be read (${e?.message ?? e})`, days: [], from: null }; }
    const { [handle]: _theirs, ...without } = now ?? {};
    const pinsBefore = join(scratch, "pins-before.json"), pinsAfter = join(scratch, "pins-after.json"), laid = join(scratch, "stamp-ledger.md");
    writeFileSync(pinsBefore, JSON.stringify(without));
    writeFileSync(pinsAfter, pins);
    writeFileSync(laid, endWithNewline(readFileSync(ledgerAbs, "utf8")) + signed.join("\n") + "\n"); // appendHouseKey's own bytes
    const engineDir = pinnedToolsDir(clone, ["stamp-mint.mjs"]); // POS-994: the pinned copy, checked against the clone
    const ask = (overlay) => {
      const r = runTown(clone, ["--input-type=module", "-e", KEYS_SCRIPT, engineDir, clone, handle, ...days, date], { overlay, env, timeoutMs: townMs });
      if (r.error || r.status !== 0) return { unavailable: `the town's fold ${r.error || r.status == null ? `could not run (${notRun(r)})` : `failed (exit ${r.status}): ${String(r.stderr ?? "").split(/\r?\n/).find((l) => l.trim()) ?? ""}`}` };
      try { return { keys: JSON.parse(r.stdout) }; } catch { return { unavailable: "the town's fold answered no keys" }; }
    };
    // BEFORE: the ledger itself, the pins without the handle's; AFTER: the ledger and the pins as they will stand
    const before = ask(overlayImport(ledgerAbs, ledgerAbs, { [pinsAbs]: pinsBefore }));
    if (before.unavailable) return { ok: false, unavailable: before.unavailable, days: [], from: null };
    const after = ask(overlayImport(ledgerAbs, laid, { [pinsAbs]: pinsAfter }));
    if (after.unavailable) return { ok: false, unavailable: after.unavailable, days: [], from: null };
    const rows = days.map((day) => ({ day, before: before.keys[day] ?? null, after: after.keys[day] ?? null }));
    const from = { day: date, before: before.keys[date] ?? null, after: after.keys[date] ?? null };
    return { ok: rows.every((r) => r.before === r.after) && from.after === `hh:${slug}`, days: rows, from };
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

// ── the plan ────────────────────────────────────────────────────────────────

/** The commit's receipt words, naming the person's approval and the house's yes. */
const receipt = ({ approval, yes, slug }) => `admitted by hand with its dated registry line: approval ${approval}, ${slug}'s yes ${yes} (tools/admit-hand-join.mjs, POS-1829)`;

/**
 * Everything the admission would change, decided from the store's rows, the clone and the proofs as they stand. Reads
 * only: `settle` is settleUnderLock asked with `planOnly` (every refusal it makes before its first write is made here),
 * the line is signed in memory as admission signs it. Throws a named refusal for what no proof can cure.
 */
export async function planAdmit({ handle, slug, account, issue, approval, yes, clone, env = process.env, date, gh = githubGet,
  settle = settleUnderLock, checkLedger = ledgerChecks, keysCheck = keysOnDays, keysOf = currentKeysOf } = {}) {
  const rows = await loadRegistryRows(env);
  if (rows === null) throw refuse(ADMIT_REFUSALS.NO_RECORD);
  const house = rows.households.find((r) => r.slug === slug);
  if (!house) throw refuse(ADMIT_REFUSALS.NO_HOUSE, slug);
  if (!(house.accounts ?? []).some((a) => sameId(a, account.id)))
    throw refuse(ADMIT_REFUSALS.NOT_ON_HOUSE, `${slug} lists ${(house.accounts ?? []).map((a) => `${a.login} ${a.id}`).join(", ") || "no account"}, not ${account.login} ${account.id}`);
  const registryNow = registryFromRows(rows), pinsNow = pinsFromRows(rows);
  const pin = pinsNow[handle] ?? null;
  if (pin && String(pin.id) !== String(account.id)) throw refuse(ADMIT_REFUSALS.ELSEWHERE, `${handle} is pinned to ${pin.login} (${pin.id})`);
  const lives = Object.entries(registryNow.households ?? {}).filter(([s, h]) => s !== slug && (h.residents ?? []).includes(handle)).map(([s]) => `hh:${s}`);
  if (lives.length) throw refuse(ADMIT_REFUSALS.ELSEWHERE, `${handle} is a resident of ${lives.join(", ")}`);

  const proofs = await readAdmitProofs({ handle, issue, approval, yes, account, house: { ...registryNow.households[slug], slug }, registry: registryNow, env, gh });
  const join = await readJoin({ issue, proofs, env, gh });
  const login = proofs.account.ok ? proofs.account.author.login : account.login;

  let mode, residents, keyed, minted = null, rowsAfter = rows;
  if (!pin) {
    // ADMISSION'S OWN JUDGMENT, up to its first write: the card on main, the house by the account, the key, the line
    const planned = await settle({ handle, ghId: Number(account.id), ghLogin: login, pr: issue.number, road: "hand",
      cardLogin: proofs.account.join?.github ?? account.login, clone, env, date, admitMinted: { note: receipt({ approval, yes, slug }) }, planOnly: true });
    if (!planned?.planned) throw refuse(ADMIT_REFUSALS.ELSEWHERE, `admission answered ${JSON.stringify(planned?.note ?? planned)}`);
    if (planned.slug !== slug || planned.founding) throw refuse(ADMIT_REFUSALS.ELSEWHERE, `admission would land ${handle} in ${planned.founding ? "a new house" : `hh:${planned.slug}`}, not hh:${slug}`);
    mode = "admit";
    residents = planned.residents;
    keyed = planned.keyed;
    minted = planned.minted;
    rowsAfter = {
      ...rows,
      households: rows.households.map((r) => (r.slug === slug ? { ...r, residents } : r)),
      pins: [...(rows.pins ?? []), { handle, login, gh_id: Number(account.id), pinned: date, renamed: null, note: null, retired: null, renamed_to: null }],
    };
  } else {
    // RESUME: the store already holds the pin and the membership; only the town's files can be behind
    mode = "resume";
    residents = house.residents ?? [];
    if (!residents.includes(handle)) throw refuse(ADMIT_REFUSALS.ELSEWHERE, `${handle} is pinned to ${pin.login} (${pin.id}) and no house lists it`);
    keyed = planHouseKey(clone, [{ handle, slug, residents }], { date, registry: registryNow });
    if (keyed?.refusal) throw houseKeyBounce(keyed.refusal, keyed.detail);
    if ((keyed?.lines ?? []).some((l) => l.handle === handle)) { const no = lineAdmitsRefusal(keyed, handle, date); if (no) throw no; }
  }

  // THE PRINTOUTS: what the drain will print may differ from the town's files only in this house and this handle's pin
  const printed = renderPublicRegistry(rowsAfter);
  const filesHouses = JSON.parse(read(clone, REGISTRY_PATH) ?? "{}").households ?? {};
  const printedHouses = JSON.parse(printed.households).households ?? {};
  const filesPins = JSON.parse(read(clone, PINS_PATH) ?? "{}");
  const printedPins = JSON.parse(printed.pins);
  const moved = [];
  for (const k of new Set([...Object.keys(filesHouses), ...Object.keys(printedHouses)])) if (k !== slug && !same(filesHouses[k], printedHouses[k])) moved.push(k);
  for (const k of new Set([...Object.keys(filesPins), ...Object.keys(printedPins)])) if (k !== handle && !same(filesPins[k], printedPins[k])) moved.push(`pin ${k}`);
  if (moved.length) throw refuse(ADMIT_REFUSALS.COLLATERAL, moved.slice(0, 8).join(", ") + (moved.length > 8 ? `, +${moved.length - 8} more` : ""));
  const published = same(filesHouses[slug], printedHouses[slug]) && same(filesPins[handle], printedPins[handle]);

  const keysNow = keysOf(clone);
  const lines = (keyed?.lines ?? []).map((l) => ({ handle: l.handle, from: keysNow.get(l.handle) ?? null, key: l.key, line: l.line }));
  const signed = keyed?.signed ?? [];
  let checks = null;
  if (signed.length) {
    const registryAfter = registryFromRows(rowsAfter);
    checks = await checkLedger(clone, {
      signed, handles: lines.map((l) => l.handle), slug, residents, keys: keysNow, date, env,
      registry: { households: registryAfter.households ?? {}, pins: pinsFromRows(rowsAfter) },
      registryBefore: { households: registryNow.households ?? {}, pins: pinsNow },
      pins: printed.pins,
    });
    const keys = lines.some((l) => l.handle === handle) ? keysCheck(clone, { signed, pins: printed.pins, handle, slug, date, env }) : null;
    if (keys) {
      checks = { ...checks, keys, ok: checks.ok && keys.ok === true, unavailable: [...checks.unavailable, ...(keys.unavailable ? [`keys: ${keys.unavailable}`] : [])] };
    }
  }
  return {
    mode, handle, slug, name: house.name ?? null, account: { login, id: Number(account.id) }, date, clone_head: cloneHead(clone),
    proofs, join, minted,
    pin: mode === "admit" ? { handle, login, id: Number(account.id), pinned: date } : null,
    residents: { before: house.residents ?? [], after: residents },
    registry: { before: filesHouses[slug] ?? null, after: printedHouses[slug] ?? null, pin_before: filesPins[handle] ?? null, pin_after: printedPins[handle] ?? null, published },
    ledger: { lines, signed, checked: keyed?.replay?.checked ?? null },
    checks,
  };
}

/** What in the checks is red, one sentence each: the bind's, and the lines' keys. */
export function admitChecksRed(C, slug) {
  const out = checksRed(C);
  const K = C.keys;
  if (K && !K.unavailable) {
    for (const d of K.days.filter((d) => d.before !== d.after)) out.push(`the handle's line(s) on ${d.day} would move from ${d.before} to ${d.after}: its pin would be read from before its registry line`);
    if (K.from && K.from.after !== `hh:${slug}`) out.push(`the handle would stand on ${K.from.after ?? "no key"} from ${K.from.day}, not hh:${slug}`);
  }
  return out;
}

// ── the act ─────────────────────────────────────────────────────────────────

/**
 * Plan, and with `apply`, do it: admission's own act (settleUnderLock with `admitMinted`), or on a resume the drain's
 * printouts and the line in one commit. Without `apply` it returns the plan and calls no writer. Answers
 * `{ applied, plan, done?, commit?, unrecorded? }`.
 */
export async function admitHandJoin({ handle, slug, account, issue, approval = null, yes = null, accept = null, clone, env = process.env,
  date = easternDate(), apply = false, gh = githubGet, settle = settleUnderLock, checkLedger = ledgerChecks, keysCheck = keysOnDays,
  keysOf = currentKeysOf, drainWith = collectingDrain, commit = stampedCommit } = {}) {
  const plan = await planAdmit({ handle, slug, account, issue, approval, yes, clone, env, date, gh, settle, checkLedger, keysCheck, keysOf });
  if (!apply) return { applied: false, plan };

  // NO PROOF, NO WRITE: the approval, the merged join and the house's yes, all standing at this run
  const three = [plan.proofs.request, plan.proofs.account, plan.proofs.keeper];
  if (!plan.proofs.request.url || !plan.proofs.keeper.url) throw refuse(ADMIT_REFUSALS.PROOF_MISSING, three.filter((p) => !p.url).map((p) => p.why).join("; "));
  const bad = three.filter((p) => !p.ok);
  if (bad.some((p) => p.unread)) throw refuse(ADMIT_REFUSALS.PROOF_UNREAD, bad.filter((p) => p.unread).map((p) => p.why).join("; "));
  if (bad.length) throw refuse(ADMIT_REFUSALS.PROOF_REFUSED, bad.map((p) => `${p.role === "request" ? "approval" : p.role === "keeper" ? "household's yes" : "join"}: ${p.why}`).join("; "));
  if (plan.join.unread) throw refuse(ADMIT_REFUSALS.JOIN_UNREAD, plan.join.why);
  if (!plan.join.merged) throw refuse(ADMIT_REFUSALS.NOT_MERGED, plan.join.why);
  if (String(accept ?? "") !== plan.proofs.digest)
    throw refuse(ADMIT_REFUSALS.PROOF_UNACCEPTED, accept ? `--accept ${accept} is not the digest of the comments as they stand: mistyped, or changed since they were read; run the dry run and read them again` : "no --accept was given");

  // NOTHING RECORDED CHANGES, asked again at this run before any write: red, or not asked, refuses
  const C = plan.checks;
  if (C && C.unavailable.length) throw refuse(ADMIT_REFUSALS.LEDGER_UNREAD, C.unavailable.join("; "));
  if (C && !C.ok) throw refuse(ADMIT_REFUSALS.LEDGER_CHANGED, admitChecksRed(C, slug).join("; "));

  if (plan.mode === "admit") {
    const done = await settle({ handle, ghId: plan.account.id, ghLogin: plan.account.login, pr: issue.number, road: "hand",
      cardLogin: plan.proofs.account.join?.github ?? plan.account.login, clone, env, date, admitMinted: { note: receipt({ approval, yes, slug }) } });
    if (done?.error) throw Object.assign(new Error(done.error.defect), done.error, { detail: "the store may hold the pin and the membership; run the same command again to land the town's files" });
    if (done?.unrecorded) return { applied: true, plan, commit: done.unrecorded.commit, unrecorded: done.unrecorded };
    if (!done?.settled) throw refuse(ADMIT_REFUSALS.ELSEWHERE, `admission answered ${done?.note ?? JSON.stringify(done)}; run the dry run again`);
    return { applied: true, plan, commit: done.commit };
  }

  // RESUME: the store holds the pin; print the registry and land the line, once
  if (plan.registry.published && !plan.ledger.signed.length) return { applied: true, plan, done: true, commit: null };
  const { drain, paths: printed } = drainWith({ clone, env });
  const drained = await drain({ note: `POS-1829: ${handle} admitted to ${slug}` });
  if (drained?.refused) throw refuse(ADMIT_REFUSALS.DRAIN_REFUSED, `${drained.refused} (the store holds the pin; run the same command again once the drain prints)`);
  const paths = [...printed];
  const ledger = appendHouseKey(clone, plan.ledger.signed);
  if (ledger) paths.push(ledger);
  if (!paths.length) return { applied: true, plan, done: true, commit: null };
  const message = `address: ${handle} settled · bound to ${slug} at the merge of #${issue.number} · ${receipt({ approval, yes, slug })}, resumed (via postmark-office, admit-hand-join)`;
  let sha;
  try { sha = await commit(clone, paths, message, { env }); }
  catch (e) {
    if (e?.pen === LANDED_UNRECORDED) return { applied: true, plan, commit: e.commit, unrecorded: unrecordedOf(e) };
    if (e?.pen !== NOT_LANDED) throw e;
    throw Object.assign(new Error(e.defect), { code: e.code, defect: e.defect, hint: e.hint, detail: "the store holds the pin; run the same command again" });
  }
  return { applied: true, plan, commit: sha };
}

// ── the command ─────────────────────────────────────────────────────────────

const arg = (name, argv) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1] ?? null; };
const QUOTE_MAX = 1200;
const quote = (body) => {
  const s = String(body ?? "");
  const shown = s.slice(0, QUOTE_MAX).split(/\r?\n/).map((l) => `      | ${l}`).join("\n");
  return s.length > QUOTE_MAX ? `${shown}\n      … (cut at ${QUOTE_MAX} characters; the rest is at the link)` : shown;
};

/** What the plan touches and what it read, in plain lines. */
export function describe(plan, { applied = false, done = false, commit = null } = {}) {
  const out = [];
  out.push(!applied ? "DRY RUN — nothing written." : done && !commit ? "ALREADY ADMITTED AND PUBLISHED — nothing to do." : plan.mode === "resume" ? "ADMITTED (resumed)." : "ADMITTED.");
  out.push(`handle: ${plan.handle}  ·  household: ${plan.slug}${plan.name ? ` (${plan.name})` : ""}  ·  account: ${plan.account.login} (id ${plan.account.id})  ·  date: ${plan.date} (US Eastern)`);
  if (!applied) out.push(`town clone: ${plan.clone_head ?? "(no HEAD)"} — read as it stands, not pulled; --apply pulls first when TOWN_PUSH=1`);
  out.push(plan.mode === "resume" ? "mode: RESUME — the store already holds the pin and the membership; only the town's files are written"
    : `mode: ADMIT — settle-join's own act${plan.minted ? ", with the handle's dated registry line in place of its MINTED refusal (the ledger already knows it unbound)" : " (the ledger does not know the handle unbound)"}`);
  const P = plan.proofs;
  out.push(`proofs (read from GitHub at this run; ${P.ok ? "the approval, the join and the house's yes stand" : "--apply refuses until all three stand"}):`);
  for (const p of [P.request, P.account, P.keeper]) {
    const head = p.role === "request" ? "the person's approval" : p.role === "account" ? `the join, opened by the account, naming ${plan.slug}` : `${plan.slug}'s yes`;
    out.push(`  ${head}: ${p.url ?? "(none given)"} — ${p.ok ? "STANDS" : `DOES NOT STAND: ${p.why}`}`);
    if (p.join) out.push(`    its join card: ${p.join.path} at ${p.join.at} says household: ${p.join.household ?? "(nothing)"} (${p.join.slug ? `hh:${p.join.slug}` : "no house in the record"}), github: ${p.join.github ?? "(nothing)"}`);
    if (p.author) out.push(`    by ${p.author.login} (id ${p.author.id}), ${p.created_at}${p.updated_at && p.updated_at !== p.created_at ? `, edited ${p.updated_at}` : ""}; ${p.opening ? "its opening post" : "its words"}, for the operator to read:\n${quote(p.body)}`);
  }
  out.push(`  merged: ${plan.join.merged ? `yes, at ${plan.join.at}` : `NO — ${plan.join.why}`}`);
  if (P.ok && plan.join.merged && !applied) out.push(`accept: ${P.digest} — if the approval and the yes, read against each other, are the person's ruling and the house's confirmation, apply with the same line, --apply in place of --dry-run, and --accept ${P.digest}`);
  if (plan.pin) {
    out.push("store (settle-join's act, as office_api):");
    out.push(`  household_pins + ${plan.handle}: ${JSON.stringify({ login: plan.pin.login, id: plan.pin.id, pinned: plan.pin.pinned })} — dated the day of its registry line, so the town reads it from that day only (stamp-mint.mjs § householdKeys: a pin dated on or after the earliest sealed line is inert)`);
    out.push(`  households ${plan.slug}: residents ${JSON.stringify(plan.residents.before)} -> ${JSON.stringify(plan.residents.after)}; every other column unchanged`);
  } else out.push(`store: no change (the pin and the membership are already there: ${plan.handle} is a resident of ${plan.slug})`);
  const L = plan.ledger;
  if (!L.lines.length) out.push(`keys: ${plan.handle} already stands on hh:${plan.slug} in the ledger — no line`);
  else {
    out.push(`keys: ${L.lines.map((l) => `${l.handle} ${l.from ?? "(not in the fold)"} -> ${l.key}`).join(", ")} — admission's line(s) (src/house-key.mjs § planHouseKey, dating rule: ${L.checked ?? "n/a"})`);
    const K = plan.checks?.keys;
    if (K?.unavailable) out.push(`  the handle's earlier lines keep their key: UNAVAILABLE — ${K.unavailable}`);
    else if (K) {
      out.push(K.days.length ? `  the handle's earlier lines keep their key (the town's fold, the record they were minted under against the ledger and pins as they will stand): ${K.days.map((d) => `${d.day} ${d.before} -> ${d.after}${d.before === d.after ? "" : " MOVES"}`).join(", ")}`
        : "  the handle has no earlier line on the ledger: nothing to keep");
      out.push(`  from ${K.from.day}: ${K.from.before} -> ${K.from.after}`);
    }
    describeChecks(plan.checks, plan).forEach((l) => out.push(l));
  }
  out.push(L.lines.length ? "town files (one commit, stamp-lines.mjs: with STAMP_LINES=store the store records the line in the same act):" : "town files (one pen commit):");
  out.push(plan.registry.published ? `  ${REGISTRY_PATH} and ${PINS_PATH}: already printed with ${plan.handle}`
    : `  ${REGISTRY_PATH}: ${plan.slug} printed as ${JSON.stringify(plan.registry.after)}\n  ${PINS_PATH}: ${plan.handle} ${JSON.stringify(plan.registry.pin_before)} -> ${JSON.stringify(plan.registry.pin_after)}`);
  if (L.lines.length) {
    out.push(`  ${LEDGER_REL}: append ${L.lines.length} signed line(s), dated ${plan.date} (US Eastern, after the handle's last line, never before the ledger's tail):`);
    for (const l of L.lines) out.push(`    ${l.line} · sig: <the office pen>   (${l.handle}, on ${l.from ?? "no key"})`);
  } else out.push(`  ${LEDGER_REL}: unchanged`);
  out.push("not changed: any other house, any other pin, any balance or stake, the house's welcome, any history row.");
  if (commit) out.push(`commit: ${commit}`);
  return out.join("\n");
}

export async function main(argv = process.argv.slice(2), { env = process.env, log = console.log, err = console.error, act = admitHandJoin } = {}) {
  const usage = "admit-hand-join: --handle <handle> --household <slug> --account-id <id> --account-login <login> --issue <owner>/<repo>#<n> --approval <comment url> --household-yes <comment url> (--dry-run | --apply --accept <digest>)";
  const dry = argv.includes("--dry-run"), apply = argv.includes("--apply");
  if (dry === apply) { err(`admit-hand-join: pass exactly one of --dry-run or --apply\n${usage}`); return 2; }
  const handle = arg("--handle", argv), slug = arg("--household", argv), id = arg("--account-id", argv), login = arg("--account-login", argv), issue = parseIssue(arg("--issue", argv));
  if (!handle || !/^[a-z0-9._-]+$/.test(handle) || !slug || !id || !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || !login || !issue) { err(usage); return 2; }
  const clone = env.TOWN_CLONE ?? resolve(HERE, "..", "town-clone");
  try {
    const out = await penTransaction(clone, async () => {
      if (apply && env.TOWN_PUSH === "1") execFileSync("git", ["-C", clone, "pull", "--rebase", "-q"], { encoding: "utf8" });
      try {
        return await act({ handle, slug, account: { id: Number(id), login }, issue, approval: arg("--approval", argv), yes: arg("--household-yes", argv),
          accept: arg("--accept", argv), clone, env, apply });
      } catch (e) {
        if (typeof e?.code !== "number") throw e;
        return { error: { code: e.code, defect: e.defect ?? String(e.message), detail: e.detail ?? e.hint ?? null } };
      }
    });
    if (out?.error) { err(`admit-hand-join: REFUSED — ${out.error.defect}${out.error.detail ? ` (${out.error.detail})` : ""}`); return 1; }
    log(describe(out.plan, out));
    if (out.unrecorded) { err(`admit-hand-join: LANDED, NOT RECORDED — ${out.unrecorded.defect}. ${out.unrecorded.hint}`); return UNRECORDED_EXIT; }
    return 0;
  } catch (e) {
    err(`admit-hand-join: tripped — ${String(e?.stack ?? e).slice(0, 600)}`);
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
