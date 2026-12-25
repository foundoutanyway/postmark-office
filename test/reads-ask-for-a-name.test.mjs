// reads-ask-for-a-name.test.mjs: a town read that needs a name asks for it when none is given (postmark#5869).
//
//   node --test test/reads-ask-for-a-name.test.mjs
//
// The town apex leaves a read's required fields to the read itself (validate-args.mjs § validateReadArgs), so each of these has
// to ask. Before, `town { read: "resident" }` answered: no resident "undefined". Nothing here reads a store: the question comes first.

import test from "node:test";
import assert from "node:assert/strict";
import { callTool, TOOLS } from "../src/mcp.mjs";
import { townApex } from "../src/town-apex.mjs";

const schemas = Object.fromEntries(TOOLS.map((t) => [t.name, t.inputSchema?.properties ?? {}]));
const door = (args) => townApex(args, null, { schemas, call: (tool, fields) => callTool(tool, fields, { nested: true }) });
const ASKS = { resident: ["handle", "which resident?"], home: ["handle", "whose home?"], letter: ["id", "which letter?"] };

for (const [read, [field, question]] of Object.entries(ASKS)) {
  test(`town { read: "${read}" } with no ${field} asks ${question} and shows the call`, async () => {
    for (const args of [undefined, {}, { [field]: "" }, { [field]: "  " }]) {
      const r = await door({ read, ...(args ? { args } : {}) });
      assert.equal(r.error, "bounce");
      assert.equal(r.defect, question, `sent ${JSON.stringify(args)}`);
      assert.ok(r.hint.includes(`town { read: "${read}", args: { ${field}: "<${field}>" } }`), r.hint);
      assert.doesNotMatch(JSON.stringify(r), /undefined/);
    }
  });
}
