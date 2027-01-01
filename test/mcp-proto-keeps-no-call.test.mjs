// mcp-proto-keeps-no-call.test.mjs — what a person sends through ops/mcp-prototype/mcp-proto.js is never written to the browser's storage.
//
//   node --test test/mcp-proto-keeps-no-call.test.mjs
//
// The site's move-in page runs a copy of this script, so what a call carries is what a person typed there. Flips: write the
// calls to localStorage again (or to sessionStorage); drop the removal of what an older version left.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const PROTO = readFileSync(new URL("../ops/mcp-prototype/mcp-proto.js", import.meta.url), "utf8");
const OLD = "pm.mcpproto.history";

/** As much of a page as init() builds into, and two storages that remember every write. */
function page(kept = {}) {
  const node = (tag) => ({
    tagName: String(tag).toUpperCase(), children: [], style: {}, value: "", textContent: "", className: "", attrs: {},
    appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; },
    insertBefore(c) { this.children.push(c); return c; }, replaceChild(a, b) { this.children[this.children.indexOf(b)] = a; return b; },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "value") this.value = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, removeAttribute(k) { delete this.attrs[k]; },
    on: {}, addEventListener(name, f) { (this.on[name] ??= []).push(f); }, focus() {}, scrollIntoView() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, get firstChild() { return this.children[0] ?? null; },
  });
  const writes = [], storage = (had) => { const m = new Map(Object.entries(had)); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { writes.push(`${k} = ${v}`); m.set(k, String(v)); }, removeItem: (k) => void m.delete(k) }; };
  const localStorage = storage(kept), sessionStorage = storage({}), root = node("div"), sent = [], seen = [];
  const window = { MCP_PROTO_MANUAL: true, __MCP_FETCH__: async (url, o) => {
    sent.push(o.body); seen.push(o.headers); const id = JSON.parse(o.body).id, body = JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "{}" }] } });
    return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => body, json: async () => JSON.parse(body) };
  } };
  const location = { origin: "https://example.invalid", href: "https://example.invalid/", pathname: "/", search: "", protocol: "https:", host: "example.invalid" };
  vm.runInContext(PROTO, vm.createContext({ window, document: { createElement: node, createTextNode: (t) => ({ textContent: t, children: [] }), getElementById: () => root, readyState: "complete", addEventListener() {} }, localStorage, sessionStorage, location, history: { replaceState() {} }, URL, URLSearchParams, performance, setTimeout, clearTimeout, console }));
  return { P: window.MCPProto, localStorage, sessionStorage, writes, sent, seen };
}

test("what a call carries never reaches the browser's storage, and is still on the page's own list", async () => {
  const { P, writes, sent } = page();
  assert.ok(P.init("root"));
  const entry = await P.callTool("household", { do: "declare", args: { card: "WORDS-A-PERSON-TYPED" } });
  assert.equal(entry.ok, true);
  assert.ok(sent.some((b) => b.includes("WORDS-A-PERSON-TYPED")), "the call was really sent");
  assert.deepEqual(writes.filter((w) => w.includes("WORDS-A-PERSON-TYPED") || w.startsWith(OLD)), []);
  assert.equal(P._internals.state.history[0].args.args.card, "WORDS-A-PERSON-TYPED", "the open page can still show and repeat it");
});

test("a credential that the page around it put into the box is used and never written down; one typed here still is", async () => {
  const { P, writes, sent, seen } = page();
  P.init("root");
  P._internals.ui.key.value = "INVENTED-SIGN-IN";
  await P.connect();
  await P.callTool("household", {});
  assert.ok(sent.length >= 2 && seen.every((h) => JSON.stringify(h).includes("INVENTED-SIGN-IN")), "every request carried it");
  assert.deepEqual(writes.filter((w) => w.includes("INVENTED-SIGN-IN")), []);
  const box = P._internals.ui.key;
  box.value = "TYPED-HERE"; box.on.input.forEach((f) => f());
  assert.deepEqual(writes.filter((w) => w.includes("TYPED-HERE")), ["pm.mcpproto.key = TYPED-HERE"], "the ops page remembers what its keeper typed");
});

test("what an older version left is removed when the page starts, and not read back", () => {
  const { P, localStorage } = page({ [OLD]: JSON.stringify([{ ts: 1, tool: "household", args: { card: "LEFT-FROM-BEFORE" }, ok: true, ms: 1, status: 200 }]), "pm.other": "stays" });
  P.init("root");
  assert.equal(localStorage.getItem(OLD), null);
  assert.equal(localStorage.getItem("pm.other"), "stays");
  assert.equal(P._internals.state.history.length, 0);
});
