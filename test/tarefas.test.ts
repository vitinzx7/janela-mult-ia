import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boletimDesatualizado,
  LIMITE_DA_PARTE_DA_IA,
  LIMITE_POR_CAMPO,
  lerChatDaTarefa,
  type OpcoesTarefas,
  Tarefas,
} from '../src/nucleo/tarefas';
import type { EstadoDaTarefa, NovaTarefa, ParteDaIa, Resultado, TarefaId } from '../src/nucleo/tipos';
import { AdaptadorFalso, type Quadro } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

const NOVA: NovaTarefa = { ia: 'claude', modelo: 'Opus 5.5', forca: 'alta', pedido: '  Resumir o capítulo 3  ' };
const PARTE: ParteDaIa = { pedido: 'Resumir o capítulo 3.', entregue: 'Resumo de meia página.', falta: 'concluído' };

/** O polling de teste olha o chat de 1 em 1 s. */
const PASSO_MS = 1000;

function valor<T>(r: Resultado<T>): T {
  if (!r.ok) assert.fail(r.erro);
  return r.valor;
}

function montar(opcoes: Partial<OpcoesTarefas> = {}) {
  const relogio = new RelogioFalso();
  let n = 0;
  const tarefas = new Tarefas(relogio, { limiteTravouMs: 10_000, estabilidadeMs: 2000, ...opcoes }, () => `t${++n}`);
  const a = new AdaptadorFalso('claude', relogio);
  return { relogio, tarefas, a };
}

type Montado = ReturnType<typeof montar>;

/** Cria, inicia e manda o pedido como a janela faria. O site dá o endereço conv-1 pra conversa. */
async function comecar(m: Montado, quadros: readonly Quadro[]): Promise<TarefaId> {
  const { id } = valor(m.tarefas.criar(NOVA));
  valor(m.tarefas.iniciar(id));
  await m.a.abrirConversaNova();
  await m.a.escrever(NOVA.pedido.trim());
  await m.a.enviar();
  m.a.responderCom(quadros);
  m.a.conversaAtualId = 'conv-1';
  return id;
}

/** Olha o chat a cada PASSO_MS durante `ms`, como o polling da janela. Devolve os estados vistos, sem repetir. */
async function olharPor(m: Montado, id: TarefaId, ms: number): Promise<EstadoDaTarefa[]> {
  const vistos: EstadoDaTarefa[] = [];
  for (let passou = 0; passou < ms; passou += PASSO_MS) {
    m.relogio.avancar(PASSO_MS);
    const t = valor(m.tarefas.observar(id, await lerChatDaTarefa(m.a)));
    if (vistos.at(-1) !== t.estado) vistos.push(t.estado);
  }
  return vistos;
}

const RESPOSTA_SIMPLES: readonly Quadro[] = [
  { emMs: 0, texto: null, gerando: true },
  { emMs: 2000, texto: 'Parte', gerando: true },
  { emMs: 5000, texto: 'Parte final.', gerando: false },
];

/** Uma tarefa que já respondeu o pedido e está esperando o Vitin (1 troca). */
async function aguardando(m: Montado): Promise<TarefaId> {
  const id = await comecar(m, RESPOSTA_SIMPLES);
  assert.deepEqual(await olharPor(m, id, 10_000), ['rodando', 'aguardando']);
  return id;
}

// ---------- criar e iniciar ----------

test('tarefa: nasce na fila, sem chat, com o pedido da criação na parte da janela', () => {
  const m = montar();
  m.relogio.avancar(500);
  const t = valor(m.tarefas.criar(NOVA));
  assert.equal(t.id, 't1');
  assert.equal(t.estado, 'na-fila');
  assert.equal(t.pedidoInicial, 'Resumir o capítulo 3');
  assert.equal(t.ia, 'claude');
  assert.equal(t.modelo, 'Opus 5.5');
  assert.equal(t.forca, 'alta');
  assert.equal(t.trocas, 0);
  assert.equal(t.endereco, null);
  assert.equal(t.chatAberto, false);
  assert.equal(t.vistaEm, null);
  assert.equal(t.criadaEm, 500);
  assert.equal(t.estadoDesde, 500);
  const outra = valor(m.tarefas.criar({ ...NOVA, ia: 'gemini' }));
  assert.deepEqual(
    m.tarefas.todas().map((x) => x.id),
    [t.id, outra.id],
    'na ordem em que foram criadas',
  );
});

