// standstill.test.mjs — POS-2195: a read worker that stood still shows in the loop-lag record, with what it was on and how it
// stood still; the main thread's own numbers don't know of it.
//
//   node --test test/standstill.test.mjs
//
// The last test stands three real workers still for real, side by side, so this file takes some eleven seconds.
//
// THE FLIPS: name the reads that are open when the beat comes, instead of those open during the standstill, and the one that
// blocked is missing while the queued ones are blamed; take `still.end` away from a read that throws or from a call, and the last test's
// standstill names one that was over long before; put a worker's minute into the main thread's `minutes` and its bytes change;
// answer a path's own words in `pathName` and the handles show.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createLoopLag, loopLag } from "../src/loop-lag.mjs";
import { callOnWorker, startReadPool, workerTakes } from "../src/read-workers.mjs";
import { createStandstill, createWorkerRecord, namedStall, pathName, readName } from "../src/standstill.mjs";

const SRC = new URL("../src/", import.meta.url);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ── the times ────────────────────────────────────────────────────────────────

function hand() {
  const c = { t: 0, cpu: 0, queued: 0 };
  return { c, still: createStandstill({ clock: () => c.t, thread: () => ({ cpu: c.cpu, queued: c.queued }) }) };
}

test("it names what was open while it stood still: the one that had ended by the beat too, and none that only queued", () => {
  const { c, still } = hand();
  still.begin(1, { url: "/before" }); c.t = 90; still.end(1);           // over before it all
  still.begin(2, { url: "/beside" });                                  // waiting for the store meanwhile
  c.t = 100; still.begin(3, { url: "/the-one" });
  c.t = 20_100; still.end(3);                                          // it blocked for 20 s, and ended before the beat could run
  for (const id of [4, 5]) { still.begin(id, { url: "/queued" }); c.t += 5; }
  still.end(4);
  c.cpu = 19_000; c.queued = 400;
  const s = still.beat();
  assert.deepEqual(s.reads.map((r) => [r.what.url, r.ended]), [["/beside", false], ["/the-one", true]]);
  assert.deepEqual([s.ms, s.computing_ms, s.queued_ms, s.waiting_ms], [20_110, 19_000, 400, 710]);
  assert.equal(s.reads[1].open_ms, 20_000);
  c.t += 250;
  assert.equal(still.beat(), null, "told once");
});

test("five seconds is the line, and an ordinary beat says nothing", () => {
  const { c, still } = hand();
  c.t = 250; assert.equal(still.beat(), null);
  c.t += 5000; assert.equal(still.beat(), null, "five seconds exactly");
  c.t += 5001; const s = still.beat();
  assert.equal(s.ms, 5001);
  assert.deepEqual(s.reads, [], "nothing in hand: the worker stood still over something of its own");
});

test("where the kernel keeps no such clock, the kinds are null and the rest is said", () => {
  let t = 0;
  const still = createStandstill({ clock: () => t, thread: () => null });
  still.begin(1, { url: "/world/state" }); t = 9000;
  const s = still.beat();
  assert.deepEqual([s.ms, s.computing_ms, s.queued_ms, s.waiting_ms, s.reads.length], [9000, null, null, null, 1]);
});

// ── the names ────────────────────────────────────────────────────────────────

test("a read is named by the office's own words: no handle, no slug, no query, no key", async () => {
  const names = {
    "/world/state?settlement=S12": "/world/state",
    "/doorstep/jane-of-elm-st": "/doorstep/{…}",
    "/residents/jane-of-elm-st": "/residents/{…}",
    "/residents/town": "/residents/{…}",                    // a handle that is also one of our words
    "/residents/jane-of-elm-st/sheet": "/residents/{…}/sheet",
    "/households/elm-house/settings": "/households/{…}/settings",
    "/letters/jane-2027-01-01-to-tom-private-words": "/letters/{…}",
    "/letters/jane/human": "/letters/{…}",
    "/calendar/jane/her-party": "/calendar/{…}",
    "/jane-of-elm-st/x": "/{…}",
    "/world/apex?read=find&args=%7B%22q%22%3A%22jane-of-elm-st%22%7D&key=secret": "/world/apex find",
    "/world/apex?read=jane-of-elm-st": "/world/apex other",
    "/town/apex?read=calendar": "/town/apex calendar",
    "/world/apex": "/world/apex",
  };
  for (const [url, name] of Object.entries(names)) assert.equal(await readName({ url }), name, url);
  const mcp = (params) => readName({ url: "/mcp", mcp: true, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }) });
  assert.equal(await mcp({ name: "household", arguments: { read: "stamps", handle: "jane-of-elm-st" } }), "/mcp household stamps");
  assert.equal(await mcp({ name: "world", arguments: { read: "jane-of-elm-st" } }), "/mcp world other");
  assert.equal(await mcp({ name: "jane-of-elm-st", arguments: {} }), "/mcp other");
  assert.equal(await readName({ url: "/mcp", mcp: true, body: "{ not json" }), "/mcp");
  assert.equal(await readName({ call: "act-look" }), "call act-look");
  assert.equal(await readName({ news: "position" }), "news of position");
});

