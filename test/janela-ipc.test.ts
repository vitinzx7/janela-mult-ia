import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ipc from '../src/janela/ipc';
import {
  ehChatId,
  remetenteValido,
  validarComandoDaMesa,
  validarComandoDaMoldura,
  validarComandoDoPainel,
} from '../src/janela/ipc';
import type { InfoDoRemetente } from '../src/janela/ipc';
import { MOVER } from '../src/janela/mesa';

const FONTE = join(__dirname, '..', '..', 'src');
const MESA = 'file:///app/dist/src/interface/index.html';
const bom: InfoDoRemetente = {
  idDoRemetente: 7,
  idEsperado: 7,
  urlDoQuadro: MESA,
  urlEsperada: MESA,
  quadroPrincipal: true,
};

test('IPC: aceita só o webContents esperado, no quadro principal', () => {
  assert.equal(remetenteValido(bom), true);
});

test('IPC: recusa outro webContents (painel de IA ou a moldura de outro chat), mesmo com URL igual', () => {
  assert.equal(remetenteValido({ ...bom, idDoRemetente: 8 }), false);
});

test('IPC: recusa se a página navegou pra outro lugar', () => {
  assert.equal(remetenteValido({ ...bom, urlDoQuadro: 'https://evil.com/' }), false);
  assert.equal(remetenteValido({ ...bom, urlDoQuadro: '' }), false);
  assert.equal(remetenteValido({ ...bom, urlDoQuadro: MESA + '#x' }), false);
});

test('IPC: recusa iframe', () => {
  assert.equal(remetenteValido({ ...bom, quadroPrincipal: false }), false);
});

test('id de chat: IA conhecida e número de 1 a 999', () => {
  for (const ok of ['claude-1', 'chatgpt-12', 'gemini-999']) assert.equal(ehChatId(ok), true, ok);
  for (const ruim of [
    'claude-0',
    'claude-01',
    'claude-1000',
    'grok-1',
    'claude',
    'claude-1 ',
    '__proto__-1',
    5,
    null,
  ]) {
    assert.equal(ehChatId(ruim), false, String(ruim));
  }
});

test('comando da mesa: só os tipos conhecidos, com IA e chat válidos', () => {
  assert.deepEqual(validarComandoDaMesa({ tipo: 'adicionar-chat', ia: 'claude', extra: 1 }), {
    tipo: 'adicionar-chat',
    ia: 'claude',
  });
  assert.deepEqual(validarComandoDaMesa({ tipo: 'mostrar-chat', id: 'gemini-2' }), {
    tipo: 'mostrar-chat',
    id: 'gemini-2',
  });
  assert.deepEqual(validarComandoDaMesa({ tipo: 'abrir-painel', aba: 'aprovacao', x: 1 }), {
    tipo: 'abrir-painel',
    aba: 'aprovacao',
  });
  assert.deepEqual(validarComandoDaMesa({ tipo: 'abrir-painel', aba: 'config' }), {
    tipo: 'abrir-painel',
    aba: 'config',
  });
  assert.equal(validarComandoDaMesa({ tipo: 'abrir-painel' }), null);
  assert.equal(validarComandoDaMesa({ tipo: 'abrir-painel', aba: 'segredos' }), null);
  assert.equal(validarComandoDaMesa({ tipo: 'alternar-painel' }), null, 'o comando antigo não vale mais');
  assert.deepEqual(validarComandoDaMesa({ tipo: 'modo-da-janela', modo: 'comparar' }), {
    tipo: 'modo-da-janela',
    modo: 'comparar',
  });
  assert.deepEqual(validarComandoDaMesa({ tipo: 'comparar-enviar', texto: 'oi\ntudo bem?', para: 'x' }), {
    tipo: 'comparar-enviar',
    texto: 'oi\ntudo bem?',
  });
  for (const x of [
    { tipo: 'modo-da-janela', modo: 'memoria-unica' },
    { tipo: 'comparar-enviar' },
    { tipo: 'comparar-enviar', texto: '   ' },
    { tipo: 'comparar-enviar', texto: 7 },
    { tipo: 'comparar-enviar', texto: 'x'.repeat(20_001) },
  ]) {
    assert.equal(validarComandoDaMesa(x), null, JSON.stringify(x).slice(0, 80));
  }
  // Os testes saíram da barra e foram pra config: a barra não dispara mais.
  for (const x of [
    null,
    undefined,
    'x',
    3,
    [],
    {},
    { tipo: 'apagar-tudo' },
    { tipo: 'testar-adaptadores' },
    { tipo: 'testar-anexo' },
    { tipo: 'adicionar-chat' },
    { tipo: 'adicionar-chat', ia: 'grok' },
    { tipo: 'mostrar-chat', id: 'claude' },
    { tipo: 'mostrar-chat', id: 7 },
  ]) {
    assert.equal(validarComandoDaMesa(x), null, JSON.stringify(x));
  }
});

