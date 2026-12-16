import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALTURA_MINIMA,
  ALTURA_TITULO,
  BORDA,
  CASCATA,
  LARGURA_MINIMA,
  MOVER,
  Mesa,
  VAO,
  areaDaPagina,
  type Lados,
  type Retangulo,
} from '../src/janela/mesa';

const AREA: Retangulo = { x: 0, y: 44, width: 1400, height: 856 };
const dentro = (q: Retangulo, a: Retangulo = AREA): boolean =>
  q.x >= a.x && q.y >= a.y && q.x + q.width <= a.x + a.width && q.y + q.height <= a.y + a.height;
const sobrepoe = (a: Retangulo, b: Retangulo): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const lados = (l: Partial<Lados>): Lados => ({ ...MOVER, ...l });

function comTres(): Mesa {
  const m = new Mesa(AREA);
  m.adicionar('claude');
  m.adicionar('chatgpt');
  m.adicionar('gemini');
  return m;
}

test('os 3 primeiros chats ficam lado a lado, dentro da mesa e sem se cobrir', () => {
  const qs = comTres()
    .chats()
    .map((c) => c.quadro);
  assert.equal(qs.length, 3);
  for (const q of qs) assert.ok(dentro(q), JSON.stringify(q));
  for (let i = 0; i < qs.length; i++) for (let j = i + 1; j < qs.length; j++) assert.ok(!sobrepoe(qs[i]!, qs[j]!));
  assert.equal(qs[0]?.x, AREA.x + VAO);
  assert.equal(qs[0]?.y, AREA.y + VAO);
});

test('sem vaga na fileira: o chat nasce menor, em diagonal, e nunca exatamente em cima de outro', () => {
  const m = comTres();
  const quarto = m.adicionar('claude').quadro;
  const quinto = m.adicionar('chatgpt').quadro;
  // O canto (VAO, VAO) é do claude-1: o quarto pula pro passo seguinte da diagonal.
  assert.deepEqual([quarto.x, quarto.y], [AREA.x + VAO + CASCATA, AREA.y + VAO + CASCATA]);
  assert.deepEqual([quinto.x, quinto.y], [AREA.x + VAO + 2 * CASCATA, AREA.y + VAO + 2 * CASCATA]);
  assert.ok(quarto.height < m.pegar('claude-1')!.quadro.height, 'o extra é menor que os da fileira');
  for (const q of [quarto, quinto]) assert.ok(dentro(q));
  const cantos = m.chats().map((c) => `${c.quadro.x},${c.quadro.y}`);
  assert.equal(new Set(cantos).size, cantos.length, `dois chats no mesmo lugar: ${cantos.join(' ')}`);
});

test('fechar um da fileira abre vaga: o próximo volta pra fileira', () => {
  const m = comTres();
  const lugar = m.pegar('chatgpt-1')!.quadro;
  m.remover('chatgpt-1');
  assert.deepEqual(m.adicionar('gemini').quadro, lugar);
});

test('mais de um chat da mesma IA: número livre mais baixo; fechar o 1 libera o 1', () => {
  const m = new Mesa(AREA);
  assert.equal(m.adicionar('claude').id, 'claude-1');
  assert.equal(m.adicionar('claude').id, 'claude-2');
  assert.equal(m.adicionar('gemini').id, 'gemini-1');
  assert.ok(m.remover('claude-1'));
  assert.equal(m.adicionar('claude').id, 'claude-1');
  assert.equal(m.remover('nao-existe'), false);
});

test('trazer pra frente: vai pro fim da ordem; quem já está na frente não muda nada', () => {
  const m = comTres();
  assert.equal(m.trazerPraFrente('gemini-1'), false);
  assert.ok(m.trazerPraFrente('claude-1'));
  assert.deepEqual(
    m.chats().map((c) => c.id),
    ['chatgpt-1', 'gemini-1', 'claude-1'],
  );
  assert.equal(m.daFrente(), 'claude-1');
});

test('esconder tira da frente; mostrar traz de volta e pra frente', () => {
  const m = comTres();
  assert.ok(m.esconder('gemini-1'));
  assert.equal(m.esconder('gemini-1'), false);
  assert.equal(m.daFrente(), 'chatgpt-1');
  assert.ok(m.mostrar('claude-1'));
  assert.equal(m.daFrente(), 'claude-1');
  assert.ok(m.mostrar('gemini-1'));
  assert.equal(m.pegar('gemini-1')?.visivel, true);
  assert.equal(m.daFrente(), 'gemini-1');
});

