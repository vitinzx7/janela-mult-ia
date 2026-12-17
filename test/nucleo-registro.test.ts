import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Nucleo } from '../src/nucleo/nucleo';
import type { Resultado } from '../src/nucleo/tipos';
import { AdaptadorFalso } from './falsos/adaptador-falso';
import { RelogioFalso } from './falsos/relogio-falso';

function ok<T>(r: Resultado<T>): T {
  if (!r.ok) assert.fail(r.erro);
  return r.valor;
}

async function montar() {
  const relogio = new RelogioFalso();
  let n = 0;
  const nucleo = new Nucleo({ relogio, gerarId: () => `envio-${++n}` });
  const c1 = new AdaptadorFalso('claude', relogio);
  const g1 = new AdaptadorFalso('chatgpt', relogio);
  ok(await nucleo.abrirChat('claude-1', 'Claude 1', c1));
  ok(await nucleo.abrirChat('chatgpt-1', 'ChatGPT 1', g1));
  ok(await nucleo.ligar('claude-1', 'chatgpt-1'));
  return { nucleo, relogio, c1 };
}

test('o registro anota o envio aprovado (depois de mandado) e o recusado, sem o texto do envio', async () => {
  const { nucleo, relogio, c1 } = await montar();
  ok(await nucleo.passarCracha('claude-1'));
  const instrucao = nucleo.pendentes().find((e) => e.tipo === 'instrucao');
  assert.ok(instrucao);
  relogio.avancar(1000);
  ok(await nucleo.aprovar(instrucao.id));
  assert.equal(c1.enviados.length, 1);
  assert.deepEqual(
    nucleo.decisoes().map((d) => [d.numero, d.decisao, d.oQue, d.em]),
    [[1, 'aprovado', 'instrução pro mestre Claude 1', 1000]],
  );
  // Ninguém pediu nada ainda: força um envio recusável passando contexto pra quem está ligado ao mestre.
  ok(await nucleo.passarContexto('chatgpt-1'));
  const pedirContexto = nucleo.pendentes().find((e) => e.tipo === 'pedir-contexto');
  assert.ok(pedirContexto);
  ok(nucleo.rejeitar(pedirContexto.id));
  const ultima = nucleo.decisoes().at(-1);
  assert.equal(ultima?.decisao, 'recusado');
  assert.equal(ultima?.oQue, 'pedido de contexto pro mestre Claude 1 (ChatGPT 1 entrou)');
  assert.equal(
    nucleo.decisoes().some((d) => d.oQue.includes('[Janela Multi-IA]')),
    false,
    'o texto do envio não entra',
  );
});

test('envio que não chegou no chat não entra no registro: a decisão só vale quando foi mandado', async () => {
  const { nucleo, c1 } = await montar();
  ok(await nucleo.passarCracha('claude-1'));
  const instrucao = nucleo.pendentes().find((e) => e.tipo === 'instrucao');
  assert.ok(instrucao);
  c1.escrever = async () => {
    throw new Error('caixa sumiu');
  };
  assert.equal((await nucleo.aprovar(instrucao.id)).ok, false);
  assert.deepEqual(nucleo.decisoes(), []);
});
