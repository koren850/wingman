// Live reading (moments.engine = v2): the moment call for a direct question. question.ts decides that a question gets a turn and shows the local card (bank, calc);
// this file runs the model call and turns its verdict into a card.
import { modelMayOverrideBank, STALL_TIER } from "../bank.ts";
import { resolveBankId } from "../reflex.ts";
import { ProviderError } from "../providers/errors.ts";
import { errBrief } from "./out.ts";
import { emitCard, recordLatency, noteModel, type Emitted } from "./cards.ts";
import { placementOf } from "./cards-v2.ts";
import { log, bank, sup, registry, speakers, interview } from "./boot.ts";
import {
  momentContext,
  rawTail,
  decideMoment,
  momentCard,
  bankMomentCard,
  sayAllowed,
  logEvidence,
  logMomentRow,
  bookMomentUsage,
  noteMomentOk,
  noteMomentFail,
  noteMomentSwitch,
  ensureSeeded,
  type Admission,
} from "./moments.ts";
import { runMoment, type MomentDone } from "../moments/run.ts";
import type { RawLine } from "../context/build.ts";
import { answerInsteadOfCard, momentFromParsed, replyBelowRemark, type ParsedMoment } from "../moments/parse.ts";
import type { Moment } from "../moments/types.ts";
import { st } from "./state.ts";
import { directBlocked } from "./moments-observer.ts";
import { nameWords } from "../profile.ts";
import { addressedElsewhere, vocativeOf } from "../moments/floor.ts";

// st.q: turnSeq, reflexErrors (consecutive model failures: 2 in a row raise the "AI not answering" bar, 1 for an ask by the user; a success clears it)
// and bankShownAt (per-call state, see state.ts).
import {
  type Turn,
  askKind,
  fresh,
  meSpokeSince,
  stallCardFor,
  commitKind,
  commitSay,
  commitStallGone,
  commitStallDue,
  commitStallShown,
  onReflexError,
  showStallOrError,
  countReflexFailure,
  takeOver,
} from "./turn.ts";
import { TUNING } from "../tuning.ts";

// ---------------------------------------------------------------- v2: the moment call for a direct question (a strong hint)
// The local card (bank, calc) is already up. The moment call decides: SKIP withdraws a weak local card and the stall line; a text card replaces the
// local one; BANK with the same id changes nothing. Every verdict passes the scheduler (value, aim, novelty, cap) and the guards. A stream of an
// older question (turn id) cannot show anything. A failed call, a cut-off reply or garbage never leaves a direct question with an empty screen
// when stall lines are on: the stall timer, showStallOrError.
export function askMoment(t: Turn, usable: string[]): Promise<void> {
  st.m.directBusy++; // the silence look in moments.ts waits for a direct call that is still on its way
  let busy = true;
  const done = () => {
    if (!busy) return;
    busy = false;
    st.m.directBusy = Math.max(0, st.m.directBusy - 1);
  };
  // A blocked reply shows nothing, and the rest of its stream cannot change that: the second look starts now (not when the stream ends, or after 2 s of silence).
  t.onBlocked = () => {
    done();
    if (st.m.directBusy === 0) directBlocked();
  };
  try {
    return askMomentCall(t, usable).finally(done);
  } catch (e) {
    done();
    throw e;
  }
}
const SHORT_GAP_MS = 10_000;
const CUT_GAP_MS = 5000;
/**
 * What was asked. The speech service often cuts a question at a pause: "We want to move 12 sites" / "how much is it?", or "You keep them for sixty days." / "Correct?".
 * The last piece alone says little, and the model then answered an older question. So a question of one or two words, or one whose line before it did not end,
 * takes that line along: same side, same voice, a moment ago. The guards still judge the question alone too (presentMoment).
 */
