import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Estado } from '../src/nucleo/estado';
import type { ChatId, Efeito, Resultado } from '../src/nucleo/tipos';

function efeitosDe(r: Resultado<readonly Efeito[]>): readonly Efeito[] {
  if (!r.ok) assert.fail(r.erro);
  return r.valor;
}

function erroDe(r: Resultado<readonly Efeito[]>): string {
  if (r.ok) assert.fail('devia ter dado erro');
  return r.erro;
}

/** Estado com os chats abertos e as linhas dadas ("a-b", na ordem em que foram ligadas). */
function montar(chats: readonly ChatId[], linhas: readonly [ChatId, ChatId][] = []): Estado {
  const e = new Estado();
  for (const c of chats) e.abrirChat(c);
  for (const [a, b] of linhas) efeitosDe(e.ligar(a, b));
  return e;
}

const sai = (id: ChatId): Efeito[] => [
  { tipo: 'revogar-marcas', envolvendo: id },
  { tipo: 'descartar-envios', envolvendo: id },
];
const entra = (mestre: ChatId, chat: ChatId, quanto: 'tudo' | 'necessario' = 'necessario'): Efeito[] => [
  { tipo: 'abrir-conversa-nova', chat },
  { tipo: 'pedir-contexto-de-entrada', de: mestre, para: chat, quanto },
];
const grupos = (e: Estado) => e.foto().grupos.map((g) => ({ chats: [...g.chats], mestre: g.mestre }));

test('começa em delegar, sem chats, linhas nem grupos', () => {
  assert.deepEqual(new Estado().foto(), { modo: 'delegar', chats: [], linhas: [], grupos: [] });
});

test('a foto é congelada e mexer nela não muda o estado', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  const f = e.foto();
  assert.ok(Object.isFrozen(f) && Object.isFrozen(f.linhas) && Object.isFrozen(f.linhas[0]) && Object.isFrozen(f.grupos[0]));
  assert.throws(() => {
    (f.linhas[0] as { estado: string }).estado = 'pausada';
  });
  assert.equal(e.linhaAtiva('claude-1', 'gemini-1'), true);
});

test('ligar dois chats sem mestre só cria a linha e o grupo; conversa ninguém perde', () => {
  const e = montar(['claude-1', 'gemini-1']);
  assert.deepEqual(efeitosDe(e.ligar('claude-1', 'gemini-1')), []);
  assert.deepEqual(e.foto().linhas, [{ a: 'claude-1', b: 'gemini-1', estado: 'ativa' }]);
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1'], mestre: null }]);
});

test('ligar: chat fechado, o mesmo chat ou linha repetida (em qualquer ordem) é erro e não muda nada', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  assert.match(erroDe(e.ligar('claude-1', 'chatgpt-1')), /fechado/);
  assert.match(erroDe(e.ligar('claude-1', 'claude-1')), /diferentes/);
  assert.match(erroDe(e.ligar('gemini-1', 'claude-1')), /já estão ligados/);
  assert.equal(e.foto().linhas.length, 1);
});

test('crachá: só quem tem linha; o primeiro mestre do grupo recebe a instrução', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1'], [['claude-1', 'gemini-1']]);
  assert.match(erroDe(e.passarCracha('chatgpt-1')), /não tem linha/);
  assert.match(erroDe(e.passarCracha('claude-9')), /fechado/);
  assert.deepEqual(efeitosDe(e.passarCracha('claude-1')), [{ tipo: 'instruir-mestre', chat: 'claude-1' }]);
  assert.deepEqual(efeitosDe(e.passarCracha('claude-1')), [], 'o mesmo mestre de novo não muda nada');
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1'], mestre: 'claude-1' }]);
});

test('passar o crachá dentro do grupo: o antigo perde (marcas e envios dele saem), o novo é instruído', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  e.passarCracha('claude-1');
  assert.deepEqual(efeitosDe(e.passarCracha('gemini-1')), [...sai('claude-1'), { tipo: 'instruir-mestre', chat: 'gemini-1' }]);
  assert.equal(e.ehMestre('claude-1'), false);
  assert.deepEqual(e.todosOsMestres(), ['gemini-1']);
});

