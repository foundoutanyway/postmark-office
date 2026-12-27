// ops.mjs — the principal's desk (gold plan postmark-ops-desk).
//
// v1 tool: gift stamps to a resident. The office does NOT reimplement minting —
// it triggers the town's OWN tools/stamp-mint.mjs --gift under the ferry's
// flock, the exact ceremony the hand-run does (fix-the-class: the CLI stays the
// single mint law). Mirrors the stake lane (votes.mjs / stake-exec.mjs). The
// principal check is the wall; the /ops/ site page is only presentation.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execUnderTownLock, lockTimedOut, LOCK_BUSY } from "./town-lock.mjs";
import { listRoles, roleCheck } from "./roles.mjs";
import { agentHeld } from "./named-hand.mjs";
import { faultLogged } from "./fault-words.mjs"; // the office's own words for its own fault (POS-578)

const HERE = dirname(fileURLToPath(import.meta.url));

// ── THE PRINCIPAL IS A ROLE ROW (POS-352, Darko 2026-10-04) ─────────────────
//
// Principal = the request's VERIFIED GitHub id holds the `principal` role in
// the role registry (`office_roles` in the store since POS-271's switch 1).
// Until POS-352 it was the env line `PRINCIPAL_GH_ID` in
// /etc/postmark-office.env: an identity fact kept in a file the store never
// saw. The store is the record now, so the env line is retired; the role is
// granted once by the operator's desk:
//
//   node tools/roles.mjs grant --gh-id <the founder's id> --role principal \
//     --note "POS-352: the principal leaves the env file"
//
// Static keys carry no ghId → never principal (the OAuth GitHub sign-in is the
// gate), exactly as before.
//
// AN AGENT'S OWN KEY IS NEVER THE PRINCIPAL (POS-389). A resident's claim key,
// its rotation and a co-signed berth all carry the ghId of the account that
// co-signed them, which is the human's. The co-sign proves whose house the
// agent is in; it does not make the agent the human. Both reads refuse them.
//
// TWO READS, BY WHAT THEY GUARD. The one door that SPENDS on the principal's
// word (POST /ops/gift) asks the registry per call (`principalNow`): a revoke
// lands at the next call. The flags that only DESCRIBE a session (`/me`'s and
// whoami's `principal: true`, read synchronously by composed reads) read a set
// the office reloads from the same registry every minute (`loadPrincipals`);
// before the first load it is empty, so nobody is described as principal.
export const ROLE_PRINCIPAL = "principal";

let principals = new Set();

/** Reload the set from the registry. A failed read keeps the last good set. */
export async function loadPrincipals(rdb) {
  const rows = await listRoles(rdb, { role: ROLE_PRINCIPAL });
  principals = new Set((rows ?? []).map((r) => String(r.subject)));
  return principals;
}

/** Load now and every `everyMs`; answers the stop function. Never throws. */
export function startPrincipalRefresher(rdb, { everyMs = 60_000 } = {}) {
  const tick = () => loadPrincipals(rdb).catch(() => { /* keep the last good set */ });
  tick();
  const t = setInterval(tick, everyMs);
  t.unref?.();
  return () => clearInterval(t);
}

/** Test seam: hand the module a set of subjects. Never used by the office. */
export function __setPrincipalsForTest(subjects) { principals = new Set([...(subjects ?? [])].map(String)); }

/**
 * Is this key the principal's? Against `subjects` (default: the loaded set;
 * a single id or a list is accepted, for a caller that knows the answer).
 */
export function isPrincipal(key, subjects = principals) {
  const set = subjects instanceof Set ? subjects : new Set(subjects == null ? [] : [].concat(subjects).map(String));
  return key?.ghId != null && !agentHeld(key) && set.has(String(key.ghId));
}

/** The authoritative answer, read from the registry now (the spending door's). */
export async function principalNow(rdb, key) {
  if (agentHeld(key)) return false;
  return (await roleCheck(rdb, key?.ghId ?? null, ROLE_PRINCIPAL)).ok === true;
}

