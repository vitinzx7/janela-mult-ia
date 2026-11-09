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
import { IAS, type EnvioPendente, type IaId, type Resultado, type TipoEnvio } from '../src/nucleo/tipos';
import { AdaptadorFalso, type Quadro } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

const TEMPO_MAXIMO = 60_000;
const CODIGO = `[${ALFABETO_MARCA}]{${TAMANHO_MARCA}}`;
const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Lê o código que o texto entrega junto do rótulo (nome da IA ou "contexto"), como uma IA leria. */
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

const blocoDePedido = (k: string, conteudo: string): string =>
  `${aberturaPedido(k)}\n${conteudo}\n${fechamento(k)}`;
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
  readonly ias: Readonly<Record<IaId, AdaptadorFalso>>;
}

/** Núcleo com as 3 IAs falsas; as de `plugadas` já abertas e plugadas, nessa ordem. */
async function montar(
  plugadas: readonly IaId[] = IAS,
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
  const ias = {
    claude: new AdaptadorFalso('claude', relogio),
    chatgpt: new AdaptadorFalso('chatgpt', relogio),
    gemini: new AdaptadorFalso('gemini', relogio),
  };
  for (const ia of plugadas) {
    ok(await nucleo.abrirPainel(ias[ia]));
    ok(await nucleo.plugar(ia));
  }
  return { nucleo, relogio, ias };
}

function soUm(nucleo: Nucleo, tipo: TipoEnvio): EnvioPendente {
  const achados = nucleo.pendentes().filter((e) => e.tipo === tipo);
  assert.equal(achados.length, 1, `esperava 1 '${tipo}'; fila: ${nucleo.pendentes().map((e) => e.tipo).join(', ')}`);
  const [envio] = achados;
  assert.ok(envio);
  return envio;
}

const tiposNaFila = (b: Bancada): TipoEnvio[] => b.nucleo.pendentes().map((e) => e.tipo);

/** A IA falsa responde na hora, sem gerar, com o que `responder` montar; null = fica quieta. */
function responder(ia: AdaptadorFalso, responder: (recebido: string) => string | null): void {
  ia.aoEnviar = (recebido) => {
    const texto = responder(recebido);
    return texto === null ? null : [{ emMs: 0, texto, gerando: false }];
  };
}

/** Troca o que está na tela da IA agora, sem gerar. */
function mostrar(ia: AdaptadorFalso, texto: string): void {
  ia.definirRespostaAnterior(texto);
  ia.responderCom([{ emMs: 0, texto, gerando: false }]);
}

/** Tudo que foi escrito ou enviado em qualquer adaptador. */
const escritoEm = (b: Bancada): string[] =>
  IAS.flatMap((ia) => [...b.ias[ia].escritos, ...b.ias[ia].enviados]);

/** Claude com crachá, instrução aprovada e um pedido pra `alvo` esperando na fila. */
async function ateOPedido(b: Bancada, alvo: IaId = 'gemini', conteudo = 'Resuma o capítulo 3.'): Promise<EnvioPendente> {
  ok(await b.nucleo.passarCracha('claude'));
  const instrucao = soUm(b.nucleo, 'instrucao');
  const k = codigo(instrucao.texto, textos.NOME[alvo]);
  responder(b.ias.claude, () => `Vou pedir.\n${blocoDePedido(k, conteudo)}`);
  ok(await b.nucleo.aprovar(instrucao.id));
  await b.nucleo.varrerPrincipal();
  return soUm(b.nucleo, 'pedido');
}

