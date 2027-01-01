// Three operations reads answer operators only (POS-429). The gate is in deploy/nginx-api.conf, so this runs a REAL nginx with that very
// file, the password gate beside it and the conf.d files it needs, in front of a stand-in office that reads an address as the
// office does. Nothing is installed and no port of ours is used. Without nginx on the machine the live half is skipped by name.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DEPLOY = fileURLToPath(new URL("../deploy/", import.meta.url));
const read = (f) => readFileSync(join(DEPLOY, f), "utf8");
const READS = ["loop-lag", "store-txn", "heard"];

// The office's own two lines, src/server.mjs. If they change, the stand-in below must too, and this says so.
test("the stand-in reads an address as the office does", () => {
  const src = readFileSync(new URL("../src/server.mjs", import.meta.url), "utf8");
  assert.match(src, /const url = new URL\(req\.url, [^)]+\);/);
  assert.ok(src.includes('const path = url.pathname.replace(/\\/+$/, "") || "/";'));
});

const NGINX = ["nginx", "/usr/sbin/nginx"].find((n) => !spawnSync(n, ["-v"]).error); // the second: it is often not on a plain user's path
const skip = NGINX ? false : "no nginx on this machine";
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
let door;
const undo = []; // filled as things are opened, so that nothing stays open when one of them fails
after(async () => { for (const f of undo.reverse()) await f(); });

/** nginx in front of a stand-in office that says which address it was asked for, and with which key. */
async function open() {
  if (door) return door;
  const dir = mkdtempSync(join(tmpdir(), "ops-reads-")), port = await freePort();
  undo.push(() => rmSync(dir, { recursive: true, force: true }));
  const office = http.createServer(async (q, r) => {
    const url = new URL(q.url, "http://office"), path = url.pathname.replace(/\/+$/, "") || "/";
    let text = "";
    for await (const b of q) text += b;
    r.setHeader("content-type", "application/json");
    r.end(JSON.stringify({ office: path, auth: q.headers.authorization ?? null, method: q.method, ...(url.searchParams.has("q") ? { q: url.searchParams.get("q") } : {}), ...(text ? { text } : {}) }));
  });
  await new Promise((r) => office.listen(0, "127.0.0.1", r));
  undo.push(() => { office.closeAllConnections(); office.close(); });
  for (const d of ["cache", "tmp"]) mkdirSync(join(dir, d));
  const put = (f, t) => { writeFileSync(join(dir, f), t); return join(dir, f); };
  put("htpasswd", "operator:{PLAIN}made-up\n");
  put("gate.conf", read("nginx-ops-gate.basic.conf").replaceAll("/etc/nginx/postmark-ops.htpasswd", join(dir, "htpasswd")));
  put("api.conf", read("nginx-api.conf").replaceAll("127.0.0.1:4380", `127.0.0.1:${office.address().port}`).replaceAll("/etc/nginx/snippets/postmark-ops-gate.conf", join(dir, "gate.conf")));
  const limit = read("nginx-rate-limit.conf.snippet").replace(/#[^\n]*/g, ""); // its first half belongs in http{}: the map and the zone
  put("http.conf", [limit.slice(0, limit.indexOf("limit_req_zone")) + /limit_req_zone [^;]+;/.exec(limit)[0], read("nginx-worldcache.conf").replaceAll("/var/cache/nginx/pmworld", join(dir, "cache")), ...["nginx-present-zone.conf", "nginx-present-grid.conf", "nginx-front-door.conf"].map(read)].join("\n"));
  const temp = ["client_body", "proxy", "fastcgi", "uwsgi", "scgi"].map((t) => `${t}_temp_path ${join(dir, "tmp", t)};`).join(" ");
  const conf = put("nginx.conf", `daemon off; pid ${join(dir, "pid")}; error_log ${join(dir, "error.log")};\nevents {}\nhttp { access_log off; ${temp}\ninclude ${join(dir, "http.conf")};\nserver { listen 127.0.0.1:${port}; server_name _; include ${join(dir, "api.conf")}; location / { return 404; } } }\n`);
  const t = spawnSync(NGINX, ["-t", "-c", conf, "-e", join(dir, "error.log")], { encoding: "utf8" });
  assert.equal(t.status, 0, `nginx doesn't take the file: ${t.stderr}`);
  const child = spawn(NGINX, ["-c", conf, "-e", join(dir, "error.log")], { stdio: "ignore" });
  undo.push(() => new Promise((r) => { child.on("close", r); child.kill("SIGTERM"); }));
  for (let i = 0; i < 100; i++) { if (await new Promise((r) => { const s = net.connect(port, "127.0.0.1", () => { s.destroy(); r(true); }); s.on("error", () => r(false)); })) break; await new Promise((r) => setTimeout(r, 50)); }
  /** One request, its address sent letter for letter: no client of ours may tidy it up first. */
  const ask = (address, { method = "GET", auth, text } = {}) => new Promise((done, fail) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(`${method} ${address} HTTP/1.1\r\nHost: postmark.town\r\nConnection: close\r\n${auth ? `Authorization: ${auth}\r\n` : ""}${text ? `Content-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(text)}\r\n` : ""}\r\n${text ?? ""}`)); let t_ = "";
    s.on("data", (b) => { t_ += b; }); s.on("error", fail);
    s.on("close", () => { const body = /\{"office".*?\}/s.exec(t_)?.[0]; done({ status: Number(/^HTTP\/1\.1 (\d+)/.exec(t_)?.[1]), head: t_.split("\r\n\r\n")[0], body: t_, office: body ? JSON.parse(body) : null }); });
  });
  return (door = { ask });
}
const OPERATOR = `Basic ${Buffer.from("operator:made-up").toString("base64")}`;

