// Which call the answer window shows. The engine announces its call id as the first row on the private pipe ({type:"call", id}), and that id wins.
// calls/latest is only the fallback (a window opened alone with `pnpm overlay`, or no pipe): the link can be missing on Windows, or be left from an older call.
const fs = require("node:fs");
const path = require("node:path");

const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** Start time (epoch ms) inside a call id. */
const startedAt = (id) => [...id.slice(0, 10)].reduce((t, c) => t * 32 + B32.indexOf(c), 0);

/**
 * `since`: when the launcher started (epoch ms). A link to a call that began before that is a leftover and is not followed. 0 = follow any.
 * @param {{ calls: string, since?: number }} o
 */
function createFollow({ calls, since = 0 }) {
  let id = "";
  return {
    /** Takes a pipe row; true when it was the announcement (it is not a card, whether or not its id is valid). */
    row(r) {
      if (!r || r.type !== "call") return false;
      if (typeof r.id === "string" && ULID.test(r.id)) id = r.id;
      return true;
    },
    /** The folder of the call to show, or undefined when there is none yet. */
    dir() {
      try {
        if (id) return fs.realpathSync(path.join(calls, id));
        const dir = fs.realpathSync(path.join(calls, "latest"));
        const name = path.basename(dir);
        return since && ULID.test(name) && startedAt(name) < since ? undefined : dir;
      } catch {
        return undefined;
      }
    },
  };
}

module.exports = { createFollow, startedAt };