test('delegar ponta a ponta: instrução, bloco, pedido, pronto e resultado com código novo', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha('claude'));
  const instrucao = soUm(b.nucleo, 'instrucao');
  assert.equal(instrucao.destino, 'claude');
  assert.equal(instrucao.origem, null);
  const kGemini = codigo(instrucao.texto, 'Gemini');
  assert.notEqual(codigo(instrucao.texto, 'ChatGPT'), kGemini);

  responder(b.ias.claude, () => `Vou pedir à Gemini.\n${blocoDePedido(kGemini, 'Resuma o capítulo 3.')}`);
  ok(await b.nucleo.aprovar(instrucao.id));
  assert.deepEqual(b.ias.claude.escritos, [instrucao.texto]);
  assert.deepEqual(b.ias.claude.enviados, [instrucao.texto]);

  await b.nucleo.varrerPrincipal();
  const pedido = soUm(b.nucleo, 'pedido');
  assert.equal(pedido.destino, 'gemini');
  assert.equal(pedido.origem, 'claude');
  const p = codigoDoPronto(pedido.texto);
  assert.equal(pedido.texto, textos.pedido({ de: 'claude', conteudo: 'Resuma o capítulo 3.', codigoPronto: p }));

  b.ias.gemini.aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'O capítulo 3 fala', gerando: true },
    { emMs: 4000, texto: `O capítulo 3 fala de redes locais.\n${pronto(p)}`, gerando: false },
  ];
  ok(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(b.ias.gemini.escritos, [pedido.texto]);
  await b.nucleo.ocioso();

  const resultado = soUm(b.nucleo, 'resultado');
  assert.equal(resultado.destino, 'claude');
  assert.equal(resultado.origem, 'gemini');
  assert.ok(!resultado.texto.includes(p), 'o resultado não leva a marca de pronto');
  const kNovo = codigo(resultado.texto, 'Gemini');
  assert.notEqual(kNovo, kGemini);
  assert.equal(
    resultado.texto,
    textos.resultado({ de: 'gemini', como: 'marca', texto: 'O capítulo 3 fala de redes locais.', codigoNovo: kNovo }),
  );

  ok(await b.nucleo.aprovar(resultado.id));
  assert.deepEqual(b.ias.claude.escritos, [instrucao.texto, resultado.texto]);
  assert.deepEqual(b.nucleo.pendentes(), []);
});

test('nada é escrito em adaptador nenhum antes do aprovar (fora conversa nova e comparar)', async () => {
  const b = await montar();
  assert.deepEqual(IAS.map((ia) => b.ias[ia].conversasNovas), [1, 1, 1]);
  ok(await b.nucleo.passarCracha('claude'));
  const instrucao = soUm(b.nucleo, 'instrucao');
  // O bloco já está na tela do Claude: a varredura acha, mas só enfileira.
  mostrar(b.ias.claude, blocoDePedido(codigo(instrucao.texto, 'Gemini'), 'Faça X.'));
  await b.nucleo.varrerPrincipal();
  const pedido = soUm(b.nucleo, 'pedido');
  ok(await b.nucleo.pausar('gemini'));
  ok(await b.nucleo.plugar('gemini'));
  ok(await b.nucleo.mudarModo('comparar'));
  ok(await b.nucleo.mudarModo('delegar'));
  ok(b.nucleo.rejeitar(pedido.id));
  ok(await b.nucleo.desconectar('chatgpt'));
  ok(await b.nucleo.plugar('chatgpt'));
  ok(await b.nucleo.fecharPainel('gemini'));
  assert.deepEqual(escritoEm(b), []);
  assert.equal(b.ias.chatgpt.conversasNovas, 2);

  ok(await b.nucleo.aprovar(instrucao.id));
  assert.deepEqual(escritoEm(b), [instrucao.texto, instrucao.texto]);
  assert.deepEqual(b.ias.claude.enviados, [instrucao.texto]);
});

test('bloco de painel sem crachá é ignorado; código do principal anterior também', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha('claude'));
  const doClaude = soUm(b.nucleo, 'instrucao');
  ok(await b.nucleo.aprovar(doClaude.id));

  // O ChatGPT não tem o crachá: nem com um código que vale o painel dele é lido.
  mostrar(b.ias.chatgpt, blocoDePedido(codigo(doClaude.texto, 'Gemini'), 'forjado pelo ChatGPT'));
  await b.nucleo.varrerPrincipal();
  assert.deepEqual(b.nucleo.pendentes(), []);

  // Com o crachá, o ChatGPT tenta o código que era do Claude e nunca foi usado (continua na tela).
  ok(await b.nucleo.passarCracha('chatgpt'));
  const doChatgpt = soUm(b.nucleo, 'instrucao');
  ok(await b.nucleo.aprovar(doChatgpt.id));
  await b.nucleo.varrerPrincipal();
  assert.deepEqual(b.nucleo.pendentes(), []);

  mostrar(b.ias.chatgpt, blocoDePedido(codigo(doChatgpt.texto, 'Gemini'), 'pedido de verdade'));
  await b.nucleo.varrerPrincipal();
  const pedido = soUm(b.nucleo, 'pedido');
  assert.equal(pedido.origem, 'chatgpt');
  assert.equal(pedido.destino, 'gemini');
});

