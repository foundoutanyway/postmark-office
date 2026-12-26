// connector-garbled-names.test.mjs: a call whose `do` or `read` is not text gets an answer at every connector tool.
//
//   node --import ./test/helpers/sparse-guard.mjs --test test/connector-garbled-names.test.mjs
//
// THE DEFECT. Before a door judges a call, the connector asks two things about it: which tool its act is charged as,
// and whether a read worker may take it. Both read the name with `String(...)`, which throws for a value that cannot be
// turned into text ({"toString":1}), and nothing there answers the caller, so the call hung. POS-1093 gave the world
// door its own refusal for such a name; this is the step in front of it, for all of the connector's tools.
//
// A running office, because the two questions are asked only where the rate check and the read workers are.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers/temp-dir.mjs";
import { fixtureTown } from "./fixture.mjs";
import { indexStore } from "./helpers/office-under-test.mjs";
import { bootOnFreePort } from "./spawn-office.mjs";
import { seedStaticKeys } from "./helpers/static-keys.mjs";
import { openOauthDb } from "../src/oauth.mjs";
import { dispatchToolFor } from "../src/world-apex.mjs";
import { householdDispatchToolFor } from "../src/household-apex.mjs";
import { townDispatchToolFor } from "../src/town-apex.mjs";
import { mcpWorkerTakes } from "../src/read-workers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NOT_TEXT = [{ toString: 1 }, { valueOf: 1, toString: 1 }, [{ toString: 1 }], {}, [], 7, true];

test("an act's name is text: anything else names no act, and asking never throws", () => {
  for (const [lookup, act, tool] of [[dispatchToolFor, "say", "world_say"], [householdDispatchToolFor, "send", "send_letter"], [townDispatchToolFor, "post", "town_post"]]) {
    assert.equal(lookup(act), tool);
    assert.equal(lookup(` ${act} `), tool, "padding is trimmed, as before");
    for (const v of [...NOT_TEXT, [act], null, undefined, ""]) assert.equal(lookup(v), null, JSON.stringify(v));
  }
});

test("a read that is no text is no worker's: the door on the main thread answers it", () => {
  const call = (name, args) => [{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }];
  for (const name of ["household", "world", "doorstep"]) {
    assert.equal(mcpWorkerTakes(call(name, {})), true, `${name}: the bare read is a worker's, as before`);
    for (const v of NOT_TEXT) assert.equal(mcpWorkerTakes(call(name, { read: v })), false, `${name} read: ${JSON.stringify(v)}`);
  }
});

const store = await indexStore(fixtureTown());
let child = null;
after(async () => {
  if (child?.exitCode === null) { const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; }
  await store.stop();
});

test("on a running office, every connector tool answers a garbled `do` and a garbled `read`, and says which it was", async () => {
  const work = tempDir("garbled-names-");
  const oauth = join(work, "oauth.db");
  openOauthDb(oauth).close();
  let port;
  ({ child, port } = await bootOnFreePort((p) => spawn(process.execPath, [join(ROOT, "src", "server.mjs"), "--port", String(p), "--oauth-db", seedStaticKeys(oauth, "garbledkey=keemin:wright")], {
    env: { ...process.env, OFFICE_BOUNCER_WORLD_WRITES_PER_HOUR: "1", WORLD_GRAPH_NONE: "1", WORLD_APEX: "1", ...store.env, TOWN_CLONE: join(work, "no-town"), WORLD_CLONE: join(work, "no-world"), VOICES_LOG: join(work, "voices.jsonl"), TOWN_PUSH: "" },
    stdio: ["ignore", "pipe", "pipe"],
  })));
  // bounded, so a call nobody answers fails here and cannot hang the run
  const ask = async (name, args) => {
    const r = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { authorization: "Bearer garbledkey", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
    const { result } = await r.json();
    return { isError: result.isError, text: result.content[0].text };
  };
  const doors = { do: ["household", "town", "world"], read: ["household", "town", "world", "doorstep"] };
  for (const [field, names] of Object.entries(doors)) for (const name of names) for (const v of [{ toString: 1 }, [{ toString: 1 }]]) {
    const r = await ask(name, { [field]: v });
    assert.equal(r.isError, true, `${name} ${field}: ${r.text.slice(0, 200)}`);
    assert.match(r.text, new RegExp(`${field}\\W+(should be a string|is a name)`), `${name} ${field}: ${r.text.slice(0, 200)}`);
  }
  assert.equal((await ask("whoami", {})).isError, false, "and the office answers the next caller as ever");

  // POST /household runs no validator before the door, and charges a world write only for an act it reads as text. So the
  // door has to refuse a name that is not text: a list holding one act's name must not run that act uncounted. The cap here is one an hour.
  const rest = async (body) => {
    const r = await fetch(`http://127.0.0.1:${port}/household`, { method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { authorization: "Bearer garbledkey", "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  const stance = (act) => rest({ do: act, args: { on: "limen/a-mark", stance: "neutral" } });
  const first = await stance("declare-stance-on");
  assert.notEqual(first.status, 429, `the first is inside the cap and reaches the act: ${first.text.slice(0, 200)}`);
  assert.equal((await stance("declare-stance-on")).status, 429, "the second is past it: the cap is spent");
  for (const v of [["declare-stance-on"], ...NOT_TEXT]) for (const field of ["do", "read"]) {
    const r = await rest({ [field]: v, args: { on: "limen/a-mark", stance: "neutral" } });
    assert.equal(r.status, 422, `${field} ${JSON.stringify(v)}: ${r.text.slice(0, 200)}`);
    assert.match(r.text, new RegExp(`${field}: is a name`), `refused by its type, and never by the act: ${r.text.slice(0, 200)}`);
    assert.match(r.text, /household \{/, "and the hint names this door");
  }
  assert.equal((await rest({})).status, 200, "the bare read answers as before");
  assert.equal((await rest({ do: null, read: null })).status, 200, "and so do names left out");
});
