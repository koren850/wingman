#!/bin/sh
# Hidden window snapshots of the main window (never shows a window, no call, no network): ./snapshot.sh <outDir> [name:lang:theme:view:fakeCall:focus ...]
# lang = en | he, theme = light | dark, view = home | settings | inbox, fakeCall = live | waiting | ended | - (none), focus = plan | edit | - (none).
# Each run writes <outDir>/<name>.png and <name>.json (the clipping check from clipcheck.js). Invented fixture data only (snapshot-fixtures.cjs).
# Optional 7th to 9th fields: open1:open2 = <callId>:<tab> opens a saved call (golden fixture calls 01SNAPGOLDEN{EN,HE}{A,B}000..., A has no summary, B has one), knows = golden | golden-paused | golden-offline | empty (the live notes).
# Default set: Home and the Meeting context editor in English and Hebrew, light and dark, and a live call with What Wingman knows.
HERE="$(cd "$(dirname "$0")" && pwd)"
# --check [outDir]: the fixed gate matrix (idle, keys sheet, live, golden live, ended, waiting, error; English and Hebrew; light and dark; 900 px wide, and five window sizes from 420 to 2200 px),
# then snapcheck.cjs reads every result and exits 1 on any clipping, wrapped pill, duplicate waiting row, extra primary button or stray Sample badge.
if [ "$1" = "--check" ]; then
  OUT="${2:-$(mktemp -d)}"; mkdir -p "$OUT"; GOLD="-:-:-:-:golden"
  WINGMAN_DASHBOARD_FAKE_KEYS=file WINGMAN_SNAP_DOCTOR=ready sh "$0" "$OUT" \
    idle-en-light:en:light:home:-:- idle-en-dark:en:dark:home:-:- idle-he-light:he:light:home:-:- idle-he-dark:he:dark:home:-:- \
    keys-en-light:en:light:home:-:keys keys-he-dark:he:dark:home:-:keys \
    live-en-dark:en:dark:home:live:- live-he-light:he:light:home:live:- live-en-light:en:light:home:live:- live-he-dark:he:dark:home:live:- \
    golden-en-dark:en:dark:home:live:-:-:-:golden golden-he-light:he:light:home:live:-:-:-:golden \
    ended-en-light:en:light:home:ended:- ended-he-dark:he:dark:home:ended:- waiting-en-light:en:light:home:waiting:- waiting-he-light:he:light:home:waiting:- \
    settings-en-light:en:light:settings:-:- settings-he-dark:he:dark:settings:-:- \
    edit-en-light:en:light:home:-:edit edit-he-dark:he:dark:home:-:edit \
    settings-keys-en-light:en:light:settings:-:tab-keys settings-engine-he-dark:he:dark:settings:-:tab-engine settings-privacy-en-dark:en:dark:settings:-:tab-privacy \
    settings-adv-en-light:en:light:settings:-:tab-advanced settings-adv-he-light:he:light:settings:-:tab-advanced \
    revstart-en-light:en:light:home:-:review revstart-he-dark:he:dark:home:-:review revstart-en-dark:en:dark:home:-:review revstart-he-light:he:light:home:-:review \
    revconf-en-light:en:light:home:-:review:-:-:conflict revconf-he-dark:he:dark:home:-:review:-:-:conflict \
    review-en-light:en:light:home:-:-:01SNAPGOLDENENB00000000000:details:review review-he-dark:he:dark:home:-:-:01SNAPGOLDENHEB00000000000:details:review \
    review-en-dark:en:dark:home:-:-:01SNAPGOLDENENB00000000000:details:review review-he-light:he:light:home:-:-:01SNAPGOLDENHEB00000000000:details:review \
    trust-en-light:en:light:home:-:-:01SNAPGOLDENENB00000000000:rate:saw trust-he-dark:he:dark:home:-:-:01SNAPGOLDENHEB00000000000:rate:saw \
    trust-en-dark:en:dark:home:-:-:01SNAPGOLDENENB00000000000:rate:saw trust-he-light:he:light:home:-:-:01SNAPGOLDENHEB00000000000:rate:saw \
    settings-privacy-en-light:en:light:settings:-:tab-privacy settings-privacy-he-dark:he:dark:settings:-:tab-privacy >/dev/null || exit 1
  WINGMAN_DASHBOARD_FAKE_KEYS=file WINGMAN_SNAP_DOCTOR=notready sh "$0" "$OUT" error-en-light:en:light:home:-:- error-he-dark:he:dark:home:-:- >/dev/null || exit 1
  # first run: no keys saved. The first-run window (setupwizard.js) is shown: two key fields, Check and save, three steps. Each state of it, in both languages, light and dark.
  WINGMAN_SNAP_NOCALLS=1 WINGMAN_DASHBOARD_FAKE_KEYS=missing WINGMAN_SNAP_DOCTOR=ready WINGMAN_DASHBOARD_SIZE=1100x1150 sh "$0" "$OUT" \
    wiz-keys-en-light:en:light:home:-:setup-keys wiz-keys-he-dark:he:dark:home:-:setup-keys wiz-keys-invalid-en-dark:en:dark:home:-:setup-keys-invalid \
    wiz-keys-nocredit-en-light:en:light:home:-:setup-keys-nocredit wiz-keys-nocredit-he-light:he:light:home:-:setup-keys-nocredit \
    wiz-keys-network-he-dark:he:dark:home:-:setup-keys-network wiz-keys-checking-en-light:en:light:home:-:setup-keys-checking \
    wiz-allow-mac-en-light:en:light:home:-:setup-allow-mac wiz-allow-blocked-he-dark:he:dark:home:-:setup-allow-blocked wiz-allow-win-en-dark:en:dark:home:-:setup-allow-win \
    wiz-allow-done-en-light:en:light:home:-:setup-allow-mac-done wiz-ready-en-light:en:light:home:-:setup-ready wiz-ready-he-dark:he:dark:home:-:setup-ready \
    wiz-ready-win-en-dark:en:dark:home:-:setup-ready-win >/dev/null || exit 1
  # (the state with no keys and no focus is the same window with no fixed example)
  WINGMAN_SNAP_NOCALLS=1 WINGMAN_DASHBOARD_FAKE_KEYS=missing WINGMAN_SNAP_DOCTOR=ready sh "$0" "$OUT" nokeys-en-light:en:light:home:-:- nokeys-he-dark:he:dark:home:-:- >/dev/null || exit 1
  WINGMAN_DASHBOARD_SIZE=900x900 WINGMAN_DASHBOARD_FAKE_KEYS=file WINGMAN_SNAP_DOCTOR=ready sh "$0" "$OUT" narrow-idle-en-light:en:light:home:-:- narrow-live-en-dark:en:dark:home:live:- narrow-live-he-light:he:light:home:live:- narrow-ended-en-dark:en:dark:home:ended:- >/dev/null || exit 1
  # Every page from the smallest window to a big screen, with long and mixed Hebrew and English names.
  for size in 420x700 700x800 1040x800 1600x1000 2200x1200; do
    n="size${size%x*}"
    WINGMAN_SNAP_MIXED=1 WINGMAN_DASHBOARD_SIZE=$size WINGMAN_DASHBOARD_FAKE_KEYS=file WINGMAN_SNAP_DOCTOR=ready sh "$0" "$OUT" \
      $n-idle-en-dark:en:dark:home:-:- $n-idle-he-light:he:light:home:-:- $n-live-en-dark:en:dark:home:live-warn:- $n-live-he-dark:he:dark:home:live-warn:- \
      $n-waiting-he-light:he:light:home:waiting:- $n-calls-en-light:en:light:inbox:-:- $n-settings-en-dark:en:dark:settings:-:- $n-settings-he-light:he:light:settings:-:- \
      $n-review-he-dark:he:dark:home:-:-:01SNAPGOLDENHEB00000000000:details:review $n-rate-en-light:en:light:home:-:-:01SNAPGOLDENENB00000000000:rate >/dev/null || exit 1
  done
  node "$HERE/snapcheck.cjs" "$OUT"; exit $?