test('comando da moldura: gesto com lados e deslocamento de verdade; o resto sem campos', () => {
  assert.deepEqual(validarComandoDaMoldura({ tipo: 'gesto', lados: MOVER, dx: 12.5, dy: -3 }), {
    tipo: 'gesto',
    lados: MOVER,
    dx: 12.5,
    dy: -3,
  });
  for (const t of [
    'gesto-inicio',
    'gesto-fim',
    'esconder',
    'maximizar',
    'fechar',
    'ligar',
    'ligar-aqui',
    'cancelar-ligar',
    'cracha',
    'passar-contexto',
    'receber-memoria',
    'chat-completo',
    'copiar-de-novo',
  ]) {
    assert.deepEqual(validarComandoDaMoldura({ tipo: t, id: 'claude-2' }), { tipo: t });
  }
  assert.deepEqual(validarComandoDaMoldura({ tipo: 'modo-do-grupo', modo: 'memoria-unica', chat: 'gemini-2' }), {
    tipo: 'modo-do-grupo',
    modo: 'memoria-unica',
  });
  assert.equal(validarComandoDaMoldura({ tipo: 'modo-do-grupo', modo: 'comparar' }), null);
  const ruins = [
    { tipo: 'gesto', lados: MOVER, dx: Number.NaN, dy: 0 },
    { tipo: 'gesto', lados: MOVER, dx: Number.POSITIVE_INFINITY, dy: 0 },
    { tipo: 'gesto', lados: MOVER, dx: 1e9, dy: 0 },
    { tipo: 'gesto', lados: MOVER, dx: '10', dy: 0 },
    { tipo: 'gesto', lados: { ...MOVER, cima: 'sim' }, dx: 0, dy: 0 },
    { tipo: 'gesto', lados: { cima: true }, dx: 0, dy: 0 },
    { tipo: 'gesto', dx: 0, dy: 0 },
    { tipo: 'mover-outro-chat', id: 'claude-1' },
    null,
    [],
  ];
  for (const x of ruins) assert.equal(validarComandoDaMoldura(x), null, JSON.stringify(x));
});

test('a moldura não manda qual chat ela é: nenhum comando dela leva id (nem o de ligar ou dar crachá)', () => {
  for (const tipo of ['fechar', 'ligar-aqui', 'cracha', 'receber-memoria', 'chat-completo', 'copiar-de-novo']) {
    const c = validarComandoDaMoldura({ tipo, id: 'claude-1', de: 'gemini-1' });
    assert.ok(c !== null && !('id' in c) && !('de' in c), tipo);
  }
});

