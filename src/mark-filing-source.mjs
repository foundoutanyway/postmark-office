// mark-filing-source.mjs — WHERE A MARK IS ACTUALLY FILED, AND WHICH MARK ENCLOSES IT: one reader for the amend door and the crossing.
//
// ── WHY THIS EXISTS (POS-1196, the class fix behind POS-1195) ────────────────
//
// The settlement stopped at 06:00Z on 2026-11-23. The journal's refusal:
//
//   `mark-outside-declared-parent`: kinofire/the-uphill-firepit lands at the nested filing
//   WORLD/marks/kinofire/spin-ghar-manor/the-uphill-firepit/mark.md — whose path declares
//   kinofire/spin-ghar-manor as its parent — carrying `at` at world (904, 1243), which is
//   OUTSIDE kinofire/spin-ghar-manor (x 888.5…899.5, y 1239…1251).
//
// Both doors asked `mark-declared-parent.mjs § declaredParentRefusal` the same question, but handed it different
// parents. The amend door (`world.mjs § declaredParentGuard`) found the mark's filing only in the 2026-08-25 freeze
// manifest; the firepit was born on 2026-10-03 and hand-filed under the manor the next day, so the door found no filing
// and admitted. The crossing's write-down found the mark where main actually keeps it, and its framer walked the actual
// ancestor files, so it found the manor and refused the whole window.
//
// So both doors now read the filing here, at ONE World commit:
//
//   · THE TARGET: where main keeps this id. A path ending in `/<slug>/mark.md` whose record's authored `by:` is the id's
//     maker, the first in `ls-tree` order. This is the rule the crossing's write-down has used since G1, moved here
//     unchanged. The slug alone is not enough: a leaf name repeats across households (a `home` under each parcel), and
//     only the maker tells two of them apart. The freeze manifest is not asked first, because a mark born after the
//     freeze is in no row of it, and that is the firepit's case.
//   · THE ANCESTORS: the id of the mark that owns an ancestor directory's `mark.md`. The freeze manifest first, so a
//     fossil keeps the identity it was frozen with; otherwise, outside the world root's own tree, the ancestor file's
//     own `by:` and its directory, read at the same commit. This is `world-drain.mjs § fileFramer`'s established
//     lookup (POS-446), moved here unchanged, so the framer and the door cannot disagree about what an ancestor IS.
//
// The walk that uses them is still `mark-declared-parent.mjs § declaredParentIdOf`: the NEAREST enclosing mark file,
// skipping any directory that holds no `mark.md` (the guestbook's bare author directories resolve to the book), and
// never the world root, which is the frame and not a parent. Nothing here decides containment, and nothing here
// refuses: a read that fails is an absent answer, and the guard admits on an absent answer as it always did.
//
// WHAT THIS DOES NOT UNIFY: the parent's GEOMETRY (the door reads published canon, the crossing the last fold plus the
// batch's own new places), the fold's geometric `placementParent`, and where a mark not yet on main will be filed.
// Those stay each door's own.

import { execFileSync } from "node:child_process";
import { frozenFilingAt } from "./world-journal.mjs";
import { declaredParentIdOf, idOfMarkFileFrom } from "./mark-declared-parent.mjs";

const MARKS_REL = "WORLD/marks";
// The world root's own tree: its fossil paths are the freeze manifest's alone (POS-446, unchanged from the framer).
const ROOT_PREFIX = "WORLD/marks/let-there-be-light";

const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], {
  encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
});

// One source per (clone, commit). The caller resolves the commit ONCE (the door with `world-tool.mjs § worldCommitOf`,
// the crossing with the `rev-parse` it already makes), and every read below is at that commit. A commit's tree is
// immutable, so this cache can never answer from a world that moved: a new main is a new sha and a new source. Only
// the newest is kept.
let _last = null;

