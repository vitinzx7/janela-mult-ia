#!/usr/bin/env bash
# Abre a Janela Multi-IA. Compila só se o código mudou desde a última vez (abrir no dia a dia é rápido).
# O log da sessão fica em .smoke/app.log e o da sessão anterior em .smoke/app.anterior.log: é o que eu leio
# quando algo dá errado (o log nunca traz texto das conversas). JANELA_LOG troca o arquivo do log.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
mkdir -p .smoke
log="${JANELA_LOG:-.smoke/app.log}"
if [ ! -f dist/src/janela/main.js ] || [ -n "$(find src scripts assets package.json tsconfig.json tsconfig.dom.json -newer dist/src/janela/main.js -print -quit)" ]; then
  if ! npm run build >.smoke/build.log 2>&1; then
    command -v notify-send >/dev/null && notify-send "Janela Multi-IA" "A compilação falhou: veja .smoke/build.log"
    exit 1
  fi
fi
[ -f "$log" ] && mv -f "$log" "${log%.log}.anterior.log"
exec ./node_modules/.bin/electron . >"$log" 2>&1
