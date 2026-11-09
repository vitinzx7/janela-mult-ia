import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  scriptAcharCaixa,
  scriptContarElementos,
  scriptEstaGerando,
  scriptFocarCaixa,
  scriptLerUltimaResposta,
} from '../src/adaptadores/scripts';

interface ElFalso {
  innerText?: string;
  visivel?: boolean;
  focado?: boolean;
  focus?: () => void;
}

// document mínimo: querySelectorAll/querySelector por tabela seletor -> elementos.
function rodar(script: string, tabela: Record<string, ElFalso[]>): unknown {
  const prontos = Object.fromEntries(
    Object.entries(tabela).map(([s, els]) => [
      s,
      els.map((e) => {
        const el = e as ElFalso & { getClientRects: () => { length: number } };
        el.getClientRects = () => ({ length: e.visivel === false ? 0 : 1 });
        el.focus = () => {
          e.focado = true;
        };
        return el;
      }),
    ]),
  );
  const document = {
    querySelectorAll: (s: string) => prontos[s] ?? [],
    querySelector: (s: string) => (prontos[s] ?? [])[0] ?? null,
  };
  return runInNewContext(script, { document });
}

test('ler: devolve a ÚLTIMA resposta, com trim', () => {
  const tabela = { '.r': [{ innerText: 'primeira' }, { innerText: 'segunda' }, { innerText: '  terceira \n' }] };
  assert.equal(rodar(scriptLerUltimaResposta(['.r']), tabela), 'terceira');
});

test('ler: null sem resposta ou com a última vazia', () => {
  assert.equal(rodar(scriptLerUltimaResposta(['.r']), {}), null);
  assert.equal(rodar(scriptLerUltimaResposta(['.r']), { '.r': [{ innerText: 'a' }, { innerText: '  ' }] }), null);
});

test('ler: vale o primeiro candidato que acha algo', () => {
  const tabela = { '.b': [{ innerText: 'do b' }] };
  assert.equal(rodar(scriptLerUltimaResposta(['.a', '.b']), tabela), 'do b');
});

test('gerando: só conta botão de parar visível', () => {
  assert.equal(rodar(scriptEstaGerando(['.p']), { '.p': [{ visivel: false }] }), false);
  assert.equal(rodar(scriptEstaGerando(['.p']), {}), false);
  assert.equal(rodar(scriptEstaGerando(['.p']), { '.p': [{ visivel: false }, { visivel: true }] }), true);
});

test('caixa: acha a primeira visível; focar também foca', () => {
  const el: ElFalso = {};
  const tabela = { '.a': [{ visivel: false }], '.b': [el] };
  assert.equal(rodar(scriptAcharCaixa(['.a', '.b']), tabela), '.b');
  assert.equal(el.focado, undefined);
  assert.equal(rodar(scriptFocarCaixa(['.a', '.b']), tabela), '.b');
  assert.equal(el.focado, true);
  assert.equal(rodar(scriptFocarCaixa(['.a']), tabela), null);
});

test('seletor com aspas e barras passa inteiro (JSON.stringify)', () => {
  const s = 'div[contenteditable="true"][data-x="a\\"b"]';
  assert.equal(rodar(scriptAcharCaixa([s]), { [s]: [{}] }), s);
});

test('contar: quantos elementos cada candidato acha', () => {
  // JSON: o objeto vem de outro contexto do vm, com protótipo diferente.
  const r = rodar(scriptContarElementos(['.a', '.b']), { '.a': [{}, {}] });
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { '.a': 2, '.b': 0 });
});
