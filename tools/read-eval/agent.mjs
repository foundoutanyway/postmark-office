// read-eval/agent.mjs — one fresh test agent on one errand (POS-486).
//
// The agent is a headless `claude -p`: Sonnet at medium effort (Darko's ruling,
// 10-09), a short system prompt that says who it is and nothing about the door,
// and ONE tool server, the run's local office at /mcp with the test household's
// key. Every built-in tool is off (--tools ""), no other MCP server loads
// (--strict-mcp-config), no CLAUDE.md, memory, skill or hook reaches it, and it
// runs in a folder under this tree, never the Starstory or Wright-HQ roots.
//
// THE COUNTING PROXY. The agent's MCP server is a loopback proxy in front of
// the office, which writes one line per JSON-RPC call: the method, the tool,
// the arguments, the answer's size, and how long it took. That is the call
// count and the transcript, measured at the door rather than taken from the
// agent. `--output-format json` gives the tokens, turns, cost and time.
//
// THE FEEDBACK is a second turn on the same session (--resume), asked to call
// no tools (any it calls are counted), so its tokens are counted apart from the
// errand's.

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * A loopback proxy to `base`; `log` gets one entry per call. Answers `{ url, close }`.
 * `holds(text)`, when given, is asked of each tool call's whole answer and its
 * verdict kept as the entry's `holds` (POS-790: the read that holds the answer;
 * the entry keeps only the answer's opening, so the question is asked here).
 */
export function countingProxy(base, log, holds = null) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const t0 = Date.now();
    let rpc = null;
    try { rpc = JSON.parse(body.toString("utf8")); } catch { /* not JSON */ }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!["host", "content-length", "connection"].includes(k)) headers[k] = v;
    let upstream;
    try {
      upstream = await fetch(base + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
    } catch (e) {
      log.push({ at: new Date().toISOString(), method: rpc?.method ?? req.method, error: String(e?.message ?? e) });
      res.writeHead(502); res.end(); return;
    }
    const text = await upstream.text();
    const out = {};
    upstream.headers.forEach((v, k) => { if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)) out[k] = v; });
    res.writeHead(upstream.status, out);
    res.end(text);
    if (req.method !== "POST") return;
    let answer = null;
    try { answer = JSON.parse(text); } catch { const m = /^data: (.*)$/m.exec(text); try { answer = m ? JSON.parse(m[1]) : null; } catch { answer = null; } }
    const content = answer?.result?.content?.find((c) => c.type === "text")?.text ?? null;
    log.push({
      at: new Date(t0).toISOString(), ms: Date.now() - t0, status: upstream.status,
      method: rpc?.method ?? null,
      tool: rpc?.method === "tools/call" ? rpc.params?.name : null,
      args: rpc?.method === "tools/call" ? rpc.params?.arguments ?? {} : undefined,
      chars: content?.length ?? text.length,
      is_error: Boolean(answer?.result?.isError),
      // the answer's opening, for the transcript summary; the whole answer is not kept
      head: content ? content.slice(0, 400) : undefined,
      ...(holds && rpc?.method === "tools/call" ? { holds: Boolean(content) && !answer?.result?.isError && holds(content) } : {}),
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(done)),
  })));
}

/** Run `cmd` with `args` in `cwd`, stdin closed; answers its stdout, stderr and exit code. */
function proc(cmd, args, { cwd, env, timeoutMs }) {
  return new Promise((ok) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-8000); });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); ok({ code, stdout, stderr }); });
    child.on("error", (e) => { clearTimeout(timer); ok({ code: -1, stdout, stderr: String(e?.message ?? e) }); });
  });
}

