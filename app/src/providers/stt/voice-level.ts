// Is there a voice in this piece of sound? For the stall guard of deepgram.ts, which ends a sentence when the voice has stopped.
// A fixed limit cut quiet speakers: at -35 dB the soft parts of their words fell below it, and a sentence came back in two or three pieces
// (measured with real Deepgram on 31 Dec 2026). So the limit follows the voice, and stays above the noise of the room.

/** A sound this loud (peak, of 32768) is a voice for everyone. */
const LOUD = 1500;
/** Below this there is no voice: the rounding noise of an empty channel. */
const FLOOR = 60;
/** Next to the loudest sound of the last seconds, this much is still a voice. */
const OF_VOICE = 0.1;
const OF_NOISE = 2;
const VOICE_HALF_MS = 2000; // the memory of the loudest sound halves in this time: a quiet speaker can follow a loud one
const NOISE_DOUBLE_MS = 3000; // the noise estimate drops at once to the quietest sound, and rises slowly

export class VoiceLevel {
  private loudest = 0;
  private noise = 100; // a guess, until the first pause shows the room
  /** `peak` of the next `ms` of sound. True = a voice. */
  hears(peak: number, ms: number): boolean {
    this.loudest = Math.max(peak, this.loudest * 0.5 ** (ms / VOICE_HALF_MS));
    this.noise = Math.min(Math.max(1, peak), this.noise * 2 ** (ms / NOISE_DOUBLE_MS));
    return peak >= Math.max(FLOOR, Math.min(LOUD, Math.max(this.loudest * OF_VOICE, this.noise * OF_NOISE)));
  }
}