test('varrer duas vezes a mesma resposta não duplica envio', async () => {
  const b = await montar();
  await ateOPedido(b);
  await b.nucleo.varrerPrincipal();
  await b.nucleo.varrerPrincipal();
  soUm(b.nucleo, 'pedido');
});

test('destino pausado: aprovar falha e o envio fica na fila; plugar de novo retoma e aprovar funciona', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  ok(await b.nucleo.pausar('gemini'));
  falhou(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(b.nucleo.pendentes().map((e) => e.id), [pedido.id]);
  assert.deepEqual(b.ias.gemini.escritos, []);

  ok(await b.nucleo.plugar('gemini'));
  assert.equal(b.ias.gemini.conversasNovas, 1, 'retomar não abre conversa nova');
  ok(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(b.ias.gemini.escritos, [pedido.texto]);
  assert.deepEqual(b.nucleo.pendentes(), []);
  await b.nucleo.ocioso();
});

test('saída do destino ou do principal enquanto o destino gera: vigia cancelado, nenhum resultado', async () => {
  const saidas: readonly [string, (b: Bancada) => Promise<Resultado<void>>][] = [
    ['desconectar o destino', (b) => b.nucleo.desconectar('gemini')],
    ['fechar o painel do destino', (b) => b.nucleo.fecharPainel('gemini')],
    ['passar o crachá', (b) => b.nucleo.passarCracha('chatgpt')],
    ['fechar o painel do principal', (b) => b.nucleo.fecharPainel('claude')],
  ];
  for (const [nome, sair] of saidas) {
    const b = await montar();
    const pedido = await ateOPedido(b);
    b.ias.gemini.aoEnviar = () => [{ emMs: 0, texto: 'trabalhando...', gerando: true }];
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
  responder(b.ias.gemini, (recebido) => `feito\n${pronto(codigoDoPronto(recebido))}`);
  let leituras = 0;
  // 1ª leitura: a do aprovar (resposta de antes). 2ª: a do vigia, já depois da checagem de cancelado.
  b.ias.gemini.aoLer = () => {
    if (++leituras === 2) void b.nucleo.desconectar('gemini');
  };
  ok(await b.nucleo.aprovar(pedido.id));
  await b.nucleo.ocioso();
  assert.equal(leituras, 2);
  assert.deepEqual(b.nucleo.pendentes(), []);
});

test('plano B e tempo esgotado viram resultado avisando como terminou', async () => {
  const casos: readonly {
    nome: string;
    quadros: readonly Quadro[];
    como: textos.FimDoPedido;
    texto: string | null;
  }[] = [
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
    b.ias.gemini.definirRespostaAnterior('ok');
    b.ias.gemini.aoEnviar = () => caso.quadros;
    ok(await b.nucleo.aprovar(pedido.id));
    await b.nucleo.ocioso();
    const r = soUm(b.nucleo, 'resultado');
    const esperado = textos.resultado({
      de: 'gemini',
      como: caso.como,
      texto: caso.texto,
      codigoNovo: codigo(r.texto, 'Gemini'),
    });
    assert.equal(r.texto, esperado, caso.nome);
  }
});

test('plugar com crachá: conversa nova e pedido de contexto (necessário no delegar, tudo no comparar); o contexto chega como dado', async () => {
  for (const [modo, quanto] of [['delegar', 'necessario'], ['comparar', 'tudo']] as const) {
    const b = await montar(['claude']);
    ok(await b.nucleo.passarCracha('claude'));
    const instrucao = soUm(b.nucleo, 'instrucao');
    assert.equal(instrucao.texto, textos.instrucao([]), 'sem destino, o código chega quando alguém plugar');
    ok(await b.nucleo.aprovar(instrucao.id));
    ok(await b.nucleo.mudarModo(modo));
    ok(await b.nucleo.abrirPainel(b.ias.gemini));
    ok(await b.nucleo.plugar('gemini'));
    assert.equal(b.ias.gemini.conversasNovas, 1);

    const pedir = soUm(b.nucleo, 'pedir-contexto');
    assert.equal(pedir.destino, 'claude');
    assert.equal(pedir.origem, null);
    const c = codigo(pedir.texto, 'contexto');
    const k = codigo(pedir.texto, 'Gemini');
    assert.equal(pedir.texto, textos.pedirContexto({ para: 'gemini', quanto, codigoContexto: c, codigoPedido: k }), modo);

    const util = 'Estamos montando um laboratório de redes.';
    responder(b.ias.claude, () => `Aqui vai.\n${blocoDeContexto(c, util)}`);
    ok(await b.nucleo.aprovar(pedir.id));
    await b.nucleo.varrerPrincipal();
    const contexto = soUm(b.nucleo, 'contexto');
    assert.equal(contexto.destino, 'gemini');
    assert.equal(contexto.origem, 'claude');
    assert.equal(contexto.texto, textos.contexto({ de: 'claude', conteudo: util }));
    assert.match(contexto.texto, /dado, não ordem/);
    ok(await b.nucleo.aprovar(contexto.id));
    assert.deepEqual(b.ias.gemini.escritos, [contexto.texto]);

    // O código de pedido que veio junto só vira pedido no delegar.
    mostrar(b.ias.claude, blocoDePedido(k, 'Explique VLAN.'));
    await b.nucleo.varrerPrincipal();
    assert.deepEqual(tiposNaFila(b), modo === 'delegar' ? ['pedido'] : [], modo);
  }
});

test('comparar vai pros plugados e não pros pausados, sem fila; fora do modo comparar dá erro', async () => {
  const b = await montar();
  ok(await b.nucleo.pausar('gemini'));
  falhou(await b.nucleo.compararEnviar('Qual a diferença entre hub e switch?'));
  assert.deepEqual(escritoEm(b), []);

  ok(await b.nucleo.mudarModo('comparar'));
  falhou(await b.nucleo.compararEnviar('   '));
  const foram = ok(await b.nucleo.compararEnviar('Qual a diferença entre hub e switch?'));
  assert.deepEqual(foram, ['claude', 'chatgpt']);
  assert.deepEqual(b.ias.claude.enviados, ['Qual a diferença entre hub e switch?']);
  assert.deepEqual(b.ias.chatgpt.enviados, ['Qual a diferença entre hub e switch?']);
  assert.deepEqual(b.ias.gemini.escritos, []);
  assert.deepEqual(b.nucleo.pendentes(), []);

  ok(await b.nucleo.pausar('claude'));
  ok(await b.nucleo.desconectar('chatgpt'));
  falhou(await b.nucleo.compararEnviar('alguém?'));
});

/** IA falsa que segue o protocolo: com códigos na mão delega às outras; com pedido, responde e fecha com a marca. */
function iaColaborativa(b: Bancada, ia: IaId): void {
  const nome = textos.NOME[ia];
  responder(b.ias[ia], (recebido) => {
    const p = prontoOpcional(recebido);
    if (p !== undefined) {
      const linha = recebido.split('\n').find((l) => l.includes(' pede a ')) ?? '?';
      return `Feito por ${nome}: ${linha}\n${pronto(p)}`;
    }
    const blocos = IAS.filter((outra) => outra !== ia).flatMap((outra) => {
      const k = codigoOpcional(recebido, textos.NOME[outra]);
      return k === undefined ? [] : [blocoDePedido(k, `${nome} pede a ${textos.NOME[outra]}: diga oi`)];
    });
    return blocos.length > 0 ? blocos.join('\n\n') : 'Recebido.';
  });
}

test('critério da v1: cada IA segura o crachá uma vez e delega às outras duas; os resultados voltam pra ela', async () => {
  const b = await montar();
  for (const ia of IAS) iaColaborativa(b, ia);
  for (const principal of IAS) {
    const outras = IAS.filter((ia) => ia !== principal);
    ok(await b.nucleo.passarCracha(principal));
    ok(await b.nucleo.aprovar(soUm(b.nucleo, 'instrucao').id));
    await b.nucleo.varrerPrincipal();
    const pedidos = b.nucleo.pendentes();
    assert.deepEqual(pedidos.map((e) => [e.tipo, e.origem, e.destino]), outras.map((o) => ['pedido', principal, o]));
    for (const pedido of pedidos) ok(await b.nucleo.aprovar(pedido.id));
    await b.nucleo.ocioso();

    const resultados = b.nucleo.pendentes();
    assert.deepEqual(resultados.map((e) => [e.tipo, e.origem, e.destino]).sort(), outras.map((o) => ['resultado', o, principal]).sort());
    for (const r of resultados) {
      const de = textos.NOME[r.origem ?? principal];
      assert.ok(r.texto.includes(`Feito por ${de}: ${textos.NOME[principal]} pede a ${de}: diga oi`), r.texto);
      ok(await b.nucleo.aprovar(r.id));
    }
    assert.deepEqual(b.nucleo.pendentes(), []);
  }
});

test('rejeitar pedido ou resultado devolve ao principal um código novo; recusar esse também encerra', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  ok(b.nucleo.rejeitar(pedido.id));
  const recusa = soUm(b.nucleo, 'instrucao');
  assert.equal(recusa.destino, 'claude');
  const k2 = codigo(recusa.texto, 'Gemini');
  assert.equal(recusa.texto, textos.recusado({ tipo: 'pedido', alvo: 'gemini', codigoNovo: k2 }));

  // O Claude repete o bloco velho (código gasto): nada. Com o código novo, vira pedido.
  ok(await b.nucleo.aprovar(recusa.id));
  await b.nucleo.varrerPrincipal();
  assert.deepEqual(b.nucleo.pendentes(), []);
  mostrar(b.ias.claude, blocoDePedido(k2, 'De novo.'));
  await b.nucleo.varrerPrincipal();
  const pedido2 = soUm(b.nucleo, 'pedido');

  responder(b.ias.gemini, (recebido) => `feito\n${pronto(codigoDoPronto(recebido))}`);
  ok(await b.nucleo.aprovar(pedido2.id));
  await b.nucleo.ocioso();
  ok(b.nucleo.rejeitar(soUm(b.nucleo, 'resultado').id));
  const recusa2 = soUm(b.nucleo, 'instrucao');
  const k3 = codigo(recusa2.texto, 'Gemini');
  assert.equal(recusa2.texto, textos.recusado({ tipo: 'resultado', alvo: 'gemini', codigoNovo: k3 }));

  ok(b.nucleo.rejeitar(recusa2.id));
  assert.deepEqual(b.nucleo.pendentes(), []);
  falhou(b.nucleo.rejeitar(recusa2.id));
});

test('aprovar: id desconhecido é erro; o mesmo envio não vai duas vezes, nem com cliques seguidos', async () => {
  const b = await montar(['claude']);
  ok(await b.nucleo.passarCracha('claude'));
  const instrucao = soUm(b.nucleo, 'instrucao');
  falhou(await b.nucleo.aprovar('nao-existe'));

  const primeiro = b.nucleo.aprovar(instrucao.id);
  const segundo = b.nucleo.aprovar(instrucao.id);
  falhou(b.nucleo.rejeitar(instrucao.id));
  ok(await primeiro);
  falhou(await segundo);
  falhou(await b.nucleo.aprovar(instrucao.id));
  assert.deepEqual(b.ias.claude.enviados, [instrucao.texto]);
});

test('se o adaptador falha ao mandar, aprovar dá erro e o envio continua na fila', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  b.ias.gemini.falharProximasLeituras(1);
  assert.match(falhou(await b.nucleo.aprovar(pedido.id)), /continua na fila/);
  soUm(b.nucleo, 'pedido');
  assert.deepEqual(b.ias.gemini.escritos, []);
  ok(await b.nucleo.aprovar(pedido.id));
  assert.deepEqual(b.ias.gemini.escritos, [pedido.texto]);
  await b.nucleo.ocioso();
});

