import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALTURA_TITULO } from '../src/janela/mesa';
import { pontasDaLinha } from '../src/janela/plugues';

test('plugues lado a lado: sai da direita de um e entra na esquerda do outro, no meio da altura que dividem', () => {
  const a = { x: 12, y: 56, width: 450, height: 700 };
  const b = { x: 474, y: 56, width: 450, height: 700 };
  const p = pontasDaLinha(a, b);
  assert.deepEqual(p.a, { lado: 'direita', pos: 350, x: 462, y: 406 });
  assert.deepEqual(p.b, { lado: 'esquerda', pos: 350, x: 474, y: 406 });
  const invertido = pontasDaLinha(b, a);
  assert.deepEqual(invertido, { a: p.b, b: p.a }, 'a ordem dos dois não muda o cabo');
});

test('plugues um em cima do outro: sai de baixo e entra em cima; nos lados, nunca na barra de título', () => {
  const alto = { x: 100, y: 50, width: 600, height: 300 };
  const baixo = { x: 300, y: 400, width: 600, height: 300 };
  const p = pontasDaLinha(alto, baixo);
  assert.equal(p.a.lado, 'baixo');
  assert.equal(p.b.lado, 'cima');
  assert.equal(p.a.y, 350);
  assert.equal(p.b.y, 400);
  assert.equal(p.a.x, p.b.x, 'no meio do trecho que dividem na horizontal');
  // Lado a lado sem altura em comum: a ponta fica abaixo da barra de título.
  const lado = pontasDaLinha({ x: 0, y: 500, width: 300, height: 200 }, { x: 900, y: 0, width: 300, height: 200 });
  assert.ok(lado.a.pos >= ALTURA_TITULO, JSON.stringify(lado));
  assert.ok(lado.b.pos >= ALTURA_TITULO, JSON.stringify(lado));
});