test('arrastar: move pelo total desde o começo do gesto e para na beira da mesa sem escorregar', () => {
  const m = comTres();
  const o = m.pegar('chatgpt-1')!.quadro;
  assert.ok(m.comecarGesto('chatgpt-1'));
  assert.equal(m.daFrente(), 'chatgpt-1', 'começar o gesto traz pra frente');
  // A fileira tem a altura toda: só sobra um VAO embaixo pra descer.
  assert.deepEqual(m.gesto('chatgpt-1', MOVER, 50, VAO), { ...o, x: o.x + 50, y: o.y + VAO });
  assert.equal(m.gesto('chatgpt-1', MOVER, 0, 500)?.y, o.y + VAO, 'descer mais que a mesa para na beira de baixo');
  // Puxa muito pra cima e pra esquerda: para na beira...
  const preso = m.gesto('chatgpt-1', MOVER, -5000, -5000)!;
  assert.deepEqual([preso.x, preso.y], [AREA.x, AREA.y]);
  // ...e voltar o mouse devolve o quadro pro lugar certo (conta desde o começo).
  assert.deepEqual(m.gesto('chatgpt-1', MOVER, 10, 0), { ...o, x: o.x + 10 });
  m.terminarGesto('chatgpt-1');
  assert.equal(m.gesto('chatgpt-1', MOVER, 10, 0), null, 'sem gesto começado, nada muda');
});

test('redimensionar por cada lado, sem passar do mínimo nem da mesa', () => {
  const m = comTres();
  const o = m.pegar('claude-1')!.quadro;
  m.comecarGesto('claude-1');
  assert.deepEqual(m.gesto('claude-1', lados({ direita: true, baixo: true }), 40, -30), {
    ...o,
    width: o.width + 40,
    height: o.height - 30,
  });
  const esq = m.gesto('claude-1', lados({ esquerda: true }), 30, 0)!;
  assert.deepEqual([esq.x, esq.width], [o.x + 30, o.width - 30], 'puxar a esquerda mexe no x e na largura');
  const minimo = m.gesto('claude-1', lados({ esquerda: true, cima: true }), 5000, 5000)!;
  assert.deepEqual([minimo.width, minimo.height], [LARGURA_MINIMA, ALTURA_MINIMA]);
  assert.equal(minimo.x + minimo.width, o.x + o.width, 'o lado que não foi puxado fica parado');
  const max = m.gesto('claude-1', lados({ cima: true, esquerda: true }), -5000, -5000)!;
  assert.deepEqual([max.x, max.y], [AREA.x, AREA.y]);
  const base = m.gesto('claude-1', lados({ baixo: true }), 0, 99999)!;
  assert.equal(base.y + base.height, AREA.y + AREA.height);
});

test('janela menor: todo quadro volta pra dentro, encolhendo até o mínimo', () => {
  const m = comTres();
  const pequena: Retangulo = { x: 0, y: 44, width: 800, height: 500 };
  m.mudarArea(pequena);
  for (const c of m.chats()) {
    assert.ok(dentro(c.quadro, pequena), `${c.id}: ${JSON.stringify(c.quadro)}`);
    assert.ok(c.quadro.width >= LARGURA_MINIMA && c.quadro.height >= ALTURA_MINIMA);
  }
});

test('a página fica dentro da moldura: abaixo da barra de título e dentro das bordas', () => {
  assert.deepEqual(areaDaPagina({ x: 100, y: 100, width: 500, height: 400 }), {
    x: BORDA,
    y: ALTURA_TITULO,
    width: 500 - 2 * BORDA,
    height: 400 - ALTURA_TITULO - BORDA,
  });
  assert.deepEqual(areaDaPagina({ x: 0, y: 0, width: 4, height: 4 }), {
    x: BORDA,
    y: ALTURA_TITULO,
    width: 0,
    height: 0,
  });
});

