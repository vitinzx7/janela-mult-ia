import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPO_DA_RESPOSTA_MS, TEXTO_DO_TESTE, testarAdaptador } from '../src/janela/teste-adaptadores';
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
  assert.equal(
    nomes(rs),
    'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:ok ler-resposta:ok ler-pergunta:ok',
  );
  assert.deepEqual(
    vistos,
    rs.map((r) => r.passo),
  );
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

test('observador: uma linha por mudança de gerando, tipo de resposta ou sonda, e o fim; o resultado é o mesmo', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('chatgpt', relogio);
  a.aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'O', gerando: true },
    // só o tamanho muda (streaming): não pode virar linha
    { emMs: 3000, texto: 'O ', gerando: true },
    { emMs: 4000, texto: 'OK', gerando: false },
  ];
  const linhas: string[] = [];
  const rs = await testarAdaptador(a, relogio, () => undefined, new RelogioTravado(), {
    sonda: async () => ((await a.estaGerando()) ? 'botão parar' : 'botão enviar'),
    aoObservar: (l) => linhas.push(l),
  });
  assert.equal(
    nomes(rs),
    'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:ok ler-resposta:ok ler-pergunta:ok',
  );
  assert.deepEqual(linhas, [
    '+0 ms: gerando sim; resposta nenhuma; perto da caixa: botão parar',
    '+2000 ms: gerando sim; resposta 1 caractere, sem OK; perto da caixa: botão parar',
    '+4000 ms: gerando não; resposta 2 caracteres, com OK; perto da caixa: botão enviar',
    'fim (marca) em 4000 ms: gerando não; resposta 2 caracteres, com OK; perto da caixa: botão enviar',
  ]);
});

test('observador: leitura que falha e sonda que falha viram linha, sem derrubar o teste', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('claude', relogio);
  a.aoEnviar = () => {
    a.falharProximasLeituras(1);
    return [{ emMs: 0, texto: 'OK', gerando: false }];
  };
  const linhas: string[] = [];
  const rs = await testarAdaptador(a, relogio, () => undefined, new RelogioTravado(), {
    sonda: () => Promise.reject(new Error('caixa sumiu')),
    aoObservar: (l) => linhas.push(l),
  });
  assert.equal(
    nomes(rs),
    'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:ok ler-resposta:ok ler-pergunta:ok',
  );
  assert.deepEqual(linhas, [
    '+0 ms: gerando ?; resposta erro (falha injetada na leitura); perto da caixa: sonda falhou (caixa sumiu)',
    '+1000 ms: gerando não; resposta 2 caracteres, com OK; perto da caixa: sonda falhou (caixa sumiu)',
    'fim (marca) em 1000 ms: gerando não; resposta 2 caracteres, com OK; perto da caixa: sonda falhou (caixa sumiu)',
  ]);
});

test('observador: quando a espera falha, a linha do fim diz como terminou', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('chatgpt', relogio);
  // A IA nunca responde: o vigia vai até o tempo máximo.
  a.aoEnviar = () => [{ emMs: 0, texto: null, gerando: false }];
  const linhas: string[] = [];
  const rs = await testarAdaptador(a, relogio, () => undefined, new RelogioTravado(), {
    aoObservar: (l) => linhas.push(l),
  });
  assert.equal(nomes(rs), 'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:x');
  assert.deepEqual(linhas, [
    '+0 ms: gerando não; resposta nenhuma',
    `fim (tempo-esgotado) em ${TEMPO_DA_RESPOSTA_MS} ms: gerando não; resposta nenhuma`,
  ]);
});

test('ler-pergunta: confere linha a linha com o texto enviado; rótulo a mais ou nada lido é falha', async () => {
  const rodarCom = async (lida: string | null): Promise<readonly ResultadoDoPasso[]> => {
    const relogio = new RelogioFalso();
    const a = new AdaptadorFalso('gemini', relogio);
    a.aoEnviar = () => [{ emMs: 0, texto: 'OK', gerando: false }];
    a.lerUltimaPergunta = async () => lida;
    return testarAdaptador(a, relogio, () => undefined, new RelogioTravado());
  };

  const igual = await rodarCom(' Teste da Janela Multi-IA. \n\nResponda só OK.\n');
  assert.equal(
    nomes(igual),
    'abrir-conversa-nova:ok escrever:ok enviar:ok esperar-resposta:ok ler-resposta:ok ler-pergunta:ok',
  );

  const comRotulo = await rodarCom('Você disse Teste da Janela Multi-IA.\nResponda só OK.');
  assert.equal(comRotulo.at(-1)?.ok, false);
  assert.match(comRotulo.at(-1)?.detalhe ?? '', /leu outra coisa: "Você disse/);

  const nada = await rodarCom(null);
  assert.equal(nada.at(-1)?.detalhe, 'não achei a pergunta enviada');
});
