#!/bin/bash
# Does macOS keep the microphone and computer-sound permission from one version of an app to the next?
#   own     both versions signed with the same certificate that we made ourselves
#   adhoc   both signed ad hoc, as the releases are today (the comparison)
# A tiny test app asks for both permissions, this script presses Allow, then version 2 says what macOS remembers before it asks. GitHub runner only.
set -uo pipefail
[ -n "${GITHUB_ACTIONS:-}" ] || { echo "only on a GitHub runner"; exit 2; }
OUT="$1"; mkdir -p "$OUT"
W="$(mktemp -d)"; KC="$W/test.keychain-db"
sw_vers; csrutil status

printf '[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=Wingman sign test\n[e]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n' > "$W/c.cnf"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 30 -config "$W/c.cnf" -keyout "$W/k.pem" -out "$W/c.pem" 2>/dev/null
/usr/bin/openssl pkcs12 -export -inkey "$W/k.pem" -in "$W/c.pem" -out "$W/c.p12" -passout pass:test
security create-keychain -p test "$KC"; security unlock-keychain -p test "$KC"
security import "$W/c.p12" -k "$KC" -P test -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k test "$KC" >/dev/null
# shellcheck disable=SC2046
security list-keychains -d user -s "$KC" $(security list-keychains -d user | tr -d '"')
HASH="$(/usr/bin/openssl x509 -in "$W/c.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')"

cat > "$W/main.swift" <<'S'
import AppKit
typealias Pre = @convention(c) (CFString, CFDictionary?) -> Int32
typealias Req = @convention(c) (CFString, CFDictionary?, @escaping @convention(block) (Bool) -> Void) -> Void
let tcc = dlopen("/System/Library/PrivateFrameworks/TCC.framework/Versions/A/TCC", RTLD_NOW)
let pre = unsafeBitCast(dlsym(tcc, "TCCAccessPreflight"), to: Pre.self)
let req = unsafeBitCast(dlsym(tcc, "TCCAccessRequest"), to: Req.self)
let services = ["kTCCServiceMicrophone", "kTCCServiceAudioCapture"]
func say(_ s: String) -> String { [0: "allowed", 1: "refused", 2: "not asked yet"][pre(s as CFString, nil)] ?? "?" }
let out = Bundle.main.object(forInfoDictionaryKey: "ResultFile") as! String
var text = services.map { "before \($0) = \(say($0))" }.joined(separator: "\n") + "\n"
let app = NSApplication.shared
app.setActivationPolicy(.regular)
app.activate(ignoringOtherApps: true)
func next(_ i: Int) {
  if i == services.count { try? text.write(toFile: out, atomically: true, encoding: .utf8); exit(0) }
  req(services[i] as CFString, nil) { ok in text += "after \(services[i]) = \(ok)\n"; DispatchQueue.main.async { next(i + 1) } }
}
DispatchQueue.main.async { next(0) }
app.run()
S

make() { # kind version
  local app="$W/$1/SignTest-$1.app" id="com.wingman.signtest.$1"
  rm -rf "$app"; mkdir -p "$app/Contents/MacOS"
  sed "s/^import AppKit/import AppKit\nlet build = \"version $2\"/" "$W/main.swift" > "$W/m/main.swift"
  swiftc -Onone -o "$app/Contents/MacOS/SignTest" "$W/m/main.swift" || exit 1
  cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>$id</string><key>CFBundleExecutable</key><string>SignTest</string><key>CFBundleName</key><string>SignTest-$1</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>$2.0</string><key>ResultFile</key><string>$W/$1-$2.txt</string><key>NSMicrophoneUsageDescription</key><string>Signature test</string><key>NSAudioCaptureUsageDescription</key><string>Signature test</string></dict></plist>
P
  if [ "$1" = own ]; then codesign --force --keychain "$KC" --sign "$HASH" "$app"; else codesign --force --sign - "$app"; fi || exit 1
  codesign --verify --strict "$app" || exit 1
  echo "$1 version $2: $(codesign -d -r- "$app" 2>&1 | grep designated)"
}
allow() { # presses Allow in a permission window, if there is one
  osascript - 2>&1 <<'A'
tell application "System Events"
  set res to ""
  repeat with n in {"UserNotificationCenter", "universalAccessAuthWarn", "CoreServicesUIAgent"}
    if exists process n then
      repeat with w in windows of process n
        set res to res & (n as text) & ": " & (name of buttons of w as text) & " "
        repeat with b in {"Allow", "OK"}
          if exists button b of w then
            click button b of w
            return res & "-> pressed " & b
          end if
        end repeat
      end repeat
    end if
  end repeat
  return res
end tell
A
}
mkdir -p "$W/m"
for kind in own adhoc; do
  for v in 1 2; do
    make "$kind" "$v"
    open "$W/$kind/SignTest-$kind.app"
    for i in $(seq 1 40); do
      [ -e "$W/$kind-$v.txt" ] && break
      sleep 1.5
      [ "$i" = 3 ] && screencapture -x "$OUT/ask-$kind-$v.png"
      r="$(allow)"; [ -n "$r" ] && echo "  $r"
    done
    echo "--- $kind, version $v"; cat "$W/$kind-$v.txt" 2>/dev/null || { echo "no answer"; pkill -f "SignTest-$kind"; }
  done
done 2>&1 | tee "$OUT/signature.txt"
cp "$W"/*-?.txt "$OUT/" 2>/dev/null
security delete-keychain "$KC"
# kept with our own certificate?
[ "$(grep -c '^before .* = allowed' "$W/own-2.txt")" = 2 ]
