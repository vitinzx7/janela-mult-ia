import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CANDIDATOS_EDGE, escolherNavegador } from '../src/janela/navegador';

const nunca = (): boolean => false;
const sempre = (): boolean => true;
const soEstes =
  (...nomes: readonly string[]) =>
  (c: string): boolean =>
    nomes.includes(c);

test('sem config, acha o Edge se ele existir', () => {
  const e = escolherNavegador(undefined, soEstes('microsoft-edge-stable'));
  assert.equal(e.tipo, 'comando');
  if (e.tipo === 'comando') assert.equal(e.comando, 'microsoft-edge-stable');
});

test('"edge" também procura o Edge', () => {
  const e = escolherNavegador('edge', soEstes('microsoft-edge'));
  assert.equal(e.tipo, 'comando');
  if (e.tipo === 'comando') assert.equal(e.comando, 'microsoft-edge');
});

test('sem Edge instalado, cai pro navegador do sistema', () => {
  assert.equal(escolherNavegador(undefined, nunca).tipo, 'sistema');
  assert.equal(escolherNavegador('edge', nunca).tipo, 'sistema');
});

test('acha o primeiro candidato do Edge que existe', () => {
  const e = escolherNavegador('', soEstes('microsoft-edge-dev'));
  assert.equal(e.tipo, 'comando');
  if (e.tipo === 'comando') assert.equal(e.comando, 'microsoft-edge-dev');
});

test('a ordem de preferência é respeitada (stable antes do beta)', () => {
  const e = escolherNavegador(undefined, soEstes('microsoft-edge-beta', 'microsoft-edge-stable'));
  assert.equal(e.tipo, 'comando');
  if (e.tipo === 'comando') assert.equal(e.comando, 'microsoft-edge-stable');
});

test('"sistema"/"padrao"/"default" força o navegador do sistema, mesmo com Edge instalado', () => {
  for (const p of ['sistema', 'padrao', 'padrão', 'default', 'SISTEMA', ' Padrao ']) {
    assert.equal(escolherNavegador(p, sempre).tipo, 'sistema', `falhou em ${JSON.stringify(p)}`);
  }
});

test('comando próprio da config é usado, se existir', () => {
  const e = escolherNavegador('firefox', soEstes('firefox'));
  assert.equal(e.tipo, 'comando');
  if (e.tipo === 'comando') assert.equal(e.comando, 'firefox');
});

test('comando próprio que não existe cai pro navegador do sistema', () => {
  assert.equal(escolherNavegador('naoexiste', nunca).tipo, 'sistema');
});

test('a lista do Edge começa pelo stable', () => {
  assert.equal(CANDIDATOS_EDGE[0], 'microsoft-edge-stable');
});
