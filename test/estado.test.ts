import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Estado } from '../src/nucleo/estado';
import type { Efeito, IaId } from '../src/nucleo/tipos';

function efeitosDe(r: { ok: boolean; valor?: readonly Efeito[]; erro?: string }): readonly Efeito[] {
  assert.equal(r.ok, true, r.erro);
  return r.valor ?? [];
}

/** Estado com as IAs dadas abertas e plugadas, na ordem dada. */
function comPlugadas(...ias: IaId[]): Estado {
  const e = new Estado();
  for (const ia of ias) {
    e.abrirPainel(ia);
    e.plugar(ia);
  }
  return e;
}

const descarta = (ia: IaId): Efeito => ({ tipo: 'descartar-envios', envolvendo: ia });
const revoga = (ia: IaId): Efeito => ({ tipo: 'revogar-marcas', envolvendo: ia });

test('começa em delegar, sem crachá e com os 3 painéis fechados e desplugados', () => {
  const f = new Estado().foto();
  assert.equal(f.modo, 'delegar');
  assert.equal(f.cracha, null);
  for (const ia of ['claude', 'chatgpt', 'gemini'] as const) {
    assert.deepEqual(f.paineis[ia], { aberto: false, plug: 'desplugado' });
  }
});

test('a foto é congelada e mexer nela não muda o estado', () => {
  const e = new Estado();
  const f = e.foto();
  assert.ok(Object.isFrozen(f) && Object.isFrozen(f.paineis) && Object.isFrozen(f.paineis.claude));
  assert.throws(() => {
    (f.paineis.claude as { aberto: boolean }).aberto = true;
  });
  assert.equal(e.foto().paineis.claude.aberto, false);
});

test('abrir painel não pluga', () => {
  const e = new Estado();
  assert.deepEqual(efeitosDe(e.abrirPainel('claude')), []);
  assert.deepEqual(e.foto().paineis.claude, { aberto: true, plug: 'desplugado' });
});

test('plugar painel fechado é erro em português e não muda nada', () => {
  const e = new Estado();
  const r = e.plugar('claude');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.erro, /fechado/);
  assert.equal(e.foto().paineis.claude.plug, 'desplugado');
});

test('plugar desplugado abre conversa nova', () => {
  const e = new Estado();
  e.abrirPainel('claude');
  assert.deepEqual(efeitosDe(e.plugar('claude')), [{ tipo: 'abrir-conversa-nova', ia: 'claude' }]);
  assert.equal(e.foto().paineis.claude.plug, 'plugado');
});

test('plugar com crachá plugado pede contexto: necessário no delegar, tudo no comparar', () => {
  for (const [modo, quanto] of [['delegar', 'necessario'], ['comparar', 'tudo']] as const) {
    const e = comPlugadas('claude');
    e.passarCracha('claude');
    e.mudarModo(modo);
    e.abrirPainel('gemini');
    assert.deepEqual(efeitosDe(e.plugar('gemini')), [
      { tipo: 'abrir-conversa-nova', ia: 'gemini' },
      { tipo: 'pedir-contexto-de-entrada', de: 'claude', para: 'gemini', quanto },
    ]);
  }
});

test('plugar sem crachá, ou com o crachá pausado, não pede contexto', () => {
  const semCracha = comPlugadas('claude');
  semCracha.abrirPainel('gemini');
  assert.deepEqual(efeitosDe(semCracha.plugar('gemini')), [{ tipo: 'abrir-conversa-nova', ia: 'gemini' }]);

  const pausado = comPlugadas('claude');
  pausado.passarCracha('claude');
  pausado.pausar('claude');
  pausado.abrirPainel('gemini');
  assert.deepEqual(efeitosDe(pausado.plugar('gemini')), [{ tipo: 'abrir-conversa-nova', ia: 'gemini' }]);
});

test('plugar a partir de pausado retoma a mesma conversa, sem efeitos', () => {
  const e = comPlugadas('claude', 'gemini');
  e.passarCracha('claude');
  e.pausar('gemini');
  assert.deepEqual(efeitosDe(e.plugar('gemini')), []);
  assert.equal(e.foto().paineis.gemini.plug, 'plugado');
});

test('pausar: plugado vira pausado; desplugado é erro; repetido é ok', () => {
  const e = comPlugadas('claude');
  assert.deepEqual(efeitosDe(e.pausar('claude')), []);
  assert.equal(e.foto().paineis.claude.plug, 'pausado');
  assert.deepEqual(efeitosDe(e.pausar('claude')), []);
  assert.equal(e.pausar('gemini').ok, false);
});

