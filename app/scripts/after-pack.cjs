"use strict";
// electron-builder afterPack hook: turns off the Electron fuses the security notes rely on (RunAsNode, NODE_OPTIONS, --inspect), then,
// for an unsigned macOS build, signs the app ad hoc. The fuses change the Electron binary, so this runs BEFORE any signature (ours or electron-builder's).
// Windows: only the fuses (the .exe is not signed). Linux has no packaged app.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

/** What to do for an electron-builder platform name: the file to flip fuses in and whether to sign ad hoc. Pure, so it is unit-tested. */
function planFor(platformName, appOutDir, productFilename, env = process.env, join = path.join) {
  if (platformName === "darwin") return { target: join(appOutDir, `${productFilename}.app`), adHoc: env.WINGMAN_SIGN !== "1" };
  if (platformName === "windows" || platformName === "win32") return { target: join(appOutDir, `${productFilename}.exe`), adHoc: false };
  return null;
}

/** Usage texts that Electron's own Info.plist carries but Wingman never uses (no camera, no Bluetooth device access). They are removed from the packaged app. */
const UNUSED_PLIST_KEYS = ["NSCameraUsageDescription", "NSBluetoothAlwaysUsageDescription", "NSBluetoothPeripheralUsageDescription"];

/** The Info.plist files of a packaged .app: the app itself and its helper apps. Pure. */
function plistPaths(appPath, helperNames = ["", " (GPU)", " (Plugin)", " (Renderer)"], join = path.join) {
  const base = path.basename(appPath, ".app");
  return [
    join(appPath, "Contents", "Info.plist"),
    ...helperNames.map((h) => join(appPath, "Contents", "Frameworks", `${base} Helper${h}.app`, "Contents", "Info.plist")),
  ];
}

/** Removes the unused usage texts with plutil. A missing file or key is fine. */
function stripUnusedPlistKeys(appPath) {
  for (const f of plistPaths(appPath))
    for (const k of UNUSED_PLIST_KEYS) {
      try {
        execFileSync("plutil", ["-remove", k, f], { stdio: "ignore" });
      } catch {
        /* the file or the key is not there */
      }
    }
}

/** The license files of Electron and Chromium. electron-builder puts them next to the Windows .exe but leaves them out of a macOS app. */
const ELECTRON_LICENSES = { LICENSE: "LICENSE.electron.txt", "LICENSES.chromium.html": "LICENSES.chromium.html" };
function copyElectronLicenses(appPath, electronDist = path.join(__dirname, "..", "node_modules", "electron", "dist")) {
  for (const [from, to] of Object.entries(ELECTRON_LICENSES)) fs.copyFileSync(path.join(electronDist, from), path.join(appPath, "Contents", "Resources", to));
}

exports.copyElectronLicenses = copyElectronLicenses;
exports.planFor = planFor;
exports.UNUSED_PLIST_KEYS = UNUSED_PLIST_KEYS;
exports.plistPaths = plistPaths;
exports.stripUnusedPlistKeys = stripUnusedPlistKeys;
exports.default = async function afterPack(context) {
  const plan = planFor(context.electronPlatformName, context.appOutDir, context.packager.appInfo.productFilename);
  if (!plan) return;
  const out = execFileSync(process.execPath, [path.join(__dirname, "set-fuses.cjs"), plan.target], { encoding: "utf8" });
  process.stdout.write(`  • ${out.trim()}\n`);
  if (context.electronPlatformName === "darwin") {
    // before any signature
    stripUnusedPlistKeys(plan.target);
    copyElectronLicenses(plan.target);
  }
  if (!plan.adHoc) return; // Windows: nothing to sign. macOS with WINGMAN_SIGN=1: electron-builder signs next, with the Developer ID certificate
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", plan.target], { stdio: "inherit" });
  process.stdout.write("  • ad hoc signed (unsigned build: macOS asks to confirm the first start)\n");
};
