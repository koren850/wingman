#!/bin/bash
# Installs or updates the Wingman app on a Mac from the newest GitHub release. Nothing else is needed: no Node, no git, no sudo.
#
#   curl -fsSL https://raw.githubusercontent.com/koren850/wingman/main/get-wingman.sh | bash
#
# (install.sh is a different script: it builds the app from the source code, for developers.)
#
# What it does: checks this Mac, downloads the .dmg of the newest release, compares it with the SHA256SUMS.txt of that release, checks the app
# inside (its name, version, signature seal and its own install check), puts it in Applications and opens it. The old app is replaced only
# after every check passed, and comes back if the replacing fails. It never closes a running Wingman, because a call may be on.
# Calls, meetings, keys and settings are kept in other folders and are not touched.
#
# The app is not signed by a known Apple developer. macOS asks about such an app when a browser downloaded it; a file that curl downloads has
# no "downloaded" mark, so the app opens normally. The checksum shows that the file is the one on the release page, not who put it there.
#
# WINGMAN_APPS_DIR=<folder> installs somewhere else than /Applications.
set -uo pipefail

REPO="https://github.com/koren850/wingman"
WORK=""; IMAGE=""; STAGED=""; OLD=""; DEST=""

say() { printf '%s\n' "$*"; }
die() { printf '\nWingman was not installed. %s\n' "$1" >&2; exit 1; }

# By its device, not by its folder: an image can be open without being mounted, when opening it was stopped.
close_image() {
  local disk
  [ -n "$IMAGE" ] || return 0
  disk="$(hdiutil info | awk -v f="$IMAGE" '/^image-path/ { hit = index($0, f) } hit && /^\/dev\/disk/ { print $1; exit }')"
  [ -z "$disk" ] || hdiutil detach "$disk" -force >/dev/null 2>&1
  IMAGE=""
}

cleanup() {
  trap '' INT TERM HUP # a second Ctrl+C must not stop the cleaning
  close_image
  # Stopped half way through the swap: the old app goes back, or it is deleted when the new one is already in its place.
  if [ -n "$OLD" ] && [ -e "$OLD" ]; then
    if [ -e "$DEST" ]; then rm -rf "$OLD"; else mv "$OLD" "$DEST"; fi
  fi
  [ -n "$STAGED" ] && rm -rf "$STAGED"
  [ -n "$WORK" ] && rm -rf "$WORK"
  return 0
}

# Not curl's own --retry: with it, the curl of macOS 27 reports success when no connection was possible.
fetch() {
  local try
  for try in 1 2 3; do
    curl --fail --location --proto '=https' --proto-redir '=https' --connect-timeout 20 "$@" && return 0
    [ "$try" = 3 ] || sleep 2
  done
  return 1
}
plist() { plutil -extract "$2" raw -o - "$1/Contents/Info.plist" 2>/dev/null; }
running() { pgrep -f '/Wingman\.app/Contents/MacOS/Wingman' >/dev/null 2>&1; }
stop_if_running() {
  if running; then
    die "Wingman is open. If you are in a call, finish it first. Then press the Wingman icon in the menu bar, choose Quit, and run this again."
  fi
}

check_mac() {
  local os major minor
  [ "$(uname -s)" = Darwin ] || die "This installer is for a Mac. For Windows, see $REPO/releases/latest"
  # Not uname -m: a Terminal that runs under Rosetta says x86_64 on Apple Silicon too.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] || die "Wingman needs a Mac with Apple Silicon (M1 or newer). This Mac has an Intel chip."
  os="$(sw_vers -productVersion)"
  major="${os%%.*}"; minor="${os#*.}"; minor="${minor%%.*}"; [ "$minor" = "$os" ] && minor=0
  if [ "$major" -lt 14 ] || { [ "$major" -eq 14 ] && [ "$minor" -lt 2 ]; }; then
    die "Wingman needs macOS 14.2 or newer, and this Mac has $os. Update it in System Settings, General, Software Update."
  fi
}

choose_place() {
  local apps="${WINGMAN_APPS_DIR:-/Applications}"
  if [ ! -w "$apps" ]; then
    [ -e "$apps/Wingman.app" ] && die "Wingman is already in $apps, and this user may not change it. Run this from the user that installed it."
    [ -z "${WINGMAN_APPS_DIR:-}" ] || die "This user may not write to $apps."
    apps="$HOME/Applications" # a user who is not an administrator has their own Applications folder
    mkdir -p "$apps" || die "The folder $apps could not be made."
  fi
  DEST="$apps/Wingman.app"
  if [ -e "$DEST" ] && [ "$(plist "$DEST" CFBundleIdentifier)" != com.wingman.app ]; then
    die "$DEST is a different app. Rename or move it, and run this again."
  fi
}