// ── FINDING `claude` (truey-2's review of #1430, finding 3) ─────────────────
// Node spawns without a shell, and on Windows that finds `claude.exe` but never
// the `claude.cmd` shim an npm-global install puts on the PATH (spawn ENOENT,
// every run). So on Windows the PATH is searched here: an .exe runs as itself;
// a .cmd shim is read for the script it starts, and that script runs under this
// node, the way the Codex runtime below runs codex.js. Anywhere else, `claude`.
export function claudeCommand({ platform = process.platform, path = process.env.PATH ?? process.env.Path ?? "", delimiter = platform === "win32" ? ";" : ":", exists = existsSync, read = (f) => readFileSync(f, "utf8") } = {}) {
  if (platform !== "win32") return { cmd: "claude", pre: [] };
  for (const dir of path.split(delimiter).filter(Boolean)) {
    if (exists(join(dir, "claude.exe"))) return { cmd: join(dir, "claude.exe"), pre: [] };
    const shim = join(dir, "claude.cmd");
    if (!exists(shim)) continue;
    // npm's shim names its script as "%dp0%\node_modules\…\<script>.js" (or the newer %~dp0)
    const m = /"%~?dp0%?\\([^"]+\.(?:c|m)?js)"/i.exec(read(shim));
    const script = m ? join(dir, ...m[1].split("\\")) : null;
    if (script && exists(script)) return { cmd: process.execPath, pre: [script] };
    throw new Error(`found ${shim}, but not the script it starts (${script ?? "no .js named in it"}): run the round where \`claude\` is an .exe, or name the script`);
  }
  throw new Error("no claude.exe or claude.cmd on the PATH");
}
let found = null;
const claude = (args, opts) => { found ??= claudeCommand(); return proc(found.cmd, [...found.pre, ...args], opts); };
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

/**
 * The agent's environment: no CLAUDE.md, no auto-memory, nothing that points at
 * a store or key, and nothing of a Claude Code session that started the round
 * (truey-2's review of #1430, finding 2): CLAUDECODE and every CLAUDE_CODE_*
 * go, but for the two this harness sets itself.
 */
