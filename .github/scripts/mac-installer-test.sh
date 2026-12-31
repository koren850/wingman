#!/bin/bash
# Runs get-wingman.sh on a real Mac against the newest published release: installs, refusals, an update, and what can go wrong on the way.
# Everything happens in one new folder under /tmp that is deleted at the end. It never touches /Applications, and it stops at once when a
# Wingman runs, because a call may be on. The copies it opens use the settings and calls of this user, as any Wingman does, so the newest
# release must not be older than the installed app (it checks that).
#
#   .github/scripts/mac-installer-test.sh [path of get-wingman.sh]
set -uo pipefail
SCRIPT="${1:-$(cd "$(dirname "$0")/../.." && pwd)/get-wingman.sh}"
[ -r "$SCRIPT" ] || { echo "no installer at $SCRIPT"; exit 2; }
any_wingman() { pgrep -f '/Wingman\.app/Contents/MacOS/Wingman' >/dev/null; }
any_wingman && { echo "Wingman is open: nothing was tested"; exit 2; }

T="$(mktemp -d /private/tmp/wingman-installer-test.XXXXXX)"
export TMPDIR="$T/tmp"; mkdir "$TMPDIR" "$T/bin" "$T/keep"
SMALL="$T/small"
PASS=0; FAIL=0; OUT=""; CODE=0
ok()  { PASS=$((PASS + 1)); echo "ok    $1"; }
bad() { FAIL=$((FAIL + 1)); echo "FAIL  $1"; printf '%s\n' "$OUT" | tr '\r' '\n' | grep -v '^#* *[0-9.]*%$' | tail -8 | sed 's/^/      /'; }
check() { local what="$1"; shift; if "$@"; then ok "$what"; else bad "$what"; fi; }
version() { plutil -extract CFBundleShortVersionString raw -o - "$1/Wingman.app/Contents/Info.plist" 2>/dev/null; }
mine() { pgrep -f "$T/.*/Contents/MacOS/Wingman"; } # only the copies in the test folder
up() { local n; for n in $(seq 30); do mine >/dev/null && sleep 4 && mine >/dev/null && return 0; sleep 1; done; return 1; }
quit() { local n; mine | xargs kill 2>/dev/null; for n in $(seq 40); do mine >/dev/null || return 0; sleep 0.5; done; mine | xargs kill -9 2>/dev/null; sleep 1; }
finish() {
  quit
  close_images
  # macOS remembers every app that was opened: forget these copies, so that Spotlight, "Open with" and later starts find only the installed one.
  local ls=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
  "$ls" -dump | grep -o "$T/.*\.app" | sort -u | while read -r m; do "$ls" -u "$m" >/dev/null 2>&1; done
  rm -rf "$T"
}
trap finish EXIT
trap 'exit 130' INT TERM
# install <folder> [VAR=value ...]: as a user runs it, through a pipe. install_quiet: the same with bin/ first on PATH (see below).
install() { local dir="$1"; shift; OUT="$(cat "$SCRIPT" | env WINGMAN_APPS_DIR="$dir" "$@" bash 2>&1)"; CODE=$?; }
install_quiet() { local dir="$1"; shift; install "$dir" PATH="$T/bin:$PATH" "$@"; }
# Closes every disk image that was opened from the test folder.
close_images() { hdiutil info | awk -v f="$T/" '/^image-path/ { hit = index($0, f) } hit && /^\/dev\/disk/ { print $1; hit = 0 }' | while read -r m; do hdiutil detach "$m" -force >/dev/null 2>&1; done; }
# Nothing may stay behind: no hidden app, no temporary folder, no open disk image.
clean() {
  local left
  left="$(ls -A "$1" | grep '^\.Wingman'; ls -A "$TMPDIR" | grep wingman-install; hdiutil info | grep "$TMPDIR")"
  [ -z "$left" ] && return 0
  OUT="$OUT
left behind: $left"
  # Cleared here, so that the next case does not fail for it too.
  close_images
  rm -rf "$TMPDIR"/wingman-install.* "$1"/.Wingman*
  return 1
}
# refused <name> <folder> <expected version> <expected words>
refused() { if [ "$CODE" != 0 ] && [ "$(version "$2")" = "$3" ] && printf '%s' "$OUT" | grep -q "$4" && clean "$2"; then ok "$1"; else bad "$1 (code $CODE, version $(version "$2"))"; fi; }

