// The Testing site hands its two sign-in paths to the office as nginx matched them, as the live site does (POS-429). This runs a REAL
// nginx with deploy/nginx-postmark-dev.conf itself, in front of a stand-in office that says which address it was asked for. Nothing is
// installed and no port of ours is used. Without nginx on the machine it is skipped by name.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const read = (f) => readFileSync(new URL(`../deploy/${f}`, import.meta.url), "utf8");
const NGINX = ["nginx", "/usr/sbin/nginx"].find((n) => !spawnSync(n, ["-v"]).error); // the second: it is often not on a plain user's path
const undo = []; // filled as things are opened, so that nothing stays open when one of them fails
after(async () => { for (const f of undo.reverse()) await f(); });
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });

test("a sign-in path reaches the office as nginx matched it, however it is written", { skip: NGINX ? false : "no nginx on this machine" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "dev-sign-in-"));
  undo.push(() => rmSync(dir, { recursive: true, force: true }));
  const office = http.createServer((q, r) => r.end(`office:${new URL(q.url, "http://office").pathname}\n`));
  await new Promise((r) => office.listen(0, "127.0.0.1", r));
  undo.push(() => { office.closeAllConnections(); office.close(); });
  const port = await freePort(), plain = await freePort();
  for (const d of ["cache", "tmp"]) mkdirSync(join(dir, d));
  const put = (f, t) => { writeFileSync(join(dir, f), t); return join(dir, f); };
  // the file as it is, but for its ports, its certificate and the office's address
  const site = put("dev.conf", read("nginx-postmark-dev.conf").replace(/^\s*listen \[::\].*$/gm, "").replace(/^\s*ssl_certificate.*$/gm, "")
    .replace("listen 443 ssl http2;", `listen 127.0.0.1:${port};`).replace("listen 80;", `listen 127.0.0.1:${plain};`).replaceAll("127.0.0.1:4381", `127.0.0.1:${office.address().port}`));
  const http_ = put("http.conf", ["geo $cf_edge { default 1; }", /^map \$uri \$shelf_disposition \{[\s\S]*?^\}/m.exec(read("nginx-postmark-town.conf"))[0], read("nginx-front-door.conf")].join("\n"));
  const temp = ["client_body", "proxy", "fastcgi", "uwsgi", "scgi"].map((t) => `${t}_temp_path ${join(dir, "tmp", t)};`).join(" ");
  const conf = put("nginx.conf", `daemon off; pid ${join(dir, "pid")}; error_log ${join(dir, "error.log")};\nevents {}\nhttp { access_log off; ${temp}\ninclude ${http_};\ninclude ${site};\n}\n`);
  const t = spawnSync(NGINX, ["-t", "-c", conf, "-e", join(dir, "error.log")], { encoding: "utf8" });
  assert.equal(t.status, 0, `nginx doesn't take the file: ${t.stderr}`);
  const child = spawn(NGINX, ["-c", conf, "-e", join(dir, "error.log")], { stdio: "ignore" });
  undo.push(() => new Promise((r) => { child.on("close", r); child.kill("SIGTERM"); }));
  for (let i = 0; i < 100; i++) { if (await new Promise((r) => { const s = net.connect(port, "127.0.0.1", () => { s.destroy(); r(true); }); s.on("error", () => r(false)); })) break; await new Promise((r) => setTimeout(r, 50)); }
  /** One request, its address sent letter for letter: what the office was asked for, or null when it never was. */
  const ask = (address, gate = "Cf-Access-Jwt-Assertion: made-up\r\n") => new Promise((done, fail) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(`GET ${address} HTTP/1.1\r\nHost: dev.postmark.town\r\nConnection: close\r\n${gate}\r\n`)); let all = "";
    s.on("data", (b) => { all += b; }); s.on("error", fail);
    s.on("close", () => done({ status: Number(/^HTTP\/1\.1 (\d+)/.exec(all)?.[1]), office: /office:(.*)\n/.exec(all)?.[1] ?? null }));
  });
  for (const a of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-authorization-server", "/.well-known/openid-configuration", "/.well-known/openid-configuration/api/mcp"]) {
    assert.deepEqual(await ask(a), { status: 200, office: a });
    assert.deepEqual(await ask(a, ""), { status: 403, office: null }, `${a}, without having come through the gate`);
  }
  for (const [a, as] of [["/.well-known%2Foauth-x%2Fa/../b", "/.well-known/oauth-x/b"], ["//.well-known/oauth-x%2Fa/../b", "/.well-known/oauth-x/b"], ["/.well-known%2Fopenid-configuration%2Fa/../b", "/.well-known/openid-configuration/b"]]) assert.deepEqual(await ask(a), { status: 200, office: as }, a);
  assert.deepEqual(await ask("/api/release"), { status: 200, office: "/release" }, "and the other doors as before");
});
