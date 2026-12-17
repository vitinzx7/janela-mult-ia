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
/** Quem entra no grupo ligado ao mestre ganha conversa nova; o contexto só vai pelo "passar contexto". */
const entra = (_mestre: ChatId, chat: ChatId): Efeito[] => [{ tipo: 'abrir-conversa-nova', chat }];
const grupos = (e: Estado) => e.foto().grupos.map((g) => ({ chats: [...g.chats], mestre: g.mestre }));

test('começa em delegar, sem chats, linhas nem grupos', () => {
  assert.deepEqual(new Estado().foto(), { modo: 'delegar', chats: [], linhas: [], grupos: [] });
});

test('a foto é congelada e mexer nela não muda o estado', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  const f = e.foto();
  assert.ok(
    Object.isFrozen(f) && Object.isFrozen(f.linhas) && Object.isFrozen(f.linhas[0]) && Object.isFrozen(f.grupos[0]),
  );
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
  assert.deepEqual(efeitosDe(e.passarCracha('gemini-1')), [
    ...sai('claude-1'),
    { tipo: 'instruir-mestre', chat: 'gemini-1' },
  ]);
  assert.equal(e.ehMestre('claude-1'), false);
  assert.deepEqual(e.todosOsMestres(), ['gemini-1']);
});

test('cada grupo trabalha sozinho e tem o próprio mestre', () => {
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['chatgpt-1', 'claude-2'],
    ],
  );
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

test('ligar alguém ao mestre: conversa nova em quem entra, e o contexto não vai sozinho', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1'], [['claude-1', 'gemini-1']]);
  e.passarCracha('claude-1');
  // Sai do mestre ou chega nele, tanto faz: quem entra é o outro.
  assert.deepEqual(efeitosDe(e.ligar('chatgpt-1', 'claude-1')), [{ tipo: 'abrir-conversa-nova', chat: 'chatgpt-1' }]);
});

test('passar contexto: o mestre escreve pra quem encosta nele (necessário no delegar, tudo no comparar); o resto é erro', () => {
  for (const [modo, quanto] of [
    ['delegar', 'necessario'],
    ['comparar', 'tudo'],
  ] as const) {
    const e = montar(
      ['claude-1', 'gemini-1', 'chatgpt-1'],
      [
        ['claude-1', 'gemini-1'],
        ['gemini-1', 'chatgpt-1'],
      ],
    );
    e.passarCracha('claude-1');
    e.mudarModo(modo);
    assert.deepEqual(
      efeitosDe(e.passarContexto('gemini-1')),
      [{ tipo: 'pedir-contexto-de-entrada', de: 'claude-1', para: 'gemini-1', quanto }],
      modo,
    );
    assert.equal(e.podePassarContexto('gemini-1'), true);
  }
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['gemini-1', 'chatgpt-1'],
    ],
  );
  assert.match(erroDe(e.passarContexto('gemini-1')), /grupo com mestre/);
  e.passarCracha('claude-1');
  assert.match(erroDe(e.passarContexto('claude-1')), /ele mesmo/);
  assert.match(erroDe(e.passarContexto('chatgpt-1')), /ligado direto ao mestre/, 'quem não encosta no mestre');
  e.pausarLinha('claude-1', 'gemini-1');
  assert.match(erroDe(e.passarContexto('gemini-1')), /linha ativa/);
  assert.match(erroDe(e.passarContexto('claude-2')), /grupo com mestre/, 'chat sem linha');
  assert.match(erroDe(e.passarContexto('claude-9')), /fechado/);
  e.retomarLinha('claude-1', 'gemini-1');
  efeitosDe(e.mudarModoDoGrupo('claude-1', 'memoria-unica'));
  assert.equal(e.podePassarContexto('gemini-1'), false, 'memória única não tem mestre');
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
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['chatgpt-1', 'claude-2'],
    ],
  );
  e.passarCracha('claude-1');
  e.passarCracha('chatgpt-1');
  // A linha sai do gemini-1 (grupo do claude-1) e chega no claude-2 (grupo do chatgpt-1).
  assert.deepEqual(efeitosDe(e.ligar('gemini-1', 'claude-2')), sai('chatgpt-1'));
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], mestre: 'claude-1' }]);
});