fi
OUT="${1:-/tmp/wingman-dashboard-snaps}"; shift
mkdir -p "$OUT"
[ $# -eq 0 ] && set -- home-en-dark:en:dark:home:-:- home-en-light:en:light:home:-:- home-he-dark:he:dark:home:-:- home-he-light:he:light:home:-:- \
  edit-en-dark:en:dark:home:-:edit edit-en-light:en:light:home:-:edit edit-he-dark:he:dark:home:-:edit edit-he-light:he:light:home:-:edit \
  live-en-dark:en:dark:home:live:- live-he-dark:he:dark:home:live:- live-he-light:he:light:home:live:- settings-he-dark:he:dark:settings:-:-
for spec in "$@"; do
  IFS=: read -r name lang theme view fake focus open1 open2 knows <<EOF2
$spec
EOF2
  data="$(mktemp -d)"; node "$HERE/snapshot-fixtures.cjs" "$data" "$lang" >/dev/null || exit 1
  fakeEnv=""; [ "$fake" != "-" ] && fakeEnv="$fake"
  WINGMAN_DATA_DIR="$data" WINGMAN_USER_SETTINGS="$data/settings.yaml" WINGMAN_PACK_DIR="${WINGMAN_PACK_DIR:-$data/pack}" WINGMAN_DASHBOARD_SNAPSHOT="$OUT/$name.png" WINGMAN_DASHBOARD_LANG="$lang" \
    WINGMAN_DASHBOARD_THEME="$theme" WINGMAN_DASHBOARD_VIEW="$view" WINGMAN_DASHBOARD_FAKE_CALL="$fakeEnv" WINGMAN_DASHBOARD_FAKE_DOCTOR="${WINGMAN_SNAP_DOCTOR:-ready}" WINGMAN_DASHBOARD_KNOWS="$([ -n "$knows" ] && [ "$knows" != "-" ] && [ "$knows" != saw ] && echo "$knows")" WINGMAN_DASHBOARD_OPEN="$([ -n "$open1" ] && [ "$open1" != "-" ] && echo "$open1:$open2$([ "$knows" = saw ] && echo ":saw")")" \
    WINGMAN_DASHBOARD_FOCUS="$([ "$focus" != "-" ] && echo "$focus")" WINGMAN_DASHBOARD_EVAL="${WINGMAN_SNAP_EVAL:-$HERE/clipcheck.js}" WINGMAN_DASHBOARD_SIZE="${WINGMAN_DASHBOARD_SIZE:-1100x900}" \
    "$HERE/../node_modules/.bin/electron" "$HERE/../tray/main.cjs" --force-prefers-reduced-motion >/dev/null 2>&1
  rm -rf "$data"; echo "$OUT/$name.png"
done
