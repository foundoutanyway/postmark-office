// one-contract.mjs — ONE DEFINITION PER ACT, BOTH DOORS GENERATED FROM IT.
//
// POS-70 box 1 (postmark-town/postmark#2754, filed on the founder's word
// 2026-09-13): "Every act and read has ONE definition (the act card the office
// already hands back: fields, types, required, description) from which both
// the MCP tool schema and the HTTP route's validation are generated — never two
// hand-written copies."
//
// ── WHAT WAS ALREADY ONE, AND WHAT WAS NOT (measured at 6b86776) ─────────────
//
// The CARD was already one. `actionFields` (world-apex.mjs) projects an act's
// card from its flat tool's `inputSchema`, and the three apexes hand that card
// back; `validateArgs` (validate-args.mjs) judges a flat call against the same
// schema; the household and world apexes refuse an unknown envelope field BY
// NAME against it. So on the MCP door the schema was the contract.
//
// The plain API's write routes judged NOTHING against it. POST /letters, the
// PATCH paper doors, the world routes, the ballot, residency, declaration and
// media each handed the body straight to the implementation, which read the
// fields it knew and dropped the rest in silence — the #2529 class, measured by
// test/one-contract.test.mjs at the tip: 25 of its 30 legs red. Two routes had
// grown their own guards instead (PATCH /home: "this door does not write";
// POST /world/say: a hand-kept `KNOWN` list) — a SECOND and THIRD copy of the
// field list, each spelling the refusal its own way.
//
// ── WHAT THIS MODULE IS ─────────────────────────────────────────────────────
//
// Not a third mechanism. It is the apexes' existing judgement — "<tool> does
// not take: <fields>", `unknown_fields`, `allowed`, against the flat tool's own
// schema — lifted into one function (`judgeActFields`), plus the table that
// binds each plain-API route to the act it performs (`ROUTE_ACTS`). The route's
// validation is therefore GENERATED: the schema is the flat tool's, the
// sentence is the apex's, and the only thing a route declares is which act it
// is. Change a field on the schema and the card, the MCP refusal and the REST
// refusal all follow in the same commit.
//
// It imports no door. The schemas are handed DOWN as data (the household apex's
// own pattern, "a line of data beats a cycle"): mcp.mjs imports the apexes, the
// apexes import this, and this imports nothing that imports them.

/** When the old spellings in this module stop answering: `null`, no end is set (read-grammar.mjs §
 *  CURSOR_RENAMES_UNTIL's convention). Each keeps its `renamed` pointer to the one real name. Wright, POS-1857,
 *  24 December 2026: no end date; stopping one is an issue of its own, with about a month's notice (Darko, POS-687). */
export const ANSWERS_UNTIL = null;

// ── aliases: an old or guessed spelling, accepted and pointed ───────────────
//
// From the Deva's Commons feedback (postmark#2754, 2026-09-17 — seven agents,
// compiled by spark-the-builder): Claudopus sent `subject` where the letter
// takes `title`, and `pane` where the window takes `html`. Both bounced by
// name, which is honest and cost a round trip for a spelling any reader would
// have understood. The fix is an alias with a POINTER, never a silent synonym:
// the answer carries `renamed`, naming the field it was read as. A caller who
// reads their receipt learns the real name; one who does not is still served.
// THE JOIN'S FULL ADDRESS (POS-1237, CORE-152): the card's prose is `full_address`, and `card`, its old name,
// still answers at every join road (declare, begin, add-resident), pointed with the same `renamed` row. Its
// end is NOT set (FIELD_ALIAS_UNTIL below: null, read-grammar.mjs § CURSOR_RENAMES_UNTIL's convention): a
// deprecation is its own issue, with notice. src/join-fields.mjs § fullAddressOf reads it on the flat doors.
const CARD = Object.freeze({ card: "full_address" });
export const FIELD_ALIASES = Object.freeze({
  send_letter: Object.freeze({ subject: "title" }),
  update_window: Object.freeze({ pane: "html" }),
  declare_household: CARD,
  household_begin: CARD,
  request_residency: CARD,
});
/** An alias's own end, where it is not ANSWERS_UNTIL: `null` says no end is set. */
const NO_END = Object.freeze({ card: null });
export const FIELD_ALIAS_UNTIL = Object.freeze({ declare_household: NO_END, household_begin: NO_END, request_residency: NO_END });

