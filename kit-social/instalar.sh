#!/bin/bash
# Prepara a nuvem para rodar o kit. Rode uma vez por sessao, dentro da pasta do kit.
set -e
which ffmpeg >/dev/null || (apt-get update -qq && apt-get install -y -qq ffmpeg)
pip install -q --break-system-packages soundfile numpy pillow 2>/dev/null || true
if ! node -e "require('playwright')" 2>/dev/null; then
  npm init -y >/dev/null 2>&1; npm i -s playwright >/dev/null 2>&1
  npx playwright install chromium >/dev/null 2>&1 || npx playwright install --with-deps chromium
fi
echo kit pronto
