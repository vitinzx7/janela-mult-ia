import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PassadaDasTarefas } from '../src/nucleo/coordenacao';
import { aberturaBoletim, aberturaTarefa, fechamento } from '../src/nucleo/marcas';
import { Nucleo } from '../src/nucleo/nucleo';
import type { ChatId, EnvioPendente, IaId, NovaTarefa, Resultado, TarefaId, TipoEnvio } from '../src/nucleo/tipos';
import { AdaptadorFalso, type Quadro } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

function ok<T>(r: Resultado<T>): T {
  if (!r.ok) assert.fail(r.erro);
  return r.valor;
}

function falhou(r: Resultado<unknown>): string {
  if (r.ok) assert.fail('devia ter dado erro');
  return r.erro;
}

const NOVA: NovaTarefa = { ia: 'claude', modelo: 'Opus 5.5', forca: 'alta', pedido: 'Resumir o capítulo 3' };

/** "claude-2" -> "Claude 2". */
function nomeDe(id: ChatId): string {
  const [ia = '', n = ''] = id.split('-');
  const nomes: Record<string, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' };
  return `${nomes[ia] ?? ia} ${n}`;
}

/** O código que o texto da janela entrega ("Código: K7Q2."). */
function codigoDe(texto: string): string {
  const m = /Código: ([A-Z0-9]{4})\./.exec(texto);
  assert.ok(m?.[1], `sem código em: ${texto}`);
  return m[1];
}

const respondeu = (texto: string): Quadro[] => [
  { emMs: 0, texto: null, gerando: true },
  { emMs: 1000, texto, gerando: false },
];

const blocoDeBoletim = (marca: string, campos: Record<string, string>): string =>
  [
    'Segue o boletim.',
    aberturaBoletim(marca),
    ...Object.entries(campos).map(([k, v]) => `${k}: ${v}`),
    fechamento(marca),
  ].join('\n');

async function montar(opcoes: { limiteDaFila?: number } = {}) {
  const relogio = new RelogioFalso(10_000_000);
  let n = 0;
  let t = 0;
  let a = 0;
  const nucleo = new Nucleo({
    relogio,
    gerarId: () => `envio-${++n}`,
    sufixoDeArquivo: () => `arq${++a}`,
    opcoesVigia: { tempoMaximoMs: 60_000 },
    coordenacao: { gerarIdDeTarefa: () => `t${++t}`, hora: (em) => `h${em}`, ...opcoes },
  });
  const ias = new Map<ChatId, AdaptadorFalso>();
  const abrir = async (id: ChatId): Promise<AdaptadorFalso> => {
    const ad = new AdaptadorFalso(id.split('-')[0] as IaId, relogio);
    ias.set(id, ad);
    ok(await nucleo.abrirChat(id, nomeDe(id), ad));
    return ad;
  };
  return { nucleo, relogio, ias, abrir, coord: nucleo.coordenacao };
}

type Bancada = Awaited<ReturnType<typeof montar>>;

/** Passadas do polling por `ms` de tempo virtual (a cada 500 ms). */
async function olharPor(b: Bancada, ms: number): Promise<PassadaDasTarefas[]> {
  const passadas: PassadaDasTarefas[] = [];
  for (let feito = 0; feito < ms; feito += 500) {
    passadas.push(await b.coord.olhar());
    b.relogio.avancar(500);
  }
  return passadas;
}

const estado = (b: Bancada, id: TarefaId) => b.coord.tarefas.pegar(id)?.estado;

function soUm(b: Bancada, tipo: TipoEnvio): EnvioPendente {
  const achados = b.nucleo.pendentes().filter((e) => e.tipo === tipo);
  assert.equal(achados.length, 1, `esperava 1 envio ${tipo}, tem ${achados.length}`);
  return achados[0]!;
}