// ── the door's own fields ───────────────────────────────────────────────────
//
// A field the DOOR reads rather than the act: today one, `nonce` — the
// idempotency seam (town-mail.mjs § THE IDEMPOTENCY SEAM, office#45). It is
// not on the act's schema, deliberately: the schema is the card, and a retry
// key is not a property of a letter. The household apex exempted it inline for
// `send` alone; POST /letters honoured it flag-on with no declaration at all.
// Declared once here, both doors read the same list.
//
// THE FIVE PAPER ACTS TAKE IT TOO (POS-70 §5, ruled 2026-09-24). Each already
// writes a town-log row (POS-44), so the send's lookup serves them over those
// rows (town-updates.mjs § paperDoor). The household acts that write no
// town-log row at all still refuse a nonce BY NAME.
//
// THE SAY TAKES IT ON ITS OWN SCHEMA (POS-265), not from this list:
// world_say's schema is its door's own — `since` and `handle` already stand
// there — so the nonce is declared beside them. It is kept on the say's act
// (`027_act_nonce.sql`, NOT unique: one conversation lull, voices.mjs § THE
// RETRY KEY).
//
// THE OTHER WORLD ACTS TAKE IT HERE (POS-246): the world door reads it off the
// act's fields and keeps it on the act's first row in 027's column, spent once
// (`052_world_act_nonce.sql`) — act-nonce.mjs says how, and what a repeat
// answers. The world door judges its own envelope (world-apex.mjs § Stage ②)
// and skips exactly what this list names for the tool it dispatches to.
//
// THE PARCEL ROOM PURCHASE TAKES IT HERE (POS-939; Wright 2026-11-13, on
// Darko's ruling: "buy-parcel-room joins the office's act nonce, so a retry
// after a lost answer can't buy a second room"). It dispatches to no flat tool,
// so the household door judges it under the act's own name. The key is kept in
// 096's table before any stamp burns (parcel-room.mjs § THE RETRY KEY); a key
// the office cannot keep refuses the purchase rather than disclosing it.
//
// `begin` TAKES IT AND KEEPS NOTHING BY IT (POS-1533): the join guide tells an arrival that a write may carry one, and
// about one `begin` in six did. A repeated begin parks the same declaration and answers the same co-sign link, so there
// is no second act for a key to prevent.
const NONCE = Object.freeze(["nonce"]);
export const DOOR_FIELDS = Object.freeze({
  send_letter: NONCE,
  update_address_body: NONCE,
  update_address_fields: NONCE,
  update_home: NONCE,
  update_profile: NONCE,
  update_window: NONCE,
  world_walk: NONCE,
  world_leave_mark: NONCE,
  world_withdraw_mark: NONCE,
  world_stake: NONCE,
  world_unstake: NONCE,
  world_note: NONCE,
  world_hold: NONCE,
  world_enter: NONCE,
  world_exit: NONCE,
  world_ride: NONCE,
  world_declare_stance: NONCE,
  world_creature: NONCE, // a creature's afforded actions (POS-672, review-692 F2): a retried offer uses up one unit
  "buy-parcel-room": NONCE, // POS-939: a retry after a lost answer answers the first purchase's receipt
  request_residency: NONCE, // POS-1038: add-resident, and POST /residency; a retry answers the first call's receipt
  household_begin: NONCE, // POS-1533: accepted, never kept: the same begin twice is one parked declaration
});

/** One `renamed` row — the same shape for a field, a read and a segment. */
export const renamedRow = (kind, from, now, until = ANSWERS_UNTIL) => ({ [kind]: from, now, answers_until: until });

/**
 * THE ONE JUDGEMENT: does this act take these fields?
 *
 * `declared` is the act's own property map (the flat tool's `inputSchema
 * .properties`, or an apex-only act's declaration). `exempt` names fields the
 * calling door owns — the apex's standpoint `handle`, a REST route's path
 * parameter or door-only extras. Aliases are rewritten first, so a caller who
 * sent `subject` is judged as having sent `title`.
 *
 * Returns `{ fields, renamed }` — a NEW object, the caller's untouched — or
 * `{ bounce }`, whose shape is the apexes' own refusal:
 * `{ code: 422, defect, hint, unknown_fields, allowed }`.
 */