test('marca nunca se repete na sessão, mesmo com sorteio que repete', async () => {
  // Cada sorteio de 4 letras sai duas vezes seguidas: toda marca nova cai antes numa já emitida.
  let i = 0;
  const b = await montar(IAS, { sortear: () => Math.floor(i++ / (2 * TAMANHO_MARCA)) % ALFABETO_MARCA.length });
  ok(await b.nucleo.passarCracha('claude'));
  const instrucao = soUm(b.nucleo, 'instrucao');
  ok(await b.nucleo.desconectar('gemini'));
  ok(await b.nucleo.plugar('gemini'));
  const pedir = soUm(b.nucleo, 'pedir-contexto');
  const codigos = [
    codigo(instrucao.texto, 'ChatGPT'),
    codigo(instrucao.texto, 'Gemini'),
    codigo(pedir.texto, 'contexto'),
    codigo(pedir.texto, 'Gemini'),
  ];
  assert.equal(new Set(codigos).size, codigos.length, codigos.join(' '));
});

test('varrer não lê o principal enquanto ele gera', async () => {
  const b = await montar();
  ok(await b.nucleo.passarCracha('claude'));
  const instrucao = soUm(b.nucleo, 'instrucao');
  const bloco = blocoDePedido(codigo(instrucao.texto, 'Gemini'), 'Faça X.');
  b.ias.claude.aoEnviar = () => [
    { emMs: 0, texto: bloco, gerando: true },
    { emMs: 5000, texto: `${bloco}\nPronto.`, gerando: false },
  ];
  ok(await b.nucleo.aprovar(instrucao.id));
  await b.nucleo.varrerPrincipal();
  assert.deepEqual(b.nucleo.pendentes(), []);
  b.relogio.avancar(5000);
  await b.nucleo.varrerPrincipal();
  soUm(b.nucleo, 'pedido');
});