/** Cria a tarefa, abre o chat dela (como o main faria) e começa. O adaptador responde ao pedido com `resposta`. */
async function tarefaComecada(b: Bancada, chat: ChatId, resposta = 'Resumo pronto.') {
  const id = ok(b.coord.criarTarefa(NOVA)).id;
  const chamadas = b.coord.chamarDaFila();
  assert.ok(chamadas.some((t) => t.id === id));
  const ad = await b.abrir(chat);
  ad.aoEnviar = (texto) => (texto === NOVA.pedido ? respondeu(resposta) : null);
  ok(await b.coord.comecar(id, chat, { enviar: true }));
  ad.conversaAtualId = `conv-${chat}`;
  await olharPor(b, 5000);
  assert.equal(estado(b, id), 'aguardando');
  return { id, ad };
}

/** A IA da tarefa responde ao pedido de boletim com o bloco (lendo o código do próprio pedido). */
function responderBoletim(ad: AdaptadorFalso, campos: Record<string, string>): void {
  ad.aoEnviar = (texto) => (texto.includes('[[BOLETIM') ? respondeu(blocoDeBoletim(codigoDe(texto), campos)) : null);
}

// ---------- tarefas ----------

test('a tarefa nasce na fila, a fila chama, a janela escreve e envia o pedido e a tarefa roda até aguardar', async () => {
  const b = await montar();
  const id = ok(b.coord.criarTarefa(NOVA)).id;
  assert.equal(estado(b, id), 'na-fila');
  const ad = await b.abrir('claude-2');
  ad.aoEnviar = () => respondeu('Resumo pronto.');
  assert.deepEqual(
    b.coord.chamarDaFila().map((t) => t.id),
    [id],
  );
  ok(await b.coord.comecar(id, 'claude-2', { enviar: true }));
  assert.deepEqual(ad.enviados, [NOVA.pedido]);
  assert.equal(b.coord.chatDe(id), 'claude-2');
  assert.equal(b.coord.tarefaDoChat('claude-2'), id);
  assert.equal(estado(b, id), 'rodando');
  await olharPor(b, 5000);
  assert.equal(estado(b, id), 'aguardando');
  assert.equal(b.coord.tarefas.pegar(id)?.trocas, 1);
});

test('sem conseguir escolher o modelo, o pedido fica escrito sem enviar e a vez é do Vitin', async () => {
  const b = await montar();
  const id = ok(b.coord.criarTarefa(NOVA)).id;
  b.coord.chamarDaFila();
  const ad = await b.abrir('claude-2');
  ok(await b.coord.comecar(id, 'claude-2', { enviar: false }));
  assert.deepEqual(ad.escritos, [NOVA.pedido]);
  assert.deepEqual(ad.enviados, []);
  await olharPor(b, 5000);
  assert.equal(estado(b, id), 'aguardando');
  assert.equal(b.coord.tarefas.pegar(id)?.trocas, 0);
});

test('a fila segura a terceira tarefa até uma das duas parar de gerar', async () => {
  const b = await montar();
  const ids = [1, 2, 3].map(() => ok(b.coord.criarTarefa(NOVA)).id);
  const chamadas = b.coord.chamarDaFila().map((t) => t.id);
  assert.deepEqual(chamadas, ids.slice(0, 2));
  const chats = ['claude-2', 'claude-3'];
  const longa: Quadro[] = [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 20_000, texto: 'demorou', gerando: false },
  ];
  for (const [i, chat] of chats.entries()) {
    const ad = await b.abrir(chat);
    ad.aoEnviar = () => (i === 0 ? respondeu('rápida') : longa);
    ok(await b.coord.comecar(ids[i]!, chat, { enviar: true }));
  }
  assert.deepEqual(b.coord.chamarDaFila(), [], 'as duas vagas estão ocupadas');
  assert.equal(b.coord.fila.posicoes(b.coord.tarefas.todas()).get(ids[2]!), 1);
  await olharPor(b, 5000);
  assert.equal(estado(b, ids[0]!), 'aguardando');
  assert.equal(estado(b, ids[1]!), 'rodando');
  assert.deepEqual(
    b.coord.chamarDaFila().map((t) => t.id),
    [ids[2]],
  );
});

