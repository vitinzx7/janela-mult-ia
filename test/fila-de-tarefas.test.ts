import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ESPERA_DEPOIS_DE_FALHAR_MS,
  ESPERA_MAXIMA_MS,
  FilaDeTarefas,
  LIMITE_PADRAO_DA_FILA,
  ocupaVaga,
  podeDescarregar,
} from '../src/nucleo/fila-de-tarefas';
import type { EstadoDaTarefa, Tarefa } from '../src/nucleo/tipos';

function tarefa(id: string, estado: EstadoDaTarefa): Tarefa {
  return {
    id,
    ia: 'claude',
    modelo: 'Opus 5.5',
    forca: 'alta',
    pedidoInicial: `pedido ${id}`,
    endereco: null,
    estado,
    estadoDesde: 0,
    trocas: 0,
    criadaEm: 0,
    chatAberto: estado !== 'na-fila',
    vistaEm: null,
  };
}

test('o limite padrão é 2 (decidido pelo Vitin)', () => {
  assert.equal(LIMITE_PADRAO_DA_FILA, 2);
  assert.equal(new FilaDeTarefas().limite, 2);
});

test('limite inválido não passa', () => {
  assert.throws(() => new FilaDeTarefas(0));
  assert.throws(() => new FilaDeTarefas(1.5));
});

test('ocupa vaga quem está gerando: rodando e travou; o resto pode ser descarregado', () => {
  assert.equal(ocupaVaga(tarefa('a', 'rodando')), true);
  assert.equal(ocupaVaga(tarefa('a', 'travou')), true);
  for (const e of ['na-fila', 'aguardando', 'pronta'] as const) {
    assert.equal(ocupaVaga(tarefa('a', e)), false);
    assert.equal(podeDescarregar(tarefa('a', e)), true);
  }
  assert.equal(podeDescarregar(tarefa('a', 'rodando')), false);
  assert.equal(podeDescarregar(tarefa('a', 'travou')), false);
});

test('chama as primeiras da fila até encher as vagas, na ordem de criação', () => {
  const fila = new FilaDeTarefas(2);
  const tarefas = [tarefa('t1', 'na-fila'), tarefa('t2', 'na-fila'), tarefa('t3', 'na-fila')];
  assert.deepEqual(fila.chamar(tarefas, 0), ['t1', 't2']);
  // Chamar de novo não chama as mesmas: elas já estão começando e ocupam as duas vagas.
  assert.deepEqual(fila.chamar(tarefas, 0), []);
  assert.equal(fila.ocupadas(tarefas), 2);
  assert.deepEqual([...fila.posicoes(tarefas)], [['t3', 1]]);
});

test('tarefa rodando ou travada ocupa vaga; aguardando e pronta liberam', () => {
  const fila = new FilaDeTarefas(2);
  const cheias = [tarefa('t1', 'rodando'), tarefa('t2', 'travou'), tarefa('t3', 'na-fila')];
  assert.deepEqual(fila.chamar(cheias, 0), []);
  assert.deepEqual([...fila.posicoes(cheias)], [['t3', 1]]);
  const liberou = [tarefa('t1', 'aguardando'), tarefa('t2', 'travou'), tarefa('t3', 'na-fila')];
  assert.deepEqual(fila.chamar(liberou, 0), ['t3']);
});

test('quem começou passa a contar pelo estado; quem falhou espera antes de ser chamado de novo', () => {
  const fila = new FilaDeTarefas(1);
  let tarefas = [tarefa('t1', 'na-fila'), tarefa('t2', 'na-fila')];
  assert.deepEqual(fila.chamar(tarefas, 0), ['t1']);
  fila.falhou('t1', 1000);
  assert.equal(fila.estaComecando('t1'), false);
  // t1 está esperando: a vaga vai pra t2.
  assert.deepEqual(fila.chamar(tarefas, 2000), ['t2']);
  fila.comecou('t2');
  tarefas = [tarefa('t1', 'na-fila'), tarefa('t2', 'aguardando')];
  assert.deepEqual(fila.chamar(tarefas, 2000), [], 't1 ainda está na espera');
  assert.deepEqual(fila.chamar(tarefas, 1000 + ESPERA_DEPOIS_DE_FALHAR_MS), ['t1']);
});

test('a espera dobra a cada falha seguida, até o máximo, e volta ao começo quando a tarefa começa', () => {
  const fila = new FilaDeTarefas(1);
  const tarefas = [tarefa('t1', 'na-fila')];
  let agora = 0;
  assert.deepEqual(fila.chamar(tarefas, agora), ['t1']);
  const esperas = [30_000, 60_000, 120_000, 240_000, 480_000, ESPERA_MAXIMA_MS, ESPERA_MAXIMA_MS];
  for (const espera of esperas) {
    fila.falhou('t1', agora);
    assert.deepEqual(fila.chamar(tarefas, agora + espera - 1), [], `antes de ${espera}`);
    agora += espera;
    assert.deepEqual(fila.chamar(tarefas, agora), ['t1'], `depois de ${espera}`);
  }
  fila.comecou('t1');
  fila.falhou('t1', agora);
  assert.deepEqual(fila.chamar(tarefas, agora + ESPERA_DEPOIS_DE_FALHAR_MS), ['t1']);
});
