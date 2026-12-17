import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { EscondedorDeBoletim, scriptEsconderBoletim } from '../src/adaptadores/esconder-boletim';
import { SITES_WEB } from '../src/adaptadores/seletores';
import { IAS } from '../src/nucleo/tipos';
import { PaginaFalsa } from './falsos/pagina-falsa';

// O comportamento na página (some da tela, o innerText continua inteiro) é conferido no Chromium de verdade
// em test/electron/rodar.ts; aqui, o que dá pra conferir sem navegador.

test('o script é JavaScript válido, com os seletores e as marcas entrando por JSON', () => {
  const script = scriptEsconderBoletim(['[data-x="a\'b"]', '.m'], ['k7q2', 'ZZZZ']);
  assert.doesNotThrow(() => new Script(script));
  assert.ok(script.includes(JSON.stringify('[data-x="a\'b"],.m')));
  assert.ok(script.includes('["K7Q2","ZZZZ"]'), 'as marcas vão em maiúsculas');
});

test('o script não usa display:none nem visibility (o innerText perderia o bloco)', () => {
  const script = scriptEsconderBoletim(['.m'], ['K7Q2']);
  assert.doesNotMatch(script, /display\s*:\s*none|visibility\s*:\s*hidden/);
});

test('instalar sem marca só deixa pronto; registrar guarda a marca e manda tudo de novo', async () => {
  const pagina = new PaginaFalsa();
  const esconde = new EscondedorDeBoletim(pagina, SITES_WEB.claude.resposta);
  await esconde.instalar();
  assert.ok(pagina.scripts[0]?.includes('const marcas = []'));
  await esconde.registrar('k7q2');
  await esconde.registrar('ZZZZ');
  const ultimo = pagina.scripts.at(-1) ?? '';
  assert.ok(ultimo.includes('["K7Q2","ZZZZ"]'));
  // A página recarregou: o mundo isolado zerou e o instalar manda as marcas guardadas.
  await esconde.instalar();
  assert.equal(pagina.scripts.at(-1), ultimo);
});

test('marca fora do formato é erro e não vai pra página', async () => {
  const pagina = new PaginaFalsa();
  const esconde = new EscondedorDeBoletim(pagina, SITES_WEB.claude.resposta);
  for (const ruim of ['', 'ABC', 'ABCDE', 'AB1O', 'AB C', '"]);alert(1);//']) {
    await assert.rejects(esconde.registrar(ruim), /fora do formato/, ruim);
  }
  assert.deepEqual(pagina.scripts, []);
});

test('usa as mensagens da IA de cada site, sem repetir seletor', () => {
  for (const ia of IAS) {
    const pagina = new PaginaFalsa();
    const esconde = new EscondedorDeBoletim(pagina, SITES_WEB[ia].resposta);
    void esconde.instalar();
    const esperado = [...new Set(SITES_WEB[ia].resposta.map((l) => l.mensagem))].join(',');
    assert.ok(pagina.scripts[0]?.includes(JSON.stringify(esperado)), ia);
  }
});
