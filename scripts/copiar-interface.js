// O tsc só emite .js; o HTML e o CSS da barra são copiados pra dist junto.
const { cpSync, mkdirSync } = require('node:fs');
mkdirSync('dist/src/interface', { recursive: true });
for (const f of ['tokens.css', 'index.html', 'estilos.css', 'moldura.html', 'moldura.css', 'painel.html', 'painel.css']) cpSync(`src/interface/${f}`, `dist/src/interface/${f}`);
