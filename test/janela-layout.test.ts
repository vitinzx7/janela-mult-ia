import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularLayout } from '../src/janela/layout';

test('três painéis visíveis: lado a lado embaixo da barra, sem sobra nem buraco', () => {
  const l = calcularLayout(1400, 900, 90, ['claude', 'chatgpt', 'gemini']);
  assert.deepEqual(l.barra, { x: 0, y: 0, width: 1400, height: 90 });
  const rs = [l.paineis.claude, l.paineis.chatgpt, l.paineis.gemini];
  let x = 0;
  for (const r of rs) {
    assert.ok(r);
    assert.equal(r.x, x);
    assert.equal(r.y, 90);
    assert.equal(r.height, 810);
    x += r.width;
  }
  assert.equal(x, 1400);
});

test('largura que não divide por 3: o resto vai pra frente e a soma continua exata', () => {
  const l = calcularLayout(1001, 500, 50, ['claude', 'chatgpt', 'gemini']);
  assert.deepEqual([l.paineis.claude?.width, l.paineis.chatgpt?.width, l.paineis.gemini?.width], [334, 334, 333]);
});

test('painel escondido some do layout e os outros ocupam o espaço', () => {
  const l = calcularLayout(1000, 600, 100, ['claude', 'gemini']);
  assert.equal(l.paineis.chatgpt, undefined);
  assert.equal(l.paineis.claude?.width, 500);
  assert.equal(l.paineis.gemini?.x, 500);
});

test('sem painéis visíveis só sobra a barra; janela minúscula não dá número negativo', () => {
  assert.deepEqual(calcularLayout(800, 600, 90, []).paineis, {});
  const l = calcularLayout(100, 40, 90, ['claude']);
  assert.equal(l.barra.height, 40);
  assert.equal(l.paineis.claude?.height, 0);
});
