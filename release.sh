#!/bin/bash
# Ship an update to everyone's phones: ./release.sh "what changed"
set -e; cd "$(dirname "$0")"
node --test tests/core.test.js >/dev/null; node --check app.js; node --check sw.js
V="$(date +%Y.%m.%d.%H%M)"; sed -i '' "s/const CACHE = 'family-[^']*'/const CACHE = 'family-$V'/" sw.js
git add -A; git commit -m "${1:-Update} (v$V)" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"; git push origin main; echo "Released v$V"
