// page-rows.mjs — the one pager for a list read (POS-732, Darko 2026-11-16 22:58:
// "paging unification ... We need to do this").
//
// THE PATTERN, one on every door: `limit` (default 20) and `offset` in;
// `total`, `shown`, `limit`, `offset`, `complete` and, while there is more,
// `next_offset` with `more_note` out. "Load another 20" is `{ offset: <next_offset> }`
// everywhere. The spelling is held by test/paged-reads-one-grammar.test.mjs, and
// which reads page is held by the classification table in the same test file.
//
// THE CEILING. A page is held under the connector's 10,000-byte text cap
// (household-read-page.mjs § PAGE_BYTES): a caller who asks for 20 rows of long
// ones gets the rows that fit, and `limit` says how many that was, so the
// answer never lies about its own page; `limit_note` beside it says the page
// was full, so the smaller number is not read as the caller's own (POS-1947/6).
// A page always carries one row at least.

import { wholeNumber } from "./whole-number.mjs";
import { PAGE_BYTES, textBytes } from "./household-read-page.mjs";

/** The default page: a list read shows this many rows unless the caller asks for another number. */
export const PAGE_DEFAULT = 20;
/** The most rows one page may carry. */
export const PAGE_MAX = 200;

/**
 * One page of `all`, in the office's paged-read grammar, as `{ ...around, ...paging, [key]: page }`.
 * @param {any[]} all  every row, already in its order
 * @param {{ limit?: any, offset?: any }} asked  the caller's fields, as they arrived
 * @param {{ noun?: string, dflt?: number, max?: number, key?: string, around?: object, hold?: boolean }} [opt]
 *   `noun` words the more_note; `key` names the rows' field (default "rows"); `around` is the rest of the
 *   answer, which rides with the page and counts against the cap; `hold: false` skips the cap (a read whose
 *   rows are already small).
 */
export function pageRows(all, asked = {}, { noun = "row", dflt = PAGE_DEFAULT, max = PAGE_MAX, key = "rows", around = {}, hold = true, moreNote = null } = {}) {
  const { limit: n, offset: start } = pageAsked(asked, { dflt, max });
  return pageWindow(all.slice(start, start + n), { total: all.length, limit: n, offset: start }, { noun, key, around, hold, moreNote });
}

/**
 * WHY `limit` IS SMALLER THAN ASKED (POS-1947/6). A page cut to fit the cap names the smaller `limit` (the rows it carried, so the
 * walk stays exact), and an agent read that bare number as its own request ignored. This line says it was the page's size: said only
 * when the hold cut the page, beside the `limit` it explains. The cap, the continuation (`next_offset`, `more_note`) and every number
 * are unchanged.
 */
export const fullNote = (fit, asked, noun = "row") =>
  `the page was full at ${fit} ${noun}${fit === 1 ? "" : "s"} of the ${asked} asked for: an answer is held under ${PAGE_BYTES} bytes, so limit is how many fit; next_offset goes on from there`;

/** The caller's `limit` and `offset`, read the one way: a whole number, floored at 1 and capped at `max`, else the default; offset ≥ 0. */
export function pageAsked(asked = {}, { dflt = PAGE_DEFAULT, max = PAGE_MAX } = {}) {
  return {
    limit: Math.min(Math.max(wholeNumber(asked?.limit) || dflt, 1), max),
    offset: Math.max(wholeNumber(asked?.offset) || 0, 0),
  };
}

/**
 * ONE PAGE OF A WINDOW ALREADY READ (POS-732, the older reads). A read whose store hands back only the page (SQL `LIMIT` and
 * `OFFSET`) has the window and the whole list's count, not the whole list; this is pageRows' answer over that window: the five
 * fields, the walk-on pair while there is more, and the same hold under the cap (it trims the window from its end and names
 * the smaller `limit`). `window` starts at `offset`; `total` counts the whole list. `moreNote(left, next)` words a read's own
 * walk-on sentence where it had one; it must name "offset: <next>", as every more_note does.
 */
export function pageWindow(window, { total, limit, offset }, { noun = "row", key = "rows", around = {}, hold = true, moreNote = null } = {}) {
  let said = limit; // the page size the answer names: the caller's, or what fit under the cap
  const answer = (page) => {
    const next = offset + page.length;
    const complete = next >= total;
    const left = total - next;
    return {
      ...around, total, shown: page.length, limit: said, offset, complete,
      ...(complete ? {} : { next_offset: next, more_note: moreNote ? moreNote(left, next) : `${left} further ${noun}${left === 1 ? "" : "s"} — call again with offset: ${next}` }),
      ...(said < limit ? { limit_note: fullNote(said, limit, noun) } : {}),
      [key]: page,
    };
  };
  let page = window.slice(0, limit);
  if (hold && page.length > 1 && textBytes(answer(page)) > PAGE_BYTES) {
    // the largest prefix that fits, found by halving (a page's size grows with its rows), never fewer than one row
    let lo = 1, hi = page.length - 1;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); said = mid; if (textBytes(answer(page.slice(0, mid))) <= PAGE_BYTES) lo = mid; else hi = mid - 1; }
    page = page.slice(0, lo); said = lo;
  }
  return answer(page);
}

