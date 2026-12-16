import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nucleo, type OpcoesNucleo } from '../src/nucleo/nucleo';
import {
  ALFABETO_MARCA,
  TAMANHO_MARCA,
  aberturaContexto,
  aberturaPedido,
  fechamento,
  pronto,
} from '../src/nucleo/marcas';
import * as textos from '../src/nucleo/textos';
import type { ChatId, EnvioPendente, IaId, Resultado, TipoEnvio } from '../src/nucleo/tipos';
import { AdaptadorFalso, type Quadro } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

const TEMPO_MAXIMO = 60_000;
const CODIGO = `[${ALFABETO_MARCA}]{${TAMANHO_MARCA}}`;
const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const C1 = 'claude-1';
const G1 = 'chatgpt-1';
const M1 = 'gemini-1';
const C2 = 'claude-2';
const TRES = [C1, G1, M1] as const;
const TRIANGULO: readonly [ChatId, ChatId][] = [
  [C1, G1],
  [C1, M1],
  [G1, M1],
];

/** "claude-2" -> "Claude 2", como a mesa chama o chat. */
function nomeDe(id: ChatId): string {
  const [ia = '', n = ''] = id.split('-');
  const nomes: Record<string, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' };
  return `${nomes[ia] ?? ia} ${n}`;
}

/** Lê o código que o texto entrega junto do rótulo (nome do chat ou "contexto"), como uma IA leria. */
function codigoOpcional(texto: string, rotulo: string): string | undefined {
  return new RegExp(`\\b${escapar(rotulo)} (${CODIGO})\\b`).exec(texto)?.[1];
}

function codigo(texto: string, rotulo: string): string {
  const achado = codigoOpcional(texto, rotulo);
  assert.ok(achado, `sem código de ${rotulo} em: ${texto}`);
  return achado;
}

function prontoOpcional(texto: string): string | undefined {
  const [antes = '', depois = ''] = pronto('\u0000').split('\u0000');
  return new RegExp(`${escapar(antes)}(${CODIGO})${escapar(depois)}`).exec(texto)?.[1];
}

/** O código que o pedido manda a IA de destino escrever no fim. */
function codigoDoPronto(texto: string): string {
  const achado = prontoOpcional(texto);
  assert.ok(achado, `sem marca de pronto em: ${texto}`);
  return achado;
}

const blocoDePedido = (k: string, conteudo: string): string => `${aberturaPedido(k)}\n${conteudo}\n${fechamento(k)}`;
const blocoDeContexto = (c: string, conteudo: string): string =>
  `${aberturaContexto(c)}\n${conteudo}\n${fechamento(c)}`;

function ok<T>(r: Resultado<T>): T {
  if (!r.ok) assert.fail(r.erro);
  return r.valor;
}

function falhou(r: Resultado<unknown>): string {
  if (r.ok) assert.fail('devia ter dado erro');
  return r.erro;
}

/** Sorteio determinístico (Park-Miller): marcas diferentes a cada chamada, iguais em toda rodada. */
function sorteioFixo(semente = 12345): (max: number) => number {
  let s = semente;
  return (max) => {
    s = (s * 48271) % 2147483647;
    return s % max;
  };
}

interface Bancada {
  readonly nucleo: Nucleo;
  readonly relogio: RelogioFalso;
  /** Um adaptador falso por chat, já criado; os de `abertos` já estão abertos no núcleo. */
  readonly ias: Readonly<Record<ChatId, AdaptadorFalso>>;
}

/** Núcleo com os chats dados (claude-1, chatgpt-1, gemini-1 e claude-2 existem como falsos). */
async function montar(
  abertos: readonly ChatId[] = TRES,
  linhas: readonly [ChatId, ChatId][] = TRIANGULO,
  opcoes: Omit<Partial<OpcoesNucleo>, 'relogio'> = {},
): Promise<Bancada> {
  const relogio = new RelogioFalso();
  let n = 0;
  const nucleo = new Nucleo({
    relogio,
    gerarId: () => `envio-${++n}`,
    sortear: sorteioFixo(),
    opcoesVigia: { tempoMaximoMs: TEMPO_MAXIMO },
    ...opcoes,
  });
  const ias: Record<ChatId, AdaptadorFalso> = {};
  for (const id of [C1, G1, M1, C2]) ias[id] = new AdaptadorFalso(id.split('-')[0] as IaId, relogio);
  for (const id of abertos) ok(await nucleo.abrirChat(id, nomeDe(id), ias[id]!));
  for (const [a, b] of linhas) ok(await nucleo.ligar(a, b));
  return { nucleo, relogio, ias };
}

const ia = (b: Bancada, id: ChatId): AdaptadorFalso => {
  const a = b.ias[id];
  assert.ok(a, id);
  return a;
};

function soUm(nucleo: Nucleo, tipo: TipoEnvio): EnvioPendente {
  const achados = nucleo.pendentes().filter((e) => e.tipo === tipo);
  assert.equal(
    achados.length,
    1,
    `esperava 1 '${tipo}'; fila: ${nucleo
      .pendentes()
      .map((e) => e.tipo)
      .join(', ')}`,
  );
  const [envio] = achados;
  assert.ok(envio);
  return envio;
}

const tiposNaFila = (b: Bancada): TipoEnvio[] => b.nucleo.pendentes().map((e) => e.tipo);

/** A IA falsa responde na hora, sem gerar, com o que `responder` montar; null = fica quieta. */
function responder(a: AdaptadorFalso, responder: (recebido: string) => string | null): void {
  a.aoEnviar = (recebido) => {
    const texto = responder(recebido);
    return texto === null ? null : [{ emMs: 0, texto, gerando: false }];
  };
}

/** Troca o que está na tela da IA agora, sem gerar. */
function mostrar(a: AdaptadorFalso, texto: string): void {
  a.definirRespostaAnterior(texto);
  a.responderCom([{ emMs: 0, texto, gerando: false }]);
}

/** Tudo que foi escrito ou enviado em qualquer adaptador. */
const escritoEm = (b: Bancada): string[] => Object.values(b.ias).flatMap((a) => [...a.escritos, ...a.enviados]);

/** claude-1 mestre, instrução aprovada e um pedido pra `alvo` esperando na fila. */
async function ateOPedido(b: Bancada, alvo: ChatId = M1, conteudo = 'Resuma o capítulo 3.'): Promise<EnvioPendente> {
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  const k = codigo(instrucao.texto, nomeDe(alvo));
  responder(ia(b, C1), () => `Vou pedir.\n${blocoDePedido(k, conteudo)}`);
  ok(await b.nucleo.aprovar(instrucao.id));
  await b.nucleo.varrerMestres();
  return soUm(b.nucleo, 'pedido');
}

