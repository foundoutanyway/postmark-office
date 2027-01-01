// POS-2183: another machine of ours is looked at from town-rig, which lands its verdict beside the meeps' records. Same classifier, same 15
// minutes, its own words: nothing in them says "meeps", and the two meep probes read exactly as before.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG, classifyMeeps, tick } from "../tools/site-sentinel.mjs";

const T0 = Date.parse("2027-01-02T12:00:00Z"), MINUTE = 60_000;
const rec = (o = {}) => JSON.stringify({ schema: 1, generated_at: new Date(T0 - 2 * MINUTE).toISOString(), status: "OK", summary: "a second machine is well", problems: [], ...o });
const read = (raw) => { const { staleAfterMs, path, watcherName, what } = CONFIG.secondMachine; return classifyMeeps({ raw, nowMs: T0, staleAfterMs, path, watcherName, what }); };

test("its verdicts: well, a warning, down, and nobody looking, each in words of its own", () => {
  assert.equal(CONFIG.secondMachine.staleAfterMs, 15 * MINUTE);
  assert.deepEqual([read(rec()).verdict, read(rec()).reason], ["OK", "a second machine is well"]);
  assert.equal(read(rec({ status: "DEGRADED", summary: "x", problems: [{ severity: "warn" }] })).verdict, "WARN");
  const down = read(rec({ status: "DOWN", summary: "a second machine: it hasn't answered for 6 minutes", problems: [{ severity: "down" }] }));
  assert.deepEqual([down.verdict, down.reason], ["DOWN", "a second machine: it hasn't answered for 6 minutes"]);
  for (const raw of [null, "{", rec({ generated_at: "soon" }), rec({ generated_at: new Date(T0 - 16 * MINUTE).toISOString() }), rec({ status: "?" })]) {
    const v = read(raw);
    assert.equal(v.verdict, "STALE", String(raw));
    assert.match(v.reason, /second machine/);
    assert.doesNotMatch(v.reason, /meep|desktop/);
  }
});

test("until its first record has arrived it is 'not set up' and rings nobody; from then on a missing one rings", async () => {
  const dir = mkdtempSync(join(tmpdir(), "second-machine-"));
  try {
    const path = join(dir, "c.json"), ok = join(dir, "ok.json");
    writeFileSync(ok, rec());
    const config = { ...CONFIG, meeps: { ...CONFIG.meeps, path: ok }, meepsTownRig: { ...CONFIG.meepsTownRig, path: ok }, secondMachine: { ...CONFIG.secondMachine, path } };
    let state = {};
    const look = async () => {
      const t = await tick({ token: "fixture-token", fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => null }), exec: () => "", state, nowMs: T0, config, readDisk: () => ({ path: "/", usedPct: 40, freeBytes: 14 * 2 ** 30 }) });
      state = t.nextState;
      return { verdict: t.probes.find((p) => p.key === "second_machine").verdict, reason: t.probes.find((p) => p.key === "second_machine").reason, rang: t.alerts.filter((a) => a.key === "second_machine" || a.label === "a second machine").map((a) => a.alert.kind) };
    };
    for (let i = 0; i < 2; i++) { const v = await look(); assert.deepEqual([v.verdict, v.rang], ["INFO", []]); assert.match(v.reason, /^not set up/); }
    writeFileSync(path, rec()); assert.deepEqual([(await look()).verdict], ["OK"]);
    rmSync(path);
    const gone = await look(); assert.deepEqual([gone.verdict, gone.rang], ["STALE", ["onset"]]);
    assert.equal((await look()).verdict, "STALE", "and it stays so: it was there once");
    state = {}; writeFileSync(path, "{"); assert.equal((await look()).verdict, "STALE", "a first record that can't be read is one that arrived");
    rmSync(path); assert.equal((await look()).verdict, "STALE");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a tick puts it on the board as a machine, and leaves the meeps' two probes alone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "second-machine-"));
  try {
    const at = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
    const config = { ...CONFIG, meeps: { ...CONFIG.meeps, path: at("a.json", rec({ summary: "pc" })) }, meepsTownRig: { ...CONFIG.meepsTownRig, path: at("b.json", rec({ summary: "rig" })) }, secondMachine: { ...CONFIG.secondMachine, path: at("c.json", rec({ status: "DOWN", summary: "a second machine: it needs its keeper" })) } };
    const t = await tick({ token: "fixture-token", fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => null }), exec: () => "", state: {}, nowMs: T0, config, readDisk: () => ({ path: "/", usedPct: 40, freeBytes: 14 * 2 ** 30 }) });
    const probe = (key) => t.probes.find((p) => p.key === key);
    assert.deepEqual([probe("second_machine").kind, probe("second_machine").verdict, probe("second_machine").label], ["machine", "DOWN", "a second machine"]);
    assert.deepEqual([probe("meeps").kind, probe("meeps").reason, probe("meeps_town_rig").kind, probe("meeps_town_rig").reason], ["meeps", "pc", "meeps", "rig"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