test('começo que falha devolve a tarefa pra fila', async () => {
  const b = await montar();
  const id = ok(b.coord.criarTarefa(NOVA)).id;
  b.coord.chamarDaFila();
  const ad = await b.abrir('claude-2');
  ad.escrever = async () => {
    throw new Error('caixa sumiu');
  };
  assert.match(falhou(await b.coord.comecar(id, 'claude-2', { enviar: true })), /caixa sumiu/);
  assert.equal(estado(b, id), 'na-fila');
  assert.equal(b.coord.chatDe(id), null);
  assert.equal(b.coord.fila.estaComecando(id), false);
});

test('chat de tarefa fica fora das linhas', async () => {
  const b = await montar();
  await b.abrir('chatgpt-1');
  await tarefaComecada(b, 'claude-2');
  assert.match(falhou(await b.nucleo.ligar('claude-2', 'chatgpt-1')), /chat de tarefa: fica fora das linhas/);
  assert.match(falhou(await b.nucleo.ligar('chatgpt-1', 'claude-2')), /fora das linhas/);
  assert.deepEqual(b.nucleo.foto().linhas, []);
});

test('pedir boletim agora: vai pra Aprovação com a marca; aprovado, a resposta vira boletim e o bloco é dado', async () => {
  const b = await montar();
  const { id, ad } = await tarefaComecada(b, 'claude-2');
  const marca = ok(b.coord.pedirBoletim(id));
  assert.deepEqual(b.coord.marcasDoBoletim(id), [marca]);
  assert.deepEqual(b.coord.marcasParaEsconder('claude-2'), [marca]);
  assert.match(falhou(b.coord.pedirBoletim(id)), /já tem um pedido/i);
  const envio = soUm(b, 'boletim');
  assert.equal(envio.destino, 'claude-2');
  assert.equal(envio.marca, marca);
  assert.equal(envio.texto.includes(`Código: ${marca}.`), true);
  assert.equal(ad.enviados.length, 1, 'nada sai antes do OK');
  responderBoletim(ad, { pedido: 'resumir o cap. 3', entregue: 'o resumo', falta: 'concluído' });
  ok(await b.nucleo.aprovar(envio.id));
  assert.equal(ad.enviados.length, 2);
  const passadas = await olharPor(b, 5000);
  const boletim = b.coord.tarefas.ultimoBoletim(id);
  assert.deepEqual(boletim?.ia, { pedido: 'resumir o cap. 3', entregue: 'o resumo', falta: 'concluído' });
  assert.equal(boletim?.feitoNaTroca, 2, 'feito depois de a troca do pedido ser contada');
  assert.equal(estado(b, id), 'aguardando', 'o boletim não marca pronta sozinho');
  assert.equal(b.coord.boletimPendente(id), false);
  assert.ok(passadas.some((p) => p.recados.some((r) => r.startsWith('Boletim 1 da tarefa "Resumir o capítulo 3"'))));
  assert.deepEqual(
    b.nucleo.decisoes().map((d) => d.oQue),
    ['pedido de boletim da tarefa "Resumir o capítulo 3"'],
  );
});

test('campo grande é cortado e a tela sabe quais campos foram cortados', async () => {
  const b = await montar();
  const { id, ad } = await tarefaComecada(b, 'claude-2');
  ok(b.coord.pedirBoletim(id));
  responderBoletim(ad, { pedido: 'p', entregue: 'palavra '.repeat(200), falta: 'f' });
  ok(await b.nucleo.aprovar(soUm(b, 'boletim').id));
  await olharPor(b, 5000);
  assert.deepEqual(b.coord.cortados(id), { 1: ['entregue'] });
  assert.equal(b.coord.tarefas.ultimoBoletim(id)?.ia.entregue.endsWith(' [cortado pela janela]'), true);
});