test('comando do painel: aprovar e recusar com id de envio; linhas com dois chats válidos e diferentes', () => {
  const id = '0f8c2a9e-1b7d-4c3a-9e2f-5d6b7a8c9d0e';
  assert.deepEqual(validarComandoDoPainel({ tipo: 'aprovar', id, extra: 1 }), { tipo: 'aprovar', id });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'recusar', id }), { tipo: 'recusar', id });
  for (const tipo of ['testar-adaptadores', 'testar-anexo', 'ler-coordenador', 'medir-modelos', 'esquecer-arrumacao'])
    assert.deepEqual(validarComandoDoPainel({ tipo, arquivo: '/etc/passwd' }), { tipo });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'limpar-memoria', chat: 'claude-2', tudo: true }), {
    tipo: 'limpar-memoria',
    chat: 'claude-2',
  });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'adicionar-chat', ia: 'gemini', extra: 1 }), {
    tipo: 'adicionar-chat',
    ia: 'gemini',
  });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'copiar-memoria', chat: 'gemini-1' }), {
    tipo: 'copiar-memoria',
    chat: 'gemini-1',
  });
  assert.equal(validarComandoDoPainel({ tipo: 'copiar-memoria' }), null);
  for (const acao of [
    'mostrar',
    'esconder',
    'maximizar',
    'fechar',
    'cracha',
    'passar-contexto',
    'chat-completo',
    'copiar-de-novo',
    'receber-memoria',
  ]) {
    assert.deepEqual(validarComandoDoPainel({ tipo: 'chat', id: 'claude-1', acao }), {
      tipo: 'chat',
      id: 'claude-1',
      acao,
    });
  }
  assert.deepEqual(validarComandoDoPainel({ tipo: 'ligar', de: 'claude-1', para: 'gemini-2' }), {
    tipo: 'ligar',
    de: 'claude-1',
    para: 'gemini-2',
  });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'modo-da-janela', modo: 'delegar' }), {
    tipo: 'modo-da-janela',
    modo: 'delegar',
  });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'aba', aba: 'config' }), { tipo: 'aba', aba: 'config' });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'ler-modelos', id: 'claude-1' }), {
    tipo: 'ler-modelos',
    id: 'claude-1',
  });
  assert.deepEqual(validarComandoDoPainel({ tipo: 'escolher-modelo', id: 'claude-1', nome: 'Opus 5.5' }), {
    tipo: 'escolher-modelo',
    id: 'claude-1',
    nome: 'Opus 5.5',
  });
  for (const x of [
    { tipo: 'escolher-modelo', id: 'claude-1', nome: ' ' },
    { tipo: 'escolher-modelo', id: 'claude-1', nome: 'x'.repeat(101) },
    { tipo: 'ler-modelos' },
  ]) {
    assert.equal(validarComandoDoPainel(x), null, JSON.stringify(x).slice(0, 60));
  }
  assert.equal(validarComandoDoPainel({ tipo: 'aba', aba: 'x' }), null);
  assert.equal(validarComandoDoPainel({ tipo: 'modo-da-janela', modo: 'agente' }), null);
  for (const x of [
    { tipo: 'adicionar-chat', ia: 'grok' },
    { tipo: 'chat', id: 'claude-1', acao: 'apagar-tudo' },
    { tipo: 'chat', id: 'claude', acao: 'fechar' },
    { tipo: 'ligar', de: 'claude-1', para: 'claude-1' },
    { tipo: 'ligar', de: 'claude-1' },
  ]) {
    assert.equal(validarComandoDoPainel(x), null, JSON.stringify(x));
  }
  for (const x of [
    { tipo: 'limpar-memoria' },
    { tipo: 'limpar-memoria', chat: 'grok-1' },
    { tipo: 'limpar-memoria', chat: 7 },
  ]) {
    assert.equal(validarComandoDoPainel(x), null, JSON.stringify(x));
  }
  for (const tipo of ['pausar-linha', 'retomar-linha', 'desligar']) {
    assert.deepEqual(validarComandoDoPainel({ tipo, a: 'claude-1', b: 'gemini-2' }), {
      tipo,
      a: 'claude-1',
      b: 'gemini-2',
    });
  }
  assert.deepEqual(validarComandoDoPainel({ tipo: 'fechar-painel' }), { tipo: 'fechar-painel' });
  for (const modo of ['agente', 'memoria-unica']) {
    assert.deepEqual(validarComandoDoPainel({ tipo: 'modo-do-grupo', chat: 'gemini-1', modo, a: 'x' }), {
      tipo: 'modo-do-grupo',
      chat: 'gemini-1',
      modo,
    });
  }
  const ruins = [
    { tipo: 'modo-do-grupo', chat: 'gemini-1' },
    { tipo: 'modo-do-grupo', chat: 'gemini-1', modo: 'comparar' },
    { tipo: 'modo-do-grupo', chat: 'grok-1', modo: 'agente' },
    { tipo: 'modo-do-grupo', modo: 'memoria-unica' },
    { tipo: 'aprovar' },
    { tipo: 'aprovar', id: 7 },
    { tipo: 'aprovar', id: 'a b' },
    { tipo: 'aprovar', id: '<img>' },
    { tipo: 'aprovar', id: 'x'.repeat(65) },
    { tipo: 'desligar', a: 'claude-1' },
    { tipo: 'desligar', a: 'claude-1', b: 'claude-1' },
    { tipo: 'pausar-linha', a: 'claude-1', b: 'grok-1' },
    { tipo: 'aprovar-tudo' },
    null,
    'aprovar',
  ];
  for (const x of ruins) assert.equal(validarComandoDoPainel(x), null, JSON.stringify(x));
});