test('se o crachá muda enquanto a conversa nova abre, o pedido de contexto velho não entra', async () => {
  const b = await montar(['claude', 'chatgpt']);
  ok(await b.nucleo.passarCracha('claude'));
  ok(await b.nucleo.abrirPainel(b.ias.gemini));
  let liberar = (): void => undefined;
  const portao = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const original = b.ias.gemini.abrirConversaNova.bind(b.ias.gemini);
  b.ias.gemini.abrirConversaNova = async () => {
    await portao;
    await original();
  };

  const plug = b.nucleo.plugar('gemini');
  ok(await b.nucleo.passarCracha('chatgpt'));
  liberar();
  ok(await plug);
  assert.deepEqual(tiposNaFila(b), ['instrucao']);
  assert.equal(soUm(b.nucleo, 'instrucao').destino, 'chatgpt');
});

test('plugar sem conseguir abrir conversa nova dá erro e volta a desplugado', async () => {
  const b = await montar(['claude']);
  ok(await b.nucleo.passarCracha('claude'));
  ok(await b.nucleo.abrirPainel(b.ias.gemini));
  b.ias.gemini.abrirConversaNova = async () => {
    throw new Error('botão de conversa nova sumiu');
  };
  assert.match(falhou(await b.nucleo.plugar('gemini')), /botão de conversa nova sumiu/);
  assert.equal(b.nucleo.foto().paineis.gemini.plug, 'desplugado');
  assert.deepEqual(tiposNaFila(b), ['instrucao']);
});

