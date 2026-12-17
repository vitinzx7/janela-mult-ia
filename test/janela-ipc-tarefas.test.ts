import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  iaDizConcluido,
  LIMITE_DO_PEDIDO,
  tarefaNaTela,
  tituloDaTarefa,
  validarComandoDoPainel,
  validarComandoDaMesa,
  validarComandoDeTarefas,
} from '../src/janela/ipc';
import { LIMITE_DO_OBJETIVO } from '../src/nucleo/coordenacao';
import { Tarefas } from '../src/nucleo/tarefas';
import type { ParteDaIa, Tarefa } from '../src/nucleo/tipos';
import { RelogioFalso } from './falsos/relogio-falso';

const FONTE = join(__dirname, '..', '..', 'src');
const PARTE: ParteDaIa = { pedido: 'Resumir.', entregue: 'Meia página.', falta: 'falta revisar' };

function montar(pedido = 'Resumir o capítulo 3') {
  const relogio = new RelogioFalso();
  const tarefas = new Tarefas(relogio, {}, () => 't1');
  const t = tarefas.criar({ ia: 'claude', modelo: 'Opus 5.5', forca: 'alta', pedido });
  if (!t.ok) assert.fail(t.erro);
  tarefas.iniciar('t1');
  return { tarefas, tarefa: (): Tarefa => tarefas.pegar('t1') as Tarefa };
}

test('aba Tarefas: abrir-painel e aba aceitam "tarefas"; o resto continua recusado', () => {
  assert.deepEqual(validarComandoDaMesa({ tipo: 'abrir-painel', aba: 'tarefas' }), {
    tipo: 'abrir-painel',
    aba: 'tarefas',
  });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'aba', aba: 'tarefas' }), { tipo: 'aba', aba: 'tarefas' });
  assert.equal(validarComandoDoPainel({ tipo: 'aba', aba: 'coordenador' }), null);
});

test('comando de tarefas: criar leva IA, modelo, força e pedido; modelo e força vêm sem espaço sobrando', () => {
  assert.deepEqual(
    validarComandoDeTarefas({
      tipo: 'criar',
      ia: 'gemini',
      modelo: '  Pro ',
      forca: 'alta',
      pedido: 'Revisar o README',
      extra: 1,
    }),
    { tipo: 'criar', ia: 'gemini', modelo: 'Pro', forca: 'alta', pedido: 'Revisar o README' },
  );
  const base = { tipo: 'criar', ia: 'claude', modelo: 'Opus 5.5', forca: 'alta', pedido: 'x' };
  for (const ruim of [
    { ...base, ia: 'grok' },
    { ...base, ia: undefined },
    { ...base, modelo: '  ' },
    { ...base, modelo: 'x'.repeat(101) },
    { ...base, modelo: 5 },
    { ...base, forca: '' },
    { ...base, pedido: '   ' },
    { ...base, pedido: 7 },
    { ...base, pedido: 'x'.repeat(LIMITE_DO_PEDIDO + 1) },
  ]) {
    assert.equal(validarComandoDeTarefas(ruim), null, JSON.stringify(ruim).slice(0, 80));
  }
  assert.notEqual(validarComandoDeTarefas({ ...base, pedido: 'x'.repeat(LIMITE_DO_PEDIDO) }), null);
});

test('comando de tarefas: abrir, fechar, marcar pronta e pedir boletim só levam o id da tarefa', () => {
  for (const tipo of ['abrir-chat', 'fechar-chat', 'marcar-pronta', 'pedir-boletim']) {
    assert.deepEqual(validarComandoDeTarefas({ tipo, id: '0f8c2a9e-1b7d-4c3a', extra: 1 }), {
      tipo,
      id: '0f8c2a9e-1b7d-4c3a',
    });
    for (const id of [undefined, '', 7, 'a b', '../x', 'x'.repeat(65)])
      assert.equal(validarComandoDeTarefas({ tipo, id }), null, `${tipo} ${String(id)}`);
  }
  for (const x of [null, undefined, 'criar', [], {}, { tipo: 'apagar-tudo' }, { tipo: 'aprovar', id: 'x' }])
    assert.equal(validarComandoDeTarefas(x), null, JSON.stringify(x));
});

