import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANAL_COMANDO, CANAL_ESTADO, CANAL_PEDIR_ESTADO, remetenteValido, validarComando } from '../src/janela/ipc';
import type { InfoDoRemetente } from '../src/janela/ipc';

const BARRA = 'file:///app/dist/src/interface/index.html';
const bom: InfoDoRemetente = { idDoRemetente: 7, idDaBarra: 7, urlDoQuadro: BARRA, urlDaBarra: BARRA, quadroPrincipal: true };

test('IPC: aceita só a página da barra, no quadro principal', () => {
  assert.equal(remetenteValido(bom), true);
});

test('IPC: recusa painel de IA (outro webContents), mesmo com URL igual', () => {
  assert.equal(remetenteValido({ ...bom, idDoRemetente: 8 }), false);
});

test('IPC: recusa se a barra navegou pra outra página', () => {
  assert.equal(remetenteValido({ ...bom, urlDoQuadro: 'https://evil.com/' }), false);
  assert.equal(remetenteValido({ ...bom, urlDoQuadro: '' }), false);
  assert.equal(remetenteValido({ ...bom, urlDoQuadro: BARRA + '#x' }), false);
});

test('IPC: recusa iframe dentro da barra', () => {
  assert.equal(remetenteValido({ ...bom, quadroPrincipal: false }), false);
});

test('comando: só os três tipos conhecidos, com IA válida', () => {
  assert.deepEqual(validarComando({ tipo: 'alternar-visivel', ia: 'claude' }), { tipo: 'alternar-visivel', ia: 'claude' });
  assert.deepEqual(validarComando({ tipo: 'alternar-aberto', ia: 'gemini' }), { tipo: 'alternar-aberto', ia: 'gemini' });
  assert.deepEqual(validarComando({ tipo: 'testar-adaptadores', extra: 1 }), { tipo: 'testar-adaptadores' });
});

test('comando: lixo vira null', () => {
  for (const x of [null, undefined, 'x', 3, [], {}, { tipo: 'apagar-tudo' }, { tipo: 'alternar-aberto' }, { tipo: 'alternar-aberto', ia: 'grok' }, { tipo: 'alternar-aberto', ia: 5 }, { tipo: 'alternar-aberto', ia: '__proto__' }]) {
    assert.equal(validarComando(x), null, JSON.stringify(x));
  }
});

test('o preload (que repete os nomes dos canais) bate com ipc.ts e expõe só o mínimo', () => {
  const fonte = readFileSync(join(__dirname, '..', '..', 'src', 'janela', 'preload-barra.ts'), 'utf8');
  assert.ok(fonte.includes(`CANAL_PEDIR_ESTADO = '${CANAL_PEDIR_ESTADO}'`));
  assert.ok(fonte.includes(`CANAL_COMANDO = '${CANAL_COMANDO}'`));
  assert.ok(fonte.includes(`CANAL_ESTADO = '${CANAL_ESTADO}'`));
  assert.equal((fonte.match(/exposeInMainWorld/g) ?? []).length, 1);
  assert.equal(/exposeInMainWorld\([^,]+,\s*ipcRenderer/.test(fonte), false);
  assert.equal(/from\s+['"]\./.test(fonte), false, 'preload sandboxed não pode importar arquivo local');
});

test('o HTML da barra tem CSP restritiva', () => {
  const html = readFileSync(join(__dirname, '..', '..', 'src', 'interface', 'index.html'), 'utf8');
  const csp = /Content-Security-Policy"\s+content="([^"]*)"/.exec(html)?.[1] ?? '';
  assert.ok(csp.includes("default-src 'none'"));
  assert.ok(csp.includes("script-src 'self'"));
  assert.equal(/unsafe-|\*|https?:/.test(csp), false);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/.test(html), false, 'sem script inline');
});