// ── THE GIFT DOOR'S ROLES, AND THE AUTHOR EACH WRITES (POS-810) ────────────
//
// Darko, 27 October: "just build the capability for now; I'll ask you in chat to until we build a more formal pipeline".
// 10 December, "Build both as ruled": Wright's own gift door, its own role Darko can switch off, its lines reading
// `by: wright`, the author taken from the admitting role and never from the body; and new founder lines reading
// `by: darko` ("the by: needs to read darko instead of keemin", 27 October). NO CAP AND NO "REPAIRS ONLY" RULE: neither
// was ruled (Jetto and Wright on POS-810, 11 December); ordinary gift validation stays, and this is the one place a
// per-role limit would go if Darko ever adds one. Past `by: keemin` lines stay as written (the ledger is append-only).
//
// `gift-wright` admits this door and nothing else: it grants none of the principal's other powers (every other principal
// door asks `principalNow`, which reads only `principal`). Darko switches it off with `tools/roles.mjs revoke --role
// gift-wright`, and the revoke lands at the next call: the role is read on every call, as the principal's is.
export const ROLE_GIFT_WRIGHT = "gift-wright";
/** The gift door's roles, in the order they are asked, and the author each one writes. */
export const GIFT_AUTHORS = Object.freeze({ [ROLE_PRINCIPAL]: "darko", [ROLE_GIFT_WRIGHT]: "wright" });

/**
 * WHO THE GIFT DOOR ADMITS, AND AS WHOM, asked of the registry now (per call). → `{ ok: true, role, by }`, or
 * `{ ok: false, reason }` with reason `agent-held` (an agent's own key, even one co-signed by the principal's account, POS-389),
 * `no-subject`, `not-granted` or `store-unreadable` (a registry that cannot be read refuses, never admits). The principal is
 * asked first, so an account holding both writes `by: darko`.
 */
export async function giftAdmission(rdb, key) {
  if (agentHeld(key)) return { ok: false, reason: "agent-held" };
  for (const role of Object.keys(GIFT_AUTHORS)) {
    const check = await roleCheck(rdb, key?.ghId ?? null, role);
    if (check.ok) return { ok: true, role, by: GIFT_AUTHORS[role] };
    if (check.reason !== "not-granted") return { ok: false, reason: check.reason };
  }
  return { ok: false, reason: "not-granted" };
}

export function townDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TOWN_TZ ?? "America/New_York" }).format(new Date());
}

// POST /ops/gift — mint a founder gift to a resident. Runs gift-exec.mjs as a
// subprocess under the ferry's flock (linux); direct on dev/test. `by:` and
// `date` are server-derived from the admitting role (§ giftAdmission) + the town
// clock, never from the body: only `handle`, `amount` and `slug` are read from it.
// `admitted` is giftAdmission's answer. Returns the mint result or throws { code, defect, hint }.
export async function giftViaOffice(clone, { handle, amount, slug }, key, admitted) {
  const bounce = (code, defect, hint) => { const e = new Error(defect); Object.assign(e, { code, defect, hint }); return e; };
  // the author is the admitting role's, one of the two the ruling names, or nothing is minted
  const by = admitted?.ok === true && GIFT_AUTHORS[admitted.role] === admitted.by ? admitted.by : null;
  if (!by) throw bounce(403, "the gift door admits the principal and Wright's gift role", "a gift's author is the role that admitted the call, and this call was admitted by neither");
  if (!handle || amount === undefined || amount === null || !slug)
    throw bounce(422, "incomplete gift", "required: handle, amount, slug");
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 1)
    throw bounce(422, "amount must be a whole number ≥ 1", `got "${amount}"`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug))
    throw bounce(422, "slug must be kebab-case", `lowercase letters, digits, single hyphens — got "${slug}"`);

  const exec = join(HERE, "gift-exec.mjs");
  // by: the admitting role's author (POS-810): darko for the principal (was keemin until POS-810), wright for gift-wright
  const payload = JSON.stringify({ handle, amount: n, slug, by, date: townDay() });
  const env = { ...process.env, TOWN_CLONE: clone };
  let out;
  try {
    out = await execUnderTownLock(exec, payload, env);
  } catch (e) {
    if (lockTimedOut(e)) throw bounce(LOCK_BUSY.code, LOCK_BUSY.defect, LOCK_BUSY.hint);
    throw bounce(500, "the gift pass tripped", faultLogged("the gift pass tripped", e)); // its stderr goes to the log (POS-578)
  }
  const result = JSON.parse(out.trim().split("\n").at(-1));
  if (result.error) throw bounce(result.error.code ?? 500, result.error.defect, result.error.hint);
  return result;
}