test('comandos do coordenador: objetivo até o limite, crachá só pra id de chat, atualizar sem nada', () => {
  assert.deepEqual(validarComandoDeTarefas({ tipo: 'definir-objetivo', texto: 'Fechar a v2' }), {
    tipo: 'definir-objetivo',
    texto: 'Fechar a v2',
  });
  assert.notEqual(validarComandoDeTarefas({ tipo: 'definir-objetivo', texto: '' }), null, 'apagar o objetivo vale');
  assert.notEqual(validarComandoDeTarefas({ tipo: 'definir-objetivo', texto: 'x'.repeat(LIMITE_DO_OBJETIVO) }), null);
  for (const texto of ['x'.repeat(LIMITE_DO_OBJETIVO + 1), 7, null, undefined])
    assert.equal(validarComandoDeTarefas({ tipo: 'definir-objetivo', texto }), null, String(texto).slice(0, 20));

  assert.deepEqual(validarComandoDeTarefas({ tipo: 'passar-cracha', chat: 'gemini-2', extra: 1 }), {
    tipo: 'passar-cracha',
    chat: 'gemini-2',
  });
  for (const chat of [undefined, '', 'gemini', 'grok-1', 'claude-0', 'claude-1 ', '../claude-1', 3])
    assert.equal(validarComandoDeTarefas({ tipo: 'passar-cracha', chat }), null, String(chat));

  assert.deepEqual(validarComandoDeTarefas({ tipo: 'atualizar-coordenador', texto: 'ignorado' }), {
    tipo: 'atualizar-coordenador',
  });
});

test('os comandos da aba Tarefas não entram no ComandoDoPainel da v1 (canal separado)', () => {
  for (const tipo of [
    'criar',
    'abrir-chat',
    'fechar-chat',
    'marcar-pronta',
    'pedir-boletim',
    'definir-objetivo',
    'passar-cracha',
    'atualizar-coordenador',
  ])
    assert.equal(validarComandoDoPainel({ tipo, id: 't1', chat: 'claude-1', texto: 'x' }), null, tipo);
});

test('título da tarefa: primeira linha com texto, em uma linha, até 80 caracteres', () => {
  assert.equal(tituloDaTarefa('Revisar o README da v2'), 'Revisar o README da v2');
  assert.equal(tituloDaTarefa('\n  \n  Escrever   os testes\ndo boletim'), 'Escrever os testes');
  assert.equal(tituloDaTarefa(''), '');
  const longo = tituloDaTarefa('a'.repeat(200));
  assert.equal(longo.length, 80);
  assert.ok(longo.endsWith('…'));
});

test('"concluído" é só a opinião da IA: reconhece com e sem acento, só no começo', () => {
  for (const sim of ['concluído', 'Concluído.', '  CONCLUIDO', 'concluída: nada pendente']) {
    assert.equal(iaDizConcluido(sim), true, sim);
  }
  for (const nao of ['falta revisar', 'não concluído', 'quase concluído', 'concluir amanhã', '']) {
    assert.equal(iaDizConcluido(nao), false, nao);
  }
});

test('tarefaNaTela: título, posição na fila só pra quem espera vaga, e nenhum boletim ainda', () => {
  const relogio = new RelogioFalso();
  const tarefas = new Tarefas(relogio, {}, () => 't1');
  tarefas.criar({ ia: 'chatgpt', modelo: 'Think', forca: 'média', pedido: 'Comparar bcrypt e argon2\nem detalhe' });
  const t = tarefas.pegar('t1') as Tarefa;
  const v = tarefaNaTela(t, [], { posicaoNaFila: 1 });
  assert.equal(v.titulo, 'Comparar bcrypt e argon2');
  assert.equal(v.estado, 'na-fila');
  assert.equal(v.posicaoNaFila, 1);
  assert.deepEqual(v.boletins, []);
  assert.equal(v.desatualizado, null);
  assert.equal(v.discorda, false);
  assert.deepEqual(v.avisos, []);

  tarefas.iniciar('t1');
  assert.equal(tarefaNaTela(tarefas.pegar('t1') as Tarefa, [], { posicaoNaFila: 1 }).posicaoNaFila, null);
});

test('tarefaNaTela: o histórico segue o do núcleo, na ordem, e só leva o que a tela mostra', () => {
  const m = montar();
  const b1 = m.tarefas.registrarBoletim('t1', PARTE);
  const b2 = m.tarefas.registrarBoletim('t1', { ...PARTE, entregue: 'Um parágrafo.' });
  assert.ok(b1.ok && b2.ok);
  const v = tarefaNaTela(m.tarefa(), m.tarefas.boletins('t1'), { cortados: { 2: ['falta'] } });
  assert.deepEqual(
    v.boletins.map((b) => [b.numero, b.cortados]),
    [
      [1, []],
      [2, ['falta']],
    ],
  );
  assert.deepEqual(Object.keys(v.boletins[0] ?? {}).sort(), ['cortados', 'feitoEm', 'feitoNaTroca', 'ia', 'numero']);
  assert.deepEqual(Object.keys(v.boletins[1]?.ia ?? {}).sort(), ['entregue', 'falta', 'pedido']);
  assert.equal(v.boletins[1]?.ia.entregue, 'Um parágrafo.');
});

