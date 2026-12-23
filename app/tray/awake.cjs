// Windows: keep the screen and the computer awake while a call is live (macOS does it in the engine, with caffeinate).
/**
 * o: { powerSaveBlocker (Electron's), platform, allowed(): Promise<boolean> (the setting system.caffeinate) }.
 * Returns (live) => void: call it on every state change.
 */
function createKeepAwake(o) {
  let wanted = false,
    id = null;
  return (live) => {
    if (o.platform !== "win32" || live === wanted) return;
    wanted = live;
    if (!live) {
      if (id !== null) o.powerSaveBlocker.stop(id);
      id = null;
      return;
    }
    Promise.resolve(o.allowed())
      .catch(() => true)
      .then((ok) => {
        if (ok && wanted && id === null) id = o.powerSaveBlocker.start("prevent-display-sleep");
      });
  };
}
module.exports = { createKeepAwake };