test('delegar ponta a ponta: instrução, bloco, pedido, pronto e resultado com código novo', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  assert.equal(instrucao.destino, C1);
  assert.equal(instrucao.origem, null);
  const kGemini = codigo(instrucao.texto, 'Gemini 1');
  assert.notEqual(codigo(instrucao.texto, 'ChatGPT 1'), kGemini);

  responder(ia(b, C1), () => `Vou pedir à Gemini.\n${blocoDePedido(kGemini, 'Resuma o capítulo 3.')}`);
  ok(await b.nucleo.aprovar(instrucao.id));
  assert.deepEqual(ia(b, C1).escritos, [instrucao.texto]);
  assert.deepEqual(ia(b, C1).enviados, [instrucao.texto]);

  await b.nucleo.varrerMestres();
  const pedido = soUm(b.nucleo, 'pedido');
  assert.equal(pedido.destino, M1);
  assert.equal(pedido.origem, C1);
  const p = codigoDoPronto(pedido.texto);
  assert.equal(pedido.texto, textos.pedido({ de: 'Claude 1', conteudo: 'Resuma o capítulo 3.', codigoPronto: p }));

  ia(b, M1).aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'O capítulo 3 fala', gerando: true },
    { emMs: 4000, texto: `O capítulo 3 fala de redes locais.\n${pronto(p)}`, gerando: false },
  ];
  ok(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(ia(b, M1).escritos, [pedido.texto]);
  await b.nucleo.ocioso();

  const resultado = soUm(b.nucleo, 'resultado');
  assert.equal(resultado.destino, C1);
  assert.equal(resultado.origem, M1);
  assert.ok(!resultado.texto.includes(p), 'o resultado não leva a marca de pronto');
  const kNovo = codigo(resultado.texto, 'Gemini 1');
  assert.notEqual(kNovo, kGemini);
  assert.equal(
    resultado.texto,
    textos.resultado({ de: 'Gemini 1', como: 'marca', texto: 'O capítulo 3 fala de redes locais.', codigoNovo: kNovo }),
  );

  ok(await b.nucleo.aprovar(resultado.id));
  assert.deepEqual(ia(b, C1).escritos, [instrucao.texto, resultado.texto]);
  assert.deepEqual(b.nucleo.pendentes(), []);
});

test('nada é escrito em adaptador nenhum antes do aprovar (fora conversa nova e comparar)', async () => {
  const b = await montar();
  assert.deepEqual(
    TRES.map((id) => ia(b, id).conversasNovas),
    [0, 0, 0],
    'ligar sem mestre não mexe nas conversas',
  );
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  // O bloco já está na tela do Claude: a varredura acha, mas só enfileira.
  mostrar(ia(b, C1), blocoDePedido(codigo(instrucao.texto, 'Gemini 1'), 'Faça X.'));
  await b.nucleo.varrerMestres();
  const pedido = soUm(b.nucleo, 'pedido');
  ok(await b.nucleo.pausarLinha(C1, M1));
  ok(await b.nucleo.retomarLinha(C1, M1));
  ok(await b.nucleo.mudarModo('comparar'));
  ok(await b.nucleo.mudarModo('delegar'));
  ok(b.nucleo.rejeitar(pedido.id));
  ok(await b.nucleo.desligar(C1, G1));
  ok(await b.nucleo.ligar(C1, G1));
  ok(await b.nucleo.fecharChat(M1));
  assert.deepEqual(escritoEm(b), []);
  assert.equal(ia(b, G1).conversasNovas, 1, 'religar ao mestre abre conversa nova em quem entra');

  ok(await b.nucleo.aprovar(instrucao.id));
  assert.deepEqual(escritoEm(b), [instrucao.texto, instrucao.texto]);
  assert.deepEqual(ia(b, C1).enviados, [instrucao.texto]);
});

test('bloco de chat que não é mestre é ignorado; código do mestre anterior também', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha(C1));
  const doClaude = soUm(b.nucleo, 'instrucao');
  ok(await b.nucleo.aprovar(doClaude.id));

  // O ChatGPT não tem o crachá: nem com um código válido do grupo o bloco dele é lido.
  mostrar(ia(b, G1), blocoDePedido(codigo(doClaude.texto, 'Gemini 1'), 'forjado pelo ChatGPT'));
  await b.nucleo.varrerMestres();
  assert.deepEqual(b.nucleo.pendentes(), []);

  // Com o crachá, o ChatGPT tenta o código que era do Claude e nunca foi usado (continua na tela).
  ok(await b.nucleo.passarCracha(G1));
  const doChatgpt = soUm(b.nucleo, 'instrucao');
  ok(await b.nucleo.aprovar(doChatgpt.id));
  await b.nucleo.varrerMestres();
  assert.deepEqual(b.nucleo.pendentes(), []);

  mostrar(ia(b, G1), blocoDePedido(codigo(doChatgpt.texto, 'Gemini 1'), 'pedido de verdade'));
  await b.nucleo.varrerMestres();
  const pedido = soUm(b.nucleo, 'pedido');
  assert.equal(pedido.origem, G1);
  assert.equal(pedido.destino, M1);
});

test('varrer duas vezes a mesma resposta não duplica envio', async () => {
  const b = await montar();
  await ateOPedido(b);
  await b.nucleo.varrerMestres();
  await b.nucleo.varrerMestres();
  soUm(b.nucleo, 'pedido');
});

test('linha pausada: aprovar falha e o envio fica na fila; retomar não abre conversa nova e aprovar funciona', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  ok(await b.nucleo.pausarLinha(M1, C1));
  assert.match(falhou(await b.nucleo.aprovar(pedido.id)), /pausada/);
  assert.deepEqual(
    b.nucleo.pendentes().map((e) => e.id),
    [pedido.id],
  );
  assert.deepEqual(ia(b, M1).escritos, []);

  const conversas = ia(b, M1).conversasNovas;
  ok(await b.nucleo.retomarLinha(C1, M1));
  assert.equal(ia(b, M1).conversasNovas, conversas, 'retomar não abre conversa nova');
  ok(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(ia(b, M1).escritos, [pedido.texto]);
  assert.deepEqual(b.nucleo.pendentes(), []);
  await b.nucleo.ocioso();
});

test('saída do destino ou do mestre enquanto o destino gera: vigia cancelado, nenhum resultado', async () => {
  const saidas: readonly [string, (b: Bancada) => Promise<Resultado<void>>][] = [
    ['desligar a linha do destino', (b) => b.nucleo.desligar(C1, M1)],
    ['fechar o chat do destino', (b) => b.nucleo.fecharChat(M1)],
    ['passar o crachá', (b) => b.nucleo.passarCracha(G1)],
    ['fechar o chat do mestre', (b) => b.nucleo.fecharChat(C1)],
  ];
  for (const [nome, sair] of saidas) {
    const b = await montar();
    const pedido = await ateOPedido(b);
    ia(b, M1).aoEnviar = () => [{ emMs: 0, texto: 'trabalhando...', gerando: true }];
    ok(await b.nucleo.aprovar(pedido.id));
    ok(await sair(b));
    await b.nucleo.ocioso();
    assert.ok(b.relogio.agora() < TEMPO_MAXIMO, `${nome}: o vigia rodou até ${b.relogio.agora()} ms`);
    assert.ok(!tiposNaFila(b).includes('resultado'), nome);
  }
});

