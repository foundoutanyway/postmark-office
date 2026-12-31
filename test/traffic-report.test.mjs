// traffic-report.test.mjs — POS-1996. The traffic report reads months of nginx logs every hour, and it held 2.8 GB
// doing so. It now forgets a day once no file still to be read can hold it, so two things need holding: the numbers
// are the exact ones, whichever file a line stands in; and the memory doesn't grow with the log.
//
// THE PROGRAM IS RUN WHOLE, on invented logs in the server's own layout. What it should say is counted here the plain
// way: every line of every file, in one Set.
//
//   node --test test/traffic-report.test.mjs

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "..", "tools", "traffic-report.mjs");
const scratch = mkdtempSync(join(tmpdir(), "pos1996-traffic-"));
after(() => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } });

const MONTH = { "11": "Nov", "12": "Dec" };
const at = (day, clock) => `${day.slice(8)}/${MONTH[day.slice(5, 7)]}/${day.slice(0, 4)}:${clock} +0000`;
const line = (day, ip, path, { clock = "01:02:03", host = "postmark.town ", ua = "node", status = 200 } = {}) =>
  `${host}${ip} - - [${at(day, clock)}] "GET ${path} HTTP/1.1" ${status} 5 "-" "${ua}"`;

/** Runs the report over { archive, nginx }: name -> text (a .gz is packed here) or the bytes themselves. */
function report(files, flags = []) {
  const dir = mkdtempSync(join(scratch, "run-"));
  for (const d of ["archive", "nginx", "office", "github"]) {
    mkdirSync(join(dir, d));
    for (const [name, body] of Object.entries(files[d] ?? {})) writeFileSync(join(dir, d, name), name.endsWith(".gz") && typeof body === "string" ? gzipSync(body) : body);
  }
  const r = spawnSync(process.execPath, [...flags, TOOL], { encoding: "utf8", env: { ...process.env, TRAFFIC_ARCHIVE: join(dir, "archive"), NGINX_LOG_DIR: join(dir, "nginx"),
    OFFICE_TELEMETRY: join(dir, "office"), TRAFFIC_GITHUB: join(dir, "github"), TRAFFIC_REPORT_OUT: join(dir, "out") } });
  assert.equal(r.status, 0, `the report ended with ${r.status} ${r.signal ?? ""}: ${r.stderr.slice(-400)}`);
  return { data: JSON.parse(readFileSync(join(dir, "out", "data.json"), "utf8")), lines: Number(/(\d+) lines/.exec(r.stdout)[1]) };
}
/** The same numbers, counted the plain way: every line once, whatever file it stands in. */
function plainly(texts) {
  const unique = [...new Set(texts.flatMap((t) => t.split("\n")).filter(Boolean))], days = {};
  for (const l of unique) {
    const m = /^(?:\S+ )?(\S+) - \S+ \[(\d\d)\/(\w{3})\/(\d{4}):/.exec(l);
    if (!m) continue;
    const day = `${m[4]}-${Object.keys(MONTH).find((k) => MONTH[k] === m[3])}-${m[2]}`;
    (days[day] ??= { total: 0, ips: new Set() }).total++; days[day].ips.add(m[1]);
  }
  return { lines: unique.length, days: Object.fromEntries(Object.entries(days).map(([d, v]) => [d, { total: v.total, uniqueIps: v.ips.size }])) };
}
const daysOf = (data) => Object.fromEntries(Object.entries(data.days).map(([d, v]) => [d, { total: v.total, uniqueIps: v.uniqueIps }]));
const text = (lines) => lines.join("\n") + "\n";

test("a line counts once wherever it stands: a rotation beside its archive, a day split over two files, a day that comes back later", () => {
  const D = ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"], v = (n) => `203.0.113.${100 + n}`;
  // a rotation runs from morning to morning, so neighbours share a day, and the same visitor stands in both halves of it
  const one = text([line(D[0], v(1), "/api/world"), line(D[0], v(1), "/api/world"), line(D[0], v(2), "/api/mail"), line(D[1], v(1), "/api/me"), line(D[1], "2001:db8::17", "/api/me")]);
  const two = text([line(D[1], v(1), "/api/town", { clock: "09:00:00" }), line(D[1], v(3), "/api/town"), "\\x16\\x03 no date at all", line(D[2], v(4), "/bulletin/rig-notice/", { ua: "Mozilla/5.0" })]);
  const three = text([line(D[2], v(4), "/api/doorstep/rig-one", { host: "" }), "\\x16\\x03 no date at all", line(D[3], v(5), "/wp-login.php", { status: 404 })]);
  // the first archive again, but not its whole copy: one line more, for a day that was over long before
  const again = one + line(D[0], v(9), "/api/late") + "\n";
  const live = text([line(D[3], v(5), "/wp-login.php", { status: 404 }), line(D[3], v(6), "/api/world"), line(D[0], v(2), "/api/mail")]);
  const { data, lines } = report({ archive: { "access-2026-11-29.gz": one, "access-2026-11-30.gz": two, "access-2026-12-01.gz": three }, nginx: { "access.log.2.gz": three, "access.log.4.gz": again, "access.log.1": two, "access.log": live } });
  const want = plainly([one, two, three, again, live]);
  assert.deepEqual({ lines, days: daysOf(data) }, want);
  // and the case is what it says it is: said twice as written, once as counted
  assert.equal(want.days[D[0]].total, 3); assert.equal(want.days[D[0]].uniqueIps, 3);
  assert.equal(want.days[D[1]].uniqueIps, 3, "one visitor in both halves of a day is one visitor");
  assert.deepEqual(data.doorstep["rig-one"], { total: 1, last: D[2], byDay: { [D[2]]: 1 } });
  assert.equal(data.apiSeg.world, 2);
});

test("a damaged archive gives what it can, and is nobody's copy", () => {
  const whole = text(Array.from({ length: 30_000 }, (_, i) => line("2026-11-28", `198.51.${100 + (i % 90)}.${i % 250}`, `/api/world/${(i * 7919) % 1e6}`)));
  const packed = gzipSync(whole), next = text([line("2026-11-29", "203.0.113.100", "/api/me")]);
  const half = report({ archive: { "access-2026-11-28.gz": packed.subarray(0, packed.length >> 1), "access-2026-11-29.gz": next, "access-2026-11-30.gz": "" } });
  assert.ok(half.data.days["2026-11-28"].total > 1_000 && half.data.days["2026-11-28"].total < 30_000, `counted ${half.data.days["2026-11-28"].total}`);
  assert.equal(half.data.days["2026-11-29"].total, 1, "and the file after it is still read");
  // the whole one stands among the rotations: nothing of it is lost for the half that was read first
  const both = report({ archive: { "access-2026-11-28.gz": packed.subarray(0, packed.length >> 1), "access-2026-11-29.gz": next }, nginx: { "access.log.2.gz": packed } });
  assert.deepEqual(daysOf(both.data)["2026-11-28"], plainly([whole]).days["2026-11-28"]);
});

test("a damaged archive never ends the report, though its file is closed while a read of it is still on its way", () => {
  // Unpacking fails on the first piece, the file is closed, and only then does the second piece's read come. That read was
  // nobody's to catch, and about one run in ten died of it; here every read after a file's first waits, so all would.
  const hook = join(scratch, "slow-reads.mjs");
  writeFileSync(hook, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const { read } = fs; fs.read = (fd, buffer, offset, length, position, cb) => position > 0 ? setTimeout(() => read(fd, buffer, offset, length, position, cb), 40) : read(fd, buffer, offset, length, position, cb); syncBuiltinESMExports();`);
  const noise = Buffer.alloc(400_000, "not a gzip at all, "), whole = gzipSync(text(Array.from({ length: 40_000 }, (_, i) => line("2026-11-28", `203.0.${100 + (i % 90)}.${i % 250}`, `/api/${Math.imul(i, 2654435761) >>> 0}`))));
  const wrong = Buffer.from(whole); wrong.fill(0x5a, 20_000, 20_400);
  assert.ok(whole.length > 200_000, "more than one read long");
  const files = { archive: { "access-2026-11-28.gz": noise, "access-2026-11-29.gz": wrong, "access-2026-11-30.gz": text([line("2026-11-30", "203.0.113.100", "/api/me")]) } };
  const slow = report(files, ["--import", pathToFileURL(hook).href]);
  assert.equal(slow.data.days["2026-11-30"].total, 1, "the sound file after them is read");
  assert.deepEqual(daysOf(slow.data), daysOf(report(files).data), "and the damaged ones give what they gave");
});

test("lines written to the live log while the report runs are counted, though the log was empty when it looked", () => {
  // just after a rotation: today's first lines are archived already, and the live log is empty until the first file has been read
  const now = new Date().toISOString(), today = now.slice(0, 10), stamp = `${today.slice(8)}/${new Date().toLocaleString("en-US", { month: "short", timeZone: "UTC" })}/${today.slice(0, 4)}:00:00:01 +0000`;
  const l = (ip, path) => `postmark.town ${ip} - - [${stamp}] "GET ${path} HTTP/1.1" 200 5 "-" "node"\n`;
  const hook = join(scratch, "a-visitor-comes.mjs");
  writeFileSync(hook, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module"; import { join } from "node:path";
// the report opens every log, looks at each, then reads each and closes it: the first close after the live log was opened is the first file read
const { openSync, closeSync } = fs, live = join(process.env.NGINX_LOG_DIR, "access.log"); let opened = false;
fs.openSync = (path, ...a) => { if (path === live) opened = true; return openSync(path, ...a); };
fs.closeSync = (fd) => { closeSync(fd); if (opened) { opened = false; fs.writeSync(fs.openSync(live + "", "a"), process.env.LATE); opened = false; } }; syncBuiltinESMExports();`);
  process.env.LATE = l("203.0.113.102", "/api/mail") + l("203.0.113.101", "/api/world");
  const { data, lines } = report({ archive: { [`access-${today}.gz`]: l("203.0.113.101", "/api/world") }, nginx: { "access.log": "" } }, ["--import", pathToFileURL(hook).href]);
  delete process.env.LATE;
  assert.equal(lines, 2, "the line that stands in both is counted once");
  assert.deepEqual(daysOf(data), { [today]: { total: 2, uniqueIps: 2 } });
});

test("the memory does not grow with one busy day either: its addresses are kept, and not the lines they came in", () => {
  // 100 MB of one day, every line from another address
  const busy = Array.from({ length: 10 }, (_, k) => text(Array.from({ length: 16_000 }, (_, i) => line("2026-11-28", `${100 + k}.100.${100 + (i >> 8)}.${i & 255}`, "/api/world", { ua: "node ".repeat(120) }))));
  const { data } = report({ archive: Object.fromEntries(busy.map((t, k) => [`access-2026-11-28-${k}.gz`, t])) }, ["--max-old-space-size=60"]);
  assert.deepEqual(daysOf(data), { "2026-11-28": { total: 160_000, uniqueIps: 160_000 } });
});

test("the memory does not grow with the log: 24 days of new visitors, each day in both folders, in a heap of 40 MB", () => {
  // 25,000 lines a day, every one from another address: 95 MB of log, which the report until POS-1996 could not hold in 200
  const archive = {}, nginx = {}, day = (d) => `2026-11-${String(d + 1).padStart(2, "0")}`;
  for (let d = 0; d < 24; d++) archive[`access-${day(d)}.gz`] = text(Array.from({ length: 25_000 }, (_, i) => line(day(d), `${100 + d}.${100 + (i >> 16)}.${100 + ((i >> 8) & 127)}.${i & 255}`, `/api/world/${i % 50}`, { ua: "node ".repeat(16) })));
  // a rotation is packed again, so it is another file with the same text
  for (let d = 0; d < 24; d++) nginx[`access.log.${30 - d}.gz`] = gzipSync(archive[`access-${day(d)}.gz`], { level: 1 });
  const { data, lines } = report({ archive, nginx }, ["--max-old-space-size=40"]);
  assert.equal(Object.keys(data.days).length, 24);
  assert.equal(lines, 24 * 25_000);
  assert.ok(Object.values(data.days).every((v) => v.total === 25_000 && v.uniqueIps === 25_000), JSON.stringify(data.days).slice(0, 300));
});