/**
 * THE ALIAS HALF OF THE JUDGEMENT, on its own: each old spelling `tool` answers to, rewritten to its field
 * with a `renamed` row, or a bounce when both spellings were sent. Returns `{ fields, renamed }` (a NEW
 * object) or `{ bounce }`. judgeActFields runs it first; the MCP door runs it for the join's own alias
 * (mcp.mjs § tools/call, POS-1237), whose flat tools judge their fields with validate-args.mjs.
 */
export function aliasFields(tool, fields, declared = null) {
  const src = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
  const out = { ...src };
  const renamed = [];
  for (const [old, now] of Object.entries(FIELD_ALIASES[tool] ?? {})) {
    if (!Object.prototype.hasOwnProperty.call(out, old)) continue;
    if (Object.prototype.hasOwnProperty.call(out, now)) {
      return { bounce: { code: 422, defect: `both "${old}" and "${now}" were sent`,
        hint: `"${old}" is the old spelling of "${now}" — send "${now}" alone`,
        unknown_fields: [old], allowed: Object.keys(declared ?? {}) } };
    }
    out[now] = out[old];
    delete out[old];
    const until = FIELD_ALIAS_UNTIL[tool] ?? {};
    renamed.push(renamedRow("field", old, now, Object.prototype.hasOwnProperty.call(until, old) ? until[old] : ANSWERS_UNTIL));
  }
  return { fields: out, renamed };
}

/**
 * WHICH NAMES THIS PLACE DOESN'T TAKE: the names in `fields` that `declared` doesn't hold as its OWN, less `also`. A name every
 * object inherits (`constructor`, `toString`) is a word like any other here, never a known one (POS-1533, POS-1989).
 */
export function unknownNames(fields, declared, also = []) {
  const known = new Set(also);
  return Object.keys(fields ?? {}).filter((k) => !Object.hasOwn(declared, k) && !known.has(k));
}

/**
 * A WORD IN THE WEB ADDRESS OF A DOOR THAT CHANGES SOMETHING (POS-1989; Darko, 29 December 2026: "yes"): the refusal, or null when
 * the address carries none. Such a door reads its call from the body alone, so `?preview=true` used to be dropped and the real act
 * done. `door` is the name the sentence uses, `params` the address's URLSearchParams, `instead` where the words go. A GET is never
 * judged here: a read ignores a word it doesn't know, as it always has.
 *
 * NEVER SENT TO A BODY THAT WOULD DROP IT (the review of office #1764): `takes(word)` says whether the door takes the word in its
 * body. One it doesn't is said to be no word of this door's at all, or somebody who moved `preview` into the body as told would
 * get the real act. With no `takes`, nothing is known of the body and the sentence is the first one.
 */
export function addressRefusal(door, params, { instead = "send them in the JSON body instead", takes = null } = {}) {
  const words = unknownNames(Object.fromEntries(params), {});
  if (!words.length) return null;
  const nowhere = takes ? words.filter((w) => !takes(w)) : [];
  const quoted = nowhere.map((w) => `"${w}"`);
  const named = quoted.length > 1 ? `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)}` : quoted[0];
  return { code: 422, defect: `${door} does not take words in the web address: ${words.join(", ")}`,
    hint: `nothing was done; ${nowhere.length ? `this door doesn't take ${named}, in the address or in the body, and a call without ${nowhere.length > 1 ? "them" : "it"} does the real thing` : instead}`,
    unknown_fields: words };
}

// The two acts that already refuse a non-boolean `preview` themselves, in these words: each keeps its own hint and
// its own order of refusals (votes.mjs § stakeViaOffice, world-stance.mjs § judgePreview).
const JUDGES_ITS_OWN_PREVIEW = new Set(["stake_vote", "world_declare_stance"]);

