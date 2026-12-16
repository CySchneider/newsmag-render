#!/usr/bin/env bash
# Werkzeuge für Story-Video, YouTube/Reels und Karussell (seit 23.10.2026).
# Hintergrund: Die Ubuntu-Paketquelle auf den GitHub-Rechnern hing am 22./23.10. mehrmals
# (playwright --with-deps, apt-get install ffmpeg) → Video fehlte oder lief ohne ffprobe los.
# Darum möglichst ohne apt: vorinstalliertes Google Chrome, ffmpeg als fertige Datei von GitHub,
# Emoji-Schrift direkt herunterladen. apt nur noch als Notlösung, mit Zeitlimit.
# Aufruf: setup-tools.sh [ffmpeg] [emoji]
set -uo pipefail
want() { [[ " $ARGS " == *" $1 "* ]]; }
ARGS=" $* "
fail() { echo "::error::$1"; exit 1; }
retry() { local n=$1 t=$2; shift 2; for i in $(seq 1 "$n"); do timeout "$t" "$@" && return 0; echo "Versuch $i/$n abgebrochen: $*"; sleep 5; done; return 1; }

# 1) Browser: Chrome ist auf den GitHub-Rechnern vorinstalliert (inkl. aller Systembibliotheken)
CH=$(command -v google-chrome || command -v google-chrome-stable || true)
smoke() { CHROME="$CH" timeout 60 node -e 'const {chromium}=require("playwright");(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME});const p=await b.newPage();await p.setContent("<p>ok 😀</p>");await p.screenshot();await b.close()})().catch(e=>{console.error(e.message);process.exit(1)})'; }
if [ -n "$CH" ] && smoke; then
  echo "Browser: $("$CH" --version) (vorinstalliert, Test ok)"
  echo "CHROME=$CH" >> "${GITHUB_ENV:-/dev/null}"
else
  echo "Kein Chrome vorinstalliert → Playwright-Chromium"
  retry 3 240 npx playwright install --with-deps chromium || fail "Browser-Installation gescheitert"
fi

# 2) ffmpeg/ffprobe als fertige Datei (GitHub-Release, ohne apt)
# 16.12.2026: BtbN baut «latest» täglich neu, in der Lücke 404 → Reels fielen aus. Darum der Reihe nach:
# BtbN latest → johnvansickle (statisch) → apt mit update.
ffget() { rm -rf /tmp/ffx && mkdir -p /tmp/ffx && retry 2 120 curl -fsSL -o /tmp/ffmpeg.tar.xz "$1" \
  && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp/ffx \
  && sudo install -m 755 $(find /tmp/ffx -type f -name ffmpeg | head -1) $(find /tmp/ffx -type f -name ffprobe | head -1) /usr/local/bin/; }
if want ffmpeg && ! { command -v ffmpeg && command -v ffprobe; } >/dev/null; then
  if ffget https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz; then
    echo "ffmpeg aus GitHub-Release (BtbN latest)"
  elif ffget https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz; then
    echo "ffmpeg von johnvansickle.com (statisch)"
  else
    echo "Downloads gescheitert → apt (mit update)"
    retry 1 180 sudo apt-get update -q >/dev/null || true
    retry 2 300 sudo apt-get install -y --fix-missing ffmpeg >/dev/null || true
  fi
  ffprobe -version >/dev/null 2>&1 || fail "ffmpeg/ffprobe nicht installiert"
  echo "$(ffmpeg -version | head -1)"
fi

# 3) Emoji-Schrift (nur YouTube/Reels) – fehlt sie, gibt es das Video trotzdem, nur ohne farbige Emojis
if want emoji && ! fc-list | grep -qi "Noto Color Emoji"; then
  mkdir -p ~/.local/share/fonts
  if retry 3 60 curl -fsSL -o ~/.local/share/fonts/NotoColorEmoji.ttf https://raw.githubusercontent.com/googlefonts/noto-emoji/main/fonts/NotoColorEmoji.ttf; then
    fc-cache -f >/dev/null; echo "Emoji-Schrift geladen"
  else
    retry 1 180 sudo apt-get install -y fonts-noto-color-emoji >/dev/null || echo "::warning::Emoji-Schrift fehlt"
  fi
fi
exit 0