test('ligar ao mestre um chat que era mestre de outro grupo: ele perde o crachá e entra como ajudante', () => {
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['chatgpt-1', 'claude-2'],
    ],
  );
  e.passarCracha('claude-1');
  e.passarCracha('chatgpt-1');
  assert.deepEqual(efeitosDe(e.ligar('claude-1', 'chatgpt-1')), [
    ...sai('chatgpt-1'),
    ...entra('claude-1', 'chatgpt-1'),
  ]);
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
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1'],
    [
      ['claude-1', 'gemini-1'],
      ['gemini-1', 'chatgpt-1'],
    ],
  );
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
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1'],
    [
      ['claude-1', 'gemini-1'],
      ['claude-1', 'chatgpt-1'],
    ],
  );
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
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['gemini-1', 'claude-1'],
      ['chatgpt-1', 'claude-2'],
    ],
  );
  e.pausarLinha('chatgpt-1', 'claude-2');
  assert.deepEqual(e.destinatariosDoComparar(), ['claude-1', 'gemini-1']);
});

test('mudarModo troca o modo sem efeitos', () => {
  const e = new Estado();
  assert.deepEqual(efeitosDe(e.mudarModo('comparar')), []);
  assert.equal(e.foto().modo, 'comparar');
});

// ---------- modo de cada grupo (agente ou memória única) ----------

const modos = (e: Estado) => e.foto().grupos.map((g) => ({ chats: [...g.chats], modo: g.modo }));

test('modo do grupo: começa agente; mudar vale pro grupo todo; chat sem linha não tem modo', () => {
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['gemini-1', 'chatgpt-1'],
    ],
  );
  assert.deepEqual(modos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1'], modo: 'agente' }]);
  assert.deepEqual(efeitosDe(e.mudarModoDoGrupo('chatgpt-1', 'memoria-unica')), []);
  assert.deepEqual(modos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1'], modo: 'memoria-unica' }]);
  assert.deepEqual(e.chatsEmMemoriaUnica(), ['claude-1', 'gemini-1', 'chatgpt-1']);
  assert.match(erroDe(e.mudarModoDoGrupo('claude-2', 'memoria-unica')), /não está ligado/);
  assert.match(erroDe(e.mudarModoDoGrupo('claude-9', 'memoria-unica')), /fechado/);
  assert.deepEqual(efeitosDe(e.mudarModoDoGrupo('claude-1', 'memoria-unica')), [], 'mudar pro mesmo modo não faz nada');
});

test('memória única não tem mestre: mudar tira o crachá (revoga e descarta) e não deixa dar crachá', () => {
  const e = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  efeitosDe(e.passarCracha('claude-1'));
  assert.deepEqual(efeitosDe(e.mudarModoDoGrupo('gemini-1', 'memoria-unica')), sai('claude-1'));
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1'], mestre: null }]);
  assert.match(erroDe(e.passarCracha('claude-1')), /memória única/);
  assert.deepEqual(
    efeitosDe(e.mudarModoDoGrupo('gemini-1', 'agente')),
    [],
    'voltar pro agente não dá crachá a ninguém',
  );
  assert.deepEqual(efeitosDe(e.passarCracha('claude-1')), [{ tipo: 'instruir-mestre', chat: 'claude-1' }]);
});