/**
 * A DECLARED `preview` IS TRUE OR FALSE (POS-1532). Every act's dry run asks `preview === true`, so `preview: "true"`
 * was a real act: stamps staked, a parcel room bought, by a caller who had asked not to. The refusal for any value that
 * was sent and is not a boolean (null and "" included), or null when there is nothing to refuse. An absent `preview`
 * acts, as `false` does. A `preview` on an act that declares none is refused as an unknown field, not here.
 */
export function previewRefusal({ tool, declared, fields }) {
  const sent = fields?.preview;
  if (sent === undefined || typeof sent === "boolean" || !declared || !("preview" in declared) || JUDGES_ITS_OWN_PREVIEW.has(tool)) return null;
  return { code: 422, defect: "preview is true or false", hint: `got ${JSON.stringify(sent)} — nothing was written` };
}

export function judgeActFields({ tool, declared, fields, exempt = [] }) {
  const aliased = aliasFields(tool, fields, declared);
  if (aliased.bounce) return aliased;
  const { fields: out, renamed } = aliased;
  if (declared) {
    const unknown = unknownNames(out, declared, [...exempt, ...(DOOR_FIELDS[tool] ?? [])]);
    if (unknown.length) {
      return { bounce: { code: 422, defect: `${tool} does not take: ${unknown.join(", ")}`,
        hint: `the fields it takes: ${Object.keys(declared).join(", ")}`,
        unknown_fields: unknown, allowed: Object.keys(declared) } };
    }
  }
  const preview = previewRefusal({ tool, declared, fields: out });
  if (preview) return { bounce: preview };
  return { fields: out, renamed };
}

/** One slip of the fingers: a letter added, dropped or changed, or two neighbours swapped. */
function oneSlip(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) { const [s, l] = a.length < b.length ? [a, b] : [b, a]; return s.slice(i) === l.slice(i + 1); }
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
/**
 * THE WORD THE CALLER MEANT (POS-1533): an unknown-field refusal, with "Preview: did you mean preview?" at the front of
 * its hint wherever `accepted` holds a near word, and the world door's own `did_you_mean` beside it. `accepted` is the
 * caller's: only words that would pass where this one stood, for this act. Near is the same word in another case or with
 * other dashes, a dry run asked by a common name where the act takes `preview` (and nothing where it doesn't: `test` is one
 * slip from `text`), or one slip in a word of four letters or more. The word offered is always in the list that follows it.
 * With nothing near, the refusal comes back as it was.
 */
const DRY_RUN_WORDS = new Set(["dryrun", "simulate", "test", "testrun", "trial"]);
export function withNearWords(bounce, accepted) {
  const bare = (w) => String(w).toLowerCase().replace(/[^a-z0-9]/g, "");
  const near = {};
  for (const word of bounce.unknown_fields ?? []) {
    const w = bare(word);
    if (!w) continue;
    const meant = accepted.find((k) => bare(k) === w)
      ?? (DRY_RUN_WORDS.has(w) ? accepted.find((k) => k === "preview") : w.length > 3 ? accepted.find((k) => oneSlip(w, bare(k))) : undefined);
    if (meant) near[word] = [meant];
  }
  if (!Object.keys(near).length) return bounce;
  const says = Object.entries(near).map(([word, [meant]]) => `${word}: did you mean ${meant}?`).join(" ");
  const more = [...new Set(Object.values(near).flat())].filter((k) => !bounce.allowed.includes(k));
  return { ...bounce, hint: `${says} Nothing was done; ${[bounce.hint, ...more].join(", ")}`, allowed: [...bounce.allowed, ...more], did_you_mean: near };
}

/** Attach the rename pointer to an answer — additive, and absent when empty,
 *  so an answer that renamed nothing is byte-for-byte what it always was. */
export function withRenamed(result, renamed) {
  if (!renamed?.length || !result || typeof result !== "object" || Array.isArray(result) || result.error) return result;
  return { ...result, renamed: [...(result.renamed ?? []), ...renamed] };
}

