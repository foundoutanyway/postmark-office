// berth-key-end.test.mjs — AN EXPOSED CO-SIGNED BERTH KEY CAN BE ENDED (POS-1423).
//
// Darko, 2026-12-07, POS-1423/a, "Build it now": "making a new key at the key desk ends the household's old berth key, plus a
// founder act that ends one by hand". Wright's acceptance: "ending the berth credential must not leave keys that were minted with
// it alive unnoticed".
//
// A real office (OFFICE_PAPERWORK_STORE=1) on a store of this file's own, with synthetic credentials planted as office_api writes
// them (sha256 of the key, base64url). The function-level legs (interleaving, storage failure) run the same modules on a paper over
// the same store, so every leg crosses the real transaction, lock and grants. Accounts:
//
//   OWNER   gh 999 keeminlee   the household on a berth key (wright's, by the fixture's ADDRESS login)
//   OTHER   gh 2002 tamsin-gh  an unrelated household, also on a co-signed berth, with a human-hand key
//   FOUNDER gh 4242            a GitHub sign-in holding the principal role in the store's registry
//   and a visitor's berth nobody co-signed.
//
//   K1  after POST /keys the old co-signed berth key is refused; the new key answers as the household
//   K2  what keeps working: the account's resident key, claim key and sign-in; the other household's berth and key; the visitor's
//       berth; the berth's name stays held
//   K3  a key minted THROUGH the berth: the berth key ends with that mint, and the owner's next mint ends the minted key
//   K4  a mint admitted on a key that has since been ended mints nothing (both orders, and concurrent mints on the store)
//   K5  a store that fails inside the key desk's act: no key is reported, the berth key and the old key still work
//   F1  the founder act refuses no key, a household sign-in, the household's own key, a berth key and another household's key
//   F2  the founder act ends the berth key and a key minted through it, and its receipt counts what ended and what stands
//   F3  a berth already ended by a mint through it: the act still ends the minted key
//   F4  a repeat revives nothing and touches no other household
//   F5  the act's refusals: an unknown berth, a visitor's berth, a malformed body
//   F6  a store that fails inside the founder act: no receipt, nothing ended
//   K6  only the co-signing account's mint ends its berth key; another account's 201 leaves it working and its note is silent
//
//   node --test test/berth-key-end.test.mjs
//
// The falsifiers (run, see the PR): dropping endBerthKeys from the human-hand rotation reds K1; dropping stillStands reds K4;
// dropping the founder act's human-hand DELETE reds F2 and F3; dropping the /ops/berth-key-end principalNow wall reds F1.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { fixtureTown, put } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { paperOnPool, paperworkPoolTypes } from "../src/paperwork.mjs";
import { rotateHouseholdKey, KEY_ENDED } from "../src/oauth.mjs";
import { endHouseholdBerthKey } from "../src/berth-key-end.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TMP = mkdtempSync(join(tmpdir(), "berth-key-end-"));
const CLEANUP = [];
after(async () => {
  for (const f of CLEANUP.reverse()) await f().catch(() => {});
  try { rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* litter */ }
});

const sha = (s) => createHash("sha256").update(s).digest("base64url");
const now = () => Math.floor(Date.now() / 1000);
const mk = (prefix) => prefix + randomBytes(32).toString("base64url");
const FAR = () => now() + 365 * 24 * 3600;
const OWNER = { id: 999, login: "keeminlee" };
const OTHER = { id: 2002, login: "tamsin-gh" };
const FOUNDER = { id: 4242, login: "founder-gh" };

// a store fault inside a transaction, after the store took the statement matching `re` (oauth-store-outage.test.mjs § hooksOn)
function faultsOn(p) {
  const armed = [];
  const connect = p.connect.bind(p);
  p.connect = (cb) => {
    if (typeof cb === "function") return connect(cb);
    return connect().then((client) => {
      if (!client.__faultHooked) {
        const cq = client.query.bind(client);
        client.query = (sql, args, cb2) => {
          if (typeof cb2 === "function" || typeof args === "function") return cq(sql, args, cb2);
          return cq(sql, args).then((answer) => {
            const text = typeof sql === "string" ? sql : sql?.text ?? "";
            const h = armed.find((x) => x.re.test(text));
            if (h) { armed.splice(armed.indexOf(h), 1); throw new Error("store fault (test): the connection was lost"); }
            return answer;
          });
        };
        client.__faultHooked = true;
      }
      return client;
    });
  };
  return { after: (re) => armed.push({ re }) };
}