main() {
  local page tag version name want got file new need free
  say "Installing Wingman"
  check_mac
  choose_place
  stop_if_running
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/wingman-install.XXXXXX")" || die "A temporary folder could not be made."

  # releases/latest leads to .../releases/tag/v1.2.3. This needs no GitHub API, which limits how often one address may ask.
  page="$(fetch --silent --show-error --output /dev/null --write-out '%{url_effective}' "$REPO/releases/latest")" ||
    die "GitHub could not be reached. Check the internet connection and run this again."
  tag="${page##*/}"; version="${tag#v}"
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "No released version was found on $REPO/releases"
  name="Wingman-$version-arm64.dmg"; file="$WORK/$name"

  say "Downloading version $version (about 120 MB)"
  fetch --silent --show-error --output "$WORK/sums" "$REPO/releases/download/$tag/SHA256SUMS.txt" || die "The checksum of the download could not be read. Run this again."
  want="$(awk -v n="$name" '$2 == n { print $1 }' "$WORK/sums")"
  [[ "$want" =~ ^[0-9a-f]{64}$ ]] || die "Version $version has no checksum for the Mac file."
  fetch --progress-bar --output "$file" "$REPO/releases/download/$tag/$name" || die "The download stopped. Check the internet connection and the free space on this Mac, and run this again."

  say "Checking the download"
  got="$(shasum -a 256 "$file" | awk '{ print $1 }')"
  [ "$got" = "$want" ] || die "The download is not the file on the release page. Run this again. If it repeats, report it: $REPO/issues"
  mkdir "$WORK/image"
  # Ctrl+C waits for this one command (a second or two), which runs in a process group of its own (set -m), so that the helpers of hdiutil
  # do not get it either. Stopped half way, the image would stay open.
  IMAGE="$file"
  (
    trap '' INT TERM HUP
    set -m
    hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$WORK/image" "$file" &
    wait $!
  ) || die "The disk image could not be opened."
  # Checked before the copy: the ditto of macOS 27 reports success on a full disk.
  need="$(du -sk "$WORK/image/Wingman.app" | awk '{ print $1 }')"
  free="$(df -Pk "${DEST%/*}" | awk 'NR == 2 { print $4 }')"
  if [ "${free:-0}" -lt "$((${need:-0} + 20480))" ]; then
    die "There is not enough free space for it. Free $((need / 1024 + 20)) MB and run this again."
  fi
  STAGED="${DEST%/*}/.Wingman-install-$$.app" # next to its place, so that the swap is a rename
  ditto "$WORK/image/Wingman.app" "$STAGED" || die "The app could not be copied to ${DEST%/*}."
  close_image
  if [ "$(plist "$STAGED" CFBundleIdentifier)" != com.wingman.app ] || [ "$(plist "$STAGED" CFBundleShortVersionString)" != "$version" ]; then
    die "The disk image holds another app or version."
  fi
  codesign --verify --deep --strict "$STAGED" 2>/dev/null || die "The app in the download is damaged."
  # The app's own install check: opens no window, and uses no network and no keys.
  "$STAGED/Contents/MacOS/Wingman" --wingman-smoke >"$WORK/smoke.log" 2>&1 || {
    tail -n 5 "$WORK/smoke.log" >&2
    die "The new version does not start on this Mac. Please report the lines above: $REPO/issues"
  }

  stop_if_running # it may have been opened during the download
  new=1
  if [ -e "$DEST" ]; then
    new=0
    OLD="${DEST%/*}/.Wingman-old-$$.app"
    mv "$DEST" "$OLD" || die "macOS did not allow the old Wingman to be replaced. It is still there. Allow Terminal in System Settings, Privacy & Security, App Management, and run this again."
  fi
  mv "$STAGED" "$DEST" || die "The app could not be moved to $DEST."
  [ -n "$OLD" ] && rm -rf "$OLD"

  say ""
  say "Done. Wingman $version is in ${DEST%/*}."
  if xattr -p com.apple.quarantine "$DEST" >/dev/null 2>&1; then
    say "macOS will ask about the first start: $REPO/blob/main/docs/TROUBLESHOOTING.md#macos-will-not-open-the-app"
  fi
  [ "$new" = 1 ] || say "macOS may ask again for the microphone and the sound of the call. Allow both."
  if open "$DEST"; then
    say "It is opening now. You can close this Terminal window."
  else
    say "Open it from ${DEST%/*}."
  fi
}

# The last line, so that a download of this script that was cut off runs nothing. No command may read the rest of the script as its input.
main </dev/null