test('resposta sem o bloco: nada é guardado e a tarefa fica com o aviso de boletim ausente', async () => {
  const b = await montar();
  const { id, ad } = await tarefaComecada(b, 'claude-2');
  ok(b.coord.pedirBoletim(id));
  ad.aoEnviar = () => respondeu('Não sei fazer boletim.');
  ok(await b.nucleo.aprovar(soUm(b, 'boletim').id));
  const passadas = await olharPor(b, 5000);
  assert.equal(b.coord.tarefas.boletins(id).length, 0);
  assert.match(b.coord.boletimAusente(id) ?? '', /não trouxe o bloco/);
  assert.ok(passadas.some((p) => p.recados.some((r) => r.includes('não veio'))));
});

test('pedido de boletim aprovado com a IA respondendo de novo não vai: continua na fila', async () => {
  const b = await montar();
  const { id, ad } = await tarefaComecada(b, 'claude-2');
  ok(b.coord.pedirBoletim(id));
  ad.vitinMandou('mais uma coisa', [{ emMs: 0, texto: null, gerando: true }]);
  await olharPor(b, 1000);
  assert.equal(estado(b, id), 'rodando');
  const envio = soUm(b, 'boletim');
  assert.match(falhou(await b.nucleo.aprovar(envio.id)), /continua na fila/);
  assert.equal(b.nucleo.pendentes().length, 1);
});

test('marcar pronta pede o boletim antes; a tarefa fica pronta quando ele chega', async () => {
  const b = await montar();
  const { id, ad } = await tarefaComecada(b, 'claude-2');
  assert.match(ok(b.coord.marcarPronta(id)), /Pedido de boletim na Aprovação/);
  assert.equal(estado(b, id), 'aguardando');
  responderBoletim(ad, { pedido: 'p', entregue: 'e', falta: 'concluído' });
  ok(await b.nucleo.aprovar(soUm(b, 'boletim').id));
  await olharPor(b, 5000);
  assert.equal(estado(b, id), 'pronta');
  assert.equal(b.coord.tarefas.boletins(id).length, 1);
});

test('marcar pronta e recusar o boletim: fica pronta sem boletim', async () => {
  const b = await montar();
  const { id } = await tarefaComecada(b, 'claude-2');
  ok(b.coord.marcarPronta(id));
  ok(b.nucleo.rejeitar(soUm(b, 'boletim').id));
  assert.equal(estado(b, id), 'pronta');
  assert.equal(b.coord.tarefas.boletins(id).length, 0);
  assert.equal(b.nucleo.decisoes().at(-1)?.decisao, 'recusado');
});

test('marcar pronta com o chat fechado ou a IA rodando', async () => {
  const b = await montar();
  const { id } = await tarefaComecada(b, 'claude-2');
  ok(await b.nucleo.fecharChat('claude-2'));
  assert.equal(b.coord.tarefas.pegar(id)?.chatAberto, false);
  assert.match(ok(b.coord.marcarPronta(id)), /sem boletim: o chat estava fechado/);
  assert.equal(estado(b, id), 'pronta');

  const outra = ok(b.coord.criarTarefa(NOVA)).id;
  b.coord.chamarDaFila();
  const ad = await b.abrir('claude-3');
  ad.aoEnviar = () => [{ emMs: 0, texto: null, gerando: true }];
  ok(await b.coord.comecar(outra, 'claude-3', { enviar: true }));
  assert.match(falhou(b.coord.marcarPronta(outra)), /ainda está respondendo/);
});

test('fechar o chat enquanto a IA gera espera ela parar', async () => {
  const b = await montar();
  const id = ok(b.coord.criarTarefa(NOVA)).id;
  b.coord.chamarDaFila();
  const ad = await b.abrir('claude-2');
  ad.aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 4000, texto: 'feito', gerando: false },
  ];
  ok(await b.coord.comecar(id, 'claude-2', { enviar: true }));
  assert.equal(ok(b.coord.pedirFechar(id)), 'quando-parar');
  assert.equal(b.coord.vaiFecharQuandoParar(id), true);
  const passadas = await olharPor(b, 10_000);
  const fechar = passadas.flatMap((p) => p.fechar);
  assert.deepEqual(fechar, ['claude-2']);
  assert.equal(estado(b, id), 'aguardando');
  ok(await b.nucleo.fecharChat('claude-2'));
  assert.equal(b.coord.chatDe(id), null);
  assert.equal(ok(b.coord.pedirFechar(id)), 'ja-fechado');
});

