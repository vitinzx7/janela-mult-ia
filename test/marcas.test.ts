import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALFABETO_MARCA,
  TAMANHO_MARCA,
  aberturaBoletim,
  aberturaContexto,
  aberturaPedido,
  acharBlocos,
  acharBoletim,
  fechamento,
  gerarMarca,
  normalizar,
  pronto,
  removerPronto,
  terminouComMarca,
} from '../src/nucleo/marcas';

const K = 'K7Q2';
const J = 'M3N4';
const R = 'R8W4';
const validas = new Set([K, J]);
const bloco = (m: string, corpo: string): string => `${aberturaPedido(m)}\n${corpo}\n${fechamento(m)}`;

test('formato proposto (único teste que fixa o literal)', () => {
  assert.equal(aberturaPedido(K), '[[PEDIDO K7Q2]]');
  assert.equal(aberturaContexto(K), '[[CONTEXTO K7Q2]]');
  assert.equal(fechamento(K), '[[FIM K7Q2]]');
  assert.equal(pronto(R), '[[PRONTO R8W4]]');
  assert.equal(aberturaBoletim(K), '[[BOLETIM K7Q2]]');
});

test('gerarMarca: tamanho e alfabeto, sem 0/O/1/I/L', () => {
  assert.ok(!/[01OIL]/.test(ALFABETO_MARCA));
  for (let i = 0; i < 200; i++) {
    const m = gerarMarca(new Set());
    assert.equal(m.length, TAMANHO_MARCA);
    assert.ok([...m].every((c) => ALFABETO_MARCA.includes(c)));
  }
});

test('gerarMarca: nunca devolve marca usada, mesmo se o sorteio repete', () => {
  const seq = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1];
  let i = 0;
  const m = gerarMarca(new Set(['AAAA']), () => seq[i++] ?? 0);
  assert.equal(m, 'BBBB');
});

test('gerarMarca: sorteio que só repete a usada acaba em erro, não em laço infinito', { timeout: 2000 }, () => {
  assert.throws(() => gerarMarca(new Set(['AAAA']), () => 0));
});

test('normalizar tira largura zero e troca NBSP', () => {
  assert.equal(normalizar('a​b‌‍﻿c d'), 'abc d');
});

test('acharBlocos: bloco simples, aberto por pedido ou contexto', () => {
  assert.deepEqual(acharBlocos(bloco(K, 'faça X'), validas), [{ marca: K, conteudo: 'faça X' }]);
  const t = `${aberturaContexto(K)}\nresumo\n${fechamento(K)}`;
  assert.deepEqual(acharBlocos(t, validas), [{ marca: K, conteudo: 'resumo' }]);
});

test('acharBlocos: marca fora de marcasValidas é ignorada', () => {
  assert.deepEqual(acharBlocos(bloco('ZZZZ', 'forjado'), validas), []);
  assert.deepEqual(acharBlocos(bloco(K, 'x'), new Set()), []);
});

test('acharBlocos: tolera renderização (espaços, NBSP, largura zero, caixa; negrito e código chegam sem crase/asterisco)', () => {
  const t = '[[ pedido k7q2 ]]​\nfaça **X**\n[[​Fim  K7q2]]';
  assert.deepEqual(acharBlocos(t, validas), [{ marca: K, conteudo: 'faça **X**' }]);
});

test('acharBlocos: sem fechamento ou conteúdo vazio não conta', () => {
  assert.deepEqual(acharBlocos(`${aberturaPedido(K)}\nainda escrev`, validas), []);
  assert.deepEqual(acharBlocos(`${aberturaPedido(K)}\n  \n${fechamento(K)}`, validas), []);
});

test('acharBlocos: marcas diferentes saem todas, na ordem do texto', () => {
  const t = `${bloco(J, 'segundo na lista')}\ntexto\n${bloco(K, 'primeiro na lista')}`;
  assert.deepEqual(acharBlocos(t, validas), [
    { marca: J, conteudo: 'segundo na lista' },
    { marca: K, conteudo: 'primeiro na lista' },
  ]);
});

test('acharBlocos: citação das marcas ANTES do bloco verdadeiro', () => {
  const t = `vou usar ${aberturaPedido(K)} e ${fechamento(K)}:\n${bloco(K, 'de verdade')}`;
  assert.deepEqual(acharBlocos(t, validas), [{ marca: K, conteudo: 'de verdade' }]);
});

test('acharBlocos: citação das marcas DEPOIS do bloco verdadeiro', () => {
  const t = `${bloco(K, 'de verdade')}\nusei ${aberturaPedido(K)} e ${fechamento(K)} acima.`;
  assert.deepEqual(acharBlocos(t, validas), [{ marca: K, conteudo: 'de verdade' }]);
});

test('acharBlocos: sem candidato sozinho na linha, vale o último', () => {
  const t = `a ${aberturaPedido(K)} um ${fechamento(K)} b ${aberturaPedido(K)} dois ${fechamento(K)}`;
  assert.deepEqual(acharBlocos(t, validas), [{ marca: K, conteudo: 'dois' }]);
});

test('acharBlocos: com dois candidatos sozinhos na linha, vale o último', () => {
  const t = `${bloco(K, 'um')}\n${bloco(K, 'dois')}`;
  assert.deepEqual(acharBlocos(t, validas), [{ marca: K, conteudo: 'dois' }]);
});

test('terminouComMarca: marca na última linha não vazia', () => {
  assert.ok(terminouComMarca(`resposta\n${pronto(R)}`, R));
  assert.ok(terminouComMarca(`resposta pronta ${pronto(R)}.  \n\n`, R));
  assert.ok(terminouComMarca(`x\n[[ pronto r8w4 ]]​`, R));
});

test('terminouComMarca: citação no meio, texto depois ou marca errada não contam', () => {
  assert.ok(!terminouComMarca(`termine com ${pronto(R)} ok\nainda escrevendo`, R));
  assert.ok(!terminouComMarca(`${pronto(R)} e mais texto`, R));
  assert.ok(!terminouComMarca(`resposta\n${pronto('ZZZZ')}`, R));
  assert.ok(!terminouComMarca('', R));
});

test('removerPronto tira a marca do fim e faz trim; sem marca só faz trim', () => {
  assert.equal(removerPronto(`  linha 1\nlinha 2 ${pronto(R)}.\n\n`, R), 'linha 1\nlinha 2');
  assert.equal(removerPronto(`${pronto(R)}`, R), '');
  assert.equal(removerPronto(`cita ${pronto(R)} no meio\nfim `, R), `cita ${pronto(R)} no meio\nfim`);
});

test('acharBoletim: acha o bloco do boletim com a marca, tolerando a renderização', () => {
  assert.equal(acharBoletim(`${aberturaBoletim(K)}\nfalta: nada\n${fechamento(K)}`, K), 'falta: nada');
  assert.equal(acharBoletim('[[ boletim k7q2 ]]\nx\n[[FIM K7Q2]]', 'k7q2'), 'x');
  assert.equal(acharBoletim(`${aberturaBoletim(K)}\nx\n${fechamento(K)}`, J), null);
});

test('delegar e boletim não se enxergam: cada um só acha os blocos dele', () => {
  const doBoletim = `${aberturaBoletim(K)}\nx\n${fechamento(K)}`;
  assert.deepEqual(acharBlocos(doBoletim, validas), []);
  assert.equal(acharBoletim(bloco(K, 'x'), K), null);
});