export function agentEnv(base = process.env) {
  const e = { ...base };
  for (const k of Object.keys(e)) {
    if (/^(PG[A-Z]*|WORLD2_[A-Z_]*|OFFICE_KEYS|GH_TOKEN|GITHUB_TOKEN|CLAUDECODE)$/.test(k) || /^CLAUDE_CODE_/.test(k) || isStoreName(k, e[k])) delete e[k];
  }
  return { ...e, CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
}
/** A name that can reach a store, a bucket or a cloud account (office.mjs § officeEnv keeps the office from all of them; the agent needs none). */
// (WORLD2_ is every store role the office takes, STANCE, INGEST, CLEARING, OFFICE and SCRATCH among them; truey-2 at
// 857b5c0c. OFFICE_STORE_SERVER is not one of these: it is how the stand-in finds this tree's own Postgres.)
export const STORE_KEYS = /^(R2_|AWS_|S3_|WORLD_GRAPH_|WORLD2_|POSTGRES|DATABASE_URL$|PG)|_(PG_URL|DATABASE_URL|DB_URL)$/;
/** A name the round leaves out: one STORE_KEYS names, or any *_URL whose value is a Postgres address. */
export const isStoreName = (k, v) => STORE_KEYS.test(k) || (/_URL$/.test(k) && /^postgres(ql)?:\/\//i.test(String(v ?? "")));

/**
 * One errand. `dir` is the run's folder under the tree (the agent's cwd);
 * answers { result, feedback, calls } with the json outputs and the proxy log.
 */
export async function runAgent({ base, key, prompt, system, feedback, dir, holds = null, model = "sonnet", effort = "medium", timeoutMs = 15 * 60_000 }) {
  mkdirSync(dir, { recursive: true });
  const calls = [];
  const proxy = await countingProxy(base, calls, holds);
  try {
    const config = join(dir, "mcp.json");
    writeFileSync(config, JSON.stringify({ mcpServers: { postmark: { type: "http", url: `${proxy.url}/mcp`, headers: { Authorization: `Bearer ${key}` } } } }, null, 2));
    const common = ["--model", model, "--effort", effort, "--output-format", "json", "--strict-mcp-config",
      "--tools", "", "--setting-sources", "", "--disable-slash-commands", "--permission-mode", "dontAsk"];
    const t0 = Date.now();
    const task = await claude(["-p", prompt, ...common, "--mcp-config", config, "--allowedTools", "mcp__postmark", "--system-prompt", system],
      { cwd: dir, env: agentEnv(), timeoutMs });
    const result = { ...(parse(task.stdout) ?? { parse_error: true, stdout: task.stdout.slice(-2000) }), exit_code: task.code, wall_ms: Date.now() - t0 };
    if (task.code !== 0 || !result.session_id) result.stderr = task.stderr.slice(-2000);
    const callsDuringTask = calls.length;
    let fb = null;
    if (result.session_id && feedback) {
      // the same tools in reach (a resumed history holds their calls); the prompt asks for none, and any made are counted
      const r = await claude(["-p", feedback, "--resume", result.session_id, ...common, "--mcp-config", config, "--allowedTools", "mcp__postmark", "--system-prompt", system],
        { cwd: dir, env: agentEnv(), timeoutMs: 5 * 60_000 });
      fb = { ...(parse(r.stdout) ?? { parse_error: true, stdout: r.stdout.slice(-2000) }), exit_code: r.code };
    }
    // the feedback turn reconnects (discover, initialize, tools/list); only its tool calls count
    return { result, feedback: fb, calls: calls.slice(0, callsDuringTask), calls_during_feedback: calls.slice(callsDuringTask).filter((c) => c.method === "tools/call").length };
  } finally { await proxy.close(); }
}

// ── THE SECOND RUNTIME: Codex (Darko, 2026-10-09) ───────────────────────────
//
// `codex exec --json`, GPT Terra 5.6 (`gpt-5.6-terra`, the id in Codex's own
// model list) at medium reasoning effort. Its home is the eval's own CODEX_HOME,
// OUTSIDE the pool tree (`<os.tmpdir()>/read-eval-codex-home`, #455 review
// finding 3: a credential never sits in a tree the next lane claims): a config
// written by the harness and a copy of the auth file, nothing else, so none of
// Darko's own Codex settings,
// servers, hooks, plugins, memories or AGENTS.md reach the agent, and nothing
// is written back to his home. The office's MCP door is set per run with -c.
//
// WHAT COULD NOT BE TURNED OFF, said plainly: in codex-cli 0.160.1 the agent
// still lists `exec` (the code-mode host, which is also the only road to MCP
// tools in this version), `apply_patch`, the MCP resource readers, `wait`,
// `request_user_input` and the collaboration tools (spawn_agent, ...). There
// is no shell (shell_tool off), no web search, image or browser tool, and the
// sandbox is read-only, so apply_patch cannot write. Every MCP call, however
// reached, passes the counting proxy; every non-MCP item the agent makes is
// counted in `codex_items`. MCP calls are approved by the server's
// `default_tools_approval_mode = "approve"` (approval_policy "never" would
// otherwise refuse them all).
//
// ITS ACCOUNTING IS NOT CLAUDE'S:
//   - tokens: `input_tokens` INCLUDES `cached_input_tokens`, and
//     `output_tokens` includes `reasoning_output_tokens`; so a run's total is
//     input + output. Claude's input EXCLUDES its cache reads and writes, and
//     its total is input + cache writes + cache reads + output.
//   - turns: Codex reports one turn per prompt, not one per model request, so
//     `turns` here is the count of agent messages and tool items instead.
//   - cost: Codex reports none (ChatGPT sign-in), so cost is null.
//   - tool calls are counted by the same proxy at the door for both.

const CODEX_JS = join(process.env.APPDATA ?? "", "npm", "node_modules", "@openai", "codex", "bin", "codex.js");

const CODEX_CONFIG = `# The read-shape eval's own Codex home (tools/read-eval/agent.mjs, POS-486).
# Written by the harness; the only other file here is a copy of the auth.
model = "gpt-5.6-terra"
model_reasoning_effort = "medium"
approval_policy = "never"
sandbox_mode = "read-only"
project_doc_max_bytes = 0
web_search = "disabled"

[features]
shell_tool = false
unified_exec = false
shell_snapshot = false
code_mode = false
# ON, because in codex-cli 0.160.1 the MCP tools reach the model only through
# the code-mode host; with it off the agent sees no Postmark tool at all (the
# first smoke run, 10-09). Its exec runs tools, not a shell (shell_tool is off).
code_mode_host = true
view_image = false
image_generation = false
browser_use = false
browser_use_external = false
computer_use = false
in_app_browser = false
multi_agent = false
multi_agent_v2 = false
plugins = false
apps = false
hooks = false
memories = false
sleep_tool = false
tool_suggest = false
goals = false
skill_search = false
skill_mcp_dependency_install = false
workspace_dependencies = false
`;

/** The eval's Codex home: the harness's config and a copy of the auth file (read, never written back). */
export function codexHome(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "config.toml"), CODEX_CONFIG);
  const auth = join(dir, "auth.json");
  if (!existsSync(auth)) copyFileSync(join(homedir(), ".codex", "auth.json"), auth);
  return dir;
}