test('tarefaNaTela: boletim feito numa troca que a tarefa já passou aparece como desatualizado', () => {
  const m = montar();
  m.tarefas.registrarBoletim('t1', PARTE);
  assert.equal(tarefaNaTela(m.tarefa(), m.tarefas.boletins('t1')).desatualizado, null);
  const antes = m.tarefa();
  const mais: Tarefa = { ...antes, trocas: antes.trocas + 2 };
  assert.deepEqual(tarefaNaTela(mais, m.tarefas.boletins('t1')).desatualizado, {
    feitoNaTroca: antes.trocas,
    trocas: antes.trocas + 2,
  });
});

test('tarefaNaTela: IA diz "concluído" e a janela vê gerando = discorda; parada ou sem boletim, não', () => {
  const m = montar();
  m.tarefas.registrarBoletim('t1', { ...PARTE, falta: 'Concluído. Nada pendente.' });
  const boletins = m.tarefas.boletins('t1');
  const base = m.tarefa();
  assert.equal(base.estado, 'rodando');
  assert.equal(tarefaNaTela(base, boletins).discorda, true);
  assert.equal(tarefaNaTela({ ...base, estado: 'travou' }, boletins).discorda, true);
  assert.equal(tarefaNaTela({ ...base, estado: 'aguardando' }, boletins).discorda, false);
  assert.equal(tarefaNaTela({ ...base, estado: 'pronta' }, boletins).discorda, false);
  assert.equal(tarefaNaTela(base, []).discorda, false);
});

test('tarefaNaTela: pedir boletim vale com a IA esperando e o chat aberto, e só um pedido por vez', () => {
  const m = montar();
  const rodando = m.tarefa();
  assert.equal(tarefaNaTela(rodando, []).podePedirBoletim, false, 'IA gerando');
  const parada: Tarefa = { ...rodando, estado: 'aguardando', chatAberto: true };
  const v = tarefaNaTela(parada, []);
  assert.equal(v.podePedirBoletim, true);
  assert.equal(v.boletimPedido, false);
  assert.equal(v.fechaQuandoParar, false);
  const pedido = tarefaNaTela(parada, [], { boletimPedido: true });
  assert.equal(pedido.podePedirBoletim, false);
  assert.equal(pedido.boletimPedido, true);
  assert.equal(tarefaNaTela({ ...parada, chatAberto: false }, []).podePedirBoletim, false, 'chat fechado');
  assert.equal(tarefaNaTela(rodando, [], { fechaQuandoParar: true }).fechaQuandoParar, true);
});

test('painel.html: a aba Tarefas existe, sem script inline, e o texto de IA nunca vira HTML', () => {
  const html = readFileSync(join(FONTE, 'interface', 'painel.html'), 'utf8');
  assert.ok(html.includes('id="aba-tarefas"'));
  assert.ok(html.includes('id="pagina-tarefas"'));
  assert.ok(html.includes('src="painel-tarefas.js"'));
  for (const arquivo of ['painel.ts', 'painel-tarefas.ts']) {
    const ts = readFileSync(join(FONTE, 'interface', arquivo), 'utf8');
    assert.equal(/\binnerHTML\b|\binsertAdjacentHTML\b|\bouterHTML\b|document\.write/.test(ts), false, arquivo);
  }
});

test('a paleta suave só vale na aba Tarefas: nada de :root, e tudo o que veio do mockup fica escopado', () => {
  const css = readFileSync(join(FONTE, 'interface', 'painel.css'), 'utf8');
  const inicio = css.indexOf('/* ===== Aba Tarefas (v2)');
  assert.ok(inicio > 0, 'bloco da aba Tarefas não encontrado');
  const bloco = css.slice(inicio);
  assert.equal(/:root/.test(bloco), false, 'a paleta não pode mexer no :root');
  assert.equal(/:root\s*\{[^}]*--acento/.test(css), false);
  const seletores = [...bloco.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(^|\})\s*([^{}]+)\{/g)].flatMap((m) =>
    (m[2] ?? '').split(',').map((s) => s.trim()),
  );
  assert.ok(seletores.length > 50);
  const soltos = seletores.filter((s) => s !== '' && !s.startsWith('body.tarefas') && !s.startsWith('#pagina-tarefas'));
  assert.deepEqual(soltos, []);
});
