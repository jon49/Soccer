#!/usr/bin/env bash
# Retakes the front page's screenshot of a match in play (src/index.html),
# light and dark, from the real app (e2e/shots/front-page.shots.ts), and
# saves them as WebP in src/screenshots. Run it after the match view changes
# looks. Needs ImageMagick with WebP, and what `npm run e2e` needs.
set -euo pipefail
cd "$(dirname "$0")/.."
shots="$(mktemp -d)"
trap 'rm -rf "$shots"' EXIT
SHOTS="$shots" npx playwright test -c e2e/shots/playwright.config.ts
mkdir -p src/screenshots
for scheme in light dark; do
  convert "$shots/match-$scheme.png" -define webp:lossless=false -define webp:method=6 \
    -quality 75 "src/screenshots/match-$scheme.webp"
done
ls -l src/screenshots/match-*.webp
