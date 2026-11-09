import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTO_DO_TESTE, testarAdaptador } from '../src/janela/teste-adaptadores';
import type { ResultadoDoPasso } from '../src/janela/teste-adaptadores';
import { AdaptadorFalso } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';
import { RelogioTravado, soltar } from './falsos/relogio-travado';

const nomes = (rs: readonly ResultadoDoPasso[]): string => rs.map((r) => `${r.passo}:${r.ok ? 'ok' : 'x'}`).join(' ');

test('caminho feliz: manda o texto do teste, espera o OK e lê a resposta', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('claude', relogio);
  a.aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'OK', gerando: false },
  ];
  const vistos: string[] = [];
  const rs = await testarAdaptador(a, relogio, (r) => vistos.push(r.passo), new RelogioTravado());
  assert.equal(nomes(rs), 'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:ok ler-resposta:ok');
  assert.deepEqual(vistos, rs.map((r) => r.passo));
  assert.deepEqual(a.escritos, [TEXTO_DO_TESTE]);
  assert.equal(a.enviados.length, 1);
  assert.equal(a.conversasNovas, 1);
  assert.equal(TEXTO_DO_TESTE, 'Teste da Janela Multi-IA.\nResponda só OK.');
});

test('resposta antiga com OK de antes do envio não vale', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('chatgpt', relogio);
  a.aoEnviar = () => [{ emMs: 0, texto: 'Não entendi', gerando: false }];
  const rs = await testarAdaptador(a, relogio, () => undefined, new RelogioTravado());
  assert.equal(nomes(rs), 'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:x');
  assert.match(rs.at(-1)?.detalhe ?? '', /não trouxe OK/);
});

test('para no primeiro passo que falha', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('gemini', relogio);
  a.escrever = () => Promise.reject(new Error('caixa não encontrada'));
  const rs = await testarAdaptador(a, relogio, () => undefined, new RelogioTravado());
  assert.equal(nomes(rs), 'abrir-conversa-nova:ok escrever:x');
  assert.equal(rs[1]?.detalhe, 'caixa não encontrada');
  assert.equal(a.enviados.length, 0, 'nada é enviado se escrever falhou');
});

test('passo travado estoura o tempo limite em vez de travar o teste', { timeout: 2000 }, async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('claude', relogio);
  a.enviar = () => new Promise(() => undefined);
  const limite = new RelogioTravado();
  const p = testarAdaptador(a, relogio, () => undefined, limite);
  // cada passo cria seu próprio cronômetro; solta até o teste terminar
  for (let i = 0; i < 10; i++) {
    await soltar();
    limite.disparar();
  }
  const rs = await p;
  assert.equal(nomes(rs), 'abrir-conversa-nova:ok escrever:ok enviar:x');
  assert.match(rs.at(-1)?.detalhe ?? '', /sem resposta/);
});