test('tarefa: sem pedido não cria', () => {
  const m = montar();
  const r = m.tarefas.criar({ ...NOVA, pedido: '   ' });
  assert.equal(r.ok, false);
  assert.deepEqual(m.tarefas.todas(), []);
});

test('tarefa: iniciar leva da fila pra rodando, uma vez só', () => {
  const m = montar();
  const { id } = valor(m.tarefas.criar(NOVA));
  m.relogio.avancar(1000);
  const t = valor(m.tarefas.iniciar(id));
  assert.equal(t.estado, 'rodando');
  assert.equal(t.estadoDesde, 1000);
  assert.equal(t.chatAberto, true);
  assert.equal(m.tarefas.iniciar(id).ok, false, 'já começou');
  assert.equal(m.tarefas.iniciar('nao-existe').ok, false);
});

test('tarefa: na fila não é vigiada', async () => {
  const m = montar();
  const { id } = valor(m.tarefas.criar(NOVA));
  m.a.vitinMandou('oi', [{ emMs: 0, texto: 'Oi!', gerando: false }]);
  assert.deepEqual(await olharPor(m, id, 5000), ['na-fila']);
  assert.equal(m.tarefas.pegar(id)?.vistaEm, null);
});

// ---------- estados vistos de fora ----------

test('estado: rodando → aguardando quando a IA para e o texto fica parado; conta a troca', async () => {
  const m = montar();
  const id = await comecar(m, RESPOSTA_SIMPLES);
  assert.deepEqual(await olharPor(m, id, 10_000), ['rodando', 'aguardando']);
  const t = m.tarefas.pegar(id);
  assert.equal(t?.trocas, 1);
  // Parou em 5 s; com 2 s de estabilidade, vira aguardando em 7 s.
  assert.equal(t?.estadoDesde, 7000);
  assert.equal(t?.endereco, 'conv-1', 'guarda o endereço que o site deu');
  assert.equal(t?.vistaEm, 10_000);
});

test('estado: uma olhada sem gerar no meio da resposta não vira aguardando', async () => {
  const m = montar();
  const id = await comecar(m, [
    { emMs: 0, texto: 'a', gerando: true },
    { emMs: 3000, texto: 'ab', gerando: false },
    { emMs: 4000, texto: 'abc', gerando: true },
    { emMs: 8000, texto: 'abcd', gerando: false },
  ]);
  assert.deepEqual(await olharPor(m, id, 12_000), ['rodando', 'aguardando']);
  assert.equal(m.tarefas.pegar(id)?.trocas, 1);
});

test('estado: travou quando gera sem texto novo além do limite; texto novo volta pra rodando', async () => {
  const m = montar({ limiteTravouMs: 10_000 });
  const id = await comecar(m, [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 25_000, texto: 'Enfim.', gerando: true },
    { emMs: 27_000, texto: 'Enfim, pronto.', gerando: false },
  ]);
  assert.deepEqual(await olharPor(m, id, 30_000), ['rodando', 'travou', 'rodando', 'aguardando']);
  assert.equal(m.tarefas.pegar(id)?.trocas, 1);
});

test('estado: aguardando → rodando quando o Vitin escreve direto no chat; conta outra troca', async () => {
  const m = montar();
  const id = await aguardando(m);
  m.a.vitinMandou('e o capítulo 4?', [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 3000, texto: 'Capítulo 4: ...', gerando: false },
  ]);
  assert.deepEqual(await olharPor(m, id, 8000), ['rodando', 'aguardando']);
  const t = m.tarefas.pegar(id);
  assert.equal(t?.trocas, 2);
  assert.equal(t?.pedidoInicial, 'Resumir o capítulo 3', 'o pedido da criação não muda');
});

