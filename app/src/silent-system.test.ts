// A system tap that only ever delivered silence names the permission (amber); once any sound was heard, the calm line stays.
import { setupEngine } from "./testkit/engine-inproc.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

test("only zero frames from the system while the user talks: the permission bar, within a minute", async () => {
  const e = await setupEngine({ "audio.system.source": "audiotee" });
  after(() => e.stop());
  process.env.WINGMAN_CALL_APP = "none"; // no real process listing
  const { startTapWatchdog, stopTapWatchdog } = await import("./engine/watchdogs.ts");
  const { st } = await import("./engine/state.ts");
  const { transition } = await import("./engine/phase.ts");
  transition("live", { liveAt: Date.now() });
  st.call.consented = true;
  const run = async (heardOnce: boolean) => {
    const sys = new EventEmitter();
    st.voice.themSoundSeen = false;
    st.voice.lastThemSound = Date.now();
    startTapWatchdog(sys as never, 600_000);
    if (heardOnce) sys.emit("pcm", Buffer.from(new Int16Array(160).fill(9000).buffer));
    const from = e.rows.length;
    for (let i = 0; i < 30; i++) {
      sys.emit("pcm", Buffer.alloc(320));
      st.voice.lastMeVoiced = Date.now();
      await e.vc.advance(2000);
    }
    stopTapWatchdog();
    return e.rows.slice(from).filter((r) => (r.id === "health-sys-silent" || r.id === "health-only-you") && !r.clear);
  };
  const never = await run(false);
  assert.deepEqual(
    never.map((r) => [r.id, r.level]),
    [process.platform === "darwin" ? ["health-sys-silent", "amber"] : ["health-only-you", "info"]],
  );
  const heard = await run(true);
  assert.deepEqual(
    heard.map((r) => r.id),
    ["health-only-you"],
  );
});
