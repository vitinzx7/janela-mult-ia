import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdaptadorFalso } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

async function mandar(a: AdaptadorFalso, texto: string): Promise<void> {
  await a.escrever(texto);
  await a.enviar();
}

test('falso: depois do enviar a tela mostra a resposta anterior até a nova aparecer', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('gemini', relogio);
  a.aoEnviar = () => [{ emMs: 0, texto: 'primeira', gerando: false }];
  await mandar(a, '1');
  assert.equal(await a.lerUltimaResposta(), 'primeira');

  a.aoEnviar = () => [
    { emMs: 0, texto: null, gerando: true },
    { emMs: 2000, texto: 'segunda', gerando: false },
  ];
  await mandar(a, '2');
  assert.equal(await a.lerUltimaResposta(), 'primeira');
  assert.equal(await a.estaGerando(), true);
  relogio.avancar(2000);
  assert.equal(await a.lerUltimaResposta(), 'segunda');
  assert.equal(await a.estaGerando(), false);
});

test('falso: enviar sem roteiro novo não repete o anterior; a IA fica quieta', async () => {
  const relogio = new RelogioFalso();
  const a = new AdaptadorFalso('gemini', relogio);
  await mandar(a, '1');
  a.responderCom([
    { emMs: 0, texto: null, gerando: true },
    { emMs: 1000, texto: 'resposta', gerando: false },
  ]);
  relogio.avancar(1000);
  assert.equal(await a.lerUltimaResposta(), 'resposta');

  await mandar(a, '2');
  assert.equal(await a.estaGerando(), false);
  relogio.avancar(5000);
  assert.equal(await a.lerUltimaResposta(), 'resposta');
  assert.equal(await a.estaGerando(), false);
});

test('falso: aoLer roda no meio de cada leitura', async () => {
  const a = new AdaptadorFalso('claude', new RelogioFalso());
  let leituras = 0;
  a.aoLer = () => leituras++;
  await a.lerUltimaResposta();
  await a.lerUltimaResposta();
  assert.equal(leituras, 2);
});
