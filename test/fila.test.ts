import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FilaDeAprovacao } from '../src/nucleo/fila';
import type { IaId } from '../src/nucleo/tipos';

function novaFila(): FilaDeAprovacao {
  let n = 0;
  return new FilaDeAprovacao(() => `id-${++n}`);
}

const dados = (origem: IaId | null, destino: IaId, texto = 'abcdefgh') => ({
  tipo: 'pedido' as const,
  destino,
  origem,
  texto,
  marca: null,
});

test('adicionar gera id, estima tokens e mantém a ordem de chegada', () => {
  const f = novaFila();
  const a = f.adicionar(dados('claude', 'gemini'));
  f.adicionar(dados('claude', 'chatgpt'));
  assert.equal(a.id, 'id-1');
  assert.equal(a.tokensEstimados, 2);
  assert.deepEqual(f.pendentes().map((e) => e.id), ['id-1', 'id-2']);
});

test('o envio devolvido é congelado: ninguém troca o texto depois da prévia', () => {
  const f = novaFila();
  const envio = f.adicionar(dados('claude', 'gemini', 'texto da prévia'));
  assert.throws(() => {
    (envio as { texto: string }).texto = 'outro texto';
  });
  assert.equal(f.pegar(envio.id)?.texto, 'texto da prévia');
  assert.ok(Object.isFrozen(f.pendentes()[0]));
});

test('pendentes devolve cópia: mexer nela não muda a fila', () => {
  const f = novaFila();
  f.adicionar(dados('claude', 'gemini'));
  (f.pendentes() as unknown[]).length = 0;
  assert.equal(f.pendentes().length, 1);
});

test('pegar não tira; remover tira e devolve; id desconhecido é undefined', () => {
  const f = novaFila();
  const e = f.adicionar(dados(null, 'gemini'));
  assert.equal(f.pegar(e.id), e);
  assert.equal(f.pendentes().length, 1);
  assert.equal(f.remover(e.id), e);
  assert.equal(f.pendentes().length, 0);
  assert.equal(f.pegar('x'), undefined);
  assert.equal(f.remover(e.id), undefined);
});

test('descartarEnvolvendo tira os de origem ou destino, devolve os removidos e preserva o resto', () => {
  const f = novaFila();
  f.adicionar(dados('claude', 'gemini')); // origem
  f.adicionar(dados('chatgpt', 'claude')); // destino
  f.adicionar(dados(null, 'claude')); // destino, origem null
  f.adicionar(dados('chatgpt', 'gemini')); // não envolve
  const removidos = f.descartarEnvolvendo('claude');
  assert.deepEqual(removidos.map((e) => e.id), ['id-1', 'id-2', 'id-3']);
  assert.deepEqual(f.pendentes().map((e) => e.id), ['id-4']);
});

test('sem gerarId usa ids únicos (randomUUID)', () => {
  const f = new FilaDeAprovacao();
  const a = f.adicionar(dados(null, 'gemini'));
  const b = f.adicionar(dados(null, 'gemini'));
  assert.notEqual(a.id, b.id);
});
