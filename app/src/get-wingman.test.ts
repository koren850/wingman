// get-wingman.sh, the one-line installer for a Mac: every way it may stop leaves the installed app as it was. The Mac tools and GitHub are
// stand-ins on PATH, so this runs anywhere. The real run is the "one-line installer" job in ci.yml, on a Mac.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "./env.ts";
import { BASH } from "./test-platform.ts";

const SCRIPT = join(ROOT, "..", "get-wingman.sh");
const DMG = "a disk image";
const SHA = createHash("sha256").update(DMG).digest("hex");

/** Each stand-in reads its answers from the environment (T_...). An "app" is a folder with an id and a version file. */
const FAKES: Record<string, string> = {
  uname: `echo "\${T_OS:-Darwin}"`,
  sysctl: `echo "\${T_ARM:-1}"`,
  sw_vers: `echo "\${T_MACOS:-15.1}"`,
  // Closed at the first question, and open at the second one when T_OPENED_LATER is set.
  pgrep: `[ -n "\${T_RUNNING:-}" ] && exit 0; [ -n "\${T_OPENED_LATER:-}" ] || exit 1; [ -e "$T_DIR/asked" ] && exit 0; touch "$T_DIR/asked"; exit 1`,
  curl: `out=; for a; do [ "$prev" = --output ] && out="$a"; prev="$a"; url="$a"; done
echo "$url" >>"$T_DIR/urls"
[ -n "\${T_OFFLINE:-}" ] && exit 7
case "$url" in
  */releases/latest) printf %s "https://github.com/koren850/wingman/releases/tag/\${T_TAG:-v1.2.3}" ;;
  */SHA256SUMS.txt) printf '%s  Wingman-1.2.3-arm64.dmg\\n%s  Wingman-Setup-1.2.3-x64.exe\\n' "\${T_SHA:-${SHA}}" "${"0".repeat(64)}" >"$out" ;;
  *) [ -n "\${T_FLAKY:-}" ] && [ "$(grep -c dmg "$T_DIR/urls")" -lt 3 ] && exit 56; [ -n "\${T_NO_DMG:-}" ] && exit 22; printf %s "${DMG}" >"$out" ;;
esac`,
  hdiutil: `[ "$1" != info ] || { cat "$T_DIR/image" 2>/dev/null; exit 0; }
echo "$1" >>"$T_DIR/hdiutil"; [ "$1" = attach ] || { [ "$2" = /dev/disk9 ] && rm "$T_DIR/image"; exit; }
for f; do :; done; printf 'image-path : /private%s\\n/dev/disk9\\tscheme\\n/dev/disk9s1\\tApple_HFS\\n' "$f" >"$T_DIR/image"
for a; do [ "$prev" = -mountpoint ] && m="$a"; prev="$a"; done
mkdir -p "$m/Wingman.app/Contents/MacOS"; echo com.wingman.app >"$m/Wingman.app/id"; echo "\${T_INSIDE:-1.2.3}" >"$m/Wingman.app/version"
printf '#!/bin/sh\\nexit %s\\n' "\${T_SMOKE:-0}" >"$m/Wingman.app/Contents/MacOS/Wingman"; chmod +x "$m/Wingman.app/Contents/MacOS/Wingman"`,
  sleep: ``,
  df: `echo head; echo "disk 1 1 \${T_FREE:-9000000} 1% /"`,
  ditto: `cp -R "$1" "$2"`,
  plutil: `for f; do :; done; d="\${f%/Contents/Info.plist}"; case "$2" in CFBundleIdentifier) cat "$d/id" ;; *) cat "$d/version" ;; esac`,
  codesign: `exit "\${T_SEAL:-0}"`,
  shasum: `for f; do :; done; exec node -e 'console.log(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex") + "  x")' "$f"`,
  xattr: `exit 1`,
  sudo: `touch "$T_DIR/sudo"; exit 1`,
  open: `echo "$1" >"$T_DIR/opened"`,
  // The move into place fails when asked to; every other move is real.
  mv: `case "\${T_NO_MOVE:-}$1" in 1*.Wingman-install-*) exit 1 ;; esac; exec /bin/mv "$@"`,
};

function run(env: Record<string, string> = {}, old: string | null = null, part = 1) {
  const dir = mkdtempSync(join(tmpdir(), "wm-get-"));
  const [bin, apps, temp] = ["bin", "Applications", "tmp"].map((n) => join(dir, n));
  for (const d of [bin, apps, temp]) mkdirSync(d);
  for (const [name, body] of Object.entries(FAKES)) writeFileSync(join(bin, name), `#!/bin/bash\nprev=\n${body}\n`, { mode: 0o755 });
  const app = join(apps, "Wingman.app");
  if (old) {
    mkdirSync(app);
    writeFileSync(join(app, "id"), old);
    writeFileSync(join(app, "version"), "0.0.1");
  }
  const bytes = Math.floor(statSync(SCRIPT).size * part);
  // As in `curl ... | bash`; a part below 1 is a download that was cut off.
  const r = spawnSync("bash", ["-c", 'head -c "$1" "$2" | bash', "-", String(bytes), SCRIPT], {
    encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, TMPDIR: temp, WINGMAN_APPS_DIR: apps, T_DIR: dir, ...env },
  });
  assert.ok(!existsSync(join(dir, "sudo")), "the installer never asks for the administrator password");
  const lines = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8").trim().split("\n") : []);
  return {
    status: r.status,
    out: r.stdout + r.stderr,
    version: existsSync(app) ? readFileSync(join(app, "version"), "utf8").trim() : "",
    left: [...readdirSync(apps).filter((n) => n !== "Wingman.app"), ...readdirSync(temp)], // nothing may stay behind
    urls: lines("urls"),
    disk: lines("hdiutil"),
    imageOpen: existsSync(join(dir, "image")),
    opened: lines("opened")[0] === app,
  };
}