/**
 * The filing reader at one World commit `sha`: `{ sha, filedPathOf(id), idOfMarkFile, declaredParentOf(id) }`.
 *
 *   · `filedPathOf(id)`: main's `WORLD/…/<slug>/mark.md` for this id, or null when main keeps it nowhere.
 *   · `idOfMarkFile.get(file)`: the id owning `file` (an ancestor's `mark.md`), or undefined. The shape
 *     `declaredParentIdOf` walks.
 *   · `declaredParentOf(id)`: `{ path, parentId }` for a mark main keeps (`parentId` null when it is filed at its own id
 *     or directly under the root), or null when main keeps it nowhere.
 *
 * Every read is lazy and memoized: a caller that asks nothing reads nothing. ONLY A READ THAT SUCCEEDED IS KEPT
 * (POS-1196's FIX): a failed `ls-tree` or a failed file read throws or answers absent THIS time, as the write-down
 * always did, and the next lookup at the same commit asks git again. A reader cached for a commit must never go on
 * answering "filed nowhere" because one git call once failed. The one inherited exception is the ancestor lookup's
 * own memo below, which keeps a missed ancestor as missed, exactly as the framer kept it.
 *
 * `run` is the git runner; a test hands in one that fails on purpose. A reader built with one is never cached.
 */
export function markFilingSource(repo, sha, { run = git } = {}) {
  const cacheable = run === git;
  if (cacheable && _last && _last.repo === repo && _last.sha === sha) return _last.source;

  const texts = new Map();   // path -> the file's text at `sha`; a read that failed is not kept, and is asked again
  const textAt = (path) => {
    if (texts.has(path)) return texts.get(path);
    let text;
    try { text = run(repo, ["show", `${sha}:${path}`]); } catch { return null; /* not readable now: no record here, this time */ }
    texts.set(path, text);
    return text;
  };

  // `ls-tree` once, bucketed by leaf directory so a lookup visits only that leaf's paths, in `ls-tree` order. Built in a
  // local and kept only once the listing has succeeded: a listing that throws leaves nothing behind.
  let byLeaf = null;
  const pathsWithLeaf = (leaf) => {
    if (!byLeaf) {
      const listed = new Map();
      for (const line of run(repo, ["ls-tree", "-r", "--name-only", sha, "--", MARKS_REL]).split("\n")) {
        const p = line.trim();
        if (!p.endsWith("/mark.md")) continue;
        const l = p.split("/").at(-2);
        if (!listed.has(l)) listed.set(l, []);
        listed.get(l).push(p);
      }
      byLeaf = listed;
    }
    return byLeaf.get(leaf) ?? [];
  };

  const filedPathOf = (id) => {
    const by = String(id).split("/")[0];
    const slug = String(id).split("/").slice(1).join("/");
    if (!slug) return null;
    for (const p of pathsWithLeaf(slug.split("/").at(-1))) {
      if (!p.endsWith(`/${slug}/mark.md`)) continue;
      const text = textAt(p);
      if (text !== null && text.match(/^by:\s*(.+)$/m)?.[1]?.trim() === by) return p;
    }
    return null;
  };

  let fromManifest = null;
  const readIds = new Map();
  const idOfMarkFile = {
    get: (file) => {
      fromManifest ??= idOfMarkFileFrom(frozenFilingAt(repo, sha));
      const known = fromManifest.get(file);
      if (known || String(file).startsWith(`${ROOT_PREFIX}/`)) return known;
      if (!readIds.has(file)) {
        const by = textAt(file)?.match(/^by:\s*(\S+)\s*$/m)?.[1];
        readIds.set(file, by ? `${by}/${String(file).split("/").at(-2)}` : null);
      }
      return readIds.get(file) ?? undefined;
    },
  };

  const declaredParentOf = (id) => {
    const path = filedPathOf(id);
    return path ? { path, parentId: declaredParentIdOf(path, idOfMarkFile) } : null;
  };

  const source = { sha, filedPathOf, idOfMarkFile, declaredParentOf };
  if (cacheable) _last = { repo, sha, source };
  return source;
}
