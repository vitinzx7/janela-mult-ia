import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vigiarAteTerminar } from '../src/nucleo/vigia';
import { AdaptadorFalso } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

const terminou = (r: string): boolean => r.trimEnd().endsWith('[[PRONTO X]]');

async function montar(antes: string | null = null) {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('claude', relogio);
  a.definirRespostaAnterior(antes);
  await a.escrever('pergunta');
  await a.enviar();
  return { relogio, a };
}

test('marca: termina assim que a marca aparece e a IA para de gerar', async () => {
  const { relogio, a } = await montar();
  a.responderCom([
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'meio', gerando: true },
    { emMs: 5000, texto: 'fim [[PRONTO X]]', gerando: false },
  ]);
  const r = await vigiarAteTerminar({ adaptador: a, terminou, respostaAntes: null, relogio });
  assert.equal(r.como, 'marca');
  assert.equal(r.texto, 'fim [[PRONTO X]]');
  assert.equal(r.duracaoMs, 5000);
  assert.equal(r.ultimoErro, null);
});

test('marca com botão ainda gerando só vale depois de estabilidadeMs', async () => {
  const { relogio, a } = await montar();
  a.responderCom([{ emMs: 0, texto: 'x [[PRONTO X]]', gerando: true }]);
  const r = await vigiarAteTerminar({ adaptador: a, terminou, respostaAntes: null, relogio });
  assert.equal(r.como, 'marca');
  assert.equal(r.duracaoMs, 3000);
});

test('resposta velha da conversa não encerra: espera a nova', { timeout: 2000 }, async () => {
  const { relogio, a } = await montar('antiga [[PRONTO X]]');
  a.responderCom([
    { emMs: 0, texto: 'antiga [[PRONTO X]]', gerando: false },
    { emMs: 4000, texto: 'antiga [[PRONTO X]]', gerando: true },
    { emMs: 6000, texto: 'nova [[PRONTO X]]', gerando: false },
  ]);
  const r = await vigiarAteTerminar({ adaptador: a, terminou, respostaAntes: 'antiga [[PRONTO X]]', relogio });
  assert.equal(r.como, 'marca');
  assert.equal(r.texto, 'nova [[PRONTO X]]');
  assert.ok(r.duracaoMs >= 6000);
});

test('resposta velha sem nada novo vira tempo-esgotado com texto null', { timeout: 2000 }, async () => {
  const { relogio, a } = await montar('antiga');
  const r = await vigiarAteTerminar({
    adaptador: a,
    terminou,
    respostaAntes: 'antiga',
    relogio,
    opcoes: { tempoMaximoMs: 20000 },
  });
  assert.equal(r.como, 'tempo-esgotado');
  assert.equal(r.texto, null);
});

test('plano B: sem marca, parou de gerar e texto estável', async () => {
  const { relogio, a } = await montar();
  a.responderCom([
    { emMs: 0, texto: 'parcial', gerando: true },
    { emMs: 3000, texto: 'resposta sem marca', gerando: false },
  ]);
  const r = await vigiarAteTerminar({ adaptador: a, terminou, respostaAntes: null, relogio });
  assert.equal(r.como, 'parou-sem-marca');
  assert.equal(r.texto, 'resposta sem marca');
  assert.equal(r.duracaoMs, 6000);
});

test('um "parou" curto no meio não encerra', { timeout: 2000 }, async () => {
  const { relogio, a } = await montar();
  a.responderCom([
    { emMs: 0, texto: 'parte 1', gerando: true },
    { emMs: 2000, texto: 'parte 1', gerando: false },
    { emMs: 3000, texto: 'parte 1 parte 2', gerando: true },
    { emMs: 8000, texto: 'parte 1 parte 2 [[PRONTO X]]', gerando: false },
  ]);
  const r = await vigiarAteTerminar({ adaptador: a, terminou, respostaAntes: null, relogio });
  assert.equal(r.como, 'marca');
  assert.equal(r.texto, 'parte 1 parte 2 [[PRONTO X]]');
});

test('tempo máximo: devolve o último texto novo', { timeout: 2000 }, async () => {
  const { relogio, a } = await montar();
  a.responderCom([{ emMs: 0, texto: 'sem fim', gerando: true }]);
  const r = await vigiarAteTerminar({
    adaptador: a,
    terminou,
    respostaAntes: null,
    relogio,
    opcoes: { tempoMaximoMs: 10000 },
  });
  assert.equal(r.como, 'tempo-esgotado');
  assert.equal(r.texto, 'sem fim');
  assert.equal(r.duracaoMs, 10000);
});

test('erro do adaptador não derruba: guarda em ultimoErro e segue', { timeout: 2000 }, async () => {
  const { relogio, a } = await montar();
  a.responderCom([{ emMs: 0, texto: 'ok [[PRONTO X]]', gerando: false }]);
  a.falharProximasLeituras(3);
  const r = await vigiarAteTerminar({ adaptador: a, terminou, respostaAntes: null, relogio });
  assert.equal(r.como, 'marca');
  assert.equal(r.ultimoErro, 'falha injetada na leitura');
});

test('cancelado encerra no próximo ciclo', async () => {
  const { relogio, a } = await montar();
  a.responderCom([{ emMs: 0, texto: 'parcial', gerando: true }]);
  const r = await vigiarAteTerminar({
    adaptador: a,
    terminou,
    respostaAntes: null,
    relogio,
    cancelado: () => relogio.agora() >= 2000,
  });
  assert.equal(r.como, 'cancelado');
  assert.equal(r.duracaoMs, 2000);
});

test('falso: aoEnviar responde conforme o enviado e abrirConversaNova zera', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('gemini', relogio);
  a.definirRespostaAnterior('velha');
  assert.equal(await a.lerUltimaResposta(), 'velha');
  assert.equal(await a.estaGerando(), false);
  a.aoEnviar = (e) => [{ emMs: 0, texto: `eco:${e}`, gerando: false }];
  await a.escrever('a');
  await a.escrever('b');
  await a.enviar();
  assert.deepEqual(a.escritos, ['a', 'b']);
  assert.deepEqual(a.enviados, ['ab']);
  assert.equal(await a.lerUltimaResposta(), 'eco:ab');
  await a.abrirConversaNova();
  assert.equal(await a.lerUltimaResposta(), null);
  assert.equal(a.conversasNovas, 1);
});

test('gerou e parou sem resposta nova: a resposta velha não volta como resultado', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('gemini', relogio);
  a.definirRespostaAnterior('resposta velha');
  a.aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: null, gerando: false },
  ];
  await a.enviar();
  const fim = await vigiarAteTerminar({
    adaptador: a,
    terminou: (r) => r.trimEnd().endsWith('[[PRONTO X]]'),
    respostaAntes: 'resposta velha',
    relogio,
    opcoes: { intervaloMs: 1000, tempoMaximoMs: 20000, estabilidadeMs: 3000 },
  });
  assert.equal(fim.como, 'tempo-esgotado');
  assert.equal(fim.texto, null);
});