test("get-wingman.sh: installs the newest release, opens it and leaves nothing behind", BASH, () => {
  const r = run();
  assert.equal(r.status, 0, r.out);
  assert.equal(r.version, "1.2.3");
  assert.ok(r.opened);
  assert.deepEqual(r.left, []);
  assert.deepEqual(r.disk, ["attach", "detach"]);
  const base = "https://github.com/koren850/wingman/releases";
  assert.deepEqual(r.urls, [`${base}/latest`, `${base}/download/v1.2.3/SHA256SUMS.txt`, `${base}/download/v1.2.3/Wingman-1.2.3-arm64.dmg`]);
  assert.doesNotMatch(r.out, /microphone/);
});

test("get-wingman.sh: replaces an older Wingman, and says that macOS may ask for permissions again", BASH, () => {
  const r = run({}, "com.wingman.app");
  assert.equal(r.status, 0, r.out);
  assert.equal(r.version, "1.2.3");
  assert.deepEqual(r.left, []);
  assert.match(r.out, /microphone/);
});

test("get-wingman.sh: a connection that drops twice does not stop it", BASH, () => {
  const r = run({ T_FLAKY: "1" });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.version, "1.2.3");
});

test("get-wingman.sh: whatever stops it, the old app stays, nothing opens and nothing is left behind", BASH, () => {
  const cases: [Record<string, string>, RegExp][] = [
    [{ T_OS: "Linux" }, /for a Mac/],
    [{ T_ARM: "0" }, /Apple Silicon/],
    [{ T_MACOS: "14.1.2" }, /14\.2 or newer/],
    [{ T_MACOS: "14" }, /14\.2 or newer/],
    [{ T_RUNNING: "1" }, /Wingman is open/],
    [{ T_OPENED_LATER: "1" }, /Wingman is open/],
    [{ T_OFFLINE: "1" }, /GitHub could not be reached/],
    [{ T_FREE: "20000" }, /not enough free space/],
    [{ T_TAG: "releases" }, /No released version/],
    [{ T_SHA: "f".repeat(64) }, /not the file on the release page/],
    [{ T_SHA: "none" }, /no checksum/],
    [{ T_NO_DMG: "1" }, /download stopped/],
    [{ T_INSIDE: "1.2.2" }, /another app or version/],
    [{ T_SEAL: "1" }, /damaged/],
    [{ T_SMOKE: "1" }, /does not start on this Mac/],
    [{ T_NO_MOVE: "1" }, /could not be moved/],
  ];
  for (const [env, why] of cases) {
    const r = run(env, "com.wingman.app");
    const at = JSON.stringify(env);
    assert.equal(r.status, 1, at);
    assert.match(r.out, why, at);
    assert.equal(r.version, "0.0.1", at);
    assert.equal(r.opened, false, at);
    assert.deepEqual(r.left, [], at);
    assert.equal(r.imageOpen, false, at);
  }
});

test("get-wingman.sh: leaves a different app with the same name alone", BASH, () => {
  const r = run({}, "com.example.other");
  assert.equal(r.status, 1);
  assert.match(r.out, /different app/);
  assert.equal(r.version, "0.0.1");
});

test("get-wingman.sh: a script that was cut off in the download does nothing", BASH, () => {
  for (const part of [0.3, 0.6, 0.95]) {
    const r = run({}, "com.wingman.app", part);
    assert.equal(r.version, "0.0.1");
    assert.deepEqual(r.urls, []);
  }
});

const NO_APPLICATIONS = { skip: (process.platform === "win32" || existsSync("/Applications")) && "would use the real /Applications" } as const;
test("get-wingman.sh: a user who may not write to /Applications gets the app in their own Applications folder", NO_APPLICATIONS, () => {
  const r = run({ WINGMAN_APPS_DIR: "" }); // the test's home folder holds the stand-in Applications folder
  assert.equal(r.status, 0, r.out);
  assert.equal(r.version, "1.2.3");
  assert.ok(r.opened);
});

test("get-wingman.sh: the guides give the same command", BASH, () => {
  const line = "curl -fsSL https://raw.githubusercontent.com/koren850/wingman/main/get-wingman.sh | bash";
  for (const f of ["README.md", "docs/GETTING-STARTED.md"]) assert.ok(readFileSync(join(ROOT, "..", f), "utf8").includes(line), f);
});