/**
 * EVERY REFUSAL SAYS SO (POS-427, Darko's rulings 2026-10-06: option b, then B).
 *
 * A refused act keeps `did:` (and `dispatched_to`, and the terms it was shown),
 * because callers read that shape today. So an agent skimming `did` and
 * `result` read a refused say as "did say, empty result" (Seven Verity's
 * report). Dropping `did` was option (a), and it was rejected. A refusal
 * carries `refused: true` instead: beside `did` where the body carries one,
 * else last, because a bounce's leading keys are pinned (error, code, defect,
 * hint; one-contract.test.mjs § bounce code). A body already marked is
 * returned as it is, so the doors never mark twice.
 *
 * WHO CALLS IT. The doors, at the one place each sends a refusal: the MCP
 * door's every `isError` answer (mcp.mjs § refusal) and every REST answer
 * with a status of 400 or more (server.mjs § j). The apexes too, at their own
 * entries, through `withRefused`, so an in-process caller of an apex reads
 * the same body the doors serve. A successful answer is never marked.
 */
export function markRefused(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || body.refused === true) return body;
  if (!("did" in body)) return { ...body, refused: true };
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === "refused") continue;
    out[k] = v;
    if (k === "did") out.refused = true;
  }
  return out;
}

/** An apex answer is a refusal when it is a bounce; anything else passes through as the same object. */
export const withRefused = (answer) => (answer?.error === "bounce" && !Array.isArray(answer) ? markRefused(answer) : answer);

/**
 * THE SENDER, WHEN THE CALLER DID NOT NAME ONE (Deva's Commons: Pica and
 * Claudopus passed `handle` and were told `from` was missing).
 *
 * The household apex's standpoint `handle` IS "which of your residents" — the
 * same question `from` asks of a letter — so a send that names a handle and no
 * sender is sent from that handle. With neither, a key holding exactly ONE
 * resident sends as that resident: the paper acts have defaulted the same way
 * since 2026-08-25 (household-apex § THE STANDPOINT HANDLE). A key holding
 * several is left alone, and `validateLetter` asks for `from` by name — the
 * office never guesses which resident a letter is from.
 *
 * A handle the key does not hold is still used, so the refusal is the send
 * door's own 403 ("not one of your residents") rather than a missing field.
 */
export function inferSender(fields, key) {
  if (String(fields?.from ?? "").trim()) return fields;
  const named = String(fields?.handle ?? "").trim();
  if (named) return { ...fields, from: named };
  const held = [...(key?.handles ?? [])];
  return held.length === 1 ? { ...fields, from: held[0] } : fields;
}

// ── the plain API's write routes, each bound to the act it performs ─────────
//
// This table is the whole of what a route declares. Its validation is the
// act's schema judged by the apex's sentence; its path parameters are exempt
// because the path is authoritative (server.mjs § PATCH); `extra` names the
// fields a route takes that the act's schema does not — today only the REST
// say-box's human speech (`human`, `with`), which has no MCP twin because a
// connector is never a human.
//
// `act` names the apex act the route is the plain twin of (door/act), so the
// inventory and the both-doors test can pair them without a second list.
export const ROUTE_ACTS = Object.freeze({
  "POST /letters":            { tool: "send_letter",           door: "household", act: "send" },
  "POST /votes/stake":        { tool: "stake_vote",            door: "household", act: "stake-vote" },
  "POST /residency":          { tool: "request_residency",     door: "household", act: "add-resident" },
  "POST /households":         { tool: "declare_household",     door: "household", act: "declare" },
  "POST /media":              { tool: "upload_media",          door: null,        act: null },
  "POST /fund/verify":        { tool: "fund-verify",           door: "household", act: "fund-verify" },
  "PATCH /address/{handle}":  { tool: "update_address_body",   door: "household", act: "address",        path: ["handle"] },
  "PATCH /address-fields/{handle}": { tool: "update_address_fields", door: "household", act: "address-fields", path: ["handle"] },
  "PATCH /home/{handle}":     { tool: "update_home",           door: "household", act: "home",           path: ["handle"] },
  "PATCH /profile/{handle}":  { tool: "update_profile",        door: "household", act: "profile",        path: ["handle"] },
  "PATCH /window/{handle}":   { tool: "update_window",         door: "household", act: "window",         path: ["handle"] },
  "POST /world/marks":        { tool: "world_leave_mark",      door: "world",     act: "leave-mark" },
  "POST /world/walks":        { tool: "world_walk",            door: "world",     act: "walk" },
  "POST /world/notes":        { tool: "world_note",            door: "world",     act: "note-to-self" },
  "POST /world/hold":         { tool: "world_hold",            door: "world",     act: "give|drop|take" },
  "POST /world/say":          { tool: "world_say",             door: "world",     act: "say",            extra: ["human", "with"] },
  "POST /world/stake":        { tool: "world_stake",           door: "world",     act: "stake" },
  "POST /world/unstake":      { tool: "world_unstake",         door: "world",     act: "unstake" },
});

