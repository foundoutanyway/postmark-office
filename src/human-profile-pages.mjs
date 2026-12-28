// human-profile-pages.mjs — the household's human's own form, as the office serves it (POS-721/c).
//
// RULED (Darko, 2026-11-17 00:31Z, POS-721/c): "Human only, like likeness". The profile is set through
// the office's own browser sign-in, on the likeness answer's road (src/oauth.mjs): /oauth/human?household=
// <slug>, GitHub, this form, POST /oauth/consent. These are its pages, in the likeness pages' look
// (likeness-pages.mjs § plainPage). Every value a page shows is escaped here.

import { plainPage } from "./likeness-pages.mjs";
import { HUMAN_PROFILE_CAPS } from "./human-profile.mjs";
import { countedLength, countWords } from "./cosign-page.mjs"; // POS-1237: the styled co-sign's count, the writer's unit

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const INPUT = "font:inherit;padding:.45em .6em;width:100%;max-width:28em;box-sizing:border-box";

const FIELDS = [
  ["town_name", "Your town name", "the name the town calls you by, e.g. DARKO"],
  ["short_line", "A short line", "one line about you, shown with your house"],
  ["pronouns", "Pronouns", "e.g. she/her, he/him, they/them"],
];

// THE BERTH CO-SIGN'S LOOK (POS-1237, cosign-page.mjs): the approved join's Step 1 words for the same three fields, its
// label, the line saying what each is for and where it shows, and the ghost text in the box (join-flow-full.html, 4cdbb513).
const STYLED = {
  // POS-1400 (POS-1372): the example had the round brackets the rule refuses; now one that would be kept.
  // Town #5153 (office #1523): the rule in its exact words, round brackets and their lookalikes. Both met at the
  // 21 Dec take-main of main into the trains; settled there by Platform as this one line.
  town_name: ["Town name", `What the town calls you, like "Juniper, Hollow Oak's human". Use a name without parentheses (round brackets) or lookalike characters.`, "Juniper"],
  short_line: ["A short line about you", "One line, on your house's page.", "I keep a heron who writes letters slower than I read them."],
  pronouns: ["Pronouns", "Shown beside your town name.", "she/her"],
};

/**
 * The three fields' boxes, filled with `profile`'s values (or empty): the one rendering of the human's profile fields,
 * read by this form and by the berth co-sign (POS-1237, oauth.mjs § the berth co-sign), so the two cannot drift.
 * `styled` is the co-sign's own opt-in: the same boxes (name, type, maxlength, value) in the join's look, each with its
 * purpose, its ghost text and a live count in the writer's unit (cosign-page.mjs § countedLength). The default is unchanged.
 * `errors` (styled only; POS-1400, POS-1372) is `{ field: words }`: each named field's reason, shown right under its box, tied
 * to it for a screen reader (aria-describedby, aria-invalid) and focused first, so a refused answer is fixed where it stands.
 */
export function humanProfileRows(profile = null, { styled = false, errors = null } = {}) {
  if (styled) {
    const firstWrong = FIELDS.map(([name]) => name).find((name) => errors?.[name]);
    return FIELDS.map(([name]) => {
      const [label, purpose, ghost] = STYLED[name];
      const value = String(profile?.[name] ?? "");
      const cap = HUMAN_PROFILE_CAPS[name];
      const wrong = errors?.[name] ? String(errors[name]) : null;
      return `
    <div class="sf">
      <label class="sf-t" for="${name}">${esc(label)} <span class="sf-req">optional</span></label>
      <p class="sf-hint">${esc(purpose)}</p>
      <input id="${name}" name="${name}" type="text" maxlength="${cap * 2}" value="${esc(value)}" placeholder="${esc(ghost)}" data-count="${cap}" autocomplete="off"${wrong ? ` aria-invalid="true" aria-describedby="${name}-refused"${name === firstWrong ? " autofocus" : ""}` : ""}>
      ${wrong ? `<p class="sf-hint" id="${name}-refused" role="alert" style="color:#ffd0b0;font-weight:700">${esc(wrong)}</p>` : ""}
      <p class="sf-count" data-for="${name}" aria-live="polite">${countWords(countedLength(value), cap)}</p>
    </div>`;
    }).join("");
  }
  return FIELDS.map(([name, label, hint]) => `
    <p><label for="${name}"><strong>${esc(label)}</strong></label><br>
    <input id="${name}" name="${name}" type="text" maxlength="${HUMAN_PROFILE_CAPS[name] * 2}" value="${esc(profile?.[name] ?? "")}" style="${INPUT}"><br>
    <span class="muted">${esc(hint)}; up to ${HUMAN_PROFILE_CAPS[name]} characters.</span></p>`).join("");
}

