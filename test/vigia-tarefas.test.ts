import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tarefas } from '../src/nucleo/tarefas';
import type { Adaptador, NovaTarefa, TarefaId } from '../src/nucleo/tipos';
import { type Olhada, VigiaDeTarefas } from '../src/nucleo/vigia';
import { AdaptadorFalso, type Quadro } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

const NOVA: NovaTarefa = { ia: 'claude', modelo: 'Opus 5.5', forca: 'alta', pedido: 'Resumir o capítulo 3' };

function montar() {
  const relogio = new RelogioFalso();
  let n = 0;
  const tarefas = new Tarefas(relogio, { limiteTravouMs: 10_000, estabilidadeMs: 2000 }, () => `t${++n}`);
  const adaptadores = new Map<TarefaId, Adaptador>();
  const vigia = new VigiaDeTarefas(tarefas, (id) => adaptadores.get(id), relogio, { intervaloMs: 1000 });
  return { relogio, tarefas, adaptadores, vigia };
}

type Montado = ReturnType<typeof montar>;

/** Cria, inicia e manda o pedido como a janela faria; o chat fica carregado. */
async function comecar(m: Montado, quadros: readonly Quadro[]): Promise<{ id: TarefaId; a: AdaptadorFalso }> {
  const criada = m.tarefas.criar(NOVA);
  assert.ok(criada.ok);
  const id = criada.valor.id;
  assert.ok(m.tarefas.iniciar(id).ok);
  const a = new AdaptadorFalso('claude', m.relogio);
  await a.abrirConversaNova();
  await a.escrever(NOVA.pedido);
  await a.enviar();
  a.responderCom(quadros);
  a.conversaAtualId = 'conv-1';
  m.adaptadores.set(id, a);
  return { id, a };
}

/** Roda o polling por `ms` de tempo virtual. Devolve todas as passadas. */
async function rodarPor(m: Montado, ms: number): Promise<Olhada[]> {
  const fim = m.relogio.agora() + ms;
  const olhadas: Olhada[] = [];
  await m.vigia.rodar(
    () => m.relogio.agora() >= fim,
    (o) => olhadas.push(o),
  );
  return olhadas;
}

const estado = (m: Montado, id: TarefaId) => m.tarefas.pegar(id)?.estado;

test('olha de intervalo em intervalo e leva a tarefa de rodando pra aguardando quando a IA para', async () => {
  const m = montar();
  const { id } = await comecar(m, [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'resumo pronto', gerando: false },
  ]);
  const olhadas = await rodarPor(m, 10_000);
  assert.equal(olhadas.length, 10);
  assert.equal(estado(m, id), 'aguardando');
  const mudancas = olhadas.flatMap((o) => o.mudancas);
  assert.deepEqual(mudancas, [{ tarefa: id, de: 'rodando', para: 'aguardando' }]);
  assert.equal(m.tarefas.pegar(id)?.trocas, 1);
});

test('gerando sem texto novo passa do limite e vira travou; texto novo volta pra rodando', async () => {
  const m = montar();
  const { id } = await comecar(m, [
    { emMs: 0, texto: 'comecei', gerando: true },
    { emMs: 40_000, texto: 'comecei e continuei', gerando: true },
  ]);
  await rodarPor(m, 12_000);
  assert.equal(estado(m, id), 'travou');
  await rodarPor(m, 30_000);
  assert.equal(estado(m, id), 'rodando');
});

test('tarefa pronta que recebe mensagem do Vitin direto no chat volta pra rodando', async () => {
  const m = montar();
  const { id, a } = await comecar(m, [{ emMs: 0, texto: 'feito', gerando: false }]);
  await rodarPor(m, 6000);
  assert.equal(estado(m, id), 'aguardando');
  assert.ok(m.tarefas.marcarPronta(id).ok);
  await rodarPor(m, 3000);
  assert.equal(estado(m, id), 'pronta');
  a.vitinMandou('agora faz outra coisa', [{ emMs: 0, texto: 'outra coisa', gerando: true }]);
  await rodarPor(m, 3000);
  assert.equal(estado(m, id), 'rodando');
});

test('chat fechado, tarefa na fila e chat não carregado não são lidos', async () => {
  const m = montar();
  const fechada = await comecar(m, [{ emMs: 0, texto: 'x', gerando: true }]);
  m.tarefas.fecharChat(fechada.id);
  const naFila = m.tarefas.criar(NOVA);
  assert.ok(naFila.ok);
  const semAdaptador = await comecar(m, [{ emMs: 0, texto: 'y', gerando: true }]);
  m.adaptadores.delete(semAdaptador.id);
  let leituras = 0;
  fechada.a.aoLer = () => leituras++;
  const olhada = await m.vigia.olhar();
  assert.equal(leituras, 0);
  assert.equal(olhada.lidas, 0);
  assert.deepEqual(olhada.erros, []);
  assert.equal(estado(m, fechada.id), 'rodando');
  assert.equal(estado(m, naFila.valor.id), 'na-fila');
});