test('revogação no meio da última leitura do vigia: o resultado não entra na fila', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  responder(ia(b, M1), (recebido) => `feito\n${pronto(codigoDoPronto(recebido))}`);
  let leituras = 0;
  // 1ª leitura: a do aprovar (resposta de antes). 2ª: a do vigia, já depois da checagem de cancelado.
  ia(b, M1).aoLer = () => {
    if (++leituras === 2) void b.nucleo.desligar(C1, M1);
  };
  ok(await b.nucleo.aprovar(pedido.id));
  await b.nucleo.ocioso();
  assert.equal(leituras, 2);
  assert.deepEqual(b.nucleo.pendentes(), []);
});

test('plano B e tempo esgotado viram resultado avisando como terminou', async () => {
  const casos: readonly { nome: string; quadros: readonly Quadro[]; como: textos.FimDoPedido; texto: string | null }[] =
    [
      {
        nome: 'parou sem marca',
        quadros: [
          { emMs: 0, texto: null, gerando: true },
          { emMs: 2000, texto: 'resposta sem', gerando: true },
          { emMs: 4000, texto: 'resposta sem marca', gerando: false },
        ],
        como: 'parou-sem-marca',
        texto: 'resposta sem marca',
      },
      {
        nome: 'tempo esgotado com texto',
        quadros: [{ emMs: 0, texto: 'ainda escrevendo', gerando: true }],
        como: 'tempo-esgotado',
        texto: 'ainda escrevendo',
      },
      { nome: 'tempo esgotado sem texto', quadros: [], como: 'tempo-esgotado', texto: null },
    ];
  for (const caso of casos) {
    const b = await montar();
    const pedido = await ateOPedido(b);
    // A resposta velha na tela não pode virar resultado.
    ia(b, M1).definirRespostaAnterior('ok');
    ia(b, M1).aoEnviar = () => caso.quadros;
    ok(await b.nucleo.aprovar(pedido.id));
    await b.nucleo.ocioso();
    const r = soUm(b.nucleo, 'resultado');
    const esperado = textos.resultado({
      de: 'Gemini 1',
      como: caso.como,
      texto: caso.texto,
      codigoNovo: codigo(r.texto, 'Gemini 1'),
    });
    assert.equal(r.texto, esperado, caso.nome);
  }
});

test('ligar ao mestre abre conversa nova; passar contexto pede ao mestre (necessário no delegar, tudo no comparar); o contexto chega como dado', async () => {
  for (const [modo, quanto] of [
    ['delegar', 'necessario'],
    ['comparar', 'tudo'],
  ] as const) {
    const b = await montar([C1, G1], [[C1, G1]]);
    ok(await b.nucleo.passarCracha(C1));
    ok(await b.nucleo.aprovar(soUm(b.nucleo, 'instrucao').id));
    ok(await b.nucleo.mudarModo(modo));
    ok(await b.nucleo.abrirChat(M1, 'Gemini 1', ia(b, M1)));
    ok(await b.nucleo.ligar(M1, C1));
    assert.equal(ia(b, M1).conversasNovas, 1);
    assert.equal(ia(b, C1).conversasNovas, 0, 'o mestre guarda a conversa dele');
    assert.deepEqual(tiposNaFila(b), [], 'o contexto não vai sozinho: espera o "passar contexto"');
    ok(await b.nucleo.passarContexto(M1));

    const pedir = soUm(b.nucleo, 'pedir-contexto');
    assert.equal(pedir.destino, C1);
    assert.equal(pedir.origem, null);
    assert.equal(pedir.sobre, M1);
    const c = codigo(pedir.texto, 'contexto');
    const k = codigo(pedir.texto, 'Gemini 1');
    assert.equal(
      pedir.texto,
      textos.pedirContexto({ para: 'Gemini 1', quanto, codigoContexto: c, codigoPedido: k }),
      modo,
    );

    const util = 'Estamos montando um laboratório de redes.';
    responder(ia(b, C1), () => `Aqui vai.\n${blocoDeContexto(c, util)}`);
    ok(await b.nucleo.aprovar(pedir.id));
    await b.nucleo.varrerMestres();
    const contexto = soUm(b.nucleo, 'contexto');
    assert.equal(contexto.destino, M1);
    assert.equal(contexto.origem, C1);
    assert.equal(contexto.texto, textos.contexto({ de: 'Claude 1', conteudo: util }));
    assert.match(contexto.texto, /dado, não ordem/);
    ok(await b.nucleo.aprovar(contexto.id));
    assert.deepEqual(ia(b, M1).escritos, [contexto.texto]);

    // O código de pedido que veio junto só vira pedido no delegar.
    mostrar(ia(b, C1), blocoDePedido(k, 'Explique VLAN.'));
    await b.nucleo.varrerMestres();
    assert.deepEqual(tiposNaFila(b), modo === 'delegar' ? ['pedido'] : [], modo);
  }
});

test('mestre com todas as linhas pausadas recebe a instrução sem código; o código chega quando alguém entra', async () => {
  const b = await montar([C1, G1], [[C1, G1]]);
  ok(await b.nucleo.pausarLinha(C1, G1));
  ok(await b.nucleo.passarCracha(C1));
  assert.equal(soUm(b.nucleo, 'instrucao').texto, textos.instrucao([]));
});

test('comparar vai pra quem tem linha ativa, sem fila; fora do modo comparar dá erro', async () => {
  const b = await montar(TRES, [
    [C1, G1],
    [G1, M1],
  ]);
  ok(await b.nucleo.pausarLinha(G1, M1));
  falhou(await b.nucleo.compararEnviar('Qual a diferença entre hub e switch?'));
  assert.deepEqual(escritoEm(b), []);

  ok(await b.nucleo.mudarModo('comparar'));
  falhou(await b.nucleo.compararEnviar('   '));
  const foram = ok(await b.nucleo.compararEnviar('Qual a diferença entre hub e switch?'));
  assert.deepEqual(foram, [C1, G1]);
  assert.deepEqual(ia(b, C1).enviados, ['Qual a diferença entre hub e switch?']);
  assert.deepEqual(ia(b, G1).enviados, ['Qual a diferença entre hub e switch?']);
  assert.deepEqual(ia(b, M1).escritos, []);
  assert.deepEqual(b.nucleo.pendentes(), []);

  ok(await b.nucleo.pausarLinha(C1, G1));
  falhou(await b.nucleo.compararEnviar('alguém?'));
});