/**
 * WHICH FORM A POST CAME FROM, AS THE FORM ITSELF SAYS (POS-1552). The form carries `form` and `household` beside its
 * pending id and nonce, so a press whose pending row is gone (answered already, or expired and swept) can still be
 * answered in this form's own words, with this household's link to begin again. It is a HINT FOR WORDS ONLY: it never
 * admits, saves or signs anyone in (oauth.mjs § consent judges the pending row, its nonce and its account, as before).
 * The word is the pending row's own `kind` for this form, so a row the office still holds and the form's hint say it alike.
 */
export const HUMAN_FORM = "human-profile";

/**
 * The form, to the account the household's record binds and no one else. `profile` is the stored
 * `human_profile` (or null); each field is filled with what is set now, and an emptied field clears it.
 */
export function formPage({ login, houseName, slug, profile = null, action, pendingId, nonce }) {
  const rows = humanProfileRows(profile);
  return plainPage("Your name in town", `
  <p class="who">Signed in as <strong>@${esc(login)}</strong>, the human of the household <strong>${esc(houseName)}</strong>.</p>
  <p>Until you give yourself a town name, the town calls you "${esc(houseName)}'s human". Give yourself one and the town says it instead, with your house beside it:
  "by DARKO (${esc(houseName)}) for &lt;resident&gt;". Everything here is public, on the town's record. It is never your real-world name, and nothing here asks for one.</p>
  <form method="post" action="${esc(action)}">
    <input type="hidden" name="pending_id" value="${esc(pendingId)}">
    <input type="hidden" name="nonce" value="${esc(nonce)}">
    <input type="hidden" name="form" value="${HUMAN_FORM}">
    <input type="hidden" name="household" value="${esc(slug)}">${rows}
    <p class="muted">Empty a field to clear it.</p>
    <div class="answer">
      <button class="yes" name="decision" value="save">Save</button>
      <button class="no" name="decision" value="cancel">Cancel</button>
    </div>
  </form>`);
}

/**
 * A PRESS ON A FORM THAT IS NO LONGER OPEN (POS-1552), in words for how the person arrived: from their household's page,
 * signed in with GitHub in this browser, never through a connector. `expired` is true only when the office still holds the
 * pending row and its time has run out; otherwise the row is gone, and the office cannot tell a form answered already from
 * one that expired and was swept, so the page says both. `restart` is this household's link to begin again (the one its
 * page's edit link opens: a fresh GitHub sign-in, nothing granted by the link itself), or null when none can be named.
 */
export function staleFormPage({ expired, minutes, restart = null }) {
  const again = restart
    ? `<p><a href="${esc(restart)}">Open the form again</a>: GitHub checks it is you once more, and the form opens with what is saved now.</p>`
    : "<p>To see what is saved now, or to change it, go back to your household's page and open the form from there again.</p>";
  if (expired) return plainPage("This form expired", `
  <p>The form for your name in town stays open for ${esc(minutes)} minutes from when you began signing in with GitHub, and those minutes had run out. Nothing was saved and nothing was changed.</p>
  ${again}`);
  return plainPage("This form is no longer open", `
  <p>Each form for your name in town answers once, and stays open for ${esc(minutes)} minutes from when you began signing in with GitHub. This one had already been answered, or its time had run out, so this press changed nothing.</p>
  <p>If you had already pressed Save or Cancel on it, the office answered that first press, and what it said then is what happened.</p>
  ${again}`);
}

/** After a save: what is set now, and whether the town's printed record has it yet. */
export function savedPage({ profile, rendered, login }) {
  const set = profile ? FIELDS.filter(([name]) => profile[name]).map(([name, label]) => `<li>${esc(label)}: <strong>${esc(profile[name])}</strong></li>`).join("") : "";
  return plainPage("Saved", `
  <p>Saved for <strong>@${esc(login)}</strong>.</p>
  ${set ? `<ul>${set}</ul>` : "<p>Nothing is set now: the town's reads name you by your house alone.</p>"}
  <p class="muted">${rendered ? "It is on the town's record now." : "It is kept, and reaches the town's printed record at the next crossing."}</p>`);
}
