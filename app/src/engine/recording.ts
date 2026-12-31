// Saving the sound of this call (audio.record.enabled, or the switch in the call panel). On unless the user turned it off (then only the transcript is kept). Live calls only: a replay or a
// practice call has nothing to save. The sound is taken before the echo gate, so the file holds what the microphone really heard.
import { CallRecorder } from "../recorder.ts";
import { freeBytes } from "../diskspace.ts";
import { eventError } from "../errtext.ts";
import { ht } from "../htext.ts";
import type { Channel, SttResult } from "../providers/stt/types.ts";
import { CALLS } from "../env.ts";
import { fileArg, log, PHONE, S, UI_LANG } from "./boot.ts";
import { stops } from "./lifecycle.ts";
import { health, healthClear, status } from "./out.ts";
import { st } from "./state.ts";

let rec: CallRecorder | undefined;
let want = S.audio.record.enabled;
let broken = false; // it stopped by itself: the switch cannot bring it back in this call

/** Tells the app window, the menu bar and (through call.json) the answer window whether sound is being saved. */
function show() {
  const on = !!rec?.on;
  log.update({ recording: on });
  status("recording", { on, broken });
}

/** Listening started: start saving when it is wanted. */
export function startRecording() {
  if (fileArg || broken || !want || st.call.shuttingDown || !st.call.consented) return;
  if (rec) rec.resume();
  else {
    rec = new CallRecorder({
      dir: log.dir,
      oneSide: PHONE,
      free: () => freeBytes(CALLS),
      onStop: (why, e) => {
        broken = true;
        log.write("events", { type: "recording.stopped", why, ...(e ? { error: eventError(e) } : {}) });
        health("recording", "amber", ht(UI_LANG, why === "space" ? "rec.space" : "rec.error"));
        show();
      },
    });
    const r = rec;
    stops.push(() => r.close());
    void r.start();
  }
  if (broken) return; // it could not start and has said so
  log.write("events", { type: "recording", on: true });
  show();
}

/** The switch in the call panel. Off keeps what was saved so far; the user deletes it on the call's page. */
export function setRecording(on: boolean) {
  if (fileArg || on === want) return;
  want = on;
  if (on) return startRecording();
  healthClear("recording");
  if (!rec?.on) return;
  rec.pause();
  log.write("events", { type: "recording", on: false });
  show();
}

/** One chunk of raw sound. Does nothing when nothing is saved. */
export const recordChunk = (ch: Channel, b: Buffer) => rec?.push(ch, b);

/** `{ audioAt }` = where this line starts in the recording, in seconds. Empty when that moment was not saved. */
export function audioPos(r: SttResult): { audioAt?: number } {
  if (!rec) return {};
  const first = r.words?.[0],
    last = r.words?.at(-1);
  const end = r.speechEndWall ?? r.arrivedAt - 400; // no exact end: a final comes about this long after the last word
  const at = rec.at(end - (first && last ? Math.max(0, last.end - first.start) * 1000 : 0));
  return at === undefined ? {} : { audioAt: at };
}