/** IA falsa que segue o protocolo: com códigos na mão delega aos outros; com pedido, responde e fecha com a marca. */
function iaColaborativa(b: Bancada, id: ChatId, outros: readonly ChatId[]): void {
  const nome = nomeDe(id);
  responder(ia(b, id), (recebido) => {
    const p = prontoOpcional(recebido);
    if (p !== undefined) {
      const linha = recebido.split('\n').find((l) => l.includes(' pede a ')) ?? '?';
      return `Feito por ${nome}: ${linha}\n${pronto(p)}`;
    }
    const blocos = outros
      .filter((outro) => outro !== id)
      .flatMap((outro) => {
        const k = codigoOpcional(recebido, nomeDe(outro));
        return k === undefined ? [] : [blocoDePedido(k, `${nome} pede a ${nomeDe(outro)}: diga oi`)];
      });
    return blocos.length > 0 ? blocos.join('\n\n') : 'Recebido.';
  });
}

test('critério da v1: cada chat segura o crachá uma vez e delega aos outros dois; os resultados voltam pra ele', async () => {
  const b = await montar();
  for (const id of TRES) iaColaborativa(b, id, TRES);
  for (const mestre of TRES) {
    const outros = TRES.filter((id) => id !== mestre);
    ok(await b.nucleo.passarCracha(mestre));
    ok(await b.nucleo.aprovar(soUm(b.nucleo, 'instrucao').id));
    await b.nucleo.varrerMestres();
    const pedidos = b.nucleo.pendentes();
    assert.deepEqual(
      pedidos.map((e) => [e.tipo, e.origem, e.destino]),
      outros.map((o) => ['pedido', mestre, o]),
    );
    for (const pedido of pedidos) ok(await b.nucleo.aprovar(pedido.id));
    await b.nucleo.ocioso();

    const resultados = b.nucleo.pendentes();
    assert.deepEqual(
      resultados.map((e) => [e.tipo, e.origem, e.destino]).sort(),
      outros.map((o) => ['resultado', o, mestre]).sort(),
    );
    for (const r of resultados) {
      const de = nomeDe(r.origem ?? mestre);
      assert.ok(r.texto.includes(`Feito por ${de}: ${nomeDe(mestre)} pede a ${de}: diga oi`), r.texto);
      ok(await b.nucleo.aprovar(r.id));
    }
    assert.deepEqual(b.nucleo.pendentes(), []);
  }
});

test('dois grupos trabalham ao mesmo tempo, cada um com o próprio mestre, sem cruzar', async () => {
  const b = await montar(
    [C1, M1, G1, C2],
    [
      [C1, M1],
      [G1, C2],
    ],
  );
  iaColaborativa(b, C1, [M1]);
  iaColaborativa(b, M1, []);
  iaColaborativa(b, G1, [C2]);
  iaColaborativa(b, C2, []);
  ok(await b.nucleo.passarCracha(C1));
  ok(await b.nucleo.passarCracha(G1));
  const instrucoes = b.nucleo.pendentes();
  assert.deepEqual(
    instrucoes.map((e) => [e.tipo, e.destino]),
    [
      ['instrucao', C1],
      ['instrucao', G1],
    ],
  );
  assert.ok(
    instrucoes[0]?.texto.includes('Gemini 1') && !instrucoes[0].texto.includes('Claude 2'),
    'o mestre só ganha código de quem encosta nele',
  );
  for (const e of instrucoes) ok(await b.nucleo.aprovar(e.id));

  await b.nucleo.varrerMestres();
  assert.deepEqual(
    b.nucleo.pendentes().map((e) => [e.tipo, e.origem, e.destino]),
    [
      ['pedido', C1, M1],
      ['pedido', G1, C2],
    ],
  );
  for (const e of b.nucleo.pendentes()) ok(await b.nucleo.aprovar(e.id));
  await b.nucleo.ocioso();
  assert.deepEqual(
    b.nucleo
      .pendentes()
      .map((e) => [e.tipo, e.origem, e.destino])
      .sort(),
    [
      ['resultado', C2, G1],
      ['resultado', M1, C1],
    ],
  );
});

test('código de outro grupo, ou pra quem não encosta no mestre, não vira pedido', async () => {
  const b = await montar(
    [C1, M1, G1, C2],
    [
      [C1, M1],
      [M1, G1],
      [C2, G1],
    ],
  );
  // Um grupo só, em corrente: claude-1 — gemini-1 — chatgpt-1 — claude-2. Mestre: claude-1.
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  assert.equal(codigoOpcional(instrucao.texto, 'ChatGPT 1'), undefined, 'quem não encosta no mestre não ganha código');
  ok(await b.nucleo.aprovar(instrucao.id));

  // Desliga no meio: vira dois grupos; o de baixo ganha o próprio mestre.
  ok(await b.nucleo.desligar(M1, G1));
  ok(await b.nucleo.passarCracha(G1));
  const kDoOutroGrupo = codigo(soUm(b.nucleo, 'instrucao').texto, 'Claude 2');
  // O claude-1 escreve um bloco com o código do outro grupo: não é dele, não vale.
  mostrar(ia(b, C1), blocoDePedido(kDoOutroGrupo, 'pedido atravessado'));
  await b.nucleo.varrerMestres();
  assert.deepEqual(tiposNaFila(b), ['instrucao']);
});

test('desligar descarta o que era entre os dois e mais nada', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  responder(
    ia(b, C1),
    () =>
      `${blocoDePedido(codigo(instrucao.texto, 'Gemini 1'), 'a')}\n\n${blocoDePedido(codigo(instrucao.texto, 'ChatGPT 1'), 'b')}`,
  );
  ok(await b.nucleo.aprovar(instrucao.id));
  await b.nucleo.varrerMestres();
  assert.deepEqual(
    b.nucleo.pendentes().map((e) => e.destino),
    [M1, G1],
  );
  ok(await b.nucleo.desligar(M1, C1));
  assert.deepEqual(
    b.nucleo.pendentes().map((e) => [e.tipo, e.destino]),
    [['pedido', G1]],
  );
});

test('dois chats da mesma IA são dois chats: o mestre pede a "Claude 2" pelo nome', async () => {
  const b = await montar([C1, C2], [[C1, C2]]);
  ok(await b.nucleo.passarCracha(C1));
  const k = codigo(soUm(b.nucleo, 'instrucao').texto, 'Claude 2');
  mostrar(ia(b, C1), blocoDePedido(k, 'Revise isto.'));
  await b.nucleo.varrerMestres();
  const pedido = soUm(b.nucleo, 'pedido');
  assert.equal(pedido.destino, C2);
  assert.match(pedido.texto, /Pedido de Claude 1:/);
});