echo "macOS $(sw_vers -productVersion), $(spctl --status 2>&1), $(/bin/bash --version | head -1)"
spctl --status 2>&1 | grep -q enabled || { echo "Gatekeeper is off: 'opens without a warning' would prove nothing"; exit 2; }
NEW="$(curl -fsSLo /dev/null -w '%{url_effective}' https://github.com/koren850/wingman/releases/latest)"; NEW="${NEW##*/v}"
HAVE="$(version /Applications)"
if [ -n "$HAVE" ] && [ "$(printf '%s\n%s\n' "$HAVE" "$NEW" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" != "$NEW" ]; then
  echo "the installed Wingman ($HAVE) is newer than the release ($NEW): nothing was tested"; exit 2
fi
echo "release $NEW, installed ${HAVE:-none}"

echo "== a first install, all real"
A="$T/Applications"; mkdir "$A"
install "$A"
check "installs $NEW" [ "$CODE$(version "$A")" = "0$NEW" ]
check "it starts, with Gatekeeper on" up
check "no 'downloaded' mark" [ -z "$(xattr -r "$A/Wingman.app" 2>/dev/null | grep quarantine)" ]
check "nothing left behind" clean "$A"
echo "      Gatekeeper's own view: $(spctl -a -vv "$A/Wingman.app" 2>&1 | head -1 | sed "s|$T/||")"

echo "== while it is open"
was="$(mine | sort | head -1)"
install "$A"; refused "refuses, and says so" "$A" "$NEW" "Wingman is open"
check "the open app was not disturbed" [ "$(mine | sort | head -1)" = "$was" ]
quit

# From here on the file is downloaded once, and "open" only notes that it was called, except where a case says otherwise.
curl -fsSL -o "$T/keep/new.dmg" "https://github.com/koren850/wingman/releases/download/v$NEW/Wingman-$NEW-arm64.dmg"
cat >"$T/bin/curl" <<END
#!/bin/bash
for a; do [ "\${p:-}" = --output ] && out="\$a"; p="\$a"; done
case "\$p" in *.dmg) if [ -n "\${T_SLOW:-}" ]; then sleep 30; fi; cp "$T/keep/new.dmg" "\$out"; [ -z "\${T_SPOIL:-}" ] || printf x >>"\$out" ;; *) exec /usr/bin/curl "\$@" ;; esac
END
printf '#!/bin/bash\necho "$1" >>"%s/opened"\n' "$T" >"$T/bin/open"
chmod +x "$T/bin/"*

echo "== an update from 0.0.4"
O="$T/old"; mkdir "$O" "$T/image"
curl -fsSL -o "$T/keep/old.dmg" https://github.com/koren850/wingman/releases/download/v0.0.4/Wingman-0.0.4-arm64.dmg
hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$T/image" "$T/keep/old.dmg" && ditto "$T/image/Wingman.app" "$T/keep/Wingman.app"
hdiutil detach "$T/image" -force >/dev/null 2>&1
old() { rm -rf "$1/Wingman.app"; ditto "$T/keep/Wingman.app" "$1/Wingman.app"; } # puts 0.0.4 there; it is never opened
old "$O"; check "0.0.4 is in place" [ "$(version "$O")" = 0.0.4 ]
install "$O"
check "becomes $NEW and says that macOS may ask again" [ "$CODE$(version "$O")$(printf '%s' "$OUT" | grep -c microphone)" = "0${NEW}1" ]
check "it starts" up
check "nothing left behind" clean "$O"
quit