test('desconectar descarta envios e revoga marcas; crachá some; próxima plugada abre conversa nova', () => {
  const e = comPlugadas('claude', 'gemini');
  e.passarCracha('claude');
  assert.deepEqual(efeitosDe(e.desconectar('claude')), [descarta('claude'), revoga('claude')]);
  assert.equal(e.foto().cracha, null);
  assert.equal(e.foto().paineis.claude.plug, 'desplugado');
  assert.deepEqual(efeitosDe(e.plugar('claude')), [{ tipo: 'abrir-conversa-nova', ia: 'claude' }]);
});

test('desconectar também vale a partir de pausado; desplugado repetido é []', () => {
  const e = comPlugadas('gemini');
  e.pausar('gemini');
  assert.deepEqual(efeitosDe(e.desconectar('gemini')), [descarta('gemini'), revoga('gemini')]);
  assert.deepEqual(efeitosDe(e.desconectar('gemini')), []);
});

test('fechar painel plugado ou pausado descarta e revoga; desplugado não tem efeito', () => {
  const e = comPlugadas('gemini', 'chatgpt');
  e.pausar('chatgpt');
  assert.deepEqual(efeitosDe(e.fecharPainel('gemini')), [descarta('gemini'), revoga('gemini')]);
  assert.deepEqual(efeitosDe(e.fecharPainel('chatgpt')), [descarta('chatgpt'), revoga('chatgpt')]);
  assert.deepEqual(e.foto().paineis.gemini, { aberto: false, plug: 'desplugado' });
  assert.deepEqual(efeitosDe(e.fecharPainel('gemini')), []);
});

test('fechar o painel de quem tem o crachá zera o crachá, sem efeito repetido', () => {
  const e = comPlugadas('claude', 'gemini');
  e.passarCracha('claude');
  const efeitos = efeitosDe(e.fecharPainel('claude'));
  assert.deepEqual(efeitos, [descarta('claude'), revoga('claude')]);
  assert.equal(e.foto().cracha, null);
});

test('passarCracha: só plugado recebe (pausado, desplugado e fechado são erro)', () => {
  const e = comPlugadas('claude', 'gemini');
  e.abrirPainel('chatgpt');
  e.pausar('gemini');
  assert.equal(e.passarCracha('gemini').ok, false);
  assert.equal(e.passarCracha('chatgpt').ok, false);
  assert.equal(e.passarCracha('chatgpt').ok, false);
  assert.equal(e.foto().cracha, null);
  const fechado = new Estado();
  assert.equal(fechado.passarCracha('claude').ok, false);
});

test('passarCracha: primeiro dono instrui; mesmo dono é []; troca revoga a antiga e instrui a nova', () => {
  const e = comPlugadas('claude', 'gemini');
  assert.deepEqual(efeitosDe(e.passarCracha('claude')), [{ tipo: 'instruir-principal', ia: 'claude' }]);
  assert.deepEqual(efeitosDe(e.passarCracha('claude')), []);
  assert.deepEqual(efeitosDe(e.passarCracha('gemini')), [
    revoga('claude'),
    descarta('claude'),
    { tipo: 'instruir-principal', ia: 'gemini' },
  ]);
  assert.equal(e.foto().cracha, 'gemini');
});

test('mudarModo troca o modo sem efeitos', () => {
  const e = new Estado();
  assert.deepEqual(efeitosDe(e.mudarModo('comparar')), []);
  assert.equal(e.foto().modo, 'comparar');
});

test('destinosDeDelegacao: abertos e plugados, sem o crachá e sem pausados; [] sem crachá', () => {
  const e = comPlugadas('gemini', 'claude', 'chatgpt');
  assert.deepEqual(e.destinosDeDelegacao(), []);
  e.passarCracha('claude');
  assert.deepEqual(e.destinosDeDelegacao(), ['chatgpt', 'gemini']);
  e.pausar('chatgpt');
  assert.deepEqual(e.destinosDeDelegacao(), ['gemini']);
});

test('destinatariosDoComparar e podeRepassar: só aberto e plugado, na ordem de IAS', () => {
  const e = comPlugadas('gemini', 'claude', 'chatgpt');
  e.pausar('chatgpt');
  assert.deepEqual(e.destinatariosDoComparar(), ['claude', 'gemini']);
  assert.equal(e.podeRepassar('claude'), true);
  assert.equal(e.podeRepassar('chatgpt'), false);
  e.fecharPainel('claude');
  assert.equal(e.podeRepassar('claude'), false);
});