/**
 * AN OLDER READ'S PAGE, CONFORMED (POS-732; Rivet's Settled, 2026-12-10: "the five fields added beside the existing names, the byte
 * hold, and the default limit at 20"). `answer` is the page a read's own builder made at the asked `limit` and `offset`; this
 * answers the same page through pageWindow: the five fields set (a read that named its total otherwise passes `total`, and keeps
 * its own name beside it), the walk-on pair while there is more, and the window held under the cap. Every other field rides as it
 * was. A field that counted the rows ON the page under another name (`count` on letters and commits) is named in `shownAlso` and
 * follows `shown`. A refusal, or an answer with no row list, is returned as it came. Applied at the agent's doors only: REST, which
 * the site's snapshot readers walk by `batch.length < limit`, keeps the builder's answer.
 */
export function holdPage(answer, key, { noun = "row", total = answer?.total, limit = answer?.limit, offset = answer?.offset ?? 0, shownAlso = [], moreNote = null, hold = true } = {}) {
  if (!answer || answer.error || !Array.isArray(answer[key])) return answer;
  const { total: _t, shown: _s, limit: _l, offset: _o, complete: _c, next_offset: _n, more_note: _m, limit_note: _ln, [key]: rows, ...around } = answer;
  const page = pageWindow(rows, { total: Number(total) || 0, limit: Number(limit) || rows.length || 1, offset: Number(offset) || 0 }, { noun, key, around, hold, moreNote });
  for (const k of shownAlso) page[k] = page.shown;
  return keepOrder(answer, page);
}

/**
 * THE ANSWER KEEPS ITS OWN ORDER (POS-732): `page`'s fields in `answer`'s key order, a walk-on pair the page no longer has dropped,
 * and the fields `answer` lacked added after them, so a read that already carried the five reads the same as before wherever
 * nothing was cut, and one that gained them gains them at its end.
 */
export function keepOrder(answer, page) {
  const out = {};
  for (const k of Object.keys(answer)) if (k in page) out[k] = page[k];
  for (const k of Object.keys(page)) if (!(k in out)) out[k] = page[k];
  return out;
}

/**
 * A READ WHOSE LISTS SHARE ONE `limit`, HELD BY ASKING AGAIN (POS-732; Rivet's Settled, 2026-12-10, on mail's awaiting view: "keeps its
 * prefixed fields, each list held and walked"). `build(n)` answers the read at `limit: n`; an answer over the cap is asked again at a
 * smaller one, so every count, cursor and note is the builder's own at the page that goes out (POS-1102's in-step trim). An answer
 * that fits, a refusal, or `n` at 1 ends it. The sync form is for a pure builder over rows already read.
 */
export function holdByLimit(build, limit) {
  let n = limit;
  let out = build(n);
  while (n > 1 && out && !out.error && textBytes(out) > PAGE_BYTES) { n = Math.max(1, Math.floor((n * 3) / 4)); out = noted(build(n), n, limit); }
  return out;
}
export async function holdByLimitAsync(build, limit) {
  let n = limit;
  let out = await build(n);
  while (n > 1 && out && !out.error && textBytes(out) > PAGE_BYTES) { n = Math.max(1, Math.floor((n * 3) / 4)); out = noted(await build(n), n, limit); }
  return out;
}
/** An answer asked again at a smaller `limit` says why (fullNote), where its top-level `limit` is that page's; one with a pager of its own words is left alone. */
function noted(out, n, asked) {
  return out && !out.error && out.limit === n && n < asked && !("limit_note" in out) ? { ...out, limit_note: fullNote(n, asked) } : out;
}

/**
 * EVERY PAGE OF A READ PAGED IN STEP (POS-732): readAllPages for pageInStep's reads. Follows `next_offset` to `complete` through the
 * same read and answers the first page with each list (by its path) holding every row. A refusal on any page is the answer; an answer
 * with no pager fields is returned as it came; a page that does not move forward ends the walk.
 */
