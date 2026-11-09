import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimarTokens } from '../src/nucleo/custo';
import { acharBlocos, terminouComMarca } from '../src/nucleo/marcas';
import * as textos from '../src/nucleo/textos';

// Códigos no tamanho de verdade. ChatGPT é o nome mais comprido: é o pior caso do custo.
const K1 = 'K7Q2';
const K2 = 'M3N4';
const C = 'R8W4';
const K3 = 'T5U6';
const P = 'P7Q8';
const N = 'N7P8';
const CONTEUDO = 'Resuma o capítulo 3 em cinco linhas.';
const RESPOSTA = 'O capítulo 3 trata de redes locais e do papel do switch.';

const tokens = estimarTokens;
const overhead = (texto: string, util: string): number => tokens(texto) - tokens(util);

function exemplos() {
  const resultado = (como: textos.FimDoPedido) =>
    textos.resultado({ de: 'chatgpt', como, texto: RESPOSTA, codigoNovo: N });
  return {
    instrucaoComDestinos: textos.instrucao([
      { ia: 'chatgpt', codigo: K1 },
      { ia: 'gemini', codigo: K2 },
    ]),
    instrucaoSemDestino: textos.instrucao([]),
    pedirNecessario: textos.pedirContexto({ para: 'chatgpt', quanto: 'necessario', codigoContexto: C, codigoPedido: K3 }),
    pedirTudo: textos.pedirContexto({ para: 'chatgpt', quanto: 'tudo', codigoContexto: C, codigoPedido: K3 }),
    contexto: textos.contexto({ de: 'chatgpt', conteudo: CONTEUDO }),
    pedido: textos.pedido({ de: 'chatgpt', conteudo: CONTEUDO, codigoPronto: P }),
    resultadoMarca: resultado('marca'),
    resultadoParou: resultado('parou-sem-marca'),
    resultadoTempo: resultado('tempo-esgotado'),
    resultadoSemTexto: textos.resultado({ de: 'chatgpt', como: 'tempo-esgotado', texto: null, codigoNovo: N }),
    recusaPedido: textos.recusado({ tipo: 'pedido', alvo: 'chatgpt', codigoNovo: N }),
    recusaResultado: textos.recusado({ tipo: 'resultado', alvo: 'chatgpt', codigoNovo: N }),
  };
}

test('custo do protocolo: tokens estimados por tipo de envio e overhead do pedido e do resultado', (t) => {
  const e = exemplos();
  const overheadPedido = overhead(e.pedido, CONTEUDO);
  const overheadContexto = overhead(e.contexto, CONTEUDO);
  const overheadResultado = {
    marca: overhead(e.resultadoMarca, RESPOSTA),
    'parou-sem-marca': overhead(e.resultadoParou, RESPOSTA),
    'tempo-esgotado': overhead(e.resultadoTempo, RESPOSTA),
    'sem texto': tokens(e.resultadoSemTexto),
  };

  t.diagnostic(`instrucao: ${tokens(e.instrucaoComDestinos)} tokens com 2 destinos; ${tokens(e.instrucaoSemDestino)} sem destino`);
  t.diagnostic(`pedir-contexto: ${tokens(e.pedirNecessario)} (necessario); ${tokens(e.pedirTudo)} (tudo)`);
  t.diagnostic(`instrucao curta de recusa: ${tokens(e.recusaPedido)} (pedido); ${tokens(e.recusaResultado)} (resultado)`);
  t.diagnostic(`pedido: overhead ${overheadPedido} tokens sobre o conteúdo`);
  t.diagnostic(`contexto: overhead ${overheadContexto} tokens sobre o conteúdo`);
  t.diagnostic(
    `resultado: overhead ${Object.entries(overheadResultado).map(([como, n]) => `${n} (${como})`).join('; ')}`,
  );

  assert.ok(tokens(e.instrucaoComDestinos) <= 150);
  assert.ok(tokens(e.instrucaoSemDestino) <= 150);
  assert.ok(tokens(e.pedirNecessario) <= 100);
  assert.ok(tokens(e.pedirTudo) <= 100);
  assert.ok(overheadPedido <= 30);
  for (const n of Object.values(overheadResultado)) assert.ok(n <= 60);
});

test('nenhum texto da janela traz bloco válido nem termina com a marca de pronto', () => {
  const todos = new Set([K1, K2, C, K3, P, N]);
  for (const [nome, texto] of Object.entries(exemplos())) {
    assert.deepEqual(acharBlocos(texto, todos), [], nome);
    for (const codigo of todos) assert.equal(terminouComMarca(texto, codigo), false, `${nome} / ${codigo}`);
  }
});

test('o texto entrega cada código junto do nome de quem ele serve', () => {
  const e = exemplos();
  assert.ok(e.instrucaoComDestinos.includes(`ChatGPT ${K1}`) && e.instrucaoComDestinos.includes(`Gemini ${K2}`));
  assert.ok(e.pedirTudo.includes(`contexto ${C}`) && e.pedirTudo.includes(`ChatGPT ${K3}`));
  assert.ok(e.resultadoMarca.includes(`ChatGPT ${N}`) && e.recusaPedido.includes(`ChatGPT ${N}`));
  assert.notEqual(e.pedirTudo, e.pedirNecessario);
});