test('cada grupo trabalha sozinho e tem o próprio mestre', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], [
    ['claude-1', 'gemini-1'],
    ['chatgpt-1', 'claude-2'],
  ]);
  efeitosDe(e.passarCracha('claude-1'));
  // Dar o crachá no outro grupo não tira o do primeiro.
  assert.deepEqual(efeitosDe(e.passarCracha('chatgpt-1')), [{ tipo: 'instruir-mestre', chat: 'chatgpt-1' }]);
  assert.deepEqual(grupos(e), [
    { chats: ['claude-1', 'gemini-1'], mestre: 'claude-1' },
    { chats: ['chatgpt-1', 'claude-2'], mestre: 'chatgpt-1' },
  ]);
  assert.deepEqual(e.todosOsMestres(), ['claude-1', 'chatgpt-1']);
  assert.deepEqual(e.destinosDeDelegacao('claude-1'), ['gemini-1']);
  assert.deepEqual(e.destinosDeDelegacao('chatgpt-1'), ['claude-2']);
});

test('ligar alguém ao mestre: conversa nova em quem entra e pedido de contexto ao mestre (necessário no delegar, tudo no comparar)', () => {
  for (const [modo, quanto] of [['delegar', 'necessario'], ['comparar', 'tudo']] as const) {
    const e = montar(['claude-1', 'gemini-1', 'chatgpt-1'], [['claude-1', 'gemini-1']]);
    e.passarCracha('claude-1');
    e.mudarModo(modo);
    // Sai do mestre ou chega nele, tanto faz: quem entra é o outro.
    assert.deepEqual(efeitosDe(e.ligar('chatgpt-1', 'claude-1')), entra('claude-1', 'chatgpt-1', quanto), modo);
  }
});

test('o mestre só alcança quem encosta nele: no meio do caminho fica parado', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1'], [['claude-1', 'gemini-1']]);
  e.passarCracha('claude-1');
  // chatgpt-1 entra no grupo pelo gemini-1, não pelo mestre: nada de conversa nova nem contexto.
  assert.deepEqual(efeitosDe(e.ligar('gemini-1', 'chatgpt-1')), []);
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1'], mestre: 'claude-1' }]);
  assert.deepEqual(e.destinosDeDelegacao('claude-1'), ['gemini-1']);
  assert.deepEqual(e.destinosDeDelegacao('gemini-1'), [], 'quem não é mestre não delega');
});

test('ligar dois grupos que têm mestre: fica o mestre do grupo de onde a linha saiu', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], [
    ['claude-1', 'gemini-1'],
    ['chatgpt-1', 'claude-2'],
  ]);
  e.passarCracha('claude-1');
  e.passarCracha('chatgpt-1');
  // A linha sai do gemini-1 (grupo do claude-1) e chega no claude-2 (grupo do chatgpt-1).
  assert.deepEqual(efeitosDe(e.ligar('gemini-1', 'claude-2')), sai('chatgpt-1'));
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], mestre: 'claude-1' }]);
});

test('ligar ao mestre um chat que era mestre de outro grupo: ele perde o crachá e entra como ajudante', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], [
    ['claude-1', 'gemini-1'],
    ['chatgpt-1', 'claude-2'],
  ]);
  e.passarCracha('claude-1');
  e.passarCracha('chatgpt-1');
  assert.deepEqual(efeitosDe(e.ligar('claude-1', 'chatgpt-1')), [...sai('chatgpt-1'), ...entra('claude-1', 'chatgpt-1')]);
  assert.deepEqual(e.todosOsMestres(), ['claude-1']);
});