test("every fixed path that server.mjs hands to a worker is named whole", () => {
  const server = readFileSync(new URL("server.mjs", SRC), "utf8");
  const paths = [...new Set([...server.matchAll(/path === "(\/[^"]*)"/g)].map((m) => m[1]))].filter((p) => workerTakes("GET", p));
  assert.ok(paths.length > 40, `only ${paths.length} found: the pattern no longer fits server.mjs`);
  assert.deepEqual(paths.filter((p) => pathName(p) !== p), [], "add these to standstill.mjs § EXACT_PATHS");
});

test("what leaves the worker carries names only, at most twelve, and no raw address", async () => {
  const reads = Array.from({ length: 15 }, (_, i) => ({ id: i, what: { url: `/doorstep/jane-of-elm-st-${i}?key=secret`, body: "secret" }, open_ms: 6000, ended: false }));
  const s = await namedStall({ at: "2027-01-01T10:49:57.000Z", ms: 30_000, computing_ms: 1, queued_ms: 0, waiting_ms: 29_999, reads });
  assert.equal(s.reads.length, 12);
  assert.equal(s.more_reads, 3);
  assert.doesNotMatch(JSON.stringify(s), /jane|secret/);
  const news = await namedStall({ reads: [{ id: Symbol("law"), what: { news: "law" }, open_ms: 6000, ended: true }] });
  assert.deepEqual(structuredClone(news).reads, [{ id: null, read: "news of law", open_ms: 6000, ended: true }]);
});

// ── the record ───────────────────────────────────────────────────────────────

const T0 = Date.parse("2027-01-01T10:00:00Z");
const row = (at, max_ms) => ({ at: new Date(at).toISOString(), samples: 100, p50_ms: 20, p99_ms: 30, max_ms, blocked_ms: max_ms, over: max_ms >= 5000 });
const flat = (max) => ({ count: 100, max: max * 1e6, mean: 20e6, percentile: () => 20e6, reset() {}, enable() {} });

test("THE MAIN THREAD'S PART DOESN'T CHANGE BY A BYTE, whatever the workers say; without workers there is no part of theirs", () => {
  const dir = mkdtempSync(join(tmpdir(), "standstill-"));
  try {
    let t = T0;
    const now = () => t, files = ["alone.json", "beside.json"].map((f) => join(dir, f));
    const workers = createWorkerRecord({ now });
    const alone = createLoopLag({ file: files[0], now, histogram: flat(180) }), beside = createLoopLag({ file: files[1], now, histogram: flat(180), workers });
    for (let i = 0; i < 3; i++) {
      t += 60_000;
      for (const w of [0, 1, 2]) workers.minute(w, row(t, 48_000));
      workers.stall(1, { at: new Date(t).toISOString(), ms: 48_000, reads: [] });
      alone.tick(); beside.tick();
    }
    const [a, b] = files.map((f) => readFileSync(f, "utf8"));
    assert.ok(!a.includes("read_workers"));
    assert.ok(b.length > a.length);
    assert.equal(b.slice(0, a.length - 3), a.slice(0, -3), "the file, up to its closing brace");
    const { read_workers, ...rest } = beside.read();
    assert.equal(JSON.stringify(rest), JSON.stringify(alone.read()));
    assert.equal(rest.calm_at, new Date(t).toISOString(), "a worker's stuck minute moved the heartbeat");
    assert.deepEqual(read_workers.workers.map((w) => [w.worker, w.minutes.length, w.worst_24h.max_ms]), [[0, 3, 48_000], [1, 3, 48_000], [2, 3, 48_000]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("sixty minutes, twenty standstills, a day; and they outlive a restart", () => {
  let t = T0;
  const now = () => t, a = createWorkerRecord({ now });
  assert.equal(a.read(), null);
  for (let i = 0; i < 70; i++) { t += 60_000; a.minute(2, row(t, i === 5 ? 31_000 : 100)); if (i < 25) a.stall(2, { at: new Date(t).toISOString(), ms: 6000 + i, reads: [{ id: i, read: "/world/state", open_ms: 6000, ended: true }] }, (id) => id === 24); }
  const was = a.read();
  assert.deepEqual([was.workers[0].minutes.length, was.stalls.length, was.stalls[0].ms, was.workers[0].worst_24h.max_ms], [60, 20, 6005, 31_000]);
  assert.deepEqual(was.stalls.at(-1).reads, [{ read: "/world/state", open_ms: 6000, ended: true, asker_gone: true }]);
  assert.equal(was.stalls.at(-2).reads[0].asker_gone, false);
  const b = createWorkerRecord({ now, previous: JSON.parse(JSON.stringify(was)) });
  assert.deepEqual(b.read().stalls, was.stalls);
  assert.deepEqual([b.read().workers[0].minutes, b.read().workers[0].worst_24h], [[], was.workers[0].worst_24h]);
  t += 24 * 60 * 60_000;
  assert.equal(createWorkerRecord({ now, previous: was }).read(), null, "a day old: gone");
  assert.equal(createWorkerRecord({ now, previous: { stalls: "x", workers: 3 } }).read(), null, "a part that isn't one of ours starts empty");
});

// ── for real ─────────────────────────────────────────────────────────────────

const dir = mkdtempSync(join(tmpdir(), "standstill-pool-"));
let pool = null;
after(async () => { await pool?.close(); rmSync(dir, { recursive: true, force: true }); });

test("A WORKER THAT STANDS STILL FOR TEN SECONDS is in the record with its read and its kind: computing, a lock, git", { timeout: 90_000 }, async () => {
  writeFileSync(join(dir, "worker.mjs"), `
    import { onCall, serveReadsInWorker } from ${JSON.stringify(new URL("read-workers.mjs", SRC).href)};
    import { execFileSync } from "node:child_process";
    const ways = {
      "/world/state": () => { const end = performance.now() + 10_000; while (performance.now() < end); },
      "/world/walkers": () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 6000),
      "/doorstep/jane-of-elm-st": () => execFileSync(process.execPath, ["-e", "setTimeout(() => {}, 6000)"]),
    };
    onCall("a-look", () => "seen"); onCall("a-trip", () => { throw new Error("planted"); });
    serveReadsInWorker((req, res) => { if (req.url === "/world/dials") throw new Error("planted"); ways[req.url.split("?")[0]]?.(); res.writeHead(200); res.end("ok"); });`);
  pool = startReadPool({ size: 3, entry: pathToFileURL(join(dir, "worker.mjs")) });
  for (const end = Date.now() + 30_000; pool.disclose().ready < 3; await sleep(50)) assert.ok(Date.now() < end, "the workers never came up");
  const answers = [];
  const ask = (url, asker = {}) => new Promise((ok) => {
    const res = { writeHead(code) { this.code = code; }, end() { answers.push(url); ok(this.code); }, ...asker };
    assert.ok(pool.forward({ method: "GET", url, headers: {}, socket: {} }, res));
    if (asker.destroyed) ok();
  });
  const before = JSON.stringify({ ...loopLag.read(), read_workers: null });
  // HOW A THING IN HAND ENDS: a read that throws, a call that answers and one that throws, three of each, so every worker has had them
  // before it stands still. One that isn't told as ended would be named below, for a standstill it had no part in.
  const three = (ask) => Promise.all([ask(), ask(), ask()]);
  assert.deepEqual(await three(() => ask("/world/dials")), [500, 500, 500]);
  assert.deepEqual(await three(() => callOnWorker("a-look", {})), ["seen", "seen", "seen"]);
  assert.deepEqual(await three(() => callOnWorker("a-trip", {})), [null, null, null]);
  assert.deepEqual(pool.called(), [2, 2, 2], "not every worker had its two calls, so this proves less than it says");
  await Promise.all([ask("/world/state?key=secret"), ask("/world/walkers"), ask("/doorstep/jane-of-elm-st", { destroyed: true })]);
  const stalls = () => loopLag.read().read_workers?.stalls ?? [];
  for (const end = Date.now() + 15_000; stalls().length < 3; await sleep(50)) assert.ok(Date.now() < end, `only ${stalls().length} of 3 were told`);

  const by = Object.fromEntries(stalls().map((s) => [s.reads[0]?.read, s]));
  const [computing, lock, git] = ["/world/state", "/world/walkers", "/doorstep/{…}"].map((n) => by[n] ?? assert.fail(`${n} isn't named: ${JSON.stringify(stalls())}`));
  for (const [s, ms] of [[computing, 10_000], [lock, 6000], [git, 6000]]) {
    assert.equal(s.reads.length, 1);
    assert.equal(s.reads[0].ended, true);
    assert.ok(s.ms >= ms && s.ms < ms + 3000, `${s.ms} ms for a standstill of ${ms}`);
  }
  assert.equal(new Set(stalls().map((s) => s.worker)).size, 3);
  assert.deepEqual([computing, lock, git].map((s) => s.reads[0].asker_gone), [false, false, true]);
  if (process.platform === "linux") {
    assert.ok(computing.computing_ms + computing.queued_ms > 8000, JSON.stringify(computing));
    for (const s of [lock, git]) assert.ok(s.waiting_ms > 5000 && s.computing_ms < 1000, JSON.stringify(s));
  }
  assert.doesNotMatch(JSON.stringify(loopLag.read()), /jane|secret/);
  assert.equal(JSON.stringify({ ...loopLag.read(), read_workers: null }), before, "the main thread's part moved");
});
