#!/bin/sh
# Refaz os arquivos de vendor/ a partir do npm (só é preciso para atualizar as bibliotecas).
set -e
aqui=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp "$aqui/motor-entrada.js" "$tmp/entrada.js"; cd "$tmp"
npm init -y >/dev/null
npm install --no-audit --no-fund @mlightcad/libredwg-web@0.10.2 proj4@2.23.1 esbuild@0.25.0
M=node_modules/@mlightcad/libredwg-web
node "$aqui/ajustar.cjs" "$M/wasm/libredwg-web.js" "$M/wasm/libredwg-web.wasm"
npx esbuild entrada.js --bundle --minify --format=iife --global-name=MotorDWG --platform=browser \
  --external:node:* \
  --define:import.meta.url='""' --banner:js='/* LibreDWG (GPL-3.0) via @mlightcad/libredwg-web 0.10.2, com os ajustes de ajustar.cjs */' --outfile="$aqui/libredwg.js"
cp node_modules/proj4/dist/proj4.js "$aqui/proj4.js"
# WebAssembly comprimido dentro de um .js: assim o app abre com dois cliques, sem servidor
{ printf 'self.LIBREDWG_WASM="'; gzip -9nc node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm | base64 | tr -d '\n'; printf '";\n'; } > "$aqui/libredwg-wasm.js"