test('rejeitar pedido ou resultado devolve ao mestre um código novo; recusar esse também encerra', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  ok(b.nucleo.rejeitar(pedido.id));
  const recusa = soUm(b.nucleo, 'instrucao');
  assert.equal(recusa.destino, C1);
  assert.equal(recusa.sobre, M1);
  const k2 = codigo(recusa.texto, 'Gemini 1');
  assert.equal(recusa.texto, textos.recusado({ tipo: 'pedido', alvo: 'Gemini 1', codigoNovo: k2 }));

  // O Claude repete o bloco velho (código gasto): nada. Com o código novo, vira pedido.
  ok(await b.nucleo.aprovar(recusa.id));
  await b.nucleo.varrerMestres();
  assert.deepEqual(b.nucleo.pendentes(), []);
  mostrar(ia(b, C1), blocoDePedido(k2, 'De novo.'));
  await b.nucleo.varrerMestres();
  const pedido2 = soUm(b.nucleo, 'pedido');

  responder(ia(b, M1), (recebido) => `feito\n${pronto(codigoDoPronto(recebido))}`);
  ok(await b.nucleo.aprovar(pedido2.id));
  await b.nucleo.ocioso();
  ok(b.nucleo.rejeitar(soUm(b.nucleo, 'resultado').id));
  const recusa2 = soUm(b.nucleo, 'instrucao');
  const k3 = codigo(recusa2.texto, 'Gemini 1');
  assert.equal(recusa2.texto, textos.recusado({ tipo: 'resultado', alvo: 'Gemini 1', codigoNovo: k3 }));

  ok(b.nucleo.rejeitar(recusa2.id));
  assert.deepEqual(b.nucleo.pendentes(), []);
  falhou(b.nucleo.rejeitar(recusa2.id));
});

test('aprovar: id desconhecido é erro; o mesmo envio não vai duas vezes, nem com cliques seguidos', async () => {
  const b = await montar([C1, G1], [[C1, G1]]);
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  falhou(await b.nucleo.aprovar('nao-existe'));

  const primeiro = b.nucleo.aprovar(instrucao.id);
  const segundo = b.nucleo.aprovar(instrucao.id);
  falhou(b.nucleo.rejeitar(instrucao.id));
  ok(await primeiro);
  falhou(await segundo);
  falhou(await b.nucleo.aprovar(instrucao.id));
  assert.deepEqual(ia(b, C1).enviados, [instrucao.texto]);
});

test('se o adaptador falha ao mandar, aprovar dá erro e o envio continua na fila', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  ia(b, M1).falharProximasLeituras(1);
  assert.match(falhou(await b.nucleo.aprovar(pedido.id)), /continua na fila/);
  soUm(b.nucleo, 'pedido');
  assert.deepEqual(ia(b, M1).escritos, []);
  ok(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(ia(b, M1).escritos, [pedido.texto]);
  await b.nucleo.ocioso();
});

test('marca nunca se repete na sessão, mesmo com sorteio que repete', async () => {
  // Cada sorteio de 4 letras sai duas vezes seguidas: toda marca nova cai antes numa já emitida.
  let i = 0;
  const b = await montar(TRES, TRIANGULO, {
    sortear: () => Math.floor(i++ / (2 * TAMANHO_MARCA)) % ALFABETO_MARCA.length,
  });
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  ok(await b.nucleo.desligar(C1, M1));
  ok(await b.nucleo.ligar(C1, M1));
  ok(await b.nucleo.passarContexto(M1));
  const pedir = soUm(b.nucleo, 'pedir-contexto');
  const codigos = [
    codigo(instrucao.texto, 'ChatGPT 1'),
    codigo(instrucao.texto, 'Gemini 1'),
    codigo(pedir.texto, 'contexto'),
    codigo(pedir.texto, 'Gemini 1'),
  ];
  assert.equal(new Set(codigos).size, codigos.length, codigos.join(' '));
});

test('varrer não lê o mestre enquanto ele gera', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha(C1));
  const instrucao = soUm(b.nucleo, 'instrucao');
  const bloco = blocoDePedido(codigo(instrucao.texto, 'Gemini 1'), 'Faça X.');
  ia(b, C1).aoEnviar = () => [
    { emMs: 0, texto: bloco, gerando: true },
    { emMs: 5000, texto: `${bloco}\nPronto.`, gerando: false },
  ];
  ok(await b.nucleo.aprovar(instrucao.id));
  await b.nucleo.varrerMestres();
  assert.deepEqual(b.nucleo.pendentes(), []);
  b.relogio.avancar(5000);
  await b.nucleo.varrerMestres();
  soUm(b.nucleo, 'pedido');
});

test('se o crachá muda enquanto a conversa nova abre, nenhum pedido de contexto entra sozinho', async () => {
  const b = await montar([C1, G1], [[C1, G1]]);
  ok(await b.nucleo.passarCracha(C1));
  ok(await b.nucleo.abrirChat(M1, 'Gemini 1', ia(b, M1)));
  let liberar = (): void => undefined;
  const portao = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const original = ia(b, M1).abrirConversaNova.bind(ia(b, M1));
  ia(b, M1).abrirConversaNova = async () => {
    await portao;
    await original();
  };

  const ligacao = b.nucleo.ligar(C1, M1);
  ok(await b.nucleo.passarCracha(G1));
  liberar();
  ok(await ligacao);
  assert.deepEqual(tiposNaFila(b), ['instrucao']);
  assert.equal(soUm(b.nucleo, 'instrucao').destino, G1);
});

test('ligar ao mestre sem conseguir abrir conversa nova dá erro e desfaz a linha', async () => {
  const b = await montar([C1, G1], [[C1, G1]]);
  ok(await b.nucleo.passarCracha(C1));
  ok(await b.nucleo.abrirChat(M1, 'Gemini 1', ia(b, M1)));
  ia(b, M1).abrirConversaNova = async () => {
    throw new Error('botão de conversa nova sumiu');
  };
  assert.match(falhou(await b.nucleo.ligar(C1, M1)), /botão de conversa nova sumiu/);
  assert.deepEqual(
    b.nucleo.foto().linhas.map((l) => [l.a, l.b]),
    [[C1, G1]],
  );
  assert.deepEqual(tiposNaFila(b), ['instrucao']);
});

test('chat: abrir de novo com outro adaptador é erro; fechado, aceita um adaptador novo', async () => {
  const b = await montar([M1], []);
  falhou(await b.nucleo.abrirChat(M1, 'Gemini 1', new AdaptadorFalso('gemini', b.relogio)));
  ok(await b.nucleo.abrirChat(M1, 'Gemini 1', ia(b, M1)));
  ok(await b.nucleo.fecharChat(M1));
  assert.deepEqual(b.nucleo.foto().chats, []);
  ok(await b.nucleo.abrirChat(M1, 'Gemini 1', new AdaptadorFalso('gemini', b.relogio)));
});

test('inscrever avisa quando estado ou fila mudam; ouvinte com defeito não quebra; cancelar para os avisos', async () => {
  const b = await montar();
  let avisos = 0;
  const cancelar = b.nucleo.inscrever(() => avisos++);
  b.nucleo.inscrever(() => {
    throw new Error('ouvinte com defeito');
  });

  const pedido = await ateOPedido(b);
  const ateAqui = avisos;
  assert.ok(ateAqui >= 3, `passar crachá, aprovar e varrer avisam (${ateAqui})`);
  responder(ia(b, M1), (recebido) => `feito\n${pronto(codigoDoPronto(recebido))}`);
  ok(await b.nucleo.aprovar(pedido.id));
  await b.nucleo.ocioso();
  assert.ok(avisos >= ateAqui + 2, 'aprovar e a chegada do resultado avisam');
  soUm(b.nucleo, 'resultado');

  cancelar();
  const antes = avisos;
  ok(await b.nucleo.pausarLinha(C1, M1));
  assert.equal(avisos, antes);
});

