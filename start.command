#!/bin/sh
# macOS / Linux: double-click (macOS) or run ./start.command
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get it from https://nodejs.org and run this file again."
  echo "Node.js kurulu değil. https://nodejs.org adresinden kur ve bu dosyayı yeniden çalıştır."
  exit 1
fi
exec node bot.js "$@"
