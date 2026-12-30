// leave-exec-push-reason.test.mjs — A PUSH THAT RAN OUT OF TIME STILL SAYS WHY (POS-2046).
//
//   node --test test/leave-exec-push-reason.test.mjs
//
// LAW (POS-2046, what's left 4): "`leave-exec` loses the push's reason when the time limit fires". A push ended by the wall clock
// leaves an EMPTY stderr, not a missing one, and the reason was read with `??`, which an empty string passes: the answer said
// `pushed: false` and no more. The real door (`withdrawMarkViaOffice`, the git lane) and the real writer (src/leave-exec.mjs) over a
// throwaway world repo with the pinned world clone's own tools/ code, and a remote that takes a push and does not answer it.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./helpers/temp-dir.mjs";
import { execFileSync } from "node:child_process";
import { NO_WORLD, worldClone } from "./fixture-paths.mjs";
import { markRecord } from "../src/mark-record.mjs";

const WORLD = worldClone();
const skip = (!WORLD && NO_WORLD) || false;
const litter = [];
after(() => { for (const d of litter) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* litter */ } } });

const HELD_SEC = 25, WAIT_SEC = 8;
const dir = tempDir("pos2046-leave-"); litter.push(dir);
const repo = join(dir, "world"), origin = join(dir, "origin.git");
mkdirSync(repo);
const put = (p, content) => { const f = join(repo, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content); };
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (msg) => { git("add", "-A", "WORLD", "tools"); git("-c", "user.name=fixture", "-c", "user.email=fixture@test.invalid", "commit", "-qm", msg); };

const HOUSE = "pos2046-fixture", BRANCH = `draft/${HOUSE}`;
const root = { id: "the-town/let-there-be-light", by: "the-town", slug: "let-there-be-light", kind: "sited", at: { x: 0, y: 0 }, extent: { w: 10000, h: 10000 } };
const DRAFT = { id: "cy/an-ordinary-draft", by: "cy", slug: "an-ordinary-draft", kind: "sited", at: { x: 50, y: 10 }, extent: { w: 1, h: 1 } };

if (!skip) {
  // the world's own CODE, at the clone the suite pins — never its records
  mkdirSync(join(repo, "tools"), { recursive: true });
  for (const f of readdirSync(join(WORLD, "tools")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")))
    copyFileSync(join(WORLD, "tools", f), join(repo, "tools", f));
  put("WORLD/marks/let-there-be-light/mark.md", markRecord(root, "Synthetic world frame."));
  put("WORLD/world-state.json", JSON.stringify({ tick: 0, dials: {}, marks: [root] }));
  put("WORLD/skeleton.json", JSON.stringify({ features: [], physics_registry: {} }));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  commit("synthetic canon");
  git("switch", "-qc", BRANCH);
  put("WORLD/marks/cy/an-ordinary-draft/mark.md", markRecord(DRAFT, "An ordinary private draft."));
  commit("the household's sketchbook");
  git("switch", "-q", "main");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  git("remote", "add", "origin", origin);
  git("push", "-q", "-u", "origin", "main", BRANCH);
  // from here every push is taken and not answered inside the bound
  writeFileSync(join(origin, "hooks", "post-receive"), `#!/bin/sh\ncat >/dev/null\nsleep ${HELD_SEC}\n`, { mode: 0o755 });
  Object.assign(process.env, { WORLD_CLONE: repo, WORLD_SINGLE_LOG: "", WORLD_POOL: "0", WORLD2_PG: "", TOWN_CLONE: join(dir, "no-town"), TOWN_LOCK: join(dir, "town.lock"),
    TOWN_PUSH: "1", OFFICE_GIT_NET_WAIT_SEC: String(WAIT_SEC), BOT_NAME: "fixture", BOT_EMAIL: "fixture@test.invalid" });
  delete process.env.WORLD2_PG_URL;
}

test("a withdrawal whose push ran out of time answers `pushed: false` WITH its reason", { skip }, async () => {
  const { withdrawMarkViaOffice } = await import("../src/world.mjs");
  const out = await withdrawMarkViaOffice(repo, { mark: DRAFT.id }, { household: HOUSE, handles: new Set(["cy"]) });
  assert.equal(out.pushed, false, `control: the push did not finish: ${JSON.stringify(out)}`);
  assert.match(String(out.commit), /^[0-9a-f]{40}$/, "control: the withdrawal itself was committed");
  assert.match(String(out.push_error ?? ""), /\S/, `LAW (POS-2046): the push's reason is not lost when the time limit fires: ${JSON.stringify(out)}`);
});

// The leaving of a mark reads its reason in the same words a few hundred lines further on; that act needs the World's whole lint and
// fold to reach its push, so here its line is only READ (a text pin: it sees the operator, not the behaviour).
test("text pin: no push reason in leave-exec is read with `??` over stderr", () => {
  const code = readFileSync(new URL("../src/leave-exec.mjs", import.meta.url), "utf8");
  assert.equal(code.split("String(e.stderr || e.message || e)").length - 1, 2, "both pushes: the withdrawal's and the mark's");
  assert.ok(!/e\.stderr \?\?/.test(code));
});