test('os preloads (que repetem os nomes dos canais) batem com ipc.ts e expõem só o mínimo', () => {
  const preloads: readonly [string, string, readonly string[]][] = [
    ['preload-barra.ts', 'janela', ['CANAL_PEDIR_ESTADO', 'CANAL_COMANDO', 'CANAL_ESTADO']],
    ['preload-moldura.ts', 'moldura', ['CANAL_MOLDURA_PEDIR_ESTADO', 'CANAL_MOLDURA_COMANDO', 'CANAL_MOLDURA_ESTADO']],
    [
      'preload-painel.ts',
      'painel',
      ['CANAL_PAINEL_PEDIR_ESTADO', 'CANAL_PAINEL_COMANDO', 'CANAL_PAINEL_ESTADO', 'CANAL_PAINEL_TAREFAS'],
    ],
  ];
  for (const [arquivo, nomeNoMundo, canais] of preloads) {
    const fonte = readFileSync(join(FONTE, 'janela', arquivo), 'utf8');
    for (const canal of canais) {
      const valor = (ipc as unknown as Record<string, string>)[canal];
      assert.ok(fonte.includes(`${canal} = '${valor}'`), `${arquivo}: ${canal}`);
    }
    assert.equal((fonte.match(/exposeInMainWorld/g) ?? []).length, 1, arquivo);
    assert.ok(fonte.includes(`exposeInMainWorld('${nomeNoMundo}'`), arquivo);
    assert.equal(/exposeInMainWorld\([^,]+,\s*ipcRenderer/.test(fonte), false, arquivo);
    assert.equal(/from\s+['"]\./.test(fonte), false, `${arquivo}: preload sandboxed não pode importar arquivo local`);
  }
});

test('as páginas locais têm CSP restritiva e nenhum script inline', () => {
  for (const pagina of ['index.html', 'moldura.html', 'painel.html']) {
    const html = readFileSync(join(FONTE, 'interface', pagina), 'utf8');
    const csp = /Content-Security-Policy"\s+content="([^"]*)"/.exec(html)?.[1] ?? '';
    assert.ok(csp.includes("default-src 'none'"), pagina);
    assert.ok(csp.includes("script-src 'self'"), pagina);
    assert.equal(/unsafe-|\*|https?:/.test(csp), false, pagina);
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/.test(html), false, `${pagina}: sem script inline`);
  }
});