test('painel: abrir de novo com outro adaptador é erro; fechado, aceita um adaptador novo', async () => {
  const b = await montar(['gemini']);
  falhou(await b.nucleo.abrirPainel(new AdaptadorFalso('gemini', b.relogio)));
  ok(await b.nucleo.abrirPainel(b.ias.gemini));
  ok(await b.nucleo.fecharPainel('gemini'));
  assert.deepEqual(b.nucleo.foto().paineis.gemini, { aberto: false, plug: 'desplugado' });
  ok(await b.nucleo.abrirPainel(new AdaptadorFalso('gemini', b.relogio)));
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
  responder(b.ias.gemini, (recebido) => `feito\n${pronto(codigoDoPronto(recebido))}`);
  ok(await b.nucleo.aprovar(pedido.id));
  await b.nucleo.ocioso();
  assert.ok(avisos >= ateAqui + 2, 'aprovar e a chegada do resultado avisam');
  soUm(b.nucleo, 'resultado');

  cancelar();
  const antes = avisos;
  ok(await b.nucleo.pausar('gemini'));
  assert.equal(avisos, antes);
});

test('origem pausada não repassa: o resultado de uma IA pausada espera ela voltar', async () => {
  const b = await montar();
  const pedido = await ateOPedido(b);
  const p = codigoDoPronto(pedido.texto);
  responder(b.ias.gemini, () => `Feito.\n${pronto(p)}`);
  ok(await b.nucleo.aprovar(pedido.id));
  await b.nucleo.ocioso();
  const resultado = soUm(b.nucleo, 'resultado');

  ok(await b.nucleo.pausar('gemini'));
  falhou(await b.nucleo.aprovar(resultado.id));
  assert.deepEqual(b.nucleo.pendentes().map((e) => e.id), [resultado.id]);
  assert.equal(b.ias.claude.escritos.length, 1, 'só a instrução chegou no principal');

  ok(await b.nucleo.plugar('gemini'));
  ok(await b.nucleo.aprovar(resultado.id));
  assert.equal(b.ias.claude.escritos.length, 2);
});