export function askedWith(question: string, tail: readonly RawLine[]): string {
  const q = question.trim();
  const short = q.split(/\s+/).length <= 2;
  const at = tail.findLastIndex(
    (l, i) => i >= tail.length - 3 && l.side === "them" && !!l.text.trim() && (q.endsWith(l.text.trim()) || (short && l.text.trim().endsWith(q))),
  );
  if (at < 0) return question;
  const last = tail[at]!;
  const line = last.text.trim();
  if (short && line !== q && line.endsWith(q)) return line.slice(-300); // one line held both
  const before = tail[at - 1];
  if (before?.side !== "them" || q !== line) return question; // more than one piece is joined already
  const gap = before.at !== undefined && last.at !== undefined ? last.at - before.at : 0;
  const sameVoice = before.spk === undefined || last.spk === undefined || before.spk === last.spk;
  const open = !/[.!?؟…]["')\]\s]*$/u.test(before.text.trim());
  return sameVoice && ((short && gap <= SHORT_GAP_MS) || (open && gap <= CUT_GAP_MS)) ? `${before.text.trim().slice(-300)} ${q}` : question;
}
function askMomentCall(t: Turn, usable: string[]): Promise<void> {
  ensureSeeded();
  const num = (t.scope.mid ??= ++st.m.seq);
  if (!t.scope.held) st.m.direct = num; // a held check-in takes the screen only with an answer (takeOver)
  t.mid = num;
  const tail = rawTail(40);
  t.asked = askedWith(t.r.text, tail);
  const ctx = momentContext("moment", t.asked, tail, t.cands);
  t.ctxRec = ctx.record;
  t.lat.reqAt = Date.now();
  t.lat.source = "direct";
  noteModel(t.id, usable[0]);
  return runMoment({
    registry,
    models: usable,
    role: "moment",
    ctx,
    cfg: TUNING.reflex,
    signal: t.ac.signal,
    onFail: (model, err) => noteMomentFail(model, err),
    onHung: (model, err) => {
      if (st.call.shuttingDown) return;
      log.write("events", { type: "reflex.hung", turnId: t.id, model, error: errBrief(err) });
      noteMomentFail(model, err);
      countReflexFailure(err);
    },
    onSwitch: (from, to, err) => noteMomentSwitch(t.id, from, to, err),
    h: {
      onPartial: (p) => onMomentPartial(t, p, false),
      onDone: (d) => onMomentDone(t, d),
      onAbortedUsage: (u) => bookMomentUsage("moment", t.id, u, undefined, true),
    },
  }).then(
    () => {},
    (e: ProviderError) => onReflexError(t, e),
  );
}

/** Reads the stream so far. The verdict line alone settles SKIP; a card waits for VALUE, AIM and (for a text card) the finished say-line. */
function onMomentPartial(t: Turn, p: ParsedMoment, final: boolean) {
  if (t.ac.signal.aborted || !p.tag) return;
  if (!t.lat.tagAt) {
    t.lat.tagAt = Date.now();
    t.lat.tag = p.tag.tag + (p.tag.bankId ? ` ${p.tag.bankId}` : "");
    sup.recordTag(Number(t.lat.tagAt) - Number(t.lat.reqAt));
  }
  if (p.tag.tag === "SKIP") {
    if (p.errors.length || t.mskip) return; // a bad first line is judged at the end: garbage is a failure, not a SKIP
    momentSkip(t, p.fields.why || "model-skip");
    return;
  }
  takeOver(t);
  if (t.mshown) return;
  const f = p.fields,
    textTag = p.tag.tag !== "BANK" && p.tag.tag !== "STALL";
  if (f.value === undefined || f.aim === undefined || (textTag && !p.sayComplete && !final)) return;
  if (textTag && !f.say) return;
  if (p.tag.tag === "BANK" && !resolveBankId(p.tag.bankId, bank, t.lang)) {
    if (!final) return; // no such card: wait for the whole reply, it may hold the answer itself
    return presentMoment(t, answerInsteadOfCard(f) ?? momentFromParsed(p.tag, f));
  }
  presentMoment(t, momentFromParsed(p.tag, f));
}

/** The model stays silent: the stall line (if one was shown) and a weak local card (or one found by likeness) go away, the reason is logged. */
function momentSkip(t: Turn, why: string, rowType: "moment.skip" | "moment.drop" = "moment.skip", extra: Record<string, unknown> = {}) {
  t.mskip = true;
  clearTimeout(t.stallTimer);
  if (t.shown?.id === t.stallId) {
    emitCard({ ...t.shown, withdraw: true });
    commitStallGone(t);
    log.write("events", { type: "withdraw", turnId: t.id, why: "stall-then-skip" });
    t.shown = undefined;
  }
  if ((t.weak || t.likeBank) && t.shown?.badge === "bank" && t.shown.turnId === t.id) {
    emitCard({ ...t.shown, withdraw: true });
    if (st.q.prepared === t.r.text) st.q.prepared = "";
    log.write("events", { type: "withdraw", turnId: t.id, why: "haiku-skip" });
  }
  logMomentRow(rowType, t.id, "direct", why, { latencyMs: Date.now() - Number(t.lat.reqAt), ...extra });
}

/** The line opens with the name of another person of the call ("Dana, can you ..."): a stall line under it would speak for the user to nobody. */
function askedOfSomeoneElse(t: Turn): boolean {
  const roster = st.m.mem.roster;
  const others = roster.filter((p) => p.side !== "me").map((p) => p.name);
  const me = [...nameWords(), ...roster.filter((p) => p.side === "me").map((p) => p.name)];
  return [t.r.text, t.asked ?? ""].some((s) => addressedElsewhere(s, others, me)); // the name can stand in the first piece
}

/** The card is out: it becomes history under the id it was written with. A card that quiet mode hid does not. */
const admit = (d: Admission, out: Emitted) => {
  if (out.visible) d.commit(out.id);
};

/** One verdict with its value and aim is known: scheduler, guards, then the card. */
function presentMoment(t: Turn, m0: Moment) {
  let m = m0;
  t.mshown = m;
  if (t.ac.signal.aborted || t.mid !== st.m.direct) return momentSkip(t, "stale-turn", "moment.drop", { tag: m.tag }); // a newer question owns the screen
  if (!fresh(t) && t.shown?.id !== t.stallId) return momentSkip(t, "stale-answer", "moment.drop", { tag: m.tag });
  const text = m.tag !== "BANK" && m.tag !== "STALL";
  const overrides = m.tag === "ANS" || m.tag === "REPLY";
  const kindForBank = m.tag === "BANK" ? "BANK" : overrides ? "ANS" : m.tag === "STALL" ? "STALL" : "NOTE";
  if (t.hit && !modelMayOverrideBank(t.hit.card.id, { kind: kindForBank, bankId: m.bankId })) {
    clearTimeout(t.stallTimer);
    log.write("events", { type: "stall-tier.kept", turnId: t.id, tag: m.tag, bank: t.hit.card.id });
    t.lat.tag = `${t.lat.tag} (ignored: ${t.hit.card.id} stays)`;
    return;
  }
  if (t.noAgency && (m.tag === "STALL" || m.tag === "BANK")) {
    log.write("events", { type: "agency.gated", turnId: t.id, kind: askKind(), tag: m.tag, model: true });
    return momentSkip(t, "agency-gated", "moment.drop", { tag: m.tag });
  }
  if (m.tag === "ANS" && !t.allowAns) {
    m = { ...m, tag: "STALL", stall: "other" };
    t.lat.tag = "STALL (ans-off)";
    log.write("events", { type: "ans.suppressed", turnId: t.id, rung: sup.rung });
  }
  // One other voice, a sure answer, no name in front: it is for the user, whatever AIM says.
  const oneVoice = speakers.count === 1 && st.m.mem.roster.filter((p) => p.side !== "me").length <= 1;
  if (m.aim === "other" && m.tag === "ANS" && m.conf === "high" && oneVoice && !vocativeOf(t.r.text) && !vocativeOf(t.asked ?? "")) {
    m = { ...m, aim: "unclear" };
    log.write("events", { type: "aim.unclear", turnId: t.id });
  }
  const d = decideMoment(m, {
    source: "direct",
    turnId: t.mid!,
    cardId: m.tag === "BANK" ? `${t.id}-bank2` : `${t.id}-m`,
    lineAt: t.speechEnd,
    hint: "strong",
    asked: t.asked ?? t.r.text,
    answered: !!t.shown && t.shown.id !== t.stallId && t.shownVisible && !(t.weak && t.shown.badge === "bank"),
  });
  if (d.action === "drop") return momentSkip(t, d.reason, "moment.drop", { tag: m.tag, value: m.value, aim: m.aim });
  const chip = d.action === "chip";
  const place = placementOf(d);
  if (chip) logMomentRow("moment.chip", t.id, "direct", d.reason, { tag: m.tag, value: m.value });
  clearTimeout(t.stallTimer);

  if (m.tag === "BANK") {
    const card = resolveBankId(m.bankId, bank, t.lang);
    if (card && t.hit?.card.id === card.id && t.shown && t.shownVisible && t.shown.placement !== "chip") {
      d.commit(t.shown.id); // the model agrees with the card on screen
      return;
    } // agreed, but it was hidden or only a chip: it goes out again as the answer
    if (!card) return momentSkip(t, "unknown-bank-id", "moment.drop", { bankId: m.bankId });
    const keep = chip && !!t.shown && !(t.weak && t.shown.badge === "bank"); // the readable card stays beside a guess
    if (!keep && (t.shown?.badge === "bank" || t.shown?.id === t.stallId)) emitCard({ ...t.shown, withdraw: true });
    const next = bankMomentCard(card, m, { id: `${t.id}-bank2`, turnId: t.id, question: t.r.text, ctx: t.ctxRec, place });
    if (chip) next.dim = true;
    const out = emitCard(next);
    if (!keep) {
      t.shown = next;
      t.shownVisible = out.visible;
    }
    admit(d, out);
    t.lat.bankAt ??= Date.now();
    t.lat.cardAt = Date.now();
    if (out.visible) st.q.bankShownAt.set(card.id, Date.now()); // a hidden card does not count as said
    return;
  }
  if (m.tag === "STALL") {
    // The setting that turns stall lines off hides the general one, not the one for a price, a date or a promise: the user would see nothing at all.
    const asks = commitKind(m.stall, t.asked ?? t.r.text);
    const commits = !interview && !askedOfSomeoneElse(t) && commitStallDue(asks);
    if (!t.shown && (!t.noStall || commits) && fresh(t)) {
      t.shown = {
        ...momentCard({ ...m, say: commitSay(asks, t.lang ?? "he") }, { id: t.stallId, turnId: t.id, question: t.r.text, ctx: t.ctxRec, place }),
        badge: "stall",
      };
      const out = emitCard(t.shown);
      t.shownVisible = out.visible;
      if (t.noStall && t.shownVisible) commitStallShown((t.commit = asks));
      admit(d, out);
      t.lat.stallAt = Date.now();
    } else if (t.shown?.id === t.stallId && t.shownVisible)
      d.commit(t.stallId); // the line is already up
    else if (!t.shown) logMomentRow("moment.drop", t.id, "direct", fresh(t) ? "stall-off" : "stale-answer", { tag: m.tag, stall: asks });
    return;
  }
  // A text card. ANS and REPLY are lines the user may say aloud: they pass the guards (price, date, promise) and the language check.
  // Both must hold. The line before it can name the subject ("The premium plan is $180. Correct?"), but it never vouches for a figure about something
  // else ("We pay for hosting. And design?").
  const alone = sayAllowed(m, t.r.text, undefined, t.asked);
  const ok = alone.ok && t.asked && t.asked !== t.r.text ? sayAllowed(m, t.asked) : alone;
  if (!ok.ok) {
    log.write("events", { type: ok.why!.startsWith("guard") ? "guard" : "reflex.discard", turnId: t.id, rule: ok.why, why: ok.why });
    if (ok.why!.startsWith("guard") && !t.noStall) {
      // A blocked answer on a customer call becomes the stall line (as in the old path), unless the question opens with another person's name or a card is already up.
      if (t.shown?.id !== t.stallId && !t.shown && !t.mcard && fresh(t) && !askedOfSomeoneElse(t)) {
        t.shown = stallCardFor(t);
        const out = emitCard(t.shown);
        if (out.visible) d.commit(out.id, { tag: "STALL", say: t.shown.say, bankId: undefined });
        t.lat.stallAt = Date.now();
      }
      return;
    }
    momentSkip(t, ok.why!, "moment.drop", { tag: m.tag });
    return t.onBlocked?.();
  }
  if (!chip && t.shown?.id === t.stallId && text && overrides) emitCard({ ...t.shown, withdraw: true }); // the real answer replaces the "buy time" line (never both)
  const beside = chip && !!t.shown && !(t.weak && t.shown.badge === "bank"); // a guess is a chip beside the readable card, not instead of it
  if (!beside && overrides && t.shown?.badge === "bank" && t.shown.turnId === t.id && !(t.hit && STALL_TIER.has(t.hit.card.id))) {
    emitCard({ ...t.shown, withdraw: true }); // the model card replaces the local card
    log.write("events", { type: "withdraw", turnId: t.id, why: "model-card-replaces" });
  }
  if (m.tag === "ANS" || m.tag === "REPLY") logEvidence(t.id, m.say, t.r.text);
  const card = momentCard(m, {
    direct: true,
    id: `${t.id}-m`,
    turnId: t.id,
    question: t.r.text,
    ctx: t.ctxRec,
    dim: chip || meSpokeSince(t) || undefined,
    place,
  });
  if (overrides && !beside) t.shown = card;
  t.mcard = card;
  if (!t.lat.firstWordAt) t.lat.firstWordAt = Date.now();
  admit(d, emitCard(card));
  t.lat.cardAt = Date.now();
}

/** The reply is complete: book the cost, mark the model healthy, judge a bad reply, and upsert the card with its WHY and MORE lines. */
function onMomentDone(t: Turn, done: MomentDone) {
  if (t.ac.signal.aborted) return;
  const noCard = done.truncated && !t.mshown && done.moment.tag === "BANK" && !resolveBankId(done.moment.bankId, bank, t.lang);
  const below = (done.errors.length && done.moment.tag === "SKIP") || noCard ? replyBelowRemark(done.text, done.truncated) : undefined;
  const d = below ? { ...done, moment: below, errors: [], truncated: false } : done;
  clearTimeout(t.stallTimer);
  bookMomentUsage("moment", t.id, d, t.ctxRec);
  noteMomentOk(d.model);
  log.write("events", { type: "reflex.raw", turnId: t.id, text: d.text });
  t.lat.doneAt = Date.now();
  const bad = d.errors.length > 0 && d.moment.tag === "SKIP";
  const cutOff = d.truncated && !t.mshown && d.moment.tag !== "SKIP";
  if (bad || cutOff) {
    // Garbage, an empty reply or a cut-off one: a failed call. The old rule applies: a stall line when none is up, and the failure counts.
    logMomentRow("moment.invalid", t.id, "direct", cutOff ? "truncated" : (d.errors[0]?.reason ?? "invalid"), { sample: d.errors[0]?.sample });
    t.modelIgnored = true;
    showStallOrError(t, cutOff ? "truncated" : "garbage");
    countReflexFailure(new ProviderError("unknown", "moment", "unusable reply"));
    recordLatency(t.lat);
    return;
  }
  if (!t.mshown && !t.mskip) {
    if (d.moment.tag === "SKIP") momentSkip(t, d.moment.why || "model-skip");
    else
      onMomentPartial(
        t,
        { tag: { tag: d.moment.tag, bankId: d.moment.bankId, stall: d.moment.stall }, fields: d.moment, sayComplete: true, moment: d.moment, errors: [] },
        true,
      );
  }
  if (t.mcard && t.mshown) {
    // WHY and MORE come after the say-line: the same card id, updated.
    const fin = {
      ...t.mshown,
      why: d.moment.why,
      more: d.moment.more,
      ref: d.moment.ref ?? t.mshown.ref,
      ...((d.moment.label ?? t.mshown.label) ? { label: d.moment.label ?? t.mshown.label } : {}),
      ...((d.moment.about ?? t.mshown.about) ? { about: d.moment.about ?? t.mshown.about } : {}),
      ...((d.moment.val ?? t.mshown.val) ? { val: d.moment.val ?? t.mshown.val } : {}),
      ...((t.mshown.conf ?? d.moment.conf) ? { conf: t.mshown.conf ?? d.moment.conf } : {}),
    };
    const up = {
      ...momentCard(fin, { direct: true, id: t.mcard.id, turnId: t.id, question: t.r.text, ctx: t.ctxRec, dim: t.mcard.dim, done: true, place: t.mcard }),
      say: t.mcard.say,
      at: t.mcard.at,
    };
    t.mcard = up;
    if (t.shown?.id === up.id) t.shown = up;
    emitCard(up);
  }
  recordLatency(t.lat);
}