test('ligar: chat sozinho entra no modo do grupo; em memória única, sem conversa nova nem contexto', () => {
  const e = montar(['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], [['claude-1', 'gemini-1']]);
  efeitosDe(e.mudarModoDoGrupo('claude-1', 'memoria-unica'));
  // A linha sai do chat sozinho e chega no grupo: ele entra no modo do grupo.
  assert.deepEqual(efeitosDe(e.ligar('chatgpt-1', 'gemini-1')), []);
  assert.deepEqual(modos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1'], modo: 'memoria-unica' }]);
  // Dois chats sozinhos: o grupo novo começa agente.
  const f = montar(['claude-1', 'gemini-1'], [['claude-1', 'gemini-1']]);
  assert.deepEqual(modos(f), [{ chats: ['claude-1', 'gemini-1'], modo: 'agente' }]);
});

test('ligar dois grupos de modos diferentes: fica o modo de onde a linha saiu (memória tira o crachá do outro)', () => {
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['chatgpt-1', 'claude-2'],
    ],
  );
  efeitosDe(e.mudarModoDoGrupo('claude-1', 'memoria-unica'));
  efeitosDe(e.passarCracha('chatgpt-1'));
  assert.deepEqual(efeitosDe(e.ligar('gemini-1', 'claude-2')), sai('chatgpt-1'));
  assert.deepEqual(grupos(e), [{ chats: ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'], mestre: null }]);
  assert.deepEqual(modos(e)[0]?.modo, 'memoria-unica');

  // Ao contrário: a linha sai do grupo agente com mestre; o grupo em memória vira agente e o mestre fica.
  const f = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['chatgpt-1', 'claude-2'],
    ],
  );
  efeitosDe(f.mudarModoDoGrupo('claude-1', 'memoria-unica'));
  efeitosDe(f.passarCracha('chatgpt-1'));
  assert.deepEqual(efeitosDe(f.ligar('chatgpt-1', 'gemini-1')), entra('chatgpt-1', 'gemini-1'));
  assert.deepEqual(modos(f)[0]?.modo, 'agente');
  assert.equal(f.mestreDoGrupo('claude-1'), 'chatgpt-1');
});

test('desligar: cada pedaço continua no modo; o chat que fica sozinho volta a não ter modo', () => {
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1'],
    [
      ['claude-1', 'gemini-1'],
      ['gemini-1', 'chatgpt-1'],
    ],
  );
  efeitosDe(e.mudarModoDoGrupo('claude-1', 'memoria-unica'));
  efeitosDe(e.desligar('gemini-1', 'chatgpt-1'));
  assert.deepEqual(modos(e), [{ chats: ['claude-1', 'gemini-1'], modo: 'memoria-unica' }]);
  assert.equal(e.emMemoriaUnica('chatgpt-1'), false);
  // Ligado de novo a um chat sozinho, começa agente (o modo de antes não volta).
  efeitosDe(e.desligar('claude-1', 'gemini-1'));
  efeitosDe(e.ligar('chatgpt-1', 'claude-1'));
  assert.equal(e.modoDe('claude-1'), 'agente');
});

test('memória passa por linha ativa: pausar corta o repasse; o comparar não vai pra quem está em memória única', () => {
  const e = montar(
    ['claude-1', 'gemini-1', 'chatgpt-1', 'claude-2'],
    [
      ['claude-1', 'gemini-1'],
      ['gemini-1', 'chatgpt-1'],
      ['claude-2', 'chatgpt-1'],
    ],
  );
  assert.deepEqual(e.alcancaveisPorLinhaAtiva('claude-1'), ['gemini-1', 'chatgpt-1', 'claude-2']);
  e.pausarLinha('gemini-1', 'chatgpt-1');
  assert.deepEqual(e.alcancaveisPorLinhaAtiva('claude-1'), ['gemini-1']);
  assert.deepEqual(e.alcancaveisPorLinhaAtiva('claude-2'), ['chatgpt-1']);
  efeitosDe(e.mudarModoDoGrupo('claude-1', 'memoria-unica'));
  assert.deepEqual(e.destinatariosDoComparar(), []);
});
