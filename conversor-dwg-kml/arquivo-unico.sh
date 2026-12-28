#!/bin/sh
# Junta tudo em um só arquivo, conversor-dwg-kml.html, que abre com dois cliques e sem internet.
cd "$(dirname "$0")" && python3 - <<'PY'
import re
h = open('index.html', encoding='utf-8').read()
js = lambda m: '<script>' + open(m[1], encoding='utf-8').read().replace('</script', '<\\/script') + '</script>'
open('conversor-dwg-kml.html', 'w', encoding='utf-8').write(re.sub(r'<script src="([^"]+)"></script>', js, h))
PY
