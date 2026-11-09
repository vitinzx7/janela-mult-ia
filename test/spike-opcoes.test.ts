import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { opcoesDoPainel, PARTICAO } from '../src/spike/opcoes';
import { decidirAbertura } from '../src/spike/sites';

const FONTE = join(__dirname, '..', '..', 'src', 'spike');

test('painel: isolamento e sandbox ligados, node desligado', () => {
  const o = opcoesDoPainel();
  assert.equal(o.contextIsolation, true);
  assert.equal(o.sandbox, true);
  assert.equal(o.nodeIntegration, false);
  assert.equal(o.nodeIntegrationInWorker, false);
  assert.equal(o.nodeIntegrationInSubFrames, false);
  assert.equal(o.webviewTag, false);
  assert.equal(o.webSecurity, true);
  assert.equal(o.allowRunningInsecureContent, false);
});

test('painel: sem preload, sem corretor, partição própria persistente', () => {
  const o = opcoesDoPainel();
  assert.equal('preload' in o, false);
  assert.equal(o.spellcheck, false);
  assert.equal(o.partition, 'persist:janela-multi-ia');
  assert.equal(PARTICAO, o.partition);
});

test('painel: cada chamada devolve objeto novo (ninguém altera o dos outros)', () => {
  assert.notEqual(opcoesDoPainel(), opcoesDoPainel());
});

test('opcoes.ts não importa electron', () => {
  const fonte = readFileSync(join(FONTE, 'opcoes.ts'), 'utf8');
  assert.doesNotMatch(fonte, /from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)/);
});

test('janela filha/popup: só https; login conhecido vira popup, resto https vai pro sistema', () => {
  assert.equal(decidirAbertura('https://accounts.google.com/o/oauth2/auth').acao, 'popup');
  assert.equal(decidirAbertura('https://auth.openai.com/authorize').acao, 'popup');
  assert.equal(decidirAbertura('https://claude.ai/login').acao, 'popup');
  assert.equal(decidirAbertura('https://exemplo.com/artigo').acao, 'externo');
  assert.equal(decidirAbertura('https://claude.ai.evil.com/').acao, 'externo');
  assert.equal(decidirAbertura('https://evilclaude.ai/').acao, 'externo');
  assert.equal(decidirAbertura('http://claude.ai/').acao, 'negar');
  assert.equal(decidirAbertura('file:///etc/passwd').acao, 'negar');
  assert.equal(decidirAbertura('javascript:alert(1)').acao, 'negar');
  assert.equal(decidirAbertura('lixo').acao, 'negar');
});
