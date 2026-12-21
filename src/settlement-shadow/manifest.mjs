// manifest.mjs — THE CAPTURE: ONE COPY OF PROD'S STORE, TAKEN LATE BEFORE A CROSSING, AND WHAT IT CLAIMS TO BE (POS-1462).
//
// Rivet's plan on POS-1446, § 2: "a new capture, checksum and snapshot/window manifest. A nightly dump is not
// automatically fresh enough." Wright's condition 2: "The capture is timed to the crossing. The verdict covers only acts
// made before the capture, so the capture should be as late before each crossing as the run's measured length allows,
// and the verdict says how many minutes of the window it did not see."
//
// The capture is taken on prod (tools/settlement-shadow.mjs capture, deploy/postmark-settlement-shadow-capture.service) and
// fetched to the Beelink by the box's read-only route; the run verifies it here before anything is restored. What fails
// here fails CLOSED, as an input fault: the verdict is `incomplete`, never a would-settle over a copy that is not the one
// it claims to be (the codes are verdict.mjs § REFUSAL_CODES, kind `input`).
//
//   capture-unreadable   no manifest, not the schema, its id is not its own, or dated in the future
//   capture-checksum     the dump is not the bytes the manifest summed
//   capture-stale        taken longer ago than a run may start after it (MAX_RUN_LAG_MS)
//   capture-after-close  the window it names had closed when it was taken: it is not the OPEN window's copy
//   pin-missing          no town or World commit to rehearse against

import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { canonical, MAX_SKEW_MS, sha256 } from "./verdict.mjs";

export const CAPTURE_SCHEMA = "postmark.settlement-shadow.capture/1";
export const MANIFEST_FILE = "manifest.json";
export const DUMP_FILE = "capture.dump";
/**
 * How long after a capture a run may start and still be the rehearsal of that capture. The capture is timed so the run
 * ends before the crossing; a run starting hours later is rehearsing a copy the crossing has moved past. The pilot
 * measures the run (Wright's condition 1); this bound is the box packet's to tighten.
 */
export const MAX_RUN_LAG_MS = 3 * 60 * 60 * 1000;

const HEX40 = /^[0-9a-f]{40}$/;
const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s) && Number.isFinite(Date.parse(s));

/** A file's sha256 and size, streamed (a dump can be gigabytes). */
export function fileDigest(path) {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    let bytes = 0;
    createReadStream(path).on("data", (c) => { h.update(c); bytes += c.length; }).on("error", reject)
      .on("end", () => resolve({ sha256: h.digest("hex"), bytes }));
  });
}

/** The capture's id: the digest of what it claims (its instant, its bytes, its window, its pins), so a renamed or edited manifest is not the same capture. */
export const captureId = (m) => sha256(canonical({ captured_at: m.captured_at, dump_sha256: m.dump_sha256, window: m.window, pins: m.pins }));

/** The manifest for a dump at `dumpPath`, taken at `capturedAt`, of `window` (the store's sole open window at the capture), at `pins`. */
export async function buildManifest({ capturedAt, dumpPath, window, pins, cost = { cpu_s: null, wall_s: null } }) {
  const { sha256: dumpSha, bytes } = await fileDigest(dumpPath);
  const m = {
    schema: CAPTURE_SCHEMA,
    captured_at: capturedAt,
    dump_sha256: dumpSha,
    dump_bytes: bytes,
    window: { id: window.id, opens_at: window.opens_at, closes_at: window.closes_at },
    pins: { office: pins.office ?? null, town: pins.town ?? null, world: pins.world ?? null },
    cost,
  };
  return { ...m, id: captureId(m) };
}

/**
 * VERIFY A CAPTURE DIRECTORY BEFORE ANYTHING IS RESTORED FROM IT. Answers `{ ok: true, manifest, manifest_sha256, dump }`
 * or `{ ok: false, code }` with an input code from the list above. `now` is the run's start.
 */
export async function verifyCapture(dir, { now = Date.now(), maxLagMs = MAX_RUN_LAG_MS } = {}) {
  const mf = join(dir, MANIFEST_FILE);
  const dump = join(dir, DUMP_FILE);
  let raw, m;
  try { raw = readFileSync(mf); m = JSON.parse(raw.toString("utf8")); } catch { return { ok: false, code: "capture-unreadable" }; }
  const shapeOk = m && m.schema === CAPTURE_SCHEMA && isIso(m.captured_at) && typeof m.dump_sha256 === "string"
    && Number.isSafeInteger(m.dump_bytes) && m.window && Number.isSafeInteger(m.window.id) && isIso(m.window.opens_at)
    && isIso(m.window.closes_at) && m.pins && typeof m.id === "string" && m.cost && typeof m.cost === "object";
  if (!shapeOk) return { ok: false, code: "capture-unreadable" };
  if (captureId(m) !== m.id) return { ok: false, code: "capture-unreadable" };
  const at = Date.parse(m.captured_at);
  if (at > now + MAX_SKEW_MS) return { ok: false, code: "capture-unreadable" };
  if (Date.parse(m.window.closes_at) <= at || Date.parse(m.window.opens_at) > at) return { ok: false, code: "capture-after-close" };
  // from here the manifest is the capture it claims to be, so a refusal can name it (an `incomplete` verdict about it)
  const named = { manifest: m, manifest_sha256: sha256(raw), dump };
  if (!HEX40.test(m.pins.town ?? "") || !HEX40.test(m.pins.world ?? "")) return { ok: false, code: "pin-missing", ...named };
  if (now - at > maxLagMs) return { ok: false, code: "capture-stale", ...named };
  if (!existsSync(dump) || statSync(dump).size !== m.dump_bytes) return { ok: false, code: "capture-checksum", ...named };
  const { sha256: got } = await fileDigest(dump);
  if (got !== m.dump_sha256) return { ok: false, code: "capture-checksum", ...named };
  return { ok: true, ...named };
}
