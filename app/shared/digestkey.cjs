"use strict";
// What a meeting's digest.json was made from: the plan as the engine reads it (brief.yaml) and its background files. Prepare stores the key in
// the digest; a digest whose key no longer matches is out of date and is not used. A digest without a key (0.0.2, `wingman digest --out`) is used.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const FILE_RE = /^a[0-9a-z]{6,12}(__.{1,80}\.txt|\.theirs)$/; // the files, and whose they are

// The kind of call is a choice about the call, not something Prepare read: picking it later must not throw the digest away.
const KIND_NOTE = /"Call kind: [^"\\\n]*"(?:,\s*)?/;

/** @param {string} briefText @param {string} filesDir */
function inputsKey(briefText, filesDir) {
  const h = createHash("sha256").update(briefText.replace(KIND_NOTE, ""));
  let names = [];
  try {
    names = fs
      .readdirSync(filesDir)
      .filter((n) => FILE_RE.test(n))
      .sort();
  } catch {
    /* no files */
  }
  for (const n of names) h.update("\0" + n + "\0").update(fs.readFileSync(path.join(filesDir, n)));
  return h.digest("hex").slice(0, 32);
}

/** The key of what lies next to a digest.json now. */
function keyNear(digestFile) {
  const dir = path.dirname(digestFile);
  let brief = "";
  try {
    brief = fs.readFileSync(path.join(dir, "brief.yaml"), "utf8");
  } catch {
    /* no brief */
  }
  return inputsKey(brief, path.join(dir, "files"));
}

/** True when the parsed digest names inputs that are not the ones there now. */
const isStale = (json, key) => typeof json?.inputs === "string" && json.inputs !== key;

module.exports = { inputsKey, keyNear, isStale };
