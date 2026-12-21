#!/bin/bash
set -e
cd "$(dirname "$0")"
if [ ! -d dist ]; then
  echo "Cartella dist non trovata: estrai completamente lo ZIP di distribuzione."
  exit 1
fi
if ! command -v python3 >/dev/null; then
  echo "Occorre Python 3. In alternativa usa PDF Studio su GitHub Pages."
  exit 1
fi
echo "Apri http://127.0.0.1:8765/ nel browser. Ctrl+C per chiudere."
(sleep 1; open http://127.0.0.1:8765/) &
exec python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