test('janela encolhe e cresce de novo: cada chat volta pro lugar que o Vitin escolheu', () => {
  const m = comTres();
  m.comecarGesto('gemini-1');
  const escolhido = m.gesto('gemini-1', MOVER, -100, 0)!;
  m.terminarGesto('gemini-1');
  const antes = m.chats().map((c) => c.quadro);
  m.mudarArea({ x: 0, y: 44, width: 700, height: 500 });
  m.mudarArea(AREA);
  assert.deepEqual(
    m.chats().map((c) => c.quadro),
    antes,
  );
  assert.deepEqual(m.pegar('gemini-1')?.quadro, escolhido);
});

test('mexer com a janela pequena: o lugar escolhido passa a ser onde o chat ficou', () => {
  const m = comTres();
  m.mudarArea({ x: 0, y: 44, width: 800, height: 600 });
  m.comecarGesto('claude-1');
  const ficou = m.gesto('claude-1', MOVER, 30, 0)!;
  m.terminarGesto('claude-1');
  m.mudarArea(AREA);
  assert.deepEqual(m.pegar('claude-1')?.quadro, ficou);
});

test('maximizar: ocupa a mesa toda e vai pra frente; restaurar volta pro lugar escolhido', () => {
  const m = comTres();
  const antes = m.pegar('claude-1')?.quadro;
  assert.ok(m.maximizar('claude-1'));
  const max = m.pegar('claude-1');
  assert.deepEqual(max?.quadro, AREA);
  assert.equal(max?.maximizado, true);
  assert.equal(m.daFrente(), 'claude-1');
  m.mudarArea({ ...AREA, width: 1000 });
  assert.deepEqual(m.pegar('claude-1')?.quadro, { ...AREA, width: 1000 }, 'maximizado acompanha a janela');
  m.mudarArea(AREA);
  assert.ok(m.maximizar('claude-1'));
  assert.deepEqual(m.pegar('claude-1')?.quadro, antes);
  assert.equal(m.pegar('claude-1')?.maximizado, false);
  assert.equal(m.maximizar('grok-1'), false);
});

test('arrastar um chat maximizado restaura ele e o gesto segue do lugar escolhido; tremida de clique não', () => {
  const m = comTres();
  const antes = m.pegar('gemini-1')?.quadro;
  m.maximizar('gemini-1');
  assert.ok(m.comecarGesto('gemini-1'));
  assert.deepEqual(m.gesto('gemini-1', MOVER, 2, -1), AREA, 'tremida do duplo clique: continua maximizado');
  assert.equal(m.pegar('gemini-1')?.maximizado, true);
  const q = m.gesto('gemini-1', MOVER, -50, 0);
  assert.equal(m.pegar('gemini-1')?.maximizado, false);
  assert.equal(q?.x, (antes?.x ?? 0) - 50);
});

test('arrumação: a mesa devolve o lugar escolhido (não o maximizado) e reabre igual, com o mesmo número', () => {
  const m = comTres();
  m.adicionar('claude');
  m.esconder('chatgpt-1');
  m.maximizar('claude-2');
  const salva = m.arrumacao();
  assert.deepEqual(
    salva.map((c) => `${c.ia}-${c.numero}:${c.visivel ? 'v' : 'e'}${c.maximizado ? 'M' : ''}`),
    ['claude-1:v', 'chatgpt-1:e', 'gemini-1:v', 'claude-2:vM'],
  );
  assert.notDeepEqual(salva[3]?.quadro, AREA, 'guarda o lugar escolhido, não a mesa toda');

  const n = new Mesa(AREA);
  for (const c of salva) n.restaurar(c);
  assert.deepEqual(n.arrumacao(), salva);
  assert.deepEqual(n.pegar('claude-2')?.quadro, AREA, 'reabre maximizado');
  assert.equal(n.daFrente(), 'claude-2');
});

test('restaurar: número ocupado vira o próximo livre; quadro fora da janela é encaixado', () => {
  const m = new Mesa(AREA);
  m.adicionar('claude');
  const c = m.restaurar({
    ia: 'claude',
    numero: 1,
    quadro: { x: 5000, y: 5000, width: 9000, height: 50 },
    visivel: true,
    maximizado: false,
  });
  assert.equal(c.id, 'claude-2');
  assert.ok(dentro(c.quadro), JSON.stringify(c.quadro));
  assert.equal(c.quadro.height, ALTURA_MINIMA);
});