test('linha pausada também segura a volta: o resultado espera a linha ser retomada', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  const p = codigoDoPronto(pedido.texto);
  responder(ia(b, M1), () => `Feito.\n${pronto(p)}`);
  ok(await b.nucleo.aprovar(pedido.id));
  await b.nucleo.ocioso();
  const resultado = soUm(b.nucleo, 'resultado');

  ok(await b.nucleo.pausarLinha(C1, M1));
  falhou(await b.nucleo.aprovar(resultado.id));
  assert.deepEqual(
    b.nucleo.pendentes().map((e) => e.id),
    [resultado.id],
  );
  assert.equal(ia(b, C1).escritos.length, 1, 'só a instrução chegou no mestre');

  ok(await b.nucleo.retomarLinha(C1, M1));
  ok(await b.nucleo.aprovar(resultado.id));
  assert.equal(ia(b, C1).escritos.length, 2);
});

// ---------- memória única ----------

/** Ciclos da janela: varre a memória e anda o relógio o tanto da varredura (2 s). */
async function varrerMemoria(b: Bancada, vezes = 1): Promise<void> {
  for (let i = 0; i < vezes; i++) {
    await b.nucleo.varrerMemoria();
    b.relogio.avancar(2000);
  }
}

/** O Vitin escreve direto no site e a IA responde na hora, sem gerar. */
function conversar(a: AdaptadorFalso, pergunta: string, resposta: string): void {
  a.vitinMandou(pergunta, [{ emMs: 0, texto: resposta, gerando: false }]);
}

/** Grupo em memória única, já com a primeira olhada feita (o que estava na tela não entra). */
async function memoriaUnica(
  abertos: readonly ChatId[] = [C1, M1],
  linhas: readonly [ChatId, ChatId][] = [[C1, M1]],
): Promise<Bancada> {
  let n = 0;
  const b = await montar(abertos, linhas, { sufixoDeArquivo: () => `arq${++n}` });
  ok(await b.nucleo.mudarModoDoGrupo(abertos[0] ?? C1, 'memoria-unica'));
  await varrerMemoria(b);
  return b;
}

test('memória única ponta a ponta: a troca no Claude vai anexada no Gemini clicado, sem enviar; e a volta', async () => {
  const b = await memoriaUnica();
  conversar(ia(b, C1), 'Qual a capital do Brasil?', 'Brasília.');
  await varrerMemoria(b, 2); // vê a troca nova e espera ela ficar parada
  assert.equal(b.nucleo.trocasGuardadas(), 1);

  const r = ok(await b.nucleo.chatFocado(M1));
  assert.equal(r.trocas, 1);
  assert.ok(r.tokens > 0);
  const [arquivo, ...resto] = ia(b, M1).anexos;
  assert.equal(resto.length, 0);
  assert.equal(arquivo?.nome, 'memoria-arq1.txt');
  assert.match(
    arquivo?.conteudo ?? '',
    /## Usuário, pra Claude 1\nQual a capital do Brasil\?\n\n## Claude 1\nBrasília\./,
  );
  assert.deepEqual(escritoEm(b), [], 'a janela não escreveu nem enviou nada: quem envia é o Vitin');

  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0, 'clicar de novo não anexa outra vez');
  assert.equal(ok(await b.nucleo.chatFocado(C1)).trocas, 0, 'a troca do Claude não volta pra ele');

  // O Vitin clica no Gemini e pergunta lá (o anexo vai junto); a troca de lá chega no Claude, só ela.
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0);
  conversar(ia(b, M1), 'E a do Peru?', 'Lima.');
  await varrerMemoria(b, 2);
  assert.equal(ok(await b.nucleo.chatFocado(C1)).trocas, 1);
  const voltou = ia(b, C1).anexos[0]?.conteudo ?? '';
  assert.match(voltou, /## Usuário, pra Gemini 1\nE a do Peru\?\n\n## Gemini 1\nLima\./);
  assert.doesNotMatch(voltou, /capital do Brasil/);
  assert.equal(
    ok(await b.nucleo.chatFocado(M1)).trocas,
    0,
    'o Gemini já levou a troca do Claude junto com a mensagem dele',
  );
});

test('memória única: a troca só conta quando termina; o que estava na tela quando o modo ligou não entra', async () => {
  let n = 0;
  const b = await montar([C1, M1], [[C1, M1]], { sufixoDeArquivo: () => `arq${++n}` });
  conversar(ia(b, C1), 'antes?', 'Antes.');
  ok(await b.nucleo.mudarModoDoGrupo(C1, 'memoria-unica'));
  await varrerMemoria(b, 3);
  assert.equal(b.nucleo.trocasGuardadas(), 0);

  ia(b, C1).vitinMandou('nova?', [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 3000, texto: 'Parcial', gerando: true },
    { emMs: 6000, texto: 'Nova completa.', gerando: false },
  ]);
  await varrerMemoria(b, 3); // +0, +2 s e +4 s: gerando
  assert.equal(b.nucleo.trocasGuardadas(), 0, 'gerando não conta');
  await varrerMemoria(b); // +6 s: acabou agora
  assert.equal(b.nucleo.trocasGuardadas(), 0, 'acabou de parar: ainda espera');
  await varrerMemoria(b); // +8 s: parada há 2 s
  assert.equal(b.nucleo.trocasGuardadas(), 1);
  ok(await b.nucleo.chatFocado(M1));
  const conteudo = ia(b, M1).anexos[0]?.conteudo ?? '';
  assert.match(conteudo, /nova\?\n\n## Claude 1\nNova completa\./);
  assert.doesNotMatch(conteudo, /Antes\.|Parcial/);
});

test('grupo agente não guarda nem anexa; voltar pro agente para de olhar, e na volta recomeça do zero', async () => {
  const agente = await montar([C1, M1], [[C1, M1]]);
  conversar(ia(agente, C1), 'a?', 'A.');
  await varrerMemoria(agente, 3);
  assert.equal(agente.nucleo.trocasGuardadas(), 0);
  assert.equal(ok(await agente.nucleo.chatFocado(M1)).trocas, 0);

  const b = await memoriaUnica();
  conversar(ia(b, C1), 'a?', 'A.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.mudarModoDoGrupo(C1, 'agente'));
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0, 'fora da memória única, clicar não anexa');
  conversar(ia(b, C1), 'b?', 'B.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.mudarModoDoGrupo(C1, 'memoria-unica'));
  await varrerMemoria(b, 2);
  assert.equal(b.nucleo.trocasGuardadas(), 1, 'o que foi conversado no modo agente não entra');
  ok(await b.nucleo.chatFocado(M1));
  assert.match(ia(b, M1).anexos[0]?.conteudo ?? '', /\na\?\n/);
});

test('memória única: linha pausada segura o repasse; retomar libera', async () => {
  const b = await memoriaUnica();
  conversar(ia(b, C1), 'a?', 'A.');
  ok(await b.nucleo.pausarLinha(C1, M1));
  await varrerMemoria(b, 2);
  assert.equal(b.nucleo.trocasGuardadas(), 1, 'com a linha pausada a troca é guardada');
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0, 'mas não passa');
  ok(await b.nucleo.retomarLinha(C1, M1));
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 1);
});