echo "== an unusual folder name"
U="$T/My (new) apps"; mkdir "$U"
install_quiet "$U"; check "installs" [ "$CODE$(version "$U")" = "0$NEW" ]
check "opens that copy" grep -qxF "$U/Wingman.app" "$T/opened"

H="$T/עברית"; mkdir "$H"
install_quiet "$H" LANG= LC_ALL=
if [ "$CODE" = 0 ]; then ok "a Hebrew folder name"
elif [ "$NEW" = 0.0.7 ]; then refused "a Hebrew folder name: 0.0.7 cannot start there (fixed after it), and is not installed" "$H" "" "does not start on this Mac"
else bad "a Hebrew folder name"; fi

echo "== things that go wrong: 0.0.4 must stay"
old "$O"
install_quiet "$O" T_SPOIL=1; refused "a damaged download" "$O" 0.0.4 "not the file on the release page"
install "$O" https_proxy=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9; refused "no internet" "$O" 0.0.4 "GitHub could not be reached"
for part in 3000 5000 7000; do
  OUT="$(head -c $part "$SCRIPT" | WINGMAN_APPS_DIR="$O" bash 2>&1)"
  check "the script itself cut off after $part bytes" [ "$(version "$O")" = 0.0.4 ]
done
chmod 555 "$O"; install_quiet "$O"; chmod 755 "$O"; refused "a folder that this user may not change" "$O" 0.0.4 "may not change it"
hdiutil create -quiet -size 150m -fs APFS -volname small "$T/keep/small.dmg" && hdiutil attach -quiet -nobrowse -mountpoint "$SMALL" "$T/keep/small.dmg"
install_quiet "$SMALL"; refused "a full disk" "$SMALL" "" "not enough free space"
D="$T/other"; mkdir -p "$D/Wingman.app/Contents"
plutil -create xml1 "$D/Wingman.app/Contents/Info.plist" && plutil -insert CFBundleIdentifier -string com.example.other "$D/Wingman.app/Contents/Info.plist"
install_quiet "$D"; refused "a different app called Wingman" "$D" "" "different app"

echo "== stopped half way, at several moments"
stop_after() { # stop_after <seconds> <signal> [VAR=value]
  local pid; set -m
  env WINGMAN_APPS_DIR="$O" PATH="$T/bin:$PATH" "${3:-T_NONE=}" bash <"$SCRIPT" >"$T/log" 2>&1 & pid=$!
  set +m; sleep "$1"; kill -"$2" -- "-$pid" 2>/dev/null; wait "$pid" 2>/dev/null; CODE=$?; OUT="$(cat "$T/log")"
  codesign --verify --deep --strict "$O/Wingman.app" 2>/dev/null && [ -n "$(version "$O")" ] && clean "$O"
}
check "Ctrl+C during the download" stop_after 4 INT T_SLOW=1
for s in 2 3 3.5 4 4.5 5 6 8; do check "Ctrl+C after $s s" stop_after $s INT; done
for s in 3 4 5; do check "the Terminal window closed after $s s" stop_after $s HUP; done

echo "== two at once"
old "$O"
(cat "$SCRIPT" | WINGMAN_APPS_DIR="$O" PATH="$T/bin:$PATH" bash >"$T/log2" 2>&1) &
install_quiet "$O"; wait $!
check "one whole app" codesign --verify --deep --strict "$O/Wingman.app"
check "it is $NEW" [ "$(version "$O")" = "$NEW" ]
check "nothing left behind" clean "$O"

echo "== a Terminal under Rosetta"
if arch -x86_64 /usr/bin/true 2>/dev/null; then
  OUT="$(cat "$SCRIPT" | WINGMAN_APPS_DIR="$O" PATH="$T/bin:$PATH" arch -x86_64 /bin/bash 2>&1)"; CODE=$?
  check "installs" [ "$CODE" = 0 ]
else echo "skip  Rosetta is not on this Mac"; fi

echo "$PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