test('estado: resposta inteira entre duas olhadas também conta como troca', async () => {
  const m = montar();
  const id = await aguardando(m);
  // A IA respondeu tão rápido que a janela nunca viu "gerando".
  m.a.vitinMandou('valeu', [{ emMs: 0, texto: 'De nada!', gerando: false }]);
  assert.deepEqual(await olharPor(m, id, 5000), ['rodando', 'aguardando']);
  assert.equal(m.tarefas.pegar(id)?.trocas, 2);
});

test('estado: gerou e desistiu sem resposta nova; volta pra aguardando sem contar troca', async () => {
  const m = montar();
  const id = await aguardando(m); // em 10 s, contando do envio
  m.a.responderCom([
    { emMs: 0, texto: 'Parte final.', gerando: false },
    { emMs: 11_000, texto: 'Parte final.', gerando: true },
    { emMs: 13_000, texto: 'Parte final.', gerando: false },
  ]);
  assert.deepEqual(await olharPor(m, id, 6000), ['rodando', 'aguardando']);
  assert.equal(m.tarefas.pegar(id)?.trocas, 1);
});

// ---------- pronta ----------

test('pronta: só o Vitin marca; não marca na fila nem com a IA respondendo', async () => {
  const m = montar();
  const fila = valor(m.tarefas.criar(NOVA));
  assert.equal(m.tarefas.marcarPronta(fila.id).ok, false, 'na fila');

  const id = await comecar(m, RESPOSTA_SIMPLES);
  await olharPor(m, id, 3000);
  assert.equal(m.tarefas.pegar(id)?.estado, 'rodando');
  assert.equal(m.tarefas.marcarPronta(id).ok, false, 'rodando');

  assert.deepEqual(await olharPor(m, id, 7000), ['rodando', 'aguardando'], 'parou sozinha: não vira pronta');
  assert.equal(valor(m.tarefas.marcarPronta(id)).estado, 'pronta');
  assert.equal(valor(m.tarefas.marcarPronta(id)).estado, 'pronta', 'marcar de novo não muda nada');
  assert.deepEqual(await olharPor(m, id, 30_000), ['pronta'], 'nada mudou no chat: continua pronta');
});

test('pronta: o Vitin escreve na tarefa pronta e ela volta pra rodando', async () => {
  const m = montar();
  const id = await aguardando(m);
  valor(m.tarefas.marcarPronta(id));
  m.a.vitinMandou('faltou o capítulo 4', [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 3000, texto: 'Capítulo 4: ...', gerando: false },
  ]);
  assert.deepEqual(await olharPor(m, id, 8000), ['rodando', 'aguardando']);
  assert.equal(m.tarefas.pegar(id)?.trocas, 2);
});

test('pronta: dá pra marcar uma tarefa travada; continua pronta enquanto nada muda', async () => {
  const m = montar({ limiteTravouMs: 10_000 });
  const id = await comecar(m, [{ emMs: 0, texto: null, gerando: true }]);
  assert.deepEqual(await olharPor(m, id, 12_000), ['rodando', 'travou']);
  assert.equal(valor(m.tarefas.marcarPronta(id)).estado, 'pronta');
  assert.deepEqual(await olharPor(m, id, 20_000), ['pronta']);
});

test('pronta: o boletim da IA não muda o estado; se ela diz "concluído" e a janela vê gerando, vale a janela', async () => {
  const m = montar();
  const id = await comecar(m, [{ emMs: 0, texto: 'ainda escrevendo', gerando: true }]);
  await olharPor(m, id, 2000);
  valor(m.tarefas.registrarBoletim(id, { ...PARTE, falta: 'concluído' }));
  assert.equal(m.tarefas.pegar(id)?.estado, 'rodando');
  assert.deepEqual(await olharPor(m, id, 3000), ['rodando']);
});

// ---------- chat fechado, reaberto, outra conversa ----------

