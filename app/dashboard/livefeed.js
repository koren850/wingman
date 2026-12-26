"use strict";
// Live conversation feed: pure functions shared by the main process (tailing) and the renderer (classic script), unit-tested in src/livefeed.test.ts.
// Input is untrusted JSONL from calls/<id>/{transcript,cards}.jsonl. Everything is validated and capped here; nothing touches the DOM.
// Used by livetail.cjs / livefixture.cjs (main process) and live.js (renderer, as window.WingmanLive).
(function (root) {
  const MAX_LINES = 400,
    MAX_CARDS = 150,
    MAX_TEXT = 600,
    MAX_SAY = 900,
    MAX_Q = 300,
    MAX_ROW_BYTES = 20000;
  const Card = typeof require === "function" ? require("../shared/cardrow.js") : root.WingmanCard;
  const SHOWN = { bank: 1, ai: 1, stall: 1, tip: 1, me: 1, careful: 1, fix: 1 }; // fact/note/reminder/info/warn cards live in the answer window only
  // Clean a string field: drop control chars and bidi controls (LRM/RLM, embeddings, overrides, isolates) so call text cannot reorder what is shown around it; then cap length.
  const str = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f‎‏‪-‮⁦-⁩]/g, "").slice(0, n) : "");
  // Loose form for comparing a card question with a transcript line: lowercase, punctuation (incl. Hebrew maqaf/geresh/gershayim) to single spaces.
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[\s.,!?;:"'()־׳״-]+/g, " ")
      .trim();

  /** Split a JSONL chunk into parsed rows. `carry` is the incomplete last line of the previous chunk. Bad or oversized rows are skipped. */
  function parseJsonl(carry, chunk) {
    const text = (carry || "") + String(chunk || "");
    const cut = text.lastIndexOf("\n");
    if (cut < 0) return { rows: [], carry: text.length > MAX_ROW_BYTES ? "" : text };
    const rows = [];
    for (const l of text.slice(0, cut).split("\n")) {
      if (!l || l.length > MAX_ROW_BYTES) continue;
      try {
        const r = JSON.parse(l);
        if (r && typeof r === "object" && !Array.isArray(r)) rows.push(r);
      } catch {
        /* half-written or junk */
      }
    }
    const rest = text.slice(cut + 1);
    return { rows, carry: rest.length > MAX_ROW_BYTES ? "" : rest };
  }

  /** transcript.jsonl row -> { t, ch, text } or null. */
  function cleanLine(r) {
    if (!r || typeof r !== "object" || (r.ch !== "me" && r.ch !== "them")) return null;
    const text = str(r.text, MAX_TEXT).trim();
    if (!text || !Number.isFinite(r.t) || r.t < 0 || r.t > 4e12) return null;
    const nm = r.ch === "them" ? str(r.name, 40).trim() : "";
    const who = r.ch === "them" ? { ...(Number.isInteger(r.spk) && r.spk >= 1 && r.spk <= 20 ? { spk: r.spk } : {}), ...(nm ? { name: nm } : {}) } : {};
    return { t: Math.round(r.t), ch: r.ch, text, ...who };
  }

  /** cards.jsonl row {type:"speaker", spk, name} -> { spk, name } (name "" = cleared) or null. */
  function cleanSpeaker(r) {
    if (!r || typeof r !== "object" || r.type !== "speaker" || !Number.isInteger(r.spk) || r.spk < 1 || r.spk > 20 || typeof r.name !== "string") return null;
    return { spk: r.spk, name: str(r.name, 40).trim() };
  }
  /** Rows (raw cards.jsonl rows) -> the names map { spk: name } after applying every valid speaker row in order, starting from `base`. */
  function applyNames(base, rows) {
    const out = { ...base };
    for (const r of rows) {
      const s = cleanSpeaker(r);
      if (s) out[s.spk] = s.name;
    }
    return out;
  }

  /** cards.jsonl row -> { id, badge, question, say, t, dim } | { id, withdraw: true } | null. Only bank / AI / stall answers and the "For you" answers (me) are shown. */
  function cleanCard(r) {
    if (!r || typeof r !== "object" || r.type === "capture" || r.health || r.hidden) return null;
    const id = str(r.id, 80);
    if (!id) return null;
    if (r.withdraw) return { id, withdraw: true };
    if (typeof r.badge !== "string" || !SHOWN[r.badge] || r.turnId === "side") return null;
    const tt = Number.isFinite(r.t) ? r.t : Number.isFinite(r.at) ? r.at : 0;
    const say = str(r.say, MAX_SAY).trim();
    if (!say) return null;
    const out = { id, badge: r.badge, question: str(r.question, MAX_Q).trim(), say, t: Math.round(tt), dim: !!r.dim };
    if (r.source === "calc") out.source = "calc";
    if (r.badge === "tip") out.tipType = ["ask", "clarify", "term", "remind", "note"].includes(r.tipType) ? r.tipType : "note";
    // Card row v2: the extra fields pass through when they are valid; a row without them is a plain legacy card.
    if (["answer", "prompt", "check", "fact"].includes(r.kind)) out.kind = r.kind;
    if (Number.isInteger(r.value) && r.value >= 0 && r.value <= 3) out.value = r.value;
    const why = str(r.why, 160).trim();
    if (why) out.why = why;
    if (Array.isArray(r.more)) {
      const more = r.more
        .slice(0, 3)
        .map((x) => str(x, 160).trim())
        .filter(Boolean);
      if (more.length) out.more = more;
    }
    const ref = str(r.ref, 16).trim();
    if (ref) out.ref = ref;
    if (["answered", "topic", "time", "dismissed"].includes(r.closes)) out.closes = r.closes;
    if (r.pinned === true) out.pinned = true;
    if (Card.placementOf(r) === "chip") out.chip = true;
    else if (r.placement === "hero") out.placement = "hero"; // said by the engine; then `dim` only means "you already spoke"
    const ctx = cleanCtx(r.ctx);
    if (ctx) out.ctx = ctx;
    return out;
  }

  /** What the model saw for a card (the `ctx` record of cards.jsonl): only known fields, numbers and short words. Null when there is none or it is not an object. */
  function cleanCtx(c) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return null;
    const n = (v, hi) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(0, Math.round(v))) : null);
    const parts = {};
    if (c.parts && typeof c.parts === "object" && !Array.isArray(c.parts))
      for (const [k, v] of Object.entries(c.parts).slice(0, 16)) {
        const t = n(v, 1e7);
        if (t !== null && /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(k)) parts[k] = t;
      }
    const chunks = (Array.isArray(c.chunks) ? c.chunks : []).slice(0, 12).flatMap((x) => {
      if (typeof x === "string") return [str(x, 60)];
      if (x && typeof x === "object") return [{ id: str(x.id, 60), source: str(x.source || x.label, 80) }];
      return [];
    });
    return {
      memV: n(c.memV, 1e9) ?? 0,
      tokens: n(c.tokens, 1e8) ?? 0,
      parts,
      trimmed: (Array.isArray(c.trimmed) ? c.trimmed : []).slice(0, 8).map((x) => str(x, 40)),
      chunks,
    };
  }

  const listOf = (x, n, f) =>
    Array.isArray(x)
      ? x.slice(0, n).flatMap((v) => {
          const o = f(v);
          return o ? [o] : [];
        })
      : [];
  /** A cards.jsonl row {type:"memory", view} (the call memory for the UI: topic, so far, open questions, promises, cover left, numbers). Plain strings, capped. Null when unusable. */
  function cleanMemory(r) {
    const v = r && r.type === "memory" && r.view && typeof r.view === "object" ? r.view : null;
    if (!v) return null;
    const item = (x) => {
      const text = str(x && x.text, 200).trim();
      return text ? { id: str(x.id, 16), text } : null;
    };
    return {
      ver: Number.isFinite(v.ver) ? v.ver : 0,
      topic: str(v.topic, 120).trim(),
      soFar: listOf(v.soFar, 4, (x) => str(x, 200).trim() || null),
      open: listOf(v.open, 12, item),
      promises: listOf(v.promises, 12, (x) => {
        const i = item(x);
        return i ? { ...i, who: str(x.who, 40).trim() } : null;
      }),
      coverLeft: listOf(v.coverLeft, 12, item),
      numbers: listOf(v.numbers, 12, (x) => {
        const what = str(x && x.what, 80).trim(),
          value = str(x && x.value, 80).trim();
        return what && value ? { id: str(x.id, 16), what, value } : null;
      }),
    };
  }

  const { KINDS } = typeof require === "function" ? require("../shared/callkinds.js") : root.WingmanKinds;
  /** The call frame ({kind, topic, goal, people, entities, checklist[{item, done, must}]}) from a frame row or a bare object. Plain strings only, capped. Null when unusable. */
  function cleanFrame(r) {
    const f = r && typeof r === "object" && r.frame && typeof r.frame === "object" ? r.frame : r;
    if (!f || typeof f !== "object" || Array.isArray(f)) return null;
    const kind = KINDS.includes(f.kind) ? f.kind : "other";
    const checklist = (Array.isArray(f.checklist) ? f.checklist : [])
      .flatMap((c) => {
        const item = str(c && c.item, 100).trim();
        return item ? [{ item, done: !!(c && c.done), must: !!(c && c.must) }] : [];
      })
      .slice(0, 12);
    const people = (Array.isArray(f.people) ? f.people : []).slice(0, 6).flatMap((p) => {
      const who = str(p && p.who, 40).trim();
      return who ? [{ who, role: str(p && p.role, 40).trim() }] : [];
    });
    const entities = (Array.isArray(f.entities) ? f.entities : [])
      .slice(0, 10)
      .map((e) => str(e, 40).trim())
      .filter(Boolean);
    const out = { kind, topic: str(f.topic, 100).trim(), goal: str(f.goal, 160).trim(), people, entities, checklist };
    return out.topic || out.goal || out.checklist.length || kind !== "other" ? out : null;
  }
  /** Done / total of a cleaned frame, and its open must items. */
  function frameProgress(f) {
    const list = (f && f.checklist) || [];
    return { done: list.filter((c) => c.done).length, total: list.length, missed: list.filter((c) => c.must && !c.done).map((c) => c.item) };
  }

  /** Index of the line this card answers: same question text first, else the latest line of the right side spoken before the card (the other side's line; for a "For you" card, the user's own). -1 = none yet. */
  function pinIndex(lines, card) {
    const q = norm(card.question),
      ct = card.t || Infinity,
      side = card.badge === "me" ? "me" : "them";
    if (q.length >= 4) {
      let best = -1;
      for (let i = lines.length - 1; i >= 0; i--) {
        const l = lines[i];
        if (l.ch !== side) continue;
        const n = norm(l.text);
        if (n.length < 4) continue;
        if (n === q || q.includes(n) || n.includes(q)) {
          if (l.t <= ct + 2000) return i;
          if (best < 0) best = i;
        } // a question glued from two lines ends on the later one
      }
      if (best >= 0) return best;
    }
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i].ch === side && lines[i].t <= ct) return i;
    return -1;
  }

  /** In-memory feed, capped at MAX_LINES lines and MAX_CARDS cards. */
  function create() {
    // seq numbers lines for the renderer; cards is a Map so re-sent ids keep one entry.
    let lines = [],
      seq = 0,
      names = {};
    /** @type {ReturnType<typeof cleanFrame>} */
    let frame = null;
    /** @type {ReturnType<typeof cleanMemory>} */
    let memory = null;
    const gone = new Set(); // ids of cards the engine took back
    const cards = new Map();
    const api = {
      get lines() {
        return lines;
      },
      clear() {
        lines = [];
        cards.clear();
        gone.clear();
        frame = null;
        memory = null;
        names = {};
      },
      get names() {
        return names;
      },
      /** Apply raw cards.jsonl "speaker" rows; returns the whole names map when it changed, else null. */
      addSpeakerRows(rows) {
        return api.setNames(applyNames(names, rows));
      },
      /** Replace-merge a names map {spk: name} (validated like speaker rows). Returns the map when it changed, else null. */
      setNames(m) {
        if (!m || typeof m !== "object" || Array.isArray(m)) return null;
        const next = applyNames(
          names,
          Object.entries(m).map(([k, v]) => ({ type: "speaker", spk: Number(k), name: v })),
        );
        if (JSON.stringify(next) === JSON.stringify(names)) return null;
        names = next;
        return { ...names };
      },
      get frame() {
        return frame;
      },
      /** Newest valid frame among raw cards.jsonl rows (type "frame"); returns it when it changed, else null. */
      addFrameRows(rows) {
        /** @type {ReturnType<typeof cleanFrame>} */
        let last = null;
        for (const r of rows) if (r && r.type === "frame") last = cleanFrame(r) || last;
        return api.setFrame(last);
      },
      get memory() {
        return memory;
      },
      /** Newest valid memory view among raw cards.jsonl rows (type "memory"); returns it when it changed (a higher version wins), else null. */
      addMemoryRows(rows) {
        /** @type {ReturnType<typeof cleanMemory>} */
        let last = null;
        for (const r of rows) last = cleanMemory(r) || last;
        if (!last || (memory && last.ver < memory.ver) || JSON.stringify(last) === JSON.stringify(memory)) return null;
        memory = last;
        return last;
      },
      setFrame(f) {
        const c = f ? cleanFrame(f) : null;
        if (!c || JSON.stringify(c) === JSON.stringify(frame)) return null;
        frame = c;
        return c;
      },
      addLines(rows) {
        const out = [];
        for (const r of rows) {
          const l = cleanLine(r);
          if (l && !lines.slice(-50).some((k) => k.t === l.t && k.ch === l.ch && k.text === l.text)) {
            const x = { n: ++seq, ...l };
            lines.push(x);
            out.push(x);
          }
        }
        if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
        return out;
      },
      addCards(rows) {
        const out = [];
        for (const r of rows) {
          const c = cleanCard(r);
          if (!c) continue;
          if (c.withdraw) {
            gone.add(c.id);
            if (cards.delete(c.id)) out.push(c);
            continue;
          }
          const old = cards.get(c.id);
          if (c.closes && !old && gone.has(c.id)) continue; // a late close does not bring back a card that was taken away
          if (old) {
            if (old.closes && !c.closes) c.closes = old.closes; // over stays over
            // Only new words make a card newer. A close, a pin or a rating is about the card, it is not a new answer.
            if (c.closes || c.say === old.say) c.t = old.t;
          }
          cards.set(c.id, c); // re-sent (AI streaming): newest version, same place
          out.push(c);
        }
        while (cards.size > MAX_CARDS) cards.delete(cards.keys().next().value);
        return out;
      },
      /** The card for "Latest": the newest one that may be the main card. Resolved, side and weak cards stay in the history below it. */
      latest() {
        return (
          [...cards.values()]
            .filter((c) => c.say && c.badge !== "side" && (!c.dim || c.placement === "hero") && Card.mayLead(c))
            .sort((a, b) => b.t - a.t)[0] || null
        );
      },
      /** Lines with their answer cards attached; cards not pinned to a line yet (or older than the first kept line) are dropped / listed in `loose`. */
      view() {
        // A rename wins over the name a line was written with (so a corrected or cleared name applies to the whole call).
        const res = lines.map((l) => {
            const o = { ...l, cards: [] };
            if (l.ch === "them" && l.spk in names) {
              if (names[l.spk]) o.name = names[l.spk];
              else delete o.name;
            }
            return o;
          }),
          loose = [];
        const first = lines.length ? lines[0].t : 0;
        for (const c of cards.values()) {
          const i = pinIndex(lines, c);
          if (i >= 0) res[i].cards.push(c);
          else if (!lines.length || c.t >= first) loose.push(c);
        }
        for (const r of res) r.cards.sort((a, b) => a.t - b.t);
        return { items: res, loose };
      },
      snapshot() {
        return { lines: lines.map((l) => ({ ...l })), cards: [...cards.values()], frame, memory, names: { ...names } };
      },
    };
    return api;
  }

  /** mm:ss (or h:mm:ss) from the call start. */
  function stamp(t, t0) {
    const s = Math.max(0, Math.round((t - t0) / 1000)),
      p = (n) => String(n).padStart(2, "0");
    return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
  }
  /** Call start for the stamps: the live clock when it is plausible, else the first line. */
  function startOf(liveAt, firstT) {
    return Number.isFinite(liveAt) && liveAt > 0 && Number.isFinite(firstT) && liveAt <= firstT + 5000 ? liveAt : firstT || 0;
  }

  const api = {
    MAX_LINES,
    MAX_CARDS,
    parseJsonl,
    cleanLine,
    cleanCard,
    cleanMemory,
    cleanSpeaker,
    applyNames,
    cleanFrame,
    frameProgress,
    pinIndex,
    create,
    stamp,
    startOf,
    norm,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WingmanLive = api;
})(typeof window !== "undefined" ? window : globalThis);
