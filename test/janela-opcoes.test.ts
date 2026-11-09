import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcoesDaBarra, opcoesDoPainel, PARTICAO_BARRA, PARTICAO_IAS } from '../src/janela/opcoes';

test('painel das IAs: isolado, sandboxed, sem node, sem preload, sem corretor, partição persistente própria', () => {
  const o = opcoesDoPainel();
  assert.equal(o.contextIsolation, true);
  assert.equal(o.sandbox, true);
  assert.equal(o.nodeIntegration, false);
  assert.equal(o.nodeIntegrationInWorker, false);
  assert.equal(o.nodeIntegrationInSubFrames, false);
  assert.equal(o.webviewTag, false);
  assert.equal(o.webSecurity, true);
  assert.equal(o.allowRunningInsecureContent, false);
  assert.equal(o.spellcheck, false);
  assert.equal(o.partition, 'persist:janela-multi-ia');
  assert.equal('preload' in o, false);
});

test('barra: mesmo rigor dos painéis, com preload próprio e partição só em memória', () => {
  const o = opcoesDaBarra('/x/preload-barra.js');
  assert.equal(o.contextIsolation, true);
  assert.equal(o.sandbox, true);
  assert.equal(o.nodeIntegration, false);
  assert.equal(o.nodeIntegrationInWorker, false);
  assert.equal(o.nodeIntegrationInSubFrames, false);
  assert.equal(o.webviewTag, false);
  assert.equal(o.webSecurity, true);
  assert.equal(o.spellcheck, false);
  assert.equal(o.preload, '/x/preload-barra.js');
});

test('a barra não divide partição com as IAs, e a dela não é persistente', () => {
  const barra = opcoesDaBarra('/x/p.js');
  assert.notEqual(barra.partition, opcoesDoPainel().partition);
  assert.equal(barra.partition, PARTICAO_BARRA);
  assert.equal(PARTICAO_BARRA.startsWith('persist:'), false);
  assert.equal(PARTICAO_IAS.startsWith('persist:'), true);
});