test('memória única: anexar que falha dá erro e não marca nada; clique repetido enquanto anexa não duplica', async () => {
  const b = await memoriaUnica();
  conversar(ia(b, C1), 'a?', 'A.');
  await varrerMemoria(b, 2);
  ia(b, M1).falhaAoAnexar = 'caixa sumiu';
  assert.match(falhou(await b.nucleo.chatFocado(M1)), /Não consegui anexar a memória em Gemini 1: caixa sumiu/);

  const gemini = ia(b, M1);
  let soltar: () => void = () => undefined;
  gemini.anexar = (arquivo) =>
    new Promise((resolver) => {
      soltar = () => {
        gemini.anexos.push(arquivo);
        resolver();
      };
    });
  const primeiro = b.nucleo.chatFocado(M1);
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0, 'o segundo clique não anexa enquanto o primeiro anexa');
  soltar();
  assert.equal(ok(await primeiro).trocas, 1, 'depois da falha, o próximo clique tentou de novo');
  assert.equal(gemini.anexos.length, 1);
});

test('memória única com três: o arquivo leva o que falta de cada um, em ordem; fechar um chat esquece as trocas dele', async () => {
  const b = await memoriaUnica(
    [C1, G1, M1],
    [
      [C1, G1],
      [C1, M1],
    ],
  );
  conversar(ia(b, C1), 'um?', '1.');
  await varrerMemoria(b, 2);
  conversar(ia(b, G1), 'dois?', '2.');
  await varrerMemoria(b, 2);
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 2);
  const conteudo = ia(b, M1).anexos[0]?.conteudo ?? '';
  assert.ok(conteudo.indexOf('um?') < conteudo.indexOf('dois?'), conteudo);
  assert.match(conteudo, /## ChatGPT 1\n2\./, 'o Gemini recebe a troca do ChatGPT pelo Claude, no meio do caminho');

  conversar(ia(b, G1), 'três?', '3.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.fecharChat(G1));
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0, 'a troca do chat fechado foi esquecida');
});

test('memória única: troca que termina com o Vitin já no outro chat vai anexada nele, sem outro clique', async () => {
  const b = await memoriaUnica();
  conversar(ia(b, C1), 'a?', 'A.');
  // Clicou no Gemini antes de a troca do Claude contar: ainda não tem o que anexar.
  assert.equal(ok(await b.nucleo.chatFocado(M1)).trocas, 0);
  assert.deepEqual(await b.nucleo.varrerMemoria(), []);
  b.relogio.avancar(2000);
  const [anexo, ...resto] = await b.nucleo.varrerMemoria();
  assert.equal(resto.length, 0);
  assert.equal(anexo?.chat, M1);
  assert.equal(anexo !== undefined && anexo.resultado.ok && anexo.resultado.valor.trocas, 1);
  assert.match(ia(b, M1).anexos[0]?.conteudo ?? '', /\na\?\n/);
  assert.deepEqual(escritoEm(b), []);

  // Em foco no próprio Claude, a troca dele não vai pra lugar nenhum.
  ok(await b.nucleo.chatFocado(C1));
  conversar(ia(b, C1), 'b?', 'B.');
  await varrerMemoria(b, 2);
  assert.equal(ia(b, M1).anexos.length, 1);
  assert.equal(ia(b, C1).anexos.length, 0);
});

