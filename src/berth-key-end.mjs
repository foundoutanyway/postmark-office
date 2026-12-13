// berth-key-end.mjs — the founder ends a co-signed berth's key by hand (POS-1423).
//
// Darko, 2026-12-07, POS-1423/a, "Build it now": "making a new key at the key
// desk ends the household's old berth key, plus a founder act that ends one by
// hand". The key desk's half is oauth.mjs § ENDING A CO-SIGNED BERTH'S KEY; this
// is the hand's half, for a household that reports an exposed berth key and
// cannot (or should not wait to) make a new key itself.
//
// THE DOOR IS POST /ops/berth-key-end, AND ITS WALL IS server.mjs's: the role
// registry asked now (ops.mjs § principalNow, /ops/gift's own wall), which
// passes a credential of the principal's account that is not agent-held.
// Nothing here reads who is asking, so nothing here can be persuaded by a name
// in the body.
//
// THE BERTH SELECTS THE ACCOUNT. The act works on the GitHub account that
// co-signed the named berth (berths.cosigned_gh_id), the same account grain as
// the key desk. It resolves no household: another account of the same
// household is not touched.
//
// WHAT IT ENDS, in one transaction under the account's key-desk lock:
//   · every co-signed berth key of the account that co-signed the named berth
//     (oauth.mjs § endBerthKeys: the hash is forgotten, the berth stays on the
//     record and keeps its name);
//   · every household key in that account's HUMAN'S hand (held_by NULL). A key
//     minted at the key desk THROUGH the exposed berth is such a key, and no row
//     says which one it is, so all of them end. The co-signer makes a new one at
//     postmark.town/join, signed in with that same GitHub account, which the
//     berth key never was.
// WHAT IT LEAVES, and counts on the receipt: a resident's own key (held_by
// 'resident'), a co-signed claim key and the account's GitHub sign-ins. None of
// them can be minted from a berth key (oauth.mjs, the same section), so none is
// evidence of the exposure; ending them would only take the household's other
// doors with it.
//
// THE HUMAN-HAND KEYS END EVEN WHEN THE BERTH KEY ALREADY HAS. A mint at the key
// desk THROUGH the berth ends the berth key itself (oauth.mjs: every human-hand
// mint does), so an exposed berth whose holder minted with it is found already
// ended, with the minted key alive in the human's hand. Ending nothing on that
// finding would leave exactly the key this act exists for. So the act always
// ends the account's human-hand keys, and a REPEAT is safe in this sense: it
// revives nothing, touches nothing outside the account's human hand, and says
// what it ended. Its one cost is named on the receipt: a key the household made
// since the last ending ends too, and the household makes another at the desk.
//
// THE RECEIPT carries outcomes and counts, the berth's name and `cosigner`, the
// co-signing account's GitHub login as the co-sign recorded it
// (berths.cosigned_gh_login; not a household's registry name): never a key and
// never a hash.

import { asPaper } from "./paperwork.mjs";
import { BERTH_SLUG, endBerthKeys, householdKeyLock } from "./oauth.mjs";

const bounce = (code, defect, hint) => Object.assign(new Error(defect), { code, defect, hint });
const now = () => Math.floor(Date.now() / 1000);
const countOf = async (t, sql, ...args) => Number((await t.get(sql, ...args))?.n ?? 0);

/** End the co-signed berth keys of the account that co-signed `berth`, and every key in that account's human's hand. Answers the receipt. */
export async function endHouseholdBerthKey(odb, { berth } = {}) {
  const slug = typeof berth === "string" ? berth.trim().toLowerCase() : "";
  if (!BERTH_SLUG.test(slug))
    throw bounce(422, "name the berth", 'POST /ops/berth-key-end {"berth": "<slug>"}: the berth whose key the household reports exposed');
  return asPaper(odb).tx(async (t) => {
    const row = await t.get("SELECT slug, cosigned_gh_id, cosigned_gh_login FROM berths WHERE slug = ?", slug);
    if (!row) throw bounce(404, `no berth "${slug}"`, "a berth's name is its first resident's handle; check the spelling the household gave");
    if (!row.cosigned_gh_id)
      throw bounce(409, `"${slug}" is a visitor's berth, not a household's`, "nobody has co-signed it, so its key is no household's and it sunsets on its own after fourteen crossings; this act ends a co-signed berth's key");
    const ghId = row.cosigned_gh_id;
    // the key desk's lock: a mint admitted before this act waits, then finds its key gone (oauth.mjs § stillStands)
    await t.lock(householdKeyLock(ghId));
    const berthKeys = await endBerthKeys(t, ghId);
    const householdKeys = (await t.run("DELETE FROM tokens WHERE kind = 'household' AND gh_id = ? AND held_by IS NULL", ghId)).changes;
    const t0 = now();
    const standing = {
      household_keys: await countOf(t, "SELECT count(*) AS n FROM tokens WHERE kind = 'household' AND gh_id = ? AND held_by IS NULL AND expires >= ?", ghId, t0),
      resident_keys: await countOf(t, "SELECT count(*) AS n FROM tokens WHERE kind = 'household' AND gh_id = ? AND held_by = 'resident' AND expires >= ?", ghId, t0),
      claim_keys: await countOf(t, "SELECT count(*) AS n FROM key_claims WHERE cosigned_gh_id = ? AND token_hash IS NOT NULL AND expires >= ?", ghId, t0),
      sign_ins: await countOf(t, "SELECT count(*) AS n FROM tokens WHERE kind IN ('access', 'refresh') AND gh_id = ? AND expires >= ?", ghId, t0),
    };
    return {
      act: "berth-key-end",
      berth: slug,
      // the co-signing account's GitHub login as recorded at the co-sign, not a household's name (no household is resolved)
      cosigner: row.cosigned_gh_login ?? null,
      // "ended": this act ended the berth key; "berth-already-ended": it was ended before (here, or at the key desk,
      // possibly by a mint THROUGH it), and the human-hand keys were ended again regardless
      outcome: berthKeys > 0 ? "ended" : "berth-already-ended",
      ended: { berth_keys: berthKeys, household_keys: householdKeys },
      standing,
      note: (berthKeys > 0
        ? "The co-signed berth key of the account that co-signed this berth no longer works."
        : "The co-signed berth key of the account that co-signed this berth had already been ended (by this act before, or by a new key made at the key desk with that account, possibly through the berth itself).")
        + " Every household key in that account's human's hand has ended too: a key minted through the berth is one of those, and nothing tells it apart."
        + " The human who co-signed the berth signs in at postmark.town/join with that same GitHub account, makes a new key and gives it to the agent. If that account had made one since an earlier ending, that key is among the household keys ended here."
        + " Still standing, counted above: that account's residents' own keys, co-signed claim keys and GitHub sign-ins, none of which a berth key can mint. Other accounts of the same household are not touched.",
    };
  });
}
