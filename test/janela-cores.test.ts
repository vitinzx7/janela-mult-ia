import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORES_DOS_GRUPOS, coresDosGrupos } from '../src/janela/cores';

const nomes = (m: ReadonlyMap<string, number>): Record<string, string> =>
  Object.fromEntries([...m.entries()].map(([c, k]) => [c, CORES_DOS_GRUPOS[k]?.nome ?? '?']));

test('cores: grupo novo pega a primeira livre; quem entra herda; chat sem grupo não tem cor', () => {
  let c = coresDosGrupos([['claude-1', 'gemini-1']], new Map());
  assert.deepEqual(nomes(c), { 'claude-1': 'violeta', 'gemini-1': 'violeta' });
  c = coresDosGrupos(
    [
      ['claude-1', 'gemini-1', 'chatgpt-1'],
      ['claude-2', 'gemini-2'],
    ],
    c,
  );
  assert.deepEqual(nomes(c), {
    'claude-1': 'violeta',
    'gemini-1': 'violeta',
    'chatgpt-1': 'violeta',
    'claude-2': 'amarelo',
    'gemini-2': 'amarelo',
  });
  c = coresDosGrupos([['claude-2', 'gemini-2']], c);
  assert.deepEqual(
    nomes(c),
    { 'claude-2': 'amarelo', 'gemini-2': 'amarelo' },
    'o grupo violeta desfeito libera a cor; o amarelo continua amarelo',
  );
});

test('cores: ao juntar fica a cor da maioria; ao partir, o pedaço maior fica com a cor e o menor ganha outra', () => {
  const antes = new Map([
    ['a', 0],
    ['b', 0],
    ['c', 0],
    ['d', 1],
    ['e', 1],
  ]);
  assert.deepEqual(nomes(coresDosGrupos([['a', 'b', 'c', 'd', 'e']], antes)), {
    a: 'violeta',
    b: 'violeta',
    c: 'violeta',
    d: 'violeta',
    e: 'violeta',
  });
  // O grupo violeta (a, b, c) se partiu em [a] e [b, c].
  const partido = coresDosGrupos(
    [['a'], ['b', 'c']],
    new Map([
      ['a', 0],
      ['b', 0],
      ['c', 0],
    ]),
  );
  assert.deepEqual(nomes(partido), { b: 'violeta', c: 'violeta', a: 'amarelo' });
});

test('cores: mais grupos que cores repete o ciclo em vez de travar', () => {
  const grupos = Array.from({ length: CORES_DOS_GRUPOS.length + 2 }, (_, i) => [`c${i}`, `d${i}`]);
  const c = coresDosGrupos(grupos, new Map());
  assert.equal(c.size, grupos.length * 2);
});
