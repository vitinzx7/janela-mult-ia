import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECISOES_PRO_COORDENADOR, RegistroDeDecisoes, registroEmTexto } from '../src/nucleo/registro';

test('anota em ordem, numera e só acrescenta', () => {
  const r = new RegistroDeDecisoes();
  assert.equal(r.ultimo, 0);
  r.anotar('aprovado', 'pedido de boletim da tarefa "A"', 10);
  r.anotar('recusado', 'resposta de Gemini 1 pra Claude 1', 20);
  assert.equal(r.ultimo, 2);
  assert.deepEqual(
    r.todas().map((d) => [d.numero, d.decisao, d.em]),
    [
      [1, 'aprovado', 10],
      [2, 'recusado', 20],
    ],
  );
  assert.throws(() => {
    (r.todas()[0] as { oQue: string }).oQue = 'outra coisa';
  }, 'a decisão anotada não muda');
});

test('linha anotada vira uma linha só e é cortada se passar de 300 caracteres', () => {
  const r = new RegistroDeDecisoes();
  const d = r.anotar('aprovado', `  tarefa\n\nnova   ${'x'.repeat(400)}`, 0);
  assert.equal(d.oQue.includes('\n'), false);
  assert.equal(d.oQue.startsWith('tarefa nova x'), true);
  assert.equal(d.oQue.length, 300);
  assert.equal(d.oQue.endsWith('…'), true);
});

test('pro coordenador vão as últimas 50, mas sempre todas as de depois do último boletim dele', () => {
  const r = new RegistroDeDecisoes();
  for (let i = 1; i <= 80; i++) r.anotar('aprovado', `d${i}`, i);
  const ultimas = r.proCoordenador(80);
  assert.equal(ultimas.length, DECISOES_PRO_COORDENADOR);
  assert.equal(ultimas[0]?.oQue, 'd31');
  // O boletim anterior viu até a decisão 10: as 70 de depois vão todas.
  const desde10 = r.proCoordenador(10);
  assert.equal(desde10.length, 70);
  assert.equal(desde10[0]?.oQue, 'd11');
});

test('em texto: uma decisão por linha, com a hora e quantas ficaram de fora', () => {
  const r = new RegistroDeDecisoes();
  assert.equal(registroEmTexto(r.todas(), 0), 'Nenhuma decisão ainda.');
  r.anotar('aprovado', 'pedido de boletim da tarefa "A"', 1);
  r.anotar('recusado', 'tarefa nova pedida pelo coordenador', 2);
  const hora = (em: number) => `h${em}`;
  assert.equal(
    registroEmTexto(r.todas(), 3, hora),
    '(3 decisões mais antigas ficaram de fora)\n- h1 aprovado: pedido de boletim da tarefa "A"\n- h2 recusado: tarefa nova pedida pelo coordenador',
  );
});
