// damaged-clones.mjs — clones whose own .git can't be read, each inside a repository of its own, as a server's may lie in the office's.
// `git -C` then climbs up and answers from THAT repository, which knows nothing of the clone, so a question about the clone must
// never be asked that way. Found by review on 1 January 2027: six kinds of damage, and each was taken for "follows main".
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HARM = {
  "no .git at all": (g) => rmSync(g, { recursive: true }),
  "an empty .git": (g) => { rmSync(g, { recursive: true }); mkdirSync(g); },
  "HEAD gone": (g) => rmSync(join(g, "HEAD")),
  "an empty HEAD": (g) => writeFileSync(join(g, "HEAD"), ""),
  "no refs": (g) => rmSync(join(g, "refs"), { recursive: true }),
  "no objects": (g) => rmSync(join(g, "objects"), { recursive: true }),
  "an empty config": (g) => writeFileSync(join(g, "config"), ""),
  "a config that can't be parsed": (g) => writeFileSync(join(g, "config"), "[broken\n"),
  // root reads everything, so there this kind can't be made
  ...(process.getuid?.() > 0 ? { "a .git that may not be read": (g) => chmodSync(g, 0) } : {}),
};

/** [name, clone] for each kind, every clone made by `clone(dir)` (which sets its line) before the harm. `inside` is the repository around them. */
export function damagedClones(dir, clone) {
  const inside = join(dir, "around"); mkdirSync(inside, { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", inside, "-c", "user.name=t", "-c", "user.email=t@x.invalid", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main"); writeFileSync(join(inside, "kept.txt"), "the office's own\n"); git("add", "kept.txt"); git("commit", "-qm", "around");
  git("remote", "add", "origin", "https://around.invalid/office.git");
  const all = Object.entries(HARM).map(([name, harm], i) => { const at = join(inside, `clone-${i}`); clone(at); harm(join(at, ".git")); return [name, at]; });
  return { inside, all, heal: () => { for (const [, at] of all) try { chmodSync(join(at, ".git"), 0o755); } catch { /* there is none */ } } };
}
