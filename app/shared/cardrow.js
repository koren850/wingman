"use strict";
// What a card row means: its kind, its place, its lines of detail, and whether it may be the main thing on a surface. One reading for the answer window (overlay/v2.js),
// the main window (dashboard/livefeed.js) and the replay of the evaluation (qa/exposure.ts). Classic script in the pages (window.WingmanCard), require() elsewhere.
// Rows of old calls have fewer fields; asCard() says what they meant.
(function (root) {
  const KINDS = ["answer", "prompt", "check", "fact"];
  const CLOSES = ["answered", "topic", "time", "dismissed"];
  const MAX_DETAIL = 4;
  /** Badges of a card from before the `kind` field that answered or checked something. */
  const LEGACY = ["bank", "ai", "stall", "careful", "fix"];
  const isObj = (x) => !!x && typeof x === "object";
  const str = (x) => (typeof x === "string" ? x : "");

  /** Card kind of a row: its own `kind`, else derived from the legacy badge. */
  function kindOf(row) {
    if (isObj(row) && KINDS.includes(row.kind)) return row.kind;
    const b = isObj(row) ? row.badge : "";
    if (b === "careful" || b === "fix") return "check";
    if (b === "fact") return "fact";
    return "answer";
  }
  /** Where the engine put the card: "hero" or "chip". Rows from before the field: `chip: true` is a chip, anything else may be the main card (`dim` alone also meant "you already spoke"). */
  function placementOf(row) {
    const p = isObj(row) ? row.placement : "";
    if (p === "hero" || p === "chip") return p;
    return isObj(row) && row.chip === true ? "chip" : "hero";
  }
  const isClosed = (row) => isObj(row) && CLOSES.includes(row.closes);
  /** May this card be the main one? Not a chip, not a fact, not one that is over. */
  const mayLead = (row) => isObj(row) && !row.withdraw && !isClosed(row) && kindOf(row) !== "fact" && placementOf(row) === "hero";

  const fold = (s) => str(s).replace(/\s+/g, " ").trim();
  /**
   * Lines of detail: `more`, then the `facts` that say something else. A line shows once. Two different lines both stay, also when one starts like the other
   * ("Cost $50" / "Cost $500"); only a line that its writer cut, and marked with "…", gives way to the whole one.
   */
  function detailOf(row) {
    const out = [];
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const cutOf = (a, b) => a.endsWith("…") && a.length > 1 && b.startsWith(a.slice(0, -1).trimEnd());
    for (const x of [...(Array.isArray(row.more) ? row.more : []), ...(Array.isArray(row.facts) ? row.facts : [])]) {
      const line = fold(x);
      if (!line || out.some((o) => same(o, line) || cutOf(line, o))) continue;
      const cut = out.findIndex((o) => cutOf(o, line));
      if (cut >= 0) out[cut] = line;
      else out.push(line);
    }
    return out.slice(0, MAX_DETAIL);
  }
  /** Where a line to say is backed: { from, name, line }, or null. Only a row that names a known source and quotes a line counts. */
  const BACKED = ["notes", "file", "card", "profile", "said"];
  function backedOf(row) {
    const b = isObj(row) ? row.backed : null;
    if (!isObj(b) || !BACKED.includes(b.from) || !fold(b.line)) return null;
    return { from: b.from, name: fold(b.name), line: fold(b.line) };
  }
  /** A card row of any age with `kind` and `placement` filled in, or null for a row that is no answer, prompt, check or fact (health, tips, the side list, the start card). */
  function asCard(row) {
    if (!isObj(row) || row.id == null || row.health || (row.type && row.type !== "card") || row.turnId === "side" || row.turnId === "start") return null;
    if (!KINDS.includes(row.kind) && !LEGACY.includes(row.badge)) return null;
    return { ...row, kind: kindOf(row), placement: placementOf(row) };
  }

  const api = { KINDS, CLOSES, MAX_DETAIL, kindOf, placementOf, isClosed, mayLead, detailOf, backedOf, asCard };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WingmanCard = api;
})(typeof window !== "undefined" ? window : globalThis);