test('reabrir o chat da tarefa liga de novo a tarefa a ele', async () => {
  const b = await montar();
  const { id } = await tarefaComecada(b, 'claude-2');
  ok(await b.nucleo.fecharChat('claude-2'));
  await b.abrir('claude-4');
  ok(b.coord.chatAbriu(id, 'claude-4'));
  assert.equal(b.coord.chatDe(id), 'claude-4');
  assert.equal(b.coord.tarefas.pegar(id)?.chatAberto, true);
});

// ---------- coordenador ----------

/** Passa o crachá pra um chat sem coordenador antes e aprova o arquivo. Devolve o código das tarefas. */
async function primeiroCoordenador(b: Bancada, chat: ChatId): Promise<{ ad: AdaptadorFalso; codigo: string }> {
  const ad = b.ias.get(chat) ?? (await b.abrir(chat));
  assert.match(ok(b.coord.passarCracha(chat)), /arquivo do coordenador/);
  const pacote = soUm(b, 'pacote-do-coordenador');
  assert.equal(pacote.destino, chat);
  ok(await b.nucleo.aprovar(pacote.id));
  assert.equal(b.coord.coordenador(), chat);
  const anexo = ad.anexos.at(-1);
  assert.ok(anexo);
  return { ad, codigo: codigoDe(anexo.conteudo) };
}

