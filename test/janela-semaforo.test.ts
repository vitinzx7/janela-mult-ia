import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Semaforo, luzDaSaude, descreverLuz } from '../src/janela/semaforo';
import type { FonteDoPainel, Luz } from '../src/janela/semaforo';
import { comTempoLimite } from '../src/janela/tempo';
import { IAS } from '../src/nucleo/tipos';
import type { IaId } from '../src/nucleo/tipos';
import { AdaptadorFalso } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';
import { RelogioTravado, soltar } from './falsos/relogio-travado';

function montar(fontes: Partial<Record<IaId, FonteDoPainel>>, relogio = new RelogioTravado()) {
  const mudancas: string[] = [];
  const s = new Semaforo({
    ids: () => IAS,
    relogio,
    fonte: (id) => fontes[id as IaId] ?? null,
    aoMudar: (ia, antes, depois) => mudancas.push(`${ia}: ${descreverLuz(antes)} -> ${descreverLuz(depois)}`),
  });
  return { s, mudancas, relogio };
}

const adaptador = (ia: IaId) => new AdaptadorFalso(ia, new RelogioFalso());

test('luz: ok vira verde; falta vira vermelha com a lista', () => {
  assert.deepEqual(luzDaSaude({ ok: true }), { cor: 'verde', faltando: [] });
  assert.deepEqual(luzDaSaude({ ok: false, faltando: ['caixa', 'login'] }), {
    cor: 'vermelha',
    faltando: ['caixa', 'login'],
  });
});

test('começa tudo cinza; painel fechado continua cinza', async () => {
  const { s } = montar({});
  await s.ciclo();
  for (const ia of IAS) assert.equal(s.luz(ia).cor, 'cinza');
});

test('verde, vermelha e erro de adaptador no mesmo ciclo', async () => {
  const a = adaptador('claude');
  const b = adaptador('chatgpt');
  b.saude = { ok: false, faltando: ['caixa', 'login'] };
  const { s, mudancas } = montar({
    claude: { adaptador: a },
    chatgpt: { adaptador: b },
    gemini: { erro: 'adaptador de gemini ainda não implementado' },
  });
  const ciclo = s.ciclo();
  await soltar();
  // tudo já resolveu sem disparar o limite: não é preciso esperar tempo
  await ciclo;
  assert.equal(s.luz('claude').cor, 'verde');
  assert.deepEqual(s.luz('chatgpt'), { cor: 'vermelha', faltando: ['caixa', 'login'] });
  assert.deepEqual(s.luz('gemini').faltando, ['adaptador de gemini ainda não implementado']);
  assert.equal(mudancas.length, 3);
});

test('só avisa quando muda', async () => {
  const a = adaptador('claude');
  const { s, mudancas } = montar({ claude: { adaptador: a } });
  await s.ciclo();
  await s.ciclo();
  assert.equal(mudancas.length, 1);
  a.saude = { ok: false, faltando: ['login'] };
  await s.ciclo();
  assert.deepEqual(mudancas, ['claude: cinza -> verde', 'claude: verde -> vermelha (login)']);
});

test('página travada vira vermelha pelo tempo limite e não trava as outras', { timeout: 2000 }, async () => {
  const travado = adaptador('claude');
  travado.checarSaude = () => new Promise(() => undefined);
  const bom = adaptador('gemini');
  const { s, relogio } = montar({ claude: { adaptador: travado }, gemini: { adaptador: bom } });
  const ciclo = s.ciclo();
  await soltar();
  assert.equal(s.luz('gemini').cor, 'verde', 'a saudável não espera a travada');
  assert.equal(s.luz('claude').cor, 'cinza');
  relogio.disparar();
  await ciclo;
  assert.equal(s.luz('claude').cor, 'vermelha');
  assert.match(s.luz('claude').faltando.join(), /sem resposta/);
});

test('checarSaude que lança vira vermelha com a mensagem', async () => {
  const a = adaptador('claude');
  a.checarSaude = () => Promise.reject(new Error('página fechou'));
  const { s } = montar({ claude: { adaptador: a } });
  await s.ciclo();
  assert.deepEqual(s.luz('claude'), { cor: 'vermelha', faltando: ['página fechou'] });
});

test('ciclo em andamento não empilha outro', { timeout: 2000 }, async () => {
  const a = adaptador('claude');
  let chamadas = 0;
  a.checarSaude = () => {
    chamadas++;
    return new Promise(() => undefined);
  };
  const { s, relogio } = montar({ claude: { adaptador: a } });
  const c1 = s.ciclo();
  const c2 = s.ciclo();
  assert.equal(c1, c2);
  await soltar();
  relogio.disparar();
  await c1;
  assert.equal(chamadas, 1);
});

test('painel fechado durante a checagem não ressuscita a luz', { timeout: 2000 }, async () => {
  const a = adaptador('claude');
  const fontes: Partial<Record<IaId, FonteDoPainel>> = { claude: { adaptador: a } };
  a.checarSaude = () => new Promise(() => undefined);
  const { s, relogio } = montar(fontes);
  const ciclo = s.ciclo();
  await soltar();
  delete fontes.claude;
  relogio.disparar();
  await ciclo;
  assert.equal(s.luz('claude').cor, 'cinza');
});

test('resetar volta a cinza e avisa', async () => {
  const { s, mudancas } = montar({ claude: { adaptador: adaptador('claude') } });
  await s.ciclo();
  s.resetar('claude');
  assert.equal(s.luz('claude').cor, 'cinza');
  assert.equal(mudancas.at(-1), 'claude: verde -> cinza');
});

test('comTempoLimite: devolve o valor se chega antes; erra se o limite chega antes', { timeout: 2000 }, async () => {
  const r = new RelogioTravado();
  assert.equal(await comTempoLimite(Promise.resolve(5), r, 100, 'x'), 5);
  const lenta = comTempoLimite(new Promise<number>(() => undefined), r, 100, 'op');
  await soltar();
  r.disparar();
  await assert.rejects(lenta, /op: sem resposta em 100 ms/);
});

test('Luz exportada tem o formato esperado', () => {
  const l: Luz = { cor: 'cinza', faltando: [] };
  assert.equal(descreverLuz(l), 'cinza');
});

test('chats nascem e somem: o ciclo lê a lista de novo; esquecer tira a luz de um chat fechado', async () => {
  const ids: string[] = ['claude-1'];
  const fontes: Record<string, FonteDoPainel> = { 'claude-1': { adaptador: adaptador('claude') } };
  const s = new Semaforo({
    ids: () => ids,
    relogio: new RelogioTravado(),
    fonte: (id) => fontes[id] ?? null,
    aoMudar: () => undefined,
  });
  await s.ciclo();
  assert.equal(s.luz('claude-2').cor, 'cinza', 'chat que ainda não existe é cinza');
  ids.push('claude-2');
  fontes['claude-2'] = { adaptador: adaptador('claude') };
  await s.ciclo();
  assert.equal(s.luz('claude-2').cor, 'verde');
  s.esquecer('claude-2');
  assert.equal(s.luz('claude-2').cor, 'cinza');
});