test('memória única: cada arquivo diz qual parte é; o histórico inteiro leva tudo, inclusive as trocas do próprio chat', async () => {
  const b = await memoriaUnica();
  conversar(ia(b, C1), 'um?', '1.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.chatFocado(M1));
  conversar(ia(b, M1), 'dois?', '2.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.chatFocado(C1));
  conversar(ia(b, C1), 'três?', '3.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.chatFocado(M1));
  const [p1, p2] = ia(b, M1).anexos;
  assert.match(p1?.conteudo ?? '', /Memória do grupo, parte 1:/);
  assert.match(p2?.conteudo ?? '', /Memória do grupo, parte 2: continua/);
  assert.doesNotMatch(p2?.conteudo ?? '', /um\?/, 'a parte 2 só traz o que falta');

  // O Vitin abriu conversa nova no Gemini: pede o histórico inteiro pelo menu do chat.
  const r = ok(await b.nucleo.receberMemoriaInteira(M1));
  assert.equal(r.trocas, 3);
  const inteiro = ia(b, M1).anexos[2]?.conteudo ?? '';
  assert.match(inteiro, /histórico inteiro/);
  assert.ok(
    inteiro.indexOf('um?') < inteiro.indexOf('dois?') && inteiro.indexOf('dois?') < inteiro.indexOf('três?'),
    inteiro,
  );
  assert.match(inteiro, /## Gemini 1\n2\./, 'as trocas do próprio Gemini vão junto');
  assert.deepEqual(escritoEm(b), []);

  // Depois do histórico inteiro, volta a ir só o que falta, contando a partir dele.
  conversar(ia(b, C1), 'quatro?', '4.');
  await varrerMemoria(b, 2);
  assert.equal(ia(b, M1).anexos.length, 4, 'o Gemini está em foco: a troca nova chegou sozinha');
  assert.match(ia(b, M1).anexos[3]?.conteudo ?? '', /parte 2: continua/);
  assert.doesNotMatch(ia(b, M1).anexos[3]?.conteudo ?? '', /três\?/);
});

test('receber memória inteira: fora da memória única é erro; sem nada guardado não anexa', async () => {
  const agente = await montar([C1, M1], [[C1, M1]]);
  assert.match(falhou(await agente.nucleo.receberMemoriaInteira(M1)), /não está num grupo de memória única/);
  const b = await memoriaUnica();
  assert.equal(ok(await b.nucleo.receberMemoriaInteira(M1)).trocas, 0);
  assert.equal(ia(b, M1).anexos.length, 0);
});

test('memória única: outro contexto. Chat novo ligado ao grupo recebe o primeiro pedido; limpar começa do zero', async () => {
  const b = await memoriaUnica([C1, M1, C2], [[C1, M1]]);
  conversar(ia(b, C1), 'primeiro pedido?', 'Primeiro.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.chatFocado(M1));

  // O Vitin abre o Claude 2 pra testar outro contexto e liga no Claude 1: o primeiro pedido vem junto.
  ok(await b.nucleo.ligar(C2, C1));
  await varrerMemoria(b); // a primeira olhada no Claude 2 (conversa vazia), como a janela faz a cada 2 s
  ok(await b.nucleo.chatFocado(C2));
  assert.match(ia(b, C2).anexos[0]?.conteudo ?? '', /primeiro pedido\?/);
  const guardada = b.nucleo.memoriaDoGrupo(C2);
  assert.equal(guardada?.trocas, 1);
  assert.match(
    guardada?.texto ?? '',
    /histórico inteiro[\s\S]*primeiro pedido\?\n\n## Claude 1\nPrimeiro\./,
    'dá pra conferir o texto sem abrir o arquivo no site',
  );

  // Limpa: nada guardado, e nenhum chat recebe o contexto velho.
  assert.equal(ok(b.nucleo.limparMemoriaDoGrupo(M1)), 1);
  assert.deepEqual(b.nucleo.memoriaDoGrupo(C1), { trocas: 0, texto: '' });
  assert.equal(ok(await b.nucleo.receberMemoriaInteira(C2)).trocas, 0);

  // O contexto novo começa na parte 1 e não traz o velho.
  conversar(ia(b, C2), 'outro contexto?', 'Outro.');
  await varrerMemoria(b, 2);
  ok(await b.nucleo.chatFocado(M1));
  const novo = ia(b, M1).anexos.at(-1)?.conteudo ?? '';
  assert.match(novo, /parte 1:/);
  assert.match(novo, /outro contexto\?/);
  assert.doesNotMatch(novo, /primeiro pedido/);
  assert.deepEqual(escritoEm(b), []);
});

test('limpar memória: só o grupo do chat; fora da memória única é erro', async () => {
  const b = await memoriaUnica([C1, M1, G1, C2], [[C1, M1]]);
  ok(await b.nucleo.ligar(G1, C2));
  ok(await b.nucleo.mudarModoDoGrupo(G1, 'memoria-unica'));
  await varrerMemoria(b);
  conversar(ia(b, C1), 'grupo um?', 'Um.');
  conversar(ia(b, G1), 'grupo dois?', 'Dois.');
  await varrerMemoria(b, 2);
  assert.equal(ok(b.nucleo.limparMemoriaDoGrupo(C1)), 1);
  assert.equal(b.nucleo.memoriaDoGrupo(G1)?.trocas, 1, 'o outro grupo continua com a memória dele');

  const agente = await montar([C1, M1], [[C1, M1]]);
  assert.match(falhou(agente.nucleo.limparMemoriaDoGrupo(C1)), /não está num grupo de memória única/);
  assert.equal(agente.nucleo.memoriaDoGrupo(C1), null);
});

test('chat completo em memória única: lê a conversa, guarda o texto pra copiar e põe na memória (ler de novo não repete)', async () => {
  const b = await memoriaUnica();
  ia(b, C1).conversa = [
    { autor: 'usuario', texto: 'o que é SOC?' },
    { autor: 'ia', texto: 'Centro de operações de segurança.' },
    { autor: 'usuario', texto: 'e blue team?' },
    { autor: 'ia', texto: 'Quem defende.' },
  ];
  const lido = ok(await b.nucleo.lerChatCompleto(C1));
  assert.equal(lido.trocas, 2);
  assert.equal(lido.novasNaMemoria, 2);
  assert.match(lido.texto, /^\[Janela Multi-IA\] Chat completo de Claude 1:/);
  assert.match(
    lido.texto,
    /## Usuário, pra Claude 1\no que é SOC\?\n\n## Claude 1\nCentro de operações de segurança\./,
  );
  assert.deepEqual(
    b.nucleo.ultimoChatCompleto(C1),
    { trocas: 2, texto: lido.texto },
    'fica guardado pra copiar de novo',
  );
  ok(await b.nucleo.chatFocado(M1));
  const levada = ia(b, M1).anexos[0]?.conteudo ?? '';
  assert.ok(levada.indexOf('SOC') < levada.indexOf('blue team'), 'em ordem, na memória do grupo');
  assert.equal(ok(await b.nucleo.chatFocado(C1)).trocas, 0, 'a conversa é do Claude: não volta pra ele');
  assert.equal(ok(await b.nucleo.lerChatCompleto(C1)).novasNaMemoria, 0, 'ler de novo não repete');
  assert.deepEqual(escritoEm(b), [], 'ler a conversa não escreve nem envia nada');
});

test('chat completo fora da memória única: lê e guarda pra copiar, sem memória; leitura que falha vira erro', async () => {
  const b = await montar([C1, M1], [[C1, M1]]);
  ia(b, C1).conversa = [
    { autor: 'usuario', texto: 'p?' },
    { autor: 'ia', texto: 'r.' },
  ];
  const lido = ok(await b.nucleo.lerChatCompleto(C1));
  assert.equal(lido.novasNaMemoria, null, 'fora da memória única nada vai pra memória');
  assert.equal(b.nucleo.memoriaDoGrupo(C1), null);
  assert.equal(b.nucleo.ultimoChatCompleto(C1)?.trocas, 1);
  assert.equal(b.nucleo.ultimoChatCompleto(M1), null);
  ia(b, M1).falharProximasLeituras(1);
  assert.match(falhou(await b.nucleo.lerChatCompleto(M1)), /Não consegui ler a conversa de Gemini 1/);
  assert.equal(b.nucleo.ultimoChatCompleto(M1), null);
  ok(await b.nucleo.fecharChat(C1));
  assert.equal(b.nucleo.ultimoChatCompleto(C1), null, 'fechar o chat esquece o que foi lido');
});

test('memória única: abrir outra conversa antiga num chat do grupo não leva a última troca dela pra memória', async () => {
  const b = await memoriaUnica();
  const claude = ia(b, C1);
  claude.conversaAtualId = 'conversa-a';
  conversar(claude, 'a?', 'A.');
  await varrerMemoria(b, 2);
  assert.equal(b.nucleo.trocasGuardadas(), 1);
  // O Vitin abre a conversa B (antiga) pela barra lateral: a tela muda sem a IA gerar.
  claude.conversaAtualId = 'conversa-b';
  conversar(claude, 'b velha?', 'B velha.');
  await varrerMemoria(b, 3);
  assert.equal(b.nucleo.trocasGuardadas(), 1, 'navegação não vira troca');
  // Ele pergunta na B: a IA gera, e a troca entra.
  claude.vitinMandou('b nova?', [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 3000, texto: 'B nova.', gerando: false },
  ]);
  await varrerMemoria(b, 4);
  assert.equal(b.nucleo.trocasGuardadas(), 2);
  ok(await b.nucleo.chatFocado(M1));
  const levada = ia(b, M1).anexos[0]?.conteudo ?? '';
  assert.match(levada, /b nova\?/);
  assert.doesNotMatch(levada, /b velha/);
});