test('erro de leitura de um chat não muda a tarefa nem atrapalha os outros', async () => {
  const m = montar();
  const ruim = await comecar(m, [{ emMs: 0, texto: 'a', gerando: true }]);
  const boa = await comecar(m, [{ emMs: 0, texto: 'b', gerando: false }]);
  ruim.a.falharProximasLeituras(1);
  const primeira = await m.vigia.olhar();
  assert.equal(primeira.lidas, 1);
  assert.equal(primeira.erros.length, 1);
  assert.equal(primeira.erros[0]?.tarefa, ruim.id);
  assert.match(primeira.erros[0]?.erro ?? '', /falha injetada/);
  assert.equal(estado(m, ruim.id), 'rodando');
  assert.equal(m.tarefas.pegar(ruim.id)?.vistaEm, null);
  // A leitura seguinte funciona: o erro não ficou grudado.
  const segunda = await m.vigia.olhar();
  assert.deepEqual(segunda.erros, []);
  assert.equal(segunda.lidas, 2);
  assert.notEqual(m.tarefas.pegar(boa.id)?.vistaEm, null);
});

test('rodar para na hora quando é cancelado, sem olhar de novo', async () => {
  const m = montar();
  await comecar(m, [{ emMs: 0, texto: 'x', gerando: true }]);
  let passadas = 0;
  await m.vigia.rodar(
    () => passadas >= 2,
    () => passadas++,
  );
  assert.equal(passadas, 2);
  // Cancelado antes de começar: nem olha.
  let chamou = false;
  await m.vigia.rodar(
    () => true,
    () => {
      chamou = true;
    },
  );
  assert.equal(chamou, false);
});

test('olhar sem tarefa nenhuma devolve uma olhada vazia', async () => {
  const m = montar();
  assert.deepEqual(await m.vigia.olhar(), { lidas: 0, mudancas: [], erros: [] });
});

/** A mesma conversa muda só de IA: gera sem soltar texto por 20 s, pra ver quem passa do limite. */
async function silencioPor20s(ia: 'claude' | 'gemini', opcoes: ConstructorParameters<typeof Tarefas>[1]) {
  const relogio = new RelogioFalso();
  const tarefas = new Tarefas(relogio, opcoes, () => 't1');
  const criada = tarefas.criar({ ...NOVA, ia });
  assert.ok(criada.ok);
  assert.ok(tarefas.iniciar('t1').ok);
  const a = new AdaptadorFalso(ia, relogio);
  await a.abrirConversaNova();
  await a.escrever(NOVA.pedido);
  await a.enviar();
  a.responderCom([{ emMs: 0, texto: 'pensando alto', gerando: true }]);
  a.conversaAtualId = 'conv-1';
  const vigia = new VigiaDeTarefas(tarefas, () => a, relogio, { intervaloMs: 1000 });
  await vigia.rodar(() => relogio.agora() >= 20_000);
  return tarefas.pegar('t1')?.estado;
}

test('limite do travou por IA: o de cada IA vale no lugar do geral', async () => {
  const opcoes = { limiteTravouMs: 60_000, limiteTravouPorIaMs: { gemini: 10_000 } };
  assert.equal(await silencioPor20s('gemini', opcoes), 'travou');
  assert.equal(await silencioPor20s('claude', opcoes), 'rodando');
});

test('limite do travou: sem opção nenhuma, o padrão é de 5 minutos', async () => {
  assert.equal(await silencioPor20s('claude', {}), 'rodando');
  const relogio = new RelogioFalso();
  const tarefas = new Tarefas(relogio, {}, () => 't1');
  tarefas.criar(NOVA);
  tarefas.iniciar('t1');
  const a = new AdaptadorFalso('claude', relogio);
  await a.abrirConversaNova();
  await a.escrever('x');
  await a.enviar();
  a.responderCom([{ emMs: 0, texto: 'parado', gerando: true }]);
  a.conversaAtualId = 'conv-1';
  const vigia = new VigiaDeTarefas(tarefas, () => a, relogio, { intervaloMs: 3000 });
  await vigia.rodar(() => relogio.agora() >= 297_000);
  assert.equal(tarefas.pegar('t1')?.estado, 'rodando');
  await vigia.rodar(() => relogio.agora() >= 303_000);
  assert.equal(tarefas.pegar('t1')?.estado, 'travou');
});

test('rodar olha mesmo sem ninguém escutando as passadas', async () => {
  const m = montar();
  const { id } = await comecar(m, [{ emMs: 0, texto: 'x', gerando: false }]);
  await m.vigia.rodar(() => m.relogio.agora() >= 5000);
  assert.equal(estado(m, id), 'aguardando');
});