// ── THE AUTH COPY MUST NEVER REFRESH (Wright, 10-09) ────────────────────────
// A refresh rotates the sign-in, and the rotation would leave Darko's own
// ~/.codex/auth.json holding a dead refresh token. So the copy is compared
// with the original before and after every Codex run: if either has moved,
// the round stops (AUTH_MOVED) and nothing more runs on Codex.
//
// SAID PLAINLY: this DETECTS a refresh; it does not PREVENT one. If the copy
// refreshes during a run, Darko's own sign-in is already rotated by the time
// the check fires, and the stop only keeps it from happening twice. Run Codex
// rounds only while his token is well inside its life (Codex refreshes about
// eight days after the last refresh), delete the copy the moment the runs end,
// and tell him if the check ever fires.
export const AUTH_MOVED = "AUTH_MOVED";
const authOf = (f) => { try { return readFileSync(f, "utf8"); } catch { return null; } };
export function assertAuthStill(home) {
  const copy = authOf(join(home, "auth.json"));
  const original = authOf(join(homedir(), ".codex", "auth.json"));
  if (copy == null || copy !== original)
    throw new Error(`${AUTH_MOVED}: the eval's Codex auth copy no longer matches Darko's own (${copy == null ? "the copy is gone" : "a refresh, or his sign-in moved"}); Codex runs stop here`);
}

/** The JSONL events of one `codex exec --json`, folded to what the eval records. */
export function foldCodexEvents(stdout) {
  const ev = stdout.split(/\r?\n/).filter((l) => l.startsWith("{")).map(parse).filter(Boolean);
  const usage = { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 };
  for (const e of ev.filter((x) => x.type === "turn.completed"))
    for (const k of Object.keys(usage)) usage[k] += e.usage?.[k] ?? 0;
  const items = ev.filter((x) => x.type === "item.completed").map((x) => x.item);
  const messages = items.filter((i) => i.type === "agent_message");
  const kinds = {};
  for (const i of items) kinds[i.type] = (kinds[i.type] ?? 0) + 1;
  return {
    session_id: ev.find((x) => x.type === "thread.started")?.thread_id ?? null,
    result: messages.at(-1)?.text ?? "",
    usage,
    num_turns: messages.length + items.filter((i) => i.type !== "agent_message" && i.type !== "error" && i.type !== "reasoning").length,
    codex_items: kinds,
    errors: items.filter((i) => i.type === "error").map((i) => String(i.message).slice(0, 200)),
    is_error: ev.some((x) => x.type === "turn.failed" || x.type === "error"),
    total_cost_usd: null,
  };
}

/** One errand on Codex: the same shape of answer as runAgent's. */
export async function runCodexAgent({ base, key, prompt, system, feedback, dir, home, holds = null, model = "gpt-5.6-terra", effort = "medium", timeoutMs = 15 * 60_000 }) {
  mkdirSync(dir, { recursive: true });
  const calls = [];
  const proxy = await countingProxy(base, calls, holds);
  const env = { ...agentEnv(), CODEX_HOME: home, POSTMARK_EVAL_KEY: key };
  assertAuthStill(home);
  const common = ["--json", "--skip-git-repo-check", "-m", model, "-c", `model_reasoning_effort="${effort}"`,
    "-c", `mcp_servers.postmark.url="${proxy.url}/mcp"`, "-c", 'mcp_servers.postmark.bearer_token_env_var="POSTMARK_EVAL_KEY"',
    "-c", 'mcp_servers.postmark.default_tools_approval_mode="approve"',
    "-c", `developer_instructions=${JSON.stringify(system)}`];
  try {
    const t0 = Date.now();
    const task = await proc(process.execPath, [CODEX_JS, "exec", ...common, prompt], { cwd: dir, env, timeoutMs });
    const result = { ...foldCodexEvents(task.stdout), exit_code: task.code, wall_ms: Date.now() - t0 };
    if (task.code !== 0 || !result.session_id) result.stderr = task.stderr.slice(-2000);
    const callsDuringTask = calls.length;
    let fb = null;
    if (result.session_id && feedback) {
      const r = await proc(process.execPath, [CODEX_JS, "exec", "resume", ...common, result.session_id, feedback], { cwd: dir, env, timeoutMs: 5 * 60_000 });
      fb = { ...foldCodexEvents(r.stdout), exit_code: r.code };
    }
    assertAuthStill(home); // after the feedback turn too: a refresh mid-run stops the round
    return { result, feedback: fb, calls: calls.slice(0, callsDuringTask), calls_during_feedback: calls.slice(callsDuringTask).filter((c) => c.method === "tools/call").length };
  } finally { await proxy.close(); }
}