export async function readAllInStep(read, lists, { keepTotal = false } = {}) {
  const get = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
  const set = (o, [k, ...rest], v) => (rest.length ? { ...o, [k]: set(o[k], rest, v) } : { ...o, [k]: v });
  const first = await read({ offset: 0 });
  if (!first || first.error || !("complete" in first)) return first;
  const rows = Object.fromEntries(lists.map((p) => [p, [...(get(first, p) ?? [])]]));
  let page = first;
  while (page.complete === false && Number.isInteger(page.next_offset) && page.next_offset > page.offset) {
    page = await read({ offset: page.next_offset, limit: page.limit });
    if (!page || page.error) return page;
    for (const p of lists) rows[p].push(...(get(page, p) ?? []));
  }
  let out = first;
  for (const p of lists) if (Array.isArray(get(first, p))) out = set(out, p.split("."), rows[p]);
  // the pager's own fields go; a read whose answer carried its own `total` (the calendar's is the same sum) is handed `keepTotal`
  const { total, shown: _s, limit: _l, offset: _o, complete: _c, next_offset: _n, more_note: _m, limit_note: _ln, per_list: _p, ...rest } = out;
  return keepTotal ? { ...rest, total } : rest;
}

/**
 * A READ OF SEVERAL LISTS, PAGED IN STEP (POS-732; Darko, POS-1524/a, read-grammar.mjs § PAGE_RULE): "one limit and one offset move every
 * list together", the way the stakes read pages its two parts (doorstep-stakes.mjs § withOneContract). `lists` names each list by its
 * path in `answer` ("now", "pots.list"); every list is cut at the same window, [offset, offset + limit). The top level is the one
 * contract: `total` and `shown` count every list's rows, `limit` and `offset` are the page's, `complete` is true only when every list is
 * done, and while any list has more, `next_offset` and `more_note` say where all of them go on. `per_list` gives each list's own total
 * and shown. The whole answer is held under the cap (holdByLimit): over it, every list takes fewer rows, all saying the smaller `limit`.
 * An answer that fits one page whole and asked for no page is returned as it came, with no pager fields (POS-1102's rule). A list that
 * is not an array (unread, or absent) is left as it is and counts nothing. `keeping(limit)` words what the next call must repeat, in the note
 * and so inside the measure.
 */
export function pageInStep(answer, lists, asked = {}, { noun = "row", keeping = null, dflt = PAGE_DEFAULT, max = PAGE_MAX } = {}) {
  const get = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
  const set = (o, [k, ...rest], v) => (rest.length ? { ...o, [k]: set(o[k], rest, v) } : { ...o, [k]: v });
  const all = lists.map((path) => [path, get(answer, path)]).filter(([, rows]) => Array.isArray(rows));
  const { limit: asked_n, offset } = pageAsked(asked, { dflt, max });
  const named = asked?.limit != null || asked?.offset != null;
  const total = all.reduce((t, [, rows]) => t + rows.length, 0);
  if (!named && all.every(([, rows]) => rows.length <= asked_n) && textBytes(answer) <= PAGE_BYTES) return answer;
  return holdByLimit((n) => {
    let out = answer;
    const per_list = {};
    let shown = 0;
    const left = [];
    for (const [path, rows] of all) {
      const page = rows.slice(offset, offset + n);
      out = set(out, path.split("."), page);
      per_list[path] = { total: rows.length, shown: page.length };
      shown += page.length;
      const more = rows.length - (offset + page.length);
      if (more > 0) left.push(`${more} ${path}`);
    }
    const next = offset + n;
    const complete = left.length === 0;
    return { ...out, total, shown, limit: n, offset, complete, per_list,
      ...(complete ? {} : { next_offset: next, more_note: `further ${noun}s (${left.join(", ")}) — call again with offset: ${next}${keeping ? `, keeping ${keeping(n)}` : ""}` }) };
  }, asked_n);
}

/**
 * EVERY PAGE, FOR A READER THAT COUNTS THE WHOLE LIST (POS-732). The town's glance and the doorstep count open ballots and open notices
 * through the door's own read; once that read pages, a count off page one is a silent denominator. This follows `next_offset` until the
 * read says `complete`, through the same read, and answers the first page with `key` holding every row. A refusal on any page is the
 * answer; an answer with no pager fields (a stub, or a read answered whole) is returned as it came. A page that does not move forward
 * ends the walk rather than looping.
 * @param {(asked: { limit: number, offset: number }) => Promise<any>} read  one page of the read, at the asked fields
 * @param {string} key  the rows' field
 */
export async function readAllPages(read, key) {
  const first = await read({ limit: PAGE_MAX, offset: 0 });
  if (!first || first.error || !Array.isArray(first[key]) || first.complete !== false) return first;
  const rows = [...first[key]];
  let at = first;
  while (at.complete === false && Number.isInteger(at.next_offset) && at.next_offset > (at.offset ?? -1)) {
    at = await read({ limit: PAGE_MAX, offset: at.next_offset });
    if (!at || at.error || !Array.isArray(at[key])) return at;
    rows.push(...at[key]);
  }
  const { limit_note: _ln, ...whole } = first; // every row is here, so no page was full
  return { ...whole, [key]: rows, shown: rows.length, complete: at.complete !== false };
}