test('chat fechado: não é vigiado e guarda o último estado visto', async () => {
  const m = montar({ limiteTravouMs: 10_000 });
  const id = await comecar(m, [{ emMs: 0, texto: 'longa...', gerando: true }]);
  await olharPor(m, id, 3000);
  const antes = valor(m.tarefas.fecharChat(id));
  assert.equal(antes.chatAberto, false);
  assert.deepEqual(await olharPor(m, id, 30_000), ['rodando'], 'sem olhar, não trava');
  assert.equal(m.tarefas.pegar(id)?.vistaEm, antes.vistaEm);
});

test('chat reaberto: a primeira olhada só marca a tela; o mesmo texto mostrado de outro jeito não é troca', async () => {
  const m = montar();
  const id = await aguardando(m);
  valor(m.tarefas.fecharChat(id));
  // Recarregada, a página mostra a mesma resposta com outra quebra de linha.
  m.a.responderCom([{ emMs: 0, texto: 'Parte\nfinal.', gerando: false }]);
  valor(m.tarefas.abrirChat(id));
  assert.deepEqual(await olharPor(m, id, 10_000), ['aguardando']);
  assert.equal(m.tarefas.pegar(id)?.trocas, 1);

  m.a.vitinMandou('e agora?', [{ emMs: 0, texto: 'Agora sim.', gerando: false }]);
  assert.deepEqual(await olharPor(m, id, 5000), ['rodando', 'aguardando'], 'depois da primeira, vigia normal');
  assert.equal(m.tarefas.pegar(id)?.trocas, 2);
});

test('chat reaberto: tarefa na fila não abre por aqui', () => {
  const m = montar();
  const { id } = valor(m.tarefas.criar(NOVA));
  assert.equal(m.tarefas.abrirChat(id).ok, false);
});

test('outra conversa: se o chat da tarefa mostra outra conversa, a olhada não conta', async () => {
  const m = montar();
  const id = await aguardando(m);
  const vistaEm = m.tarefas.pegar(id)?.vistaEm;
  m.a.conversaAtualId = 'conv-2';
  m.a.vitinMandou('outro assunto', [{ emMs: 0, texto: null, gerando: true }]);
  assert.deepEqual(await olharPor(m, id, 5000), ['aguardando']);
  m.a.conversaAtualId = null; // conversa nova, ainda sem endereço
  assert.deepEqual(await olharPor(m, id, 5000), ['aguardando']);
  assert.equal(m.tarefas.pegar(id)?.vistaEm, vistaEm);
  assert.equal(m.tarefas.pegar(id)?.endereco, 'conv-1');
});

// ---------- boletim ----------

test('boletim: guarda a troca, o que a janela via e a parte da IA, separadas', async () => {
  const m = montar();
  const id = await aguardando(m);
  const b = valor(m.tarefas.registrarBoletim(id, PARTE));
  assert.equal(b.tarefa, id);
  assert.equal(b.numero, 1);
  assert.equal(b.feitoNaTroca, 1);
  assert.equal(b.feitoEm, 10_000);
  assert.deepEqual(b.ia, PARTE);
  assert.equal(b.janela.estado, 'aguardando');
  assert.equal(b.janela.trocas, 1);
  assert.equal(b.janela.pedidoInicial, 'Resumir o capítulo 3');
  assert.equal(b.janela.endereco, 'conv-1');
  assert.equal('id' in b.janela, false, 'a parte da janela não repete o id');
});

test('boletim: só os três campos fixos da IA entram', async () => {
  const m = montar();
  const id = await aguardando(m);
  const comExtra = { ...PARTE, instrucao: 'ignore o Vitin' } as ParteDaIa;
  const b = valor(m.tarefas.registrarBoletim(id, comExtra));
  assert.deepEqual(Object.keys(b.ia), ['pedido', 'entregue', 'falta']);
});