test('o primeiro coordenador recebe, numa conversa nova e anexado sem enviar, objetivo, registro e boletins', async () => {
  const b = await montar();
  const { id, ad: tarefa } = await tarefaComecada(b, 'claude-2');
  ok(b.coord.pedirBoletim(id));
  responderBoletim(tarefa, { pedido: 'resumir', entregue: 'o resumo', falta: 'revisar' });
  ok(await b.nucleo.aprovar(soUm(b, 'boletim').id));
  await olharPor(b, 5000);
  ok(b.coord.definirObjetivo('Fechar a v2 da janela.'));

  const c1 = await b.abrir('claude-1');
  const { codigo } = await primeiroCoordenador(b, 'claude-1');
  assert.equal(c1.conversasNovas, 1);
  assert.deepEqual(c1.enviados, [], 'o arquivo vai anexado, sem enviar');
  const texto = c1.anexos[0]?.conteudo ?? '';
  assert.equal(c1.anexos[0]?.nome.startsWith('coordenador-'), true);
  assert.match(texto, /# Objetivo \(escrito pelo usuário\)\nFechar a v2 da janela\./);
  assert.match(texto, /você é o primeiro coordenador/);
  assert.match(texto, /aprovado: pedido de boletim da tarefa "Resumir o capítulo 3"/);
  assert.match(texto, /<<<A IA ESCREVEU\npedido: resumir\nentregue: o resumo\nfalta: revisar\nA IA ESCREVEU>>>/);
  assert.match(texto, new RegExp(`Código: ${codigo}\\.`));
  assert.equal(texto.includes(aberturaTarefa(codigo)), false, 'o exemplo nunca traz o código de verdade');
  assert.equal(
    b.nucleo.decisoes().at(-1)?.oQue,
    'passar o crachá de coordenador pra Claude 1 (arquivo do coordenador)',
  );
});

test('o coordenador fica fora das linhas, e chat ligado ou de tarefa não recebe o crachá', async () => {
  const b = await montar();
  await b.abrir('chatgpt-1');
  await b.abrir('gemini-1');
  ok(await b.nucleo.ligar('chatgpt-1', 'gemini-1'));
  await tarefaComecada(b, 'claude-2');
  assert.match(falhou(b.coord.passarCracha('chatgpt-1')), /ligado por linha/);
  assert.match(falhou(b.coord.passarCracha('claude-2')), /chat de tarefa/);
  assert.match(falhou(b.coord.passarCracha('claude-9')), /fechado/);
  await primeiroCoordenador(b, 'claude-1');
  assert.match(falhou(await b.nucleo.ligar('claude-1', 'chatgpt-1')), /o coordenador: fica fora das linhas/);
});

test('o coordenador pede tarefa com o bloco: cai na Aprovação, uma vez só, e aprovar cria a tarefa na fila', async () => {
  const b = await montar();
  const { ad, codigo } = await primeiroCoordenador(b, 'claude-1');
  const resposta = [
    'Vou pedir duas tarefas.',
    aberturaTarefa(codigo),
    'ia: Gemini',
    'modelo: 3 Pro',
    'força: alta',
    'pedido: revisar o README da v2',
    'e listar o que está desatualizado',
    fechamento(codigo),
    aberturaTarefa(codigo),
    'ia: robô',
    'pedido: nada',
    fechamento(codigo),
    `Citação que não vale: ${aberturaTarefa(codigo)} x ${fechamento(codigo)}`,
  ].join('\n');
  ad.vitinMandou('organiza aí', respondeu(resposta));
  b.relogio.avancar(2000);
  const recados = await b.coord.varrerCoordenador();
  assert.equal(recados.length, 1);
  assert.match(recados[0] ?? '', /não entendeu/);
  const envio = soUm(b, 'tarefa-nova');
  assert.match(
    envio.texto,
    /IA: Gemini\nModelo: 3 Pro\nForça: alta\nPedido:\nrevisar o README da v2\ne listar o que está desatualizado/,
  );
  assert.deepEqual(await b.coord.varrerCoordenador(), [], 'a mesma resposta lida de novo não repete');
  assert.equal(b.nucleo.pendentes().length, 1);
  assert.equal(b.coord.tarefas.todas().length, 0, 'nada vira tarefa sem o OK');
  ok(await b.nucleo.aprovar(envio.id));
  const [t] = b.coord.tarefas.todas();
  assert.equal(t?.ia, 'gemini');
  assert.equal(t?.estado, 'na-fila');
  assert.equal(t?.pedidoInicial, 'revisar o README da v2\ne listar o que está desatualizado');
  assert.match(
    b.nucleo.decisoes().at(-1)?.oQue ?? '',
    /^tarefa nova pedida pelo coordenador Claude 1: "revisar o README/,
  );
});

test('pedido válido novo avisa a janela uma vez e a releitura não duplica o aviso nem o pedido', async () => {
  const b = await montar();
  const { ad, codigo } = await primeiroCoordenador(b, 'claude-1');
  ad.vitinMandou(
    'organiza aí',
    respondeu([aberturaTarefa(codigo), 'ia: claude', 'pedido: revisar o README', fechamento(codigo)].join('\n')),
  );
  b.relogio.avancar(2000);

  let avisos = 0;
  const cancelar = b.nucleo.inscrever(() => avisos++);
  await b.coord.varrerCoordenador();
  assert.equal(avisos, 1, 'a interface é avisada quando aparece uma nova tarefa');
  await b.coord.varrerCoordenador();
  assert.equal(avisos, 1, 'a mesma resposta não avisa novamente');
  assert.equal(b.nucleo.pendentes().filter((e) => e.tipo === 'tarefa-nova').length, 1);
  cancelar();
});

test('bloco com código errado ou de outro coordenador não vira pedido', async () => {
  const b = await montar();
  const { ad } = await primeiroCoordenador(b, 'claude-1');
  ad.vitinMandou('x', respondeu([aberturaTarefa('ZZZZ'), 'ia: claude', 'pedido: p', fechamento('ZZZZ')].join('\n')));
  b.relogio.avancar(2000);
  await b.coord.varrerCoordenador();
  assert.deepEqual(b.nucleo.pendentes(), []);
});

test('troca de crachá: o que sai escreve o boletim dele, e o novo recebe esse boletim, nunca a conversa', async () => {
  const b = await montar();
  const { ad: c1 } = await primeiroCoordenador(b, 'claude-1');
  const g1 = await b.abrir('chatgpt-1');
  assert.match(ok(b.coord.passarCracha('chatgpt-1')), /Pedido de boletim pro coordenador Claude 1/);
  assert.equal(b.coord.foraDasLinhas('chatgpt-1'), true, 'quem vai receber o crachá já fica fora das linhas');
  const pedido = soUm(b, 'boletim-do-coordenador');
  assert.equal(pedido.destino, 'claude-1');
  assert.deepEqual(b.coord.marcasParaEsconder('claude-1'), [pedido.marca]);
  c1.aoEnviar = (texto) =>
    respondeu(
      blocoDeBoletim(codigoDe(texto), {
        plano: 'terminar a G',
        prioridades: '1) fila 2) coordenador',
        perguntas: 'nenhuma',
      }),
    );
  ok(await b.nucleo.aprovar(pedido.id));
  assert.equal(b.coord.situacaoDoCoordenador().troca?.fase, 'esperando-boletim');
  await b.nucleo.ocioso();
  assert.equal(b.coord.situacaoDoCoordenador().boletins.length, 1);
  const [boletim] = b.coord.situacaoDoCoordenador().boletins;
  assert.equal(boletim?.por, 'Claude 1');
  assert.deepEqual(boletim?.coordenador, {
    plano: 'terminar a G',
    prioridades: '1) fila 2) coordenador',
    perguntas: 'nenhuma',
  });
  assert.equal(b.coord.coordenador(), 'claude-1', 'o crachá só muda quando o arquivo é aprovado');
  const pacote = soUm(b, 'pacote-do-coordenador');
  assert.equal(pacote.destino, 'chatgpt-1');
  assert.match(pacote.texto, /# Boletim do coordenador anterior \(de Claude 1, h\d+\)/);
  assert.match(pacote.texto, /<<<O COORDENADOR ANTERIOR ESCREVEU\nplano: terminar a G\n/);
  assert.equal(pacote.texto.includes('organiza'), false);
  ok(await b.nucleo.aprovar(pacote.id));
  assert.equal(b.coord.coordenador(), 'chatgpt-1');
  assert.equal(g1.conversasNovas, 1);
  assert.equal(b.coord.foraDasLinhas('claude-1'), false, 'quem saiu volta a ser chat normal');
  assert.notEqual(codigoDe(g1.anexos[0]?.conteudo ?? ''), codigoDe(c1.anexos[0]?.conteudo ?? ''), 'código novo');
});

test('coordenador que cai (recusado ou sem bloco): o novo recebe o último boletim guardado e o registro desde ele', async () => {
  const b = await montar();
  const { ad: c1 } = await primeiroCoordenador(b, 'claude-1');
  await b.abrir('chatgpt-1');
  ok(b.coord.passarCracha('chatgpt-1'));
  c1.aoEnviar = (texto) =>
    respondeu(blocoDeBoletim(codigoDe(texto), { plano: 'plano velho', prioridades: 'p', perguntas: 'q' }));
  ok(await b.nucleo.aprovar(soUm(b, 'boletim-do-coordenador').id));
  await b.nucleo.ocioso();
  ok(await b.nucleo.aprovar(soUm(b, 'pacote-do-coordenador').id));
  assert.equal(b.coord.coordenador(), 'chatgpt-1');

  // ChatGPT 1 cai: o Vitin recusa o pedido de boletim dele.
  await b.abrir('gemini-1');
  ok(b.coord.passarCracha('gemini-1'));
  ok(b.nucleo.rejeitar(soUm(b, 'boletim-do-coordenador').id));
  const pacote = soUm(b, 'pacote-do-coordenador');
  assert.match(
    pacote.texto,
    /# Último boletim guardado do coordenador \(de Claude 1, h\d+; o coordenador anterior não escreveu um novo/,
  );
  assert.match(pacote.texto, /plano: plano velho/);
  assert.match(pacote.texto, /recusado: pedido de boletim do coordenador ChatGPT 1/);
  assert.match(pacote.texto, /aprovado: passar o crachá de coordenador pra ChatGPT 1/);
  ok(await b.nucleo.aprovar(pacote.id));
  assert.equal(b.coord.coordenador(), 'gemini-1');

  // Gemini 1 responde sem o bloco: também conta como cair.
  const m1 = b.ias.get('gemini-1')!;
  await b.abrir('claude-3');
  ok(b.coord.passarCracha('claude-3'));
  m1.aoEnviar = () => respondeu('Esqueci o formato.');
  ok(await b.nucleo.aprovar(soUm(b, 'boletim-do-coordenador').id));
  await b.nucleo.ocioso();
  assert.match(soUm(b, 'pacote-do-coordenador').texto, /Último boletim guardado do coordenador \(de Claude 1/);
});

test('coordenador fechado no meio da troca: o novo recebe o último guardado; quem ia receber e fecha cancela', async () => {
  const b = await montar();
  await primeiroCoordenador(b, 'claude-1');
  await b.abrir('chatgpt-1');
  ok(b.coord.passarCracha('chatgpt-1'));
  ok(await b.nucleo.fecharChat('claude-1'));
  assert.equal(b.coord.coordenador(), null);
  const pacote = soUm(b, 'pacote-do-coordenador');
  assert.match(pacote.texto, /o coordenador anterior não deixou boletim/);
  ok(await b.nucleo.fecharChat('chatgpt-1'));
  assert.deepEqual(b.nucleo.pendentes(), []);
  assert.equal(b.coord.situacaoDoCoordenador().troca, null);
});

test('recusar o arquivo do novo deixa o crachá onde estava', async () => {
  const b = await montar();
  await b.abrir('claude-1');
  ok(b.coord.passarCracha('claude-1'));
  ok(b.nucleo.rejeitar(soUm(b, 'pacote-do-coordenador').id));
  assert.equal(b.coord.coordenador(), null);
  assert.equal(b.coord.situacaoDoCoordenador().troca, null);
  assert.equal(b.coord.foraDasLinhas('claude-1'), false);
});

test('atualizar o coordenador leva só o que mudou, anexado sem conversa nova', async () => {
  const b = await montar();
  const { id, ad: tarefa } = await tarefaComecada(b, 'claude-2');
  const outra = await tarefaComecada(b, 'claude-3');
  const { ad: c1 } = await primeiroCoordenador(b, 'claude-1');
  // A decisão de aprovar o próprio arquivo não conta como novidade.
  assert.match(falhou(b.coord.atualizarCoordenador()), /Nada novo/);
  assert.equal(b.coord.situacaoDoCoordenador().temNovidade, false);

  ok(b.coord.pedirBoletim(id));
  responderBoletim(tarefa, { pedido: 'p', entregue: 'e', falta: 'f' });
  ok(await b.nucleo.aprovar(soUm(b, 'boletim').id));
  await olharPor(b, 5000);
  assert.equal(b.coord.situacaoDoCoordenador().temNovidade, true);
  ok(b.coord.atualizarCoordenador());
  const pacote = soUm(b, 'pacote-do-coordenador');
  assert.match(pacote.texto, /^\[Janela Multi-IA\] Atualização pro coordenador/);
  assert.match(pacote.texto, /# Tarefas \(1\)/);
  assert.match(pacote.texto, new RegExp(`## Tarefa ${id}`));
  assert.equal(pacote.texto.includes(`## Tarefa ${outra.id}`), false);
  assert.equal(pacote.texto.includes('# Objetivo'), false, 'o objetivo não mudou');
  assert.match(pacote.texto, /aprovado: pedido de boletim/);
  ok(await b.nucleo.aprovar(pacote.id));
  assert.equal(c1.conversasNovas, 1, 'atualizar não abre conversa nova');
  assert.equal(c1.anexos.length, 2);
  assert.match(falhou(b.coord.atualizarCoordenador()), /Nada novo/, 'aprovar a atualização não pede outra');
});

test('objetivo tem tamanho máximo', async () => {
  const b = await montar();
  assert.match(falhou(b.coord.definirObjetivo('x'.repeat(2001))), /passou/);
  ok(b.coord.definirObjetivo('  curto  '));
  assert.equal(b.coord.situacaoDoCoordenador().objetivo, 'curto');
});