test('pausar e retomar a linha: continua no grupo, mas para de repassar; linha que não existe é erro', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  e.passarCracha('claude-1');
  assert.deepEqual(efeitosDe(e.pausarLinha('gemini-1', 'claude-1')), []);
  assert.equal(e.linhaAtiva('claude-1', 'gemini-1'), false);
  assert.deepEqual(e.destinosDeDelegacao('claude-1'), []);
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1'], mestre: 'claude-1' }], 'pausar não desfaz o grupo');
  assert.deepEqual(efeitosDe(e.pausarLinha('claude-1', 'gemini-1')), [], 'pausar de novo é ok');
  assert.deepEqual(efeitosDe(e.retomarLinha('claude-1', 'gemini-1')), [], 'retomar mantém a conversa: sem efeito');
  assert.deepEqual(e.destinosDeDelegacao('claude-1'), ['gemini-1']);
  assert.match(erroDe(e.pausarLinha('claude-1', 'chatgpt-1')), /não estão ligados/);
  assert.match(erroDe(e.retomarLinha('claude-1', 'chatgpt-1')), /não estão ligados/);
});

test('desligar: revoga e descarta só o que é entre os dois; o grupo se parte e o mestre fica no pedaço dele', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1'], [
    ['claude-1', 'gemini-1'],
    ['gemini-1', 'chatgpt-1'],
  ]);
  e.passarCracha('claude-1');
  assert.deepEqual(efeitosDe(e.desligar('chatgpt-1', 'gemini-1')), [
    { tipo: 'revogar-marcas-entre', a: 'chatgpt-1', b: 'gemini-1' },
    { tipo: 'descartar-envios-entre', a: 'chatgpt-1', b: 'gemini-1' },
  ]);
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1'], mestre: 'claude-1' }]);
  assert.deepEqual(efeitosDe(e.desligar('chatgpt-1', 'gemini-1')), [], 'desligar de novo não faz nada');
});

test('mestre que fica sem linha nenhuma volta a chat normal e perde o crachá', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  e.passarCracha('claude-1');
  assert.deepEqual(efeitosDe(e.desligar('claude-1', 'gemini-1')), [
    { tipo: 'revogar-marcas-entre', a: 'claude-1', b: 'gemini-1' },
    { tipo: 'descartar-envios-entre', a: 'claude-1', b: 'gemini-1' },
    ...sai('claude-1'),
  ]);
  assert.deepEqual(e.todosOsMestres(), []);
  assert.deepEqual(grupos(e), []);
  // Ligado de novo, ninguém é mestre: a próxima ligação ao mestre (quando houver) é que abre conversa.
  assert.deepEqual(efeitosDe(e.ligar('claude-1', 'gemini-1')), []);
});

test('fechar chat: as linhas dele somem; se tinha linha ou crachá, descarta e revoga; sozinho, nada', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1'], [
    ['claude-1', 'gemini-1'],
    ['claude-1', 'chatgpt-1'],
  ]);
  e.passarCracha('claude-1');
  assert.deepEqual(efeitosDe(e.fecharChat('claude-1')), sai('claude-1'));
  assert.deepEqual(e.foto().linhas, []);
  assert.deepEqual(e.foto().chats, ['gemini-1', 'chatgpt-1']);
  assert.deepEqual(e.todosOsMestres(), []);
  assert.deepEqual(efeitosDe(e.fecharChat('gemini-1')), [], 'chat sem linha fecha sem efeito');
  assert.deepEqual(efeitosDe(e.fecharChat('gemini-1')), [], 'fechar de novo é ok');
});

test('abrir chat duas vezes não duplica', () => {
  const e = montar(['claude-1']);
  e.abrirChat('claude-1');
  assert.deepEqual(e.foto().chats, ['claude-1']);
});

test('comparar vai pra quem tem linha ativa, na ordem em que os chats abriram', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], [
    ['gemini-1', 'claude-1'],
    ['chatgpt-1', 'claude-2'],
  ]);
  e.pausarLinha('chatgpt-1', 'claude-2');
  assert.deepEqual(e.destinatariosDoComparar(), ['claude-1', 'gemini-1']);
});

test('mudarModo troca o modo sem efeitos', () => {
  const e = new Estado();
  assert.deepEqual(efeitosDe(e.mudarModo('comparar')), []);
  assert.equal(e.foto().modo, 'comparar');
});
