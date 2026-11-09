#!/usr/bin/env bash
# Põe a Janela Multi-IA no menu de aplicativos (só pro seu usuário, sem sudo). Pra tirar:
#   rm ~/.local/share/applications/janela-multi-ia.desktop
set -euo pipefail
raiz="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
destino="$HOME/.local/share/applications/janela-multi-ia.desktop"
mkdir -p "$(dirname "$destino")"
chmod +x "$raiz/scripts/janela.sh"
cat >"$destino" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Janela Multi-IA
Comment=Claude, ChatGPT e Gemini numa janela só
Exec="$raiz/scripts/janela.sh"
Icon=$raiz/assets/icone.svg
Terminal=false
Categories=Utility;
StartupWMClass=janela-multi-ia
DESKTOP
command -v update-desktop-database >/dev/null && update-desktop-database "$(dirname "$destino")" 2>/dev/null || true
echo "Atalho instalado: $destino"
