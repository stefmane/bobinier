#!/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Installez Node.js (version LTS) depuis https://nodejs.org puis relancez."; open https://nodejs.org/fr; read; exit 1; }
[ -d node_modules ] || npm install --omit=dev --no-audit --no-fund
[ -f .env ] || cp .env.example .env
(sleep 2; open http://localhost:7920) &
node --no-warnings --env-file-if-exists=.env src/server.js