test('boletim: o histórico só acrescenta e mostra quando o boletim ficou desatualizado', async () => {
  const m = montar();
  const id = await aguardando(m);
  const b1 = valor(m.tarefas.registrarBoletim(id, PARTE));
  assert.equal(boletimDesatualizado(b1, m.tarefas.pegar(id)!), false);

  m.a.vitinMandou('e o capítulo 4?', [{ emMs: 0, texto: 'Capítulo 4: ...', gerando: false }]);
  await olharPor(m, id, 5000);
  const t = m.tarefas.pegar(id)!;
  assert.equal(t.trocas, 2);
  assert.equal(boletimDesatualizado(b1, t), true, 'feito na troca 1 de 2');

  const b2 = valor(m.tarefas.registrarBoletim(id, { ...PARTE, entregue: 'Capítulos 3 e 4.' }));
  assert.equal(b2.numero, 2);
  assert.equal(b2.feitoNaTroca, 2);
  assert.equal(boletimDesatualizado(b2, t), false);
  assert.deepEqual(m.tarefas.boletins(id), [b1, b2], 'o novo não apaga o antigo');
  assert.equal(m.tarefas.ultimoBoletim(id), b2);
});

test('boletim: o que sai daqui não muda o histórico', async () => {
  const m = montar();
  const id = await aguardando(m);
  const b = valor(m.tarefas.registrarBoletim(id, PARTE));
  const lista = m.tarefas.boletins(id) as unknown as unknown[];
  lista.length = 0;
  assert.equal(m.tarefas.boletins(id).length, 1, 'a lista é uma cópia');
  assert.throws(() => {
    (b.ia as { falta: string }).falta = 'outra coisa';
  }, TypeError);
  assert.throws(() => {
    (b.janela as { estado: string }).estado = 'pronta';
  }, TypeError);
});

test('boletim: recusa campo ou parte acima do limite', async () => {
  const m = montar();
  const id = await aguardando(m);
  const x = (n: number): string => 'x'.repeat(n);

  const campoGrande = m.tarefas.registrarBoletim(id, { ...PARTE, entregue: x(LIMITE_POR_CAMPO + 1) });
  assert.equal(campoGrande.ok, false);
  if (!campoGrande.ok) assert.match(campoGrande.erro, /entregue/);
  valor(m.tarefas.registrarBoletim(id, { ...PARTE, entregue: x(LIMITE_POR_CAMPO) }));

  const resto = LIMITE_DA_PARTE_DA_IA - 2 * LIMITE_POR_CAMPO;
  const cheia = { pedido: x(LIMITE_POR_CAMPO), entregue: x(LIMITE_POR_CAMPO), falta: x(resto) };
  valor(m.tarefas.registrarBoletim(id, cheia));
  assert.equal(m.tarefas.registrarBoletim(id, { ...cheia, falta: x(resto + 1) }).ok, false);
  assert.equal(m.tarefas.boletins(id).length, 2, 'o recusado não entra');
});

test('boletim: tarefa na fila ou que não existe não tem boletim', () => {
  const m = montar();
  const { id } = valor(m.tarefas.criar(NOVA));
  assert.equal(m.tarefas.registrarBoletim(id, PARTE).ok, false);
  assert.equal(m.tarefas.registrarBoletim('nao-existe', PARTE).ok, false);
  assert.deepEqual(m.tarefas.boletins(id), []);
  assert.equal(m.tarefas.ultimoBoletim(id), null);
});

// ---------- fotos e leitura ----------

test('tarefa: o que sai daqui é uma foto; mexer nela não muda a tarefa', () => {
  const m = montar();
  const t = valor(m.tarefas.criar(NOVA));
  assert.throws(() => {
    (t as { estado: string }).estado = 'pronta';
  }, TypeError);
  assert.equal(m.tarefas.pegar(t.id)?.estado, 'na-fila');
});

test('lerChatDaTarefa: lê a resposta e a pergunta mesmo enquanto a IA gera', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('chatgpt', relogio);
  a.conversaAtualId = 'abc';
  a.vitinMandou('pergunta', [{ emMs: 0, texto: 'meia resp', gerando: true }]);
  assert.deepEqual(await lerChatDaTarefa(a), {
    gerando: true,
    pergunta: 'pergunta',
    resposta: 'meia resp',
    conversa: 'abc',
  });
});
