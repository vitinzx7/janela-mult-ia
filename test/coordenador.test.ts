import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerCampos } from '../src/nucleo/boletim';
import {
  extrairBoletimDoCoordenador,
  LIMITE_DO_BOLETIM_DO_COORDENADOR,
  LIMITE_POR_CAMPO_DO_COORDENADOR,
  lerPedidoDeTarefa,
  pedirBoletimDoCoordenador,
} from '../src/nucleo/coordenador';
import {
  aberturaBoletim,
  aberturaTarefa,
  acharBlocos,
  acharBoletim,
  acharTarefas,
  fechamento,
} from '../src/nucleo/marcas';

test('o pedido do boletim do coordenador traz o molde com CÓDIGO e o código de verdade à parte', () => {
  const texto = pedirBoletimDoCoordenador('K7Q2');
  assert.match(texto, /^\[Janela Multi-IA\]/);
  assert.equal(texto.includes(aberturaBoletim('K7Q2')), false);
  assert.match(texto, /\nplano: .+\nprioridades: .+\nperguntas: .+\n/);
  assert.match(texto, /Código: K7Q2\./);
  assert.equal(acharBoletim(texto, 'K7Q2'), null, 'o próprio pedido nunca vira boletim');
});

test('extrai o boletim do coordenador só do bloco com a marca, e corta o que passa', () => {
  const resposta = [
    'plano: fora do bloco não vale',
    aberturaBoletim('K7Q2'),
    '**Plano:** terminar a G',
    `prioridades: ${'muito '.repeat(100)}`,
    'perguntas: nenhuma',
    fechamento('K7Q2'),
  ].join('\n');
  const r = extrairBoletimDoCoordenador(resposta, 'K7Q2');
  assert.ok(r.ok);
  assert.equal(r.valor.parte.plano, 'terminar a G');
  assert.equal(r.valor.parte.perguntas, 'nenhuma');
  assert.deepEqual(r.valor.cortados, ['prioridades']);
  assert.ok(r.valor.parte.prioridades.length <= LIMITE_POR_CAMPO_DO_COORDENADOR);
  const total = r.valor.parte.plano.length + r.valor.parte.prioridades.length + r.valor.parte.perguntas.length;
  assert.ok(total <= LIMITE_DO_BOLETIM_DO_COORDENADOR);
  assert.equal(extrairBoletimDoCoordenador(resposta, 'ZZZZ').ok, false);
  assert.equal(
    extrairBoletimDoCoordenador(`${aberturaBoletim('K7Q2')}\nnada\n${fechamento('K7Q2')}`, 'K7Q2').ok,
    false,
  );
});

test('lerCampos aceita rótulo com ou sem acento, e outro rótulo qualquer continua o campo', () => {
  const c = lerCampos('Força: alta\npedido: fazer X\nnota: com cuidado\nia: claude', ['ia', 'forca', 'pedido']);
  assert.deepEqual(c, { ia: 'claude', forca: 'alta', pedido: 'fazer X\nnota: com cuidado' });
});

test('pedido de tarefa: IA conhecida e pedido são obrigatórios; modelo e força podem faltar', () => {
  assert.deepEqual(lerPedidoDeTarefa('ia: ChatGPT\nmodelo: GPT-5 Thinking\nforca: média\npedido: estudar WPA3'), {
    ok: true,
    valor: { ia: 'chatgpt', modelo: 'GPT-5 Thinking', forca: 'média', pedido: 'estudar WPA3' },
  });
  assert.deepEqual(lerPedidoDeTarefa('ia: gemini\npedido: x'), {
    ok: true,
    valor: { ia: 'gemini', modelo: '', forca: '', pedido: 'x' },
  });
  assert.equal(lerPedidoDeTarefa('ia: llama\npedido: x').ok, false);
  assert.equal(lerPedidoDeTarefa('ia: claude\nmodelo: Opus').ok, false);
  assert.equal(lerPedidoDeTarefa(`ia: claude\npedido: ${'x'.repeat(20_001)}`).ok, false);
});

test('pedido de tarefa tira caracteres invisíveis', () => {
  const r = lerPedidoDeTarefa('ia: claude\npedido: fazer\u200b X\u202e');
  assert.ok(r.ok);
  assert.equal(r.valor.pedido, 'fazer X');
});

test('acharTarefas: vários blocos na mesma resposta, só com as marcas sozinhas na linha', () => {
  const texto = [
    `Vou usar ${aberturaTarefa('K7Q2')} e ${fechamento('K7Q2')}.`,
    aberturaTarefa('K7Q2'),
    'ia: claude',
    fechamento('K7Q2'),
    'meio',
    aberturaTarefa('k7q2'),
    'ia: gemini',
    fechamento('K7Q2'),
    aberturaTarefa('AAAA'),
    'ia: chatgpt',
    fechamento('AAAA'),
  ].join('\n');
  assert.deepEqual(acharTarefas(texto, 'K7Q2'), ['ia: claude', 'ia: gemini']);
  assert.deepEqual(acharBlocos(texto, new Set(['K7Q2'])), [], 'o delegar não enxerga bloco de tarefa');
  assert.equal(acharBoletim(texto, 'K7Q2'), null, 'nem o boletim');
});

test('acharTarefas: bloco com o fechamento errado não engole o bloco corrigido que vem depois', () => {
  // Visto no teste logado (17/12): a IA fechou com [[FIM CODIGO]], pediu desculpa e escreveu o bloco de novo.
  const texto = [
    aberturaTarefa('JFJE'),
    'ia: gemini',
    'pedido: primeira versão',
    '[[FIM CODIGO]]',
    'Ops, a marca de fechamento saiu errada. Segue o bloco corrigido:',
    aberturaTarefa('JFJE'),
    'ia: gemini',
    'pedido: versão corrigida',
    fechamento('JFJE'),
  ].join('\n');
  assert.deepEqual(acharTarefas(texto, 'JFJE'), ['ia: gemini\npedido: versão corrigida']);
  // Só a abertura, sem fechamento nenhum: nada.
  assert.deepEqual(acharTarefas([aberturaTarefa('JFJE'), 'ia: gemini'].join('\n'), 'JFJE'), []);
});