test("POS-1423 · an exposed co-signed berth key ends at the key desk and by the founder's hand, and so do keys minted through it", async (t) => {
  const town = fixtureTown();
  // OTHER's household: a resident whose address names its GitHub login, as wright's names keeminlee
  put(town, "residents", { handle: "tamsin", json: JSON.stringify({
    handle: "tamsin", is_office: false, last_active: "2026-07-10T09:00:00.000Z",
    address: { data: { since: "2026-06-01", joined: "2026-06-02", github: OTHER.login }, body: "# tamsin" },
  }) });
  const ix = await indexStore(town, { db: "berth_key_end", own: true });
  CLEANUP.push(() => ix.stop());

  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: ix.store.url("office_api"), max: 4, types: paperworkPoolTypes(pg) });
  pool.on("error", () => {});
  CLEANUP.push(() => pool.end());
  const faults = faultsOn(pool);
  const paper = paperOnPool(pool);
  const q = (sql, args = []) => pool.query(sql, args);

  const plantBerth = (slug, token, by = null) => q(
    "INSERT INTO oauth_berths (slug, token_hash, created, expires, card, cosigned_gh_id, cosigned_gh_login, cosigned_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [slug, sha(token), now() - 3600, now() - 3600 + 7 * 24 * 3600, "{}", by?.id ?? null, by?.login ?? null, by ? now() - 3000 : null]);
  const plantToken = (token, kind, who, extra = {}) => q(
    "INSERT INTO oauth_tokens (token_hash, kind, gh_id, gh_login, expires, created, held_by, claimed_handle) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [sha(token), kind, who.id, who.login, FAR(), now() - 60, extra.heldBy ?? null, extra.claimedHandle ?? null]);

  // the household on a berth key, and everything else its account holds
  const BERTH = mk("pmb_"), SIGN_IN = mk("pmo_"), RESIDENT = mk("pmk_"), CLAIM = mk("pmc_");
  await plantBerth("heir-a", BERTH, OWNER);
  await plantToken(SIGN_IN, "access", OWNER);
  await plantToken(RESIDENT, "household", OWNER, { heldBy: "resident", claimedHandle: "wright" });
  await q("INSERT INTO oauth_key_claims (ask_hash, handle, token_hash, created, expires, cosigned_gh_id, cosigned_gh_login, cosigned_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [sha(mk("ask_")), "wright", sha(CLAIM), now() - 600, FAR(), OWNER.id, OWNER.login, now() - 500]);
  // the unrelated household, and a visitor
  const OTHER_BERTH = mk("pmb_"), OTHER_KEY = mk("pmk_"), VISITOR = mk("pmb_");
  await plantBerth("heir-b", OTHER_BERTH, OTHER);
  await plantToken(OTHER_KEY, "household", OTHER);
  await plantBerth("wanderer", VISITOR, null);
  // the founder: a GitHub sign-in, and the principal role in the store's registry
  const FOUNDER_IN = mk("pmo_");
  await plantToken(FOUNDER_IN, "access", FOUNDER);
  await q("INSERT INTO office_roles (subject, role, login, granted_at, granted_by) VALUES ($1, 'principal', $2, $3, 'test')",
    [String(FOUNDER.id), FOUNDER.login, new Date().toISOString()]);

  let said = "";
  const office = await bootOnFreePort((port) => { const c = spawn(process.execPath, [join(ROOT, "src", "server.mjs"),
    "--port", String(port), "--oauth-db", join(TMP, "oauth.db"), "--roles-db", join(TMP, "roles.db")], {
    env: { ...process.env, ...ix.env, OFFICE_PAPERWORK_STORE: "1", OFFICE_READ_WORKERS: "0", WORLD_GRAPH_NONE: "1", OFFICE_KEYS: "",
      TOWN_CLONE: join(TMP, "no-clone"), WORLD_CLONE: join(TMP, "no-world-clone"), TOWN_PUSH: "" },
    stdio: ["ignore", "pipe", "pipe"],
  }); c.stderr.on("data", (x) => { said += String(x); }); return c; });
  CLEANUP.push(async () => office.child.kill());
  const base = `http://127.0.0.1:${office.port}`;
  const auth = (token) => (token ? { authorization: `Bearer ${token}` } : {});
  const bodyOf = async (r) => { const s = await r.text(); try { return JSON.parse(s); } catch { return { raw: s }; } };
  const me = async (token) => { const r = await fetch(`${base}/me`, { headers: auth(token) }); return { status: r.status, body: await bodyOf(r) }; };
  const mint = async (token) => { const r = await fetch(`${base}/keys`, { method: "POST", headers: auth(token) }); return { status: r.status, body: await bodyOf(r) }; };
  const endAct = async (token, body) => {
    const r = await fetch(`${base}/ops/berth-key-end`, { method: "POST", headers: { ...auth(token), "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, body: await bodyOf(r), raw: r };
  };
  const works = async (token, what) => {
    const m = await me(token);
    assert.equal(m.status, 200, `${what} still works: ${JSON.stringify(m.body).slice(0, 300)}\n${said.slice(-1500)}`);
    return m.body;
  };
  const refused = async (token, what) => {
    const m = await me(token);
    assert.equal(m.status, 401, `${what} is refused: ${JSON.stringify(m.body).slice(0, 300)}`);
    assert.equal(m.body.defect, "no key at the door", `${what}: an ended key is no key`);
  };
  const humanKeys = async (who) => Number((await q("SELECT count(*) AS n FROM oauth_tokens WHERE kind = 'household' AND gh_id = $1 AND held_by IS NULL", [who.id])).rows[0].n);
  const controls = async () => {
    await works(RESIDENT, "the account's resident key");
    await works(CLAIM, "the account's claim key");
    await works(SIGN_IN, "the account's GitHub sign-in");
    await works(OTHER_BERTH, "the other household's berth key");
    await works(OTHER_KEY, "the other household's human-hand key");
    const v = await works(VISITOR, "the visitor's berth key");
    assert.equal(v.household ?? null, null, "and it is still a visitor");
  };

  let ownerKey;

  await t.test("K1 · after POST /keys the old co-signed berth key is refused, and the new key answers as the household", async () => {
    const before = await works(BERTH, "the berth key before");
    assert.equal(before.household, OWNER.login);
    const m = await mint(SIGN_IN);
    assert.equal(m.status, 201, JSON.stringify(m.body).slice(0, 300));
    assert.deepEqual(Object.keys(m.body).sort(), ["household", "key", "note", "visitor"], "the answer's fields are POS-910's, unchanged");
    assert.match(m.body.note, /co-signed berth key \(pmb_\) has stopped working too/, "the note says the berth key ended");
    ownerKey = m.body.key;
    await refused(BERTH, "the old berth key, at the next request");
    const after = await works(ownerKey, "the new key");
    assert.equal(after.household, before.household, "the new key acts as the same household");
    // the berth stays on the record: co-signed, its name held
    const row = (await q("SELECT token_hash, cosigned_gh_id FROM oauth_berths WHERE slug = 'heir-a'")).rows[0];
    assert.equal(row.token_hash, null, "its key's hash is forgotten");
    assert.equal(Number(row.cosigned_gh_id), OWNER.id, "its co-sign stays");
  });

  await t.test("K2 · what keeps working: resident, claim and sign-in of the account, the other household, the visitor; the name stays held", async () => {
    await controls();
    const r = await fetch(`${base}/berth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "heir-a" }) });
    assert.equal(r.status, 409, "the ended berth's name is still the household's");
    // a resident's own rotation is the resident's: it ends no berth key (a second resident's key, so the one the controls
    // read, and its claim, are not the rotated one's)
    const plantedBerth = mk("pmb_"), secondResident = mk("pmk_");
    await plantBerth("heir-r", plantedBerth, OWNER);
    await plantToken(secondResident, "household", OWNER, { heldBy: "resident", claimedHandle: "limen" });
    const rot = await mint(secondResident);
    assert.equal(rot.status, 201, JSON.stringify(rot.body).slice(0, 300));
    assert.doesNotMatch(rot.body.note, /berth key/, "and its note says nothing of one");
    await works(plantedBerth, "a berth key, after a resident's own rotation");
    await works(ownerKey, "the human's key, after a resident's own rotation");
    // put the fixture back: end that berth with the human's mint, and keep the newest keys
    const again = await mint(SIGN_IN);
    assert.match(again.body.note, /berth key \(pmb_\) has stopped working too/);
    ownerKey = again.body.key;
    await refused(plantedBerth, "that berth key, after the human's mint");
  });

  await t.test("K3 · a key minted THROUGH the berth: the berth ends with that mint, and the owner's next mint ends the minted key", async () => {
    const exposed = mk("pmb_");
    await plantBerth("heir-c", exposed, OWNER);
    const stolen = await mint(exposed);
    assert.equal(stolen.status, 201, "an upgraded berth key can mint at the key desk (unchanged)");
    const derived = stolen.body.key;
    await works(derived, "the key minted through the berth, until the owner acts");
    await refused(exposed, "the berth key itself, once a key was minted through it");
    await refused(ownerKey, "the owner's earlier human-hand key (the rotation is account-wide in the human's hand, unchanged)");
    const fresh = await mint(SIGN_IN);
    assert.equal(fresh.status, 201);
    await refused(derived, "the key minted through the berth, after the owner's mint");
    ownerKey = fresh.body.key;
    await works(ownerKey, "the owner's new key");
    await controls();
  });

  await t.test("K4 · a mint admitted on a key that has since been ended mints nothing", async () => {
    // the berth's request is admitted (resolved), then the owner mints, then the berth's mint runs
    const exposed = mk("pmb_");
    await plantBerth("heir-d", exposed, OWNER);
    const owners = await rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: SIGN_IN });
    assert.equal(owners.berthKeysEnded, 1);
    await assert.rejects(rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: exposed }),
      (e) => e.code === 401 && e.defect === KEY_ENDED.defect, "the berth's late mint is refused");
    await works(owners.key, "the owner's key, after the berth's late mint");
    // the same with a key minted through the berth: owner mints, then the derived key's late mint
    const exposed2 = mk("pmb_");
    await plantBerth("heir-e", exposed2, OWNER);
    const derived = (await rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: exposed2 })).key;
    const owners2 = await rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: SIGN_IN });
    await assert.rejects(rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: derived }),
      (e) => e.code === 401, "the derived key's late mint is refused");
    await works(owners2.key, "the owner's key, after the derived key's late mint");
    await refused(derived, "the derived key");
    // and over HTTP, a key ended since is refused at the desk, not minted
    const m = await mint(derived);
    assert.equal(m.status, 401);
    // concurrent on the store: whichever order the lock gives, the owner's key ends up the one that works
    for (let i = 0; i < 6; i++) {
      const thief = (await rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: owners2.key })).key; // a derived human-hand key
      const [a, b] = await Promise.allSettled([
        rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: thief }),
        rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: SIGN_IN }),
      ]);
      assert.equal(b.status, "fulfilled", "the owner's mint always lands");
      // the thief's mint either ran first (and the owner's then ended it) or was refused
      if (a.status === "rejected") assert.equal(a.reason.code, 401);
      else await refused(a.value.key, "a key the thief minted first");
      await refused(thief, "the thief's key");
      await works(b.value.key, "the owner's key after the race");
      assert.equal(await humanKeys(OWNER), 1, "one key in the human's hand");
      owners2.key = b.value.key;
    }
    ownerKey = owners2.key;
  });

  await t.test("K5 · a store that fails inside the key desk's act reports no key and leaves the berth key and the old key working", async () => {
    const exposed = mk("pmb_");
    await plantBerth("heir-f", exposed, OWNER);
    faults.after(/^UPDATE oauth_berths SET token_hash = NULL/);
    await assert.rejects(rotateHouseholdKey(paper, OWNER.id, OWNER.login, null, { presented: SIGN_IN }), /store fault/);
    await works(exposed, "the berth key, after the failed act");
    await works(ownerKey, "the old key, after the failed act: never keyless");
    assert.equal(await humanKeys(OWNER), 1, "no new key was written");
    // the office over a stopped store: 503, no key in the answer, and the berth still works after
    await ix.store.pause();
    let m;
    try { m = await mint(SIGN_IN); } finally { await ix.store.resume(); }
    assert.equal(m.status, 503, JSON.stringify(m.body).slice(0, 300));
    assert.equal(m.body.key, undefined, "no key reported");
    await works(exposed, "the berth key, after the outage");
    await works(ownerKey, "the old key, after the outage");
    // end it for the legs below
    ownerKey = (await mint(SIGN_IN)).body.key;
  });

  await t.test("F1 · the founder act is the principal's: every other credential is refused and nothing changes", async () => {
    const exposed = mk("pmb_");
    await plantBerth("heir-g", exposed, OWNER);
    const noKey = await endAct(null, { berth: "heir-g" });
    assert.equal(noKey.status, 401, "no key at all");
    for (const [what, token] of [["the household's GitHub sign-in", SIGN_IN], ["the household's own key", ownerKey],
      ["the household's berth key", exposed], ["the household's resident key", RESIDENT], ["another household's key", OTHER_KEY],
      ["another household's berth key", OTHER_BERTH]]) {
      const r = await endAct(token, { berth: "heir-g" });
      assert.equal(r.status, 403, `${what}: ${JSON.stringify(r.body).slice(0, 200)}`);
      assert.equal(r.body.defect, "ending a berth key is the principal's act");
    }
    await works(exposed, "the berth key, after every refused attempt");
    await works(ownerKey, "the owner's key, after every refused attempt");
  });

  await t.test("F2 · the founder act ends the berth key and a key minted through it; the receipt counts what ended and what stands", async () => {
    // heir-g is live (F1), and a key minted through it before this change sits in the human's hand beside the owner's
    const exposed = (await q("SELECT 1 FROM oauth_berths WHERE slug = 'heir-g' AND token_hash IS NOT NULL")).rowCount;
    assert.equal(exposed, 1);
    const derived = mk("pmk_");
    await plantToken(derived, "household", OWNER);
    await works(derived, "a key minted through the berth, before the act");
    const r = await endAct(FOUNDER_IN, { berth: "heir-g" });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 400));
    assert.deepEqual({ ...r.body, note: undefined }, {
      act: "berth-key-end", berth: "heir-g", cosigner: OWNER.login, outcome: "ended",
      ended: { berth_keys: 1, household_keys: 2 },
      standing: { household_keys: 0, resident_keys: 2, claim_keys: 1, sign_ins: 1 }, // wright's resident key, and limen's from K2
      note: undefined,
    });
    assert.match(r.body.note, /no longer works/);
    await refused(derived, "the key minted through the berth");
    await refused(ownerKey, "the owner's human-hand key (it cannot be told from the minted one)");
    await controls();
    // no credential and no hash on the receipt
    const text = JSON.stringify(r.body);
    for (const secret of [derived, ownerKey, SIGN_IN, RESIDENT, CLAIM])
      assert.ok(!text.includes(secret) && !text.includes(sha(secret)), "the receipt carries no key and no hash");
    assert.doesNotMatch(text, /pm[kbco]_|[A-Za-z0-9_-]{43}/, "nothing key- or hash-shaped");
    // the household's way back: a new key at the desk
    ownerKey = (await mint(SIGN_IN)).body.key;
    await works(ownerKey, "the household's new key");
  });

  await t.test("F3 · a berth already ended by a mint through it: the act still ends the key that mint made", async () => {
    const exposed = mk("pmb_");
    await plantBerth("heir-h", exposed, OWNER);
    const derived = (await mint(exposed)).body.key;
    await refused(exposed, "the berth key, ended by the mint through it");
    await works(derived, "the minted key, before the act");
    const r = await endAct(FOUNDER_IN, { berth: "heir-h" });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 400));
    assert.equal(r.body.outcome, "berth-already-ended");
    assert.deepEqual(r.body.ended, { berth_keys: 0, household_keys: 1 });
    await refused(derived, "the minted key, after the act");
    ownerKey = (await mint(SIGN_IN)).body.key;
  });

  await t.test("F4 · a repeat revives nothing and touches no other household", async () => {
    const first = await endAct(FOUNDER_IN, { berth: "heir-h" });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.ended, { berth_keys: 0, household_keys: 1 }, "the key made since the last ending is ended, and counted");
    await refused(ownerKey, "the key made since");
    const repeat = await endAct(FOUNDER_IN, { berth: "heir-h" });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.outcome, "berth-already-ended");
    assert.deepEqual(repeat.body.ended, { berth_keys: 0, household_keys: 0 });
    assert.deepEqual(repeat.body.standing, { household_keys: 0, resident_keys: 2, claim_keys: 1, sign_ins: 1 });
    for (const slug of ["heir-a", "heir-g", "heir-h"])
      assert.equal((await q("SELECT token_hash FROM oauth_berths WHERE slug = $1", [slug])).rows[0].token_hash, null, `${slug} stays ended`);
    await controls();
    ownerKey = (await mint(SIGN_IN)).body.key;
  });

  await t.test("F5 · the act's refusals: an unknown berth, a visitor's berth, a malformed body", async () => {
    assert.equal((await endAct(FOUNDER_IN, { berth: "nobody-here" })).status, 404);
    const visitor = await endAct(FOUNDER_IN, { berth: "wanderer" });
    assert.equal(visitor.status, 409);
    assert.match(visitor.body.defect, /visitor's berth/);
    assert.equal((await endAct(FOUNDER_IN, {})).status, 422);
    assert.equal((await endAct(FOUNDER_IN, { berth: "heir-b", household: "keeminlee" })).status, 422, "an unknown field is refused by name");
    assert.equal((await endAct(FOUNDER_IN, "{not json")).status, 400);
    await controls();
    await works(ownerKey, "the owner's key");
  });

  await t.test("F6 · a store that fails inside the founder act gives no receipt and ends nothing", async () => {
    const exposed = mk("pmb_");
    await plantBerth("heir-i", exposed, OWNER);
    faults.after(/^DELETE FROM oauth_tokens WHERE kind = 'household'/);
    await assert.rejects(endHouseholdBerthKey(paper, { berth: "heir-i" }), /store fault/);
    await works(exposed, "the berth key: its ending rolled back with the failed act");
    await works(ownerKey, "the owner's key");
    const r = await endHouseholdBerthKey(paper, { berth: "heir-i" });
    assert.deepEqual(r.ended, { berth_keys: 1, household_keys: 1 });
    await refused(exposed, "the berth key, once the act lands");
  });

  await t.test("K6 · only the CO-SIGNING account's mint ends its berth key: another account's 201 leaves it working, and says nothing of it", async () => {
    const exposed = mk("pmb_"), elsewhere = mk("pmo_");
    await plantBerth("heir-j", exposed, OWNER);
    await plantToken(elsewhere, "access", { id: 3003, login: "third-gh" });
    const m = await mint(elsewhere);
    assert.equal(m.status, 201, "another account mints as before");
    assert.doesNotMatch(m.body.note, /berth key/, "its note names no ended berth key");
    await works(exposed, "the co-signed berth key, after another account's mint");
    const own = await mint(SIGN_IN);
    assert.match(own.body.note, /berth key \(pmb_\) has stopped working too/, "the co-signer's mint says it ended one");
    await refused(exposed, "the co-signed berth key, after the co-signer's mint");
  });
});