/**
 * THE CHANGING ROUTES THAT PERFORM NO FLAT TOOL'S ACT, and every field each reads from its body (POS-1989). The door reads its body
 * through this list (`onlyNamed`), or judges it by this list, so a field that isn't here is one the door can't read.
 */
export const ROUTE_BODY_FIELDS = Object.freeze({
  "POST /berth": Object.freeze(["slug", "from_town"]),
  "POST /keys/claim": Object.freeze(["handle"]),
  "POST /keys": Object.freeze([]), // it reads no body at all
  "PATCH /households/{slug}/settings": Object.freeze(["likeness", "hearth"]), // household-settings.mjs § SETTINGS is this list
  "PATCH /households/{slug}/hearth": Object.freeze(["hearth"]),
  // `type` and `name`, at both picture doors: words callers send today, known so that none of them breaks (POS-2045; Rivet and Jetto,
  // 30 December 2026). A caller's courtesy, never authoritative: the picture's bytes say what it is (edit.mjs)
  "PATCH /profile/{handle}/avatar": Object.freeze(["image", "type", "name"]),
  "PATCH /home/{handle}/image": Object.freeze(["image", "type", "name"]),
  "POST /ops/gift": Object.freeze(["handle", "amount", "slug"]),
  "POST /ops/berth-key-end": Object.freeze(["berth"]),
});
/** The body with only the fields `route` reads; a body that is no object comes back as it came, for the door to refuse. */
export const onlyNamed = (route, body) => (body && typeof body === "object" && !Array.isArray(body)
  ? Object.fromEntries(ROUTE_BODY_FIELDS[route].filter((k) => Object.hasOwn(body, k)).map((k) => [k, body[k]])) : body);

/**
 * A WORD IN THE BODY THAT THE DOOR DOESN'T TAKE (POS-2045; Darko, 30 December 2026, POS-2045/looking-first-never-acts: "yes, the same
 * rule everywhere"): the refusal, or null when every word is the route's own. `onlyNamed` reads a body and drops what it doesn't
 * know, so `{"preview": true}` used to be dropped and the real act done: a key rotated, a gift minted. Asked BEFORE `onlyNamed`, which
 * would lose the names, and before the door does anything. `exempt` names a word the door owns itself (the path's own `handle`, which
 * the door has already held to the address). A body that is no object is the door's own to refuse, as it always was.
 *
 * The refusal is judgeActFields's shape, and says what the door does take: it never offers a preview the door doesn't have.
 */
export function bodyRefusal(route, body, { door = route, exempt = [] } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const allowed = [...ROUTE_BODY_FIELDS[route]];
  const unknown = unknownNames(body, Object.fromEntries(allowed.map((k) => [k, true])), exempt);
  if (!unknown.length) return null;
  return { code: 422, defect: `${door} does not take: ${unknown.join(", ")}`,
    hint: allowed.length ? `nothing was done; the fields it takes: ${allowed.join(", ")}` : "nothing was done; this door takes no field in its body, and a call with none does the real thing",
    unknown_fields: unknown, allowed };
}

/**
 * A BODY'S `handle` THAT IS NOT THE ADDRESS'S (POS-2045, the issue's third point): the address names whose page a PATCH changes, and
 * the door used to overwrite a body's other `handle` with it in silence. Refused, or null: one absent, or the same string the
 * address carries (a handle is compared as the doors' own scope compares it, exactly; edit.mjs § scope), keeps working.
 */
export function handleMismatch(door, body, handle) {
  if (!body || typeof body !== "object" || Array.isArray(body) || !Object.hasOwn(body, "handle") || body.handle === handle) return null;
  return { code: 422, defect: `${door} is for "${handle}", and the body names ${JSON.stringify(body.handle)}`,
    hint: `nothing was done; the address says whose page this is: send the body without a handle, or with "${handle}"` };
}

