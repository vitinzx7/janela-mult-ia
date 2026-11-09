import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escreverArrumacao, lerArrumacao, type Arrumacao } from '../src/janela/arrumacao';

const BOA: Arrumacao = {
  versao: 1,
  janela: { width: 1366, height: 740, maximizada: true },
  chats: [
    { ia: 'claude', numero: 1, quadro: { x: 12, y: 56, width: 640, height: 700 }, visivel: true, maximizado: true },
    { ia: 'gemini', numero: 1, quadro: { x: 660, y: 56, width: 640, height: 700 }, visivel: false, maximizado: false },
  ],
  linhas: [{ a: 'claude-1', b: 'gemini-1', estado: 'pausada' }],
  memoriaUnica: ['claude-1'],
};

test('arrumação: escreve e lê de volta igual', () => {
  assert.deepEqual(lerArrumacao(escreverArrumacao(BOA)), BOA);
  assert.deepEqual(lerArrumacao(escreverArrumacao({ ...BOA, janela: null })), { ...BOA, janela: null });
});

test('arrumação estragada vale como "sem arrumação" (a janela abre com a de partida)', () => {
  const com = (mudanca: Record<string, unknown>): string => JSON.stringify({ ...BOA, ...mudanca });
  const ruins = [
    '',
    'não é json',
    'null',
    '[]',
    com({ versao: 2 }),
    com({ chats: 'x' }),
    com({ chats: [{ ...BOA.chats[0], ia: 'grok' }] }),
    com({ chats: [{ ...BOA.chats[0], numero: 0 }] }),
    com({ chats: [{ ...BOA.chats[0], numero: 1.5 }] }),
    com({ chats: [{ ...BOA.chats[0], quadro: { x: 0, y: 0, width: Number.NaN, height: 10 } }] }),
    com({ chats: [{ ...BOA.chats[0], quadro: { x: 0, y: 0, width: 1e9, height: 10 } }] }),
    com({ chats: [BOA.chats[0], BOA.chats[0]] }),
    com({ chats: Array.from({ length: 31 }, (_, i) => ({ ...BOA.chats[0], numero: i + 1 })) }),
    com({ linhas: [{ a: 'claude-1', b: 'chatgpt-9', estado: 'ativa' }] }),
    com({ linhas: [{ a: 'claude-1', b: 'claude-1', estado: 'ativa' }] }),
    com({ linhas: [{ a: 'claude-1', b: 'gemini-1', estado: 'quebrada' }] }),
    com({ memoriaUnica: ['chatgpt-1'] }),
    com({ janela: { width: 10, height: 10, maximizada: false } }),
  ];
  for (const r of ruins) assert.equal(lerArrumacao(r), null, r.slice(0, 120));
});