test("without the password each of the three answers 401, however its address is written", { skip }, async () => {
  const { ask } = await open();
  for (const r of READS) {
    const first = `%${r.charCodeAt(0).toString(16)}${r.slice(1)}`;
    for (const a of [`/api/ops/${r}`, `/api/ops/${r}/`, `/api/ops/${r}///`, `/api//ops//${r}`, `//api/ops/${r}`, `/api/ops/${r}?weeks=1`, `/api/x/../ops/${r}`, `/api/./ops/./${r}`, `/api/x/%2e%2e/ops/${r}`, `/api/ops%2F${r}`, `/api%2Fops%2F${r}`, `/api/ops/${r}%2F`, `/api/ops/${first}`, `/%61pi/%6fps/${first}`, `http://postmark.town/api/ops/${r}`]) {
      const x = await ask(a);
      assert.equal(x.status, 401, a);
      assert.equal(x.office, null, `${a} never reached the office`);
    }
    for (const method of ["HEAD", "POST", "OPTIONS"]) assert.equal((await ask(`/api/ops/${r}`, { method })).status, 401, `${method} ${r}`);
    for (const auth of ["Basic d3Jvbmc6d3Jvbmc=", "Bearer a-key-of-the-office"]) assert.equal((await ask(`/api/ops/${r}`, { auth })).status, 401, auth);
  }
});

test("an address with a backslash in its path isn't a proper one and is refused", { skip }, async () => {
  const { ask } = await open();
  for (const a of ["/api/ops\\heard", "/api/\\ops/heard", "/api/x\\..\\ops\\heard", "/api/x/y\\..\\..\\ops/heard", "/api/ops%5Cheard", "/api/ops/heard\\", "/.well-known/oauth-x\\..\\..\\ops\\heard", "/.well-known/oauth-x/a\\..\\..\\..\\ops/loop-lag", "/.well-known/openid-configuration\\..\\..\\ops\\store-txn"]) {
    const x = await ask(a);
    assert.equal(x.status, 400, a);
    assert.equal(x.office, null, `${a} never reached the office`);
  }
});

test("another case, or a longer or shorter name, is none of the three: nothing of theirs comes back", { skip }, async () => {
  const { ask } = await open();
  for (const a of ["/api/OPS/heard", "/api/ops/HEARD", "/API/ops/heard", "/api/ops/heardx", "/api/ops/hear", "/api/ops/heard;x", "/api/ops/heard%20", "/api/ops/heard%3F", "/api/ops/heard%252F", "/api/ops%252Fheard", "/api/ops/x/%252e%252e/heard", "/ops/heard", "/.well-known/oauth-x/../../ops/heard"]) {
    const x = await ask(a);
    assert.ok(!READS.includes(x.office?.office?.replace("/ops/", "")), `${a} came out at ${x.office?.office}`);
  }
});

test("with the password the three answer as before, no cache may keep them, and the office never sees the password", { skip }, async () => {
  const { ask } = await open();
  for (const r of READS) {
    const x = await ask(`/api/ops/${r}?weeks=1`, { auth: OPERATOR });
    assert.deepEqual([x.status, x.office], [200, { office: `/ops/${r}`, auth: null, method: "GET" }]);
    assert.match(x.head, /cache-control: private, no-store/i);
  }
});

test("a query and a posted text may hold a backslash, raw or encoded: they arrive as they were sent", { skip }, async () => {
  const { ask } = await open();
  for (const [a, q] of [["/api/search?q=a\\b", "a\\b"], ["/api/search?q=a%5Cb", "a\\b"], ["/api/search?q=x\\..\\y", "x\\..\\y"], ["/.well-known/oauth-protected-resource?q=a\\b", "a\\b"]]) assert.deepEqual([(await ask(a)).status, (await ask(a)).office?.q], [200, q], a);
  const text = 'a letter with a \\ and a C:\\path, and \\..\\ too', x = await ask("/api/letters", { method: "POST", auth: "Bearer a-key-of-the-office", text });
  assert.deepEqual([x.status, x.office.office, x.office.text], [200, "/letters", text]);
  assert.equal((await ask("/api/ops/heard?q=a\\b")).status, 401, "and the gate holds with one in the query");
});

test("nothing else changed: the desk's own calls, the other doors and the sign-in paths pass with their own key", { skip }, async () => {
  const { ask } = await open(), auth = "Bearer a-key-of-the-office";
  for (const [method, a] of [["GET", "/api/ops/whoami"], ["POST", "/api/ops/gift"], ["POST", "/api/ops/berth-key-end"], ["GET", "/api/ops/set-down-strands"], ["GET", "/api/ops/active"], ["GET", "/api/ops"], ["GET", "/api/release"], ["GET", "/api/"], ["POST", "/api/mcp"], ["GET", "/api/household"]]) {
    const x = await ask(a, { method, auth });
    assert.deepEqual([x.status, x.office], [200, { office: a.replace(/^\/api/, "").replace(/\/+$/, "") || "/", auth, method }], `${method} ${a}`);
  }
  for (const a of ["/.well-known/oauth-protected-resource", "/.well-known/openid-configuration"]) assert.equal((await ask(a)).office.office, a);
});