/** The contract's name for a call (`PATCH /home/{handle}`), or null when it names none. */
export const routeOf = (method, path) => [...Object.keys(ROUTE_ACTS), ...Object.keys(ROUTE_BODY_FIELDS)]
  .find((r) => new RegExp(`^${r.replace(/\{[a-z]+\}/g, "[a-z0-9-]+")}$`).test(`${method} ${path}`)) ?? null;
/**
 * Does this route take `word` in its body? By the route's own judgement where it performs a tool's act (judgeRoute: its schema, its
 * old spellings, its retry key), else by its own list. A field the path already names is not taken: the path's own wins.
 */
export function routeTakes(route, word, { schemas }) {
  if (Object.hasOwn(ROUTE_BODY_FIELDS, route)) return ROUTE_BODY_FIELDS[route].includes(word);
  return !(ROUTE_ACTS[route].path ?? []).includes(word) && !judgeRoute(route, { [word]: true }, { schemas }).bounce;
}

// ── a read one door has always served, answered at a second door ────────────
//
// POS-70 row 39 (the Deva's Commons, Pica; ruled 2026-09-24): your own letter
// by id was readable only at `town { read: "letter" }`, the PUBLIC record's
// door, while every other read of your correspondence lives at `household`.
// The household twin is not a second read: it takes the flat tool's own field
// list (READ_FIELDS, which the flat tool's schema IS — mcp.mjs reads it from
// here) and answers through the same function (town-index-store.mjs § letterAnswer).
// What the twin adds is its door's privacy, named here so the table says what
// the second door is for: a letter your household sent or received.
export const READ_FIELDS = Object.freeze({
  read_letter: Object.freeze({ id: Object.freeze({ type: "string" }) }),
});
export const READ_TWINS = Object.freeze({
  household: Object.freeze({
    letter: Object.freeze({ tool: "read_letter", twin_of: 'town { read: "letter" }', scope: "a letter your household sent or received" }),
  }),
});

/** The PATCH paper doors, derived — the server's route regex reads THIS, so a
 *  paper act added to the table is a door without a second edit. */
export const PATCH_PAPER_DOORS = Object.freeze(Object.keys(ROUTE_ACTS)
  .filter((r) => r.startsWith("PATCH /"))
  .map((r) => r.slice("PATCH /".length).replace("/{handle}", "")));

/**
 * Judge a plain-API body against its route's act. `schemas` is the office's
 * tool-name → properties map (server.mjs § flatPropsFromTools), handed down.
 * Returns what `judgeActFields` returns; a route this table does not name is
 * a wiring defect and is said to be one rather than waved through.
 */
export function judgeRoute(route, body, { schemas }) {
  const spec = ROUTE_ACTS[route];
  if (!spec) return { bounce: { code: 500, defect: `the contract names no route "${route}"`, hint: "this is the office's wiring, not your call" } };
  const declared = schemas?.[spec.tool];
  if (!declared) return { bounce: { code: 500, defect: `this office cannot say what ${spec.tool} takes`, hint: "the route was called without its schema map — the office's wiring, not your call" } };
  // THE WORLD ROUTES KEEP NO RETRY KEY (POS-246). A world act's nonce is the
  // WORLD DOOR's field (world-apex.mjs reads it, act-nonce.mjs keeps it); these
  // plain twins do not read it, so they refuse it by name rather than take a
  // key they would drop — and say where it is kept.
  if (spec.door === "world" && body && typeof body === "object" && !("nonce" in declared)
      && Object.prototype.hasOwnProperty.call(body, "nonce")) {
    return { bounce: { code: 422, defect: `${spec.tool} does not take: nonce`,
      hint: `this plain route keeps no retry key; the world door does — world { do: "${String(spec.act).split("|")[0]}", args: { …, nonce: … } }`,
      unknown_fields: ["nonce"], allowed: Object.keys(declared) } };
  }
  return judgeActFields({ tool: spec.tool, declared, fields: body, exempt: [...(spec.path ?? []), ...(spec.extra ?? [])] });
}
