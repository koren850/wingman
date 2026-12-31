#!/bin/bash
# The certificate that signs the Mac app when there is no Apple Developer account. We make it ourselves, once, and every release uses the same one:
# macOS then sees every version as the same app and keeps the microphone and system-audio permissions (an ad hoc signature changes with every build).
# It does not remove the macOS warning at the first install.
#   signing-cert.sh make <folder>   writes wingman-signing.p12 and wingman-signing-password.txt. Keep a copy of both in a safe place, never in the repository:
#                                   with a lost certificate, installed copies refuse the next version (it is "signed by somebody else")
#   signing-cert.sh import          for a build: puts WINGMAN_SIGN_P12 (base64) with WINGMAN_SIGN_P12_PASSWORD into a new keychain and prints the
#                                   certificate's SHA-1, the value for WINGMAN_SIGN_CERT (scripts/after-pack.cjs)
set -euo pipefail
umask 077
case "${1:-}" in
  make)
    DIR="${2:?a folder}"; mkdir -p "$DIR"
    [ ! -e "$DIR/wingman-signing.p12" ] || { echo "$DIR/wingman-signing.p12 exists already: it is not replaced" >&2; exit 1; }
    T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
    printf '[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=Wingman (self-signed)\n[e]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n' > "$T/c.cnf"
    /usr/bin/openssl req -x509 -newkey rsa:3072 -nodes -days 9125 -config "$T/c.cnf" -keyout "$T/k.pem" -out "$T/c.pem" 2>/dev/null
    /usr/bin/openssl rand -hex 24 > "$DIR/wingman-signing-password.txt"
    /usr/bin/openssl pkcs12 -export -name "Wingman (self-signed)" -inkey "$T/k.pem" -in "$T/c.pem" -out "$DIR/wingman-signing.p12" -passout "file:$DIR/wingman-signing-password.txt"
    echo "made $DIR/wingman-signing.p12" >&2
    ;;
  import)
    T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
    KC="$T.keychain-db"; PASS="$(/usr/bin/openssl rand -hex 16)"
    printf '%s' "${WINGMAN_SIGN_P12:?}" | /usr/bin/openssl base64 -d -A > "$T/c.p12"
    security create-keychain -p "$PASS" "$KC" >&2
    security set-keychain-settings "$KC" >&2 # no lock after some minutes
    security unlock-keychain -p "$PASS" "$KC" >&2
    security import "$T/c.p12" -k "$KC" -P "${WINGMAN_SIGN_P12_PASSWORD:?}" -T /usr/bin/codesign >&2
    security set-key-partition-list -S apple-tool:,apple: -s -k "$PASS" "$KC" >/dev/null
    OLD=(); while IFS= read -r l; do OLD+=("$l"); done < <(security list-keychains -d user | sed 's/^ *"//; s/"$//')
    security list-keychains -d user -s "$KC" "${OLD[@]}" >&2
    security find-certificate -Z "$KC" | sed -n 's/^SHA-1 hash: //p' | head -1
    ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
